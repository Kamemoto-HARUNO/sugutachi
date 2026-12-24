import type { IdentityVerificationSummary } from './types';

export function verificationState(record: IdentityVerificationSummary | null | undefined) {
    if (!record)
        return {
            ready: false,
            label: '未提出',
            badge: 'bg-slate-100 text-slate-700',
            action: '本人確認を始める',
            message: '予約には18歳以上の確認が必要です。本人確認書類と顔写真をご用意ください。',
        };
    if (record.status === 'approved' && record.is_age_verified) {
        return {
            ready: true,
            label: '承認済み',
            badge: 'bg-emerald-50 text-emerald-900',
            action: '確認内容を見る',
            message: '予約をリクエストできます。最新の受付状況をご確認ください。',
        };
    }
    if (record.status === 'pending') {
        return {
            ready: false,
            label: '審査中',
            badge: 'bg-amber-50 text-amber-900',
            action: '審査状況を見る',
            message: '運営が提出内容を確認しています。再提出は不要です。',
        };
    }
    if (record.status === 'rejected') {
        return {
            ready: false,
            label: '差し戻し',
            badge: 'bg-rose-50 text-rose-800',
            action: '理由を確認して再提出',
            message: '差し戻し理由を確認し、書類と顔写真を再提出してください。',
        };
    }
    return {
        ready: false,
        label: '要確認',
        badge: 'bg-rose-50 text-rose-800',
        action: '状況を見る',
        message: '本人確認と年齢確認が完了していません。運営にお問い合わせください。',
    };
}

function validId(id: string | null | undefined): id is string {
    return !!id && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
}

export function accountVerificationPath(id?: string | null) {
    return '/identity-verification' + (validId(id) ? '?therapist_id=' + id : '');
}

export function userVerificationPath(id?: string | null) {
    return '/user/identity-verification' + (validId(id) ? '?therapist_id=' + id : '');
}

// Keep only the public profile ID in this tab. A quote or time slot can expire during review.
export function verificationTarget(accountId: string, id: string | null) {
    const key = 'sugutachi.verification-target.' + accountId;
    let profileId = id;
    if (id === null) {
        try {
            profileId = sessionStorage.getItem(key);
        } catch {
            return null;
        }
    }
    if (!validId(profileId)) return null;
    return {
        path: '/therapists/' + profileId,
        remember: () => {
            try {
                if (id) sessionStorage.setItem(key, id);
            } catch {
                // The link in the current URL still works without session storage.
            }
        },
        clear: () => {
            try {
                sessionStorage.removeItem(key);
            } catch {
                // Storage is optional.
            }
        },
    };
}
