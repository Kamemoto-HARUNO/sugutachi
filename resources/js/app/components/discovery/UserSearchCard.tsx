import { Link } from 'react-router-dom';
import { BookingIcon } from '../booking/BookingIcon';
import { buildEstimatedPriceLabel, formatTravelTimeEstimate } from '../../lib/discovery';
import type { TherapistSearchResult } from '../../lib/types';

export function UserSearchCard({
    item,
    duration,
    showOnline,
    to,
}: {
    item: TherapistSearchResult;
    duration?: number;
    showOnline: boolean;
    to: string;
}) {
    const [photo] = item.photos;
    const profile = [
        item.height_cm != null && item.height_cm + 'cm',
        item.weight_kg != null && item.weight_kg + 'kg',
        item.age != null && item.age + '歳',
        item.p_size_cm != null && 'P' + item.p_size_cm,
    ]
        .filter(Boolean)
        .join(' · ');

    return (
        <Link
            to={to}
            className="group flex min-w-0 gap-3 rounded-[20px] border border-[#e9e4db] bg-white p-2.5 shadow-[0_3px_10px_#17202b08] transition hover:border-[#c4a36a] hover:shadow-md sm:gap-4 sm:p-3"
        >
            <div className="relative flex w-[32%] max-w-36 shrink-0 items-center justify-center overflow-hidden rounded-[13px] bg-linear-to-br from-[#f5e9d2] to-[#dbc49e]">
                {photo?.url ? (
                    <img src={photo.url} loading="lazy" alt="" className="absolute inset-0 size-full object-cover" />
                ) : (
                    <span aria-hidden="true" className="pb-4 text-3xl font-bold text-[#735935]">
                        {Array.from(item.public_name)[0]}
                    </span>
                )}
                {showOnline && (
                    <span
                        className={`absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 py-1.5 text-[11px] font-bold text-white ${item.is_online ? 'bg-[#126048]/95' : 'bg-[#344052]/90'}`}
                    >
                        <span
                            className={`size-1.5 rounded-full ${item.is_online ? 'bg-emerald-300' : 'bg-slate-300'}`}
                        />
                        {item.is_online ? 'オンライン' : 'オフライン'}
                    </span>
                )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-0.5 pr-1">
                <div className="flex items-center justify-between gap-1">
                    <h2 className="truncate text-lg font-bold leading-6">{item.public_name}</h2>
                    <BookingIcon name="arrow" className="size-4 text-slate-400 group-hover:text-slate-800" />
                </div>
                {profile && <p className="text-xs leading-5 text-slate-600">{profile}</p>}
                <div className="flex flex-wrap items-center gap-x-3 text-xs text-slate-600">
                    {item.review_count ? (
                        <span>
                            <span className="mr-1 text-[#ac721a]">★</span>
                            <strong className="text-[#17202b]">{item.rating_average.toFixed(1)}</strong>（
                            {item.review_count}件）
                        </span>
                    ) : (
                        <span>レビューなし</span>
                    )}
                    <span className="inline-flex items-center gap-1" aria-label={`お気に入り${item.favorite_count}件`}>
                        <svg
                            className="size-3.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                        >
                            <path d="M5 3h14v18l-7-4-7 4z" />
                        </svg>
                        {item.favorite_count}
                    </span>
                </div>
                {duration == null ? (
                    <p className="mt-1 line-clamp-2 min-h-12 break-words border-t border-slate-100 pt-2 text-[13px] leading-5 text-slate-600">
                        {item.bio_excerpt || '公開プロフィールを見る'}
                    </p>
                ) : (
                    <>
                        <div className="mt-1 flex items-center gap-1 border-t border-slate-100 pt-2 text-xs font-medium text-slate-600">
                            <BookingIcon name="clock" className="size-3.5" />
                            {formatTravelTimeEstimate(item.travel_mode, item.walking_time_range)}
                        </div>
                        <p className="text-base font-bold leading-6">
                            {buildEstimatedPriceLabel(duration, item.estimated_total_amount)}
                        </p>
                    </>
                )}
            </div>
        </Link>
    );
}
