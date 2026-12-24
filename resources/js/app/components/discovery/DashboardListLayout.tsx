import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookingIcon } from '../booking/BookingIcon';

export function DashboardListLayout({
    role,
    title,
    back,
    action,
    footer,
    children,
}: {
    role: 'user' | 'therapist';
    title: ReactNode;
    back?: { to: string; label: string; state?: unknown };
    action?: ReactNode;
    footer?: ReactNode;
    children: ReactNode;
}) {
    const container = role === 'user' ? 'mx-auto max-w-3xl' : 'mx-auto max-w-2xl';
    return (
        <div className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header @container sticky z-20 border-b border-slate-200 bg-white">
                <div
                    className={
                        container +
                        ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 text-[13px] font-semibold sm:px-4 sm:text-sm'
                    }
                >
                    <Link
                        to={back?.to ?? '/' + role + '/dashboard'}
                        state={back?.state}
                        aria-label={(back?.label ?? 'マイページ') + 'に戻る'}
                        className="flex min-h-11 min-w-[44px] items-center gap-1 justify-self-start hover:underline"
                    >
                        <BookingIcon name="back" />
                        <span className="hidden @min-[22.5rem]:inline">{back?.label ?? 'マイページ'}</span>
                    </Link>
                    <h1 className="text-center text-base font-bold text-balance sm:text-lg">{title}</h1>
                    {action}
                </div>
            </header>
            <main className={container + ' space-y-4 px-3 pt-4 sm:px-4 ' + (footer ? 'pb-4' : 'pb-28')}>
                {children}
            </main>
            {footer && (
                <footer className="sticky bottom-0 z-10 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                    <div className={container + ' px-3 sm:px-4'}>{footer}</div>
                </footer>
            )}
        </div>
    );
}

export function ListLoadError({ retry }: { retry: () => void }) {
    return (
        <div role="alert" className="rounded-2xl border border-slate-200 bg-white p-5 text-center @max-[16rem]:p-[14px]">
            <p>読み込めませんでした。通信状況をご確認ください。</p>
            <button
                type="button"
                onClick={retry}
                className="mt-2 min-h-11 px-4 font-semibold underline underline-offset-4 @max-[16rem]:px-[8px]"
            >
                再読み込み
            </button>
        </div>
    );
}
