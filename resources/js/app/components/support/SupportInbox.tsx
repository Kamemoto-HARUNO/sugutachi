import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useNotifications } from '../../hooks/useNotifications';
import type { MessageRole } from '../../lib/directMessages';
import { formatJstDateTime } from '../../lib/datetime';
import { fetchSupportTickets, formatSupportCategory, supportTicketRefreshEvent } from '../../lib/supportTickets';
import type { SupportTicketRecord } from '../../lib/types';
import { BookingIcon } from '../booking/BookingIcon';

export function SupportMark() {
    return (
        <span
            aria-hidden="true"
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-[#17202b] text-[#f5d99e]"
        >
            <BookingIcon name="shield" className="size-7" />
        </span>
    );
}

export function SupportInbox({ role }: { role: MessageRole }) {
    const { token } = useAuth();
    const { pathname } = useLocation();
    const { refreshNotificationSummary } = useNotifications();
    const [tickets, setTickets] = useState<SupportTicketRecord[] | null>(null);
    const [failed, setFailed] = useState(false);
    const [revision, setRevision] = useState(0);
    const panel = useRef<HTMLElement>(null);
    useEffect(() => {
        if (!token) return;
        let request: AbortController | undefined;
        let lastCount: number | undefined;
        const load = () => {
            if (document.hidden || !panel.current?.getClientRects().length) return;
            request?.abort();
            const controller = new AbortController();
            request = controller;
            void fetchSupportTickets(token, role, controller.signal)
                .then((data) => {
                    if (controller.signal.aborted) return;
                    setTickets(data);
                    setFailed(false);
                    const count = data.reduce((n, t) => n + t.unread_count, 0);
                    if (count !== lastCount) void refreshNotificationSummary();
                    lastCount = count;
                })
                .catch(() => {
                    if (!controller.signal.aborted) setFailed(true);
                });
        };
        const visible = new ResizeObserver(() => {
            if (!request) load();
        });
        if (panel.current) visible.observe(panel.current);
        load();
        const timer = window.setInterval(() => {
            if (!request || !panel.current?.offsetWidth) return;
            load();
        }, 10000);
        window.addEventListener(supportTicketRefreshEvent, load);
        document.addEventListener('visibilitychange', load);
        return () => {
            visible.disconnect();
            request?.abort();
            clearInterval(timer);
            window.removeEventListener(supportTicketRefreshEvent, load);
            document.removeEventListener('visibilitychange', load);
        };
    }, [role, token, pathname, revision, refreshNotificationSummary]);
    return (
        <section ref={panel} aria-label="運営サポート">
            <div className="flex items-center justify-between gap-2 px-4 pt-2">
                <h3 className="font-bold">運営サポート</h3>
                <Link
                    to={'/' + role + '/messages/support/new'}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full bg-[#17202b] px-4 text-[13px] font-bold text-white"
                >
                    ＋ 新規問い合わせ
                </Link>
            </div>
            <p className="flex items-center justify-between px-4 text-xs text-slate-600">
                {role === 'user' ? '利用者' : 'タチキャスト'}としての問い合わせ
                <Link to="/help" className="flex min-h-11 items-center font-semibold text-[#885b19] underline">
                    よくある質問
                </Link>
            </p>
            {failed ? (
                <p role="alert" className="p-4 text-sm">
                    更新できませんでした。
                    <button onClick={() => setRevision((v) => v + 1)} className="min-h-11 underline">
                        再読み込み
                    </button>
                </p>
            ) : !tickets ? (
                <p role="status" className="p-4 text-sm">
                    読み込み中…
                </p>
            ) : (
                !tickets.length && (
                    <p className="mx-4 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
                        まだ問い合わせはありません。困ったときは「新規問い合わせ」から運営に相談できます。
                    </p>
                )
            )}
            {tickets?.map((t) => {
                const path = '/' + role + '/messages/support/' + t.public_id;
                const open = t.status === 'open';
                return (
                    <Link
                        key={t.public_id}
                        to={path}
                        aria-current={pathname === path ? 'page' : undefined}
                        className={
                            'flex items-start gap-3 border-t border-l-2 border-t-slate-100 px-4 py-4 ' +
                            (pathname === path
                                ? 'border-l-[#b5894d] bg-[#faf5ee]'
                                : 'border-l-transparent hover:bg-slate-50')
                        }
                    >
                        <SupportMark />
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                                <span
                                    className={
                                        'rounded-md px-2 py-0.5 text-[11px] font-bold ' +
                                        (open ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600')
                                    }
                                >
                                    {open ? '対応中' : '完了'}
                                </span>
                                <span className="truncate text-xs text-slate-500">
                                    {formatSupportCategory(t.category)}
                                </span>
                                <time className="ml-auto shrink-0 text-[11px] text-slate-500">
                                    {formatJstDateTime(t.last_message_at ?? t.created_at, {
                                        month: 'numeric',
                                        day: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    })}
                                </time>
                            </div>
                            <div className="mt-1 flex items-center gap-2">
                                <span className="truncate text-[15px] font-bold">{t.title}</span>
                                {t.unread_count > 0 && (
                                    <span
                                        className="ml-auto shrink-0 rounded-full bg-[#af4242] px-2 text-xs font-bold leading-5 text-white"
                                        aria-label={'未読' + t.unread_count + '件'}
                                    >
                                        {t.unread_count}
                                    </span>
                                )}
                            </div>
                            <p className="mt-0.5 truncate text-sm text-slate-600">{t.last_message_excerpt}</p>
                        </div>
                    </Link>
                );
            })}
        </section>
    );
}
