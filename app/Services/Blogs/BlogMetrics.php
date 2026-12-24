<?php

namespace App\Services\Blogs;

use App\Models\BlogPost;
use App\Models\Booking;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class BlogMetrics
{
    public const DESTINATIONS = ['register_user', 'register_therapist', 'modes', 'directory', 'area', 'guide'];

    private const SOURCES = [
        'search' => 'search_view_count',
        'internal' => 'internal_view_count',
        'external' => 'external_view_count',
        'direct' => 'direct_view_count',
    ];

    // Each article has a separate short-lived random visit. Only totals survive expiry.
    public function visit(BlogPost $post, string $source, ?string $visit, ?string $destination = null, ?string $placement = null): void
    {
        if (! $visit) {
            // Older clients only send their cumulative view counters.
            $this->addView($post, $source);

            return;
        }

        $key = $this->key($visit);
        Cache::lock($key.':lock', 6)->block(2, function () use ($post, $source, $destination, $placement, $key): void {
            $state = Cache::get($key);
            if ($state && $state['blog_post_id'] !== $post->id) {
                return;
            }

            // The click request may arrive before the view when immediately leaving a page.
            if (! $state) {
                $state = [
                    'blog_post_id' => $post->id,
                    'source' => $source,
                    'visit_date' => now('Asia/Tokyo')->toDateString(),
                    'until' => now()->addMinutes(30)->timestamp,
                ];
                DB::transaction(function () use ($post, $source, $state): void {
                    $this->addView($post, $source);
                    $this->count($state, 'visits');
                });
                Cache::put($key, $state, $state['until'] - now()->timestamp);
            }
            if ($destination) {
                $first = ! isset($state['destination']);
                $state['destination'] = $destination;
                $state['placement'] = $placement;
                if ($first) {
                    $this->count($state, 'clicks');
                }
                Cache::put($key, $state, $state['until'] - now()->timestamp);
            }
        });
    }

    private function addView(BlogPost $post, string $source): void
    {
        $column = self::SOURCES[$source];
        // Eloquent's update() would also change the date used by the sitemap.
        BlogPost::query()->whereKey($post->id)->visibleToPublic()->toBase()->update([
            'view_count' => DB::raw('view_count + 1'),
            $column => DB::raw($column.' + 1'),
        ]);
    }

    private function key(string $visit): string
    {
        return 'blog:visit:'.hash('sha256', $visit);
    }

    private function bookingKey(int $id): string
    {
        return 'blog:pending:'.hash_hmac('sha256', (string) $id, config('app.key'));
    }

    private function referral(Request $request): ?array
    {
        $visit = $request->header('X-Blog-Visit');
        if (! is_string($visit) || ! Str::isUuid($visit)) {
            return null;
        }
        $state = Cache::get($this->key($visit));

        return isset($state['destination']) && $state['until'] > now()->timestamp ? $state : null;
    }

    // Metrics are best effort. A failed cache or counter must never fail registration or payment.
    public function registered(Request $request, string $role): void
    {
        rescue(function () use ($request, $role): void {
            if ($state = $this->referral($request)) {
                $this->count($state, $role.'_signups');
            }
        });
    }

    public function bookingCreated(Request $request, Booking $booking): void
    {
        rescue(function () use ($request, $booking): void {
            $state = $this->referral($request);
            if (! $state) {
                return;
            }
            if ($booking->status === Booking::STATUS_REQUESTED) {
                $this->count($state, 'requests');
            } elseif ($booking->status === Booking::STATUS_PAYMENT_AUTHORIZING) {
                Cache::put($this->bookingKey($booking->id), $state, $state['until'] - now()->timestamp);
            }
        });
    }

    // The first committed transition can come from payment-sync or the Stripe webhook.
    public function authorized(int $bookingId): void
    {
        rescue(function () use ($bookingId): void {
            $key = $this->bookingKey($bookingId);
            Cache::lock($key.':lock', 5)->get(function () use ($key): void {
                $state = Cache::get($key);
                if ($state && $state['until'] > now()->timestamp) {
                    $this->count($state, 'requests');
                    Cache::forget($key);
                }
            });
        });
    }

    private function count(array $state, string $event): void
    {
        $dimensions = [
            'blog_post_id' => $state['blog_post_id'],
            'visit_date' => $state['visit_date'],
            'source' => $state['source'],
            'event' => $event,
            'destination' => $state['destination'] ?? '',
            'placement' => $state['placement'] ?? '',
        ];
        DB::table('blog_daily_metrics')->upsert(
            [$dimensions + ['hits' => 1]],
            array_keys($dimensions),
            ['hits' => DB::raw('hits + 1')],
        );
    }

    public function attachSummary(iterable $posts): void
    {
        $items = collect($posts)->keyBy('id');
        $today = today('Asia/Tokyo')->toImmutable();
        $rows = DB::table('blog_daily_metrics')
            ->whereIn('blog_post_id', $items->keys())
            ->whereBetween('visit_date', [$today->subDays(27)->toDateString(), $today->toDateString()])
            ->selectRaw('blog_post_id, source, event, destination, SUM(hits) as total')
            ->groupBy('blog_post_id', 'source', 'event', 'destination')->get()->groupBy('blog_post_id');
        foreach ($items as $id => $item) {
            $summary = array_fill_keys(['visits', 'clicks', 'user_signups', 'therapist_signups', 'requests', 'search_visits', 'search_clicks', 'search_signups', 'search_requests'], 0);
            $summary['first_clicks'] = [];
            foreach ($rows->get($id, []) as $row) {
                if ($row->event === 'clicks') {
                    $summary['first_clicks'][$row->destination] = ($summary['first_clicks'][$row->destination] ?? 0) + (int) $row->total;
                }
                $summary[$row->event] += (int) $row->total;
                if ($row->source === 'search') {
                    $key = str_ends_with($row->event, '_signups') ? 'signups' : $row->event;
                    $summary['search_'.$key] += (int) $row->total;
                }
            }
            arsort($summary['first_clicks']);
            $summary['first_clicks'] = (object) $summary['first_clicks'];
            $item->setAttribute('blog_metrics', $summary);
        }
    }
}
