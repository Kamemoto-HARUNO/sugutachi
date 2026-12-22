import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { primaryButton } from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { AuthError, AuthField, AuthHeading } from '../components/forms/AuthFields';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { getPostAuthPath, inferRoleFromPath } from '../lib/account';
import { trackSignUpComplete } from '../lib/analytics';
import { apiRequest, getFieldError } from '../lib/api';
import {
    emailError,
    passwordErrors,
    requestMessage,
    useAuthReturn,
    useFormErrors,
    type FieldErrors,
} from '../lib/authForm';
import { toE164PhoneNumber } from '../lib/phone';
import type { ApiEnvelope, LegalDocumentSummary, PublicCampaignRecord, ServiceMeta } from '../lib/types';

const modes = [
    { role: 'user', title: '利用者', description: '予約する', image: '/images/register/uke-card.webp' },
    { role: 'therapist', title: 'タチキャスト', description: '予約を受ける', image: '/images/register/tachi-card.webp' },
] as const;

const consents = [
    { name: 'accepted_terms_version', link: '/terms', title: '利用規約', text: 'に同意します' },
    { name: 'accepted_privacy_version', link: '/privacy', title: 'プライバシーポリシー', text: 'に同意します' },
    { name: 'is_over_18', text: '18歳以上であることを確認しました' },
    {
        name: 'relaxation_purpose_agreed',
        text: 'リラクゼーション・ボディケア・もみほぐしを目的とするサービスであることに同意します',
    },
];

type InitialRole = 'user' | 'therapist';

export function RegisterPage() {
    const { account, activeRole } = useAuth();
    const { returnTo, loginPath } = useAuthReturn();
    const returnRole = inferRoleFromPath(returnTo?.split(/[?#]/)[0]);
    usePageTitle('会員登録');

    if (account) {
        const destination =
            returnTo && (!returnRole || returnRole === activeRole) ? returnTo : getPostAuthPath(account, activeRole);
        return <Navigate to={destination} replace />;
    }

    return (
        <>
            <AuthHeading
                title="会員登録"
                action={
                    <Link to={loginPath} className="flex min-h-10 items-center gap-0.5 font-bold text-[#21664e]">
                        ログイン
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                }
            />
            <RegisterForm defaultRole={returnRole === 'therapist' ? 'therapist' : 'user'} />
        </>
    );
}

function RegisterForm({ defaultRole }: { defaultRole: InitialRole }) {
    const { register } = useAuth();
    const { errors, showErrors, clearError } = useFormErrors();
    const [role, setRole] = useState<InitialRole>(defaultRole);
    const [documents, setDocuments] = useState<LegalDocumentSummary[] | null>(null);
    const [revision, setRevision] = useState(0);
    const [campaigns, setCampaigns] = useState<PublicCampaignRecord[]>([]);
    const [submitting, setSubmitting] = useState(false);
    const optional = useRef<HTMLDetailsElement>(null);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<ServiceMeta>>('/service-meta', { signal })
            .then(({ data }) =>
                setCampaigns(data.campaigns.filter((campaign) => campaign.placements.includes('register'))),
            )
            .catch(() => {
                /* Campaigns are optional. */
            });
        return () => controller.abort();
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<LegalDocumentSummary[]>>('/legal-documents', { signal })
            .then(({ data }) => {
                if (!signal.aborted) setDocuments(data);
            })
            .catch(() => {
                if (!signal.aborted) setDocuments([]);
            });
        return () => controller.abort();
    }, [revision]);

    const terms = documents?.find((doc) => doc.document_type === 'terms');
    const privacy = documents?.find((doc) => doc.document_type === 'privacy');

    const missingConsent = consents.some(({ name }) => errors[name]);

    function displayErrors(issues: FieldErrors) {
        if ((issues.phone_e164 || issues.display_name) && optional.current) optional.current.open = true;
        showErrors(issues);
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting || !terms || !privacy) return;
        const data = new FormData(event.currentTarget);
        const email = String(data.get('email')).trim();
        const password = String(data.get('password'));
        const confirmation = String(data.get('password_confirmation'));
        const displayName = String(data.get('display_name')).trim();
        const phone = String(data.get('phone_e164'))
            .normalize('NFKC')
            .replace(/[\s()-]/g, '');
        const normalizedPhone = toE164PhoneNumber(phone);
        const issues = passwordErrors(password, confirmation);
        const invalidEmail = emailError(email);
        if (invalidEmail) issues.email = invalidEmail;
        if (phone && (!/^0\d{9,10}$/.test(phone) || !normalizedPhone)) {
            issues.phone_e164 = '0から始まる10桁または11桁の電話番号を入力してください。';
        }
        for (const { name } of consents) {
            if (!data.has(name)) issues[name] = 'この項目の確認が必要です。';
        }
        if (Object.keys(issues).length) return displayErrors(issues);

        setSubmitting(true);
        try {
            await register({
                email,
                password,
                password_confirmation: confirmation,
                initial_role: role,
                display_name: displayName || undefined,
                phone_e164: normalizedPhone ?? undefined,
                accepted_terms_version: terms.version,
                accepted_privacy_version: privacy.version,
                is_over_18: data.has('is_over_18'),
                relaxation_purpose_agreed: data.has('relaxation_purpose_agreed'),
            });
            trackSignUpComplete({ user_type: role });
        } catch (error) {
            const fields: FieldErrors = {};
            const messages: FieldErrors = {
                email: 'このメールアドレスは登録できません。入力内容や登録済みかどうかをご確認ください。',
                phone_e164: 'この電話番号は登録できません。入力内容や登録済みかどうかをご確認ください。',
                display_name: '表示名は80文字以内で入力してください。',
                password: 'パスワードと確認用の入力を確認してください。',
                password_confirmation: 'パスワードが一致しません。',
                is_over_18: '年齢をご確認ください。',
                relaxation_purpose_agreed: 'サービスの目的をご確認ください。',
            };
            for (const [name, fallback] of Object.entries(messages)) {
                const message = getFieldError(error, name);
                if (message) fields[name] = /[ぁ-んァ-ヶ一-龠]/.test(message) ? message : fallback;
            }
            if (getFieldError(error, 'accepted_terms_version') || getFieldError(error, 'accepted_privacy_version')) {
                setDocuments(null);
                setRevision((value) => value + 1);
                fields.form = '規約が更新されました。内容をもう一度ご確認ください。';
            }
            if (!Object.keys(fields).length)
                fields.form = requestMessage(error, '会員登録に失敗しました。もう一度お試しください。');
            displayErrors(fields);
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form
            noValidate
            onSubmit={submit}
            onChange={(event) => {
                if (event.target instanceof HTMLInputElement) clearError(event.target.name);
            }}
        >
            <fieldset disabled={submitting} className="min-w-0 space-y-4">
                <fieldset className="min-w-0">
                    <legend className="mb-2 font-bold">利用モード</legend>
                    <div className="grid grid-cols-2 gap-2.5">
                        {modes.map((mode) => {
                            const selected = role === mode.role;
                            return (
                                <label
                                    key={mode.role}
                                    className={
                                        'relative cursor-pointer overflow-hidden rounded-xl border text-center has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[#21664e] ' +
                                        (selected
                                            ? 'border-[#21664e] bg-[#eff8f3] text-[#19533e] ring-1 ring-[#21664e]'
                                            : 'border-slate-300 hover:bg-slate-50')
                                    }
                                >
                                    <input
                                        type="radio"
                                        name="initial_role"
                                        value={mode.role}
                                        checked={selected}
                                        onChange={() => setRole(mode.role)}
                                        className="sr-only"
                                    />
                                    <img
                                        src={mode.image}
                                        alt=""
                                        width={640}
                                        height={640}
                                        className="block aspect-[3/2] max-h-32 w-full bg-white object-cover object-top"
                                    />
                                    <span
                                        className={
                                            'absolute top-2 right-2 grid size-5 place-items-center rounded-full ring-2 ring-white ' +
                                            (selected ? 'bg-[#21664e] text-white' : 'border border-slate-300 bg-white')
                                        }
                                    >
                                        {selected && <BookingIcon name="check" className="size-3.5 stroke-[3]" />}
                                    </span>
                                    <span className="block pt-2 font-bold sm:text-[15px]">{mode.title}</span>
                                    <span className="mt-0.5 block pb-2 text-xs text-slate-600">{mode.description}</span>
                                </label>
                            );
                        })}
                    </div>
                    {modes.map((mode) => {
                        const campaign = campaigns.find((item) => item.target_role === mode.role);
                        return (
                            campaign && (
                                <p
                                    key={mode.role}
                                    className="mt-2 flex items-start gap-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs leading-5 text-amber-950"
                                >
                                    <span className="shrink-0 font-bold">{mode.title}特典</span>
                                    <span>{campaign.offer_text}</span>
                                </p>
                            )
                        );
                    })}
                    <p className="mt-2 text-xs leading-5 text-slate-600">登録後にもう一方のモードも追加できます。</p>
                </fieldset>

                <AuthField
                    id="email"
                    label="メールアドレス"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    required
                    error={errors.email}
                />
                <AuthField
                    id="password"
                    label="パスワード"
                    type="password"
                    autoComplete="new-password"
                    hint="10文字以上"
                    required
                    error={errors.password}
                />
                <AuthField
                    id="password_confirmation"
                    label="パスワード（確認）"
                    type="password"
                    autoComplete="new-password"
                    required
                    error={errors.password_confirmation}
                />
                <details ref={optional} className="group rounded-xl bg-slate-50 px-3">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
                        表示名・電話番号{' '}
                        <span className="rounded bg-slate-200 px-1.5 py-0.5 text-xs font-medium text-slate-600">
                            任意
                        </span>
                        <BookingIcon
                            name="arrow"
                            className="ml-auto size-4 rotate-90 text-slate-600 group-open:-rotate-90"
                        />
                    </summary>
                    <div className="space-y-3 pt-1 pb-4">
                        <AuthField
                            id="display_name"
                            label="表示名"
                            autoComplete="nickname"
                            placeholder="ニックネーム"
                            maxLength={80}
                            error={errors.display_name}
                        />
                        <AuthField
                            id="phone_e164"
                            label="電話番号"
                            type="tel"
                            autoComplete="tel-national"
                            placeholder="08012345678"
                            error={errors.phone_e164}
                        />
                    </div>
                </details>
                <fieldset className="min-w-0 border-t border-slate-200 pt-4" aria-labelledby="consent-title">
                    <div className="mb-1 flex items-center gap-2">
                        <h2 id="consent-title" className="font-bold">
                            登録前の確認
                        </h2>
                        <span className="text-xs text-slate-600">すべて必須</span>
                    </div>
                    {!documents ? (
                        <p className="py-3 text-slate-600" role="status">
                            規約を読み込み中…
                        </p>
                    ) : !terms || !privacy ? (
                        <div role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
                            規約を読み込めませんでした。
                            <button
                                type="button"
                                className="min-h-10 font-bold underline"
                                onClick={() => {
                                    setDocuments(null);
                                    setRevision((value) => value + 1);
                                }}
                            >
                                再読み込み
                            </button>
                        </div>
                    ) : (
                        consents.map(({ name, link, title, text }) => (
                            <div key={name}>
                                <label className="flex min-h-11 cursor-pointer items-start gap-2.5 py-2.5 leading-6">
                                    <input
                                        type="checkbox"
                                        name={name}
                                        required
                                        aria-invalid={!!errors[name]}
                                        aria-describedby={errors[name] ? 'consent-error' : undefined}
                                        className="mt-0.5 size-5 shrink-0 accent-[#21664e] aria-invalid:outline aria-invalid:outline-red-600"
                                    />
                                    <span>
                                        {link && (
                                            <a
                                                href={link}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="font-semibold text-[#21664e] underline underline-offset-2"
                                            >
                                                {title}
                                            </a>
                                        )}
                                        {text}
                                    </span>
                                </label>
                            </div>
                        ))
                    )}
                    {missingConsent && (
                        <p role="alert" id="consent-error" className="text-[13px] text-red-700">
                            内容を確認し、4項目すべてにチェックを入れてください。
                        </p>
                    )}
                </fieldset>
                <AuthError message={errors.form} />
                <button className={primaryButton + ' w-full'} type="submit" disabled={submitting || !terms || !privacy}>
                    {submitting ? '登録中…' : (role === 'user' ? '利用者' : 'タチキャスト') + 'として登録する'}
                </button>
            </fieldset>
        </form>
    );
}
