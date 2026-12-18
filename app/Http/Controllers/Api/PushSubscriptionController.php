<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\PushSubscriptionResource;
use App\Models\PushSubscription;
use App\Services\Notifications\WebPushDeliveryService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;

class PushSubscriptionController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'endpoint' => ['required', 'url', 'max:2048'],
            'keys.p256dh' => ['required', 'string', 'max:512'],
            'keys.auth' => ['required', 'string', 'max:512'],
            'permission_status' => ['nullable', 'string', 'in:granted,default,denied'],
        ]);

        $endpointHash = hash('sha256', $validated['endpoint']);
        $subscription = PushSubscription::query()->updateOrCreate(
            ['endpoint_hash' => $endpointHash],
            [
                'account_id' => $request->user()->id,
                'endpoint_encrypted' => Crypt::encryptString($validated['endpoint']),
                'p256dh_encrypted' => Crypt::encryptString($validated['keys']['p256dh']),
                'auth_encrypted' => Crypt::encryptString($validated['keys']['auth']),
                'user_agent_hash' => $request->userAgent()
                    ? hash('sha256', $request->userAgent())
                    : null,
                'permission_status' => $validated['permission_status'] ?? 'granted',
                'last_used_at' => now(),
                'revoked_at' => null,
            ],
        );

        return (new PushSubscriptionResource($subscription))
            ->response()
            ->setStatusCode($subscription->wasRecentlyCreated ? 201 : 200);
    }

    public function test(Request $request, WebPushDeliveryService $delivery): JsonResponse
    {
        $validated = $request->validate([
            'endpoint_hash' => ['required', 'string', 'size:64', 'regex:/^[a-f0-9]+$/'],
        ]);
        $subscription = $request->user()->pushSubscriptions()
            ->where('endpoint_hash', $validated['endpoint_hash'])
            ->where('permission_status', 'granted')
            ->whereNull('revoked_at')
            ->first();

        if (! $subscription) {
            return response()->json(['message' => 'この端末の通知登録を確認できません。通知を再設定してください。'], 409);
        }
        if (! $delivery->sendTest($subscription)) {
            if ($subscription->revoked_at) {
                return response()->json(['message' => '通知登録の期限が切れています。通知を再設定してください。'], 410);
            }

            return response()->json(['message' => '配信サービスに送信できませんでした。時間をおいて再度お試しください。'], 502);
        }

        return response()->json(['data' => ['accepted' => true]]);
    }

    public function destroy(Request $request, PushSubscription $pushSubscription): JsonResponse
    {
        abort_unless($pushSubscription->account_id === $request->user()->id, 404);

        $pushSubscription->forceFill([
            'permission_status' => 'denied',
            'revoked_at' => now(),
        ])->save();

        return response()->json(status: 204);
    }

    public function destroyCurrent(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'endpoint' => ['required', 'url', 'max:2048'],
        ]);

        $endpointHash = hash('sha256', $validated['endpoint']);

        $subscription = PushSubscription::query()
            ->where('account_id', $request->user()->id)
            ->where('endpoint_hash', $endpointHash)
            ->first();

        if ($subscription) {
            $subscription->forceFill([
                'permission_status' => 'denied',
                'revoked_at' => now(),
            ])->save();
        }

        return response()->json(status: 204);
    }
}
