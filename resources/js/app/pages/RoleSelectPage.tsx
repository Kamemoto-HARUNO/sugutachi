import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ModeCard } from '../components/account/ModeCard';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import {
    formatRoleLabel,
    getActiveRoles,
    getRoleDashboardPath,
    inferRoleFromPath,
    type RoleName,
} from '../lib/account';
import { requestMessage, useAuthReturn } from '../lib/authForm';
import { modes } from '../lib/registrationModes';

type MemberRole = (typeof modes)[number]['role'];

function returnPath(path: string | null) {
    if (!path || /[\u0000-\u001f]/.test(path)) return null;
    const url = new URL(path, window.location.origin);
    // Don't send the user back into a nested mode prompt or a sign-in flow.
    if (
        url.origin !== window.location.origin ||
        /^\/(?:\/|(?:role-select|(?:admin\/)?login|register|reset-password)(?:\/|$))/i.test(url.pathname)
    )
        return null;
    return url.pathname + url.search + url.hash;
}

export function RoleSelectPage() {
    const navigate = useNavigate();
    const location = useLocation();
    const [params] = useSearchParams();
    const { account, activeRole, addRole, logout, selectRole } = useAuth();
    const roles = getActiveRoles(account);
    const { returnTo } = useAuthReturn();
    const destination = returnPath(returnTo);
    const target = inferRoleFromPath(destination?.split(/[?#]/)[0]);
    const hint = params.get('add_role');
    const requested = hint === 'user' || hint === 'therapist' ? hint : target;
    const addable = modes.filter(({ role }) => !roles.includes(role));
    const adding = requested !== null && addable.some(({ role }) => role === requested);
    const title = adding ? 'モード追加' : 'モード選択';
    usePageTitle(title);

    useLayoutEffect(() => {
        // A menu link can change just the query string on the same page.
        if (adding) window.scrollTo(0, 0);
    }, [adding, requested]);

    const [pending, setPending] = useState<MemberRole | 'logout'>();
    const [error, setError] = useState<{ role: MemberRole; message: string }>();
    const submitting = useRef(false);
    const currentLocation = useRef<string | null>(location.key);
    useLayoutEffect(() => {
        currentLocation.current = location.key;
        setError(undefined);
        return () => {
            currentLocation.current = null;
        };
    }, [location.key]);

    function continuation(role: RoleName) {
        if (!destination || (target && target !== role)) return null;
        if (role === 'admin' && /^\/messages(?:[?#/]|$)/.test(destination)) return null;
        return destination;
    }

    function additionHelp(role: MemberRole) {
        const next = continuation(role);
        if (role === 'therapist') {
            return '追加後にプロフィールやメニューを設定して、予約の受付を始めましょう。';
        }
        if (next && /^\/(?:user\/)?therapists\/[^/?#]+\/?(?:[?#]|$)/.test(next)) {
            return '追加後は、見ていたタチキャストの詳細に戻って質問や予約ができます。';
        }
        return '追加すると、タチキャストへの質問や予約ができるようになります。';
    }

    function open(role: RoleName) {
        if (submitting.current) return;
        selectRole(role);
        navigate(continuation(role) ?? getRoleDashboardPath(role), { replace: true });
    }

    async function enable(role: MemberRole) {
        if (submitting.current) return;
        submitting.current = true;
        setPending(role);
        setError(undefined);
        try {
            // The provider activates the new role using the updated account from the server.
            const updated = await addRole(role);
            if (currentLocation.current !== location.key) return;
            if (!getActiveRoles(updated).includes(role)) throw new Error();
            const fallback = role === 'therapist' ? '/therapist/onboarding' : getRoleDashboardPath(role);
            navigate(continuation(role) ?? fallback, { replace: true });
        } catch (cause) {
            if (currentLocation.current === location.key) {
                setError({
                    role,
                    message: requestMessage(
                        cause,
                        'モードを追加できませんでした。通信状況を確認して、もう一度お試しください。',
                    ),
                });
            }
        } finally {
            submitting.current = false;
            setPending(undefined);
        }
    }

    const ordered =
        requested && roles.includes(requested) ? [requested, ...roles.filter((role) => role !== requested)] : roles;
    const home = activeRole ? getRoleDashboardPath(activeRole) : '/';
    const nextModes = requested
        ? [...addable].sort((a, b) => Number(b.role === requested) - Number(a.role === requested))
        : addable;
    const condensed = adding && roles.length === 1;
    const selection = roles.length ? (
        <div className={ordered.length === 1 ? 'mx-auto max-w-md' : 'grid gap-3 sm:grid-cols-2'}>
            {ordered.map((role) => {
                const label = formatRoleLabel(role);
                const current = activeRole === role;
                const action = continuation(role)
                    ? current
                        ? '元の画面に戻る'
                        : label + 'に切り替えて続ける'
                    : current
                      ? role === 'admin'
                          ? '管理画面へ'
                          : 'マイページへ'
                      : label + 'に切り替える';
                if (condensed) {
                    return (
                        <button
                            type="button"
                            key={role}
                            disabled={!!pending}
                            onClick={() => open(role)}
                            className="flex min-h-16 w-full items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-left font-bold"
                        >
                            <span>
                                <span className="mb-1 block text-xs font-medium text-slate-600">現在のモード</span>
                                {label}
                            </span>
                            <span className="flex items-center gap-1 text-[13px] font-semibold">
                                {action}
                                <BookingIcon name="arrow" className="size-4" />
                            </span>
                        </button>
                    );
                }
                return (
                    <ModeCard
                        key={role}
                        role={role}
                        current={current}
                        action={action}
                        disabled={!!pending}
                        onClick={() => open(role)}
                    />
                );
            })}
        </div>
    ) : null;

    const addition = nextModes.length ? (
        <div className={nextModes.length > 1 ? 'grid items-start gap-3 sm:grid-cols-2' : 'mx-auto max-w-md'}>
            {nextModes.map(({ role }) => (
                <ModeCard
                    key={role}
                    role={role}
                    disabled={!!pending}
                    onClick={() => enable(role)}
                    action={pending === role ? '追加中…' : formatRoleLabel(role) + 'モードを追加'}
                >
                    <p className="leading-6">{additionHelp(role)}</p>
                    {error?.role === role && (
                        <p role="alert" className="rounded-xl bg-rose-50 p-3 leading-5 text-rose-900">
                            {error.message}
                        </p>
                    )}
                </ModeCard>
            ))}
        </div>
    ) : null;

    return (
        <DashboardListLayout
            role={activeRole === 'therapist' ? 'therapist' : 'user'}
            title={title}
            back={{ to: home, label: !activeRole ? 'トップ' : activeRole === 'admin' ? '管理画面' : 'マイページ' }}
            action={
                <Link to="/help" className="flex min-h-11 items-center justify-self-end font-semibold hover:underline">
                    ヘルプ
                </Link>
            }
        >
            <div className={'mx-auto space-y-4 ' + (roles.length <= 1 && nextModes.length <= 1 ? 'max-w-md' : '')}>
                {adding && addition}
                {selection}
                {!adding && addition}
                <div className="flex items-start gap-2 px-1 text-[13px] leading-5 text-slate-600">
                    <BookingIcon name={addition ? 'shield' : 'refresh'} className="size-5" />
                    <p>
                        {addition
                            ? '同じアカウントで利用できます。本人確認の結果と電話番号は共通です。'
                            : '画面上部のモード名からも切り替えられます。'}
                    </p>
                </div>
                <button
                    type="button"
                    disabled={!!pending}
                    onClick={() => {
                        setPending('logout');
                        void logout().catch(() => setPending(undefined));
                    }}
                    className="mx-auto block min-h-11 px-4 text-[13px] font-semibold text-slate-600 underline underline-offset-4"
                >
                    {pending === 'logout' ? 'ログアウト中…' : 'ログアウト'}
                </button>
            </div>
        </DashboardListLayout>
    );
}
