import { useMemo, useRef } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { PublicHeaderBar, type PublicHeaderAction } from '../components/public/PublicHeaderBar';
import { getMyPageEntryPath } from '../lib/account';
import { publicNavItems } from '../lib/navigation';
import { useAuth } from '../hooks/useAuth';
import type { BlogPositions } from '../hooks/useBlogPosition';

export function PublicLayout() {
    const { account, activeRole, isAuthenticated } = useAuth();
    const location = useLocation();
    const positions = useRef<BlogPositions>(new Map());
    const returnTo = location.pathname + location.search + location.hash;
    const loginPath = location.pathname === '/login' ? '/login' : `/login?return_to=${encodeURIComponent(returnTo)}`;
    const registerPath =
        location.pathname === '/register' ? '/register' : `/register?return_to=${encodeURIComponent(returnTo)}`;
    const myPagePath = getMyPageEntryPath(account, activeRole);
    const headerActions = useMemo<PublicHeaderAction[]>(() => {
        if (isAuthenticated) {
            return [
                {
                    label: 'マイページ',
                    to: myPagePath,
                    icon: 'mypage',
                },
            ];
        }

        return [
            {
                label: 'ログイン',
                to: loginPath,
                icon: 'login',
            },
            {
                label: '会員登録',
                to: registerPath,
                variant: 'secondary',
                icon: 'register',
            },
        ];
    }, [isAuthenticated, loginPath, myPagePath, registerPath]);

    return (
        <div className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="bg-[#17202b] text-white">
                <div className="mx-auto max-w-5xl px-4 py-3 sm:px-8 sm:py-4">
                    <PublicHeaderBar actions={headerActions} />
                </div>
            </header>
            <main className="mx-auto max-w-5xl px-3 pb-7 sm:px-8">
                <Outlet context={positions.current} />
            </main>
            <footer className="mx-auto max-w-5xl px-4 pb-8 sm:px-8">
                <nav
                    aria-label="関連ページ"
                    className="flex flex-wrap justify-center gap-x-5 border-t border-slate-200 pt-2 text-xs text-slate-600"
                >
                    {publicNavItems.map(({ to, label }) => (
                        <Link key={to} to={to} className="flex min-h-11 items-center hover:underline">
                            {label}
                        </Link>
                    ))}
                </nav>
            </footer>
        </div>
    );
}
