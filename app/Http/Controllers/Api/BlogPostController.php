<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\AuthorizesAdminRequests;
use App\Http\Controllers\Controller;
use App\Http\Resources\BlogCategoryResource;
use App\Http\Resources\BlogPostResource;
use App\Http\Resources\BlogTagResource;
use App\Models\BlogCategory;
use App\Models\BlogPost;
use App\Models\BlogSlugRedirect;
use App\Models\BlogTag;
use App\Services\Blogs\BlogMetrics;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\Rule;

class BlogPostController extends Controller
{
    use AuthorizesAdminRequests;

    public function index(Request $request): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'q' => ['nullable', 'string', 'max:120'],
            'category' => ['nullable', 'string', 'max:120'],
            'tag' => ['nullable', 'string', 'max:120'],
        ]);

        return BlogPostResource::collection(
            BlogPost::query()
                ->with(['category', 'tags'])
                ->visibleToPublic()
                ->when(filled($validated['q'] ?? null), function ($query) use ($validated): void {
                    $term = strtr(trim($validated['q']), ['!' => '!!', '%' => '!%', '_' => '!_']);
                    $query->where(function ($builder) use ($term): void {
                        $builder
                            ->whereRaw("title LIKE ? ESCAPE '!'", ["%{$term}%"])
                            ->orWhereRaw("excerpt LIKE ? ESCAPE '!'", ["%{$term}%"]);
                    });
                })
                ->when(filled($validated['category'] ?? null), fn ($query) => $query->whereHas('category', fn ($builder) => $builder->where('slug', $validated['category'])))
                ->when(filled($validated['tag'] ?? null), fn ($query) => $query->whereHas('tags', fn ($builder) => $builder->where('slug', $validated['tag'])))
                ->orderByDesc('published_at')
                ->orderByDesc('id')
                ->paginate(12)
        )->additional([
            'meta' => [
                'categories' => BlogCategoryResource::collection(BlogCategory::query()->whereHas('posts', fn ($query) => $query->visibleToPublic())->orderBy('sort_order')->orderBy('name')->get()),
                'tags' => BlogTagResource::collection(BlogTag::query()->whereHas('posts', fn ($query) => $query->visibleToPublic())->orderBy('name')->get()),
            ],
        ]);
    }

    public function latest(Request $request): AnonymousResourceCollection
    {
        $limit = min(max((int) $request->integer('limit', 3), 1), 6);

        return BlogPostResource::collection(
            BlogPost::query()
                ->with(['category', 'tags'])
                ->visibleToPublic()
                ->orderByDesc('published_at')
                ->orderByDesc('id')
                ->limit($limit)
                ->get()
        );
    }

    public function show(Request $request, string $slug): BlogPostResource|JsonResponse
    {
        $post = BlogPost::query()
            ->with(['category', 'tags'])
            ->where('slug', $slug)
            ->first();

        if (! $post) {
            $redirect = BlogSlugRedirect::publicTarget($slug);

            if ($redirect) {
                return response()->json([
                    'data' => [
                        'redirect_to' => $redirect,
                    ],
                ], 301);
            }

            abort(404);
        }

        if (! $post->isVisibleToPublic()) {
            $account = $request->user('sanctum');

            if (! $account) {
                abort(404);
            }

            $this->authorizeAdmin($account);
        }

        return new BlogPostResource($post);
    }

    public function showCoverImage(BlogPost $post)
    {
        if (! $post->cover_image_path || ! Storage::disk('public')->exists($post->cover_image_path)) {
            abort(404);
        }

        return Storage::disk('public')->response($post->cover_image_path, $post->cover_image_original_name);
    }

    public function trackView(Request $request, BlogPost $post, BlogMetrics $metrics): JsonResponse
    {
        abort_unless($post->isVisibleToPublic(), 404);
        $click = $request->routeIs('blog-posts.click');
        $validated = $request->validate([
            'source' => ['required', Rule::in(['search', 'internal', 'external', 'direct'])],
            'visit' => [$click ? 'required' : 'nullable', 'uuid'],
            'destination' => [$click ? 'required' : 'prohibited', Rule::in(BlogMetrics::DESTINATIONS)],
            'placement' => [$click ? 'required' : 'prohibited', Rule::in(['first', 'later'])],
        ]);
        $metrics->visit($post, $validated['source'], $validated['visit'] ?? null,
            $validated['destination'] ?? null, $validated['placement'] ?? null);

        return response()->json(null, 204);
    }
}
