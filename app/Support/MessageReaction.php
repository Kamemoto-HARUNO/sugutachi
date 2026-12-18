<?php

namespace App\Support;

use App\Models\BookingMessage;
use App\Models\DirectMessage;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

final class MessageReaction
{
    // The caller locks the message and verifies the participant's role and write access.
    public static function update(Request $request, BookingMessage|DirectMessage $message, string $role): JsonResponse
    {
        $emoji = $request->validate([
            'reaction' => ['present', 'nullable', 'string', Rule::in(['👍', '❤️', '😂', '😮', '😢', '🙏'])],
        ])['reaction'];

        $state = $message->reactions ?? ['user' => null, 'therapist' => null, 'version' => 0];
        if ($state[$role] !== $emoji) {
            $state[$role] = $emoji;
            // A poll started before this update may finish after it.
            $state['version']++;
            $message->forceFill(['reactions' => $state])->save();
        }

        return response()->json(['data' => $state]);
    }
}
