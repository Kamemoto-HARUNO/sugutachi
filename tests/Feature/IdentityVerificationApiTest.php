<?php

namespace Tests\Feature;

use App\Models\Account;
use App\Models\AppNotification;
use App\Models\IdentityVerification;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class IdentityVerificationApiTest extends TestCase
{
    use RefreshDatabase;

    public function test_account_can_upload_temp_files_and_submit_identity_verification(): void
    {
        Storage::fake('local');

        $admin = Account::factory()->create(['public_id' => 'acc_admin_identity_notice']);
        $admin->roleAssignments()->create([
            'role' => 'admin',
            'status' => 'active',
            'granted_at' => now(),
        ]);

        $account = Account::factory()->create();
        $token = $account->createToken('api')->plainTextToken;

        $documentFileId = $this->withToken($token)
            ->post('/api/temp-files', [
                'purpose' => 'identity_document',
                'file' => UploadedFile::fake()->create('document.pdf', 128, 'application/pdf'),
            ])
            ->assertCreated()
            ->assertJsonPath('data.purpose', 'identity_document')
            ->json('data.file_id');

        $selfieFileId = $this->withToken($token)
            ->post('/api/temp-files', [
                'purpose' => 'selfie',
                'file' => UploadedFile::fake()->create('selfie.jpg', 128, 'image/jpeg'),
            ])
            ->assertCreated()
            ->assertJsonPath('data.purpose', 'selfie')
            ->json('data.file_id');

        $this->withToken($token)
            ->postJson('/api/me/identity-verification', [
                'full_name' => 'Test User',
                'birthdate' => '1990-01-01',
                'self_declared_male' => true,
                'document_type' => 'driver_license',
                'document_last4' => '1234',
                'document_file_id' => $documentFileId,
                'selfie_file_id' => $selfieFileId,
            ])
            ->assertCreated()
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.birth_year', 1990)
            ->assertJsonPath('data.self_declared_male', true)
            ->assertJsonPath('data.is_age_verified', false);

        $this->assertDatabaseHas('identity_verifications', [
            'account_id' => $account->id,
            'status' => 'pending',
            'birth_year' => 1990,
            'self_declared_male' => true,
        ]);

        $this->assertDatabaseHas('temp_files', [
            'file_id' => $documentFileId,
            'status' => 'used',
        ]);

        $this->assertDatabaseHas('temp_files', [
            'file_id' => $selfieFileId,
            'status' => 'used',
        ]);
        $this->assertDatabaseHas('notifications', [
            'account_id' => $admin->id,
            'notification_type' => 'identity_verification_submitted',
            'channel' => 'in_app',
            'status' => AppNotification::STATUS_SENT,
        ]);

        $this->withToken($token)
            ->getJson('/api/me/identity-verification')
            ->assertOk()
            ->assertJsonPath('data.status', 'pending');
    }

    public function test_account_can_resubmit_rejected_identity_verification(): void
    {
        Storage::fake('local');

        $account = Account::factory()->create();
        $token = $account->createToken('api')->plainTextToken;

        IdentityVerification::create([
            'account_id' => $account->id,
            'provider' => 'manual',
            'status' => IdentityVerification::STATUS_REJECTED,
            'birth_year' => 1990,
            'is_age_verified' => false,
            'self_declared_male' => true,
            'document_type' => 'driver_license',
            'submitted_at' => now()->subDay(),
            'reviewed_at' => now()->subHours(12),
            'rejection_reason_code' => 'document_unclear',
            'purge_after' => now()->addDays(30),
        ]);

        $documentFileId = $this->withToken($token)
            ->post('/api/temp-files', [
                'purpose' => 'identity_document',
                'file' => UploadedFile::fake()->create('document-resubmit.pdf', 128, 'application/pdf'),
            ])
            ->assertCreated()
            ->json('data.file_id');

        $selfieFileId = $this->withToken($token)
            ->post('/api/temp-files', [
                'purpose' => 'selfie',
                'file' => UploadedFile::fake()->create('selfie-resubmit.jpg', 128, 'image/jpeg'),
            ])
            ->assertCreated()
            ->json('data.file_id');

        $payload = [
            'full_name' => 'Retry User',
            'birthdate' => '1990-01-01',
            'self_declared_male' => true,
            'document_type' => 'passport',
            'document_last4' => '4321',
            'document_file_id' => $documentFileId,
            'selfie_file_id' => $selfieFileId,
        ];
        $this->withToken($token)->postJson('/api/me/identity-verification', $payload)->assertConflict();
        $this->withToken($token)
            ->postJson('/api/me/identity-verification/resubmit', $payload)
            ->assertCreated()
            ->assertJsonPath('data.status', IdentityVerification::STATUS_PENDING)
            ->assertJsonPath('data.document_type', 'passport')
            ->assertJsonPath('data.rejection_reason_code', null);

        $this->withToken($token)->postJson('/api/me/identity-verification/resubmit', $payload)->assertConflict();
        $this->assertDatabaseCount('identity_verifications', 2);
        $this->assertDatabaseHas('identity_verifications', [
            'account_id' => $account->id,
            'status' => IdentityVerification::STATUS_PENDING,
            'document_type' => 'passport',
            'rejection_reason_code' => null,
        ]);
    }

    public function test_pending_and_approved_verifications_cannot_be_replaced_by_stale_forms(): void
    {
        Storage::fake('local');

        $account = Account::factory()->create();
        $token = $account->createToken('api')->plainTextToken;

        IdentityVerification::create([
            'account_id' => $account->id,
            'provider' => 'manual',
            'status' => IdentityVerification::STATUS_PENDING,
            'birth_year' => 1990,
            'is_age_verified' => false,
            'self_declared_male' => true,
            'document_type' => 'driver_license',
            'submitted_at' => now()->subHour(),
            'purge_after' => now()->addDays(30),
        ]);

        $documentFileId = $this->withToken($token)
            ->post('/api/temp-files', [
                'purpose' => 'identity_document',
                'file' => UploadedFile::fake()->create('document-conflict.pdf', 128, 'application/pdf'),
            ])
            ->assertCreated()
            ->json('data.file_id');

        $selfieFileId = $this->withToken($token)
            ->post('/api/temp-files', [
                'purpose' => 'selfie',
                'file' => UploadedFile::fake()->create('selfie-conflict.jpg', 128, 'image/jpeg'),
            ])
            ->assertCreated()
            ->json('data.file_id');

        $payload = [
            'full_name' => 'Retry User',
            'birthdate' => '1990-01-01',
            'self_declared_male' => true,
            'document_type' => 'passport',
            'document_file_id' => $documentFileId,
            'selfie_file_id' => $selfieFileId,
        ];
        $this->withToken($token)->postJson('/api/me/identity-verification/resubmit', $payload)->assertConflict();
        $this->withToken($token)->postJson('/api/me/identity-verification', $payload)->assertConflict();

        $account->identityVerifications()->update(['status' => 'approved', 'is_age_verified' => true]);
        $this->withToken($token)->postJson('/api/me/identity-verification', $payload)->assertConflict();
        $this->assertDatabaseCount('identity_verifications', 1);
        foreach ([$documentFileId, $selfieFileId] as $fileId) {
            $this->assertDatabaseHas('temp_files', ['file_id' => $fileId, 'status' => 'uploaded']);
        }
    }

    public function test_age_limit_on_leap_day_does_not_accept_a_march_birthday_early(): void
    {
        $this->travelTo(now()->setDate(2028, 2, 29));
        $account = Account::factory()->create();
        $this->withToken($account->createToken('api')->plainTextToken)
            ->postJson('/api/me/identity-verification', ['birthdate' => '2010-03-01'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('birthdate');
        $this->postJson('/api/me/identity-verification', ['birthdate' => '2010-02-28'])
            ->assertUnprocessable()
            ->assertJsonMissingValidationErrors('birthdate');
    }
}
