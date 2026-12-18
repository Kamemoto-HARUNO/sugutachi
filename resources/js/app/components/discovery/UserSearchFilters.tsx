import { useState } from 'react';
import { SettingsDialog } from '../SettingsDialog';
import {
    DISCOVERY_FILTER_LABELS,
    matchesPriceRange,
    resolveWalkingTimeMaxMinutes,
    type DiscoveryPriceRange,
} from '../../lib/discovery';
import type { TherapistSearchResult } from '../../lib/types';

const prices = {
    all: '指定なし',
    under_12000: '12,000円未満',
    between_12000_20000: '12,000〜20,000円',
    over_20000: '20,000円超',
} satisfies Record<DiscoveryPriceRange, string>;

export type SearchFilters = {
    online: boolean;
    rating: boolean;
    walking: boolean;
    price: DiscoveryPriceRange;
};

export const defaultFilters: SearchFilters = { online: false, rating: false, walking: false, price: 'all' };

const labels = { online: 'オンラインのみ', ...DISCOVERY_FILTER_LABELS };

export function readSearchFilters(params: URLSearchParams): SearchFilters {
    const price = (Object.keys(prices) as DiscoveryPriceRange[]).find((key) => key === params.get('price_range'));
    return {
        online: params.get('online_only') === '1',
        rating: params.get('high_rating') === '1',
        walking: params.get('within_30') === '1',
        price: price ?? 'all',
    };
}

export function filterParams(filters: SearchFilters) {
    return {
        online_only: filters.online ? '1' : null,
        high_rating: filters.rating ? '1' : null,
        within_30: filters.walking ? '1' : null,
        price_range: filters.price === 'all' ? null : filters.price,
    };
}

export function filterResults(results: TherapistSearchResult[], filters: SearchFilters) {
    return results.filter(
        (item) =>
            (!filters.online || item.is_online) &&
            (!filters.rating || item.rating_average >= 4.5) &&
            (!filters.walking || resolveWalkingTimeMaxMinutes(item.walking_time_range) <= 30) &&
            matchesPriceRange(item.estimated_total_amount, filters.price),
    );
}

export function filterNames(filters: SearchFilters) {
    return [
        filters.online && labels.online,
        filters.rating && labels.rating,
        filters.walking && labels.walking,
        filters.price !== 'all' && prices[filters.price],
    ].filter(Boolean);
}

export function UserSearchFilters({
    filters,
    showOnline,
    results,
    apply,
    close,
}: {
    filters: SearchFilters;
    showOnline: boolean;
    results?: TherapistSearchResult[];
    apply: (filters: SearchFilters) => void;
    close: () => void;
}) {
    const [draft, setDraft] = useState(filters);
    // Public browsing is paginated and has no address-based estimates.
    const fields = results ? (['online', 'walking', 'rating'] as const) : (['online', 'rating'] as const);
    return (
        <SettingsDialog
            title="絞り込み"
            mode="user"
            action={results ? `${filterResults(results, draft).length}名の結果を表示` : 'この条件で表示'}
            dirty={false}
            canSubmit
            busy={false}
            error=""
            submit={() => apply(draft)}
            cancel={close}
        >
            <div className="divide-y divide-slate-100 rounded-2xl bg-white px-4">
                {fields.map(
                    (key) =>
                        (key !== 'online' || showOnline) && (
                            <label
                                key={key}
                                className="flex min-h-14 cursor-pointer items-center justify-between text-sm font-semibold"
                            >
                                {labels[key]}
                                <input
                                    type="checkbox"
                                    checked={draft[key]}
                                    onChange={() => setDraft({ ...draft, [key]: !draft[key] })}
                                    className="size-5 accent-[#17202b]"
                                />
                            </label>
                        ),
                )}
            </div>
            {results && (
                <fieldset className="min-w-0 rounded-2xl bg-white px-4 py-2">
                    <legend className="float-left w-full py-2 text-xs font-semibold text-slate-600">概算料金</legend>
                    {(Object.keys(prices) as DiscoveryPriceRange[]).map((price) => (
                        <label
                            key={price}
                            className="flex min-h-12 w-full cursor-pointer items-center justify-between text-sm font-semibold"
                        >
                            {prices[price]}
                            <input
                                type="radio"
                                name="price"
                                checked={draft.price === price}
                                onChange={() => setDraft({ ...draft, price })}
                                className="size-5 accent-[#17202b]"
                            />
                        </label>
                    ))}
                </fieldset>
            )}
            {!results && (
                <p className="px-2 text-[13px] leading-6 text-slate-600">
                    移動時間や料金で絞り込むには、利用者モードで待ち合わせ場所を指定してください。
                </p>
            )}
            <button
                type="button"
                className="min-h-11 w-full text-sm font-semibold text-slate-600 underline"
                onClick={() => setDraft(defaultFilters)}
            >
                絞り込みをリセット
            </button>
        </SettingsDialog>
    );
}
