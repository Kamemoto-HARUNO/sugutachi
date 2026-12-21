import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { formatJstDateTime } from '../lib/datetime';
import { formatCurrency, getBookingPlaceLabel } from '../lib/discovery';
import type { ApiEnvelope, BookingDetailRecord, PaymentIntentRecord } from '../lib/types';

import {
    danger,
    ProposalComparison,
    requestPanel,
    RequestRow,
    requestTime,
    note,
    warning,
    useDeadline,
} from '../components/booking/RequestSummary';
import { primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { bookingStatusLabel } from '../lib/bookingStatus';

const pollingStatuses = new Set(['payment_authorizing', 'requested']);
function paymentStatusLabel(value: string | null | undefined, isFreeBooking = false): string {
    if (isFreeBooking) {
        return '決済不要';
    }

    switch (value) {
        case 'requires_capture':
            return '仮押さえ済み';
        case 'succeeded':
            return '決済完了';
        case 'canceled':
            return '仮押さえ取消済み';
        default:
            return '確認中';
    }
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

export function UserBookingWaitingPage() {
    const [params] = useSearchParams();
    const id = params.get('booking_id');
    return id ? <WaitingStatus key={id} bookingId={id} /> : <Navigate to="/user/bookings" replace />;
}

function WaitingStatus({ bookingId }: { bookingId: string }) {
    const { token } = useAuth();
    const [booking, setBooking] = useState<BookingDetailRecord | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState<'refresh' | 'accept' | 'reject' | null>(null);
    const inFlight = useRef(false);
    const remaining = useDeadline(booking?.request_expires_at);
    const expired = remaining !== null && remaining <= 0;
    usePageTitle('予約状況');
    useToastOnMessage(error, 'error');
    const sync = useCallback(async () => {
        const payload = await apiRequest<
            ApiEnvelope<{ booking: BookingDetailRecord; payment_intent: PaymentIntentRecord | null }>
        >('/bookings/' + bookingId + '/payment-sync', { method: 'POST', token });
        const current = unwrapData(payload).booking;
        setBooking(current);
        return current;
    }, [bookingId, token]);
    const refresh = useCallback(async () => {
        if (inFlight.current || !token) return;
        inFlight.current = true;
        setBusy('refresh');
        try {
            await sync();
            setError(null);
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '予約状況を取得できませんでした。再度お試しください。');
        } finally {
            inFlight.current = false;
            setBusy(null);
        }
    }, [sync, token]);
    useEffect(() => {
        void refresh();
    }, [refresh]);
    const polling = !!booking && pollingStatuses.has(booking.status);
    useEffect(() => {
        if (!polling) return;
        const timer = window.setInterval(refresh, 15000);
        return () => window.clearInterval(timer);
    }, [polling, refresh]);
    const proposal = booking?.status === 'requested' ? booking.pending_adjustment_proposal : null;
    async function respond(action: 'accept' | 'reject') {
        if (!token || !proposal || inFlight.current || expired) return;
        const accept = action === 'accept';
        if (
            !window.confirm(
                accept
                    ? requestTime(proposal.scheduled_start_at, proposal.scheduled_end_at) +
                          '、' +
                          formatCurrency(proposal.total_amount) +
                          'の変更案で予約を確定しますか？'
                    : '変更案を見送ると、この予約依頼も取り下げられます。取り下げますか？',
            )
        )
            return;
        inFlight.current = true;
        setBusy(action);
        setError(null);
        try {
            const latest = await sync();
            const next = latest.pending_adjustment_proposal;
            if (
                (latest.request_expires_at && Date.parse(latest.request_expires_at) <= Date.now()) ||
                latest.status !== 'requested' ||
                !next ||
                next.proposed_at !== proposal.proposed_at ||
                next.scheduled_start_at !== proposal.scheduled_start_at ||
                next.scheduled_end_at !== proposal.scheduled_end_at ||
                next.total_amount !== proposal.total_amount
            ) {
                setError('依頼の内容が変わりました。最新の内容を確認してください。');
                return;
            }
            const result = await apiRequest<ApiEnvelope<BookingDetailRecord>>(
                '/bookings/' + bookingId + '/adjustment-' + action,
                { method: 'POST', token },
            );
            setBooking(unwrapData(result));
            await sync();
        } catch (e) {
            setError(e instanceof ApiError ? e.message : '通信に失敗しました。更新して予約状況をご確認ください。');
        } finally {
            inFlight.current = false;
            setBusy(null);
        }
    }
    const timelineRows = useMemo(() => {
        if (!booking) {
            return [];
        }

        return [
            { label: '予約作成', value: formatDateTime(booking.created_at) },
            { label: '返答期限', value: formatDateTime(booking.request_expires_at) },
            { label: '承諾時刻', value: formatDateTime(booking.accepted_at) },
            { label: 'キャンセル時刻', value: formatDateTime(booking.canceled_at) },
        ].filter((row) => row.value !== '未設定');
    }, [booking]);
    if (!booking && !error) return <LoadingScreen title="予約状況を確認中" message="最新の情報を読み込んでいます。" />;
    if (!booking)
        return (
            <BookingFlowLayout title="予約状況" back="/user/bookings" backLabel="予約一覧">
                <section className={requestPanel}>
                    <p role="alert">{error}</p>
                    <button className={secondaryButton + ' w-full'} onClick={refresh} disabled={!!busy}>
                        再読み込み
                    </button>
                    <Link className={primaryButton + ' w-full'} to="/user/bookings">
                        予約一覧へ
                    </Link>
                </section>
            </BookingFlowLayout>
        );
    const detail = '/user/bookings/' + booking.public_id;
    const status = booking.status;
    const closed = ['expired', 'rejected', 'payment_canceled', 'canceled', 'interrupted'].includes(status);
    const waiting = status === 'requested';
    const paying = status === 'payment_authorizing';
    const retrySearch = ['expired', 'rejected', 'payment_canceled', 'canceled'].includes(status);
    const headings: Record<string, string> = {
        requested: proposal ? '時間変更の提案が届きました' : 'タチキャストの承諾待ちです',
        payment_authorizing: 'カードを確認しています',
        accepted: '予約が確定しました',
        expired: '返答期限が過ぎました',
        rejected: 'タチキャストが辞退しました',
        payment_canceled: '仮押さえが取り消されました',
        canceled: '予約はキャンセルされました',
    };
    const canReply = proposal && !expired;
    const links = (
        <div className="flex gap-2">
            {booking.message_thread?.can_view && (
                <Link to={detail + '/messages'} className={secondaryButton + ' flex-1'}>
                    <BookingIcon name="message" className="size-4" />
                    予約の連絡
                </Link>
            )}
            <Link to={detail} className={(retrySearch || canReply ? secondaryButton : primaryButton) + ' flex-1'}>
                予約詳細を見る
            </Link>
        </div>
    );
    return (
        <BookingFlowLayout
            title="予約状況"
            back="/user/bookings"
            backLabel="予約一覧へ"
            step={closed || paying ? undefined : waiting ? 2 : 3}
            extra={
                <button
                    className="flex min-h-11 items-center gap-1 font-semibold text-[#21664e]"
                    disabled={!!busy}
                    onClick={refresh}
                >
                    <BookingIcon name="refresh" className="size-4" />
                    {busy === 'refresh' ? '更新中' : '更新'}
                </button>
            }
            actions={
                canReply ? (
                    <>
                        <p className="text-center text-xs text-red-800">見送ると、この予約依頼も取り下げられます。</p>
                        <div className="flex gap-2">
                            <button className={danger} disabled={!!busy} onClick={() => respond('reject')}>
                                見送る
                            </button>
                            <button
                                className={primaryButton + ' flex-1'}
                                disabled={!!busy}
                                onClick={() => respond('accept')}
                            >
                                変更案で予約を確定
                            </button>
                        </div>
                    </>
                ) : (
                    <>
                        {links}
                        {retrySearch && (
                            <Link to="/user/therapists" className={primaryButton + ' w-full'}>
                                タチキャストを探す
                            </Link>
                        )}
                    </>
                )
            }
        >
            {error && (
                <p role="alert" className={warning}>
                    {error}
                </p>
            )}
            <section className={requestPanel}>
                <div aria-live="polite" className="flex items-center gap-2.5">
                    <span
                        className={
                            'grid size-9 shrink-0 place-items-center rounded-full ' +
                            (closed
                                ? 'bg-slate-100 text-slate-600'
                                : polling
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-emerald-100 text-emerald-800')
                        }
                    >
                        <BookingIcon name={closed ? 'cancel' : polling ? 'clock' : 'check'} className="size-5" />
                    </span>
                    <h2 className="text-lg leading-6 font-bold">
                        {waiting && expired
                            ? '返答期限が過ぎました'
                            : (headings[status] ?? bookingStatusLabel(booking, 'user'))}
                    </h2>
                </div>
                {waiting && booking.request_expires_at && (
                    <div className={warning}>
                        <strong>
                            {expired
                                ? '最新の状態を確認しています。'
                                : '返答期限　' + requestTime(booking.request_expires_at)}
                        </strong>
                    </div>
                )}
                {proposal ? (
                    <ProposalComparison booking={booking} />
                ) : (
                    <p className={note}>
                        {paying
                            ? 'カードの確認が終わると依頼が送信されます。再送せずにお待ちください。'
                            : waiting && expired
                              ? '予約一覧からも状況を確認できます。'
                              : waiting
                                ? '承諾されると予約が確定します。この画面を閉じても、予約一覧から状況を確認できます。'
                                : retrySearch
                                  ? '別の日時やタチキャストを選んで、改めて依頼できます。'
                                  : '予約詳細で当日の流れや最新の状況をご確認ください。'}
                    </p>
                )}
                {polling && <p className="text-xs text-slate-500">15秒ごとに自動更新します</p>}
            </section>
            {canReply && links}
            <section className={requestPanel}>
                <div>
                    <h2 className="text-lg font-bold">
                        {booking.therapist_profile?.public_name ?? booking.counterparty?.display_name ?? 'タチキャスト'}
                    </h2>
                    <p className={note}>
                        {booking.therapist_menu?.name} ·{' '}
                        {booking.request_type === 'on_demand' ? '今すぐ依頼' : '日時指定'}
                        {!proposal && ' · ' + booking.duration_minutes + '分'}
                    </p>
                </div>
                {!proposal && (
                    <p className="flex items-center gap-2 text-base font-bold">
                        <BookingIcon name="calendar" className="size-4 shrink-0 text-[#21664e]" />
                        {booking.request_type === 'on_demand' && !booking.scheduled_start_at
                            ? '今すぐ'
                            : requestTime(
                                  booking.scheduled_start_at ?? booking.requested_start_at,
                                  booking.scheduled_end_at,
                              )}
                    </p>
                )}
                <p className="flex gap-2">
                    <BookingIcon name="pin" className="mt-0.5 size-4 shrink-0 text-[#21664e]" />
                    {getBookingPlaceLabel(booking, 'user')}
                </p>
                <div className="space-y-2 border-t border-slate-100 pt-3">
                    {!proposal && (
                        <RequestRow
                            label={
                                closed
                                    ? '依頼時の金額'
                                    : booking.settlement_total_amount != null
                                      ? '精算額'
                                      : 'お支払い予定額'
                            }
                        >
                            {formatCurrency(
                                closed
                                    ? booking.total_amount
                                    : (booking.settlement_total_amount ?? booking.total_amount),
                            )}
                        </RequestRow>
                    )}
                    <RequestRow label="お支払い状況">
                        {paymentStatusLabel(booking.current_payment_intent?.status, booking.is_free_booking)}
                    </RequestRow>
                    {waiting && !booking.is_free_booking && (
                        <p className={note}>辞退または期限切れの場合、カードの仮押さえは取り消されます。</p>
                    )}
                </div>
                {!booking.message_thread?.can_view && <p className={note}>現在、予約の連絡は利用できません。</p>}
            </section>
            <details className={requestPanel}>
                <summary className="cursor-pointer font-semibold">予約の履歴</summary>
                {timelineRows.map((row) => (
                    <RequestRow key={row.label} label={row.label}>
                        {row.value}
                    </RequestRow>
                ))}
            </details>
        </BookingFlowLayout>
    );
}
