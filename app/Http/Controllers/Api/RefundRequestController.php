<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\RefundResource;
use App\Models\Booking;
use App\Models\PaymentIntent;
use App\Models\Refund;
use App\Services\Notifications\AdminNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class RefundRequestController extends Controller
{
    private const REFUNDABLE_BOOKING_STATUSES = [
        Booking::STATUS_THERAPIST_COMPLETED,
        Booking::STATUS_COMPLETED,
        Booking::STATUS_CANCELED,
    ];

    public function index(Request $request, Booking $booking): AnonymousResourceCollection
    {
        $this->authorizeParticipant($request, $booking);

        return RefundResource::collection(
            $booking->refunds()
                ->with('booking')
                ->latest()
                ->get()
        );
    }

    public function store(Request $request, Booking $booking, AdminNotificationService $adminNotificationService): JsonResponse
    {
        abort_unless($booking->user_account_id === $request->user()->id, 404);
        $validated = $request->validate([
            'reason_code' => ['required', 'string', 'max:100'],
            'detail' => ['nullable', 'string', 'max:2000'],
            'requested_amount' => ['nullable', 'integer', 'min:1'],
        ]);

        $refund = DB::transaction(function () use ($booking, $validated): Refund {
            // Serialize submissions per booking, including when there are no refund rows yet.
            $locked = Booking::query()->whereKey($booking->id)->lockForUpdate()->firstOrFail();
            abort_unless(in_array($locked->status, self::REFUNDABLE_BOOKING_STATUSES, true), 409, 'この予約は、まだ返金申請を受け付けられません。');
            abort_if(DB::table('block_booking_actions')->where('booking_id', $locked->id)->where('status', '!=', 'resolved')->exists(), 409, 'この予約の精算は運営が確認しています。');
            abort_if($locked->isFreeBooking(), 409, '無料予約では返金申請は利用できません。');

            $payment = $locked->paymentIntents()->where('is_current', true)->latest('id')->lockForUpdate()->first();
            abort_unless(
                $payment?->status === PaymentIntent::STRIPE_STATUS_SUCCEEDED && filled($payment->stripe_payment_intent_id),
                409, '確定した決済がないため、返金申請はできません。'
            );

            $refunds = $locked->refunds()->lockForUpdate()->get(['status', 'approved_amount', 'requested_amount']);
            abort_if(
                $refunds->whereIn('status', [Refund::STATUS_REQUESTED, Refund::STATUS_APPROVED])->isNotEmpty(),
                409, 'この予約には、すでに対応中の返金申請があります。'
            );

            $processed = $refunds->where('status', Refund::STATUS_PROCESSED)
                ->sum(fn (Refund $refund) => $refund->approved_amount ?? $refund->requested_amount ?? 0);
            $remaining = min($locked->total_amount, $payment->amount) - $processed;
            abort_if($remaining <= 0, 409, '返金できる残額がありません。');
            $amount = $validated['requested_amount'] ?? $remaining;
            abort_if($amount > $remaining, 409, '申請額が返金できる残額を超えています。最新の金額をご確認ください。');

            return $locked->refunds()->create([
                'public_id' => 'ref_'.Str::ulid(),
                'payment_intent_id' => $payment->id,
                'requested_by_account_id' => $locked->user_account_id,
                'status' => Refund::STATUS_REQUESTED,
                'reason_code' => $validated['reason_code'],
                'detail_encrypted' => filled($validated['detail'] ?? null)
                    ? Crypt::encryptString($validated['detail'])
                    : null,
                'requested_amount' => $amount,
            ]);
        });

        $adminNotificationService->notifyRefundRequested($refund->fresh(['booking', 'requestedBy']));

        return (new RefundResource($refund->load('booking')))
            ->response()
            ->setStatusCode(201);
    }

    public function show(Request $request, Refund $refund): RefundResource
    {
        $refund->load('booking');
        $this->authorizeParticipant($request, $refund->booking);

        return new RefundResource($refund);
    }

    private function authorizeParticipant(Request $request, Booking $booking): void
    {
        $accountId = $request->user()->id;

        abort_unless(
            $booking->user_account_id === $accountId || $booking->therapist_account_id === $accountId,
            404
        );
    }
}
