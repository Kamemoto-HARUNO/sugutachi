import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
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
import { bookingTime } from '../lib/bookingTime';
import { formatCurrency } from '../lib/discovery';
import type { ApiEnvelope, BookingCancellationPreview, BookingDetailRecord } from '../lib/types';

const reasons: Record<string, string> = {
    schedule_conflict: '予定の都合がつかない',
    location_issue: '場所の都合を見直したい',
    health_issue: '体調不良',
    safety_concern: '安全上の不安がある',
    emergency: '急な事情',
    other: 'その他',
};

function policyText(preview: BookingCancellationPreview) {
    if (preview.cancel_fee_amount === 0)
        return preview.policy_code === 'before_acceptance_free'
            ? 'タチキャストの承諾前なので、無料で取り下げられます。'
            : null;
    switch (preview.policy_code) {
        case 'accepted_before_24_hours_matching_fee':
            return '開始まで24時間を超えているため、マッチング手数料のみかかります。';
        case 'within_24_hours_half':
            return '開始まで24時間以内のため、手数料を除いた金額の50%とマッチング手数料がかかります。';
        case 'within_3_hours_full':
            return '予約金額の全額がキャンセル料になります。';
        default:
            return preview.policy_label;
    }
}

function Amounts({ preview }: { preview: BookingCancellationPreview }) {
    const free = preview.cancel_fee_amount === 0;
    return (
        <dl className="grid grid-cols-2 divide-x divide-slate-200 text-center text-[13px] font-semibold">
            <div>
                <dt>キャンセル料</dt>
                <dd className={'mt-1 text-2xl font-bold tabular-nums ' + (free ? 'text-emerald-800' : 'text-rose-800')}>
                    {formatCurrency(preview.cancel_fee_amount)}
                </dd>
            </div>
            <div>
                <dt>{free ? 'お支払い' : '返金予定額'}</dt>
                <dd className="mt-1 text-2xl font-bold tabular-nums">
                    {free ? '請求なし' : formatCurrency(preview.refund_amount)}
                </dd>
            </div>
        </dl>
    );
}

type Result = { booking: BookingDetailRecord; cancellation: BookingCancellationPreview };

function Cancellation({ booking }: { booking: BookingDetailRecord }) {
    const { token } = useAuth();
    const path = '/bookings/' + booking.public_id;
    const [preview, setPreview] = useState<BookingCancellationPreview>();
    const [checking, setChecking] = useState(false);
    const [confirmation, setConfirmation] = useState<'same' | 'changed'>();
    const previewRequest = useRef<AbortController | null>(null);
    const [loadError, setLoadError] = useState('');
    const [reason, setReason] = useState('');
    const [memo, setMemo] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [result, setResult] = useState<Result>();
    const dialog = useRef<HTMLDialogElement>(null);
    const { date, time } = bookingTime(booking);
    const blocked = booking.block_cancellation && booking.block_cancellation.status !== 'resolved';
    const refreshPreview = useCallback(
        async (previous?: BookingCancellationPreview) => {
            if (!token) return;
            previewRequest.current?.abort();
            const controller = new AbortController();
            previewRequest.current = controller;
            const { signal } = controller;
            setConfirmation(undefined);
            setChecking(true);
            setLoadError('');
            if (!previous) setPreview(undefined);
            try {
                const { data } = await apiRequest<ApiEnvelope<BookingCancellationPreview>>(path + '/cancel-preview', {
                    token,
                    method: 'POST',
                    signal,
                });
                if (signal.aborted) return;
                setPreview(data);
                if (previous) {
                    const changed =
                        previous.cancel_fee_amount !== data.cancel_fee_amount ||
                        previous.refund_amount !== data.refund_amount;
                    setConfirmation(changed ? 'changed' : 'same');
                }
            } catch (err) {
                if (signal.aborted) return;
                setPreview(undefined);
                setLoadError(
                    err instanceof ApiError && err.status === 409
                        ? err.message
                        : 'キャンセル条件を確認できませんでした。',
                );
                if (previous) window.scrollTo(0, 0);
            } finally {
                if (!signal.aborted) setChecking(false);
            }
        },
        [token, path],
    );

    useEffect(() => {
        if (!result && !blocked) void refreshPreview();
        return () => previewRequest.current?.abort();
    }, [refreshPreview, booking.status, booking.total_amount, booking.scheduled_start_at, blocked, result]);

    useEffect(() => {
        if (confirmation) dialog.current?.showModal();
        else dialog.current?.close();
    }, [confirmation]);

    async function confirm() {
        if (!token || !preview || !confirmation || checking || busy || !reason || result) return;
        setBusy(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<Result>>(path + '/cancel', {
                token,
                method: 'POST',
                body: {
                    reason_code: reason,
                    reason_note: memo.trim() || null,
                    expected_cancel_fee_amount: preview.cancel_fee_amount,
                    expected_refund_amount: preview.refund_amount,
                },
            });
            setResult(data);
        } catch (err) {
            setError(
                err instanceof ApiError && err.status === 409
                    ? err.message
                    : '処理結果を確認できませんでした。予約詳細で現在の状態を確認してください。',
            );
            void refreshPreview();
        } finally {
            dialog.current?.close();
            setBusy(false);
            window.scrollTo(0, 0);
        }
    }

    if (result) {
        return (
            <section className={card}>
                <h2 role="status" className="mb-4 flex items-center gap-2 text-base font-bold text-emerald-800">
                    <BookingIcon name="check" />
                    予約をキャンセルしました
                </h2>
                <Amounts preview={result.cancellation} />
                {reason === 'safety_concern' && (
                    <Link
                        to={'/user' + path + '/report'}
                        className="mt-4 flex min-h-11 items-center justify-between border-t border-slate-100 pt-2 font-bold text-rose-800"
                    >
                        通報・ブロック
                        <BookingIcon name="arrow" />
                    </Link>
                )}
                {result.cancellation.payment_action === 'capture_cancel_fee_and_refund_remaining' && (
                    <Link
                        to={'/user' + path + '/refund'}
                        className="mt-4 flex min-h-11 items-center justify-between border-t border-slate-100 pt-2 font-bold text-[#815721]"
                    >
                        返金状況を確認する
                        <BookingIcon name="arrow" />
                    </Link>
                )}
            </section>
        );
    }

    return (
        <>
            {error && (
                <p role="alert" className="rounded-xl bg-amber-50 p-3 leading-6 text-amber-950">
                    {error}
                </p>
            )}
            {blocked ? (
                <p className={card}>運営がこの予約の精算を確認しています。</p>
            ) : loadError ? (
                <section className={card}>
                    <p role="alert">{loadError}</p>
                    <button onClick={() => void refreshPreview()} className="mt-2 min-h-11 underline">
                        再読み込み
                    </button>
                </section>
            ) : !preview ? (
                <p role="status" className={card}>
                    キャンセル条件を確認中…
                </p>
            ) : (
                <section className={card}>
                    <h2
                        className={
                            'mb-4 flex items-center justify-center gap-1.5 text-sm font-bold ' +
                            (preview.cancel_fee_amount === 0 ? 'text-emerald-800' : 'text-slate-700')
                        }
                    >
                        <BookingIcon name={preview.cancel_fee_amount === 0 ? 'check' : 'money'} />
                        {preview.cancel_fee_amount === 0 ? '無料でキャンセルできます' : '今キャンセルした場合'}
                    </h2>
                    <Amounts preview={preview} />
                    {policyText(preview) && (
                        <p className="mt-4 border-t border-slate-100 pt-3 text-[13px] leading-5 text-slate-600">
                            {policyText(preview)}
                            {preview.payment_action === 'capture_cancel_fee_and_refund_remaining' &&
                                '予約金額の決済後、残額は自動で返金されます。'}
                        </p>
                    )}
                </section>
            )}
            <BookingSummary booking={booking} />
            {preview && !blocked && (
                <>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (reason && !busy && !checking) {
                                setError('');
                                void refreshPreview(preview);
                            }
                        }}
                    >
                        <fieldset className={card + ' min-w-0 space-y-4'} disabled={busy || checking}>
                            <FormSelect
                                label="キャンセル理由"
                                value={reason}
                                onChange={setReason}
                                options={{ '': '理由を選択してください', ...reasons }}
                            />
                            <BookingNote
                                label="補足メモ"
                                limit={1000}
                                value={memo}
                                onChange={setMemo}
                                hint="理由と補足メモはタチキャストにも共有されます。"
                            />
                            <button
                                type="submit"
                                disabled={!reason}
                                className={actionButton + ' bg-[#815721] text-white'}
                            >
                                {checking ? '最新の金額を確認中…' : 'キャンセル内容を確認する'}
                            </button>
                        </fieldset>
                    </form>
                    <dialog
                        ref={dialog}
                        aria-labelledby="cancel-title"
                        onClose={() => setConfirmation(undefined)}
                        onCancel={(e) => {
                            if (busy) e.preventDefault();
                        }}
                        className="m-auto max-h-[90dvh] w-[min(420px,calc(100vw-24px))] space-y-4 overflow-y-auto rounded-2xl bg-white p-4 text-sm text-slate-900 backdrop:bg-slate-950/50 sm:p-6"
                    >
                        <h2 id="cancel-title" className="text-lg font-bold">
                            予約をキャンセルしますか？
                        </h2>
                        <p className="leading-6">
                            {booking.counterparty?.display_name || booking.therapist_profile?.public_name}
                            <br />
                            {date} {time}
                        </p>
                        {confirmation === 'changed' && (
                            <p role="alert" className="rounded-xl bg-amber-50 p-3 font-semibold text-amber-950">
                                金額が変わりました。最新の金額をご確認ください。
                            </p>
                        )}
                        <div className="rounded-xl bg-slate-50 py-4">
                            <Amounts preview={preview} />
                        </div>
                        <p>理由　{reasons[reason]}</p>
                        {memo.trim() && (
                            <p className="max-h-24 overflow-auto whitespace-pre-wrap text-slate-600">{memo.trim()}</p>
                        )}
                        <p className="font-semibold text-rose-800">確定すると元に戻せません。</p>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={() => dialog.current?.close()}
                            className={actionButton + ' border border-slate-300 focus-visible:outline-slate-500'}
                        >
                            予約を残して戻る
                        </button>
                        <button
                            type="button"
                            disabled={busy}
                            onClick={confirm}
                            className={actionButton + ' bg-rose-800 text-white'}
                        >
                            {busy ? '処理中…' : 'キャンセルを確定する'}
                        </button>
                    </dialog>
                </>
            )}
        </>
    );
}

export function UserBookingCancelPage() {
    return (
        <BookingActionPage title="予約キャンセル">{(booking) => <Cancellation booking={booking} />}</BookingActionPage>
    );
}
