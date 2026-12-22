import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { countActivePhotos, TherapistPhotos } from '../components/therapist/TherapistPhotos';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { ApiError, apiRequest } from '../lib/api';
import { formatProfileStatus, formatRejectionReason } from '../lib/therapist';
import type { ApiEnvelope, MeProfileRecord, SelfProfilePhotoSummary, TherapistProfileRecord } from '../lib/types';

const field =
    'mt-1.5 block min-h-12 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-base font-normal text-slate-900 focus:border-[#21664e] focus:outline-2 focus:outline-[#21664e]/20';
const measurements = [
    { name: 'height_cm', label: '身長', unit: 'cm', min: 100, max: 250 },
    { name: 'weight_kg', label: '体重', unit: 'kg', min: 30, max: 250 },
    { name: 'p_size_cm', label: 'Pサイズ', unit: 'cm', min: 1, max: 50 },
] as const;

function draftFrom(profile: TherapistProfileRecord) {
    return {
        public_name: profile.public_name ?? '',
        height_cm: profile.height_cm?.toString() ?? '',
        weight_kg: profile.weight_kg?.toString() ?? '',
        p_size_cm: profile.p_size_cm?.toString() ?? '',
        bio: profile.bio ?? '',
    };
}

function ProfileForm({
    token,
    profile,
    onSave,
}: {
    token: string;
    profile: TherapistProfileRecord;
    onSave: (profile: TherapistProfileRecord) => void;
}) {
    const { showSuccess } = useToast();
    const [draft, setDraft] = useState(() => draftFrom(profile));
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(false);
    const saved = draftFrom(profile);
    const dirty = (Object.keys(saved) as (keyof typeof saved)[]).some((key) => saved[key] !== draft[key]);

    function edit(name: keyof typeof draft, value: string) {
        setDraft((current) => ({ ...current, [name]: value }));
        setError('');
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (saving || !dirty) return;
        if (!draft.public_name.trim()) {
            setError('公開名を入力してください。');
            event.currentTarget.querySelector('input')?.focus();
            return;
        }
        setSaving(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist-profile', {
                token,
                method: 'PUT',
                body: {
                    public_name: draft.public_name.trim(),
                    bio: draft.bio.trim(),
                    height_cm: draft.height_cm ? Number(draft.height_cm) : null,
                    weight_kg: draft.weight_kg ? Number(draft.weight_kg) : null,
                    p_size_cm: draft.p_size_cm ? Number(draft.p_size_cm) : null,
                    training_status: profile.training_status ?? 'none',
                },
            });
            onSave(data);
            setDraft(draftFrom(data));
            showSuccess('プロフィールを保存しました。');
        } catch (e) {
            setError(
                e instanceof ApiError && /[ぁ-んァ-ヶ一-龠]/.test(e.message)
                    ? e.message
                    : '保存できませんでした。入力内容を確認して、もう一度お試しください。',
            );
        } finally {
            setSaving(false);
        }
    }

    return (
        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <fieldset disabled={saving} className="min-w-0 space-y-4">
                <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold">公開プロフィール</h2>
                    {dirty && <span className="text-xs font-semibold text-amber-800">未保存</span>}
                </div>
                <label className="block font-semibold">
                    公開名 <span className="ml-1 text-xs text-rose-700">必須</span>
                    <input
                        name="public_name"
                        required
                        maxLength={80}
                        autoComplete="nickname"
                        className={field}
                        value={draft.public_name}
                        onChange={(e) => edit('public_name', e.target.value)}
                        placeholder="プロフィールに表示する名前"
                    />
                </label>
                <div className="flex items-center gap-2 text-[13px]">
                    <span className="text-sm font-semibold">年齢</span>
                    {profile.age == null ? (
                        <Link
                            to="/therapist/identity-verification?from=profile"
                            className="flex min-h-11 items-center gap-1 font-semibold text-[#21664e]"
                        >
                            本人確認後に自動表示
                            <BookingIcon name="arrow" className="size-3.5" />
                        </Link>
                    ) : (
                        <>
                            <span className="font-bold">{profile.age}歳</span>
                            <span className="text-xs text-slate-600">本人確認の生年月日から自動計算</span>
                        </>
                    )}
                </div>
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                    {measurements.map(({ name, label, unit, min, max }) => (
                        <label key={name} className="min-w-0 font-semibold">
                            {label}
                            <span className="relative block">
                                <input
                                    type="number"
                                    inputMode="numeric"
                                    name={name}
                                    min={min}
                                    max={max}
                                    step={1}
                                    value={draft[name]}
                                    onChange={(e) => edit(name, e.target.value)}
                                    placeholder="—"
                                    className={
                                        field +
                                        ' [appearance:textfield] !px-2 !pr-8 [&::-webkit-inner-spin-button]:appearance-none'
                                    }
                                />
                                <span className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-xs font-normal text-slate-600">
                                    {unit}
                                </span>
                            </span>
                        </label>
                    ))}
                </div>
                <label className="block font-semibold">
                    <span className="flex items-center justify-between">
                        自己紹介
                        <span className="text-xs font-normal text-slate-600">{draft.bio.length} / 2,000</span>
                    </span>
                    <textarea
                        name="bio"
                        value={draft.bio}
                        maxLength={2000}
                        rows={5}
                        onChange={(e) => edit('bio', e.target.value)}
                        placeholder="得意なケアや接客で大切にしていることなど"
                        className={field + ' resize-y leading-6'}
                    />
                </label>
                {error && (
                    <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
                        {error}
                    </p>
                )}
                <button type="submit" disabled={!dirty || saving} className={primaryButton + ' w-full'}>
                    {saving ? '保存中…' : '基本情報を保存'}
                </button>
            </fieldset>
        </form>
    );
}

export function TherapistProfilePage() {
    const { token } = useAuth();
    const { search, hash } = useLocation();
    const fromOnboarding = new URLSearchParams(search).get('from') === 'onboarding';
    const back = fromOnboarding ? '/therapist/onboarding' : '/therapist/dashboard';
    const backLabel = fromOnboarding ? '公開準備へ戻る' : 'マイページへ';
    const photosOpen = hash === '#profile-photos';
    const [profile, setProfile] = useState<TherapistProfileRecord | null>(null);
    const [photos, setPhotos] = useState<SelfProfilePhotoSummary[]>([]);
    const [failed, setFailed] = useState(false);
    const [reload, setReload] = useState(0);
    usePageTitle('タチキャストプロフィール');

    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        void Promise.all([
            apiRequest<ApiEnvelope<MeProfileRecord>>('/me/profile', { token, signal }),
            apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist-profile', { token, signal }),
        ])
            .then(([me, cast]) => {
                if (signal.aborted) return;
                setProfile(cast.data);
                setPhotos((me.data.photos ?? []).filter((photo) => photo.usage_type === 'therapist_profile'));
            })
            .catch(() => {
                if (!signal.aborted) setFailed(true);
            });
        return () => controller.abort();
    }, [token, reload]);

    if (!profile || !token) {
        return (
            <BookingFlowLayout title="プロフィール編集" back={back} backLabel={backLabel}>
                {failed ? (
                    <div className="space-y-3 rounded-2xl bg-white p-4">
                        <p role="alert">プロフィールを取得できませんでした。</p>
                        <button
                            type="button"
                            className={secondaryButton}
                            onClick={() => {
                                setFailed(false);
                                setReload((value) => value + 1);
                            }}
                        >
                            再読み込み
                        </button>
                    </div>
                ) : (
                    <p role="status" className="p-4 text-slate-600">
                        プロフィールを読み込み中…
                    </p>
                )}
            </BookingFlowLayout>
        );
    }

    const sorted = [...photos].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const publicPhotos = sorted.filter((photo) => photo.visibility === 'public');
    const privatePhotos = sorted.filter((photo) => photo.visibility === 'private');
    const activePublic = countActivePhotos(publicPhotos);
    const activePrivate = countActivePhotos(privatePhotos);
    const rejected = photos.filter((photo) => photo.status === 'rejected').length;
    const avatar = publicPhotos.find((photo) => photo.status === 'approved');
    const published = profile.profile_status === 'approved' && profile.is_listed;
    const status =
        profile.profile_status === 'approved'
            ? published
                ? '公開中'
                : '非公開'
            : formatProfileStatus(profile.profile_status);
    const base = '/therapist/profile' + search;
    const photoPath = base + '#profile-photos';

    return (
        <BookingFlowLayout
            title="プロフィール編集"
            back={back}
            backLabel={backLabel}
            extra={
                profile.public_id && (
                    <Link
                        to={'/therapists/' + profile.public_id}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="保存済みのプロフィールを別タブでプレビュー"
                        className="flex min-h-11 items-center gap-1 text-[13px] font-bold text-[#21664e]"
                    >
                        プレビュー
                        <BookingIcon name="map" className="size-4" />
                    </Link>
                )
            }
        >
            <div className="flex items-center gap-3 px-1">
                <Link
                    to={photoPath}
                    replace
                    aria-label="プロフィール写真を編集"
                    className="relative grid size-16 shrink-0 place-items-center rounded-full bg-[#e1ebe6] text-[#21664e]"
                >
                    <BookingIcon name="person" className="size-8" />
                    {avatar?.url && (
                        <img
                            key={avatar.url}
                            className="absolute inset-0 size-full rounded-full bg-white object-cover"
                            alt=""
                            src={avatar.url}
                            onError={(event) => {
                                event.currentTarget.hidden = true;
                            }}
                        />
                    )}
                    <span className="absolute -right-1 bottom-0 rounded-full border-2 border-white bg-[#21664e] p-1 text-white">
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            className="size-3"
                        >
                            <path d="m3 16 13-13 5 5L8 21H3zM13 6l5 5" />
                        </svg>
                    </span>
                </Link>
                <div className="min-w-0 flex-1">
                    <h2 className="truncate text-lg font-bold">{profile.public_name || '公開名未設定'}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span
                            className={
                                'rounded-full px-2 py-1 font-semibold ' +
                                (published ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900')
                            }
                        >
                            {status}
                        </span>
                        <span className="text-slate-600">
                            公開写真 {activePublic}枚 ・ 非公開写真 {activePrivate}枚
                        </span>
                    </div>
                </div>
            </div>
            {profile.rejected_reason_code && (
                <p role="alert" className="rounded-xl bg-amber-50 p-3 text-amber-900">
                    差し戻し理由　{formatRejectionReason(profile.rejected_reason_code)}
                </p>
            )}
            <nav className="grid grid-cols-2 gap-1 rounded-2xl bg-slate-200/80 p-1" aria-label="プロフィール編集">
                {[
                    { label: '基本情報', path: base, active: !photosOpen },
                    { label: '写真管理', path: photoPath, active: photosOpen, rejectedCount: rejected },
                ].map(({ label, path, active, rejectedCount }) => (
                    <Link
                        key={label}
                        to={path}
                        replace
                        aria-current={active ? 'page' : undefined}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-xl font-bold text-slate-600 aria-[current=page]:bg-white aria-[current=page]:text-[#21664e] aria-[current=page]:shadow-sm"
                    >
                        {label}
                        {!!rejectedCount && (
                            <span className="rounded-full bg-rose-50 px-1.5 py-0.5 text-[11px] font-bold text-rose-800">
                                差し戻し{rejectedCount}枚
                            </span>
                        )}
                    </Link>
                ))}
            </nav>
            <div hidden={photosOpen}>
                <ProfileForm token={token} profile={profile} onSave={setProfile} />
            </div>
            {photosOpen && (
                <TherapistPhotos
                    token={token}
                    publicPhotos={publicPhotos}
                    privatePhotos={privatePhotos}
                    onAdd={(photo) => setPhotos((items) => [...items, photo])}
                    onDelete={(id) => setPhotos((items) => items.filter((photo) => photo.id !== id))}
                />
            )}
            <Link
                to={
                    profile.profile_status === 'draft'
                        ? '/therapist/onboarding'
                        : '/therapist/dashboard#settings-overview'
                }
                className="flex min-h-14 items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 font-semibold"
            >
                <BookingIcon name="shield" className="size-5 text-[#21664e]" />
                <span className="flex-1">
                    {profile.profile_status === 'draft' ? '公開に必要な項目を確認' : '公開・受付設定'}
                </span>
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        </BookingFlowLayout>
    );
}
