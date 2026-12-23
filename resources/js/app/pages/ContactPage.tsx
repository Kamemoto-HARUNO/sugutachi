import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FormSelect } from '../components/FormSelect';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSupportInfo } from '../hooks/useSupportInfo';
import { formatRoleLabel } from '../lib/account';
import { trackContactSubmitComplete } from '../lib/analytics';
import { apiRequest, getFieldError } from '../lib/api';
import { emailError, requestMessage, useFormErrors, type FieldErrors } from '../lib/authForm';
import { inquiryCategory, inquiryOptions } from '../lib/supportTickets';
import type { ApiEnvelope, ContactInquirySubmissionRecord } from '../lib/types';

const button =
    'flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#17202b] px-[16px] @max-[18rem]:px-1 py-3 text-center font-bold text-white hover:bg-slate-700 disabled:opacity-60';
const panel = 'rounded-2xl border border-slate-200 bg-white p-[16px] sm:p-6';
const field =
    'mt-1.5 block min-h-12 w-full rounded-xl border border-slate-300 bg-white p-3 text-base font-normal placeholder:text-sm placeholder:text-slate-500 focus:outline-[#815721] aria-invalid:border-red-600';
export function ContactPage() {
    usePageTitle('お問い合わせ');
    const [params] = useSearchParams();
    const category = inquiryCategory(params.get('category'));
    const { isAuthenticated, activeRole } = useAuth();

    return (
        <div className="mx-auto max-w-xl space-y-4">
            <h1 className="px-1 text-[24px] font-bold tracking-tight sm:text-[28px]">お問い合わせ</h1>
            {isAuthenticated ? (
                activeRole === 'user' || activeRole === 'therapist' ? (
                    <MemberContact role={activeRole} category={category} />
                ) : (
                    <section className={panel + ' space-y-4'}>
                        <p>運営へのお問い合わせは、利用者またはタチキャストのモードでご利用ください。</p>
                        <Link
                            className={button}
                            to={
                                '/role-select?return_to=' +
                                encodeURIComponent('/contact' + (category ? '?category=' + category : ''))
                            }
                        >
                            モードを選ぶ
                        </Link>
                    </section>
                )
            ) : (
                <GuestContact initialCategory={category ?? 'service'} />
            )}
        </div>
    );
}

function MemberContact({ role, category }: { role: 'user' | 'therapist'; category?: string }) {
    const support = '/' + role + '/messages/support/new';
    return (
        <>
            <section className={panel + ' space-y-4'}>
                <div className="flex items-center gap-3">
                    <div className="flex size-12 @max-[16rem]:hidden shrink-0 items-center justify-center rounded-full bg-[#17202b] text-[#f5d99e]">
                        <BookingIcon name="support" className="size-6" />
                    </div>
                    <div>
                        <p
                            className={
                                'text-[13px] font-semibold ' + (role === 'user' ? 'text-[#815721]' : 'text-[#21664e]')
                            }
                        >
                            {formatRoleLabel(role)}モード
                        </p>
                        <h2 className="text-lg font-bold">運営サポート</h2>
                    </div>
                </div>
                <p className="leading-6 text-slate-600">
                    運営とチャットでやり取りできます。返信は「メッセージ」の「サポート」から確認できます。
                </p>
                <Link className={button} to={support + (category ? '?category=' + category : '')}>
                    <BookingIcon name="message" className="size-5 @max-[16rem]:hidden" />
                    {category ? inquiryOptions[category] + 'について相談する' : '新しく相談する'}
                </Link>
                <Link
                    className="flex min-h-12 items-center justify-center gap-2 rounded-full border border-slate-300 px-3 text-center font-bold hover:bg-slate-50"
                    to={'/' + role + '/messages?tab=support'}
                >
                    <BookingIcon name="history" className="size-5 @max-[16rem]:hidden" />
                    過去の相談・返信を見る
                </Link>
            </section>
            <section className={panel}>
                <h2 className="flex items-center gap-2 font-bold">
                    <BookingIcon name="shield" className="size-5 text-[#21664e]" />
                    予約中のトラブル
                </h2>
                <p className="mt-2 leading-6 text-slate-600">
                    相手が来ない場合の申告や通報は、該当する予約の詳細から手続きできます。
                </p>
                <Link
                    to={'/' + role + '/bookings'}
                    className="mt-1 inline-flex min-h-11 items-center gap-1 font-bold text-[#21664e] hover:underline"
                >
                    予約一覧を開く
                    <BookingIcon name="arrow" className="size-[16px]" />
                </Link>
            </section>
        </>
    );
}

function GuestContact({ initialCategory }: { initialCategory: string }) {
    const { data, failed, retry } = useSupportInfo('/service-meta');
    const [category, setCategory] = useState(initialCategory);
    const [name, setName] = useState('');
    const [email, setEmail] = useState('');
    const [message, setMessage] = useState('');
    const [receipt, setReceipt] = useState<ContactInquirySubmissionRecord>();
    const [sending, setSending] = useState(false);
    const pending = useRef(false);
    const confirmation = useRef<HTMLHeadingElement>(null);
    const { errors, clearError, showErrors } = useFormErrors();
    const length = [...message.trim()].length;
    const login = '/login?return_to=' + encodeURIComponent('/contact?category=' + category);

    useEffect(() => {
        if (receipt) {
            confirmation.current?.focus({ preventScroll: true });
            window.scrollTo(0, 0);
        }
    }, [receipt]);

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (pending.current || receipt || !data?.contact.form_enabled) return;
        const invalid: FieldErrors = {};
        if (!name.trim()) invalid.name = 'お名前を入力してください。';
        const emailIssue = emailError(email.trim());
        if (emailIssue) invalid.email = emailIssue;
        if (length < 10 || length > 5000) invalid.message = 'お問い合わせ内容は10〜5,000文字で入力してください。';
        if (Object.keys(invalid).length) {
            showErrors(invalid);
            return;
        }
        pending.current = true;
        setSending(true);
        showErrors({});
        try {
            const { data: record } = await apiRequest<ApiEnvelope<ContactInquirySubmissionRecord>>('/contact', {
                method: 'POST',
                body: { name: name.trim(), email: email.trim(), category, message: message.trim() },
            });
            if (!record?.public_id) throw new Error();
            setReceipt(record);
            setName('');
            setMessage('');
            trackContactSubmitComplete({ inquiry_id: record.public_id, category, is_logged_in: false });
        } catch (error) {
            const issues: FieldErrors = {};
            for (const key of ['name', 'email', 'message']) {
                const issue = getFieldError(error, key);
                if (issue) issues[key] = issue;
            }
            if (!Object.keys(issues).length)
                issues.form =
                    getFieldError(error, 'category') ??
                    requestMessage(error, '送信結果を確認できませんでした。通信状況をご確認ください。');
            showErrors(issues);
        } finally {
            pending.current = false;
            setSending(false);
        }
    }

    if (receipt)
        return (
            <section className={panel + ' space-y-4'} role="status">
                <div className="flex items-center gap-2 text-[#21664e]">
                    <BookingIcon name="check" className="size-6" />
                    <h2 ref={confirmation} tabIndex={-1} className="text-base font-bold outline-none">
                        お問い合わせを受け付けました
                    </h2>
                </div>
                <dl className="space-y-3 rounded-xl bg-slate-50 p-4">
                    <div>
                        <dt className="text-xs text-slate-600">受付番号</dt>
                        <dd className="mt-1 select-all font-mono font-semibold">{receipt.public_id}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-slate-600">お問い合わせの種類</dt>
                        <dd className="mt-1 font-semibold">{inquiryOptions[receipt.category] ?? 'その他'}</dd>
                    </div>
                    <div>
                        <dt className="text-xs text-slate-600">返信先</dt>
                        <dd className="mt-1 font-semibold">{email.trim()}</dd>
                    </div>
                </dl>
                <p className="leading-6 text-slate-600">必要に応じて、運営から上記のメールアドレスに返信します。</p>
                <Link className={button} to="/help">
                    ヘルプに戻る
                </Link>
                <button
                    type="button"
                    className="min-h-11 w-full font-semibold underline underline-offset-4"
                    onClick={() => {
                        setReceipt(undefined);
                        setEmail('');
                        setCategory(initialCategory);
                    }}
                >
                    別の問い合わせをする
                </button>
            </section>
        );

    return (
        <>
            <Link
                to={login}
                className="flex min-h-14 items-center rounded-2xl border border-[#ebdec6] bg-[#fdf6e9] px-[16px] py-3 gap-[10px] font-semibold text-[#754c1b] hover:underline"
            >
                <BookingIcon name="message" className="size-5 @max-[16rem]:hidden" />
                <span className="grow text-balance">ログインしてチャットで相談</span>
                <BookingIcon name="arrow" className="size-[16px]" />
            </Link>
            {failed ? (
                <ListLoadError retry={retry} />
            ) : !data ? (
                <p role="status" className="py-6 text-center">
                    受付状況を確認中…
                </p>
            ) : !data.contact.form_enabled ? (
                <section className={panel} role="status">
                    <p>現在、フォームでの受付を一時停止しています。</p>
                    {data.support_email && (
                        <a
                            className="mt-2 inline-flex min-h-11 items-center font-bold text-[#21664e] underline"
                            href={'mailto:' + data.support_email}
                        >
                            {data.support_email}
                        </a>
                    )}
                </section>
            ) : (
                <form onSubmit={submit} noValidate className={panel}>
                    <h2 className="text-base font-bold">メールで問い合わせる</h2>
                    <p className="mt-1 text-[13px] text-slate-600">すべての項目を入力してください。</p>
                    <fieldset className="mt-4 min-w-0 space-y-4 text-[13px] font-semibold" disabled={sending}>
                        <FormSelect
                            label="お問い合わせの種類"
                            value={category}
                            options={inquiryOptions}
                            onChange={(value) => {
                                setCategory(value);
                                clearError('category');
                            }}
                        />
                        <label className="block">
                            お名前
                            <input
                                required
                                autoComplete="name"
                                name="name"
                                className={field}
                                maxLength={120}
                                value={name}
                                onChange={(e) => {
                                    setName(e.target.value);
                                    clearError('name');
                                }}
                                aria-invalid={!!errors.name}
                                aria-describedby={errors.name ? 'name-error' : undefined}
                            />
                            {errors.name && (
                                <span role="alert" id="name-error" className="mt-1 block text-red-700">
                                    {errors.name}
                                </span>
                            )}
                        </label>
                        <label className="block">
                            返信先メールアドレス
                            <input
                                required
                                type="email"
                                autoComplete="email"
                                name="email"
                                className={field}
                                maxLength={255}
                                placeholder="name@example.com"
                                value={email}
                                onChange={(e) => {
                                    setEmail(e.target.value);
                                    clearError('email');
                                }}
                                aria-invalid={!!errors.email}
                                aria-describedby={errors.email ? 'email-error' : undefined}
                            />
                            {errors.email && (
                                <span role="alert" id="email-error" className="mt-1 block text-red-700">
                                    {errors.email}
                                </span>
                            )}
                        </label>
                        <div>
                            <label htmlFor="contact-message">お問い合わせ内容</label>
                            <textarea
                                required
                                id="contact-message"
                                name="message"
                                className={field + ' leading-6'}
                                rows={4}
                                placeholder="お困りの内容や発生日時、予約番号などをご記入ください。"
                                value={message}
                                onChange={(e) => {
                                    setMessage(e.target.value);
                                    clearError('message');
                                }}
                                aria-invalid={!!errors.message}
                                aria-describedby={errors.message ? 'length message-error' : 'length'}
                            />
                            <p
                                id="length"
                                className="mt-1 flex flex-wrap justify-between gap-1 text-xs font-normal text-slate-600"
                            >
                                <span>10文字以上</span>
                                <span className={length > 5000 ? 'text-red-700' : ''}>
                                    {length.toLocaleString('ja-JP')} / 5,000文字
                                </span>
                            </p>
                            {errors.message && (
                                <p role="alert" id="message-error" className="mt-1 text-red-700">
                                    {errors.message}
                                </p>
                            )}
                        </div>
                        {errors.form && (
                            <p role="alert" className="rounded-xl bg-rose-50 p-3 text-red-800">
                                {errors.form}
                            </p>
                        )}
                        <button disabled={sending} type="submit" className={button + ' text-sm'}>
                            {sending ? '送信中…' : '運営に送信する'}
                        </button>
                    </fieldset>
                </form>
            )}
        </>
    );
}
