import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { useNotifications } from '../hooks/useNotifications';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest } from '../lib/api';
import { sendTestPush } from '../lib/push';
import { formatJstDateTime } from '../lib/datetime';
import {
    formatNotificationTypeLabel,
    resolveNotificationPath,
} from '../lib/notifications';
import type { ApiEnvelope, AppNotificationRecord, NotificationListMeta } from '../lib/types';

type ReadFilter = 'all' | 'unread';

function filterButtonClass(isActive: boolean): string {
    return [
        'rounded-full px-4 py-2 text-sm font-semibold transition',
        isActive
            ? 'bg-[#17202b] text-white'
            : 'bg-[#f4ede3] text-[#516072] hover:bg-[#eadfce]',
    ].join(' ');
}

export function NotificationsPage() {
    const {account, activeRole} = useAuth();
    return <RoleNotificationsPage key={`${account?.public_id}:${activeRole}`} />;
}

function RoleNotificationsPage() {
    const { account, activeRole, token } = useAuth();
    const navigate = useNavigate();
    const {
        disablePushNotifications,
        enablePushNotifications,
        isPushConfigReady,
        isPushConfigured,
        isPushEnabled,
        isPushLoading,
        isPushSupported,
        pushPermission,
        refreshNotificationSummary,
    } = useNotifications();
    const loadSequence = useRef(0);
    const [notifications, setNotifications] = useState<AppNotificationRecord[]>([]);
    const [meta, setMeta] = useState<NotificationListMeta | null>(null);
    const [readFilter, setReadFilter] = useState<ReadFilter>('all');
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [isMarkingAllRead, setIsMarkingAllRead] = useState(false);
    const [markingId, setMarkingId] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);

    const [testingPush, setTestingPush] = useState(false);
    const [pushResult, setPushResult] = useState<{ ok: boolean; needsReset?: boolean; text: string } | null>(null);

    const needsPushReset = isPushEnabled && pushResult?.needsReset;

    usePageTitle('通知一覧');
    useToastOnMessage(error, 'error');
    useToastOnMessage(successMessage, 'success');

    const loadNotifications = useCallback(async (refresh = false) => {
        if (!token) {
            return;
        }

        const sequence = ++loadSequence.current;
        if (refresh) {
            setIsRefreshing(true);
        } else {
            setIsLoading(true);
        }

        try {
            const query = readFilter === 'unread'
                ? '/notifications?limit=100&read_status=unread'
                : '/notifications?limit=100';

            const payload = await apiRequest<{ data: AppNotificationRecord[]; meta?: NotificationListMeta }>(`${query}&role=${activeRole ?? ''}`, { token });

            if (sequence !== loadSequence.current) return;
            setNotifications(payload.data);
            setMeta(payload.meta ?? null);
            setError(null);
        } catch (requestError) {
            if (sequence !== loadSequence.current) return;
            const message = requestError instanceof ApiError
                ? requestError.message
                : '通知の取得に失敗しました。';

            setError(message);
        } finally {
            if (sequence === loadSequence.current) { setIsLoading(false); setIsRefreshing(false); }
        }
    }, [readFilter, token, activeRole]);

    useEffect(() => {
        void loadNotifications();
    }, [loadNotifications]);

    useEffect(() => {
        const refresh = () => { if (!document.hidden) void loadNotifications(true); };
        const timer = window.setInterval(refresh, 30_000);
        window.addEventListener('focus', refresh);
        window.addEventListener('booking-message-summary:refresh', refresh);
        return () => {
            window.clearInterval(timer);
            window.removeEventListener('focus', refresh);
            window.removeEventListener('booking-message-summary:refresh', refresh);
        };
    }, [loadNotifications]);

    const pushSummary = useMemo(() => {
        if (!isPushSupported) {
            return 'この端末やブラウザではプッシュ通知を利用できません。通知一覧で最新状況をご確認ください。';
        }

        if (isPushConfigReady && !isPushConfigured) {
            return 'プッシュ通知のサーバ設定はまだ準備中です。設定が完了するまで、最新状況はこの通知一覧でご確認ください。';
        }

        if (pushPermission === 'denied') {
            return 'プッシュ通知はブラウザまたは端末側で拒否されています。設定画面から通知を許可すると有効にできます。';
        }

        if (isPushConfigReady && !isPushEnabled && pushPermission === 'default') {
            return 'プッシュ通知を有効にすると、予約進行や運営からのお知らせを、この端末やブラウザにも届けられます。';
        }

        if (isPushEnabled) {
            return 'この端末は通知を受け取るように登録されています。テスト通知で実際に届くか確認できます。';
        }

        return 'プッシュ通知は現在オフです。必要な更新だけを端末へ受け取りたいときに有効化できます。';
    }, [isPushConfigReady, isPushConfigured, isPushEnabled, isPushSupported, pushPermission]);

    const unreadCount = meta?.unread_count ?? notifications.filter((notification) => !notification.is_read).length;

    const visibleNotifications = notifications;
    const pageSummary = notifications.length === 0
        ? (readFilter === 'unread' ? '未読の通知はありません。' : '新しい通知はありません。')
        : `未読 ${unreadCount}件を含む最新 ${notifications.length}件を表示しています。`;

    async function markNotificationRead(notification: AppNotificationRecord) {
        if (!token) return false;
        if (notification.is_read) return true;

        ++loadSequence.current;
        setMarkingId(notification.id);

        try {
            await apiRequest<ApiEnvelope<AppNotificationRecord>>(`/notifications/${notification.id}/read?role=${activeRole ?? ""}`, {
                method: 'POST',
                token,
            });

            setNotifications((current) => {
                const nextItems = current.map((item) => (
                    item.id === notification.id
                        ? {
                            ...item,
                            is_read: true,
                            status: 'read',
                            read_at: new Date().toISOString(),
                        }
                        : item
                ));

                return readFilter === 'unread'
                    ? nextItems.filter((item) => !item.is_read)
                    : nextItems;
            });
            setMeta((current) => current ? { ...current, unread_count: Math.max(0, current.unread_count - 1) } : current);
            await loadNotifications(true);
            await refreshNotificationSummary();
            return true;
        } catch (requestError) {
            const message = requestError instanceof ApiError
                ? requestError.message
                : '通知の既読更新に失敗しました。';

            setError(message);
            return false;
        } finally {
            setMarkingId(null);
        }
    }

    async function markAllRead() {
        if (!token || unreadCount === 0) {
            return;
        }

        setIsMarkingAllRead(true);

        try {
            await apiRequest<{ data: { updated_count: number; unread_count: number } }>(`/notifications/read-all?role=${activeRole ?? ""}`, {
                method: 'POST',
                token,
                body: { through_id: meta?.snapshot_id ?? 0 },
            });

            setNotifications((current) => readFilter === 'unread'
                ? []
                : current.map((item) => ({
                    ...item,
                    is_read: true,
                    status: 'read',
                    read_at: item.read_at ?? new Date().toISOString(),
                })));
            setMeta((current) => current ? { ...current, unread_count: 0 } : current);
            await loadNotifications(true);
            setSuccessMessage('表示対象の通知を既読にしました。');
            await refreshNotificationSummary();
        } catch (requestError) {
            const message = requestError instanceof ApiError
                ? requestError.message
                : '通知の一括既読に失敗しました。';

            setError(message);
        } finally {
            setIsMarkingAllRead(false);
        }
    }

    async function handleTestPush() {
        if (!token || testingPush || isPushLoading) return;
        setTestingPush(true);
        setPushResult(null);
        try {
            await sendTestPush(token);
            setPushResult({
                ok: true,
                text: '配信サービスが受け付けました。この端末に「すぐタチ テスト通知」が届くかご確認ください。',
            });
        } catch (error) {
            const needsReset = error instanceof ApiError && [409, 410].includes(error.status);
            let text = 'テスト通知の送信に失敗しました。時間をおいて再度お試しください。';
            if (error instanceof ApiError && error.status === 429) {
                text = 'テストは1分間に3回までです。少し待ってからお試しください。';
            } else if (needsReset) {
                text = 'この端末の通知登録を更新するため、プッシュ通知をいったん停止してから再度有効にしてください。';
            }
            setPushResult({ ok: false, needsReset, text });
        } finally {
            setTestingPush(false);
        }
    }

    async function handleEnablePush() {
        setPushResult(null);
        try {
            setError(null);
            setSuccessMessage(null);
            await enablePushNotifications();
            setSuccessMessage('プッシュ通知を有効にしました。');
        } catch (requestError) {
            setError(requestError instanceof Error ? requestError.message : 'プッシュ通知の有効化に失敗しました。');
        }
    }

    async function handleDisablePush() {
        setPushResult(null);
        try {
            setError(null);
            setSuccessMessage(null);
            await disablePushNotifications();
            setSuccessMessage('プッシュ通知を停止しました。');
        } catch (requestError) {
            setError(requestError instanceof Error ? requestError.message : 'プッシュ通知の停止に失敗しました。');
        }
    }

    if (isLoading) {
        return <LoadingScreen title="通知を読み込み中" message="未読件数と最新の通知をまとめています。" />;
    }

    return (
        <div className="space-y-6">
            <section className="rounded-[32px] border border-white/10 bg-[linear-gradient(120deg,rgba(23,32,43,0.96)_0%,rgba(31,45,61,0.94)_100%)] p-6 text-white shadow-[0_26px_60px_rgba(15,23,42,0.22)] sm:p-7">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
                    <div className="space-y-3">
                        <span className="text-xs font-semibold tracking-[0.18em] text-[#e8d5b2]">通知センター</span>
                        <div className="space-y-2">
                            <h1 className="text-[2rem] font-semibold leading-[1.4] text-white sm:text-[2.3rem]">通知一覧</h1>
                            <p className="max-w-3xl text-sm leading-7 text-slate-300">
                                現在の役割に届いた通知を確認できます。別の役割の通知は、役割を切り替えてご確認ください。
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        <span className="inline-flex items-center rounded-full border border-white/12 bg-white/8 px-4 py-2 text-sm font-semibold text-slate-100">
                            未読 {unreadCount}件
                        </span>
                        <button
                            type="button"
                            onClick={() => {
                                void loadNotifications(true);
                            }}
                            disabled={isRefreshing}
                            className="rounded-full border border-white/12 px-4 py-2 text-sm font-semibold text-slate-100 transition hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isRefreshing ? '更新中...' : '最新に更新'}
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                void markAllRead();
                            }}
                            disabled={isMarkingAllRead || unreadCount === 0}
                            className="rounded-full bg-[#e8d5b2] px-4 py-2 text-sm font-semibold text-[#17202b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isMarkingAllRead ? '既読にしています...' : 'すべて既読'}
                        </button>
                    </div>
                </div>
            </section>

            <section className="rounded-[32px] border border-[#e7dccd] bg-[#fffaf2] p-5 shadow-[0_18px_40px_rgba(23,32,43,0.06)] sm:p-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-semibold tracking-[0.14em] text-[#8f7a58]">プッシュ通知</span>
                            <span
                                className={[
                                    'inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold',
                                    isPushEnabled && !needsPushReset
                                        ? 'bg-emerald-100 text-emerald-700'
                                        : 'bg-[#f1e4cf] text-[#8f7a58]',
                                ].join(' ')}
                            >
                                {needsPushReset ? '再設定が必要' : isPushEnabled ? '有効' : 'オフ'}
                            </span>
                        </div>
                        <p className="max-w-3xl text-sm leading-7 text-[#516072]">{needsPushReset ? 'この端末の通知登録を確認できませんでした。' : pushSummary}</p>
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        {isPushEnabled ? (
                            <>
                                {!needsPushReset && (
                                    <button
                                        type="button"
                                        onClick={() => void handleTestPush()}
                                        disabled={isPushLoading || testingPush}
                                        className="min-h-11 w-full rounded-full bg-[#17202b] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 sm:w-auto"
                                    >
                                        {testingPush ? '送信しています…' : 'テスト通知を送る'}
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => void handleDisablePush()}
                                    disabled={isPushLoading || testingPush}
                                    className="min-h-11 w-full rounded-full border border-[#d8c7ae] px-4 py-2 text-sm font-semibold text-[#17202b] hover:bg-[#f1e4cf] disabled:opacity-60 sm:w-auto"
                                >
                                    {isPushLoading ? '停止しています...' : 'プッシュ通知を停止'}
                                </button>
                            </>
                        ) : (
                            <button
                                type="button"
                                onClick={() => {
                                    void handleEnablePush();
                                }}
                                disabled={isPushLoading || !isPushSupported || (isPushConfigReady && !isPushConfigured)}
                                className="rounded-full bg-[#17202b] px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isPushLoading ? '有効化しています...' : 'プッシュ通知を有効にする'}
                            </button>
                        )}
                    </div>
                </div>
                {isPushEnabled && pushResult && (
                    <p
                        role="status"
                        className={`mt-3 rounded-2xl px-4 py-3 text-sm leading-6 ${pushResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}
                    >
                        {pushResult.text}
                    </p>
                )}
            </section>

            <section className="rounded-[32px] border border-[#e7dccd] bg-[#f7f2e8] p-5 shadow-[0_18px_40px_rgba(23,32,43,0.06)] sm:p-6">
                <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="flex flex-col gap-3">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs font-semibold tracking-[0.14em] text-[#8f7a58]">表示条件</span>
                                <button type="button" onClick={() => setReadFilter('all')} className={filterButtonClass(readFilter === 'all')}>
                                    すべて
                                </button>
                                <button type="button" onClick={() => setReadFilter('unread')} className={filterButtonClass(readFilter === 'unread')}>
                                    未読のみ
                                </button>
                            </div>

                        </div>
                        <p className="text-sm text-[#5b6879]">{pageSummary}</p>
                    </div>
                </div>
            </section>

            {visibleNotifications.length === 0 ? (
                <section className="rounded-[32px] border border-dashed border-[#d9cbb6] bg-white/75 p-8 text-center shadow-[0_16px_35px_rgba(23,32,43,0.04)]">
                    <h2 className="text-lg font-semibold text-[#17202b]">表示できる通知はありません</h2>
                    <p className="mt-3 text-sm leading-7 text-[#5b6879]">
                        {notifications.length === 0
                            ? '予約の進行、公開条件の更新、返金結果などの通知はここにまとまります。'
                            : '現在の絞り込み条件に一致する通知はありません。'}
                    </p>
                </section>
            ) : (
                <section className="space-y-2">
                    {visibleNotifications.map((notification) => {
                        const targetPath = resolveNotificationPath(notification, account, activeRole);
                        return (
                            <button
                                key={notification.id}
                                type="button"
                                onClick={async () => {
                                    if (await markNotificationRead(notification)) {
                                        if (targetPath) navigate(targetPath);
                                    }
                                }}
                                disabled={markingId === notification.id}
                                className={[
                                    'w-full rounded-2xl border px-4 py-4 text-left transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b5894d] disabled:opacity-60 sm:px-5',
                                    notification.is_read ? 'border-[#e7dccd] bg-white hover:bg-[#faf7f1]' : 'border-[#ddcfb4] bg-[#fff8eb] hover:bg-[#fcf0da]',
                                ].join(' ')}
                            >
                                <span className="flex items-start gap-3">
                                    <span className={`mt-2 h-2 w-2 shrink-0 rounded-full ${notification.is_read ? 'bg-transparent' : 'bg-[#b5894d]'}`} aria-label={notification.is_read ? '既読' : '未読'} />
                                    <span className="min-w-0 flex-1 space-y-1.5">
                                        <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#7b8794]">
                                            <span>{formatNotificationTypeLabel(notification.notification_type)}</span>
                                            <span>{formatJstDateTime(notification.sent_at ?? notification.created_at, {
                                                month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit',
                                            }) ?? '時刻不明'}</span>
                                        </span>
                                        <span className="block text-sm font-semibold leading-6 text-[#17202b]">{notification.title}</span>
                                        <span className="block whitespace-pre-wrap break-words text-sm leading-6 text-[#516072]">{notification.body}</span>
                                    </span>
                                    {targetPath && <span aria-hidden="true" className="self-center text-lg text-[#8f7a58]">›</span>}
                                </span>
                            </button>
                        );
                    })}
                </section>
            )}
        </div>
    );
}
