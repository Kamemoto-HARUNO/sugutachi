<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\PublicTherapistSearchResultResource;
use App\Models\Account;
use App\Models\TherapistProfile;
use App\Services\Seo\GayMassageAreaCatalog;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Str;

class GayMassageAreaController extends Controller
{
    public function index(Request $request, GayMassageAreaCatalog $catalog): JsonResponse
    {
        return response()->json([
            'data' => [
                'areas' => $catalog->activeAreas($this->viewer($request)),
            ],
        ])->header('Cache-Control', 'private, no-store');
    }

    public function show(Request $request, string $slug, GayMassageAreaCatalog $catalog): JsonResponse
    {
        $area = $catalog->findArea($slug);

        if (! $area) {
            abort(404);
        }

        $validated = $request->validate(['page' => ['sometimes', 'integer', 'min:1', 'max:10000']]);
        $viewer = $this->viewer($request);
        $profiles = $catalog->therapistsForArea($area['slug'], $viewer, (int) ($validated['page'] ?? 1));

        if ($profiles->total() === 0) {
            abort(404);
        }

        return response()->json([
            'data' => [
                'area' => [
                    ...$area,
                    'therapist_count' => $profiles->total(),
                ],
                'current_page' => $profiles->currentPage(),
                'last_page' => $profiles->lastPage(),
                'therapists' => PublicTherapistSearchResultResource::collection(
                    $profiles->getCollection()->map(fn (TherapistProfile $profile): array => $this->profileSummary($profile))
                )->resolve(),
            ],
        ])->header('Cache-Control', 'private, no-store');
    }

    private function viewer(Request $request): ?Account
    {
        $viewer = $request->user() ?? Auth::guard('sanctum')->user();

        // An expired session must not silently switch to the unfiltered public list.
        if ($request->bearerToken() && ! $viewer) {
            abort(401);
        }

        return $viewer;
    }

    private function profileSummary(TherapistProfile $profile): array
    {
        $identityVerification = $profile->account?->latestIdentityVerification;

        return [
            'public_id' => $profile->public_id,
            'public_name' => $profile->public_name,
            'bio_excerpt' => filled($profile->bio) ? Str::limit($profile->bio, 80, '...') : null,
            'age' => $identityVerification?->resolvedAge(),
            'height_cm' => $profile->height_cm === null ? null : (int) $profile->height_cm,
            'weight_kg' => $profile->weight_kg === null ? null : (int) $profile->weight_kg,
            'p_size_cm' => $profile->p_size_cm === null ? null : (int) $profile->p_size_cm,
            'training_status' => $profile->training_status,
            'rating_average' => (float) $profile->rating_average,
            'review_count' => $profile->review_count,
            'therapist_cancellation_count' => (int) $profile->therapist_cancellation_count,
            'is_online' => (bool) $profile->is_online,
            'travel_mode' => $profile->bookingSetting?->travel_mode,
            'walking_time_range' => null,
            'estimated_total_amount' => null,
            'favorite_count' => (int) $profile->favorites_count,
            'is_favorited' => (bool) $profile->is_favorited,
            'photos' => $profile->photos->take(1),
        ];
    }
}
