import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { actionButton, card } from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatRoleLabel } from '../lib/account';
import { ApiError, apiRequest } from '../lib/api';
import { formatCurrency } from '../lib/discovery';
import { formatDateTime } from '../lib/therapist';
import type { AccountWithdrawalStatusRecord as Status, ApiEnvelope } from '../lib/types';

const secondary = actionButton + ' border border-slate-300 bg-white';
const path = '/me/withdrawal';

function canProceed(status: Status) {
    return status.can_withdraw && !status.blocking_booking_count && !status.has_processing_payout_request;
}

function Restrictions({ status }: { status: Status }) {
    const booking = status.next_blocking_booking;
    const hasBalance = status.remaining_balance_amount > 0;
    const { cancelable_payout_count: count, cancelable_payout_amount: amount } = status.balance;
    return (
        <>
            {!canProceed(status) && (
                <section className={card + ' space-y-3'}>
                    <h2 className="text-base font-bold">現在は退会できません</h2>
                    {status.blocking_booking_count > 0 && (
                        <div className="rounded-xl bg-rose-50 p-3 leading-6 text-rose-950">
                            <p className="font-bold">未完了の予約が{status.blocking_booking_count}件あります</p>
                            <p>すべての予約が終了してから手続きしてください。</p>
                            {booking && (
                                <Link
                                    className="mt-2 flex min-h-11 items-center justify-between gap-2 font-semibold underline underline-offset-4"
                                    to={'/' + booking.role + '/bookings/' + booking.public_id}
                                >
                                    <span>
                                        {formatRoleLabel(booking.role)}としての予約
                                        {booking.scheduled_start_at && (
                                            <span className="block">{formatDateTime(booking.scheduled_start_at)}</span>
                                        )}
                                    </span>
                                    <BookingIcon name="arrow" className="size-4" />
                                </Link>
                            )}
                        </div>
                    )}
                    {status.has_processing_payout_request && (
                        <div className="rounded-xl bg-rose-50 p-3 leading-6 text-rose-950">
                            <p className="font-bold">出金処理中の申請があります</p>
                            <p>出金処理の完了後に手続きしてください。</p>
                        </div>
                    )}
                </section>
            )}
            {(hasBalance || count > 0 || status.has_processing_payout_request) && (
                <section className="rounded-2xl border border-amber-200 bg-amber-50 px-4 pt-4 pb-1 text-amber-950">
                    <h2 className="flex items-center gap-2 font-bold">
                        <BookingIcon name="money" />
                        タチキャストの残高
                        <span className="ml-auto text-base tabular-nums">
                            {formatCurrency(status.remaining_balance_amount)}
                        </span>
                    </h2>
                    {hasBalance && (
                        <p className="mt-2 leading-6">
                            退会後は残高を出金できません。出金を希望する場合は、手続きが完了してから退会してください。
                        </p>
                    )}
                    {count > 0 && (
                        <p className="mt-2 font-semibold leading-6">
                            退会すると、出金申請{count}件（申請額合計 {formatCurrency(amount)}）が取り消されます。
                        </p>
                    )}
                    <Link
                        to="/therapist/balance"
                        className="flex min-h-11 items-center justify-between font-bold underline underline-offset-4"
                    >
                        売上と出金を確認
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </section>
            )}
        </>
    );
}

function WithdrawalProgress() {
    const dialog = useRef<HTMLDialogElement>(null);
    useLayoutEffect(() => {
        const element = dialog.current!;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        element.showModal();
        window.addEventListener('beforeunload', warn);
        return () => {
            window.removeEventListener('beforeunload', warn);
            element.close();
        };
    }, []);
    return (
        <dialog
            ref={dialog}
            onCancel={(event) => event.preventDefault()}
            aria-labelledby="withdraw-progress"
            className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl bg-white p-6 text-center text-sm text-slate-800 backdrop:bg-slate-900/45"
        >
            <p id="withdraw-progress" className="font-bold">
                退会手続きを処理しています
            </p>
            <p className="mt-2">この画面を閉じずにお待ちください。</p>
        </dialog>
    );
}

export function AccountWithdrawalPage() {
    usePageTitle('退会手続き');
    const { activeRole, submitWithdrawal, token } = useAuth();
    const [status, setStatus] = useState<Status>();
    const [reason, setReason] = useState('');
    const [confirm, setConfirm] = useState(false);
    const [acknowledged, setAcknowledged] = useState(false);
    const [canAcknowledge, setCanAcknowledge] = useState(false);
    const confirmHeading = useRef<HTMLHeadingElement>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const session = useRef<AbortController | null>(null);
    const cast = activeRole === 'therapist';
    const primary = actionButton + (cast ? ' bg-[#21664e] text-white' : ' bg-[#815721] text-white');
    const selected = status?.reason_options.find((option) => option.code === reason);

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        session.current = controller;
        setFailed(false);
        setStatus(undefined);
        setConfirm(false);
        setAcknowledged(false);
        apiRequest<ApiEnvelope<Status>>(path, { token, signal })
            .then(({ data }) => {
                if (!signal.aborted) setStatus(data);
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [token, attempt]);

    useLayoutEffect(() => {
        if (!confirm) return;
        confirmHeading.current?.focus({ preventScroll: true });
        // A second tap on the previous button can land on the new checkbox.
        const timer = window.setTimeout(() => setCanAcknowledge(true), 400);
        return () => window.clearTimeout(timer);
    }, [confirm]);

    function changeStep(next: boolean) {
        setAcknowledged(false);
        setCanAcknowledge(false);
        setConfirm(next);
        setError('');
        window.scrollTo(0, 0);
    }

    async function withdraw() {
        const signal = session.current?.signal;
        if (
            !signal ||
            signal.aborted ||
            !token ||
            busy ||
            !confirm ||
            !acknowledged ||
            !status ||
            !selected ||
            !canProceed(status)
        )
            return;
        setBusy(true);
        setError('');
        let submitted = false;
        let completed = false;
        try {
            // Do not submit if the balance or eligibility changed while the user was reading.
            const { data } = await apiRequest<ApiEnvelope<Status>>(path, { token, signal });
            if (signal.aborted) return;
            setStatus(data);
            if (
                !canProceed(data) ||
                !data.reason_options.some((r) => r.code === reason && r.label === selected.label) ||
                data.remaining_balance_amount !== status.remaining_balance_amount ||
                data.balance.cancelable_payout_count !== status.balance.cancelable_payout_count ||
                data.balance.cancelable_payout_amount !== status.balance.cancelable_payout_amount ||
                data.balance.payout_requested_amount !== status.balance.payout_requested_amount ||
                data.balance.available_amount !== status.balance.available_amount ||
                data.balance.held_amount !== status.balance.held_amount ||
                data.balance.pending_amount !== status.balance.pending_amount
            ) {
                changeStep(false);
                setError('退会に関する情報が変わりました。最新の内容をご確認ください。');
                return;
            }
            submitted = true;
            await submitWithdrawal(reason, status.balance);
            completed = true;
        } catch (err) {
            if (signal.aborted) return;
            changeStep(false);
            if (!submitted) {
                setError(
                    '最新の予約と残高を確認できなかったため、退会手続きを中止しました。通信状況をご確認ください。',
                );
            } else if (err instanceof ApiError && err.status === 409) {
                setError(err.message);
                setAttempt((n) => n + 1);
            } else {
                setError('退会手続きの結果を確認できませんでした。通信状況とアカウントの状態をご確認ください。');
            }
        } finally {
            if (!signal.aborted && !completed) setBusy(false);
        }
    }

    return (
        <DashboardListLayout
            title="退会手続き"
            role={cast ? 'therapist' : 'user'}
            back={{ to: '/profile', label: '設定' }}
        >
            {busy && <WithdrawalProgress />}
            {error && (
                <p role="alert" className="rounded-xl bg-rose-50 p-3 leading-6 text-rose-900">
                    {error}
                </p>
            )}
            {failed ? (
                <ListLoadError retry={() => setAttempt((n) => n + 1)} />
            ) : !status ? (
                <p role="status" className="py-10 text-center">
                    予約と出金の状況を確認中…
                </p>
            ) : (
                <>
                    <Restrictions status={status} />
                    {!canProceed(status) ? (
                        <>
                            <button
                                type="button"
                                className={secondary}
                                onClick={() => {
                                    setError('');
                                    setAttempt((n) => n + 1);
                                }}
                            >
                                最新の状況を確認
                            </button>
                            <Link className={primary} to="/profile">
                                アカウント設定に戻る
                            </Link>
                        </>
                    ) : !confirm ? (
                        <section className={card}>
                            <fieldset className="min-w-0">
                                <legend className="flex items-center gap-2 text-lg font-bold">
                                    退会理由
                                    <span className="text-xs font-semibold text-slate-600">1 / 2</span>
                                </legend>
                                <p className="mt-1 text-[13px] leading-6 text-slate-600">
                                    最も近い理由を1つ選んでください。
                                </p>
                                <div className="my-4 space-y-2">
                                    {status.reason_options.map((option) => (
                                        <label
                                            key={option.code}
                                            className={
                                                'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 font-medium leading-5 ' +
                                                (reason !== option.code
                                                    ? 'border-slate-200'
                                                    : cast
                                                      ? 'border-[#21664e] bg-emerald-50'
                                                      : 'border-[#815721] bg-[#fbf3e6]')
                                            }
                                        >
                                            <input
                                                name="withdrawal_reason"
                                                type="radio"
                                                checked={reason === option.code}
                                                value={option.code}
                                                onChange={() => {
                                                    setReason(option.code);
                                                    setError('');
                                                }}
                                                className={
                                                    'size-5 shrink-0 ' +
                                                    (cast ? 'accent-[#21664e]' : 'accent-[#815721]')
                                                }
                                            />
                                            {option.label}
                                        </label>
                                    ))}
                                </div>
                            </fieldset>
                            <button
                                className={primary}
                                type="button"
                                disabled={!selected}
                                onClick={() => changeStep(true)}
                            >
                                確認画面へ進む
                            </button>
                            <p className="mt-2 text-center text-xs text-slate-600">この時点では退会は確定しません。</p>
                        </section>
                    ) : (
                        <section className={card + ' space-y-4'}>
                            <h2
                                ref={confirmHeading}
                                tabIndex={-1}
                                className="flex items-center gap-2 text-lg font-bold outline-none"
                            >
                                退会の最終確認<span className="text-xs text-slate-600">2 / 2</span>
                            </h2>
                            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3">
                                <div>
                                    <p className="text-xs font-semibold text-slate-600">選択した退会理由</p>
                                    <p className="mt-1 font-semibold">{selected?.label}</p>
                                </div>
                                <button
                                    type="button"
                                    className="min-h-11 shrink-0 text-[13px] font-semibold underline underline-offset-4"
                                    onClick={() => changeStep(false)}
                                    disabled={busy}
                                >
                                    選び直す
                                </button>
                            </div>
                            <div className="rounded-xl bg-rose-50 p-4 leading-6 text-rose-950">
                                <p className="font-bold">退会は取り消せません。</p>
                                <p className="mt-1">このアカウントのすべてのモードでログインできなくなります。</p>
                                {status.remaining_balance_amount > 0 && (
                                    <p className="mt-1 font-bold">
                                        残高 {formatCurrency(status.remaining_balance_amount)} は出金できなくなります。
                                    </p>
                                )}
                            </div>
                            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-slate-300 p-3 font-semibold leading-5">
                                <input
                                    type="checkbox"
                                    className="size-5 shrink-0 accent-rose-700"
                                    checked={acknowledged}
                                    disabled={busy || !canAcknowledge}
                                    onChange={(event) => setAcknowledged(event.target.checked)}
                                />
                                {status.balance.cancelable_payout_count > 0
                                    ? '退会は取り消せず、出金申請も無効になることを確認しました'
                                    : status.remaining_balance_amount > 0
                                      ? '退会すると残高を出金できず、元に戻せないことを確認しました'
                                      : '退会を取り消せないことを確認しました'}
                            </label>
                            <button
                                type="button"
                                className={actionButton + ' bg-rose-700 text-white'}
                                disabled={busy || !selected || !acknowledged}
                                onClick={withdraw}
                            >
                                {busy ? '処理中…' : '退会を確定する'}
                            </button>
                        </section>
                    )}
                    {canProceed(status) && !busy && (
                        <Link
                            to="/profile"
                            className="flex min-h-11 items-center justify-center font-semibold underline underline-offset-4"
                        >
                            退会せずに設定に戻る
                        </Link>
                    )}
                </>
            )}
        </DashboardListLayout>
    );
}
