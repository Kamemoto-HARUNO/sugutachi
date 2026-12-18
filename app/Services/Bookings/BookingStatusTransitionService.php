<?php

namespace App\Services\Bookings;

use App\Models\Account;
use App\Models\Booking;
use App\Services\DirectMessages\RelationshipPolicy;
use Illuminate\Support\Facades\DB;

class BookingStatusTransitionService
{
    public function transition(
        Booking $booking,
        ?Account $actor,
        string $actorRole,
        array $allowedFromStatuses,
        string $toStatus,
        string $reasonCode,
        array $attributes = [],
        ?callable $beforeTransition = null,
    ): Booking {
        return DB::transaction(function () use (
            $actor,
            $actorRole,
            $allowedFromStatuses,
            $attributes,
            $beforeTransition,
            $booking,
            $reasonCode,
            $toStatus
        ): Booking {
            $relationshipPolicy = app(RelationshipPolicy::class);
            $relationshipPolicy->lock($booking->user_account_id, $booking->therapist_account_id);
            if (in_array($toStatus, [Booking::STATUS_ACCEPTED, Booking::STATUS_MOVING, Booking::STATUS_ARRIVED, Booking::STATUS_IN_PROGRESS], true)) {
                $relationshipPolicy->assertAllowed($booking->user_account_id, $booking->therapist_account_id);
            }
            $lockedBooking = Booking::query()
                ->whereKey($booking->id)
                ->lockForUpdate()
                ->firstOrFail();

            abort_unless(
                in_array($lockedBooking->status, $allowedFromStatuses, true),
                409,
                "現在の予約ステータス（{$lockedBooking->status}）からは、{$toStatus} へ進めません。"
            );

            abort_if(
                $lockedBooking->hasPendingNoShowReport(),
                409,
                '未着申告の確認待ちがあります。先にその返答を完了してください。'
            );

            if ($beforeTransition) {
                $beforeTransition($lockedBooking);
            }

            if ($toStatus === Booking::STATUS_ACCEPTED) {
                $address = $lockedBooking->serviceAddress()
                    ->where('account_id', $lockedBooking->user_account_id)
                    ->lockForUpdate()
                    ->first();

                abort_unless($address, 409, '待ち合わせ場所を確認できないため、予約を確定できません。');

                $attributes['confirmed_at'] = now();
                $attributes['confirmed_address_encrypted'] = BookingAddressSnapshot::encrypt($address->getRawOriginal());
            }

            $fromStatus = $lockedBooking->status;

            $lockedBooking->forceFill([
                ...$attributes,
                'status' => $toStatus,
            ])->save();

            $lockedBooking->statusLogs()->create([
                'from_status' => $fromStatus,
                'to_status' => $toStatus,
                'actor_account_id' => $actor?->id,
                'actor_role' => $actorRole,
                'reason_code' => $reasonCode,
            ]);

            return $lockedBooking->refresh();
        });
    }
}
