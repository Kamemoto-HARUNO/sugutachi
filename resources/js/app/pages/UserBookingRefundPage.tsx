import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
    actionButton,
    BookingActionPage,
    BookingNote,
    BookingSummary,
    card,
} from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { FormSelect } from '../components/FormSelect';
import { useAuth } from '../hooks/useAuth';
import { ApiError, apiRequest } from '../lib/api';
import { formatJstDateTime } from '../lib/datetime';
import { formatCurrency } from '../lib/discovery';
import { refundReason, refundReasons, refundState } from '../lib/refunds';
import type { ApiEnvelope, BookingDetailRecord, BookingRefundRecord, RefundRequestRecord } from '../lib/types';

function RefundEntry({ refund }: { refund: BookingRefundRecord }) {
    const { label, tone } = refundState(refund.status);
    const processed = refund.status === 'processed';
    const approved = refund.status === 'approved';
    const amount = processed ? refund.processed_amount : approved ? refund.approved_amount : refund.requested_amount;
    return (
        <li className="space-y-2 py-4 first:pt-0 last:pb-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={'rounded-full px-2.5 py-1 text-xs font-bold ' + tone}>{label}</span>
                <span className="text-xs text-slate-600">
                    <span className="mr-1">{processed && refund.processed_at ? '完了' : '受付'}</span>
                    {formatJstDateTime(refund.processed_at ?? refund.created_at)}
                </span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-semibold">{processed ? '返金額' : approved ? '承認額' : '申請額'}</span>
                <strong className="text-xl tabular-nums">{amount == null ? '確認中' : formatCurrency(amount)}</strong>
            </div>
            {(processed || approved) && refund.requested_amount != null && refund.requested_amount !== amount && (
                <p className="text-right text-xs text-slate-600">申請額　{formatCurrency(refund.requested_amount)}</p>
            )}
            <p className="text-[13px] text-slate-600">{refundReason(refund.reason_code)}</p>
            {(approved || refund.status === 'requested') && (
                <p className="rounded-xl bg-slate-50 p-3 text-[13px] leading-5">
                    {approved
                        ? '返金処理の完了をお待ちください。'
                        : refund.is_auto
                          ? '自動返金の手続き中です。'
                          : '運営が申請内容を確認しています。'}
                    {refund.is_auto ? '追加の申請は不要です。' : '結果はこの画面で確認できます。'}
                </p>
            )}
        </li>
    );
}

// Keep unsent input while a status retry temporarily unmounts the booking content.
function useRefundDraft() {
    const [reason, setReason] = useState('');
    const [partial, setPartial] = useState(false);
    const [input, setInput] = useState('');
    const [detail, setDetail] = useState('');
    return { reason, setReason, partial, setPartial, input, setInput, detail, setDetail };
}

type RefundDraft = ReturnType<typeof useRefundDraft>;

function RequestForm({
    draft,
    booking,
    remaining,
    onSent,
    retry,
}: {
    draft: RefundDraft;
    booking: BookingDetailRecord;
    remaining: number;
    onSent: (refund: RefundRequestRecord) => void;
    retry: () => void;
}) {
    const { token } = useAuth();
    const { reason, setReason, partial, setPartial, input, setInput, detail, setDetail } = draft;
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [checkStatus, setCheckStatus] = useState(false);
    const reduced = remaining < booking.total_amount;
    const amount = partial ? Number(input) : remaining;
    const valid = !partial || (/^[0-9]+$/.test(input) && amount >= 1 && amount <= remaining);
    async function submit(event: FormEvent) {
        event.preventDefault();
        if (!token || !reason || !valid || busy || checkStatus) return;
        setBusy(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<RefundRequestRecord>>(
                '/bookings/' + booking.public_id + '/refund-requests',
                {
                    token,
                    method: 'POST',
                    body: { reason_code: reason, requested_amount: amount, detail: detail.trim() || null },
                },
            );
            onSent(data);
        } catch (err) {
            setError(
                err instanceof ApiError && err.status < 500
                    ? err.message
                    : '送信結果を確認できませんでした。最新の申請状況をご確認ください。',
            );
            setCheckStatus(!(err instanceof ApiError) || err.status === 409 || err.status >= 500);
            setBusy(false);
        }
    }
    return (
        <form onSubmit={submit} className={card}>
            <fieldset disabled={busy} className="min-w-0 space-y-4">
                <h2 className="flex items-center gap-2 text-base font-bold">
                    <BookingIcon name="money" className="size-5 text-[#815721]" />
                    返金を申請する
                </h2>
                <FormSelect
                    label="申請理由"
                    value={reason}
                    onChange={setReason}
                    options={{ '': '理由を選択してください', ...refundReasons }}
                />
                <fieldset className="min-w-0">
                    <legend className="text-[13px] font-semibold">希望返金額</legend>
                    <div className="mt-1.5 grid grid-cols-2 gap-2">
                        {[false, true].map((part) => (
                            <label
                                key={String(part)}
                                className={
                                    'flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl border font-semibold ' +
                                    (partial === part
                                        ? 'border-[#815721] bg-[#fcf6eb] text-[#714716]'
                                        : 'border-slate-300')
                                }
                            >
                                <input
                                    type="radio"
                                    name="amount"
                                    checked={partial === part}
                                    onChange={() => setPartial(part)}
                                    className="size-4 accent-[#815721]"
                                />
                                {part ? '一部' : reduced ? '残額すべて' : '全額'}
                            </label>
                        ))}
                    </div>
                    {reduced && (
                        <p className="mt-2 text-xs leading-5 text-slate-600">
                            返金申請できる残額は{formatCurrency(remaining)}です。
                        </p>
                    )}
                    {partial && (
                        <div className="mt-2">
                            <label className="flex items-center gap-2">
                                <input
                                    type="text"
                                    aria-label="一部返金の希望額"
                                    inputMode="numeric"
                                    required
                                    value={input}
                                    onChange={(e) => setInput(e.target.value.normalize('NFKC'))}
                                    aria-describedby="amount-limit"
                                    aria-invalid={Boolean(input && !valid)}
                                    className="min-h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-right text-base tabular-nums"
                                />
                                円
                            </label>
                            <p
                                id="amount-limit"
                                className={'mt-1 text-xs ' + (input && !valid ? 'text-rose-800' : 'text-slate-600')}
                            >
                                1円から{remaining.toLocaleString('ja-JP')}円までの整数で入力してください。
                            </p>
                        </div>
                    )}
                </fieldset>
                <BookingNote
                    label="詳しい状況"
                    limit={2000}
                    value={detail}
                    onChange={setDetail}
                    hint="運営が申請内容を確認します。返金はまだ確定しません。"
                />
                <p className="flex flex-wrap items-baseline justify-between gap-2 border-t border-slate-100 pt-3 font-semibold">
                    申請額<strong className="text-xl tabular-nums">{valid ? formatCurrency(amount) : '未確定'}</strong>
                </p>
                {error && (
                    <p role="alert" className="text-rose-800">
                        {error}
                    </p>
                )}
                {checkStatus ? (
                    <button type="button" onClick={retry} className={actionButton + ' border border-slate-300'}>
                        申請状況を再読み込み
                    </button>
                ) : (
                    <button
                        type="submit"
                        disabled={!reason || !valid}
                        className={actionButton + ' bg-[#815721] text-white'}
                    >
                        {busy ? '送信中…' : '返金申請を送る'}
                    </button>
                )}
            </fieldset>
        </form>
    );
}

function Refunds({ booking, retry, draft }: { booking: BookingDetailRecord; retry: () => void; draft: RefundDraft }) {
    const [sent, setSent] = useState<RefundRequestRecord>();
    const rows = booking.refunds;
    const pending = rows.find((row) => row.status === 'requested' || row.status === 'approved');
    const current = pending ?? rows[0];
    const history = rows.filter((row) => row !== current);
    const refunded =
        booking.refund_breakdown?.processed_amount_total ?? rows.reduce((sum, row) => sum + row.processed_amount, 0);
    const payment = booking.current_payment_intent;
    const paid = payment?.status === 'succeeded' && !!payment.stripe_payment_intent_id;
    const remaining = paid ? Math.max(0, Math.min(booking.total_amount, payment.amount) - refunded) : 0;
    const free = booking.is_free_booking || booking.total_amount === 0;
    const blocked = booking.block_cancellation && booking.block_cancellation.status !== 'resolved';
    const available = ['therapist_completed', 'completed', 'canceled'].includes(booking.status);
    const justSent = sent && !rows.some((row) => row.public_id === sent.public_id);
    return (
        <>
            {justSent && (
                <div role="status" className={card}>
                    <h2 className="flex items-center gap-2 text-base font-bold text-emerald-800">
                        <BookingIcon name="check" />
                        返金申請を送信しました
                    </h2>
                    <p className="mt-3">
                        申請額　<b>{formatCurrency(sent.requested_amount)}</b>
                    </p>
                    <p className="mt-2 text-slate-600">運営が申請内容を確認しています。</p>
                    <button type="button" onClick={retry} className="mt-2 min-h-11 font-semibold underline">
                        最新の状況を確認する
                    </button>
                </div>
            )}
            {current && (
                <section className={card}>
                    <h2 className="mb-4 flex items-center gap-2 text-base font-bold">
                        <BookingIcon name="history" className="size-5 text-[#815721]" />
                        {justSent ? '前回の返金状況' : '返金状況'}
                    </h2>
                    <ul>
                        <RefundEntry refund={current} />
                    </ul>
                    {history.length > 0 && (
                        <details className="group mt-4 border-t border-slate-200">
                            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between font-semibold [&::-webkit-details-marker]:hidden">
                                過去の履歴（{history.length}件）
                                <BookingIcon name="arrow" className="size-4 rotate-90 group-open:-rotate-90" />
                            </summary>
                            <ul className="divide-y divide-slate-200">
                                {history.map((row) => (
                                    <RefundEntry key={row.public_id} refund={row} />
                                ))}
                            </ul>
                        </details>
                    )}
                </section>
            )}
            <BookingSummary role="user" booking={booking} />
            {free ? (
                <section className={card}>
                    <h2 className="font-bold">無料予約のため返金はありません</h2>
                    <p className="mt-2 leading-6 text-slate-600">
                        お困りの場合は、予約詳細からメッセージや通報をご利用ください。
                    </p>
                    <Link
                        className="mt-2 flex min-h-11 items-center justify-between font-semibold text-[#815721]"
                        to={'/user/bookings/' + booking.public_id + '/report'}
                    >
                        通報・ブロック
                        <BookingIcon name="arrow" />
                    </Link>
                </section>
            ) : blocked ? (
                <p className={card}>運営がこの予約の精算を確認しています。</p>
            ) : !paid ? (
                <p className={card}>
                    {payment?.status === 'canceled'
                        ? '決済は取り消されています。返金申請は不要です。'
                        : '確定した決済がないため、返金申請はできません。'}
                </p>
            ) : remaining === 0 ? (
                <p className={card}>全額が返金済みです。</p>
            ) : !available ? (
                <p className={card}>現在の予約状態では返金申請はできません。</p>
            ) : (
                !pending &&
                !justSent && (
                    <RequestForm
                        draft={draft}
                        booking={booking}
                        remaining={remaining}
                        retry={retry}
                        onSent={(refund) => {
                            draft.setDetail('');
                            draft.setInput('');
                            draft.setReason('');
                            draft.setPartial(false);
                            setSent(refund);
                            window.scrollTo(0, 0);
                        }}
                    />
                )
            )}
        </>
    );
}

function RefundPage() {
    const draft = useRefundDraft();
    return (
        <BookingActionPage role="user" title="返金申請">
            {(booking, retry) => <Refunds booking={booking} retry={retry} draft={draft} />}
        </BookingActionPage>
    );
}

export function UserBookingRefundPage() {
    const { publicId } = useParams();
    return <RefundPage key={publicId} />;
}
