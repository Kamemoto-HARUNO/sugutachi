<?php

namespace Tests\Feature;

use App\Models\AccountBlock;
use App\Models\Report;
use App\Models\RoleRelationship;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\Concerns\CreatesDirectMessageFixtures;
use Tests\TestCase;

class RoleReportHistoryTest extends TestCase
{
    use CreatesDirectMessageFixtures;
    use RefreshDatabase;

    public function test_booking_and_dm_history_and_counts_are_scoped_to_the_reporting_mode(): void
    {
        config(['direct_messages.enabled' => true]);
        $a = $this->dual('A');
        $b = $this->dual('B');
        $booking = $this->booking($a, $b, 'completed');
        $reverse = $this->booking($b, $a, 'completed');
        $thread = $this->start($b, $a)->assertCreated()->json('data.thread.public_id');

        $this->asAccount($a)->postJson('/api/reports', [
            'role' => 'therapist', 'booking_id' => $booking->public_id, 'category' => 'other',
        ])->assertNotFound();
        $id = $this->postJson('/api/reports', [
            'role' => 'user', 'booking_id' => $booking->public_id, 'category' => 'safety_concern', 'detail' => 'user detail',
        ])->assertCreated()->assertJsonPath('data.reporter_role', 'user')->json('data.public_id');
        $dm = $this->postJson("/api/therapist/direct-messages/{$thread}/reports", [
            'category' => 'safety_concern', 'detail' => 'cast detail',
        ])->assertCreated()->json('data.public_id');
        Report::create([
            'public_id' => 'rep_legacy', 'booking_id' => $reverse->id, 'reporter_account_id' => $a->id,
            'target_account_id' => $b->id, 'category' => 'booking_interrupted', 'severity' => 'high', 'status' => 'resolved',
        ]);
        Report::create([
            'public_id' => 'rep_unknown', 'reporter_account_id' => $a->id,
            'category' => 'other', 'severity' => 'medium', 'status' => 'open',
        ]);

        $this->getJson('/api/reports?role=user&category=safety_concern')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.public_id', $id)
            ->assertJsonPath('data.0.target_profile.display_name', 'Bキャスト')
            ->assertJsonPath('meta.total_count', 2)->assertJsonPath('meta.resolved_count', 0)
            ->assertJsonMissingPath('data.0.detail');
        $this->getJson('/api/reports?role=therapist&status=resolved')->assertOk()
            ->assertJsonCount(1, 'data')->assertJsonPath('data.0.public_id', 'rep_legacy')
            ->assertJsonPath('data.0.reporter_role', 'therapist')
            ->assertJsonPath('data.0.target_profile.display_name', 'B利用者')
            ->assertJsonPath('meta.total_count', 2)->assertJsonPath('meta.open_count', 1)
            ->assertJsonPath('meta.resolved_count', 1);
        $this->getJson("/api/reports/{$dm}?role=therapist")->assertOk()
            ->assertJsonPath('data.detail', 'cast detail')->assertJsonPath('data.direct_message_thread_id', $thread)
            ->assertJsonMissingPath('data.dm_evidence_encrypted');
        $this->getJson("/api/reports/{$dm}?role=user")->assertNotFound();
        $this->getJson("/api/reports/{$id}?role=therapist")->assertNotFound();
        $this->getJson('/api/reports/rep_unknown?role=user')->assertOk()->assertJsonPath('data.reporter_role', null);
        $this->getJson('/api/reports/rep_unknown?role=therapist')->assertNotFound();
        $this->getJson('/api/reports?role=admin')->assertUnprocessable();
        $this->asAccount($b)->getJson("/api/reports/{$id}?role=user")->assertNotFound();
        $a->roleAssignments()->where('role', 'therapist')->update(['revoked_at' => now()]);
        $this->asAccount($a)->getJson('/api/reports?role=therapist')->assertForbidden();
    }

    public function test_only_own_blocks_in_this_mode_or_shared_settings_are_shown(): void
    {
        $a = $this->dual('A');
        $b = $this->dual('B');
        $booking = $this->booking($a, $b, 'completed');
        $rev = $this->booking($b, $a, 'completed');
        foreach ([$booking, $rev] as $item) {
            $this->asAccount($a)->postJson('/api/reports', ['booking_id' => $item->public_id, 'category' => 'other'])->assertCreated();
        }
        $path = '/api/user/relationships/for-booking/'.$booking->public_id;
        $rel = $this->getJson($path)->assertOk()->assertJsonPath('data.legacy_blocked_by_me', false)->json('data.public_id');
        RoleRelationship::wherePublicId($rel)->update(['therapist_blocked_at' => now()]);
        AccountBlock::create(['blocker_account_id' => $b->id, 'blocked_account_id' => $a->id]);
        $this->getJson('/api/reports?role=user')->assertOk()->assertJsonPath('data.0.blocked_by_me', false);
        RoleRelationship::wherePublicId($rel)->update(['user_blocked_at' => now()]);
        $id = $this->getJson('/api/reports?role=user')->assertOk()->assertJsonPath('data.0.blocked_by_me', true)
            ->assertJsonMissingPath('data.0.own_role_block')->json('data.0.public_id');
        $this->getJson("/api/reports/{$id}?role=user")->assertOk()->assertJsonPath('data.blocked_by_me', true);
        $this->getJson('/api/reports?role=therapist')->assertOk()->assertJsonPath('data.0.blocked_by_me', false);
        AccountBlock::create(['blocker_account_id' => $a->id, 'blocked_account_id' => $b->id]);
        $this->getJson($path)->assertOk()->assertJsonPath('data.legacy_blocked_by_me', true);
        $this->getJson('/api/reports?role=therapist')->assertOk()->assertJsonPath('data.0.blocked_by_me', true);
    }
}
