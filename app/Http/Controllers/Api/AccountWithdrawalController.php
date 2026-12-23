<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Account;
use App\Services\Accounts\AccountWithdrawalService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class AccountWithdrawalController extends Controller
{
    public function show(Request $request, AccountWithdrawalService $withdrawalService): JsonResponse
    {
        return response()->json([
            'data' => $withdrawalService->summary($request->user()),
        ]);
    }

    public function store(Request $request, AccountWithdrawalService $withdrawalService): JsonResponse
    {
        abort_unless(
            $request->has('expected_balance'),
            409,
            '画面を再読み込みし、残高と退会内容を確認してからやり直してください。'
        );

        $validated = $request->validate([
            'confirmed' => ['accepted'],
            'expected_balance' => ['required', 'array:pending_amount,available_amount,payout_requested_amount,held_amount,cancelable_payout_count,cancelable_payout_amount'],
            'expected_balance.pending_amount' => ['required', 'integer'],
            'expected_balance.available_amount' => ['required', 'integer'],
            'expected_balance.payout_requested_amount' => ['required', 'integer'],
            'expected_balance.cancelable_payout_count' => ['required', 'integer', 'min:0'],
            'expected_balance.cancelable_payout_amount' => ['required', 'integer', 'min:0'],
            'expected_balance.held_amount' => ['required', 'integer'],
            'reason_code' => ['required', 'string', Rule::in(array_keys(Account::withdrawalReasonOptions()))],
        ]);

        $withdrawalService->withdraw($request->user(), $validated['reason_code'], $validated['expected_balance']);

        return response()->json([
            'message' => '退会が完了しました。',
        ]);
    }
}
