import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../hooks/useAuth';
import { useToast } from '../../hooks/useToast';
import { ApiError, apiRequest } from '../../lib/api';
import { formatDateTime, formatProfileStatus } from '../../lib/therapist';
import type {
    ApiEnvelope,
    TherapistAvailabilitySlotRecord,
    TherapistBookingSettingRecord,
    TherapistProfileRecord,
    TherapistReviewStatus,
} from '../../lib/types';
import { panelClass, secondaryButton } from '../booking/AvailabilityWeek';
import { BookingIcon } from '../booking/BookingIcon';

const reviewPath = '/me/therapist-profile/review-status';
const card = panelClass + ' p-4 shadow-sm sm:p-5';
const greenLink =
    'flex min-h-11 items-center justify-center gap-1 text-[13px] font-bold text-[#21664e] hover:underline';
type Change = 'listing' | 'online' | 'offline' | 'location';

function Switch({
    label,
    checked,
    disabled,
    onClick,
}: {
    label: string;
    checked: boolean;
    disabled: boolean;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            className="flex min-h-12 shrink-0 items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"
        >
            <span
                className={
                    'flex h-9 w-16 items-center rounded-full p-1 transition-colors ' +
                    (checked ? 'bg-[#21664e]' : 'bg-slate-400')
                }
            >
                <span
                    className={
                        'grid size-7 place-items-center rounded-full bg-white text-[#21664e] shadow-sm motion-safe:transition-transform ' +
                        (checked ? 'translate-x-7' : '')
                    }
                >
                    {checked && <BookingIcon name="check" className="size-4" />}
                </span>
            </span>
        </button>
    );
}

function Preparation({ review }: { review: TherapistReviewStatus }) {
    const { requirements, profile } = review;
    const completed = requirements.filter((item) => item.is_satisfied).length;
    if (profile.profile_status === 'suspended') {
        return (
            <Link
                to="/therapist/messages?tab=support"
                className="flex items-center justify-between gap-2 rounded-2xl bg-amber-50 p-4 font-semibold text-amber-950"
            >
                公開停止中です。運営に問い合わせる
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        );
    }
    if (!requirements.length || completed === requirements.length) return null;
    const pending = review.latest_identity_verification_status === 'pending';
    const rejected = review.latest_identity_verification_status === 'rejected';
    const missing = requirements
        .filter((item) => !item.is_satisfied)
        .map((item) => (item.key === 'active_menu' ? 'メニュー' : item.label));
    return (
        <Link to="/therapist/onboarding" className={card + ' block'}>
            <div className="flex items-center gap-2 font-bold">
                <BookingIcon name="shield" className="size-5 text-[#21664e]" />
                <h2 className="flex-1 text-base">公開準備</h2>
                <span className="text-[#21664e] tabular-nums">
                    {completed} / {requirements.length}
                </span>
                <BookingIcon name="arrow" className="size-4 text-[#21664e]" />
            </div>
            <div className="my-2.5 flex gap-1.5" aria-hidden="true">
                {requirements.map((item, index) => (
                    <span
                        key={item.key}
                        className={'h-2 flex-1 rounded-full ' + (index < completed ? 'bg-[#28815f]' : 'bg-slate-200')}
                    />
                ))}
            </div>
            <p className={'text-[13px] leading-5 ' + (rejected ? 'text-rose-700' : 'text-slate-600')}>
                {rejected
                    ? '本人確認の差し戻し理由を確認し、再提出してください。'
                    : pending
                      ? '本人確認を審査中です。再提出は不要です。'
                      : '残りの項目　' + missing.join('、')}
            </p>
        </Link>
    );
}

function LocationPanel({
    profile,
    busy,
    update,
}: {
    profile: TherapistProfileRecord;
    busy: Change | null;
    update: () => void;
}) {
    const [showMap, setShowMap] = useState(false);
    const { location } = profile;
    return (
        <div className="mt-3 border-t border-[#d1e5db] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
                <h3 className="flex items-center gap-1.5 font-bold">
                    <BookingIcon name="pin" className="size-4 text-[#21664e]" />
                    現在地
                </h3>
                <span className="text-xs tabular-nums text-slate-600">
                    {profile.last_location_updated_at
                        ? formatDateTime(profile.last_location_updated_at) + ' 更新'
                        : '未更新'}
                </span>
            </div>
            <p className="mt-1 text-[13px] leading-5 text-slate-600">
                移動したときは検索に使う現在地を更新してください。
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" disabled={!!busy} onClick={update} className={secondaryButton + ' grow'}>
                    <BookingIcon name="refresh" className="size-4" />
                    {busy === 'location' ? '取得中…' : '現在地を更新'}
                </button>
                {location && (
                    <button
                        type="button"
                        className={greenLink + ' grow'}
                        aria-expanded={showMap}
                        onClick={() => setShowMap((open) => !open)}
                    >
                        {showMap ? '地図を閉じる' : '地図で確認'}
                        <BookingIcon name="arrow" className={'size-3.5 ' + (showMap ? '-rotate-90' : 'rotate-90')} />
                    </button>
                )}
            </div>
            {location && showMap && (
                <iframe
                    title="現在地マップ"
                    referrerPolicy="no-referrer"
                    className="mt-3 h-52 w-full rounded-xl border-0"
                    src={`https://maps.google.com/maps?q=${location.lat},${location.lng}&z=15&output=embed`}
                />
            )}
        </div>
    );
}

function requestPosition() {
    return new Promise<GeolocationPosition>((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error('このブラウザでは現在地を取得できません。'));
            return;
        }
        navigator.geolocation.getCurrentPosition(
            resolve,
            (error) => {
                const message =
                    error.code === 1
                        ? '位置情報の利用を許可してから、もう一度お試しください。'
                        : error.code === 3
                          ? '現在地の取得に時間がかかっています。もう一度お試しください。'
                          : '現在地を取得できませんでした。端末の位置情報設定をご確認ください。';
                reject(new Error(message));
            },
            { enableHighAccuracy: true, timeout: 10000 },
        );
    });
}

function Reception({
    token,
    review,
    busy,
    setBusy,
    onReview,
}: {
    token: string;
    review: TherapistReviewStatus;
    busy: Change | null;
    setBusy: (change: Change | null) => void;
    onReview: (review: TherapistReviewStatus | null) => void;
}) {
    const { showSuccess } = useToast();
    const [error, setError] = useState('');
    const active = useRef<AbortController | null>(null);
    const { profile } = review;
    const approved = profile.profile_status === 'approved';
    const listed = approved && profile.is_listed;
    const online = profile.is_online;
    const status = approved ? (listed ? '公開中' : '非公開') : formatProfileStatus(profile.profile_status);

    useEffect(() => () => active.current?.abort(), [token]);

    async function change(action: Change) {
        if (busy || active.current) return;
        const controller = new AbortController();
        active.current = controller;
        const { signal } = controller;
        setBusy(action);
        setError('');
        let locating = false;
        try {
            if (action === 'online' || action === 'location') {
                locating = true;
                const { coords } = await requestPosition();
                // Geolocation can resolve after the user has left this page.
                if (signal.aborted) return;
                locating = false;
                const { data } = await apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist/location', {
                    token,
                    signal,
                    method: 'PUT',
                    body: {
                        lat: coords.latitude,
                        lng: coords.longitude,
                        accuracy_m: Math.round(coords.accuracy),
                        source: 'browser',
                    },
                });
                if (signal.aborted) return;
                onReview({ ...review, profile: data });
                if (action === 'location') {
                    showSuccess('現在地を更新しました。');
                    return;
                }
            }
            const listing = action === 'listing';
            const { data } = await apiRequest<ApiEnvelope<TherapistProfileRecord>>('/me/therapist/' + action, {
                token,
                signal,
                method: listing ? 'PUT' : 'POST',
                body: listing ? { is_listed: !listed } : undefined,
            });
            if (signal.aborted) return;
            onReview({ ...review, profile: data });
            if (listing) {
                showSuccess(data.is_listed ? 'プロフィールを公開しました。' : 'プロフィールを非公開にしました。');
            } else {
                showSuccess(data.is_online ? '今すぐ受付を開始しました。' : '今すぐ受付を停止しました。');
            }
        } catch (e) {
            if (signal.aborted) return;
            if (locating) {
                setError(e instanceof Error ? e.message : '現在地を取得できませんでした。');
                return;
            }
            if (e instanceof ApiError && e.status === 401) return;
            // A lost response doesn't tell us whether the server changed the switch.
            const latest = await apiRequest<ApiEnvelope<TherapistReviewStatus>>(reviewPath, { token, signal }).catch(
                () => null,
            );
            if (signal.aborted) return;
            onReview(latest?.data ?? null);
            setError(
                e instanceof ApiError && e.status === 409
                    ? e.message
                    : '通信に失敗しました。最新の状態を読み込み直しました。',
            );
        } finally {
            active.current = null;
            if (!signal.aborted) setBusy(null);
        }
    }

    return (
        <>
            <Preparation review={review} />
            <section className={card}>
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-bold">プロフィール</h2>
                            <span
                                className={
                                    'rounded-full px-2 py-1 text-xs font-bold ' +
                                    (listed ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600')
                                }
                            >
                                {status}
                            </span>
                        </div>
                        <p className="mt-1 truncate text-[13px] text-slate-600">
                            {profile.public_name || '公開名未設定'}
                        </p>
                    </div>
                    <Switch
                        label="プロフィール公開を切り替える"
                        checked={listed}
                        disabled={!!busy || !approved}
                        onClick={() => void change('listing')}
                    />
                </div>
                {online && (
                    <p className="mt-2 text-xs leading-5 text-slate-600">非公開にすると、今すぐ受付も停止します。</p>
                )}
                <div className={'mt-4 rounded-xl p-3.5 ' + (online ? 'bg-[#edf7f1]' : 'bg-slate-50')}>
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-bold">今すぐ受付</h2>
                            <span
                                className={
                                    'inline-flex items-center gap-1.5 text-[13px] font-bold ' +
                                    (online ? 'text-[#21664e]' : 'text-slate-600')
                                }
                            >
                                <span className="size-2 rounded-full bg-current" />
                                {online ? '受付中' : '停止中'}
                            </span>
                        </div>
                        <Switch
                            label="今すぐ受付を切り替える"
                            checked={online}
                            disabled={!!busy || (!online && !listed)}
                            onClick={() => void change(online ? 'offline' : 'online')}
                        />
                    </div>
                    <p className="mt-1 text-[13px] leading-5 text-slate-600">
                        {online
                            ? '受付を停止しても、プロフィールの公開と予定予約は継続します。'
                            : listed
                              ? 'オンにすると現在地を取得し、「今すぐ」検索に表示されます。'
                              : 'プロフィールを公開すると受付を開始できます。'}
                    </p>
                    {online && <LocationPanel profile={profile} busy={busy} update={() => void change('location')} />}
                </div>
                {busy && (
                    <p role="status" className="mt-3 text-[13px] font-semibold text-[#21664e]">
                        {busy === 'online' ? '現在地を取得して受付を開始しています…' : '更新中…'}
                    </p>
                )}
                {error && (
                    <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-3 leading-5 text-rose-800">
                        {error}
                    </p>
                )}
                <div className="mt-2 flex items-center justify-between gap-2">
                    <Link to="/therapist/profile" className={greenLink}>
                        プロフィール編集
                        <BookingIcon name="arrow" className="size-3.5" />
                    </Link>
                    {profile.public_id && (
                        <Link
                            to={'/therapists/' + profile.public_id}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={greenLink}
                        >
                            プレビュー
                            <BookingIcon name="map" className="size-4" />
                        </Link>
                    )}
                </div>
            </section>
        </>
    );
}

function ScheduledBookings({ token }: { token: string }) {
    const [count, setCount] = useState<number | null>();
    const [setting, setSetting] = useState<TherapistBookingSettingRecord | null>();
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<TherapistAvailabilitySlotRecord[]>>(
            '/me/therapist/availability-slots?status=published',
            { token, signal },
        )
            .then(({ data }) => {
                if (!signal.aborted) setCount(data.filter((slot) => slot.status === 'published').length);
            })
            .catch(() => {
                if (!signal.aborted) setCount(null);
            });
        void apiRequest<ApiEnvelope<TherapistBookingSettingRecord>>('/me/therapist/scheduled-booking-settings', {
            token,
            signal,
        })
            .then(({ data }) => {
                if (!signal.aborted) setSetting(data);
            })
            .catch(() => {
                if (!signal.aborted) setSetting(null);
            });
        return () => controller.abort();
    }, [token]);
    const minutes = setting?.booking_request_lead_time_minutes;
    const lead = minutes ? (minutes % 60 === 0 ? minutes / 60 + '時間' : minutes + '分') + '前' : '未設定';
    return (
        <section className={card}>
            <div className="flex items-center gap-2">
                <BookingIcon name="calendar" className="size-5 text-[#21664e]" />
                <h2 className="flex-1 text-base font-bold">予定予約</h2>
                {count != null && (
                    <span className="text-[13px] font-semibold text-slate-600">
                        公開枠 <strong className="text-base text-[#21664e] tabular-nums">{count}</strong> 件
                    </span>
                )}
            </div>
            {count === null && <p className="mt-2 text-[13px] text-rose-800">公開枠を取得できませんでした。</p>}
            <p className="mt-2 text-[13px] leading-5 text-slate-600">
                {setting === undefined
                    ? '受付設定を確認中…'
                    : setting === null
                      ? '受付設定を取得できませんでした。'
                      : setting.has_scheduled_base_location
                        ? (setting.scheduled_base_location?.label || '基本拠点設定済み') + '・受付締切は' + lead
                        : '空き枠を公開するには、まず基本拠点を設定してください。'}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
                <Link to="/therapist/availability" className={secondaryButton + ' grow'}>
                    空き枠を管理
                    <BookingIcon name="arrow" className="size-3.5" />
                </Link>
                <Link to="/therapist/bases" className={greenLink + ' grow'}>
                    拠点設定
                    <BookingIcon name="arrow" className="size-3.5" />
                </Link>
            </div>
        </section>
    );
}

export function TherapistSettingsOverviewPanel() {
    const { token } = useAuth();
    const [revision, setRevision] = useState(0);
    const [review, setReview] = useState<TherapistReviewStatus | null>();
    const [busy, setBusy] = useState<Change | null>(null);
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<TherapistReviewStatus>>(reviewPath, { token, signal })
            .then(({ data }) => {
                if (!signal.aborted) setReview(data);
            })
            .catch(() => {
                if (!signal.aborted) setReview(null);
            });
        return () => controller.abort();
    }, [token, revision]);

    function refresh() {
        setReview(undefined);
        setRevision((current) => current + 1);
    }

    if (!token) return null;
    return (
        <div id="settings-overview" className="scroll-mt-28 space-y-3.5">
            <div className="flex items-center justify-between px-1">
                <h1 className="text-xl font-bold">マイページ</h1>
                <button
                    type="button"
                    className={greenLink + ' disabled:opacity-50'}
                    disabled={!!busy || review === undefined}
                    onClick={refresh}
                >
                    <BookingIcon name="refresh" className="size-4" />
                    更新
                </button>
            </div>
            {review === undefined ? (
                <p role="status" className={card}>
                    公開・受付状況を確認中…
                </p>
            ) : review ? (
                <Reception token={token} review={review} busy={busy} setBusy={setBusy} onReview={setReview} />
            ) : (
                <div className={card}>
                    <p role="alert">公開・受付状況を取得できませんでした。</p>
                    <button type="button" className={secondaryButton + ' mt-3 w-full'} onClick={refresh}>
                        再読み込み
                    </button>
                </div>
            )}
            <ScheduledBookings key={revision} token={token} />
        </div>
    );
}
