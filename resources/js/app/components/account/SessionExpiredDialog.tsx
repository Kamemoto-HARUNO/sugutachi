import { useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePageTitle } from '../../hooks/usePageTitle';
import { inferRoleFromPath } from '../../lib/account';
import { BookingIcon } from '../booking/BookingIcon';

export function SessionExpiredDialog({ accountId, onLeave }: { accountId: string; onLeave: () => void }) {
    const dialog = useRef<HTMLDialogElement>(null);
    const location = useLocation();
    const origin = useRef(location).current;
    const navigate = useNavigate();
    usePageTitle('再ログイン');

    useLayoutEffect(() => {
        const element = dialog.current!;
        element.showModal();
        return () => element.close();
    }, []);

    // Keep the protected page unmounted until the router has actually changed locations.
    useLayoutEffect(() => {
        if (location.key !== origin.key) onLeave();
    }, [location.key, origin.key, onLeave]);

    function signIn() {
        const login = inferRoleFromPath(origin.pathname) === 'admin' ? '/admin/login' : '/login';
        navigate(login, {
            replace: true,
            state: { from: origin.pathname + origin.search + origin.hash, expiredFor: accountId },
        });
    }

    return (
        <main className="min-h-dvh bg-slate-100">
            <dialog
                ref={dialog}
                aria-labelledby="expiry-title"
                aria-describedby="expiry-message"
                onCancel={(event) => {
                    event.preventDefault();
                    signIn();
                }}
                className="fixed inset-0 m-auto w-[calc(100%-2rem)] max-w-sm rounded-3xl bg-white px-5 py-6 text-center text-[#17202b] shadow-xl backdrop:bg-slate-900/45 sm:px-7"
            >
                <div className="mx-auto grid size-14 place-items-center rounded-full bg-[#e3f2eb] text-[#21664e]">
                    <BookingIcon name="clock" className="size-7" />
                </div>
                <h1 id="expiry-title" className="mt-4 text-lg font-bold leading-7">
                    <span className="inline-block">ログインの有効期限が</span><span className="inline-block">切れました</span>
                </h1>
                <p id="expiry-message" className="mt-2 text-sm leading-6 text-slate-600">
                    引き続きご利用いただくには、<br />もう一度ログインしてください。
                </p>
                <button
                    type="button"
                    onClick={signIn}
                    className="mt-5 min-h-12 w-full rounded-xl bg-[#21664e] px-4 text-[15px] font-bold text-white hover:bg-[#184d3c] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#21664e]"
                >
                    再ログインする
                </button>
            </dialog>
        </main>
    );
}
