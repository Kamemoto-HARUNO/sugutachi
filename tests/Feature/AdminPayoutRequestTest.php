<?php

namespace Tests\Feature;

use App\Contracts\Payments\CreatedPayout;
use App\Contracts\Payments\PayoutGateway;
use App\Contracts\Payments\PayoutNotSubmitted;
use App\Models\Account;
use App\Models\PayoutRequest;
use App\Models\StripeConnectedAccount;
use App\Models\TherapistLedgerEntry;
use App\Models\TherapistProfile;
use App\Services\Accounts\AccountWithdrawalService;
use App\Services\Payments\StripeWebhookHandler;
use Illuminate\Foundation\Testing\RefreshDatabase;
use PHPUnit\Framework\Assert;
use RuntimeException;
use Stripe\Event;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Tests\TestCase;

class AdminPayoutRequestTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_can_list_hold_and_release_payout_request(): void
    {
        [$admin, $payoutRequest, $ledgerEntry, $therapist, $connectedAccount] = $this->createAdminPayoutFixture();
        PayoutRequest::create([
            'public_id' => 'pay_admin_later',
            'therapist_account_id' => $therapist->id,
            'stripe_connected_account_id' => $connectedAccount->id,
            'status' => PayoutRequest::STATUS_REQUESTED,
            'requested_amount' => 20800,
            'net_amount' => 20800,
            'requested_at' => now()->subDays(2),
            'scheduled_process_date' => now()->addDay(),
        ]);
        $token = $admin->createToken('api')->plainTextToken;

        $this->withToken($token)
            ->getJson("/api/admin/payout-requests?status=payout_requested&therapist_account_id={$therapist->public_id}&scheduled_from=".now()->subDay()->toDateString().'&sort=scheduled_process_date&direction=asc')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.public_id', $payoutRequest->public_id);

        $this->withToken($token)
            ->postJson("/api/admin/payout-requests/{$payoutRequest->public_id}/hold")
            ->assertOk()
            ->assertJsonPath('data.status', PayoutRequest::STATUS_HELD);

        $this->assertSame(TherapistLedgerEntry::STATUS_HELD, $ledgerEntry->refresh()->status);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_account_id' => $admin->id,
            'action' => 'payout.hold',
            'target_type' => PayoutRequest::class,
            'target_id' => $payoutRequest->id,
        ]);

        $this->withToken($token)
            ->postJson("/api/admin/payout-requests/{$payoutRequest->public_id}/release")
            ->assertOk()
            ->assertJsonPath('data.status', PayoutRequest::STATUS_REQUESTED);

        $this->assertSame(TherapistLedgerEntry::STATUS_PAYOUT_REQUESTED, $ledgerEntry->refresh()->status);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_account_id' => $admin->id,
            'action' => 'payout.release',
            'target_type' => PayoutRequest::class,
            'target_id' => $payoutRequest->id,
        ]);
    }

    public function test_admin_can_process_due_payout_request_with_stripe_payout(): void
    {
        $this->app->bind(PayoutGateway::class, fn () => new class implements PayoutGateway
        {
            public function create(PayoutRequest $payoutRequest): CreatedPayout
            {
                Assert::assertSame('pay_admin', $payoutRequest->public_id);
                Assert::assertSame(10800, $payoutRequest->net_amount);
                Assert::assertSame('acct_admin_payout', $payoutRequest->stripeConnectedAccount->stripe_account_id);

                return new CreatedPayout(id: 'po_admin_123', status: 'pending');
            }
        });

        [$admin, $payoutRequest] = $this->createAdminPayoutFixture();

        $this->withToken($admin->createToken('api')->plainTextToken)
            ->postJson("/api/admin/payout-requests/{$payoutRequest->public_id}/process")
            ->assertOk()
            ->assertJsonPath('data.status', PayoutRequest::STATUS_PROCESSING)
            ->assertJsonPath('data.stripe_payout_id', 'po_admin_123');

        $this->assertDatabaseHas('payout_requests', [
            'id' => $payoutRequest->id,
            'status' => PayoutRequest::STATUS_PROCESSING,
            'stripe_payout_id' => 'po_admin_123',
            'reviewed_by_account_id' => $admin->id,
        ]);
        $this->assertDatabaseHas('admin_audit_logs', [
            'actor_account_id' => $admin->id,
            'action' => 'payout.process',
            'target_type' => PayoutRequest::class,
            'target_id' => $payoutRequest->id,
        ]);
    }

    public function test_admin_can_mark_manual_payout_request_as_paid_without_stripe_gateway(): void
    {
        [$admin, $payoutRequest, $ledgerEntry] = $this->createAdminPayoutFixture(manual: true);

        $this->withToken($admin->createToken('api')->plainTextToken)
            ->postJson("/api/admin/payout-requests/{$payoutRequest->public_id}/process")
            ->assertOk()
            ->assertJsonPath('data.status', PayoutRequest::STATUS_PAID)
            ->assertJsonPath('data.stripe_payout_id', null);

        $this->assertDatabaseHas('payout_requests', [
            'id' => $payoutRequest->id,
            'status' => PayoutRequest::STATUS_PAID,
            'stripe_payout_id' => null,
            'reviewed_by_account_id' => $admin->id,
        ]);
        $this->assertSame(TherapistLedgerEntry::STATUS_PAID, $ledgerEntry->refresh()->status);
    }

    public function test_non_admin_cannot_access_payout_admin_api(): void
    {
        [, $payoutRequest, , $therapist] = $this->createAdminPayoutFixture();

        $this->withToken($therapist->createToken('api')->plainTextToken)
            ->postJson("/api/admin/payout-requests/{$payoutRequest->public_id}/hold")
            ->assertForbidden();
    }

    public function test_stripe_dispatch_blocks_withdrawal_and_cannot_overwrite_an_early_webhook(): void
    {
        [$admin, $payout, $entry, $account] = $this->createAdminPayoutFixture();
        $service = app(AccountWithdrawalService::class);
        $balance = $service->summary($account)['balance'];
        $this->mock(PayoutGateway::class)->shouldReceive('create')->once()
            ->andReturnUsing(function (PayoutRequest $reserved) use ($service, $account, $balance) {
                $this->assertSame(PayoutRequest::STATUS_PROCESSING, $reserved->fresh()->status);
                $this->assertFalse($service->summary($account)['can_withdraw']);
                try {
                    $service->withdraw($account, Account::WITHDRAWAL_REASON_NOT_NEEDED, $balance);
                    $this->fail('Withdrawal must not cancel a dispatched payment.');
                } catch (HttpException $error) {
                    $this->assertSame(409, $error->getStatusCode());
                }
                $this->sendPayoutEvent($reserved, 'payout.paid');

                return new CreatedPayout(id: 'po_early', status: 'pending');
            });

        $this->withToken($admin->createToken('api')->plainTextToken)
            ->postJson("/api/admin/payout-requests/{$payout->public_id}/process")
            ->assertOk()->assertJsonPath('data.status', PayoutRequest::STATUS_PAID);
        $this->assertSame('po_early', $payout->fresh()->stripe_payout_id);
        $this->assertSame(TherapistLedgerEntry::STATUS_PAID, $entry->fresh()->status);
        $this->assertNull($account->fresh()->withdrawn_at);
    }

    public function test_uncertain_dispatch_blocks_resubmission_until_a_matching_webhook(): void
    {
        [$admin, $payout, $entry] = $this->createAdminPayoutFixture();
        $this->mock(PayoutGateway::class)->shouldReceive('create')->once()->andThrow(new RuntimeException('timeout'));
        $path = "/api/admin/payout-requests/{$payout->public_id}/process";
        $this->withToken($admin->createToken('api')->plainTextToken)->postJson($path)->assertStatus(502);
        $this->postJson($path)->assertConflict();
        try {
            $this->sendPayoutEvent($payout, 'payout.paid', 'acct_other');
            $this->fail('A different connected account must not resolve the payout.');
        } catch (RuntimeException $error) {
            $this->assertStringContainsString('was not found', $error->getMessage());
        }
        $this->assertSame(PayoutRequest::STATUS_PROCESSING, $payout->refresh()->status);
        $this->assertNull($payout->stripe_payout_id);
        $this->assertSame(TherapistLedgerEntry::STATUS_PAYOUT_REQUESTED, $entry->fresh()->status);
        $this->sendPayoutEvent($payout, 'payout.failed');
        $this->assertSame(PayoutRequest::STATUS_FAILED, $payout->fresh()->status);
        $this->assertSame(TherapistLedgerEntry::STATUS_AVAILABLE, $entry->fresh()->status);
        $this->assertNull($entry->fresh()->payout_request_id);
    }

    public function test_definite_pre_dispatch_failure_allows_retry(): void
    {
        [$admin, $payout, $entry] = $this->createAdminPayoutFixture();
        $gateway = $this->mock(PayoutGateway::class);
        $gateway->shouldReceive('create')->once()->andThrow(new PayoutNotSubmitted('configuration missing'));
        $gateway->shouldReceive('create')->once()->andReturn(new CreatedPayout('po_retry', 'paid'));
        $path = "/api/admin/payout-requests/{$payout->public_id}/process";
        $this->withToken($admin->createToken('api')->plainTextToken)->postJson($path)->assertStatus(502);
        $this->assertSame(PayoutRequest::STATUS_REQUESTED, $payout->fresh()->status);
        $this->postJson($path)->assertOk();
        $this->assertSame(TherapistLedgerEntry::STATUS_PAID, $entry->fresh()->status);
    }

    private function sendPayoutEvent(PayoutRequest $payout, string $type, string $account = 'acct_admin_payout'): void
    {
        app(StripeWebhookHandler::class)->handle(Event::constructFrom([
            'id' => 'evt_'.$type,
            'type' => $type,
            'account' => $account,
            'data' => ['object' => [
                'id' => 'po_early',
                'object' => 'payout',
                'amount' => $payout->net_amount,
                'currency' => 'jpy',
                'metadata' => [
                    'payout_request_public_id' => $payout->public_id,
                    'therapist_account_id' => (string) $payout->therapist_account_id,
                ],
            ]],
        ]));
    }

    private function createAdminPayoutFixture(bool $manual = false): array
    {
        $admin = Account::factory()->create(['public_id' => 'acc_admin_payout']);
        $admin->roleAssignments()->create([
            'role' => 'admin',
            'status' => 'active',
            'granted_at' => now(),
        ]);
        $therapist = Account::factory()->create(['public_id' => 'acc_therapist_admin_payout']);

        $therapistProfile = TherapistProfile::create([
            'account_id' => $therapist->id,
            'public_id' => 'thp_admin_payout',
            'public_name' => 'Admin Payout Therapist',
            'profile_status' => 'approved',
        ]);

        $connectedAccount = StripeConnectedAccount::create([
            'account_id' => $therapist->id,
            'therapist_profile_id' => $therapistProfile->id,
            'stripe_account_id' => $manual ? 'manual_admin_payout' : 'acct_admin_payout',
            'account_type' => $manual ? StripeConnectedAccount::ACCOUNT_TYPE_MANUAL : 'express',
            'payout_method' => $manual
                ? StripeConnectedAccount::PAYOUT_METHOD_MANUAL_BANK_TRANSFER
                : StripeConnectedAccount::PAYOUT_METHOD_STRIPE_CONNECT,
            'status' => StripeConnectedAccount::STATUS_ACTIVE,
            'charges_enabled' => ! $manual,
            'payouts_enabled' => true,
            'details_submitted' => true,
            'bank_name' => $manual ? '三井住友銀行' : null,
            'bank_branch_name' => $manual ? '新宿支店' : null,
            'bank_account_type' => $manual ? 'ordinary' : null,
            'bank_account_number' => $manual ? '1234567' : null,
            'bank_account_holder_name' => $manual ? 'ヤマダ タロウ' : null,
        ]);

        $payoutRequest = PayoutRequest::create([
            'public_id' => 'pay_admin',
            'therapist_account_id' => $therapist->id,
            'stripe_connected_account_id' => $connectedAccount->id,
            'status' => PayoutRequest::STATUS_REQUESTED,
            'requested_amount' => 10800,
            'net_amount' => 10800,
            'requested_at' => now()->subDays(3),
            'scheduled_process_date' => now()->subDay(),
        ]);

        $ledgerEntry = TherapistLedgerEntry::create([
            'therapist_account_id' => $therapist->id,
            'payout_request_id' => $payoutRequest->id,
            'entry_type' => TherapistLedgerEntry::TYPE_BOOKING_SALE,
            'amount_signed' => 10800,
            'status' => TherapistLedgerEntry::STATUS_PAYOUT_REQUESTED,
        ]);

        return [$admin, $payoutRequest, $ledgerEntry, $therapist, $connectedAccount];
    }
}
