<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Http\Resources\BookingResource;
use App\Http\Resources\TherapistBookingRequestResource;
use App\Models\Account;
use App\Models\Booking;
use App\Models\BookingQuote;
use App\Models\Report;
use App\Models\ServiceAddress;
use App\Models\TherapistAvailabilitySlot;
use App\Models\TherapistMenu;
use App\Models\TherapistProfile;
use App\Services\Blogs\BlogMetrics;
use App\Services\Bookings\BookingRequestExpirationService;
use App\Services\Bookings\ScheduledBookingPolicy;
use App\Services\Campaigns\CampaignService;
use App\Services\DirectMessages\ConversationSearch;
use App\Services\DirectMessages\RelationshipPolicy;
use App\Services\Notifications\BookingNotificationService;
use App\Services\Notifications\NotificationInbox;
use App\Services\Scheduling\PublicAvailabilityWindowCalculator;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class BookingController extends Controller
{
    public function index(Request $request, BookingRequestExpirationService $bookingRequestExpirationService): AnonymousResourceCollection
    {
        $bookingRequestExpirationService->expireDueScheduledRequests();

        $account = $request->user();
        $validated = $request->validate([
            'role' => ['nullable', 'in:user,therapist,all'],
            'q' => ['nullable', 'string', 'max:100'],
            'status' => ['nullable', 'string', 'max:50'],
            'request_type' => ['nullable', 'in:on_demand,scheduled'],
            'scheduled_from' => ['nullable', 'date'],
            'scheduled_to' => ['nullable', 'date'],
            'sort' => ['nullable', 'in:scheduled_start_at,created_at,updated_at'],
            'direction' => ['nullable', 'in:asc,desc'],
        ]);
        $role = $validated['role'] ?? 'all';
        $sort = $validated['sort'] ?? 'scheduled_start_at';
        $direction = $validated['direction'] ?? 'desc';

        $bookings = Booking::query()
            ->with([
                'availabilitySlot',
                'currentQuote',
                'currentPaymentIntent',
                'canceledBy',
                'latestMessage',
                'userAccount',
                'therapistAccount',
                'therapistProfile',
                'therapistMenu',
                'serviceAddress',
            ])
            ->withCount([
                'messages as unread_message_count' => fn ($query) => $query
                    ->whereNull('read_at')
                    ->where('sender_account_id', '!=', $account->id),
                'refunds',
                'reports as open_report_count' => fn ($query) => $query
                    ->where('status', Report::STATUS_OPEN),
            ])
            ->withMax('messages as latest_message_sent_at', 'sent_at')
            ->withMax([
                'messages as latest_incoming_message_sent_at' => fn ($query) => $query
                    ->where('sender_account_id', '!=', $account->id),
            ], 'sent_at')
            ->when(
                $role === 'user',
                fn ($query) => $query->where('user_account_id', $account->id)
            )
            ->when(
                $role === 'therapist',
                fn ($query) => $query->where('therapist_account_id', $account->id)
            )
            ->when(
                $role === 'all',
                fn ($query) => $query->where(fn ($query) => $query
                    ->where('user_account_id', $account->id)
                    ->orWhere('therapist_account_id', $account->id))
            )
            ->when($validated['status'] ?? null, fn ($query, string $status) => $query->where('status', $status))
            ->when(
                $validated['request_type'] ?? null,
                fn ($query, string $requestType) => $query->where('is_on_demand', $requestType === 'on_demand')
            )
            ->when(
                $validated['scheduled_from'] ?? null,
                fn ($query, string $date) => $query->whereDate('scheduled_start_at', '>=', $date)
            )
            ->when(
                $validated['scheduled_to'] ?? null,
                fn ($query, string $date) => $query->whereDate('scheduled_start_at', '<=', $date)
            )
            ->orderByRaw($sort === 'scheduled_start_at'
                ? "case when scheduled_start_at is null then 1 else 0 end {$direction}"
                : "case when {$sort} is null then 1 else 0 end {$direction}")
            ->orderBy($sort, $direction)
            ->orderBy('id', $direction)
            ->get();

        $term = trim($validated['q'] ?? '');
        if ($term !== '') {
            $bookings = app(ConversationSearch::class)->bookings($bookings, $account->id, $term);
        }

        return BookingResource::collection($bookings);
    }

    public function therapistRequests(
        Request $request,
        BookingRequestExpirationService $bookingRequestExpirationService,
    ): AnonymousResourceCollection {
        $bookingRequestExpirationService->expireDueScheduledRequests();

        return TherapistBookingRequestResource::collection(
            Booking::query()
                ->with(['currentQuote', 'availabilitySlot', 'serviceAddress', 'therapistMenu'])
                ->where('therapist_account_id', $request->user()->id)
                ->where('status', Booking::STATUS_REQUESTED)
                ->orderByRaw('case when request_expires_at is null then 1 else 0 end')
                ->orderBy('request_expires_at')
                ->orderBy('requested_start_at')
                ->orderBy('id')
                ->get()
        );
    }

    public function store(
        Request $request,
        BlogMetrics $metrics,
        CampaignService $campaignService,
        PublicAvailabilityWindowCalculator $availabilityCalculator,
        ScheduledBookingPolicy $scheduledBookingPolicy,
        BookingNotificationService $bookingNotificationService,
    ): JsonResponse {
        $validated = $request->validate([
            'quote_id' => ['required', 'string', 'max:36'],
        ]);

        $quoteSnapshot = BookingQuote::query()
            ->where('public_id', $validated['quote_id'])
            ->firstOrFail();

        $serviceAddress = $request->user()
            ->serviceAddresses()
            ->where('public_id', data_get($quoteSnapshot->input_snapshot_json, 'service_address_id'))
            ->firstOrFail();

        $scheduledBookingPolicy->assertUserCanBook($request->user());

        $booking = DB::transaction(function () use (
            $campaignService,
            $availabilityCalculator,
            $request,
            $scheduledBookingPolicy,
            $serviceAddress,
            $validated,
            $quoteSnapshot
        ): Booking {
            $policy = app(RelationshipPolicy::class);
            $policy->lock($request->user()->id, $quoteSnapshot->therapistProfile->account_id);
            $policy->assertAllowed($request->user()->id, $quoteSnapshot->therapistProfile->account_id);
            $quote = BookingQuote::query()
                ->with(['therapistProfile.account', 'therapistProfile.bookingSetting', 'therapistMenu'])
                ->where('public_id', $validated['quote_id'])
                ->lockForUpdate()
                ->firstOrFail();

            $campaignService->assertQuoteCampaignStillApplicable($request->user(), $quote);

            abort_if($quote->booking_id !== null, 409, 'この見積もりは、すでに予約リクエストに使用されています。');
            abort_if($quote->expires_at && $quote->expires_at->isPast(), 409, 'この見積もりの有効期限が切れています。もう一度見積もりを取り直してください。');

            $input = $quote->input_snapshot_json;
            $requestedStartAt = filled($input['requested_start_at'] ?? null)
                ? CarbonImmutable::parse($input['requested_start_at'])
                : null;
            $durationMinutes = $quote->duration_minutes;
            $isOnDemand = $input['is_on_demand'] ?? true;
            $isFreeBooking = (bool) ($input['is_free_menu'] ?? false);
            $slot = null;
            $requestExpiresAt = null;

            if ($isOnDemand) {
                $this->ensureOnDemandQuoteStillBookable($request->user(), $quote);
                if ($isFreeBooking) {
                    $requestExpiresAt = now()->addMinutes(10);
                }
            } else {
                abort_if(! $requestedStartAt, 409, '日時指定の見積もりに開始時刻が設定されていません。');

                $slot = $this->ensureScheduledQuoteStillBookable(
                    viewer: $request->user(),
                    quote: $quote,
                    serviceAddress: $serviceAddress,
                    availabilityCalculator: $availabilityCalculator,
                );

                $scheduledBookingPolicy->assertCanCreateRequest(
                    user: $request->user(),
                    therapistProfileId: $quote->therapist_profile_id,
                    requestedStartAt: $requestedStartAt,
                );

                $requestExpiresAt = $scheduledBookingPolicy->requestExpiresAt(
                    bookingSetting: $quote->therapistProfile->bookingSetting,
                    requestedStartAt: $requestedStartAt,
                );
            }

            $booking = Booking::create([
                'public_id' => 'book_'.Str::ulid(),
                'user_account_id' => $request->user()->id,
                'therapist_account_id' => $quote->therapistProfile->account_id,
                'therapist_profile_id' => $quote->therapist_profile_id,
                'therapist_menu_id' => $quote->therapist_menu_id,
                'service_address_id' => $serviceAddress->id,
                'availability_slot_id' => $slot?->id,
                'status' => $isFreeBooking ? Booking::STATUS_REQUESTED : Booking::STATUS_PAYMENT_AUTHORIZING,
                'is_on_demand' => $isOnDemand,
                'requested_start_at' => $requestedStartAt,
                'scheduled_start_at' => $requestedStartAt,
                'scheduled_end_at' => $requestedStartAt?->addMinutes($durationMinutes),
                'duration_minutes' => $durationMinutes,
                'buffer_before_minutes' => 0,
                'buffer_after_minutes' => 0,
                'request_expires_at' => $requestExpiresAt,
                'total_amount' => $quote->total_amount,
                'therapist_net_amount' => $quote->therapist_net_amount,
                'platform_fee_amount' => $quote->platform_fee_amount,
                'matching_fee_amount' => $quote->matching_fee_amount,
                'user_snapshot_json' => [
                    'account_public_id' => $request->user()->public_id,
                ],
                'therapist_snapshot_json' => [
                    'account_public_id' => $quote->therapistProfile->account->public_id,
                    'therapist_profile_public_id' => $quote->therapistProfile->public_id,
                    'therapist_public_name' => $quote->therapistProfile->public_name,
                    'menu_public_id' => $quote->therapistMenu->public_id,
                    'menu_name' => $quote->therapistMenu->name,
                    'menu_is_free' => (bool) $quote->therapistMenu->is_free,
                    'menu_base_price_amount' => (int) $quote->therapistMenu->base_price_amount,
                    'menu_hourly_rate_amount' => (int) $quote->therapistMenu->hourly_rate_amount,
                    'menu_minimum_duration_minutes' => (int) $quote->therapistMenu->minimum_duration_minutes,
                    'menu_duration_step_minutes' => (int) $quote->therapistMenu->duration_step_minutes,
                ],
            ]);

            $quote->update(['booking_id' => $booking->id]);
            $booking->update(['current_quote_id' => $quote->id]);
            $booking->refresh()->load('currentQuote');
            $campaignService->reserveBookingCampaignApplication($booking);

            $booking->statusLogs()->create([
                'to_status' => $isFreeBooking ? Booking::STATUS_REQUESTED : Booking::STATUS_PAYMENT_AUTHORIZING,
                'actor_account_id' => $request->user()->id,
                'actor_role' => 'user',
                'reason_code' => $isFreeBooking ? 'free_booking_requested' : 'booking_created',
                'metadata_json' => [
                    'quote_id' => $quote->public_id,
                ],
            ]);

            return $booking->load([
                'currentQuote',
                'therapistProfile',
                'therapistMenu',
                'serviceAddress',
                'userAccount',
                'therapistAccount',
            ]);
        });

        $metrics->bookingCreated($request, $booking);
        if ($booking->status === Booking::STATUS_REQUESTED) {
            $bookingNotificationService->notifyRequested($booking->loadMissing(['userAccount', 'therapistAccount', 'therapistProfile']));
        }

        return (new BookingResource($booking))
            ->response()
            ->setStatusCode(201);
    }

    public function show(
        Request $request,
        Booking $booking,
        BookingRequestExpirationService $bookingRequestExpirationService,
    ): BookingResource {
        $bookingRequestExpirationService->expireDueScheduledRequests();
        $booking->refresh();

        $accountId = $request->user()->id;

        abort_unless(
            $booking->user_account_id === $accountId || $booking->therapist_account_id === $accountId,
            404
        );

        if (in_array($booking->status, [Booking::STATUS_THERAPIST_COMPLETED, Booking::STATUS_COMPLETED], true)) {
            // Only the viewer's submitted ratings and comment belong in the booking detail.
            $review = $booking->reviews()
                ->where('reviewer_account_id', $accountId)
                ->where('reviewer_role', $booking->messageParticipantRoleForAccountId($accountId))
                ->first([
                    'rating_overall', 'rating_manners', 'rating_skill', 'rating_cleanliness', 'rating_safety',
                    'public_comment', 'status', 'created_at',
                ]);
            $booking->setAttribute('my_review', $review?->toArray());
        }

        // Only the detail screen requests this snapshot. Fetching a booking never marks it read.
        $role = $request->query('notification_role');
        if (in_array($role, ['user', 'therapist'], true)
            && $request->user()->roleAssignments()->where('role', $role)->where('status', 'active')->whereNull('revoked_at')->exists()) {
            $booking->setAttribute(
                'unread_status_notification_ids',
                app(NotificationInbox::class)->unreadBookingStatusIds($booking, $accountId, $role),
            );
        }

        return new BookingResource($booking->load([
            'availabilitySlot',
            'currentQuote',
            'currentPaymentIntent',
            'canceledBy',
            'userAccount',
            'userAccount.userProfile',
            'userAccount.latestIdentityVerification',
            'therapistAccount',
            'therapistProfile',
            'therapistMenu',
            'serviceAddress',
            'refunds' => fn ($query) => $query->latest('id'),
            'consents' => fn ($query) => $query->with(['account', 'legalDocument'])->orderBy('id'),
            'healthChecks' => fn ($query) => $query->with('account')->latest('id'),
        ]));
    }

    private function ensureOnDemandQuoteStillBookable(Account $viewer, BookingQuote $quote): void
    {
        $isBookable = TherapistProfile::query()
            ->discoverableTo($viewer)
            ->whereKey($quote->therapist_profile_id)
            ->whereHas('menus', fn ($query) => $query
                ->whereKey($quote->therapist_menu_id)
                ->where('is_active', true))
            ->exists();

        abort_unless($isBookable, 404);
    }

    private function ensureScheduledQuoteStillBookable(
        Account $viewer,
        BookingQuote $quote,
        ServiceAddress $serviceAddress,
        PublicAvailabilityWindowCalculator $availabilityCalculator,
    ): TherapistAvailabilitySlot {
        $profile = TherapistProfile::query()
            ->scheduledDiscoverableTo($viewer)
            ->with('bookingSetting')
            ->whereKey($quote->therapist_profile_id)
            ->firstOrFail();

        $menu = TherapistMenu::query()
            ->whereKey($quote->therapist_menu_id)
            ->where('therapist_profile_id', $profile->id)
            ->where('is_active', true)
            ->firstOrFail();

        $requestedStartAt = CarbonImmutable::parse($quote->input_snapshot_json['requested_start_at']);
        $slot = TherapistAvailabilitySlot::query()
            ->where('public_id', $quote->input_snapshot_json['availability_slot_id'] ?? null)
            ->where('therapist_profile_id', $profile->id)
            ->where('status', TherapistAvailabilitySlot::STATUS_PUBLISHED)
            ->firstOrFail();

        $availability = $availabilityCalculator->calculate(
            profile: $profile,
            menu: $menu,
            serviceAddress: $serviceAddress,
            date: $requestedStartAt->startOfDay(),
            requestedDurationMinutes: $quote->duration_minutes,
        );

        $matchingWindow = collect($availability['windows'])
            ->first(fn (array $window): bool => $window['availability_slot_id'] === $slot->public_id
                && ($window['is_bookable'] ?? true)
                && CarbonImmutable::instance($window['start_at'])->lte($requestedStartAt)
                && CarbonImmutable::instance($window['end_at'])->gte($requestedStartAt->addMinutes($quote->duration_minutes)));

        abort_if(
            ! $matchingWindow,
            409,
            '選択した時間は、すでに予約できなくなっています。'
        );

        return $slot;
    }
}
