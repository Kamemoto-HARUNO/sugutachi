import { useEffect, useRef, useState, type FormEvent } from 'react';
import { getLatestVerification } from '../../hooks/useIdentityVerification';
import { useAuth } from '../../hooks/useAuth';
import { ApiError, apiRequest, unwrapData } from '../../lib/api';
import { buildCurrentJstDateValue } from '../../lib/datetime';
import { formatDate, formatDateTime } from '../../lib/therapist';
import type { ApiEnvelope, IdentityVerificationRecord, TempFileRecord } from '../../lib/types';
import { usePageLeaveWarning } from '../../providers/PageLeaveProvider';
import { AvailabilitySelect, primaryButton } from '../booking/AvailabilityWeek';
import { BookingIcon } from '../booking/BookingIcon';
import { PhotoPicker } from './PhotoPicker';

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

    const uploaded = unwrapData(payload);
    if (!uploaded?.file_id) throw new Error('Missing temporary file');
    return uploaded;
}

type PhotoError = { kind: 'document' | 'selfie'; message: string };

function discardUpload(token: string, file: TempFileRecord) {
    void apiRequest('/temp-files/' + encodeURIComponent(file.file_id), { token, method: 'DELETE' }).catch(() => {});
}

const panel = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';
function confirmDiscardVerification() {
    return window.confirm('入力した内容と選択した写真を破棄して移動しますか？');
}

const field =
    'mt-1.5 block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal focus:border-emerald-700';

export function VerificationForm({
    previous,
    onSubmitted,
}: {
    previous: IdentityVerificationRecord | null;
    onSubmitted: (record: IdentityVerificationRecord) => void;
}) {
    const { token } = useAuth();
    const rejected = previous?.status === 'rejected';
    const initialType =
        documentTypeOptions.find((type) => type.value === previous?.document_type)?.value ?? 'driver_license';
    const [documentType, setDocumentType] = useState(initialType);
    const form = useRef<HTMLFormElement>(null);
    const [photoError, setPhotoError] = useState<PhotoError | null>(null);
    const [checkRequired, setCheckRequired] = useState(false);
    const [ageError, setAgeError] = useState(false);
    const [hasBirthdate, setHasBirthdate] = useState(false);
    const [documentFile, setDocumentFile] = useState<File | null>(null);
    const [selfieFile, setSelfieFile] = useState<File | null>(null);
    const [error, setError] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [edited, setEdited] = useState(false);
    const dirty = edited || !!documentFile || !!selfieFile || documentType !== initialType;
    usePageLeaveWarning(dirty, submitting, confirmDiscardVerification);

    useEffect(() => {
        if (!photoError) return;
        const picker = form.current?.querySelector('[data-photo="' + photoError.kind + '"]');
        picker?.querySelector('input')?.focus({ preventScroll: true });
        picker?.scrollIntoView({ block: 'center' });
    }, [photoError]);

    const today = buildCurrentJstDateValue();
    const latestBirthdate =
        String(Number(today.slice(0, 4)) - 18) + (today.endsWith('-02-29') ? '-02-28' : today.slice(4));

    function showLatest(record: IdentityVerificationRecord) {
        onSubmitted(record);
        window.scrollTo(0, 0);
    }

    // A lost POST response does not mean the application was lost.
    async function checkReceipt(session: string) {
        try {
            const latest = await getLatestVerification(session);
            setCheckRequired(false);
            if (latest && (latest.status !== previous?.status || latest.id !== previous?.id)) {
                showLatest(latest);
            } else {
                setError('新しい提出は確認できませんでした。入力内容を確認し、もう一度提出してください。');
            }
        } catch {
            setCheckRequired(true);
            setError('提出結果を確認できませんでした。通信が回復したら、受付状況を確認してください。');
        }
    }

    async function handleSubmit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!token || submitting) return;
        if (checkRequired) {
            setSubmitting(true);
            await checkReceipt(token);
            setSubmitting(false);
            return;
        }
        const data = new FormData(event.currentTarget);
        setError('');
        if (!documentFile || !selfieFile) {
            setPhotoError(
                !documentFile
                    ? { kind: 'document', message: '本人確認書類を選択してください。' }
                    : { kind: 'selfie', message: '顔写真を選択してください。' },
            );
            return;
        }
        setSubmitting(true);
        setPhotoError(null);
        const [document, selfie] = await Promise.allSettled([
            uploadTempFile(token, 'identity_document', documentFile),
            uploadTempFile(token, 'selfie', selfieFile),
        ]);
        if (document.status === 'rejected' || selfie.status === 'rejected') {
            if (document.status === 'fulfilled') discardUpload(token, document.value);
            if (selfie.status === 'fulfilled') discardUpload(token, selfie.value);
            const failure = document.status === 'rejected' ? document : selfie;
            const status =
                failure.status === 'rejected' && failure.reason instanceof ApiError ? failure.reason.status : 0;
            setPhotoError({
                kind: document.status === 'rejected' ? 'document' : 'selfie',
                message:
                    status === 413 || status === 422
                        ? 'ファイルの形式とサイズを確認し、選び直してください。'
                        : 'アップロードできませんでした。通信状況を確認して、もう一度提出してください。',
            });
            setSubmitting(false);
            return;
        }
        try {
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
                    document_file_id: document.value.file_id,
                    selfie_file_id: selfie.value.file_id,
                },
            });
            const record = unwrapData(payload);
            if (record?.status !== 'pending') return await checkReceipt(token);
            showLatest(record);
        } catch (e) {
            if (e instanceof ApiError && (e.status === 422 || e.status === 409)) {
                discardUpload(token, document.value);
                discardUpload(token, selfie.value);
            }
            if (!(e instanceof ApiError) || e.status === 409 || e.status >= 500) {
                await checkReceipt(token);
            } else if (e.errors?.document_file_id || e.errors?.selfie_file_id) {
                setPhotoError({
                    kind: e.errors.document_file_id ? 'document' : 'selfie',
                    message: 'ファイルを確認できませんでした。選び直してください。',
                });
            } else {
                setError(
                    e.errors?.birthdate
                        ? '生年月日をご確認ください。18歳以上の方が対象です。'
                        : e.errors?.full_name
                          ? '書類に記載された氏名を120文字以内で入力してください。'
                          : '提出できませんでした。入力内容と通信状況を確認して、もう一度お試しください。',
                );
            }
        } finally {
            setSubmitting(false);
        }
    }

    return (
        <form
            onSubmit={handleSubmit}
            ref={form}
            onChange={(event) => {
                const data = new FormData(event.currentTarget);
                setEdited(
                    !!(
                        data.get('full_name') ||
                        data.get('birthdate') ||
                        data.get('document_last4') ||
                        data.has('self_declared_male')
                    ),
                );
                if (!checkRequired) setError('');
            }}
            className="space-y-3.5 [&_input]:scroll-mt-32 [&_select]:scroll-mt-32"
        >
            <fieldset disabled={submitting} className={panel + ' min-w-0 space-y-4'}>
                <h2 className="flex items-center gap-2 text-base font-bold">
                    <span className="grid size-6 place-items-center rounded-full bg-[#e3f2eb] text-sm text-[#21664e]">
                        1
                    </span>
                    書類に記載された情報
                </h2>
                <p className="text-[13px] leading-5 text-slate-600">「任意」以外はすべて必須です。</p>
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
                        <span className="relative mt-1.5 block">
                            <input
                                className={field + ' peer mt-0! appearance-none'}
                                name="birthdate"
                                type="date"
                                autoComplete="bday"
                                max={latestBirthdate}
                                aria-invalid={ageError || undefined}
                                aria-describedby={ageError ? 'birthdate-error' : undefined}
                                onChange={({ target }) => {
                                    setHasBirthdate(!!target.value);
                                    setAgeError(target.validity.rangeOverflow);
                                }}
                                required
                            />
                            {!hasBirthdate && (
                                <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute inset-px flex items-center justify-between rounded-[11px] bg-white px-3 text-base font-normal text-slate-500 peer-focus:hidden"
                                >
                                    年 / 月 / 日
                                    <BookingIcon name="calendar" className="size-4" />
                                </span>
                            )}
                        </span>
                        {ageError && (
                            <span id="birthdate-error" role="alert" className="mt-1 block text-sm text-red-800">
                                18歳以上の方が対象です。生年月日をご確認ください。
                            </span>
                        )}
                    </label>
                    <label className="min-w-0 font-semibold">
                        書類の種類
                        <AvailabilitySelect
                            value={documentType}
                            onChange={(e) => {
                                setDocumentType(e.target.value);
                                setDocumentFile(null);
                                if (photoError?.kind === 'document') setPhotoError(null);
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
                <p className="text-[13px] leading-5 text-slate-600">
                    書類と顔写真は審査のみに使用し、プロフィールには掲載しません。
                </p>
                <PhotoPicker
                    key={documentType}
                    title="本人確認書類"
                    kind="document"
                    file={documentFile}
                    validationError={photoError?.kind === 'document' ? photoError.message : undefined}
                    onChange={(file) => {
                        setDocumentFile(file);
                        if (photoError?.kind === 'document') setPhotoError(null);
                        if (!checkRequired) setError('');
                    }}
                    disabled={submitting}
                    hint={
                        documentType === 'my_number_card' ? (
                            <strong className="block rounded-lg bg-amber-50 p-3 text-amber-950">
                                顔写真のある表面のみ撮影してください。個人番号がある裏面は送らないでください。
                            </strong>
                        ) : (
                            '氏名と生年月日が読めるよう、書類全体を写してください。'
                        )
                    }
                />
                <hr className="border-slate-200" />
                <PhotoPicker
                    title="顔写真（セルフィー）"
                    kind="selfie"
                    file={selfieFile}
                    validationError={photoError?.kind === 'selfie' ? photoError.message : undefined}
                    onChange={(file) => {
                        setSelfieFile(file);
                        if (photoError?.kind === 'selfie') setPhotoError(null);
                        if (!checkRequired) setError('');
                    }}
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
                <span className="text-pretty">男性専用サービスの利用対象であることを申告します。</span>
            </label>
            {error && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
                    {error}
                </p>
            )}
            <button
                className={primaryButton + ' w-full'}
                disabled={submitting}
                formNoValidate={checkRequired}
                type="submit"
            >
                {checkRequired
                    ? submitting
                        ? '確認中…'
                        : '受付状況を確認する'
                    : submitting
                      ? '提出中…'
                      : rejected
                        ? '再提出する'
                        : '本人確認を提出する'}
            </button>
        </form>
    );
}

export function RejectionReason({ code }: { code: string | null }) {
    const reason = code?.trim();
    return (
        <div className="space-y-1.5 rounded-xl bg-amber-50 p-3 text-amber-950">
            <h3 className="font-bold">差し戻し理由</h3>
            <p className="whitespace-pre-wrap font-normal leading-6 [overflow-wrap:anywhere]">
                {reason === 'document_unclear'
                    ? '書類が不鮮明です。文字が読める写真を送ってください。'
                    : reason
                      ? reason
                      : '理由の詳細は運営にお問い合わせください。'}
            </p>
        </div>
    );
}

export function VerificationDetails({ record }: { record: IdentityVerificationRecord }) {
    const documentType = documentTypeOptions.find((option) => option.value === record.document_type);
    return (
        <details className={panel + ' group'} open={record.status !== 'rejected'}>
            <summary className="flex min-h-11 -my-2.5 cursor-pointer list-none items-center justify-between gap-2 font-bold [&::-webkit-details-marker]:hidden">
                直近の提出内容
                <BookingIcon name="arrow" className="size-4 rotate-90 text-slate-500 group-open:-rotate-90" />
            </summary>
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-3 text-slate-600 [&_dd]:text-right">
                <dt>書類の種類</dt>
                <dd>{documentType?.label ?? '未設定'}</dd>
                <dt>提出日時</dt>
                <dd>{formatDateTime(record.submitted_at)}</dd>
                {record.reviewed_at && (
                    <>
                        <dt>審査日時</dt>
                        <dd>{formatDateTime(record.reviewed_at)}</dd>
                    </>
                )}
                {record.purge_after && (record.document_file_url !== null || record.selfie_file_url !== null) && (
                    <>
                        <dt>画像の削除予定</dt>
                        <dd>{formatDate(record.purge_after)}</dd>
                    </>
                )}
            </dl>
        </details>
    );
}
