import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BookingFlowSteps } from '../components/booking/BookingFlowSteps';
export function BookingFlowLayout({
    title,
    back,
    backLabel,
    children,
    actions,
    step,
    extra,
}: {
    title: string;
    back: string;
    backLabel: string;
    children: ReactNode;
    actions?: ReactNode;
    step?: 1 | 2 | 3;
    extra?: ReactNode;
}) {
    return (
        <main className="min-h-screen bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-20 border-b border-slate-200 bg-white">
                <div className="mx-auto flex min-h-14 max-w-2xl items-center gap-2 px-4">
                    <Link
                        to={back}
                        aria-label={backLabel}
                        className="-ml-3 grid size-11 shrink-0 place-items-center rounded-full hover:bg-slate-100"
                    >
                        <BookingIcon name="back" className="size-5" />
                    </Link>
                    <h1 className="flex-1 text-lg font-bold">{title}</h1>
                    {extra}
                </div>
            </header>
            <div
                className={
                    'mx-auto max-w-2xl space-y-3.5 px-3 pt-4 sm:px-4 ' +
                    (actions ? 'pb-[calc(10rem+env(safe-area-inset-bottom))]' : 'pb-12')
                }
            >
                {step && <BookingFlowSteps step={step} />}
                {children}
            </div>
            {actions && (
                <footer className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                    <div className="mx-auto max-w-2xl space-y-2 px-4">{actions}</div>
                </footer>
            )}
        </main>
    );
}
