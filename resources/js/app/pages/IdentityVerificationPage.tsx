import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { BookingIcon } from '../components/booking/BookingIcon';
import { AvailabilitySelect, primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { PhotoPicker } from '../components/account/PhotoPicker';
import { verificationState, verificationTarget } from '../lib/userVerification';
import { buildCurrentJstDateValue } from '../lib/datetime';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { formatDate, formatDateTime, formatRejectionReason } from '../lib/therapist';
import type { ApiEnvelope, IdentityVerificationRecord, TempFileRecord } from '../lib/types';

const documentTypeOptions = [
    { value: 'driver_license', label: '運転免許証' },
    { value: 'passport', label: 'パスポート' },
    { value: 'my_number_card', label: 'マイナンバーカード' },
    { value: 'residence_card', label: '在留カード' },
    { value: 'other', label: 'その他' },
];

async function uploadTempFile(
    token: string,
    purpose: 'identity_document' | 'selfie',
    file: File,
): Promise<TempFileRecord> {
    const formData = new FormData();
    formData.append('purpose', purpose);
    formData.append('file', file);

    const payload = await apiRequest<ApiEnvelope<TempFileRecord>>('/temp-files', {
        method: 'POST',
        token,
        body: formData,
    });

    return unwrapData(payload);
}

const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';
const field =
    'mt-1.5 block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal focus:border-emerald-700';

function VerificationForm({
    rejected,
    onSubmitted,
}: {
    rejected: boolean;
    onSubmitted: (record: IdentityVerificationRecord) => void;
}) {
    const { token } = useAuth();
    const [documentType, setDocumentType] = useState('driver_license');
    const [documentFile, setDocumentFile] = useState<File | null>(null);
    const [selfieFile, setSelfieFile] = useState<File | null>(null);
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const today = buildCurrentJstDateValue();
    const latestBirthdate =
        String(Number(today.slice(0, 4)) - 18) + (today.endsWith('-02-29') ? '-02-28' : today.slice(4));

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!token || submitting) return;
        const data = new FormData(event.currentTarget);
        if (!documentFile || !selfieFile) {
            setError(!documentFile ? '本人確認書類を選択してください。' : '顔写真を選択してください。');
            return;
        }
        setSubmitting(true);
        setError('');
        try {
            const [document, selfie] = await Promise.all([
                uploadTempFile(token, 'identity_document', documentFile),
                uploadTempFile(token, 'selfie', selfieFile),
            ]);
            const endpoint = '/me/identity-verification' + (rejected ? '/resubmit' : '');
            const payload = await apiRequest<ApiEnvelope<IdentityVerificationRecord>>(endpoint, {
                method: 'POST',
                token,
                body: {
                    full_name: String(data.get('full_name')).trim(),
                    birthdate: data.get('birthdate'),
                    self_declared_male: data.has('self_declared_male'),
                    document_type: documentType,
                    document_last4: data.get('document_last4') || undefined,
                    document_file_id: document.file_id,
                    selfie_file_id: selfie.file_id,
                },
            });
            onSubmitted(unwrapData(payload));
            window.scrollTo(0, 0);
        } catch (e) {
            setError(
                e instanceof ApiError ? e.message : '提出できませんでした。通信状況を確認して再度お試しください。',
            );
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form onSubmit={handleSubmit} onChange={() => setError('')} className="space-y-3.5">
            <fieldset disabled={submitting} className={panel + ' min-w-0 space-y-4'}>
                <h2 className="flex items-center gap-2 text-base font-bold">
                    <span className="grid size-6 place-items-center rounded-full bg-[#e3f2eb] text-sm text-[#21664e]">
                        1
                    </span>
                    書類に記載された情報
                </h2>
                <div className="grid gap-3 sm:grid-cols-2">
                    <label className="min-w-0 font-semibold">
                        氏名
                        <input
                            className={field}
                            name="full_name"
                            placeholder="山田 太郎"
                            autoComplete="name"
                            required
                            maxLength={120}
                            pattern=".*\S.*"
                        />
                    </label>
                    <label className="min-w-0 font-semibold">
                        生年月日
                        <input
                            className={field + ' appearance-none'}
                            name="birthdate"
                            type="date"
                            autoComplete="bday"
                            max={latestBirthdate}
                            required
                        />
                    </label>
                    <label className="min-w-0 font-semibold">
                        書類の種類
                        <AvailabilitySelect
                            value={documentType}
                            onChange={(e) => {
                                setDocumentType(e.target.value);
                                setDocumentFile(null);
                            }}
                        >
                            {documentTypeOptions.map((option) => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </AvailabilitySelect>
                    </label>
                    {documentType !== 'my_number_card' && (
                        <label key={documentType} className="min-w-0 font-semibold">
                            書類番号の末尾4桁 <span className="text-xs font-normal text-slate-500">任意</span>
                            <input
                                className={field}
                                name="document_last4"
                                placeholder="1234"
                                maxLength={4}
                                autoComplete="off"
                            />
                        </label>
                    )}
                </div>
            </fieldset>
            <section className={panel + ' space-y-4'}>
                <h2 className="flex items-center gap-2 text-base font-bold">
                    <span className="grid size-6 place-items-center rounded-full bg-[#e3f2eb] text-sm text-[#21664e]">
                        2
                    </span>
                    書類と顔写真
                </h2>
                <PhotoPicker
                    title="本人確認書類"
                    kind="document"
                    file={documentFile}
                    onChange={setDocumentFile}
                    disabled={submitting}
                    hint={
                        documentType === 'my_number_card'
                            ? '顔写真のある表面のみ撮影してください。個人番号がある裏面は送らないでください。'
                            : '氏名と生年月日が読めるよう、書類全体を写してください。'
                    }
                />
                <hr className="border-slate-200" />
                <PhotoPicker
                    title="顔写真（セルフィー）"
                    kind="selfie"
                    file={selfieFile}
                    onChange={setSelfieFile}
                    disabled={submitting}
                    hint="明るい場所で、顔全体が分かるように正面から撮影してください。"
                />
            </section>
            <label className="flex cursor-pointer items-start gap-3 px-1 py-2 leading-6">
                <input
                    type="checkbox"
                    required
                    name="self_declared_male"
                    disabled={submitting}
                    className="mt-0.5 size-5 shrink-0 accent-[#21664e]"
                />
                男性専用サービスの利用対象であることを申告します。
            </label>
            {error && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
                    {error}
                </p>
            )}
            <button className={primaryButton + ' w-full'} disabled={submitting} type="submit">
                {submitting ? '提出中…' : rejected ? '再提出する' : '本人確認を提出する'}
            </button>
        </form>
    );
}

export function IdentityVerificationPage({ role }: { role: 'user' | 'therapist' }) {
    const isCast = role === 'therapist';
    const { token, account, refreshAccount } = useAuth();
    const [params] = useSearchParams();
    const [record, setRecord] = useState<IdentityVerificationRecord | null>(null);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const id = params.get('therapist_id');
    const accountId = account?.public_id;
    const target = useMemo(
        () => (!isCast && accountId ? verificationTarget(accountId, id) : null),
        [isCast, accountId, id],
    );
    const backToSetup = isCast && params.get('from') !== 'profile';
    const back = backToSetup ? '/therapist/onboarding' : id && target ? target.path : `/${role}/profile`;
    const backLabel = backToSetup ? '公開準備へ戻る' : id && target ? 'キャストに戻る' : 'プロフィールへ戻る';
    usePageTitle('本人確認・年齢確認');

    useEffect(() => {
        target?.remember();
    }, [target]);

    const load = useCallback(
        async (signal?: AbortSignal) => {
            if (!token) return;
            setLoading(true);
            setFailed(false);
            try {
                const result = await apiRequest<ApiEnvelope<IdentityVerificationRecord>>('/me/identity-verification', {
                    token,
                    signal,
                });
                if (!signal?.aborted) setRecord(unwrapData(result));
            } catch (e) {
                if (signal?.aborted) return;
                if (e instanceof ApiError && e.status === 404) setRecord(null);
                else setFailed(true);
            } finally {
                if (!signal?.aborted) setLoading(false);
            }
        },
        [token],
    );

    useEffect(() => {
        const controller = new AbortController();
        void load(controller.signal);
        return () => controller.abort();
    }, [load]);

    const { ready: approved, message } = verificationState(record);
    const pending = record?.status === 'pending';
    const rejected = record?.status === 'rejected';
    const accountRecord = account?.latest_identity_verification;
    const outOfSync =
        !!record &&
        (record.status !== accountRecord?.status || record.is_age_verified !== accountRecord?.is_age_verified);
    useEffect(() => {
        // If the account refresh fails, the return link reloads the session before booking.
        if (outOfSync) void refreshAccount().catch(() => {});
    }, [outOfSync, refreshAccount, record]);

    const initialTitle = isCast ? '公開前の本人確認' : '予約前の本人確認';
    if (loading) return <LoadingScreen title="本人確認" message="審査状況を確認しています。" />;
    return (
        <BookingFlowLayout title="本人確認・年齢確認" back={back} backLabel={backLabel}>
            {failed ? (
                <section className={panel}>
                    <p role="alert">審査状況を取得できませんでした。</p>
                    <button className={secondaryButton + ' mt-3 w-full'} onClick={() => void load()}>
                        再読み込み
                    </button>
                </section>
            ) : (
                <>
                    <section className={panel + ' space-y-2'}>
                        <h2 className="flex items-center gap-2 text-base font-bold">
                            <BookingIcon
                                name={pending ? 'clock' : 'shield'}
                                className={rejected ? 'size-6 text-amber-700' : 'size-6 text-[#21664e]'}
                            />
                            {approved
                                ? '本人確認が完了しました'
                                : pending
                                  ? '審査中です'
                                  : rejected
                                    ? '再提出が必要です'
                                    : record
                                      ? '審査状況の確認'
                                      : initialTitle}
                        </h2>
                        {rejected && record?.rejection_reason_code && (
                            <div className="space-y-1.5 rounded-lg bg-amber-50 p-3 text-amber-900">
                                <h3 className="font-bold">差し戻し理由</h3>
                                <p className="font-normal leading-6">
                                    {record.rejection_reason_code === 'document_unclear'
                                        ? '書類が不鮮明です。文字が読める写真を送ってください。'
                                        : formatRejectionReason(record.rejection_reason_code)}
                                </p>
                            </div>
                        )}
                        <p className="leading-6 text-slate-700">
                            {isCast && !record
                                ? 'プロフィールの公開には18歳以上の確認が必要です。本人確認書類と顔写真をご用意ください。'
                                : isCast && approved
                                  ? '公開名とメニューの設定状況を確認しましょう。'
                                  : message}
                        </p>
                        {(!record || rejected) && (
                            <p className="text-[13px] leading-5 text-slate-600">
                                {isCast
                                    ? '書類と顔写真は運営が確認します。プロフィールに画像は掲載されません。'
                                    : '入力情報と写真は本人確認・年齢確認の審査にだけ使用します。提出後に運営が確認します。'}
                            </p>
                        )}
                        {isCast && (pending || approved) && (
                            <Link className={primaryButton + ' mt-2 w-full'} to="/therapist/onboarding">
                                {pending ? '審査中に公開準備を進める' : '公開準備を確認する'}
                                <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        )}
                        {!isCast && approved && (
                            <Link
                                className={primaryButton + ' mt-2 w-full'}
                                to={target?.path ?? '/user/therapists'}
                                reloadDocument={outOfSync}
                                onClick={target?.clear}
                            >
                                {target ? '見ていたキャストの受付状況を見る' : 'タチキャストを探す'}
                                <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        )}
                        {pending && (
                            <button className={secondaryButton + ' w-full'} onClick={() => void load()}>
                                <BookingIcon name="refresh" className="size-4" />
                                審査状況を更新
                            </button>
                        )}
                        {record && !approved && !pending && !rejected && (
                            <Link className={secondaryButton} to={`/${role}/messages?tab=support`}>
                                運営に問い合わせる
                            </Link>
                        )}
                    </section>
                    {(!record || rejected) && <VerificationForm rejected={rejected} onSubmitted={setRecord} />}
                    {record && (
                        <details className={panel} open={!rejected}>
                            <summary className="cursor-pointer font-bold">直近の提出内容</summary>
                            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-3 text-slate-600 [&_dd]:text-right">
                                <dt>書類の種類</dt>
                                <dd>
                                    {documentTypeOptions.find((o) => o.value === record.document_type)?.label ??
                                        '未設定'}
                                </dd>
                                <dt>提出日時</dt>
                                <dd>{formatDateTime(record.submitted_at)}</dd>
                                <dt>削除予定</dt>
                                <dd>{formatDate(record.purge_after)}</dd>
                            </dl>
                        </details>
                    )}
                    <div className="flex flex-wrap justify-center gap-x-6 font-semibold text-slate-600">
                        <Link className="py-3" to={`/${role}/profile`}>
                            プロフィールへ
                        </Link>
                        <Link className="py-3" to={isCast ? '/therapist/menus' : '/user/bookings'}>
                            {isCast ? 'メニュー設定へ' : '予約一覧へ'}
                        </Link>
                    </div>
                </>
            )}
        </BookingFlowLayout>
    );
}
