<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\ReportResource;
use App\Models\Account;
use App\Models\AccountBlock;
use App\Models\Booking;
use App\Models\Report;
use App\Models\RoleRelationship;
use App\Services\DirectMessages\RelationshipPolicy;
use App\Services\Notifications\AdminNotificationService;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;

class ReportController extends Controller
{
    private function history(Request $request): Builder
    {
        $role = $request->validate(['role' => ['sometimes', 'required', 'in:user,therapist']])['role'] ?? null;
        $actor = $request->user();
        $query = Report::query()->where('reporter_account_id', $actor->id)
            ->with(['booking', 'directMessageThread:id,public_id', 'sourceBookingMessage.sender', 'reporter', 'target']);
        if (! $role) {
            return $query; // Older clients load the account's entire history.
        }

        app(RelationshipPolicy::class)->authorizeRole($actor, $role);

        // Older booking reports (including interruptions) have no explicit role.
        // Keep unassigned pre-role reports in the original user history only.
        $query->where(function (Builder $history) use ($role, $actor) {
            $history->where('reporter_role', $role)
                ->orWhere(fn (Builder $legacy) => $legacy->whereNull('reporter_role')
                    ->whereHas('booking', fn (Builder $booking) => $booking->where($role.'_account_id', $actor->id)));
            if ($role === 'user') {
                $history->orWhere(fn (Builder $legacy) => $legacy->whereNull('reporter_role')->whereNull('booking_id'));
            }
        });

        $other = $role === 'user' ? 'therapist' : 'user';

        return $query->addSelect([
            'own_role_block' => RoleRelationship::query()->select('id')
                ->whereColumn($role.'_account_id', 'reports.reporter_account_id')
                ->whereColumn($other.'_account_id', 'reports.target_account_id')
                ->whereNotNull($role.'_blocked_at')->limit(1),
            'own_legacy_block' => AccountBlock::query()->select('id')
                ->whereColumn('blocker_account_id', 'reports.reporter_account_id')
                ->whereColumn('blocked_account_id', 'reports.target_account_id')->limit(1),
        ]);
    }

    public function index(Request $request): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'booking_id' => ['nullable', 'string', 'max:36'],
            'target_account_id' => ['nullable', 'string', 'max:36'],
            'status' => ['nullable', Rule::in([Report::STATUS_OPEN, Report::STATUS_RESOLVED])],
            'category' => ['nullable', 'string', 'max:100'],
            'severity' => ['nullable', Rule::in([
                Report::SEVERITY_LOW,
                Report::SEVERITY_MEDIUM,
                Report::SEVERITY_HIGH,
                Report::SEVERITY_CRITICAL,
            ])],
            'sort' => ['nullable', Rule::in(['created_at', 'resolved_at'])],
            'direction' => ['nullable', Rule::in(['asc', 'desc'])],
        ]);

        $history = $this->history($request);
        $counts = (clone $history)->select('status')->selectRaw('count(*) as total')->groupBy('status')->pluck('total', 'status');
        $sort = $validated['sort'] ?? 'created_at';
        $direction = $validated['direction'] ?? 'desc';

        $reports = $history
            ->when(
                $validated['booking_id'] ?? null,
                fn ($query, string $bookingPublicId) => $query->whereHas(
                    'booking',
                    fn ($bookingQuery) => $bookingQuery->where('public_id', $bookingPublicId)
                )
            )
            ->when(
                $validated['target_account_id'] ?? null,
                fn ($query, string $targetPublicId) => $query->whereHas(
                    'target',
                    fn ($targetQuery) => $targetQuery->where('public_id', $targetPublicId)
                )
            )
            ->when($validated['status'] ?? null, fn ($query, string $status) => $query->where('status', $status))
            ->when($validated['category'] ?? null, fn ($query, string $category) => $query->where('category', $category))
            ->when($validated['severity'] ?? null, fn ($query, string $severity) => $query->where('severity', $severity))
            ->orderBy($sort, $direction)
            ->orderBy('id', $direction)
            ->get();

        return ReportResource::collection($reports)->additional([
            'meta' => [
                'total_count' => $counts->sum(),
                'open_count' => (int) ($counts[Report::STATUS_OPEN] ?? 0),
                'resolved_count' => (int) ($counts[Report::STATUS_RESOLVED] ?? 0),
                'filters' => [
                    'booking_id' => $validated['booking_id'] ?? null,
                    'target_account_id' => $validated['target_account_id'] ?? null,
                    'status' => $validated['status'] ?? null,
                    'category' => $validated['category'] ?? null,
                    'severity' => $validated['severity'] ?? null,
                    'sort' => $sort,
                    'direction' => $direction,
                ],
            ],
        ]);
    }

    public function store(Request $request, AdminNotificationService $adminNotificationService): JsonResponse
    {
        $validated = $request->validate([
            'booking_id' => ['nullable', 'string', 'max:36'],
            'target_account_id' => ['nullable', 'string', 'max:36'],
            'role' => ['sometimes', 'required', 'in:user,therapist'],
            'category' => ['required', 'string', 'max:100'],
            'severity' => ['nullable', 'string', 'in:low,medium,high,critical'],
            'detail' => ['nullable', 'string', 'max:2000'],
        ]);

        $booking = filled($validated['booking_id'] ?? null)
            ? Booking::query()->where('public_id', $validated['booking_id'])->firstOrFail()
            : null;
        $target = filled($validated['target_account_id'] ?? null)
            ? Account::query()->where('public_id', $validated['target_account_id'])->firstOrFail()
            : null;

        if ($booking) {
            $this->authorizeBookingParticipant($booking, $request->user());
            if (isset($validated['role'])) {
                app(RelationshipPolicy::class)->authorizeRole($request->user(), $validated['role']);
                abort_unless($booking->messageParticipantRoleForAccountId($request->user()->id) === $validated['role'], 404);
            }
            $this->assertReportTargetBelongsToBooking($booking, $target);
            $target ??= $booking->user_account_id === $request->user()->id ? $booking->therapistAccount : $booking->userAccount;
        }

        abort_if($target && $target->id === $request->user()->id, 422, '自分自身を通報することはできません。');

        $report = Report::create([
            'public_id' => 'rep_'.Str::ulid(),
            'booking_id' => $booking?->id,
            'reporter_account_id' => $request->user()->id,
            'reporter_role' => $booking?->messageParticipantRoleForAccountId($request->user()->id),
            'target_account_id' => $target?->id,
            'category' => $validated['category'],
            'severity' => $validated['severity'] ?? Report::SEVERITY_MEDIUM,
            'detail_encrypted' => filled($validated['detail'] ?? null)
                ? Crypt::encryptString($validated['detail'])
                : null,
            'status' => Report::STATUS_OPEN,
        ]);

        $report->actions()->create([
            'action_type' => 'report_created',
            'metadata_json' => [
                'category' => $report->category,
                'severity' => $report->severity,
            ],
            'created_at' => now(),
        ]);

        $report = $report->load(['booking', 'sourceBookingMessage.sender', 'reporter', 'target']);
        $report->setAttribute('include_detail', true);
        $adminNotificationService->notifyReportCreated($report);

        return (new ReportResource($report))
            ->response()
            ->setStatusCode(201);
    }

    public function show(Request $request, Report $report): ReportResource
    {
        $report = $this->history($request)->findOrFail($report->id);
        $report->setAttribute('include_detail', true);

        return new ReportResource($report);
    }

    private function authorizeBookingParticipant(Booking $booking, Account $actor): void
    {
        abort_unless(
            $booking->user_account_id === $actor->id || $booking->therapist_account_id === $actor->id,
            404
        );
    }

    private function assertReportTargetBelongsToBooking(Booking $booking, ?Account $target): void
    {
        if (! $target) {
            return;
        }

        abort_unless(
            $target->id === $booking->user_account_id || $target->id === $booking->therapist_account_id,
            422,
            '指定した相手はこの予約の参加者ではありません。'
        );
    }
}
