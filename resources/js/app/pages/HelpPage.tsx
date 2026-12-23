import { useLayoutEffect } from 'react';
import type { HelpContext } from '../layouts/SupportLayout';
import { Link, useOutletContext } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { usePageTitle } from '../hooks/usePageTitle';
import { useSupportInfo } from '../hooks/useSupportInfo';
import { inquiryCategory } from '../lib/supportTickets';
import type { HelpFaqItem } from '../lib/types';

const categories = [
    { value: 'service', label: 'サービス' },
    { value: 'account', label: 'アカウント' },
    { value: 'booking', label: '予約' },
    { value: 'payment', label: '支払い' },
    { value: 'safety', label: '安全・通報' },
];

function normalize(text: string) {
    return text
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 96));
}

function contactPath(category: string) {
    return inquiryCategory(category) ? '/contact?category=' + category : '/contact';
}

export function HelpPage() {
    usePageTitle('ヘルプ');
    const { data: faqs, failed, retry } = useSupportInfo('/help/faqs');
    const { filters, setFilters, scroll } = useOutletContext<HelpContext>();
    const { query, category, open } = filters;

    // Restore after the FAQ list has loaded, when answers have their final height.
    useLayoutEffect(() => {
        if (!faqs) return;
        if (scroll.current) window.scrollTo(0, scroll.current);
        const remember = () => {
            scroll.current = window.scrollY;
        };
        window.addEventListener('scroll', remember, { passive: true });
        return () => window.removeEventListener('scroll', remember);
    }, [faqs, scroll]);
    const terms = normalize(query).split(/\s+/).filter(Boolean);
    const groups = [...categories];
    for (const faq of faqs ?? []) {
        if (!groups.some((group) => group.value === faq.category))
            groups.push({ value: faq.category, label: 'その他' });
    }
    const matches = groups
        .filter((group) => !category || group.value === category)
        .map((group) => ({
            ...group,
            items: (faqs ?? []).filter((faq) => {
                if (faq.category !== group.value) return false;
                const text = normalize([group.label, faq.question, faq.answer].join(' '));
                return terms.every((term) => text.includes(term));
            }),
        }))
        .filter((group) => group.items.length);
    const count = matches.reduce((total, group) => total + group.items.length, 0);

    return (
        <div className="space-y-4">
            <section className="rounded-2xl border border-[#ebdec6] bg-linear-to-br from-[#fffaf1] to-[#f6ead3] px-[16px] pb-[16px] sm:px-6 sm:pb-6">
                <div className="flex min-h-[84px] items-center justify-between gap-2 py-2 sm:min-h-25">
                    <h1 className="text-[24px] font-bold tracking-tight sm:text-[28px]">よくある質問</h1>
                    <HelpMark />
                </div>
                <label className="flex min-h-12 items-center gap-[10px] rounded-xl border border-[#d8cbb8] bg-white px-3 shadow-xs focus-within:ring-2 focus-within:ring-[#815721]">
                    <BookingIcon name="search" className="size-[20px] text-slate-500" />
                    <input
                        type="search"
                        value={query}
                        onChange={(e) => setFilters({ ...filters, query: e.target.value })}
                        aria-label="よくある質問を検索"
                        placeholder="予約、本人確認などで検索"
                        className="min-h-11 min-w-0 grow text-base outline-none placeholder:text-sm placeholder:text-slate-500 @max-[16rem]:placeholder:text-[13px]"
                    />
                </label>
            </section>
            <div className="grid grid-cols-1 divide-y @min-[19rem]:grid-cols-2 @min-[19rem]:divide-x @min-[19rem]:divide-y-0 divide-slate-200 rounded-2xl border border-slate-200 bg-white py-2">
                <Link
                    to="/contact?category=booking"
                    className="flex min-h-11 items-center justify-center gap-1.5 px-2 text-[13px] font-bold hover:underline sm:text-sm"
                >
                    <BookingIcon name="calendar" className="size-5 text-[#815721]" />
                    予約のトラブル
                </Link>
                <Link
                    to="/contact?category=safety"
                    className="flex min-h-11 items-center justify-center gap-1.5 px-2 text-[13px] font-bold hover:underline sm:text-sm"
                >
                    <BookingIcon name="shield" className="size-5 text-[#21664e]" />
                    安全に関する相談
                </Link>
            </div>
            {failed ? (
                <ListLoadError retry={retry} />
            ) : !faqs ? (
                <p role="status" className="py-6 text-center">
                    質問を読み込み中…
                </p>
            ) : !faqs.length ? (
                <p role="status" className="py-6 text-center">
                    現在、掲載中の質問はありません。
                </p>
            ) : (
                <>
                    <div
                        role="group"
                        aria-label="質問のカテゴリ"
                        className="grid grid-cols-2 gap-[8px] @min-[17rem]:grid-cols-3 @min-[40rem]:grid-cols-6"
                    >
                        {[{ value: '', label: 'すべて' }, ...groups].map(({ value, label }) => (
                            <button
                                key={value}
                                type="button"
                                aria-pressed={value === category}
                                onClick={() => setFilters({ ...filters, category: value })}
                                className="min-h-11 rounded-full border border-slate-200 bg-white px-1 text-[13px] font-semibold hover:border-slate-400 aria-pressed:border-[#17202b] aria-pressed:bg-[#17202b] aria-pressed:text-white"
                            >
                                {label}
                            </button>
                        ))}
                    </div>
                    <div
                        role="status"
                        className={terms.length || category ? 'text-sm font-semibold text-slate-600' : 'sr-only'}
                    >
                        {count}件の質問
                    </div>
                    {!count && (
                        <section className="rounded-2xl border border-slate-200 bg-white p-5 text-center">
                            <h2 className="font-bold">該当する質問が見つかりません</h2>
                            <button
                                type="button"
                                className="mt-2 min-h-11 font-semibold text-[#815721] underline underline-offset-4"
                                onClick={() => {
                                    setFilters({ category: '', query: '', open: [] });
                                }}
                            >
                                検索と絞り込みを解除
                            </button>
                        </section>
                    )}
                    {matches.map((group) => (
                        <section key={group.value}>
                            <h2 className="mb-2 px-1 pt-1 text-base font-bold">{group.label}</h2>
                            <div className="divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
                                {group.items.map((faq) => (
                                    <Question
                                        key={faq.id}
                                        faq={faq}
                                        terms={terms}
                                        open={open.includes(faq.id)}
                                        toggle={() =>
                                            setFilters((prev) => ({
                                                ...prev,
                                                open: prev.open.includes(faq.id)
                                                    ? prev.open.filter((id) => id !== faq.id)
                                                    : [...prev.open, faq.id],
                                            }))
                                        }
                                    />
                                ))}
                            </div>
                        </section>
                    ))}
                </>
            )}
            <section className="rounded-2xl border border-slate-200 bg-white p-4 text-center sm:p-6">
                <h2 className="mb-3 font-bold">解決しない場合は</h2>
                <Link
                    className="mx-auto flex min-h-12 max-w-sm items-center justify-center gap-2 rounded-full bg-[#17202b] px-4 @max-[16rem]:px-1 font-bold text-white hover:bg-slate-700"
                    to={contactPath(category)}
                >
                    <BookingIcon name="support" className="size-5 @max-[16rem]:hidden" />
                    運営に問い合わせる
                </Link>
            </section>
        </div>
    );
}

function answerExcerpt(faq: HelpFaqItem, terms: string[]) {
    if (!terms.length) return null;
    const question = normalize(faq.question);
    const answer = faq.answer.normalize('NFKC');
    const normalized = normalize(answer);
    const term = terms.find((word) => !question.includes(word) && normalized.includes(word));
    if (!term) return null;
    const index = normalized.indexOf(term);
    const start = Math.max(0, index - 8);
    const end = index + term.length;
    return (
        <span className="mt-1 block text-[13px] font-normal leading-5 text-slate-600 group-open:hidden">
            {start > 0 && '…'}
            {answer.slice(start, index)}
            <mark className="rounded-sm bg-[#fae5b7] font-semibold text-[#633d0b]">{answer.slice(index, end)}</mark>
            {answer.slice(end, end + 14)}
            {end + 14 < answer.length && '…'}
        </span>
    );
}

function Question({
    faq,
    terms,
    open,
    toggle,
}: {
    faq: HelpFaqItem;
    terms: string[];
    open: boolean;
    toggle: () => void;
}) {
    return (
        <details open={open} className="group">
            <summary
                onClick={(event) => {
                    event.preventDefault();
                    toggle();
                }}
                className="flex min-h-14 cursor-pointer list-none items-center gap-[12px] rounded-xl px-[16px] py-3 @max-[16rem]:gap-[6px] @max-[16rem]:px-[10px] font-semibold leading-6 hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden"
            >
                <span aria-hidden="true" className="self-start text-base font-bold @max-[16rem]:hidden text-[#946320]">
                    Q
                </span>
                <span className="grow">
                    {faq.question}
                    {answerExcerpt(faq, terms)}
                </span>
                <BookingIcon name="arrow" className="size-[16px] rotate-90 text-slate-600 group-open:-rotate-90" />
            </summary>
            <div className="px-4 pb-2 pl-10 text-slate-700 @max-[16rem]:px-[12px] sm:px-5 sm:pl-11">
                <p className="leading-7 whitespace-pre-line">{faq.answer}</p>
                <Link
                    className="mt-1 inline-flex min-h-11 items-center gap-1 font-semibold text-[#21664e] hover:underline"
                    to={contactPath(faq.category)}
                >
                    この内容で問い合わせる
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            </div>
        </details>
    );
}

function HelpMark() {
    return (
        <svg
            aria-hidden="true"
            viewBox="0 0 104 68"
            className="w-[29%] max-w-26 shrink-0 @max-[14rem]:hidden"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d="M54 29h25a13 13 0 0 1 13 13v1c0 5-2 9-6 11l3 9-14-7H54a13.5 13.5 0 1 1 0-27Z" fill="#21664e" />
            <path
                d="M23 8h24a17 17 0 0 1 17 17v2a17 17 0 0 1-17 17H31l-17 9 4-10A17 17 0 0 1 6 27v-2A17 17 0 0 1 23 8Z"
                fill="#fff"
                stroke="#80551c"
                strokeWidth="2.5"
            />
            <path d="M29 21a6 6 0 1 1 9 5q-3 1-3 4m0 5v.2" stroke="#80551c" strokeWidth="3.7" />
            <path d="M64 44h.2m7 0h.2m7 0h.2" stroke="white" strokeWidth="3.6" />
            <path
                d="m79 4 2 7 7 2-7 2-2 7-2-7-7-2 7-2Zm-44 46 1.5 5 5 1.5-5 1.5-1.5 5-1.5-5-5-1.5 5-1.5Z"
                fill="#cf9138"
            />
        </svg>
    );
}
