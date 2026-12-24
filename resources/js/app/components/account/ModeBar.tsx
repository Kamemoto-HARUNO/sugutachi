import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useModeDestination } from '../../hooks/useModeDestination';
import { useNotifications } from '../../hooks/useNotifications';
import { UnreadBadge } from '../navigation/UnreadBadge';
import { useConfirmPageLeave } from '../../providers/PageLeaveProvider';
import { useAuth } from '../../hooks/useAuth';
import {
    formatRoleLabel,
    getActiveRoles,
    getRoleDashboardPath,
    inferRoleFromPath,
    type RoleName,
} from '../../lib/account';

export function ModeBar() {
    const { account, activeRole, isAuthenticated, selectRole, addingRole } = useAuth();
    const { unreadByRole, refreshNotificationSummary } = useNotifications();
    const location = useLocation();
    const navigate = useNavigate();
    const confirmLeave = useConfirmPageLeave();
    const { selecting, requested, destination, continuation } = useModeDestination();
    const bar = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const menu = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const visible = isAuthenticated && activeRole !== null;
    useLayoutEffect(() => {
        const element = bar.current;
        if (!element) return;
        const measure = () => {
            document.documentElement.style.setProperty(
                '--mode-bar-height',
                element.getBoundingClientRect().height + 'px',
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => {
            observer.disconnect();
            document.documentElement.style.removeProperty('--mode-bar-height');
        };
    }, [visible]);
    useEffect(() => setOpen(false), [location.pathname, location.search, activeRole]);
    useEffect(() => {
        if (!open) return;
        const outside = (event: PointerEvent) => {
            if (!menu.current?.contains(event.target as Node)) setOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setOpen(false);
                trigger.current?.focus();
            }
        };
        document.addEventListener('pointerdown', outside);
        document.addEventListener('keydown', escape);
        return () => {
            document.removeEventListener('pointerdown', outside);
            document.removeEventListener('keydown', escape);
        };
    }, [open]);
    if (!visible) return null;
    const roles = getActiveRoles(account);
    // Keep router state out of the URL when the original link was supplied via state.from.
    const returnPath = selecting
        ? new URLSearchParams(location.search).has('return_to')
            ? destination
            : null
        : location.pathname + location.search + location.hash;
    const returnTo = returnPath ? '&return_to=' + encodeURIComponent(returnPath) : '';
    function switchMode(next: RoleName) {
        if (next === activeRole) {
            setOpen(false);
            return;
        }
        if (!confirmLeave()) return;
        const routeRole = inferRoleFromPath(location.pathname);
        const messages = /\/(messages|direct-messages)(\/|$)/.test(location.pathname);
        const support =
            location.pathname.includes('/messages/support/') ||
            (location.pathname.endsWith('/messages') && new URLSearchParams(location.search).get('tab') === 'support');
        selectRole(next);
        setOpen(false);
        if (selecting) {
            navigate(continuation(next) ?? getRoleDashboardPath(next), { replace: true });
            return;
        }
        // A protected page is already at its destination when displaying the switch prompt.
        if (routeRole === next) return;
        // Public browsing stays on the same page; role-specific tasks go to a safe entry.
        if (routeRole && location.pathname !== '/user/therapists') {
            if (location.pathname.endsWith('/notifications')) {
                navigate(`/${next}/notifications`);
            } else if (messages && next !== 'admin') {
                navigate(`/${next}/messages` + (support ? '?tab=support' : ''));
            } else {
                navigate(getRoleDashboardPath(next));
            }
        }
    }
    return (
        <div
            ref={bar}
            className={`mode-bar ${activeRole === 'therapist' ? 'bg-[#e6f2e9] text-[#245b3a]' : activeRole === 'user' ? 'bg-[#f5ead6] text-[#735529]' : 'bg-blue-50 text-blue-900'}`}
        >
            <div
                ref={menu}
                className="relative mx-auto flex min-h-11 max-w-[1380px] items-center justify-between gap-2 px-3 @min-[21rem]:px-4 sm:px-6"
            >
                <button
                    ref={trigger}
                    type="button"
                    aria-expanded={open}
                    aria-label={formatRoleLabel(activeRole) + 'モード'}
                    aria-controls="mode-options"
                    onClick={() => {
                        if (!open) void refreshNotificationSummary();
                        setOpen(!open);
                    }}
                    className="flex min-h-11 min-w-0 items-center gap-2 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-3px]"
                >
                    <span className="h-2 w-2 shrink-0 rounded-full bg-current" aria-hidden="true" />
                    <span>
                        {formatRoleLabel(activeRole)}
                        <wbr />
                        <span className="inline-block">モード</span>
                    </span>
                    <svg
                        className="h-4 w-4 shrink-0"
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        aria-hidden="true"
                    >
                        <path d={open ? 'm5 12 5-5 5 5' : 'm5 8 5 5 5-5'} />
                    </svg>
                </button>
                <span className="hidden text-xs @min-[20rem]:inline">
                    {activeRole === 'therapist'
                        ? 'サービスを提供する側'
                        : activeRole === 'user'
                          ? '予約する側'
                          : '運営管理'}
                </span>
                {open && (
                    <div
                        id="mode-options"
                        className="absolute left-4 top-full mt-1 max-h-[calc(100dvh-var(--mode-bar-height,0px)-12px)] w-[min(300px,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white p-2 text-slate-900 shadow-xl"
                    >
                        <p className="px-3 py-2 text-xs text-slate-500">利用するモード</p>
                        {roles.map((role) => (
                            <button
                                key={role}
                                type="button"
                                aria-pressed={activeRole === role}
                                onClick={() => switchMode(role)}
                                className="flex min-h-12 w-full flex-col items-start justify-between rounded-xl px-3 py-3 text-left text-sm @min-[20rem]:flex-row @min-[20rem]:items-center hover:bg-slate-100 focus-visible:outline-2"
                            >
                                <span className="flex items-center gap-2">
                                    {formatRoleLabel(role)}
                                    <UnreadBadge count={unreadByRole[role]?.total ?? 0} />
                                </span>
                                <span className="text-xs text-slate-500">
                                    {role === activeRole ? '選択中 ✓' : '切り替え'}
                                </span>
                            </button>
                        ))}
                        {(['user', 'therapist'] as const)
                            .filter((role) => !roles.includes(role))
                            .map((role) => (
                                <Link
                                    key={role}
                                    to={`/role-select?add_role=${role}${returnTo}`}
                                    state={selecting && destination && !returnPath ? { from: destination } : undefined}
                                    aria-disabled={!!addingRole}
                                    onClick={(event) => {
                                        // Reopening the same form must not replace the location key of an in-flight request.
                                        if (addingRole || (selecting && role === requested)) event.preventDefault();
                                        setOpen(false);
                                    }}
                                    className="flex min-h-12 items-center rounded-xl aria-disabled:text-slate-500 px-3 text-sm hover:bg-slate-100"
                                >
                                    {formatRoleLabel(role)}モードを追加
                                </Link>
                            ))}
                    </div>
                )}
            </div>
        </div>
    );
}
