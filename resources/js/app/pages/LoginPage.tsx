import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { primaryButton } from '../components/booking/AvailabilityWeek';
import { AuthError, AuthField, AuthHeading } from '../components/forms/AuthFields';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { getPostAuthPath, type RoleName } from '../lib/account';
import { ApiError } from '../lib/api';
import { emailError, requestMessage, useAuthReturn, useFormErrors, type FieldErrors } from '../lib/authForm';

export function LoginPage({ targetRole }: { targetRole?: RoleName }) {
    const { account, activeRole, login } = useAuth();
    const { returnTo, expiredFor, registerPath } = useAuthReturn();
    const { state } = useLocation();
    const { errors, showErrors, clearError } = useFormErrors();
    const [submitting, setSubmitting] = useState(false);
    const [email, setEmail] = useState<string>(state?.email ?? '');
    const admin = targetRole === 'admin';
    const title = admin ? '運営ログイン' : 'ログイン';
    usePageTitle(title);

    if (account) {
        const canReturn = expiredFor ? expiredFor === account.public_id : !admin;
        return <Navigate to={(canReturn && returnTo) || getPostAuthPath(account, activeRole)} replace />;
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting) return;
        const password = String(new FormData(event.currentTarget).get('password') ?? '');
        const issues: FieldErrors = {};
        const invalidEmail = emailError(email.trim());
        if (invalidEmail) issues.email = invalidEmail;
        if (!password) issues.password = 'パスワードを入力してください。';
        if (Object.keys(issues).length) return showErrors(issues);

        setSubmitting(true);
        try {
            await login({ email: email.trim(), password }, targetRole);
        } catch (error) {
            if (error instanceof ApiError && error.status === 422) {
                showErrors({ form: 'メールアドレスまたはパスワードが正しくありません。' });
            } else {
                showErrors({ form: requestMessage(error, 'ログインに失敗しました。もう一度お試しください。') });
            }
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <>
            <AuthHeading title={title} />
            {state?.resetComplete && (
                <p role="status" className="mb-4 rounded-xl bg-emerald-50 p-3 text-emerald-900">
                    パスワードを変更しました。新しいパスワードでログインしてください。
                </p>
            )}
            {expiredFor && (
                <p className="mb-4 leading-6 text-slate-600">同じアカウントでログインすると、元のページに戻ります。</p>
            )}
            <form noValidate onSubmit={submit} className="space-y-4">
                <AuthField
                    id="email"
                    type="email"
                    label="メールアドレス"
                    placeholder="you@example.com"
                    autoComplete="username"
                    required
                    value={email}
                    onChange={(event) => {
                        setEmail(event.target.value);
                        clearError('email');
                    }}
                    error={errors.email}
                />
                <AuthField
                    id="password"
                    type="password"
                    label="パスワード"
                    autoComplete="current-password"
                    required
                    onChange={() => clearError('password')}
                    error={errors.password}
                />
                <AuthError message={errors.form} />
                <button className={primaryButton + ' mt-1 w-full'} disabled={submitting} type="submit">
                    {submitting ? 'ログイン中…' : 'ログイン'}
                </button>
            </form>
            <Link
                to="/reset-password"
                state={{ email, admin, from: returnTo, expiredFor }}
                className="mt-1 flex min-h-11 items-center justify-center text-[13px] font-semibold text-[#21664e] hover:underline"
            >
                パスワードを忘れた方
            </Link>
            {!admin && (
                <div className="mt-3 border-t border-slate-200 pt-5 text-center">
                    <p className="mb-3 text-[13px] text-slate-600">はじめてご利用の方</p>
                    <Link
                        to={registerPath}
                        className="flex min-h-12 w-full items-center justify-center rounded-xl border border-[#21664e] font-bold text-[#21664e] hover:bg-emerald-50"
                    >
                        無料で会員登録
                    </Link>
                </div>
            )}
        </>
    );
}
