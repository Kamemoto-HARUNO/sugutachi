import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { NotificationList } from '../components/notifications/NotificationList';
import { PushSettings } from '../components/notifications/PushSettings';
import { useAuth } from '../hooks/useAuth';
import { useNotifications } from '../hooks/useNotifications';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { getRoleDashboardPath, sanitizeAppPath } from '../lib/account';
import { ApiError, apiRequest } from '../lib/api';
import { resolveNotificationPath } from '../lib/notifications';
import type { AppNotificationRecord, NotificationListMeta } from '../lib/types';

type Inbox = { data: AppNotificationRecord[]; meta: NotificationListMeta };
const container = 'mx-auto w-full max-w-[1060px] px-3 sm:px-6';

export function NotificationsPage() {
    const { account, activeRole, token } = useAuth();
    const { refreshNotificationSummary } = useNotifications();
    const { showError, showSuccess } = useToast();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const unreadOnly = params.get('read_status') === 'unread';
    const [inbox, setInbox] = useState<Inbox | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [pending, setPending] = useState<number | 'all' | null>(null);
    const request = useRef<AbortController | null>(null);
    const write = useRef<AbortController | null>(null);

    usePageTitle('通知一覧');

    const load = useCallback(async () => {
        if (!token || !activeRole || write.current) return;
        request.current?.abort();
        const controller = new AbortController();
        request.current = controller;
        const { signal } = controller;
        setRefreshing(true);
        try {
            const query = new URLSearchParams({ role: activeRole, limit: '100' });
            if (unreadOnly) query.set('read_status', 'unread');
            const result = await apiRequest<Inbox>(`/notifications?${query}`, { token, signal });
            if (signal.aborted) return;
            setInbox(result);
            setError(null);
        } catch (e) {
            if (!signal.aborted) setError(e instanceof ApiError ? e.message : '通知を取得できませんでした。');
        } finally {
            if (!signal.aborted) setRefreshing(false);
        }
    }, [token, activeRole, unreadOnly]);

    useEffect(() => {
        setInbox(null);
        setError(null);
        setPending(null);
        void load();
        const refresh = () => { if (!document.hidden && !write.current) void load(); };
        const timer = window.setInterval(refresh, 30_000);
        window.addEventListener('focus', refresh);
        window.addEventListener('booking-message-summary:refresh', refresh);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            request.current?.abort();
            write.current?.abort();
            write.current = null;
            window.clearInterval(timer);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('booking-message-summary:refresh', refresh);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, [load]);

    if (!activeRole) return null;
    if (activeRole !== 'admin' && params.get('support') === 'open') {
        return <Navigate to={`/${activeRole}/messages?tab=support`} replace />;
    }

    const unreadCount = inbox?.meta.unread_count ?? 0;
    function filter(unread: boolean) {
        if (write.current || unread === unreadOnly) return;
        const next = new URLSearchParams(params);
        if (unread) next.set('read_status', 'unread');
        else next.delete('read_status');
        setParams(next, { replace: true });
        window.scrollTo({ top: 0, behavior: 'instant' });
    }

    async function markRead(item?: AppNotificationRecord, path?: string | null) {
        if (!token || !activeRole || !inbox || write.current) return;
        if (item?.is_read) {
            if (path) navigate(path);
            return;
        }

        // Keep the cutoff from the list the user saw, even if another notice arrives.
        const through = inbox.meta.snapshot_id;
        if (!item && (!through || !unreadCount || !window.confirm(`この一覧の未読通知${unreadCount}件をすべて既読にしますか？`))) return;

        request.current?.abort();
        setRefreshing(false);
        const controller = new AbortController();
        write.current = controller;
        const { signal } = controller;
        setPending(item?.id ?? 'all');
        try {
            const action = item ? `${item.id}/read` : 'read-all';
            await apiRequest(`/notifications/${action}?role=${activeRole}`, {
                method: 'POST', token, signal, body: item ? undefined : { through_id: through },
            });
            if (signal.aborted) return;
            void refreshNotificationSummary();
            if (path) {
                navigate(path);
                return;
            }
            const data = inbox.data.map(row => {
                if (row.is_read || (item && item.id !== row.id)) return row;
                return { ...row, is_read: true, status: 'read', body: row.conversation_key ? '通知を確認しました。' : row.body };
            });
            setInbox({
                data: unreadOnly ? data.filter(row => !row.is_read) : data,
                meta: { ...inbox.meta, unread_count: item ? Math.max(0, unreadCount - 1) : 0 },
            });
            if (!item) showSuccess('通知をすべて既読にしました。');
        } catch (e) {
            if (!signal.aborted) showError(e instanceof ApiError ? e.message : '既読にできませんでした。');
        } finally {
            if (!signal.aborted) {
                write.current = null;
                setPending(null);
                if (!path) void load();
            }
        }
    }

    return (
        <main className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] pb-[calc(2rem+env(safe-area-inset-bottom))] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-30 border-b border-slate-200 bg-white">
                <div className={container}>
                    <div className="grid min-h-15 grid-cols-[1fr_auto_1fr] items-center px-1 sm:min-h-17">
                        <Link
                            to={getRoleDashboardPath(activeRole)}
                            className="flex min-h-11 items-center gap-1 justify-self-start text-[13px] font-semibold hover:underline sm:text-sm"
                        >
                            <BookingIcon name="back" />
                            {activeRole === 'admin' ? '運営管理' : 'マイページ'}
                        </Link>
                        <h1 className="text-base font-bold sm:text-lg">通知一覧</h1>
                        <button
                            type="button"
                            onClick={() => { void load(); void refreshNotificationSummary(); }}
                            disabled={refreshing || pending !== null}
                            className="flex min-h-11 items-center gap-1.5 justify-self-end text-sm font-semibold hover:underline disabled:opacity-60"
                        >
                            <BookingIcon name="refresh" className={refreshing ? 'size-4 motion-safe:animate-spin' : 'size-4'} />
                            {refreshing ? '更新中' : '更新'}
                        </button>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                        <div role="group" aria-label="通知の絞り込み" className="flex gap-4 sm:gap-7">
                            {[false, true].map(unread => (
                                <button
                                    key={String(unread)}
                                    type="button"
                                    aria-pressed={unread === unreadOnly}
                                    disabled={pending !== null}
                                    onClick={() => filter(unread)}
                                    className={`flex min-h-11 items-center gap-1.5 border-b-[3px] px-1 text-sm font-bold sm:px-3 ${
                                        unread === unreadOnly ? 'border-[#21664e] text-[#19543f]' : 'border-transparent text-slate-500 hover:text-slate-900'
                                    }`}
                                >
                                    {unread ? '未読' : 'すべて'}
                                    {unread && unreadCount > 0 && (
                                        <span className="rounded-full bg-[#ffe8e4] px-1.5 text-[11px] leading-5 text-[#ac3834]">
                                            {unreadCount > 99 ? '99+' : unreadCount}
                                        </span>
                                    )}
                                </button>
                            ))}
                        </div>
                        <button
                            type="button"
                            disabled={pending !== null || !unreadCount || !inbox?.meta.snapshot_id}
                            onClick={() => void markRead()}
                            className="flex min-h-11 shrink-0 items-center gap-1 px-1 text-[13px] font-semibold text-[#19543f] enabled:hover:underline disabled:text-slate-400"
                        >
                            <BookingIcon name="check" className="size-4" />
                            {pending === 'all' ? '処理中…' : 'すべて既読'}
                        </button>
                    </div>
                </div>
            </header>

            <div className={`${container} grid items-start gap-3 pt-3 sm:pt-5 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6`}>
                <div className="lg:col-start-2 lg:row-start-1">
                    <PushSettings />
                </div>
                <section aria-label={unreadOnly ? '未読の通知' : 'すべての通知'} aria-busy={refreshing} className="min-w-0 space-y-3 lg:col-start-1 lg:row-start-1">
                    {error && (
                        <div role="alert" className="flex flex-wrap items-center justify-between gap-x-3 rounded-2xl bg-rose-50 px-4 py-2 text-sm text-rose-900">
                            <span>{error}</span>
                            <button type="button" disabled={refreshing} onClick={() => void load()} className="min-h-11 font-bold underline">
                                再読み込み
                            </button>
                        </div>
                    )}
                    {!inbox && !error && <p role="status" className="py-12 text-center text-sm text-slate-600">通知を読み込み中…</p>}
                    {inbox && inbox.data.length === 0 && (
                        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center">
                            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-800">
                                <BookingIcon name={unreadOnly ? 'check' : 'bell'} className="size-7" />
                            </div>
                            <h2 className="font-bold">{unreadOnly ? '未読の通知はありません' : 'まだ通知はありません'}</h2>
                            {unreadOnly ? (
                                <button type="button" onClick={() => filter(false)} className="mt-3 min-h-11 rounded-xl border border-slate-200 px-5 text-sm font-semibold">
                                    すべての通知を見る
                                </button>
                            ) : (
                                <p className="mt-2 text-sm text-slate-600">新しい通知が届くと、ここに表示されます。</p>
                            )}
                        </div>
                    )}
                    {inbox && inbox.data.length > 0 && (
                        <NotificationList
                            items={inbox.data}
                            pending={pending}
                            pathFor={item => sanitizeAppPath(resolveNotificationPath(item, account, activeRole))}
                            onOpen={markRead}
                        />
                    )}
                    {inbox && inbox.data.length === inbox.meta.limit && (
                        <p className="text-center text-xs text-slate-500">最新の{inbox.meta.limit}件を表示しています</p>
                    )}
                </section>
            </div>
        </main>
    );
}
