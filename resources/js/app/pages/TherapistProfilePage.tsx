import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { formatJstDateTime } from '../lib/datetime';
import { formatRejectionReason } from '../lib/therapist';
import type {
    ApiEnvelope,
    MeProfileRecord,
    SelfProfilePhotoSummary,
    TempFileRecord,
    TherapistProfileRecord,
} from '../lib/types';

async function uploadProfilePhotoTempFile(token: string, file: File): Promise<TempFileRecord> {
    const formData = new FormData();
    formData.append('purpose', 'profile_photo');
    formData.append('file', file);

    const payload = await apiRequest<ApiEnvelope<TempFileRecord>>('/temp-files', {
        method: 'POST',
        token,
        body: formData,
    });

    return unwrapData(payload);
}

function photoStatusLabel(status: string): string {
    switch (status) {
        case 'pending':
            return '確認中';
        case 'approved':
            return '公開中';
        case 'rejected':
            return '非公開';
        default:
            return status;
    }
}

function photoStatusTone(status: string): string {
    switch (status) {
        case 'approved':
            return 'border-emerald-400/30 bg-emerald-400/10 text-emerald-100';
        case 'pending':
            return 'border-amber-300/30 bg-amber-300/10 text-amber-100';
        case 'rejected':
            return 'border-rose-300/30 bg-rose-300/10 text-rose-100';
        default:
            return 'border-white/10 bg-white/5 text-slate-300';
    }
}

function photoVisibilityLabel(visibility: 'public' | 'private'): string {
    return visibility === 'private' ? '非公開写真' : '公開写真';
}

function formatFileSize(sizeBytes: number): string {
    if (sizeBytes < 1024 * 1024) {
        return `${Math.max(1, Math.round(sizeBytes / 1024))}KB`;
    }

    return `${(sizeBytes / (1024 * 1024)).toFixed(1)}MB`;
}

function toOptionalNumber(value: string): number | null {
    if (!value.trim()) {
        return null;
    }

    const parsed = Number(value);

    return Number.isFinite(parsed) ? parsed : null;
}

export function TherapistProfilePage() {
    const { token } = useAuth();
    const [meProfile, setMeProfile] = useState<MeProfileRecord | null>(null);
    const [profile, setProfile] = useState<TherapistProfileRecord | null>(null);
    const [publicName, setPublicName] = useState('');
    const [bio, setBio] = useState('');
    const [heightCm, setHeightCm] = useState('');
    const [weightKg, setWeightKg] = useState('');
    const [pSizeCm, setPSizeCm] = useState('');
    const [trainingStatus, setTrainingStatus] = useState('none');
    const [error, setError] = useState<string | null>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);
    const [photoSuccessMessage, setPhotoSuccessMessage] = useState<string | null>(null);
    const [successMessage, setSuccessMessage] = useState<string | null>(null);
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
    const [photoVisibility, setPhotoVisibility] = useState<'public' | 'private'>('public');
    const [isLoading, setIsLoading] = useState(true);
    const [isSavingProfile, setIsSavingProfile] = useState(false);
    const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
    const [isDeletingPhotoId, setIsDeletingPhotoId] = useState<number | null>(null);

    usePageTitle('タチキャストプロフィール');
    useToastOnMessage(successMessage, 'success');
    useToastOnMessage(error, 'error');
    useToastOnMessage(photoSuccessMessage, 'success');
    useToastOnMessage(photoError, 'error');

    const loadData = useCallback(async () => {
        if (!token) {
            return;
        }

        const [meProfilePayload, profilePayload] = await Promise.all([
            apiRequest<ApiEnvelope<MeProfileRecord>>('/me/profile', { token }),
            apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist-profile', { token }),
        ]);

        const nextMeProfile = unwrapData(meProfilePayload);
        const nextProfile = unwrapData(profilePayload);

        setMeProfile(nextMeProfile);
        setProfile(nextProfile);
        setPublicName(nextProfile.public_name ?? '');
        setBio(nextProfile.bio ?? '');
        setHeightCm(nextProfile.height_cm != null ? String(nextProfile.height_cm) : '');
        setWeightKg(nextProfile.weight_kg != null ? String(nextProfile.weight_kg) : '');
        setPSizeCm(nextProfile.p_size_cm != null ? String(nextProfile.p_size_cm) : '');
        setTrainingStatus(nextProfile.training_status ?? 'none');
    }, [token]);

    useEffect(() => {
        let isMounted = true;

        void loadData()
            .catch((requestError: unknown) => {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError
                        ? requestError.message
                        : 'プロフィール情報の取得に失敗しました。';

                setError(message);
            })
            .finally(() => {
                if (isMounted) {
                    setIsLoading(false);
                }
            });

        return () => {
            isMounted = false;
        };
    }, [loadData]);

    const therapistPhotos = useMemo(
        () => (meProfile?.photos ?? []).filter((photo) => photo.usage_type === 'therapist_profile'),
        [meProfile],
    );
    const privateTherapistPhotos = useMemo(
        () => therapistPhotos.filter((photo) => photo.visibility === 'private'),
        [therapistPhotos],
    );
    const isPrivatePhotoLimitReached = privateTherapistPhotos.length >= 3;
    useEffect(() => {
        if (!photoFile) {
            setPhotoPreviewUrl((currentUrl) => {
                if (currentUrl) {
                    URL.revokeObjectURL(currentUrl);
                }

                return null;
            });

            return;
        }

        const nextPreviewUrl = URL.createObjectURL(photoFile);

        setPhotoPreviewUrl((currentUrl) => {
            if (currentUrl) {
                URL.revokeObjectURL(currentUrl);
            }

            return nextPreviewUrl;
        });

        return () => {
            URL.revokeObjectURL(nextPreviewUrl);
        };
    }, [photoFile]);

    useEffect(() => {
        if (isLoading || window.location.hash !== '#profile-photos') {
            return;
        }

        window.requestAnimationFrame(() => {
            document.getElementById('profile-photos')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    }, [isLoading]);

    function handlePhotoFileChange(event: ChangeEvent<HTMLInputElement>) {
        const nextFile = event.target.files?.[0] ?? null;

        if (!nextFile) {
            setPhotoFile(null);
            setPhotoError(null);
            return;
        }

        const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];

        if (!allowedMimeTypes.includes(nextFile.type)) {
            setPhotoFile(null);
            setPhotoSuccessMessage(null);
            setPhotoError('jpg / png / webp の画像を選択してください。');
            return;
        }

        if (nextFile.size > 10 * 1024 * 1024) {
            setPhotoFile(null);
            setPhotoSuccessMessage(null);
            setPhotoError('画像サイズは10MB以下にしてください。');
            return;
        }

        setPhotoError(null);
        setPhotoSuccessMessage(null);
        setPhotoFile(nextFile);
    }

    async function refreshAfterMutation(nextSuccessMessage?: string) {
        await loadData();
        if (nextSuccessMessage) {
            setSuccessMessage(nextSuccessMessage);
        }
    }

    async function refreshAfterPhotoMutation(nextSuccessMessage?: string) {
        await loadData();
        if (nextSuccessMessage) {
            setPhotoSuccessMessage(nextSuccessMessage);
        }
    }

    async function handleProfileSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!token) {
            return;
        }

        setIsSavingProfile(true);
        setError(null);
        setSuccessMessage(null);

        try {
            const payload = await apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist-profile', {
                method: 'PUT',
                token,
                body: {
                    public_name: publicName,
                    bio,
                    height_cm: toOptionalNumber(heightCm),
                    weight_kg: toOptionalNumber(weightKg),
                    p_size_cm: toOptionalNumber(pSizeCm),
                    training_status: trainingStatus,
                },
            });

            const nextProfile = unwrapData(payload);
            setProfile(nextProfile);
            await refreshAfterMutation('プロフィールを保存しました。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : 'プロフィールの保存に失敗しました。';

            setError(message);
        } finally {
            setIsSavingProfile(false);
        }
    }

    async function handlePhotoUpload(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!token || !photoFile) {
            return;
        }

        if (photoVisibility === 'private' && isPrivatePhotoLimitReached) {
            setPhotoError('非公開写真は最大3枚までです。既存の非公開写真を削除してから追加してください。');
            return;
        }

        setIsUploadingPhoto(true);
        setError(null);
        setPhotoError(null);
        setPhotoSuccessMessage(null);
        setSuccessMessage(null);

        try {
            const tempFile = await uploadProfilePhotoTempFile(token, photoFile);

            await apiRequest<ApiEnvelope<SelfProfilePhotoSummary>>('/me/profile/photos', {
                method: 'POST',
                token,
                body: {
                    temp_file_id: tempFile.file_id,
                    usage_type: 'therapist_profile',
                    visibility: photoVisibility,
                },
            });

            const uploadedVisibility = photoVisibility;
            setPhotoFile(null);
            setPhotoVisibility('public');
            await refreshAfterPhotoMutation(
                uploadedVisibility === 'private'
                    ? '非公開写真を追加しました。公開プロフィールには表示されません。'
                    : '公開写真を追加しました。公開プロフィールに反映されます。',
            );
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : 'プロフィール写真の追加に失敗しました。';

            setPhotoError(message);
        } finally {
            setIsUploadingPhoto(false);
        }
    }

    async function deletePhoto(photoId: number) {
        if (!token) {
            return;
        }

        setIsDeletingPhotoId(photoId);
        setError(null);
        setPhotoError(null);
        setPhotoSuccessMessage(null);
        setSuccessMessage(null);

        try {
            await apiRequest<null>(`/me/profile/photos/${photoId}`, {
                method: 'DELETE',
                token,
            });

            await refreshAfterPhotoMutation('プロフィール写真を削除しました。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : 'プロフィール写真の削除に失敗しました。';

            setPhotoError(message);
        } finally {
            setIsDeletingPhotoId(null);
        }
    }

    if (isLoading) {
        return <LoadingScreen title="プロフィールを読み込み中" message="公開プロフィールと写真を準備しています。" />;
    }

    return (
        <div className="space-y-8">
            {profile?.rejected_reason_code ? (
                <div className="rounded-2xl border border-amber-300/20 bg-amber-300/10 px-4 py-3 text-sm leading-7 text-amber-100">
                    差し戻し理由: {formatRejectionReason(profile.rejected_reason_code)}
                </div>
            ) : null}

            <div className="flex flex-wrap gap-3">
                {profile?.public_id ? (
                    <Link
                        to={`/therapists/${profile.public_id}`}
                        className="inline-flex items-center rounded-full border border-white/10 px-4 py-2 text-sm text-slate-200 transition hover:bg-white/5"
                    >
                        自分のページを確認
                    </Link>
                ) : null}
            </div>

            <form onSubmit={handleProfileSave} className="space-y-5 rounded-[24px] border border-white/10 bg-white/5 p-6">
                <div className="space-y-2">
                    <p className="text-xs font-semibold tracking-wide text-rose-200">基本情報</p>
                    <h2 className="text-xl font-semibold text-white">公開プロフィール</h2>
                </div>

                <label className="space-y-2">
                    <span className="text-sm font-semibold text-white">公開名</span>
                    <input
                        value={publicName}
                        onChange={(event) => setPublicName(event.target.value)}
                        className="w-full rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm text-white outline-none transition focus:border-rose-300/50"
                        placeholder="公開用の表示名"
                        required
                    />
                </label>

                <div className="grid gap-4 md:grid-cols-2">
                    <label className="space-y-2">
                        <span className="text-sm font-semibold text-white">年齢</span>
                        <input
                            value={profile?.age != null ? `${profile.age}歳` : ''}
                            readOnly
                            disabled
                            className="w-full rounded-[18px] border border-white/10 bg-[#0c141d] px-4 py-3 text-sm text-slate-300 outline-none"
                            placeholder="本人確認後に自動表示"
                        />
                        <p className="text-xs leading-6 text-slate-400">
                            本人確認で提出した生年月日から自動で計算されます。ここでは変更できません。
                        </p>
                    </label>

                    <label className="space-y-2">
                        <span className="text-sm font-semibold text-white">身長（cm）</span>
                        <input
                            type="number"
                            min={100}
                            max={250}
                            value={heightCm}
                            onChange={(event) => setHeightCm(event.target.value)}
                            className="w-full rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm text-white outline-none transition focus:border-rose-300/50"
                            placeholder="175"
                        />
                    </label>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                    <label className="space-y-2">
                        <span className="text-sm font-semibold text-white">体重（kg）</span>
                        <input
                            type="number"
                            min={30}
                            max={250}
                            value={weightKg}
                            onChange={(event) => setWeightKg(event.target.value)}
                            className="w-full rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm text-white outline-none transition focus:border-rose-300/50"
                            placeholder="68"
                        />
                    </label>

                    <label className="space-y-2">
                        <span className="text-sm font-semibold text-white">Pサイズ（cm）</span>
                        <input
                            type="number"
                            min={1}
                            max={50}
                            value={pSizeCm}
                            onChange={(event) => setPSizeCm(event.target.value)}
                            className="w-full rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm text-white outline-none transition focus:border-rose-300/50"
                            placeholder="15"
                        />
                    </label>
                </div>

                <label className="space-y-2">
                    <span className="text-sm font-semibold text-white">自己紹介</span>
                    <textarea
                        value={bio}
                        onChange={(event) => setBio(event.target.value)}
                        rows={6}
                        className="w-full rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm text-white outline-none transition focus:border-rose-300/50"
                        placeholder="対応の雰囲気や得意なケア、安心してもらうための自己紹介を入力"
                    />
                </label>

                <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="inline-flex items-center rounded-full bg-rose-300 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isSavingProfile ? '保存中...' : 'プロフィールを保存する'}
                </button>
            </form>

            <section id="profile-photos" className="space-y-5 rounded-[24px] border border-white/10 bg-white/5 p-6">
                <div className="space-y-2">
                    <p className="text-xs font-semibold tracking-wide text-rose-200">写真</p>
                    <h2 className="text-xl font-semibold text-white">プロフィール写真</h2>
                    <p className="text-sm leading-7 text-slate-300">
                        顔や雰囲気が分かる写真を登録します。公開写真はプロフィールに表示され、非公開写真は自分だけが管理できる控えとして保存されます。
                    </p>
                </div>

                <form onSubmit={handlePhotoUpload} className="space-y-4 rounded-[22px] border border-white/10 bg-[#111923] p-5">
                    <div className="space-y-2">
                        <p className="text-sm font-semibold text-white">公開設定</p>
                        <div className="flex flex-wrap gap-3">
                            {([
                                { value: 'public', label: '公開写真', description: 'プロフィールにそのまま表示されます。' },
                                { value: 'private', label: '非公開写真', description: '公開プロフィールには表示されません。' },
                            ] as const).map((option) => (
                                <button
                                    key={option.value}
                                    type="button"
                                    onClick={() => setPhotoVisibility(option.value)}
                                    className={[
                                        'rounded-2xl border px-4 py-3 text-left text-sm transition',
                                        photoVisibility === option.value
                                            ? 'border-rose-300/40 bg-rose-300/10 text-white'
                                            : 'border-white/10 bg-white/5 text-slate-300 hover:bg-white/10',
                                    ].join(' ')}
                                >
                                    <p className="font-semibold">{option.label}</p>
                                    <p className="mt-1 text-xs leading-6 text-slate-400">{option.description}</p>
                                </button>
                            ))}
                        </div>
                        <p className="text-xs leading-6 text-slate-400">
                            非公開写真は最大3枚までです。現在 {privateTherapistPhotos.length} / 3 枚登録しています。
                        </p>
                    </div>

                <label className="block space-y-2">
                    <span className="text-sm font-semibold text-white">写真を追加</span>
                    <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp"
                        onChange={handlePhotoFileChange}
                        className="block w-full rounded-[18px] border border-white/10 bg-transparent px-4 py-3 text-sm text-white"
                    />
                    <p className="text-xs text-slate-400">
                        {photoFile ? photoFile.name : 'jpg / png / webp の画像を選択'}
                    </p>
                </label>

                {photoFile && photoPreviewUrl ? (
                    <div className="rounded-[20px] border border-white/10 bg-white/5 p-4">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                            <div className="h-28 w-28 overflow-hidden rounded-[18px] bg-[#1d2a37]">
                                <img src={photoPreviewUrl} alt="" className="h-full w-full object-cover" />
                            </div>
                            <div className="space-y-2 text-sm text-slate-300">
                                <p className="font-semibold text-white">{photoFile.name}</p>
                                <p>{formatFileSize(photoFile.size)}</p>
                                <p className="text-xs leading-6 text-slate-400">
                                    {photoVisibility === 'private'
                                        ? '非公開写真もここでプレビューしながら管理できます。'
                                        : '明るくて見やすい写真ほど、公開後の安心感につながります。'}
                                </p>
                                <button
                                    type="button"
                                    onClick={() => setPhotoFile(null)}
                                    className="inline-flex items-center rounded-full border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/5"
                                >
                                    選択を取り消す
                                </button>
                            </div>
                        </div>
                    </div>
                ) : null}

                <button
                    type="submit"
                    disabled={isUploadingPhoto || !photoFile || (photoVisibility === 'private' && isPrivatePhotoLimitReached)}
                    className="inline-flex items-center rounded-full bg-rose-300 px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {isUploadingPhoto ? 'アップロード中...' : '写真を追加する'}
                </button>
            </form>

            {therapistPhotos.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                    {therapistPhotos.map((photo) => (
                        <article
                            key={photo.id}
                            className="overflow-hidden rounded-[22px] border border-white/10 bg-[#111923]"
                        >
                            <div className="aspect-[1.05] bg-[#1d2a37]">
                                {photo.url ? (
                                    <img src={photo.url} alt="" className="h-full w-full object-cover" />
                                ) : (
                                    <div className="flex h-full items-center justify-center text-sm font-semibold text-slate-400">
                                        画像を準備中
                                    </div>
                                )}
                            </div>
                            <div className="space-y-3 px-4 py-4 text-sm text-slate-300">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200">
                                        {photoVisibilityLabel(photo.visibility)}
                                    </span>
                                    <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${photoStatusTone(photo.status)}`}>
                                        {photoStatusLabel(photo.status)}
                                    </span>
                                </div>

                                {photo.rejection_reason_code ? (
                                    <p className="text-xs leading-6 text-rose-200">
                                        差し戻し理由: {formatRejectionReason(photo.rejection_reason_code)}
                                    </p>
                                ) : (
                                    <p className="text-xs leading-6 text-slate-400">
                                        登録日時: {formatJstDateTime(photo.created_at, {
                                            month: 'numeric',
                                            day: 'numeric',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                        }) ?? '未設定'}
                                    </p>
                                )}

                                <button
                                    type="button"
                                    onClick={() => {
                                        void deletePhoto(photo.id);
                                    }}
                                    disabled={isDeletingPhotoId === photo.id}
                                    className="inline-flex items-center rounded-full border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {isDeletingPhotoId === photo.id ? '削除中...' : '削除'}
                                </button>
                            </div>
                        </article>
                    ))}
                </div>
            ) : (
                <div className="rounded-[22px] border border-dashed border-white/15 bg-[#111923] px-4 py-5 text-sm leading-7 text-slate-300">
                    まだタチキャスト用のプロフィール写真はありません。まず1枚追加すると、公開プロフィールの印象が伝わりやすくなります。
                </div>
            )}
            </section>
        </div>
    );
}
