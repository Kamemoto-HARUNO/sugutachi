<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\TherapistTravelRequestController;
use App\Models\Account;
use App\Models\AccountBlock;
use App\Models\AppNotification;
use App\Models\IdentityVerification;
use App\Models\TherapistProfile;
use App\Models\TherapistTravelRequest;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Mail;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

class TherapistTravelRequestApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_user_can_send_travel_request_and_therapist_receives_notification(): void
    {
        Mail::shouldReceive('raw')
            ->once()
            ->withArgs(function (string $body, $callback): bool {
                return str_contains($body, '新しい出張リクエスト')
                    && str_contains($body, '/therapist/travel-requests/')
                    && is_callable($callback);
            });

        $user = Account::factory()->create([
            'public_id' => 'acc_travel_user',
            'display_name' => 'Travel User',
        ]);
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        [$therapist, $profile] = $this->createTravelRequestableTherapist();

        $requestId = $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '福岡県',
                'message' => '来月に博多へ行く予定があるのでお願いしたいです。',
            ])
            ->assertCreated()
            ->assertJsonPath('data.prefecture', '福岡県')
            ->assertJsonPath('data.message', '来月に博多へ行く予定があるのでお願いしたいです。')
            ->assertJsonPath('data.status', TherapistTravelRequest::STATUS_UNREAD)
            ->assertJsonPath('data.sender.public_id', $user->userProfile->public_id)
            ->json('data.public_id');

        $this->assertDatabaseHas('therapist_travel_requests', [
            'public_id' => $requestId,
            'user_account_id' => $user->id,
            'therapist_account_id' => $therapist->id,
            'prefecture' => '福岡県',
            'status' => TherapistTravelRequest::STATUS_UNREAD,
        ]);

        $this->assertDatabaseHas('notifications', [
            'account_id' => $therapist->id,
            'notification_type' => 'travel_request_received',
            'channel' => 'in_app',
            'status' => 'sent',
        ]);

        $notification = AppNotification::query()->where('account_id', $therapist->id)->firstOrFail();
        $this->assertSame($requestId, data_get($notification->data_json, 'travel_request_id'));
    }

    public function test_user_cannot_send_duplicate_recent_travel_request_or_contact_exchange(): void
    {
        $user = Account::factory()->create(['public_id' => 'acc_travel_dup_user']);
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        [, $profile] = $this->createTravelRequestableTherapist();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '東京都',
                'message' => '東京方面でお願いしたいです。',
            ])
            ->assertCreated();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '東京都',
                'message' => 'もう一度送ります。',
            ])
            ->assertStatus(409);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '福岡県',
                'message' => 'mail me at test@example.com',
            ])
            ->assertUnprocessable();
    }

    public function test_user_cannot_send_when_blocked_or_rate_limited(): void
    {
        $user = Account::factory()->create(['public_id' => 'acc_travel_blocked_user']);
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        [$therapist, $profile] = $this->createTravelRequestableTherapist();

        AccountBlock::create([
            'blocker_account_id' => $therapist->id,
            'blocked_account_id' => $user->id,
            'reason_code' => 'unsafe',
        ]);

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '福岡県',
                'message' => 'blocked case',
            ])
            ->assertConflict();

        $this->getJson("/api/therapists/{$profile->public_id}/travel-request-limits")->assertConflict();
        AccountBlock::query()->delete();

        for ($i = 1; $i <= 5; $i++) {
            TherapistTravelRequest::create([
                'public_id' => 'trv_limit_'.$i,
                'user_account_id' => $user->id,
                'therapist_account_id' => $therapist->id,
                'therapist_profile_id' => $profile->id,
                'prefecture' => '県'.$i,
                'message_encrypted' => Crypt::encryptString('seed'),
                'status' => TherapistTravelRequest::STATUS_UNREAD,
                'created_at' => now()->subDays(2),
                'updated_at' => now()->subDays(2),
            ]);
        }

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '熊本県',
                'message' => 'limit hit',
            ])
            ->assertStatus(429);
    }

    public function test_limits_are_private_and_match_the_submission_window_for_each_recipient(): void
    {
        $this->freezeSecond();
        $sender = Account::factory()->create(['public_id' => 'acc_limit_sender']);
        $other = Account::factory()->create(['public_id' => 'acc_limit_other']);
        [$therapist, $profile] = $this->createTravelRequestableTherapist();
        $url = "/api/therapists/{$profile->public_id}/travel-request-limits";
        $this->getJson($url)->assertUnauthorized();
        foreach (['東京都', '長野県', '北海道', '大阪府', '京都府', '福岡県'] as $i => $area) {
            TherapistTravelRequest::create([
                'public_id' => 'trv_scope_'.$i,
                'user_account_id' => $sender->id,
                'therapist_account_id' => $therapist->id,
                'therapist_profile_id' => $profile->id,
                'prefecture' => $area,
                'message_encrypted' => Crypt::encryptString('test'),
                'status' => TherapistTravelRequest::STATUS_ARCHIVED,
                'created_at' => now()->subDays(8 - $i),
            ]);
        }
        Sanctum::actingAs($sender);
        $this->getJson($url)->assertOk()
            ->assertJsonPath('data.remaining', 0)
            ->assertJsonPath('data.quota_available_at', now()->addSecond()->toJSON())
            ->assertJsonPath('data.area_available_at.長野県', now()->addSecond()->toJSON())
            ->assertJsonMissingPath('data.area_available_at.東京都')
            ->assertJsonCount(5, 'data.area_available_at');
        $this->travel(2)->seconds();
        $this->getJson($url)->assertOk()
            ->assertJsonPath('data.remaining', 1)
            ->assertJsonPath('data.quota_available_at', null)
            ->assertJsonMissingPath('data.area_available_at.長野県');
        [, $anotherProfile] = $this->createTravelRequestableTherapist();
        $this->getJson("/api/therapists/{$anotherProfile->public_id}/travel-request-limits")
            ->assertOk()->assertJsonPath('data.remaining', 1)->assertJsonCount(0, 'data.area_available_at');
        Sanctum::actingAs($other);
        $this->getJson($url)->assertOk()->assertJsonPath('data.remaining', 5)->assertJsonCount(0, 'data.area_available_at');
        $this->assertDatabaseCount('therapist_travel_requests', 6);
    }

    public function test_user_cannot_send_when_temporarily_restricted(): void
    {
        $user = Account::factory()->create([
            'public_id' => 'acc_travel_restricted_user',
            'travel_request_restricted_until' => now()->addDays(3),
            'travel_request_restriction_reason' => 'policy_warning',
        ]);
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        [, $profile] = $this->createTravelRequestableTherapist();

        $this->withToken($user->createToken('api')->plainTextToken)
            ->postJson("/api/therapists/{$profile->public_id}/travel-requests", [
                'prefecture' => '福岡県',
                'message' => 'restricted case',
            ])
            ->assertStatus(429)
            ->assertJsonPath('message', 'Travel request sending is temporarily restricted.')
            ->assertJsonPath('reason_code', 'policy_warning');
        $this->getJson("/api/therapists/{$profile->public_id}/travel-request-limits")
            ->assertOk()
            ->assertJsonPath('data.restricted_until', $user->fresh()->travel_request_restricted_until->toJSON())
            ->assertJsonMissingPath('data.reason_code');
    }

    public function test_therapist_can_list_show_read_and_archive_travel_requests(): void
    {
        $sender = Account::factory()->create([
            'public_id' => 'acc_travel_sender',
            'display_name' => 'Sender Name',
        ]);
        [$therapist, $profile] = $this->createTravelRequestableTherapist();
        $otherTherapist = Account::factory()->create(['public_id' => 'acc_other_therapist']);

        $travelRequest = TherapistTravelRequest::create([
            'public_id' => 'trv_read_case',
            'user_account_id' => $sender->id,
            'therapist_account_id' => $therapist->id,
            'therapist_profile_id' => $profile->id,
            'prefecture' => '福岡県',
            'message_encrypted' => Crypt::encryptString('福岡でお願いしたいです。'),
            'status' => TherapistTravelRequest::STATUS_UNREAD,
        ]);

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->getJson('/api/me/therapist/travel-requests?status=unread&q=Sender')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.public_id', $travelRequest->public_id)
            ->assertJsonPath('data.0.message', '福岡でお願いしたいです。')
            ->assertJsonPath('data.0.sender.display_name', 'Sender Name');

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->getJson("/api/me/therapist/travel-requests/{$travelRequest->public_id}")
            ->assertOk()
            ->assertJsonPath('data.public_id', $travelRequest->public_id);

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/me/therapist/travel-requests/{$travelRequest->public_id}/read")
            ->assertOk()
            ->assertJsonPath('data.status', TherapistTravelRequest::STATUS_READ);

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/me/therapist/travel-requests/{$travelRequest->public_id}/archive")
            ->assertOk()
            ->assertJsonPath('data.status', TherapistTravelRequest::STATUS_ARCHIVED);

        $this->assertDatabaseHas('therapist_travel_requests', [
            'public_id' => $travelRequest->public_id,
            'status' => TherapistTravelRequest::STATUS_ARCHIVED,
        ]);

        Sanctum::actingAs($otherTherapist);

        $this->flushHeaders()
            ->getJson("/api/me/therapist/travel-requests/{$travelRequest->public_id}")
            ->assertNotFound();
    }

    public function test_old_travel_search_links_are_cleaned_before_analytics_initialization(): void
    {
        config(['services.gtm.enabled' => true, 'services.gtm.container_id' => 'GTM-TEST']);
        $this->withoutVite();
        foreach (['/therapist/travel-requests', '/therapist/travel-requests/trv_example'] as $path) {
            $this->get($path.'?q=private-search&status=unread')
                ->assertOk()
                ->assertSeeInOrder(['history.replaceState', 'gtm.start'], false)
                ->assertDontSee('private-search', false);
        }
        $this->get('/therapists?q=area')->assertOk()->assertDontSee('travelQuery', false);
    }

    public function test_only_official_prefecture_names_consume_quota(): void
    {
        Mail::fake();
        $user = Account::factory()->create();
        $user->userProfile()->firstOrCreate(['account_id' => $user->id]);
        [, $profile] = $this->createTravelRequestableTherapist();
        Sanctum::actingAs($user);
        $url = "/api/therapists/{$profile->public_id}";

        $this->postJson($url.'/travel-requests', ['prefecture' => '東京都', 'message' => '金曜日の夜を希望します。'])
            ->assertCreated();
        foreach (['東京', '東京都新宿区', '架空県'] as $area) {
            $this->postJson($url.'/travel-requests', ['prefecture' => $area, 'message' => '金曜日の夜を希望します。'])
                ->assertUnprocessable()
                ->assertJsonValidationErrors('prefecture');
        }
        $this->getJson($url.'/travel-request-limits')->assertOk()
            ->assertJsonPath('data.remaining', 4)
            ->assertJsonCount(1, 'data.area_available_at');
        $this->assertDatabaseCount('therapist_travel_requests', 1);
    }

    public function test_stale_read_and_repeated_archive_preserve_archive_and_first_timestamps(): void
    {
        [$therapist, $profile] = $this->createTravelRequestableTherapist();
        $stale = TherapistTravelRequest::create([
            'public_id' => 'trv_stale_read',
            'user_account_id' => Account::factory()->create()->id,
            'therapist_account_id' => $therapist->id,
            'therapist_profile_id' => $profile->id,
            'prefecture' => '大阪府',
            'message_encrypted' => Crypt::encryptString('週末を希望します。'),
            'status' => TherapistTravelRequest::STATUS_UNREAD,
        ]);
        $request = Request::create('/', 'POST');
        $request->setUserResolver(fn () => $therapist);
        $controller = app(TherapistTravelRequestController::class);
        $controller->archive($request, $stale->fresh());
        $first = $stale->fresh();
        $this->assertNotNull($first->read_at);
        $this->assertNotNull($first->archived_at);

        $this->travel(1)->minute();
        $controller->read($request, $stale);
        $this->assertSame(TherapistTravelRequest::STATUS_ARCHIVED, $stale->fresh()->status);
        $controller->archive($request, $stale->fresh());
        $final = $stale->fresh();
        $this->assertTrue($first->read_at->equalTo($final->read_at));
        $this->assertTrue($first->archived_at->equalTo($final->archived_at));
    }

    private function createTravelRequestableTherapist(): array
    {
        $therapist = Account::factory()->create([
            'public_id' => 'acc_therapist_travel_'.fake()->unique()->numerify('###'),
            'display_name' => 'Travel Therapist',
        ]);

        IdentityVerification::create([
            'account_id' => $therapist->id,
            'status' => IdentityVerification::STATUS_APPROVED,
            'is_age_verified' => true,
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now(),
        ]);

        $profile = TherapistProfile::create([
            'account_id' => $therapist->id,
            'public_id' => 'thp_travel_'.fake()->unique()->numerify('###'),
            'public_name' => 'Travel Therapist Profile',
            'profile_status' => TherapistProfile::STATUS_APPROVED,
            'training_status' => 'completed',
            'photo_review_status' => 'approved',
        ]);

        $therapist->roleAssignments()->create([
            'role' => 'therapist',
            'status' => 'active',
            'granted_at' => now(),
        ]);

        return [$therapist, $profile];
    }
}
