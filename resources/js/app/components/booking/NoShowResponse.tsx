import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { apiRequest, ApiError } from '../../lib/api';
import { formatJstDateTime } from '../../lib/datetime';
import { formatCurrency } from '../../lib/discovery';
import type { ApiEnvelope, BookingDetailRecord } from '../../lib/types';
import { actionButton, BookingActionDialog, BookingNote, card } from './BookingAction';

type Reply = 'confirm' | 'dispute';

export function NoShowResponse({
    booking,
    onResolved,
    onConflict,
}: {
    booking: BookingDetailRecord;
    onConflict: () => void;
    onResolved: (next: BookingDetailRecord, message: string) => void;
}) {
    const { token } = useAuth();
    const [reply, setReply] = useState<Reply>();
    const [note, setNote] = useState('');
    const [review, setReview] = useState(false);
    const [busy, setBusy] = useState(false);
    const [conflict, setConflict] = useState(false);
    const [error, setError] = useState('');
    const report = booking.pending_no_show_report;
    if (!report) return null;
    const free = booking.is_free_booking || booking.total_amount === 0;
    const choices = {
        confirm: {
            title: '自分が到着できなかった',
            effect: free
                ? '無料予約のため、請求はありません。'
                : '予約金額の全額（' + formatCurrency(booking.total_amount) + '）が請求されます。',
            action: '未着を認める',
        },
        dispute: {
            title: '現地にいたなど、申告内容に異議がある',
            effect:
                '運営が状況を確認します。' +
                (!free && booking.current_payment_intent?.status === 'succeeded'
                    ? '決済済みの金額は全額返金の対象です。'
                    : '今回の請求はありません。'),
            action: '異議を申し立てる',
        },
    };
    const valid = !conflict && (reply === 'confirm' || (reply === 'dispute' && !!note.trim()));
    async function resolve() {
        if (!review || !valid || !reply || busy || !token) return;
        setBusy(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<{ booking: BookingDetailRecord }>>(
                '/bookings/' + booking.public_id + '/no-show-' + reply,
                {
                    token,
                    method: 'POST',
                    body: reply === 'dispute' ? { reason_note: note.trim() } : undefined,
                },
            );
            onResolved(
                data.booking,
                reply === 'confirm'
                    ? '未着の返答を受け付け、予約を中断しました。'
                    : '異議申し立てを受け付け、予約を中断しました。',
            );
        } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
                setConflict(true);
                onConflict();
            }
            setError(
                err instanceof ApiError && err.status < 500
                    ? err.message
                    : '返答の結果を確認できませんでした。再送する前に予約詳細を再読み込みしてください。',
            );
        } finally {
            setReview(false);
            setBusy(false);
        }
    }
    return (
        <section className={card + ' space-y-4 text-sm leading-6 text-slate-900'}>
            <div>
                <h2 className="text-base font-bold">タチキャストからの未着申告</h2>
                <p className="mt-1 text-xs text-slate-600">{formatJstDateTime(report.reported_at)}</p>
                <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-3 [overflow-wrap:anywhere]">
                    {report.reason_note || 'メモはありません。'}
                </p>
            </div>
            <fieldset disabled={busy || conflict} className="min-w-0 space-y-2">
                <legend className="mb-1 font-semibold">状況を選んでください</legend>
                <p className="text-[13px] text-slate-600">どちらを選んでも、返答を送信すると予約は中断されます。</p>
                {(['confirm', 'dispute'] as const).map((value) => (
                    <label
                        key={value}
                        className={
                            'flex cursor-pointer items-start gap-2 rounded-xl border p-3 ' +
                            (reply === value ? 'border-[#815721] bg-[#fffbf3]' : 'border-slate-200')
                        }
                    >
                        <input
                            type="radio"
                            name="no-show-reply"
                            checked={reply === value}
                            onChange={() => setReply(value)}
                            className="mt-1 size-4 shrink-0 accent-[#815721]"
                        />
                        <span>
                            <strong>{choices[value].title}</strong>
                            <span
                                className={
                                    'mt-1 block text-[13px] leading-5 ' +
                                    (value === 'confirm' && !free ? 'text-rose-800' : 'text-slate-600')
                                }
                            >
                                {choices[value].effect}
                            </span>
                        </span>
                    </label>
                ))}
            </fieldset>
            {reply === 'dispute' && (
                <BookingNote
                    label="異議申し立ての理由"
                    required
                    value={note}
                    onChange={setNote}
                    limit={1000}
                    placeholder="到着した時刻や連絡した状況など"
                    hint="理由はタチキャストにも共有されます。個人情報は書かないでください。"
                />
            )}
            {error && (
                <p role="alert" className="text-rose-800">
                    {error}
                </p>
            )}
            <button
                type="button"
                className={actionButton + ' bg-[#815721] text-white'}
                disabled={!valid || busy}
                onClick={() => setReview(true)}
            >
                返答内容を確認する
            </button>
            {review && reply && (
                <BookingActionDialog
                    booking={booking}
                    role="user"
                    title="返答を送信しますか？"
                    confirmLabel={choices[reply].action}
                    busy={busy}
                    onBack={() => setReview(false)}
                    onConfirm={resolve}
                >
                    <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                        <strong>{choices[reply].title}</strong>
                        <p>{choices[reply].effect}</p>
                        {reply === 'dispute' && (
                            <p className="max-h-28 overflow-auto whitespace-pre-wrap">{note.trim()}</p>
                        )}
                    </div>
                    <p className="font-semibold text-rose-800">中断した予約は元に戻せません。</p>
                </BookingActionDialog>
            )}
        </section>
    );
}
