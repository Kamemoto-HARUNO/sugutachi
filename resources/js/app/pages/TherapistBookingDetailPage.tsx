import { bookingTime } from '../lib/bookingTime';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BookingDetailView, BookingPanel } from '../components/booking/BookingDetailView';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import {
    buildDemandFeeContextItems,
    formatDemandFeeAdjustmentAmount,
    formatDemandFeeRuleCondition,
    formatDemandFeeRuleLabel,
    getDemandFeeAppliedRules,
} from '../lib/bookingPricing';
import {
    formatJstDateTime,
    formatJstDateTimeLocalValue,
    parseJstDateTimeLocalInput,
} from '../lib/datetime';
import { formatCurrency, getBookingPlaceLabel, getTherapistBookingAddress } from '../lib/discovery';
import type {
    ApiEnvelope,
    BookingCounterpartyUserProfile,
    BookingDetailRecord,
    BookingRefundRecord,
    ServiceAddress,
} from '../lib/types';

interface BookingAmountLine {
    label: string;
    amount: number;
    note?: string | null;
}

interface BookingCancellationPreview {
    cancel_fee_amount: number;
    refund_amount: number;
    policy_code: string;
    policy_label: string;
    payment_action: string;
}

const cancelReasonOptions = [
    { value: 'schedule_conflict', label: '予定の都合がつかない' },
    { value: 'location_issue', label: '場所の都合で対応できない' },
    { value: 'health_issue', label: '体調不良' },
    { value: 'safety_concern', label: '安全上の懸念' },
    { value: 'emergency', label: '急な事情' },
    { value: 'other', label: 'その他' },
];

const ageRangeLabels: Record<string, string> = {
    '18_24': '18-24歳',
    '20s': '20代',
    '30s': '30代',
    '40s': '40代',
    '50s': '50代',
    '60_plus': '60歳以上',
};

const bodyTypeLabels: Record<string, string> = {
    slim: '細身',
    average: '普通',
    muscular: '筋肉質',
    chubby: 'ぽっちゃり',
    large: '大柄',
    other: 'その他',
};

const weightRangeLabels: Record<string, string> = {
    '40_49': '40-49kg',
    '50_59': '50-59kg',
    '60_69': '60-69kg',
    '70_79': '70-79kg',
    '80_89': '80-89kg',
    '90_plus': '90kg以上',
};

const orientationLabels: Record<string, string> = {
    gay: 'ゲイ',
    bi: 'バイ',
    straight: 'ストレート',
    other: 'その他',
    no_answer: '回答しない',
};

const genderIdentityLabels: Record<string, string> = {
    cis_male: 'シス男性',
    trans_male: 'トランス男性',
    other: 'その他',
    no_answer: '回答しない',
};

function therapistRewardAmount(
    booking: Pick<BookingDetailRecord, 'therapist_net_amount' | 'platform_fee_amount'>,
): number {
    return Math.max(0, booking.therapist_net_amount + booking.platform_fee_amount);
}

function therapistRewardFormulaLabel(
    booking: Pick<BookingDetailRecord, 'actual_duration_minutes' | 'duration_minutes' | 'therapist_menu' | 'is_free_booking'>,
): string | null {
    if (booking.is_free_booking) {
        return '無料メニュー';
    }

    const hourlyRateAmount = booking.therapist_menu?.hourly_rate_amount;

    if (hourlyRateAmount == null) {
        return null;
    }

    const minutes = booking.actual_duration_minutes ?? booking.duration_minutes;
    const durationLabel = booking.actual_duration_minutes != null ? `実働${minutes}分` : `予約${minutes}分`;

    return `時間単価${formatCurrency(hourlyRateAmount)} × ${durationLabel}`;
}

function bookingChargeLines(booking: BookingDetailRecord): BookingAmountLine[] {
    const quoteAmounts = booking.current_quote?.amounts;
    const matchingFeeAmount = booking.settlement_matching_fee_amount ?? booking.matching_fee_amount ?? 0;
    const platformFeeAmount = booking.settlement_platform_fee_amount ?? booking.platform_fee_amount ?? 0;
    const travelFeeAmount = quoteAmounts?.travel_fee_amount ?? 0;
    const nightFeeAmount = quoteAmounts?.night_fee_amount ?? 0;
    const demandFeeAmount = quoteAmounts?.demand_fee_amount ?? 0;
    const profileAdjustmentAmount = quoteAmounts?.profile_adjustment_amount ?? 0;
    const totalAmount = booking.settlement_total_amount ?? booking.total_amount ?? 0;
    const baseAmount = Math.max(
        0,
        totalAmount
            - matchingFeeAmount
            - travelFeeAmount
            - nightFeeAmount
            - demandFeeAmount
            - profileAdjustmentAmount,
    );

    const lines: BookingAmountLine[] = [
        {
            label: 'タチキャスト謝礼',
            amount: baseAmount,
            note: therapistRewardFormulaLabel(booking),
        },
        { label: '移動費', amount: travelFeeAmount },
        { label: '深夜料金', amount: nightFeeAmount },
        { label: '需要加算', amount: demandFeeAmount },
    ];

    if (profileAdjustmentAmount !== 0) {
        lines.push({
            label: profileAdjustmentAmount > 0 ? 'プロフィール加算' : 'プロフィール調整',
            amount: profileAdjustmentAmount,
        });
    }

    lines.push({
        label: 'プラットフォーム料金',
        amount: -platformFeeAmount,
    });

    return lines;
}

function legacyAuthorizationNotice(
    booking: Pick<BookingDetailRecord, 'uncaptured_extension_amount'>,
): string | null {
    const uncapturedAmount = booking.uncaptured_extension_amount ?? 0;

    if (uncapturedAmount <= 0) {
        return null;
    }

    return `旧仕様の予約のため、延長ぶん ${formatCurrency(uncapturedAmount)} は今回の与信上限を超えるため請求していません。`;
}

function formatNegativeCurrency(amount: number): string {
    return `-${formatCurrency(amount)}`;
}

function parseCoordinate(value: number | string | null | undefined): number | null {
    if (value == null || value === '') {
        return null;
    }

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
}

function buildDetailedServiceAddress(address: ServiceAddress | null): string | null {
    if (!address) {
        return null;
    }

    const parts = [
        address.postal_code ? `〒${address.postal_code}` : null,
        address.prefecture,
        address.city,
        address.address_line,
        address.building,
    ].filter((part): part is string => Boolean(part));

    return parts.length > 0 ? parts.join(' ') : null;
}

function buildServiceAddressMapEmbedUrl(address: ServiceAddress | null): string | null {
    const latitude = parseCoordinate(address?.lat);
    const longitude = parseCoordinate(address?.lng);

    if (latitude === null || longitude === null) {
        return null;
    }

    const lngDelta = 0.008;
    const latDelta = 0.006;
    const params = new URLSearchParams({
        bbox: [
            longitude - lngDelta,
            latitude - latDelta,
            longitude + lngDelta,
            latitude + latDelta,
        ].join(','),
        layer: 'mapnik',
        marker: `${latitude},${longitude}`,
    });

    return `https://www.openstreetmap.org/export/embed.html?${params.toString()}`;
}

function buildServiceAddressGoogleMapUrl(address: ServiceAddress | null): string | null {
    const latitude = parseCoordinate(address?.lat);
    const longitude = parseCoordinate(address?.lng);

    if (latitude !== null && longitude !== null) {
        return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${latitude},${longitude}`)}`;
    }

    const detailedAddress = buildDetailedServiceAddress(address);

    if (!detailedAddress) {
        return null;
    }

    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(detailedAddress)}`;
}

function formatBufferSummary(booking: Pick<BookingDetailRecord, 'buffer_before_minutes' | 'buffer_after_minutes'>): string {
    const beforeMinutes = booking.buffer_before_minutes;
    const afterMinutes = booking.buffer_after_minutes;

    if (beforeMinutes === 0 && afterMinutes === 0) {
        return '予約前後の調整時間は設定されていません。';
    }

    if (beforeMinutes === afterMinutes) {
        return `予約の前後にそれぞれ ${beforeMinutes}分 の移動・準備時間を確保しています。`;
    }

    return `開始前 ${beforeMinutes}分 / 終了後 ${afterMinutes}分 の移動・準備時間を確保しています。`;
}

function refundStatusLabel(status: string): string {
    switch (status) {
        case 'requested':
            return '申請中';
        case 'approved':
            return '承認済み';
        case 'processed':
            return '返金完了';
        case 'rejected':
            return '却下';
        default:
            return status;
    }
}

function formatDateTime(value: string | null): string {
    return formatJstDateTime(value, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    }) ?? '未設定';
}

function formatProfileValue(
    value: string | null | undefined,
    labels: Record<string, string>,
): string | null {
    if (!value) {
        return null;
    }

    return labels[value] ?? value;
}

function formatSharedProfileList(
    value: string[] | Record<string, string> | null | undefined,
): string | null {
    if (!value) {
        return null;
    }

    if (Array.isArray(value)) {
        const normalized = value.map((entry) => entry.trim()).filter(Boolean);

        return normalized.length > 0 ? normalized.join(' / ') : null;
    }

    const entries = Object.entries(value)
        .map(([key, entryValue]) => `${key}: ${entryValue}`)
        .filter(Boolean);

    return entries.length > 0 ? entries.join(' / ') : null;
}

function buildUserProfileItems(profile: BookingCounterpartyUserProfile | null | undefined) {
    if (!profile) {
        return [];
    }

    return [
        { label: '年代', value: formatProfileValue(profile.age_range, ageRangeLabels) },
        { label: '体型', value: formatProfileValue(profile.body_type, bodyTypeLabels) },
        { label: '身長', value: profile.height_cm != null ? `${profile.height_cm}cm` : null },
        { label: '体重帯', value: formatProfileValue(profile.weight_range, weightRangeLabels) },
    ].filter((item): item is { label: string; value: string } => Boolean(item.value));
}

function buildSharedProfileItems(profile: BookingCounterpartyUserProfile | null | undefined) {
    if (!profile || !profile.disclose_sensitive_profile_to_therapist) {
        return [];
    }

    return [
        { label: '希望条件', value: formatSharedProfileList(profile.preferences) },
        { label: 'NG事項', value: formatSharedProfileList(profile.touch_ng) },
        { label: '健康メモ', value: profile.health_notes },
        { label: '指向', value: formatProfileValue(profile.sexual_orientation, orientationLabels) },
        { label: '性自認', value: formatProfileValue(profile.gender_identity, genderIdentityLabels) },
    ].filter((item): item is { label: string; value: string } => Boolean(item.value));
}

function renderRefundSummary(refund: BookingRefundRecord): string {
    const amount = refund.processed_amount || refund.approved_amount || refund.requested_amount || 0;
    return `${refundStatusLabel(refund.status)} ${formatCurrency(amount)}`;
}

function nextStageAction(booking: BookingDetailRecord) {
    switch (booking.status) {
        case 'accepted':
            return {
                path: 'moving',
                title: '出発の連絡',
                help: '待ち合わせ場所へ向かうときに押してください。次の画面で確定すると、利用者に出発を通知します。',
                label: '待ち合わせ場所へ出発する',
                success: '利用者に出発を通知しました。',
            };
        case 'moving':
            return {
                path: 'arrived',
                title: '利用者と合流したら',
                help: '利用者の予約詳細に表示された4桁の到着確認コードを入力してください。',
                label: 'コードを確認して到着を伝える',
                success: '到着を記録しました。',
            };
        case 'arrived':
            return {
                path: 'start',
                title: '対応を始めるときに',
                help: '実際に対応を始めるタイミングで押してください。現在の時刻を開始時刻として記録します。',
                label: '対応を開始する',
                success: '対応開始を記録しました。',
            };
        default:
            return null;
    }
}

function canManageCompletionWindow(status: string): boolean {
    return ['arrived', 'in_progress', 'therapist_completed'].includes(status);
}

function completionActionLabel(status: string): string {
    return status === 'therapist_completed' ? '対応時間を更新する' : '対応終了を記録';
}

function formatDateTimeLocalValue(value: string | null): string {
    return formatJstDateTimeLocalValue(value);
}

function parseDateTimeInputValue(value: string): Date | null {
    if (value.trim().length === 0) {
        return null;
    }

    return parseJstDateTimeLocalInput(value);
}

function floorDateToMinute(date: Date): Date {
    return new Date(Math.floor(date.getTime() / 60_000) * 60_000);
}

function openDateTimePicker(input: HTMLInputElement | null) {
    if (!input) {
        return;
    }

    input.focus();

    if (typeof input.showPicker === 'function') {
        try {
            input.showPicker();
            return;
        } catch {
            // Fall back to the native click behavior when showPicker is unavailable.
        }
    }

    input.click();
}

function validateCompletionWindowInputs(
    booking: BookingDetailRecord,
    startedAtInput: string,
    endedAtInput: string,
): string | null {
    const startedAt = parseDateTimeInputValue(startedAtInput);
    const endedAt = parseDateTimeInputValue(endedAtInput);

    if (!startedAt || !endedAt) {
        return '開始時刻と終了時刻を正しく入力してください。';
    }

    if (booking.arrived_at) {
        const arrivedAt = floorDateToMinute(new Date(booking.arrived_at));

        if (floorDateToMinute(startedAt) < arrivedAt) {
            return '開始時刻は到着時刻より前にできません。';
        }
    }

    const completionUpperBound = new Date(
        booking.status === 'therapist_completed'
            ? booking.service_completion_reported_at ?? booking.ended_at ?? new Date().toISOString()
            : new Date().toISOString(),
    );

    if (startedAt > completionUpperBound) {
        return '開始時刻は対応終了を記録した時刻より後にできません。';
    }

    if (endedAt > completionUpperBound) {
        return booking.status === 'therapist_completed'
            ? '終了時刻は、最初に対応終了を記録した時刻より後にできません。'
            : '終了時刻は現在時刻より後にできません。';
    }

    if (endedAt <= startedAt) {
        return '終了時刻は開始時刻より後にしてください。';
    }

    return null;
}

function canTherapistCancel(status: string): boolean {
    return ['accepted', 'moving', 'arrived'].includes(status);
}

function paymentActionLabel(action: string | null | undefined): string {
    switch (action) {
        case 'void_authorization':
            return 'カード与信を取消';
        case 'capture_full_amount':
            return '全額を決済';
        case 'capture_cancel_fee_and_refund_remaining':
            return 'キャンセル料を確定して差額返金';
        default:
            return '未設定';
    }
}

export function TherapistBookingDetailPage() {
    const { publicId } = useParams();
    const { token } = useAuth();
    const [booking, setBooking] = useState<BookingDetailRecord | null>(null);
    const [cancellationPreview, setCancellationPreview] = useState<BookingCancellationPreview | null>(null);
    const [cancelReasonCode, setCancelReasonCode] = useState('schedule_conflict');
    const [cancelReasonNote, setCancelReasonNote] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSubmittingStage, setIsSubmittingStage] = useState(false);
    const [isSubmittingCompletionWindow, setIsSubmittingCompletionWindow] = useState(false);
    const [arrivalConfirmationCode, setArrivalConfirmationCode] = useState('');
    const [completionStartedAtInput, setCompletionStartedAtInput] = useState('');
    const [completionEndedAtInput, setCompletionEndedAtInput] = useState('');
    const [isLoadingCancelPreview, setIsLoadingCancelPreview] = useState(false);
    const [isCanceling, setIsCanceling] = useState(false);
    const completionStartedAtRef = useRef<HTMLInputElement | null>(null);
    const completionEndedAtRef = useRef<HTMLInputElement | null>(null);

    usePageTitle(booking ? `${booking.counterparty?.display_name ?? '予約'}の詳細` : 'タチキャスト予約詳細');
    const stageFeedback = booking && ['moving', 'arrived', 'in_progress'].includes(booking.status);
    useToastOnMessage(stageFeedback ? null : successMessage, 'success');
    useToastOnMessage(error, 'error');

    const loadBooking = useCallback(async () => {
        if (!token || !publicId) {
            setIsLoading(false);
            return;
        }

        const payload = await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${publicId}?notification_role=therapist`, {
            token,
        });

        setBooking(unwrapData(payload));
    }, [publicId, token]);

    useEffect(() => {
        let isMounted = true;

        void loadBooking()
            .catch((requestError: unknown) => {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError
                        ? requestError.message
                        : '予約詳細の取得に失敗しました。';

                setError(message);
            })
            .finally(() => {
                if (isMounted) {
                    setIsLoading(false);
                }
            });

        return () => {
            isMounted = false;
        };
    }, [loadBooking]);

    useEffect(() => {
        let isMounted = true;

        async function loadCancelPreview() {
            if (!token || !booking || !canTherapistCancel(booking.status) || booking.pending_no_show_report) {
                setCancellationPreview(null);
                return;
            }

            setIsLoadingCancelPreview(true);

            try {
                const payload = await apiRequest<ApiEnvelope<BookingCancellationPreview>>(`/bookings/${booking.public_id}/cancel-preview`, {
                    method: 'POST',
                    token,
                });

                if (!isMounted) {
                    return;
                }

                setCancellationPreview(unwrapData(payload));
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError
                        ? requestError.message
                        : 'キャンセル条件の取得に失敗しました。';

                setError(message);
                setCancellationPreview(null);
            } finally {
                if (isMounted) {
                    setIsLoadingCancelPreview(false);
                }
            }
        }

        void loadCancelPreview();

        return () => {
            isMounted = false;
        };
    }, [booking, token]);

    const pendingTherapistNoShowReport = useMemo(
        () => (booking?.pending_no_show_report?.reported_by_role === 'therapist' ? booking.pending_no_show_report : null),
        [booking],
    );
    const departureDialog = useRef<HTMLDialogElement>(null);
    const nextAction = booking && !pendingTherapistNoShowReport ? nextStageAction(booking) : null;
    const canEditCompletionWindow = booking ? canManageCompletionWindow(booking.status) : false;
    const chargeLines = useMemo(() => (booking ? bookingChargeLines(booking) : []), [booking]);
    const currentQuote = booking?.current_quote ?? null;
    const demandFeeAmount = currentQuote?.amounts.demand_fee_amount ?? 0;
    const demandFeeContextItems = buildDemandFeeContextItems(currentQuote);
    const demandFeeRules = getDemandFeeAppliedRules(currentQuote);
    const completionWindowBounds = useMemo(() => {
        if (!booking || !canManageCompletionWindow(booking.status)) {
            return null;
        }

        const lowerBound = booking.arrived_at ? formatDateTimeLocalValue(booking.arrived_at) : '';
        const upperBound = formatDateTimeLocalValue(
            booking.status === 'therapist_completed'
                ? booking.service_completion_reported_at ?? booking.ended_at ?? new Date().toISOString()
                : new Date().toISOString(),
        );

        return {
            startedAtMin: lowerBound || undefined,
            startedAtMax: completionEndedAtInput.trim() || upperBound || undefined,
            endedAtMin: completionStartedAtInput.trim() || lowerBound || undefined,
            endedAtMax: upperBound || undefined,
        };
    }, [
        booking,
        completionEndedAtInput,
        completionStartedAtInput,
    ]);

    useEffect(() => {
        if (!booking || !canManageCompletionWindow(booking.status)) {
            return;
        }

        const upperBound = booking.service_completion_reported_at
            ?? booking.ended_at
            ?? new Date().toISOString();

        setCompletionStartedAtInput(formatDateTimeLocalValue(
            booking.started_at
            ?? booking.arrived_at
            ?? booking.scheduled_start_at
            ?? upperBound,
        ));
        setCompletionEndedAtInput(formatDateTimeLocalValue(
            booking.ended_at ?? upperBound,
        ));
    }, [
        booking?.public_id,
        booking?.status,
        booking?.started_at,
        booking?.ended_at,
        booking?.arrived_at,
        booking?.scheduled_start_at,
        booking?.service_completion_reported_at,
    ]);

    async function reloadAfterMutation(message: string) {
        await loadBooking();
        setSuccessMessage(message);
        setError(null);
    }

    async function handleStageAction() {
        if (!token || !booking || !nextAction || isSubmittingStage) {
            return;
        }

        setIsSubmittingStage(true);
        setError(null);
        setSuccessMessage(null);

        try {
            await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${booking.public_id}/${nextAction.path}`, {
                method: 'POST',
                token,
                body: nextAction.path === 'arrived'
                    ? { arrival_confirmation_code: arrivalConfirmationCode.trim() }
                    : undefined,
            });

            await reloadAfterMutation(nextAction.success);
            setArrivalConfirmationCode('');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '予約状態の更新に失敗しました。';

            setError(message);
        } finally {
            setIsSubmittingStage(false);
        }
    }

    async function handleCompletionWindowSubmit() {
        if (!token || !booking || !canManageCompletionWindow(booking.status) || isSubmittingCompletionWindow) {
            return;
        }

        if (completionStartedAtInput.trim().length === 0 || completionEndedAtInput.trim().length === 0) {
            setError('開始時刻と終了時刻を入力してください。');
            return;
        }

        const validationMessage = validateCompletionWindowInputs(
            booking,
            completionStartedAtInput,
            completionEndedAtInput,
        );

        if (validationMessage) {
            setError(validationMessage);
            return;
        }

        setIsSubmittingCompletionWindow(true);
        setError(null);
        setSuccessMessage(null);

        try {
            if (booking.status === 'therapist_completed') {
                await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${booking.public_id}/completion-window`, {
                    method: 'PATCH',
                    token,
                    body: {
                        started_at: completionStartedAtInput,
                        ended_at: completionEndedAtInput,
                    },
                });

                await reloadAfterMutation('対応時間を更新しました。利用者へ最新の金額を通知しています。');
            } else {
                await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${booking.public_id}/complete`, {
                    method: 'POST',
                    token,
                    body: {
                        started_at: completionStartedAtInput,
                        ended_at: completionEndedAtInput,
                    },
                });

                await reloadAfterMutation('対応終了を記録しました。利用者の確認待ちになります。');
            }
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '対応時間の更新に失敗しました。';

            setError(message);
        } finally {
            setIsSubmittingCompletionWindow(false);
        }
    }

    async function handleCancel() {
        if (!token || !booking || !canTherapistCancel(booking.status) || isCanceling) {
            return;
        }

        setIsCanceling(true);
        setError(null);
        setSuccessMessage(null);

        try {
            await apiRequest<{ data: { booking: BookingDetailRecord; cancellation: BookingCancellationPreview } }>(
                `/bookings/${booking.public_id}/cancel`,
                {
                    method: 'POST',
                    token,
                    body: {
                        reason_code: cancelReasonCode,
                        reason_note: cancelReasonNote,
                    },
                },
            );

            await reloadAfterMutation('タチキャスト都合キャンセルを処理しました。利用者へ理由通知も送信されています。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : 'キャンセル処理に失敗しました。';

            setError(message);
        } finally {
            setIsCanceling(false);
        }
    }

    if (isLoading) {
        return <LoadingScreen title="予約詳細を読み込み中" message="予約内容を確認しています。" />;
    }

    if (!booking) {
        return (
            <div className="mx-auto max-w-xl space-y-6 p-6">
                <section className="rounded-[28px] border border-[#f1d4b5] bg-[#fff4e8] px-6 py-5 text-sm text-[#9a4b35]">
                    {error ?? '予約詳細を表示できませんでした。'}
                </section>
                <Link
                    to="/therapist/bookings"
                    className="inline-flex items-center rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/6"
                >
                    予約一覧へ戻る
                </Link>
            </div>
        );
    }

    const counterpartyUserProfile = booking.counterparty?.user_profile ?? null;
    const basicUserProfileItems = buildUserProfileItems(counterpartyUserProfile);
    const sharedUserProfileItems = buildSharedProfileItems(counterpartyUserProfile);

    const meetingAddress = getTherapistBookingAddress(booking);
    const address = buildDetailedServiceAddress(meetingAddress);
    const { date, time } = bookingTime(booking);
    const mapEmbedUrl = buildServiceAddressMapEmbedUrl(meetingAddress);

    const isInactive = ['canceled', 'rejected', 'expired', 'payment_canceled', 'interrupted'].includes(booking.status);

    return (
        <BookingDetailView
            role="therapist"
            booking={booking}
            address={address}
            mapUrl={buildServiceAddressGoogleMapUrl(meetingAddress)}
            details={
                <>
                    <BookingPanel icon="money" title={isInactive ? '予約時の受取予定額' : '受取予定額'} value={<span className="text-lg tabular-nums">{formatCurrency(booking.therapist_net_amount)}</span>}>
                        <div className="grid gap-4">
                            <div className="rounded-xl bg-slate-50 p-3">
                                <p className="text-sm font-semibold text-[#17202b]">料金の内訳</p>
                                <div className="mt-3 space-y-3">
                                    <div className="space-y-2 text-sm text-[#48505a]">
                                        {chargeLines.map((line) => (
                                            <div key={line.label} className="flex items-center justify-between gap-4">
                                                <div>
                                                    <span>{line.label}</span>
                                                    {line.note ? (
                                                        <p className="mt-1 text-xs text-[#68707a]">（{line.note}）</p>
                                                    ) : null}
                                                </div>
                                                <span className={`font-semibold ${line.amount < 0 ? 'text-[#9a4b35]' : 'text-[#17202b]'}`}>
                                                    {line.amount < 0 ? formatNegativeCurrency(Math.abs(line.amount)) : formatCurrency(line.amount)}
                                                </span>
                                            </div>
                                        ))}
                                        {legacyAuthorizationNotice(booking) ? (
                                            <p className="text-xs text-[#9a4b35]">{legacyAuthorizationNotice(booking)}</p>
                                        ) : null}
                                    </div>
                                </div>

                                {currentQuote ? (
                                    <div className="mt-4 rounded-[18px] border border-[#ebe2d3] bg-white px-4 py-4">
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-semibold text-[#17202b]">需要加算の詳細</p>
                                                <p className="mt-1 text-sm leading-7 text-[#68707a]">
                                                    見積もり時点で、どの条件が需要加算に反映されたかを確認できます。
                                                </p>
                                            </div>
                                            <div className="text-right">
                                                <p className="text-xs font-semibold tracking-wide text-[#7d6852]">加算額</p>
                                                <p className="mt-1 text-lg font-semibold text-[#17202b]">{formatCurrency(demandFeeAmount)}</p>
                                            </div>
                                        </div>

                                        {demandFeeContextItems.length > 0 ? (
                                            <div className="mt-4 flex flex-wrap gap-3">
                                                {demandFeeContextItems.map((item) => (
                                                    <div key={item.label} className="rounded-2xl bg-[#f8f4ed] px-4 py-3">
                                                        <p className="text-[11px] font-semibold tracking-wide text-[#7d6852]">{item.label}</p>
                                                        <p className="mt-1 text-sm font-semibold text-[#17202b]">{item.value}</p>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}

                                        <div className="mt-4 space-y-3">
                                            {demandFeeRules.length > 0 ? demandFeeRules.map((rule, index) => (
                                                <div
                                                    key={`${rule.rule_type ?? 'demand-rule'}-${rule.priority ?? 'na'}-${index}`}
                                                    className="rounded-2xl bg-[#f8f4ed] px-4 py-4"
                                                >
                                                    <div className="flex flex-wrap items-start justify-between gap-3">
                                                        <div>
                                                            <p className="text-sm font-semibold text-[#17202b]">{formatDemandFeeRuleLabel(rule)}</p>
                                                            <p className="mt-1 text-sm text-[#68707a]">{formatDemandFeeRuleCondition(rule)}</p>
                                                        </div>
                                                        <p className={`text-sm font-semibold ${rule.applied_adjustment_amount < 0 ? 'text-[#9a4b35]' : 'text-[#8b5a16]'}`}>
                                                            {formatDemandFeeAdjustmentAmount(rule.applied_adjustment_amount)}
                                                        </p>
                                                    </div>
                                                </div>
                                            )) : (
                                                <p className="text-sm leading-7 text-[#68707a]">
                                                    {demandFeeAmount > 0
                                                        ? '加算額は反映されていますが、この見積もりには適用ルールの詳細が保存されていません。'
                                                        : '今回は需要加算はかかっていません。'}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                ) : null}
                            </div>

                            <div className="rounded-xl bg-slate-50 p-3">
                                <p className="text-sm font-semibold text-[#17202b]">返金</p>
                                <div className="mt-3 space-y-2 text-sm text-[#48505a]">
                                    <div className="flex items-center justify-between gap-4">
                                        <span>件数</span>
                                        <span className="font-semibold text-[#17202b]">{booking.refund_breakdown?.refund_count ?? 0}件</span>
                                    </div>
                                    <div className="flex items-center justify-between gap-4">
                                        <span>申請総額</span>
                                        <span className="font-semibold text-[#17202b]">
                                            {formatCurrency(booking.refund_breakdown?.requested_amount_total ?? 0)}
                                        </span>
                                    </div>
                                    <div className="flex items-center justify-between gap-4">
                                        <span>処理済み総額</span>
                                        <span className="font-semibold text-[#17202b]">
                                            {formatCurrency(booking.refund_breakdown?.processed_amount_total ?? 0)}
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        {booking.refunds.length > 0 ? (
                            <div className="mt-5 grid gap-3">
                                {booking.refunds.map((refund) => (
                                    <div key={refund.public_id} className="rounded-[20px] border border-[#ebe2d3] px-4 py-4">
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <div>
                                                <p className="text-sm font-semibold text-[#17202b]">{renderRefundSummary(refund)}</p>
                                                <p className="mt-1 text-sm text-[#68707a]">理由: {refund.reason_code ?? '未設定'}</p>
                                            </div>
                                            <p className="text-sm text-[#68707a]">{formatDateTime(refund.processed_at ?? refund.created_at)}</p>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : null}
                    </BookingPanel>
                    <BookingPanel icon="person" title="利用者プロフィール">
                        <div className="space-y-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${counterpartyUserProfile?.identity_verified ? 'bg-[#e4f3e8] text-[#2f7047]' : 'bg-[#f7e7e3] text-[#8c4738]'}`}>
                                    本人確認 {counterpartyUserProfile?.identity_verified ? '完了' : '未完了'}
                                </span>
                                <span className={`rounded-full px-3 py-1 text-xs font-semibold ${counterpartyUserProfile?.age_verified ? 'bg-[#e4f3e8] text-[#2f7047]' : 'bg-[#f7e7e3] text-[#8c4738]'}`}>
                                    年齢確認 {counterpartyUserProfile?.age_verified ? '完了' : '未完了'}
                                </span>
                            </div>

                            {basicUserProfileItems.length > 0 ? (
                                <div className="grid gap-3 grid-cols-2">
                                    {basicUserProfileItems.map((item) => (
                                        <div key={item.label}>
                                            <p className="text-xs font-semibold text-[#7d6852]">{item.label}</p>
                                            <p className="mt-1 font-semibold text-[#17202b]">{item.value}</p>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-sm leading-7 text-[#48505a]">
                                    利用者プロフィールの基本情報はまだ設定されていません。
                                </p>
                            )}

                            {counterpartyUserProfile?.disclose_sensitive_profile_to_therapist ? (
                                sharedUserProfileItems.length > 0 ? (
                                    <div className="space-y-3 border-t border-[#e7dccb] pt-3">
                                        <p className="text-xs font-semibold text-[#7d6852]">共有されている希望条件</p>
                                        <div className="space-y-2">
                                            {sharedUserProfileItems.map((item) => (
                                                <div key={item.label}>
                                                    <p className="text-xs font-semibold text-[#7d6852]">{item.label}</p>
                                                    <p className="mt-1 text-sm leading-7 text-[#48505a]">{item.value}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ) : null
                            ) : (
                                <p className="text-sm leading-7 text-[#48505a]">
                                    希望条件や健康メモなどの詳細プロフィールは、この利用者からは共有されていません。
                                </p>
                            )}
                        </div>
                    </BookingPanel>
                    {(mapEmbedUrl || booking.request_type === 'scheduled') && (
                        <BookingPanel icon="pin" title={mapEmbedUrl ? '地図・移動と準備' : '移動・準備時間'}>
                            {booking.request_type === 'scheduled' && <p>{formatBufferSummary(booking)}</p>}
                            {mapEmbedUrl && <iframe title="待ち合わせ場所の地図" src={mapEmbedUrl} className="h-48 w-full rounded-lg border-0" loading="lazy" referrerPolicy="no-referrer" />}
                        </BookingPanel>
                    )}
                </>
            }
            cancellation={canTherapistCancel(booking.status) && !pendingTherapistNoShowReport && (
                <div className="border-b border-slate-100">
                    <BookingPanel icon="cancel" title="予約のキャンセル">
                        <div className="space-y-4">
                            <p className="mt-2 text-sm leading-7 text-[#475569]">
                                利用者へ理由を通知し、状況に応じた返金処理を自動で進めます。キャンセル回数はプロフィール側の運用指標にも反映されます。
                            </p>
                            {isLoadingCancelPreview ? (
                                <div className="rounded-[20px] border border-[#e0cda8] bg-white px-4 py-4 text-sm text-[#475569]">
                                    キャンセル条件を確認中...
                                </div>
                            ) : cancellationPreview ? (
                                <div className="rounded-[20px] border border-[#e0cda8] bg-white px-4 py-4 text-sm text-[#48505a]">
                                    <div className="flex items-center justify-between gap-4">
                                        <span>ポリシー</span>
                                        <span className="font-semibold text-[#17202b]">{cancellationPreview.policy_label}</span>
                                    </div>
                                    <div className="mt-2 flex items-center justify-between gap-4">
                                        <span>利用者への返金額</span>
                                        <span className="font-semibold text-[#17202b]">{formatCurrency(cancellationPreview.refund_amount)}</span>
                                    </div>
                                    <div className="mt-2 flex items-center justify-between gap-4">
                                        <span>決済処理</span>
                                        <span className="font-semibold text-[#17202b]">{paymentActionLabel(cancellationPreview.payment_action)}</span>
                                    </div>
                                </div>
                            ) : null}

                            <label className="space-y-2">
                                <span className="text-sm font-semibold text-[#17202b]">理由カテゴリ</span>
                                <select
                                    value={cancelReasonCode}
                                    onChange={(event) => {
                                        setCancelReasonCode(event.target.value);
                                    }}
                                    className="w-full rounded-[16px] border border-[#d8c39b] bg-white px-4 py-3 text-sm text-[#17202b] outline-none transition focus:border-[#b38a44]"
                                >
                                    {cancelReasonOptions.map((option) => (
                                        <option key={option.value} value={option.value}>
                                            {option.label}
                                        </option>
                                    ))}
                                </select>
                            </label>

                            <label className="space-y-2">
                                <span className="text-sm font-semibold text-[#17202b]">利用者へ伝える理由</span>
                                <textarea
                                    value={cancelReasonNote}
                                    onChange={(event) => {
                                        setCancelReasonNote(event.target.value);
                                    }}
                                    rows={5}
                                    placeholder="例: 体調不良のため本日の対応が難しくなりました。ご迷惑をおかけして申し訳ありません。"
                                    className="w-full rounded-[18px] border border-[#d8c39b] bg-white px-4 py-3 text-sm leading-7 text-[#17202b] outline-none transition focus:border-[#b38a44]"
                                />
                            </label>

                            <button
                                type="button"
                                onClick={() => {
                                    void handleCancel();
                                }}
                                disabled={isCanceling || cancelReasonNote.trim().length === 0}
                                className="inline-flex w-full items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243447] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isCanceling ? 'キャンセル処理中...' : 'この予約をキャンセルする'}
                            </button>
                        </div>
                    </BookingPanel>
                </div>
            )}
        >
            {pendingTherapistNoShowReport ? (
                <div className="rounded-[20px] border border-[#ead8b8] bg-[#fff9ef] px-4 py-4 text-sm text-[#48505a]">
                    <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">未着申告の確認待ち</p>
                    <p className="mt-2 leading-7">
                        利用者へ未着申告を送信済みです。返答があるまで請求は確定しません。
                    </p>
                    {pendingTherapistNoShowReport.reason_note ? (
                        <p className="mt-2 text-sm leading-7 text-[#48505a]">
                            送信したメモ: {pendingTherapistNoShowReport.reason_note}
                        </p>
                    ) : null}
                </div>
            ) : null}
            {booking.status === 'requested' && (
                <Link to={`/therapist/requests/${booking.public_id}`} className="flex min-h-12 items-center justify-center rounded-xl bg-[#17202b] text-sm font-semibold text-white">
                    {booking.pending_adjustment_proposal ? '提案内容を確認する' : '依頼内容を確認する'}
                </Link>
            )}
            {stageFeedback && successMessage && (
                <p role="status" className="flex items-center gap-2 px-2 text-sm font-semibold text-[#21664e]">
                    <BookingIcon name="check" />{successMessage}
                </p>
            )}
            {nextAction && (
                <section className="rounded-2xl border border-[#cde2d7] bg-[#f1f8f4] p-5 sm:p-6">
                    <h2 className="text-base font-bold text-[#174b38]">{nextAction.title}</h2>
                    <p className="mt-1.5 text-sm leading-6 text-slate-700">{nextAction.help}</p>
                    {nextAction.path === 'arrived' ? (
                        <label className="mt-4 block space-y-2">
                            <span className="text-xs font-semibold tracking-wide text-[#7d6852]">到着確認コード</span>
                            <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                maxLength={4}
                                value={arrivalConfirmationCode}
                                onChange={(event) => setArrivalConfirmationCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
                                className="w-full rounded-[18px] border border-[#e4d7c2] bg-white px-4 py-3 text-lg font-semibold tracking-[0.3em] text-[#17202b] outline-none transition focus:border-[#c6a16a]"
                                placeholder="0000"
                            />
                        </label>
                    ) : null}
                    <button
                        type="button"
                        onClick={() => {
                            if (nextAction.path === 'moving') departureDialog.current?.showModal();
                            else void handleStageAction();
                        }}
                        disabled={isSubmittingStage || (nextAction.path === 'arrived' && arrivalConfirmationCode.length !== 4)}
                        className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#19543f] px-3 py-3 text-sm font-bold text-white hover:bg-[#113e2e] disabled:opacity-50"
                    >
                        {nextAction.path === 'moving' && <BookingIcon name="go" />}
                        {isSubmittingStage ? '更新中…' : nextAction.label}
                    </button>
                    {nextAction.path === 'moving' && (
                        <dialog ref={departureDialog} aria-labelledby="departure-title" className="m-auto w-[min(420px,calc(100vw-32px))] rounded-2xl bg-white p-5 text-[#17202b] shadow-xl backdrop:bg-slate-950/50 sm:p-6">
                            <h2 id="departure-title" className="text-lg font-bold">今から出発しますか？</h2>
                            <div className="my-4 space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
                                <p className="flex flex-wrap gap-x-3 font-semibold"><span>{date}</span><span>{time}</span></p>
                                <p>{booking.counterparty?.display_name ?? '利用者'}さん</p>
                                <p>{getBookingPlaceLabel(booking, 'therapist')}</p>
                                {address && <p>{address}</p>}
                            </div>
                            <p className="text-sm leading-6 text-slate-600">利用者に出発を通知し、予約を「移動中」に変更します。利用者の画面に4桁の到着確認コードが表示されます。</p>
                            <div className="mt-5 flex gap-3">
                                <button type="button" onClick={() => departureDialog.current?.close()} className="min-h-12 flex-1 rounded-xl border border-slate-300 text-sm font-bold">戻る</button>
                                <button type="button" disabled={isSubmittingStage} onClick={() => {
                                    departureDialog.current?.close();
                                    void handleStageAction();
                                }} className="min-h-12 flex-[2] rounded-xl bg-[#19543f] text-sm font-bold text-white">出発を通知する</button>
                            </div>
                        </dialog>
                    )}
                </section>
            )}
            {canEditCompletionWindow && (
                <div className="rounded-2xl border border-slate-200 bg-white">
                    <BookingPanel key={booking.status} icon="clock" title={booking.status === 'therapist_completed' ? '対応時間を修正する' : '対応終了を報告する'}>
                        <p className="mt-2 text-sm leading-7 text-[#68707a]">
                            開始時刻と終了時刻から15分単位で切り捨てて最終金額を計算します。延長は予約時間に対して最大60分までです。
                        </p>

                        <div className="mt-4 grid gap-3">
                            <label className="space-y-2">
                                <span className="text-xs font-semibold tracking-wide text-[#7d6852]">開始時刻</span>
                                <div className="relative">
                                    <input
                                        ref={completionStartedAtRef}
                                        type="datetime-local"
                                        value={completionStartedAtInput}
                                        min={completionWindowBounds?.startedAtMin}
                                        max={completionWindowBounds?.startedAtMax}
                                        onChange={(event) => setCompletionStartedAtInput(event.target.value)}
                                        className="w-full rounded-[16px] border border-[#e4d7c2] bg-white px-4 py-3 pr-12 text-sm text-[#17202b] outline-none transition focus:border-[#c6a16a]"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => openDateTimePicker(completionStartedAtRef.current)}
                                        className="absolute inset-y-0 right-3 inline-flex items-center justify-center text-[#7d6852] transition hover:text-[#17202b]"
                                        aria-label="開始時刻の日時ピッカーを開く"
                                    >
                                        <svg
                                            aria-hidden="true"
                                            viewBox="0 0 24 24"
                                            className="h-5 w-5"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="1.8"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        >
                                            <path d="M8 2v4" />
                                            <path d="M16 2v4" />
                                            <rect x="3" y="5" width="18" height="16" rx="3" />
                                            <path d="M3 10h18" />
                                        </svg>
                                    </button>
                                </div>
                            </label>
                            <label className="space-y-2">
                                <span className="text-xs font-semibold tracking-wide text-[#7d6852]">終了時刻</span>
                                <div className="relative">
                                    <input
                                        ref={completionEndedAtRef}
                                        type="datetime-local"
                                        value={completionEndedAtInput}
                                        min={completionWindowBounds?.endedAtMin}
                                        max={completionWindowBounds?.endedAtMax}
                                        onChange={(event) => setCompletionEndedAtInput(event.target.value)}
                                        className="w-full rounded-[16px] border border-[#e4d7c2] bg-white px-4 py-3 pr-12 text-sm text-[#17202b] outline-none transition focus:border-[#c6a16a]"
                                    />
                                    <button
                                        type="button"
                                        onClick={() => openDateTimePicker(completionEndedAtRef.current)}
                                        className="absolute inset-y-0 right-3 inline-flex items-center justify-center text-[#7d6852] transition hover:text-[#17202b]"
                                        aria-label="終了時刻の日時ピッカーを開く"
                                    >
                                        <svg
                                            aria-hidden="true"
                                            viewBox="0 0 24 24"
                                            className="h-5 w-5"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="1.8"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                        >
                                            <path d="M8 2v4" />
                                            <path d="M16 2v4" />
                                            <rect x="3" y="5" width="18" height="16" rx="3" />
                                            <path d="M3 10h18" />
                                        </svg>
                                    </button>
                                </div>
                            </label>
                        </div>

                        <p className="mt-3 text-xs leading-6 text-[#7d6852]">
                            入力欄右のカレンダーから日時を選べます。開始時刻は到着時刻より前にできません。終了時刻は、最初に対応終了を記録した時刻より後にはできません。
                        </p>

                        <button
                            type="button"
                            onClick={() => {
                                void handleCompletionWindowSubmit();
                            }}
                            disabled={
                                isSubmittingCompletionWindow
                                || completionStartedAtInput.trim().length === 0
                                || completionEndedAtInput.trim().length === 0
                            }
                            className="mt-4 inline-flex w-full items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243447] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isSubmittingCompletionWindow ? '更新中...' : completionActionLabel(booking.status)}
                        </button>
                    </BookingPanel>
                </div>
            )}
        </BookingDetailView>
    );
}
