import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { aspects, RatingBreakdown, RatingInput, Stars, type Aspect } from '../components/reviews/ReviewRatings';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { apiRequest, ApiError } from '../lib/api';
import { bookingStatusLabel } from '../lib/bookingStatus';
import { bookingTime } from '../lib/bookingTime';
import { formatJstDateTime } from '../lib/datetime';
import { getBookingPlaceLabel } from '../lib/discovery';
import type { MessageRole } from '../lib/directMessages';
import type { ApiEnvelope, BookingDetailRecord, SubmittedReview } from '../lib/types';

const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';
const textarea =
    'mt-2 block w-full rounded-xl border border-slate-300 bg-white p-3 text-base leading-6 placeholder:text-slate-500 focus-visible:outline-2 focus-visible:outline-slate-600';

function BookingSummary({ role, booking }: { role: MessageRole; booking: BookingDetailRecord }) {
    const [broken, setBroken] = useState(false);
    const person = booking.counterparty;
    const name =
        person?.display_name || (role === 'user' ? booking.therapist_profile?.public_name || 'タチキャスト' : '利用者');
    const { date, time } = bookingTime(booking);
    return (
        <section aria-label="レビュー対象の予約" className={card + ' flex items-start gap-3'}>
            <span
                aria-hidden="true"
                className={
                    'flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full text-lg font-bold ' +
                    (role === 'user' ? 'bg-[#f5ead6] text-[#815721]' : 'bg-[#e6f2e9] text-[#21664e]')
                }
            >
                {person?.avatar_url && !broken ? (
                    <img
                        src={person.avatar_url}
                        alt=""
                        onError={() => setBroken(true)}
                        className="size-full object-cover"
                    />
                ) : (
                    Array.from(name)[0]
                )}
            </span>
            <div className="min-w-0 space-y-1 text-xs leading-5 text-slate-600">
                <h2 className="text-base font-bold text-slate-900">{name}</h2>
                <p>
                    {date} {time}
                </p>
                <p>
                    {booking.therapist_menu?.name} {booking.duration_minutes}分
                    {booking.service_address && ' ・ ' + getBookingPlaceLabel(booking, role)}
                </p>
            </div>
        </section>
    );
}

function ReviewForm({
    role,
    id,
    completes,
    onSubmitted,
}: {
    role: MessageRole;
    id: string;
    completes: boolean;
    onSubmitted: (review: SubmittedReview) => void;
}) {
    const { token } = useAuth();
    const [overall, setOverall] = useState<number | null>(null);
    const [ratings, setRatings] = useState<Record<Aspect, number | null>>({
        rating_manners: null,
        rating_skill: null,
        rating_cleanliness: null,
        rating_safety: null,
    });
    const [comment, setComment] = useState('');
    const [memo, setMemo] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const user = role === 'user';
    const count = Object.values(ratings).filter(Boolean).length;
    async function submit(e: FormEvent) {
        e.preventDefault();
        if (!token || busy || !overall) return;
        setBusy(true);
        setError('');
        try {
            const { data } = await apiRequest<ApiEnvelope<SubmittedReview>>('/bookings/' + id + '/reviews', {
                method: 'POST',
                token,
                body: {
                    rating_overall: overall,
                    ...ratings,
                    public_comment: comment.trim() || null,
                    private_feedback: memo.trim() || null,
                },
            });
            onSubmitted(data);
        } catch (err) {
            setError(
                err instanceof ApiError
                    ? err.message
                    : '送信できませんでした。通信状況を確認して、もう一度お試しください。',
            );
            setBusy(false);
        }
    }
    return (
        <form onSubmit={submit}>
            <fieldset disabled={busy} className="min-w-0 space-y-4">
                <section className={card + ' !pt-2'}>
                    <RatingInput
                        name="rating_overall"
                        label="総合評価"
                        value={overall}
                        required
                        onChange={setOverall}
                    />
                    <p className="mt-2 text-center text-xs text-slate-600">
                        {overall
                            ? ['', 'とても不満', 'やや不満', '普通', '満足', 'とても満足'][overall]
                            : '星をタップして評価してください'}
                    </p>
                    <details className="group mt-4 border-t border-slate-100">
                        <summary className="-mb-2 flex min-h-12 cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
                            項目別の評価
                            <span className="text-xs font-normal text-slate-500">
                                {count ? count + ' / 4項目' : '任意'}
                            </span>
                            <BookingIcon
                                name="arrow"
                                className="ml-auto size-4 rotate-90 text-slate-500 group-open:-rotate-90"
                            />
                        </summary>
                        <div className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">
                            {aspects.map(([key, label]) => (
                                <RatingInput
                                    key={key}
                                    name={key}
                                    label={label}
                                    value={ratings[key]}
                                    onChange={(v) => setRatings((old) => ({ ...old, [key]: v }))}
                                />
                            ))}
                        </div>
                    </details>
                </section>
                <section className={card}>
                    <label className="block">
                        <span className="flex flex-wrap items-center gap-2 font-bold">
                            <BookingIcon
                                name="message"
                                className={'size-5 ' + (user ? 'text-[#815721]' : 'text-[#21664e]')}
                            />
                            {user ? '公開コメント' : '利用者へのコメント'}
                            <span className="text-xs font-normal text-slate-500">任意</span>
                        </span>
                        <span className="mt-2 block text-[13px] leading-5 text-slate-600">
                            {user
                                ? '評価とコメントはタチキャストのプロフィールに公開されます。個人情報は書かないでください。'
                                : '評価とコメントは相手の利用者にも共有されます。'}
                        </span>
                        <textarea
                            className={textarea}
                            rows={3}
                            maxLength={500}
                            value={comment}
                            onChange={(e) => setComment(e.target.value)}
                            placeholder={
                                user ? '対応ややり取りで印象に残ったことなど' : '待ち合わせややり取りの感想など'
                            }
                        />
                    </label>
                    <p className="mt-1 text-right text-xs tabular-nums text-slate-500">{comment.length} / 500</p>
                </section>
                <details className="group rounded-2xl border border-slate-200 bg-slate-100 px-4 sm:px-5">
                    <summary className="flex min-h-16 cursor-pointer list-none items-center gap-2 text-slate-700 [&::-webkit-details-marker]:hidden">
                        <svg
                            viewBox="0 0 24 24"
                            aria-hidden="true"
                            className="size-5 shrink-0 fill-none stroke-current"
                            strokeWidth="1.8"
                        >
                            <rect x="4.5" y="10" width="15" height="11" rx="2" />
                            <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" />
                        </svg>
                        <span className="font-bold">
                            運営向けメモ<span className="mt-0.5 block text-xs font-normal">相手には非公開・任意</span>
                        </span>
                        {memo.trim() && <span className="text-xs">入力済み</span>}
                        <BookingIcon name="arrow" className="ml-auto size-4 rotate-90 group-open:-rotate-90" />
                    </summary>
                    <textarea
                        aria-label="運営向けメモ"
                        className={textarea + ' !mt-0'}
                        rows={4}
                        maxLength={2000}
                        placeholder="運営だけに伝えたいこと"
                        value={memo}
                        onChange={(e) => setMemo(e.target.value)}
                    />
                    <p className="mt-1 pb-3 text-right text-xs tabular-nums text-slate-600">{memo.length} / 2,000</p>
                </details>
                {completes && (
                    <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-[13px] leading-5 text-amber-950">
                        送信すると予約が完了します。対応が終了したことをご確認ください。
                    </p>
                )}
                {error && (
                    <p role="alert" className="text-rose-800">
                        {error}
                    </p>
                )}
                <button
                    type="submit"
                    disabled={busy || !overall}
                    className={
                        'min-h-12 w-full rounded-full font-bold text-white disabled:bg-slate-200 disabled:text-slate-600 ' +
                        (user ? 'bg-[#815721]' : 'bg-[#21664e]')
                    }
                >
                    {busy ? '送信中…' : completes ? 'レビューを送信して予約を完了する' : 'レビューを送信する'}
                </button>
            </fieldset>
        </form>
    );
}

function ReviewBody({ role, id }: { role: MessageRole; id: string }) {
    const { data: booking, failed, retry } = useDashboardData<BookingDetailRecord>('/bookings/' + id);
    const [sent, setSent] = useState<SubmittedReview | null>(null);
    const review = sent ?? booking?.my_review;
    usePageTitle(review ? '投稿したレビュー' : 'レビュー投稿');
    const path = '/' + role + '/bookings/' + id;
    const completes = role === 'user' && booking?.status === 'therapist_completed';
    const available = booking?.status === 'completed' || booking?.status === 'therapist_completed';
    const other = booking?.counterparty;
    return (
        <DashboardListLayout
            role={role}
            title={review ? '投稿したレビュー' : 'レビュー投稿'}
            back={{ to: path, label: '予約詳細' }}
        >
            {!booking ? (
                failed ? (
                    <ListLoadError retry={retry} />
                ) : (
                    <p role="status" className="py-10 text-center">
                        読み込み中…
                    </p>
                )
            ) : other?.role === role ? (
                <p role="alert" className={card}>
                    このモードでは対象の予約を確認できません。
                </p>
            ) : (
                <>
                    <BookingSummary role={role} booking={booking} />
                    {review ? (
                        <section className={card + ' space-y-4'}>
                            <div role="status" className="flex items-center gap-2 font-bold text-emerald-800">
                                <BookingIcon name="check" className="size-6 rounded-full bg-emerald-50 p-1" />
                                {sent
                                    ? completes
                                        ? 'レビューを送信し、予約を完了しました'
                                        : 'レビューを送信しました'
                                    : '投稿済み'}
                            </div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                                <Stars value={review.rating_overall} />
                                <time dateTime={review.created_at} className="text-xs text-slate-600">
                                    {formatJstDateTime(review.created_at)}
                                </time>
                            </div>
                            <RatingBreakdown review={review} />
                            <div className="border-t border-slate-100 pt-4">
                                <h2 className="font-bold">{role === 'user' ? '公開コメント' : '利用者へのコメント'}</h2>
                                {review.status === 'hidden' && (
                                    <p className="mt-1 text-xs text-slate-600">現在このレビューは非表示です。</p>
                                )}
                                <p className="mt-2 whitespace-pre-wrap leading-6">
                                    {review.public_comment || 'コメントなし'}
                                </p>
                            </div>
                            <Link
                                to={path}
                                className="flex min-h-11 items-center justify-center rounded-full border border-slate-300 font-semibold"
                            >
                                予約詳細に戻る
                            </Link>
                        </section>
                    ) : available ? (
                        <ReviewForm
                            id={id}
                            role={role}
                            completes={completes}
                            onSubmitted={(result) => {
                                setSent(result);
                                window.scrollTo({ top: 0, behavior: 'instant' });
                            }}
                        />
                    ) : (
                        <div className={card}>
                            <h2 className="font-bold">{bookingStatusLabel(booking, role)}</h2>
                            <p className="mt-2 text-slate-600">レビューは対応終了後の予約で投稿できます。</p>
                        </div>
                    )}
                    <div className="flex flex-wrap items-center justify-center gap-x-5 text-[13px] font-semibold text-slate-600">
                        <Link className="flex min-h-11 items-center hover:underline" to={'/' + role + '/bookings'}>
                            予約一覧
                        </Link>
                        {booking.message_thread.can_view && (
                            <Link className="flex min-h-11 items-center hover:underline" to={path + '/messages'}>
                                予約チャット
                            </Link>
                        )}
                        <Link className="flex min-h-11 items-center hover:underline" to={path + '/report'}>
                            通報・ブロック
                        </Link>
                    </div>
                </>
            )}
        </DashboardListLayout>
    );
}
export function BookingReviewPage({ role }: { role: MessageRole }) {
    const { publicId } = useParams();
    const { account } = useAuth();
    if (!publicId) return null;
    return <ReviewBody key={account?.public_id + role + publicId} role={role} id={publicId} />;
}
