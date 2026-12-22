import { useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { BlockedBadge } from '../components/messages/BlockedBadge';
import { RoleBlockList } from '../components/messages/RoleBlocks';
import { UnblockButton } from '../components/messages/UnblockButton';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatJstDateTime } from '../lib/datetime';
import type { MessageRole } from '../lib/directMessages';
import type { AccountBlockRecord } from '../lib/types';

const reasons: Record<string, string> = {
    unsafe: '安全上の不安',
    external_contact: '連絡先交換の誘導',
    boundary_violation: '境界違反',
};

function LegacyBlocks({ role }: { role: MessageRole }) {
    const { data, failed, retry } = useDashboardData<AccountBlockRecord[]>('/accounts/blocks');
    const [params, setParams] = useSearchParams();
    const reasonCode = params.get('reason_code');
    const filter = reasonCode && Object.hasOwn(reasons, reasonCode) ? reasonCode : '';
    if (!failed && !data?.length) return null;
    const visible = filter ? data?.filter((block) => block.reason_code === filter) : data;
    return (
        <section aria-label="両モード共通のブロック" className="space-y-2">
            <h2 className="px-1 font-bold">両モード共通のブロック</h2>
            {failed || !data ? (
                <ListLoadError retry={retry} />
            ) : (
                <div className="rounded-2xl border border-slate-200 bg-white px-4">
                    <p className="pt-4 pb-3 text-[13px] leading-5 text-slate-600">
                        以前の設定は両モードに適用されます。相手の名前や写真は表示されないため、解除前に理由と日時をご確認ください。
                    </p>
                    {(data.length > 1 || filter) && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                            {[
                                '',
                                ...Object.keys(reasons).filter(
                                    (code) => code === filter || data.some((block) => block.reason_code === code),
                                ),
                            ].map((code) => (
                                <button
                                    key={code}
                                    type="button"
                                    aria-pressed={code === filter}
                                    className="min-h-10 rounded-full bg-slate-100 px-3 text-xs font-semibold aria-pressed:bg-slate-800 aria-pressed:text-white"
                                    onClick={() => {
                                        const next = new URLSearchParams(params);
                                        if (code) next.set('reason_code', code);
                                        else next.delete('reason_code');
                                        setParams(next, { replace: true });
                                    }}
                                >
                                    {reasons[code] ?? 'すべて'}
                                </button>
                            ))}
                        </div>
                    )}
                    {visible?.length ? (
                        <ul className="divide-y divide-slate-100 border-t border-slate-100">
                            {visible.map((block) => {
                                const reason = block.reason_code
                                    ? (reasons[block.reason_code] ?? 'その他')
                                    : '理由未設定';
                                const date = formatJstDateTime(block.created_at);
                                return (
                                    <li key={block.id} className="flex items-center gap-2 py-4">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                <span className="font-semibold">{reason}</span>
                                                <BlockedBadge />
                                            </div>
                                            <time
                                                className="mt-1 block text-xs tabular-nums text-slate-600"
                                                dateTime={block.created_at}
                                            >
                                                {date}
                                            </time>
                                        </div>
                                        <UnblockButton
                                            role={role}
                                            label={reason + '（' + date + '）'}
                                            target={{ scope: 'legacy', id: block.id, onRemoved: retry }}
                                        />
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="py-4 text-sm text-slate-600">該当する設定はありません。</p>
                    )}
                </div>
            )}
        </section>
    );
}

export function BlocksPage({ role }: { role: MessageRole }) {
    usePageTitle('ブロック管理');
    return (
        <DashboardListLayout role={role} title="ブロック管理">
            <section
                className={
                    'rounded-2xl border p-4 ' +
                    (role === 'user'
                        ? 'border-[#ebddc9] bg-[#fffaf1] text-[#754e1d]'
                        : 'border-[#cfe6db] bg-[#f0faf4] text-[#185740]')
                }
            >
                <h2 className="flex items-center gap-2 font-bold">
                    <BookingIcon name="shield" />
                    ブロック中の制限
                </h2>
                <p className="mt-2 text-[13px] leading-[1.7] text-slate-700">
                    このモードでは、相手とのDM・予約チャットの送信と新規予約ができません。
                    {role === 'user'
                        ? '相手の空き枠やオンライン受付開始の通知も届きません。'
                        : '相手には空き枠やオンライン受付開始の通知も届きません。'}
                </p>
            </section>
            <RoleBlockList role={role} />
            <LegacyBlocks role={role} />
        </DashboardListLayout>
    );
}
