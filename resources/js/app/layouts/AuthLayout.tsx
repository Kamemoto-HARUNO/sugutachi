import { Link, Outlet } from 'react-router-dom';
import { BrandMark } from '../components/brand/BrandMark';
import { publicNavItems } from '../lib/navigation';

export function AuthLayout() {
    return (
        <div className="min-h-dvh bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex min-h-15 max-w-5xl items-center justify-between px-5 sm:min-h-17 sm:px-8">
                    <BrandMark compact />
                    <Link
                        to="/help"
                        className="flex min-h-11 items-center gap-1.5 font-semibold text-slate-600 hover:text-[#21664e]"
                    >
                        <svg
                            viewBox="0 0 24 24"
                            className="size-[18px]"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            aria-hidden="true"
                        >
                            <circle cx="12" cy="12" r="9.5" />
                            <path d="M9 9a3 3 0 1 1 4.5 2.6Q12 12.3 12 14m0 3v.1" />
                        </svg>
                        ヘルプ
                    </Link>
                </div>
            </header>
            <main className="mx-auto max-w-[520px] px-3 pt-4 sm:px-5 sm:pt-10">
                <section className="rounded-2xl border border-slate-200 bg-white px-4 py-5 shadow-sm sm:rounded-3xl sm:p-8">
                    <Outlet />
                </section>
            </main>
            <footer className="mx-auto max-w-xl px-4 pt-5 pb-9">
                <nav
                    aria-label="関連ページ"
                    className="mx-auto grid max-w-xs grid-cols-3 text-xs text-slate-600 sm:flex sm:max-w-none sm:justify-center sm:gap-x-5"
                >
                    {publicNavItems
                        .filter(({ to }) => to !== '/help')
                        .map(({ to, label }) => (
                            <Link
                                key={to}
                                to={to}
                                className="flex min-h-10 items-center justify-center hover:underline"
                            >
                                {label}
                            </Link>
                        ))}
                </nav>
            </footer>
        </div>
    );
}
