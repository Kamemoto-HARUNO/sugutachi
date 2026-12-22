import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { SettingsDialog } from '../components/SettingsDialog';
import { BookingIcon } from '../components/booking/BookingIcon';
import {
    AvailabilitySelect,
    fieldClass,
    panelClass,
    primaryButton,
    secondaryButton,
} from '../components/booking/AvailabilityWeek';
import {
    accountEndpoint,
    accountReady,
    balancePath,
    bankSummary,
    fetchAccount,
    PayoutLayout,
    PayoutSchedule,
    usePayoutData,
} from '../components/therapist/PayoutLayout';
import { useToast } from '../hooks/useToast';
import { ApiError, apiRequest } from '../lib/api';
import {
    formatBankAccountType,
    formatDateTime,
    formatStripeRequirementField,
    formatStripeStatus,
} from '../lib/therapist';
import type { ApiEnvelope, StripeConnectedAccountStatus } from '../lib/types';

const fields = [
    'bank_name',
    'bank_branch_name',
    'bank_account_type',
    'bank_account_number',
    'bank_account_holder_name',
] as const;
type Field = (typeof fields)[number];
type BankForm = Record<Field, string>;
type Errors = Partial<BankForm>;

function formValues(account: StripeConnectedAccountStatus): BankForm {
    const bank = account.bank_account;
    return {
        bank_name: bank?.bank_name ?? '',
        bank_branch_name: bank?.branch_name ?? '',
        bank_account_type: bank?.account_type ?? 'ordinary',
        bank_account_number: bank?.account_number ?? '',
        bank_account_holder_name: bank?.account_holder_name ?? '',
    };
}

const placeholders = {
    bank_name: '例　三井住友銀行',
    bank_branch_name: '例　新宿支店',
    bank_account_number: '例　0123456',
    bank_account_holder_name: '例　ヤマダ タロウ',
};

function BankEditor({
    account,
    token,
    onSaved,
    onClose,
}: {
    account: StripeConnectedAccountStatus;
    token: string;
    onSaved: (account: StripeConnectedAccountStatus) => void;
    onClose: () => void;
}) {
    const initial = formValues(account);
    const [form, setForm] = useState(initial);
    const [review, setReview] = useState(false);
    const [saving, setSaving] = useState(false);
    const [errors, setErrors] = useState<Errors>({});
    const [message, setMessage] = useState('');
    const dirty = fields.some((key) => form[key] !== initial[key]);
    const legacy = account.payout_method === 'stripe_connect';

    function change(key: Field, value: string) {
        setForm({ ...form, [key]: value });
        setErrors({ ...errors, [key]: undefined });
        setMessage('');
    }
    function invalid(next: Errors) {
        setReview(false);
        setErrors(next);
        const first = fields.find((key) => next[key]);
        if (first) requestAnimationFrame(() => document.getElementById(first)?.focus());
    }
    function confirm() {
        const next = { ...form };
        const issues: Errors = {};
        for (const key of fields) {
            next[key] = next[key].trim();
            if (!next[key]) issues[key] = formatStripeRequirementField(key) + 'を入力してください。';
        }
        next.bank_account_number = next.bank_account_number.replace(/[０-９]/g, (n) =>
            String.fromCharCode(n.charCodeAt(0) - 0xfee0),
        );
        if (next.bank_account_number && !/^\d{4,8}$/.test(next.bank_account_number))
            issues.bank_account_number = '口座番号は数字4〜8桁で入力してください。';
        if (Object.keys(issues).length) return invalid(issues);
        if (fields.every((key) => next[key] === initial[key]) && !legacy) {
            setMessage('変更された項目がありません。');
            return;
        }
        setForm(next);
        setMessage('');
        setReview(true);
    }
    async function save() {
        if (!review || saving) return;
        setSaving(true);
        try {
            const result = await apiRequest<ApiEnvelope<StripeConnectedAccountStatus>>(accountEndpoint, {
                method: 'PUT',
                token,
                body: form,
            });
            onSaved(result.data);
        } catch (error) {
            if (error instanceof ApiError && error.status === 422) {
                const issues: Errors = {};
                for (const key of fields) {
                    const text = error.errors?.[key]?.[0];
                    if (text) issues[key] = text;
                }
                invalid(issues);
                setMessage('入力内容をご確認ください。');
            } else {
                setMessage('保存結果を確認できませんでした。通信状況をご確認ください。');
            }
        } finally {
            setSaving(false);
        }
    }

    return (
        <SettingsDialog
            title={review ? '振込先の確認' : account.bank_account?.bank_name ? '受取口座の変更' : '受取口座の登録'}
            dirty={dirty}
            busy={saving}
            error={message}
            cancel={onClose}
            back={
                review
                    ? () => {
                          setReview(false);
                          setMessage('');
                      }
                    : undefined
            }
            canSubmit={review || dirty || !accountReady(account) || legacy}
            submit={review ? save : confirm}
            action={review ? 'この口座を保存する' : '入力内容を確認する'}
        >
            {legacy && (
                <p className="rounded-xl bg-amber-50 p-3 text-[13px] leading-5 text-amber-900">
                    保存すると、Stripe Connectからこの銀行口座での受け取りに切り替わります。
                </p>
            )}
            {review ? (
                <>
                    <dl className={panelClass + ' divide-y divide-slate-100 px-4'}>
                        {fields.map((key) => (
                            <div key={key} className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3 py-3.5 text-sm">
                                <dt className="text-slate-600">{formatStripeRequirementField(key)}</dt>
                                <dd className="text-right font-bold tabular-nums">
                                    {key === 'bank_account_type' ? formatBankAccountType(form[key]) : form[key]}
                                </dd>
                            </div>
                        ))}
                    </dl>
                    <p className="px-1 text-sm leading-6 text-slate-600">
                        銀行の登録内容と一致していることをご確認ください。口座を保存しても、出金申請は行われません。
                    </p>
                </>
            ) : (
                <section className={panelClass + ' space-y-4 p-4'}>
                    <p className="text-[13px] leading-5 text-slate-600">すべての項目を入力してください。</p>
                    {fields.map((key) => {
                        const number = key === 'bank_account_number';
                        const help = number
                            ? '数字4〜8桁。先頭の0も入力してください。'
                            : key === 'bank_account_holder_name'
                              ? '銀行に登録した名義と同じ表記で入力してください。'
                              : '';
                        const props = {
                            id: key,
                            name: key,
                            value: form[key],
                            required: true,
                            'aria-invalid': !!errors[key],
                            'aria-describedby': errors[key] || help ? key + '-note' : undefined,
                        };
                        return (
                            <div key={key}>
                                <label htmlFor={key} className="block text-sm font-bold">
                                    {formatStripeRequirementField(key)}
                                </label>
                                {key === 'bank_account_type' ? (
                                    <AvailabilitySelect {...props} onChange={(e) => change(key, e.target.value)}>
                                        {['ordinary', 'checking', 'savings'].map((value) => (
                                            <option key={value} value={value}>
                                                {formatBankAccountType(value)}
                                            </option>
                                        ))}
                                    </AvailabilitySelect>
                                ) : (
                                    <input
                                        {...props}
                                        type="text"
                                        autoComplete="off"
                                        inputMode={number ? 'numeric' : 'text'}
                                        maxLength={number ? undefined : 120}
                                        className={fieldClass + ' scroll-mt-12 aria-invalid:border-rose-600'}
                                        placeholder={placeholders[key]}
                                        onChange={(e) => change(key, e.target.value)}
                                    />
                                )}
                                {(errors[key] || help) && (
                                    <p
                                        id={key + '-note'}
                                        role={errors[key] ? 'alert' : undefined}
                                        className={
                                            'mt-1.5 text-xs leading-5 ' +
                                            (errors[key] ? 'font-semibold text-rose-800' : 'text-slate-600')
                                        }
                                    >
                                        {errors[key] || help}
                                    </p>
                                )}
                            </div>
                        );
                    })}
                </section>
            )}
        </SettingsDialog>
    );
}

export function TherapistStripeConnectPage() {
    const { token, data: account, setData, refresh, loading } = usePayoutData(fetchAccount);
    const [params] = useSearchParams();
    const fromOnboarding = params.get('from') === 'onboarding';
    const { showSuccess } = useToast();
    const [editing, setEditing] = useState(false);
    const ready = account && accountReady(account);
    const legacy = account?.payout_method === 'stripe_connect';
    const missing = Array.from(new Set(account?.requirements_currently_due?.map(formatStripeRequirementField)));
    const bank = account?.bank_account;

    return (
        <PayoutLayout
            title="受取口座設定"
            backTo={fromOnboarding ? '/therapist/onboarding' : balancePath}
            backText={fromOnboarding ? '公開準備' : '売上と出金'}
            refresh={refresh}
            loading={loading}
            failed={!account}
        >
            {account && (
                <>
                    <section className={panelClass + ' p-4 sm:p-6'}>
                        <div className="flex items-center justify-between gap-3">
                            <h2 className="text-base font-bold">振込先口座</h2>
                            <span
                                className={
                                    'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ' +
                                    (ready ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')
                                }
                            >
                                {ready && <BookingIcon name="check" className="size-3.5" />}
                                {ready
                                    ? '設定済み'
                                    : account.has_account
                                      ? formatStripeStatus(account.status)
                                      : '未登録'}
                            </span>
                        </div>
                        <div className="my-4 flex items-center gap-3 rounded-xl bg-[#eff6f2] p-4">
                            <span className="grid size-12 shrink-0 place-items-center rounded-full bg-white text-[#21664e]">
                                <BookingIcon name="bank" className="size-6" />
                            </span>
                            <div className="min-w-0">
                                <p className="text-base font-bold">
                                    {legacy ? 'Stripe Connect' : bank?.bank_name || '銀行口座の登録'}
                                </p>
                                {bank?.bank_name && !legacy ? (
                                    <p className="mt-1 text-[13px] leading-5 text-slate-700">
                                        {bankSummary(account, false)}
                                    </p>
                                ) : (
                                    <p className="mt-1 text-[13px] leading-5 text-slate-600">
                                        {legacy
                                            ? '以前の受取設定が残っています。'
                                            : '出金時の振込先を登録してください。'}
                                    </p>
                                )}
                            </div>
                        </div>
                        {legacy && (
                            <p className="mb-3 text-[13px] leading-5 text-slate-600">
                                銀行口座を登録すると、今後はその口座が振込先になります。
                            </p>
                        )}
                        {!ready && missing.length > 0 && (
                            <div className="mb-4 rounded-xl bg-amber-50 p-3 text-[13px] leading-5 text-amber-950">
                                <p className="font-bold">確認が必要な項目</p>
                                <p className="mt-1">{missing.join('、')}</p>
                            </div>
                        )}
                        <button
                            type="button"
                            disabled={loading}
                            className={(ready ? secondaryButton : primaryButton) + ' w-full'}
                            onClick={() => setEditing(true)}
                        >
                            {legacy
                                ? '銀行口座を登録する'
                                : ready
                                  ? '受取口座を変更する'
                                  : account.has_account
                                    ? '不足項目を入力する'
                                    : '受取口座を登録する'}
                        </button>
                        {account.last_synced_at && (
                            <p className="mt-3 text-center text-xs text-slate-500">
                                最終確認　{formatDateTime(account.last_synced_at)}
                            </p>
                        )}
                    </section>
                    <section className={panelClass + ' p-4 sm:p-6'}>
                        <h2 className="text-base font-bold">売上の受け取り方</h2>
                        <ol className="my-4 space-y-4">
                            {[
                                [
                                    '出金可能額を確認',
                                    '予約完了から3日間の確認期間が終わると、売上が出金可能額に加わります。',
                                ],
                                ['出金を申請', '「売上と出金」で金額と振込先を確認し、出金可能額の全額を申請します。'],
                                ['登録口座で受け取り', '運営が申請を確認し、処理日に振り込みます。'],
                            ].map(([title, body], i) => (
                                <li className="flex items-start gap-3" key={title}>
                                    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#edf6f2] text-xs font-bold text-[#21664e]">
                                        {i + 1}
                                    </span>
                                    <div>
                                        <h3 className="leading-6 font-bold">{title}</h3>
                                        <p className="mt-0.5 text-[13px] leading-5 text-slate-600">{body}</p>
                                    </div>
                                </li>
                            ))}
                        </ol>
                        <Link to={balancePath} className={(ready ? primaryButton : secondaryButton) + ' w-full'}>
                            売上と出金へ
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    </section>
                    <PayoutSchedule />
                    <Link
                        to="/therapist/onboarding"
                        className="flex min-h-11 items-center justify-center gap-1 font-semibold text-[#21664e]"
                    >
                        公開準備を確認する
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                    {editing && token && (
                        <BankEditor
                            account={account}
                            token={token}
                            onClose={() => setEditing(false)}
                            onSaved={(next) => {
                                setData(next);
                                setEditing(false);
                                showSuccess(
                                    accountReady(next)
                                        ? '受取口座を保存しました。'
                                        : '保存しました。残りの項目をご確認ください。',
                                );
                            }}
                        />
                    )}
                </>
            )}
        </PayoutLayout>
    );
}
