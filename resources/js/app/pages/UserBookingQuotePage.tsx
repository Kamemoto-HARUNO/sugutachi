import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { BookingFlowSteps } from '../components/booking/BookingFlowSteps';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import {
    formatCurrency,
    isFreeMenu,
    formatMenuHourlyRateLabel,
    formatMenuMinimumDurationLabel,
    formatTravelTimeEstimate,
    getPendingScheduledRequestActionLabel,
    getPendingScheduledRequestNotice,
    getMenuMinimumDurationMinutes,
    getServiceAddressLabel,
} from '../lib/discovery';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import {
    createStripeInstance,
    type StripeCardElement,
    type StripeElements,
    type StripeInstance,
} from '../lib/stripe';
import { formatJstDateTime } from '../lib/datetime';
import { trackBookingRequestComplete } from '../lib/analytics';
import type {
    ApiEnvelope,
    BookingDetailRecord,
    BookingQuoteRecord,
    PaymentIntentRecord,
    ServiceAddress,
    ServiceMeta,
    TherapistDetail,
    TherapistMenu,
} from '../lib/types';

function normalizeDuration(value: string | null): number {
    const parsed = Number(value);

    return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

function formatDateTime(value: string | null): string {
    return formatJstDateTime(value, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }) ?? '未設定';
}

function formatExpiresAt(value: string | null): string {
    return formatJstDateTime(value, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }) ?? '有効期限を確認中';
}

function formatPendingRequestDateTime(value: string | null): string | null {
    return formatJstDateTime(value, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function friendlyCardError(error: unknown): string {
    if (error instanceof ApiError) {
        if (error.message.includes('Stripe')) {
            return 'カード決済の設定が未完了のため、この環境ではカード確認を開始できません。';
        }

        return error.message;
    }

    if (error instanceof Error && error.message) {
        return error.message;
    }

    return 'カード情報の確認に失敗しました。';
}

export function UserBookingQuotePage() {
    const { account, token } = useAuth();
    const navigate = useNavigate();
    const { showError } = useToast();
    const [searchParams, setSearchParams] = useSearchParams();
    const [therapistDetail, setTherapistDetail] = useState<TherapistDetail | null>(null);
    const [serviceAddresses, setServiceAddresses] = useState<ServiceAddress[]>([]);
    const [serviceMeta, setServiceMeta] = useState<ServiceMeta | null>(null);
    const [quote, setQuote] = useState<BookingQuoteRecord | null>(null);
    const [booking, setBooking] = useState<BookingDetailRecord | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [cardError, setCardError] = useState<string | null>(null);
    const [cardSetupMessage, setCardSetupMessage] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isPreparingCard, setIsPreparingCard] = useState(false);
    const [isCardComplete, setIsCardComplete] = useState(false);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [cardMountNode, setCardMountNode] = useState<HTMLDivElement | null>(null);
    const [cardInitializationNonce, setCardInitializationNonce] = useState(0);
    const stripeRef = useRef<StripeInstance | null>(null);
    const elementsRef = useRef<StripeElements | null>(null);
    const cardElementRef = useRef<StripeCardElement | null>(null);

    const therapistId = searchParams.get('therapist_id');
    const therapistMenuId = searchParams.get('therapist_menu_id');
    const serviceAddressId = searchParams.get('service_address_id');
    const availabilitySlotId = searchParams.get('availability_slot_id');
    const requestedStartAt = searchParams.get('requested_start_at');
    const bookingId = searchParams.get('booking_id');
    const startType = searchParams.get('start_type');
    const durationMinutes = normalizeDuration(searchParams.get('menu_duration_minutes'));
    const isOnDemandRequest = startType === 'now';

    const selectedAddress = useMemo(
        () => serviceAddresses.find((address) => address.public_id === serviceAddressId) ?? null,
        [serviceAddresses, serviceAddressId],
    );

    const selectedMenu = useMemo<TherapistMenu | null>(() => {
        if (!therapistDetail) {
            return null;
        }

        return therapistDetail.menus.find((menu) => menu.public_id === therapistMenuId)
            ?? therapistDetail.menus.find((menu) => getMenuMinimumDurationMinutes(menu) <= durationMinutes)
            ?? therapistDetail.menus[0]
            ?? null;
    }, [durationMinutes, therapistDetail, therapistMenuId]);

    const isFreeFlow = booking?.is_free_booking ?? quote?.is_free ?? isFreeMenu(selectedMenu);
    const isLocalPaymentSimulation = serviceMeta?.payment?.local_simulation_enabled === true && !isFreeFlow;
    const requiresCardAuthorization = !isFreeFlow && !isLocalPaymentSimulation;

    usePageTitle(requiresCardAuthorization ? '見積もり確認とカード入力' : '見積もり確認');
    useToastOnMessage(error, 'error');

    const waitingPath = booking ? `/user/booking-request/waiting?booking_id=${encodeURIComponent(booking.public_id)}` : null;
    const availabilityPath = therapistId && !isOnDemandRequest
        ? `/user/therapists/${therapistId}/availability?${searchParams.toString()}`
        : therapistId
            ? `/therapists/${therapistId}?${searchParams.toString()}`
            : '/user/therapists';
    const detailPath = therapistId ? `/therapists/${therapistId}` : '/user/therapists';
    const stripePublishableKey = serviceMeta?.payment?.stripe_publishable_key ?? null;
    const hasAuthorizedRequest = booking != null
        && (booking.status === 'requested' || booking.current_payment_intent?.status === 'requires_capture');
    const pendingScheduledRequest = therapistDetail?.pending_scheduled_request ?? null;
    const pendingScheduledRequestLabel = formatPendingRequestDateTime(
        pendingScheduledRequest?.scheduled_start_at ?? pendingScheduledRequest?.requested_start_at ?? null,
    );
    const pendingScheduledRequestPath = pendingScheduledRequest ? `/user/bookings/${pendingScheduledRequest.public_id}` : '/user/bookings';
    const isUserVerificationReady = Boolean(
        account?.latest_identity_verification?.status === 'approved'
        && account.latest_identity_verification.is_age_verified,
    );

    useEffect(() => {
        let isMounted = true;

        async function bootstrap() {
            if (
                !token
                || !therapistId
                || !therapistMenuId
                || !serviceAddressId
                || (!isOnDemandRequest && (!availabilitySlotId || !requestedStartAt))
            ) {
                setIsLoading(false);
                return;
            }

            try {
                const detailRequest = apiRequest<ApiEnvelope<TherapistDetail>>(`/therapists/${therapistId}`, { token });
                const addressesRequest = apiRequest<ApiEnvelope<ServiceAddress[]>>('/me/service-addresses', { token });
                const metaRequest = apiRequest<ApiEnvelope<ServiceMeta>>('/service-meta');
                const [detailPayload, addressPayload, metaPayload] = await Promise.all([
                    detailRequest,
                    addressesRequest,
                    metaRequest,
                ]);

                if (!isMounted) {
                    return;
                }

                const nextDetail = unwrapData(detailPayload);
                setTherapistDetail(nextDetail);
                setServiceAddresses(unwrapData(addressPayload));
                setServiceMeta(unwrapData(metaPayload));

                if (bookingId) {
                    const bookingPayload = await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${bookingId}`, { token });

                    if (!isMounted) {
                        return;
                    }

                    const nextBooking = unwrapData(bookingPayload);
                    setBooking(nextBooking);
                    setQuote(nextBooking.current_quote ?? null);
                    return;
                }

                if (nextDetail.pending_scheduled_request || !isUserVerificationReady) {
                    setBooking(null);
                    setQuote(null);
                    return;
                }

                const quotePayload = await apiRequest<ApiEnvelope<BookingQuoteRecord>>('/booking-quotes', {
                    method: 'POST',
                    token,
                    body: {
                        therapist_profile_id: therapistId,
                        therapist_menu_id: therapistMenuId,
                        service_address_id: serviceAddressId,
                        duration_minutes: durationMinutes,
                        is_on_demand: isOnDemandRequest,
                        ...(isOnDemandRequest
                            ? {}
                            : {
                                availability_slot_id: availabilitySlotId,
                                requested_start_at: requestedStartAt,
                            }),
                    },
                });

                if (!isMounted) {
                    return;
                }

                setBooking(null);
                setQuote(unwrapData(quotePayload));
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError
                        ? requestError.message
                        : '見積もりの取得に失敗しました。';

                setError(message);
            } finally {
                if (isMounted) {
                    setIsLoading(false);
                }
            }
        }

        void bootstrap();

        return () => {
            isMounted = false;
        };
    }, [availabilitySlotId, bookingId, durationMinutes, isOnDemandRequest, isUserVerificationReady, requestedStartAt, serviceAddressId, therapistId, therapistMenuId, token]);

    useEffect(() => {
        if (!requiresCardAuthorization || !stripePublishableKey || !cardMountNode || isLoading) {
            return;
        }

        let isMounted = true;
        let mountedCardElement: StripeCardElement | null = null;
        const stallTimer = window.setTimeout(() => {
            if (!isMounted || mountedCardElement) {
                return;
            }

            setIsPreparingCard(false);
            setCardSetupMessage('カード入力欄を表示できません。もう一度準備するか、画面を再読み込みしてください。');
        }, 8000);

        setIsPreparingCard(true);
        setCardError(null);
        setCardSetupMessage(null);
        setIsCardComplete(false);
        cardMountNode.replaceChildren();

        void createStripeInstance(stripePublishableKey)
            .then((stripe) => {
                if (!isMounted || !cardMountNode) {
                    return;
                }

                const elements = stripe.elements();
                const cardElement = elements.create('card', {
                    hidePostalCode: true,
                    style: {
                        base: {
                            color: '#17202b',
                            fontFamily: 'inherit',
                            fontSize: '16px',
                            '::placeholder': {
                                color: '#94a3b8',
                            },
                        },
                        invalid: {
                            color: '#c2410c',
                        },
                    },
                });

                cardElement.on('change', (event) => {
                    if (!isMounted) {
                        return;
                    }

                    setIsCardComplete(event.complete && !event.empty);
                    setCardError(event.error?.message ?? null);
                });

                cardElement.mount(cardMountNode);
                stripeRef.current = stripe;
                elementsRef.current = elements;
                cardElementRef.current = cardElement;
                mountedCardElement = cardElement;
                window.clearTimeout(stallTimer);
                setIsPreparingCard(false);
            })
            .catch((stripeError) => {
                if (!isMounted) {
                    return;
                }

                window.clearTimeout(stallTimer);
                setCardError(stripeError instanceof Error ? stripeError.message : 'カード入力を準備できませんでした。');
                setCardSetupMessage('カード入力欄を表示できませんでした。もう一度準備するか、画面を再読み込みしてください。');
                setIsPreparingCard(false);
            });

        return () => {
            isMounted = false;
            window.clearTimeout(stallTimer);
            mountedCardElement?.destroy();
            if (cardElementRef.current === mountedCardElement) {
                cardElementRef.current = null;
            }
            elementsRef.current = null;
            stripeRef.current = null;
            setIsCardComplete(false);
        };
    }, [cardInitializationNonce, cardMountNode, isLoading, requiresCardAuthorization, stripePublishableKey]);

    if (!token) {
        return <Navigate to="/login" replace />;
    }

    if (
        !therapistId
        || !therapistMenuId
        || !serviceAddressId
        || (!isOnDemandRequest && (!availabilitySlotId || !requestedStartAt))
    ) {
        return <Navigate to="/user/therapists" replace />;
    }

    if (isLoading) {
        return <LoadingScreen title="見積もりを作成中" message="料金内訳と予約内容を準備しています。" />;
    }

    if (!bookingId && pendingScheduledRequest) {
        return (
            <div className="space-y-6">
                <section className="rounded-[32px] bg-[linear-gradient(117deg,#17202b_0%,#243447_52%,#2b4158_100%)] p-7 text-white shadow-[0_24px_60px_rgba(15,23,42,0.22)]">
                    <div className="space-y-3">
                        <p className="text-xs font-semibold tracking-wide text-[#d2b179]">STEP 1</p>
                        <h1 className="text-3xl font-semibold">現在の予約リクエストをご確認ください</h1>
                        <p className="max-w-3xl text-sm leading-7 text-slate-300">
                            {getPendingScheduledRequestNotice(pendingScheduledRequest)}
                        </p>
                        {pendingScheduledRequestLabel ? (
                            <p className="text-sm font-semibold text-white">
                                現在の予約候補: {pendingScheduledRequestLabel}
                            </p>
                        ) : null}
                    </div>
                </section>

                <div className="rounded-[28px] bg-white p-6 shadow-[0_18px_36px_rgba(23,32,43,0.12)]">
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <Link
                            to={pendingScheduledRequestPath}
                            className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243140]"
                        >
                            {getPendingScheduledRequestActionLabel(pendingScheduledRequest)}
                        </Link>
                        <Link
                            to={detailPath}
                            className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#ddcfb4] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-[#fff8ee]"
                        >
                            プロフィールへ戻る
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    if (!bookingId && !isUserVerificationReady) {
        return (
            <div className="space-y-6">
                <section className="rounded-[32px] bg-[linear-gradient(117deg,#17202b_0%,#243447_52%,#2b4158_100%)] p-7 text-white shadow-[0_24px_60px_rgba(15,23,42,0.22)]">
                    <div className="space-y-3">
                        <p className="text-xs font-semibold tracking-wide text-[#d2b179]">STEP 1</p>
                        <h1 className="text-3xl font-semibold">予約前に本人確認・年齢確認を完了してください</h1>
                        <p className="max-w-3xl text-sm leading-7 text-slate-300">
                            未成年の利用防止とトラブル時の対応のため、見積もり確認や予約リクエスト送信へ進む前に、利用者側の本人確認・年齢確認の承認が必要です。
                        </p>
                    </div>
                </section>

                <div className="rounded-[28px] bg-white p-6 shadow-[0_18px_36px_rgba(23,32,43,0.12)]">
                    <div className="flex flex-col gap-3 sm:flex-row">
                        <Link
                            to="/user/identity-verification"
                            className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243140]"
                        >
                            本人確認・年齢確認へ進む
                        </Link>
                        <Link
                            to={availabilityPath}
                            className="inline-flex min-h-11 items-center justify-center rounded-full border border-[#ddcfb4] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-[#fff8ee]"
                        >
                            {isOnDemandRequest ? 'プロフィールへ戻る' : '空き時間へ戻る'}
                        </Link>
                    </div>
                </div>
            </div>
        );
    }

    async function handleSubmitRequest() {
        if (!token || !quote) {
            return;
        }

        if (!isUserVerificationReady) {
            showError('予約リクエストを送るには、本人確認・年齢確認の承認を完了してください。');
            return;
        }

        if (requiresCardAuthorization) {
            if (!stripeRef.current || !cardElementRef.current) {
                showError('カード入力の準備がまだ完了していません。');
                return;
            }

            if (!isCardComplete) {
                setCardError('カード番号、有効期限、CVC を入力してください。');
                return;
            }
        }

        setIsSubmitting(true);
        setCardError(null);
        let activeBooking = booking;
        let authorizationConfirmed = false;

        try {
            if (!activeBooking) {
                const bookingPayload = await apiRequest<ApiEnvelope<BookingDetailRecord>>('/bookings', {
                    method: 'POST',
                    token,
                    body: { quote_id: quote.quote_id },
                });

                activeBooking = unwrapData(bookingPayload);
            }

            if (activeBooking.is_free_booking) {
                trackBookingRequestComplete({
                    booking_id: activeBooking.public_id,
                    therapist_id: therapistId,
                    menu_duration_minutes: durationMinutes,
                    start_type: startType,
                    is_free_booking: true,
                });
                setBooking(activeBooking);
                setSearchParams((current) => {
                    const next = new URLSearchParams(current);
                    next.set('booking_id', activeBooking?.public_id ?? '');

                    return next;
                }, { replace: true });
                navigate(`/user/booking-request/waiting?booking_id=${encodeURIComponent(activeBooking.public_id)}`);
                return;
            }

            const stripe = stripeRef.current;
            const cardElement = cardElementRef.current;

            const paymentIntentPayload = await apiRequest<ApiEnvelope<PaymentIntentRecord>>(
                `/bookings/${activeBooking.public_id}/payment-intents`,
                {
                    method: 'POST',
                    token,
                },
            );
            const nextPaymentIntent = unwrapData(paymentIntentPayload);

            if (!isLocalPaymentSimulation) {
                if (!stripe || !cardElement || !nextPaymentIntent.client_secret) {
                    throw new Error('カード確認を開始できませんでした。');
                }
                const confirmation = await stripe.confirmCardPayment(nextPaymentIntent.client_secret, {
                    payment_method: { card: cardElement },
                });
                if (confirmation.error?.message) {
                    throw new Error(confirmation.error.message);
                }
            }

            authorizationConfirmed = true;

            const syncPayload = await apiRequest<ApiEnvelope<{ booking: BookingDetailRecord; payment_intent: PaymentIntentRecord | null }>>(
                `/bookings/${activeBooking.public_id}/payment-sync`,
                {
                    method: 'POST',
                    token,
                },
            );
            const synced = unwrapData(syncPayload);
            trackBookingRequestComplete({
                booking_id: synced.booking.public_id,
                therapist_id: therapistId,
                menu_duration_minutes: durationMinutes,
                start_type: startType,
                is_free_booking: synced.booking.is_free_booking,
            });
            setBooking(synced.booking);
            setSearchParams((current) => {
                const next = new URLSearchParams(current);
                next.set('booking_id', synced.booking.public_id);

                return next;
            }, { replace: true });
            navigate(`/user/booking-request/waiting?booking_id=${encodeURIComponent(synced.booking.public_id)}`);
        } catch (submitRequestError) {
            const message = friendlyCardError(submitRequestError);

            if (activeBooking?.public_id && !authorizationConfirmed) {
                try {
                    await apiRequest<ApiEnvelope<BookingDetailRecord>>(
                        `/bookings/${activeBooking.public_id}/payment-abandon`,
                        {
                            method: 'POST',
                            token,
                        },
                    );
                    setBooking(null);
                    setSearchParams((current) => {
                        const next = new URLSearchParams(current);
                        next.delete('booking_id');

                        return next;
                    }, { replace: true });
                } catch {
                    // Keep the original card error as the user-facing message.
                }
            } else if (activeBooking?.public_id && authorizationConfirmed) {
                setBooking(activeBooking);
                setSearchParams((current) => {
                    const next = new URLSearchParams(current);
                    next.set('booking_id', activeBooking?.public_id ?? '');

                    return next;
                }, { replace: true });
                navigate(`/user/booking-request/waiting?booking_id=${encodeURIComponent(activeBooking.public_id)}`);
                return;
            }

            setCardError(message);
            showError(message);
        } finally {
            setIsSubmitting(false);
        }
    }

    return (
        <div className="space-y-6">
            <section className="rounded-[32px] bg-[linear-gradient(117deg,#17202b_0%,#243447_52%,#2b4158_100%)] p-7 text-white shadow-[0_24px_60px_rgba(15,23,42,0.22)]">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
                    <div className="space-y-3">
                        <p className="text-xs font-semibold tracking-wide text-[#d2b179]">STEP 1</p>
                        <div className="space-y-2">
                            <h1 className="text-3xl font-semibold">{requiresCardAuthorization ? '見積もり確認とカード入力' : '見積もり確認'}</h1>
                            <p className="max-w-3xl text-sm leading-7 text-slate-300">
                                {isLocalPaymentSimulation
                                    ? '内容を確認したあと、模擬決済で依頼を送れます。実際の請求は発生しません。'
                                    : requiresCardAuthorization
                                    ? '金額を確認したあと、この画面のままカード情報を入力して依頼を送れます。'
                                    : '内容を確認したあと、この画面のまま無料で依頼を送れます。'}
                                {isOnDemandRequest
                                    ? ' 条件を変えたいときはプロフィールへ戻って待ち合わせ場所を選び直してください。'
                                    : ' 内容を変えたいときは空き時間画面へ戻って選び直してください。'}
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-3">
                        <Link
                            to={availabilityPath}
                            className="inline-flex items-center rounded-full border border-white/15 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/8"
                        >
                            {isOnDemandRequest ? 'プロフィールへ戻る' : '空き時間へ戻る'}
                        </Link>
                    </div>
                </div>
            </section>

            <BookingFlowSteps current="quote" isPaymentRequired={requiresCardAuthorization} />

            <div className="grid gap-6 xl:grid-cols-[minmax(0,0.95fr)_minmax(360px,0.78fr)]">
                <section className="space-y-5">
                    <article className="rounded-[28px] bg-white p-6 shadow-[0_18px_36px_rgba(23,32,43,0.12)]">
                        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                            <div>
                                <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">予約内容</p>
                                <h2 className="mt-3 text-2xl font-semibold text-[#17202b]">
                                    {therapistDetail?.public_name ?? 'タチキャストを確認中'}
                                </h2>
                                <p className="mt-3 text-sm leading-7 text-[#68707a]">
                                    {selectedMenu ? `${selectedMenu.name} / ${durationMinutes}分` : '対応内容を確認中'}
                                </p>
                                <p className="mt-2 text-xs text-[#68707a]">
                                    {selectedMenu ? `${formatMenuMinimumDurationLabel(selectedMenu)} / ${formatMenuHourlyRateLabel(selectedMenu)}` : '料金条件を確認中'}
                                </p>
                            </div>
                            <div className="rounded-[22px] bg-[#f8f4ed] px-5 py-4">
                                <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">
                                    {isOnDemandRequest ? '依頼方法' : '予約開始'}
                                </p>
                                <p className="mt-2 text-lg font-semibold text-[#17202b]">
                                    {isOnDemandRequest ? '今すぐ依頼' : formatDateTime(requestedStartAt)}
                                </p>
                            </div>
                        </div>
                    </article>

                    <article className="rounded-[28px] bg-white p-6 shadow-[0_18px_36px_rgba(23,32,43,0.12)]">
                        <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">料金内訳</p>
                        {quote ? (
                            <div className="mt-5 space-y-4">
                                {quote.discount ? (
                                    <div className="campaign-offer-float campaign-offer-banner-light rounded-[22px] px-5 py-4" style={{ animationDelay: '0.5s' }}>
                                        <p className="text-xs font-semibold tracking-wide text-[#9a661c]">期間限定キャンペーン適用中</p>
                                        <p className="mt-2 text-sm font-semibold text-[#17202b]">{quote.discount.offer_text}</p>
                                        <p className="mt-2 text-xs leading-6 text-[#5d4724]">
                                            {quote.discount.trigger_label}として {quote.discount.benefit_summary} が反映されています。
                                        </p>
                                        {quote.discount.offer_expires_at ? (
                                            <p className="mt-2 text-xs leading-6 text-[#5d4724]">
                                                オファー有効期限: {formatDateTime(quote.discount.offer_expires_at)}
                                            </p>
                                        ) : null}
                                    </div>
                                ) : null}

                                {quote.is_free ? (
                                    <div className="rounded-[22px] border border-[#dbe7d6] bg-[#f3faf2] px-5 py-4 text-sm leading-7 text-[#35533f]">
                                        このメニューは完全無料です。料金、手数料、カード決済は発生しません。
                                    </div>
                                ) : null}

                                {[
                                    ['基本料金', quote.amounts.base_amount],
                                    ['移動費', quote.amounts.travel_fee_amount],
                                    ['深夜料金', quote.amounts.night_fee_amount],
                                    ['需要加算', quote.amounts.demand_fee_amount],
                                    ['プロフィール加算', quote.amounts.profile_adjustment_amount],
                                    ['マッチング手数料', quote.amounts.matching_fee_amount],
                                ].map(([label, amount]) => (
                                    <div key={label} className="flex items-center justify-between gap-4 text-sm text-[#48505a]">
                                        <span>{label}</span>
                                        <span className="font-semibold text-[#17202b]">{formatCurrency(Number(amount))}</span>
                                    </div>
                                ))}

                                {quote.amounts.discount_amount > 0 ? (
                                    <div className="flex items-center justify-between gap-4 text-sm text-[#7f4d14]">
                                        <span>キャンペーン割引</span>
                                        <span className="font-semibold">-{formatCurrency(quote.amounts.discount_amount)}</span>
                                    </div>
                                ) : null}

                                <div className="border-t border-[#efe5d7] pt-4">
                                    <div className="flex items-center justify-between gap-4">
                                        <span className="text-base font-semibold text-[#17202b]">お支払い予定額</span>
                                        <span className="text-2xl font-semibold text-[#17202b]">
                                            {formatCurrency(quote.amounts.total_amount)}
                                        </span>
                                    </div>
                                    <p className="mt-2 text-sm leading-7 text-[#68707a]">
                                        移動時間目安: {formatTravelTimeEstimate(
                                            quote.travel_mode ?? therapistDetail?.travel_mode,
                                            quote.walking_time_range,
                                        )}
                                    </p>
                                </div>
                            </div>
                        ) : (
                            <p className="mt-4 text-sm leading-7 text-[#68707a]">
                                見積もりを取得できませんでした。
                            </p>
                        )}
                    </article>

                    <article className="rounded-[28px] bg-white p-6 shadow-[0_18px_36px_rgba(23,32,43,0.12)]">
                        <div className="space-y-3">
                            <div>
                                <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">{isLocalPaymentSimulation ? 'ローカル確認用' : requiresCardAuthorization ? 'カード情報' : '無料メニュー'}</p>
                                <h2 className="mt-2 text-2xl font-semibold text-[#17202b]">
                                    {isLocalPaymentSimulation ? '模擬決済で依頼できます' : requiresCardAuthorization ? 'カード情報を入力' : 'カード決済なしで依頼できます'}
                                </h2>
                                <p className="mt-2 text-sm leading-7 text-[#68707a]">
                                    {isLocalPaymentSimulation
                                        ? 'ローカル環境専用です。カード入力や実際の請求なしで、依頼送信後の流れを確認できます。'
                                        : requiresCardAuthorization
                                        ? '依頼を送るときに、このカードへ与信を確保します。承諾前は仮押さえ扱いで、辞退や期限切れなら取消対象です。'
                                        : '無料メニューのため、カード情報の入力や与信確認はありません。そのまま予約リクエストを送信できます。'}
                                </p>
                            </div>
                        </div>

                        {isLocalPaymentSimulation ? (
                            <p className="mt-5 rounded-[22px] border border-[#d9c9ae] bg-[#fffaf2] px-5 py-5 text-sm leading-7 text-[#68707a]">
                                表示金額で決済が成功した状態を再現します。承諾・予約の連絡・キャンセル・完了を確認できます。
                            </p>
                        ) : !requiresCardAuthorization ? (
                            <div className="mt-5 rounded-[22px] border border-[#d9c9ae] bg-[#fffaf2] px-5 py-5 text-sm leading-7 text-[#68707a]">
                                この予約では決済処理を行いません。タチキャストに承諾されると、そのまま予約が進みます。
                            </div>
                        ) : !stripePublishableKey ? (
                            <div className="mt-5 rounded-[22px] border border-dashed border-[#d9c9ae] bg-[#fffaf2] px-5 py-5 text-sm leading-7 text-[#68707a]">
                                カード入力に必要な Stripe 公開鍵が未設定です。`STRIPE_PUBLISHABLE_KEY` を設定すると、この画面でカード確認を進められます。
                            </div>
                        ) : (
                            <div className="mt-5 space-y-4">
                                <div className="rounded-[22px] border border-[#e8dfd2] bg-[#fffdf8] px-4 py-4">
                                    <div className="relative min-h-[44px]">
                                        <div
                                            ref={setCardMountNode}
                                            className={isPreparingCard ? 'pointer-events-none opacity-0' : undefined}
                                        />
                                        {isPreparingCard ? (
                                            <div className="absolute inset-0 flex items-center">
                                                <p className="text-sm text-[#68707a]">カード入力欄を準備しています...</p>
                                            </div>
                                        ) : null}
                                    </div>
                                </div>

                                {cardSetupMessage ? (
                                    <div className="space-y-3">
                                        <p className="text-sm text-[#b45309]">{cardSetupMessage}</p>
                                        <div className="flex flex-wrap gap-3">
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setCardInitializationNonce((current) => current + 1);
                                                }}
                                                className="inline-flex items-center rounded-full border border-[#d9c9ae] px-4 py-2 text-sm font-semibold text-[#6f4b1f] transition hover:bg-[#fff7eb]"
                                            >
                                                もう一度準備する
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    window.location.reload();
                                                }}
                                                className="inline-flex items-center rounded-full border border-[#d9c9ae] px-4 py-2 text-sm font-semibold text-[#6f4b1f] transition hover:bg-[#fff7eb]"
                                            >
                                                画面を再読み込み
                                            </button>
                                        </div>
                                    </div>
                                ) : cardError ? (
                                    <p className="text-sm text-[#b45309]">{cardError}</p>
                                ) : (
                                    <p className="text-xs leading-6 text-[#7d6852]">
                                        カード番号、有効期限、CVC を入力してください。保存済みカードではなく、その場で毎回入力する前提です。仮押さえは予約時間に加えて最大60分の延長ぶんまで確保し、最終請求は実際の開始時刻と終了時刻から15分単位で切り捨てて確定します。
                                    </p>
                                )}
                            </div>
                        )}
                    </article>
                </section>

                <aside className="space-y-5">
                    <section className="rounded-[28px] bg-[#fffcf7] p-6 shadow-[0_18px_36px_rgba(23,32,43,0.1)]">
                        <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">確認内容</p>
                        <div className="mt-4 space-y-4 text-sm text-[#48505a]">
                            <div>
                                <p className="text-xs font-semibold text-[#7d6852]">待ち合わせ場所</p>
                                <p className="mt-1 font-semibold text-[#17202b]">
                                    {selectedAddress ? getServiceAddressLabel(selectedAddress) : '未選択'}
                                </p>
                                <p className="mt-1 text-xs leading-5 text-slate-600">
                                    予約が確定するまでは、相手には都道府県と市区町村だけが表示されます。確定すると、その時点の詳しい住所とピンの位置が共有されます。
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-semibold text-[#7d6852]">予約方法</p>
                                <p className="mt-1 font-semibold text-[#17202b]">
                                    {isOnDemandRequest ? '今すぐ依頼' : '予約リクエスト'}
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-semibold text-[#7d6852]">移動時間目安</p>
                                <p className="mt-1 font-semibold text-[#17202b]">
                                    {formatTravelTimeEstimate(
                                        quote?.travel_mode ?? therapistDetail?.travel_mode,
                                        quote?.walking_time_range,
                                    )}
                                </p>
                            </div>
                            <div>
                                <p className="text-xs font-semibold text-[#7d6852]">見積もり有効期限</p>
                                <p className="mt-1 font-semibold text-[#17202b]">
                                    {formatExpiresAt(quote?.expires_at ?? null)}
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 space-y-3">
                            {hasAuthorizedRequest && waitingPath ? (
                                <Link
                                    to={waitingPath}
                                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243140]"
                                >
                                    承諾待ちを確認する
                                </Link>
                            ) : (
                                <button
                                    type="button"
                                    onClick={() => void handleSubmitRequest()}
                                    disabled={requiresCardAuthorization
                                        ? (isSubmitting || isPreparingCard || !stripePublishableKey || !isCardComplete)
                                        : isSubmitting}
                                    className="inline-flex min-h-11 w-full items-center justify-center rounded-full bg-[linear-gradient(168deg,#d2b179_0%,#b5894d_100%)] px-5 py-3 text-sm font-bold text-[#1a2430] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {isSubmitting
                                        ? (isLocalPaymentSimulation ? '依頼を送信しています...' : requiresCardAuthorization ? 'カード確認と依頼送信を進めています...' : '無料の依頼を送信しています...')
                                        : (isLocalPaymentSimulation ? '模擬決済で依頼を送る' : requiresCardAuthorization ? 'カードを確認して依頼を送る' : '無料で依頼を送る')}
                                </button>
                            )}
                            <p className="text-xs leading-6 text-[#7d6852]">
                                {requiresCardAuthorization
                                    ? 'このボタンで予約作成、与信確保、依頼送信まで進みます。完了後は承諾待ちの画面へ切り替わります。'
                                    : 'このボタンで予約作成と依頼送信まで進みます。完了後は承諾待ちの画面へ切り替わります。'}
                            </p>
                        </div>
                    </section>
                </aside>
            </div>
        </div>
    );
}
