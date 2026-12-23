<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\BookingResource;
use App\Models\Account;
use App\Models\Booking;
use App\Models\TherapistProfile;
use App\Services\Campaigns\CampaignService;
use App\Services\DirectMessages\RelationshipPolicy;
use App\Services\Bookings\BookingCancellationPolicy;
use App\Services\Bookings\BookingCancellationSettlementService;
use App\Services\Notifications\BookingNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;

class BookingCancellationController extends Controller
{
    private const USER_CANCELABLE_STATUSES = [
        Booking::STATUS_PAYMENT_AUTHORIZING,
        Booking::STATUS_REQUESTED,
        Booking::STATUS_ACCEPTED,
        Booking::STATUS_MOVING,
        Booking::STATUS_ARRIVED,
    ];

    private const THERAPIST_CANCELABLE_STATUSES = [
        Booking::STATUS_ACCEPTED,
        Booking::STATUS_MOVING,
        Booking::STATUS_ARRIVED,
    ];

    private const THERAPIST_COUNTABLE_CANCEL_STATUSES = [
        Booking::STATUS_ACCEPTED,
        Booking::STATUS_MOVING,
        Booking::STATUS_ARRIVED,
    ];

    public function preview(Request $request, Booking $booking, BookingCancellationPolicy $policy): JsonResponse
    {
        $actorRole = $this->actorRole($booking, $request->user());

        abort_unless(
            in_array($booking->status, $this->cancelableStatuses($actorRole), true),
            409,
            'この予約は、現在の状態ではキャンセルできません。'
        );

        abort_if(
            $booking->hasPendingNoShowReport(),
            409,
            '未着申告の確認待ちがあるため、先にその返答を完了してください。'
        );

        return response()->json([
            'data' => $policy->preview($booking, $actorRole),
        ]);
    }

    public function store(
        Request $request,
        Booking $booking,
        BookingCancellationPolicy $policy,
        BookingCancellationSettlementService $settlementService,
        CampaignService $campaignService,
        BookingNotificationService $bookingNotificationService,
    ): JsonResponse {
        $actor = $request->user();
        $actorRole = $this->actorRole($booking, $actor);

        abort_unless(
            in_array($booking->status, $this->cancelableStatuses($actorRole), true),
            409,
            'この予約は、現在の状態ではキャンセルできません。'
        );

        abort_if(
            $booking->hasPendingNoShowReport(),
            409,
            '未着申告の確認待ちがあるため、先にその返答を完了してください。'
        );

        $validated = $request->validate([
            'expected_payment_action' => ['sometimes', 'string', 'max:100'],
            'expected_cancel_fee_amount' => ['required_with:expected_refund_amount', 'integer', 'min:0'],
            'expected_refund_amount' => ['required_with:expected_cancel_fee_amount', 'integer', 'min:0'],
            'reason_code' => ['required', 'string', 'max:100'],
            'reason_note' => $actorRole === 'therapist'
                ? ['required', 'string', 'min:1', 'max:1000']
                : ['nullable', 'string', 'max:1000'],
        ]);

        $result = DB::transaction(function () use ($actor, $actorRole, $booking, $policy, $validated): array {
            app(RelationshipPolicy::class)->lock($booking->user_account_id, $booking->therapist_account_id);
            abort_if(DB::table('block_booking_actions')->where('booking_id', $booking->id)->where('status', '!=', 'resolved')->exists(), 409, '運営がこの予約の精算を確認しています。');
            $lockedBooking = Booking::query()
                ->whereKey($booking->id)
                ->lockForUpdate()
                ->firstOrFail();

            abort_unless(
                in_array($lockedBooking->status, $this->cancelableStatuses($actorRole), true),
                409,
                'この予約は、現在の状態ではキャンセルできません。'
            );

            abort_if(
                $lockedBooking->hasPendingNoShowReport(),
                409,
                '未着申告の確認待ちがあるため、先にその返答を完了してください。'
            );

            $preview = $policy->preview($lockedBooking, $actorRole);
            abort_if(
                isset($validated['expected_payment_action']) && $validated['expected_payment_action'] !== $preview['payment_action'],
                409,
                '精算方法が変わりました。キャンセルは確定していません。最新の内容をご確認ください。'
            );
            // Check the amounts the user confirmed under the same lock as the cancellation.
            if (isset($validated['expected_cancel_fee_amount'])) {
                abort_if(
                    $preview['cancel_fee_amount'] !== (int) $validated['expected_cancel_fee_amount']
                        || $preview['refund_amount'] !== (int) $validated['expected_refund_amount'],
                    409,
                    '金額が変わりました。キャンセルは確定していません。最新の金額をご確認ください。'
                );
            }
            $fromStatus = $lockedBooking->status;

            $lockedBooking->forceFill([
                'status' => Booking::STATUS_CANCELED,
                'request_expires_at' => null,
                'canceled_at' => now(),
                'canceled_by_account_id' => $actor->id,
                'cancel_reason_code' => $validated['reason_code'],
                'cancel_reason_note_encrypted' => filled($validated['reason_note'] ?? null)
                    ? Crypt::encryptString($validated['reason_note'])
                    : null,
            ])->save();

            $lockedBooking->statusLogs()->create([
                'from_status' => $fromStatus,
                'to_status' => Booking::STATUS_CANCELED,
                'actor_account_id' => $actor->id,
                'actor_role' => $actorRole,
                'reason_code' => $validated['reason_code'],
                'metadata_json' => [
                    ...$preview,
                    'reason_note' => $validated['reason_note'] ?? null,
                ],
            ]);

            if ($actorRole === 'therapist' && in_array($fromStatus, self::THERAPIST_COUNTABLE_CANCEL_STATUSES, true)) {
                TherapistProfile::query()
                    ->whereKey($lockedBooking->therapist_profile_id)
                    ->increment('therapist_cancellation_count');
            }

            return [$lockedBooking->refresh()->load('currentQuote'), $preview];
        });

        [$canceledBooking, $preview] = $result;

        $settlementService->settle($canceledBooking, $preview);
        $campaignService->restoreBookingCampaignApplication($canceledBooking->refresh(), 'booking_canceled');
        $bookingNotificationService->notifyCanceled($canceledBooking->refresh());

        $canceledBooking->refresh()->load([
            'currentQuote',
            'currentPaymentIntent',
            'canceledBy',
            'refunds' => fn ($query) => $query->latest('id'),
        ]);

        return response()->json([
            'data' => [
                'booking' => (new BookingResource($canceledBooking))->resolve($request),
                'cancellation' => $preview,
            ],
        ]);
    }

    private function actorRole(Booking $booking, Account $actor): string
    {
        if ($booking->user_account_id === $actor->id) {
            return 'user';
        }

        if ($booking->therapist_account_id === $actor->id) {
            return 'therapist';
        }

        abort(404);
    }

    private function cancelableStatuses(string $actorRole): array
    {
        return $actorRole === 'therapist'
            ? self::THERAPIST_CANCELABLE_STATUSES
            : self::USER_CANCELABLE_STATUSES;
    }
}
