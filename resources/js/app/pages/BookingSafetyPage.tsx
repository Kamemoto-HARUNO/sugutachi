import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
    actionButton,
    BookingActionDialog,
    BookingActionPage,
    BookingNote,
    BookingSummary,
    card,
} from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { FormSelect } from '../components/FormSelect';
import { useNoShowAvailability } from '../hooks/useNoShowAvailability';
import { useAuth } from '../hooks/useAuth';
import { apiRequest, ApiError } from '../lib/api';
import { getBookingInterruptUnavailableReason, type BookingTroubleActorRole as Role } from '../lib/bookingTrouble';
import { formatCurrency } from '../lib/discovery';
import type { ApiEnvelope, BookingDetailRecord } from '../lib/types';

const reasons: Record<string, string> = {
    safety_concern: '安全上の不安',
    boundary_violation: '対応範囲・境界の違反',
    prohibited_request: '禁止行為の要求',
    medical_emergency: '体調急変・救護が必要',
    other: 'その他',
};
const factors: Record<string, string> = {
    user: '利用者都合',
    therapist: 'タチキャスト都合',
    shared: '双方に要因がある',
    force_majeure: 'やむを得ない事情',
    unknown: 'まだ判断できない',
};
const severities: Record<string, string> = { medium: '通常', high: '高い', critical: '緊急' };
type Props = { role: Role; kind: 'no-show' | 'interrupt' };

function EmergencyLinks() {
    return (
        <section className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-950">
            <h2 className="flex items-center gap-2 font-bold">
                <BookingIcon name="shield" />
                緊急時はまず安全を確保
            </h2>
            <p className="mt-2 text-[13px] leading-5">
                身の危険や体調の急変がある場合は、入力より先に警察・救急へ連絡してください。
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
                <a className={actionButton + ' border border-rose-200 bg-white text-rose-800'} href="tel:110">
                    警察 110
                </a>
                <a className={actionButton + ' border border-rose-200 bg-white text-rose-800'} href="tel:119">
                    救急 119
                </a>
            </div>
        </section>
    );
}

function ActionEffect({
    booking,
    waiting,
    factor,
}: {
    booking: BookingDetailRecord;
    waiting: boolean;
    factor: string;
}) {
    const free = booking.is_free_booking || booking.total_amount === 0;
    const full = factor === 'user' && !waiting && !free;
    return (
        <div
            aria-live="polite"
            className={
                'rounded-xl p-3 text-[13px] leading-5 ' +
                (full ? 'bg-rose-50 text-rose-900' : 'bg-slate-50 text-slate-700')
            }
        >
            <strong className="block text-sm">
                {waiting ? '利用者の返答待ちになります' : '予約を中断し、運営に報告します'}
            </strong>
            <p className="mt-1">
                {free
                    ? '無料予約のため、請求はありません。'
                    : waiting
                      ? '申告だけでは予約は中断されず、請求も確定しません。'
                      : full
                        ? '利用者に予約金額の全額（' + formatCurrency(booking.total_amount) + '）が請求されます。'
                        : booking.current_payment_intent?.status === 'succeeded'
                          ? '決済済みの金額は全額返金の対象です。'
                          : '利用者への請求はありません。'}
            </p>
        </div>
    );
}

function SafetyForm({ booking, role, kind }: Props & { booking: BookingDetailRecord }) {
    const { token } = useAuth();
    const noShow = kind === 'no-show';
    const cast = role === 'therapist';
    const waiting = noShow && cast;
    const other = cast ? '利用者' : 'タチキャスト';
    const url = '/' + role + '/bookings/' + booking.public_id;
    const [reason, setReason] = useState(noShow ? (cast ? 'user_no_show' : 'therapist_no_show') : '');
    const [factor, setFactor] = useState(noShow ? (cast ? 'user' : 'therapist') : '');
    const [severity, setSeverity] = useState('high');
    const [note, setNote] = useState('');
    const [checked, setChecked] = useState(false);
    const [conflict, setConflict] = useState('');
    const [review, setReview] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [sent, setSent] = useState<'waiting' | 'interrupted'>();
    const availability = useNoShowAvailability(booking, role);
    const unavailable =
        conflict || (noShow ? availability.reason : getBookingInterruptUnavailableReason(booking, role));
    const valid = !!(reason && factor && note.trim() && checked && !unavailable);
    const effect = <ActionEffect booking={booking} waiting={waiting} factor={factor} />;
    async function submit() {
        if (!valid || !review || busy || sent || !token) return;
        setBusy(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<{ interruption: { payment_action: string } }>>(
                '/bookings/' + booking.public_id + '/interrupt',
                {
                    method: 'POST',
                    token,
                    body: { reason_code: reason, reason_note: note.trim(), responsibility: factor, severity },
                },
            );
            setSent(data.interruption.payment_action === 'awaiting_user_confirmation' ? 'waiting' : 'interrupted');
            window.scrollTo(0, 0);
        } catch (err) {
            if (err instanceof ApiError && err.status === 409) {
                setConflict(err.message);
                return;
            }
            setError(
                err instanceof ApiError && err.status < 500
                    ? err.message
                    : '送信結果を確認できませんでした。再送する前に予約詳細で状況をご確認ください。',
            );
        } finally {
            setBusy(false);
            setReview(false);
        }
    }
    if (sent)
        return (
            <section role="status" className={card}>
                <h2 className="flex items-center gap-2 text-base font-bold text-emerald-800">
                    <BookingIcon name="check" />
                    {sent === 'waiting' ? '未着申告を送信しました' : '予約を中断しました'}
                </h2>
                <p className="mt-2 leading-6">
                    {sent === 'waiting'
                        ? '利用者の返答待ちです。予約詳細で状況を確認できます。'
                        : '運営に状況を報告しました。予約詳細で処理結果を確認できます。'}
                </p>
            </section>
        );
    return (
        <>
            {!noShow && <EmergencyLinks />}
            <BookingSummary booking={booking} role={role} />
            {noShow &&
                (booking.message_thread.can_view ? (
                    <Link className={actionButton + ' gap-2 border border-slate-300 bg-white'} to={url + '/messages'}>
                        <BookingIcon name="message" />
                        メッセージを確認する
                    </Link>
                ) : (
                    <p className="text-center text-xs text-slate-600">この予約のチャットは終了しています。</p>
                ))}
            {unavailable ? (
                <p role="status" className={card + ' leading-6'}>
                    {unavailable}
                </p>
            ) : (
                <form
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (valid && !busy) setReview(true);
                    }}
                >
                    <fieldset disabled={busy} className={card + ' min-w-0 space-y-4'}>
                        <h2 className="text-base font-bold">{noShow ? other + 'と会えない場合' : '中断する理由'}</h2>
                        {!noShow && (
                            <>
                                <div className="grid gap-4 sm:grid-cols-2">
                                    <FormSelect
                                        label="カテゴリ"
                                        value={reason}
                                        options={{ '': '理由を選択してください', ...reasons }}
                                        onChange={setReason}
                                    />
                                    <FormSelect
                                        label="緊急度"
                                        value={severity}
                                        options={severities}
                                        onChange={setSeverity}
                                    />
                                </div>
                                <FormSelect
                                    label="主な要因"
                                    value={factor}
                                    options={{ '': '要因を選択してください', ...factors }}
                                    onChange={(v) => {
                                        setFactor(v);
                                        setChecked(false);
                                    }}
                                />
                            </>
                        )}
                        {factor && effect}
                        <BookingNote
                            label="状況メモ"
                            value={note}
                            onChange={setNote}
                            required
                            limit={1000}
                            placeholder={
                                noShow
                                    ? '到着した時刻や、相手に連絡した状況など'
                                    : '何が起きたか、どのように対応したかなど'
                            }
                            hint={'メモは' + other + 'にも共有されます。個人情報は書かないでください。'}
                        />
                        <label className="flex min-h-11 cursor-pointer items-start gap-3 text-[13px] leading-5">
                            <input
                                type="checkbox"
                                required
                                checked={checked}
                                onChange={(e) => setChecked(e.target.checked)}
                                className={'mt-0.5 size-5 shrink-0 ' + (cast ? 'accent-[#21664e]' : 'accent-[#815721]')}
                            />
                            {noShow
                                ? cast
                                    ? '待ち合わせ場所に向かいましたが、予定時刻を過ぎても利用者と会えず、連絡も取れません。'
                                    : '予定時刻を過ぎてもタチキャストと会えず、連絡も取れません。'
                                : '緊急時は安全の確保を優先し、予約を中断して運営に報告することを確認しました。'}
                        </label>
                        {error && (
                            <p role="alert" className="text-rose-800">
                                {error}
                            </p>
                        )}
                        <button
                            disabled={!valid}
                            type="submit"
                            className={actionButton + (cast ? ' bg-[#21664e] text-white' : ' bg-[#815721] text-white')}
                        >
                            {noShow ? '申告内容を確認する' : '中断内容を確認する'}
                        </button>
                    </fieldset>
                </form>
            )}
            {!noShow && (
                <Link
                    className="flex min-h-11 items-center justify-center gap-2 font-semibold text-rose-800"
                    to={url + '/report'}
                >
                    <BookingIcon name="flag" />
                    通報・ブロックを開く
                </Link>
            )}
            {review && valid && (
                <BookingActionDialog
                    booking={booking}
                    role={role}
                    busy={busy}
                    onBack={() => setReview(false)}
                    onConfirm={submit}
                    title={waiting ? '利用者に未着申告を送りますか？' : '予約を中断しますか？'}
                    confirmLabel={
                        waiting
                            ? '未着申告を送信する'
                            : noShow
                              ? '未着を申告して予約を中断する'
                              : '予約を中断して報告する'
                    }
                >
                    {!noShow && (
                        <p>
                            {reasons[reason]} ・ {factors[factor]} ・ 緊急度「{severities[severity]}」
                        </p>
                    )}
                    {effect}
                    <div>
                        <p className="mb-1 text-xs font-bold">{other}に共有するメモ</p>
                        <p className="max-h-28 overflow-auto whitespace-pre-wrap text-slate-700">{note.trim()}</p>
                    </div>
                    {!waiting && <p className="font-semibold text-rose-800">中断した予約は元に戻せません。</p>}
                </BookingActionDialog>
            )}
        </>
    );
}

export function BookingSafetyPage({ role, kind }: Props) {
    return (
        <BookingActionPage
            key={kind}
            role={role}
            refreshMs={10000}
            title={kind === 'no-show' ? '未着申告' : '対応の中断'}
        >
            {(booking) => <SafetyForm booking={booking} role={role} kind={kind} />}
        </BookingActionPage>
    );
}
