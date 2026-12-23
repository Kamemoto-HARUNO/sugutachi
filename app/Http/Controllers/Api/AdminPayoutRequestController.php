<?php

namespace App\Http\Controllers\Api;

use App\Contracts\Payments\PayoutGateway;
use App\Contracts\Payments\PayoutNotSubmitted;
use App\Http\Controllers\Api\Concerns\AuthorizesAdminRequests;
use App\Http\Controllers\Api\Concerns\RecordsAdminAuditLogs;
use App\Http\Controllers\Api\Concerns\ResolvesAdminFilterIds;
use App\Http\Controllers\Controller;
use App\Http\Resources\PayoutRequestResource;
use App\Models\PayoutRequest;
use App\Models\StripeConnectedAccount;
use App\Models\TherapistLedgerEntry;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Throwable;

class AdminPayoutRequestController extends Controller
{
    use AuthorizesAdminRequests;
    use RecordsAdminAuditLogs;
    use ResolvesAdminFilterIds;

    public function index(Request $request): AnonymousResourceCollection
    {
        $this->authorizeAdmin($request->user());
        $validated = $request->validate([
            'therapist_account_id' => ['nullable', 'string', 'max:36'],
            'status' => ['nullable', Rule::in([
                PayoutRequest::STATUS_REQUESTED,
                PayoutRequest::STATUS_HELD,
                PayoutRequest::STATUS_PROCESSING,
                PayoutRequest::STATUS_PAID,
                PayoutRequest::STATUS_FAILED,
            ])],
            'scheduled_from' => ['nullable', 'date'],
            'scheduled_to' => ['nullable', 'date'],
            'sort' => ['nullable', Rule::in(['created_at', 'requested_at', 'scheduled_process_date', 'requested_amount', 'net_amount', 'processed_at'])],
            'direction' => ['nullable', Rule::in(['asc', 'desc'])],
        ]);
        $therapistAccountId = $this->resolveAccountId($validated['therapist_account_id'] ?? null);
        $sort = $validated['sort'] ?? 'created_at';
        $direction = $validated['direction'] ?? 'desc';

        return PayoutRequestResource::collection(
            PayoutRequest::query()
                ->with(['therapistAccount', 'stripeConnectedAccount'])
                ->when($therapistAccountId, fn ($query, int $id) => $query->where('therapist_account_id', $id))
                ->when($validated['status'] ?? null, fn ($query, string $status) => $query->where('status', $status))
                ->when($validated['scheduled_from'] ?? null, fn ($query, string $date) => $query->whereDate('scheduled_process_date', '>=', $date))
                ->when($validated['scheduled_to'] ?? null, fn ($query, string $date) => $query->whereDate('scheduled_process_date', '<=', $date))
                ->orderBy($sort, $direction)
                ->orderBy('id', $direction)
                ->get()
        );
    }

    public function hold(Request $request, PayoutRequest $payoutRequest): PayoutRequestResource
    {
        $admin = $request->user();
        $this->authorizeAdmin($admin);
        abort_unless($payoutRequest->status === PayoutRequest::STATUS_REQUESTED, 409, 'Only requested payouts can be held.');

        $before = $this->snapshot($payoutRequest);

        DB::transaction(function () use ($admin, $payoutRequest): void {
            $lockedPayoutRequest = PayoutRequest::query()
                ->whereKey($payoutRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            abort_unless($lockedPayoutRequest->status === PayoutRequest::STATUS_REQUESTED, 409, 'Only requested payouts can be held.');

            $lockedPayoutRequest->forceFill([
                'status' => PayoutRequest::STATUS_HELD,
                'reviewed_by_account_id' => $admin->id,
            ])->save();

            $lockedPayoutRequest->ledgerEntries()->update([
                'status' => TherapistLedgerEntry::STATUS_HELD,
                'updated_at' => now(),
            ]);
        });

        $this->recordAdminAudit($request, 'payout.hold', $payoutRequest, $before, $this->snapshot($payoutRequest->refresh()));

        return new PayoutRequestResource($payoutRequest->load(['therapistAccount', 'stripeConnectedAccount', 'ledgerEntries']));
    }

    public function release(Request $request, PayoutRequest $payoutRequest): PayoutRequestResource
    {
        $admin = $request->user();
        $this->authorizeAdmin($admin);
        abort_unless($payoutRequest->status === PayoutRequest::STATUS_HELD, 409, 'Only held payouts can be released.');

        $before = $this->snapshot($payoutRequest);

        DB::transaction(function () use ($admin, $payoutRequest): void {
            $lockedPayoutRequest = PayoutRequest::query()
                ->whereKey($payoutRequest->id)
                ->lockForUpdate()
                ->firstOrFail();

            abort_unless($lockedPayoutRequest->status === PayoutRequest::STATUS_HELD, 409, 'Only held payouts can be released.');

            $lockedPayoutRequest->forceFill([
                'status' => PayoutRequest::STATUS_REQUESTED,
                'reviewed_by_account_id' => $admin->id,
            ])->save();

            $lockedPayoutRequest->ledgerEntries()->update([
                'status' => TherapistLedgerEntry::STATUS_PAYOUT_REQUESTED,
                'updated_at' => now(),
            ]);
        });

        $this->recordAdminAudit($request, 'payout.release', $payoutRequest, $before, $this->snapshot($payoutRequest->refresh()));

        return new PayoutRequestResource($payoutRequest->load(['therapistAccount', 'stripeConnectedAccount', 'ledgerEntries']));
    }

    public function process(Request $request, PayoutRequest $payoutRequest, PayoutGateway $gateway): PayoutRequestResource
    {
        $admin = $request->user();
        $this->authorizeAdmin($admin);
        $payoutRequest->load('stripeConnectedAccount');

        $validated = $request->validate([
            'force' => ['nullable', 'boolean'],
        ]);

        abort_unless($payoutRequest->status === PayoutRequest::STATUS_REQUESTED, 409, 'Only requested payouts can be processed.');
        abort_unless(
            ($validated['force'] ?? false) || $payoutRequest->scheduled_process_date->isPast() || $payoutRequest->scheduled_process_date->isToday(),
            409,
            'Payout is not scheduled for processing yet.'
        );
        $before = $this->snapshot($payoutRequest);

        // Commit the reservation before contacting Stripe. Withdrawal locks the same row.
        $reserved = DB::transaction(function () use ($admin, $payoutRequest): PayoutRequest {
            $locked = PayoutRequest::query()->whereKey($payoutRequest->id)->lockForUpdate()->firstOrFail();
            abort_unless($locked->status === PayoutRequest::STATUS_REQUESTED && ! $locked->stripe_payout_id, 409, 'Only requested payouts can be processed.');
            $connected = $locked->stripeConnectedAccount()->lockForUpdate()->first();
            $this->assertPayoutReady($connected);
            abort_if($connected->payout_method !== $payoutRequest->stripeConnectedAccount?->payout_method, 409, '受取方法が変更されました。再度ご確認ください。');
            $locked->setRelation('stripeConnectedAccount', $connected);

            $manual = $connected->usesManualBankTransfer();
            $locked->forceFill([
                'status' => $manual ? PayoutRequest::STATUS_PAID : PayoutRequest::STATUS_PROCESSING,
                'failure_reason' => null,
                'reviewed_by_account_id' => $admin->id,
                'processed_at' => now(),
            ])->save();

            if ($manual) {
                $locked->ledgerEntries()->update(['status' => TherapistLedgerEntry::STATUS_PAID]);
            }

            return $locked;
        });

        if ($reserved->status === PayoutRequest::STATUS_PAID) {
            $this->recordAdminAudit($request, 'payout.process', $reserved, $before, $this->snapshot($reserved));

            return new PayoutRequestResource($reserved->load(['therapistAccount', 'stripeConnectedAccount', 'ledgerEntries']));
        }

        try {
            $createdPayout = $gateway->create($reserved);
        } catch (PayoutNotSubmitted $error) {
            // Only a definite rejection is safe to return to the queue.
            PayoutRequest::query()->whereKey($reserved->id)
                ->where('status', PayoutRequest::STATUS_PROCESSING)
                ->whereNull('stripe_payout_id')
                ->update(['status' => PayoutRequest::STATUS_REQUESTED, 'processed_at' => null]);

            report($error);
            abort(502, '出金を開始できませんでした。Stripeの設定と出金条件をご確認ください。');
        } catch (Throwable $error) {
            // A timeout can also mean Stripe accepted the payout. Keep it reserved for reconciliation.
            report($error);
            $this->recordAdminAudit($request, 'payout.process', $payoutRequest, $before, $this->snapshot($payoutRequest->refresh()));
            abort(502, '出金の結果を確認できません。再送せず、Stripeで処理状況を確認してください。');
        }

        DB::transaction(function () use ($createdPayout, $reserved): void {
            $locked = PayoutRequest::query()->whereKey($reserved->id)->lockForUpdate()->firstOrFail();
            if ($locked->stripe_payout_id === $createdPayout->id) {
                // The webhook already applied the final result.
                return;
            }
            abort_unless($locked->status === PayoutRequest::STATUS_PROCESSING && ! $locked->stripe_payout_id, 409, 'Payout state changed.');

            $status = $this->statusForStripePayout($createdPayout->status);
            $locked->forceFill([
                'status' => $status,
                'stripe_payout_id' => $createdPayout->id,
                'failure_reason' => $createdPayout->failureReason,
            ])->save();

            if ($status === PayoutRequest::STATUS_PAID) {
                $locked->ledgerEntries()->update(['status' => TherapistLedgerEntry::STATUS_PAID]);
            } elseif ($status === PayoutRequest::STATUS_FAILED) {
                $locked->ledgerEntries()->update([
                    'payout_request_id' => null,
                    'status' => TherapistLedgerEntry::STATUS_AVAILABLE,
                ]);
            }
        });

        $this->recordAdminAudit($request, 'payout.process', $payoutRequest, $before, $this->snapshot($payoutRequest->refresh()));

        return new PayoutRequestResource($payoutRequest->load(['therapistAccount', 'stripeConnectedAccount', 'ledgerEntries']));
    }

    private function assertPayoutReady(?StripeConnectedAccount $connectedAccount): void
    {
        abort_unless($connectedAccount, 409, '受取設定が見つかりません。');

        if ($connectedAccount->usesManualBankTransfer()) {
            abort_unless($connectedAccount->isPayoutReady(), 409, '受取口座の設定が完了していません。');

            return;
        }

        abort_unless($connectedAccount->status === StripeConnectedAccount::STATUS_ACTIVE, 409, 'Stripe Connected Account is not active.');
        abort_unless($connectedAccount->payouts_enabled, 409, 'Stripe payouts are not enabled.');
    }

    private function statusForStripePayout(string $stripeStatus): string
    {
        return match ($stripeStatus) {
            'paid' => PayoutRequest::STATUS_PAID,
            'failed', 'canceled' => PayoutRequest::STATUS_FAILED,
            default => PayoutRequest::STATUS_PROCESSING,
        };
    }

    private function snapshot(PayoutRequest $payoutRequest): array
    {
        return $payoutRequest->only([
            'id',
            'public_id',
            'status',
            'requested_amount',
            'fee_amount',
            'net_amount',
            'scheduled_process_date',
            'processed_at',
            'stripe_payout_id',
            'failure_reason',
            'reviewed_by_account_id',
        ]);
    }
}
