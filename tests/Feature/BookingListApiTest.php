<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\Booking;
use App\Models\BookingMessage;
use App\Models\BookingQuote;
use App\Models\PaymentIntent;
use App\Models\Refund;
use App\Models\Report;
use App\Models\ServiceAddress;
use App\Models\TherapistMenu;
use App\Models\TherapistProfile;
use App\Services\Bookings\BookingAddressSnapshot;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Tests\TestCase;

class BookingListApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_user_can_filter_booking_list_with_context_fields(): void
    {
        [$user, $therapist, $scheduledBooking] = $this->createBookingListFixture();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson('/api/bookings?role=user&status=requested&request_type=scheduled&sort=scheduled_start_at&direction=asc')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_id', $scheduledBooking->public_id)
            ->assertJsonPath('data.0.request_type', 'scheduled')
            ->assertJsonPath('data.0.counterparty.role', 'therapist')
            ->assertJsonPath('data.0.counterparty.public_id', $therapist->therapistProfile->public_id)
            ->assertJsonPath('data.0.therapist_profile.public_id', 'thp_booking_list')
            ->assertJsonPath('data.0.therapist_menu.public_id', 'menu_booking_list_90')
            ->assertJsonPath('data.0.service_address.public_id', 'addr_booking_list')
            ->assertJsonPath('data.0.unread_message_count', 1)
            ->assertJsonPath('data.0.refund_count', 1)
            ->assertJsonPath('data.0.open_report_count', 1)
            ->assertJsonPath('data.0.current_payment_intent.status', PaymentIntent::STRIPE_STATUS_REQUIRES_CAPTURE)
            ->assertJsonPath('data.0.latest_message_sent_at', fn ($value) => filled($value))
            ->assertJsonPath('data.0.latest_incoming_message_sent_at', fn ($value) => filled($value))
            ->assertJsonPath('data.0.latest_message_summary.message_type', BookingMessage::TYPE_TEXT)
            ->assertJsonPath('data.0.latest_message_summary.sender_role', 'user')
            ->assertJsonPath('data.0.latest_message_summary.excerpt', '受け付けに着いたらメッセージします。');
    }

    public function test_therapist_can_list_own_bookings_with_user_counterparty(): void
    {
        [$user, $therapist, $scheduledBooking, $onDemandBooking] = $this->createBookingListFixture();

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->getJson('/api/bookings?role=therapist&request_type=on_demand&sort=created_at&direction=desc')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_id', $onDemandBooking->public_id)
            ->assertJsonPath('data.0.request_type', 'on_demand')
            ->assertJsonPath('data.0.counterparty.role', 'user')
            ->assertJsonPath('data.0.counterparty.public_id', $user->userProfile->public_id)
            ->assertJsonPath('data.0.unread_message_count', 1);

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->getJson("/api/bookings/{$scheduledBooking->public_id}")
            ->assertOk()
            ->assertJsonPath('data.counterparty.role', 'user')
            ->assertJsonPath('data.service_address', ['prefecture' => 'Tokyo', 'city' => 'Shinjuku'])
            ->assertJsonPath('data.therapist_menu.public_id', 'menu_booking_list_90')
            ->assertJsonPath('data.current_quote.pricing_context.demand_level', 'busy')
            ->assertJsonPath('data.current_quote.pricing_context.walking_time_range', 'within_45_min')
            ->assertJsonPath('data.current_quote.applied_rules.0.rule_type', 'demand_level')
            ->assertJsonPath('data.current_quote.applied_rules.0.applied_adjustment_amount', 2400);
    }

    public function test_therapist_receives_only_the_municipality_until_this_booking_is_confirmed(): void
    {
        [$user, $therapist, $request, $accepted] = $this->createBookingListFixture();
        $address = $request->serviceAddress;
        $address->update([
            'prefecture' => '東京都',
            'city' => '新宿区西新宿2丁目',
            'label' => 'Secret label',
            'postal_code_encrypted' => Crypt::encryptString('123-4567'),
            'building_encrypted' => Crypt::encryptString('Secret room'),
            'access_notes_encrypted' => Crypt::encryptString('Secret directions'),
        ]);
        $area = ['prefecture' => '東京都', 'city' => '新宿区'];
        $therapistToken = $therapist->createToken('api')->plainTextToken;

        foreach (['/api/bookings', '/api/bookings?role=therapist'] as $endpoint) {
            $rows = collect($this->withToken($therapistToken)->getJson($endpoint)->assertOk()->json('data'))->keyBy('public_id');
            $this->assertSame($area, $rows[$request->public_id]['service_address']);
            // A previous confirmation for the same account and address must not unlock another request.
            $this->assertSame('Hotel', $rows[$accepted->public_id]['service_address']['label']);
            $this->assertNull($rows[$accepted->public_id]['service_address']['building']);
        }

        $this->withToken($therapistToken)->getJson('/api/me/therapist/booking-requests')
            ->assertOk()->assertJsonPath('data.0.service_location', $area);

        $detail = "/api/bookings/{$request->public_id}";
        $this->withToken($therapistToken)->getJson($detail)->assertOk()
            ->assertJsonPath('data.service_address', $area)
            ->assertDontSee('Secret address')->assertDontSee('Secret label')
            ->assertDontSee('Secret room')->assertDontSee('Secret directions')
            ->assertDontSee('123-4567')->assertDontSee('35.6895')->assertDontSee('139.6917');
        auth()->forgetGuards();
        $this->withToken($user->createToken('api')->plainTextToken)->getJson($detail)->assertOk()
            ->assertJsonPath('data.service_address.address_line', 'Secret address')
            ->assertJsonPath('data.service_address.city', '新宿区西新宿2丁目')
            ->assertJsonPath('data.service_address.access_notes', 'Secret directions');

        auth()->forgetGuards();
        $address->update(['prefecture' => 'non-public input', 'city' => 'Secret street 123']);
        $this->withToken($therapistToken)->getJson($detail)->assertOk()
            ->assertJsonPath('data.service_address', ['prefecture' => null, 'city' => null]);
    }

    public function test_backfill_only_uses_addresses_known_to_predate_confirmation_and_never_falls_back_to_live_data(): void
    {
        [, $therapist, $pending, $booking] = $this->createBookingListFixture();
        $migration = require database_path('migrations/2026_12_17_000001_snapshot_confirmed_booking_addresses.php');
        $address = $booking->serviceAddress;
        $booking->update(['confirmed_address_encrypted' => null]);
        $path = "/api/bookings/{$booking->public_id}";
        $token = $therapist->createToken('api')->plainTextToken;

        foreach ([$booking->confirmed_at->copy()->addSecond(), $booking->confirmed_at] as $updatedAt) {
            $address->update(['updated_at' => $updatedAt]);
            $migration->backfill();
            $this->assertNull($booking->refresh()->confirmed_address_encrypted);
            $this->withToken($token)->getJson($path)->assertOk()->assertJsonPath('data.service_address', null);
        }

        $address->update(['updated_at' => $booking->confirmed_at->copy()->subSecond()]);
        $migration->backfill();
        $this->assertNull($pending->refresh()->confirmed_address_encrypted);
        $address->update(['label' => 'New home']);
        $this->withToken($token)->getJson($path)->assertOk()->assertJsonPath('data.service_address.label', 'Hotel');
        $booking->update(['confirmed_address_encrypted' => 'unreadable']);
        $this->withToken($token)->getJson($path)->assertOk()->assertJsonPath('data.service_address', null);
    }

    public function test_unconfirmed_and_unsuccessful_bookings_do_not_disclose_the_meeting_place(): void
    {
        [, $therapist, $booking] = $this->createBookingListFixture();
        $token = $therapist->createToken('api')->plainTextToken;
        $booking->serviceAddress->update(['prefecture' => '福岡県', 'city' => '福岡市中央区天神1丁目']);

        foreach ([Booking::STATUS_PAYMENT_AUTHORIZING, Booking::STATUS_REQUESTED, Booking::STATUS_CANCELED,
            Booking::STATUS_EXPIRED, Booking::STATUS_REJECTED, Booking::STATUS_PAYMENT_CANCELED,
            Booking::STATUS_ACCEPTED] as $status) {
            $booking->update(['status' => $status, 'confirmed_at' => null]);
            $this->withToken($token)->getJson("/api/bookings/{$booking->public_id}")
                ->assertOk()->assertJsonPath('data.service_address', ['prefecture' => '福岡県', 'city' => '福岡市中央区']);
        }
    }

    public function test_due_scheduled_request_is_expired_on_list_and_detail_fetch(): void
    {
        $this->travelTo(CarbonImmutable::parse('2030-02-10 12:00:00'));

        [$user, $therapist, $scheduledBooking] = $this->createBookingListFixture();
        $scheduledBooking->update([
            'status' => Booking::STATUS_REQUESTED,
            'is_on_demand' => false,
            'request_expires_at' => CarbonImmutable::parse('2030-02-10 11:30:00'),
        ]);
        PaymentIntent::query()
            ->where('booking_id', $scheduledBooking->id)
            ->update(['status' => PaymentIntent::STRIPE_STATUS_CANCELED]);

        $userToken = $user->createToken('api')->plainTextToken;
        $therapistToken = $therapist->createToken('api')->plainTextToken;

        $this->withToken($userToken)
            ->getJson('/api/bookings?role=user&status=requested&request_type=scheduled')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->withToken($therapistToken)
            ->getJson('/api/me/therapist/booking-requests')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->withToken($userToken)
            ->getJson("/api/bookings/{$scheduledBooking->public_id}")
            ->assertOk()
            ->assertJsonPath('data.status', Booking::STATUS_EXPIRED);
    }

    public function test_closed_message_thread_is_hidden_from_user_booking_list_and_detail(): void
    {
        [$user, $therapist, $scheduledBooking] = $this->createBookingListFixture();

        $scheduledBooking->forceFill([
            'messages_closed_at' => now(),
            'messages_closed_by_account_id' => $therapist->id,
        ])->save();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson('/api/bookings?role=user&status=requested&request_type=scheduled&sort=scheduled_start_at&direction=asc')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_id', $scheduledBooking->public_id)
            ->assertJsonPath('data.0.message_thread.is_closed', true)
            ->assertJsonPath('data.0.message_thread.closed_by_role', 'therapist')
            ->assertJsonPath('data.0.message_thread.can_view', false)
            ->assertJsonPath('data.0.message_thread.can_send', false)
            ->assertJsonPath('data.0.unread_message_count', 0)
            ->assertJsonPath('data.0.latest_message_sent_at', null)
            ->assertJsonPath('data.0.latest_incoming_message_sent_at', null)
            ->assertJsonPath('data.0.latest_message_summary', null);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/bookings/{$scheduledBooking->public_id}")
            ->assertOk()
            ->assertJsonPath('data.message_thread.is_closed', true)
            ->assertJsonPath('data.message_thread.can_view', false)
            ->assertJsonPath('data.message_thread.can_send', false)
            ->assertJsonPath('data.unread_message_count', null)
            ->assertJsonPath('data.latest_message_sent_at', null)
            ->assertJsonPath('data.latest_incoming_message_sent_at', null)
            ->assertJsonPath('data.latest_message_summary', null);
    }

    private function createBookingListFixture(): array
    {
        $user = Account::factory()->create([
            'public_id' => 'acc_booking_list_user',
            'display_name' => 'Booking List User',
        ]);
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        $therapist = Account::factory()->create([
            'public_id' => 'acc_booking_list_therapist',
            'display_name' => 'Booking List Therapist',
        ]);

        $therapistProfile = TherapistProfile::create([
            'account_id' => $therapist->id,
            'public_id' => 'thp_booking_list',
            'public_name' => 'List Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
        ]);
        $menu = TherapistMenu::create([
            'public_id' => 'menu_booking_list_90',
            'therapist_profile_id' => $therapistProfile->id,
            'name' => 'Body care 90',
            'duration_minutes' => 90,
            'base_price_amount' => 18000,
            'is_active' => true,
        ]);
        $address = ServiceAddress::create([
            'public_id' => 'addr_booking_list',
            'account_id' => $user->id,
            'label' => 'Hotel',
            'place_type' => 'hotel',
            'prefecture' => 'Tokyo',
            'city' => 'Shinjuku',
            'address_line_encrypted' => Crypt::encryptString('Secret address'),
            'lat' => '35.6895000',
            'lng' => '139.6917100',
            'is_default' => true,
        ]);

        $scheduledBooking = Booking::create([
            'public_id' => 'book_booking_list_scheduled',
            'user_account_id' => $user->id,
            'therapist_account_id' => $therapist->id,
            'therapist_profile_id' => $therapistProfile->id,
            'therapist_menu_id' => $menu->id,
            'service_address_id' => $address->id,
            'status' => Booking::STATUS_REQUESTED,
            'is_on_demand' => false,
            'requested_start_at' => now()->addDay()->setTime(20, 0),
            'scheduled_start_at' => now()->addDay()->setTime(20, 0),
            'scheduled_end_at' => now()->addDay()->setTime(21, 30),
            'duration_minutes' => 90,
            'request_expires_at' => now()->addHours(6),
            'total_amount' => 20700,
            'therapist_net_amount' => 18360,
            'platform_fee_amount' => 2040,
            'matching_fee_amount' => 300,
        ]);
        $onDemandBooking = Booking::create([
            'public_id' => 'book_booking_list_ondemand',
            'user_account_id' => $user->id,
            'therapist_account_id' => $therapist->id,
            'therapist_profile_id' => $therapistProfile->id,
            'therapist_menu_id' => $menu->id,
            'service_address_id' => $address->id,
            'status' => Booking::STATUS_ACCEPTED,
            'is_on_demand' => true,
            'requested_start_at' => now()->subMinutes(30),
            'duration_minutes' => 90,
            'accepted_at' => now()->subMinutes(20),
            'confirmed_at' => now()->subMinutes(20),
            'confirmed_address_encrypted' => BookingAddressSnapshot::encrypt($address->getRawOriginal()),
            'total_amount' => 18300,
            'therapist_net_amount' => 16200,
            'platform_fee_amount' => 1800,
            'matching_fee_amount' => 300,
        ]);

        $otherUser = Account::factory()->create();
        $otherTherapist = Account::factory()->create();
        $otherProfile = TherapistProfile::create([
            'account_id' => $otherTherapist->id,
            'public_id' => 'thp_booking_list_other',
            'public_name' => 'Other Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
        ]);
        $otherMenu = TherapistMenu::create([
            'public_id' => 'menu_booking_list_other',
            'therapist_profile_id' => $otherProfile->id,
            'name' => 'Other Menu',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        $otherAddress = ServiceAddress::create([
            'public_id' => 'addr_booking_list_other',
            'account_id' => $otherUser->id,
            'label' => 'Hotel',
            'place_type' => 'hotel',
            'prefecture' => 'Tokyo',
            'city' => 'Minato',
            'address_line_encrypted' => Crypt::encryptString('Other secret address'),
            'lat' => '35.6580340',
            'lng' => '139.7016360',
        ]);

        Booking::create([
            'public_id' => 'book_booking_list_other',
            'user_account_id' => $otherUser->id,
            'therapist_account_id' => $otherTherapist->id,
            'therapist_profile_id' => $otherProfile->id,
            'therapist_menu_id' => $otherMenu->id,
            'service_address_id' => $otherAddress->id,
            'status' => Booking::STATUS_REQUESTED,
            'duration_minutes' => 60,
            'total_amount' => 12300,
            'therapist_net_amount' => 10800,
            'platform_fee_amount' => 1200,
            'matching_fee_amount' => 300,
        ]);

        $quote = BookingQuote::create([
            'public_id' => 'quote_booking_list_scheduled',
            'booking_id' => $scheduledBooking->id,
            'therapist_profile_id' => $therapistProfile->id,
            'therapist_menu_id' => $menu->id,
            'duration_minutes' => 90,
            'base_amount' => 18000,
            'travel_fee_amount' => 0,
            'night_fee_amount' => 0,
            'demand_fee_amount' => 2400,
            'profile_adjustment_amount' => 0,
            'matching_fee_amount' => 300,
            'platform_fee_amount' => 2040,
            'total_amount' => 20700,
            'therapist_gross_amount' => 20400,
            'therapist_net_amount' => 18360,
            'calculation_version' => 'test',
            'input_snapshot_json' => [
                'service_address_id' => $address->public_id,
                'requested_start_at' => now()->addDay()->setTime(20, 0)->toISOString(),
                'pricing_rule_context' => [
                    'requested_hour' => 20,
                    'walking_time_range' => 'within_45_min',
                    'demand_level' => 'busy',
                ],
                'walking_time_range' => 'within_45_min',
                'travel_mode' => 'transit',
            ],
            'applied_rules_json' => [
                'pricing_rules' => [
                    [
                        'rule_type' => 'demand_level',
                        'bucket' => 'demand_fee',
                        'condition' => [
                            'operator' => 'equals',
                            'value' => 'busy',
                        ],
                        'adjustment_type' => 'fixed_amount',
                        'adjustment_amount' => 2400,
                        'raw_adjustment_amount' => 2400,
                        'applied_adjustment_amount' => 2400,
                        'min_price_amount' => null,
                        'max_price_amount' => null,
                        'priority' => 30,
                    ],
                ],
            ],
            'expires_at' => now()->addMinutes(30),
        ]);
        $scheduledBooking->forceFill(['current_quote_id' => $quote->id])->save();

        PaymentIntent::create([
            'booking_id' => $scheduledBooking->id,
            'payer_account_id' => $user->id,
            'stripe_payment_intent_id' => 'pi_booking_list_scheduled',
            'status' => PaymentIntent::STRIPE_STATUS_REQUIRES_CAPTURE,
            'capture_method' => 'manual',
            'currency' => 'jpy',
            'amount' => 20700,
            'application_fee_amount' => 2340,
            'transfer_amount' => 18360,
            'is_current' => true,
        ]);

        BookingMessage::create([
            'booking_id' => $scheduledBooking->id,
            'sender_account_id' => $therapist->id,
            'message_type' => 'text',
            'body_encrypted' => Crypt::encryptString('到着予定の少し前に連絡します。'),
            'sent_at' => now()->subMinutes(7),
        ]);
        BookingMessage::create([
            'booking_id' => $scheduledBooking->id,
            'sender_account_id' => $user->id,
            'message_type' => 'text',
            'body_encrypted' => Crypt::encryptString('受け付けに着いたらメッセージします。'),
            'sent_at' => now()->subMinutes(5),
        ]);
        BookingMessage::create([
            'booking_id' => $onDemandBooking->id,
            'sender_account_id' => $user->id,
            'message_type' => 'text',
            'body_encrypted' => Crypt::encryptString('よろしくお願いします。'),
            'sent_at' => now()->subMinutes(4),
        ]);

        Report::create([
            'public_id' => 'rep_booking_list',
            'booking_id' => $scheduledBooking->id,
            'reporter_account_id' => $user->id,
            'target_account_id' => $therapist->id,
            'category' => 'boundary_violation',
            'severity' => Report::SEVERITY_MEDIUM,
            'status' => Report::STATUS_OPEN,
        ]);

        $scheduledBooking->refunds()->create([
            'public_id' => 'ref_booking_list',
            'requested_by_account_id' => $user->id,
            'status' => Refund::STATUS_REQUESTED,
            'reason_code' => 'schedule_change',
            'requested_amount' => 4000,
        ]);

        return [$user, $therapist, $scheduledBooking, $onDemandBooking];
    }
}
