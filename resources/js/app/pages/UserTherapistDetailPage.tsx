import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { AvailabilitySelect, primaryButton, secondaryButton } from '../components/booking/AvailabilityWeek';
import { FavoriteIcon } from '../components/discovery/FavoriteIcon';
import { AddressEditor } from '../components/location/AddressEditor';
import { AddressPrivacyNotice } from '../components/location/AddressPrivacyNotice';
import { BrandMark } from '../components/brand/BrandMark';
import {
    ProfileSheet,
    minimumMenuPrice,
    ProfileMenus,
    ProfileIntro,
    ReviewCard,
} from '../components/discovery/ProfileSections';
import { LoadingScreen } from '../components/LoadingScreen';
import { accountVerificationPath, userVerificationPath, verificationState } from '../lib/userVerification';
import { useDiscoveryReturn } from '../hooks/useDiscoveryPosition';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { getMyPageEntryPath } from '../lib/account';
import {
    DISCOVERY_BOOKING_TYPE_OPTIONS,
    formatTravelTimeEstimate,
    getDefaultServiceAddress,
    getMenuMinimumDurationMinutes,
    getPendingScheduledRequestActionLabel,
    getPendingScheduledRequestNotice,
    getServiceAddressLabel,
    type BookingStartType,
    type DiscoverySort,
} from '../lib/discovery';
import { ApiError, apiRequest, fetchWithSession, unwrapData } from '../lib/api';
import { addDaysToJstDateValue, buildCurrentJstDateValue, formatJstDateTime } from '../lib/datetime';
import type {
    ApiEnvelope,
    PrivatePhotoSession,
    ReviewSummary,
    ServiceAddress,
    ServiceMeta,
    TherapistMenu,
    TherapistDetail,
} from '../lib/types';

function normalizeStartType(value: string | null): BookingStartType {
    return value === 'scheduled' ? 'scheduled' : 'now';
}

function normalizeSort(value: string | null): DiscoverySort {
    if (value === 'soonest' || value === 'rating') {
        return value;
    }

    return 'recommended';
}

function normalizeDuration(value: string | null): number {
    const parsed = Number(value);

    return Number.isFinite(parsed) && parsed > 0 ? parsed : 60;
}

function formatPendingScheduledRequestLabel(value: string | null): string | null {
    if (!value) {
        return null;
    }

    return formatJstDateTime(value, {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function resolveAvailabilityDate(value: string): string {
    if (value) {
        return value.slice(0, 10);
    }

    return addDaysToJstDateValue(buildCurrentJstDateValue(), 1);
}

function buildShareableTherapistUrl(publicId: string): string {
    const path = `/therapists/${publicId}`;

    if (typeof window === 'undefined') {
        return path;
    }

    return new URL(path, window.location.origin).toString();
}

function formatFavoriteCount(value: number): string {
    return value >= 1000 ? `${Math.floor(value / 100) / 10}k` : String(value);
}

async function copyTextToClipboard(value: string): Promise<void> {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
        return;
    }

    if (typeof document === 'undefined') {
        throw new Error('Clipboard API is unavailable.');
    }

    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';

    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();

    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);

    if (!copied) {
        throw new Error('Unable to copy text.');
    }
}

function getDurationStepMinutes(menu: TherapistMenu | null): number {
    return Math.max(15, menu?.duration_step_minutes ?? 15);
}

function buildDurationValues(
    minimumDurationMinutes: number,
    maximumDurationMinutes: number,
    stepMinutes: number,
): number[] {
    if (maximumDurationMinutes < minimumDurationMinutes) {
        return [];
    }

    const values = new Set<number>();

    for (let duration = minimumDurationMinutes; duration <= maximumDurationMinutes; duration += stepMinutes) {
        values.add(duration);
    }

    values.add(maximumDurationMinutes);

    return Array.from(values).sort((left, right) => left - right);
}

function wrapPhotoIndex(index: number, count: number): number {
    if (count <= 0) {
        return 0;
    }

    return ((index % count) + count) % count;
}

interface PhotoDragState {
    element: HTMLDivElement;
    pointerId: number;
    startX: number;
    currentX: number;
    viewportWidth: number;
    moved: boolean;
}

interface PrivateViewerPhoto {
    id: number;
    sort_order: number;
    url: string;
}

async function fetchPrivatePhotoBlob(
    sessionToken: string,
    photoId: number,
    token: string,
): Promise<{ url: string; lockedUntil: string | null }> {
    const response = await fetchWithSession(`/api/private-photo-sessions/${sessionToken}/photos/${photoId}/file`, token, {
        headers: { Accept: 'image/*' },
    });

    if (!response.ok) {
        throw new ApiError(response.status, '非公開写真の取得に失敗しました。');
    }

    const blob = await response.blob();

    return {
        url: URL.createObjectURL(blob),
        lockedUntil: response.headers.get('X-Private-Photo-Locked-Until'),
    };
}

export function UserTherapistDetailPage() {
    const { publicId } = useParams();
    const { account, activeRole, selectRole, hasRole, isAuthenticated, token } = useAuth();
    const navigate = useNavigate();
    const { showError, showSuccess } = useToast();
    const { state } = useLocation();
    const [searchParams, setSearchParams] = useSearchParams();
    const [serviceAddresses, setServiceAddresses] = useState<ServiceAddress[]>([]);
    const [therapistDetail, setTherapistDetail] = useState<TherapistDetail | null>(null);
    const [reviews, setReviews] = useState<ReviewSummary[]>([]);
    const [serviceMeta, setServiceMeta] = useState<ServiceMeta | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isBootstrapping, setIsBootstrapping] = useState(true);
    const [isLoadingDetail, setIsLoadingDetail] = useState(false);
    const [isTogglingFavorite, setIsTogglingFavorite] = useState(false);
    const [favoriteNotice, setFavoriteNotice] = useState('');
    useEffect(() => {
        if (!favoriteNotice) return;
        const id = window.setTimeout(() => setFavoriteNotice(''), 2200);
        return () => window.clearTimeout(id);
    }, [favoriteNotice]);
    const [activePhotoIndex, setActivePhotoIndex] = useState(0);
    const [isPhotoModalOpen, setIsPhotoModalOpen] = useState(false);
    const [isReviewModalOpen, setIsReviewModalOpen] = useState(false);
    const [userModeRequest, setUserModeRequest] = useState<{ path: string; purpose: string } | null>(null);
    const [bookingOpen, setBookingOpen] = useState(false);
    const [editor, setEditor] = useState<'notice' | 'add' | null>(null);
    const userModeDialogRef = useRef<HTMLDialogElement>(null);

    useEffect(() => {
        if (!userModeRequest) return;
        const dialog = userModeDialogRef.current;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        dialog?.showModal();
        return () => {
            dialog?.close();
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        };
    }, [userModeRequest]);
    const [isPrivatePhotoConfirmOpen, setIsPrivatePhotoConfirmOpen] = useState(false);
    const [isPrivatePhotoLoading, setIsPrivatePhotoLoading] = useState(false);
    const [isPrivatePhotoViewerOpen, setIsPrivatePhotoViewerOpen] = useState(false);
    const [privatePhotoSessionToken, setPrivatePhotoSessionToken] = useState<string | null>(null);
    const [privatePhotoSessionPhotos, setPrivatePhotoSessionPhotos] = useState<PrivateViewerPhoto[]>([]);
    const [privatePhotoActiveIndex, setPrivatePhotoActiveIndex] = useState(0);
    const [privatePhotoCloseAt, setPrivatePhotoCloseAt] = useState<number | null>(null);
    const [photoDragOffsetX, setPhotoDragOffsetX] = useState(0);
    const [isPhotoDragging, setIsPhotoDragging] = useState(false);
    const [photoSnapDirection, setPhotoSnapDirection] = useState<-1 | 0 | 1>(0);
    const [isPhotoTrackAnimating, setIsPhotoTrackAnimating] = useState(false);
    const photoDragRef = useRef<PhotoDragState | null>(null);
    const photoAnimationHandledRef = useRef(true);
    const suppressMainPhotoClickRef = useRef(false);
    const previousTherapistPublicIdRef = useRef<string | null>(null);

    const selectedAddressId = searchParams.get('service_address_id');
    const selectedMenuId = searchParams.get('therapist_menu_id');
    const selectedStartType = normalizeStartType(searchParams.get('start_type'));
    const selectedSort = normalizeSort(searchParams.get('sort'));
    const scheduledStartAt = searchParams.get('scheduled_start_at') ?? '';
    const preferredDurationMinutes = normalizeDuration(searchParams.get('menu_duration_minutes'));

    const selectedAddress = useMemo(
        () => serviceAddresses.find((address) => address.public_id === selectedAddressId) ?? null,
        [selectedAddressId, serviceAddresses],
    );
    const selectedMenu = useMemo(() => {
        if (!therapistDetail) {
            return null;
        }

        return (
            therapistDetail.menus.find((menu) => menu.public_id === selectedMenuId) ??
            therapistDetail.menus.find((menu) => getMenuMinimumDurationMinutes(menu) <= preferredDurationMinutes) ??
            therapistDetail.menus[0] ??
            null
        );
    }, [preferredDurationMinutes, selectedMenuId, therapistDetail]);
    const instantDurationOptions = useMemo(() => {
        if (!selectedMenu) {
            return [];
        }

        return buildDurationValues(
            Math.ceil(getMenuMinimumDurationMinutes(selectedMenu) / 15) * 15,
            240,
            getDurationStepMinutes(selectedMenu),
        );
    }, [selectedMenu]);
    const selectedDurationMinutes = instantDurationOptions.includes(preferredDurationMinutes)
        ? preferredDurationMinutes
        : (instantDurationOptions[0] ?? 60);
    const queryString = searchParams.toString();
    const detailReturnPath = publicId ? `/therapists/${publicId}${queryString ? `?${queryString}` : ''}` : '/';
    const myPagePath = getMyPageEntryPath(account, activeRole);
    const listLink = useDiscoveryReturn(`/therapists${queryString ? `?${queryString}` : ''}`);
    const intendedAvailabilityPath = useMemo(() => {
        if (!therapistDetail) {
            return null;
        }

        const nextParams = new URLSearchParams(searchParams);
        nextParams.set('start_type', 'scheduled');
        nextParams.set('date', resolveAvailabilityDate(scheduledStartAt));
        if (selectedMenu) nextParams.set('therapist_menu_id', selectedMenu.public_id);
        nextParams.set('menu_duration_minutes', String(selectedDurationMinutes));
        for (const key of ['week_start', 'requested_start_at', 'availability_slot_id']) nextParams.delete(key);

        const nextQueryString = nextParams.toString();

        return `/user/therapists/${therapistDetail.public_id}/availability${nextQueryString ? `?${nextQueryString}` : ''}`;
    }, [scheduledStartAt, searchParams, therapistDetail, selectedMenu, selectedDurationMinutes]);
    const intendedInstantQuotePath = useMemo(() => {
        if (!therapistDetail || !selectedMenu || !selectedAddressId) {
            return null;
        }

        const nextParams = new URLSearchParams();
        nextParams.set('therapist_id', therapistDetail.public_id);
        nextParams.set('therapist_menu_id', selectedMenu.public_id);
        nextParams.set('service_address_id', selectedAddressId);
        nextParams.set('menu_duration_minutes', String(selectedDurationMinutes));
        nextParams.set('start_type', 'now');

        return `/user/booking-request/quote?${nextParams.toString()}`;
    }, [selectedAddressId, selectedDurationMinutes, selectedMenu, therapistDetail]);
    const intendedTravelRequestPath = useMemo(() => {
        if (!therapistDetail) {
            return null;
        }

        const nextParams = new URLSearchParams(searchParams);

        if (selectedAddress?.prefecture) {
            nextParams.set('prefecture', selectedAddress.prefecture);
        }

        const nextQueryString = nextParams.toString();

        return `/user/therapists/${therapistDetail.public_id}/travel-request${nextQueryString ? `?${nextQueryString}` : ''}`;
    }, [searchParams, selectedAddress?.prefecture, therapistDetail]);
    const canUseUserFlows = isAuthenticated && activeRole === 'user' && hasRole('user');
    const needsUserMode = isAuthenticated && !canUseUserFlows;
    const switchToUser = (path = detailReturnPath) => {
        if (hasRole('user')) {
            selectRole('user');
            navigate(path, { replace: true });
        } else {
            navigate(`/role-select?add_role=user&return_to=${encodeURIComponent(path)}`);
        }
    };
    const requestUserMode = (purpose: string, path = detailReturnPath) => setUserModeRequest({ path, purpose });
    const { ready: isUserVerificationReady, action: verificationAction } = verificationState(account?.latest_identity_verification);
    const pendingScheduledRequest = canUseUserFlows ? (therapistDetail?.pending_scheduled_request ?? null) : null;
    const pendingScheduledRequestPath = pendingScheduledRequest
        ? `/user/bookings/${pendingScheduledRequest.public_id}`
        : '/user/bookings';
    const privatePhotoLoginPath = '/login?return_to=' + encodeURIComponent(detailReturnPath);
    const activeUserBookingCampaign = useMemo(
        () =>
            serviceMeta?.campaigns.find(
                (campaign) => campaign.target_role === 'user' && campaign.placements.includes('therapist_detail'),
            ) ?? null,
        [serviceMeta],
    );
    const shareUrl = therapistDetail ? buildShareableTherapistUrl(therapistDetail.public_id) : null;

    usePageTitle(therapistDetail ? `${therapistDetail.public_name}の詳細` : 'タチキャスト詳細');
    useToastOnMessage(error, 'error');

    useEffect(() => {
        let isMounted = true;

        async function bootstrap() {
            try {
                const [metaPayload, addressPayload] = await Promise.all([
                    apiRequest<ApiEnvelope<ServiceMeta>>('/service-meta'),
                    canUseUserFlows && token
                        ? apiRequest<ApiEnvelope<ServiceAddress[]>>('/me/service-addresses', { token })
                        : Promise.resolve(null),
                ]);

                if (!isMounted) {
                    return;
                }

                setServiceMeta(unwrapData(metaPayload));
                const nextAddresses = addressPayload ? unwrapData(addressPayload) : [];
                setServiceAddresses(nextAddresses);

                if (canUseUserFlows && token && !nextAddresses.some((a) => a.public_id === selectedAddressId)) {
                    const fallbackAddress = getDefaultServiceAddress(nextAddresses);

                    if (fallbackAddress) {
                        setSearchParams(
                            (previous) => {
                                const next = new URLSearchParams(previous);
                                next.set('service_address_id', fallbackAddress.public_id);
                                next.set('start_type', selectedStartType);
                                next.set('sort', selectedSort);

                                return next;
                            },
                            { replace: true, state },
                        );
                    }
                }
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : '待ち合わせ場所の取得に失敗しました。';

                setError(message);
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
    }, [canUseUserFlows, publicId, selectedAddressId, selectedSort, selectedStartType, setSearchParams, state, token]);

    useEffect(() => {
        let isMounted = true;

        async function loadDetail() {
            if (!publicId) {
                setTherapistDetail(null);
                setReviews([]);
                setError('プロフィールが見つかりませんでした。');
                return;
            }

            setIsLoadingDetail(true);
            setError(null);

            try {
                const detailParams = new URLSearchParams();

                if (canUseUserFlows && selectedAddressId) {
                    detailParams.set('service_address_id', selectedAddressId);
                }

                const detailPath = detailParams.toString()
                    ? `/therapists/${publicId}?${detailParams.toString()}`
                    : `/therapists/${publicId}`;

                const [detailPayload, reviewPayload] = await Promise.all([
                    apiRequest<ApiEnvelope<TherapistDetail>>(detailPath, { token }),
                    apiRequest<ApiEnvelope<ReviewSummary[]>>(`/therapists/${publicId}/reviews`, { token }),
                ]);

                if (!isMounted) {
                    return;
                }

                const detail = unwrapData(detailPayload);
                setTherapistDetail(
                    canUseUserFlows
                        ? detail
                        : {
                              ...detail,
                              is_favorited: false,
                              pending_scheduled_request: null,
                              existing_direct_message_id: null,
                          },
                );
                setReviews(unwrapData(reviewPayload));
            } catch (requestError) {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : 'プロフィールの取得に失敗しました。';

                setError(message);
                setTherapistDetail(null);
                setReviews([]);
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
    }, [canUseUserFlows, publicId, selectedAddressId, token]);

    useEffect(() => {
        setBookingOpen(false);
        setEditor(null);
        setActivePhotoIndex(0);
        setIsPhotoModalOpen(false);
        setIsReviewModalOpen(false);
    }, [therapistDetail?.public_id]);

    useEffect(() => {
        if (!therapistDetail) {
            return;
        }

        setActivePhotoIndex((current) => Math.min(current, Math.max(therapistDetail.photos.length - 1, 0)));
    }, [therapistDetail]);

    useEffect(() => {
        if (!isPhotoModalOpen) {
            return;
        }

        const previousOverflow = document.body.style.overflow;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key === 'Escape') {
                setIsPhotoModalOpen(false);
            }
        };

        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);

        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', handleKeyDown);
        };
    }, [isPhotoModalOpen]);

    useEffect(() => {
        setPhotoDragOffsetX(0);
        setIsPhotoDragging(false);
        setPhotoSnapDirection(0);
        setIsPhotoTrackAnimating(false);
        photoDragRef.current = null;
    }, [activePhotoIndex, isPhotoModalOpen, therapistDetail?.public_id]);

    const applyPrivatePhotoCooldown = useCallback((nextAvailableAt: string | null) => {
        if (!nextAvailableAt) {
            return;
        }

        setTherapistDetail((current) => {
            if (!current?.private_photo_summary) {
                return current;
            }

            return {
                ...current,
                private_photo_summary: {
                    ...current.private_photo_summary,
                    can_view: false,
                    next_available_at: nextAvailableAt,
                },
            };
        });
    }, []);

    const revokePrivatePhotoUrls = useCallback((photos: PrivateViewerPhoto[]) => {
        photos.forEach((photo) => {
            URL.revokeObjectURL(photo.url);
        });
    }, []);

    const closePrivatePhotoViewer = useCallback(
        async (closeReason: 'auto_hidden' | 'fetch_failed' | 'manual' | 'navigated' | 'tab_hidden' = 'manual') => {
            const currentPhotos = privatePhotoSessionPhotos;
            const sessionToken = privatePhotoSessionToken;

            setIsPrivatePhotoViewerOpen(false);
            setIsPrivatePhotoConfirmOpen(false);
            setPrivatePhotoSessionToken(null);
            setPrivatePhotoSessionPhotos([]);
            setPrivatePhotoActiveIndex(0);
            setPrivatePhotoCloseAt(null);
            revokePrivatePhotoUrls(currentPhotos);

            if (!token || !sessionToken) {
                return;
            }

            try {
                const payload = await apiRequest<
                    ApiEnvelope<{ closed_at: string | null; next_available_at: string | null }>
                >(`/private-photo-sessions/${sessionToken}/close`, {
                    method: 'POST',
                    token,
                    body: {
                        close_reason: closeReason,
                    },
                });

                applyPrivatePhotoCooldown(unwrapData(payload).next_available_at);
            } catch {
                // The session may already be closed or expired; the local UI is already reset.
            }
        },
        [applyPrivatePhotoCooldown, privatePhotoSessionPhotos, privatePhotoSessionToken, revokePrivatePhotoUrls, token],
    );

    useEffect(() => {
        return () => {
            revokePrivatePhotoUrls(privatePhotoSessionPhotos);
        };
    }, [privatePhotoSessionPhotos, revokePrivatePhotoUrls]);

    useEffect(() => {
        if (!isPrivatePhotoViewerOpen && !isPrivatePhotoConfirmOpen) {
            return;
        }

        const previousOverflow = document.body.style.overflow;
        const handleKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape') {
                return;
            }

            if (isPrivatePhotoViewerOpen) {
                void closePrivatePhotoViewer('manual');
                return;
            }

            setIsPrivatePhotoConfirmOpen(false);
        };
        const handleVisibilityChange = () => {
            if (document.visibilityState !== 'visible' && isPrivatePhotoViewerOpen) {
                void closePrivatePhotoViewer('tab_hidden');
            }
        };
        const handlePageHide = () => {
            if (isPrivatePhotoViewerOpen) {
                void closePrivatePhotoViewer('navigated');
            }
        };

        document.body.style.overflow = 'hidden';
        window.addEventListener('keydown', handleKeyDown);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('pagehide', handlePageHide);

        return () => {
            document.body.style.overflow = previousOverflow;
            window.removeEventListener('keydown', handleKeyDown);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('pagehide', handlePageHide);
        };
    }, [closePrivatePhotoViewer, isPrivatePhotoConfirmOpen, isPrivatePhotoViewerOpen]);

    useEffect(() => {
        if (!isPrivatePhotoViewerOpen || privatePhotoCloseAt === null) {
            return;
        }

        const remainingMs = privatePhotoCloseAt - Date.now();

        if (remainingMs <= 0) {
            void closePrivatePhotoViewer('auto_hidden');
            return;
        }

        const timer = window.setTimeout(() => {
            void closePrivatePhotoViewer('auto_hidden');
        }, remainingMs);

        return () => {
            window.clearTimeout(timer);
        };
    }, [closePrivatePhotoViewer, isPrivatePhotoViewerOpen, privatePhotoCloseAt]);

    useEffect(() => {
        const nextPublicId = therapistDetail?.public_id ?? null;
        const previousPublicId = previousTherapistPublicIdRef.current;

        previousTherapistPublicIdRef.current = nextPublicId;

        if (previousPublicId === null || previousPublicId === nextPublicId) {
            return;
        }

        setIsPrivatePhotoConfirmOpen(false);

        if (isPrivatePhotoViewerOpen) {
            void closePrivatePhotoViewer('navigated');
        }
    }, [closePrivatePhotoViewer, isPrivatePhotoViewerOpen, therapistDetail?.public_id]);

    if (isBootstrapping) {
        return <LoadingScreen title="プロフィール準備中" message="待ち合わせ場所と公開情報を確認しています。" />;
    }

    if (isLoadingDetail && !therapistDetail) {
        return <LoadingScreen title="プロフィール読込中" message="タチキャストの詳細とレビューを取得しています。" />;
    }

    const profileSummary = therapistDetail
        ? [
              therapistDetail.age != null && therapistDetail.age + '歳',
              therapistDetail.height_cm != null && therapistDetail.height_cm + 'cm',
              therapistDetail.weight_kg != null && therapistDetail.weight_kg + 'kg',
              therapistDetail.p_size_cm != null && 'P' + therapistDetail.p_size_cm,
          ]
              .filter(Boolean)
              .join('  ·  ')
        : '';
    const isSelfPreview = therapistDetail?.is_self_view ?? false;
    const privatePhotoSummary = therapistDetail?.private_photo_summary ?? null;
    const photoCount = therapistDetail?.photos.length ?? 0;
    const wrappedActivePhotoIndex = wrapPhotoIndex(activePhotoIndex, photoCount);
    const mainPhoto = therapistDetail?.photos[wrappedActivePhotoIndex] ?? null;
    const loopedPhotos = therapistDetail
        ? [
              therapistDetail.photos[wrapPhotoIndex(wrappedActivePhotoIndex - 1, photoCount)],
              therapistDetail.photos[wrappedActivePhotoIndex],
              therapistDetail.photos[wrapPhotoIndex(wrappedActivePhotoIndex + 1, photoCount)],
          ].filter((photo): photo is NonNullable<typeof photo> => Boolean(photo))
        : [];
    const photoTrackBasePercent = photoSnapDirection === 1 ? -200 : photoSnapDirection === -1 ? 0 : -100;
    const pendingScheduledRequestLabel = formatPendingScheduledRequestLabel(
        pendingScheduledRequest?.scheduled_start_at ?? pendingScheduledRequest?.requested_start_at ?? null,
    );
    const privatePhotoCount = privatePhotoSessionPhotos.length;
    const wrappedPrivatePhotoIndex = wrapPhotoIndex(privatePhotoActiveIndex, privatePhotoCount);
    const activePrivatePhoto = privatePhotoSessionPhotos[wrappedPrivatePhotoIndex] ?? null;
    const animatePhotoSlide = (direction: 1 | -1) => {
        if (!therapistDetail || therapistDetail.photos.length <= 1 || isPhotoTrackAnimating) {
            return;
        }

        photoAnimationHandledRef.current = false;
        setPhotoDragOffsetX(0);
        setIsPhotoDragging(false);
        setPhotoSnapDirection(direction);
        setIsPhotoTrackAnimating(true);
    };

    const handlePhotoPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!therapistDetail || therapistDetail.photos.length <= 1 || isPhotoTrackAnimating) {
            return;
        }

        if (event.pointerType === 'mouse' && event.button !== 0) {
            return;
        }

        const rect = event.currentTarget.getBoundingClientRect();

        photoDragRef.current = {
            element: event.currentTarget,
            pointerId: event.pointerId,
            startX: event.clientX,
            currentX: event.clientX,
            viewportWidth: rect.width,
            moved: false,
        };
        suppressMainPhotoClickRef.current = false;
        setPhotoDragOffsetX(0);
        setIsPhotoDragging(true);
        event.currentTarget.setPointerCapture(event.pointerId);
    };

    const handlePhotoPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        const dragState = photoDragRef.current;

        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        const deltaX = event.clientX - dragState.startX;
        dragState.currentX = event.clientX;

        if (Math.abs(deltaX) > 6) {
            dragState.moved = true;
        }

        setPhotoDragOffsetX(deltaX);
    };

    const handlePhotoPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
        const dragState = photoDragRef.current;

        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        const deltaX = dragState.currentX - dragState.startX;
        const threshold = Math.min(120, Math.max(42, dragState.viewportWidth * 0.18));

        if (Math.abs(deltaX) >= threshold) {
            animatePhotoSlide(deltaX < 0 ? 1 : -1);
        } else {
            photoAnimationHandledRef.current = false;
            setPhotoDragOffsetX(0);
            setIsPhotoTrackAnimating(deltaX !== 0);
        }

        if (dragState.element.hasPointerCapture?.(dragState.pointerId)) {
            try {
                dragState.element.releasePointerCapture(dragState.pointerId);
            } catch {
                // Pointer capture may already be released by the browser.
            }
        }

        suppressMainPhotoClickRef.current = dragState.moved;
        photoDragRef.current = null;
        setIsPhotoDragging(false);
    };

    const handlePhotoPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
        const dragState = photoDragRef.current;

        if (!dragState || event.pointerId !== dragState.pointerId) {
            return;
        }

        if (dragState.element.hasPointerCapture?.(dragState.pointerId)) {
            try {
                dragState.element.releasePointerCapture(dragState.pointerId);
            } catch {
                // Pointer capture may already be released by the browser.
            }
        }

        photoDragRef.current = null;
        setPhotoDragOffsetX(0);
        setIsPhotoDragging(false);
    };

    const handlePhotoTrackTransitionEnd = () => {
        if (!isPhotoTrackAnimating || photoAnimationHandledRef.current) {
            return;
        }

        photoAnimationHandledRef.current = true;

        if (photoSnapDirection !== 0 && therapistDetail) {
            setActivePhotoIndex((current) =>
                wrapPhotoIndex(current + photoSnapDirection, therapistDetail.photos.length),
            );
        }

        setPhotoSnapDirection(0);
        setPhotoDragOffsetX(0);
        setIsPhotoTrackAnimating(false);
    };

    const handleMainPhotoActivate = () => {
        if (suppressMainPhotoClickRef.current) {
            suppressMainPhotoClickRef.current = false;
            return;
        }

        setIsPhotoModalOpen(true);
    };

    const handleMainPhotoKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') {
            return;
        }

        event.preventDefault();
        handleMainPhotoActivate();
    };

    const handleShareButtonClick = async () => {
        if (!shareUrl) {
            showError('共有URLを作成できませんでした。');
            return;
        }

        try {
            await copyTextToClipboard(shareUrl);
            showSuccess('コピーしました。');
        } catch {
            showError('URLのコピーに失敗しました。');
        }
    };

    const handleFavoriteButtonClick = async () => {
        if (!therapistDetail || isTogglingFavorite) {
            return;
        }

        if (!isAuthenticated || !token) {
            navigate(privatePhotoLoginPath);
            return;
        }

        if (!canUseUserFlows) {
            requestUserMode('お気に入り');
            return;
        }

        setIsTogglingFavorite(true);
        setFavoriteNotice('');

        try {
            const payload = await apiRequest<ApiEnvelope<{ is_favorited: boolean; favorite_count: number }>>(
                `/therapists/${therapistDetail.public_id}/favorite`,
                {
                    method: therapistDetail.is_favorited ? 'DELETE' : 'POST',
                    token,
                },
            );
            const next = unwrapData(payload);

            setTherapistDetail((current) =>
                current?.public_id === therapistDetail.public_id
                    ? {
                          ...current,
                          is_favorited: next.is_favorited,
                          favorite_count: next.favorite_count,
                      }
                    : current,
            );
            setFavoriteNotice(next.is_favorited ? 'お気に入りに追加しました' : 'お気に入りから外しました');
        } catch (requestError) {
            showError(requestError instanceof ApiError ? requestError.message : 'お気に入りの更新に失敗しました。');
        } finally {
            setIsTogglingFavorite(false);
        }
    };

    const handlePrivatePhotoOpen = async () => {
        if (!token || !therapistDetail?.private_photo_summary?.can_view) {
            return;
        }

        let sessionToken: string | null = null;
        let nextAvailableAt: string | null = null;
        const loadedPhotos: PrivateViewerPhoto[] = [];

        setIsPrivatePhotoLoading(true);

        try {
            const payload = await apiRequest<ApiEnvelope<PrivatePhotoSession>>(
                `/therapists/${therapistDetail.public_id}/private-photo-sessions`,
                {
                    method: 'POST',
                    token,
                },
            );
            const session = unwrapData(payload);
            sessionToken = session.session_token;

            const fetchedPhotos = await Promise.all(
                session.photos.map(async (photo) => {
                    const result = await fetchPrivatePhotoBlob(session.session_token, photo.id, token);
                    nextAvailableAt ??= result.lockedUntil;

                    return {
                        id: photo.id,
                        sort_order: photo.sort_order,
                        url: result.url,
                    };
                }),
            );

            loadedPhotos.push(...fetchedPhotos);
            setPrivatePhotoSessionToken(session.session_token);
            setPrivatePhotoSessionPhotos(fetchedPhotos);
            setPrivatePhotoActiveIndex(0);
            setPrivatePhotoCloseAt(null);
            setIsPrivatePhotoConfirmOpen(false);
            setIsPrivatePhotoViewerOpen(true);
            applyPrivatePhotoCooldown(nextAvailableAt);
        } catch (requestError) {
            revokePrivatePhotoUrls(loadedPhotos);

            if (sessionToken) {
                try {
                    await apiRequest<null>(`/private-photo-sessions/${sessionToken}/close`, {
                        method: 'POST',
                        token,
                        body: {
                            close_reason: 'fetch_failed',
                        },
                    });
                } catch {
                    // Best-effort cleanup only.
                }
            }

            const message =
                requestError instanceof ApiError ? requestError.message : '非公開写真の表示に失敗しました。';

            showError(message);
        } finally {
            setIsPrivatePhotoLoading(false);
        }
    };

    const handlePrivatePhotoImageLoad = () => {
        if (privatePhotoCloseAt !== null) {
            return;
        }

        setPrivatePhotoCloseAt(Date.now() + 5000);
    };

    const container = 'mx-auto w-full max-w-[1040px] px-3 sm:px-6';
    const panel = 'rounded-[20px] border border-[#e8e4db] bg-white p-4 sm:p-5';
    const linkClass = 'inline-flex min-h-11 items-center gap-1 text-sm font-bold text-[#21664e]';
    const registerPath = '/register?return_to=' + encodeURIComponent(detailReturnPath);
    const header = (
        <header className="shrink-0 border-b border-[#eae5dc] bg-white">
            <div className={container + ' grid min-h-14 grid-cols-[1fr_auto_1fr] items-center text-[13px] font-bold'}>
                <Link {...listLink} className="inline-flex min-h-11 items-center gap-1 justify-self-start">
                    <BookingIcon name="back" />
                    {listLink.to === '/' ? 'ホームへ' : '一覧へ'}
                </Link>
                <BrandMark compact domain={serviceMeta?.domain} />
                <Link
                    className="inline-flex min-h-11 items-center justify-self-end"
                    to={isAuthenticated ? myPagePath : privatePhotoLoginPath}
                >
                    {isAuthenticated ? 'マイページ' : 'ログイン'}
                </Link>
            </div>
        </header>
    );
    if (!therapistDetail || therapistDetail.public_id !== publicId) {
        return (
            <div className="min-h-screen bg-[#f7f5f0] text-[#17202b]">
                {header}
                <div className="mx-auto max-w-lg p-6 text-center">
                    <p className="my-5" role="alert">
                        {error || 'プロフィールを確認しています。'}
                    </p>
                    <Link {...listLink} className={secondaryButton}>
                        {listLink.to === '/' ? 'ホームへ戻る' : '一覧へ戻る'}
                    </Link>
                </div>
            </div>
        );
    }
    const profile = therapistDetail;
    const canNow = profile.is_online && !!selectedMenu;
    const canSchedule = profile.has_published_availability_slots && !!selectedMenu;
    const canBook = canNow || canSchedule;
    const scheduled = canSchedule && (selectedStartType === 'scheduled' || !canNow);
    const showDM = !isSelfPreview && (profile.consultation_enabled || profile.existing_direct_message_id);
    const dmPath = profile.existing_direct_message_id
        ? '/user/direct-messages/' + profile.existing_direct_message_id
        : '/user/direct-messages/new?therapist_id=' + encodeURIComponent(profile.public_id);
    const travelPath = intendedTravelRequestPath ?? detailReturnPath;
    const authPath = (path: string) => (isAuthenticated ? path : '/login?return_to=' + encodeURIComponent(path));
    const change = (updates: Record<string, string>) =>
        setSearchParams(
            (previous) => {
                const params = new URLSearchParams(previous);
                for (const [key, value] of Object.entries(updates)) params.set(key, value);
                return params;
            },
            { replace: true, state },
        );
    const selectMenu = (menu: TherapistMenu) =>
        change({
            therapist_menu_id: menu.public_id,
            menu_duration_minutes: String(Math.max(preferredDurationMinutes, getMenuMinimumDurationMinutes(menu))),
        });
    const travelEstimate = formatTravelTimeEstimate(profile.travel_mode, profile.walking_time_range);
    const outside = profile.walking_time_range === 'outside_area';
    const primaryStyle = primaryButton + ' flex-1 text-center';
    const travelAction = (style: string) => (
        <Link
            className={style}
            to={authPath(travelPath)}
            onClick={
                needsUserMode
                    ? (e) => {
                          e.preventDefault();
                          requestUserMode('出張リクエスト', travelPath);
                      }
                    : undefined
            }
        >
            出張リクエストへ
        </Link>
    );
    const chooseAddress = () => {
        setBookingOpen(false);
        setEditor('notice');
    };
    const mainAction = () => {
        if (isSelfPreview)
            return (
                <Link to="/therapist/profile" className={primaryStyle}>
                    プロフィールを編集
                </Link>
            );
        if (pendingScheduledRequest)
            return (
                <Link to={pendingScheduledRequestPath} className={primaryStyle}>
                    {getPendingScheduledRequestActionLabel(pendingScheduledRequest)}
                </Link>
            );
        if (!canBook) return travelAction(primaryStyle);
        if (!isAuthenticated)
            return (
                <Link to={privatePhotoLoginPath} className={primaryStyle}>
                    ログインして予約へ
                </Link>
            );
        if (needsUserMode)
            return (
                <button className={primaryStyle} onClick={() => requestUserMode('予約')}>
                    予約へ進む
                </button>
            );
        if (!isUserVerificationReady)
            return (
                <Link to={userVerificationPath(publicId)} className={primaryStyle}>
                    {verificationAction}
                </Link>
            );
        if (!selectedAddress)
            return (
                <button className={primaryStyle} onClick={chooseAddress}>
                    待ち合わせ場所を追加
                </button>
            );
        if (scheduled && intendedAvailabilityPath)
            return (
                <Link to={intendedAvailabilityPath} className={primaryStyle}>
                    空き時間を見る
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            );
        return (
            <button className={primaryStyle} onClick={() => setBookingOpen(true)}>
                {outside ? '待ち合わせ場所を変更' : '今すぐの予約へ'}
                <BookingIcon name="arrow" className="size-4" />
            </button>
        );
    };
    const shortNotice = isSelfPreview
        ? '公開プロフィールをプレビュー中です'
        : pendingScheduledRequest
          ? (pendingScheduledRequestLabel ?? '現在') + ' の予約リクエスト'
          : !canBook
            ? '現在、予約の受付はありません'
            : canUseUserFlows && !isUserVerificationReady
              ? '予約には本人確認・年齢確認が必要です'
              : !isAuthenticated
                ? ''
                : canUseUserFlows && !selectedAddress
                  ? '予約には待ち合わせ場所の登録が必要です'
                  : '';
    const modalActive = isReviewModalOpen || isPhotoModalOpen || isPrivatePhotoConfirmOpen || isPrivatePhotoViewerOpen;
    const iconStyle =
        'grid size-11 place-items-center rounded-full bg-white/95 text-slate-800 shadow-sm hover:bg-white focus-visible:ring-2 focus-visible:ring-emerald-600';
    const aside = (
        <div className="contents lg:block lg:space-y-3">
            <section className={panel + ' order-1'}>
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                    <h1 className="text-2xl leading-8 font-bold tracking-tight">{profile.public_name}</h1>
                    {profileSummary && <p className="text-[13px] font-medium text-slate-600">{profileSummary}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-x-3 text-[13px] text-slate-600">
                    <button
                        onClick={() => setIsReviewModalOpen(true)}
                        className="inline-flex min-h-11 items-center gap-1"
                        aria-label={`レビュー${profile.review_count}件を表示`}
                    >
                        <span className="text-[#b37617]">★</span>
                        {profile.review_count ? (
                            <>
                                <strong className="text-[#17202b]">{profile.rating_average.toFixed(1)}</strong>
                                <span className="underline underline-offset-2">{profile.review_count}件</span>
                            </>
                        ) : (
                            'レビューなし'
                        )}
                    </button>
                    <span className="flex items-center gap-1" aria-label={`お気に入り${profile.favorite_count}件`}>
                        <FavoriteIcon saved={profile.is_favorited} />
                        {formatFavoriteCount(profile.favorite_count)}
                    </span>
                    <span>キャンセル {profile.therapist_cancellation_count}回</span>
                </div>
                {!isSelfPreview && !pendingScheduledRequest && (
                    <div className="border-t border-slate-100 pt-3">
                        <div role="group" aria-label="予約方法" className="grid grid-cols-2 gap-2">
                            {(['now', 'scheduled'] as const).map((type) => {
                                const now = type === 'now',
                                    enabled = now ? canNow : canSchedule;
                                const active = enabled && scheduled === !now;
                                const status = now
                                    ? enabled
                                        ? '受付中'
                                        : '受付停止中'
                                    : enabled
                                      ? '空き枠公開中'
                                      : '公開枠なし';
                                return (
                                    <button
                                        type="button"
                                        key={type}
                                        aria-pressed={active}
                                        disabled={!enabled}
                                        onClick={() => change({ start_type: type })}
                                        className={`relative flex min-h-16 flex-col items-center justify-center gap-1 rounded-xl border text-sm font-bold ${active ? 'border-[#21664e] bg-[#eef8f2] text-[#17563f] ring-1 ring-[#21664e]' : 'border-slate-200 text-slate-800 hover:bg-slate-50 disabled:bg-slate-50 disabled:text-slate-500'}`}
                                    >
                                        {active && (
                                            <span className="absolute top-2 right-2 grid size-4 place-items-center rounded-full bg-[#21664e] text-white">
                                                <BookingIcon name="check" className="size-3" />
                                            </span>
                                        )}
                                        {DISCOVERY_BOOKING_TYPE_OPTIONS[type]}
                                        <span className="text-[11px] font-medium">{status}</span>
                                    </button>
                                );
                            })}
                        </div>
                        {canBook ? (
                            <p className="mt-3 flex items-center gap-1.5 text-xs leading-5 text-slate-600">
                                <BookingIcon
                                    name={scheduled ? 'calendar' : 'clock'}
                                    className="size-4 text-[#21664e]"
                                />
                                {scheduled
                                    ? '次の画面で日付と開始時刻を選べます。'
                                    : canUseUserFlows && selectedAddress
                                      ? isLoadingDetail
                                          ? '移動時間を確認中…'
                                          : outside
                                            ? 'この場所は対応エリア外です。'
                                            : getServiceAddressLabel(selectedAddress) + 'まで' + travelEstimate
                                      : '待ち合わせ場所を指定すると移動時間がわかります。'}
                            </p>
                        ) : (
                            <p className="mt-3 text-sm leading-6 text-slate-600">
                                出張リクエストで希望のエリアや日時を伝えられます。
                            </p>
                        )}
                    </div>
                )}
                {pendingScheduledRequest && (
                    <p className="rounded-xl bg-amber-50 p-3 text-sm leading-6">
                        {getPendingScheduledRequestNotice(pendingScheduledRequest)}
                    </p>
                )}
            </section>

            {canUseUserFlows && activeUserBookingCampaign && !isSelfPreview && (
                <div className="order-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm">
                    <p className="text-xs font-bold text-amber-900">期間限定キャンペーン適用中</p>
                    <p className="my-1 font-bold">{activeUserBookingCampaign.offer_text}</p>
                    <p className="text-xs leading-5">
                        {activeUserBookingCampaign.benefit_summary}。割引の内訳は見積もりでご確認ください。
                    </p>
                </div>
            )}
            <div className={panel + ' order-3'}>
                <ProfileMenus
                    menus={profile.menus}
                    selected={selectedMenu}
                    onSelect={isSelfPreview || pendingScheduledRequest || !canBook ? undefined : selectMenu}
                />
            </div>
            {!isSelfPreview && canBook && !pendingScheduledRequest && (
                <div className={panel + ' order-5 py-3'}>
                    <p className="text-sm font-bold">希望の時間が見つからないときは</p>
                    <p className="mt-1 text-xs leading-5 text-slate-600">
                        出張してほしいエリアや希望日時を伝えられます。
                    </p>
                    {travelAction(linkClass)}
                </div>
            )}
        </div>
    );

    const gallery = (
        <div className="relative isolate overflow-hidden rounded-[20px] bg-[#ede5d9]">
            {mainPhoto ? (
                <div
                    role="button"
                    tabIndex={0}
                    onClick={handleMainPhotoActivate}
                    onKeyDown={handleMainPhotoKeyDown}
                    onPointerDown={handlePhotoPointerDown}
                    onPointerMove={handlePhotoPointerMove}
                    onPointerUp={handlePhotoPointerUp}
                    onPointerCancel={handlePhotoPointerCancel}
                    className="group relative block touch-pan-y overflow-hidden bg-[#ede2cf] text-left focus-visible:ring-2 focus-visible:ring-inset"
                    aria-label="写真を拡大表示"
                >
                    <div className="aspect-[1.16] sm:aspect-[1.45] lg:aspect-square">
                        <div
                            className={[
                                'flex h-full',
                                isPhotoTrackAnimating && !isPhotoDragging
                                    ? 'transition-transform duration-300 ease-out'
                                    : '',
                            ].join(' ')}
                            onTransitionEnd={handlePhotoTrackTransitionEnd}
                            style={{
                                transform: `translateX(calc(${photoTrackBasePercent}% + ${photoDragOffsetX}px))`,
                            }}
                        >
                            {loopedPhotos.map((photo, index) => (
                                <div key={`${photo.sort_order}-${index}`} className="min-w-full overflow-hidden">
                                    <img
                                        src={photo.url}
                                        alt={`${therapistDetail.public_name}の写真 ${wrapPhotoIndex(wrappedActivePhotoIndex + index - 1, photoCount) + 1}`}
                                        className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
                                        draggable={false}
                                    />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            ) : (
                <div className="grid min-h-44 place-items-center bg-linear-to-br from-[#f7ead3] via-[#eddcc0] to-[#d6bb8f] lg:aspect-[1.45]">
                    <span className="grid size-20 place-items-center rounded-full bg-white/60 text-3xl font-bold text-[#826339]">
                        {Array.from(profile.public_name)[0]}
                    </span>
                </div>
            )}
            <span
                className={`pointer-events-none absolute top-4 left-3 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold text-white ${profile.is_online ? 'bg-[#11593f]/95' : 'bg-[#17202b]/80'}`}
            >
                <span className={`size-1.5 rounded-full ${profile.is_online ? 'bg-[#7df3b3]' : 'bg-slate-300'}`} />
                {profile.is_online ? 'オンライン' : 'オフライン'}
            </span>
            <div className="absolute top-2.5 right-2.5 flex gap-2">
                <button
                    type="button"
                    className={iconStyle}
                    aria-label="この詳細ページのURLをコピーして共有"
                    onClick={handleShareButtonClick}
                >
                    <svg
                        viewBox="0 0 24 24"
                        className="h-5 w-5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                    >
                        <circle cx="18" cy="5" r="3" />
                        <circle cx="6" cy="12" r="3" />
                        <circle cx="18" cy="19" r="3" />
                        <path d="M8.7 10.7 15.3 6.3" />
                        <path d="m8.7 13.3 6.6 4.4" />
                    </svg>
                </button>
                {!isSelfPreview && (
                    <button
                        type="button"
                        className={iconStyle}
                        onClick={handleFavoriteButtonClick}
                        disabled={isTogglingFavorite}
                        aria-pressed={profile.is_favorited}
                        aria-label={profile.is_favorited ? 'お気に入りから外す' : 'お気に入りに追加'}
                    >
                        <FavoriteIcon className="size-5" saved={profile.is_favorited} />
                    </button>
                )}
            </div>
            <span role="status" className="pointer-events-none absolute top-16 right-2.5 rounded-full bg-[#17202b]/90 px-3 py-2 text-xs font-semibold text-white empty:hidden">
                {favoriteNotice}
            </span>
            {photoCount > 1 && (
                <>
                    {([-1, 1] as const).map((dir) => (
                        <button
                            type="button"
                            key={dir}
                            className={`absolute top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/35 text-white hover:bg-black/60 ${dir === -1 ? 'left-2' : 'right-2'}`}
                            aria-label={dir === -1 ? '前の写真へ' : '次の写真へ'}
                            onClick={() => animatePhotoSlide(dir)}
                        >
                            <BookingIcon name="arrow" className={dir === -1 ? 'size-5 rotate-180' : 'size-5'} />
                        </button>
                    ))}
                    <span
                        className="pointer-events-none absolute right-3 bottom-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white tabular-nums"
                        aria-live="polite"
                    >
                        {wrappedActivePhotoIndex + 1} / {photoCount}
                    </span>
                    <div className="pointer-events-none absolute bottom-3 left-1/2 flex -translate-x-1/2 justify-center gap-1.5 rounded-full bg-black/35 px-2 py-1.5">
                        {profile.photos.map((p, i) => (
                            <span
                                key={p.sort_order + '-' + i}
                                className={
                                    'h-1.5 rounded-full shadow-sm ' +
                                    (i === wrappedActivePhotoIndex ? 'w-4 bg-white' : 'w-1.5 bg-white/60')
                                }
                            />
                        ))}
                    </div>
                </>
            )}
        </div>
    );

    const about = (
        <div className="space-y-3">
            {privatePhotoSummary && privatePhotoSummary.count > 0 && (
                <article className={panel}>
                    <div className="flex items-center gap-2">
                        <BookingIcon name="shield" className="size-5 text-[#906626]" />
                        <h2 className="font-bold">非公開写真　{privatePhotoSummary.count}枚</h2>
                    </div>
                    <p className="mt-2 text-xs leading-5 text-slate-600">
                        本人確認済みの方のみ閲覧できます。保存・共有・スクリーンショットは禁止です。透かしが入り、閲覧履歴が記録されます。
                    </p>
                    <div className="mt-4 space-y-3">
                        {privatePhotoSummary.can_view ? (
                            <button
                                type="button"
                                onClick={() => setIsPrivatePhotoConfirmOpen(true)}
                                disabled={isPrivatePhotoLoading}
                                className={secondaryButton + ' w-full'}
                            >
                                {isPrivatePhotoLoading ? '準備中...' : '閲覧条件を確認'}
                            </button>
                        ) : privatePhotoSummary.requires_login ? (
                            <Link to={privatePhotoLoginPath} className={secondaryButton + ' w-full'}>
                                ログインして表示条件を確認
                            </Link>
                        ) : privatePhotoSummary.requires_identity_verification ? (
                            <Link to={canUseUserFlows ? userVerificationPath(publicId) : accountVerificationPath(publicId)} className={secondaryButton + ' w-full'}>
                                {canUseUserFlows ? verificationAction : '本人確認を完了する'}
                            </Link>
                        ) : privatePhotoSummary.next_available_at ? (
                            <div className="rounded-[20px] border border-[#eadfce] bg-white px-4 py-4 text-sm leading-7 text-[#5f564a]">
                                <p className="font-semibold text-[#17202b]">表示は終了しました</p>
                                <p className="mt-2">
                                    次回表示可能:{' '}
                                    {formatJstDateTime(privatePhotoSummary.next_available_at, {
                                        month: 'numeric',
                                        day: 'numeric',
                                        hour: '2-digit',
                                        minute: '2-digit',
                                    }) ?? '確認中'}
                                </p>
                            </div>
                        ) : (
                            <div className="rounded-[20px] border border-[#eadfce] bg-white px-4 py-4 text-sm leading-7 text-[#5f564a]">
                                本人確認済み会員のみ、一定時間ごとに表示できます。
                            </div>
                        )}
                    </div>
                </article>
            )}
            <section className={panel}>
                <div className="flex items-center justify-between gap-2">
                    <h2 className="font-bold">
                        レビュー <span className="text-sm text-slate-500">{profile.review_count}件</span>
                    </h2>
                    {reviews.length > 0 && (
                        <button className={linkClass} onClick={() => setIsReviewModalOpen(true)}>
                            すべて見る
                            <BookingIcon name="arrow" className="size-4" />
                        </button>
                    )}
                </div>
                {reviews.length ? (
                    <ReviewCard preview review={reviews[0]} />
                ) : (
                    <p className="mt-2 text-sm text-slate-600">まだ公開レビューはありません。</p>
                )}
            </section>
            {!isSelfPreview && (
                <p className="flex items-start gap-2 px-2 text-xs leading-5 text-slate-600">
                    <FavoriteIcon className="mt-0.5 size-4" saved={profile.is_favorited} />
                    {profile.is_favorited ? (
                        <Link className="font-semibold underline underline-offset-2" to="/user/favorites?settings=notifications">
                            お気に入りの通知設定を確認する
                        </Link>
                    ) : (
                        'お気に入りに追加すると、オンラインになったときや空き枠が公開されたときに通知を受け取れます。'
                    )}
                </p>
            )}
        </div>
    );
    return (
        <div className="cast-detail-view flex h-[calc(100dvh-var(--mode-bar-height,0px))] flex-col overflow-hidden bg-[#f7f5f0] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            {header}
            <div
                key={profile.public_id}
                className={`min-h-0 flex-1 overscroll-y-contain pb-4 ${modalActive ? 'overflow-hidden' : 'overflow-y-auto'}`}
            >
                <main
                    className={
                        container +
                        ' flex max-w-[660px] flex-col gap-3 pt-3 lg:grid lg:max-w-[1040px] lg:grid-cols-[1fr_1fr] lg:items-start lg:gap-5 lg:pt-5'
                    }
                >
                    <div className="contents lg:block lg:min-w-0 lg:space-y-4">
                        {gallery}
                        {profile.bio?.trim() && (
                            <div className={panel + ' order-2'}>
                                <ProfileIntro key={profile.public_id} bio={profile.bio} />
                            </div>
                        )}
                        <div className="order-4">{about}</div>
                    </div>
                    <div className="contents lg:block lg:min-w-0">{aside}</div>
                </main>
                <BannerPlacementSection placement="therapist_detail" className="mt-6" />
                <footer
                    className={
                        container +
                        ' mt-6 flex flex-wrap items-center justify-center gap-x-5 text-xs font-medium text-slate-600 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center'
                    }
                >
                    {!isAuthenticated ? (
                        <Link to={registerPath} className="font-bold text-[#21664e]">
                            無料会員登録
                        </Link>
                    ) : (
                        <Link to="/role-select">利用モードを管理</Link>
                    )}
                    <Link to="/first-time">はじめての方へ</Link>
                    <Link to="/help">ヘルプ</Link>
                    <Link to="/privacy">プライバシーポリシー</Link>
                    <Link to="/terms">利用規約</Link>
                    <Link to="/commerce">特商法に基づく表記</Link>
                </footer>
            </div>
            <div
                className={`shrink-0 border-t border-[#e8e4db] bg-white pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_#17202b08] ${modalActive ? 'invisible' : ''}`}
            >
                <div className={container + ' flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between'}>
                    {shortNotice ? (
                        <p className="text-center text-xs font-medium text-slate-700">{shortNotice}</p>
                    ) : (
                        selectedMenu && (
                            <div
                                aria-live="polite"
                                className="flex min-w-0 items-center justify-between gap-3 px-0.5 text-xs sm:text-sm"
                            >
                                <span className="truncate font-semibold">{selectedMenu.name}</span>
                                <span className="inline-flex shrink-0 items-baseline gap-2 text-slate-600">
                                    最短{getMenuMinimumDurationMinutes(selectedMenu)}分
                                    <strong className="text-sm text-[#18533f]">
                                        {minimumMenuPrice(selectedMenu)}
                                    </strong>
                                </span>
                            </div>
                        )
                    )}
                    <div className="flex gap-2 lg:w-[46%] lg:shrink-0">
                        {showDM && (
                            <Link
                                className={secondaryButton + ' min-w-[24%] border-[#c7d9d0] text-[#21664e]'}
                                to={authPath(dmPath)}
                                aria-label={profile.existing_direct_message_id ? 'DMを開く' : '予約前に質問する'}
                                onClick={
                                    needsUserMode
                                        ? (e) => {
                                              e.preventDefault();
                                              requestUserMode('DM', dmPath);
                                          }
                                        : undefined
                                }
                            >
                                <BookingIcon name="message" className="size-[18px]" />
                                {profile.existing_direct_message_id ? 'DM' : '質問する'}
                            </Link>
                        )}
                        {mainAction()}
                    </div>
                </div>
            </div>
            {editor === 'notice' && canUseUserFlows && (
                <AddressPrivacyNotice cancel={() => setEditor(null)} proceed={() => setEditor('add')} />
            )}
            {editor === 'add' && canUseUserFlows && (
                <AddressEditor
                    address={null}
                    first={!serviceAddresses.length}
                    finish={(_msg, id) => {
                        setEditor(null);
                        if (id) change({ service_address_id: id });
                    }}
                />
            )}
            {bookingOpen && canUseUserFlows && !isSelfPreview && selectedMenu && (
                <ProfileSheet
                    title="今すぐの予約"
                    close={() => setBookingOpen(false)}
                    footer={
                        canNow &&
                        selectedAddress &&
                        intendedInstantQuotePath &&
                        !outside &&
                        !isLoadingDetail &&
                        !pendingScheduledRequest &&
                        isUserVerificationReady ? (
                            <Link className={primaryButton + ' w-full'} to={intendedInstantQuotePath}>
                                見積もりを確認
                                <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        ) : (
                            <button className={primaryButton + ' w-full'} disabled>
                                {isLoadingDetail
                                    ? '確認中…'
                                    : outside
                                      ? '対応エリア外です'
                                      : '今すぐの予約はできません'}
                            </button>
                        )
                    }
                >
                    <div className="space-y-4 text-sm font-semibold">
                        <div className="flex items-center gap-3">
                            {mainPhoto && (
                                <img src={mainPhoto.url} alt="" className="size-11 rounded-full object-cover" />
                            )}
                            <div>
                                <p className="text-base font-bold">{profile.public_name}</p>
                                <p className="mt-1 text-xs text-slate-600">
                                    最短{getMenuMinimumDurationMinutes(selectedMenu)}分 ・{' '}
                                    {minimumMenuPrice(selectedMenu)}
                                </p>
                            </div>
                        </div>
                        <div>
                            <div className="flex items-center justify-between">
                                <label htmlFor="meeting">待ち合わせ場所</label>
                                <button className={linkClass} onClick={chooseAddress}>
                                    ＋ 住所を追加
                                </button>
                            </div>
                            <AvailabilitySelect
                                id="meeting"
                                value={selectedAddressId ?? ''}
                                onChange={(e) => change({ service_address_id: e.target.value })}
                            >
                                {serviceAddresses.map((a) => (
                                    <option key={a.public_id} value={a.public_id}>
                                        {getServiceAddressLabel(a)}
                                    </option>
                                ))}
                            </AvailabilitySelect>
                            <p
                                className={
                                    'mt-2 flex items-center gap-1.5 text-xs ' +
                                    (outside ? 'text-rose-700' : 'text-slate-600')
                                }
                            >
                                <BookingIcon name="clock" className="size-4" />
                                {isLoadingDetail
                                    ? '移動時間を確認中…'
                                    : outside
                                      ? '対応エリア外です。別の場所を選んでください。'
                                      : travelEstimate}
                            </p>
                        </div>
                        <label className="block">
                            メニュー
                            <AvailabilitySelect
                                value={selectedMenu.public_id}
                                onChange={(e) => {
                                    const menu = profile.menus.find((m) => m.public_id === e.target.value);
                                    if (menu) selectMenu(menu);
                                }}
                            >
                                {profile.menus.map((m) => (
                                    <option key={m.public_id} value={m.public_id}>
                                        {m.name}
                                    </option>
                                ))}
                            </AvailabilitySelect>
                        </label>
                        <label className="block">
                            利用時間
                            <AvailabilitySelect
                                value={selectedDurationMinutes}
                                onChange={(e) => change({ menu_duration_minutes: e.target.value })}
                            >
                                {instantDurationOptions.map((d) => (
                                    <option key={d} value={d}>
                                        {d}分
                                    </option>
                                ))}
                            </AvailabilitySelect>
                        </label>
                        <p className="rounded-xl bg-[#f4f6f5] p-3 text-xs leading-5 font-medium text-slate-600">
                            予約確定までは、相手に都道府県と市区町村だけが表示されます。確定後に、その時点の詳しい住所とピンの位置が共有されます。
                        </p>
                    </div>
                </ProfileSheet>
            )}
            {isReviewModalOpen && (
                <ProfileSheet title="レビュー" close={() => setIsReviewModalOpen(false)}>
                    <div className="divide-y divide-slate-200">
                        {reviews.length ? (
                            reviews.map((r) => (
                                <div key={r.id} className="py-4 first:pt-0">
                                    <ReviewCard review={r} />
                                </div>
                            ))
                        ) : (
                            <p className="text-sm text-slate-600">まだ公開レビューはありません。</p>
                        )}
                    </div>
                </ProfileSheet>
            )}
            {therapistDetail && isPrivatePhotoConfirmOpen ? (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(12,16,24,0.72)] px-4"
                    onClick={() => {
                        if (!isPrivatePhotoLoading) {
                            setIsPrivatePhotoConfirmOpen(false);
                        }
                    }}
                >
                    <div
                        className="max-h-[90dvh] overflow-y-auto w-full max-w-[520px] rounded-[28px] bg-[#fffdf8] p-6 shadow-[0_24px_60px_rgba(23,32,43,0.22)]"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <p className="text-xs font-semibold tracking-wide text-[#9a7a49]">PRIVATE PHOTO</p>
                        <h2 className="mt-2 text-2xl font-semibold text-[#17202b]">非公開写真を表示します。</h2>
                        <div className="mt-5 space-y-4 rounded-[24px] bg-[#f6f1e7] p-5 text-sm leading-7 text-[#48505a]">
                            <p>この写真は本人確認済み会員限定です。</p>
                            <p>
                                保存・共有・スクリーンショットは禁止です。
                                <br />
                                写真には透かしが表示され、閲覧履歴は記録されます。
                            </p>
                        </div>
                        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
                            <button
                                type="button"
                                onClick={() => setIsPrivatePhotoConfirmOpen(false)}
                                disabled={isPrivatePhotoLoading}
                                className="inline-flex w-full items-center justify-center rounded-full border border-[#ddcfb4] px-5 py-3 text-sm font-semibold text-[#17202b] transition hover:bg-[#f6f1e7] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                キャンセル
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    void handlePrivatePhotoOpen();
                                }}
                                disabled={isPrivatePhotoLoading}
                                className="inline-flex w-full items-center justify-center rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#223142] disabled:cursor-not-allowed disabled:opacity-60"
                            >
                                {isPrivatePhotoLoading ? '準備中...' : '表示する'}
                            </button>
                        </div>
                    </div>
                </div>
            ) : null}

            {userModeRequest && (
                <dialog
                    ref={userModeDialogRef}
                    aria-labelledby="user-mode-dialog-title"
                    aria-describedby="user-mode-dialog-description"
                    onCancel={() => setUserModeRequest(null)}
                    onClick={(event) => {
                        if (event.target === event.currentTarget) setUserModeRequest(null);
                    }}
                    className="m-auto w-[calc(100%-2rem)] max-w-sm overflow-visible rounded-[28px] border border-[#e5dccd] bg-white p-0 text-[#17202b] shadow-2xl backdrop:bg-slate-950/50"
                >
                    <div className="max-h-[85dvh] overflow-y-auto rounded-[28px] p-6">
                        <p className="mb-2 text-xs font-semibold text-[#9a7a49]">利用モードの確認</p>
                        <h2 id="user-mode-dialog-title" className="text-xl font-bold leading-8">
                            {hasRole('user') ? '利用者モードに切り替えますか？' : '利用者モードを追加しますか？'}
                        </h2>
                        <p id="user-mode-dialog-description" className="mt-3 text-sm leading-7 text-[#5d6774]">
                            {userModeRequest.purpose}は利用者プロフィールで行います。
                            {hasRole('user')
                                ? userModeRequest.purpose === 'DM'
                                    ? '切り替えると、DM画面へ進みます。'
                                    : userModeRequest.purpose === '出張リクエスト'
                                      ? '切り替えると、リクエスト画面へ進みます。'
                                      : `切り替え後、このページで${userModeRequest.purpose}の操作を続けられます。`
                                : '利用者プロフィールの登録画面へ進みます。'}
                        </p>
                        <div className="mt-6 flex flex-col gap-3">
                            <button
                                type="button"
                                onClick={() => switchToUser(userModeRequest.path)}
                                className="min-h-12 rounded-full bg-[#17202b] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#2c3d50]"
                            >
                                {hasRole('user') ? '切り替える' : '登録へ進む'}
                            </button>
                            <button
                                type="button"
                                autoFocus
                                onClick={() => setUserModeRequest(null)}
                                className="min-h-12 rounded-full border border-[#ddcfb4] px-5 py-3 text-sm font-semibold transition hover:bg-[#fbf7f0]"
                            >
                                キャンセル
                            </button>
                        </div>
                    </div>
                </dialog>
            )}
            {isPrivatePhotoViewerOpen && activePrivatePhoto ? (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(12,16,24,0.92)] px-4 py-6"
                    onClick={() => {
                        void closePrivatePhotoViewer('manual');
                    }}
                >
                    <div className="relative w-full max-w-[960px]" onClick={(event) => event.stopPropagation()}>
                        <button
                            type="button"
                            onClick={() => {
                                void closePrivatePhotoViewer('manual');
                            }}
                            className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[rgba(23,32,43,0.76)] text-xl font-semibold text-white transition hover:bg-[rgba(23,32,43,0.92)]"
                            aria-label="非公開写真を閉じる"
                        >
                            ×
                        </button>
                        <div className="overflow-hidden rounded-[28px] bg-[#111822] shadow-[0_24px_60px_rgba(0,0,0,0.36)]">
                            <div className="flex items-center justify-between border-b border-white/10 px-5 py-4 text-white">
                                <div>
                                    <p className="text-xs font-semibold tracking-wide text-[#d2b179]">PRIVATE PHOTO</p>
                                    <p className="mt-1 text-sm text-white/80">透かし入りの時限表示です</p>
                                </div>
                                {privatePhotoCount > 1 ? (
                                    <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold">
                                        {wrappedPrivatePhotoIndex + 1} / {privatePhotoCount}
                                    </span>
                                ) : null}
                            </div>
                            <div className="relative bg-[#0f1620]">
                                <div className="flex max-h-[80vh] min-h-[320px] items-center justify-center">
                                    <img
                                        src={activePrivatePhoto.url}
                                        alt={`${therapistDetail?.public_name ?? 'タチキャスト'}の非公開写真 ${wrappedPrivatePhotoIndex + 1}`}
                                        className="max-h-[80vh] w-full object-contain"
                                        draggable={false}
                                        onLoad={handlePrivatePhotoImageLoad}
                                    />
                                </div>
                                {privatePhotoCount > 1 ? (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPrivatePhotoActiveIndex((current) =>
                                                    wrapPhotoIndex(current - 1, privatePhotoCount),
                                                )
                                            }
                                            className="absolute left-4 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-[rgba(23,32,43,0.76)] text-xl font-semibold text-white transition hover:bg-[rgba(23,32,43,0.92)]"
                                            aria-label="前の非公開写真へ"
                                        >
                                            ‹
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                setPrivatePhotoActiveIndex((current) =>
                                                    wrapPhotoIndex(current + 1, privatePhotoCount),
                                                )
                                            }
                                            className="absolute right-4 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-[rgba(23,32,43,0.76)] text-xl font-semibold text-white transition hover:bg-[rgba(23,32,43,0.92)]"
                                            aria-label="次の非公開写真へ"
                                        >
                                            ›
                                        </button>
                                    </>
                                ) : null}
                            </div>
                        </div>
                    </div>
                </div>
            ) : null}

            {therapistDetail && mainPhoto && isPhotoModalOpen ? (
                <div
                    className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(12,16,24,0.84)] px-4 py-6"
                    onClick={() => setIsPhotoModalOpen(false)}
                >
                    <div className="relative w-full max-w-[920px]" onClick={(event) => event.stopPropagation()}>
                        <button
                            type="button"
                            onClick={() => setIsPhotoModalOpen(false)}
                            className="absolute right-3 top-3 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-[rgba(23,32,43,0.76)] text-xl font-semibold text-white transition hover:bg-[rgba(23,32,43,0.92)]"
                            aria-label="拡大表示を閉じる"
                        >
                            ×
                        </button>
                        <div
                            className="relative overflow-hidden rounded-[28px] bg-[#111822] shadow-[0_24px_60px_rgba(0,0,0,0.36)]"
                            onPointerDown={handlePhotoPointerDown}
                            onPointerMove={handlePhotoPointerMove}
                            onPointerUp={handlePhotoPointerUp}
                            onPointerCancel={handlePhotoPointerCancel}
                        >
                            <div className="aspect-square max-h-[85vh] w-full touch-pan-y">
                                <div
                                    className={[
                                        'flex h-full',
                                        isPhotoTrackAnimating && !isPhotoDragging
                                            ? 'transition-transform duration-300 ease-out'
                                            : '',
                                    ].join(' ')}
                                    onTransitionEnd={handlePhotoTrackTransitionEnd}
                                    style={{
                                        transform: `translateX(calc(${photoTrackBasePercent}% + ${photoDragOffsetX}px))`,
                                    }}
                                >
                                    {loopedPhotos.map((photo, index) => (
                                        <div key={`${photo.sort_order}-${index}-modal`} className="min-w-full">
                                            <img
                                                src={photo.url}
                                                alt={`${therapistDetail.public_name}の写真 ${wrapPhotoIndex(wrappedActivePhotoIndex + index - 1, photoCount) + 1}`}
                                                className="h-full w-full object-contain"
                                                draggable={false}
                                            />
                                        </div>
                                    ))}
                                </div>
                            </div>
                            {photoCount > 1 ? (
                                <>
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            animatePhotoSlide(-1);
                                        }}
                                        className="absolute left-4 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-[rgba(23,32,43,0.76)] text-xl font-semibold text-white transition hover:bg-[rgba(23,32,43,0.92)]"
                                        aria-label="前の写真へ"
                                    >
                                        ‹
                                    </button>
                                    <button
                                        type="button"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            animatePhotoSlide(1);
                                        }}
                                        className="absolute right-4 top-1/2 z-10 inline-flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-[rgba(23,32,43,0.76)] text-xl font-semibold text-white transition hover:bg-[rgba(23,32,43,0.92)]"
                                        aria-label="次の写真へ"
                                    >
                                        ›
                                    </button>
                                    <span className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-[rgba(23,32,43,0.72)] px-3 py-1 text-xs font-semibold text-white">
                                        {wrappedActivePhotoIndex + 1} / {photoCount}
                                    </span>
                                </>
                            ) : null}
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
