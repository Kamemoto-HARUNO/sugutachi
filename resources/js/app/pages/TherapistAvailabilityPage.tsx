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
import { Link, useLocation } from 'react-router-dom';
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
    accuracyValue: string;
    onLatChange: (value: string) => void;
    onLngChange: (value: string) => void;
    onAccuracyChange: (value: string) => void;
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
    accuracyValue,
    onLatChange,
    onLngChange,
    onAccuracyChange,
    fallbackLatValue,
    fallbackLngValue,
    searchToken,
    disabled = false,
}: LocationPreviewEditorProps) {
    const { showError } = useToast();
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

            onLatChange(nextPoint.lat.toFixed(6));
            onLngChange(nextPoint.lng.toFixed(6));
            setViewCenter(nextPoint);
        },
        [
            mapViewportSize.height,
            mapViewportSize.width,
            mapZoom,
            onLatChange,
            onLngChange,
            viewCenter.lat,
            viewCenter.lng,
        ],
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
            if (disabled) {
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

            if (!dragState.hasMoved) {
                updatePinFromClientPosition(event.clientX, event.clientY);
            }

            mapDragStateRef.current = null;
            event.currentTarget.releasePointerCapture(event.pointerId);
        },
        [updatePinFromClientPosition],
    );

    const handleMapPointerCancel = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
        const dragState = mapDragStateRef.current;

        if (!dragState || dragState.pointerId !== event.pointerId) {
            return;
        }

        mapDragStateRef.current = null;
        event.currentTarget.releasePointerCapture(event.pointerId);
    }, []);

    const handleMapWheel = useCallback(
        (event: React.WheelEvent<HTMLDivElement>) => {
            if (disabled) {
                return;
            }

            event.preventDefault();
            adjustMapZoom(mapZoom + (event.deltaY < 0 ? 1 : -1), event.clientX, event.clientY);
        },
        [adjustMapZoom, disabled, mapZoom],
    );

    const moveToCurrentPin = useCallback(() => {
        if (!hasCoordinates || latitude === null || longitude === null) {
            return;
        }

        setViewCenter({
            lat: latitude,
            lng: longitude,
        });
    }, [hasCoordinates, latitude, longitude]);

    const applySearchResult = useCallback(
        (result: MapSearchResult) => {
            onLatChange(result.lat.toFixed(6));
            onLngChange(result.lng.toFixed(6));

            if (accuracyValue.trim() === '') {
                onAccuracyChange(String(LOCATION_DEFAULT_ACCURACY_METERS));
            }

            setViewCenter({
                lat: result.lat,
                lng: result.lng,
            });
            setMapZoom((current) => Math.max(current, 16));
            setSearchResults([]);
            setSearchMessage(null);
        },
        [accuracyValue, onAccuracyChange, onLatChange, onLngChange],
    );

    const handleSearchRequest = useCallback(async () => {
        const normalizedQuery = searchQuery.trim();

        if (disabled || normalizedQuery === '') {
            return;
        }

        if (!searchToken) {
            showError('ログイン状態を確認できなかったため、住所検索を実行できませんでした。');
            return;
        }

        setIsSearching(true);
        setSearchResults([]);
        setSearchMessage(null);

        try {
            const payload = await apiRequest<{ data: MapSearchResult[] }>(
                `/me/location-search?q=${encodeURIComponent(normalizedQuery)}`,
                { token: searchToken },
            );

            setSearchResults(payload.data);
            setSearchMessage(
                payload.data.length === 0 ? '候補が見つかりませんでした。別の地名や住所でお試しください。' : null,
            );
        } catch (requestError) {
            const message =
                requestError instanceof ApiError
                    ? requestError.message
                    : '住所検索に失敗しました。しばらくしてからもう一度お試しください。';

            showError(message);
        } finally {
            setIsSearching(false);
        }
    }, [disabled, searchQuery, searchToken, showError]);

    const handleSearchInputKeyDown = useCallback(
        (event: ReactKeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter') {
                return;
            }

            event.preventDefault();
            void handleSearchRequest();
        },
        [handleSearchRequest],
    );

    return (
        <div className="space-y-4">
            <div className="overflow-hidden rounded-[22px] border border-white/10 bg-[#0f1720]">
                <div
                    ref={mapRef}
                    role="application"
                    aria-label={`${label}の地図`}
                    onPointerDown={handleMapPointerDown}
                    onPointerMove={handleMapPointerMove}
                    onPointerUp={handleMapPointerUp}
                    onPointerCancel={handleMapPointerCancel}
                    onWheel={handleMapWheel}
                    className={[
                        'relative h-40 w-full overflow-hidden border-b border-white/10 bg-[#0b1220] sm:h-48',
                        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-grab active:cursor-grabbing',
                    ].join(' ')}
                    style={{ touchAction: 'none' }}
                >
                    <div className="absolute inset-0">
                        {mapTiles.map((tile) => (
                            <img
                                key={tile.key}
                                src={tile.src}
                                alt=""
                                draggable={false}
                                className="pointer-events-none absolute select-none"
                                style={{
                                    left: tile.left,
                                    top: tile.top,
                                    width: `${MAP_TILE_SIZE}px`,
                                    height: `${MAP_TILE_SIZE}px`,
                                }}
                            />
                        ))}
                    </div>

                    <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_bottom,rgba(7,10,16,0.08),rgba(7,10,16,0.32))]" />

                    <div className="pointer-events-none absolute left-3 top-3 rounded-full border border-black/20 bg-slate-950/75 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur">
                        地図を押してピンを変更
                    </div>

                    <div className="pointer-events-none absolute bottom-3 left-3 rounded-full border border-black/20 bg-slate-950/75 px-3 py-1 text-[11px] font-medium text-slate-200 backdrop-blur">
                        ドラッグで地図を移動
                    </div>

                    <div className="absolute right-3 top-3 z-20 flex flex-col items-end gap-2">
                        <button
                            type="button"
                            onPointerDown={(event) => event.stopPropagation()}
                            onClick={(event) => {
                                event.stopPropagation();
                                moveToCurrentPin();
                            }}
                            disabled={disabled || !hasCoordinates}
                            className="inline-flex items-center rounded-full border border-black/20 bg-slate-950/80 px-3 py-2 text-[11px] font-semibold text-white backdrop-blur transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                            aria-label="現在のピン位置へ移動"
                        >
                            現在のピン位置に移動
                        </button>
                        <div className="flex flex-col gap-2">
                            <button
                                type="button"
                                onPointerDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    adjustMapZoom(mapZoom + 1);
                                }}
                                disabled={disabled || mapZoom >= MAP_MAX_ZOOM}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-black/20 bg-slate-950/80 text-lg font-semibold text-white backdrop-blur transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                                aria-label="地図を拡大"
                            >
                                +
                            </button>
                            <button
                                type="button"
                                onPointerDown={(event) => event.stopPropagation()}
                                onClick={(event) => {
                                    event.stopPropagation();
                                    adjustMapZoom(mapZoom - 1);
                                }}
                                disabled={disabled || mapZoom <= MAP_MIN_ZOOM}
                                className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-black/20 bg-slate-950/80 text-lg font-semibold text-white backdrop-blur transition hover:bg-slate-900 disabled:cursor-not-allowed disabled:opacity-50"
                                aria-label="地図を縮小"
                            >
                                -
                            </button>
                        </div>
                    </div>

                    {hasCoordinates && selectedPinPoint ? (
                        <div
                            className="pointer-events-none absolute z-10"
                            style={{
                                left: `${selectedPinPoint.x}px`,
                                top: `${selectedPinPoint.y}px`,
                                transform: 'translate(-50%, -100%)',
                            }}
                        >
                            <div className="flex flex-col items-center gap-1">
                                <div className="relative h-6 w-6 rounded-full border-2 border-white/90 bg-rose-400 shadow-[0_10px_24px_rgba(0,0,0,0.28)]">
                                    <div className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
                                </div>
                                <div className="-mt-1 h-3 w-3 rotate-45 rounded-[3px] bg-rose-400 shadow-[0_10px_24px_rgba(0,0,0,0.28)]" />
                            </div>
                        </div>
                    ) : (
                        <div className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-10 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-white/70 bg-slate-950/20">
                            <div className="absolute left-1/2 top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white/80" />
                        </div>
                    )}
                </div>

                <div className="space-y-3 px-4 py-4">
                    <div role="search" className="flex flex-col gap-2 sm:flex-row">
                        <input
                            value={searchQuery}
                            onChange={(event) => setSearchQuery(event.target.value)}
                            onKeyDown={handleSearchInputKeyDown}
                            placeholder="地名や住所で検索"
                            className="min-w-0 flex-1 rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm text-white outline-none transition focus:border-rose-300/50"
                            disabled={disabled || isSearching}
                        />
                        <button
                            type="button"
                            onClick={() => {
                                void handleSearchRequest();
                            }}
                            disabled={disabled || isSearching || searchQuery.trim() === ''}
                            className="inline-flex items-center justify-center rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-sm font-semibold text-slate-200 transition hover:bg-[#16212d] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {isSearching ? '検索中...' : '検索'}
                        </button>
                    </div>

                    {searchMessage ? <p className="text-sm text-slate-400">{searchMessage}</p> : null}

                    {searchResults.length > 0 ? (
                        <div className="space-y-2">
                            {searchResults.map((result) => (
                                <button
                                    key={`${result.lat}-${result.lng}-${result.display_name}`}
                                    type="button"
                                    onClick={() => applySearchResult(result)}
                                    disabled={disabled}
                                    className="block w-full rounded-[18px] border border-white/10 bg-[#111923] px-4 py-3 text-left transition hover:bg-[#16212d] disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                    <p className="text-sm font-semibold text-white">この場所を使う</p>
                                    <p className="mt-1 text-sm leading-6 text-slate-300">{result.display_name}</p>
                                </button>
                            ))}
                        </div>
                    ) : null}
                </div>
            </div>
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
                <AvailabilitySelect aria-label={label + '時刻'} value={value} onChange={(e) => onChange(e.target.value)}>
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
function problem(d: SlotDraft, slots: Slot[], hasBase: boolean) {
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
        return () => {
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
            <div className="flex max-h-[94dvh] w-full max-w-[530px] flex-col rounded-t-3xl bg-white sm:rounded-3xl">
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

interface TherapistAvailabilityPageProps {
    tab?: 'availability' | 'bases';
}

export function TherapistAvailabilityPage({ tab = 'availability' }: TherapistAvailabilityPageProps) {
    const travelRequest = useLocation().state?.travelRequest as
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
    const [isLocatingBase, setIsLocatingBase] = useState(false);
    const [isLocatingCustom, setIsLocatingCustom] = useState(false);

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
            apiRequest<ApiEnvelope<TherapistBookingSettingRecord>>('/me/therapist/scheduled-booking-settings', {
                token,
            }),
            apiRequest<ApiEnvelope<TherapistAvailabilitySlotRecord[]>>('/me/therapist/availability-slots', { token }),
            apiRequest<ApiEnvelope<FavoriteNotificationSummary>>(
                '/me/therapist/availability-slots/favorite-notification-summary',
                { token },
            ),
        ]);

        const nextSetting = unwrapData(settingPayload);
        const nextSlots = unwrapData(slotsPayload);

        setBookingSetting(nextSetting);
        setAvailabilitySlots(nextSlots);
        setFavoriteNotificationSummary(unwrapData(favoriteSummaryPayload));
        resetSettings(nextSetting);
    }, [token]);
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
    const busy = isSavingSlot || isSavingSetting || isLocatingBase || isLocatingCustom || isNotifyingFavorites;
    const hasBase = !!bookingSetting?.has_scheduled_base_location;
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
            return { slot, draft, issue: problem(draft, availabilitySlots, hasBase) };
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
    const invalid = drafts.find((d) => problem(d, availabilitySlots, hasBase));
    const clashes = drafts.some((d, i) =>
        drafts.slice(0, i).some((other) => d.start_at < other.end_at && d.end_at > other.start_at),
    );
    const issue = invalid
        ? (drafts.length > 1 ? dayLabel(dateOf(invalid.start_at)) + ' ' : '') +
          problem(invalid, availabilitySlots, hasBase)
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
                body: batch ? { slots: drafts.map(toPayload) } : toPayload(drafts[0]),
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

        if (!token) {
            return;
        }

        setIsSavingSetting(true);

        try {
            await apiRequest<ApiEnvelope<TherapistBookingSettingRecord>>('/me/therapist/scheduled-booking-settings', {
                method: 'PUT',
                token,
                body: {
                    booking_request_lead_time_minutes: Number(leadTimeMinutes),
                    travel_mode: travelMode,
                    max_travel_minutes: Number(maxTravelMinutes),
                    scheduled_base_location: {
                        label: baseLabel || null,
                        lat: baseLat.trim() === '' ? null : Number(baseLat),
                        lng: baseLng.trim() === '' ? null : Number(baseLng),
                        accuracy_m: baseAccuracy ? Number(baseAccuracy) : null,
                    },
                },
            });

            await reload();
            close();
            showSuccess('予定予約の基本設定を更新しました。');
        } catch (requestError) {
            const message = requestError instanceof ApiError ? requestError.message : '基本設定の保存に失敗しました。';

            if (isBaseTab) showError(message);
            else setError(message);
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

    function handleUseCurrentLocation(target: 'base' | 'custom') {
        if (!navigator.geolocation) {
            setError('このブラウザでは現在地取得を利用できません。');
            return;
        }

        if (target === 'base') {
            setIsLocatingBase(true);
        } else {
            setIsLocatingCustom(true);
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                const latitude = position.coords.latitude.toFixed(6);
                const longitude = position.coords.longitude.toFixed(6);

                if (target === 'base') {
                    setBaseLat(latitude);
                    setBaseLng(longitude);
                    setBaseAccuracy(String(Math.round(position.coords.accuracy)));
                    setIsLocatingBase(false);
                    showSuccess('予定予約の基本拠点に現在地のピン位置を反映しました。');
                    return;
                }

                setSlotDraft((current) => ({
                    ...current,
                    custom_dispatch_base_lat: latitude,
                    custom_dispatch_base_lng: longitude,
                    custom_dispatch_base_accuracy_m: String(Math.round(position.coords.accuracy)),
                }));
                setIsLocatingCustom(false);
                showSuccess('枠専用拠点に現在地のピン位置を反映しました。');
            },
            () => {
                setError('現在地の取得に失敗しました。地図で位置を指定してください。');

                if (target === 'base') {
                    setIsLocatingBase(false);
                } else {
                    setIsLocatingCustom(false);
                }
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
            },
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
    const baseForm = (
        <form id="base-form" onSubmit={handleSettingsSave} className="space-y-4 text-sm font-semibold">
            <label className="block">
                基本拠点の名前
                <input
                    maxLength={120}
                    className={fieldClass}
                    value={baseLabel}
                    onChange={(e) => setBaseLabel(e.target.value)}
                    placeholder="例　新宿駅"
                />
            </label>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span>出発する場所</span>
                <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUseCurrentLocation('base')}
                    className={secondaryButton}
                >
                    {isLocatingBase ? '取得中…' : '現在地を使う'}
                </button>
            </div>
            <div className="rounded-2xl bg-[#172333] p-3 text-white [color-scheme:dark]">
                <LocationPreviewEditor
                    label="基本拠点"
                    latValue={baseLat}
                    lngValue={baseLng}
                    accuracyValue={baseAccuracy}
                    onLatChange={setBaseLat}
                    onLngChange={setBaseLng}
                    onAccuracyChange={setBaseAccuracy}
                    searchToken={token}
                />
            </div>
            <p className="text-xs font-medium text-slate-600">
                公開エリア　{normalizeAreaLabel(baseLabel, '基本拠点周辺')}
            </p>
            <div className="grid grid-cols-2 gap-3">
                <label>
                    移動手段
                    <AvailabilitySelect
                        value={travelMode}
                        onChange={(e) => setTravelMode(e.target.value as TherapistBookingSettingRecord['travel_mode'])}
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
                        min={15}
                        max={240}
                        required
                        step={1}
                        value={maxTravelMinutes}
                        onChange={(e) => setMaxTravelMinutes(e.target.value)}
                    />
                </label>
            </div>
            <label className="block">
                予約受付の締切（開始の何分前まで）
                <input
                    className={fieldClass}
                    type="number"
                    required
                    min={15}
                    max={10080}
                    step={1}
                    value={leadTimeMinutes}
                    onChange={(e) => setLeadTimeMinutes(e.target.value)}
                />
            </label>
        </form>
    );
    const baseSave = (
        <button
            className={primaryButton + ' w-full'}
            type="submit"
            form="base-form"
            disabled={busy || !baseLat || !baseLng}
        >
            {isSavingSetting ? '保存中…' : '基本拠点を保存'}
        </button>
    );
    if (isBaseTab)
        return (
            <div className="mx-auto max-w-xl space-y-4 rounded-2xl bg-white p-5 text-slate-900 [color-scheme:light]">
                <h1 className="text-xl font-bold">基本拠点・受付設定</h1>
                {baseForm}
                {error && <p role="alert">{error}</p>}
                {baseSave}
                <Link to="/therapist/availability" className={secondaryButton + ' w-full'}>
                    空き枠管理へ
                </Link>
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
            disabled={busy || !!issue || !drafts.length || !!(existing && slotDraftMatchesSlot(slotDraft, existing))}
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
                <Sheet title="基本拠点・受付設定" close={close} busy={busy} error={error} actions={baseSave}>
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
                        <div className="space-y-4 rounded-[22px] border border-white/10 bg-[#111923] p-3 [color-scheme:dark]">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <p className="text-sm font-semibold text-white">枠専用の出動拠点</p>
                                <button
                                    type="button"
                                    onClick={() => handleUseCurrentLocation('custom')}
                                    disabled={isLocatingCustom || busy}
                                    className="inline-flex items-center rounded-full border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200 transition hover:bg-white/5 disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {isLocatingCustom ? '取得中...' : '現在地を使う'}
                                </button>
                            </div>

                            <label className="space-y-2">
                                <span className="text-sm font-semibold text-white">拠点ラベル</span>
                                <input
                                    value={slotDraft.custom_dispatch_base_label}
                                    onChange={(event) =>
                                        setSlotDraft((current) => ({
                                            ...current,
                                            custom_dispatch_base_label: event.target.value,
                                        }))
                                    }
                                    className="min-w-0 w-full rounded-[18px] border border-white/10 bg-transparent px-3 py-3 text-xs text-white outline-none transition focus:border-rose-300/50 sm:px-4 sm:text-sm"
                                    placeholder="例: 渋谷サテライト / 週末拠点"
                                    disabled={busy}
                                />
                            </label>

                            <LocationPreviewEditor
                                label="枠専用拠点"
                                latValue={slotDraft.custom_dispatch_base_lat}
                                lngValue={slotDraft.custom_dispatch_base_lng}
                                accuracyValue={slotDraft.custom_dispatch_base_accuracy_m}
                                onLatChange={(value) =>
                                    setSlotDraft((current) => ({ ...current, custom_dispatch_base_lat: value }))
                                }
                                onLngChange={(value) =>
                                    setSlotDraft((current) => ({ ...current, custom_dispatch_base_lng: value }))
                                }
                                onAccuracyChange={(value) =>
                                    setSlotDraft((current) => ({ ...current, custom_dispatch_base_accuracy_m: value }))
                                }
                                fallbackLatValue={baseLat}
                                fallbackLngValue={baseLng}
                                searchToken={token}
                                disabled={busy}
                            />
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
                        <span>
                            {slotDraft.dispatch_base_type === 'default'
                                ? normalizeAreaLabel(bookingSetting?.scheduled_base_location?.label, '基本拠点周辺')
                                : normalizeAreaLabel(slotDraft.custom_dispatch_base_label, '枠専用拠点周辺')}
                        </span>
                    </p>
                </Sheet>
            )}
        </main>
    );
}
