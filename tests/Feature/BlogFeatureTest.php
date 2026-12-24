<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\BlogCategory;
use App\Models\BlogPost;
use App\Models\BlogTag;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class BlogFeatureTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_create_update_and_public_can_read_blog_post(): void
    {
        Storage::fake('public');

        $admin = $this->createAdminAccount();
        $token = $admin->createToken('api')->plainTextToken;

        $imageResponse = $this->withToken($token)
            ->post('/api/admin/blog-images', [
                'image' => UploadedFile::fake()->image('body.jpg', 800, 600),
            ], [
                'Accept' => 'application/json',
            ])
            ->assertCreated();

        $bodyImageUrl = (string) $imageResponse->json('data.url');
        $this->assertStringStartsWith('/api/blog-images/', $bodyImageUrl);
        $this->get($bodyImageUrl)->assertOk();

        $createResponse = $this->withToken($token)
            ->post('/api/admin/blog-posts', [
                'title' => '安心して使うためのガイド',
                'slug' => 'safe-use-guide',
                'body_html' => '<h2 onclick="alert(1)">すぐタチとは</h2><p><strong>すぐたちとはというメッセージがここにたくさん表示されます。</strong><script>alert(1)</script></p><a href="/register?mode=therapist" target="_blank"><img src="'.$bodyImageUrl.'" alt="本文画像"></a><a href="/blog" target="_self"><img src="'.$bodyImageUrl.'" alt="同じタブ画像"></a><iframe src="https://www.youtube.com/embed/example"></iframe><iframe src="javascript:alert(1)"></iframe>',
                'status' => 'published',
                'published_at' => now()->subMinute()->toISOString(),
                'category_name' => '使い方',
                'category_slug' => 'guide',
                'tags' => ['安全', '予約'],
                'meta_title' => '安全ガイド',
                'meta_description' => '安心して使うためのポイントです。',
                'cover_image' => UploadedFile::fake()->image('cover.jpg', 1200, 630),
            ], [
                'Accept' => 'application/json',
            ])
            ->assertCreated()
            ->assertJsonPath('data.title', '安心して使うためのガイド')
            ->assertJsonPath('data.category.slug', 'guide')
            ->assertJsonPath('data.tags.0.name', '安全');

        $publicId = (string) $createResponse->json('data.public_id');
        $post = BlogPost::query()->where('public_id', $publicId)->firstOrFail();

        $this->assertStringNotContainsString('<script', $post->body_html);
        $this->assertStringNotContainsString('onclick', $post->body_html);
        $this->assertStringNotContainsString('javascript:', $post->body_html);
        $this->assertStringContainsString('すぐタチとは', $post->body_html);
        $this->assertStringContainsString('すぐたちとはというメッセージ', $post->body_html);
        $this->assertStringContainsString($bodyImageUrl, $post->body_html);
        $this->assertStringContainsString('href="/register?mode=therapist"', $post->body_html);
        $this->assertStringContainsString('target="_blank"', $post->body_html);
        $this->assertStringContainsString('rel="nofollow noopener noreferrer"', $post->body_html);
        $this->assertStringContainsString('href="/blog"', $post->body_html);
        $this->assertStringNotContainsString('target="_self"', $post->body_html);
        $this->assertStringContainsString('youtube.com/embed/example', $post->body_html);
        Storage::disk('public')->assertExists($post->cover_image_path);

        $this->getJson('/api/blog-posts/latest')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.slug', 'safe-use-guide');

        $this->getJson('/api/blog-posts/safe-use-guide')
            ->assertOk()
            ->assertJsonPath('data.body_html', $post->body_html);

        $this->postJson("/api/blog-posts/{$post->public_id}/views", ['source' => 'search'])
            ->assertNoContent();
        $this->postJson("/api/blog-posts/{$post->public_id}/views", ['source' => 'internal'])
            ->assertNoContent();
        $this->assertDatabaseHas('blog_posts', [
            'public_id' => $post->public_id,
            'view_count' => 2,
            'search_view_count' => 1,
            'internal_view_count' => 1,
        ]);

        $this->withToken($token)
            ->post("/api/admin/blog-posts/{$publicId}", [
                '_method' => 'PATCH',
                'title' => '安心して使うための完全ガイド',
                'slug' => 'safe-use-complete-guide',
                'body_html' => '<p>更新本文</p>',
                'status' => 'published',
                'published_at' => now()->subMinute()->toISOString(),
                'category_name' => '使い方',
                'category_slug' => 'guide',
                'tags' => ['安全'],
            ], [
                'Accept' => 'application/json',
            ])
            ->assertOk()
            ->assertJsonPath('data.slug', 'safe-use-complete-guide');

        $this->assertDatabaseHas('blog_slug_redirects', [
            'old_slug' => 'safe-use-guide',
            'new_slug' => 'safe-use-complete-guide',
        ]);
        $this->get('/blog/safe-use-guide')
            ->assertRedirect('/blog/safe-use-complete-guide')
            ->assertStatus(301);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_account_id' => $admin->id,
            'action' => 'blog.create',
        ]);
    }

    public function test_public_feed_hides_drafts_hidden_and_future_scheduled_posts(): void
    {
        $this->createPost(['slug' => 'visible', 'status' => BlogPost::STATUS_PUBLISHED, 'published_at' => now()->subHour()]);
        $this->createPost(['slug' => 'draft', 'status' => BlogPost::STATUS_DRAFT, 'published_at' => null]);
        $this->createPost(['slug' => 'hidden', 'status' => BlogPost::STATUS_HIDDEN, 'published_at' => now()->subHour()]);
        $this->createPost(['slug' => 'future', 'status' => BlogPost::STATUS_SCHEDULED, 'published_at' => now()->addHour()]);
        $this->createPost(['slug' => 'scheduled-now', 'status' => BlogPost::STATUS_SCHEDULED, 'published_at' => now()->subMinute()]);

        $this->getJson('/api/blog-posts')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.slug', 'scheduled-now')
            ->assertJsonPath('data.1.slug', 'visible');

        $this->get('/sitemap.xml')
            ->assertOk()
            ->assertSee('/blog/visible', false)
            ->assertDontSee('/blog/draft', false);

        $this->get('/robots.txt')
            ->assertOk()
            ->assertSee('/sitemap.xml', false);

        $this->getJson('/api/blog-posts/hidden')->assertNotFound();
        $this->getJson('/api/blog-posts/future')->assertNotFound();
    }

    public function test_public_blog_pages_render_server_side_seo_meta(): void
    {
        config()->set('app.url', 'https://sugutachi.com');

        $post = $this->createPost([
            'title' => '安全に利用するための完全ガイド',
            'slug' => 'safe-use-guide',
            'excerpt' => '予約前に確認したい安全ポイントをまとめました。',
            'meta_title' => '安全利用ガイド',
            'meta_description' => 'すぐタチを安全に利用するための確認ポイントを紹介します。',
            'published_at' => now()->subDay(),
        ]);

        $this->get('/blog')
            ->assertOk()
            ->assertSee('<title>すぐタチブログ | すぐタチ</title>', false)
            ->assertSee('<link rel="canonical" href="https://sugutachi.com/blog">', false);

        $this->get('/blog/'.$post->slug)
            ->assertOk()
            ->assertSee('<title>安全利用ガイド | すぐタチ</title>', false)
            ->assertSee('すぐタチを安全に利用するための確認ポイントを紹介します。', false)
            ->assertSee('<meta property="og:type" content="article">', false)
            ->assertSee('<link rel="canonical" href="https://sugutachi.com/blog/safe-use-guide">', false)
            ->assertSee('"@type":"BlogPosting"', false);
    }

    public function test_blog_filters_match_literal_keywords_and_numeric_slugs(): void
    {
        $category = BlogCategory::create(['name' => '初めての方', 'slug' => '0']);
        $tag = BlogTag::create(['name' => '手数料', 'slug' => '0']);
        $post = $this->createPost(['title' => '手数料が10%に', 'excerpt' => 'user_name!', 'blog_category_id' => $category->id]);
        $post->tags()->attach($tag);
        $this->createPost(['title' => '手数料が100円', 'excerpt' => 'username! userXname!']);
        $this->createPost(['title' => '手数料が10%に', 'status' => BlogPost::STATUS_HIDDEN]);

        foreach ([['q' => '10%'], ['q' => '_name!'], ['category' => '0'], ['tag' => '0']] as $params) {
            $this->getJson('/api/blog-posts?'.http_build_query($params))
                ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.slug', $post->slug);
        }
    }

    public function test_latest_and_paginated_blog_lists_are_consistent_for_simultaneous_posts(): void
    {
        $time = now()->subHour();
        foreach (range(1, 13) as $n) {
            $this->createPost(['slug' => 'entry-'.$n, 'published_at' => $time]);
        }
        $this->getJson('/api/blog-posts/latest')->assertOk()->assertJsonPath('data.0.slug', 'entry-13');
        $this->getJson('/api/blog-posts')->assertOk()->assertJsonCount(12, 'data')
            ->assertJsonPath('data.0.slug', 'entry-13')->assertJsonPath('data.11.slug', 'entry-2');
        $this->getJson('/api/blog-posts?page=2')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.slug', 'entry-1');
    }

    public function test_old_blog_links_resolve_to_the_current_public_article_only(): void
    {
        $post = $this->createPost(['slug' => 'current-guide', 'title' => '記事のタイトル']);
        $post->slugRedirects()->create(['old_slug' => 'first-guide', 'new_slug' => 'second-guide']);
        $post->slugRedirects()->create(['old_slug' => 'second-guide', 'new_slug' => 'current-guide']);
        $this->get('/blog/first-guide')->assertStatus(301)->assertRedirect('/blog/current-guide');
        $this->getJson('/api/blog-posts/first-guide')->assertStatus(301)->assertJsonPath('data.redirect_to', '/blog/current-guide');

        $post->update(['status' => BlogPost::STATUS_HIDDEN]);
        foreach (['first-guide', 'current-guide', 'missing'] as $slug) {
            $this->get('/blog/'.$slug)->assertNotFound()->assertSee('noindex')->assertDontSee('記事のタイトル');
            $this->getJson('/api/blog-posts/'.$slug)->assertNotFound();
        }
    }

    public function test_post_named_latest_can_be_read_without_breaking_latest_feed(): void
    {
        $this->createPost(['slug' => 'latest', 'body_html' => '<p>新着のお知らせ</p>']);
        $this->getJson('/api/blog-posts/by-slug/latest')->assertOk()->assertJsonPath('data.body_html', '<p>新着のお知らせ</p>');
        $this->getJson('/api/blog-posts/latest')->assertOk()->assertJsonPath('data.0.slug', 'latest')->assertJsonMissingPath('data.0.body_html');
    }

    public function test_non_admin_cannot_manage_blog_posts(): void
    {
        $user = Account::factory()->create(['public_id' => 'acc_blog_regular']);
        $token = $user->createToken('api')->plainTextToken;

        $this->withToken($token)
            ->getJson('/api/admin/blog-posts')
            ->assertForbidden();
    }

    private function createAdminAccount(): Account
    {
        $admin = Account::factory()->create(['public_id' => 'acc_blog_admin']);
        $admin->roleAssignments()->create([
            'role' => 'admin',
            'status' => 'active',
            'granted_at' => now(),
        ]);

        return $admin;
    }

    private function createPost(array $overrides = []): BlogPost
    {
        return BlogPost::create(array_merge([
            'public_id' => 'blog_'.fake()->unique()->lexify('??????'),
            'title' => 'ブログ記事',
            'slug' => 'blog-'.fake()->unique()->lexify('??????'),
            'body_html' => '<p>本文</p>',
            'excerpt' => '本文',
            'status' => BlogPost::STATUS_PUBLISHED,
            'published_at' => now()->subHour(),
        ], $overrides));
    }
}
