<?php

namespace Tests\Concerns;

use App\Models\BlogPost;
use App\Models\Booking;
use App\Services\Blogs\BlogMetrics;
use Illuminate\Http\Request;
use Illuminate\Support\Str;

trait CreatesBlogReferral
{
    private function blogReferral(?Booking $paidBooking = null): array
    {
        $post = BlogPost::create([
            'public_id' => 'blog_'.Str::ulid(),
            'slug' => 'booking-guide',
            'title' => '予約の流れ',
            'body_html' => '<a href="/therapists">一覧</a>',
            'status' => 'published',
            'published_at' => now()->subDay(),
        ]);
        $visit = (string) Str::uuid();
        app(BlogMetrics::class)->visit($post, 'search', $visit, 'directory', 'first');
        $headers = ['X-Blog-Visit' => $visit];

        if ($paidBooking) {
            $request = Request::create('/api/bookings', 'POST');
            $request->headers->add($headers);
            app(BlogMetrics::class)->bookingCreated($request, $paidBooking);
            $this->assertDatabaseMissing('blog_daily_metrics', ['event' => 'requests']);
        }

        return $headers;
    }
}
