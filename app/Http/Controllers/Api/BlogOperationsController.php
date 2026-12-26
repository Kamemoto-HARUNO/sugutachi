<?php

namespace App\Http\Controllers\Api;

use App\Services\Blogs\BlogOperations;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Throwable;

final class BlogOperationsController
{
    public function __invoke(Request $request, string $operation, BlogOperations $ops): JsonResponse
    {
        $root = dirname(base_path()).'/blog-ops';
        $env = $operation === 'preview' ? 'staging' : 'production';
        if (! app()->environment($env) || ! in_array($operation, ['snapshot', 'preview', 'publish'], true)
            || ! is_file("$root/$operation.key") || is_file("$root/STOP")) {
            return response()->json(['ok' => false], 404);
        }
        $body = $request->getContent();
        $time = $request->header('X-Blog-Time', '');
        $nonce = $request->header('X-Blog-Nonce', '');
        $key = trim((string) file_get_contents("$root/$operation.key"));
        if (! $this->verify($operation, $key, $body, $time, $nonce, $request->header('X-Blog-Signature', ''))) {
            return response()->json(['ok' => false], 403);
        }

        try {
            $payload = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
            $result = $operation === 'snapshot' ? $ops->snapshot() :
                $ops->write($payload, $operation === 'publish', dirname(base_path()), hash('sha256', $body));

            return response()->json($result, 200, ['Cache-Control' => 'no-store']);
        } catch (Throwable $e) {
            // Never expose credentials, SQL, request bodies or staging debug traces.
            return response()->json(['ok' => false, 'reason' => get_class($e) === \LogicException::class ? $e->getMessage() : 'operation failed'], 409);
        }
    }

    public function verify(string $operation, string $key, string $body, string $time, string $nonce, string $signature): bool
    {
        if (strlen($key) !== 64 || strlen($body) > 1000000 || ! ctype_digit($time)
            || abs(time() - (int) $time) > 180 || ! preg_match('/^[a-f0-9]{32}$/D', $nonce)) {
            return false;
        }
        $expected = hash_hmac('sha256', "$operation\n$time\n$nonce\n".$body, $key);

        return hash_equals($expected, $signature) && Cache::add('blog-ops:'.$nonce,1,400);
    }
}
