<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\AccountBlock;
use App\Models\AppNotification;
use App\Models\Booking;
use App\Models\FavoriteEventLog;
use App\Models\IdentityVerification;
use App\Models\ProfilePhoto;
use App\Models\Review;
use App\Models\RoleRelationship;
use App\Models\ServiceAddress;
use App\Models\TherapistAvailabilitySlot;
use App\Models\TherapistBookingSetting;
use App\Models\TherapistFavorite;
use App\Models\TherapistLocation;
use App\Models\TherapistMenu;
use App\Models\TherapistPricingRule;
use App\Models\TherapistProfile;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class TherapistDiscoveryApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_blocked_favorites_are_labelled_but_excluded_from_availability_and_online_notifications(): void
    {
        [$user, , $profile, , $cast] = $this->createDiscoveryFixture();
        $cast->roleAssignments()->create(['role' => 'therapist', 'status' => 'active', 'granted_at' => now()]);
        $profile->update(['is_online' => false]);
        $profile->availabilitySlots()->create([
            'public_id' => 'slot_block_test',
            'start_at' => now()->addDay(),
            'end_at' => now()->addDay()->addHour(),
            'status' => TherapistAvailabilitySlot::STATUS_PUBLISHED,
            'dispatch_base_type' => TherapistAvailabilitySlot::DISPATCH_BASE_TYPE_DEFAULT,
        ]);
        [$allowed, $userBlock, $oldCastBlock, $oldUserBlock, $inactive] = Account::factory()->count(5)->create()->all();
        foreach ([$user, $allowed, $userBlock, $oldCastBlock, $oldUserBlock, $inactive] as $account) {
            $account->userProfile()->updateOrCreate([], [
                'profile_status' => 'active',
                'favorite_notify_online' => true,
                'favorite_notify_availability' => true,
                'favorite_email_notifications_enabled' => true,
            ]);
            TherapistFavorite::create([
                'user_account_id' => $account->id,
                'therapist_account_id' => $cast->id,
                'therapist_profile_id' => $profile->id,
            ]);
        }
        $inactive->update(['status' => Account::STATUS_SUSPENDED]);
        AccountBlock::create(['blocker_account_id' => $cast->id, 'blocked_account_id' => $oldCastBlock->id]);
        AccountBlock::create(['blocker_account_id' => $oldUserBlock->id, 'blocked_account_id' => $cast->id]);
        RoleRelationship::create(['public_id' => 'rel_user', 'user_account_id' => $userBlock->id, 'therapist_account_id' => $cast->id, 'user_blocked_at' => now()]);
        // Blocking in the opposite pair of roles must not affect these notifications.
        RoleRelationship::create(['public_id' => 'rel_reversed', 'user_account_id' => $cast->id, 'therapist_account_id' => $allowed->id, 'therapist_blocked_at' => now()]);
        RoleRelationship::create(['public_id' => 'rel_cast', 'user_account_id' => $user->id, 'therapist_account_id' => $cast->id]);
        $this->withToken($cast->createToken('api')->plainTextToken);
        $base = '/api/me/therapist/availability-slots';
        $block = '/api/therapist/relationships/rel_cast/block';
        $this->getJson($base.'/favorite-notification-summary')->assertOk()->assertJsonPath('data.recipient_count', 2);
        $this->postJson($block, ['confirm' => true])->assertOk();
        $this->getJson($base.'/favorite-notification-summary')->assertOk()->assertJsonPath('data.recipient_count', 1);
        $this->postJson($base.'/notify-favorites')->assertOk()->assertJsonPath('data.sent_count', 1);
        $this->postJson('/api/me/therapist/online')->assertOk();
        foreach (['favorite_therapist_online', 'favorite_therapist_availability'] as $type) {
            $this->assertSame([$allowed->id], AppNotification::where('notification_type', $type)->pluck('account_id')->all());
        }
        $this->assertSame(2, FavoriteEventLog::where('user_account_id', $allowed->id)->count());
        $this->assertSame(0, FavoriteEventLog::where('user_account_id', '!=', $allowed->id)->count());
        $rows = collect($this->getJson('/api/me/therapist/favorites')->assertOk()->assertJsonCount(3, 'data')->json('data'))
            ->keyBy('user.public_id');
        $this->assertTrue($rows[$user->public_id]['blocked_by_me']);
        $this->assertTrue($rows[$oldCastBlock->public_id]['blocked_by_me']);
        $this->assertFalse($rows[$allowed->public_id]['blocked_by_me']);
        $this->deleteJson($block)->assertOk();
        $this->getJson($base.'/favorite-notification-summary')->assertOk()->assertJsonPath('data.recipient_count', 1);
        $this->postJson($base.'/notify-favorites')->assertOk()->assertJsonPath('data.sent_count', 1);
        $this->assertDatabaseHas('notifications', ['account_id' => $user->id, 'notification_type' => 'favorite_therapist_availability']);
    }

    public function test_favorites_show_the_first_approved_public_photo_with_a_working_file_url(): void
    {
        Storage::fake('local');
        [$user, $address, $profile] = $this->createDiscoveryFixture();
        $photo = $profile->photos()->sole();
        $photo->update(['sort_order' => 2]);
        Storage::disk('local')->put(Crypt::decryptString($photo->storage_key_encrypted), 'favorite-photo');
        $photo->replicate()->fill(['sort_order' => 0, 'visibility' => ProfilePhoto::VISIBILITY_PRIVATE])->save();
        $photo->replicate()->fill(['sort_order' => 1, 'status' => ProfilePhoto::STATUS_PENDING])->save();
        $later = $photo->replicate()->fill(['sort_order' => 3]);
        $later->save();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/favorite")->assertCreated();
        $url = "/api/profile-photos/{$photo->id}/file";
        $this->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60")
            ->assertOk()->assertJsonPath('data.0.photos.0.url', $url);
        $this->getJson('/api/me/favorite-therapists')
            ->assertOk()->assertJsonPath('data.0.therapist.photo', ['sort_order' => 2, 'url' => $url]);
        $this->assertSame('favorite-photo', $this->get($url)->assertOk()->streamedContent());

        $photo->update(['visibility' => ProfilePhoto::VISIBILITY_PRIVATE]);
        $later->update(['status' => ProfilePhoto::STATUS_REJECTED]);
        $this->getJson('/api/me/favorite-therapists')
            ->assertOk()->assertJsonPath('data.0.therapist.photo', null);
        $this->get($url)->assertNotFound();
    }

    public function test_user_can_immediately_undo_and_restore_a_favorite_without_repeat_notifications(): void
    {
        [$user, $address, $profile, $other] = $this->createDiscoveryFixture();
        $this->freezeTime();
        $this->withToken($user->createToken('api')->plainTextToken);
        $url = "/api/therapists/{$profile->public_id}/favorite";
        $search = "/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60";
        $notifications = fn () => AppNotification::query()
            ->where('account_id', $profile->account_id)
            ->where('notification_type', 'therapist_favorite_added')->count();

        $this->postJson($url)->assertCreated()->assertJsonPath('data.favorite_count', 1);
        $this->deleteJson($url)->assertOk()
            ->assertJsonPath('data.is_favorited', false)
            ->assertJsonPath('data.favorite_count', 0)
            ->assertJsonPath('data.cooldown_until', null);
        $this->deleteJson($url)->assertOk()->assertJsonPath('data.favorite_count', 0);
        $this->getJson($search)->assertOk()->assertJsonPath('data.0.is_favorited', false);
        $this->postJson($url)->assertCreated()->assertJsonPath('data.is_favorited', true)
            ->assertJsonPath('data.cooldown_until', null);
        $this->postJson($url)->assertSuccessful()->assertJsonPath('data.favorite_count', 1);
        $this->getJson($search)->assertOk()
            ->assertJsonPath('data.0.public_id', $profile->public_id)
            ->assertJsonPath('data.0.is_favorited', true)
            ->assertJsonPath('data.1.is_favorited', false);
        $this->assertSame(1, $notifications());
        $this->assertSame(2, FavoriteEventLog::where('event_type', 'favorite_created')->count());
        $this->assertSame(1, FavoriteEventLog::where('event_type', 'favorite_removed')->count());
        $this->postJson("/api/therapists/{$other->public_id}/favorite")->assertCreated();
        $this->assertDatabaseHas('notifications', ['account_id' => $other->account_id, 'notification_type' => 'therapist_favorite_added']);

        $this->travel(10)->minutes();
        $this->deleteJson($url)->assertOk();
        $this->postJson($url)->assertCreated();
        $this->assertSame(2, $notifications());
    }

    public function test_undo_from_favorites_preserves_the_original_date_and_does_not_notify_again(): void
    {
        [$user, , $profile, $other] = $this->createDiscoveryFixture();
        $this->freezeTime();
        $this->withToken($user->createToken('api')->plainTextToken);
        $url = "/api/therapists/{$profile->public_id}/favorite";
        $list = '/api/me/favorite-therapists';
        $this->postJson($url)->assertCreated();
        $addedAt = $this->getJson($list)->assertOk()->assertJsonCount(1, 'data')->json('data.0.created_at');
        $this->assertNotNull($addedAt);

        $this->travel(2)->days();
        $undo = ['undo_removal_id' => $this->deleteJson($url)->assertOk()->json('data.removal_id')];
        $this->getJson($list)->assertOk()->assertJsonCount(0, 'data');
        $this->postJson("/api/therapists/{$other->public_id}/favorite", $undo)->assertConflict();
        $this->postJson($url, $undo)->assertCreated()->assertJsonPath('data.favorite_count', 1);
        $this->postJson($url, $undo)->assertSuccessful()->assertJsonPath('data.favorite_count', 1);
        $this->getJson($list)->assertOk()->assertJsonPath('data.0.created_at', $addedAt);
        $this->assertSame(1, AppNotification::where('notification_type', 'therapist_favorite_added')->count());

        $this->deleteJson($url)->assertOk();
        $this->postJson($url, $undo)->assertConflict();
        $this->getJson($list)->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_favorite_status_and_notification_limit_are_scoped_to_each_user(): void
    {
        [$user, $address, $profile] = $this->createDiscoveryFixture();
        $other = Account::factory()->create();
        $url = "/api/therapists/{$profile->public_id}/favorite";
        $this->withToken($other->createToken('api')->plainTextToken)->postJson($url)->assertCreated();

        $this->app['auth']->forgetGuards();
        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60")
            ->assertOk()
            ->assertJsonPath('data.0.favorite_count', 1)
            ->assertJsonPath('data.0.is_favorited', false);
        $this->postJson($url)->assertCreated()->assertJsonPath('data.favorite_count', 2);
        $removed = $this->deleteJson($url)->assertOk()->assertJsonPath('data.favorite_count', 1);
        $this->assertDatabaseHas('therapist_favorites', [
            'user_account_id' => $other->id,
            'therapist_profile_id' => $profile->id,
        ]);
        $this->assertSame(2, AppNotification::where('notification_type', 'therapist_favorite_added')
            ->where('account_id', $profile->account_id)->count());

        $this->app['auth']->forgetGuards();
        $this->withToken($other->createToken('api')->plainTextToken)
            ->postJson($url, ['undo_removal_id' => $removed->json('data.removal_id')])
            ->assertConflict();
    }

    public function test_user_can_search_discoverable_therapists_and_logs_search(): void
    {
        [$user, $address, $nearbyProfile, $farProfile] = $this->createDiscoveryFixture();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&sort=recommended")
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.public_id', $nearbyProfile->public_id)
            ->assertJsonPath('data.0.age', 32)
            ->assertJsonPath('data.0.height_cm', 176)
            ->assertJsonPath('data.0.weight_kg', 68)
            ->assertJsonPath('data.0.p_size_cm', 14)
            ->assertJsonPath('data.0.therapist_cancellation_count', 1)
            ->assertJsonPath('data.0.is_online', true)
            ->assertJsonPath('data.0.walking_time_range', 'within_15_min')
            ->assertJsonPath('data.0.estimated_total_amount', 12300)
            ->assertJsonPath('data.1.public_id', $farProfile->public_id)
            ->assertJsonPath('data.1.therapist_cancellation_count', 3)
            ->assertJsonPath('data.1.is_online', true)
            ->assertJsonPath('data.1.walking_time_range', 'within_45_min')
            ->assertJsonPath('data.1.estimated_total_amount', 12300)
            ->assertJsonStructure([
                'data' => [
                    [
                        'public_id',
                        'public_name',
                        'bio_excerpt',
                        'age',
                        'height_cm',
                        'weight_kg',
                        'p_size_cm',
                        'training_status',
                        'rating_average',
                        'review_count',
                        'therapist_cancellation_count',
                        'is_online',
                        'walking_time_range',
                        'estimated_total_amount',
                        'photos' => [
                            ['sort_order', 'url'],
                        ],
                    ],
                ],
            ]);

        $this->assertDatabaseHas('location_search_logs', [
            'account_id' => $user->id,
            'result_count' => 2,
        ]);
    }

    public function test_user_can_sort_therapists_by_rating(): void
    {
        [$user, $address, $nearbyProfile, $farProfile] = $this->createDiscoveryFixture();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&sort=rating")
            ->assertOk()
            ->assertJsonPath('data.0.public_id', $farProfile->public_id)
            ->assertJsonPath('data.1.public_id', $nearbyProfile->public_id);
    }

    public function test_user_can_include_offline_therapists_in_on_demand_search(): void
    {
        [$user, $address] = $this->createDiscoveryFixture();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&start_type=now&include_offline=1&sort=recommended")
            ->assertOk()
            ->assertJsonCount(3, 'data')
            ->assertJsonFragment([
                'public_id' => 'thp_offline',
                'is_online' => false,
            ]);
    }

    public function test_user_can_include_offline_therapists_even_when_location_is_not_searchable(): void
    {
        [$user, $address] = $this->createDiscoveryFixture();

        $offlineTherapist = Account::factory()->create();
        $offlineProfile = TherapistProfile::create([
            'account_id' => $offlineTherapist->id,
            'public_id' => 'thp_offline_hidden_location',
            'public_name' => 'Offline Hidden Location Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => false,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_offline_hidden_location_60',
            'therapist_profile_id' => $offlineProfile->id,
            'name' => 'Offline Hidden Location Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $offlineProfile->id,
            'lat' => '35.6822000',
            'lng' => '139.7682000',
            'is_searchable' => false,
        ]);
        IdentityVerification::create([
            'account_id' => $offlineTherapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&start_type=now&include_offline=1&sort=recommended")
            ->assertOk()
            ->assertJsonCount(4, 'data')
            ->assertJsonPath('data.3.public_id', $offlineProfile->public_id)
            ->assertJsonPath('data.3.is_online', false)
            ->assertJsonPath('data.3.walking_time_range', 'unknown');
    }

    public function test_scheduled_search_returns_clear_error_message_for_past_datetime(): void
    {
        [$user, $address] = $this->createDiscoveryFixture();
        $pastStartAt = urlencode(now()->subHour()->format('Y-m-d H:i:s'));

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&start_type=scheduled&scheduled_start_at={$pastStartAt}&sort=recommended")
            ->assertStatus(422)
            ->assertJsonValidationErrors([
                'scheduled_start_at' => '開始日時は現在時刻より後に設定してください。',
            ]);
    }

    public function test_user_can_view_therapist_detail_with_menu_estimates(): void
    {
        [$user, $address, $nearbyProfile] = $this->createDiscoveryFixture();
        $scheduledStartAt = urlencode('2030-01-01 23:30:00');

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$nearbyProfile->public_id}?service_address_id={$address->public_id}&menu_duration_minutes=90&start_type=scheduled&scheduled_start_at={$scheduledStartAt}")
            ->assertOk()
            ->assertJsonPath('data.public_id', $nearbyProfile->public_id)
            ->assertJsonPath('data.age', 32)
            ->assertJsonPath('data.height_cm', 176)
            ->assertJsonPath('data.weight_kg', 68)
            ->assertJsonPath('data.p_size_cm', 14)
            ->assertJsonPath('data.therapist_cancellation_count', 1)
            ->assertJsonPath('data.walking_time_range', 'within_15_min')
            ->assertJsonPath('data.lowest_estimated_total_amount', 15300)
            ->assertJsonPath('data.menus.0.public_id', 'menu_near_90')
            ->assertJsonPath('data.menus.0.estimated_total_amount', 15300)
            ->assertJsonPath('data.menus.1.public_id', 'menu_near_60')
            ->assertJsonPath('data.menus.1.estimated_total_amount', 18300)
            ->assertJsonCount(1, 'data.photos');
    }

    public function test_guest_can_view_public_therapist_detail_without_saved_address(): void
    {
        [, , $nearbyProfile] = $this->createDiscoveryFixture();

        $this->getJson("/api/therapists/{$nearbyProfile->public_id}")
            ->assertOk()
            ->assertJsonPath('data.public_id', $nearbyProfile->public_id)
            ->assertJsonPath('data.walking_time_range', null)
            ->assertJsonPath('data.lowest_estimated_total_amount', null)
            ->assertJsonPath('data.menus.0.estimated_total_amount', null);
    }

    public function test_scheduled_discovery_treats_local_datetime_input_as_jst_for_time_band_rules(): void
    {
        [$user, $address, $nearbyProfile] = $this->createDiscoveryFixture();

        TherapistBookingSetting::create([
            'therapist_profile_id' => $nearbyProfile->id,
            'booking_request_lead_time_minutes' => 60,
            'scheduled_base_label' => 'Tokyo Base',
            'scheduled_base_lat' => '35.6820000',
            'scheduled_base_lng' => '139.7680000',
        ]);
        TherapistAvailabilitySlot::create([
            'public_id' => 'slot_discovery_scheduled_near',
            'therapist_profile_id' => $nearbyProfile->id,
            'start_at' => CarbonImmutable::parse('2030-01-01T14:00:00Z'),
            'end_at' => CarbonImmutable::parse('2030-01-02T02:00:00Z'),
            'status' => TherapistAvailabilitySlot::STATUS_PUBLISHED,
            'dispatch_base_type' => TherapistAvailabilitySlot::DISPATCH_BASE_TYPE_DEFAULT,
            'dispatch_area_label' => '東京駅周辺',
        ]);

        TherapistPricingRule::create([
            'therapist_profile_id' => $nearbyProfile->id,
            'rule_type' => TherapistPricingRule::RULE_TYPE_TIME_BAND,
            'condition_json' => [
                'start_hour' => 22,
                'end_hour' => 6,
            ],
            'adjustment_type' => TherapistPricingRule::ADJUSTMENT_TYPE_FIXED_AMOUNT,
            'adjustment_amount' => 1000,
            'priority' => 10,
            'is_active' => true,
        ]);

        $scheduledStartAt = urlencode('2030-01-01 23:30:00');

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&start_type=scheduled&scheduled_start_at={$scheduledStartAt}&sort=recommended")
            ->assertOk()
            ->assertJsonPath('data.0.public_id', $nearbyProfile->public_id)
            ->assertJsonPath('data.0.estimated_total_amount', 13300);
    }

    public function test_scheduled_search_includes_therapists_without_published_slots_when_booking_settings_exist(): void
    {
        [$user, $address, $nearbyProfile] = $this->createDiscoveryFixture();

        TherapistBookingSetting::create([
            'therapist_profile_id' => $nearbyProfile->id,
            'booking_request_lead_time_minutes' => 60,
            'scheduled_base_label' => 'Tokyo Base',
            'scheduled_base_lat' => '35.6820000',
            'scheduled_base_lng' => '139.7680000',
        ]);
        TherapistAvailabilitySlot::create([
            'public_id' => 'slot_discovery_scheduled_visible',
            'therapist_profile_id' => $nearbyProfile->id,
            'start_at' => CarbonImmutable::now()->addDays(2)->startOfHour(),
            'end_at' => CarbonImmutable::now()->addDays(2)->startOfHour()->addHours(3),
            'status' => TherapistAvailabilitySlot::STATUS_PUBLISHED,
            'dispatch_base_type' => TherapistAvailabilitySlot::DISPATCH_BASE_TYPE_DEFAULT,
            'dispatch_area_label' => '東京駅周辺',
        ]);

        $noSlotTherapist = Account::factory()->create(['public_id' => 'acc_therapist_scheduled_no_slot']);
        $noSlotProfile = TherapistProfile::create([
            'account_id' => $noSlotTherapist->id,
            'public_id' => 'thp_scheduled_no_slot',
            'public_name' => 'Scheduled No Slot Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => false,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_scheduled_no_slot_60',
            'therapist_profile_id' => $noSlotProfile->id,
            'name' => 'Scheduled No Slot Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        TherapistBookingSetting::create([
            'therapist_profile_id' => $noSlotProfile->id,
            'booking_request_lead_time_minutes' => 60,
            'scheduled_base_label' => 'Shinjuku Base',
            'scheduled_base_lat' => '35.6900000',
            'scheduled_base_lng' => '139.7000000',
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $noSlotProfile->id,
            'lat' => '35.6900000',
            'lng' => '139.7000000',
            'is_searchable' => true,
        ]);
        IdentityVerification::create([
            'account_id' => $noSlotTherapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $scheduledStartAt = urlencode(now()->addDays(2)->setMinute(0)->setSecond(0)->format('Y-m-d H:i:s'));

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}&menu_duration_minutes=60&start_type=scheduled&scheduled_start_at={$scheduledStartAt}&sort=recommended")
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonFragment([
                'public_id' => $noSlotProfile->public_id,
                'is_online' => false,
            ]);
    }

    public function test_guest_can_view_offline_public_therapist_detail_without_saved_address(): void
    {
        $this->createDiscoveryFixture();

        $this->getJson('/api/therapists/thp_offline')
            ->assertOk()
            ->assertJsonPath('data.public_id', 'thp_offline')
            ->assertJsonPath('data.is_online', false)
            ->assertJsonPath('data.walking_time_range', null)
            ->assertJsonPath('data.lowest_estimated_total_amount', null);
    }

    public function test_private_therapist_photos_are_excluded_from_public_detail(): void
    {
        [$user, $address, $nearbyProfile, , $nearbyTherapist] = $this->createDiscoveryFixture();

        ProfilePhoto::create([
            'account_id' => $nearbyTherapist->id,
            'therapist_profile_id' => $nearbyProfile->id,
            'usage_type' => 'therapist_profile',
            'visibility' => ProfilePhoto::VISIBILITY_PRIVATE,
            'storage_key_encrypted' => Crypt::encryptString('profiles/private-near.jpg'),
            'status' => ProfilePhoto::STATUS_APPROVED,
            'sort_order' => 99,
        ]);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$nearbyProfile->public_id}?service_address_id={$address->public_id}")
            ->assertOk()
            ->assertJsonCount(1, 'data.photos');
    }

    public function test_public_detail_indicates_when_no_published_availability_slots_exist(): void
    {
        [, , $nearbyProfile] = $this->createDiscoveryFixture();

        $this->getJson("/api/therapists/{$nearbyProfile->public_id}")
            ->assertOk()
            ->assertJsonPath('data.has_published_availability_slots', false);
    }

    public function test_user_can_view_pending_scheduled_request_summary_on_therapist_detail(): void
    {
        [$user, $address, $nearbyProfile, , $nearbyTherapist] = $this->createDiscoveryFixture();

        $menu = TherapistMenu::query()
            ->where('therapist_profile_id', $nearbyProfile->id)
            ->orderBy('sort_order')
            ->firstOrFail();

        $pendingBooking = Booking::create([
            'public_id' => 'book_pending_same_therapist',
            'user_account_id' => $user->id,
            'therapist_account_id' => $nearbyTherapist->id,
            'therapist_profile_id' => $nearbyProfile->id,
            'therapist_menu_id' => $menu->id,
            'service_address_id' => $address->id,
            'status' => Booking::STATUS_REQUESTED,
            'is_on_demand' => false,
            'requested_start_at' => now()->addDay()->startOfHour(),
            'scheduled_start_at' => now()->addDay()->startOfHour(),
            'scheduled_end_at' => now()->addDay()->startOfHour()->addMinutes(90),
            'duration_minutes' => 90,
            'request_expires_at' => now()->addHours(6),
            'total_amount' => 15300,
            'therapist_net_amount' => 13800,
            'platform_fee_amount' => 1200,
            'matching_fee_amount' => 300,
        ]);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$nearbyProfile->public_id}?service_address_id={$address->public_id}")
            ->assertOk()
            ->assertJsonPath('data.pending_scheduled_request.public_id', $pendingBooking->public_id)
            ->assertJsonPath('data.pending_scheduled_request.status', Booking::STATUS_REQUESTED)
            ->assertJsonPath('data.pending_scheduled_request.scheduled_start_at', $pendingBooking->scheduled_start_at?->toIso8601String())
            ->assertJsonPath('data.pending_scheduled_request.request_expires_at', $pendingBooking->request_expires_at?->toIso8601String());
    }

    public function test_guest_can_view_public_reviews_without_authentication(): void
    {
        [$user, , $nearbyProfile, , $nearbyTherapist, $booking] = $this->createDiscoveryFixture();

        Review::create([
            'booking_id' => $booking->id,
            'reviewer_account_id' => $user->id,
            'reviewee_account_id' => $nearbyTherapist->id,
            'reviewer_role' => 'user',
            'rating_overall' => 5,
            'public_comment' => '落ち着いて受けられました。',
            'status' => Review::STATUS_VISIBLE,
        ]);

        $this->getJson("/api/therapists/{$nearbyProfile->public_id}/reviews")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_comment', '落ち着いて受けられました。');
    }

    public function test_therapist_can_view_own_public_detail_preview_while_authenticated(): void
    {
        [, , $nearbyProfile, , $nearbyTherapist] = $this->createDiscoveryFixture();

        $this->withToken($nearbyTherapist->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$nearbyProfile->public_id}")
            ->assertOk()
            ->assertJsonPath('data.public_id', $nearbyProfile->public_id)
            ->assertJsonPath('data.public_name', $nearbyProfile->public_name)
            ->assertJsonPath('data.is_self_view', true)
            ->assertJson(fn ($json) => $json
                ->where('data.photos.0.sort_order', 0)
                ->where('data.photos.0.url', fn (string $url) => str_contains($url, '/api/profile-photos/')
                    && str_contains($url, '/signed-file')
                    && str_contains($url, 'signature='))
                ->etc());
    }

    public function test_therapist_self_preview_exposes_private_photo_summary(): void
    {
        [, , $nearbyProfile, , $nearbyTherapist] = $this->createDiscoveryFixture();

        ProfilePhoto::create([
            'account_id' => $nearbyTherapist->id,
            'therapist_profile_id' => $nearbyProfile->id,
            'usage_type' => 'therapist_profile',
            'visibility' => ProfilePhoto::VISIBILITY_PRIVATE,
            'storage_key_encrypted' => Crypt::encryptString('profiles/self-preview-private.jpg'),
            'status' => ProfilePhoto::STATUS_APPROVED,
            'sort_order' => 0,
        ]);

        $this->withToken($nearbyTherapist->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$nearbyProfile->public_id}")
            ->assertOk()
            ->assertJsonPath('data.is_self_view', true)
            ->assertJsonCount(1, 'data.photos')
            ->assertJson(fn ($json) => $json
                ->where('data.photos.0.url', fn (string $url) => str_contains($url, '/api/profile-photos/')
                    && str_contains($url, '/signed-file')
                    && str_contains($url, 'signature='))
                ->where('data.private_photo_summary.count', 1)
                ->where('data.private_photo_summary.can_view', true)
                ->where('data.private_photo_summary.requires_login', false)
                ->where('data.private_photo_summary.requires_identity_verification', false)
                ->where('data.private_photo_summary.next_available_at', null)
                ->etc());
    }

    public function test_therapist_can_view_own_public_reviews_while_authenticated(): void
    {
        [$user, , $nearbyProfile, , $nearbyTherapist, $booking] = $this->createDiscoveryFixture();

        Review::create([
            'booking_id' => $booking->id,
            'reviewer_account_id' => $user->id,
            'reviewee_account_id' => $nearbyTherapist->id,
            'reviewer_role' => 'user',
            'rating_overall' => 5,
            'public_comment' => 'またお願いしたいです。',
            'status' => Review::STATUS_VISIBLE,
        ]);

        $this->withToken($nearbyTherapist->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$nearbyProfile->public_id}/reviews")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_comment', 'またお願いしたいです。');
    }

    public function test_blocked_or_unverified_therapists_are_hidden(): void
    {
        [$user, $address, $nearbyProfile] = $this->createDiscoveryFixture();

        $blockedTherapist = Account::factory()->create(['public_id' => 'acc_therapist_blocked']);
        $blockedProfile = TherapistProfile::create([
            'account_id' => $blockedTherapist->id,
            'public_id' => 'thp_blocked',
            'public_name' => 'Blocked Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => true,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_blocked_60',
            'therapist_profile_id' => $blockedProfile->id,
            'name' => 'Blocked Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $blockedProfile->id,
            'lat' => '35.6825000',
            'lng' => '139.7685000',
            'is_searchable' => true,
        ]);
        IdentityVerification::create([
            'account_id' => $blockedTherapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);
        AccountBlock::create([
            'blocker_account_id' => $user->id,
            'blocked_account_id' => $blockedTherapist->id,
            'reason_code' => 'unsafe',
        ]);

        $unverifiedTherapist = Account::factory()->create(['public_id' => 'acc_therapist_unverified']);
        $unverifiedProfile = TherapistProfile::create([
            'account_id' => $unverifiedTherapist->id,
            'public_id' => 'thp_unverified',
            'public_name' => 'Unverified Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => true,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_unverified_60',
            'therapist_profile_id' => $unverifiedProfile->id,
            'name' => 'Unverified Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $unverifiedProfile->id,
            'lat' => '35.6830000',
            'lng' => '139.7690000',
            'is_searchable' => true,
        ]);
        IdentityVerification::create([
            'account_id' => $unverifiedTherapist->id,
            'status' => IdentityVerification::STATUS_REJECTED,
            'is_age_verified' => false,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists?service_address_id={$address->public_id}")
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.public_id', $nearbyProfile->public_id);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->getJson("/api/therapists/{$blockedProfile->public_id}?service_address_id={$address->public_id}")
            ->assertNotFound();
    }

    private function createDiscoveryFixture(): array
    {
        $user = Account::factory()->create(['public_id' => 'acc_discovery_user']);
        $address = ServiceAddress::create([
            'public_id' => 'addr_discovery',
            'account_id' => $user->id,
            'place_type' => 'hotel',
            'prefecture' => 'Tokyo',
            'city' => 'Chiyoda',
            'address_line_encrypted' => Crypt::encryptString('Tokyo Station Hotel'),
            'lat' => '35.6812360',
            'lng' => '139.7671250',
            'is_default' => true,
        ]);

        $nearbyTherapist = Account::factory()->create(['public_id' => 'acc_therapist_near']);
        $nearbyProfile = TherapistProfile::create([
            'account_id' => $nearbyTherapist->id,
            'public_id' => 'thp_near',
            'public_name' => 'Nearby Therapist',
            'bio' => '落ち着いたボディケアを中心に、丁寧なリラクゼーションを提供します。',
            'height_cm' => 176,
            'weight_kg' => 68,
            'p_size_cm' => 14,
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => true,
            'rating_average' => 4.50,
            'review_count' => 8,
            'therapist_cancellation_count' => 1,
        ]);
        $nearbyPrimaryMenu = TherapistMenu::create([
            'public_id' => 'menu_near_90',
            'therapist_profile_id' => $nearbyProfile->id,
            'name' => 'Body Care 90',
            'duration_minutes' => 90,
            'base_price_amount' => 15000,
            'is_active' => true,
            'sort_order' => 0,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_near_60',
            'therapist_profile_id' => $nearbyProfile->id,
            'name' => 'Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
            'sort_order' => 1,
        ]);
        $booking = Booking::create([
            'public_id' => 'book_discovery_review',
            'user_account_id' => $user->id,
            'therapist_account_id' => $nearbyTherapist->id,
            'therapist_profile_id' => $nearbyProfile->id,
            'therapist_menu_id' => $nearbyPrimaryMenu->id,
            'service_address_id' => $address->id,
            'status' => Booking::STATUS_COMPLETED,
            'duration_minutes' => 60,
            'total_amount' => 10300,
            'therapist_net_amount' => 9400,
            'platform_fee_amount' => 600,
            'matching_fee_amount' => 300,
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $nearbyProfile->id,
            'lat' => '35.6820000',
            'lng' => '139.7680000',
            'is_searchable' => true,
        ]);
        IdentityVerification::create([
            'account_id' => $nearbyTherapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'birthdate_encrypted' => Crypt::encryptString(now()->subYears(32)->subMonth()->toDateString()),
            'birth_year' => now()->subYears(32)->subMonth()->year,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);
        ProfilePhoto::create([
            'account_id' => $nearbyTherapist->id,
            'therapist_profile_id' => $nearbyProfile->id,
            'usage_type' => 'therapist_profile',
            'storage_key_encrypted' => Crypt::encryptString('profiles/near.jpg'),
            'status' => ProfilePhoto::STATUS_APPROVED,
            'sort_order' => 0,
        ]);

        $farTherapist = Account::factory()->create(['public_id' => 'acc_therapist_far']);
        $farProfile = TherapistProfile::create([
            'account_id' => $farTherapist->id,
            'public_id' => 'thp_far',
            'public_name' => 'Far Therapist',
            'bio' => '遠方でも対応できる落ち着いた施術スタイルです。',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => true,
            'rating_average' => 4.90,
            'review_count' => 22,
            'therapist_cancellation_count' => 3,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_far_60',
            'therapist_profile_id' => $farProfile->id,
            'name' => 'Far Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
            'sort_order' => 0,
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $farProfile->id,
            'lat' => '35.6900000',
            'lng' => '139.7850000',
            'is_searchable' => true,
        ]);
        IdentityVerification::create([
            'account_id' => $farTherapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $offlineTherapist = Account::factory()->create(['public_id' => 'acc_therapist_offline']);
        $offlineProfile = TherapistProfile::create([
            'account_id' => $offlineTherapist->id,
            'public_id' => 'thp_offline',
            'public_name' => 'Offline Therapist',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => false,
        ]);
        TherapistMenu::create([
            'public_id' => 'menu_offline_60',
            'therapist_profile_id' => $offlineProfile->id,
            'name' => 'Offline Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);
        TherapistLocation::create([
            'therapist_profile_id' => $offlineProfile->id,
            'lat' => '35.6821000',
            'lng' => '139.7681000',
            'is_searchable' => true,
        ]);
        IdentityVerification::create([
            'account_id' => $offlineTherapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        return [$user, $address, $nearbyProfile, $farProfile, $nearbyTherapist, $booking];
    }
}
