import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
} from 'react';
import { BookingIcon } from '../booking/BookingIcon';
import { ApiError } from '../../lib/api';
import { normalizeSearchQuery, searchLocations, type AddressCandidate } from '../../lib/addressSearch';

interface LocationMapPickerProps {
    label: string;
    latValue: string;
    lngValue: string;
    onChange: (lat: string, lng: string) => void;
    initialQuery: string;
    clearPin: () => void;
    isSearching: boolean;
    setIsSearching: (value: boolean) => void;
    locating: boolean;
    setLocating: (value: boolean) => void;
    searchToken?: string | null;
    disabled?: boolean;
}

const MAP_TILE_SIZE = 256;
const MAP_DEFAULT_ZOOM = 15;
const MAP_MIN_ZOOM = 10;
const MAP_MAX_ZOOM = 18;
const MAP_DEFAULT_CENTER = {
    lat: 35.681236,
    lng: 139.767125,
} as const;
const MAP_MAX_LATITUDE = 85.05112878;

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

export function LocationMapPicker({
    label,
    latValue,
    lngValue,
    onChange,
    initialQuery,
    clearPin,
    isSearching,
    setIsSearching,
    locating: isLocating,
    setLocating: setIsLocating,
    searchToken,
    disabled = false,
}: LocationMapPickerProps) {
    const [locationMessage, setLocationMessage] = useState('');
    const locateRequest = useRef(0);
    const searchRequest = useRef<AbortController | null>(null);
    const queryInput = useRef<HTMLInputElement>(null);
    const [area, setArea] = useState('');
    useEffect(
        () => () => {
            locateRequest.current++;
            searchRequest.current?.abort();
        },
        [],
    );

    const latitude = parseCoordinateValue(latValue);
    const longitude = parseCoordinateValue(lngValue);
    const hasCoordinates = latitude !== null && longitude !== null;
    const initialCenter = useMemo(
        () => ({
            lat: latitude ?? MAP_DEFAULT_CENTER.lat,
            lng: longitude ?? MAP_DEFAULT_CENTER.lng,
        }),
        [latitude, longitude],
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
    const [searchQuery, setSearchQuery] = useState(initialQuery);
    const [searchResults, setSearchResults] = useState<AddressCandidate[]>([]);
    const [tileError, setTileError] = useState(false);
    const [searchMessage, setSearchMessage] = useState<string | null>(null);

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
                width: Math.max(1, Math.round(nextEntry.contentRect.width)),
                height: Math.max(140, Math.round(nextEntry.contentRect.height)),
            });
        });

        observer.observe(mapElement);

        return () => {
            observer.disconnect();
        };
    }, []);

    const selectPosition = useCallback(
        (lat: string, lng: string) => {
            locateRequest.current++;
            searchRequest.current?.abort();
            setIsSearching(false);
            setArea('');
            setIsLocating(false);
            setSearchMessage(null);
            setLocationMessage('');
            setSearchResults([]);
            onChange(lat, lng);
        },
        [onChange, setIsLocating, setIsSearching],
    );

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

            selectPosition(nextPoint.lat.toFixed(6), nextPoint.lng.toFixed(6));
            setViewCenter(nextPoint);
        },
        [mapViewportSize.height, mapViewportSize.width, mapZoom, selectPosition, viewCenter.lat, viewCenter.lng],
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
            if (disabled || !(event.ctrlKey || event.metaKey)) {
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

    function applySearchResult(result: AddressCandidate) {
        if (result.kind === 'area') {
            // Showing a neighborhood must not commit its center as the meeting place.
            clearPin();
            setArea(result.display_name);
            setLocationMessage('');
            setSearchResults([]);
            setMapZoom(16);
        } else {
            selectPosition(result.lat.toFixed(6), result.lng.toFixed(6));
            setMapZoom(17);
        }
        setViewCenter({ lat: result.lat, lng: result.lng });
        requestAnimationFrame(() => mapRef.current?.scrollIntoView({ block: 'nearest' }));
    }

    function changeQuery(value: string) {
        setSearchQuery(value);
        setArea('');
        setSearchResults([]);
        setSearchMessage(null);
    }

    async function handleSearchRequest() {
        const query = normalizeSearchQuery(searchQuery);
        if (disabled || isSearching || isLocating || !query) return;
        if (!searchToken) {
            setSearchMessage('ログイン状態を確認してください。');
            return;
        }
        if (query.length > 160) {
            setArea('');
            setSearchMessage('検索する住所は160文字以内にしてください。');
            return;
        }
        queryInput.current?.blur();
        searchRequest.current?.abort();
        const controller = new AbortController();
        searchRequest.current = controller;
        setIsSearching(true);
        setLocationMessage('');
        setSearchResults([]);
        setSearchMessage(null);
        setArea('');
        try {
            const results = await searchLocations(query, searchToken, controller.signal);
            if (controller.signal.aborted) return;
            if (!results.length) {
                setSearchMessage(
                    '候補が見つかりませんでした。近くの駅名や施設名で検索するか、地図をタップして位置を指定してください。',
                );
            } else if (results.length === 1 && results[0].kind === 'area') {
                applySearchResult(results[0]);
            } else {
                setSearchResults(results);
            }
        } catch (e) {
            if (!controller.signal.aborted)
                setSearchMessage(
                    e instanceof ApiError ? e.message : '検索できませんでした。時間をおいて再度お試しください。',
                );
        } finally {
            if (!controller.signal.aborted) setIsSearching(false);
        }
    }

    function handleSearchInputKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        void handleSearchRequest();
    }

    const handleUseCurrentLocation = useCallback(() => {
        if (disabled) {
            return;
        }

        if (!navigator.geolocation) {
            setLocationMessage('このブラウザでは現在地取得を利用できません。');
            return;
        }

        const request = ++locateRequest.current;
        setLocationMessage('');
        setIsLocating(true);

        navigator.geolocation.getCurrentPosition(
            (position) => {
                if (request !== locateRequest.current) return;
                const nextLat = position.coords.latitude.toFixed(6);
                const nextLng = position.coords.longitude.toFixed(6);

                selectPosition(nextLat, nextLng);
                setViewCenter({
                    lat: Number(nextLat),
                    lng: Number(nextLng),
                });
                setLocationMessage('現在地からピン位置を更新しました。住所もあわせて確認してください。');
                setIsLocating(false);
            },
            () => {
                if (request !== locateRequest.current) return;
                setLocationMessage('現在地の取得に失敗しました。地図を押すか、検索から位置を指定してください。');
                setIsLocating(false);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
            },
        );
    }, [disabled, selectPosition, setIsLocating]);

    return (
        <div className="space-y-3">
            <div role="search" className="flex gap-2">
                <input
                    ref={queryInput}
                    type="search"
                    aria-label="住所・駅名・施設名で検索"
                    value={searchQuery}
                    onChange={(e) => changeQuery(e.target.value)}
                    onKeyDown={handleSearchInputKeyDown}
                    placeholder="住所・駅名・施設名"
                    enterKeyHint="search"
                    className="min-h-12 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-base font-normal focus:outline-[#a57935]"
                    disabled={disabled || isSearching}
                />
                <button
                    type="button"
                    onClick={() => void handleSearchRequest()}
                    disabled={disabled || isLocating || isSearching || !searchQuery.trim()}
                    className="rounded-xl bg-[#17202b] px-4 text-sm text-white disabled:opacity-50"
                >
                    {isSearching ? '検索中…' : '検索'}
                </button>
            </div>
            {isSearching && (
                <p role="status" className="text-[13px] font-normal text-slate-600">
                    候補を探しています…
                </p>
            )}
            {(searchMessage || area) && (
                <div className="rounded-xl bg-[#fff7e8] px-3 py-2.5 text-[13px] leading-5 text-[#674818]">
                    <div role="status">
                        {area ? (
                            <>
                                <p className="font-bold">{area} 周辺を表示中</p>
                                <p className="mt-1 font-normal">
                                    番地までは特定できませんでした。地図をタップしてピンを置いてください。
                                </p>
                            </>
                        ) : (
                            <p>{searchMessage}</p>
                        )}
                    </div>
                    {searchMessage && (
                        <button
                            type="button"
                            disabled={disabled}
                            className="min-h-11 font-bold underline"
                            onClick={() => {
                                changeQuery('');
                                queryInput.current?.focus();
                            }}
                        >
                            駅名・施設名で探す
                        </button>
                    )}
                </div>
            )}
            {!area && !searchMessage && !isSearching && searchQuery !== initialQuery && (
                <button
                    type="button"
                    disabled={disabled}
                    className="min-h-11 text-[13px] text-slate-600 underline"
                    onClick={() => changeQuery(initialQuery)}
                >
                    入力した住所に戻す
                </button>
            )}
            {searchResults.length > 0 && (
                <div className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                    {searchResults.map((result, i) => (
                        <button
                            key={i}
                            type="button"
                            disabled={disabled}
                            onClick={() => applySearchResult(result)}
                            className="flex min-h-12 w-full items-center gap-2 p-3 text-left text-[13px] leading-5 hover:bg-slate-50"
                        >
                            <BookingIcon name="pin" className="size-4 text-[#875d21]" />
                            <span className="flex-1">
                                {result.display_name}
                                <span className="mt-0.5 block text-xs font-normal text-slate-600">
                                    {result.kind === 'area' ? 'この周辺を地図で見る' : 'この位置にピンを置く'}
                                </span>
                            </span>
                            <BookingIcon name="arrow" className="size-4" />
                        </button>
                    ))}
                </div>
            )}
            <div className="relative overflow-hidden rounded-xl border border-slate-200">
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
                        'relative h-[clamp(200px,30dvh,300px)] w-full overflow-hidden bg-slate-100',
                        disabled ? 'cursor-not-allowed opacity-70' : 'cursor-grab active:cursor-grabbing',
                    ].join(' ')}
                    style={{ touchAction: 'none' }}
                >
                    <div className="absolute inset-0">
                        {mapTiles.map((tile) => (
                            <img
                                key={tile.key}
                                src={tile.src}
                                onError={() => setTileError(true)}
                                onLoad={() => setTileError(false)}
                                alt=""
                                draggable={false}
                                className="pointer-events-none absolute max-w-none select-none"
                                style={{
                                    left: tile.left,
                                    top: tile.top,
                                    width: `${MAP_TILE_SIZE}px`,
                                    height: `${MAP_TILE_SIZE}px`,
                                }}
                            />
                        ))}
                    </div>

                    {hasCoordinates && selectedPinPoint && (
                        <svg
                            aria-hidden="true"
                            viewBox="0 0 36 44"
                            className="pointer-events-none absolute h-11 w-9 -translate-x-1/2 -translate-y-full drop-shadow-md"
                            style={{ left: selectedPinPoint.x, top: selectedPinPoint.y }}
                        >
                            <path
                                d="M18 42C15 38 2 26 2 18a16 16 0 1 1 32 0c0 8-13 20-16 24Z"
                                fill="#c64436"
                                stroke="white"
                                strokeWidth="2"
                            />
                            <circle cx="18" cy="18" r="6" fill="white" />
                        </svg>
                    )}
                </div>
                <div className="absolute top-2 right-2 grid divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white text-xl font-medium shadow">
                    <button
                        type="button"
                        aria-label="拡大"
                        className="size-11 disabled:opacity-40"
                        disabled={disabled || mapZoom === MAP_MAX_ZOOM}
                        onClick={() => adjustMapZoom(mapZoom + 1)}
                    >
                        ＋
                    </button>
                    <button
                        type="button"
                        aria-label="縮小"
                        className="size-11 disabled:opacity-40"
                        disabled={disabled || mapZoom === MAP_MIN_ZOOM}
                        onClick={() => adjustMapZoom(mapZoom - 1)}
                    >
                        −
                    </button>
                </div>
                <a
                    className="absolute right-0 bottom-0 bg-white/90 px-1 text-[11px] font-normal underline"
                    href="https://www.openstreetmap.org/copyright"
                    target="_blank"
                    rel="noreferrer"
                >
                    © OpenStreetMap contributors
                </a>
            </div>
            {tileError && (
                <p role="status" className="text-[13px] font-normal text-rose-800">
                    地図を読み込めませんでした。住所検索や現在地からも位置を指定できます。
                </p>
            )}
            <div className="grid grid-cols-2 gap-2 text-[13px]">
                <button
                    type="button"
                    disabled={disabled || isLocating || isSearching}
                    onClick={handleUseCurrentLocation}
                    className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-200 disabled:opacity-50"
                >
                    <BookingIcon name="go" className="size-4" />
                    {isLocating ? '取得中…' : '現在地を使う'}
                </button>
                <button
                    type="button"
                    disabled={disabled || !hasCoordinates}
                    onClick={moveToCurrentPin}
                    className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-200 disabled:opacity-50"
                >
                    <BookingIcon name="pin" className="size-4" />
                    ピンに戻る
                </button>
            </div>
            {locationMessage && (
                <p role="status" className="text-[13px] font-normal text-slate-600">
                    {locationMessage}
                </p>
            )}
            <p className="text-right text-[11px] font-normal text-slate-500">
                住所データ　
                <a
                    href="https://github.com/geolonia/japanese-addresses-v2"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                >
                    Geolonia
                </a>
                （デジタル庁のアドレス・ベース・レジストリを加工）
            </p>
        </div>
    );
}
