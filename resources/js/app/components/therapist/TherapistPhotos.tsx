import { useEffect, useRef, useState } from 'react';
import { useToast } from '../../hooks/useToast';
import { apiRequest, getFieldError } from '../../lib/api';
import { formatDateTime, formatRejectionReason } from '../../lib/therapist';
import type { ApiEnvelope, SelfProfilePhotoSummary as Photo, TempFileRecord } from '../../lib/types';
import { PhotoPicker } from '../account/PhotoPicker';
import { primaryButton, secondaryButton } from '../booking/AvailabilityWeek';
import { BookingIcon } from '../booking/BookingIcon';

type Visibility = Photo['visibility'];
type Selection = { visibility: Visibility; photo?: Photo };
type PhotoActions = {
    token: string;
    onAdd: (photo: Photo) => void;
    onDelete: (id: number) => void;
};
const privateLimit = 3;
const scopes = {
    public: {
        label: '公開写真',
        description: 'プロフィール公開中は、ログインしていない方も閲覧できます。',
    },
    private: {
        label: '非公開写真',
        description:
            '本人確認済みの会員が24時間に1回、全写真あわせて5秒間閲覧できます。透かしが入り、閲覧履歴が残ります。',
    },
};

export function countActivePhotos(photos: Photo[]) {
    return photos.filter((photo) => photo.status === 'approved' || photo.status === 'pending').length;
}

function review(status: string) {
    if (status === 'approved') return { label: '承認済み', style: 'bg-emerald-50 text-emerald-800' };
    if (status === 'rejected') return { label: '差し戻し', style: 'bg-rose-50 text-rose-800' };
    return { label: '確認中', style: 'bg-amber-50 text-amber-900' };
}

function PhotoImage({ photo, full = false }: { photo: Photo; full?: boolean }) {
    const [failed, setFailed] = useState(false);
    return photo.url && !failed ? (
        <img
            src={photo.url}
            alt={full ? scopes[photo.visibility].label : ''}
            onError={() => setFailed(true)}
            className={
                full
                    ? 'mx-auto max-h-[36dvh] rounded-xl object-contain'
                    : 'aspect-square w-full rounded-xl object-cover'
            }
        />
    ) : (
        <span className="grid aspect-square max-h-52 place-items-center rounded-xl bg-slate-100 px-1 text-xs text-slate-600">
            表示できません
        </span>
    );
}

function PhotoGroup({
    visibility,
    photos,
    onSelect,
}: {
    visibility: Visibility;
    photos: Photo[];
    onSelect: (item: Selection) => void;
}) {
    const { label, description } = scopes[visibility];
    const restricted = visibility === 'private';
    const used = countActivePhotos(photos);
    const full = restricted && used >= privateLimit;
    return (
        <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex items-center gap-2 text-[#21664e]">
                {restricted ? (
                    <BookingIcon name="shield" />
                ) : (
                    <svg
                        aria-hidden="true"
                        className="size-5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinejoin="round"
                    >
                        <rect x="3" y="3" width="18" height="18" rx="3" />
                        <circle cx="9" cy="9" r="2" />
                        <path d="m4 19 5-5 3 3 4-6 5 6" />
                    </svg>
                )}
                <h2 className="flex-1 text-base font-bold text-slate-900">{label}</h2>
                <span className="text-[13px] font-semibold text-slate-600">
                    {used !== photos.length && (
                        <span className="mr-2 text-xs text-rose-700">差し戻し {photos.length - used}枚</span>
                    )}
                    {restricted ? used + ' / ' + privateLimit : used}枚
                </span>
            </div>
            <p className="text-[13px] leading-5 text-slate-600">{description}</p>
            <div className="grid grid-cols-3 items-start gap-x-2 gap-y-3 sm:grid-cols-4 sm:gap-x-3">
                {photos.map((photo, index) => {
                    const status = review(photo.status);
                    return (
                        <button
                            key={photo.id}
                            type="button"
                            onClick={() => onSelect({ visibility, photo })}
                            aria-label={label + ' ' + (index + 1) + '枚目 ' + status.label + 'の詳細'}
                            className="space-y-1.5 rounded-xl"
                        >
                            <PhotoImage photo={photo} />
                            <span
                                className={
                                    'inline-block rounded-full px-2 py-0.5 text-[11px] font-bold ' + status.style
                                }
                            >
                                {status.label}
                            </span>
                        </button>
                    );
                })}
                {!full && (
                    <button
                        type="button"
                        aria-label={label + 'を追加'}
                        onClick={() => onSelect({ visibility })}
                        className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-[#60967f] bg-[#f3f9f6] text-[13px] font-bold text-[#21664e] hover:bg-emerald-50"
                    >
                        <svg
                            aria-hidden="true"
                            className="size-6"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeLinecap="round"
                            strokeWidth="2"
                        >
                            <path d="M4 12h16M12 4v16" />
                        </svg>
                        追加
                    </button>
                )}
            </div>
            {restricted && (full || used !== photos.length) && (
                <p className="text-xs leading-5 text-slate-600">
                    承認済み・確認中の写真は合計{privateLimit}枚までです。
                    {full && '入れ替えるには、先に対象の写真を削除してください。'}
                </p>
            )}
        </section>
    );
}

function PhotoDialog({
    token,
    selection: { visibility, photo },
    onAdd,
    onDelete,
    onClose,
}: PhotoActions & {
    selection: Selection;
    onClose: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [confirming, setConfirming] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const { showSuccess } = useToast();
    const { label, description } = scopes[visibility];
    const status = photo && review(photo.status);

    useEffect(() => {
        const element = dialog.current!;
        const previous = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        element.showModal();
        return () => {
            element.close();
            document.body.style.overflow = previous;
        };
    }, []);

    async function add() {
        if (!file || busy) return;
        setBusy(true);
        setError('');
        try {
            const form = new FormData();
            form.append('purpose', 'profile_photo');
            form.append('file', file);
            const temp = await apiRequest<ApiEnvelope<TempFileRecord>>('/temp-files', {
                token,
                method: 'POST',
                body: form,
            });
            const result = await apiRequest<ApiEnvelope<Photo>>('/me/profile/photos', {
                token,
                method: 'POST',
                body: { temp_file_id: temp.data.file_id, usage_type: 'therapist_profile', visibility },
            });
            onAdd(result.data);
            onClose();
            showSuccess(label + 'を追加しました。');
        } catch (e) {
            setError(
                visibility === 'private' && getFieldError(e, 'visibility')
                    ? '非公開写真は最大3枚です。登録済みの写真をご確認ください。'
                    : '写真を追加できませんでした。画像と通信状況を確認し、もう一度お試しください。',
            );
        } finally {
            setBusy(false);
        }
    }

    async function remove() {
        if (!photo || !confirming || busy) return;
        setBusy(true);
        setError('');
        try {
            await apiRequest<null>('/me/profile/photos/' + photo.id, { token, method: 'DELETE' });
            onDelete(photo.id);
            onClose();
            showSuccess(label + 'を削除しました。');
        } catch {
            setError('写真を削除できませんでした。もう一度お試しください。');
        } finally {
            setBusy(false);
        }
    }

    return (
        <dialog
            ref={dialog}
            aria-labelledby="photo-title"
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) onClose();
            }}
            className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-1.5rem)] max-w-md space-y-4 overflow-y-auto rounded-2xl bg-white p-4 text-sm text-[#17202b] shadow-xl backdrop:bg-slate-900/45"
        >
            <div className="flex items-center justify-between">
                <h2 id="photo-title" className="text-lg font-bold">
                    {label}
                    {photo ? (confirming ? 'を削除' : 'の詳細') : 'を追加'}
                </h2>
                <button
                    type="button"
                    disabled={busy}
                    onClick={onClose}
                    className="-mr-2 min-h-11 px-2 font-bold text-[#21664e]"
                >
                    閉じる
                </button>
            </div>
            {photo && status ? (
                <>
                    <PhotoImage photo={photo} full />
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span className={'rounded-full px-2 py-1 font-bold ' + status.style}>{status.label}</span>
                        登録日　{formatDateTime(photo.created_at)}
                    </div>
                    {photo.status === 'rejected' && photo.rejection_reason_code && (
                        <p className="rounded-xl bg-rose-50 p-3 text-rose-800">
                            差し戻し理由　{formatRejectionReason(photo.rejection_reason_code)}
                        </p>
                    )}
                </>
            ) : (
                <>
                    <p className="rounded-xl bg-[#edf6f1] p-3 text-[13px] leading-5 text-[#174d3b]">{description}</p>
                    <PhotoPicker
                        title="追加する写真"
                        hint="撮影するか、端末から写真を1枚選んでください。"
                        kind="profile"
                        disabled={busy}
                        file={file}
                        onChange={(next) => {
                            setFile(next);
                            setError('');
                        }}
                    />
                </>
            )}
            {error && (
                <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
                    {error}
                </p>
            )}
            {!photo ? (
                <button type="button" className={primaryButton + ' w-full'} disabled={busy || !file} onClick={add}>
                    {busy ? '追加中…' : label + 'として追加'}
                </button>
            ) : confirming ? (
                <>
                    <p role="alert" className="font-semibold">
                        この写真を削除しますか？ 削除すると元に戻せません。
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            className={secondaryButton}
                            disabled={busy}
                            onClick={() => {
                                setConfirming(false);
                                setError('');
                            }}
                        >
                            キャンセル
                        </button>
                        <button
                            type="button"
                            className="min-h-12 rounded-xl bg-rose-700 font-bold text-white disabled:opacity-60"
                            disabled={busy}
                            onClick={remove}
                        >
                            {busy ? '削除中…' : '削除する'}
                        </button>
                    </div>
                </>
            ) : (
                <button
                    type="button"
                    className="min-h-12 w-full rounded-xl border border-rose-200 font-bold text-rose-700"
                    onClick={() => setConfirming(true)}
                >
                    この写真を削除
                </button>
            )}
        </dialog>
    );
}

export function TherapistPhotos({
    publicPhotos,
    privatePhotos,
    ...actions
}: PhotoActions & {
    publicPhotos: Photo[];
    privatePhotos: Photo[];
}) {
    const [selection, setSelection] = useState<Selection | null>(null);
    return (
        <>
            <PhotoGroup visibility="public" photos={publicPhotos} onSelect={setSelection} />
            <PhotoGroup visibility="private" photos={privatePhotos} onSelect={setSelection} />
            {selection && <PhotoDialog {...actions} selection={selection} onClose={() => setSelection(null)} />}
        </>
    );
}
