<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\MeProfileResource;
use App\Models\Account;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class MeProfileController extends Controller
{
    public function show(Request $request): MeProfileResource
    {
        return $this->profile($request->user());
    }

    public function update(Request $request): MeProfileResource
    {
        $account = $request->user();
        $validated = $request->validate([
            'display_name' => ['sometimes', 'nullable', 'string', 'max:80'],
            'phone_e164' => ['sometimes', 'nullable', 'string', 'max:32', 'regex:/^(\+[1-9]\d{7,14}|0\d{9,10})$/'],
        ]);

        $attributes = [];

        if (array_key_exists('display_name', $validated)) {
            $attributes['display_name'] = $validated['display_name'];
        }

        if (array_key_exists('phone_e164', $validated)) {
            $normalizedPhone = $this->normalizePhoneNumber($validated['phone_e164']);

            if ($normalizedPhone !== null) {
                $duplicatePhoneExists = Account::query()
                    ->where('phone_e164', $normalizedPhone)
                    ->whereKeyNot($account->id)
                    ->exists();

                if ($duplicatePhoneExists) {
                    throw ValidationException::withMessages([
                        'phone_e164' => ['その電話番号はすでに使われています。'],
                    ]);
                }
            }

            $attributes['phone_e164'] = $normalizedPhone;

            if ($normalizedPhone !== $account->phone_e164) {
                $attributes['phone_verified_at'] = null;
            }
        }

        if ($attributes !== []) {
            $account->forceFill($attributes)->save();
        }

        return $this->profile($account->refresh());
    }

    public function updateEmail(Request $request): MeProfileResource
    {
        $account = $request->user();
        $validated = $request->validate([
            'email' => ['required', 'email:rfc', 'max:255', Rule::unique('accounts', 'email')->ignore($account->id)],
            'current_password' => ['required', 'string'],
        ]);

        if (! Hash::check($validated['current_password'], $account->password)) {
            throw ValidationException::withMessages([
                'current_password' => ['現在のパスワードが一致しません。'],
            ]);
        }

        $nextEmail = Str::lower($validated['email']);

        if ($nextEmail !== $account->email) {
            $account->forceFill([
                'email' => $nextEmail,
                'email_verified_at' => null,
            ])->save();
        }

        return $this->profile($account->refresh());
    }

    private function profile(Account $account): MeProfileResource
    {
        return (new MeProfileResource(
            $account->load(['roleAssignments', 'latestIdentityVerification', 'profilePhotos.therapistProfile'])
        ))->additional(['password_reset_retry_after' => $this->resetRetryAfter($account)]);
    }

    private function resetRetryAfter(Account $account): int
    {
        // Match the database password broker, including resets initiated outside settings.
        $broker = config('auth.passwords.'.config('auth.defaults.passwords'));
        $created = DB::connection($broker['connection'] ?? null)->table($broker['table'])
            ->where('email', $account->getEmailForPasswordReset())
            ->value('created_at');

        return $created ? max(0, Carbon::parse($created)->timestamp + (int) $broker['throttle'] - now()->timestamp) : 0;
    }

    public function sendPasswordResetLink(Request $request)
    {
        $account = $request->user();
        $status = Password::broker()->sendResetLink(['email' => $account->email]);
        $interval = (int) config('auth.passwords.'.config('auth.defaults.passwords').'.throttle');

        if ($status === Password::RESET_THROTTLED) {
            $retryAfter = $this->resetRetryAfter($account);

            return response()->json([
                'retry_after' => $retryAfter,
                'message' => "今回は再送していません。前回の送信から{$interval}秒後に再送できます。",
            ], 429, ['Retry-After' => $retryAfter]);
        }
        if ($status !== Password::RESET_LINK_SENT) {
            return response()->json(['message' => '再設定リンクを送信できませんでした。登録メールアドレスをご確認ください。'], 422);
        }

        return response()->json([
            'resend_interval' => $interval,
            'message' => '登録メールアドレスにパスワード再設定リンクを送信しました。',
        ]);
    }

    private function normalizePhoneNumber(?string $value): ?string
    {
        if ($value === null || trim($value) === '') {
            return null;
        }

        $trimmed = trim($value);

        if (str_starts_with($trimmed, '+')) {
            return $trimmed;
        }

        $digits = preg_replace('/\D+/', '', $trimmed) ?? '';

        if (preg_match('/^0\d{9,10}$/', $digits) !== 1) {
            throw ValidationException::withMessages([
                'phone_e164' => ['電話番号は 08012345678 のように、先頭の 0 を含む数字だけで入力してください。'],
            ]);
        }

        return '+81'.substr($digits, 1);
    }
}
