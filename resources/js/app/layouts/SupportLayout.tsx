import { useState, useRef, type MutableRefObject } from 'react';
import { useGuestInquiry } from '../lib/guestInquiry';
import { Link, Outlet, useMatch, useSearchParams } from 'react-router-dom';
import { BrandMark } from '../components/brand/BrandMark';
import { BookingIcon } from '../components/booking/BookingIcon';
import { useAuth } from '../hooks/useAuth';
import { getMyPageEntryPath } from '../lib/account';
import { inquiryCategory } from '../lib/supportTickets';
import { publicNavItems } from '../lib/navigation';

export type HelpState = {
    query: string;
    category: string;
    open: string[];
};
export type HelpContext = {
    filters: HelpState;
    setFilters: React.Dispatch<React.SetStateAction<HelpState>>;
    scroll: MutableRefObject<number>;
};

export function SupportLayout() {
    const { account, activeRole, isAuthenticated } = useAuth();
    const help = useMatch('/help');
    const [params] = useSearchParams();
    const [filters, setFilters] = useState<HelpState>({ query: '', category: '', open: [] });
    const scroll = useRef(0);
    const requested = inquiryCategory(params.get('category'));
    const guest = useGuestInquiry(requested);
    const category = isAuthenticated ? requested : guest.category;
    const contact = inquiryCategory(filters.category);
    const returnTo = encodeURIComponent(help ? '/help' : '/contact' + (category ? '?category=' + category : ''));

    return (
        <div className="@container min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="border-b border-slate-200 bg-white">
                <div className="mx-auto flex min-h-[60px] max-w-5xl items-center justify-between gap-2 px-4 @max-[18rem]:px-[12px] sm:min-h-17 sm:px-8">
                    <BrandMark compact />
                    <Link
                        to={help ? (contact ? '/contact?category=' + contact : '/contact') : '/help'}
                        className="flex min-h-[44px] items-center gap-1.5 @max-[18rem]:text-[18px] font-semibold text-slate-700 hover:underline"
                    >
                        <BookingIcon name={help ? 'support' : 'back'} className="size-5 @max-[18rem]:hidden" />
                        {help ? 'お問い合わせ' : 'ヘルプ'}
                    </Link>
                </div>
            </header>
            <main className="mx-auto max-w-2xl px-[12px] pt-4 sm:px-6 sm:pt-8">
                <Outlet context={{ filters, setFilters, scroll } satisfies HelpContext} />
            </main>
            <footer className="mx-auto max-w-2xl px-4 pt-4 pb-8 text-center text-slate-600">
                <div className="flex flex-wrap justify-center gap-x-6 font-semibold">
                    {isAuthenticated ? (
                        <Link className="py-3 hover:underline" to={getMyPageEntryPath(account, activeRole)}>
                            {activeRole === 'admin' ? '管理画面' : 'マイページ'}へ
                        </Link>
                    ) : (
                        <>
                            <Link className="py-3 hover:underline" to={'/login?return_to=' + returnTo}>
                                ログイン
                            </Link>
                            <Link className="py-3 hover:underline" to={'/register?return_to=' + returnTo}>
                                会員登録
                            </Link>
                        </>
                    )}
                </div>
                <nav
                    aria-label="関連ページ"
                    className="mx-auto mt-2 grid max-w-xs grid-cols-3 @max-[18rem]:grid-cols-2 border-t border-slate-200 pt-2 text-xs sm:flex sm:max-w-none sm:justify-center sm:gap-x-5"
                >
                    {publicNavItems
                        .filter(({ to }) => to !== '/help')
                        .map(({ to, label }) => (
                            <Link
                                key={to}
                                to={to}
                                className="flex min-h-11 items-center justify-center hover:underline"
                            >
                                {label}
                            </Link>
                        ))}
                </nav>
            </footer>
        </div>
    );
}
