import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { AuthError, AuthField, AuthHeading } from '../components/forms/AuthFields';
import { usePageTitle } from '../hooks/usePageTitle';
import { apiRequest, getFieldError } from '../lib/api';
import { emailError, passwordErrors, requestMessage, useFormErrors } from '../lib/authForm';

export function ResetPasswordPage() {
    const { state, key } = useLocation();
    const [params] = useSearchParams();
    const token = params.get('token');
    const email = params.get('email');
    return <ResetForm key={key} token={email ? token : null} initialEmail={email || state?.email || ''} />;
}

function ResetForm({ token, initialEmail }: { token: string | null; initialEmail: string }) {
    const { state } = useLocation();
    const navigate = useNavigate();
    const [sent, setSent] = useState(false);
    const [address, setAddress] = useState(initialEmail);
    const [submitting, setSubmitting] = useState(false);
    const { errors, showErrors, clearError } = useFormErrors();
    const login = state?.admin ? '/admin/login' : '/login';
    const title = token ? '新しいパスワードの設定' : 'パスワード再設定';
    usePageTitle(title);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting) return;
        const data = new FormData(event.currentTarget);
        const email = address.trim();
        const password = String(data.get('password') ?? '');
        const confirmation = String(data.get('password_confirmation') ?? '');
        const invalidEmail = emailError(email);
        if (!token && invalidEmail) return showErrors({ email: invalidEmail });
        if (token) {
            const issues = passwordErrors(password, confirmation);
            if (Object.keys(issues).length) return showErrors(issues);
        }

        setSubmitting(true);
        try {
            if (token) {
                await apiRequest('/auth/reset-password', {
                    method: 'POST',
                    body: { token, email, password, password_confirmation: confirmation },
                });
                navigate(login, { replace: true, state: { ...state, email, resetComplete: true } });
            } else {
                await apiRequest('/auth/forgot-password', { method: 'POST', body: { email } });
                setSent(true);
            }
        } catch (error) {
            if (token && getFieldError(error, 'password')) {
                showErrors({ password: 'パスワードを確認してください。' });
            } else if (!token && getFieldError(error, 'email')) {
                showErrors({ email: 'メールアドレスの形式を確認してください。' });
            } else if (token && getFieldError(error, 'email')) {
                showErrors({
                    form: 'リンクが無効か、有効期限が切れています。再設定メールをもう一度申請してください。',
                });
            } else {
                showErrors({ form: requestMessage(error, '処理に失敗しました。もう一度お試しください。') });
            }
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <>
            <AuthHeading title={title} />
            {sent ? (
                <div className="space-y-3">
                    <div
                        role="status"
                        className="flex items-start gap-2 rounded-xl bg-emerald-50 p-4 leading-6 text-emerald-950"
                    >
                        <BookingIcon name="check" className="mt-0.5 size-5" />
                        再設定の申請を受け付けました。登録したメールアドレスをご確認ください。
                    </div>
                    <p className="text-[13px] leading-6 text-slate-600">
                        メールが届かない場合は、迷惑メールフォルダや入力したアドレスをご確認ください。再送は1分後にお試しください。
                    </p>
                    <button type="button" className={secondaryButton + ' w-full'} onClick={() => setSent(false)}>
                        メールアドレスを入力し直す
                    </button>
                </div>
            ) : (
                <form onSubmit={submit} noValidate className="space-y-4">
                    {!token && (
                        <p className="leading-6 text-slate-600">
                            登録したメールアドレスに、パスワード再設定用のリンクをお送りします。
                        </p>
                    )}
                    <AuthField
                        id="email"
                        label="メールアドレス"
                        type="email"
                        autoComplete="username"
                        placeholder="you@example.com"
                        value={address}
                        readOnly={!!token}
                        required
                        error={errors.email}
                        onChange={(event) => {
                            setAddress(event.target.value);
                            clearError('email');
                        }}
                    />
                    {token && (
                        <>
                            <AuthField
                                id="password"
                                label="新しいパスワード"
                                hint="10文字以上"
                                type="password"
                                autoComplete="new-password"
                                required
                                onChange={() => clearError('password')}
                                error={errors.password}
                            />
                            <AuthField
                                id="password_confirmation"
                                label="新しいパスワード（確認）"
                                type="password"
                                autoComplete="new-password"
                                required
                                onChange={() => clearError('password_confirmation')}
                                error={errors.password_confirmation}
                            />
                        </>
                    )}
                    <AuthError message={errors.form} />
                    {token && errors.form && (
                        <Link
                            to="/reset-password"
                            replace
                            state={{ email: initialEmail }}
                            className="block font-semibold text-[#21664e] underline"
                        >
                            再設定メールを申請する
                        </Link>
                    )}
                    <button className={primaryButton + ' w-full'} type="submit" disabled={submitting}>
                        {submitting ? '処理中…' : token ? 'パスワードを変更する' : '再設定メールを送る'}
                    </button>
                </form>
            )}
            <Link
                to={login}
                state={state}
                className="mt-3 flex min-h-11 items-center justify-center gap-2 font-bold text-[#21664e]"
            >
                <BookingIcon name="back" className="size-4" />
                ログインに戻る
            </Link>
        </>
    );
}
