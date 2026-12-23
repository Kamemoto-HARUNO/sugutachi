<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ContactInquiryResource;
use App\Models\ContactInquiry;
use App\Services\Notifications\AdminNotificationService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class ContactController extends Controller
{
    public function store(Request $request, AdminNotificationService $adminNotificationService): JsonResponse
    {
        $account = $request->user('sanctum');

        if ($account) {
            return response()->json([
                'message' => 'ログイン済みの方はサポートセンターからお問い合わせください。',
            ], 403);
        }

        $validated = $request->validate([
            'submission_id' => ['sometimes', 'uuid:4'],
            'name' => ['required', 'string', 'max:120'],
            'email' => ['required', 'email:rfc', 'max:255'],
            'category' => ['required', Rule::in(['service', 'account', 'booking', 'payment', 'safety', 'other'])],
            'message' => ['required', 'string', 'min:10', 'max:5000'],
        ]);

        // The unique receipt index also serializes concurrent retries of one submission.
        // Keep the client retry key private and accept older forms without a key.
        $receipt = isset($validated['submission_id'])
            ? substr(hash_hmac('sha256', 'contact:'.strtolower($validated['submission_id']), config('app.key')), 0, 32)
            : (string) Str::ulid();

        $inquiry = ContactInquiry::firstOrCreate(['public_id' => 'ctc_'.$receipt], [
            'account_id' => null,
            'name' => $validated['name'],
            'email' => $validated['email'],
            'category' => $validated['category'],
            'message' => $validated['message'],
            'status' => ContactInquiry::STATUS_PENDING,
            'source' => ContactInquiry::SOURCE_GUEST,
            'submitted_ip_hash' => filled($request->ip())
                ? hash('sha256', (string) $request->ip())
                : null,
            'user_agent' => Str::limit((string) $request->userAgent(), 500, ''),
        ]);

        if ($inquiry->wasRecentlyCreated) {
            $adminNotificationService->notifyContactInquiryReceived($inquiry);
        } else {
            foreach (['name', 'email', 'category', 'message'] as $field) {
                if ($inquiry->{$field} !== $validated[$field]) {
                    return response()->json(['message' => '送信済みの内容と異なります。別の問い合わせとして送信してください。'], 409);
                }
            }
        }

        return (new ContactInquiryResource($inquiry))
            ->response()
            ->setStatusCode($inquiry->wasRecentlyCreated ? 201 : 200);
    }
}
