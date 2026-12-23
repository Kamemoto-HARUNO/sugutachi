import { Link, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { aspects, RatingBreakdown, scores, Star, Stars } from '../components/reviews/ReviewRatings';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatJstDateTime } from '../lib/datetime';
import type { ReviewSummary } from '../lib/types';

const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:px-5';
const descending = [...scores].reverse();
function average(values: (number | null)[]) {
    const ratings = values.filter((v) => v !== null);
    return ratings.length ? (ratings.reduce((sum, n) => sum + n, 0) / ratings.length).toFixed(2) : '—';
}

function Summary({ reviews }: { reviews: ReviewSummary[] }) {
    const overall = reviews.map((r) => r.rating_overall);
    return (
        <section className={card} aria-label="公開レビューの集計">
            <div className="flex items-center gap-4 sm:gap-8">
                <div className="shrink-0 text-center">
                    <h2 className="text-xs font-semibold text-slate-600">平均評価</h2>
                    <div className="my-2 flex items-center justify-center gap-1.5 text-3xl font-bold tabular-nums text-[#185740] sm:text-4xl">
                        <Star className="size-6" />
                        {average(overall)}
                    </div>
                    <p className="text-xs text-slate-600">公開中 {reviews.length}件</p>
                </div>
                <ol className="min-w-0 flex-1 text-xs tabular-nums" aria-label="星ごとの件数">
                    {descending.map((score) => {
                        const count = overall.filter((value) => value === score).length;
                        return (
                            <li key={score} className="flex min-h-6 items-center gap-2">
                                <span className="flex items-center gap-1 font-semibold">
                                    {score}
                                    <Star className="size-3" />
                                </span>
                                <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100">
                                    <span
                                        className="block h-full rounded-full bg-[#278463]"
                                        style={{ width: (100 * count) / reviews.length + '%' }}
                                    />
                                </span>
                                <span className="min-w-7 text-right text-slate-600">{count}件</span>
                            </li>
                        );
                    })}
                </ol>
            </div>
            <details className="group mt-3 -mb-2 border-t border-slate-100">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-[13px] font-semibold [&::-webkit-details-marker]:hidden">
                    項目別の平均評価
                    <BookingIcon
                        name="arrow"
                        className="ml-auto size-4 rotate-90 text-slate-500 group-open:-rotate-90"
                    />
                </summary>
                <dl className="mb-3 grid gap-2 text-[13px] sm:grid-cols-2 sm:gap-x-6">
                    {aspects.map(([key, label]) => (
                        <div key={key} className="flex items-center justify-between gap-1">
                            <dt className="text-slate-600">{label}</dt>
                            <dd className="flex items-center gap-1 font-semibold tabular-nums">
                                <Star className="size-3.5" />
                                {average(reviews.map((r) => r[key]))}
                            </dd>
                        </div>
                    ))}
                </dl>
                <p className="mb-3 text-xs text-slate-500">評価が入力されたレビューのみ集計しています。</p>
            </details>
        </section>
    );
}

function ReviewCard({ review }: { review: ReviewSummary }) {
    const hasRatings = aspects.some(([key]) => review[key] !== null);
    return (
        <li className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Stars value={review.rating_overall} />
                <time dateTime={review.created_at} className="text-xs tabular-nums text-slate-600">
                    {formatJstDateTime(review.created_at, { year: 'numeric', month: 'long', day: 'numeric' })}
                </time>
            </div>
            {review.public_comment?.trim() ? (
                <p className="my-3 whitespace-pre-wrap leading-6">{review.public_comment}</p>
            ) : (
                <p className="my-3 text-[13px] text-slate-500">コメントなし</p>
            )}
            <div className="relative -mb-2 min-h-11 border-t border-slate-100">
                {hasRatings && (
                    <details className="group">
                        <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1 text-[13px] font-semibold text-slate-700 [&::-webkit-details-marker]:hidden">
                            項目別評価
                            <BookingIcon name="arrow" className="size-4 rotate-90 group-open:-rotate-90" />
                        </summary>
                        <div className="pb-3">
                            <RatingBreakdown review={review} />
                        </div>
                    </details>
                )}
                {review.booking_public_id && (
                    <Link
                        className="absolute top-0 right-0 flex min-h-11 items-center gap-1 text-[13px] font-semibold text-[#21664e]"
                        to={'/therapist/bookings/' + review.booking_public_id}
                    >
                        予約詳細
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                )}
            </div>
        </li>
    );
}

function ReviewList({ reviews }: { reviews: ReviewSummary[] }) {
    const [params, setParams] = useSearchParams();
    const filter = params.get('filter');
    const comments = filter === 'with_comment' || params.get('comments') === '1';
    const rating = filter === 'high_rating' ? 'high' : (params.get('rating') ?? 'all');
    function change(nextRating: string, nextComments: boolean) {
        const next = new URLSearchParams(params);
        next.delete('filter');
        if (nextRating === 'all') next.delete('rating');
        else next.set('rating', nextRating);
        if (nextComments) next.set('comments', '1');
        else next.delete('comments');
        setParams(next, { replace: true });
    }
    const filtered = reviews.filter(
        (r) =>
            (!comments || r.public_comment?.trim()) &&
            (rating === 'all' || (rating === 'high' ? r.rating_overall >= 4 : r.rating_overall === Number(rating))),
    );
    if (!reviews.length)
        return (
            <section className={card + ' text-center'}>
                <div className="px-2 py-7">
                    <Star className="mx-auto mb-3 size-9" />
                    <h2 className="font-bold">まだ公開レビューはありません</h2>
                    <p className="mt-2 text-[13px] leading-5 text-slate-600">
                        利用者から届いた評価とコメントがここに表示されます。
                    </p>
                </div>
            </section>
        );
    return (
        <>
            <Summary reviews={reviews} />
            <section aria-label="利用者からのレビュー">
                <div className="mb-2 flex items-center justify-between px-1">
                    <h2 className="font-bold">利用者からのレビュー</h2>
                    <span className="text-xs text-slate-600">{filtered.length}件・新着順</span>
                </div>
                <div className="mb-3 grid grid-cols-2 gap-2">
                    <label className="relative">
                        <select
                            aria-label="評価で絞り込み"
                            className="min-h-11 w-full appearance-none rounded-xl border border-slate-200 bg-white pr-8 pl-3 text-[13px] font-semibold"
                            value={rating}
                            onChange={(e) => change(e.target.value, comments)}
                        >
                            <option value="all">すべての評価</option>
                            <option value="high">星4以上</option>
                            {descending.map((score) => (
                                <option key={score} value={score}>
                                    星{score}
                                </option>
                            ))}
                        </select>
                        <BookingIcon
                            name="arrow"
                            className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 rotate-90 text-slate-500"
                        />
                    </label>
                    <button
                        type="button"
                        aria-pressed={comments}
                        onClick={() => change(rating, !comments)}
                        className="flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold aria-pressed:border-[#21664e] aria-pressed:bg-[#21664e] aria-pressed:text-white"
                    >
                        <BookingIcon name={comments ? 'check' : 'message'} className="size-4" />
                        コメントあり
                    </button>
                </div>
                {filtered.length ? (
                    <ul className="space-y-3">
                        {filtered.map((review) => (
                            <ReviewCard key={review.id} review={review} />
                        ))}
                    </ul>
                ) : (
                    <div className={card + ' text-center'}>
                        <p className="mt-3">条件に合うレビューはありません。</p>
                        <button
                            type="button"
                            className="mt-2 min-h-11 font-semibold text-[#21664e] underline"
                            onClick={() => change('all', false)}
                        >
                            絞り込みを解除
                        </button>
                    </div>
                )}
            </section>
        </>
    );
}

export function TherapistReviewsPage() {
    usePageTitle('受け取ったレビュー');
    const { account } = useAuth();
    const { data, failed, retry } = useDashboardData<ReviewSummary[]>('/me/reviews');
    const reviews = data?.filter(
        (r) => r.reviewee_account_id === account?.public_id && r.reviewer_role === 'user' && r.status === 'visible',
    );
    return (
        <DashboardListLayout
            title="レビュー"
            role="therapist"
            action={
                <button
                    type="button"
                    aria-label="更新"
                    onClick={retry}
                    className="flex min-h-11 min-w-11 items-center justify-end gap-1 justify-self-end text-[#21664e]"
                >
                    <BookingIcon name="refresh" className="size-4" />
                    <span className="hidden min-[360px]:inline">更新</span>
                </button>
            }
        >
            {failed ? (
                <ListLoadError retry={retry} />
            ) : !reviews ? (
                <p role="status" className="py-8 text-center">
                    読み込み中…
                </p>
            ) : (
                <ReviewList reviews={reviews} />
            )}
            <Link
                to="/therapist/profile"
                className="flex min-h-11 items-center justify-center gap-1 font-semibold text-[#21664e]"
            >
                プロフィールを編集する
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        </DashboardListLayout>
    );
}
