<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\IdentityVerification;
use App\Models\ProfilePhoto;
use App\Models\RoleRelationship;
use App\Models\TherapistFavorite;
use App\Models\TherapistLocation;
use App\Models\TherapistMenu;
use App\Models\TherapistProfile;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Tests\TestCase;

class GayMassageAreaSeoTest extends TestCase
{
    use RefreshDatabase;

    public function test_only_areas_with_public_therapists_are_returned(): void
    {
        $profile = $this->createPublicTherapistAt('thp_fukuoka', 'Fukuoka Therapist', 33.5902000, 130.4017000);

        $this->getJson('/api/gay-massage-areas')
            ->assertOk()
            ->assertJsonCount(1, 'data.areas')
            ->assertJsonPath('data.areas.0.slug', 'fukuoka');

        $this->getJson('/api/gay-massage-areas/fukuoka')
            ->assertOk()
            ->assertJsonPath('data.area.slug', 'fukuoka')
            ->assertJsonPath('data.area.therapist_count', 1)
            ->assertJsonPath('data.therapists.0.public_id', $profile->public_id)
            ->assertJsonPath('data.therapists.0.photos.0.sort_order', 0)
            ->assertJsonPath('data.therapists.0.photos.0.url', fn (string $url) => str_contains($url, '/api/profile-photos/')
                && str_ends_with($url, '/file'));

        $this->getJson('/api/gay-massage-areas/tokyo')->assertNotFound();
    }

    public function test_area_counts_include_all_pages_and_order_is_stable(): void
    {
        for ($i = 1; $i <= 13; $i++) {
            $this->createPublicTherapistAt("thp_$i", "Test $i", 33.59, 130.40);
        }
        $this->createPublicTherapistAt('hidden', 'Hidden', 33.59, 130.40)->update(['is_listed' => false]);

        $this->getJson('/api/gay-massage-areas')->assertJsonPath('data.areas.0.therapist_count', 13);
        $this->getJson('/api/gay-massage-areas/fukuoka')->assertOk()
            ->assertJsonCount(12, 'data.therapists')
            ->assertJsonPath('data.area.therapist_count', 13)
            ->assertJsonPath('data.last_page', 2)
            ->assertJsonPath('data.therapists.11.public_id', 'thp_12');
        $this->getJson('/api/gay-massage-areas/fukuoka?page=2')->assertOk()
            ->assertJsonPath('data.current_page', 2)
            ->assertJsonCount(1, 'data.therapists')
            ->assertJsonPath('data.therapists.0.public_id', 'thp_13');
        $this->getJson('/api/gay-massage-areas/fukuoka?page=3')->assertOk()
            ->assertJsonCount(0, 'data.therapists')->assertJsonPath('data.last_page', 2);
        $this->getJson('/api/gay-massage-areas/fukuoka?page=0')->assertUnprocessable();
    }

    public function test_counts_and_cards_respect_the_viewer_and_favorites(): void
    {
        $viewer = $this->createPublicTherapistAt('self', 'Self', 33.59, 130.40)->account;
        $visible = $this->createPublicTherapistAt('visible', 'Visible', 33.59, 130.40);
        TherapistFavorite::create([
            'user_account_id' => $viewer->id,
            'therapist_account_id' => $visible->account_id,
            'therapist_profile_id' => $visible->id,
        ]);
        foreach (['user_blocked_at', 'therapist_blocked_at'] as $column) {
            $other = $this->createPublicTherapistAt($column, 'Other', 35.68, 139.76);
            RoleRelationship::create([
                'public_id' => 'rel_'.$column,
                'user_account_id' => $viewer->id,
                'therapist_account_id' => $other->account_id,
                $column => now(),
            ]);
        }

        $this->getJson('/api/gay-massage-areas')->assertJsonCount(2, 'data.areas');
        $this->getJson('/api/gay-massage-areas/fukuoka')->assertJsonPath('data.therapists.1.is_favorited', false);
        $this->withToken($viewer->createToken('api')->plainTextToken);
        $this->getJson('/api/gay-massage-areas')->assertOk()
            ->assertJsonCount(1, 'data.areas')->assertJsonPath('data.areas.0.therapist_count', 1);
        $this->getJson('/api/gay-massage-areas/tokyo')->assertNotFound();
        $this->getJson('/api/gay-massage-areas/fukuoka')->assertOk()
            ->assertJsonCount(1, 'data.therapists')
            ->assertJsonPath('data.therapists.0.public_id', 'visible')
            ->assertJsonPath('data.therapists.0.favorite_count', 1)
            ->assertJsonPath('data.therapists.0.is_favorited', true)
            ->assertJsonMissingPath('data.therapists.0.location');
    }

    public function test_expired_token_does_not_fall_back_to_guest_results(): void
    {
        $this->createPublicTherapistAt('visible', 'Visible', 33.59, 130.40);
        $this->withToken('expired-session');
        $this->getJson('/api/gay-massage-areas')->assertUnauthorized()->assertJsonMissingPath('data');
        $this->getJson('/api/gay-massage-areas/fukuoka')->assertUnauthorized()->assertJsonMissingPath('data');
    }

    public function test_only_searchable_locations_and_active_custom_bases_contribute_to_area_counts(): void
    {
        $profile = $this->createPublicTherapistAt('offline', 'Offline', 33.59, 130.40);
        $profile->update(['is_online' => false]);
        $profile->location()->update(['is_searchable' => false]);
        $slot = $profile->availabilitySlots()->create([
            'public_id' => 'test_slot',
            'start_at' => now()->addDay(),
            'end_at' => now()->addDay()->addHour(),
            'dispatch_base_type' => 'default',
            'custom_dispatch_base_lat' => 35.68,
            'custom_dispatch_base_lng' => 139.76,
        ]);
        $this->getJson('/api/gay-massage-areas')->assertJsonCount(0, 'data.areas');
        $this->get('/sitemap.xml')->assertDontSee('/gay-massage/fukuoka')->assertDontSee('/gay-massage/tokyo');
        $slot->update(['dispatch_base_type' => 'custom']);
        $this->getJson('/api/gay-massage-areas')->assertJsonCount(1, 'data.areas')
            ->assertJsonPath('data.areas.0.slug', 'tokyo');
        $this->getJson('/api/gay-massage-areas/tokyo')->assertOk()
            ->assertJsonPath('data.therapists.0.is_online', false)
            ->assertJsonMissingPath('data.therapists.0.custom_dispatch_base_lat');
        $slot->update(['status' => 'hidden']);
        $this->getJson('/api/gay-massage-areas/tokyo')->assertNotFound();
        $slot->update(['status' => 'published', 'start_at' => now()->subHours(2), 'end_at' => now()->subHour()]);
        $this->getJson('/api/gay-massage-areas')->assertJsonCount(0, 'data.areas');
    }

    public function test_empty_area_page_is_not_served_to_crawlers(): void
    {
        $this->createPublicTherapistAt('thp_fukuoka', 'Fukuoka Therapist', 33.5902000, 130.4017000);

        $this->get('/gay-massage/fukuoka')->assertOk();
        foreach (['tokyo', 'unknown'] as $slug) {
            $this->get('/gay-massage/'.$slug)->assertNotFound()
                ->assertViewIs('app')
                ->assertSee('<meta name="robots" content="noindex,nofollow">', false);
        }
    }

    public function test_area_pages_render_server_side_seo_meta(): void
    {
        config()->set('app.url', 'https://sugutachi.com');

        $this->createPublicTherapistAt('thp_fukuoka', 'Fukuoka Therapist', 33.5902000, 130.4017000);

        $this->get('/gay-massage')
            ->assertOk()
            ->assertSee('<title>ゲイマッサージ・男性向け出張マッサージを探す | すぐタチ</title>', false)
            ->assertSee('<link rel="canonical" href="https://sugutachi.com/gay-massage">', false)
            ->assertSee('application/ld+json', false);

        $this->get('/gay-massage/fukuoka')
            ->assertOk()
            ->assertSee('<title>福岡のゲイマッサージ・男性向け出張マッサージ | すぐタチ</title>', false)
            ->assertSee('福岡で公開中のタチキャストを、写真・口コミ・プロフィールから確認できます。正確な拠点情報は公開せず、予約時も安心して比較できる情報に絞って掲載しています。', false)
            ->assertSee('<link rel="canonical" href="https://sugutachi.com/gay-massage/fukuoka">', false)
            ->assertSee('"@type":"BreadcrumbList"', false);
    }

    public function test_sitemap_includes_only_active_area_pages(): void
    {
        $this->createPublicTherapistAt('thp_fukuoka', 'Fukuoka Therapist', 33.5902000, 130.4017000);

        $response = $this->get('/sitemap.xml')->assertOk();

        $response->assertSee('/gay-massage/fukuoka', false);
        $response->assertDontSee('/gay-massage/tokyo', false);
        $response->assertDontSee('/gay-massage/osaka', false);
        $response->assertDontSee('/gay-massage/aichi', false);
    }

    private function createPublicTherapistAt(string $publicId, string $name, float $lat, float $lng): TherapistProfile
    {
        $account = Account::factory()->create();

        IdentityVerification::create([
            'account_id' => $account->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $profile = TherapistProfile::create([
            'account_id' => $account->id,
            'public_id' => $publicId,
            'public_name' => $name,
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'is_online' => true,
            'is_listed' => true,
            'rating_average' => 4.8,
            'review_count' => 3,
            'approved_at' => now(),
        ]);

        TherapistMenu::create([
            'therapist_profile_id' => $profile->id,
            'public_id' => 'menu_'.$publicId,
            'name' => 'Body Care 60',
            'duration_minutes' => 60,
            'base_price_amount' => 12000,
            'is_active' => true,
        ]);

        TherapistLocation::create([
            'therapist_profile_id' => $profile->id,
            'lat' => $lat,
            'lng' => $lng,
            'is_searchable' => true,
        ]);

        ProfilePhoto::create([
            'account_id' => $account->id,
            'therapist_profile_id' => $profile->id,
            'usage_type' => 'therapist_profile',
            'storage_key_encrypted' => Crypt::encryptString('photos/'.$publicId.'.jpg'),
            'status' => ProfilePhoto::STATUS_APPROVED,
            'visibility' => ProfilePhoto::VISIBILITY_PUBLIC,
            'sort_order' => 0,
        ]);

        return $profile;
    }
}
