<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\AppNotification;
use App\Models\Booking;
use App\Models\PaymentIntent;
use App\Models\Refund;
use App\Models\ServiceAddress;
use App\Models\TherapistMenu;
use App\Models\TherapistProfile;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class RefundRequestTest extends TestCase
{
    use RefreshDatabase;

    public function test_user_can_create_refund_request_for_completed_booking(): void
    {
        $admin = Account::factory()->create(['public_id' => 'acc_admin_refund_notice']);
        $admin->roleAssignments()->create([
            'role' => 'admin',
            'status' => 'active',
            'granted_at' => now(),
        ]);

        [$user, , $booking, $paymentIntent] = $this->createRefundFixture(Booking::STATUS_COMPLETED);

        $refundId = $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/refund-requests", [
                'reason_code' => 'service_issue',
                'detail' => 'The service ended early.',
                'requested_amount' => 5000,
            ])
            ->assertCreated()
            ->assertJsonPath('data.booking_public_id', $booking->public_id)
            ->assertJsonPath('data.status', Refund::STATUS_REQUESTED)
            ->assertJsonPath('data.reason_code', 'service_issue')
            ->assertJsonPath('data.requested_amount', 5000)
            ->json('data.public_id');

        $this->assertDatabaseHas('refunds', [
            'public_id' => $refundId,
            'booking_id' => $booking->id,
            'payment_intent_id' => $paymentIntent->id,
            'requested_by_account_id' => $user->id,
            'status' => Refund::STATUS_REQUESTED,
            'reason_code' => 'service_issue',
            'requested_amount' => 5000,
        ]);
        $this->assertDatabaseHas('notifications', [
            'account_id' => $admin->id,
            'notification_type' => 'refund_requested',
            'channel' => 'in_app',
            'status' => AppNotification::STATUS_SENT,
        ]);
    }

    public function test_therapist_can_list_and_show_refund_requests_but_cannot_create_them(): void
    {
        [$user, $therapist, $booking] = $this->createRefundFixture(Booking::STATUS_COMPLETED);

        $refund = Refund::create([
            'public_id' => 'ref_existing',
            'booking_id' => $booking->id,
            'requested_by_account_id' => $user->id,
            'status' => Refund::STATUS_REQUESTED,
            'reason_code' => 'service_issue',
            'requested_amount' => 5000,
        ]);

        $therapistToken = $therapist->createToken('api')->plainTextToken;

        $this->withToken($therapistToken)
            ->getJson("/api/bookings/{$booking->public_id}/refund-requests")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_id', $refund->public_id);

        $this->withToken($therapistToken)
            ->getJson("/api/refund-requests/{$refund->public_id}")
            ->assertOk()
            ->assertJsonPath('data.public_id', $refund->public_id);

        $this->withToken($therapistToken)
            ->postJson("/api/bookings/{$booking->public_id}/refund-requests", [
                'reason_code' => 'service_issue',
            ])
            ->assertNotFound();
    }

    public function test_refund_request_requires_refundable_booking_status(): void
    {
        [$user, , $booking] = $this->createRefundFixture(Booking::STATUS_ACCEPTED);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/refund-requests", [
                'reason_code' => 'service_issue',
            ])
            ->assertConflict();
    }

    public function test_free_booking_cannot_create_refund_request(): void
    {
        [$user, , $booking] = $this->createRefundFixture(Booking::STATUS_COMPLETED, freeBooking: true);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/refund-requests", [
                'reason_code' => 'service_issue',
            ])
            ->assertConflict()
            ->assertJsonPath('message', '無料予約では返金申請は利用できません。');
    }

    public function test_partial_refund_limits_new_requests_and_defaults_to_the_remaining_amount(): void
    {
        [$user, , $booking, $payment] = $this->createRefundFixture(Booking::STATUS_COMPLETED);
        $this->withToken($user->createToken('api')->plainTextToken);
        $path = "/api/bookings/{$booking->public_id}/refund-requests";
        $booking->refunds()->create([
            'public_id' => 'ref_partial',
            'requested_by_account_id' => $user->id,
            'payment_intent_id' => $payment->id,
            'reason_code' => 'service_issue',
            'status' => Refund::STATUS_PROCESSED,
            'requested_amount' => 8000,
            'approved_amount' => 6000,
            'processed_at' => now(),
        ]);

        $body = ['reason_code' => 'billing_issue'];
        $this->postJson($path, $body + ['requested_amount' => 12300])->assertConflict();
        $this->postJson($path, $body + ['requested_amount' => 6301])->assertConflict();
        $this->assertDatabaseCount('refunds', 1);
        $this->postJson($path, $body)->assertCreated()->assertJsonPath('data.requested_amount', 6300);
        $this->postJson($path, $body)->assertConflict();
        $last = $booking->refunds()->latest('id')->firstOrFail();
        $last->update(['status' => Refund::STATUS_APPROVED, 'approved_amount' => 6300]);
        $this->postJson($path, $body)->assertConflict();
        $last->update(['status' => Refund::STATUS_PROCESSED, 'processed_at' => now()]);
        $this->postJson($path, $body + ['requested_amount' => 1])->assertConflict();
        $this->assertDatabaseCount('refunds', 2);
    }

    public function test_cancel_before_payment_setup_cannot_create_a_refund_request(): void
    {
        [$user, , $booking, $payment] = $this->createRefundFixture(Booking::STATUS_PAYMENT_AUTHORIZING);
        $payment->delete();
        $this->withToken($user->createToken('api')->plainTextToken);
        $path = "/api/bookings/{$booking->public_id}";
        $this->postJson($path.'/cancel', [
            'reason_code' => 'other',
            'expected_cancel_fee_amount' => 0,
            'expected_refund_amount' => 12300,
        ])->assertOk()->assertJsonPath('data.booking.status', Booking::STATUS_CANCELED);
        $this->postJson($path.'/refund-requests', ['reason_code' => 'billing_issue'])->assertConflict();
        $this->assertDatabaseCount('refunds', 0);
    }

    public function test_only_a_settled_current_payment_is_refundable(): void
    {
        [$user, , $booking, $payment] = $this->createRefundFixture(Booking::STATUS_CANCELED);
        $this->withToken($user->createToken('api')->plainTextToken);
        $path = "/api/bookings/{$booking->public_id}/refund-requests";
        $body = ['reason_code' => 'billing_issue'];
        foreach ([PaymentIntent::STRIPE_STATUS_CANCELED, PaymentIntent::STRIPE_STATUS_REQUIRES_CAPTURE, 'processing'] as $status) {
            $payment->update(['status' => $status, 'captured_at' => null]);
            $this->postJson($path, $body)->assertConflict();
        }
        $payment->update(['status' => PaymentIntent::STRIPE_STATUS_SUCCEEDED, 'amount' => 7500, 'captured_at' => now()]);
        $this->postJson($path, $body + ['requested_amount' => 7501])->assertConflict();
        $this->postJson($path, $body + ['requested_amount' => 7500])->assertCreated();
        $this->assertDatabaseCount('refunds', 1);
    }

    private function createRefundFixture(string $status, bool $freeBooking = false): array
    {
        $user = Account::factory()->create(['public_id' => 'acc_user_refund']);
        $therapist = Account::factory()->create(['public_id' => 'acc_therapist_refund']);

        $therapistProfile = TherapistProfile::create([
            'account_id' => $therapist->id,
            'public_id' => 'thp_refund',
            'public_name' => 'Refund Therapist',
            'profile_status' => 'approved',
        ]);

        $menu = TherapistMenu::create([
            'public_id' => 'menu_refund_60',
            'therapist_profile_id' => $therapistProfile->id,
            'name' => 'Body care 60',
            'duration_minutes' => 60,
            'base_price_amount' => $freeBooking ? 0 : 12000,
            'is_free' => $freeBooking,
        ]);

        $address = ServiceAddress::create([
            'public_id' => 'addr_refund',
            'account_id' => $user->id,
            'place_type' => 'hotel',
            'address_line_encrypted' => 'encrypted-address',
            'lat' => '35.6812360',
            'lng' => '139.7671250',
        ]);

        $booking = Booking::create([
            'public_id' => 'book_refund',
            'user_account_id' => $user->id,
            'therapist_account_id' => $therapist->id,
            'therapist_profile_id' => $therapistProfile->id,
            'therapist_menu_id' => $menu->id,
            'service_address_id' => $address->id,
            'status' => $status,
            'duration_minutes' => 60,
            'total_amount' => $freeBooking ? 0 : 12300,
            'therapist_net_amount' => $freeBooking ? 0 : 10800,
            'platform_fee_amount' => $freeBooking ? 0 : 1200,
            'matching_fee_amount' => $freeBooking ? 0 : 300,
            'therapist_snapshot_json' => [
                'menu_is_free' => $freeBooking,
            ],
        ]);

        $paymentIntent = $freeBooking
            ? null
            : PaymentIntent::create([
                'booking_id' => $booking->id,
                'payer_account_id' => $user->id,
                'stripe_payment_intent_id' => 'pi_refund',
                'status' => PaymentIntent::STRIPE_STATUS_SUCCEEDED,
                'capture_method' => 'manual',
                'currency' => 'jpy',
                'amount' => 12300,
                'application_fee_amount' => 1500,
                'transfer_amount' => 10800,
                'is_current' => true,
                'captured_at' => now(),
            ]);

        return [$user, $therapist, $booking, $paymentIntent];
    }
}
