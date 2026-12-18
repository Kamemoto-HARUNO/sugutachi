<?php

namespace App\Services\Notifications;

use App\Models\AppNotification;
use App\Models\PushSubscription;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Log;
use Minishlink\WebPush\MessageSentReport;
use Minishlink\WebPush\Subscription;
use Minishlink\WebPush\WebPush;
use Throwable;

class WebPushDeliveryService
{
    public function deliverForNotification(AppNotification $notification): void
    {
        if (! $this->isConfigured()) {
            return;
        }

        if ($notification->channel !== 'in_app' || $notification->status !== AppNotification::STATUS_SENT) {
            return;
        }

        $subscriptions = PushSubscription::query()
            ->where('account_id', $notification->account_id)
            ->where('permission_status', 'granted')
            ->whereNull('revoked_at')
            ->get();

        if ($subscriptions->isEmpty()) {
            return;
        }

        $this->send($subscriptions, $this->buildPayload($notification), $notification);
    }

    public function sendTest(PushSubscription $subscription): bool
    {
        if (! $this->isConfigured() || $subscription->permission_status !== 'granted' || $subscription->revoked_at) {
            return false;
        }

        // A device check must not create an inbox entry or trigger email or other devices.
        return $this->send([$subscription], [
            'title' => 'すぐタチ テスト通知',
            'body' => 'この端末でプッシュ通知を受け取りました。',
            'icon' => '/apple-touch-icon.png',
            'data' => ['notification_type' => 'push_test', 'target_path' => '/notifications'],
        ]);
    }

    /** @param iterable<PushSubscription> $subscriptions */
    private function send(iterable $subscriptions, array $data, ?AppNotification $notification = null): bool
    {
        $retry = in_array($notification?->notification_type, ['direct_message_received', 'dm_system_notice'], true);
        $context = [
            'notification_id' => $notification?->id,
            'notification_type' => $notification?->notification_type ?? 'push_test',
        ];

        try {
            $payload = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
            $client = $this->client();
            $queued = [];
            foreach ($subscriptions as $subscription) {
                try {
                    $endpoint = Crypt::decryptString($subscription->endpoint_encrypted);
                    $provider = $this->provider($endpoint);
                    if ($notification === null && $provider === 'other') {
                        Log::warning('Web push test destination unsupported.', $context);

                        return false;
                    }

                    // Apple rejects some notification IDs as Topic values. Keep the
                    // display tag in the payload, but omit the optional HTTP header.
                    $client->queueNotification(Subscription::create([
                        'endpoint' => $endpoint,
                        'contentEncoding' => 'aes128gcm',
                        'keys' => [
                            'p256dh' => Crypt::decryptString($subscription->p256dh_encrypted),
                            'auth' => Crypt::decryptString($subscription->auth_encrypted),
                        ],
                    ]), $payload);
                    $queued[hash('sha256', $endpoint)] = [$subscription, $provider];
                } catch (Throwable) {
                    Log::warning('Web push subscription unavailable.', $context + ['subscription_id' => $subscription->id]);
                }
            }

            $accepted = false;
            $failed = false;
            foreach ($client->flush() as $report) {
                $entry = $queued[hash('sha256', $report->getEndpoint())] ?? null;
                if (! $entry) {
                    Log::warning('Unmatched web push response.', $context);

                    continue;
                }
                [$subscription, $provider] = $entry;

                $status = $report->getResponse()?->getStatusCode();
                if ($report->isSuccess() && $status >= 200 && $status < 300) {
                    $subscription->forceFill(['last_used_at' => now()])->save();
                    $accepted = true;

                    continue;
                }

                $this->logFailure($report, $context + [
                    'subscription_id' => $subscription->id,
                    'provider' => $provider,
                ]);

                if ($report->isSubscriptionExpired()) {
                    $subscription->forceFill([
                        'permission_status' => 'denied',
                        'revoked_at' => now(),
                    ])->save();
                } else {
                    $failed = true;
                }
            }
        } catch (Throwable $e) {
            Log::warning('Web push request failed.', $context + ['error_type' => $e::class]);
            $accepted = false;
            $failed = true;
        }

        if ($retry && $failed) {
            throw new \RuntimeException('Push delivery failed.');
        }

        return $accepted;
    }

    private function client(): WebPush
    {
        $client = app()->makeWith(WebPush::class, [
            'auth' => ['VAPID' => [
                'subject' => (string) config('services.web_push.subject'),
                'publicKey' => (string) config('services.web_push.public_key'),
                'privateKey' => (string) config('services.web_push.private_key'),
            ]],
            'defaultOptions' => ['TTL' => 300, 'urgency' => 'normal', 'contentType' => 'application/octet-stream'],
            'clientOptions' => ['allow_redirects' => false, 'connect_timeout' => 5],
            'timeout' => 10,
        ]);
        $client->setReuseVAPIDHeaders(true);

        return $client;
    }

    private function logFailure(MessageSentReport $report, array $context): void
    {
        // Exception messages may contain the full private endpoint. Retain
        // only a provider code from the documented set and an HTTP status.
        $reason = json_decode((string) $report->getResponse()?->getBody(), true)['reason'] ?? null;
        Log::warning('Web push delivery failed.', $context + [
            'http_status' => $report->getResponse()?->getStatusCode(),
            'reason' => in_array($reason, [
                'BadWebPushTopic', 'BadWebPushRequest', 'BadTtl', 'BadUrgency',
                'BadJwtToken', 'BadVapidPublicKey', 'BadAuthorizationHeader',
                'VapidPkHashMismatch', 'BadPath', 'Unregistered',
            ], true) ? $reason : ($report->getResponse() ? 'rejected' : 'network'),
        ]);
    }

    private function provider(string $endpoint): string
    {
        // Test requests can only go to known browser push providers, never to
        // an arbitrary URL supplied at registration. Do not log the URL.
        if (! preg_match('~^https://([a-z0-9.-]+)(?::443)?/~i', $endpoint, $matches)) {
            return 'other';
        }

        $host = strtolower($matches[1]);

        return match (true) {
            str_ends_with($host, '.push.apple.com') => 'apple',
            $host === 'fcm.googleapis.com' => 'fcm',
            $host === 'updates.push.services.mozilla.com' => 'mozilla',
            str_ends_with($host, '.notify.windows.com') => 'windows',
            default => 'other',
        };
    }

    private function buildPayload(AppNotification $notification): array
    {
        $data = $notification->data_json ?? [];

        return [
            'title' => $notification->title,
            'body' => $notification->body ?: '新しいお知らせがあります。',
            'icon' => '/apple-touch-icon.png',
            'badge' => '/apple-touch-icon.png',
            'tag' => sprintf('notification-%d', $notification->id),
            'renotify' => true,
            'data' => [
                'notification_id' => $notification->id,
                'notification_type' => $notification->notification_type,
                'target_path' => data_get($data, 'target_path', '/notifications'),
                'target_role' => data_get($data, 'target_role'),
                'sent_at' => $notification->sent_at?->toIso8601String(),
            ],
        ];
    }

    private function isConfigured(): bool
    {
        return filled(config('services.web_push.public_key'))
            && filled(config('services.web_push.private_key'))
            && filled(config('services.web_push.subject'));
    }
}
