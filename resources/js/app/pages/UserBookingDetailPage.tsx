import { BookingIcon } from '../components/booking/BookingIcon';
import { BookingDetailView, BookingPanel } from '../components/booking/BookingDetailView';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { formatJstDateTime } from '../lib/datetime';
import { formatCurrency } from '../lib/discovery';
import type {
    ApiEnvelope,
    BookingDetailRecord,
    BookingRefundRecord,
} from '../lib/types';

interface BookingAmountLine {
    label: string;
    amount: number;
    note?: string | null;
}

function therapistRewardAmount(booking: Pick<BookingDetailRecord, 'total_amount' | 'matching_fee_amount'>): number {
    return Math.max(0, booking.total_amount - booking.matching_fee_amount);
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

    lines.push({ label: 'マッチング手数料', amount: matchingFeeAmount });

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

function renderRefundSummary(refund: BookingRefundRecord): string {
    const amount = refund.processed_amount || refund.approved_amount || refund.requested_amount || 0;
    return `${refundStatusLabel(refund.status)} ${formatCurrency(amount)}`;
}

export function UserBookingDetailPage() {
    const { publicId } = useParams();
    const { token } = useAuth();
    const [booking, setBooking] = useState<BookingDetailRecord | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isConfirmingCompletion, setIsConfirmingCompletion] = useState(false);
    const [isResolvingAdjustment, setIsResolvingAdjustment] = useState(false);
    const [isResolvingNoShow, setIsResolvingNoShow] = useState(false);
    const [noShowDisputeNote, setNoShowDisputeNote] = useState('');

    usePageTitle(booking ? `${booking.therapist_profile?.public_name ?? '予約'}の詳細` : '予約詳細');
    useToastOnMessage(error, 'error');
    useToastOnMessage(successMessage, 'success');

    const loadBooking = useCallback(async () => {
        if (!token || !publicId) {
            setIsLoading(false);
            return;
        }

        const payload = await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${publicId}?notification_role=user`, {
            token,
        });

        setBooking(unwrapData(payload));
        setError(null);
    }, [publicId, token]);

    async function refreshBooking() {
        setIsRefreshing(true);
        setError(null);
        try {
            await loadBooking();
        } catch {
            setError('最新の予約情報を取得できませんでした。');
        } finally {
            setIsRefreshing(false);
        }
    }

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

    const pendingTherapistNoShowReport = useMemo(
        () => (booking?.pending_no_show_report?.reported_by_role === 'therapist' ? booking.pending_no_show_report : null),
        [booking],
    );
    const chargeLines = useMemo(() => (booking ? bookingChargeLines(booking) : []), [booking]);

    async function handleCompleteConfirmation() {
        if (!token || !booking || booking.status !== 'therapist_completed' || isConfirmingCompletion) {
            return;
        }

        setIsConfirmingCompletion(true);
        setError(null);
        setSuccessMessage(null);

        try {
            await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${booking.public_id}/user-complete-confirmation`, {
                method: 'POST',
                token,
            });
            await loadBooking();
            setSuccessMessage('対応終了を確認しました。予約は完了になりました。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '完了確認の更新に失敗しました。';

            setError(message);
        } finally {
            setIsConfirmingCompletion(false);
        }
    }

    async function handleAcceptAdjustment() {
        if (!token || !booking?.pending_adjustment_proposal || isResolvingAdjustment) {
            return;
        }

        setIsResolvingAdjustment(true);
        setError(null);
        setSuccessMessage(null);

        try {
            await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${booking.public_id}/adjustment-accept`, {
                method: 'POST',
                token,
            });
            await loadBooking();
            setSuccessMessage('時間変更の内容を確認しました。この条件で予約が確定しています。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '時間変更の確認に失敗しました。';

            setError(message);
        } finally {
            setIsResolvingAdjustment(false);
        }
    }

    async function handleRejectAdjustment() {
        if (!token || !booking?.pending_adjustment_proposal || isResolvingAdjustment) {
            return;
        }

        const confirmed = window.confirm('この時間変更案を見送ると、この予約リクエストは取り下げになります。よろしいですか？');

        if (!confirmed) {
            return;
        }

        setIsResolvingAdjustment(true);
        setError(null);
        setSuccessMessage(null);

        try {
            await apiRequest<ApiEnvelope<BookingDetailRecord>>(`/bookings/${booking.public_id}/adjustment-reject`, {
                method: 'POST',
                token,
            });
            await loadBooking();
            setSuccessMessage('時間変更案を見送りました。予約リクエストは取り下げになります。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '時間変更案の見送りに失敗しました。';

            setError(message);
        } finally {
            setIsResolvingAdjustment(false);
        }
    }

    async function handleConfirmPendingNoShow() {
        if (!token || !booking || !pendingTherapistNoShowReport || isResolvingNoShow) {
            return;
        }

        const confirmed = window.confirm('今回はタチキャストと会えなかったことを認めますか？ 確認すると予約は中断となり、利用者都合として処理されます。');

        if (!confirmed) {
            return;
        }

        setIsResolvingNoShow(true);
        setError(null);
        setSuccessMessage(null);

        try {
            const payload = await apiRequest<ApiEnvelope<{ booking: BookingDetailRecord }>>(
                `/bookings/${booking.public_id}/no-show-confirm`,
                {
                    method: 'POST',
                    token,
                },
            );

            setBooking(unwrapData(payload).booking);
            setSuccessMessage('未着確認を受け付けました。予約は中断となり、今回の処理を更新しています。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '未着確認の処理に失敗しました。';

            setError(message);
        } finally {
            setIsResolvingNoShow(false);
        }
    }

    async function handleDisputePendingNoShow() {
        if (!token || !booking || !pendingTherapistNoShowReport || isResolvingNoShow) {
            return;
        }

        if (noShowDisputeNote.trim().length === 0) {
            setError('異議を申し立てる理由を入力してください。');
            return;
        }

        setIsResolvingNoShow(true);
        setError(null);
        setSuccessMessage(null);

        try {
            const payload = await apiRequest<ApiEnvelope<{ booking: BookingDetailRecord }>>(
                `/bookings/${booking.public_id}/no-show-dispute`,
                {
                    method: 'POST',
                    token,
                    body: {
                        reason_note: noShowDisputeNote.trim(),
                    },
                },
            );

            setBooking(unwrapData(payload).booking);
            setNoShowDisputeNote('');
            setSuccessMessage('異議申し立てを受け付けました。予約は中断し、請求はまだ確定していません。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '異議申し立てに失敗しました。';

            setError(message);
        } finally {
            setIsResolvingNoShow(false);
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
                    to="/user/bookings"
                    className="inline-flex items-center rounded-full border border-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/6"
                >
                    予約一覧へ戻る
                </Link>
            </div>
        );
    }

    const isInactive = ['canceled', 'rejected', 'expired', 'payment_canceled', 'interrupted'].includes(booking.status);

    return (
        <BookingDetailView
            role="user"
            booking={booking}
            details={
                <>
                    <BookingPanel icon="money" title={isInactive ? '予約時の金額' : '支払い予定額'} value={<span className="text-lg tabular-nums">{formatCurrency(booking.total_amount)}</span>}>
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
                                                <span className="font-semibold text-[#17202b]">{formatCurrency(line.amount)}</span>
                                            </div>
                                        ))}
                                        {legacyAuthorizationNotice(booking) ? (
                                            <p className="text-xs text-[#9a4b35]">{legacyAuthorizationNotice(booking)}</p>
                                        ) : null}
                                    </div>
                                </div>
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
                </>
            }
            cancellation={['payment_authorizing', 'requested', 'accepted', 'moving', 'arrived'].includes(booking.status) && !pendingTherapistNoShowReport && (
                <Link to={`/user/bookings/${booking.public_id}/cancel`} className="flex min-h-14 items-center gap-3 border-b border-slate-100 px-4 text-sm font-semibold hover:bg-slate-50 sm:px-5">
                    <BookingIcon name="cancel" className="size-5 text-slate-500" />
                    キャンセル条件を確認
                    <BookingIcon name="arrow" className="ml-auto size-4 text-slate-400" />
                </Link>
            )}
        >
            {booking.status === 'accepted' && !pendingTherapistNoShowReport && (
                <section className="rounded-2xl border border-[#e9ddc7] bg-[#fffcf6] p-5 sm:p-6">
                    <h2 className="font-bold">タチキャストの出発をお待ちください</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-600">出発の連絡が届いたら、画面を更新してください。合流時に使う4桁の到着確認コードが表示されます。</p>
                    <button
                        type="button"
                        className="mt-3 min-h-11 rounded-xl border border-[#deceae] bg-white px-4 text-sm font-semibold hover:bg-amber-50 disabled:opacity-60"
                        onClick={() => void refreshBooking()}
                        disabled={isRefreshing}
                    >
                        {isRefreshing ? '確認中…' : '最新の状態に更新'}
                    </button>
                </section>
            )}
            {booking.status === 'requested' && booking.pending_adjustment_proposal ? (
                <article className="rounded-2xl border border-[#d7e5ff] bg-[#f6f9ff] p-5 sm:p-6">
                    <p className="text-xs font-semibold tracking-wide text-[#5472a0]">時間変更の提案</p>
                    <h2 className="mt-2 text-lg font-bold text-[#17202b]">この条件で進めるか確認してください</h2>
                    <p className="mt-2 text-sm leading-7 text-[#68707a]">
                        タチキャストから時間調整の提案が届いています。問題なければこの条件で予約を確定できます。
                    </p>
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                        <div className="rounded-[20px] bg-white px-4 py-4">
                            <p className="text-xs font-semibold tracking-wide text-[#7d6852]">あなたの希望時間</p>
                            <p className="mt-2 text-sm font-semibold text-[#17202b]">
                                {formatDateTime(booking.scheduled_start_at ?? booking.requested_start_at)} - {formatDateTime(booking.scheduled_end_at)}
                            </p>
                        </div>
                        <div className="rounded-[20px] bg-white px-4 py-4">
                            <p className="text-xs font-semibold tracking-wide text-[#7d6852]">タチキャストの提案時間</p>
                            <p className="mt-2 text-sm font-semibold text-[#17202b]">
                                {formatDateTime(booking.pending_adjustment_proposal.scheduled_start_at)} - {formatDateTime(booking.pending_adjustment_proposal.scheduled_end_at)}
                            </p>
                        </div>
                        <div className="rounded-[20px] bg-white px-4 py-4">
                            <p className="text-xs font-semibold tracking-wide text-[#7d6852]">もとの金額</p>
                            <p className="mt-2 text-sm font-semibold text-[#17202b]">
                                {formatCurrency(booking.total_amount)}
                            </p>
                        </div>
                        <div className="rounded-[20px] bg-white px-4 py-4">
                            <p className="text-xs font-semibold tracking-wide text-[#7d6852]">提案後の金額</p>
                            <p className="mt-2 text-sm font-semibold text-[#17202b]">
                                {formatCurrency(booking.pending_adjustment_proposal.total_amount)}
                            </p>
                        </div>
                    </div>
                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                        <button
                            type="button"
                            onClick={() => void handleAcceptAdjustment()}
                            disabled={isResolvingAdjustment}
                            className="inline-flex items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243140] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isResolvingAdjustment ? '確認中...' : 'この条件で進める'}
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleRejectAdjustment()}
                            disabled={isResolvingAdjustment}
                            className="inline-flex items-center justify-center rounded-full border border-[#d9c9ae] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-[#fff8ee] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            今回は見送る
                        </button>
                    </div>
                </article>
            ) : null}

            {pendingTherapistNoShowReport ? (
                <article className="rounded-2xl border border-[#f0d6a4] bg-[#fff7e8] p-5 sm:p-6">
                    <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">未着申告の確認</p>
                    <h2 className="mt-2 text-lg font-bold text-[#17202b]">タチキャストから未着申告が届いています</h2>
                    <p className="mt-2 text-sm leading-7 text-[#68707a]">
                        タチキャストから「現地で待機したが会えなかった」という申告が届いています。請求はまだ確定していません。内容を確認して、今回は会えなかったか、または現地にいたかを選んでください。
                    </p>
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                        <div className="rounded-[20px] bg-white px-4 py-4">
                            <p className="text-xs font-semibold tracking-wide text-[#7d6852]">申告された時刻</p>
                            <p className="mt-2 text-sm font-semibold text-[#17202b]">
                                {formatDateTime(pendingTherapistNoShowReport.reported_at)}
                            </p>
                        </div>
                        <div className="rounded-[20px] bg-white px-4 py-4">
                            <p className="text-xs font-semibold tracking-wide text-[#7d6852]">タチキャストのメモ</p>
                            <p className="mt-2 text-sm leading-7 text-[#17202b]">
                                {pendingTherapistNoShowReport.reason_note || 'メモはありません。'}
                            </p>
                        </div>
                    </div>
                    <label className="mt-5 block space-y-2">
                        <span className="text-sm font-semibold text-[#17202b]">異議がある場合のメモ</span>
                        <textarea
                            value={noShowDisputeNote}
                            onChange={(event) => setNoShowDisputeNote(event.target.value)}
                            rows={4}
                            placeholder="例: 現地に到着しており、メッセージも送っていました。"
                            className="w-full rounded-[18px] border border-[#d8c39b] bg-white px-4 py-3 text-sm leading-7 text-[#17202b] outline-none transition focus:border-[#b38a44]"
                        />
                    </label>
                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                        <button
                            type="button"
                            onClick={() => void handleConfirmPendingNoShow()}
                            disabled={isResolvingNoShow}
                            className="inline-flex items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#243140] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isResolvingNoShow ? '確認中...' : '今回は会えなかった'}
                        </button>
                        <button
                            type="button"
                            onClick={() => void handleDisputePendingNoShow()}
                            disabled={isResolvingNoShow}
                            className="inline-flex items-center justify-center rounded-full border border-[#d9c9ae] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-[#fff8ee] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isResolvingNoShow ? '送信中...' : '私は現地にいた・異議を申し立てる'}
                        </button>
                    </div>
                </article>
            ) : null}

            {booking.status === 'therapist_completed' ? (
                <article className="rounded-2xl border border-[#ead8b8] bg-[#fff9ef] p-5 sm:p-6">
                    <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">完了確認</p>
                    <h2 className="mt-2 text-lg font-bold text-[#17202b]">対応終了の確認</h2>
                    <p className="mt-2 text-sm leading-7 text-[#68707a]">
                        タチキャストが対応終了を報告しています。問題がなければ、レビュー送信または完了確認でこの予約を完了にできます。
                    </p>
                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                        <Link
                            to={`/user/bookings/${booking.public_id}/review`}
                            className="inline-flex items-center justify-center rounded-full bg-[linear-gradient(168deg,#d2b179_0%,#b5894d_100%)] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:brightness-105"
                        >
                            レビューを書いて完了する
                        </Link>
                        <button
                            type="button"
                            onClick={() => void handleCompleteConfirmation()}
                            disabled={isConfirmingCompletion}
                            className="inline-flex items-center justify-center rounded-full border border-[#d9c9ae] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-[#fff8ee] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isConfirmingCompletion ? '確認中...' : 'レビューせずに完了を確認する'}
                        </button>
                    </div>
                </article>
            ) : null}

            {booking.status === 'moving' && booking.arrival_confirmation_code && !pendingTherapistNoShowReport && (
                <section className="rounded-2xl border border-[#e9ddc7] bg-[#fffcf6] p-5 sm:p-6">
                    <h2 className="font-bold">到着確認コード</h2>
                    <p className="mt-2 text-sm leading-6 text-slate-600">タチキャストと合流したら、次の4桁を直接伝えてください。</p>
                    <p className="mt-4 text-3xl font-bold tracking-[0.3em] tabular-nums">{booking.arrival_confirmation_code}</p>
                </section>
            )}
        </BookingDetailView>
    );
}
