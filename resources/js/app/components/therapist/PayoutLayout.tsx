import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { usePageTitle } from '../../hooks/usePageTitle';
import { apiRequest } from '../../lib/api';
import { formatBankAccountType } from '../../lib/therapist';
import type { ApiEnvelope, StripeConnectedAccountStatus } from '../../lib/types';
import { BookingIcon } from '../booking/BookingIcon';
import { secondaryButton } from '../booking/AvailabilityWeek';
import { LoadingScreen } from '../LoadingScreen';

export const bankPath = '/therapist/stripe-connect';
export const balancePath = '/therapist/balance';
export const accountEndpoint = '/me/stripe-connect';
export const fetchAccount = async (token: string, signal: AbortSignal) =>
    (await apiRequest<ApiEnvelope<StripeConnectedAccountStatus>>(accountEndpoint, { token, signal })).data;

export function accountReady(account: StripeConnectedAccountStatus) {
    return account.has_account && account.is_payout_ready && account.status === 'active';
}

export function bankSummary(account: StripeConnectedAccountStatus, includeBankName = true) {
    const bank = account.bank_account;
    if (account.payout_method === 'stripe_connect') return 'Stripe Connect';
    if (!bank?.bank_name) return '受取口座が未登録です';
    const number = bank.account_number_masked;
    // A four-digit number can come back from the API without any masking.
    const masked = number && /^\d{4}$/.test(number) ? '••' + number.slice(-2) : number;
    return [
        includeBankName && bank.bank_name,
        bank.branch_name,
        bank.account_type && formatBankAccountType(bank.account_type),
        masked,
    ]
        .filter(Boolean)
        .join(' ');
}

export function usePayoutData<T>(load: (token: string, signal: AbortSignal) => Promise<T>) {
    const { token } = useAuth();
    const [data, setData] = useState<T | null>(null);
    const [loading, setLoading] = useState(true);
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        void load(token, signal)
            .then((next) => {
                if (!signal.aborted) setData(next);
            })
            .catch(() => {
                if (!signal.aborted) setData(null);
            })
            .finally(() => {
                if (!signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [load, token, revision]);
    function refresh() {
        setLoading(true);
        setRevision((n) => n + 1);
    }
    return { token, data, setData, refresh, loading };
}

const container = 'mx-auto w-full max-w-2xl px-3 sm:px-4';

export function PayoutLayout({
    title,
    backTo,
    backText,
    refresh,
    loading,
    failed,
    notice,
    children,
}: {
    title: string;
    backTo: string;
    backText: string;
    refresh: () => void;
    loading: boolean;
    failed: boolean;
    notice?: ReactNode;
    children: ReactNode;
}) {
    usePageTitle(title);
    if (loading && failed && !notice) return <LoadingScreen title={title} message="最新の情報を読み込んでいます。" />;
    return (
        <main className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-20 border-b border-slate-200 bg-white">
                <div className={container + ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center'}>
                    <Link
                        to={backTo}
                        className="flex min-h-11 items-center gap-1 justify-self-start text-[13px] font-semibold hover:underline"
                    >
                        <BookingIcon name="back" className="size-4" />
                        {backText}
                    </Link>
                    <h1 className="text-base font-bold sm:text-lg">{title}</h1>
                    <button
                        type="button"
                        onClick={refresh}
                        disabled={loading}
                        className="flex min-h-11 min-w-11 items-center justify-end gap-1 justify-self-end text-[13px] font-bold text-[#21664e] disabled:opacity-60"
                    >
                        <BookingIcon
                            name="refresh"
                            className={'size-4 ' + (loading ? 'motion-safe:animate-spin' : '')}
                        />
                        {loading ? '更新中' : '更新'}
                    </button>
                </div>
            </header>
            <div className={container + ' space-y-3.5 pt-3.5 pb-[calc(3rem+env(safe-area-inset-bottom))]'}>
                {notice}
                {failed ? (
                    <div role="alert" className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
                        <p className="font-bold">
                            {loading ? '更新しています…' : '最新の情報を取得できませんでした。'}
                        </p>
                        <button
                            type="button"
                            className={secondaryButton + ' mt-4'}
                            onClick={refresh}
                            disabled={loading}
                        >
                            再読み込み
                        </button>
                    </div>
                ) : (
                    children
                )}
            </div>
        </main>
    );
}

export function PayoutSchedule({ expanded = false }: { expanded?: boolean }) {
    return (
        <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4">
            <details className="group" open={expanded}>
                <summary className="flex min-h-13 cursor-pointer list-none items-center gap-1.5 text-[13px] font-semibold min-[360px]:gap-2.5 min-[360px]:text-sm [&::-webkit-details-marker]:hidden">
                    <BookingIcon name="calendar" className="size-5 text-[#21664e] max-[349px]:hidden" />
                    出金スケジュール
                    <span className="ml-auto shrink-0 text-xs font-medium text-slate-600">毎月5・15・25日</span>
                    <BookingIcon name="arrow" className="size-4 rotate-90 text-slate-500 group-open:-rotate-90" />
                </summary>
                <div className="space-y-2 pb-4 text-[13px] leading-5 text-slate-600">
                    <p>予約完了から3日間の確認期間を経て、売上が出金可能額に加わります。</p>
                    {/* scheduledProcessDate groups submissions by UTC calendar day. */}
                    <table className="w-full rounded-xl bg-slate-50 text-left text-xs leading-6">
                        <thead>
                            <tr className="text-slate-800">
                                <th className="px-3 pt-2">申請締切（日本時間）</th>
                                <th className="pr-3 pt-2 text-right">処理予定日</th>
                            </tr>
                        </thead>
                        <tbody>
                            {[
                                [1, 5],
                                [11, 15],
                                [21, 25],
                            ].map(([cutoff, day]) => (
                                <tr key={day}>
                                    <td className="px-3">{cutoff}日 8:59まで</td>
                                    <td className="pr-3 text-right font-semibold text-slate-800">同月{day}日</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                    <p>締切後の申請は次の処理日に回ります。実際の入金日は処理日と異なる場合があります。</p>
                </div>
            </details>
        </div>
    );
}
