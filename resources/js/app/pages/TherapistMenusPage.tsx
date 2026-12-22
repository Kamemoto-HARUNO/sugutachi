import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { BookingIcon } from '../components/booking/BookingIcon';
import { MenuEditor, MenuOrder } from '../components/therapist/MenuEditor';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { apiRequest, unwrapData } from '../lib/api';
import { formatCurrency } from '../lib/discovery';
import { formatRejectionReason } from '../lib/therapist';
import type { ApiEnvelope, TherapistMenu, TherapistProfileRecord } from '../lib/types';

const container = 'mx-auto w-full max-w-[720px] px-4 sm:px-6';

export function TherapistMenusPage() {
    usePageTitle('メニュー');
    const [params] = useSearchParams();
    const fromOnboarding = params.get('from') === 'onboarding';
    const { token } = useAuth();
    const [profile, setProfile] = useState<TherapistProfileRecord | null>(null);
    const [editor, setEditor] = useState<'add' | 'order' | TherapistMenu | null>(null);
    const [message, setMessage] = useState('');
    const [failed, setFailed] = useState(false);
    const [loading, setLoading] = useState(true);

    const load = useCallback(
        async (signal?: AbortSignal) => {
            if (!token) return;
            setLoading(true);
            try {
                const data = unwrapData(
                    await apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist-profile', { token, signal }),
                );
                if (signal?.aborted) return;
                setProfile({ ...data, menus: [...data.menus].sort((a, b) => a.sort_order - b.sort_order) });
                setFailed(false);
            } catch {
                if (!signal?.aborted) setFailed(true);
            } finally {
                if (!signal?.aborted) setLoading(false);
            }
        },
        [token],
    );

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);

    const savedId = useRef<string | undefined>(undefined);
    useEffect(() => {
        if (!savedId.current || loading || failed) return;
        const button = document.getElementById('menu-' + savedId.current);
        savedId.current = undefined;
        button?.focus({ preventScroll: true });
        button?.scrollIntoView({ block: 'nearest' });
    }, [profile, loading, failed]);

    function finish(result?: string, publicId?: string) {
        savedId.current = publicId;
        setEditor(null);
        if (result) {
            setMessage(result);
            void load();
        }
    }
    function open(value: NonNullable<typeof editor>) {
        setMessage('');
        setEditor(value);
    }

    if (!profile && loading)
        return <LoadingScreen title="メニューを読み込み中" message="提供内容と料金を確認しています。" />;
    const menus = profile?.menus ?? [];
    const active = menus.filter((menu) => menu.is_active).length;
    const disabled = loading || failed;
    return (
        <main className="flex h-[calc(100dvh-var(--mode-bar-height,0px))] flex-col bg-[#f5f6f7] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="shrink-0 border-b border-slate-200 bg-white">
                <div className={container + ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center sm:min-h-17'}>
                    <Link
                        to={fromOnboarding ? '/therapist/onboarding' : '/therapist/dashboard'}
                        className="flex min-h-11 items-center gap-1 justify-self-start text-[13px] font-semibold hover:underline sm:text-sm"
                    >
                        <BookingIcon name="back" />
                        {fromOnboarding ? '公開準備' : 'マイページ'}
                    </Link>
                    <h1 className="text-base font-bold sm:text-lg">メニュー</h1>
                    {menus.length > 1 && (
                        <button
                            type="button"
                            disabled={disabled}
                            onClick={() => open('order')}
                            className="flex min-h-11 items-center gap-1 justify-self-end text-[13px] font-semibold hover:underline disabled:opacity-50 sm:text-sm"
                        >
                            <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                className="size-[18px]"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                            >
                                <path d="M7 20V4m-4 4 4-4 4 4m6-4v16m-4-4 4 4 4-4" />
                            </svg>
                            並び替え
                        </button>
                    )}
                </div>
            </header>
            <div className={container + ' shrink-0'}>
                {message && (
                    <p
                        role="status"
                        className="mt-4 flex items-center gap-2 rounded-xl bg-[#e6f3eb] p-3 text-sm font-semibold text-[#19543f]"
                    >
                        <BookingIcon name="check" />
                        {message}
                    </p>
                )}
                {failed && (
                    <div
                        role="alert"
                        className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
                    >
                        最新のメニューを取得できませんでした。
                        <button className="min-h-11 underline" disabled={loading} onClick={() => void load()}>
                            再読み込み
                        </button>
                    </div>
                )}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className={container + ' pb-4'}>
                    {profile && (
                        <>
                            {profile.rejected_reason_code && (
                                <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                                    差し戻し理由　{formatRejectionReason(profile.rejected_reason_code)}
                                </p>
                            )}
                            <div className="flex min-h-15 items-center justify-between gap-2 text-[13px] text-slate-600">
                                <p className="flex items-center gap-2">
                                    全{menus.length}件
                                    <span className="border-l border-slate-300 pl-2 font-semibold text-[#19543f]">
                                        公開 {active}件
                                    </span>
                                </p>
                                <Link
                                    className="flex min-h-11 items-center gap-1 font-medium hover:underline"
                                    to="/therapist/pricing"
                                >
                                    料金ルール
                                    <BookingIcon name="arrow" className="size-3.5" />
                                </Link>
                            </div>
                            {menus.length === 0 ? (
                                <div className="rounded-2xl border border-slate-200 bg-white px-4 py-12 text-center">
                                    <BookingIcon name="menu" className="mx-auto size-9 text-slate-400" />
                                    <h2 className="mt-4 font-bold">メニューを追加しましょう</h2>
                                    <p className="mx-auto mt-2 max-w-xs text-sm leading-6 text-slate-600">
                                        最短時間と60分あたりの料金を設定できます。無料の相談メニューも作れます。
                                    </p>
                                </div>
                            ) : (
                                <ul className="space-y-3">
                                    {menus.map((menu) => (
                                        <li key={menu.public_id}>
                                            <button
                                                type="button"
                                                id={'menu-' + menu.public_id}
                                                onClick={() => open(menu)}
                                                disabled={disabled}
                                                aria-label={menu.name + 'を編集'}
                                                className="block w-full scroll-my-3 rounded-2xl border border-slate-200 bg-white px-4 py-4 text-left hover:border-[#80b19b] focus-visible:outline-[#19543f] sm:px-5"
                                            >
                                                <div className="flex items-start justify-between gap-3">
                                                    <span className="flex flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                                                        <strong className="min-w-0 text-base">{menu.name}</strong>
                                                        <span
                                                            className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${menu.is_active ? 'bg-[#e6f3eb] text-[#21664e]' : 'bg-slate-100 text-slate-600'}`}
                                                        >
                                                            {menu.is_active ? '公開' : '非公開'}
                                                        </span>
                                                    </span>
                                                    <span className="flex shrink-0 items-center gap-1 pt-0.5 text-[13px] font-semibold text-slate-600">
                                                        編集
                                                        <BookingIcon name="arrow" className="size-3.5" />
                                                    </span>
                                                </div>
                                                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-slate-600">
                                                    <span className="flex items-center gap-1">
                                                        <BookingIcon name="clock" className="size-4" />
                                                        最短{' '}
                                                        <strong className="text-sm text-[#17202b]">
                                                            {menu.minimum_duration_minutes}分
                                                        </strong>
                                                    </span>
                                                    <span className="flex items-center gap-1.5">
                                                        {!menu.is_free && '60分料金'}
                                                        <strong className="text-[15px] tabular-nums text-[#17202b]">
                                                            {menu.is_free
                                                                ? '無料'
                                                                : formatCurrency(menu.hourly_rate_amount)}
                                                        </strong>
                                                    </span>
                                                </div>
                                                {menu.description && (
                                                    <span className="mt-1.5 line-clamp-2 text-[13px] leading-5 text-slate-500">
                                                        {menu.description}
                                                    </span>
                                                )}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    )}
                </div>
            </div>
            {profile && (
                <>
                    <div className="shrink-0 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                        <div className={container}>
                            <button
                                type="button"
                                disabled={disabled}
                                onClick={() => open('add')}
                                className="flex min-h-13 w-full items-center justify-center gap-2 rounded-xl bg-[#19543f] font-bold text-white hover:bg-[#103e2e] disabled:opacity-60"
                            >
                                <span aria-hidden="true" className="text-xl font-normal">
                                    ＋
                                </span>
                                メニューを追加
                            </button>
                        </div>
                    </div>
                    {editor === 'order' ? (
                        <MenuOrder menus={menus} finish={finish} />
                    ) : (
                        editor && (
                            <MenuEditor
                                menu={editor === 'add' ? null : editor}
                                menus={menus}
                                online={profile.is_online}
                                finish={finish}
                            />
                        )
                    )}
                </>
            )}
        </main>
    );
}
