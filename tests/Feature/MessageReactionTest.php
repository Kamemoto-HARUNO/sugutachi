<?php

namespace Tests\Feature;

use App\Models\DirectMessage;
use App\Models\RoleRelationship;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Concerns\CreatesDirectMessageFixtures;
use Tests\TestCase;

class MessageReactionTest extends TestCase
{
    use CreatesDirectMessageFixtures;
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        config(['direct_messages.enabled' => true]);
        Storage::fake('local');
    }

    public function test_each_role_can_set_change_and_remove_its_own_reaction_without_sending_or_reading(): void
    {
        $user = $this->dual('A');
        $cast = $this->dual('B');
        $dm = $this->start($user, $cast)->assertCreated()->json('data');
        $thread = $dm['thread']['public_id'];
        $id = $dm['message']['public_id'];
        $booking = $this->booking($user, $cast);
        $messages = "/api/bookings/{$booking->public_id}/messages";
        $bookingId = $this->asAccount($user)->postJson($messages, ['body' => 'こんにちは'])->assertCreated()->json('data.id');

        $notifications = DB::table('notifications')->count();
        foreach ([
            ["/api/therapist/direct-messages/{$thread}/messages/{$id}", "/api/user/direct-messages/{$thread}/messages/{$id}"],
            ["{$messages}/{$bookingId}", "{$messages}/{$bookingId}"],
        ] as [$castPath, $userPath]) {
            $this->asAccount($cast)->putJson($castPath.'/reaction', [])->assertUnprocessable();
            $this->putJson($castPath.'/reaction', ['reaction' => 'arbitrary text'])->assertUnprocessable();
            $this->putJson($castPath.'/reaction', ['reaction' => '❤️'])->assertOk()->assertJsonPath('data.therapist', '❤️');
            $this->putJson($castPath.'/reaction', ['reaction' => '❤️'])->assertOk()->assertJsonPath('data.version', 1);
            $this->asAccount($user)->putJson($userPath.'/reaction', ['reaction' => '❤️'])->assertOk()
                ->assertJsonPath('data.therapist', '❤️')->assertJsonPath('data.user', '❤️');
            $this->asAccount($cast)->putJson($castPath.'/reaction', ['reaction' => '👍'])->assertOk()
                ->assertJsonPath('data.user', '❤️')->assertJsonPath('data.therapist', '👍');
            $this->asAccount($user)->putJson($userPath.'/reaction', ['reaction' => null])->assertOk()
                ->assertJsonPath('data.user', null)->assertJsonPath('data.therapist', '👍');
        }

        $this->postJson("/api/user/direct-messages/{$thread}/states", ['message_ids' => [$id]])
            ->assertOk()->assertJsonPath('data.0.reactions.therapist', '👍');
        foreach ([$messages, "/api/user/direct-messages/{$thread}"] as $url) {
            $this->getJson($url)->assertOk()->assertJsonCount(1, 'data')
                ->assertJsonPath('data.0.reactions.therapist', '👍')->assertJsonPath('data.0.is_read', false);
        }
        $this->assertDatabaseCount('notifications', $notifications);
        $this->assertDatabaseCount('direct_message_deliveries', 2);
    }

    public function test_dm_reactions_respect_participant_role_thread_pause_expiry_and_block(): void
    {
        $a = $this->dual('A');
        $b = $this->dual('B');
        $c = $this->dual('C');
        $first = $this->start($a, $b)->json('data');
        $second = $this->start($c, $b)->json('data');
        $thread = '/api/therapist/direct-messages/'.$first['thread']['public_id'];
        $path = $thread.'/messages/'.$first['message']['public_id'].'/reaction';
        $body = ['reaction' => '😂'];

        $this->asAccount($a)->putJson($path, $body)->assertNotFound();
        $this->asAccount($c)->putJson($path, $body)->assertNotFound();
        $this->asAccount($b)->putJson($thread.'/messages/'.$second['message']['public_id'].'/reaction', $body)->assertNotFound();
        $this->patchJson($thread.'/preferences', ['paused' => true])->assertOk();
        $this->putJson($path, $body)->assertConflict();
        $this->patchJson($thread.'/preferences', ['paused' => false])->assertOk();
        DirectMessage::where('public_id', $first['message']['public_id'])->update(['expires_at' => now()->subMinute()]);
        $this->putJson($path, $body)->assertNotFound();
        RoleRelationship::where('user_account_id', $c->id)->update(['user_blocked_at' => now()]);
        $this->putJson('/api/therapist/direct-messages/'.$second['thread']['public_id'].'/messages/'.$second['message']['public_id'].'/reaction', $body)->assertConflict();
        $this->assertSame(0, DirectMessage::whereNotNull('reactions')->count());
    }

    public function test_booking_reactions_respect_participation_booking_block_and_closure(): void
    {
        $user = $this->dual('A');
        $cast = $this->dual('B');
        $booking = $this->booking($user, $cast);
        $other = $this->booking($user, $cast);
        $messages = "/api/bookings/{$booking->public_id}/messages";
        $id = $this->asAccount($user)->postJson($messages, ['body' => 'テスト'])->assertCreated()->json('data.id');
        $path = "$messages/$id/reaction";
        $body = ['reaction' => '🙏'];
        $this->asAccount($this->dual('C'))->putJson($path, $body)->assertNotFound();
        $this->asAccount($cast)->putJson("/api/bookings/{$other->public_id}/messages/$id/reaction", $body)->assertNotFound();
        RoleRelationship::where('user_account_id', $user->id)->update(['user_blocked_at' => now()]);
        $this->putJson($path, $body)->assertConflict();
        RoleRelationship::where('user_account_id', $user->id)->update(['user_blocked_at' => null]);
        $this->postJson($messages.'/close')->assertOk();
        $this->putJson($path, $body)->assertConflict();
        $this->asAccount($user)->putJson($path, $body)->assertNotFound();
        $this->assertNull($booking->messages()->firstOrFail()->reactions);
    }

    public function test_image_deletion_clears_reactions_and_prevents_new_ones(): void
    {
        $user = $this->dual('A');
        $cast = $this->dual('B');
        $booking = $this->booking($user, $cast);
        $messages = "/api/bookings/{$booking->public_id}/messages";
        $dm = $this->asAccount($user)->post('/api/user/direct-messages', [
            'target_therapist_profile_id' => $cast->therapistProfile->public_id,
            'client_message_id' => 'image',
            'image' => UploadedFile::fake()->image('photo.jpg'),
        ], ['Accept' => 'application/json'])->assertCreated()->json('data');
        $id = $this->post($messages, ['image' => UploadedFile::fake()->image('place.jpg')], ['Accept' => 'application/json'])
            ->assertCreated()->json('data.id');
        foreach (["$messages/$id", '/api/user/direct-messages/'.$dm['thread']['public_id'].'/messages/'.$dm['message']['public_id']] as $path) {
            $this->putJson($path.'/reaction', ['reaction' => '😮'])->assertOk();
            $this->deleteJson($path.'/image')->assertOk()->assertJsonPath('data.reactions', null);
            $this->putJson($path.'/reaction', ['reaction' => '😢'])->assertNotFound();
        }
        $this->assertNull(DirectMessage::firstOrFail()->reactions);
        $this->assertNull($booking->messages()->firstOrFail()->reactions);
    }
}
