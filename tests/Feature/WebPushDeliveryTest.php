<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\AppNotification;
use App\Models\PushSubscription;
use App\Services\Notifications\WebPushDeliveryService;
use GuzzleHttp\Handler\MockHandler;
use GuzzleHttp\HandlerStack;
use GuzzleHttp\Middleware;
use GuzzleHttp\Psr7\Response;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Log;
use Minishlink\WebPush\VAPID;
use Minishlink\WebPush\WebPush;
use Tests\TestCase;

class WebPushDeliveryTest extends TestCase
{
    use RefreshDatabase;

    private MockHandler $responses;

    private array $history = [];

    private Account $account;

    protected function setUp(): void
    {
        parent::setUp();

        $keys = VAPID::createVapidKeys();
        config([
            'services.web_push.subject' => 'mailto:push@example.test',
            'services.web_push.public_key' => $keys['publicKey'],
            'services.web_push.private_key' => $keys['privateKey'],
        ]);

        // Exercise the actual encryption and HTTP headers, without contacting a provider.
        $this->responses = new MockHandler;
        $stack = HandlerStack::create($this->responses);
        $stack->push(Middleware::history($this->history));
        $this->app->bind(WebPush::class, function ($app, array $parameters) use ($stack) {
            $parameters['clientOptions']['handler'] = $stack;

            return new WebPush(...$parameters);
        });
        $this->account = Account::factory()->create(['public_id' => 'acc_push']);
    }

    public function test_notifications_use_modern_encryption_without_a_topic_on_each_device(): void
    {
        $apple = $this->device();
        $android = $this->device('https://fcm.googleapis.com/fcm/send/mock');
        $this->responses->append(new Response(201), new Response(200));

        app(WebPushDeliveryService::class)->deliverForNotification($this->notification());

        $this->assertCount(2, $this->history);
        foreach ($this->history as ['request' => $request]) {
            $this->assertFalse($request->hasHeader('Topic'));
            $this->assertSame('aes128gcm', $request->getHeaderLine('Content-Encoding'));
            $this->assertSame('application/octet-stream', $request->getHeaderLine('Content-Type'));
            $this->assertTrue(str_starts_with($request->getHeaderLine('Authorization'), 'vapid t='));
            $this->assertSame('300', $request->getHeaderLine('TTL'));
            $this->assertFalse(str_contains((string) $request->getBody(), 'private message'));
        }
        $this->assertNotNull($apple->refresh()->last_used_at);
        $this->assertNotNull($android->refresh()->last_used_at);
    }

    public function test_device_check_only_sends_to_the_selected_registration_and_limits_requests(): void
    {
        $device = $this->device();
        $other = $this->device('https://web.push.apple.com/other');
        $this->responses->append(new Response(201), new Response(201), new Response(201));
        $this->withToken($this->account->createToken('api')->plainTextToken);
        for ($i = 0; $i < 3; $i++) {
            $this->postJson('/api/push-subscriptions/test', ['endpoint_hash' => $device->endpoint_hash])
                ->assertOk()->assertExactJson(['data' => ['accepted' => true]]);
        }
        $this->postJson('/api/push-subscriptions/test', ['endpoint_hash' => $device->endpoint_hash])
            ->assertStatus(429);
        $this->assertCount(3, $this->history);
        $this->assertNotNull($device->refresh()->last_used_at);
        $this->assertNull($other->refresh()->last_used_at);
        $this->assertDatabaseCount('notifications', 0);
    }

    public function test_device_check_requires_authentication_and_an_active_owned_registration(): void
    {
        $device = $this->device();
        $data = ['endpoint_hash' => $device->endpoint_hash];
        $this->postJson('/api/push-subscriptions/test', $data)->assertUnauthorized();
        $this->withToken($this->account->createToken('api')->plainTextToken);
        $this->postJson('/api/push-subscriptions/test', ['endpoint_hash' => 'invalid'])->assertUnprocessable();
        $device->update(['revoked_at' => now()]);
        $this->postJson('/api/push-subscriptions/test', $data)->assertStatus(409);
        $device->update(['account_id' => Account::factory()->create(['public_id' => 'acc_other'])->id, 'revoked_at' => null]);
        $this->postJson('/api/push-subscriptions/test', $data)->assertStatus(409);
        $this->assertCount(0, $this->history);
    }

    public function test_device_check_does_not_send_to_arbitrary_urls_or_follow_redirects(): void
    {
        $this->withToken($this->account->createToken('api')->plainTextToken);
        $untrusted = $this->device('https://web.push.apple.com.example.test/mock');
        $this->postJson('/api/push-subscriptions/test', ['endpoint_hash' => $untrusted->endpoint_hash])
            ->assertStatus(502);
        $this->assertCount(0, $this->history);

        $this->responses->append(new Response(302, ['Location' => 'https://example.test/']), new Response(200));
        $this->postJson('/api/push-subscriptions/test', ['endpoint_hash' => $this->device()->endpoint_hash])
            ->assertStatus(502);
        $this->assertCount(1, $this->history);
    }

    public function test_device_check_distinguishes_provider_rejection_and_expiration(): void
    {
        $device = $this->device();
        $data = ['endpoint_hash' => $device->endpoint_hash];
        $this->responses->append(new Response(400, [], '{"reason":"BadWebPushTopic","detail":"sensitive"}'), new Response(410));
        Log::spy();
        $this->withToken($this->account->createToken('api')->plainTextToken);
        $this->postJson('/api/push-subscriptions/test', $data)->assertStatus(502);
        $this->assertNull($device->refresh()->revoked_at);
        Log::shouldHaveReceived('warning')->once()->with('Web push delivery failed.', [
            'notification_id' => null,
            'notification_type' => 'push_test',
            'subscription_id' => $device->id,
            'provider' => 'apple',
            'http_status' => 400,
            'reason' => 'BadWebPushTopic',
        ]);
        $this->postJson('/api/push-subscriptions/test', $data)->assertStatus(410);
        $this->assertNotNull($device->refresh()->revoked_at);
        $this->assertSame('denied', $device->permission_status);
    }

    public function test_temporary_provider_errors_still_trigger_dm_retry(): void
    {
        $this->device();
        $this->responses->append(new Response(503));
        $this->expectException(\RuntimeException::class);
        $this->expectExceptionMessage('Push delivery failed.');
        app(WebPushDeliveryService::class)->deliverForNotification($this->notification());
    }

    private function notification(): AppNotification
    {
        $notification = new AppNotification([
            'account_id' => $this->account->id,
            'notification_type' => 'direct_message_received',
            'channel' => 'in_app',
            'title' => 'private message',
            'status' => AppNotification::STATUS_SENT,
        ]);
        $notification->id = 123;

        return $notification;
    }

    private function device(string $endpoint = 'https://web.push.apple.com/mock'): PushSubscription
    {
        return PushSubscription::create([
            'account_id' => $this->account->id,
            'endpoint_hash' => hash('sha256', $endpoint),
            'endpoint_encrypted' => Crypt::encryptString($endpoint),
            'p256dh_encrypted' => Crypt::encryptString(VAPID::createVapidKeys()['publicKey']),
            'auth_encrypted' => Crypt::encryptString(rtrim(strtr(base64_encode(random_bytes(16)), '+/', '-_'), '=')),
            'permission_status' => 'granted',
        ]);
    }
}
