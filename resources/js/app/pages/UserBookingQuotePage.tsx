import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import {
    requestPanel,
    RequestRow,
    requestTime,
    note,
    warning,
    useDeadline,
} from '../components/booking/RequestSummary';
import { primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { LoadingScreen } from '../components/LoadingScreen';
import { userVerificationPath, verificationState } from '../lib/userVerification';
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
import { createStripeInstance, type StripeCardElement, type StripeElements, type StripeInstance } from '../lib/stripe';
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
    return (
        formatJstDateTime(value, {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) ?? '未設定'
    );
}

function formatExpiresAt(value: string | null): string {
    return (
        formatJstDateTime(value, {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) ?? '有効期限を確認中'
    );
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
    const [holdAmount, setHoldAmount] = useState<number | null>(null);
    const [revision, setRevision] = useState(0);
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

        return (
            therapistDetail.menus.find((menu) => menu.public_id === therapistMenuId) ??
            therapistDetail.menus.find((menu) => getMenuMinimumDurationMinutes(menu) <= durationMinutes) ??
            therapistDetail.menus[0] ??
            null
        );
    }, [durationMinutes, therapistDetail, therapistMenuId]);

    const isFreeFlow = booking?.is_free_booking ?? quote?.is_free ?? isFreeMenu(selectedMenu);
    const isLocalPaymentSimulation = serviceMeta?.payment?.local_simulation_enabled === true && !isFreeFlow;
    const requiresCardAuthorization = !isFreeFlow && !isLocalPaymentSimulation;

    const secondsLeft = useDeadline(bookingId ? null : quote?.expires_at);
    const expired = secondsLeft !== null && secondsLeft <= 0;
    usePageTitle(requiresCardAuthorization ? '見積もり確認とカード入力' : '見積もり確認');
    useToastOnMessage(error, 'error');

    const waitingPath = booking
        ? `/user/booking-request/waiting?booking_id=${encodeURIComponent(booking.public_id)}`
        : null;
    const availabilityPath =
        therapistId && !isOnDemandRequest
            ? `/user/therapists/${therapistId}/availability?${searchParams.toString()}`
            : therapistId
              ? `/therapists/${therapistId}?${searchParams.toString()}`
              : '/user/therapists';
    const detailPath = therapistId ? `/therapists/${therapistId}` : '/user/therapists';
    const stripePublishableKey = serviceMeta?.payment?.stripe_publishable_key ?? null;
    const hasAuthorizedRequest =
        booking != null &&
        (booking.status === 'requested' || booking.current_payment_intent?.status === 'requires_capture');
    const pendingScheduledRequest = therapistDetail?.pending_scheduled_request ?? null;
    const pendingScheduledRequestLabel = formatPendingRequestDateTime(
        pendingScheduledRequest?.scheduled_start_at ?? pendingScheduledRequest?.requested_start_at ?? null,
    );
    const pendingScheduledRequestPath = pendingScheduledRequest
        ? `/user/bookings/${pendingScheduledRequest.public_id}`
        : '/user/bookings';
    const { ready: isUserVerificationReady, action: verificationAction } = verificationState(account?.latest_identity_verification);

    useEffect(() => {
        let isMounted = true;

        async function bootstrap() {
            if (
                !token ||
                !therapistId ||
                !therapistMenuId ||
                !serviceAddressId ||
                (!isOnDemandRequest && (!availabilitySlotId || !requestedStartAt))
            ) {
                setIsLoading(false);
                return;
            }

            try {
                setIsLoading(true);
                setQuote(null);
                setBooking(null);
                setHoldAmount(null);
                setError(null);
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
                    const bookingPayload = await apiRequest<ApiEnvelope<BookingDetailRecord>>(
                        `/bookings/${bookingId}`,
                        { token },
                    );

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
                const amount = quotePayload.meta?.authorization_amount;
                setHoldAmount(typeof amount === 'number' ? amount : null);
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : '見積もりの取得に失敗しました。';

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
    }, [
        revision,
        availabilitySlotId,
        bookingId,
        durationMinutes,
        isOnDemandRequest,
        isUserVerificationReady,
        requestedStartAt,
        serviceAddressId,
        therapistId,
        therapistMenuId,
        token,
    ]);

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
                setCardSetupMessage(
                    'カード入力欄を表示できませんでした。もう一度準備するか、画面を再読み込みしてください。',
                );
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
        !therapistId ||
        !therapistMenuId ||
        !serviceAddressId ||
        (!isOnDemandRequest && (!availabilitySlotId || !requestedStartAt))
    ) {
        return <Navigate to="/user/therapists" replace />;
    }

    if (isLoading) {
        return <LoadingScreen title="見積もりを作成中" message="料金内訳と予約内容を準備しています。" />;
    }

    const backLabel = isOnDemandRequest ? 'プロフィールへ戻る' : '空き時間へ戻る';
    const retry = () => setRevision((current) => current + 1);
    if (!bookingId && pendingScheduledRequest)
        return (
            <BookingFlowLayout title="送信済みの依頼" back={detailPath} backLabel="プロフィールへ戻る">
                <section className={requestPanel}>
                    <h2 className="text-lg font-bold">予約リクエストを確認してください</h2>
                    <p>{getPendingScheduledRequestNotice(pendingScheduledRequest)}</p>
                    {pendingScheduledRequestLabel && (
                        <RequestRow label="希望日時">{pendingScheduledRequestLabel}</RequestRow>
                    )}
                    <Link to={pendingScheduledRequestPath} className={primaryButton + ' w-full'}>
                        {getPendingScheduledRequestActionLabel(pendingScheduledRequest)}
                    </Link>
                </section>
            </BookingFlowLayout>
        );
    if (!bookingId && !isUserVerificationReady)
        return (
            <BookingFlowLayout title="予約前の確認" back={availabilityPath} backLabel={backLabel}>
                <section className={requestPanel}>
                    <h2 className="text-lg font-bold">本人確認・年齢確認が必要です</h2>
                    <p>承認が完了すると、見積もりの確認と予約の依頼ができます。</p>
                    <Link to={userVerificationPath(therapistId)} className={primaryButton + ' w-full'}>
                        {verificationAction}
                    </Link>
                </section>
            </BookingFlowLayout>
        );
    if (waitingPath && (hasAuthorizedRequest || booking?.status !== 'payment_authorizing'))
        return <Navigate to={waitingPath} replace />;
    if (!quote)
        return (
            <BookingFlowLayout title="見積もりの確認" back={availabilityPath} backLabel={backLabel}>
                <section className={requestPanel}>
                    <p role="alert">{error ?? '見積もりが見つかりませんでした。'}</p>
                    <Link className={primaryButton + ' w-full'} to={availabilityPath}>
                        {backLabel}
                    </Link>
                    <button className={secondaryButton + ' w-full'} onClick={retry}>
                        再読み込み
                    </button>
                </section>
            </BookingFlowLayout>
        );
    async function handleSubmitRequest() {
        if (!token || !quote || isSubmitting || expired || hasAuthorizedRequest) {
            return;
        }

        if (!bookingId && quote.expires_at && Date.parse(quote.expires_at) <= Date.now()) {
            showError('有効期限が切れました。見積もりを更新してください。');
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
                navigate(`/user/booking-request/waiting?booking_id=${encodeURIComponent(activeBooking.public_id)}`, {
                    replace: true,
                });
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

            const syncPayload = await apiRequest<
                ApiEnvelope<{ booking: BookingDetailRecord; payment_intent: PaymentIntentRecord | null }>
            >(`/bookings/${activeBooking.public_id}/payment-sync`, {
                method: 'POST',
                token,
            });
            const synced = unwrapData(syncPayload);
            if (synced.booking.status === 'requested') {
                trackBookingRequestComplete({
                    booking_id: synced.booking.public_id,
                    therapist_id: therapistId,
                    menu_duration_minutes: durationMinutes,
                    start_type: startType,
                    is_free_booking: synced.booking.is_free_booking,
                });
            }
            navigate(`/user/booking-request/waiting?booking_id=${encodeURIComponent(synced.booking.public_id)}`, {
                replace: true,
            });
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
                    setSearchParams(
                        (current) => {
                            const next = new URLSearchParams(current);
                            next.delete('booking_id');

                            return next;
                        },
                        { replace: true },
                    );
                } catch {
                    // Keep the original card error as the user-facing message.
                }
            } else if (activeBooking?.public_id && authorizationConfirmed) {
                navigate(`/user/booking-request/waiting?booking_id=${encodeURIComponent(activeBooking.public_id)}`, {
                    replace: true,
                });
                return;
            }

            setCardError(message);
            showError(message);
        } finally {
            setIsSubmitting(false);
        }
    }

    const amounts = quote.amounts;
    const total = formatCurrency(amounts.total_amount);
    const needsCard =
        requiresCardAuthorization &&
        (!stripePublishableKey || isPreparingCard || !isCardComplete || !!cardSetupMessage);
    const start = quote.requested_start_at ?? requestedStartAt;
    const end =
        start && Number.isFinite(Date.parse(start))
            ? new Date(new Date(start).getTime() + durationMinutes * 60000).toISOString()
            : null;
    const photo = therapistDetail?.photos[0]?.url;
    const fees: [string, number][] = [
        ['基本料金', amounts.base_amount],
        ['移動費', amounts.travel_fee_amount],
        ['深夜料金', amounts.night_fee_amount],
        ['需要加算', amounts.demand_fee_amount],
        ['プロフィール調整', amounts.profile_adjustment_amount],
        ['マッチング手数料', amounts.matching_fee_amount],
        ['キャンペーン割引', -amounts.discount_amount],
    ];
    return (
        <BookingFlowLayout
            title="予約内容の確認"
            step={1}
            back={availabilityPath}
            backLabel={backLabel}
            extra={
                <Link className="py-3 text-[13px] font-semibold text-[#21664e]" to="/user/bookings">
                    予約一覧
                </Link>
            }
            actions={
                expired && !isSubmitting ? (
                    <>
                        <p className="text-center text-[13px] text-amber-900">
                            有効期限が切れました。更新後の金額をご確認ください。
                        </p>
                        <button className={primaryButton + ' w-full'} onClick={retry}>
                            見積もりを更新
                        </button>
                    </>
                ) : (
                    <>
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[12px] font-medium text-slate-600">
                                {isSubmitting
                                    ? 'このままお待ちください'
                                    : needsCard
                                      ? !stripePublishableKey || cardSetupMessage
                                          ? 'カードを確認できません'
                                          : 'カード情報を入力してください'
                                      : 'タチキャストの承諾で予約確定'}
                            </span>
                            <strong className="text-lg tabular-nums">{total}</strong>
                        </div>
                        <button
                            className={primaryButton + ' w-full'}
                            disabled={isSubmitting || needsCard}
                            onClick={handleSubmitRequest}
                        >
                            {isSubmitting
                                ? '送信中…'
                                : isFreeFlow
                                  ? '無料で依頼を送る'
                                  : isLocalPaymentSimulation
                                    ? '模擬決済で依頼を送る'
                                    : 'カードを確認して依頼を送る'}
                        </button>
                    </>
                )
            }
        >
            <section className={requestPanel}>
                <div className="flex items-center gap-3">
                    {photo && <img src={photo} alt="" className="size-12 shrink-0 rounded-full object-cover" />}
                    <div className="min-w-0 flex-1">
                        <h2 className="text-lg font-bold">{therapistDetail?.public_name}</h2>
                        <p className={note}>
                            {selectedMenu?.name} · {durationMinutes}分
                        </p>
                    </div>
                    {!bookingId && (
                        <Link className={secondaryButton + ' shrink-0'} to={availabilityPath}>
                            変更
                        </Link>
                    )}
                </div>
                <div className="space-y-2 border-t border-slate-100 pt-3">
                    <p className="flex items-center gap-2 text-[16px] font-bold tabular-nums">
                        <BookingIcon name="calendar" className="size-4 shrink-0 text-[#21664e]" />
                        {isOnDemandRequest ? '今すぐ依頼' : requestTime(start, end)}
                    </p>
                    <div className="flex items-start gap-2 font-semibold">
                        <BookingIcon name="pin" className="mt-0.5 size-4 shrink-0 text-[#21664e]" />
                        <div>
                            {selectedAddress ? getServiceAddressLabel(selectedAddress) : '待ち合わせ場所未設定'}
                            {selectedAddress?.label && (
                                <p className={note}>
                                    {[
                                        selectedAddress.prefecture,
                                        selectedAddress.city,
                                        selectedAddress.address_line,
                                        selectedAddress.building,
                                    ]
                                        .filter(Boolean)
                                        .join('')}
                                </p>
                            )}
                        </div>
                    </div>
                    <p className={note + ' pl-6'}>
                        移動の目安
                        <span className="ml-2">
                            {formatTravelTimeEstimate(
                                quote.travel_mode ?? therapistDetail?.travel_mode,
                                quote.walking_time_range,
                            )}
                        </span>
                    </p>
                </div>
                <p className="rounded-xl bg-[#eef7f2] px-3 py-2.5 text-[13px] leading-5 text-[#1b533f]">
                    <strong>予約確定までは都道府県と市区町村だけ</strong>
                    が相手に表示されます。確定すると、その時点の詳しい住所とピンの位置が共有されます。
                </p>
            </section>
            <section className={requestPanel}>
                <RequestRow label="お支払い予定額">
                    <strong className="text-2xl tabular-nums">{total}</strong>
                </RequestRow>
                {quote.discount && (
                    <div className={warning}>
                        <strong>{quote.discount.offer_text}</strong>
                        <p>
                            {quote.discount.trigger_label} · {quote.discount.benefit_summary}
                        </p>
                        {quote.discount.offer_expires_at && (
                            <p>特典期限　{formatDateTime(quote.discount.offer_expires_at)}</p>
                        )}
                    </div>
                )}
                {!isFreeFlow && (
                    <details className="border-y border-slate-100">
                        <summary className="cursor-pointer py-3 font-semibold text-[#21664e]">料金の内訳</summary>
                        <div className="space-y-2 pb-3">
                            {selectedMenu && (
                                <p className={note}>
                                    {formatMenuMinimumDurationLabel(selectedMenu)} ·{' '}
                                    {formatMenuHourlyRateLabel(selectedMenu)}
                                </p>
                            )}
                            {fees
                                .filter(([, amount], i) => i === 0 || amount !== 0)
                                .map(([label, amount]) => (
                                    <RequestRow key={label} label={label}>
                                        {formatCurrency(amount)}
                                    </RequestRow>
                                ))}
                        </div>
                    </details>
                )}
                {!bookingId && (
                    <p className={expired ? warning : note}>
                        見積もりの有効期限　{formatExpiresAt(quote.expires_at)}
                        {expired ? '（期限切れ）' : ''}
                    </p>
                )}
                {isFreeFlow ? (
                    <p className={note}>手数料はかかりません。カードの入力も不要です。</p>
                ) : isLocalPaymentSimulation ? (
                    <p className={warning}>テスト用の模擬決済です。実際の請求はありません。</p>
                ) : (
                    <>
                        <div className={warning}>
                            <p className="flex flex-wrap items-baseline justify-between gap-1 font-bold">
                                <span>送信時のカード仮押さえ</span>
                                {holdAmount !== null && <span className="text-base">{formatCurrency(holdAmount)}</span>}
                            </p>
                            <p className="mt-1">
                                延長60分ぶんを含めて利用枠を確保します。最終料金は実際の利用時間を15分単位で切り捨てて計算します（最低15分）。
                            </p>
                        </div>
                        {(!expired || isSubmitting) && (
                            <div className="space-y-2">
                                <h2 className="flex items-center gap-2 pt-1 text-base font-bold">
                                    <BookingIcon name="shield" className="size-5 text-[#21664e]" />
                                    カード情報
                                </h2>
                                {!stripePublishableKey ? (
                                    <p className={warning}>
                                        カード入力を開始できません。時間をおいて再度お試しください。
                                    </p>
                                ) : (
                                    <>
                                        <p className={note}>
                                            カード番号・有効期限・セキュリティコードを入力してください。
                                        </p>
                                        <div className="relative min-h-14 rounded-xl border border-slate-300 px-2.5 py-4 focus-within:border-emerald-700">
                                            <div
                                                ref={setCardMountNode}
                                                className={
                                                    isPreparingCard ? 'pointer-events-none opacity-0' : undefined
                                                }
                                            />
                                            {isPreparingCard && (
                                                <span className="absolute inset-0 grid place-items-center text-slate-500">
                                                    入力欄を準備中…
                                                </span>
                                            )}
                                        </div>
                                        {cardSetupMessage && (
                                            <>
                                                <p role="alert" className={warning}>
                                                    {cardSetupMessage}
                                                </p>
                                                <button
                                                    onClick={() => setCardInitializationNonce((n) => n + 1)}
                                                    className={secondaryButton}
                                                >
                                                    入力欄を再読み込み
                                                </button>
                                            </>
                                        )}
                                    </>
                                )}
                            </div>
                        )}
                    </>
                )}
                {cardError && !cardSetupMessage && (
                    <p role="alert" className={warning}>
                        {cardError}
                    </p>
                )}
            </section>
        </BookingFlowLayout>
    );
}
