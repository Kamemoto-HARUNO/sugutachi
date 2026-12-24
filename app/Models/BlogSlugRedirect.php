<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Guarded;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

#[Guarded(['id'])]
class BlogSlugRedirect extends Model
{
    public static function publicTarget(string $oldSlug): ?string
    {
        // Follow the post itself, even if its slug has changed more than once.
        return BlogPost::query()
            ->visibleToPublic()
            ->whereHas('slugRedirects', fn ($query) => $query->where('old_slug', $oldSlug))
            ->first(['slug'])?->publicUrl();
    }

    public function post(): BelongsTo
    {
        return $this->belongsTo(BlogPost::class, 'blog_post_id');
    }
}
