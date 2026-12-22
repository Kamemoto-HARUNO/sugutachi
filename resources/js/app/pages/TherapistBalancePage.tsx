import { useState } from 'react';
import { Link } from 'react-router-dom';
import { SettingsDialog } from '../components/SettingsDialog';
import { BookingIcon } from '../components/booking/BookingIcon';
import { panelClass, primaryButton } from '../components/booking/AvailabilityWeek';
import {
    accountReady,
    bankPath,
    bankSummary,
    fetchAccount,
    PayoutLayout,
    PayoutSchedule,
    usePayoutData,
} from '../components/therapist/PayoutLayout';
import { ApiError, apiRequest } from '../lib/api';
import { formatCurrency } from '../lib/discovery';
import { formatDate, formatDateTime } from '../lib/therapist';
import type {
    ApiEnvelope,
    PayoutRequestRecord,
    TherapistBalanceRecord,
    TherapistLedgerEntryRecord,
    TherapistLedgerPayload,
} from '../lib/types';

const payoutEndpoint = '/me/therapist/payout-requests';

async function loadBalance(token: string, signal: AbortSignal) {
    const options = { token, signal };
    const [balance, ledger, requests, account] = await Promise.all([
        apiRequest<ApiEnvelope<TherapistBalanceRecord>>('/me/therapist/balance', options),
        apiRequest<ApiEnvelope<TherapistLedgerPayload>>('/me/therapist/ledger', options),
        apiRequest<ApiEnvelope<PayoutRequestRecord[]>>(payoutEndpoint, options),
        fetchAccount(token, signal),
    ]);
    return { balance: balance.data, entries: ledger.data.entries, requests: requests.data, account };
}

const statuses: Record<string, [string, string]> = {
    pending: ['確認期間中', 'bg-amber-50 text-amber-900'],
    available: ['出金可能', 'bg-emerald-50 text-emerald-800'],
    payout_requested: ['申請中', 'bg-blue-50 text-blue-800'],
    processing: ['処理中', 'bg-blue-50 text-blue-800'],
    paid: ['支払済み', 'bg-slate-100 text-slate-600'],
    held: ['保留', 'bg-orange-50 text-orange-900'],
    failed: ['失敗', 'bg-rose-50 text-rose-800'],
};
const entryTypes: Record<string, string> = {
    booking_sale: '予約売上',
    campaign_bonus: 'キャンペーン特典',
    refund_adjustment: '返金調整',
};

function Status({ status }: { status: string }) {
    const [text, tone] = statuses[status] ?? [status, 'bg-slate-100 text-slate-600'];
    return <span className={'rounded-md px-2 py-1 text-[11px] font-bold ' + tone}>{text}</span>;
}

function SaleRow({ entry }: { entry: TherapistLedgerEntryRecord }) {
    return (
        <li className="py-3.5">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-bold">{entryTypes[entry.entry_type] ?? entry.entry_type}</span>
                <Status status={entry.status} />
                <span
                    className={
                        'ml-auto text-base font-bold tabular-nums ' +
                        (entry.amount_signed < 0 ? 'text-rose-700' : 'text-[#21664e]')
                    }
                >
                    {entry.amount_signed >= 0 ? '+' : '−'}
                    {formatCurrency(Math.abs(entry.amount_signed))}
                </span>
            </div>
            <p className="mt-1 text-xs text-slate-500">{formatDateTime(entry.created_at)}</p>
            {entry.description && <p className="mt-1 text-[13px] text-slate-600">{entry.description}</p>}
            {entry.available_at && entry.status === 'pending' && (
                <p className="mt-2 flex items-center gap-1 text-xs text-slate-600">
                    <BookingIcon name="clock" className="size-3.5" />
                    出金可能になる目安　{formatDateTime(entry.available_at)}
                </p>
            )}
        </li>
    );
}

function RequestRow({ request }: { request: PayoutRequestRecord }) {
    return (
        <li className="py-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Status status={request.status} />
                <span className="text-base font-bold tabular-nums">{formatCurrency(request.net_amount)}</span>
            </div>
            <p className="mt-1.5 text-xs leading-5 text-slate-600">
                {formatDateTime(request.requested_at ?? request.created_at)} 申請
            </p>
            <p className="text-xs leading-5 text-slate-600">
                申請額 {formatCurrency(request.requested_amount)}　手数料 {formatCurrency(request.fee_amount)}
            </p>
            {request.processed_at ? (
                <p className="mt-1 text-[13px] font-medium">処理日時　{formatDateTime(request.processed_at)}</p>
            ) : (
                request.scheduled_process_date && (
                    <p className="mt-1 text-[13px] font-medium">
                        処理予定日　{formatDate(request.scheduled_process_date)}
                    </p>
                )
            )}
            {request.failure_reason && (
                <p className="mt-2 rounded-lg bg-rose-50 px-3 py-2 text-[13px] text-rose-900">
                    <span className="mr-2 font-bold">理由</span>
                    {request.failure_reason}
                </p>
            )}
        </li>
    );
}

function History({
    entries,
    requests,
    showRequests,
    onChange,
}: {
    entries: TherapistLedgerEntryRecord[];
    requests: PayoutRequestRecord[];
    showRequests: boolean;
    onChange: (value: boolean) => void;
}) {
    const [limit, setLimit] = useState(6);
    const total = showRequests ? requests.length : entries.length;
    return (
        <section aria-label="取引履歴" className={panelClass}>
            <div className="grid grid-cols-2 border-b border-slate-200">
                {['売上明細', '出金履歴'].map((label, i) => {
                    const active = showRequests === (i === 1);
                    return (
                        <button
                            key={label}
                            type="button"
                            aria-pressed={active}
                            className={
                                'mx-3 -mb-px min-h-13 border-b-[3px] font-bold ' +
                                (active ? 'border-[#21664e] text-[#21664e]' : 'border-transparent text-slate-500')
                            }
                            onClick={() => {
                                setLimit(6);
                                onChange(i === 1);
                            }}
                        >
                            {label}
                        </button>
                    );
                })}
            </div>
            {total === 0 ? (
                <div className="px-4 py-7 text-center">
                    <BookingIcon
                        name={showRequests ? 'history' : 'money'}
                        className="mx-auto mb-2 size-7 text-slate-400"
                    />
                    <p className="font-bold">
                        {showRequests ? '出金申請はまだありません' : '売上明細はまだありません'}
                    </p>
                    <p className="mt-1 text-[13px] text-slate-600">
                        {showRequests
                            ? '申請後に、処理予定日と状況を確認できます。'
                            : '予約が完了すると、ここに売上が表示されます。'}
                    </p>
                </div>
            ) : (
                <ul className="divide-y divide-slate-100 px-4">
                    {showRequests
                        ? requests
                              .slice(0, limit)
                              .map((request) => <RequestRow key={request.public_id} request={request} />)
                        : entries.slice(0, limit).map((entry) => <SaleRow key={entry.id} entry={entry} />)}
                </ul>
            )}
            {total > limit && (
                <button
                    className="min-h-12 w-full border-t border-slate-100 font-bold text-[#21664e]"
                    onClick={() => setLimit(limit + 10)}
                >
                    もっと見る（残り{total - limit}件）
                </button>
            )}
        </section>
    );
}

function Amounts({ balance }: { balance: TherapistBalanceRecord }) {
    const items = [
        ['確認期間中', balance.pending_amount],
        ['出金申請中', balance.payout_requested_amount],
        ['累計支払済み', balance.paid_amount],
    ] as const;
    const wideAmounts = items.some(([, value]) => formatCurrency(value).length > 8);
    return (
        <div className="relative isolate overflow-hidden bg-[linear-gradient(110deg,#123f35,#21664e)] px-4 py-5 text-white sm:px-6">
            <svg
                aria-hidden="true"
                viewBox="0 0 200 120"
                className="pointer-events-none absolute -right-2 top-0 -z-10 w-48 text-emerald-200/20"
                fill="none"
                stroke="currentColor"
                strokeWidth="0.9"
            >
                {Array.from({ length: 14 }, (_, i) => (
                    <path key={i} d={`M${-20 + i * 6} -15 C80 ${70 + i * 5} 100 ${-45 + i * 8} 220 ${45 + i * 5}`} />
                ))}
            </svg>
            <h2 className="flex items-center gap-2 text-[13px] font-semibold">
                <BookingIcon name="money" className="size-5" />
                出金可能額
            </h2>
            <p className="mt-1 text-[34px] leading-tight font-bold tabular-nums sm:text-[40px]">
                {formatCurrency(balance.requestable_amount)}
            </p>
            <dl
                className={
                    'mt-4 grid gap-2 border-t border-white/25 pt-3 ' +
                    (wideAmounts ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-3')
                }
            >
                {items.map(([label, value]) => (
                    <div key={label} className={wideAmounts ? 'flex items-center justify-between sm:block' : undefined}>
                        <dt className="text-[11px] font-medium text-emerald-50 sm:text-xs">{label}</dt>
                        <dd className="mt-1 text-[15px] font-bold tabular-nums sm:text-lg">{formatCurrency(value)}</dd>
                    </div>
                ))}
                {balance.held_amount !== 0 && (
                    <div className="col-span-full flex justify-between border-t border-white/25 pt-2 text-[13px]">
                        <dt>保留中</dt>
                        <dd>{formatCurrency(balance.held_amount)}</dd>
                    </div>
                )}
            </dl>
        </div>
    );
}

export function TherapistBalancePage() {
    const { token, data, loading, refresh } = usePayoutData(loadBalance);
    const [confirming, setConfirming] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [showRequests, setShowRequests] = useState<boolean | null>(null);
    const [notice, setNotice] = useState<{ success: boolean; text: string } | null>(null);

    const ready = data && accountReady(data.account);
    const active = !!data && data.balance.active_payout_request_count > 0;
    const canRequest = ready && !active && data.balance.requestable_amount > 0 && !loading && !submitting;

    async function submit() {
        if (!token || !data || !canRequest) return;
        setSubmitting(true);
        try {
            await apiRequest(payoutEndpoint, {
                method: 'POST',
                token,
                body: { requested_amount: data.balance.requestable_amount },
            });
            setNotice({ success: true, text: '出金申請を受け付けました。処理予定日は出金履歴で確認できます。' });
        } catch (error) {
            const rejected = error instanceof ApiError && [409, 422].includes(error.status);
            setNotice({
                success: false,
                text: rejected
                    ? '申請できませんでした。最新の出金可能額と受取口座をご確認ください。'
                    : '申請結果を確認できませんでした。再申請の前に出金履歴をご確認ください。',
            });
        } finally {
            setShowRequests(true);
            setSubmitting(false);
            setConfirming(false);
            refresh();
        }
    }

    return (
        <PayoutLayout
            title="売上と出金"
            backText="マイページ"
            backTo="/therapist/dashboard"
            loading={loading}
            failed={!data}
            refresh={() => {
                setNotice(null);
                refresh();
            }}
            notice={
                notice && (
                    <p
                        role={notice.success ? 'status' : 'alert'}
                        className={
                            'rounded-xl p-3 text-[13px] font-semibold leading-5 ' +
                            (notice.success ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900')
                        }
                    >
                        {notice.text}
                    </p>
                )
            }
        >
            {data && (
                <>
                    <section className={panelClass + ' overflow-hidden'}>
                        <Amounts balance={data.balance} />
                        <div className="px-4 pb-4 sm:px-6">
                            <Link to={bankPath} className="flex items-center gap-3 py-4">
                                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#edf6f2] text-[#21664e]">
                                    <BookingIcon name="bank" className="size-5" />
                                </span>
                                <div className="min-w-0 flex-1">
                                    <h2 className="text-xs font-medium text-slate-600">受取口座</h2>
                                    <p className="mt-0.5 font-bold">
                                        {ready
                                            ? bankSummary(data.account)
                                            : data.account.has_account
                                              ? '受取設定の確認が必要です'
                                              : '未登録'}
                                    </p>
                                </div>
                                <BookingIcon name="arrow" className="size-4 text-slate-500" />
                            </Link>
                            {active && (
                                <div className="mb-3 rounded-xl bg-blue-50 p-3 text-[13px] leading-5 text-blue-950">
                                    <p className="flex flex-wrap justify-between gap-1 font-bold">
                                        <span>
                                            {data.requests.some((r) => r.status === 'held')
                                                ? '保留中の出金申請があります'
                                                : '出金申請中'}
                                        </span>
                                        {data.balance.next_scheduled_process_date && (
                                            <span>
                                                処理予定　{formatDate(data.balance.next_scheduled_process_date)}
                                            </span>
                                        )}
                                    </p>
                                    <p className="mt-1">処理が完了すると、次の申請ができます。</p>
                                </div>
                            )}
                            {!ready ? (
                                <Link className={primaryButton + ' w-full'} to={bankPath}>
                                    {data.account.has_account ? '受取口座を確認する' : '受取口座を登録する'}
                                </Link>
                            ) : (
                                !active &&
                                (data.balance.requestable_amount > 0 ? (
                                    <button
                                        type="button"
                                        disabled={!canRequest}
                                        onClick={() => setConfirming(true)}
                                        className={primaryButton + ' w-full'}
                                    >
                                        出金申請に進む
                                        <BookingIcon name="arrow" className="size-4" />
                                    </button>
                                ) : (
                                    <p className="rounded-xl bg-slate-50 p-3 text-[13px] leading-5 text-slate-600">
                                        {data.balance.pending_amount > 0
                                            ? '確認期間が終わると出金できます。予定日時は売上明細をご確認ください。'
                                            : '現在、出金できる売上はありません。'}
                                    </p>
                                ))
                            )}
                        </div>
                    </section>
                    <PayoutSchedule />
                    <History
                        entries={data.entries}
                        requests={data.requests}
                        showRequests={showRequests ?? active}
                        onChange={setShowRequests}
                    />
                    <Link
                        to="/therapist/bookings"
                        className="flex min-h-11 items-center justify-center gap-1 font-semibold text-[#21664e]"
                    >
                        予約一覧を見る
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                    {confirming && (
                        <SettingsDialog
                            title="出金申請の確認"
                            action="全額を出金申請する"
                            dirty={false}
                            canSubmit={!!canRequest}
                            busy={submitting}
                            error=""
                            cancel={() => setConfirming(false)}
                            submit={submit}
                        >
                            <section className={panelClass + ' p-5'}>
                                <h3 className="font-semibold text-slate-600">申請額（出金可能額の全額）</h3>
                                <p className="mt-1 text-3xl font-bold tabular-nums">
                                    {formatCurrency(data.balance.requestable_amount)}
                                </p>
                                <h3 className="mt-5 border-t border-slate-100 pt-4 text-xs text-slate-600">振込先</h3>
                                <p className="mt-1 font-bold">{bankSummary(data.account)}</p>
                            </section>
                            <p className="px-1 leading-6 text-slate-600">
                                申請後は処理が完了するまで、新しい出金申請はできません。
                            </p>
                            <PayoutSchedule expanded />
                        </SettingsDialog>
                    )}
                </>
            )}
        </PayoutLayout>
    );
}
