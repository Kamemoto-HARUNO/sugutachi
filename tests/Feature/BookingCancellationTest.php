<?php

namespace Tests\Feature;

use App\Contracts\Payments\CreatedPaymentIntent;
use App\Contracts\Payments\CreatedRefund;
use App\Contracts\Payments\PaymentIntentGateway;
use App\Contracts\Payments\PaymentStateGateway;
use App\Contracts\Payments\RefundGateway;
use App\Models\Account;
use App\Models\AppNotification;
use App\Models\Booking;
use App\Models\BookingQuote;
use App\Models\PaymentIntent;
use App\Models\Refund;
use App\Models\ServiceAddress;
use App\Models\StripeConnectedAccount;
use App\Models\TherapistMenu;
use App\Models\TherapistProfile;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Stripe\ApiRequestor;
use Stripe\HttpClient\ClientInterface;
use Stripe\HttpClient\CurlClient;
use Tests\TestCase;

class BookingCancellationTest extends TestCase
{
    use RefreshDatabase;

    public function test_user_can_preview_and_cancel_before_acceptance_for_free(): void
    {
        $gatewayState = $this->bindPaymentGateways();

        [$user, , $booking, $paymentIntent] = $this->createBookingFixture(
            Booking::STATUS_REQUESTED,
            withPaymentIntent: true,
        );

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel-preview")
            ->assertOk()
            ->assertJsonPath('data.cancel_fee_amount', 0)
            ->assertJsonPath('data.refund_amount', 12300)
            ->assertJsonPath('data.policy_code', 'before_acceptance_free')
            ->assertJsonPath('data.payment_action', 'void_authorization');

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel", [
                'reason_code' => 'user_schedule_changed',
                'expected_cancel_fee_amount' => 0,
                'expected_refund_amount' => 12300,
            ])
            ->assertOk()
            ->assertJsonPath('data.booking.status', Booking::STATUS_CANCELED)
            ->assertJsonPath('data.booking.cancel_reason_code', 'user_schedule_changed')
            ->assertJsonPath('data.cancellation.cancel_fee_amount', 0);

        $this->assertDatabaseHas('bookings', [
            'id' => $booking->id,
            'status' => Booking::STATUS_CANCELED,
            'cancel_reason_code' => 'user_schedule_changed',
        ]);
        $this->assertDatabaseHas('therapist_profiles', [
            'id' => $booking->therapist_profile_id,
            'therapist_cancellation_count' => 0,
        ]);
        $this->assertDatabaseHas('payment_intents', [
            'id' => $paymentIntent->id,
            'status' => PaymentIntent::STRIPE_STATUS_CANCELED,
            'last_stripe_event_id' => 'system.user_booking_canceled',
        ]);
        $this->assertDatabaseHas('booking_status_logs', [
            'booking_id' => $booking->id,
            'from_status' => Booking::STATUS_REQUESTED,
            'to_status' => Booking::STATUS_CANCELED,
            'actor_role' => 'user',
            'reason_code' => 'user_schedule_changed',
        ]);
        $this->assertSame([$paymentIntent->stripe_payment_intent_id], $gatewayState->canceledStripeIds);
        $this->assertSame([], $gatewayState->capturedStripeIds);
        $this->assertSame([], $gatewayState->refundCalls);
    }

    public function test_cancellation_requires_reconfirmation_when_the_fee_changes_after_preview(): void
    {
        $gateway = $this->bindPaymentGateways();
        [$user, , $booking] = $this->createBookingFixture(
            status: Booking::STATUS_ACCEPTED,
            scheduledStartAt: now()->addHours(4),
            withPaymentIntent: true,
        );
        $this->withToken($user->createToken('api')->plainTextToken);
        $path = "/api/bookings/{$booking->public_id}";
        $preview = $this->postJson($path.'/cancel-preview')->assertOk()->json('data');
        $this->travel(61)->minutes();
        $this->postJson($path.'/cancel', [
            'reason_code' => 'schedule_conflict',
            'expected_cancel_fee_amount' => $preview['cancel_fee_amount'],
            'expected_refund_amount' => $preview['refund_amount'],
        ])->assertConflict();

        $this->assertSame(Booking::STATUS_ACCEPTED, $booking->refresh()->status);
        $this->assertSame([], $gateway->capturedStripeIds);
        $this->assertSame([], $gateway->refundCalls);
        $this->postJson($path.'/cancel', [
            'reason_code' => 'schedule_conflict',
            'expected_cancel_fee_amount' => 12300,
            'expected_refund_amount' => 0,
        ])->assertOk()->assertJsonPath('data.cancellation.cancel_fee_amount', 12300);
    }

    public function test_user_cancel_within_24_hours_calculates_half_service_fee_plus_matching_fee(): void
    {
        $gatewayState = $this->bindPaymentGateways();

        [$user, $therapist, $booking, $paymentIntent] = $this->createBookingFixture(
            status: Booking::STATUS_ACCEPTED,
            scheduledStartAt: now()->addHours(4),
            withPaymentIntent: true,
        );

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel-preview")
            ->assertOk()
            ->assertJsonPath('data.cancel_fee_amount', 6300)
            ->assertJsonPath('data.refund_amount', 6000)
            ->assertJsonPath('data.policy_code', 'within_24_hours_half')
            ->assertJsonPath('data.payment_action', 'capture_cancel_fee_and_refund_remaining');

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel", [
                'reason_code' => 'user_schedule_changed',
            ])
            ->assertOk()
            ->assertJsonPath('data.booking.status', Booking::STATUS_CANCELED)
            ->assertJsonPath('data.booking.canceled_by_role', 'user')
            ->assertJsonPath('data.booking.canceled_by_profile.public_id', $user->userProfile->public_id)
            ->assertJsonPath('data.booking.current_payment_intent.status', PaymentIntent::STRIPE_STATUS_SUCCEEDED)
            ->assertJsonPath('data.booking.refund_breakdown.refund_count', 1)
            ->assertJsonPath('data.booking.refund_breakdown.auto_refund_count', 1)
            ->assertJsonPath('data.booking.refund_breakdown.processed_amount_total', 6000)
            ->assertJsonPath('data.booking.refunds.0.reason_code', Refund::REASON_CODE_BOOKING_CANCELLATION_AUTO)
            ->assertJsonPath('data.booking.refunds.0.is_auto', true)
            ->assertJsonPath('data.cancellation.cancel_fee_amount', 6300)
            ->assertJsonPath('data.cancellation.refund_amount', 6000);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/bookings/{$booking->public_id}")
            ->assertOk()
            ->assertJsonPath('data.current_payment_intent.status', PaymentIntent::STRIPE_STATUS_SUCCEEDED)
            ->assertJsonPath('data.refund_breakdown.refund_count', 1)
            ->assertJsonPath('data.refund_breakdown.processed_amount_total', 6000)
            ->assertJsonPath('data.refunds.0.reason_code', Refund::REASON_CODE_BOOKING_CANCELLATION_AUTO);

        $this->assertDatabaseHas('payment_intents', [
            'id' => $paymentIntent->id,
            'status' => PaymentIntent::STRIPE_STATUS_SUCCEEDED,
            'last_stripe_event_id' => 'system.booking_cancellation_captured',
        ]);
        $this->assertDatabaseHas('refunds', [
            'booking_id' => $booking->id,
            'payment_intent_id' => $paymentIntent->id,
            'status' => Refund::STATUS_PROCESSED,
            'reason_code' => 'booking_cancellation_auto',
            'requested_amount' => 6000,
            'approved_amount' => 6000,
            'stripe_refund_id' => 're_'.$booking->public_id,
        ]);
        $this->assertSame(12300, $gatewayState->captureAmount);
        $this->assertSame([$paymentIntent->stripe_payment_intent_id], $gatewayState->capturedStripeIds);
        $this->assertSame([], $gatewayState->canceledStripeIds);
        $this->assertSame([
            [
                'payment_intent_id' => $paymentIntent->stripe_payment_intent_id,
                'amount' => 6000,
            ],
        ], $gatewayState->refundCalls);

        $this->assertDatabaseHas('notifications', [
            'account_id' => $therapist->id,
            'notification_type' => 'booking_canceled',
            'channel' => 'in_app',
            'status' => 'sent',
        ]);
        $this->assertDatabaseHas('notifications', [
            'account_id' => $user->id,
            'notification_type' => 'booking_refunded',
            'channel' => 'in_app',
            'status' => 'sent',
        ]);

        $cancellationNotification = AppNotification::query()
            ->where('account_id', $therapist->id)
            ->where('notification_type', 'booking_canceled')
            ->firstOrFail();

        $this->assertSame($booking->public_id, data_get($cancellationNotification->data_json, 'booking_public_id'));
        $this->assertSame('user_schedule_changed', data_get($cancellationNotification->data_json, 'reason_code'));
        $this->assertSame('user', data_get($cancellationNotification->data_json, 'canceled_by_role'));

        $refundNotification = AppNotification::query()
            ->where('account_id', $user->id)
            ->where('notification_type', 'booking_refunded')
            ->firstOrFail();

        $this->assertSame($booking->public_id, data_get($refundNotification->data_json, 'booking_public_id'));
        $this->assertSame(6000, data_get($refundNotification->data_json, 'approved_amount'));
        $this->assertSame('processed', data_get($refundNotification->data_json, 'refund_status'));
        $this->assertTrue((bool) data_get($refundNotification->data_json, 'is_auto'));
    }

    public function test_user_cancel_within_3_hours_captures_full_amount_without_refund(): void
    {
        $gatewayState = $this->bindPaymentGateways();

        [$user, , $booking, $paymentIntent] = $this->createBookingFixture(
            status: Booking::STATUS_ACCEPTED,
            scheduledStartAt: now()->addHours(2),
            withPaymentIntent: true,
        );

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel", [
                'reason_code' => 'user_schedule_changed',
            ])
            ->assertOk()
            ->assertJsonPath('data.booking.status', Booking::STATUS_CANCELED)
            ->assertJsonPath('data.cancellation.cancel_fee_amount', 12300)
            ->assertJsonPath('data.cancellation.refund_amount', 0)
            ->assertJsonPath('data.cancellation.payment_action', 'capture_full_amount');

        $this->assertDatabaseHas('payment_intents', [
            'id' => $paymentIntent->id,
            'status' => PaymentIntent::STRIPE_STATUS_SUCCEEDED,
            'last_stripe_event_id' => 'system.booking_cancellation_captured',
        ]);
        $this->assertDatabaseMissing('refunds', [
            'booking_id' => $booking->id,
        ]);
        $this->assertSame(12300, $gatewayState->captureAmount);
        $this->assertSame([$paymentIntent->stripe_payment_intent_id], $gatewayState->capturedStripeIds);
        $this->assertSame([], $gatewayState->canceledStripeIds);
        $this->assertSame([], $gatewayState->refundCalls);
    }

    public function test_therapist_cancel_after_acceptance_is_full_refund(): void
    {
        $gatewayState = $this->bindPaymentGateways();

        [$user, $therapist, $booking, $paymentIntent] = $this->createBookingFixture(
            status: Booking::STATUS_ACCEPTED,
            scheduledStartAt: now()->addHours(2),
            withPaymentIntent: true,
        );

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel-preview")
            ->assertOk()
            ->assertJsonPath('data.cancel_fee_amount', 0)
            ->assertJsonPath('data.refund_amount', 12300)
            ->assertJsonPath('data.policy_code', 'therapist_cancel_full_refund');

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel", [
                'reason_code' => 'therapist_unavailable',
                'reason_note' => '急な体調不良のため、本日のご案内が難しくなりました。',
            ])
            ->assertOk()
            ->assertJsonPath('data.booking.status', Booking::STATUS_CANCELED)
            ->assertJsonPath('data.booking.cancel_reason_code', 'therapist_unavailable')
            ->assertJsonPath('data.booking.cancel_reason_note', '急な体調不良のため、本日のご案内が難しくなりました。')
            ->assertJsonPath('data.booking.canceled_by_role', 'therapist')
            ->assertJsonPath('data.booking.canceled_by_profile.public_id', $therapist->therapistProfile->public_id)
            ->assertJsonPath('data.booking.current_payment_intent.status', PaymentIntent::STRIPE_STATUS_CANCELED)
            ->assertJsonPath('data.booking.refund_breakdown.refund_count', 0);

        $this->assertDatabaseHas('therapist_profiles', [
            'id' => $booking->therapist_profile_id,
            'therapist_cancellation_count' => 1,
        ]);
        $this->assertDatabaseHas('payment_intents', [
            'id' => $paymentIntent->id,
            'status' => PaymentIntent::STRIPE_STATUS_CANCELED,
            'last_stripe_event_id' => 'system.therapist_booking_canceled',
        ]);
        $this->assertSame([$paymentIntent->stripe_payment_intent_id], $gatewayState->canceledStripeIds);
        $this->assertSame([], $gatewayState->capturedStripeIds);
        $this->assertSame([], $gatewayState->refundCalls);

        $booking->refresh();
        $this->assertSame(
            '急な体調不良のため、本日のご案内が難しくなりました。',
            Crypt::decryptString($booking->cancel_reason_note_encrypted),
        );
        $this->assertDatabaseHas('notifications', [
            'account_id' => $user->id,
            'notification_type' => 'booking_canceled',
            'channel' => 'in_app',
            'status' => 'sent',
        ]);

        $notification = AppNotification::query()
            ->where('account_id', $user->id)
            ->where('notification_type', 'booking_canceled')
            ->firstOrFail();

        $this->assertSame($booking->public_id, data_get($notification->data_json, 'booking_public_id'));
        $this->assertSame('therapist_unavailable', data_get($notification->data_json, 'reason_code'));
        $this->assertSame('therapist', data_get($notification->data_json, 'canceled_by_role'));
        $this->assertSame(
            '急な体調不良のため、本日のご案内が難しくなりました。',
            data_get($notification->data_json, 'reason_note'),
        );

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/bookings/{$booking->public_id}")
            ->assertOk()
            ->assertJsonPath('data.cancel_reason_note', '急な体調不良のため、本日のご案内が難しくなりました。')
            ->assertJsonPath('data.canceled_by_role', 'therapist')
            ->assertJsonPath('data.canceled_by_profile.public_id', $therapist->therapistProfile->public_id)
            ->assertJsonPath('data.current_payment_intent.status', PaymentIntent::STRIPE_STATUS_CANCELED)
            ->assertJsonPath('data.refund_breakdown.refund_count', 0);
    }

    public function test_paid_therapist_cancellation_refunds_the_remaining_balance_once_without_recapture(): void
    {
        $gateway = $this->bindPaymentGateways();
        [, $therapist, $booking, $payment] = $this->createBookingFixture(Booking::STATUS_ACCEPTED, now()->addHour(), true);
        $payment->update(['status' => PaymentIntent::STRIPE_STATUS_SUCCEEDED, 'amount' => 24300, 'captured_at' => now()]);
        $states = $this->createMock(PaymentStateGateway::class);
        $states->expects($this->exactly(3))->method('retrieve')->willReturnOnConsecutiveCalls(
            ['status' => 'succeeded', 'refundable_amount' => 12300],
            ['status' => 'succeeded', 'refundable_amount' => 10300],
            ['status' => 'succeeded', 'refundable_amount' => 10300],
        );
        $this->app->instance(PaymentStateGateway::class, $states);
        $this->withToken($therapist->createToken('api')->plainTextToken);
        $url = "/api/bookings/{$booking->public_id}/cancel";
        $this->postJson($url.'-preview')->assertOk()
            ->assertJsonPath('data.payment_action', 'refund_full_amount')
            ->assertJsonPath('data.refund_amount', 12300);
        $body = ['reason_code' => 'health_issue', 'reason_note' => '体調不良です。', 'expected_cancel_fee_amount' => 0];
        $this->postJson($url, $body + ['expected_refund_amount' => 12300])->assertConflict();
        $this->assertSame(Booking::STATUS_ACCEPTED, $booking->refresh()->status);
        $this->assertSame([], $gateway->refundCalls);
        $this->postJson($url, $body + ['expected_refund_amount' => 10300])->assertOk()
            ->assertJsonPath('data.booking.status', Booking::STATUS_CANCELED)
            ->assertJsonPath('data.booking.refund_breakdown.processed_amount_total', 10300);
        $this->postJson($url, $body)->assertConflict();
        $this->assertSame([['payment_intent_id' => $payment->stripe_payment_intent_id, 'amount' => 10300]], $gateway->refundCalls);
        $this->assertSame([], $gateway->capturedStripeIds);
        $this->assertSame([], $gateway->canceledStripeIds);
    }

    public function test_paid_destination_charge_refunds_and_reverses_the_transfer_only_after_reconfirmation(): void
    {
        [, $therapist, $booking, $payment] = $this->createBookingFixture(Booking::STATUS_ACCEPTED, now()->addHour(), true);
        $account = StripeConnectedAccount::create([
            'account_id' => $therapist->id, 'therapist_profile_id' => $booking->therapist_profile_id,
            'stripe_account_id' => 'acct_cancel_fixture',
        ]);
        $payment->update(['status' => 'succeeded', 'stripe_connected_account_id' => $account->id]);
        config(['services.stripe.secret' => 'test_fixture_only', 'services.stripe.local_simulation' => false]);
        $client = $this->createMock(ClientInterface::class);
        $client->expects($this->exactly(3))->method('request')->willReturnCallback(function ($method, $url, $headers, $params) use ($payment): array {
            if ($method === 'get') {
                $this->assertStringEndsWith('/v1/payment_intents/'.$payment->stripe_payment_intent_id, $url);
                return [json_encode(['object' => 'payment_intent', 'id' => $payment->stripe_payment_intent_id,
                    'status' => 'succeeded', 'amount_received' => 12300, 'latest_charge' => ['object' => 'charge', 'amount_refunded' => 0]]), 200, []];
            }
            $this->assertStringEndsWith('/v1/refunds', $url);
            $this->assertSame(12300, $params['amount']);
            $this->assertSame('true', $params['reverse_transfer']);
            $this->assertSame('true', $params['refund_application_fee']);

            return [json_encode(['object' => 'refund', 'id' => 're_fixture', 'status' => 'succeeded']), 200, []];
        });
        ApiRequestor::setHttpClient($client);
        try {
            $this->withToken($therapist->createToken('api')->plainTextToken);
            $url = "/api/bookings/{$booking->public_id}/cancel";
            $body = ['reason_code' => 'other', 'reason_note' => '対応できません。', 'expected_cancel_fee_amount' => 0, 'expected_refund_amount' => 12300];
            $this->postJson($url, $body + ['expected_payment_action' => 'void_authorization'])->assertConflict();
            $this->assertSame(Booking::STATUS_ACCEPTED, $booking->refresh()->status);
            $this->postJson($url, $body + ['expected_payment_action' => 'refund_full_amount'])->assertOk()
                ->assertJsonPath('data.booking.refund_breakdown.processed_amount_total', 12300);
        } finally {
            ApiRequestor::setHttpClient(CurlClient::instance());
        }
    }

    public function test_therapist_cannot_cancel_before_acceptance(): void
    {
        [, $therapist, $booking] = $this->createBookingFixture(Booking::STATUS_REQUESTED);

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel-preview")
            ->assertConflict();

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel", [
                'reason_code' => 'therapist_unavailable',
            ])
            ->assertConflict();

        $this->assertDatabaseHas('therapist_profiles', [
            'id' => $booking->therapist_profile_id,
            'therapist_cancellation_count' => 0,
        ]);
    }

    public function test_therapist_cancel_requires_reason_note(): void
    {
        [, $therapist, $booking] = $this->createBookingFixture(
            status: Booking::STATUS_ACCEPTED,
            scheduledStartAt: now()->addHours(2),
        );

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel", [
                'reason_code' => 'therapist_unavailable',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['reason_note']);
    }

    public function test_completed_booking_cannot_be_canceled(): void
    {
        [$user, , $booking] = $this->createBookingFixture(Booking::STATUS_COMPLETED);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/bookings/{$booking->public_id}/cancel-preview")
            ->assertConflict();
    }

    private function createBookingFixture(
        string $status,
        mixed $scheduledStartAt = null,
        bool $withPaymentIntent = false,
    ): array {
        $user = Account::factory()->create(['public_id' => 'acc_user_cancel']);
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        $therapist = Account::factory()->create(['public_id' => 'acc_therapist_cancel']);

        $therapistProfile = TherapistProfile::create([
            'account_id' => $therapist->id,
            'public_id' => 'thp_cancel',
            'public_name' => 'Cancel Therapist',
            'profile_status' => 'approved',
        ]);

        $menu = TherapistMenu::create([
            'public_id' => 'menu_cancel_60',
            'therapist_profile_id' => $therapistProfile->id,
            'name' => 'Body care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
        ]);

        $address = ServiceAddress::create([
            'public_id' => 'addr_cancel',
            'account_id' => $user->id,
            'place_type' => 'hotel',
            'address_line_encrypted' => 'encrypted-address',
            'lat' => '35.6812360',
            'lng' => '139.7671250',
        ]);

        $booking = Booking::create([
            'public_id' => 'book_cancel',
            'user_account_id' => $user->id,
            'therapist_account_id' => $therapist->id,
            'therapist_profile_id' => $therapistProfile->id,
            'therapist_menu_id' => $menu->id,
            'service_address_id' => $address->id,
            'status' => $status,
            'duration_minutes' => 60,
            'scheduled_start_at' => $scheduledStartAt,
            'request_expires_at' => $status === Booking::STATUS_REQUESTED ? now()->addMinutes(10) : null,
            'total_amount' => 12300,
            'therapist_net_amount' => 10800,
            'platform_fee_amount' => 1200,
            'matching_fee_amount' => 300,
        ]);

        $paymentIntent = $withPaymentIntent
            ? PaymentIntent::create([
                'booking_id' => $booking->id,
                'payer_account_id' => $user->id,
                'stripe_payment_intent_id' => 'pi_'.$booking->public_id,
                'status' => PaymentIntent::STRIPE_STATUS_REQUIRES_CAPTURE,
                'capture_method' => 'manual',
                'currency' => 'jpy',
                'amount' => 12300,
                'application_fee_amount' => 1500,
                'transfer_amount' => 10800,
                'is_current' => true,
                'authorized_at' => now()->subMinute(),
            ])
            : null;

        return [$user, $therapist, $booking, $paymentIntent];
    }

    private function bindPaymentGateways(): object
    {
        $gatewayState = (object) [
            'canceledStripeIds' => [],
            'capturedStripeIds' => [],
            'refundCalls' => [],
        ];

        $this->app->bind(PaymentIntentGateway::class, fn () => new class($gatewayState) implements PaymentIntentGateway
        {
            public function __construct(
                private readonly object $gatewayState,
            ) {}

            public function create(
                Booking $booking,
                BookingQuote $quote,
                ?StripeConnectedAccount $connectedAccount = null,
            ): CreatedPaymentIntent {
                return new CreatedPaymentIntent(
                    id: 'pi_unused_'.$booking->public_id,
                    clientSecret: null,
                    status: 'requires_payment_method',
                );
            }

            public function capture(
                PaymentIntent $paymentIntent,
                ?int $amountToCapture = null,
                ?int $applicationFeeAmount = null,
                ?int $transferAmount = null,
            ): string {
                $this->gatewayState->captureAmount = $amountToCapture;
                $this->gatewayState->capturedStripeIds[] = $paymentIntent->stripe_payment_intent_id;

                return PaymentIntent::STRIPE_STATUS_SUCCEEDED;
            }

            public function cancel(PaymentIntent $paymentIntent): string
            {
                $this->gatewayState->canceledStripeIds[] = $paymentIntent->stripe_payment_intent_id;

                return PaymentIntent::STRIPE_STATUS_CANCELED;
            }
        });

        $this->app->bind(RefundGateway::class, fn () => new class($gatewayState) implements RefundGateway
        {
            public function __construct(
                private readonly object $gatewayState,
            ) {}

            public function create(Refund $refund, PaymentIntent $paymentIntent, int $amount): CreatedRefund
            {
                $this->gatewayState->refundCalls[] = [
                    'payment_intent_id' => $paymentIntent->stripe_payment_intent_id,
                    'amount' => $amount,
                ];

                return new CreatedRefund(
                    id: 're_'.$refund->booking->public_id,
                    status: 'succeeded',
                );
            }
        });

        return $gatewayState;
    }
}
