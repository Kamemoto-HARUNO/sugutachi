import type { ServiceAddress } from '../../lib/types';

export const places = {
    home: { label: '自宅', path: 'M3 10 12 3l9 7v10H3zM9 20v-7h6v7' },
    hotel: { label: 'ホテル', path: 'M3 5v15m18 0v-7a3 3 0 0 0-3-3h-5v5M3 15h18M10 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z' },
    office: {
        label: '仕事先',
        path: 'M3 21h18M5 21V3h10v18M15 9h4v12M8 7h1m2 0h1m-4 4h1m2 0h1m-4 4h1m2 0h1m-3 6v-3h2v3',
    },
    other: {
        label: 'その他',
        path: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    },
};

export function PlaceIcon({ type }: { type: ServiceAddress['place_type'] }) {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="size-[22px] shrink-0"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
        >
            <path d={places[type].path} />
        </svg>
    );
}

export const addressEndpoint = '/me/service-addresses';
