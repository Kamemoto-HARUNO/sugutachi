import { useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { useNotifications } from '../../hooks/useNotifications';
import { useToast } from '../../hooks/useToast';
import { ApiError } from '../../lib/api';
import { sendTestPush } from '../../lib/push';
import { BookingIcon } from '../booking/BookingIcon';

export function PushSettings() {
    const { token } = useAuth();
    const { showError, showSuccess } = useToast();
    const [expanded, setExpanded] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
    const {
        disablePushNotifications,
        enablePushNotifications,
        isPushConfigReady,
        isPushConfigured,
        isPushEnabled,
        isPushLoading,
        isPushSupported,
        pushPermission,
    } = useNotifications();
    const [testingPush, setTestingPush] = useState(false);
    const [pushResult, setPushResult] = useState<{ ok: boolean; needsReset?: boolean; text: string } | null>(null);

    const needsPushReset = isPushEnabled && pushResult?.needsReset;

    const unavailable = !isPushSupported || !isPushConfigured || pushPermission === 'denied';
    function describePush() {
        if (!isPushSupported) return ['非対応', 'このブラウザではプッシュ通知を利用できません。'];
        if (!isPushConfigReady) return ['確認中', 'この端末の通知設定を確認しています。'];
        if (!isPushConfigured) return ['準備中', '現在はこの一覧で通知をご確認ください。'];
        if (pushPermission === 'denied') return ['許可が必要', '端末またはブラウザの設定で、すぐタチの通知を許可してください。'];
        if (needsPushReset) return ['再設定が必要', 'この端末の通知登録を確認できませんでした。'];
        if (isPushEnabled) return ['オン', 'この端末に通知が届くか、テスト通知で確認できます。'];
        return ['オフ', '予約やメッセージなどの新着を、この端末で受け取れます。'];
    }
    const [status, summary] = describePush();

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

    async function togglePush() {
        setPushResult(null);
        try {
            if (isPushEnabled) await disablePushNotifications();
            else await enablePushNotifications();
            showSuccess(isPushEnabled ? 'プッシュ通知を停止しました。' : 'プッシュ通知を有効にしました。');
        } catch (error) {
            showError(error instanceof Error ? error.message : 'プッシュ通知の設定に失敗しました。');
        }
    }

    return (
        <aside className="rounded-2xl border border-slate-200 bg-white">
            <button
                type="button"
                aria-expanded={expanded}
                aria-controls="push-settings"
                onClick={() => setExpanded(!expanded)}
                className="flex min-h-12 w-full items-center gap-2 rounded-2xl px-4 py-2 text-sm font-semibold hover:bg-slate-50"
            >
                <BookingIcon name="bell" className="size-[18px] text-slate-600" />
                プッシュ通知
                <span className={`ml-auto rounded-full px-2.5 py-1 text-xs ${
                    needsPushReset || pushPermission === 'denied' ? 'bg-amber-50 text-amber-800'
                        : isPushEnabled ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'
                }`}>{status}</span>
                <BookingIcon name="arrow" className={`size-4 text-slate-500 ${expanded ? '-rotate-90' : 'rotate-90'}`} />
            </button>
            <div id="push-settings" hidden={!expanded} className="px-4 pb-4 text-sm leading-6 text-slate-600">
                <p>{summary}</p>
                {isPushEnabled && !needsPushReset && (
                    <button
                        type="button"
                        onClick={() => void handleTestPush()}
                        disabled={isPushLoading || testingPush}
                        className="mt-3 min-h-11 w-full rounded-xl bg-[#17202b] px-3 font-semibold text-white hover:bg-slate-700 disabled:opacity-60"
                    >
                        {testingPush ? '送信しています…' : 'テスト通知を送る'}
                    </button>
                )}
                {isPushEnabled && pushResult && (
                    <p role="status" className={`mt-3 rounded-xl p-3 ${pushResult.ok ? 'bg-emerald-50 text-emerald-900' : 'bg-rose-50 text-rose-900'}`}>
                        {pushResult.text}
                    </p>
                )}
                {(isPushEnabled || (isPushConfigReady && !unavailable)) && (
                    <button
                        type="button"
                        onClick={() => void togglePush()}
                        disabled={isPushLoading || testingPush}
                        className={`mt-3 min-h-11 w-full rounded-xl px-3 font-semibold disabled:opacity-60 ${
                            isPushEnabled ? 'border border-slate-200 hover:bg-slate-50' : 'bg-[#17202b] text-white hover:bg-slate-700'
                        }`}
                    >
                        {isPushLoading ? '設定中…' : isPushEnabled ? 'プッシュ通知を停止' : 'プッシュ通知を有効にする'}
                    </button>
                )}
            </div>
        </aside>
    );
}
