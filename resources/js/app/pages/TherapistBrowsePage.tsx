import { useLayoutEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useNavigationType, useSearchParams } from 'react-router-dom';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BlogLatestSection } from '../components/blog/BlogLatestSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BrandMark } from '../components/brand/BrandMark';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { UserSearchCard } from '../components/discovery/UserSearchCard';
import { useAuth } from '../hooks/useAuth';
import { revealSearchResult, useDiscoveryPosition } from '../hooks/useDiscoveryPosition';
import { homePreviewLimit, useSearchData } from '../hooks/useSearchData';
import { useSeoMeta } from '../hooks/useSeoMeta';
import { formatRoleLabel, getMyPageEntryPath } from '../lib/account';
import { publicNavItems } from '../lib/navigation';
import { modes } from '../lib/registrationModes';
import type { TherapistSearchResult } from '../lib/types';

const container = 'mx-auto w-full max-w-5xl px-3 sm:px-8';
const primary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#17202b] px-4 font-bold text-white hover:bg-[#293b50]';
const textLink = 'inline-flex min-h-11 items-center gap-1 font-bold text-[#21664e] hover:underline';
const panel = 'rounded-2xl border border-slate-200 bg-white p-5 text-center leading-6';
const pageSize = 12;
const filters = [
    { name: 'online_only', label: 'オンラインのみ' },
    { name: 'high_rating', label: '星4.5以上' },
];
const site = { '@type': 'WebSite', name: 'すぐタチ', url: window.location.origin + '/' };

function resultCount(total: number | undefined, count: number, page: number) {
    const offset = (page - 1) * pageSize;
    if (total == null) return count + '名を表示';
    if (total === count) return '全' + total + '名';
    if (count === 1) return `全${total}名中 ${offset + 1}人目`;
    return `全${total}名中 ${offset + 1}〜${offset + count}名`;
}

function listPath(params: URLSearchParams) {
    return '/therapists' + (params.size ? '?' + params : '');
}

// Never carry address, booking or private mode parameters into public browsing.
function publicConditions(params: URLSearchParams) {
    const search = new URLSearchParams();
    const name = Array.from((params.get('q') ?? '').trim()).slice(0, 80).join('');
    if (name) search.set('q', name);
    for (const { name } of filters) {
        if (params.get(name) === '1') search.set(name, '1');
    }
    if (params.get('sort') === 'rating') search.set('sort', 'rating');
    return search;
}

function GuestHeader() {
    const { account, activeRole } = useAuth();
    return (
        <header className="bg-[#17202b] text-white">
            <div className={container + ' @container'}>
                <div className="flex min-h-[64px] flex-wrap items-center justify-between gap-x-2 py-[8px] @max-[17rem]:gap-x-[4px]">
                    <BrandMark compact inverse />
                    {account ? (
                        <Link className="inline-flex min-h-11 items-center font-bold" to={getMyPageEntryPath(account, activeRole)}>
                            マイページ
                        </Link>
                    ) : (
                        <nav aria-label="アカウント" className="flex flex-wrap items-center gap-3 font-bold @max-[17rem]:ml-auto @max-[17rem]:gap-[10px] @max-[17rem]:text-xs">
                            <Link className="inline-flex min-h-[44px] items-center hover:underline" to="/login">ログイン</Link>
                            <Link className="inline-flex min-h-[44px] items-center rounded-xl bg-[#f1d8a9] px-[12px] text-[#17202b] hover:bg-[#fae7c6]" to="/register">
                                無料登録
                            </Link>
                        </nav>
                    )}
                </div>
            </div>
        </header>
    );
}

function Introduction() {
    return (
        <div className="isolate grid grid-cols-1 items-center overflow-hidden rounded-[22px] bg-linear-to-r from-[#fbefda] to-[#fffaf0] px-[16px] py-[10px] @min-[17rem]:grid-cols-[minmax(0,1fr)_40%] @min-[17rem]:pr-0 @min-[33rem]:grid-cols-[minmax(0,1fr)_30%] sm:py-5 sm:pl-8">
            <div className="min-w-0">
                <p className="text-[0.75rem] font-bold text-balance text-[#805823] sm:text-sm @max-[20rem]:text-[0.6875rem]">男性向け出張リラクゼーション</p>
                <h1 tabIndex={-1} className="my-1 text-[1.45rem] leading-[1.35] font-bold tracking-tight outline-none @max-[20rem]:text-xl @max-[16rem]:text-base @min-[33rem]:text-3xl @min-[48rem]:text-4xl">
                    <span className="inline-block">今すぐ会える、</span><span className="inline-block">近くで探せる。</span>
                </h1>
                <Link to="/first-time" className={textLink}>
                    はじめての方へ <BookingIcon name="arrow" className="size-4" />
                </Link>
            </div>
            <img
                src="/images/register/tachi-card.webp"
                alt=""
                width="640"
                height="640"
                className="h-[128px] w-full object-contain mix-blend-multiply @max-[17rem]:hidden @min-[33rem]:h-[164px]"
            />
        </div>
    );
}

function RegistrationLinks() {
    const { account, hasRole, selectRole } = useAuth();
    if (account) {
        return (
            hasRole('user') ? (
                <button className={primary + ' mt-5'} onClick={() => selectRole('user')}>
                    利用者モードに切り替えて探す
                </button>
            ) : (
                <Link to="/role-select?add_role=user&return_to=%2Ftherapists" className={primary + ' mt-5'}>
                    利用者モードを追加して探す
                </Link>
            )
        );
    }
    return (
        <section className="mt-7 border-t border-slate-200 pt-6">
            <h2 className="text-lg font-bold">すぐタチをはじめる</h2>
            <p className="mt-1 leading-6 text-slate-600">
                利用者としてログインすると、待ち合わせ場所と日時を指定して移動時間や料金の目安を比較できます。
            </p>
            <div className="mt-3 grid grid-cols-1 gap-3 @min-[38rem]:grid-cols-2">
                {modes.map(({ role, image, description }) => (
                    <Link
                        key={role}
                        to={role === 'therapist' ? '/register?return_to=%2Ftherapist%2Fonboarding' : '/register'}
                        className="flex min-w-0 items-center gap-3 rounded-2xl border border-[#e9e4db] bg-white p-3 hover:border-[#c4a36a]"
                    >
                        <img src={image} alt="" width="72" height="72" loading="lazy" className="size-[72px] rounded-xl object-cover @max-[16rem]:hidden" />
                        <span className="min-w-0 flex-1">
                            <span className="block text-xs font-semibold text-[#815721]">{description}</span>
                            <span className="mt-1 block font-bold sm:text-base">{formatRoleLabel(role)}として無料登録</span>
                        </span>
                        <BookingIcon name="arrow" className="size-4 text-slate-500" />
                    </Link>
                ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3">
                <Link to="/login?return_to=%2Ftherapists" className={textLink}>ログインして検索 <BookingIcon name="arrow" className="size-4" /></Link>
                <Link to="/help" className={textLink}>よくある質問 <BookingIcon name="arrow" className="size-4" /></Link>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-600">
                ご利用は18歳以上の方が対象です。リラクゼーションを目的としたサービスです。直接取引は禁止しています。
            </p>
        </section>
    );
}

export function TherapistBrowsePage({ home = false }: { home?: boolean }) {
    const { token, account } = useAuth();
    const navigate = useNavigate();
    const { key, state } = useLocation();
    const navigation = useNavigationType();
    const [params] = useSearchParams();
    const search = publicConditions(params);
    if (home) search.delete('q');
    const query = search.get('q') ?? '';
    const [input, setInput] = useState(query);
    const requested = Number(params.get('page'));
    const page = !home && Number.isInteger(requested) && requested > 0 && requested <= 10000 ? requested : 1;
    const pathFor = (number: number) => {
        const next = new URLSearchParams(search);
        if (number > 1) next.set('page', String(number));
        return listPath(next);
    };
    const request = new URLSearchParams(search);
    request.set('limit', String(home ? homePreviewLimit : pageSize));
    request.set('page', String(page));
    const results = useSearchData<TherapistSearchResult>('/public-therapists?' + request, token);
    const content = useDiscoveryPosition(
        results.loading ? 'loading' : results.data ? 'ready' : 'error',
        navigation !== 'POP' && state?.guestSearch === true,
    );
    const count = results.data?.length ?? 0;
    const lastPage = results.total == null ? null : Math.ceil(results.total / pageSize);
    const list = pathFor(page);
    const title = home ? '男性向け出張リラクゼーション' : 'タチキャスト一覧';
    useSeoMeta({
        title,
        description: '本人確認済みのタチキャストを写真とレビューで比較。名前やエリアから男性向け出張リラクゼーションを探せます。',
        canonicalUrl: home ? site.url : site.url + 'therapists',
        ogImageUrl: site.url + 'images/ogp/default.jpg',
        jsonLd: {
            '@context': 'https://schema.org',
            ...(home ? site : { '@type': 'CollectionPage', name: title, url: site.url + 'therapists', isPartOf: site }),
        },
    });

    useLayoutEffect(() => {
        if (navigation === 'POP') setInput(query);
    }, [navigation, key, query]);

    function apply(change?: (next: URLSearchParams) => void, name = input) {
        // A fast second action can run before the prior navigation has rendered.
        const next = publicConditions(new URLSearchParams(window.location.search));
        const term = name.trim();
        setInput(term);
        if (term) next.set('q', term);
        else next.delete('q');
        change?.(next);
        const path = listPath(publicConditions(next));
        if (path === window.location.pathname + window.location.search) {
            if (results.error) results.reload();
            else revealSearchResult(content.current);
            return;
        }
        navigate(path, { state: { guestSearch: true } });
    }

    return (
        <div className="min-h-screen bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <GuestHeader />
            <main className={container + ' @container pt-3 sm:pt-6'}>
                <div ref={content}>
                    {home ? <Introduction /> : (
                        <h1 tabIndex={-1} className="mt-1 text-2xl font-bold outline-none @max-[16rem]:text-base">タチキャスト一覧</h1>
                    )}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3">
                        <form
                            role="search"
                            className="grid min-w-0 flex-1 basis-full grid-cols-[minmax(0,1fr)_auto] gap-2 @min-[35rem]:basis-auto @max-[15rem]:grid-cols-1"
                            onSubmit={(event) => {
                                event.preventDefault();
                                event.currentTarget.querySelector('input')?.blur();
                                apply();
                            }}
                        >
                            <div className="flex min-h-12 min-w-0 rounded-xl border border-slate-300 bg-white pl-3 focus-within:ring-2 focus-within:ring-[#21664e]">
                                <label className="flex min-w-0 flex-1 items-center gap-2">
                                    <BookingIcon name="search" className="size-5 text-slate-500" />
                                    <input
                                        aria-label="タチキャスト名で検索"
                                        type="search"
                                        maxLength={80}
                                        value={input}
                                        onChange={(event) => setInput(event.target.value)}
                                        placeholder="名前で検索"
                                        className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-slate-500 [&::-webkit-search-cancel-button]:appearance-none"
                                    />
                                </label>
                                {(input || query) && (
                                    <button
                                        type="button"
                                        aria-label="名前の検索を解除"
                                        className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-slate-500 hover:text-[#17202b]"
                                        onClick={() => {
                                            if (query) apply(undefined, '');
                                            else setInput('');
                                        }}
                                    >
                                        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                                            <path d="m6 6 12 12M6 18 18 6" />
                                        </svg>
                                    </button>
                                )}
                            </div>
                            <button className={primary + ' @max-[15rem]:w-full'}>検索</button>
                        </form>
                        <Link
                            to="/gay-massage"
                            state={!account && !home ? { search: { account: null, path: list } } : undefined}
                            className={textLink}
                        >
                            <BookingIcon name="pin" className="size-4" />エリアで探す
                        </Link>
                        <span className="flex min-h-11 items-center gap-1 text-[0.75rem] text-slate-600">
                            <BookingIcon name="shield" className="size-4 text-[#21664e]" />全員が本人確認済み
                        </span>
                    </div>
                    <div className="mb-3 @min-[35rem]:mt-3 flex flex-wrap items-center justify-between gap-x-[6px] gap-y-1">
                        <div className="flex flex-wrap items-center gap-[6px]">
                            {filters.map(({ name, label }) => (
                                <button
                                    key={name}
                                    type="button"
                                    aria-pressed={search.has(name)}
                                    onClick={() => apply((next) => next.has(name) ? next.delete(name) : next.set(name, '1'))}
                                    className="flex min-h-11 items-center gap-[3px] rounded-xl border border-slate-300 bg-white px-[10px] text-[0.8125rem] font-semibold aria-pressed:border-[#21664e] aria-pressed:bg-[#21664e] aria-pressed:text-white @max-[21rem]:px-[6px] @max-[21rem]:text-xs"
                                >
                                    {search.has(name) && <BookingIcon name="check" className="size-4 stroke-[3] @max-[21rem]:size-3" />}
                                    {label}
                                </button>
                            ))}
                        </div>
                        <label className="relative flex min-h-11 items-center gap-1 rounded-lg text-[0.8125rem] font-semibold focus-within:ring-2 focus-within:ring-amber-600 @max-[21rem]:text-xs">
                            {search.has('sort') ? '評価順' : 'おすすめ順'}
                            <BookingIcon name="arrow" className="size-4 rotate-90" />
                            <select
                                aria-label="並び順"
                                value={search.get('sort') ?? 'recommended'}
                                onChange={(event) => {
                                    const rating = event.target.value === 'rating';
                                    apply((next) => rating ? next.set('sort', 'rating') : next.delete('sort'));
                                }}
                                className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                            >
                                <option value="recommended">おすすめ順</option>
                                <option value="rating">評価順</option>
                            </select>
                        </label>
                    </div>
                    {(count > 0 || (!home && search.size > 0)) && (
                        <div data-summary className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <p role="status" tabIndex={-1} className="flex min-w-0 flex-1 basis-[7rem] flex-wrap items-center gap-x-2 text-[0.8125rem] text-slate-600 outline-none">
                                {query && <strong className="max-w-full truncate text-[#17202b]">「{query}」</strong>}
                                {count > 0 && <span className="tabular-nums">{resultCount(results.total, count, page)}</span>}
                            </p>
                            {home ? (
                                <Link className={textLink} to={pathFor(1)}>
                                    一覧へ <BookingIcon name="arrow" className="size-4" />
                                </Link>
                            ) : search.size > 0 && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        setInput('');
                                        navigate('/therapists', { state: { guestSearch: true } });
                                    }}
                                    className={textLink + ' ml-auto text-[0.8125rem]'}
                                >
                                    条件をクリア
                                </button>
                            )}
                        </div>
                    )}
                    {results.loading && <p role="status" className={panel}>タチキャストを確認中…</p>}
                    {results.error && <ListLoadError retry={results.reload} />}
                    {results.data && count > 0 && (
                        <div data-results className={'grid grid-cols-1 gap-3 [&>a]:scroll-mb-3 ' + (count > 1 ? '@min-[42rem]:grid-cols-2' : '')}>
                            {results.data.map((item) => (
                                <UserSearchCard
                                    key={item.public_id}
                                    item={item}
                                    showOnline
                                    to={'/therapists/' + item.public_id}
                                    state={{ guestList: { key, path: home ? '/' : list } }}
                                />
                            ))}
                        </div>
                    )}
                    {results.data?.length === 0 && (
                        <div data-empty role="status" tabIndex={-1} className={panel}>
                            {page > 1 ? (
                                <>
                                    <p>このページには掲載がありません。</p>
                                    <Link className={textLink} to={pathFor(1)}>最初のページに戻る</Link>
                                </>
                            ) : search.size ? (
                                <p>条件に合うタチキャストが見つかりません。条件を変えてお試しください。</p>
                            ) : (
                                <p>現在、公開中のタチキャストはいません。</p>
                            )}
                        </div>
                    )}
                    {home && count > 0 && (
                        <Link to={pathFor(1)} className={primary + ' mt-3 w-full'}>
                            タチキャスト一覧を見る <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    )}
                    {!home && count > 0 && (page > 1 || results.hasMore) && (
                        <nav aria-label="検索結果のページ" className="mt-4 flex flex-wrap items-center justify-between gap-2">
                            {page > 1 ? (
                                <Link className={textLink} to={pathFor(page - 1)}><BookingIcon name="back" className="size-4" />前へ</Link>
                            ) : <span />}
                            <span className="tabular-nums">{page}{lastPage ? ' / ' + lastPage : ''}ページ</span>
                            {results.hasMore && page < 10000 ? (
                                <Link className={textLink} to={pathFor(page + 1)}>次へ<BookingIcon name="arrow" className="size-4" /></Link>
                            ) : <span />}
                        </nav>
                    )}
                </div>
                <RegistrationLinks />
                {home && <BlogLatestSection className="mt-8" />}
            </main>
            {home && <BannerPlacementSection placement="home" className="mt-8" />}
            <footer className={container + ' py-7'}>
                <nav aria-label="関連ページ" className="flex flex-wrap justify-center gap-x-5 border-t border-slate-200 pt-2 text-xs text-slate-600">
                    {publicNavItems.map(({ to, label }) => (
                        <Link key={to} to={to} className="flex min-h-11 items-center hover:underline">{label}</Link>
                    ))}
                </nav>
            </footer>
        </div>
    );
}
