import {
    AvailabilitySelect,
    AvailabilityWeek,
    dayLabel,
    fieldClass,
    panelClass,
    primaryButton,
    secondaryButton,
} from '../components/booking/AvailabilityWeek';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { Link, Navigate, useLocation } from 'react-router-dom';
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ReactNode,
    type FormEvent,
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import { LoadingScreen } from '../components/LoadingScreen';
import { usePageLeaveWarning } from '../providers/PageLeaveProvider';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToast } from '../hooks/useToast';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import {
    addDaysToJstDateValue,
    buildCurrentJstDateTimeLocalValue,
    buildCurrentJstDateValue,
    formatJstDateTime,
    formatJstDateTimeLocalValue,
    formatJstDateValue,
    formatJstTime,
    parseJstDateTimeLocalInput,
} from '../lib/datetime';
import type { ApiEnvelope, TherapistAvailabilitySlotRecord, TherapistBookingSettingRecord } from '../lib/types';

interface SlotDraft {
    public_id: string | null;
    start_at: string;
    end_at: string;
    status: 'published' | 'hidden';
    dispatch_base_type: 'default' | 'custom';
    custom_dispatch_base_label: string;
    custom_dispatch_base_lat: string;
    custom_dispatch_base_lng: string;
    custom_dispatch_base_accuracy_m: string;
}

interface FavoriteNotificationSummary {
    recipient_count: number;
    published_slot_count: number;
}

interface LocationPreviewEditorProps {
    label: string;
    latValue: string;
    lngValue: string;
    onPositionChange: (lat: string, lng: string, accuracy: string) => void;
    onPendingSearch: (pending: boolean) => void;
    locating: boolean;
    setLocating: (value: boolean) => void;
    fallbackLatValue?: string;
    fallbackLngValue?: string;
    searchToken?: string | null;
    disabled?: boolean;
}

interface MapSearchResult {
    display_name: string;
    lat: number;
    lng: number;
}

const MIN_SLOT_DURATION_MINUTES = 60;
const LOCATION_DEFAULT_ACCURACY_METERS = 150;
const MAP_TILE_SIZE = 256;
const MAP_DEFAULT_ZOOM = 15;
const MAP_MIN_ZOOM = 10;
const MAP_MAX_ZOOM = 18;
const MAP_DEFAULT_CENTER = {
    lat: 35.681236,
    lng: 139.767125,
} as const;
const MAP_MAX_LATITUDE = 85.05112878;
const TRAVEL_MODE_OPTIONS: Array<{ value: TherapistBookingSettingRecord['travel_mode']; label: string }> = [
    { value: 'walking', label: '徒歩' },
    { value: 'bicycle', label: '自転車' },
    { value: 'transit', label: '公共交通機関' },
    { value: 'car', label: '車' },
];

function todayDateValue(): string {
    return buildCurrentJstDateValue();
}

function addDaysToDateKey(dateKey: string, days: number): string {
    return addDaysToJstDateValue(dateKey, days);
}
function addMinutesToLocalValue(value: string, minutes: number): string {
    const date = parseJstDateTimeLocalInput(value);

    if (!date) {
        return value;
    }

    date.setUTCMinutes(date.getUTCMinutes() + minutes);

    return formatJstDateTimeLocalValue(date.toISOString());
}

function durationMinutesBetweenLocalValues(
    startValue: string | null | undefined,
    endValue: string | null | undefined,
): number {
    if (!startValue || !endValue) {
        return 0;
    }

    const start = parseJstDateTimeLocalInput(startValue);
    const end = parseJstDateTimeLocalInput(endValue);

    if (!start || !end) {
        return 0;
    }

    return Math.max(0, Math.round((end.getTime() - start.getTime()) / (60 * 1000)));
}

function durationLabel(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;

    if (hours > 0 && remainder > 0) {
        return `${hours}時間${remainder}分`;
    }

    if (hours > 0) {
        return `${hours}時間`;
    }

    return `${minutes}分`;
}

function formatDateTime(value: string | null): string {
    return (
        formatJstDateTime(value, {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        }) ?? '未設定'
    );
}

function formatTime(value: string | null | undefined): string {
    return (
        formatJstTime(value, {
            hour: '2-digit',
            minute: '2-digit',
        }) ?? '--:--'
    );
}

function toDateTimeLocalValue(value: string | null | undefined): string {
    return formatJstDateTimeLocalValue(value);
}

function fromDateTimeLocalValue(value: string): string {
    return parseJstDateTimeLocalInput(value)?.toISOString() ?? new Date(value).toISOString();
}

function leadTimeLabel(minutes: number): string {
    if (minutes % 60 === 0) {
        return `${minutes / 60}時間前まで`;
    }

    return `${minutes}分前まで`;
}

function slotStatusLabel(status: TherapistAvailabilitySlotRecord['status'] | SlotDraft['status']): string {
    switch (status) {
        case 'published':
            return '公開中';
        case 'hidden':
            return '非公開';
        case 'expired':
            return '期限切れ';
        default:
            return status;
    }
}

function normalizeAreaLabel(baseLabel: string | null | undefined, fallback: string): string {
    if (!baseLabel) {
        return fallback;
    }

    const normalized = baseLabel.replace(/\s+/gu, ' ').trim();

    if (!normalized) {
        return fallback;
    }

    if (/(周辺|付近)$/u.test(normalized)) {
        return normalized;
    }

    const stripped = normalized
        .replace(
            /(?:\s|-)?(ベース|拠点|サテライト|Base|BASE|base|Visit|VISIT|visit|Satellite|SATELLITE|satellite|Hub|HUB|hub)$/u,
            '',
        )
        .trim();

    return stripped ? `${stripped}周辺` : fallback;
}

function slotBaseLabel(
    slot: TherapistAvailabilitySlotRecord,
    bookingSetting: TherapistBookingSettingRecord | null,
): string {
    if (slot.dispatch_base_type === 'custom') {
        return slot.custom_dispatch_base?.label?.trim() || '枠専用拠点';
    }

    return bookingSetting?.scheduled_base_location?.label?.trim() || '基本拠点';
}

function parseCoordinateValue(value: string): number | null {
    const trimmed = value.trim();

    if (trimmed === '') {
        return null;
    }

    const parsed = Number(trimmed);

    return Number.isFinite(parsed) ? parsed : null;
}

function clampNumber(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function clampMapLatitude(value: number): number {
    return clampNumber(value, -MAP_MAX_LATITUDE, MAP_MAX_LATITUDE);
}

function normalizeLongitude(value: number): number {
    let nextValue = value;

    while (nextValue < -180) {
        nextValue += 360;
    }

    while (nextValue > 180) {
        nextValue -= 360;
    }

    return nextValue;
}

function latLngToWorldPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
    const worldSize = MAP_TILE_SIZE * 2 ** zoom;
    const normalizedLat = clampMapLatitude(lat);
    const normalizedLng = normalizeLongitude(lng);
    const latitudeRadians = (normalizedLat * Math.PI) / 180;
    const sine = Math.sin(latitudeRadians);

    return {
        x: ((normalizedLng + 180) / 360) * worldSize,
        y: (0.5 - Math.log((1 + sine) / (1 - sine)) / (4 * Math.PI)) * worldSize,
    };
}

function worldPixelToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
    const worldSize = MAP_TILE_SIZE * 2 ** zoom;
    const wrappedX = ((x % worldSize) + worldSize) % worldSize;
    const clampedY = clampNumber(y, 0, worldSize);
    const mercatorY = Math.PI * (1 - (2 * clampedY) / worldSize);

    return {
        lat: clampMapLatitude((Math.atan(Math.sinh(mercatorY)) * 180) / Math.PI),
        lng: normalizeLongitude((wrappedX / worldSize) * 360 - 180),
    };
}

function buildMapTiles(
    centerLat: number,
    centerLng: number,
    width: number,
    height: number,
    zoom: number,
): Array<{
    key: string;
    left: number;
    top: number;
    src: string;
}> {
    const tilesPerAxis = 2 ** zoom;
    const centerPixel = latLngToWorldPixel(centerLat, centerLng, zoom);
    const topLeftX = centerPixel.x - width / 2;
    const topLeftY = centerPixel.y - height / 2;
    const startTileX = Math.floor(topLeftX / MAP_TILE_SIZE);
    const endTileX = Math.floor((topLeftX + width) / MAP_TILE_SIZE);
    const startTileY = Math.floor(topLeftY / MAP_TILE_SIZE);
    const endTileY = Math.floor((topLeftY + height) / MAP_TILE_SIZE);
    const tiles: Array<{
        key: string;
        left: number;
        top: number;
        src: string;
    }> = [];

    for (let tileY = startTileY; tileY <= endTileY; tileY += 1) {
        if (tileY < 0 || tileY >= tilesPerAxis) {
            continue;
        }

        for (let tileX = startTileX; tileX <= endTileX; tileX += 1) {
            const wrappedTileX = ((tileX % tilesPerAxis) + tilesPerAxis) % tilesPerAxis;

            tiles.push({
                key: `${zoom}-${wrappedTileX}-${tileY}-${tileX}`,
                left: tileX * MAP_TILE_SIZE - topLeftX,
                top: tileY * MAP_TILE_SIZE - topLeftY,
                src: `https://tile.openstreetmap.org/${zoom}/${wrappedTileX}/${tileY}.png`,
            });
        }
    }

    return tiles;
}

function mapPointToLatLng(
    pointX: number,
    pointY: number,
    centerLat: number,
    centerLng: number,
    width: number,
    height: number,
    zoom: number,
): { lat: number; lng: number } {
    const centerPixel = latLngToWorldPixel(centerLat, centerLng, zoom);
    const topLeftX = centerPixel.x - width / 2;
    const topLeftY = centerPixel.y - height / 2;

    return worldPixelToLatLng(topLeftX + pointX, topLeftY + pointY, zoom);
}

function latLngToMapPoint(
    lat: number,
    lng: number,
    centerLat: number,
    centerLng: number,
    width: number,
    height: number,
    zoom: number,
): { x: number; y: number } {
    const centerPixel = latLngToWorldPixel(centerLat, centerLng, zoom);
    const targetPixel = latLngToWorldPixel(lat, lng, zoom);
    const worldSize = MAP_TILE_SIZE * 2 ** zoom;
    let deltaX = targetPixel.x - centerPixel.x;

    if (deltaX > worldSize / 2) {
        deltaX -= worldSize;
    } else if (deltaX < -worldSize / 2) {
        deltaX += worldSize;
    }

    return {
        x: width / 2 + deltaX,
        y: height / 2 + (targetPixel.y - centerPixel.y),
    };
}

function LocationPreviewEditor({
    label,
    latValue,
    lngValue,
    onPositionChange,
    onPendingSearch,
    locating,
    setLocating,
    fallbackLatValue,
    fallbackLngValue,
    searchToken,
    disabled = false,
}: LocationPreviewEditorProps) {
    const [locationError, setLocationError] = useState('');
    const [failedTiles, setFailedTiles] = useState<Set<string>>(() => new Set());
    const [pinNotice, setPinNotice] = useState('');
    const [tileRevision, setTileRevision] = useState(0);
    const latitude = parseCoordinateValue(latValue);
    const longitude = parseCoordinateValue(lngValue);
    const fallbackLatitude = parseCoordinateValue(fallbackLatValue ?? '');
    const fallbackLongitude = parseCoordinateValue(fallbackLngValue ?? '');
    const hasCoordinates = latitude !== null && longitude !== null;
    const initialCenter = useMemo(
        () => ({
            lat: latitude ?? fallbackLatitude ?? MAP_DEFAULT_CENTER.lat,
            lng: longitude ?? fallbackLongitude ?? MAP_DEFAULT_CENTER.lng,
        }),
        [fallbackLatitude, fallbackLongitude, latitude, longitude],
    );
    const [viewCenter, setViewCenter] = useState(initialCenter);
    const [mapZoom, setMapZoom] = useState(MAP_DEFAULT_ZOOM);
    const mapRef = useRef<HTMLDivElement | null>(null);
    const mapDragStateRef = useRef<{
        pointerId: number;
        startClientX: number;
        startClientY: number;
        originCenter: { lat: number; lng: number };
        hasMoved: boolean;
    } | null>(null);
    const [mapViewportSize, setMapViewportSize] = useState({ width: 320, height: 176 });
    const [searchQuery, setSearchQuery] = useState('');
    const [searchResults, setSearchResults] = useState<MapSearchResult[]>([]);
    const [searchMessage, setSearchMessage] = useState<string | null>(null);
    const [isSearching, setIsSearching] = useState(false);
    const mapTiles = useMemo(
        () => buildMapTiles(viewCenter.lat, viewCenter.lng, mapViewportSize.width, mapViewportSize.height, mapZoom),
        [mapViewportSize.height, mapViewportSize.width, mapZoom, viewCenter.lat, viewCenter.lng],
    );
    const tileError = mapTiles.some(({ key }) => failedTiles.has(key));
    const searchRequest = useRef<AbortController | null>(null);
    const pendingQuery = searchQuery.trim() !== '';
    useEffect(
        () => () => {
            searchRequest.current?.abort();
            onPendingSearch(false);
        },
        [onPendingSearch],
    );

    const clearSearch = useCallback(() => {
        searchRequest.current?.abort();
        setIsSearching(false);
        setSearchQuery('');
        onPendingSearch(false);
        setSearchResults([]);
        setSearchMessage(null);
    }, [onPendingSearch]);

    const selectedPinPoint = useMemo(
        () =>
            hasCoordinates && latitude !== null && longitude !== null
                ? latLngToMapPoint(
                      latitude,
                      longitude,
                      viewCenter.lat,
                      viewCenter.lng,
                      mapViewportSize.width,
                      mapViewportSize.height,
                      mapZoom,
                  )
                : null,
        [
            hasCoordinates,
            latitude,
            longitude,
            mapViewportSize.height,
            mapViewportSize.width,
            mapZoom,
            viewCenter.lat,
            viewCenter.lng,
        ],
    );

    useEffect(() => {
        setViewCenter(initialCenter);
    }, [initialCenter]);

    useEffect(() => {
        const mapElement = mapRef.current;

        if (!mapElement || typeof ResizeObserver === 'undefined') {
            return undefined;
        }

        const observer = new ResizeObserver((entries) => {
            const nextEntry = entries[0];

            if (!nextEntry) {
                return;
            }

            setMapViewportSize({
                width: Math.max(240, Math.round(nextEntry.contentRect.width)),
                height: Math.max(140, Math.round(nextEntry.contentRect.height)),
            });
        });

        observer.observe(mapElement);

        return () => {
            observer.disconnect();
        };
    }, []);

    const placePin = useCallback(
        (lat: number, lng: number, accuracy = LOCATION_DEFAULT_ACCURACY_METERS) => {
            setLocationError('');
            clearSearch();
            setViewCenter({ lat, lng });
            onPositionChange(lat.toFixed(6), lng.toFixed(6), String(Math.round(accuracy)));
        },
        [clearSearch, onPositionChange],
    );

    function handleCurrentPosition() {
        if (!navigator.geolocation) {
            setLocationError('このブラウザでは現在地取得を利用できません。');
            return;
        }
        setLocationError('');
        setLocating(true);
        navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
                setLocating(false);
                if (coords.accuracy > 10000) {
                    setLocationError('現在地の精度が低いため、住所検索か地図で指定してください。');
                    return;
                }
                setPinNotice('現在地を選択');
                placePin(coords.latitude, coords.longitude, coords.accuracy);
            },
            () => {
                setLocating(false);
                setLocationError('現在地を取得できませんでした。住所検索か地図で指定してください。');
            },
            { enableHighAccuracy: true, timeout: 10000 },
        );
    }

    const updatePinFromClientPosition = useCallback(
        (clientX: number, clientY: number) => {
            const mapElement = mapRef.current;

            if (!mapElement) {
                return;
            }

            const rect = mapElement.getBoundingClientRect();
            const pointX = clampNumber(clientX - rect.left, 0, rect.width);
            const pointY = clampNumber(clientY - rect.top, 0, rect.height);
            const nextPoint = mapPointToLatLng(
                pointX,
                pointY,
                viewCenter.lat,
                viewCenter.lng,
                mapViewportSize.width,
                mapViewportSize.height,
                mapZoom,
            );

            const loaded = Array.from(mapElement.querySelectorAll('img')).some((tile) => {
                const box = tile.getBoundingClientRect();
                return (
                    tile.naturalWidth > 0 &&
                    clientX >= box.left &&
                    clientX < box.right &&
                    clientY >= box.top &&
                    clientY < box.bottom
                );
            });
            if (!loaded) {
                setLocationError('地図の表示を確認してから、出発地点を指定してください。');
                return;
            }
            setPinNotice('地図上で位置を指定');
            placePin(nextPoint.lat, nextPoint.lng);
        },
        [mapViewportSize.height, mapViewportSize.width, mapZoom, placePin, viewCenter.lat, viewCenter.lng],
    );

    const adjustMapZoom = useCallback(
        (nextZoom: number, clientX?: number, clientY?: number) => {
            const normalizedZoom = clampNumber(nextZoom, MAP_MIN_ZOOM, MAP_MAX_ZOOM);

            if (normalizedZoom === mapZoom) {
                return;
            }

            const mapElement = mapRef.current;

            if (!mapElement) {
                setMapZoom(normalizedZoom);
                return;
            }

            const rect = mapElement.getBoundingClientRect();
            const pointX = clientX == null ? rect.width / 2 : clampNumber(clientX - rect.left, 0, rect.width);
            const pointY = clientY == null ? rect.height / 2 : clampNumber(clientY - rect.top, 0, rect.height);
            const focusLatLng = mapPointToLatLng(
                pointX,
                pointY,
                viewCenter.lat,
                viewCenter.lng,
                mapViewportSize.width,
                mapViewportSize.height,
                mapZoom,
            );
            const focusPixel = latLngToWorldPixel(focusLatLng.lat, focusLatLng.lng, normalizedZoom);
            const nextCenter = worldPixelToLatLng(
                focusPixel.x - pointX + mapViewportSize.width / 2,
                focusPixel.y - pointY + mapViewportSize.height / 2,
                normalizedZoom,
            );

            setMapZoom(normalizedZoom);
            setViewCenter(nextCenter);
        },
        [mapViewportSize.height, mapViewportSize.width, mapZoom, viewCenter.lat, viewCenter.lng],
    );

    const handleMapPointerDown = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            if (disabled || !event.isPrimary || event.button !== 0) {
                return;
            }

            event.preventDefault();
            mapDragStateRef.current = {
                pointerId: event.pointerId,
                startClientX: event.clientX,
                startClientY: event.clientY,
                originCenter: viewCenter,
                hasMoved: false,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
        },
        [disabled, viewCenter],
    );

    const handleMapPointerMove = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            const dragState = mapDragStateRef.current;

            if (!dragState || dragState.pointerId !== event.pointerId) {
                return;
            }

            const deltaX = event.clientX - dragState.startClientX;
            const deltaY = event.clientY - dragState.startClientY;

            if (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) {
                dragState.hasMoved = true;
            }

            const originPixel = latLngToWorldPixel(dragState.originCenter.lat, dragState.originCenter.lng, mapZoom);
            const nextCenter = worldPixelToLatLng(originPixel.x - deltaX, originPixel.y - deltaY, mapZoom);

            setViewCenter(nextCenter);
        },
        [mapZoom],
    );

    const handleMapPointerUp = useCallback(
        (event: ReactPointerEvent<HTMLDivElement>) => {
            const dragState = mapDragStateRef.current;

            if (!dragState || dragState.pointerId !== event.pointerId) {
                return;
            }

            if (!disabled && !dragState.hasMoved) {
                updatePinFromClientPosition(event.clientX, event.clientY);
            }

            mapDragStateRef.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
        },
        [disabled, updatePinFromClientPosition],
    );

    const handleMapPointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        const dragState = mapDragStateRef.current;

        if (!dragState || dragState.pointerId !== event.pointerId) {
            return;
        }

        mapDragStateRef.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
    }, []);

    useEffect(() => {
        const map = mapRef.current;
        if (!map || disabled) return;
        const zoom = (event: WheelEvent) => {
            // Ordinary wheel scrolling must still reach the settings below the map.
            if (!event.shiftKey || !(event.deltaY || event.deltaX)) return;
            event.preventDefault();
            adjustMapZoom(mapZoom + ((event.deltaY || event.deltaX) < 0 ? 1 : -1), event.clientX, event.clientY);
        };
        map.addEventListener('wheel', zoom, { passive: false });
        return () => map.removeEventListener('wheel', zoom);
    }, [adjustMapZoom, disabled, mapZoom]);

    const moveToCurrentPin = useCallback(() => {
        if (!hasCoordinates || latitude === null || longitude === null) {
            return;
        }

        setViewCenter({
            lat: latitude,
            lng: longitude,
        });
    }, [hasCoordinates, latitude, longitude]);

    function applySearchResult(result: MapSearchResult) {
        setPinNotice('検索した地点を選択');
        placePin(result.lat, result.lng);
        setMapZoom((current) => Math.max(current, 16));
    }

    const handleSearchRequest = useCallback(async () => {
        const normalizedQuery = searchQuery.trim();

        if (disabled || isSearching || normalizedQuery === '') {
            return;
        }

        if (!searchToken) {
            setSearchMessage('ログイン状態を確認できなかったため、住所検索を実行できませんでした。');
            return;
        }

        setLocationError('');
        const controller = new AbortController();
        searchRequest.current = controller;
        setIsSearching(true);
        setSearchResults([]);
        setSearchMessage(null);

        try {
            const payload = await apiRequest<{ data: MapSearchResult[] }>(
                `/me/location-search?q=${encodeURIComponent(normalizedQuery)}`,
                { token: searchToken, signal: controller.signal },
            );

            if (controller.signal.aborted) return;
            setSearchResults(payload.data);
            setSearchMessage(
                payload.data.length === 0 ? '候補が見つかりませんでした。別の地名や住所でお試しください。' : null,
            );
        } catch (requestError) {
            if (controller.signal.aborted) return;
            const message =
                requestError instanceof ApiError && /[ぁ-んァ-ヶ一-龠]/.test(requestError.message)
                    ? requestError.message
                    : '住所検索に失敗しました。しばらくしてからもう一度お試しください。';

            setSearchMessage(message);
        } finally {
            if (!controller.signal.aborted) setIsSearching(false);
        }
    }, [disabled, isSearching, searchQuery, searchToken]);

    const handleSearchInputKeyDown = useCallback(
        (event: ReactKeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) {
                return;
            }

            event.preventDefault();
            void handleSearchRequest();
        },
        [handleSearchRequest],
    );

    return (
        <div className="space-y-2 text-sm text-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-base font-bold">
                    <BookingIcon name="pin" className="size-5 text-[#21664e]" />
                    {label === '基本拠点' ? '出発地点' : '枠専用拠点'}
                </h3>
                <button
                    type="button"
                    disabled={disabled || isSearching}
                    onClick={handleCurrentPosition}
                    className={secondaryButton}
                >
                    <BookingIcon name="go" className="size-4 text-[#21664e]" />
                    {locating ? '取得中…' : '現在地を使う'}
                </button>
            </div>
            {locationError && (
                <p role="alert" className="text-xs leading-5 text-red-700">
                    {locationError}
                </p>
            )}
            <div role="search" aria-label={label + 'の検索'} className="flex items-end gap-2">
                <input
                    type="search"
                    enterKeyHint="search"
                    maxLength={160}
                    aria-label="地名や住所で検索"
                    placeholder="地名や住所で検索"
                    value={searchQuery}
                    onChange={(event) => {
                        setLocationError('');
                        setSearchQuery(event.target.value);
                        onPendingSearch(event.target.value.trim() !== '');
                        setSearchResults([]);
                        setSearchMessage(null);
                    }}
                    onKeyDown={handleSearchInputKeyDown}
                    className={fieldClass + ' flex-1'}
                    disabled={disabled || isSearching}
                />
                <button
                    type="button"
                    onClick={() => void handleSearchRequest()}
                    disabled={disabled || isSearching || !searchQuery.trim()}
                    className={secondaryButton + ' h-12 shrink-0 text-[#21664e]'}
                >
                    <BookingIcon name="search" className="size-4" />
                    {isSearching ? '検索中' : '検索'}
                </button>
            </div>
            {pendingQuery && (
                <div className="flex items-center justify-between gap-2 text-xs leading-5">
                    <span role="status" className="text-slate-600">
                        {searchMessage ??
                            (isSearching
                                ? '住所を検索しています…'
                                : searchResults.length
                                  ? '候補を選んで位置を確定してください。'
                                  : '検索して候補を選んでください。')}
                    </span>
                    <button type="button" className="min-h-11 shrink-0 text-[#21664e] underline" onClick={clearSearch}>
                        検索をやめる
                    </button>
                </div>
            )}
            {searchResults.length > 0 && (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                    {searchResults.map((result) => (
                        <button
                            key={result.lat + '-' + result.lng + '-' + result.display_name}
                            type="button"
                            onClick={() => applySearchResult(result)}
                            disabled={disabled}
                            className="flex min-h-12 w-full items-center gap-2 p-3 text-left text-[13px] leading-5 hover:bg-slate-50"
                        >
                            <BookingIcon name="pin" className="size-4 text-[#21664e]" />
                            <span className="grow">{result.display_name}</span>
                            <BookingIcon name="arrow" className="size-4 text-slate-500" />
                        </button>
                    ))}
                </div>
            )}
            <div className="relative isolate overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                <div
                    ref={mapRef}
                    role="group"
                    aria-label={label + 'の地図'}
                    onPointerDown={handleMapPointerDown}
                    onPointerMove={handleMapPointerMove}
                    onPointerUp={handleMapPointerUp}
                    onPointerCancel={handleMapPointerCancel}
                    className={
                        'relative h-52 w-full touch-none overflow-hidden sm:h-64 ' +
                        (disabled ? 'cursor-not-allowed opacity-70' : 'cursor-grab active:cursor-grabbing')
                    }
                >
                    {mapTiles.map((tile) => (
                        <img
                            key={tileRevision + '-' + tile.key}
                            src={tile.src}
                            alt=""
                            draggable={false}
                            onError={() => setFailedTiles((current) => new Set(current).add(tile.key))}
                            onLoad={() =>
                                setFailedTiles((current) => {
                                    if (!current.has(tile.key)) return current;
                                    const next = new Set(current);
                                    next.delete(tile.key);
                                    return next;
                                })
                            }
                            className="pointer-events-none absolute max-w-none select-none"
                            style={{ left: tile.left, top: tile.top, width: MAP_TILE_SIZE, height: MAP_TILE_SIZE }}
                        />
                    ))}
                    {selectedPinPoint && (
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 32 40"
                            style={{ left: selectedPinPoint.x, top: selectedPinPoint.y }}
                            className="pointer-events-none absolute h-10 w-8 -translate-x-1/2 -translate-y-full drop-shadow-md"
                        >
                            <path
                                fill="#d6394e"
                                stroke="white"
                                strokeWidth="2"
                                d="M16 38C12 33 2 24 2 15a14 14 0 1 1 28 0c0 9-10 18-14 23Z"
                            />
                            <circle cx="16" cy="15" r="5" fill="white" />
                        </svg>
                    )}
                </div>
                <div className="absolute top-2 right-2 grid divide-y divide-slate-200 overflow-hidden rounded-xl bg-white text-xl shadow-md">
                    {[1, -1].map((delta) => (
                        <button
                            key={delta}
                            type="button"
                            aria-label={delta === 1 ? '地図を拡大' : '地図を縮小'}
                            onClick={() => adjustMapZoom(mapZoom + delta)}
                            disabled={disabled || (delta === 1 ? mapZoom >= MAP_MAX_ZOOM : mapZoom <= MAP_MIN_ZOOM)}
                            className="size-11 hover:bg-slate-50 disabled:text-slate-400"
                        >
                            {delta === 1 ? '＋' : '−'}
                        </button>
                    ))}
                </div>
                <a
                    href="https://www.openstreetmap.org/copyright"
                    target="_blank"
                    rel="noreferrer"
                    className="absolute right-0 bottom-0 bg-white/90 px-1.5 py-1 text-[10px] font-medium underline"
                >
                    © OpenStreetMap contributors
                </a>
            </div>
            {tileError && (
                <div
                    role="alert"
                    className="flex items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 text-xs text-amber-950"
                >
                    地図を読み込めませんでした。
                    <button
                        type="button"
                        className="min-h-11 shrink-0 underline"
                        onClick={() => {
                            setFailedTiles(new Set());
                            setLocationError('');
                            setTileRevision((n) => n + 1);
                        }}
                    >
                        再読み込み
                    </button>
                </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-2 text-xs leading-5">
                <span role="status" className={hasCoordinates ? 'text-[#21664e]' : 'text-amber-900'}>
                    {hasCoordinates
                        ? pendingQuery
                            ? 'ピンは未変更'
                            : pinNotice || '位置を設定済み'
                        : '位置を指定してください'}
                </span>
                {hasCoordinates && (
                    <button
                        type="button"
                        onClick={moveToCurrentPin}
                        disabled={disabled}
                        className="flex min-h-11 items-center gap-1 font-semibold text-slate-700 hover:underline"
                    >
                        <BookingIcon name="pin" className="size-4" />
                        ピンの位置に戻る
                    </button>
                )}
            </div>
            <p className="text-xs font-normal leading-5 text-slate-600">ドラッグで移動、タップで出発地点を指定。</p>
        </div>
    );
}

function slotDraftMatchesSlot(draft: SlotDraft, slot: TherapistAvailabilitySlotRecord): boolean {
    return (
        draft.public_id === slot.public_id &&
        draft.start_at === toDateTimeLocalValue(slot.start_at) &&
        draft.end_at === toDateTimeLocalValue(slot.end_at) &&
        draft.status === (slot.status === 'hidden' ? 'hidden' : 'published') &&
        draft.dispatch_base_type === slot.dispatch_base_type &&
        draft.custom_dispatch_base_label === (slot.custom_dispatch_base?.label ?? '') &&
        draft.custom_dispatch_base_lat ===
            (slot.custom_dispatch_base?.lat != null ? String(slot.custom_dispatch_base.lat) : '') &&
        draft.custom_dispatch_base_lng ===
            (slot.custom_dispatch_base?.lng != null ? String(slot.custom_dispatch_base.lng) : '') &&
        draft.custom_dispatch_base_accuracy_m ===
            (slot.custom_dispatch_base?.accuracy_m != null ? String(slot.custom_dispatch_base.accuracy_m) : '')
    );
}

function createEmptySlotDraft(dateKey = todayDateValue()): SlotDraft {
    const defaultStart =
        dateKey === todayDateValue()
            ? buildCurrentJstDateTimeLocalValue(new Date(Math.ceil((Date.now() + 3600000) / 900000) * 900000))
            : `${dateKey}T18:00`;
    const defaultEnd = addMinutesToLocalValue(defaultStart, MIN_SLOT_DURATION_MINUTES);

    return {
        public_id: null,
        start_at: defaultStart,
        end_at: defaultEnd,
        status: 'published',
        dispatch_base_type: 'default',
        custom_dispatch_base_label: '',
        custom_dispatch_base_lat: '',
        custom_dispatch_base_lng: '',
        custom_dispatch_base_accuracy_m: '',
    };
}

function createSlotDraft(slot?: TherapistAvailabilitySlotRecord | null): SlotDraft {
    if (!slot) {
        return createEmptySlotDraft();
    }

    return {
        public_id: slot.public_id,
        start_at: toDateTimeLocalValue(slot.start_at),
        end_at: toDateTimeLocalValue(slot.end_at),
        status: slot.status === 'hidden' ? 'hidden' : 'published',
        dispatch_base_type: slot.dispatch_base_type,
        custom_dispatch_base_label: slot.custom_dispatch_base?.label ?? '',
        custom_dispatch_base_lat: slot.custom_dispatch_base?.lat != null ? String(slot.custom_dispatch_base.lat) : '',
        custom_dispatch_base_lng: slot.custom_dispatch_base?.lng != null ? String(slot.custom_dispatch_base.lng) : '',
        custom_dispatch_base_accuracy_m:
            slot.custom_dispatch_base?.accuracy_m != null ? String(slot.custom_dispatch_base.accuracy_m) : '',
    };
}

type Slot = TherapistAvailabilitySlotRecord;
type Editor = 'edit' | 'copy' | 'base' | null;
const settingsEndpoint = '/me/therapist/scheduled-booking-settings';
const endpoint = '/me/therapist/availability-slots';
const times = Array.from(
    { length: 96 },
    (_, i) => String(Math.floor(i / 4)).padStart(2, '0') + ':' + String((i % 4) * 15).padStart(2, '0'),
);
const dateOf = (value: string) => value.slice(0, 10);
const shiftDate = (value: string, days: number) => addDaysToDateKey(dateOf(value), days) + value.slice(10);
const earlyMorningTimes = times.filter((time) => time <= '06:00');

function SlotDateTimeFields({
    label,
    value,
    minDate,
    start,
    onChange,
}: {
    label: '開始' | '終了';
    value: string;
    minDate: string;
    start?: string;
    onChange: (value: string) => void;
}) {
    const date = dateOf(value);
    const firstDay = start ? dateOf(start) : date;
    const nextDay = addDaysToDateKey(firstDay, 1);
    const earliest = start ? addMinutesToLocalValue(start, MIN_SLOT_DURATION_MINUTES) : '';
    // Keep the date in each option so 00:00 and the following midnight are distinct.
    const options = (day: string, choices: string[]) =>
        choices.map((time) => {
            const at = day + 'T' + time;
            if (at < earliest && at !== value) return null;
            return (
                <option key={at} value={at}>
                    {day === nextDay ? '翌 ' + time : time}
                </option>
            );
        });

    return (
        <div className="grid grid-cols-2 gap-3">
            <label className="min-w-0">
                {label}日
                <span className="relative mt-1.5 flex h-12 min-w-0 items-center justify-between gap-1 overflow-hidden rounded-xl border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-900 focus-within:ring-2 focus-within:ring-emerald-700">
                    <span aria-hidden="true" className="whitespace-nowrap tabular-nums">
                        {date.replaceAll('-', '/')}
                    </span>
                    <BookingIcon name="calendar" className="size-4 text-slate-600" />
                    <input
                        type="date"
                        aria-label={label + '日'}
                        value={date}
                        min={minDate}
                        className="absolute inset-0 size-full min-w-0 max-w-full cursor-pointer bg-white opacity-0 focus-visible:opacity-100"
                        onClick={(event) => {
                            try {
                                event.currentTarget.showPicker?.();
                            } catch {
                                // Browsers without showPicker still open their native date control.
                            }
                        }}
                        onChange={(event) => {
                            if (event.target.value) onChange(event.target.value + value.slice(10));
                        }}
                    />
                </span>
            </label>
            <label className="min-w-0">
                {label}時刻
                <AvailabilitySelect
                    aria-label={label + '時刻'}
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                >
                    {date > nextDay ? (
                        options(date, times)
                    ) : (
                        <>
                            {options(firstDay, times)}
                            {options(nextDay, start ? times : earlyMorningTimes)}
                        </>
                    )}
                </AvailabilitySelect>
            </label>
        </div>
    );
}

function period(draft: SlotDraft) {
    return (
        draft.start_at.slice(11) +
        ' 〜 ' +
        (dateOf(draft.start_at) === dateOf(draft.end_at) ? '' : dayLabel(dateOf(draft.end_at)) + ' ') +
        draft.end_at.slice(11)
    );
}
function slotArea(d: SlotDraft, baseLabel?: string | null) {
    return d.dispatch_base_type === 'default'
        ? normalizeAreaLabel(baseLabel, '基本拠点周辺')
        : normalizeAreaLabel(d.custom_dispatch_base_label, '枠専用拠点周辺');
}

function toPayload(d: SlotDraft) {
    return {
        start_at: fromDateTimeLocalValue(d.start_at),
        end_at: fromDateTimeLocalValue(d.end_at),
        status: d.status,
        dispatch_base_type: d.dispatch_base_type,
        ...(d.dispatch_base_type === 'custom'
            ? {
                  custom_dispatch_base: {
                      label: d.custom_dispatch_base_label.trim() || null,
                      lat: Number(d.custom_dispatch_base_lat),
                      lng: Number(d.custom_dispatch_base_lng),
                      accuracy_m: d.custom_dispatch_base_accuracy_m ? Number(d.custom_dispatch_base_accuracy_m) : null,
                  },
              }
            : {}),
    };
}
function problem(d: SlotDraft, slots: Slot[], hasBase: boolean, savedLabel?: string | null) {
    const from = parseJstDateTimeLocalInput(d.start_at),
        to = parseJstDateTimeLocalInput(d.end_at);
    if (!from || !to) return '開始と終了の日時を選択してください。';
    if (from.getTime() <= Date.now()) return 'これからの時間を選んでください。';
    if (to.getTime() - from.getTime() < 3600000) return '終了は開始の60分後以降を指定してください。';
    if (
        slots.some(
            (s) =>
                s.public_id !== d.public_id &&
                Date.parse(s.start_at) < to.getTime() &&
                Date.parse(s.end_at) > from.getTime(),
        )
    )
        return '登録済みの枠と重なっています。';
    if (d.dispatch_base_type === 'default' && !hasBase) return '基本拠点を設定するか、この枠の拠点を指定してください。';
    if (d.dispatch_base_type === 'custom' && (!d.custom_dispatch_base_lat || !d.custom_dispatch_base_lng))
        return '地図でこの枠の拠点を指定してください。';
    if (Array.from(slotArea(d, savedLabel)).length > 120)
        return '公開エリアが120文字以内になるように拠点の名前を短くしてください。';
    return null;
}
function Sheet({
    title,
    close,
    busy,
    children,
    actions,
    error,
}: {
    title: string;
    close: () => void;
    busy: boolean;
    children: ReactNode;
    actions?: ReactNode;
    error: string;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const el = dialog.current!;
        const prev = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        el.showModal();
        const viewport = window.visualViewport;
        function resize() {
            if (!viewport) return;
            el.style.top = viewport.offsetTop + 'px';
            el.style.height = viewport.height + 'px';
            el.style.bottom = 'auto';
        }
        resize();
        viewport?.addEventListener('resize', resize);
        viewport?.addEventListener('scroll', resize);
        return () => {
            viewport?.removeEventListener('resize', resize);
            viewport?.removeEventListener('scroll', resize);
            el.close();
            document.body.style.overflow = prev;
        };
    }, []);
    return (
        <dialog
            ref={dialog}
            aria-label={title}
            onCancel={(e) => {
                e.preventDefault();
                if (!busy) close();
            }}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-[#17202b] backdrop:bg-slate-950/45 open:flex open:items-end open:justify-center sm:open:items-center sm:p-5"
        >
            <div className="flex max-h-[94%] w-full max-w-[530px] flex-col rounded-t-3xl bg-white sm:rounded-3xl">
                <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-5 py-2">
                    <h2 className="text-lg font-bold">{title}</h2>
                    <button
                        type="button"
                        disabled={busy}
                        onClick={close}
                        className="min-h-11 text-sm font-semibold text-slate-600"
                    >
                        閉じる
                    </button>
                </header>
                <div className="min-h-0 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
                    <fieldset className="min-w-0 space-y-5" disabled={busy}>
                        {children}
                    </fieldset>
                </div>
                <footer className="shrink-0 space-y-2 border-t border-slate-200 px-4 pt-3 pb-[calc(0.85rem+env(safe-area-inset-bottom))]">
                    {error && (
                        <p role="alert" className="text-sm font-medium text-red-700">
                            {error}
                        </p>
                    )}
                    {actions}
                </footer>
            </div>
        </dialog>
    );
}
function Visibility({ status, onChange }: { status: SlotDraft['status']; onChange: (s: SlotDraft['status']) => void }) {
    return (
        <fieldset>
            <legend className="mb-2 text-sm font-bold">公開設定</legend>
            <div className="grid grid-cols-2 gap-2">
                {(['published', 'hidden'] as const).map((x) => (
                    <button
                        type="button"
                        key={x}
                        aria-pressed={status === x}
                        onClick={() => onChange(x)}
                        className={option(status === x)}
                    >
                        {x === 'published' ? '公開する' : '非公開で保存'}
                    </button>
                ))}
            </div>
        </fieldset>
    );
}
function option(active: boolean) {
    return `min-h-11 rounded-xl border px-2 text-sm font-semibold ${active ? 'border-[#21664e] bg-[#e9f6ef] text-[#18533f] ring-1 ring-[#21664e]' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`;
}

function confirmDiscardBase() {
    return window.confirm('保存していない拠点と受付条件の変更を破棄しますか？');
}

function validMinutes(input: string, max: number) {
    const value = Number(input);
    return Number.isInteger(value) && value >= 15 && value <= max;
}

interface TherapistAvailabilityPageProps {
    tab?: 'availability' | 'bases';
}

export function TherapistAvailabilityPage({ tab = 'availability' }: TherapistAvailabilityPageProps) {
    const location = useLocation();
    const travelRequest = location.state?.travelRequest as
        | { id: string; prefecture: string; search: string; query?: string }
        | undefined;
    const { token } = useAuth();
    const { showError, showSuccess } = useToast();
    const isBaseTab = tab === 'bases';
    const [bookingSetting, setBookingSetting] = useState<TherapistBookingSettingRecord | null>(null);
    const [availabilitySlots, setAvailabilitySlots] = useState<TherapistAvailabilitySlotRecord[]>([]);
    const [leadTimeMinutes, setLeadTimeMinutes] = useState('60');
    const [travelMode, setTravelMode] = useState<TherapistBookingSettingRecord['travel_mode']>('walking');
    const [maxTravelMinutes, setMaxTravelMinutes] = useState('120');
    const [baseLabel, setBaseLabel] = useState('');
    const [baseLat, setBaseLat] = useState('');
    const [baseLng, setBaseLng] = useState('');
    const [baseAccuracy, setBaseAccuracy] = useState('');
    const [slotDraft, setSlotDraft] = useState<SlotDraft>(() => createEmptySlotDraft());
    const [calendarAnchorDate, setCalendarAnchorDate] = useState(todayDateValue);
    const [selectedCalendarDate, setSelectedCalendarDate] = useState(todayDateValue);
    const [isLoading, setIsLoading] = useState(true);
    const [isSavingSetting, setIsSavingSetting] = useState(false);
    const [isSavingSlot, setIsSavingSlot] = useState(false);
    const [locating, setLocating] = useState(false);
    const [pendingSearch, setPendingSearch] = useState(false);

    const [favoriteNotificationSummary, setFavoriteNotificationSummary] = useState<FavoriteNotificationSummary>({
        recipient_count: 0,
        published_slot_count: 0,
    });
    const [isNotifyingFavorites, setIsNotifyingFavorites] = useState(false);

    usePageTitle(isBaseTab ? '拠点設定' : '空き枠管理');

    const loadData = useCallback(async () => {
        if (!token) {
            return;
        }

        const [settingPayload, slotsPayload, favoriteSummaryPayload] = await Promise.all([
            apiRequest<ApiEnvelope<TherapistBookingSettingRecord>>(settingsEndpoint, { token }),
            isBaseTab ? null : apiRequest<ApiEnvelope<TherapistAvailabilitySlotRecord[]>>(endpoint, { token }),
            isBaseTab
                ? null
                : apiRequest<ApiEnvelope<FavoriteNotificationSummary>>(endpoint + '/favorite-notification-summary', {
                      token,
                  }),
        ]);

        applySettings(unwrapData(settingPayload));
        if (slotsPayload) setAvailabilitySlots(unwrapData(slotsPayload));
        if (favoriteSummaryPayload) setFavoriteNotificationSummary(unwrapData(favoriteSummaryPayload));
    }, [token, isBaseTab]);

    function applySettings(nextSetting: TherapistBookingSettingRecord) {
        setBookingSetting(nextSetting);
        resetSettings(nextSetting);
    }

    function resetSettings(nextSetting: TherapistBookingSettingRecord) {
        setLeadTimeMinutes(String(nextSetting.booking_request_lead_time_minutes));
        setTravelMode(nextSetting.travel_mode);
        setMaxTravelMinutes(String(nextSetting.max_travel_minutes));
        setBaseLabel(nextSetting.scheduled_base_location?.label ?? '');
        setBaseLat(
            nextSetting.scheduled_base_location?.lat != null ? String(nextSetting.scheduled_base_location.lat) : '',
        );
        setBaseLng(
            nextSetting.scheduled_base_location?.lng != null ? String(nextSetting.scheduled_base_location.lng) : '',
        );
        setBaseAccuracy(
            nextSetting.scheduled_base_location?.accuracy_m != null
                ? String(nextSetting.scheduled_base_location.accuracy_m)
                : '',
        );
    }

    const [editor, setEditor] = useState<Editor>(null);
    const [resume, setResume] = useState<Editor>(null);
    const [extra, setExtra] = useState<string[]>([]);
    const [copyIds, setCopyIds] = useState<string[]>([]);
    const [copyStatus, setCopyStatus] = useState<SlotDraft['status']>('hidden');
    const [error, setError] = useState('');
    const [loadError, setLoadError] = useState(false);
    const [published, setPublished] = useState(false);
    const busy = isSavingSlot || isSavingSetting || locating || isNotifyingFavorites;
    const hasBase = !!bookingSetting?.has_scheduled_base_location;
    const savedBase = bookingSetting?.scheduled_base_location;
    const baseDirty =
        !!bookingSetting &&
        ((savedBase?.label ?? '').trim() !== baseLabel.trim() ||
            (savedBase?.lat ?? null) !== parseCoordinateValue(baseLat) ||
            (savedBase?.lng ?? null) !== parseCoordinateValue(baseLng) ||
            (savedBase?.accuracy_m ?? null) !== parseCoordinateValue(baseAccuracy) ||
            bookingSetting.travel_mode !== travelMode ||
            bookingSetting.max_travel_minutes !== Number(maxTravelMinutes) ||
            bookingSetting.booking_request_lead_time_minutes !== Number(leadTimeMinutes));
    usePageLeaveWarning((isBaseTab || editor === 'base') && baseDirty, isSavingSetting, confirmDiscardBase);
    const invalidTravel = !validMinutes(maxTravelMinutes, 240);
    const invalidLead = !validMinutes(leadTimeMinutes, 10080);
    const areaPreview = normalizeAreaLabel(baseLabel, '基本拠点周辺');
    const areaTooLong = Array.from(areaPreview).length > 120;
    const baseIssue = pendingSearch
        ? '検索候補を選ぶか、検索をやめてください。'
        : !baseLat || !baseLng
          ? '出発地点を指定してください。'
          : areaTooLong
            ? '公開エリアが120文字以内になるように名前を短くしてください。'
            : invalidTravel || invalidLead
              ? '移動上限と受付締切の入力を確認してください。'
              : '';
    async function reload() {
        try {
            await loadData();
            setLoadError(false);
        } catch {
            setLoadError(true);
        } finally {
            setIsLoading(false);
        }
    }
    useEffect(() => {
        void reload();
    }, [loadData]);
    const day = selectedCalendarDate;
    const today = todayDateValue();
    const daySlots = useMemo(
        () =>
            availabilitySlots.map((slot) => ({
                slot,
                from: toDateTimeLocalValue(slot.start_at),
                to: toDateTimeLocalValue(slot.end_at),
            })),
        [availabilitySlots],
    );
    const priorWeek = addDaysToDateKey(calendarAnchorDate, -7);
    const followingWeek = addDaysToDateKey(calendarAnchorDate, 7);
    const byDay = (key: string) =>
        daySlots.filter((s) => dateOf(s.from) <= key && s.to > key + 'T00:00').map((s) => s.slot);
    const weekSlots = daySlots.filter((s) => dateOf(s.from) < followingWeek && s.to > calendarAnchorDate + 'T00:00');
    const current = byDay(day);
    const existing = availabilitySlots.find((s) => s.public_id === slotDraft.public_id);
    const nextArea = slotArea(slotDraft, savedBase?.label);
    const areaChanged = !!existing && nextArea !== existing.dispatch_area_label;
    const slotProblem = (draft: SlotDraft) => problem(draft, availabilitySlots, hasBase, savedBase?.label);
    const draftDate = dateOf(slotDraft.start_at);
    const minutes = durationMinutesBetweenLocalValues(slotDraft.start_at, slotDraft.end_at);
    const copies = daySlots
        .filter((s) => dateOf(s.from) >= priorWeek && dateOf(s.from) < calendarAnchorDate)
        .map(({ slot }) => {
            const d = createSlotDraft(slot);
            const draft = {
                ...d,
                public_id: null,
                status: copyStatus,
                start_at: shiftDate(d.start_at, 7),
                end_at: shiftDate(d.end_at, 7),
            };
            return { slot, draft, issue: slotProblem(draft) };
        });
    const drafts =
        editor === 'copy'
            ? copies.filter((x) => copyIds.includes(x.slot.public_id)).map((x) => x.draft)
            : [
                  slotDraft,
                  ...extra
                      .filter((d) => d !== draftDate)
                      .sort()
                      .map((d) => {
                          const start_at = d + slotDraft.start_at.slice(10);
                          return { ...slotDraft, start_at, end_at: addMinutesToLocalValue(start_at, minutes) };
                      }),
              ];
    const invalid = drafts.find(slotProblem);
    const clashes = drafts.some((d, i) =>
        drafts.slice(0, i).some((other) => d.start_at < other.end_at && d.end_at > other.start_at),
    );
    const issue =
        editor === 'edit' && slotDraft.dispatch_base_type === 'custom' && pendingSearch
            ? '検索候補を選ぶか、検索をやめてください。'
            : invalid
              ? (drafts.length > 1 ? dayLabel(dateOf(invalid.start_at)) + ' ' : '') + slotProblem(invalid)
              : clashes
                ? '選んだ枠どうしが重なっています。'
                : '';
    function changeDay(date: string, start: string) {
        setSelectedCalendarDate(date);
        setCalendarAnchorDate(start);
        setPublished(false);
    }
    function begin(slot?: Slot, time?: string) {
        let d = slot ? createSlotDraft(slot) : createEmptySlotDraft(day);
        if (!slot && !time && problem(d, availabilitySlots, true)) {
            const preferred = quick.find((t) => t >= '09:00') ?? quick[0];
            if (preferred) time = preferred;
        }
        if (time) {
            const start_at = day + 'T' + time;
            d = { ...d, start_at, end_at: addMinutesToLocalValue(start_at, 60) };
        }
        setExtra([]);
        setError('');
        setSlotDraft(d);
        setEditor('edit');
    }
    function openBase() {
        if (bookingSetting) resetSettings(bookingSetting);
        setResume(editor);
        setError('');
        setEditor('base');
    }
    function close() {
        if (editor === 'base') {
            if (baseDirty && !confirmDiscardBase()) return;
            if (bookingSetting) resetSettings(bookingSetting);
        }
        setEditor(editor === 'base' ? resume : null);
        setError('');
    }
    function adjustStart(start_at: string) {
        setSlotDraft({ ...slotDraft, start_at, end_at: addMinutesToLocalValue(start_at, Math.max(60, minutes)) });
        if (dateOf(start_at) !== draftDate) setExtra([]);
    }
    async function save() {
        if (!token || busy || issue || !drafts.length) return;
        const visibility = drafts[0].status;
        if (
            drafts.length > 1 &&
            !window.confirm(
                drafts.length + '件の空き枠を' + (visibility === 'published' ? '公開' : '非公開で保存') + 'しますか？',
            )
        )
            return;
        setIsSavingSlot(true);
        setError('');
        try {
            const id = drafts[0].public_id;
            const batch = drafts.length > 1;
            await apiRequest(endpoint + (id ? '/' + id : batch ? '/batch' : ''), {
                token,
                method: id ? 'PATCH' : 'POST',
                // PATCH otherwise keeps the old area when the base name is cleared.
                body: batch
                    ? { slots: drafts.map(toPayload) }
                    : {
                          ...toPayload(drafts[0]),
                          ...(id && areaChanged ? { dispatch_area_label: nextArea } : {}),
                      },
            });
            const first = dateOf(drafts[0].start_at);
            window.scrollTo({ top: 0, behavior: 'instant' });
            changeDay(
                first,
                first >= calendarAnchorDate && first < addDaysToDateKey(calendarAnchorDate, 7)
                    ? calendarAnchorDate
                    : first,
            );
            setEditor(null);
            setPublished(visibility === 'published');
            showSuccess(
                id
                    ? '空き枠を更新しました。'
                    : drafts.length +
                          '件の空き枠を' +
                          (visibility === 'published' ? '公開しました。' : '非公開で保存しました。'),
            );
            await reload();
        } catch (e) {
            setError(
                e instanceof ApiError && e.status === 409
                    ? '予約がある枠は変更できません。'
                    : e instanceof ApiError && e.status === 422
                      ? '時刻・拠点・他の枠との重なりを確認してください。'
                      : '保存を確認できません。再読み込みしてください。',
            );
        } finally {
            setIsSavingSlot(false);
        }
    }
    async function remove(slot: Slot) {
        if (!token || busy || !window.confirm(formatDateTime(slot.start_at) + ' の空き枠を削除しますか？')) return;
        setIsSavingSlot(true);
        try {
            await apiRequest(endpoint + '/' + slot.public_id, { method: 'DELETE', token });
            setEditor(null);
            setPublished(false);
            showSuccess('空き枠を削除しました。');
            await reload();
        } catch {
            setError('削除できませんでした。予約の有無をご確認ください。');
        } finally {
            setIsSavingSlot(false);
        }
    }
    async function handleSettingsSave(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();

        if (!token || busy || !baseDirty || baseIssue) return;
        setError('');
        setIsSavingSetting(true);

        try {
            const saved = await apiRequest<ApiEnvelope<TherapistBookingSettingRecord>>(settingsEndpoint, {
                method: 'PUT',
                token,
                body: {
                    booking_request_lead_time_minutes: Number(leadTimeMinutes),
                    travel_mode: travelMode,
                    max_travel_minutes: Number(maxTravelMinutes),
                    scheduled_base_location: {
                        label: baseLabel.trim() || null,
                        lat: Number(baseLat),
                        lng: Number(baseLng),
                        accuracy_m: baseAccuracy ? Number(baseAccuracy) : null,
                    },
                },
            });

            applySettings(unwrapData(saved));
            if (!isBaseTab) setEditor(resume);
            showSuccess('拠点と受付条件を保存しました。');
        } catch (requestError) {
            setError(
                requestError instanceof ApiError && /[ぁ-んァ-ヶ一-龠]/.test(requestError.message)
                    ? requestError.message
                    : '拠点を保存できませんでした。入力内容を確認して、もう一度お試しください。',
            );
        } finally {
            setIsSavingSetting(false);
        }
    }

    async function handleNotifyFavorites() {
        if (!token || isNotifyingFavorites) {
            return;
        }

        if (
            !window.confirm(
                'お気に入り登録者' +
                    favoriteNotificationSummary.recipient_count +
                    '人に、現在公開中の空き枠を通知しますか？',
            )
        )
            return;
        setIsNotifyingFavorites(true);

        try {
            const payload = await apiRequest<ApiEnvelope<{ sent_count: number; recipient_count: number }>>(
                '/me/therapist/availability-slots/notify-favorites',
                {
                    method: 'POST',
                    token,
                },
            );
            const result = unwrapData(payload);

            await reload();
            setPublished(false);
            showSuccess(`お気に入り登録者${result.sent_count}人に空き枠通知を送信しました。`);
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : 'お気に入り登録者への通知送信に失敗しました。';

            showError(message);
        } finally {
            setIsNotifyingFavorites(false);
        }
    }

    const positionChanged = hasBase && (savedBase?.lat !== Number(baseLat) || savedBase?.lng !== Number(baseLng));
    const baseSection = isBaseTab ? panelClass + ' space-y-4 p-4 sm:p-5' : 'space-y-4';
    const baseForm = (
        <form
            id="base-form"
            onSubmit={handleSettingsSave}
            onChange={() => setError('')}
            className="text-sm font-semibold [&_input]:scroll-my-32 [&_select]:scroll-my-32"
        >
            <fieldset disabled={busy} className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
                <section className={baseSection}>
                    <LocationPreviewEditor
                        label="基本拠点"
                        latValue={baseLat}
                        lngValue={baseLng}
                        locating={locating}
                        setLocating={setLocating}
                        onPendingSearch={setPendingSearch}
                        onPositionChange={(lat, lng, accuracy) => {
                            setError('');
                            setBaseLat(lat);
                            setBaseLng(lng);
                            setBaseAccuracy(accuracy);
                        }}
                        searchToken={token}
                        disabled={busy}
                    />
                    <label className="block border-t border-slate-100 pt-4">
                        基本拠点の名前
                        <span className="ml-2 text-xs font-medium text-slate-500">任意</span>
                        <input
                            maxLength={120}
                            className={fieldClass}
                            value={baseLabel}
                            onChange={(e) => setBaseLabel(e.target.value)}
                            placeholder="例　新宿駅"
                            aria-describedby="area-preview"
                        />
                    </label>
                    <div id="area-preview" className="rounded-xl bg-[#eff7f3] px-3 py-2.5 text-[#184d3c]">
                        <p className="flex flex-wrap items-baseline gap-x-3">
                            <span className="text-xs">新しい空き枠の公開エリア</span>
                            <strong>{areaPreview}</strong>
                        </p>
                        {positionChanged && savedBase?.label && baseLabel === savedBase.label && (
                            <p className="mt-1 text-xs font-bold leading-5 text-amber-900">
                                位置を変更しました。エリア名もご確認ください。
                            </p>
                        )}
                        <p className="mt-1 text-xs font-normal leading-5">
                            利用者に表示されます。番地や建物名は含めず、駅名や地名を入力してください。
                        </p>
                    </div>
                    {hasBase && normalizeAreaLabel(savedBase?.label, '基本拠点周辺') !== areaPreview && (
                        <p className="text-xs font-medium leading-5 text-amber-900">
                            登録済みの枠はエリア名が変わりません。変更するには空き枠管理で各枠を更新してください。
                        </p>
                    )}
                </section>
                <section className={baseSection + (isBaseTab ? '' : ' border-t border-slate-200 pt-4')}>
                    <h2 className="flex items-center gap-2 text-base font-bold">
                        <BookingIcon name="clock" className="size-5 text-[#21664e]" />
                        移動と受付条件
                    </h2>
                    <div className="grid grid-cols-[minmax(0,1fr)_7.5rem] gap-3 max-[359px]:grid-cols-1 sm:grid-cols-2">
                        <label className="min-w-0">
                            移動手段
                            <AvailabilitySelect
                                value={travelMode}
                                onChange={(e) =>
                                    setTravelMode(e.target.value as TherapistBookingSettingRecord['travel_mode'])
                                }
                            >
                                {TRAVEL_MODE_OPTIONS.map((x) => (
                                    <option key={x.value} value={x.value}>
                                        {x.label}
                                    </option>
                                ))}
                            </AvailabilitySelect>
                        </label>
                        <label>
                            移動上限（分）
                            <input
                                className={fieldClass}
                                type="number"
                                inputMode="numeric"
                                min={15}
                                max={240}
                                required
                                step={1}
                                aria-invalid={invalidTravel}
                                value={maxTravelMinutes}
                                onChange={(e) => setMaxTravelMinutes(e.target.value)}
                            />
                            <span
                                className={
                                    'mt-1 block text-xs font-normal ' +
                                    (invalidTravel ? 'text-red-700' : 'text-slate-600')
                                }
                            >
                                {invalidTravel ? '15〜240の整数を入力' : '15〜240分'}
                            </span>
                        </label>
                    </div>
                    <label className="block">
                        予約受付の締切
                        <span className="mt-1 flex items-center gap-2 font-medium">
                            開始の
                            <input
                                className={fieldClass + ' mt-0! flex-1'}
                                type="number"
                                inputMode="numeric"
                                required
                                min={15}
                                max={10080}
                                step={1}
                                aria-invalid={invalidLead}
                                value={leadTimeMinutes}
                                onChange={(e) => setLeadTimeMinutes(e.target.value)}
                            />
                            分前まで
                        </span>
                        <span
                            className={
                                'mt-1.5 block text-xs font-normal ' + (invalidLead ? 'text-red-700' : 'text-slate-600')
                            }
                        >
                            {invalidLead ? '15〜10,080の整数を入力してください。' : '15〜10,080分（7日前）'}
                        </span>
                    </label>
                </section>
            </fieldset>
        </form>
    );
    const baseSave = (
        <div className="space-y-2" aria-live="polite">
            {(error || baseIssue) && (
                <p className={'text-[13px] font-medium ' + (error ? 'text-red-700' : 'text-amber-900')}>
                    {error || baseIssue}
                </p>
            )}
            <button
                className={primaryButton + ' w-full'}
                type="submit"
                form="base-form"
                disabled={busy || !baseDirty || !!baseIssue}
            >
                {isSavingSetting ? '保存中…' : hasBase && !baseDirty ? '保存済み' : '基本拠点を保存'}
            </button>
        </div>
    );
    if (isBaseTab) {
        if (new URLSearchParams(location.search).get('support') === 'open') {
            return <Navigate to="/therapist/messages?tab=support" replace />;
        }
        return (
            <DashboardListLayout
                role="therapist"
                title="拠点設定"
                footer={!isLoading && !loadError ? baseSave : undefined}
                back={location.state?.fromSettings ? { to: '/therapist/settings', label: '各種設定' } : undefined}
                action={
                    <Link
                        to="/therapist/availability"
                        className="flex min-h-11 items-center gap-1 justify-self-end text-[#21664e] hover:underline"
                    >
                        <BookingIcon name="calendar" className="size-4" />
                        空き枠管理
                    </Link>
                }
            >
                {isLoading ? (
                    <p role="status" className="py-8 text-center text-slate-600">
                        拠点設定を読み込んでいます…
                    </p>
                ) : loadError ? (
                    <ListLoadError
                        retry={() => {
                            setIsLoading(true);
                            void reload();
                        }}
                    />
                ) : (
                    baseForm
                )}
            </DashboardListLayout>
        );
    }
    if (isLoading) return <LoadingScreen title="空き枠を読み込み中" message="スケジュールを確認しています。" />;
    if (loadError)
        return (
            <div className="min-h-screen bg-slate-50 p-6 text-slate-800">
                空き枠の取得に失敗しました。
                <button className={secondaryButton} onClick={() => void reload()}>
                    再読み込み
                </button>
            </div>
        );
    const quick = times.filter((time) => {
        if (!time.endsWith(':00')) return false;
        const start = day + 'T' + time;
        const end = addMinutesToLocalValue(start, 60);
        return (
            (parseJstDateTimeLocalInput(start)?.getTime() ?? 0) > Date.now() &&
            !daySlots.some((s) => s.from < end && s.to > start)
        );
    });
    const available = copies.filter((c) => !c.issue);
    const count = favoriteNotificationSummary.recipient_count;
    const saveButton = (
        <button
            type="button"
            className={primaryButton + ' w-full'}
            onClick={() => void save()}
            disabled={
                busy ||
                !!issue ||
                !drafts.length ||
                (editor === 'edit' && !!existing && !areaChanged && slotDraftMatchesSlot(slotDraft, existing))
            }
        >
            {isSavingSlot
                ? '保存中…'
                : editor === 'edit' && existing
                  ? slotDraft.status === 'hidden'
                      ? '非公開で更新'
                      : '公開して更新'
                  : drafts.length + '件を' + (drafts[0]?.status === 'published' ? '公開する' : '非公開で保存')}
        </button>
    );
    const notification = favoriteNotificationSummary.published_slot_count > 0 && (
        <section className={panelClass + ' p-4'}>
            <h2 className="flex items-center gap-2 text-sm font-bold">
                <BookingIcon name="bell" className="size-4" />
                {published ? '公開した空き枠をお知らせしますか？' : 'お気に入り登録者への通知'}
            </h2>
            <p className="mt-2 text-xs leading-5 text-slate-600">
                公開中の全{favoriteNotificationSummary.published_slot_count}枠が対象です。
                {count ? '通知対象は' + count + '人です。' : '現在、通知できる登録者はいません。'}
            </p>
            {count > 0 && (
                <button
                    className={secondaryButton + ' mt-3 w-full'}
                    disabled={busy}
                    onClick={() => void handleNotifyFavorites()}
                >
                    {isNotifyingFavorites ? '送信中…' : 'お知らせを送る'}
                </button>
            )}
        </section>
    );
    const width = 'mx-auto w-full max-w-[860px] px-3 sm:px-6';
    return (
        <main className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] pb-[calc(7rem+env(safe-area-inset-bottom))] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-20 border-b border-slate-200 bg-white">
                <div className={width + ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center'}>
                    <Link
                        className="flex min-h-11 items-center gap-1 text-[13px] font-semibold"
                        to="/therapist/dashboard"
                    >
                        <BookingIcon name="back" />
                        マイページ
                    </Link>
                    <h1 className="font-bold sm:text-lg">空き枠管理</h1>
                    <button
                        className="flex min-h-11 items-center gap-1 justify-self-end text-[13px] font-semibold"
                        onClick={openBase}
                    >
                        <BookingIcon name="pin" className="size-4" />
                        拠点設定
                    </button>
                </div>
            </header>
            <div className={width + ' space-y-4 pt-3 sm:pt-5'}>
                {travelRequest && (
                    <Link
                        state={{ travelQuery: travelRequest.query }}
                        to={'/therapist/travel-requests/' + encodeURIComponent(travelRequest.id) + travelRequest.search}
                        className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900"
                    >
                        <BookingIcon name="pin" className="size-4" />
                        {travelRequest.prefecture}の出張リクエストに戻る
                        <BookingIcon name="arrow" className="ml-auto size-4" />
                    </Link>
                )}
                <section className={panelClass}>
                    <AvailabilityWeek
                        selected={day}
                        start={calendarAnchorDate}
                        onChange={changeDay}
                        mark={(date) => {
                            const slots = byDay(date);
                            return {
                                text: slots.length ? slots.length + '枠' : '−',
                                active: slots.some((s) => s.status === 'published'),
                            };
                        }}
                    />
                    <div className="flex items-center justify-between gap-1 border-t border-slate-100 px-4 text-xs">
                        <span className="text-slate-500">
                            公開中 {weekSlots.filter((s) => s.slot.status === 'published').length}枠 ・ 非公開{' '}
                            {weekSlots.filter((s) => s.slot.status === 'hidden').length}枠
                        </span>
                        <button
                            className="flex min-h-11 items-center gap-1 font-bold text-[#21664e]"
                            onClick={() => {
                                setCopyStatus('hidden');
                                setCopyIds(available.map((c) => c.slot.public_id));
                                setError('');
                                setEditor('copy');
                            }}
                        >
                            <BookingIcon name="history" className="size-4" />
                            前週からコピー
                        </button>
                    </div>
                </section>
                {published && notification}
                {!hasBase && (
                    <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 pt-4 pb-2 text-sm">
                        <h2 className="font-bold">出発する拠点を設定しましょう</h2>
                        <p className="mt-1 text-xs leading-5 text-amber-950">
                            基本拠点と予約の受付締切を保存すると、空き枠ごとに出発場所を変更できます。
                        </p>
                        <button className="min-h-11 font-bold text-amber-900 underline" onClick={openBase}>
                            基本拠点を設定
                        </button>
                    </div>
                )}
                <section>
                    <div className="mb-2 flex min-h-9 items-center justify-between gap-2 px-1">
                        <h2 className="text-lg font-bold">{dayLabel(day)}の空き枠</h2>
                        <span className="text-xs font-semibold text-slate-500">{current.length}枠</span>
                    </div>
                    <div className={panelClass + ' divide-y divide-slate-100'}>
                        {current.map((slot) => {
                            const locked = slot.has_blocking_booking || Date.parse(slot.start_at) <= Date.now();
                            return (
                                <div key={slot.public_id} className="flex items-center gap-2 p-4">
                                    <span
                                        className={`h-14 w-1 shrink-0 rounded-full ${slot.status === 'published' ? 'bg-emerald-600' : 'bg-slate-300'}`}
                                    />
                                    <div className="min-w-0 flex-1 pl-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                            <span className="text-lg font-bold tabular-nums">
                                                {dateOf(toDateTimeLocalValue(slot.start_at)) !== day
                                                    ? dayLabel(dateOf(toDateTimeLocalValue(slot.start_at))) + ' '
                                                    : ''}
                                                {period(createSlotDraft(slot))}
                                            </span>
                                            <span
                                                className={`rounded-full px-2 py-1 text-[11px] font-bold ${slot.status === 'published' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600'}`}
                                            >
                                                {slotStatusLabel(slot.status)}
                                            </span>
                                        </div>
                                        <div className="mt-1 text-xs text-slate-600">
                                            {slot.dispatch_area_label || slotBaseLabel(slot, bookingSetting)}
                                            {slot.has_blocking_booking
                                                ? ' ・ 予約あり（変更不可）'
                                                : locked
                                                  ? ' ・ 開始済み'
                                                  : ''}
                                        </div>
                                    </div>
                                    {!locked && (
                                        <button
                                            className={secondaryButton}
                                            aria-label={formatTime(slot.start_at) + ' の枠を編集'}
                                            onClick={() => begin(slot)}
                                        >
                                            編集
                                        </button>
                                    )}
                                </div>
                            );
                        })}
                        {!current.length && (
                            <div className="px-3 py-5 text-center text-sm font-semibold text-slate-600">
                                この日の空き枠はありません
                            </div>
                        )}
                        {day >= today && quick.length > 0 && (
                            <div className="p-4">
                                <p className="mb-3 text-xs font-semibold text-slate-600">
                                    開始時刻から追加 <span className="font-normal">（あとで調整できます）</span>
                                </p>
                                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                                    {quick.map((t) => (
                                        <button
                                            key={t}
                                            onClick={() => begin(undefined, t)}
                                            className="min-h-11 rounded-xl border border-[#c9e3d7] bg-[#f3faf6] text-sm font-bold text-[#21664e] tabular-nums hover:bg-emerald-100"
                                        >
                                            {t}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </section>
                {!published && notification}
            </div>
            <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
                <div className={width + ' flex items-center justify-between gap-3'}>
                    <div className="min-w-0">
                        <p className="truncate text-sm font-bold">{dayLabel(day)}</p>
                        <p className="truncate text-xs text-slate-500">
                            {hasBase
                                ? leadTimeLabel(Number(bookingSetting?.booking_request_lead_time_minutes)) + '受付'
                                : '基本拠点未設定'}
                        </p>
                    </div>
                    <button
                        type="button"
                        className={primaryButton + ' shrink-0 sm:min-w-56'}
                        disabled={busy || day < today}
                        onClick={() => begin()}
                    >
                        ＋ 空き枠を追加
                    </button>
                </div>
            </div>
            {editor === 'base' && (
                <Sheet title="基本拠点・受付設定" close={close} busy={busy} error="" actions={baseSave}>
                    {baseForm}
                </Sheet>
            )}

            {editor === 'copy' && (
                <Sheet
                    title="前週からコピー"
                    close={close}
                    busy={busy}
                    error={error || issue}
                    actions={copies.length ? saveButton : null}
                >
                    <p className="text-sm leading-6 text-slate-600">
                        {dayLabel(addDaysToDateKey(calendarAnchorDate, -7))}
                        から7日間の枠を、同じ曜日・時刻に追加します。予約情報はコピーされません。
                    </p>
                    {copies.length === 0 ? (
                        <p className="rounded-xl bg-slate-50 p-4 text-sm">前週にコピーできる枠がありません。</p>
                    ) : (
                        <>
                            <Visibility status={copyStatus} onChange={setCopyStatus} />
                            <div>
                                <div className="flex items-center justify-between text-sm font-bold">
                                    追加先（{copyIds.length}件）
                                    <button
                                        type="button"
                                        disabled={!available.length}
                                        className="min-h-11 text-[#21664e]"
                                        onClick={() =>
                                            setCopyIds(
                                                copyIds.length === available.length
                                                    ? []
                                                    : available.map((c) => c.slot.public_id),
                                            )
                                        }
                                    >
                                        {copyIds.length === available.length ? 'すべて解除' : 'すべて選択'}
                                    </button>
                                </div>
                                {copies.map(({ slot, draft, issue }) => (
                                    <label
                                        key={slot.public_id}
                                        className="flex items-center gap-3 border-t border-slate-100 py-3"
                                    >
                                        <input
                                            type="checkbox"
                                            className="size-5 accent-[#21664e]"
                                            disabled={!!issue}
                                            checked={copyIds.includes(slot.public_id)}
                                            onChange={(e) =>
                                                setCopyIds(
                                                    e.target.checked
                                                        ? [...copyIds, slot.public_id]
                                                        : copyIds.filter((id) => id !== slot.public_id),
                                                )
                                            }
                                        />
                                        <span className="text-sm font-bold">
                                            {dayLabel(dateOf(draft.start_at))}　{period(draft)}
                                            <span className="mt-1 block text-xs font-normal text-slate-600">
                                                {slot.dispatch_base_type === 'default' ? '基本拠点' : '枠専用'} ・{' '}
                                                {slotBaseLabel(slot, bookingSetting)}
                                            </span>
                                            {issue && <span className="block text-xs text-red-700">{issue}</span>}
                                        </span>
                                    </label>
                                ))}
                            </div>
                        </>
                    )}
                </Sheet>
            )}
            {editor === 'edit' && (
                <Sheet
                    busy={busy}
                    title={existing ? '空き枠を編集' : '空き枠を追加'}
                    error={error || issue}
                    close={close}
                    actions={
                        <div className="flex gap-2">
                            {existing && (
                                <button
                                    className={secondaryButton + ' shrink-0 text-red-700'}
                                    disabled={busy}
                                    onClick={() => void remove(existing)}
                                >
                                    削除
                                </button>
                            )}
                            {saveButton}
                        </div>
                    }
                >
                    <div className="space-y-3 text-sm font-bold">
                        <SlotDateTimeFields
                            label="開始"
                            minDate={today}
                            value={slotDraft.start_at}
                            onChange={adjustStart}
                        />
                        <SlotDateTimeFields
                            label="終了"
                            minDate={draftDate}
                            start={slotDraft.start_at}
                            value={slotDraft.end_at}
                            onChange={(end_at) => setSlotDraft({ ...slotDraft, end_at })}
                        />
                    </div>
                    <div>
                        <p className="mb-2 flex flex-wrap items-center gap-2 text-sm font-bold">
                            <span>枠の長さ</span>
                            <span className="text-[#21664e]">{minutes > 0 ? durationLabel(minutes) : '−'}</span>
                        </p>
                        <div className="grid grid-cols-4 gap-2">
                            {[60, 120, 180, 240].map((m) => (
                                <button
                                    key={m}
                                    type="button"
                                    className={option(minutes === m)}
                                    onClick={() =>
                                        setSlotDraft({
                                            ...slotDraft,
                                            end_at: addMinutesToLocalValue(slotDraft.start_at, m),
                                        })
                                    }
                                >
                                    {m / 60}時間
                                </button>
                            ))}
                        </div>
                        <p className="mt-2 text-xs text-slate-500">
                            15分単位・最短60分。「翌」を選ぶと日付も変わります。
                        </p>
                    </div>
                    {!existing && (
                        <details open={extra.length > 0 || undefined}>
                            <summary className="cursor-pointer py-3 text-sm font-semibold text-[#21664e]">
                                同じ時間をほかの日にも追加 {extra.length ? '（＋' + extra.length + '日）' : ''}
                            </summary>
                            <div className="grid grid-cols-3 gap-2">
                                {Array.from({ length: 6 }, (_, i) => addDaysToDateKey(draftDate, i + 1)).map((d) => (
                                    <button
                                        type="button"
                                        className={option(extra.includes(d))}
                                        key={d}
                                        aria-pressed={extra.includes(d)}
                                        onClick={() =>
                                            setExtra(extra.includes(d) ? extra.filter((x) => x !== d) : [...extra, d])
                                        }
                                    >
                                        {dayLabel(d)}
                                    </button>
                                ))}
                            </div>
                        </details>
                    )}
                    <Visibility
                        status={slotDraft.status}
                        onChange={(status) => setSlotDraft({ ...slotDraft, status })}
                    />
                    <div>
                        <h3 className="mb-2 text-sm font-bold">出発する拠点</h3>
                        <div className="grid grid-cols-2 gap-2">
                            {(['default', 'custom'] as const).map((x) => (
                                <button
                                    type="button"
                                    key={x}
                                    aria-pressed={slotDraft.dispatch_base_type === x}
                                    onClick={() => setSlotDraft({ ...slotDraft, dispatch_base_type: x })}
                                    className={option(slotDraft.dispatch_base_type === x)}
                                >
                                    {x === 'default' ? '基本拠点' : 'この枠だけ指定'}
                                </button>
                            ))}
                        </div>
                    </div>
                    {slotDraft.dispatch_base_type === 'default' ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                            <span>
                                {hasBase ? bookingSetting?.scheduled_base_location?.label || '基本拠点' : '未設定'}
                            </span>
                            <button onClick={openBase} className={secondaryButton}>
                                {hasBase ? '設定を変更' : '基本拠点を設定'}
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-3 border-t border-slate-200 pt-3">
                            <LocationPreviewEditor
                                label="枠専用拠点"
                                latValue={slotDraft.custom_dispatch_base_lat}
                                lngValue={slotDraft.custom_dispatch_base_lng}
                                locating={locating}
                                setLocating={setLocating}
                                onPendingSearch={setPendingSearch}
                                onPositionChange={(lat, lng, accuracy) =>
                                    setSlotDraft((current) => ({
                                        ...current,
                                        custom_dispatch_base_lat: lat,
                                        custom_dispatch_base_lng: lng,
                                        custom_dispatch_base_accuracy_m: accuracy,
                                    }))
                                }
                                fallbackLatValue={savedBase?.lat?.toString()}
                                fallbackLngValue={savedBase?.lng?.toString()}
                                searchToken={token}
                                disabled={busy}
                            />
                            <label className="block text-sm font-semibold">
                                拠点の名前（公開エリアに使用）
                                <input
                                    value={slotDraft.custom_dispatch_base_label}
                                    onChange={(event) =>
                                        setSlotDraft((current) => ({
                                            ...current,
                                            custom_dispatch_base_label: event.target.value,
                                        }))
                                    }
                                    className={fieldClass}
                                    maxLength={120}
                                    placeholder="例　渋谷駅"
                                    disabled={busy}
                                />
                            </label>
                        </div>
                    )}
                    {!hasBase && slotDraft.dispatch_base_type === 'custom' && (
                        <p className="rounded-xl bg-amber-50 px-3 pt-3 text-xs leading-5 text-amber-950">
                            予約の受付には基本拠点と締切の設定も必要です。
                            <button type="button" className="block min-h-11 font-bold underline" onClick={openBase}>
                                基本拠点を設定
                            </button>
                        </p>
                    )}
                    <p className="flex flex-wrap gap-x-2 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">
                        <span className="font-bold">公開エリア</span>
                        <span className="[overflow-wrap:anywhere]">
                            {areaChanged && <span>{existing.dispatch_area_label || '未設定'} → </span>}
                            {nextArea}
                        </span>
                    </p>
                </Sheet>
            )}
        </main>
    );
}
