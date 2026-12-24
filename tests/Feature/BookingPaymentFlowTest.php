<?php

namespace Tests\Feature;

use App\Contracts\Payments\CreatedPaymentIntent;
use App\Contracts\Payments\PaymentIntentGateway;
use App\Models\Account;
use App\Models\Booking;
use App\Models\BookingQuote;
use App\Models\IdentityVerification;
use App\Models\PaymentIntent;
use App\Models\ServiceAddress;
use App\Models\StripeConnectedAccount;
use App\Models\TherapistMenu;
use App\Models\TherapistProfile;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Tests\Concerns\CreatesBlogReferral;
use Tests\TestCase;

class BookingPaymentFlowTest extends TestCase
{
    use CreatesBlogReferral;
    use RefreshDatabase;

    public function test_user_can_create_quote_booking_and_payment_intent(): void
    {
        $this->app->bind(PaymentIntentGateway::class, fn () => new class implements PaymentIntentGateway
        {
            public function create(
                Booking $booking,
                BookingQuote $quote,
                ?StripeConnectedAccount $connectedAccount = null
            ): CreatedPaymentIntent {
                return new CreatedPaymentIntent(
                    id: 'pi_test_'.$booking->public_id,
                    clientSecret: 'pi_test_secret_'.$booking->public_id,
                    status: 'requires_payment_method',
                );
            }

            public function capture(
                PaymentIntent $paymentIntent,
                ?int $amountToCapture = null,
                ?int $applicationFeeAmount = null,
                ?int $transferAmount = null,
            ): string {
                return PaymentIntent::STRIPE_STATUS_SUCCEEDED;
            }

            public function cancel(PaymentIntent $paymentIntent): string
            {
                return PaymentIntent::STRIPE_STATUS_CANCELED;
            }
        });

        [, , $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture();

        $quoteId = $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.amounts.base_amount', 12000)
            ->assertJsonPath('data.amounts.matching_fee_amount', 300)
            ->assertJsonPath('data.amounts.platform_fee_amount', 1200)
            ->assertJsonPath('data.amounts.therapist_net_amount', 10800)
            ->assertJsonPath('data.amounts.total_amount', 12300)
            ->assertJsonPath('meta.authorization_amount', 24300)
            ->assertJsonPath('data.walking_time_range', 'within_15_min')
            ->json('data.quote_id');

        $referral = $this->blogReferral();
        $bookingId = $this->withToken($userToken)
            ->postJson('/api/bookings', [
                'quote_id' => $quoteId,
            ], $referral)
            ->assertCreated()
            ->assertJsonPath('data.status', Booking::STATUS_PAYMENT_AUTHORIZING)
            ->assertJsonPath('data.total_amount', 12300)
            ->json('data.public_id');
        $this->assertDatabaseMissing('blog_daily_metrics', ['event' => 'requests']);

        $this->withToken($userToken)
            ->postJson("/api/bookings/{$bookingId}/payment-intents")
            ->assertCreated()
            ->assertJsonPath('data.stripe_payment_intent_id', 'pi_test_'.$bookingId)
            ->assertJsonPath('data.client_secret', 'pi_test_secret_'.$bookingId)
            ->assertJsonPath('data.amount', 24300)
            ->assertJsonPath('data.application_fee_amount', 0)
            ->assertJsonPath('data.transfer_amount', 0)
            ->assertJsonPath('data.capture_method', 'manual');

        $this->assertDatabaseHas('bookings', [
            'public_id' => $bookingId,
            'status' => Booking::STATUS_PAYMENT_AUTHORIZING,
            'total_amount' => 12300,
        ]);

        $this->assertDatabaseHas('payment_intents', [
            'stripe_payment_intent_id' => 'pi_test_'.$bookingId,
            'amount' => 24300,
            'application_fee_amount' => 0,
            'transfer_amount' => 0,
            'is_current' => true,
        ]);
    }

    public function test_quote_and_booking_require_therapist_to_remain_discoverable(): void
    {
        [$user, $therapist, $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture();

        $quoteId = $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertCreated()
            ->json('data.quote_id');

        $therapist->forceFill([
            'status' => Account::STATUS_SUSPENDED,
            'suspended_at' => now(),
            'suspension_reason' => 'policy_violation',
        ])->save();

        $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertNotFound();

        $this->withToken($userToken)
            ->postJson('/api/bookings', [
                'quote_id' => $quoteId,
            ])
            ->assertNotFound();

        $this->assertDatabaseMissing('bookings', [
            'current_quote_id' => BookingQuote::query()->where('public_id', $quoteId)->value('id'),
        ]);
    }

    public function test_on_demand_quote_is_rejected_when_therapist_is_offline(): void
    {
        [, , $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture();

        TherapistProfile::query()
            ->where('public_id', $therapistProfileId)
            ->update([
                'is_online' => false,
                'online_since' => null,
            ]);

        $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertNotFound();
    }

    public function test_quote_rejects_duration_shorter_than_menu_minimum(): void
    {
        [, , $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture();

        $menu = TherapistMenu::query()
            ->where('public_id', $therapistMenuId)
            ->firstOrFail();

        $menu->forceFill([
            'duration_minutes' => 90,
            'base_price_amount' => 18000,
        ])->save();

        $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['duration_minutes']);
    }

    public function test_quote_requires_user_identity_and_age_verification(): void
    {
        [, , $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture(userVerified: false);

        $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertStatus(422)
            ->assertJsonPath('message', '予約リクエストを送るには、本人確認・年齢確認の承認を完了してください。');
    }

    public function test_user_can_create_free_quote_and_booking_without_payment_intent(): void
    {
        [, , $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture();

        TherapistMenu::query()
            ->where('public_id', $therapistMenuId)
            ->update([
                'is_free' => true,
                'base_price_amount' => 0,
            ]);

        $quoteId = $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('data.is_free', true)
            ->assertJsonPath('data.amounts.base_amount', 0)
            ->assertJsonPath('data.amounts.matching_fee_amount', 0)
            ->assertJsonPath('data.amounts.platform_fee_amount', 0)
            ->assertJsonPath('data.amounts.total_amount', 0)
            ->assertJsonPath('meta.authorization_amount', 0)
            ->json('data.quote_id');

        $referral = $this->blogReferral();
        $bookingId = $this->withToken($userToken)
            ->postJson('/api/bookings', [
                'quote_id' => $quoteId,
            ], $referral)
            ->assertCreated()
            ->assertJsonPath('data.status', Booking::STATUS_REQUESTED)
            ->assertJsonPath('data.is_free_booking', true)
            ->assertJsonPath('data.total_amount', 0)
            ->json('data.public_id');
        $this->assertDatabaseHas('blog_daily_metrics', ['event' => 'requests', 'hits' => 1]);

        $this->assertDatabaseHas('bookings', [
            'public_id' => $bookingId,
            'status' => Booking::STATUS_REQUESTED,
            'total_amount' => 0,
            'therapist_net_amount' => 0,
            'platform_fee_amount' => 0,
            'matching_fee_amount' => 0,
        ]);

        $this->assertDatabaseMissing('payment_intents', [
            'booking_id' => Booking::query()->where('public_id', $bookingId)->value('id'),
        ]);
    }

    public function test_user_can_abandon_failed_payment_authorization_without_notifying_therapist(): void
    {
        $this->app->bind(PaymentIntentGateway::class, fn () => new class implements PaymentIntentGateway
        {
            public function create(
                Booking $booking,
                BookingQuote $quote,
                ?StripeConnectedAccount $connectedAccount = null
            ): CreatedPaymentIntent {
                return new CreatedPaymentIntent(
                    id: 'pi_test_'.$booking->public_id,
                    clientSecret: 'pi_test_secret_'.$booking->public_id,
                    status: 'requires_payment_method',
                );
            }

            public function capture(
                PaymentIntent $paymentIntent,
                ?int $amountToCapture = null,
                ?int $applicationFeeAmount = null,
                ?int $transferAmount = null,
            ): string {
                return PaymentIntent::STRIPE_STATUS_SUCCEEDED;
            }

            public function cancel(PaymentIntent $paymentIntent): string
            {
                return PaymentIntent::STRIPE_STATUS_CANCELED;
            }
        });

        [, $therapist, $userToken, $therapistProfileId, $therapistMenuId, $serviceAddressId] = $this->createBookableFixture();
        $therapistToken = $therapist->createToken('api')->plainTextToken;

        $quoteId = $this->withToken($userToken)
            ->postJson('/api/booking-quotes', [
                'therapist_profile_id' => $therapistProfileId,
                'therapist_menu_id' => $therapistMenuId,
                'service_address_id' => $serviceAddressId,
                'duration_minutes' => 60,
                'is_on_demand' => true,
            ])
            ->assertCreated()
            ->json('data.quote_id');

        $bookingId = $this->withToken($userToken)
            ->postJson('/api/bookings', [
                'quote_id' => $quoteId,
            ])
            ->assertCreated()
            ->json('data.public_id');

        $this->withToken($userToken)
            ->postJson("/api/bookings/{$bookingId}/payment-intents")
            ->assertCreated();

        $this->withToken($userToken)
            ->postJson("/api/bookings/{$bookingId}/payment-abandon")
            ->assertOk()
            ->assertJsonPath('data.status', Booking::STATUS_PAYMENT_CANCELED);

        $this->assertDatabaseHas('bookings', [
            'public_id' => $bookingId,
            'status' => Booking::STATUS_PAYMENT_CANCELED,
            'current_quote_id' => null,
            'cancel_reason_code' => 'payment_authorization_failed',
        ]);

        $this->assertDatabaseHas('payment_intents', [
            'booking_id' => Booking::query()->where('public_id', $bookingId)->value('id'),
            'status' => PaymentIntent::STRIPE_STATUS_CANCELED,
        ]);

        $this->assertDatabaseHas('booking_quotes', [
            'public_id' => $quoteId,
            'booking_id' => null,
        ]);

        $this->withToken($therapistToken)
            ->getJson('/api/me/therapist/booking-requests')
            ->assertOk()
            ->assertJsonCount(0, 'data');
    }

    private function createBookableFixture(bool $userVerified = true): array
    {
        $user = Account::factory()->create(['public_id' => 'acc_user_flow']);
        $therapist = Account::factory()->create(['public_id' => 'acc_therapist_flow']);
        $userToken = $user->createToken('api')->plainTextToken;
        $therapist->roleAssignments()->create([
            'role' => 'therapist',
            'status' => 'active',
            'granted_at' => now(),
        ]);

        if ($userVerified) {
            IdentityVerification::create([
                'account_id' => $user->id,
                'status' => IdentityVerification::STATUS_APPROVED,
                'is_age_verified' => true,
                'submitted_at' => now()->subDay(),
                'reviewed_at' => now(),
            ]);
        }

        IdentityVerification::create([
            'account_id' => $therapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $therapistProfile = TherapistProfile::create([
            'account_id' => $therapist->id,
            'public_id' => 'thp_quote_flow',
            'public_name' => 'Test Therapist',
            'bio' => 'Relaxation focused body care.',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'photo_review_status' => 'approved',
            'is_online' => true,
            'online_since' => now()->subMinutes(5),
            'approved_at' => now(),
        ]);
        $therapistMenu = TherapistMenu::create([
            'public_id' => 'menu_quote_flow_60',
            'therapist_profile_id' => $therapistProfile->id,
            'name' => 'Body care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        $therapistProfile->location()->create([
            'lat' => 35.681236,
            'lng' => 139.767125,
            'accuracy_m' => 30,
            'source' => 'test',
            'is_searchable' => true,
        ]);

        $serviceAddressId = ServiceAddress::create([
            'public_id' => 'addr_quote_flow',
            'account_id' => $user->id,
            'label' => 'Hotel',
            'place_type' => 'hotel',
            'prefecture' => 'Tokyo',
            'city' => 'Chiyoda',
            'address_line_encrypted' => Crypt::encryptString('secret address'),
            'lat' => 35.682000,
            'lng' => 139.768000,
            'is_default' => true,
        ])->public_id;

        $this->assertTrue(
            TherapistProfile::query()
                ->discoverableTo($user)
                ->where('public_id', $therapistProfile->public_id)
                ->exists()
        );

        $discoverableProfile = TherapistProfile::query()
            ->discoverableTo($user)
            ->where('public_id', $therapistProfile->public_id)
            ->first();

        $this->assertNotNull($discoverableProfile);
        $this->assertTrue(
            TherapistMenu::query()
                ->where('public_id', $therapistMenu->public_id)
                ->where('therapist_profile_id', $discoverableProfile->id)
                ->where('is_active', true)
                ->exists()
        );
        $this->assertTrue(
            ServiceAddress::query()
                ->where('public_id', $serviceAddressId)
                ->where('account_id', $user->id)
                ->exists()
        );

        return [$user, $therapist, $userToken, $therapistProfile->public_id, $therapistMenu->public_id, $serviceAddressId];
    }
}
