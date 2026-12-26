<?php

namespace App\Services\Blogs;

use App\Http\Resources\BlogPostResource;
use App\Models\AdminAuditLog;
use App\Models\BlogCategory;
use App\Models\BlogPost;
use App\Models\BlogSlugRedirect;
use App\Models\BlogTag;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use LogicException;
use Throwable;

final class BlogOperations
{
    private function checkIssue($ok, $message)
    {
        if (! $ok) {
            throw new LogicException($message);
        }
    }

    private function blogSummary(BlogPost $post)
    {
        return ['public_id' => $post->public_id, 'title' => $post->title, 'slug' => $post->slug, 'status' => $post->status, 'published_at' => $post->published_at, 'category' => $post->category?->slug, 'tags' => $post->tags->pluck('slug')->all(), 'cover_image_path' => $post->cover_image_path, 'meta_title' => $post->meta_title, 'meta_description' => $post->meta_description, 'canonical_url' => $post->canonical_url, 'noindex' => $post->noindex, 'body_sha256' => hash('sha256', $post->body_html), 'source' => 'codex-seo', 'updated_at' => $post->updated_at->toJSON()];
    }

    private function taxonomy($class, $text, $prefix)
    {
        $item = $class::where('name', $text)->first();
        if ($item) {
            return $item;
        }
        $slug = Str::slug($text) ?: $prefix.'-'.substr(sha1($text), 0, 10);
        $this->checkIssue(! $class::where('slug', $slug)->exists(), 'duplicate taxonomy');

        return $class::create(['slug' => $slug, 'name' => $text]);
    }

    private function managed(BlogPost $p)
    {
        $audit = AdminAuditLog::where('target_type', BlogPost::class)->where('target_id', $p->id)
            ->whereIn('action', ['blog.create', 'blog.update'])->latest('id')->first()?->after_json;
        $source = $audit['source'] ?? '';
        $seed = in_array($p->public_id, ['blog_01KRBVQCPVPESDC40KZ02GCZ1C', 'blog_01MAQXW6Q9DNZVGGZN4ZVG7W5E'], true);
        $stamp = $source === 'codex-editorial-publish' && $seed ? '2026-12-26T01:01:38.000000Z' :
            ($source === 'codex-seo' ? ($audit['updated_at'] ?? null) : null);

        return $stamp === $p->updated_at->toJSON() && ($audit['public_id'] ?? null) === $p->public_id
            && ($audit['body_sha256'] ?? null) === hash('sha256', $p->body_html) && $p->isVisibleToPublic()
            && ! $p->trashed() && ! $p->noindex && ! $p->canonical_url && ! $p->updated_by_account_id;
    }

    private function slots()
    {
        $today = today('Asia/Tokyo');
        $start = $today->copy()->subDays(($today->dayOfWeek + 1) % 7);
        $slots = [];
        foreach (['create', 'update'] as $kind) {
            $recent = AdminAuditLog::where('target_type', BlogPost::class)->where('action', 'blog.'.$kind)
                ->where('created_at', '>=', $today->copy()->subDays(7)->setTimezone(config('app.timezone')))
                ->get()->contains(fn ($a) => in_array($a->after_json['source'] ?? '', ['codex-seo', 'codex-editorial-publish'], true)
                    && $a->created_at->copy()->setTimezone('Asia/Tokyo')->startOfDay()->gt($today->copy()->subDays(7)));
            $slots[$kind] = $start->toDateString() >= '2027-01-02' && ! $recent;
        }

        return $slots;
    }

    public function snapshot(): array
    {
        $today = today('Asia/Tokyo');
        $public = BlogPost::visibleToPublic()->with(['tags', 'category'])->get();
        $metrics = DB::table('blog_daily_metrics')->whereIn('blog_post_id', $public->modelKeys())
            ->whereBetween('visit_date', [$today->copy()->subDays(56)->toDateString(), $today->toDateString()])
            ->selectRaw('blog_post_id, visit_date, source, event, destination, SUM(hits) as hits')
            ->groupBy('blog_post_id', 'visit_date', 'source', 'event', 'destination')->get()->groupBy('blog_post_id');
        $items = [];
        foreach ($public as $p) {
            $items[$p->slug] = [
                'public_id' => $p->public_id, 'updated_at' => $p->updated_at, 'published_at' => $p->published_at,
                'title' => $p->title, 'category' => $p->category?->name, 'tags' => $p->tags->pluck('name'),
                'body_sha256' => hash('sha256', $p->body_html), 'managed' => $this->managed($p), 'daily' => collect($metrics->get($p->id, []))->map(fn ($row) => collect($row)->except('blog_post_id')->all())];
        }

        return ['ok' => true, 'date' => $today->toDateString(), 'slots' => $this->slots(), 'posts' => $items];
    }

    private function validatePost(array $post): void
    {
        $this->checkIssue(preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/D', $post['slug']) && strlen($post['slug']) <= 80 && $post['slug'] !== 'latest', 'invalid slug');
        $this->checkIssue(in_array($post['category'], ['使い方', 'キャスト募集'], true) && in_array($post['role'], ['user', 'therapist'], true), 'invalid audience');
        $this->checkIssue(is_array($post['tags']) && count($post['tags']) >= 1 && count($post['tags']) <= 5, 'invalid tags');
        foreach ([...$post['tags'], $post['title'], $post['meta_title'], $post['meta_description'], $post['excerpt'], $post['cover_image_alt']] as $text) {
            $this->checkIssue(is_string($text) && filled($text) && mb_strlen($text) <= 160 && ! preg_match('/[<>@]|https?:/iu', $text), 'invalid text');
        }
        $this->checkIssue($post['file'] === $post['slug'].'.jpg' && $post['og_title'] === $post['meta_title'] && $post['og_description'] === $post['meta_description'], 'invalid metadata');
        $body = $post['body_html'];
        $this->checkIssue(is_string($body) && strlen($body) <= 65000 && mb_strlen(strip_tags($body)) >= 400, 'invalid length');
        $plain = preg_replace('~</?(?:p|ol|li|strong|h2)>|</a>|<a href="/(?:therapists|gay-massage|register(?:\?return_to=%2Ftherapist%2Fonboarding)?|role-select\?add_role=therapist&amp;return_to=%2Ftherapist%2Fonboarding|first-time\?role=(?:user|therapist)#pricing|blog/[a-z0-9-]+)">~', '', $body);
        $this->checkIssue($plain !== null && ! preg_match('~[<>@]|https?:~iu', $plain), 'invalid links or markup');
    }

    public function write(array $data, bool $prod, string $root, string $hash): array
    {
        $this->validatePost($data['post']);
        $receipt = $root.'/blog-ops/preview.sha256';
        $paths = [];
        $backup = null;
        $level = DB::transactionLevel();
        $fields = $data['post'];
        $slug = $fields['slug'];
        $slugs = [$slug];
        $kind = $data['kind'];
        $this->checkIssue(in_array($kind, ['create', 'update'], true) && preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/D', $slug), 'invalid article');

        $disk = Storage::disk('public');
        $lock = fopen($root.'/backups/blog-editorial.lock', 'c');
        $this->checkIssue(flock($lock, LOCK_EX | LOCK_NB), 'another publish');
        try {
            if ($prod) {
                $this->checkIssue(is_file($receipt) && time() - filemtime($receipt) < 3600 && hash_equals(trim(file_get_contents($receipt)), $hash), 'staging check required');
            }
            DB::beginTransaction();
            $previous = BlogPost::withTrashed()->whereIn('slug', $slugs)->lockForUpdate()->get();

            $exists = $prod && $kind === 'update';
            $this->checkIssue($previous->count() === ($exists ? 1 : 0), 'slug reserved or missing');
            $this->checkIssue(! BlogSlugRedirect::where('old_slug', $slug)->lockForUpdate()->exists(), 'old slug conflict');
            $this->checkIssue(! BlogPost::where('slug', '!=', $slug)->where('title', $fields['title'])->exists(), 'duplicate title');
            if ($prod) {
                $this->checkIssue($this->slots()[$kind], 'weekly limit');
                $existing = $previous->first();
                if ($exists) {
                    $orig = $data['original'];
                    $this->checkIssue($this->managed($existing) && $existing->public_id === $orig['public_id']
                        && $existing->updated_at->toJSON() === $orig['updated_at']
                        && hash('sha256', $existing->body_html) === $orig['body_sha256'], 'modified or unmanaged');
                    $this->checkIssue($existing->updated_at->copy()->setTimezone('Asia/Tokyo')->startOfDay()->lte(today('Asia/Tokyo')->subDays(28)), 'too early');
                    $this->checkIssue($existing->category?->name === $fields['category'] && $existing->tags->pluck('name')->sort()->values()->all() === collect($fields['tags'])->sort()->values()->all(), 'taxonomy changed');
                }

                $dir = $root.'/backups/blog-editorial-'.gmdate('Ymd-His').'-'.bin2hex(random_bytes(4));
                $this->checkIssue(mkdir($dir, 0700), 'backup location');
                $backup = basename($dir);
            }
            if ($exists) {
                $snapshot = json_encode(['attributes' => $existing->getRawOriginal(), 'tag_ids' => $existing->tags->modelKeys()], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
                $this->checkIssue(file_put_contents($dir.'/before.json', $snapshot) === strlen($snapshot) && file_get_contents($dir.'/before.json') === $snapshot, 'backup invalid');
                $oldPhoto = $disk->get($existing->cover_image_path);
                $this->checkIssue($oldPhoto && file_put_contents($dir.'/before.jpg', $oldPhoto) === strlen($oldPhoto) && hash_file('sha256', $dir.'/before.jpg') === hash('sha256', $oldPhoto), 'backup image invalid');
                $counts = $existing->only(['view_count', 'search_view_count', 'internal_view_count', 'external_view_count', 'direct_view_count']);
            }
            $result = [];
            $preview = [];
            $san = app(BlogContentSanitizer::class);
            $post = $exists ? $existing : new BlogPost;
            $before = $exists ? $this->blogSummary($post) : [];
            $html = $san->sanitize($fields['body_html']);
            $this->checkIssue($html === $fields['body_html'] && substr_count($html, '<a href=') >= 2 && substr_count($html, '<h2>') >= 3, 'sanitized body mismatch');
            foreach (['title', 'meta_title', 'meta_description', 'og_title', 'og_description', 'excerpt', 'cover_image_alt'] as $key) {
                $this->checkIssue(mb_strlen($fields[$key]) <= 160 && filled($fields[$key]), 'invalid metadata');
                $post->$key = $fields[$key];
            }
            if (! $exists) {
                $post->public_id = 'blog_'.Str::ulid();
                $post->slug = $fields['slug'];
                $post->blog_category_id = $this->taxonomy(BlogCategory::class, $fields['category'], 'category')->id;
                $post->published_at = now();
                $post->status = 'published';
                $post->noindex = false;
            }
            if ($exists) {
                $this->checkIssue($post->body_html !== $html || $before['title'] !== $fields['title'], 'no change');
            }
            $post->updated_by_account_id = null;
            $post->body_html = $html;
            $jpeg = base64_decode($fields['jpeg'], true);
            $img = getimagesizefromstring($jpeg);
            $this->checkIssue($img[0] === 1280 && $img[1] === 720 && $img['mime'] === 'image/jpeg' && hash('sha256', $jpeg) === $fields['digest'], 'invalid cover');
            $path = "blog/{$post->public_id}/cover/".Str::ulid().'.jpg';
            if ($prod) {
                $this->checkIssue(! $disk->exists($path), 'cover exists');
                $paths[] = $path;
                $this->checkIssue($disk->put($path, $jpeg, ['visibility' => 'public']) && hash('sha256', $disk->get($path)) === $fields['digest'], 'cover not stored');
            }
            $post->cover_image_path = $path;
            $post->cover_image_original_name = $fields['file'];
            $post->cover_image_mime_type = 'image/jpeg';
            $post->cover_image_size_bytes = strlen($jpeg);
            $post->saveOrFail();
            if (! $exists) {
                $post->tags()->sync(array_map(fn ($t) => $this->taxonomy(BlogTag::class, $t, 'tag')->id, $fields['tags']));
            }
            $post->refresh()->load(['category', 'tags']);
            $after = $this->blogSummary($post);
            $this->checkIssue($post->isVisibleToPublic() && ! $post->noindex && $post->body_html === $html && $post->tags->count() === count($fields['tags']), 'visibility or tags mismatch');
            if ($exists) {
                $this->checkIssue($post->published_at->toJSON() === $orig['published_at'] && $post->only(array_keys($counts)) === $counts, 'date or counts changed');
            }
            AdminAuditLog::create(['action' => $exists ? 'blog.update' : 'blog.create', 'target_type' => BlogPost::class, 'target_id' => $post->id, 'before_json' => $before, 'after_json' => $after, 'created_at' => now()]);
            $item = (new BlogPostResource($post))->resolve(Request::create('/api/blog-posts/'.$post->slug, 'GET'));
            $item['body_html'] = $post->body_html;
            $this->checkIssue($item['body_html'] === $html && ! isset($item['blog_metrics']) && $item['cover_image_url'], 'invalid public response');
            $preview[] = $item;
            $result[] = ['slug' => $post->slug, 'public_id' => $post->public_id, 'published_at' => $post->published_at->toJSON(), 'updated_at' => $post->updated_at->toJSON(), 'headings' => substr_count($html, '<h2>'), 'links' => substr_count($html, '<a href=')];

            $this->checkIssue(DB::transactionLevel() === $level + 1, 'unexpected transaction');
            if ($prod) {
                $this->checkIssue(file_put_contents($dir.'/published.json', json_encode($result, JSON_THROW_ON_ERROR)) > 0, 'release record');
                DB::commit();
            } else {
                DB::rollBack();
                $this->checkIssue(! BlogPost::withTrashed()->where('slug', $slug)->exists(), 'preview retained');
                $this->checkIssue(file_put_contents($receipt, $hash, LOCK_EX) === 64, 'preview receipt failed');
            }

            return ['ok' => true, 'status' => $prod ? 'published' : 'rolled back', 'articles' => $result, 'backup' => $backup, 'preview' => $prod ? [] : $preview];
        } catch (Throwable $e) {
            if (DB::transactionLevel() > $level) {
                DB::rollBack($level);
                foreach ($paths as $path) {
                    $disk->delete($path);
                }
            }
            throw $e;
        } finally {
            fclose($lock);
        }
    }
}
