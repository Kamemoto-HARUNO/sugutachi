import { useRef, useState, useEffect, type ReactNode } from 'react';
import { BookingIcon } from '../booking/BookingIcon';
import type { ReviewSummary, TherapistMenu } from '../../lib/types';
import { formatJstDate } from '../../lib/datetime';
import {
    formatCurrency,
    formatMenuHourlyRateLabel,
    formatMenuMinimumDurationLabel,
    isFreeMenu,
} from '../../lib/discovery';

export function ProfileSheet({
    title,
    close,
    children,
    footer,
}: {
    title: string;
    close: () => void;
    children: ReactNode;
    footer?: ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const el = ref.current!;
        const overflow = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        el.showModal();
        return () => {
            el.close();
            document.body.style.overflow = overflow;
        };
    }, []);
    return (
        <dialog
            ref={ref}
            aria-label={title}
            onCancel={close}
            onClick={(e) => {
                if (e.target === e.currentTarget) close();
            }}
            className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-transparent p-0 text-[#17202b] backdrop:bg-slate-950/50 open:flex open:items-end open:justify-center sm:open:items-center sm:p-5"
        >
            <section className="flex max-h-[92dvh] w-full max-w-lg flex-col rounded-t-3xl bg-white pb-[env(safe-area-inset-bottom)] sm:rounded-3xl">
                <header className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-5 py-2">
                    <h2 className="text-lg font-bold">{title}</h2>
                    <button
                        type="button"
                        onClick={close}
                        className="min-h-11 text-sm font-semibold text-slate-600"
                        aria-label={title + 'を閉じる'}
                    >
                        閉じる
                    </button>
                </header>
                <div className="min-h-0 overflow-y-auto overscroll-contain p-5">{children}</div>
                {footer && <div className="shrink-0 border-t border-slate-100 p-4">{footer}</div>}
            </section>
        </dialog>
    );
}

export function ProfileIntro({ bio }: { bio: string }) {
    const [expanded, setExpanded] = useState(false);
    const [overflow, setOverflow] = useState(false);
    const ref = useRef<HTMLParagraphElement>(null);
    useEffect(() => {
        const el = ref.current!;
        if (expanded) return;
        const resize = new ResizeObserver(() => setOverflow(el.scrollHeight > el.clientHeight + 1));
        resize.observe(el);
        return () => resize.disconnect();
    }, [bio, expanded]);
    return (
        <section>
            <h2 className="mb-2 text-base font-bold">自己紹介</h2>
            <p
                ref={ref}
                className={'whitespace-pre-wrap text-sm leading-6 text-slate-700 ' + (expanded ? '' : 'line-clamp-4')}
            >
                {bio}
            </p>
            {(expanded || overflow) && (
                <button
                    type="button"
                    aria-expanded={expanded}
                    className="flex min-h-11 items-center gap-1 text-sm font-bold text-[#21664e]"
                    onClick={() => setExpanded(!expanded)}
                >
                    {expanded ? '閉じる' : '続きを読む'}
                    <BookingIcon name="arrow" className={expanded ? 'size-4 -rotate-90' : 'size-4 rotate-90'} />
                </button>
            )}
        </section>
    );
}

export function minimumMenuPrice(menu: TherapistMenu) {
    return isFreeMenu(menu) ? '無料' : formatCurrency(menu.base_price_amount) + '〜';
}

export function ProfileMenus({
    menus,
    selected,
    onSelect,
}: {
    menus: TherapistMenu[];
    selected: TherapistMenu | null;
    onSelect?: (menu: TherapistMenu) => void;
}) {
    return (
        <section aria-label="メニュー" className="space-y-3">
            <div className="flex items-center justify-between">
                <h2 className="text-lg font-bold">メニュー</h2>
                {onSelect && <span className="text-xs text-slate-600">タップして選択</span>}
            </div>
            {menus.map((menu) => {
                const active = !!onSelect && selected?.public_id === menu.public_id;
                const body = (
                    <>
                        <span className="flex items-center gap-2">
                            {onSelect && (
                                <span
                                    className={`grid size-5 shrink-0 place-items-center rounded-full ${active ? 'bg-[#21664e] text-white' : 'border border-slate-300 bg-white'}`}
                                >
                                    {active && <BookingIcon name="check" className="size-4" />}
                                </span>
                            )}
                            <span className="flex-1 font-bold">{menu.name}</span>
                            <span className="text-base font-bold tabular-nums">{minimumMenuPrice(menu)}</span>
                        </span>
                        <span className={'mt-1.5 block text-xs leading-5 text-slate-600 ' + (onSelect ? 'pl-7' : '')}>
                            {formatMenuMinimumDurationLabel(menu)}
                            {!isFreeMenu(menu) &&
                                menu.minimum_duration_minutes !== 60 &&
                                ' ・ ' + formatMenuHourlyRateLabel(menu)}
                        </span>
                        {menu.description && (
                            <span className="mt-3 block border-t border-black/5 pt-2.5 text-sm leading-6 whitespace-pre-wrap text-slate-700">
                                {menu.description}
                            </span>
                        )}
                    </>
                );
                const style =
                    'block w-full rounded-2xl border p-4 text-left ' +
                    (active ? 'border-[#21664e] bg-[#f4fbf7] ring-1 ring-[#21664e]' : 'border-slate-200 bg-white');
                return onSelect ? (
                    <button
                        key={menu.public_id}
                        aria-pressed={active}
                        type="button"
                        className={style}
                        onClick={() => onSelect(menu)}
                    >
                        {body}
                    </button>
                ) : (
                    <article key={menu.public_id} className={style}>
                        {body}
                    </article>
                );
            })}
            {!menus.length ? (
                <p className="text-sm text-slate-600">現在、受付中のメニューはありません。</p>
            ) : (
                menus.some((m) => !isFreeMenu(m)) && (
                    <p className="text-xs leading-5 text-slate-600">
                        表示は最短利用時間の基本料金です。移動費や手数料を含む合計は見積もりで確認できます。
                    </p>
                )
            )}
        </section>
    );
}
function formatReviewDate(value: string): string {
    return (
        formatJstDate(value, {
            year: 'numeric',
            month: 'numeric',
            day: 'numeric',
        }) ?? '日付不明'
    );
}

function buildReviewMeta(review: ReviewSummary): string {
    const labels = [
        review.rating_manners ? `やり取り ${review.rating_manners}/5` : null,
        review.rating_skill ? `対応 ${review.rating_skill}/5` : null,
        review.rating_cleanliness ? `清潔感 ${review.rating_cleanliness}/5` : null,
        review.rating_safety ? `安心感 ${review.rating_safety}/5` : null,
    ].filter(Boolean);

    return labels.length > 0 ? labels.join(' / ') : '総合評価を反映しています。';
}

export function ReviewCard({ review, preview = false }: { review: ReviewSummary; preview?: boolean }) {
    return (
        <article className="space-y-2 text-sm">
            <div className="flex items-center justify-between">
                <strong>
                    <span className="text-[#ac721a]">★ </span>
                    {review.rating_overall.toFixed(1)}
                </strong>
                <span className="text-xs text-slate-500">{formatReviewDate(review.created_at)}</span>
            </div>
            <p
                className={
                    preview ? 'line-clamp-3 leading-6 text-slate-700' : 'whitespace-pre-wrap leading-6 text-slate-700'
                }
            >
                {review.public_comment || 'コメントなし'}
            </p>
            {!preview && <p className="text-xs leading-5 text-slate-600">{buildReviewMeta(review)}</p>}
        </article>
    );
}
