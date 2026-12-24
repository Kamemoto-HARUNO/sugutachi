import { clearBlogVisits } from '../lib/blogMetrics';
import { clearGuestInquiry } from '../lib/guestInquiry';
import { clearSupportDrafts } from '../lib/supportDrafts';
import {clearDirectMessageDrafts} from '../lib/directMessageDrafts';
import {
    createContext,
    startTransition,
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useState,
    useRef,
    type PropsWithChildren,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { SessionExpiredDialog } from '../components/account/SessionExpiredDialog';
import { ApiError, apiRequest, onUnauthorized, unwrapData } from '../lib/api';
import {
    getPreferredRole,
    hasActiveRole,
    isRoleName,
    type RoleName,
} from '../lib/account';
import { unsubscribeBrowserPushSubscription } from '../lib/push';
import type { Account, AccountWithdrawalStatusRecord, ApiEnvelope, LoginResponse } from '../lib/types';

interface LoginPayload {
    email: string;
    password: string;
}

interface RegisterPayload {
    email: string;
    phone_e164?: string;
    password: string;
    password_confirmation: string;
    display_name?: string;
    initial_role: 'user' | 'therapist';
    accepted_terms_version: string;
    accepted_privacy_version: string;
    is_over_18: boolean;
    relaxation_purpose_agreed: boolean;
}

interface AuthContextValue {
    account: Account | null;
    token: string | null;
    activeRole: RoleName | null;
    isAuthenticated: boolean;
    isBootstrapping: boolean;
    login: (payload: LoginPayload, targetRole?: RoleName) => Promise<void>;
    register: (payload: RegisterPayload) => Promise<Account>;
    addingRole: 'user' | 'therapist' | null;
    addRole: (role: 'user' | 'therapist', shouldActivate: () => boolean) => Promise<void>;
    logout: () => Promise<void>;
    submitWithdrawal: (reason: string, balance: AccountWithdrawalStatusRecord['balance']) => Promise<void>;
    refreshAccount: () => Promise<void>;
    selectRole: (role: RoleName) => void;
    hasRole: (role: RoleName) => boolean;
}

const ACCESS_TOKEN_STORAGE_KEY = 'sugutachi.access-token';
const ACTIVE_ROLE_STORAGE_KEY = 'sugutachi.active-role';

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function resolveRole(account: Account, candidateRole?: RoleName | null): RoleName | null {
    if (candidateRole && hasActiveRole(account, candidateRole)) {
        return candidateRole;
    }

    const persistedRole = window.localStorage.getItem(`${ACTIVE_ROLE_STORAGE_KEY}.${account.public_id}`);

    if (isRoleName(persistedRole) && hasActiveRole(account, persistedRole)) {
        return persistedRole;
    }

    return getPreferredRole(account);
}

export function AuthProvider({ children }: PropsWithChildren) {
    const [account, setAccount] = useState<Account | null>(null);
    const [token, setToken] = useState<string | null>(null);
    const [activeRole, setActiveRole] = useState<RoleName | null>(null);
    const [isBootstrapping, setIsBootstrapping] = useState(true);
    const selectedRoleRef = useRef<RoleName | null>(null);
    const activeSession = useRef<{ token: string; accountId: string } | null>(null);
    const [addingRole, setAddingRole] = useState<'user' | 'therapist' | null>(null);
    const [expiredFor, setExpiredFor] = useState<string | null>(null);

    const finishExpiry = useCallback(() => setExpiredFor(null), []);

    const clearSession = useCallback((expectedToken?: string) => {
        if (activeSession.current || expectedToken) clearBlogVisits();
        activeSession.current = null;
        setAddingRole(null);
        clearDirectMessageDrafts();
        clearSupportDrafts();
        clearGuestInquiry();
        setToken(null);
        setAccount(null);
        setActiveRole(null);
        selectedRoleRef.current = null;
        // A different tab may already have saved a newer session.
        if (!expectedToken || window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) === expectedToken) {
            window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
            window.localStorage.removeItem(ACTIVE_ROLE_STORAGE_KEY);
        }
    }, []);

    const pendingWithdrawal = useRef<{ token: string; unauthorized: boolean } | null>(null);
    const expireSession = useCallback((requestToken: string) => {
        const current = activeSession.current;
        if (!current || current.token !== requestToken) return;
        clearSession(requestToken);
        setExpiredFor(current.accountId);
    }, [clearSession]);

    useLayoutEffect(() => onUnauthorized((requestToken) => {
        // Withdrawal revokes tokens before the POST response reaches the browser.
        const pending = pendingWithdrawal.current;
        if (pending?.token === requestToken) {
            pending.unauthorized = true;
            return;
        }
        expireSession(requestToken);
    }), [expireSession]);

    // The POST can complete after the user has left the withdrawal screen.
    const navigate = useNavigate();
    const submitWithdrawal = useCallback(async (reason: string, balance: AccountWithdrawalStatusRecord['balance']) => {
        if (!token || activeSession.current?.token !== token || pendingWithdrawal.current?.token === token) {
            throw new ApiError(409, '退会手続きの状況を再度ご確認ください。');
        }
        const pending = { token, unauthorized: false };
        pendingWithdrawal.current = pending;
        try {
            await apiRequest('/me/withdrawal', {
                method: 'POST',
                token,
                body: { reason_code: reason, confirmed: true, expected_balance: balance },
            });
        } catch (error) {
            if (pending.unauthorized) expireSession(token);
            throw error;
        } finally {
            if (pendingWithdrawal.current === pending) pendingWithdrawal.current = null;
        }
        if (activeSession.current?.token !== token) return;
        startTransition(() => {
            clearSession(token);
            navigate('/withdrawal/completed', { replace: true });
        });
    }, [clearSession, expireSession, navigate, token]);

    const applySession = useCallback(
        (nextToken: string, nextAccount: Account, preferredRole?: RoleName | null) => {
            clearGuestInquiry();
            const resolvedRole = resolveRole(nextAccount, preferredRole);

            activeSession.current = { token: nextToken, accountId: nextAccount.public_id };
            setToken(nextToken);
            setAccount(nextAccount);
            setActiveRole(resolvedRole);
            selectedRoleRef.current = resolvedRole;

            window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, nextToken);

            if (resolvedRole) {
                window.localStorage.setItem(`${ACTIVE_ROLE_STORAGE_KEY}.${nextAccount.public_id}`, resolvedRole);
            } else {
                window.localStorage.removeItem(ACTIVE_ROLE_STORAGE_KEY);
            }
        },
        [],
    );

    const refreshAccount = useCallback(async () => {
        const persistedToken = token ?? window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);

        if (!persistedToken) {
            clearSession();
            return;
        }

        try {
            const payload = await apiRequest<ApiEnvelope<Account>>('/me', {
                token: persistedToken,
            });

            if (token && activeSession.current?.token !== token) return;
            if (window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY) !== persistedToken) return;
            const nextAccount = unwrapData(payload);
            const legacyRole = window.localStorage.getItem(ACTIVE_ROLE_STORAGE_KEY);
            const hasScopedRole = window.localStorage.getItem(`${ACTIVE_ROLE_STORAGE_KEY}.${nextAccount.public_id}`);
            applySession(persistedToken, nextAccount, selectedRoleRef.current ?? (!hasScopedRole && isRoleName(legacyRole) ? legacyRole : null));
            window.localStorage.removeItem(ACTIVE_ROLE_STORAGE_KEY);
        } catch (error) {
            if (error instanceof ApiError && error.status === 401) {
                // Startup validation precedes the first authenticated render.
                if (!token) clearSession(persistedToken);
                return;
            }

            throw error;
        }
    }, [applySession, clearSession, token]);

    useEffect(() => {
        if (!isBootstrapping) return;
        const persistedToken = window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);

        if (!persistedToken) {
            setIsBootstrapping(false);
            return;
        }

        void refreshAccount().finally(() => {
            setIsBootstrapping(false);
        });
    }, [isBootstrapping, refreshAccount]);

    const login = useCallback(
        async (payload: LoginPayload, targetRole?: RoleName): Promise<void> => {
            const response = await apiRequest<LoginResponse>('/auth/login', {
                method: 'POST',
                body: payload,
            });

            if (targetRole && !hasActiveRole(response.account, targetRole)) {
                await apiRequest('/auth/logout', { method: 'POST', token: response.access_token });
                throw new ApiError(403, 'このアカウントは指定された画面へアクセスできません。');
            }

            applySession(response.access_token, response.account, targetRole);
        },
        [applySession],
    );

    const register = useCallback(
        async (payload: RegisterPayload): Promise<Account> => {
            const response = await apiRequest<LoginResponse>('/auth/register', {
                method: 'POST',
                body: payload,
            });

            applySession(response.access_token, response.account, payload.initial_role);

            return response.account;
        },
        [applySession],
    );

    const logout = useCallback(async () => {
        const currentToken = token ?? window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
        const currentAccountPublicId = account?.public_id ?? null;
        activeSession.current = null;

        try {
            if (currentToken) {
                await unsubscribeBrowserPushSubscription(currentToken, currentAccountPublicId, { rememberOptOut: false });
                await apiRequest<null>('/auth/logout', {
                    method: 'POST',
                    token: currentToken,
                });
            }
        } catch (error) {
            if (!(error instanceof ApiError && error.status === 401)) throw error;
        } finally {
            clearSession(currentToken ?? undefined);
        }
    }, [account?.public_id, clearSession, token]);

    const addRole = useCallback(
        async (role: 'user' | 'therapist', shouldActivate: () => boolean) => {
            if (!token || activeSession.current?.token !== token) throw new Error('ログイン状態が変わりました。');
            if (addingRole) throw new Error('モードを追加中です。');

            setAddingRole(role);
            try {
                const payload = await apiRequest<ApiEnvelope<Account>>('/me/roles', {
                    method: 'POST',
                    token,
                    body: { role },
                });

                if (activeSession.current?.token !== token) throw new Error('ログイン状態が変わりました。');
                const updated = unwrapData(payload);
                if (updated.public_id !== activeSession.current.accountId || !hasActiveRole(updated, role)) {
                    throw new Error('モードの追加を確認できませんでした。');
                }
                if (shouldActivate()) {
                    applySession(token, updated, role);
                } else {
                    // The user left the form. Keep the current mode and any edits on the new screen.
                    setAccount((current) => current?.public_id === updated.public_id
                        ? { ...current, roles: updated.roles }
                        : current);
                }
            } finally {
                if (activeSession.current?.token === token) setAddingRole(null);
            }
        },
        [addingRole, applySession, token],
    );

    const selectRole = useCallback(
        (role: RoleName) => {
            if (!account || !hasActiveRole(account, role)) {
                return;
            }

            selectedRoleRef.current = role;
            setActiveRole(role);
            window.localStorage.setItem(`${ACTIVE_ROLE_STORAGE_KEY}.${account.public_id}`, role);
        },
        [account],
    );

    const hasRole = useCallback(
        (role: RoleName) => {
            return hasActiveRole(account, role);
        },
        [account],
    );

    const value = useMemo<AuthContextValue>(
        () => ({
            account,
            token,
            activeRole,
            isAuthenticated: Boolean(account && token),
            isBootstrapping,
            login,
            register,
            addingRole,
            addRole,
            logout,
            submitWithdrawal,
            refreshAccount,
            selectRole,
            hasRole,
        }),
        [account, token, activeRole, isBootstrapping, login, register, addingRole, addRole, logout, submitWithdrawal, refreshAccount, selectRole, hasRole],
    );

    if (expiredFor) {
        return <SessionExpiredDialog accountId={expiredFor} onLeave={finishExpiry} />;
    }

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
