import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatRoleLabel, getActiveRoles, roleBadgeClass } from '../lib/account';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { BookingFlowLayout } from '../layouts/BookingFlowLayout';
import { BookingIcon } from '../components/booking/BookingIcon';
import { AvailabilitySelect, primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { PhotoPicker } from '../components/account/PhotoPicker';
import { userVerificationPath, verificationState } from '../lib/userVerification';
import { toDisplayPhoneNumber, toDomesticDigits, toE164PhoneNumber } from '../lib/phone';
import { formatRejectionReason } from '../lib/therapist';
import type {
    ApiEnvelope,
    MeProfileRecord,
    ServiceAddress,
    SelfProfilePhotoSummary,
    TempFileRecord,
    UserProfileRecord,
} from '../lib/types';

const ageOptions = [
    { value: '18_24', label: '18-24歳' },
    { value: '20s', label: '20代' },
    { value: '30s', label: '30代' },
    { value: '40s', label: '40代' },
    { value: '50s', label: '50代' },
    { value: '60_plus', label: '60代以上' },
];

const bodyTypeOptions = [
    { value: 'slim', label: '細身' },
    { value: 'average', label: '普通' },
    { value: 'muscular', label: '筋肉質' },
    { value: 'chubby', label: 'ぽっちゃり' },
    { value: 'large', label: '大柄' },
    { value: 'other', label: 'その他' },
];

const weightRangeOptions = [
    { value: '40_49', label: '40-49kg' },
    { value: '50_59', label: '50-59kg' },
    { value: '60_69', label: '60-69kg' },
    { value: '70_79', label: '70-79kg' },
    { value: '80_89', label: '80-89kg' },
    { value: '90_plus', label: '90kg以上' },
];

const orientationOptions = [
    { value: 'gay', label: 'ゲイ' },
    { value: 'bi', label: 'バイ' },
    { value: 'straight', label: 'ストレート' },
    { value: 'other', label: 'その他' },
    { value: 'no_answer', label: '回答しない' },
];

const genderIdentityOptions = [
    { value: 'cis_male', label: 'シス男性' },
    { value: 'trans_male', label: 'トランス男性' },
    { value: 'other', label: 'その他' },
    { value: 'no_answer', label: '回答しない' },
];

interface UserProfileFormState {
    age_range: string;
    body_type: string;
    height_cm: string;
    weight_range: string;
    preferencesText: string;
    touchNgText: string;
    health_notes: string;
    sexual_orientation: string;
    gender_identity: string;
    disclose_sensitive_profile_to_therapist: boolean;
}

const panel = 'space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';
const field =
    'mt-1.5 block min-h-12 min-w-0 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-base font-normal text-slate-900 focus:border-emerald-700';
const tabs = ['基本情報', '体格・希望', '写真'] as const;

function Feedback({ error, success }: { error: string | null; success: string | null }) {
    if (error)
        return (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-800">
                {error}
            </p>
        );
    return success ? (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-emerald-800">
            {success}
        </p>
    ) : null;
}

function emptyUserProfileForm(): UserProfileFormState {
    return {
        age_range: '',
        body_type: '',
        height_cm: '',
        weight_range: '',
        preferencesText: '',
        touchNgText: '',
        health_notes: '',
        sexual_orientation: '',
        gender_identity: '',
        disclose_sensitive_profile_to_therapist: true,
    };
}

function normalizeListInput(value: string): string[] {
    return value
        .split(/\r?\n|,/)
        .map((item) => item.trim())
        .filter(Boolean);
}

function stringifyListInput(value: Record<string, string> | string[] | null | undefined): string {
    if (!value) {
        return '';
    }

    if (Array.isArray(value)) {
        return value.join('\n');
    }

    return Object.entries(value)
        .map(([key, entryValue]) => `${key}: ${entryValue}`)
        .join('\n');
}

function buildUserProfileForm(profile: UserProfileRecord | null): UserProfileFormState {
    if (!profile) {
        return emptyUserProfileForm();
    }

    return {
        age_range: profile.age_range ?? '',
        body_type: profile.body_type ?? '',
        height_cm: profile.height_cm ? String(profile.height_cm) : '',
        weight_range: profile.weight_range ?? '',
        preferencesText: stringifyListInput(profile.preferences),
        touchNgText: stringifyListInput(profile.touch_ng),
        health_notes: profile.health_notes ?? '',
        sexual_orientation: profile.sexual_orientation ?? '',
        gender_identity: profile.gender_identity ?? '',
        disclose_sensitive_profile_to_therapist: profile.disclose_sensitive_profile_to_therapist,
    };
}

function parsePreferences(value: string): Record<string, string> | string[] | null {
    const lines = value
        .split(/\r?\n/)
        .map((item) => item.trim())
        .filter(Boolean);

    if (lines.length === 0) {
        return null;
    }

    const parsedEntries = lines
        .map((line) => {
            const separatorIndex = line.indexOf(':');

            if (separatorIndex === -1) {
                return null;
            }

            const key = line.slice(0, separatorIndex).trim();
            const entryValue = line.slice(separatorIndex + 1).trim();

            if (!key || !entryValue) {
                return null;
            }

            return [key, entryValue] as const;
        })
        .filter((entry): entry is readonly [string, string] => entry !== null);

    if (parsedEntries.length === lines.length) {
        return Object.fromEntries(parsedEntries);
    }

    return lines;
}

function profileStatusLabel(status: string | null): string {
    switch (status) {
        case 'active':
            return '入力完了';
        case 'incomplete':
            return '入力途中';
        default:
            return '未入力';
    }
}

function profileStatusTone(status: string | null): string {
    switch (status) {
        case 'active':
            return 'bg-[#e9f4ea] text-[#24553a]';
        case 'incomplete':
            return 'bg-[#fff2dd] text-[#8b5a16]';
        default:
            return 'bg-[#f1efe8] text-[#48505a]';
    }
}

function photoStatusLabel(status: string): string {
    switch (status) {
        case 'pending':
            return '審査待ち';
        case 'approved':
            return '承認済み';
        case 'rejected':
            return '差し戻し';
        default:
            return status;
    }
}

function photoStatusTone(status: string): string {
    switch (status) {
        case 'approved':
            return 'bg-[#e9f4ea] text-[#24553a]';
        case 'pending':
            return 'bg-[#fff2dd] text-[#8b5a16]';
        case 'rejected':
            return 'bg-[#f7e7e3] text-[#8c4738]';
        default:
            return 'bg-[#f1efe8] text-[#48505a]';
    }
}

function formatPlaceType(placeType: ServiceAddress['place_type']): string {
    switch (placeType) {
        case 'home':
            return '自宅';
        case 'hotel':
            return 'ホテル';
        case 'office':
            return 'オフィス';
        default:
            return 'その他';
    }
}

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

function PhotoStrip({
    isDeletingPhotoId,
    disabled,
    onDelete,
    photos,
}: {
    isDeletingPhotoId: number | null;
    disabled: boolean;
    onDelete: (photoId: number) => void;
    photos: SelfProfilePhotoSummary[];
}) {
    if (photos.length === 0) {
        return (
            <div className="rounded-[20px] border border-dashed border-[#d8c9b2] bg-[#fffaf3] px-4 py-5 text-sm leading-7 text-[#68707a]">
                まだプロフィール写真はありません。
            </div>
        );
    }

    return (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {photos.map((photo) => (
                <article key={photo.id} className="overflow-hidden rounded-[22px] border border-[#ebe2d3] bg-[#fffcf7]">
                    <div className="aspect-[1.1] bg-[#efe7d9]">
                        {photo.url ? (
                            <img src={photo.url} alt="" className="h-full w-full object-cover" />
                        ) : (
                            <div className="flex h-full items-center justify-center text-sm font-semibold text-[#7a7066]">
                                画像を準備中
                            </div>
                        )}
                    </div>
                    <div className="space-y-2 p-2 text-sm text-[#48505a]">
                        <div className="flex flex-wrap items-center gap-2">
                            <span
                                className={`rounded-full px-3 py-1 text-xs font-semibold ${photoStatusTone(photo.status)}`}
                            >
                                {photoStatusLabel(photo.status)}
                            </span>
                        </div>
                        {photo.rejection_reason_code ? (
                            <p className="text-xs leading-6 text-[#9a4b35]">
                                差し戻し理由: {formatRejectionReason(photo.rejection_reason_code)}
                            </p>
                        ) : null}
                        <button
                            type="button"
                            onClick={() => onDelete(photo.id)}
                            disabled={disabled}
                            className="inline-flex items-center rounded-full border border-[#d9c9ae] min-h-11 w-full justify-center px-3 py-2 text-sm font-semibold text-red-800 transition hover:bg-[#fff8ee] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {isDeletingPhotoId === photo.id ? '削除中...' : '削除'}
                        </button>
                    </div>
                </article>
            ))}
        </div>
    );
}

export function UserProfilePage() {
    const { account, refreshAccount, token } = useAuth();
    const [meProfile, setMeProfile] = useState<MeProfileRecord | null>(null);
    const [serviceAddresses, setServiceAddresses] = useState<ServiceAddress[] | null>(null);
    const [userProfile, setUserProfile] = useState<UserProfileRecord | null>(null);
    const [displayName, setDisplayName] = useState('');
    const [phoneE164, setPhoneE164] = useState('');
    const [userForm, setUserForm] = useState<UserProfileFormState>(emptyUserProfileForm());
    const [pageError, setPageError] = useState<string | null>(null);
    const [commonError, setCommonError] = useState<string | null>(null);
    const [photoError, setPhotoError] = useState<string | null>(null);
    const [photoSuccess, setPhotoSuccess] = useState<string | null>(null);
    const [userError, setUserError] = useState<string | null>(null);
    const [commonSuccess, setCommonSuccess] = useState<string | null>(null);
    const [userSuccess, setUserSuccess] = useState<string | null>(null);
    const [photoFile, setPhotoFile] = useState<File | null>(null);
    const [tab, setTab] = useState<(typeof tabs)[number]>('基本情報');
    const [isDeletingPhotoId, setIsDeletingPhotoId] = useState<number | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isSavingCommon, setIsSavingCommon] = useState(false);
    const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
    const [isSavingUser, setIsSavingUser] = useState(false);

    usePageTitle('利用者プロフィール');

    const loadData = useCallback(async () => {
        if (!token) {
            setIsLoading(false);
            return;
        }

        setIsLoading(true);

        try {
            const [meProfilePayload, userProfilePayload, serviceAddressesPayload] = await Promise.all([
                apiRequest<ApiEnvelope<MeProfileRecord>>('/me/profile', { token }),
                apiRequest<ApiEnvelope<UserProfileRecord | null>>('/me/user-profile', { token }),
                apiRequest<ApiEnvelope<ServiceAddress[]>>('/me/service-addresses', { token }).catch(() => null),
            ]);

            const nextMeProfile = unwrapData(meProfilePayload);
            const nextUserProfile = unwrapData(userProfilePayload);
            const nextServiceAddresses = serviceAddressesPayload ? unwrapData(serviceAddressesPayload) : null;

            setMeProfile(nextMeProfile);
            setUserProfile(nextUserProfile);
            setServiceAddresses(nextServiceAddresses);
            setDisplayName(nextMeProfile.display_name ?? '');
            setPhoneE164(toDisplayPhoneNumber(nextMeProfile.phone_e164));
            setUserForm(buildUserProfileForm(nextUserProfile));
            setPageError(null);
        } catch (requestError) {
            const message =
                requestError instanceof ApiError ? requestError.message : 'プロフィール情報の取得に失敗しました。';

            setPageError(message);
        } finally {
            setIsLoading(false);
        }
    }, [token]);

    useEffect(() => {
        void loadData();
    }, [loadData]);

    const activeRoles = useMemo(() => getActiveRoles(account), [account]);
    const accountProfilePhotos = useMemo(
        () => (meProfile?.photos ?? []).filter((photo) => photo.usage_type === 'account_profile'),
        [meProfile],
    );
    const defaultServiceAddress = useMemo(
        () => serviceAddresses?.find((address) => address.is_default) ?? null,
        [serviceAddresses],
    );

    function updateUserForm<K extends keyof UserProfileFormState>(key: K, value: UserProfileFormState[K]) {
        setUserForm((current) => ({
            ...current,
            [key]: value,
        }));
    }

    async function handleCommonSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!token) {
            return;
        }

        setIsSavingCommon(true);
        setCommonError(null);
        setCommonSuccess(null);
        setPageError(null);

        try {
            const normalizedPhone = toE164PhoneNumber(phoneE164);

            if (phoneE164.trim() !== '' && !normalizedPhone) {
                setCommonError('電話番号は 08012345678 のように、先頭の 0 を含む数字だけで入力してください。');
                return;
            }

            const payload = await apiRequest<ApiEnvelope<MeProfileRecord>>('/me/profile', {
                method: 'PATCH',
                token,
                body: {
                    display_name: displayName.trim() || null,
                    phone_e164: normalizedPhone,
                },
            });

            const nextProfile = unwrapData(payload);
            setMeProfile(nextProfile);
            setDisplayName(nextProfile.display_name ?? '');
            setPhoneE164(toDisplayPhoneNumber(nextProfile.phone_e164));
            setCommonSuccess('共通プロフィールを更新しました。');
            await refreshAccount().catch(() =>
                setCommonSuccess('保存しました。ほかの画面に反映されない場合は再読み込みしてください。'),
            );
        } catch (requestError) {
            const message =
                requestError instanceof ApiError ? requestError.message : '共通プロフィールの更新に失敗しました。';

            setCommonError(message);
        } finally {
            setIsSavingCommon(false);
        }
    }

    async function handleUserProfileSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!token) {
            return;
        }

        setIsSavingUser(true);
        setUserError(null);
        setUserSuccess(null);
        setPageError(null);

        try {
            const payload = await apiRequest<ApiEnvelope<UserProfileRecord>>('/me/user-profile', {
                method: 'PUT',
                token,
                body: {
                    age_range: userForm.age_range || null,
                    body_type: userForm.body_type || null,
                    height_cm: userForm.height_cm ? Number(userForm.height_cm) : null,
                    weight_range: userForm.weight_range || null,
                    preferences: parsePreferences(userForm.preferencesText),
                    touch_ng: normalizeListInput(userForm.touchNgText),
                    health_notes: userForm.health_notes.trim() || null,
                    sexual_orientation: userForm.sexual_orientation || null,
                    gender_identity: userForm.gender_identity || null,
                    disclose_sensitive_profile_to_therapist: userForm.disclose_sensitive_profile_to_therapist,
                },
            });

            const nextUserProfile = unwrapData(payload);
            setUserProfile(nextUserProfile);
            setUserForm(buildUserProfileForm(nextUserProfile));
            setUserSuccess('利用者プロフィールを更新しました。');
            await refreshAccount().catch(() =>
                setUserSuccess('保存しました。ほかの画面に反映されない場合は再読み込みしてください。'),
            );
        } catch (requestError) {
            const message =
                requestError instanceof ApiError ? requestError.message : '利用者プロフィールの更新に失敗しました。';

            setUserError(message);
        } finally {
            setIsSavingUser(false);
        }
    }

    async function handlePhotoUpload(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!token || !photoFile) {
            return;
        }

        setIsUploadingPhoto(true);
        setPhotoError(null);
        setPhotoSuccess(null);
        setPageError(null);

        try {
            const tempFile = await uploadProfilePhotoTempFile(token, photoFile);

            const payload = await apiRequest<ApiEnvelope<SelfProfilePhotoSummary>>('/me/profile/photos', {
                method: 'POST',
                token,
                body: {
                    temp_file_id: tempFile.file_id,
                    usage_type: 'account_profile',
                },
            });

            const photo = unwrapData(payload);
            setMeProfile((current) => current && { ...current, photos: [...current.photos, photo] });
            setPhotoFile(null);
            setPhotoSuccess('プロフィール写真を追加しました。すぐにアカウントへ反映されます。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError ? requestError.message : 'プロフィール写真の追加に失敗しました。';

            setPhotoError(message);
        } finally {
            setIsUploadingPhoto(false);
        }
    }

    async function handlePhotoDelete(photoId: number) {
        if (!token) {
            return;
        }

        setIsDeletingPhotoId(photoId);
        setPhotoError(null);
        setPhotoSuccess(null);
        setPageError(null);

        try {
            await apiRequest<null>(`/me/profile/photos/${photoId}`, {
                method: 'DELETE',
                token,
            });

            setMeProfile(
                (current) => current && { ...current, photos: current.photos.filter((photo) => photo.id !== photoId) },
            );
            setPhotoSuccess('プロフィール写真を削除しました。');
        } catch (requestError) {
            const message =
                requestError instanceof ApiError ? requestError.message : 'プロフィール写真の削除に失敗しました。';

            setPhotoError(message);
        } finally {
            setIsDeletingPhotoId(null);
        }
    }

    if (isLoading) {
        return (
            <LoadingScreen title="プロフィールを読み込み中" message="共通情報と利用者プロフィールをまとめています。" />
        );
    }

    if (pageError || !meProfile) {
        return (
            <BookingFlowLayout title="利用者プロフィール" back="/user/dashboard" backLabel="マイページへ">
                <section className={panel}>
                    <p role="alert">{pageError ?? 'プロフィールを表示できません。'}</p>
                    <button className={secondaryButton + ' w-full'} onClick={() => void loadData()}>
                        再読み込み
                    </button>
                </section>
            </BookingFlowLayout>
        );
    }

    const verification = meProfile.latest_identity_verification;
    const summary = verificationState(verification);
    const ready = summary.ready;
    const avatar = accountProfilePhotos.find((photo) => photo.status === 'approved' && photo.url);
    const photoBusy = isUploadingPhoto || isDeletingPhotoId !== null;

    function selectField(
        key: keyof Pick<
            UserProfileFormState,
            'age_range' | 'body_type' | 'weight_range' | 'sexual_orientation' | 'gender_identity'
        >,
        label: string,
        options: typeof ageOptions,
    ) {
        return (
            <label className="min-w-0 font-semibold">
                {label}
                <AvailabilitySelect value={userForm[key]} onChange={(e) => updateUserForm(key, e.target.value)}>
                    <option value="">未選択</option>
                    {options.map((option) => (
                        <option key={option.value} value={option.value}>
                            {option.label}
                        </option>
                    ))}
                </AvailabilitySelect>
            </label>
        );
    }

    return (
        <BookingFlowLayout
            title="利用者プロフィール"
            back="/user/dashboard"
            backLabel="マイページへ"
            extra={
                <Link className="py-3 text-sm font-semibold text-[#21664e]" to="/role-select">
                    モード管理
                </Link>
            }
        >
            <div className="flex items-center gap-3 px-1">
                <button
                    type="button"
                    aria-label="プロフィール写真を編集"
                    onClick={() => setTab('写真')}
                    className="relative grid size-16 shrink-0 place-items-center rounded-full bg-[#e1ebe6] text-[#21664e]"
                >
                    {avatar?.url ? (
                        <img src={avatar.url} className="size-full rounded-full object-cover" alt="" />
                    ) : (
                        <BookingIcon name="person" className="size-8" />
                    )}
                    <span className="absolute -right-1 bottom-0 rounded-full border-2 border-white bg-[#21664e] p-1 text-white">
                        <svg
                            className="size-3"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                        >
                            <path d="m3 16 13-13 5 5L8 21H3zM13 6l5 5" />
                        </svg>
                    </span>
                </button>
                <div className="min-w-0">
                    <p className="truncate text-lg font-bold">{meProfile.display_name || '表示名を設定しましょう'}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
                        <span
                            className={
                                'rounded-lg px-2 py-1 font-semibold ' +
                                profileStatusTone(userProfile?.profile_status ?? null)
                            }
                        >
                            体格 {profileStatusLabel(userProfile?.profile_status ?? null)}
                        </span>
                        <span className="text-slate-600">写真 {accountProfilePhotos.length}枚</span>
                    </div>
                </div>
            </div>

            <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                    <BookingIcon
                        name={verification?.status === 'pending' ? 'clock' : 'shield'}
                        className="size-5 text-[#21664e]"
                    />
                    <h2 className="font-bold">本人確認・年齢確認</h2>
                    <span
                        className={
                            'ml-auto rounded-md px-2 py-1 text-xs font-bold ' +
                            (ready ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')
                        }
                    >
                        {summary.label}
                    </span>
                </div>
                {!ready && <p className="mt-2 text-[13px] leading-5 text-slate-600">{summary.message}</p>}
                <Link
                    to={userVerificationPath()}
                    className={
                        (ready || verification?.status === 'pending' ? secondaryButton : primaryButton) + ' mt-3 w-full'
                    }
                >
                    {summary.action}
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            </section>

            <div
                role="group"
                aria-label="編集する項目"
                className="grid grid-cols-3 gap-1 rounded-2xl bg-slate-200/80 p-1"
            >
                {tabs.map((item) => (
                    <button
                        type="button"
                        key={item}
                        aria-pressed={tab === item}
                        onClick={() => setTab(item)}
                        className="min-h-11 rounded-xl text-[13px] font-bold text-slate-600 aria-pressed:bg-white aria-pressed:text-[#21664e] aria-pressed:shadow-sm sm:text-sm"
                    >
                        {item}
                    </button>
                ))}
            </div>

            <form
                hidden={tab !== '基本情報'}
                onSubmit={handleCommonSave}
                className={panel}
                onChange={() => {
                    setCommonError(null);
                    setCommonSuccess(null);
                }}
            >
                <h2 className="text-base font-bold">アカウント共通の情報</h2>
                <label className="block font-semibold">
                    表示名
                    <input
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className={field}
                        maxLength={80}
                        autoComplete="nickname"
                        placeholder="アプリ内に表示する名前"
                    />
                </label>
                <label className="block font-semibold">
                    電話番号
                    <span className="ml-2 text-xs font-normal text-slate-500">
                        {meProfile.phone_verified_at ? '確認済み' : '未確認'}
                    </span>
                    <input
                        value={phoneE164}
                        onChange={(e) => setPhoneE164(toDomesticDigits(e.target.value))}
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        pattern="[0-9]*"
                        maxLength={11}
                        className={field}
                        placeholder="08012345678"
                    />
                    <span className="mt-1.5 block text-xs leading-5 font-normal text-slate-600">
                        ハイフンなしで入力してください。変更すると電話番号は未確認に戻ります。
                    </span>
                </label>
                <Feedback error={commonError} success={commonSuccess} />
                <button type="submit" disabled={isSavingCommon || photoBusy} className={primaryButton + ' w-full'}>
                    {isSavingCommon ? '保存中…' : '基本情報を保存'}
                </button>
                <div className="space-y-3 border-t border-slate-100 pt-4">
                    <p className="break-all">
                        <span className="mr-3 text-xs text-slate-600">メールアドレス</span>
                        {meProfile.email}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs text-slate-600">利用中のモード</span>
                        {activeRoles.map((role) => (
                            <span key={role} className={roleBadgeClass(role, false)}>
                                {formatRoleLabel(role)}
                            </span>
                        ))}
                    </div>
                </div>
            </form>

            <form
                hidden={tab !== '体格・希望'}
                onSubmit={handleUserProfileSave}
                className={panel}
                onChange={() => {
                    setUserError(null);
                    setUserSuccess(null);
                }}
            >
                <div>
                    <h2 className="text-base font-bold">体格</h2>
                    <p className="mt-1 text-[13px] leading-5 text-slate-600">
                        この4項目は見積もりに使い、予約時にタチキャストに共有されます。途中でも保存できます。
                    </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                    {selectField('age_range', '年齢帯', ageOptions)}
                    {selectField('body_type', '体型', bodyTypeOptions)}
                    <label className="min-w-0 font-semibold">
                        身長（cm）
                        <input
                            value={userForm.height_cm}
                            onChange={(e) => updateUserForm('height_cm', e.target.value)}
                            inputMode="numeric"
                            type="number"
                            min={100}
                            max={250}
                            className={field}
                            placeholder="172"
                        />
                    </label>
                    {selectField('weight_range', '体重帯', weightRangeOptions)}
                </div>
                <details className="border-t border-slate-200 pt-3">
                    <summary className="cursor-pointer py-2 font-bold">希望条件・避けたいこと</summary>
                    <label className="mt-2 block font-semibold">
                        希望条件
                        <textarea
                            value={userForm.preferencesText}
                            onChange={(e) => updateUserForm('preferencesText', e.target.value)}
                            rows={3}
                            className={field}
                            placeholder={'力加減: ふつう\n雰囲気: 静かめ'}
                        />
                        <span className="text-xs font-normal text-slate-600">1行に1つずつ入力できます。</span>
                    </label>
                    <label className="mt-3 block font-semibold">
                        NG部位・避けたいこと
                        <textarea
                            value={userForm.touchNgText}
                            onChange={(e) => updateUserForm('touchNgText', e.target.value)}
                            rows={3}
                            className={field}
                            placeholder={'顔\n首まわり'}
                        />
                        <span className="text-xs font-normal text-slate-600">改行かカンマで区切ってください。</span>
                    </label>
                </details>
                <details className="border-t border-slate-200 pt-3">
                    <summary className="cursor-pointer py-2 font-bold">体調メモ・性的指向・性自認</summary>
                    <label className="my-3 block font-semibold">
                        体調メモ
                        <textarea
                            value={userForm.health_notes}
                            onChange={(e) => updateUserForm('health_notes', e.target.value)}
                            rows={3}
                            maxLength={1000}
                            className={field}
                            placeholder="腰に不安があるため、強い圧は避けたい"
                        />
                    </label>
                    <div className="grid gap-3 sm:grid-cols-2">
                        {selectField('sexual_orientation', '性的指向', orientationOptions)}
                        {selectField('gender_identity', '性自認', genderIdentityOptions)}
                    </div>
                </details>
                <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3">
                    <input
                        type="checkbox"
                        checked={userForm.disclose_sensitive_profile_to_therapist}
                        onChange={(e) => updateUserForm('disclose_sensitive_profile_to_therapist', e.target.checked)}
                        className="mt-0.5 size-5 shrink-0 accent-[#21664e]"
                    />
                    <span className="font-bold">
                        タチキャストに開示する
                        <span className="mt-1 block text-[13px] leading-5 font-normal text-slate-600">
                            {userForm.disclose_sensitive_profile_to_therapist
                                ? 'このまま保存すると、希望条件・避けたいこと・体調メモ・性的指向・性自認をまとめて共有します。'
                                : 'オフで保存すると、希望条件・避けたいこと・体調メモ・性的指向・性自認は共有されません。'}
                        </span>
                    </span>
                </label>
                <Feedback error={userError} success={userSuccess} />
                <button type="submit" disabled={isSavingUser} className={primaryButton + ' w-full'}>
                    {isSavingUser ? '保存中…' : '体格・希望を保存'}
                </button>
            </form>

            <section hidden={tab !== '写真'} className={panel}>
                <form onSubmit={handlePhotoUpload} className="space-y-3">
                    <PhotoPicker
                        title="プロフィール写真"
                        hint="追加すると、アカウント共通の公開写真としてすぐに反映されます。"
                        file={photoFile}
                        onChange={(file) => {
                            setPhotoFile(file);
                            setPhotoError(null);
                            setPhotoSuccess(null);
                        }}
                        kind="profile"
                        disabled={photoBusy || isSavingCommon}
                    />
                    <Feedback error={photoError} success={photoSuccess} />
                    <button
                        type="submit"
                        disabled={photoBusy || isSavingCommon || !photoFile}
                        className={primaryButton + ' w-full'}
                    >
                        {isUploadingPhoto ? 'アップロード中…' : '写真を追加する'}
                    </button>
                </form>
                <PhotoStrip
                    isDeletingPhotoId={isDeletingPhotoId}
                    disabled={photoBusy || isSavingCommon}
                    onDelete={(photoId) => {
                        if (window.confirm('このプロフィール写真を削除しますか？')) void handlePhotoDelete(photoId);
                    }}
                    photos={accountProfilePhotos}
                />
            </section>

            <nav
                aria-label="予約の準備"
                className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 font-semibold"
            >
                <Link to="/user/service-addresses" className="flex min-h-14 items-center gap-3 py-3">
                    <BookingIcon name="pin" />
                    <span className="flex-1">
                        待ち合わせ場所{serviceAddresses && '（' + serviceAddresses.length + '件）'}
                        <span className="mt-1 block text-xs font-normal text-slate-600">
                            {!serviceAddresses
                                ? '一覧で登録状況を確認してください'
                                : defaultServiceAddress
                                  ? '既定　' +
                                    (defaultServiceAddress.prefecture ?? '') +
                                    (defaultServiceAddress.city ?? '') +
                                    ' / ' +
                                    formatPlaceType(defaultServiceAddress.place_type)
                                  : '既定の場所は未設定です'}
                        </span>
                    </span>
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
                <Link to="/user/bookings" className="flex min-h-14 items-center gap-3">
                    <BookingIcon name="calendar" />
                    <span className="flex-1">予約一覧</span>
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            </nav>
        </BookingFlowLayout>
    );
}
