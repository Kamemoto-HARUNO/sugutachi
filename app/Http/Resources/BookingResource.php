<?php

namespace App\Http\Resources;

use App\Models\BookingMessage;
use App\Models\Refund;
use App\Services\DirectMessages\ParticipantPresenter;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class BookingResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $messageThread = $this->messageThreadStateForRole(
            $this->messageParticipantRoleForAccountId($request->user()?->id)
        );

        return [
            'public_id' => $this->public_id,
            'status' => $this->status,
            'my_review' => $this->whenHas('my_review'),
            'unread_status_notification_ids' => $this->whenHas('unread_status_notification_ids'),
            'request_type' => $this->is_on_demand ? 'on_demand' : 'scheduled',
            'is_on_demand' => $this->is_on_demand,
            'is_free_booking' => $this->isFreeBooking(),
            'availability_slot_id' => $this->currentQuote?->input_snapshot_json['availability_slot_id']
                ?? $this->whenLoaded('availabilitySlot', fn () => $this->availabilitySlot?->public_id),
            'requested_start_at' => $this->requested_start_at,
            'scheduled_start_at' => $this->scheduled_start_at,
            'scheduled_end_at' => $this->scheduled_end_at,
            'duration_minutes' => $this->duration_minutes,
            'actual_duration_minutes' => $this->actual_duration_minutes,
            'buffer_before_minutes' => $this->buffer_before_minutes,
            'buffer_after_minutes' => $this->buffer_after_minutes,
            'request_expires_at' => $this->request_expires_at,
            'pending_adjustment_proposal' => $this->hasPendingTherapistAdjustment()
                ? [
                    'proposed_at' => $this->therapist_adjustment_proposed_at,
                    'scheduled_start_at' => $this->therapist_adjustment_start_at,
                    'scheduled_end_at' => $this->therapist_adjustment_end_at,
                    'duration_minutes' => $this->therapist_adjustment_duration_minutes,
                    'total_amount' => $this->therapist_adjustment_total_amount,
                    'therapist_net_amount' => $this->therapist_adjustment_therapist_net_amount,
                    'platform_fee_amount' => $this->therapist_adjustment_platform_fee_amount,
                    'matching_fee_amount' => $this->therapist_adjustment_matching_fee_amount,
                    'buffer_before_minutes' => $this->therapist_adjustment_buffer_before_minutes,
                    'buffer_after_minutes' => $this->therapist_adjustment_buffer_after_minutes,
                ]
                : null,
            'pending_no_show_report' => $this->hasPendingNoShowReport()
                ? [
                    'reported_at' => $this->pending_no_show_reported_at,
                    'reported_by_role' => $this->pendingNoShowReportedByRole(),
                    'reason_code' => $this->pending_no_show_reason_code,
                    'reason_note' => $this->pending_no_show_note_encrypted
                        ? rescue(fn () => Crypt::decryptString($this->pending_no_show_note_encrypted), null, false)
                        : null,
                ]
                : null,
            'accepted_at' => $this->accepted_at,
            'confirmed_at' => $this->confirmed_at,
            'moving_at' => $this->moving_at,
            'arrived_at' => $this->arrived_at,
            'arrival_confirmation_code' => $this->when(
                $request->user()?->id === $this->user_account_id,
                fn () => $this->arrival_confirmation_code,
            ),
            'arrival_confirmation_code_generated_at' => $this->when(
                $request->user()?->id === $this->user_account_id,
                fn () => $this->arrival_confirmation_code_generated_at,
            ),
            'started_at' => $this->started_at,
            'ended_at' => $this->ended_at,
            'service_completion_reported_at' => $this->service_completion_reported_at,
            'completed_at' => $this->completed_at,
            'canceled_at' => $this->canceled_at,
            'interrupted_at' => $this->interrupted_at,
            'cancel_reason_code' => $this->cancel_reason_code,
            'interruption_reason_code' => $this->interruption_reason_code,
            'cancel_reason_note' => $this->cancel_reason_note_encrypted
                ? rescue(fn () => Crypt::decryptString($this->cancel_reason_note_encrypted), null, false)
                : null,
            'canceled_by_role' => $this->canceledByRole(),
            'canceled_by_profile' => $this->canceledBy && in_array($this->canceledByRole(), ['user', 'therapist'], true)
                ? app(ParticipantPresenter::class)->present($this->canceledBy, $this->canceledByRole()) : null,
            'block_cancellation' => DB::table('block_booking_actions')->where('booking_id', $this->id)->first(['status', 'completed_at']),
            'total_amount' => $this->total_amount,
            'therapist_net_amount' => $this->therapist_net_amount,
            'platform_fee_amount' => $this->platform_fee_amount,
            'matching_fee_amount' => $this->matching_fee_amount,
            'settlement_total_amount' => $this->settlement_total_amount,
            'settlement_therapist_net_amount' => $this->settlement_therapist_net_amount,
            'settlement_platform_fee_amount' => $this->settlement_platform_fee_amount,
            'settlement_matching_fee_amount' => $this->settlement_matching_fee_amount,
            'uncaptured_extension_amount' => $this->uncaptured_extension_amount,
            'counterparty' => $this->counterparty($request),
            'therapist_profile' => $this->therapistProfileSummary(),
            'therapist_menu' => $this->therapistMenuSummary(),
            'service_address' => $this->when($this->relationLoaded('serviceAddress'), function () use ($request) {
                $address = $this->resource->meetingAddress();
                if (! $address) {
                    return null;
                }

                return $this->resource->canViewFullServiceAddress($request->user()?->id)
                    ? new ServiceAddressResource($address)
                    : new ServiceAreaResource($address);
            }),
            'current_quote' => $this->whenLoaded('currentQuote', fn () => new BookingQuoteResource($this->currentQuote)),
            'current_payment_intent' => $this->whenLoaded('currentPaymentIntent', fn () => $this->currentPaymentIntent
                ? new PaymentIntentResource($this->currentPaymentIntent)
                : null),
            'refund_breakdown' => $this->whenLoaded('refunds', fn () => $this->refundBreakdown()),
            'refunds' => $this->whenLoaded('refunds', fn () => BookingRefundResource::collection($this->refunds)),
            'consents' => $this->whenLoaded('consents', fn () => BookingConsentResource::collection($this->consents)),
            'health_checks' => $this->whenLoaded('healthChecks', fn () => BookingHealthCheckResource::collection($this->healthChecks)),
            'message_thread' => $messageThread,
            'search_preview' => $this->whenHas('search_preview', fn () => $messageThread['can_view'] ? $this->search_preview : null),
            'unread_message_count' => $this->when(
                isset($this->unread_message_count),
                fn () => $messageThread['can_view'] ? $this->unread_message_count : 0
            ),
            'refund_count' => $this->when(isset($this->refunds_count), fn () => $this->refunds_count),
            'open_report_count' => $this->when(isset($this->open_report_count), fn () => $this->open_report_count),
            'latest_message_sent_at' => $this->when(
                isset($this->latest_message_sent_at),
                fn () => $messageThread['can_view'] ? $this->latest_message_sent_at : null,
            ),
            'latest_incoming_message_sent_at' => $this->when(
                isset($this->latest_incoming_message_sent_at),
                fn () => $messageThread['can_view'] ? $this->latest_incoming_message_sent_at : null,
            ),
            'latest_message_summary' => $this->whenLoaded(
                'latestMessage',
                fn () => $messageThread['can_view'] ? $this->latestMessageSummary() : null
            ),
            'created_at' => $this->created_at,
        ];
    }

    private function latestMessageSummary(): ?array
    {
        if (! $this->latestMessage) {
            return null;
        }

        $message = $this->latestMessage;
        $isDeletedImage = $message->message_type === BookingMessage::TYPE_IMAGE
            && ! $message->attachment_storage_key_encrypted;

        return [
            'message_type' => $message->message_type,
            'excerpt' => match ($message->message_type) {
                BookingMessage::TYPE_IMAGE => $isDeletedImage
                    ? '削除済みの画像メッセージ'
                    : '画像が送信されました。',
                default => $this->messageTextExcerpt($message),
            },
            'sent_at' => $message->sent_at,
            'sender_role' => match ($message->sender_account_id) {
                $this->user_account_id => 'user',
                $this->therapist_account_id => 'therapist',
                default => null,
            },
            'is_deleted' => $isDeletedImage,
        ];
    }

    private function therapistProfileSummary(): ?array
    {
        if ($this->therapistAccount?->withdrawn_at || $this->therapistAccount?->status === 'withdrawn') {
            return ['public_id' => null, 'public_name' => '退会済み'];
        }
        if ($this->relationLoaded('therapistProfile') && $this->therapistProfile) {
            return [
                'public_id' => $this->therapistProfile->public_id,
                'public_name' => $this->therapistProfile->public_name,
            ];
        }

        $publicId = data_get($this->therapist_snapshot_json, 'therapist_profile_public_id');
        $publicName = data_get($this->therapist_snapshot_json, 'therapist_public_name');

        if (! $publicId && ! $publicName) {
            return null;
        }

        return [
            'public_id' => $publicId,
            'public_name' => $publicName,
        ];
    }

    private function therapistMenuSummary(): ?array
    {
        if ($this->relationLoaded('therapistMenu') && $this->therapistMenu) {
            return [
                'public_id' => $this->therapistMenu->public_id,
                'name' => $this->therapistMenu->name,
                'duration_minutes' => $this->therapistMenu->duration_minutes,
                'minimum_duration_minutes' => $this->therapistMenu->minimum_duration_minutes,
                'duration_step_minutes' => $this->therapistMenu->duration_step_minutes,
                'base_price_amount' => $this->therapistMenu->base_price_amount,
                'hourly_rate_amount' => $this->therapistMenu->hourly_rate_amount,
                'is_free' => (bool) $this->therapistMenu->is_free,
            ];
        }

        $publicId = data_get($this->therapist_snapshot_json, 'menu_public_id');
        $name = data_get($this->therapist_snapshot_json, 'menu_name');

        if (! $publicId && ! $name) {
            return null;
        }

        return [
            'public_id' => $publicId,
            'name' => $name,
            'duration_minutes' => $this->duration_minutes,
            'minimum_duration_minutes' => data_get($this->therapist_snapshot_json, 'menu_minimum_duration_minutes', $this->duration_minutes),
            'duration_step_minutes' => data_get($this->therapist_snapshot_json, 'menu_duration_step_minutes'),
            'base_price_amount' => data_get($this->therapist_snapshot_json, 'menu_base_price_amount'),
            'hourly_rate_amount' => data_get($this->therapist_snapshot_json, 'menu_hourly_rate_amount'),
            'is_free' => (bool) data_get($this->therapist_snapshot_json, 'menu_is_free', false),
        ];
    }

    private function messageTextExcerpt(BookingMessage $message): string
    {
        $body = rescue(
            fn () => Crypt::decryptString($message->body_encrypted),
            '',
            false,
        );
        $normalized = trim(preg_replace('/\s+/u', ' ', $body) ?? '');

        if ($normalized === '') {
            return 'メッセージが送信されました。';
        }

        return Str::limit($normalized, 120);
    }

    private function counterparty(Request $request): ?array
    {
        $viewer = $request->user();
        if (! $viewer || ! in_array($viewer->id, [$this->user_account_id, $this->therapist_account_id], true)) {
            return null;
        }
        $role = $viewer->id === $this->user_account_id ? 'therapist' : 'user';
        $account = $role === 'therapist' ? $this->therapistAccount : $this->userAccount;
        if (! $account) {
            return null;
        }

        return [
            ...app(ParticipantPresenter::class)->present($account, $role),
            'therapist_profile_public_id' => $role === 'therapist' ? $this->therapistProfile?->public_id : null,
            'user_profile' => $role === 'user' ? $this->counterpartyUserProfile() : null,
        ];
    }

    private function counterpartyUserProfile(): ?array
    {
        if ($this->userAccount?->withdrawn_at || $this->userAccount?->status === 'withdrawn') {
            return null;
        }
        if (! $this->relationLoaded('userAccount') || ! $this->userAccount || ! $this->userAccount->relationLoaded('userProfile')) {
            return null;
        }

        $profile = $this->userAccount->userProfile;

        if (! $profile) {
            return null;
        }

        $canDiscloseSensitiveProfile = $profile->disclose_sensitive_profile_to_therapist;
        $latestIdentityVerification = $this->userAccount->relationLoaded('latestIdentityVerification')
            ? $this->userAccount->latestIdentityVerification
            : null;

        return [
            'profile_status' => $profile->profile_status,
            'identity_verified' => $latestIdentityVerification?->status === 'approved',
            'age_verified' => (bool) $latestIdentityVerification?->is_age_verified,
            'age_range' => $profile->age_range,
            'body_type' => $profile->body_type,
            'height_cm' => $profile->height_cm,
            'weight_range' => $profile->weight_range,
            'disclose_sensitive_profile_to_therapist' => $canDiscloseSensitiveProfile,
            'preferences' => $canDiscloseSensitiveProfile ? $profile->preferences_json : null,
            'touch_ng' => $canDiscloseSensitiveProfile ? $profile->touch_ng_json : null,
            'health_notes' => $canDiscloseSensitiveProfile && $profile->health_notes_encrypted
                ? rescue(fn () => Crypt::decryptString($profile->health_notes_encrypted), null, false)
                : null,
            'sexual_orientation' => $canDiscloseSensitiveProfile ? $profile->sexual_orientation : null,
            'gender_identity' => $canDiscloseSensitiveProfile ? $profile->gender_identity : null,
        ];
    }

    private function canceledByRole(): ?string
    {
        if ($this->canceled_by_account_id === null) {
            return null;
        }

        return match ($this->canceled_by_account_id) {
            $this->user_account_id => 'user',
            $this->therapist_account_id => 'therapist',
            default => 'admin',
        };
    }

    private function refundBreakdown(): array
    {
        return [
            'refund_count' => $this->refunds->count(),
            'auto_refund_count' => $this->refunds
                ->where('reason_code', Refund::REASON_CODE_BOOKING_CANCELLATION_AUTO)
                ->count(),
            'requested_amount_total' => (int) $this->refunds->sum('requested_amount'),
            'approved_amount_total' => (int) $this->refunds
                ->sum(fn (Refund $refund) => $refund->approved_amount ?? 0),
            'processed_amount_total' => (int) $this->refunds
                ->sum(fn (Refund $refund) => $refund->status === Refund::STATUS_PROCESSED
                    ? ($refund->approved_amount ?? $refund->requested_amount ?? 0)
                    : 0),
        ];
    }
}
