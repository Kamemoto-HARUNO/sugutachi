import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { apiRequest } from '../../lib/api';
import { dmBase, dmError, type MessageRole } from '../../lib/directMessages';
import { BookingIcon } from '../booking/BookingIcon';
import { accent, categories, fill, ReportSelect, severities } from './ReportUi';

type Target = { kind: 'booking'; bookingId: string } | { kind: 'dm'; threadId: string; messageId?: string };

export function ReportForm({
    role,
    target,
    onBusy,
}: {
    role: MessageRole;
    target: Target;
    onBusy?: (busy: boolean) => void;
}) {
    const { token } = useAuth();
    const [category, setCategory] = useState('safety_concern');
    const [severity, setSeverity] = useState('medium');
    const [detail, setDetail] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [receipt, setReceipt] = useState('');
    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!token || busy || receipt || !detail.trim()) return;
        setBusy(true);
        onBusy?.(true);
        setError('');
        try {
            const booking = target.kind === 'booking';
            const { data } = await apiRequest<{ data: { public_id: string } }>(
                booking ? '/reports' : dmBase(role) + '/' + target.threadId + '/reports',
                {
                    token,
                    method: 'POST',
                    body: {
                        category,
                        detail: detail.trim(),
                        ...(booking
                            ? { booking_id: target.bookingId, role, severity }
                            : { message_id: target.messageId }),
                    },
                },
            );
            setReceipt(data.public_id);
            setDetail('');
        } catch (e) {
            setError(dmError(e));
        } finally {
            setBusy(false);
            onBusy?.(false);
        }
    }
    if (receipt)
        return (
            <div role="status" className="py-2 text-center">
                <BookingIcon
                    name="check"
                    className="mx-auto mb-2 size-10 rounded-full bg-emerald-50 p-2 text-emerald-800"
                />
                <h2 className="text-base font-bold">通報を受け付けました</h2>
                <p className="mt-2 text-[13px] leading-5 text-slate-600">
                    運営が内容を確認します。ブロック設定は変更されていません。
                </p>
                <Link
                    to={'/' + role + '/reports?report=' + encodeURIComponent(receipt)}
                    className={'mt-3 inline-flex min-h-11 items-center gap-1 font-bold ' + accent(role)}
                >
                    通報内容を確認する
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            </div>
        );
    return (
        <form onSubmit={submit} className="space-y-4">
            <div>
                <h2 className="text-base font-bold">運営へ通報</h2>
                <p className="mt-1 text-[13px] leading-5 text-slate-600">
                    通報しても相手は自動でブロックされません。
                    {target.kind === 'dm' && target.messageId && '対象のメッセージや画像は運営が保全します。'}
                </p>
            </div>
            <fieldset disabled={busy} className="min-w-0 space-y-4">
                <ReportSelect label="通報理由" options={categories} value={category} onChange={setCategory} />
                {target.kind === 'booking' && (
                    <fieldset>
                        <legend className="mb-1.5 text-[13px] font-semibold">緊急度</legend>
                        <div className="grid grid-cols-3 gap-2">
                            {(['medium', 'high', 'critical'] as const).map((key) => (
                                <label
                                    key={key}
                                    className={
                                        'relative flex min-h-11 cursor-pointer items-center justify-center gap-1 rounded-xl border font-semibold focus-within:ring-2 focus-within:ring-slate-400 ' +
                                        (key === severity
                                            ? fill(role) + ' border-transparent text-white'
                                            : 'border-slate-300 text-slate-700')
                                    }
                                >
                                    <input
                                        className="sr-only"
                                        type="radio"
                                        name="severity"
                                        value={key}
                                        checked={key === severity}
                                        onChange={() => setSeverity(key)}
                                    />
                                    {key === severity && <BookingIcon name="check" className="size-4" />}
                                    {severities[key]}
                                </label>
                            ))}
                        </div>
                    </fieldset>
                )}
                <label className="block">
                    <span className="flex items-baseline justify-between gap-2 text-[13px] font-semibold">
                        詳しい状況
                        <span aria-hidden="true" className="text-xs font-normal tabular-nums text-slate-500">
                            {detail.length} / 2,000
                        </span>
                    </span>
                    <textarea
                        required
                        rows={4}
                        maxLength={2000}
                        placeholder="いつ、どのようなことがあったかをお書きください。"
                        value={detail}
                        onChange={(e) => setDetail(e.target.value)}
                        className="mt-1.5 block w-full rounded-xl border border-slate-300 p-3 text-base leading-6 placeholder:text-slate-500"
                    />
                </label>
            </fieldset>
            {error && (
                <p role="alert" className="text-sm text-rose-800">
                    {error}
                </p>
            )}
            <button
                type="submit"
                disabled={busy || !detail.trim()}
                className={
                    'flex min-h-12 w-full items-center justify-center gap-2 rounded-full font-bold text-white disabled:opacity-50 ' +
                    fill(role)
                }
            >
                <BookingIcon name="flag" className="size-4" />
                {busy ? '送信中…' : '通報する'}
            </button>
        </form>
    );
}
