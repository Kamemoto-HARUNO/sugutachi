import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { sanitizeAppPath } from './account';
import { ApiError } from './api';

export function useAuthReturn() {
    const { search, state } = useLocation();
    const from = sanitizeAppPath(new URLSearchParams(search).get('return_to')) ?? sanitizeAppPath(state?.from);
    const returnTo =
        from && !/^\/(?:admin\/)?(?:login|register|reset-password)\/?(?:[?#]|$)/i.test(from) && !from.includes('\\')
            ? from
            : null;
    const expiredFor: string | undefined = state?.expiredFor;
    const query = returnTo && !expiredFor ? '?return_to=' + encodeURIComponent(returnTo) : '';
    return { returnTo, expiredFor, loginPath: '/login' + query, registerPath: '/register' + query };
}

export type FieldErrors = Record<string, string>;

export function useFormErrors() {
    const [errors, setErrors] = useState<FieldErrors>({});

    function showErrors(next: FieldErrors) {
        setErrors(next);
        requestAnimationFrame(() => {
            const first = document.querySelector<HTMLElement>('form [aria-invalid="true"]');
            first?.focus();
        });
    }

    function clearError(name: string) {
        const clearConfirmation = name === 'password' && errors.password_confirmation;
        if (!errors[name] && !errors.form && !clearConfirmation) return;
        const next = { ...errors };
        delete next[name];
        if (clearConfirmation) delete next.password_confirmation;
        delete next.form;
        setErrors(next);
    }

    return { errors, showErrors, clearError };
}

export function emailError(email: string) {
    if (!email) return 'メールアドレスを入力してください。';
    if (email.length > 255 || !/^[^\s@]+@[^\s@]+$/.test(email)) return 'メールアドレスの形式を確認してください。';
}

export function passwordErrors(password: string, confirmation: string): FieldErrors {
    const errors: FieldErrors = {};
    if ([...password].length < 10) errors.password = 'パスワードは10文字以上で入力してください。';
    if (!confirmation) errors.password_confirmation = '確認用のパスワードを入力してください。';
    else if (confirmation !== password) errors.password_confirmation = 'パスワードが一致しません。';
    return errors;
}

export function requestMessage(error: unknown, fallback: string) {
    if (error instanceof ApiError) {
        if (error.status === 429) return 'リクエストが集中しています。しばらく待ってからもう一度お試しください。';
        if (error.status < 500 && /[ぁ-んァ-ヶ一-龠]/.test(error.message)) return error.message;
    }
    return fallback;
}
