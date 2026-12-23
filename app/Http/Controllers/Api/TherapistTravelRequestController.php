<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\TherapistTravelRequestResource;
use App\Models\Account;
use App\Models\AppNotification;
use App\Models\IdentityVerification;
use App\Models\TherapistProfile;
use App\Models\TherapistTravelRequest;
use App\Services\DirectMessages\RelationshipPolicy;
use App\Support\ContactExchangeDetector;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class TherapistTravelRequestController extends Controller
{
    private const WINDOW_DAYS = 7;

    private const MAX_REQUESTS = 5;

    public function limits(Request $request, TherapistProfile $therapistProfile, RelationshipPolicy $policy): JsonResponse
    {
        $actor = $request->user();
        $policy->assertAllowed($actor->id, $therapistProfile->account_id);
        $profile = $this->target($actor, $therapistProfile);

        $limits = $this->sendingLimits($actor, $profile);
        $limits['area_available_at'] = (object) $limits['area_available_at'];

        return response()->json(['data' => $limits])
            ->header('Cache-Control', 'private, no-store');
    }

    private function target(Account $actor, TherapistProfile $therapistProfile): TherapistProfile
    {
        return TherapistProfile::query()
            ->whereKey($therapistProfile->id)
            ->where('profile_status', TherapistProfile::STATUS_APPROVED)
            ->whereHas('account', function (Builder $query) use ($actor): void {
                $query
                    ->where('status', Account::STATUS_ACTIVE)
                    ->whereDoesntHave('blockedByAccounts', fn (Builder $blockedBy) => $blockedBy
                        ->where('blocker_account_id', $actor->id))
                    ->whereDoesntHave('blockedAccounts', fn (Builder $blocked) => $blocked
                        ->where('blocked_account_id', $actor->id));
            })
            ->whereHas('account.latestIdentityVerification', fn (Builder $query) => $query
                ->where('status', IdentityVerification::STATUS_APPROVED))
            ->firstOrFail();
    }

    private function sendingLimits(Account $actor, TherapistProfile $profile): array
    {
        $recent = $actor->sentTravelRequests()
            ->where('created_at', '>=', now()->subDays(self::WINDOW_DAYS))
            ->latest()
            ->get(['therapist_account_id', 'prefecture', 'created_at']);

        // The window includes the timestamp exactly seven days ago (second precision).
        $availableAt = static fn (TherapistTravelRequest $row) => $row->created_at->copy()
            ->addDays(self::WINDOW_DAYS)->addSecond();
        $quota = $recent->get(self::MAX_REQUESTS - 1);
        $areas = [];
        foreach ($recent as $row) {
            if ($row->therapist_account_id === $profile->account_id) {
                $areas[$row->prefecture] ??= $availableAt($row);
            }
        }

        return [
            'remaining' => max(0, self::MAX_REQUESTS - $recent->count()),
            'quota_available_at' => $quota ? $availableAt($quota) : null,
            'area_available_at' => $areas,
            'restricted_until' => $actor->hasActiveTravelRequestRestriction() ? $actor->travel_request_restricted_until : null,
        ];
    }

    public function store(
        Request $request,
        TherapistProfile $therapistProfile,
        ContactExchangeDetector $detector,
    ): JsonResponse {
        $areas = json_decode(file_get_contents(resource_path('data/jp-municipalities.json')), true, flags: JSON_THROW_ON_ERROR);
        $validated = $request->validate([
            'prefecture' => ['required', 'string', Rule::in(array_keys($areas))],
            'message' => ['required', 'string', 'min:1', 'max:1000'],
        ]);

        $actor = $request->user();

        if ($actor->hasActiveTravelRequestRestriction()) {
            return response()->json([
                'message' => 'Travel request sending is temporarily restricted.',
                'restricted_until' => $actor->travel_request_restricted_until,
                'reason_code' => $actor->travel_request_restriction_reason,
            ], 429);
        }

        abort_if($therapistProfile->account_id === $actor->id, 409, 'You cannot send a travel request to yourself.');

        $targetProfile = $this->target($actor, $therapistProfile);

        if ($detector->detects($validated['message'])) {
            return response()->json([
                'message' => 'Contact exchange is not allowed in travel requests.',
            ], 422);
        }

        $limits = $this->sendingLimits($actor, $targetProfile);
        abort_if($limits['remaining'] === 0, 429, 'Travel request rate limit exceeded.');
        abort_if(
            isset($limits['area_available_at'][$validated['prefecture']]),
            409,
            'A recent travel request for the same prefecture already exists.'
        );

        $travelRequest = DB::transaction(function () use ($actor, $targetProfile, $validated): TherapistTravelRequest {
            $travelRequest = TherapistTravelRequest::create([
                'public_id' => 'trv_'.Str::ulid(),
                'user_account_id' => $actor->id,
                'therapist_account_id' => $targetProfile->account_id,
                'therapist_profile_id' => $targetProfile->id,
                'prefecture' => $validated['prefecture'],
                'message_encrypted' => Crypt::encryptString($validated['message']),
                'detected_contact_exchange' => false,
                'status' => TherapistTravelRequest::STATUS_UNREAD,
            ]);

            AppNotification::create([
                'account_id' => $targetProfile->account_id,
                'notification_type' => 'travel_request_received',
                'channel' => 'in_app',
                'title' => '新しい出張リクエスト',
                'body' => "{$validated['prefecture']}で会いたいユーザーからリクエストが届きました。",
                'data_json' => [
                    'travel_request_id' => $travelRequest->public_id,
                    'therapist_profile_id' => $targetProfile->public_id,
                    'target_path' => "/therapist/travel-requests/{$travelRequest->public_id}",
                ],
                'status' => 'sent',
                'sent_at' => now(),
            ]);

            return $travelRequest;
        });

        return (new TherapistTravelRequestResource($travelRequest->load(['userAccount', 'therapistProfile'])))
            ->response()
            ->setStatusCode(201);
    }

    public function index(Request $request): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'status' => ['nullable', Rule::in([
                TherapistTravelRequest::STATUS_UNREAD,
                TherapistTravelRequest::STATUS_READ,
                TherapistTravelRequest::STATUS_ARCHIVED,
            ])],
            'prefecture' => ['nullable', 'string', 'max:50'],
            'submitted_from' => ['nullable', 'date'],
            'submitted_to' => ['nullable', 'date', 'after_or_equal:submitted_from'],
            'q' => ['nullable', 'string', 'max:120'],
            'sort' => ['nullable', Rule::in(['created_at', 'prefecture', 'status'])],
            'direction' => ['nullable', Rule::in(['asc', 'desc'])],
        ]);

        $profile = $request->user()->ensureTherapistProfile();

        $requests = TherapistTravelRequest::query()
            ->with(['userAccount', 'therapistProfile'])
            ->where('therapist_profile_id', $profile->id)
            ->when(isset($validated['status']), fn (Builder $query) => $query->where('status', $validated['status']))
            ->when(isset($validated['prefecture']), fn (Builder $query) => $query->where('prefecture', $validated['prefecture']))
            ->when(isset($validated['submitted_from']), fn (Builder $query) => $query->where('created_at', '>=', $validated['submitted_from']))
            ->when(isset($validated['submitted_to']), fn (Builder $query) => $query->where('created_at', '<=', $validated['submitted_to']))
            ->when(isset($validated['q']), function (Builder $query) use ($validated): void {
                $query->where(function (Builder $query) use ($validated): void {
                    $query
                        ->where('prefecture', 'like', '%'.$validated['q'].'%')
                        ->orWhereHas('userAccount', fn (Builder $sender) => $sender
                            ->where('display_name', 'like', '%'.$validated['q'].'%'));
                });
            })
            ->orderBy($validated['sort'] ?? 'created_at', $validated['direction'] ?? 'desc')
            ->get();

        return TherapistTravelRequestResource::collection($requests);
    }

    public function show(Request $request, TherapistTravelRequest $travelRequest): TherapistTravelRequestResource
    {
        $this->authorizeTherapist($request, $travelRequest);

        return new TherapistTravelRequestResource($travelRequest->load(['userAccount', 'therapistProfile']));
    }

    public function read(Request $request, TherapistTravelRequest $travelRequest): TherapistTravelRequestResource
    {
        return $this->markRead($request, $travelRequest, archive: false);
    }

    public function archive(Request $request, TherapistTravelRequest $travelRequest): TherapistTravelRequestResource
    {
        return $this->markRead($request, $travelRequest, archive: true);
    }

    private function markRead(Request $request, TherapistTravelRequest $travelRequest, bool $archive): TherapistTravelRequestResource
    {
        $this->authorizeTherapist($request, $travelRequest);

        // Route binding may predate another device's archive. Decide under the row lock.
        $updated = DB::transaction(function () use ($travelRequest, $archive) {
            $current = TherapistTravelRequest::query()->lockForUpdate()->findOrFail($travelRequest->id);
            $now = now();
            $current->read_at ??= $now;
            if ($archive || $current->status === TherapistTravelRequest::STATUS_ARCHIVED || $current->archived_at) {
                $current->status = TherapistTravelRequest::STATUS_ARCHIVED;
                $current->archived_at ??= $now;
            } else {
                $current->status = TherapistTravelRequest::STATUS_READ;
            }
            if ($current->isDirty()) {
                $current->save();
            }

            return $current;
        });

        return new TherapistTravelRequestResource($updated->load(['userAccount', 'therapistProfile']));
    }

    private function authorizeTherapist(Request $request, TherapistTravelRequest $travelRequest): void
    {
        $profile = $request->user()->ensureTherapistProfile();

        abort_unless(
            $travelRequest->therapist_account_id === $request->user()->id
                && $travelRequest->therapist_profile_id === $profile->id,
            404
        );
    }
}
