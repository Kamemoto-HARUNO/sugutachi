import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { apiRequest } from '../../lib/api';
import { formatJstDateTime } from '../../lib/datetime';
import { onBlockChange, type DmParticipant, type MessageRole } from '../../lib/directMessages';
import { ListLoadError } from '../discovery/DashboardListLayout';
import { BlockedBadge } from './BlockedBadge';
import { ConversationActionIcon } from './ConversationActionIcon';
import { UnblockButton } from './UnblockButton';

type Block = { public_id: string; counterparty: DmParticipant; blocked_at: string };
type BlockPage = { data: Block[]; meta: { total: number; next_page: number | null } };

function Avatar({ person }: { person: DmParticipant }) {
    const [failed, setFailed] = useState(false);
    return (
        <span
            aria-hidden="true"
            className={
                'flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full font-bold ' +
                (person.role === 'user' ? 'bg-[#e6f2e9] text-[#21664e]' : 'bg-[#f3e5d1] text-[#6f4b26]')
            }
        >
            {person.avatar_url && !failed ? (
                <img
                    src={person.avatar_url}
                    alt=""
                    onError={() => setFailed(true)}
                    className="size-full object-cover"
                />
            ) : (
                Array.from(person.display_name)[0]
            )}
        </span>
    );
}

export function RoleBlockList({ role, compact = false }: { role: MessageRole; compact?: boolean }) {
    const { token } = useAuth();
    const [result, setResult] = useState<BlockPage>();
    const [request, setRequest] = useState({ page: 1 });
    const [failed, setFailed] = useState(false);
    const [loading, setLoading] = useState(true);
    const other = role === 'user' ? 'タチキャスト' : '利用者';
    useEffect(
        () =>
            onBlockChange(role, () => {
                setResult(undefined);
                setRequest({ page: 1 });
            }),
        [role],
    );
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        setFailed(false);
        setLoading(true);
        void apiRequest<BlockPage>('/' + role + '/relationships?page=' + request.page, { token, signal })
            .then((next) => {
                if (signal.aborted) return;
                setResult((previous) => {
                    if (!previous || request.page === 1) return next;
                    const rows = new Map(previous.data.map((row) => [row.public_id, row]));
                    for (const row of next.data) rows.set(row.public_id, row);
                    return { ...next, data: Array.from(rows.values()) };
                });
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            })
            .finally(() => {
                if (!signal.aborted) setLoading(false);
            });
        return () => controller.abort();
    }, [role, token, request]);
    const nextPage = result?.meta.next_page;
    return (
        <section aria-label={'ブロックしている' + other}>
            {!compact && (
                <div className="mb-2 flex items-center justify-between gap-2 px-1">
                    <h2 className="font-bold">ブロックしている{other}</h2>
                    {result && (
                        <span className="shrink-0 text-[13px] tabular-nums text-slate-600">
                            {(result.meta.total ?? result.data.length).toLocaleString('ja-JP')}人
                        </span>
                    )}
                </div>
            )}
            {result &&
                (result.data.length ? (
                    <ul
                        className={
                            'divide-y divide-slate-100 ' +
                            (compact ? '' : 'rounded-2xl border border-slate-200 bg-white px-3 sm:px-4')
                        }
                    >
                        {result.data.map(({ public_id, counterparty, blocked_at }) => (
                            <li key={public_id} className="flex items-center gap-2 py-4 sm:gap-3">
                                <Avatar person={counterparty} />
                                <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                        <span className="font-bold">{counterparty.display_name}</span>
                                        {!compact && <BlockedBadge />}
                                    </div>
                                    {!compact && (
                                        <time
                                            className="mt-1 block text-xs tabular-nums text-slate-600"
                                            dateTime={blocked_at}
                                        >
                                            {formatJstDateTime(blocked_at)}
                                        </time>
                                    )}
                                </div>
                                <UnblockButton
                                    role={role}
                                    label={counterparty.display_name}
                                    target={{ scope: 'role', relationshipId: public_id }}
                                />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p
                        className={
                            'text-slate-600 ' +
                            (compact
                                ? 'py-2 text-xs'
                                : 'rounded-2xl border border-slate-200 bg-white px-3 py-10 text-center text-[13px]')
                        }
                    >
                        このモードでブロック中の相手はいません。
                    </p>
                ))}
            {failed ? (
                <ListLoadError retry={() => setRequest({ ...request })} />
            ) : loading ? (
                <p role="status" className="py-5 text-center text-slate-600">
                    読み込み中…
                </p>
            ) : (
                nextPage && (
                    <button
                        type="button"
                        className="mt-2 min-h-11 w-full rounded-xl border border-slate-200 bg-white text-[13px] font-semibold hover:bg-slate-50"
                        onClick={() => setRequest({ page: nextPage })}
                    >
                        さらに表示
                    </button>
                )
            )}
        </section>
    );
}

export function RoleBlocks({ role }: { role: MessageRole }) {
    const counterpartyLabel = role === 'user' ? 'タチキャスト' : '利用者';
    return (
        <details className="group rounded-2xl border border-slate-200 bg-white">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2 rounded-2xl px-4 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b5894d] [&::-webkit-details-marker]:hidden">
                <span className="text-slate-500">
                    <ConversationActionIcon kind="block" />
                </span>
                <span className="min-w-0 flex-1">ブロックしている{counterpartyLabel}</span>
                <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-open:rotate-180"
                >
                    <path d="m6 9 6 6 6-6" />
                </svg>
            </summary>
            <div className="mx-4 border-t border-[#efe5d7] py-3">
                <RoleBlockList key={role} role={role} compact />
                <Link
                    to={'/' + role + '/blocks'}
                    className="flex min-h-11 items-center justify-center text-[13px] font-semibold text-slate-700 underline underline-offset-4"
                >
                    ブロック管理を開く
                </Link>
            </div>
        </details>
    );
}
