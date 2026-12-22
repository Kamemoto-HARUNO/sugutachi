<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Attributes\Guarded;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Query\JoinClause;

#[Guarded(['id'])]
class TherapistFavorite extends Model
{
    public const ADDED_NOTIFICATION_COOLDOWN_MINUTES = 10;

    public const ONLINE_NOTIFICATION_COOLDOWN_MINUTES = 60;

    public const AVAILABILITY_NOTIFICATION_COOLDOWN_MINUTES = 60;

    // Only the cast's own blocks may be shown. Notification queries exclude both directions.
    public function scopeRegistrantsFor(Builder $query, TherapistProfile $profile, bool $includeBlockedByMe = false): Builder
    {
        $query->select('therapist_favorites.*')
            ->where('therapist_favorites.therapist_profile_id', $profile->id)
            ->where('therapist_favorites.therapist_account_id', $profile->account_id)
            ->whereHas('userAccount', fn (Builder $user) => $user
                ->where('status', Account::STATUS_ACTIVE)
                ->whereDoesntHave('blockedAccounts', fn (Builder $blocks) => $blocks
                    ->where('blocked_account_id', $profile->account_id)))
            ->leftJoin('role_relationships as relationship', fn (JoinClause $join) => $join
                ->on('relationship.user_account_id', 'therapist_favorites.user_account_id')
                ->on('relationship.therapist_account_id', 'therapist_favorites.therapist_account_id'))
            ->whereNull('relationship.user_blocked_at')
            ->leftJoin('account_blocks as legacy_block', fn (JoinClause $join) => $join
                ->on('legacy_block.blocker_account_id', 'therapist_favorites.therapist_account_id')
                ->on('legacy_block.blocked_account_id', 'therapist_favorites.user_account_id'));

        if ($includeBlockedByMe) {
            return $query->selectRaw('(relationship.therapist_blocked_at is not null or legacy_block.id is not null) as blocked_by_me');
        }

        return $query->whereNull('relationship.therapist_blocked_at')->whereNull('legacy_block.id');
    }

    public function userAccount(): BelongsTo
    {
        return $this->belongsTo(Account::class, 'user_account_id');
    }

    public function therapistAccount(): BelongsTo
    {
        return $this->belongsTo(Account::class, 'therapist_account_id');
    }

    public function therapistProfile(): BelongsTo
    {
        return $this->belongsTo(TherapistProfile::class);
    }

    protected function casts(): array
    {
        return [
            'last_action_at' => 'datetime',
            'last_online_notified_at' => 'datetime',
            'last_availability_notified_at' => 'datetime',
        ];
    }
}
