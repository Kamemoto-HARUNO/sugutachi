import { isTravelPrefecture } from '../lib/travelRequests';
import {
    AvailabilitySelect,
    AvailabilityWeek,
    dayLabel,
    panelClass,
    primaryButton,
    secondaryButton,
} from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { useEffect, useMemo, useState } from 'react';
import { AddressEditor } from '../components/location/AddressEditor';
import { AddressPrivacyNotice } from '../components/location/AddressPrivacyNotice';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { LoadingScreen } from '../components/LoadingScreen';
import { userVerificationPath, verificationState } from '../lib/userVerification';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import {
    addDaysToJstDateValue,
    buildJstDateValue,
    buildCurrentJstDateValue,
    formatJstDateTime,
    formatJstTime,
} from '../lib/datetime';
import {
    formatCurrency,
    formatMenuHourlyRateLabel,
    formatMenuMinimumDurationLabel,
    formatTravelTimeEstimate,
    getPendingScheduledRequestActionLabel,
    getPendingScheduledRequestNotice,
    getDefaultServiceAddress,
    getMenuMinimumDurationMinutes,
    getServiceAddressLabel,
    isFreeMenu,
} from '../lib/discovery';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import type {
    ApiEnvelope,
    PublicTherapistAvailability,
    PublicTherapistAvailabilityWindow,
    ServiceAddress,
    TherapistDetail,
    TherapistMenu,
} from '../lib/types';

const CALENDAR_DAYS = 7;
const DEFAULT_MENU_DURATION = 60;
const QUARTER_HOUR_MS = 15 * 60 * 1000;
function todayDateValue(): string {
    return buildCurrentJstDateValue();
}

function normalizeDateValue(value: string | null): string {
    if (
        value &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        value >= todayDateValue() &&
        addDaysToDateValue(value, 0) === value
    ) {
        return value;
    }

    return todayDateValue();
}

function addDaysToDateValue(value: string, days: number): string {
    return addDaysToJstDateValue(value, days);
}

function requestedDateValue(value: string | null): string | null {
    return buildJstDateValue(value);
}

function formatTimeLabel(value: string): string {
    return (
        formatJstTime(value, {
            hour: '2-digit',
            minute: '2-digit',
        }) ?? '--:--'
    );
}

function formatDateTimeLabel(value: string | null): string {
    return (
        formatJstDateTime(value, {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) ?? '未設定'
    );
}

function formatAvailabilityUnavailableReason(reason: string | null | undefined): string {
    switch (reason) {
        case 'outside_service_area':
            return '距離が遠いため、この住所からは予約できません。';
        default:
            return 'この条件では予約できません。';
    }
}

function buildAmountRangeLabel(
    amountRange: PublicTherapistAvailability['estimated_total_amount_range'],
    durationMinutes: number,
): string {
    if (!amountRange) {
        return '概算料金は確認中';
    }

    const prefix = `${durationMinutes}分 `;

    if (amountRange.min === 0 && amountRange.max === 0) {
        return `${prefix}無料`;
    }

    if (amountRange.min === amountRange.max) {
        return `${prefix}${formatCurrency(amountRange.min)}`;
    }

    return `${prefix}${formatCurrency(amountRange.min)}〜${formatCurrency(amountRange.max)}`;
}

function buildWindowKey(window: PublicTherapistAvailabilityWindow): string {
    return `${window.availability_slot_id}:${window.start_at}:${window.end_at}`;
}

function getRangeEndLabel(startAt: string, durationMinutes: number): string {
    const start = new Date(startAt);

    if (Number.isNaN(start.getTime())) {
        return '--:--';
    }

    const end = new Date(start.getTime() + durationMinutes * 60000).toISOString();
    return (requestedDateValue(end) === requestedDateValue(startAt) ? '' : '翌') + formatTimeLabel(end);
}

function getDurationStepMinutes(menu: TherapistMenu | null): number {
    return Math.max(15, menu?.duration_step_minutes ?? 15);
}
function startOptions(win: PublicTherapistAvailabilityWindow, minutes: number) {
    if (!win.is_bookable) return [];
    const options: string[] = [];
    const last = Date.parse(win.end_at) - minutes * 60000;
    for (
        let at = Math.ceil(Date.parse(win.start_at) / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
        at <= last;
        at += QUARTER_HOUR_MS
    )
        options.push(new Date(at).toISOString());
    return options;
}
export function UserTherapistAvailabilityPage() {
    const { publicId } = useParams();
    const { account, token } = useAuth();
    const [searchParams, setSearchParams] = useSearchParams();

    const [serviceAddresses, setServiceAddresses] = useState<ServiceAddress[]>([]);
    const [therapistDetail, setTherapistDetail] = useState<TherapistDetail | null>(null);
    const [availability, setAvailability] = useState<PublicTherapistAvailability | null>(null);
    const [bootstrapError, setBootstrapError] = useState<string | null>(null);
    const [detailError, setDetailError] = useState<string | null>(null);
    const [availabilityError, setAvailabilityError] = useState<string | null>(null);
    const [isBootstrapping, setIsBootstrapping] = useState(true);
    const [isLoadingDetail, setIsLoadingDetail] = useState(false);
    const [isLoadingAvailability, setIsLoadingAvailability] = useState(false);
    const anchor = normalizeDateValue(searchParams.get('week_start') ?? searchParams.get('date'));
    const selectedDate = normalizeDateValue(searchParams.get('date') ?? anchor);
    const weekStart = selectedDate < anchor || selectedDate > addDaysToDateValue(anchor, 6) ? selectedDate : anchor;
    const requestedArea = searchParams.get('travel_prefecture');
    const travelArea = isTravelPrefecture(requestedArea) ? requestedArea : null;
    const selectedAddressId = searchParams.get('service_address_id');
    const selectedMenuId = searchParams.get('therapist_menu_id');
    const availabilitySlotId = searchParams.get('availability_slot_id');
    const requestedStartAt = searchParams.get('requested_start_at');
    const rawDuration = Number(searchParams.get('menu_duration_minutes') ?? String(DEFAULT_MENU_DURATION));

    const selectedAddress = useMemo(
        () =>
            serviceAddresses.find(
                (address) => address.public_id === selectedAddressId && (!travelArea || address.prefecture === travelArea),
            ) ?? null,
        [selectedAddressId, serviceAddresses, travelArea],
    );

    const selectedMenu = useMemo(() => {
        if (!therapistDetail) {
            return null;
        }

        return (
            therapistDetail.menus.find((menu) => menu.public_id === selectedMenuId) ?? therapistDetail.menus[0] ?? null
        );
    }, [selectedMenuId, therapistDetail]);

    const [editor, setEditor] = useState<'notice' | 'add' | null>(null);
    const [reload, setReload] = useState(0);
    const minimum = Math.ceil(getMenuMinimumDurationMinutes(selectedMenu) / 15) * 15;
    const step = getDurationStepMinutes(selectedMenu);
    const durations = Array.from({ length: Math.floor((240 - minimum) / step) + 1 }, (_, i) => minimum + i * step);
    const selectedDuration = durations.includes(rawDuration) ? rawDuration : minimum;
    const combinedError = bootstrapError ?? detailError ?? availabilityError;
    useToastOnMessage(combinedError, 'error');
    usePageTitle(therapistDetail ? `${therapistDetail.public_name}の空き時間` : '空き時間を見る');

    const updateSearchParams = (updates: Record<string, string | null>, replace = false) => {
        setSearchParams(
            (previous) => {
                const next = new URLSearchParams(previous);

                Object.entries(updates).forEach(([key, value]) => {
                    if (!value) {
                        next.delete(key);
                        return;
                    }

                    next.set(key, value);
                });

                return next;
            },
            { replace },
        );
    };

    useEffect(() => {
        let isMounted = true;

        async function bootstrap() {
            if (!token) {
                setIsBootstrapping(false);
                return;
            }

            try {
                const addressPayload = await apiRequest<ApiEnvelope<ServiceAddress[]>>('/me/service-addresses', {
                    token,
                });

                if (!isMounted) {
                    return;
                }

                setServiceAddresses(unwrapData(addressPayload));
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : '待ち合わせ場所の取得に失敗しました。';

                setBootstrapError(message);
            } finally {
                if (isMounted) {
                    setIsBootstrapping(false);
                }
            }
        }

        void bootstrap();

        return () => {
            isMounted = false;
        };
    }, [token]);

    useEffect(() => {
        let isMounted = true;

        async function loadDetail() {
            if (!publicId || !token) {
                return;
            }

            setIsLoadingDetail(true);
            setDetailError(null);

            try {
                const params = new URLSearchParams();

                if (selectedAddressId) {
                    params.set('service_address_id', selectedAddressId);
                }

                const path = params.toString()
                    ? `/therapists/${publicId}?${params.toString()}`
                    : `/therapists/${publicId}`;

                const payload = await apiRequest<ApiEnvelope<TherapistDetail>>(path, { token });

                if (!isMounted) {
                    return;
                }

                setTherapistDetail(unwrapData(payload));
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : 'プロフィールの取得に失敗しました。';

                setDetailError(message);
                setTherapistDetail(null);
            } finally {
                if (isMounted) {
                    setIsLoadingDetail(false);
                }
            }
        }

        void loadDetail();

        return () => {
            isMounted = false;
        };
    }, [publicId, selectedAddressId, token]);

    useEffect(() => {
        if (!publicId) {
            return;
        }

        // A travel request must never silently fall back to a different prefecture.
        const candidates = travelArea ? serviceAddresses.filter((a) => a.prefecture === travelArea) : serviceAddresses;
        const fallbackAddress = selectedAddress ?? getDefaultServiceAddress(candidates);
        const nextParams = new URLSearchParams(searchParams);
        let changed = false;

        if (nextParams.get('start_type') !== 'scheduled') {
            nextParams.set('start_type', 'scheduled');
            changed = true;
        }

        if (nextParams.get('week_start') !== weekStart) {
            nextParams.set('week_start', weekStart);
            changed = true;
        }

        if (nextParams.get('date') !== selectedDate) {
            nextParams.set('date', selectedDate);
            changed = true;
        }

        if ((!selectedAddressId || !selectedAddress) && fallbackAddress) {
            nextParams.set('service_address_id', fallbackAddress.public_id);
            changed = true;
        }

        if (travelArea && !isBootstrapping && !bootstrapError) {
            if (fallbackAddress) {
                nextParams.delete('travel_prefecture');
                changed = true;
            } else if (selectedAddressId) {
                nextParams.delete('service_address_id');
                changed = true;
            }
        }

        if (selectedMenu && nextParams.get('therapist_menu_id') !== selectedMenu.public_id) {
            nextParams.set('therapist_menu_id', selectedMenu.public_id);
            changed = true;
        }

        if (selectedMenu && nextParams.get('menu_duration_minutes') !== String(selectedDuration)) {
            nextParams.set('menu_duration_minutes', String(selectedDuration));
            changed = true;
        }

        if (changed) {
            setSearchParams(nextParams, { replace: true });
        }
    }, [
        publicId,
        searchParams,
        selectedAddress,
        selectedAddressId,
        selectedDate,
        selectedDuration,
        selectedMenu,
        serviceAddresses,
        travelArea,
        isBootstrapping,
        bootstrapError,
        setSearchParams,
        weekStart,
    ]);

    useEffect(() => {
        let isMounted = true;

        async function loadAvailability() {
            if (!publicId || !token || !selectedAddress || !selectedMenu) {
                setAvailability(null);
                setIsLoadingAvailability(false);
                setAvailabilityError(null);
                return;
            }

            setAvailability(null);
            setIsLoadingAvailability(true);
            setAvailabilityError(null);

            try {
                const params = new URLSearchParams({
                    service_address_id: selectedAddress.public_id,
                    therapist_menu_id: selectedMenu.public_id,
                    date: weekStart,
                    available_dates_from: weekStart,
                    calendar_days: String(CALENDAR_DAYS),
                    calendar_timezone: 'Asia/Tokyo',
                    menu_duration_minutes: String(selectedDuration),
                });
                const payload = await apiRequest<ApiEnvelope<PublicTherapistAvailability>>(
                    `/therapists/${publicId}/availability?${params.toString()}`,
                    { token },
                );

                if (!isMounted) {
                    return;
                }

                setAvailability(unwrapData(payload));
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : '空き時間の取得に失敗しました。';

                setAvailabilityError(
                    requestError instanceof ApiError && requestError.status === 404
                        ? '現在の条件で予約できる公開枠がありません。'
                        : message,
                );
                setAvailability(null);
            } finally {
                if (isMounted) {
                    setIsLoadingAvailability(false);
                }
            }
        }

        void loadAvailability();

        return () => {
            isMounted = false;
        };
    }, [publicId, selectedAddress, selectedDuration, selectedMenu, token, weekStart, reload]);

    const calendarDates = availability?.calendar_dates ?? [];
    const selectedCalendarDate = calendarDates.find((day) => day.date === selectedDate);
    const groups = (selectedCalendarDate?.windows ?? [])
        .map((win) => ({ win, times: startOptions(win, selectedDuration) }))
        .filter((g) => g.times.length);
    const selectedWindow = requestedStartAt
        ? groups.find(
              (g) =>
                  g.win.availability_slot_id === availabilitySlotId &&
                  g.times.some((t) => Date.parse(t) === Date.parse(requestedStartAt)),
          )?.win
        : null;
    const pendingScheduledRequest =
        availability?.pending_scheduled_request ?? therapistDetail?.pending_scheduled_request ?? null;
    const { ready: isUserVerificationReady, action: verificationAction } = verificationState(account?.latest_identity_verification);
    const pendingScheduledRequestPath = pendingScheduledRequest
        ? `/user/bookings/${pendingScheduledRequest.public_id}`
        : '/user/bookings';
    const pendingScheduledRequestLabel = formatDateTimeLabel(
        pendingScheduledRequest?.scheduled_start_at ?? pendingScheduledRequest?.requested_start_at ?? null,
    );
    const requestPath = useMemo(() => {
        if (
            pendingScheduledRequest ||
            !publicId ||
            !selectedMenu ||
            !selectedAddress ||
            isLoadingDetail ||
            !!combinedError ||
            !selectedWindow ||
            !requestedStartAt
        ) {
            return null;
        }

        const params = new URLSearchParams({
            mode: 'scheduled',
            therapist_id: publicId,
            therapist_menu_id: selectedMenu.public_id,
            menu_duration_minutes: String(selectedDuration),
            service_address_id: selectedAddress.public_id,
            availability_slot_id: selectedWindow.availability_slot_id,
            requested_start_at: requestedStartAt,
            date: requestedDateValue(requestedStartAt) ?? selectedDate,
            week_start: weekStart,
            start_type: 'scheduled',
        });
        const walkingTimeRange = selectedWindow.walking_time_range ?? selectedCalendarDate?.walking_time_range;

        if (walkingTimeRange) {
            params.set('walking_time_range', walkingTimeRange);
        }

        return `/user/booking-request/quote?${params.toString()}`;
    }, [
        selectedDate,
        weekStart,
        selectedDuration,
        pendingScheduledRequest,
        publicId,
        requestedStartAt,
        selectedAddress,
        selectedCalendarDate?.walking_time_range,

        selectedMenu,

        selectedWindow,
        isLoadingDetail,
        combinedError,
    ]);

    const detailPath = useMemo(() => {
        if (!therapistDetail) {
            return '/user/therapists';
        }

        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('availability_slot_id');
        nextParams.delete('requested_start_at');
        nextParams.delete('week_start');
        nextParams.delete('therapist_menu_id');
        nextParams.delete('menu_duration_minutes');
        nextParams.delete('date');
        nextParams.delete('travel_prefecture');
        const query = nextParams.toString();

        return `/therapists/${therapistDetail.public_id}${query ? `?${query}` : ''}`;
    }, [searchParams, therapistDetail]);

    const listPath = useMemo(() => {
        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('availability_slot_id');
        nextParams.delete('requested_start_at');
        nextParams.delete('week_start');
        nextParams.delete('therapist_menu_id');
        nextParams.delete('menu_duration_minutes');
        nextParams.delete('date');
        nextParams.delete('travel_prefecture');
        const query = nextParams.toString();

        return `/user/therapists${query ? `?${query}` : ''}`;
    }, [searchParams]);

    const travelRequestPath = useMemo(() => {
        if (!therapistDetail) {
            return '/user/therapists';
        }

        const nextParams = new URLSearchParams(searchParams);
        nextParams.delete('availability_slot_id');
        nextParams.delete('requested_start_at');
        nextParams.delete('week_start');
        nextParams.delete('therapist_menu_id');
        nextParams.delete('menu_duration_minutes');
        nextParams.delete('date');
        nextParams.delete('travel_prefecture');
        if (travelArea) nextParams.set('prefecture', travelArea);
        const query = nextParams.toString();

        return `/user/therapists/${therapistDetail.public_id}/travel-request${query ? `?${query}` : ''}`;
    }, [searchParams, therapistDetail, travelArea]);

    if (isBootstrapping) {
        return <LoadingScreen title="空き時間の準備中" message="待ち合わせ場所と公開情報を確認しています。" />;
    }

    if (isLoadingDetail && !therapistDetail) {
        return (
            <LoadingScreen title="空き時間を準備中" message="タチキャスト情報と公開スケジュールを読み込んでいます。" />
        );
    }

    const width = 'mx-auto w-full max-w-[860px] px-3 sm:px-6';
    const clearTime = { availability_slot_id: null, requested_start_at: null };
    function changeDay(date: string, start: string) {
        if (date === selectedDate && start === weekStart) return;
        updateSearchParams({ date, week_start: start, ...clearTime }, true);
    }
    async function finishAddress(_message?: string, id?: string) {
        setEditor(null);
        if (!id || !token) return;
        try {
            const payload = await apiRequest<ApiEnvelope<ServiceAddress[]>>('/me/service-addresses', { token });
            setServiceAddresses(unwrapData(payload));
            updateSearchParams({ service_address_id: id, travel_prefecture: null, ...clearTime }, true);
        } catch {
            setBootstrapError('住所を保存しました。再読み込みして待ち合わせ場所を選択してください。');
        }
    }
    const hasTime = (date: (typeof calendarDates)[number]) =>
        date.windows.some((win) => startOptions(win, selectedDuration).length > 0);
    const otherDate =
        calendarDates.find((d) => d.date > selectedDate && hasTime(d)) ??
        calendarDates.find((d) => d.date < selectedDate && hasTime(d));
    const nextWeek = addDaysToDateValue(weekStart, 7);
    const nextDate = otherDate?.date ?? nextWeek;
    const price = selectedCalendarDate?.estimated_total_amount_range;
    const deadline =
        selectedWindow && requestedStartAt
            ? Date.parse(selectedWindow.booking_deadline_at) +
              Date.parse(requestedStartAt) -
              Date.parse(selectedWindow.start_at)
            : NaN;
    const ready = selectedMenu && selectedAddress && !combinedError;
    const photo = therapistDetail?.photos[0]?.url;
    return (
        <main className="min-h-screen bg-[#f5f6f7] pb-[calc(10rem+env(safe-area-inset-bottom))] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-20 border-b border-slate-200 bg-white">
                <div className={width + ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center'}>
                    <Link
                        aria-label="プロフィールへ戻る"
                        className="flex min-h-11 items-center gap-1 text-[13px] font-semibold"
                        to={detailPath}
                    >
                        <BookingIcon name="back" />
                        戻る
                    </Link>
                    <h1 className="font-bold sm:text-lg">空き時間を選択</h1>
                    <Link
                        to={listPath}
                        className="flex min-h-11 items-center justify-self-end text-[13px] font-semibold"
                    >
                        検索一覧
                    </Link>
                </div>
            </header>
            <div className={width + ' space-y-3 pt-3 sm:pt-5'}>
                {combinedError && (
                    <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-900">
                        <p>{combinedError}</p>
                        <button
                            className={secondaryButton + ' mt-2'}
                            onClick={() =>
                                availabilityError && !bootstrapError && !detailError
                                    ? setReload((n) => n + 1)
                                    : window.location.reload()
                            }
                        >
                            再読み込み
                        </button>
                    </div>
                )}
                {pendingScheduledRequest && (
                    <div className="rounded-xl bg-amber-50 p-4 text-sm">
                        <p className="font-bold">{pendingScheduledRequestLabel} の予約</p>
                        {getPendingScheduledRequestNotice(pendingScheduledRequest)}
                    </div>
                )}
                {therapistDetail && (
                    <section className={panelClass + ' px-4 py-3 text-xs font-bold text-slate-600 sm:p-5'}>
                        <div className="flex items-center justify-between gap-2">
                            <Link to={detailPath} className="flex min-w-0 items-center gap-2 text-base text-slate-900">
                                {photo ? (
                                    <img src={photo} className="size-9 rounded-full object-cover" alt="" />
                                ) : (
                                    <span className="grid size-9 place-items-center rounded-full bg-emerald-50 text-emerald-800">
                                        <BookingIcon name="person" />
                                    </span>
                                )}
                                <span className="truncate">{therapistDetail.public_name}</span>
                                <BookingIcon name="arrow" className="size-3 shrink-0" />
                            </Link>
                            <button className="min-h-11 shrink-0 text-[#21664e]" onClick={() => setEditor('notice')}>
                                ＋ 住所を追加
                            </button>
                        </div>
                        {travelArea && !selectedAddress && !bootstrapError && (
                            <p role="status" className="mt-2 rounded-xl bg-amber-50 p-3 leading-5 text-amber-950">
                                {travelArea}の待ち合わせ場所を追加すると、このエリアの空き枠を確認できます。
                            </p>
                        )}
                        {serviceAddresses.length ? (
                            <label className="mt-1 block">
                                待ち合わせ場所
                                <AvailabilitySelect
                                    value={selectedAddress?.public_id ?? ''}
                                    onChange={(e) =>
                                        updateSearchParams(
                                            { service_address_id: e.target.value, travel_prefecture: null, ...clearTime },
                                            true,
                                        )
                                    }
                                >
                                    {!selectedAddress && (
                                        <option value="" disabled>
                                            場所を選択してください
                                        </option>
                                    )}
                                    {serviceAddresses.map((a) => (
                                        <option key={a.public_id} value={a.public_id}>
                                            {getServiceAddressLabel(a)}
                                        </option>
                                    ))}
                                </AvailabilitySelect>
                            </label>
                        ) : (
                            !bootstrapError && !travelArea && (
                                <p className="py-2 leading-5">
                                    待ち合わせ場所を追加すると、予約できる時間と料金の目安が表示されます。
                                </p>
                            )
                        )}
                        {selectedMenu ? (
                            <>
                                <div className="mt-3 grid grid-cols-[minmax(0,1fr)_6.5rem] gap-3 sm:grid-cols-[minmax(0,1fr)_10rem]">
                                    <label className="min-w-0">
                                        メニュー
                                        <AvailabilitySelect
                                            value={selectedMenu.public_id}
                                            onChange={(e) =>
                                                updateSearchParams(
                                                    {
                                                        therapist_menu_id: e.target.value,
                                                        menu_duration_minutes: null,
                                                        ...clearTime,
                                                    },
                                                    true,
                                                )
                                            }
                                        >
                                            {therapistDetail.menus.map((m) => (
                                                <option value={m.public_id} key={m.public_id}>
                                                    {m.name}
                                                </option>
                                            ))}
                                        </AvailabilitySelect>
                                    </label>
                                    <label>
                                        利用時間
                                        <AvailabilitySelect
                                            value={selectedDuration}
                                            onChange={(e) => {
                                                const minutes = Number(e.target.value);
                                                const keep =
                                                    selectedWindow &&
                                                    requestedStartAt &&
                                                    startOptions(selectedWindow, minutes).some(
                                                        (t) => Date.parse(t) === Date.parse(requestedStartAt),
                                                    );
                                                updateSearchParams(
                                                    {
                                                        menu_duration_minutes: String(minutes),
                                                        ...(!keep ? clearTime : {}),
                                                    },
                                                    true,
                                                );
                                            }}
                                        >
                                            {durations.map((d) => (
                                                <option key={d} value={d}>
                                                    {d}分
                                                </option>
                                            ))}
                                        </AvailabilitySelect>
                                    </label>
                                </div>
                                <p className="mt-2 font-medium leading-5">
                                    {formatMenuMinimumDurationLabel(selectedMenu)} ・{' '}
                                    {isFreeMenu(selectedMenu)
                                        ? '無料（カード決済なし）'
                                        : formatMenuHourlyRateLabel(selectedMenu)}
                                </p>
                            </>
                        ) : (
                            <p className="py-3">受付中のメニューがありません。</p>
                        )}
                    </section>
                )}

                {ready && (
                    <section className={panelClass}>
                        <AvailabilityWeek
                            selected={selectedDate}
                            start={weekStart}
                            noPast
                            onChange={changeDay}
                            mark={(date) => {
                                const d = calendarDates.find((x) => x.date === date);
                                const active = !!d && hasTime(d);
                                return {
                                    text: active
                                        ? '空き'
                                        : d?.unavailable_reason === 'outside_service_area'
                                          ? '圏外'
                                          : !d
                                            ? '…'
                                            : '−',
                                    active,
                                };
                            }}
                        />
                        <div className="border-t border-slate-100 p-4 sm:p-5">
                            <div className="flex flex-wrap items-center justify-between gap-1">
                                <h2 className="font-bold">{dayLabel(selectedDate)} の開始時刻</h2>
                                {!!groups.length && <span className="text-xs text-slate-500">15分刻み</span>}
                            </div>
                            {isLoadingAvailability || !availability ? (
                                <p className="py-5 text-sm text-slate-500" role="status">
                                    空き時間を確認中…
                                </p>
                            ) : groups.length ? (
                                groups.map(({ win, times }) => (
                                    <div key={buildWindowKey(win)} className="mt-3">
                                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                                            <span className="font-semibold">
                                                {formatTimeLabel(win.start_at)} 〜{' '}
                                                {requestedDateValue(win.end_at) !== selectedDate ? '翌' : ''}
                                                {formatTimeLabel(win.end_at)} の枠
                                            </span>
                                            {win.walking_time_range && (
                                                <span>
                                                    {formatTravelTimeEstimate(
                                                        therapistDetail?.travel_mode,
                                                        win.walking_time_range,
                                                    )}
                                                </span>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                                            {times.map((t) => {
                                                const chosen =
                                                    selectedWindow === win &&
                                                    !!requestedStartAt &&
                                                    Date.parse(t) === Date.parse(requestedStartAt);
                                                return (
                                                    <button
                                                        key={t}
                                                        type="button"
                                                        aria-pressed={chosen}
                                                        onClick={() =>
                                                            updateSearchParams(
                                                                {
                                                                    availability_slot_id: win.availability_slot_id,
                                                                    requested_start_at: t,
                                                                },
                                                                true,
                                                            )
                                                        }
                                                        className={`min-h-12 rounded-xl border text-sm font-bold tabular-nums ${chosen ? 'border-[#21664e] bg-[#21664e] text-white' : 'border-[#c9e3d7] bg-[#f3faf6] text-[#21664e] hover:bg-emerald-100'}`}
                                                    >
                                                        {formatTimeLabel(t)}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <div className="py-4 text-center text-sm text-slate-600">
                                    <p>
                                        {selectedCalendarDate?.unavailable_reason
                                            ? formatAvailabilityUnavailableReason(
                                                  selectedCalendarDate.unavailable_reason,
                                              )
                                            : 'この日に' + selectedDuration + '分の空きはありません。'}
                                    </p>
                                    <button
                                        className={secondaryButton + ' mt-4'}
                                        onClick={() => changeDay(nextDate, otherDate ? weekStart : nextWeek)}
                                    >
                                        {otherDate ? dayLabel(nextDate) + ' の空きを見る' : '次の週を見る'}
                                        <BookingIcon name="arrow" className="size-4" />
                                    </button>
                                </div>
                            )}
                            {Number.isFinite(deadline) && (
                                <p className="mt-4 text-xs text-slate-600">
                                    予約の受付締切　{formatDateTimeLabel(new Date(deadline).toISOString())}
                                </p>
                            )}
                        </div>
                    </section>
                )}
                {therapistDetail && selectedAddress && !pendingScheduledRequest && (
                    <div className="flex flex-wrap items-center justify-center gap-x-2 text-sm text-slate-600">
                        希望の時間がない場合は
                        <Link
                            className="inline-flex min-h-11 items-center font-bold text-[#21664e] underline"
                            to={travelRequestPath}
                        >
                            出張リクエストへ
                        </Link>
                    </div>
                )}
            </div>
            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                <div className={width + ' space-y-2'}>
                    {pendingScheduledRequest ? (
                        <Link to={pendingScheduledRequestPath} className={primaryButton + ' w-full'}>
                            {getPendingScheduledRequestActionLabel(pendingScheduledRequest)}
                        </Link>
                    ) : !selectedAddress && !bootstrapError ? (
                        <button className={primaryButton + ' w-full'} onClick={() => setEditor('notice')}>
                            待ち合わせ場所を追加
                        </button>
                    ) : (
                        <>
                            <div
                                className="flex flex-wrap items-center justify-between gap-1 text-sm font-bold tabular-nums"
                                aria-live="polite"
                            >
                                <p>
                                    {selectedWindow && requestedStartAt
                                        ? dayLabel(selectedDate) +
                                          ' ' +
                                          formatTimeLabel(requestedStartAt) +
                                          '〜' +
                                          getRangeEndLabel(requestedStartAt, selectedDuration)
                                        : !isUserVerificationReady
                                          ? '予約には本人確認が必要です'
                                          : isLoadingAvailability
                                            ? '空き時間を確認中…'
                                            : groups.length
                                              ? '開始時刻を選んでください'
                                              : ready
                                                ? '空きのある日を選んでください'
                                                : '予約条件をご確認ください'}
                                </p>
                                {price && (
                                    <p className="text-[#21664e]">
                                        <span className="text-xs font-medium">概算 </span>
                                        {buildAmountRangeLabel(price, selectedDuration)}
                                    </p>
                                )}
                            </div>
                            {!isUserVerificationReady ? (
                                <Link to={userVerificationPath(publicId)} className={primaryButton + ' w-full'}>
                                    {verificationAction}
                                </Link>
                            ) : requestPath ? (
                                <Link to={requestPath} className={primaryButton + ' w-full'}>
                                    見積もりを確認
                                    <BookingIcon name="arrow" className="size-4" />
                                </Link>
                            ) : (
                                <button className={primaryButton + ' w-full'} disabled>
                                    見積もりを確認
                                </button>
                            )}
                        </>
                    )}
                </div>
            </div>
            {editor === 'notice' && (
                <AddressPrivacyNotice cancel={() => setEditor(null)} proceed={() => setEditor('add')} />
            )}
            {editor === 'add' && (
                <AddressEditor address={null} first={!serviceAddresses.length} finish={finishAddress} />
            )}
        </main>
    );
}
