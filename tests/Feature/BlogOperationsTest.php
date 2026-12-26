<?php

namespace Tests\Feature;

use App\Http\Controllers\Api\BlogOperationsController;
use App\Models\BlogPost;
use App\Services\Blogs\BlogOperations;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Storage;
use LogicException;
use Tests\TestCase;

class BlogOperationsTest extends TestCase
{
    use RefreshDatabase;

    public function test_signatures_are_scoped_fresh_and_one_time(): void
    {
        $this->postJson('/api/blog-operations/snapshot')->assertNotFound();
        $controller = app(BlogOperationsController::class);
        $key = bin2hex(random_bytes(32));
        $nonce = bin2hex(random_bytes(16));
        $time = (string) time();
        $sig = hash_hmac('sha256', "preview\n$time\n$nonce\n{}", $key);
        $this->assertFalse($controller->verify('publish', $key, '{}', $time, $nonce, $sig));
        $this->assertFalse($controller->verify('preview', $key, '[]', $time, $nonce, $sig));
        $this->assertFalse($controller->verify('preview', $key, '{}', (string) (time() - 600), $nonce, $sig));
        $this->assertTrue($controller->verify('preview', $key, '{}', $time, $nonce, $sig));
        $this->assertFalse($controller->verify('preview', $key, '{}', $time, $nonce, $sig));
    }

    public function test_staging_preview_publication_and_edit_conflicts(): void
    {
        Storage::fake('public');
        $this->travelTo(now()->parse('2027-01-02 10:00:00', 'Asia/Tokyo')->setTimezone(config('app.timezone')));
        $root = sys_get_temp_dir().'/blog-'.bin2hex(random_bytes(8));
        File::ensureDirectoryExists($root.'/backups');
        File::ensureDirectoryExists($root.'/blog-ops');
        $jpeg = UploadedFile::fake()->image('cover.jpg', 1280, 720)->get();
        $payload = ['kind' => 'create', 'post' => [
            'slug' => 'booking-guide', 'title' => '予約の流れ', 'category' => '使い方', 'tags' => ['テスト'], 'role' => 'user',
            'meta_title' => '予約', 'og_title' => '予約', 'excerpt' => '使い方', 'meta_description' => '説明', 'og_description' => '説明',
            'cover_image_alt' => 'カバー', 'jpeg' => base64_encode($jpeg), 'digest' => hash('sha256', $jpeg), 'file' => 'booking-guide.jpg',
            'body_html' => str_repeat('<h2>予約の案内</h2><p>'.str_repeat('利用方法', 40).'<a href="/therapists">一覧</a></p>', 3),
        ]];
        $ops = app(BlogOperations::class);
        $hash = hash('sha256', json_encode($payload));
        try {
            $this->assertSame('rolled back', $ops->write($payload, false, $root, $hash)['status']);
            $this->assertDatabaseCount('blog_posts', 0);
            try {
                $ops->write($payload, true, $root, 'different');
                $this->fail('unverified release');
            } catch (LogicException $e) {
                $this->assertSame('staging check required', $e->getMessage());
            }
            $ops->write($payload, true, $root, $hash);
            $state = $ops->snapshot();
            $this->assertFalse($state['slots']['create']);
            $old = $state['posts']['booking-guide'];
            $this->assertTrue($old['managed']);
            $this->travel(29)->days();
            $this->assertTrue($ops->snapshot()['slots']['create']);
            $payload['kind'] = 'update';
            $payload['original'] = json_decode(json_encode($old), true);
            $payload['post']['title'] = '新しい流れ';
            $hash = hash('sha256', json_encode($payload));
            file_put_contents($root.'/blog-ops/preview.sha256', $hash);
            $ops->write($payload, true, $root, $hash);
            $this->assertSame('新しい流れ', BlogPost::first()->title);
            $this->assertSame($old['published_at']->toJSON(), BlogPost::first()->published_at->toJSON());
            $this->assertFalse($ops->snapshot()['slots']['update']);
            $this->travel(29)->days();
            BlogPost::first()->update(['title' => '編集部で変更']);
            $this->assertFalse($ops->snapshot()['posts']['booking-guide']['managed']);
            $this->expectExceptionMessage('modified or unmanaged');
            $ops->write($payload,true,$root,$hash);
        } finally {
            File::deleteDirectory($root);
        }
    }
}
