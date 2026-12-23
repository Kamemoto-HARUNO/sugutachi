import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { actionButton, card } from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatRoleLabel, getActiveRoles, getMyPageEntryPath } from '../lib/account';
import { ApiError, apiRequest, getFieldError } from '../lib/api';
import { toDisplayPhoneNumber, toE164PhoneNumber } from '../lib/phone';
import { formatDateTime, formatIdentityVerificationStatus } from '../lib/therapist';
import type { ApiEnvelope, MeProfileRecord } from '../lib/types';

const field =
    'mt-1.5 block min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 text-base font-normal focus:border-slate-700 focus:outline-2 focus:outline-slate-200';
const heading = 'flex items-center gap-2 text-base font-bold';
const toggle = 'flex min-h-11 shrink-0 items-center gap-1 font-bold underline underline-offset-4';
type ProfileResponse = ApiEnvelope<MeProfileRecord> & { password_reset_retry_after: number };
type Action = 'profile' | 'email' | 'reset';
type Notice = { action: Action; message: string; error?: boolean };

export function AccountProfilePage() {
    const { account, activeRole, token } = useAuth();
    const [initial, setInitial] = useState<ProfileResponse>();
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    usePageTitle('アカウント設定');

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        setFailed(false);
        apiRequest<ProfileResponse>('/me/profile', { token, signal })
            .then((response) => {
                if (!signal.aborted) setInitial(response);
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [token, attempt]);

    return (
        <DashboardListLayout
            title="アカウント設定"
            role={activeRole === 'therapist' ? 'therapist' : 'user'}
            back={{
                to: getMyPageEntryPath(account, activeRole),
                label: activeRole === 'admin' ? '管理画面' : 'マイページ',
            }}
        >
            {failed ? (
                <ListLoadError retry={() => setAttempt((n) => n + 1)} />
            ) : initial ? (
                <Settings
                    key={initial.data.public_id}
                    initial={initial.data}
                    retryAfter={initial.password_reset_retry_after}
                />
            ) : (
                <p role="status" className="py-10 text-center">
                    読み込み中…
                </p>
            )}
        </DashboardListLayout>
    );
}

function Settings({ initial, retryAfter = 0 }: { initial: MeProfileRecord; retryAfter: number }) {
    const { account, activeRole, refreshAccount, token } = useAuth();
    const [profile, setProfile] = useState(initial);
    const [name, setName] = useState(initial.display_name ?? '');
    const [phone, setPhone] = useState(toDisplayPhoneNumber(initial.phone_e164));
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [editor, setEditor] = useState<'email' | 'reset'>();
    const [busy, setBusy] = useState<Action>();
    const [notice, setNotice] = useState<Notice>();
    const feedbackElement = useRef<HTMLParagraphElement>(null);
    const [resetWait, setResetWait] = useState(retryAfter);
    const [resetDeadline, setResetDeadline] = useState(() => (retryAfter ? Date.now() + retryAfter * 1000 : 0));

    function setCooldown(seconds: number) {
        setResetWait(seconds);
        setResetDeadline(seconds > 0 ? Date.now() + seconds * 1000 : 0);
    }

    useEffect(() => {
        if (!resetDeadline) return;
        function tick() {
            const seconds = Math.max(0, Math.ceil((resetDeadline - Date.now()) / 1000));
            setResetWait(seconds);
            if (!seconds) setResetDeadline(0);
        }
        tick();
        const timer = window.setInterval(tick, 1000);
        return () => window.clearInterval(timer);
    }, [resetDeadline]);

    useLayoutEffect(() => {
        if (!notice) return;
        // Collapsing the email form can leave its result behind the sticky header.
        const frame = requestAnimationFrame(() => feedbackElement.current?.scrollIntoView({ block: 'nearest' }));
        return () => cancelAnimationFrame(frame);
    }, [notice]);

    const cast = activeRole === 'therapist';
    const primary = actionButton + (cast ? ' bg-[#21664e] text-white' : ' bg-[#815721] text-white');
    const accent = cast ? 'text-[#185740]' : 'text-[#815721]';
    const identity = profile.latest_identity_verification;
    const verified = identity?.status === 'approved';
    const checkedAt = identity?.reviewed_at ?? identity?.submitted_at;
    const dateLabel = !identity?.reviewed_at
        ? '申請日'
        : verified
          ? '承認日'
          : identity.status === 'rejected'
            ? '差し戻し日'
            : '審査日';
    const phoneChanged = phone !== toDisplayPhoneNumber(profile.phone_e164);
    const nameChanged = name.trim() !== (profile.display_name ?? '');
    const emailChanged = email.trim().toLowerCase() !== profile.email.toLowerCase();

    function feedback(action: Action) {
        if (notice?.action !== action) return null;
        return (
            <p
                ref={feedbackElement}
                role={notice.error ? 'alert' : 'status'}
                className={
                    'mt-3 scroll-mt-[calc(var(--mode-bar-height,0px)+76px)] scroll-mb-4 rounded-xl p-3 leading-5 ' +
                    (notice.error ? 'bg-rose-50 text-rose-900' : 'bg-emerald-50 text-emerald-900')
                }
            >
                {notice.message}
            </p>
        );
    }

    function toggleEditor(next: 'email' | 'reset') {
        setPassword('');
        setNotice(undefined);
        setEditor(editor === next ? undefined : next);
    }

    async function save(action: Action, event?: FormEvent<HTMLFormElement>) {
        event?.preventDefault();
        if (!token || busy) return;
        const patch: { display_name?: string | null; phone_e164?: string | null } = {};
        if (action === 'profile') {
            if (!nameChanged && !phoneChanged) return;
            if (nameChanged) patch.display_name = name.trim() || null;
            if (phoneChanged) {
                if (phone && !/^0\d{9,10}$/.test(phone)) {
                    setNotice({
                        action,
                        error: true,
                        message: '電話番号は0から始まる10桁または11桁で入力してください。',
                    });
                    return;
                }
                patch.phone_e164 = toE164PhoneNumber(phone);
            }
        }
        if (action === 'email' && (!emailChanged || !email.trim() || !password)) return;
        setBusy(action);
        setNotice(undefined);
        try {
            if (action === 'reset') {
                if (resetDeadline > Date.now()) return;
                const result = await apiRequest<{ resend_interval: number }>('/me/profile/password-reset-link', {
                    method: 'POST',
                    token,
                });
                setCooldown(result.resend_interval);
                setNotice({
                    action,
                    message: '再設定リンクを送信しました。登録メールアドレスの受信箱をご確認ください。',
                });
                setEditor(undefined);
                return;
            }
            const { data, password_reset_retry_after } = await apiRequest<ProfileResponse>(
                action === 'profile' ? '/me/profile' : '/me/profile/email',
                {
                    token,
                    method: 'PATCH',
                    body: action === 'profile' ? patch : { email: email.trim(), current_password: password },
                },
            );
            if (typeof password_reset_retry_after === 'number' || data.email !== profile.email) {
                setCooldown(password_reset_retry_after ?? 0);
            }
            setProfile(data);
            if (action === 'profile') {
                setName(data.display_name ?? '');
                setPhone(toDisplayPhoneNumber(data.phone_e164));
            } else {
                setEditor(undefined);
                setPassword('');
                setEmail('');
            }
            setNotice({
                action,
                message:
                    action === 'profile'
                        ? '基本情報を保存しました。'
                        : 'メールアドレスを変更しました。次回から新しいアドレスでログインしてください。',
            });
            await refreshAccount().catch(() => {
                setNotice({
                    action,
                    message: '保存しました。マイページに変更が表示されない場合は、再読み込みしてください。',
                });
            });
        } catch (err) {
            if (action === 'reset' && err instanceof ApiError && err.status === 429) {
                const retry = (err.payload as { retry_after?: number } | undefined)?.retry_after;
                if (typeof retry === 'number') setCooldown(retry);
            }
            const message =
                getFieldError(err, 'current_password') ??
                getFieldError(err, 'email') ??
                getFieldError(err, 'display_name') ??
                getFieldError(err, 'phone_e164') ??
                (err instanceof ApiError && err.status < 500
                    ? err.message
                    : '処理結果を確認できませんでした。通信状況をご確認ください。');
            setNotice({ action, error: true, message });
        } finally {
            setBusy(undefined);
        }
    }

    return (
        <>
            <form className={card} onSubmit={(e) => save('profile', e)}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className={heading}>
                        <BookingIcon name="person" className={'size-5 ' + accent} />
                        基本情報
                    </h2>
                    <div className="flex flex-wrap gap-1">
                        {getActiveRoles(account).map((role) => (
                            <span
                                key={role}
                                className={
                                    'rounded-full px-2.5 py-1 text-xs font-bold ' +
                                    (role === 'therapist'
                                        ? 'bg-emerald-50 text-emerald-900'
                                        : role === 'user'
                                          ? 'bg-[#fbf3e6] text-[#815721]'
                                          : 'bg-slate-100')
                                }
                            >
                                {formatRoleLabel(role)}
                            </span>
                        ))}
                    </div>
                </div>
                <p className="mt-2 text-[13px] leading-5 text-slate-600">この設定は、すべてのモードで共通です。</p>
                <fieldset className="mt-4 grid min-w-0 gap-4 sm:grid-cols-2" disabled={!!busy}>
                    <label className="min-w-0 font-semibold">
                        表示名
                        <input
                            className={field}
                            autoComplete="nickname"
                            maxLength={80}
                            value={name}
                            onChange={(e) => {
                                setName(e.target.value);
                                setNotice(undefined);
                            }}
                        />
                    </label>
                    <label className="min-w-0 font-semibold">
                        電話番号
                        <span className="ml-2 text-xs font-medium text-slate-600">
                            {phoneChanged
                                ? '変更中'
                                : !profile.phone_e164
                                  ? '未登録'
                                  : profile.phone_verified_at
                                    ? '確認済み'
                                    : '未確認'}
                        </span>
                        <input
                            className={field}
                            type="tel"
                            autoComplete="tel-national"
                            inputMode="numeric"
                            value={phone}
                            placeholder="09012345678"
                            onChange={(e) => {
                                setPhone(e.target.value.normalize('NFKC').replace(/[\s-]/g, ''));
                                setNotice(undefined);
                            }}
                        />
                    </label>
                </fieldset>
                <p className="mt-2 text-xs leading-5 text-slate-600">
                    電話番号を変更すると、電話認証は未確認に戻ります。
                </p>
                {feedback('profile')}
                <button
                    type="submit"
                    className={primary + ' mt-4'}
                    disabled={!!busy || (!phoneChanged && !nameChanged)}
                >
                    {busy === 'profile' ? '保存中…' : '基本情報を保存'}
                </button>
            </form>
            <section className={card}>
                <h2 className={heading}>
                    <BookingIcon name="shield" className={'size-5 ' + accent} />
                    ログイン設定
                </h2>
                <div className="mt-2 border-b border-slate-200 pb-4">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="font-semibold">メールアドレス</h3>
                        <button
                            className={toggle + ' ' + accent}
                            disabled={!!busy}
                            aria-expanded={editor === 'email'}
                            onClick={() => toggleEditor('email')}
                        >
                            {editor === 'email' ? '閉じる' : '変更する'}
                        </button>
                    </div>
                    <p className="break-all text-slate-700">{profile.email}</p>
                    {editor === 'email' && (
                        <form className="mt-3 space-y-3" onSubmit={(e) => save('email', e)}>
                            <p className="rounded-xl bg-slate-50 p-3 text-[13px] leading-5">
                                現在のパスワードを確認すると、その場でログイン用のメールアドレスが変わります。
                            </p>
                            <label className="block font-semibold">
                                新しいメールアドレス
                                <input
                                    className={field}
                                    required
                                    type="email"
                                    autoComplete="email"
                                    maxLength={255}
                                    disabled={!!busy}
                                    value={email}
                                    onChange={(e) => {
                                        setEmail(e.target.value);
                                        setNotice(undefined);
                                    }}
                                />
                            </label>
                            <label className="block font-semibold">
                                現在のパスワード
                                <input
                                    className={field}
                                    required
                                    type="password"
                                    autoComplete="current-password"
                                    disabled={!!busy}
                                    value={password}
                                    onChange={(e) => {
                                        setPassword(e.target.value);
                                        setNotice(undefined);
                                    }}
                                />
                            </label>
                            <button
                                type="submit"
                                className={primary}
                                disabled={!!busy || !emailChanged || !email.trim() || !password}
                            >
                                {busy === 'email' ? '変更中…' : 'メールアドレスを変更'}
                            </button>
                        </form>
                    )}
                    {feedback('email')}
                </div>
                <div className="flex items-center justify-between gap-2 pt-2">
                    <h3 className="font-semibold">パスワード</h3>
                    <button
                        className={toggle + ' ' + accent}
                        disabled={!!busy}
                        aria-expanded={editor === 'reset'}
                        onClick={() => toggleEditor('reset')}
                    >
                        {editor === 'reset' ? '閉じる' : '再設定する'}
                    </button>
                </div>
                {editor === 'reset' && (
                    <div className="mt-2 space-y-3">
                        <p className="rounded-xl bg-slate-50 p-3 text-[13px] leading-5">
                            <strong className="break-all">{profile.email}</strong>{' '}
                            にパスワード再設定用のリンクを送ります。
                        </p>
                        <button
                            type="button"
                            className={primary}
                            disabled={!!busy || resetWait > 0}
                            onClick={() => save('reset')}
                        >
                            {busy === 'reset'
                                ? '送信中…'
                                : resetWait > 0
                                  ? 'あと' + resetWait + '秒で再送できます'
                                  : '再設定リンクを送る'}
                        </button>
                    </div>
                )}
                {feedback('reset')}
            </section>
            <Link
                className={card + ' flex min-h-16 items-center gap-2'}
                to={
                    activeRole === 'user' || cast
                        ? '/' + activeRole + '/identity-verification'
                        : '/identity-verification'
                }
            >
                <div className="min-w-0 flex-1">
                    <h2 className="text-base font-bold">本人確認</h2>
                    {checkedAt && (
                        <p className="mt-1 text-xs text-slate-600">
                            {dateLabel}　{formatDateTime(checkedAt)}
                        </p>
                    )}
                </div>
                <span
                    className={
                        'rounded-full px-2.5 py-1 text-xs font-bold ' +
                        (verified
                            ? 'bg-emerald-50 text-emerald-900'
                            : identity?.status === 'rejected'
                              ? 'bg-rose-50 text-rose-800'
                              : 'bg-amber-50 text-amber-900')
                    }
                >
                    {formatIdentityVerificationStatus(identity?.status)}
                </span>
                <BookingIcon name="arrow" className="size-4" />
            </Link>
            <Link
                to="/profile/withdrawal"
                className="flex min-h-12 items-center justify-between px-4 font-medium text-slate-600"
            >
                退会手続きへ
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        </>
    );
}
