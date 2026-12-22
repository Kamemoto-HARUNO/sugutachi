<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\TherapistFavoriteResource;
use App\Http\Resources\TherapistFavoriteUserResource;
use App\Models\FavoriteEventLog;
use App\Models\ProfilePhoto;
use App\Models\TherapistFavorite;
use App\Models\TherapistProfile;
use App\Models\UserProfile;
use App\Services\Favorites\TherapistFavoriteNotificationService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;

class TherapistFavoriteController extends Controller
{
    public function __construct(
        private readonly TherapistFavoriteNotificationService $notificationService,
    ) {}

    public function index(Request $request): AnonymousResourceCollection
    {
        $favorites = TherapistFavorite::query()
            ->where('user_account_id', $request->user()->id)
            ->whereHas('therapistProfile', fn (Builder $query) => $query->visibleTo($request->user()))
            ->with([
                'therapistProfile.photos' => fn ($query) => $query
                    ->where('status', ProfilePhoto::STATUS_APPROVED)
                    ->where('visibility', ProfilePhoto::VISIBILITY_PUBLIC)
                    ->orderBy('sort_order')
                    ->orderBy('id'),
            ])
            ->latest()
            ->get();

        $favorites->each(function (TherapistFavorite $favorite): void {
            if ($favorite->therapistProfile) {
                $favorite->therapistProfile->loadCount('favorites');
            }
        });

        return TherapistFavoriteResource::collection($favorites);
    }

    public function users(Request $request): AnonymousResourceCollection
    {
        $profile = $request->user()->therapistProfile()->firstOrFail();

        $favorites = TherapistFavorite::query()
            ->where('therapist_profile_id', $profile->id)
            ->whereHas('userAccount', fn (Builder $query) => $query
                ->where('status', 'active')
                ->whereDoesntHave('blockedAccounts', fn (Builder $blocked) => $blocked
                    ->where('blocked_account_id', $profile->account_id))
                ->whereDoesntHave('blockedByAccounts', fn (Builder $blockedBy) => $blockedBy
                    ->where('blocker_account_id', $profile->account_id)))
            ->with('userAccount')
            ->latest()
            ->get();

        return TherapistFavoriteUserResource::collection($favorites);
    }

    public function store(Request $request, TherapistProfile $therapistProfile): JsonResponse
    {
        $request->validate(['undo_removal_id' => ['sometimes', 'integer', 'min:1']]);
        $undoId = $request->integer('undo_removal_id');
        $profile = TherapistProfile::query()
            ->visibleTo($request->user())
            ->whereKey($therapistProfile->id)
            ->firstOrFail();

        $favorite = DB::transaction(function () use ($request, $profile, $undoId): TherapistFavorite {
            $attributes = ['therapist_account_id' => $profile->account_id, 'last_action_at' => now()];
            if ($undoId) {
                // Only the latest removal for this user and profile can be undone.
                $removal = FavoriteEventLog::query()
                    ->where('user_account_id', $request->user()->id)
                    ->where('therapist_profile_id', $profile->id)
                    ->where('event_type', 'favorite_removed')
                    ->latest('id')
                    ->lockForUpdate()
                    ->first();
                abort_unless($removal?->id === $undoId && isset($removal->metadata_json['added_at']),
                    409, 'お気に入りが変更されました。一覧を再読み込みしてください。');
                $attributes['created_at'] = $removal->metadata_json['added_at'];
            }

            $request->user()->roleAssignments()->firstOrCreate(
                ['role' => 'user'],
                ['status' => 'active', 'granted_at' => now()],
            );
            $request->user()->userProfile()->firstOrCreate(
                ['account_id' => $request->user()->id],
                [
                    'profile_status' => UserProfile::STATUS_INCOMPLETE,
                    'favorite_notify_online' => true,
                    'favorite_notify_availability' => true,
                    'favorite_email_notifications_enabled' => true,
                ],
            );

            $favorite = TherapistFavorite::firstOrCreate(
                ['user_account_id' => $request->user()->id, 'therapist_profile_id' => $profile->id],
                $attributes,
            );

            if (! $favorite->wasRecentlyCreated) {
                return $favorite;
            }

            FavoriteEventLog::create([
                'user_account_id' => $favorite->user_account_id,
                'therapist_account_id' => $favorite->therapist_account_id,
                'therapist_profile_id' => $favorite->therapist_profile_id,
                'event_type' => 'favorite_created',
            ]);

            return $favorite;
        });

        if ($favorite->wasRecentlyCreated && ! $undoId) {
            $this->notificationService->notifyFavoriteAdded($favorite);
        }

        return response()->json([
            'data' => [
                'is_favorited' => true,
                'favorite_count' => $profile->favorites()->count(),
                'cooldown_until' => null,
            ],
        ], 201);
    }

    public function destroy(Request $request, TherapistProfile $therapistProfile): JsonResponse
    {
        $removalId = DB::transaction(function () use ($request, $therapistProfile): ?int {
            $favorite = TherapistFavorite::query()
                ->where('user_account_id', $request->user()->id)
                ->where('therapist_profile_id', $therapistProfile->id)
                ->lockForUpdate()
                ->first();

            if (! $favorite) {
                return null;
            }

            $removal = FavoriteEventLog::create([
                'user_account_id' => $favorite->user_account_id,
                'therapist_account_id' => $favorite->therapist_account_id,
                'therapist_profile_id' => $favorite->therapist_profile_id,
                'event_type' => 'favorite_removed',
                'metadata_json' => ['added_at' => $favorite->getRawOriginal('created_at')],
            ]);

            $favorite->delete();

            return $removal->id;
        });

        return response()->json([
            'data' => [
                'is_favorited' => false,
                'removal_id' => $removalId,
                'favorite_count' => $therapistProfile->favorites()->count(),
                'cooldown_until' => null,
            ],
        ]);
    }
}
