import { apiRequest } from './api';

export type AddressCandidate = {
    display_name: string;
    lat: number;
    lng: number;
    kind: 'address' | 'area' | 'place';
};

export function normalizeSearchQuery(input: string) {
    return input
        .normalize('NFKC')
        .trim()
        .replace(/^〒?\s*\d{3}[-‐‑–—−ー]?\d{4}\s*(?=[^\d\s])/, '')
        .replace(/(\d)\s*[-‐‑‒–—―−ー]\s*(?=\d)/g, '$1-')
        .replace(/\s+/g, ' ');
}

async function addressCandidate(query: string): Promise<AddressCandidate | null> {
    const { normalize } = await import('@geolonia/normalize-japanese-addresses');
    // If block data is unavailable we can still use a town's representative point.
    const match = await normalize(query).catch(() => normalize(query, { level: 3 }));
    const { point, pref, city, town, addr } = match;
    if (!point || !town || point.level < 3 || !Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
    // Text may match a house number even when only a town coordinate is available.
    const precise = point.level === 8 && !!addr && !match.other.trim();
    return {
        display_name: [pref, city, town, precise ? addr : ''].join(''),
        lat: point.lat,
        lng: point.lng,
        kind: precise ? 'address' : 'area',
    };
}

export async function searchLocations(query: string, token: string, signal: AbortSignal): Promise<AddressCandidate[]> {
    const streetNumber = /(?:[〇一二三四五六七八九十百]+|\d+)\s*(?:丁目|番地?|号|-[0-9])/;
    const landmark = /駅|ホテル|(?:空港|ビル|公園|タワー|ホール|センター|病院|大学|美術館|神社)$/.test(query);
    const addressLike = streetNumber.test(query) || (!landmark && /[都道府県市区町村郡]|\d+$/.test(query));
    if (addressLike) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const candidate = await Promise.race([
                addressCandidate(query).catch(() => null),
                new Promise<null>((resolve) => {
                    timer = setTimeout(() => resolve(null), 5000);
                }),
            ]);
            if (candidate) return [candidate];
        } finally {
            clearTimeout(timer);
        }
    }
    if (signal.aborted) return [];
    // Only use the existing place search for a town or landmark, without street numbers.
    const place = addressLike
        ? query.replace(/(?:[〇一二三四五六七八九十百]+(?:丁目|番地?|号)|\d+).*$/, '').trim()
        : query;
    if (!place || /^[\d\s-]+$/.test(place)) return [];
    const { data } = await apiRequest<{ data: Omit<AddressCandidate, 'kind'>[] }>(
        '/me/location-search?q=' + encodeURIComponent(place),
        { token, signal },
    );
    return data.map((item) => ({ ...item, kind: addressLike ? 'area' : 'place' }));
}
