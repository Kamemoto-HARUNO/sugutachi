import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { BookingIcon } from '../booking/BookingIcon';
import { StickyHeroHeader, type StickyHeroHeaderAction } from './StickyHeroHeader';
import { formatJstDateTime } from '../../lib/datetime';
import { DISCOVERY_HERO_TITLE } from '../../lib/discovery';

export const container = 'mx-auto w-full max-w-[1080px] px-3.5 sm:px-6';
export const notice = 'rounded-2xl border border-[#e9e4db] bg-white p-5 text-center text-sm leading-6 text-slate-600';
export const action =
    'mt-3 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#17202b] px-5 text-sm font-bold text-white';

export function SearchHeader({
    home,
    title,
    actions,
    refresh,
    loading,
    updated,
    children,
}: {
    home: boolean;
    title: string;
    actions: StickyHeroHeaderAction[];
    refresh?: () => void;
    loading: boolean;
    updated?: Date;
    children: ReactNode;
}) {
    return (
        <header className="bg-linear-to-br from-[#14202e] to-[#25374c] text-white">
            <div
                className={
                    container +
                    ' pt-2 pb-4 sm:py-5 md:max-lg:[&_a.rounded-full]:px-2 md:max-lg:[&_a.rounded-full]:whitespace-nowrap'
                }
            >
                <StickyHeroHeader actions={actions} />
                {home ? (
                    <div className="mt-1 mb-3 sm:mt-4 sm:mb-4">
                        <h1 className="text-lg font-bold tracking-wide min-[360px]:text-[21px] sm:text-3xl">
                            {DISCOVERY_HERO_TITLE}
                        </h1>
                        <p className="mt-1 text-xs leading-5 text-slate-200 sm:text-sm">
                            出張リラクゼーション・ボディケア・もみほぐし
                        </p>
                    </div>
                ) : (
                    <div className="mt-1 mb-2 flex min-h-11 items-center justify-between gap-1 sm:mt-4">
                        <h1 className="text-lg font-bold tracking-wide sm:text-2xl">{title}</h1>
                        {refresh && (
                            <button
                                type="button"
                                aria-label="検索結果を更新"
                                onClick={refresh}
                                disabled={loading}
                                className="flex min-h-11 min-w-11 items-center justify-center gap-1 text-xs font-semibold text-[#f3deb5]"
                            >
                                <BookingIcon
                                    name="refresh"
                                    className={`size-4 ${loading ? 'motion-safe:animate-spin' : ''}`}
                                />
                                {updated && formatJstDateTime(updated, { hour: '2-digit', minute: '2-digit' })} 更新
                            </button>
                        )}
                    </div>
                )}
                {children}
            </div>
        </header>
    );
}

export function GuideLinks() {
    return (
        <nav
            aria-label="ご利用ガイド"
            className="mb-2 grid grid-cols-2 divide-x divide-[#e9e4db] rounded-xl border border-[#e9e4db] bg-white text-[13px] font-bold"
        >
            <Link to="/first-time" className="flex min-h-11 items-center justify-center gap-1 hover:underline">
                はじめての方へ <BookingIcon name="arrow" className="size-4 text-[#966524]" />
            </Link>
            <Link to="/help" className="flex min-h-11 items-center justify-center gap-1 hover:underline">
                よくある質問 <BookingIcon name="arrow" className="size-4 text-[#966524]" />
            </Link>
        </nav>
    );
}

export function SearchNotes({ home, managePlaces = false }: { home: boolean; managePlaces?: boolean }) {
    return (
        <>
            {home && (
                <section className="mt-6 rounded-2xl border border-[#e9e4db] bg-white p-4 sm:p-6">
                    <h2 className="flex items-center gap-2 font-bold">
                        <BookingIcon name="shield" className="size-5 text-[#19543f]" />
                        安心してご利用いただくために
                    </h2>
                    <div className="mt-3 space-y-2 text-[13px] leading-6 text-slate-600 sm:text-sm">
                        <p>
                            掲載するタチキャストは全員、18歳以上で本人確認済みです。正確な位置は公開せず、移動時間の目安や料金、レビューで比較できます。
                        </p>
                        <p>
                            リラクゼーションを目的としたサービスです。医療・治療・性的サービスを想起させる表現や直接取引は禁止しています。
                        </p>
                    </div>
                    <Link
                        to="/first-time"
                        className="mt-2 flex min-h-11 items-center justify-between gap-2 border-t border-slate-100 pt-2 text-sm font-bold text-[#815b23]"
                    >
                        予約の流れ・料金・安全対策を見る
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </section>
            )}
            <details className="mt-4 rounded-2xl border border-[#e9e4db] bg-white px-4 text-[13px] leading-6 text-slate-600">
                <summary className="cursor-pointer py-3 font-semibold text-[#17202b]">
                    掲載条件・住所の公開範囲・お支払い
                </summary>
                <div className="space-y-2 pb-4">
                    <p>
                        {!home && '18歳以上で本人確認済みのタチキャストのみ掲載しています。'}
                        ブロック中の相手や停止中のアカウントは表示されません。
                    </p>
                    <p>
                        移動時間と料金は目安です。オンラインでも受付状況によっては予約できない場合があります。空き時間は詳細画面でご確認ください。
                    </p>
                    <p>
                        検索だけで住所やピンの位置は相手に伝わりません。お申し込み後、予約確定までは都道府県と市区町村のみ、確定後は確定時点の住所とピンの位置などが共有されます。
                    </p>
                    <p>
                        お支払いはカード決済のみです。予定予約ではカードの利用枠を確保してから相手の承認を待ちます。直接取引は禁止です。
                    </p>
                    {managePlaces && (
                        <Link
                            className="inline-flex min-h-11 items-center font-bold underline"
                            to="/user/service-addresses"
                        >
                            待ち合わせ場所を管理
                        </Link>
                    )}
                </div>
            </details>
        </>
    );
}

type SortOption = { value: string; label: string };

export function SearchToolbar({
    options,
    sort,
    changeSort,
    active,
    openFilters,
    clear,
    children,
}: {
    options: SortOption[];
    sort: SortOption;
    changeSort: (value: string) => void;
    active: (string | false)[];
    openFilters: () => void;
    clear: () => void;
    children: ReactNode;
}) {
    return (
        <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
                {children}
                <div className="flex items-center gap-2">
                    <label className="relative flex min-h-11 items-center gap-1 rounded-lg text-[13px] font-semibold focus-within:ring-2 focus-within:ring-amber-600">
                        {sort.label}
                        <BookingIcon name="arrow" className="size-3.5 rotate-90" />
                        <select
                            aria-label="並び順"
                            value={sort.value}
                            onChange={(event) => changeSort(event.target.value)}
                            className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                        >
                            {options.map((option) => (
                                <option key={option.value} value={option.value}>
                                    {option.label}
                                </option>
                            ))}
                        </select>
                    </label>
                    <button
                        className={`flex min-h-11 items-center gap-1 rounded-xl border px-2.5 text-[13px] font-semibold ${active.length ? 'border-[#17202b] bg-[#17202b] text-white' : 'border-slate-300 bg-white'}`}
                        onClick={openFilters}
                    >
                        <BookingIcon name="filter" className="size-4" />
                        絞り込み{active.length > 0 && ` (${active.length})`}
                    </button>
                </div>
            </div>
            {active.length > 0 && (
                <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-[#ebe7de] px-3 text-xs">
                    <span className="py-2 leading-5">{active.join(' ／ ')}</span>
                    <button className="min-h-11 min-w-11 shrink-0 font-bold underline" onClick={clear}>
                        解除
                    </button>
                </div>
            )}
        </>
    );
}
