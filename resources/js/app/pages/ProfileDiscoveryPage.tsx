import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BlogLatestSection } from '../components/blog/BlogLatestSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DiscoveryFooter } from '../components/discovery/DiscoveryFooter';
import {
    SearchHeader,
    GuideLinks,
    SearchNotes,
    SearchToolbar,
    container,
    notice,
    action,
} from '../components/discovery/SearchLayout';
import { UserSearchCard } from '../components/discovery/UserSearchCard';
import {
    UserSearchFilters,
    defaultFilters,
    filterNames,
    readSearchFilters,
    type SearchFilters,
} from '../components/discovery/UserSearchFilters';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { homePreviewLimit, useSearchData } from '../hooks/useSearchData';
import { getMyPageEntryPath } from '../lib/account';
import { DISCOVERY_SORT_OPTIONS } from '../lib/discovery';
import type { TherapistSearchResult } from '../lib/types';

const sorts = DISCOVERY_SORT_OPTIONS.filter((option) => option.value !== 'soonest');
const pagination =
    'inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold disabled:opacity-40';

export function ProfileDiscoveryPage({ home = false }: { home?: boolean }) {
    const { account, activeRole, token, hasRole, selectRole } = useAuth();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const query = home ? '' : (params.get('q') ?? '').trim().slice(0, 80);
    const [input, setInput] = useState(query);
    const [filterOpen, setFilterOpen] = useState(false);
    const page = home ? 1 : Math.min(10000, Math.max(1, Math.floor(Number(params.get('page')) || 1)));
    const sort = sorts.find((option) => option.value === params.get('sort')) ?? sorts[0];
    const { online, rating } = readSearchFilters(params);
    const filters = { ...defaultFilters, online, rating };
    const active = filterNames(filters);
    const myPage = { label: 'マイページ', to: getMyPageEntryPath(account, activeRole) };
    const manage =
        activeRole === 'admin'
            ? { label: 'タチキャスト管理', to: '/admin/therapist-profiles' }
            : { label: '予約管理', to: '/therapist/bookings' };
    usePageTitle(home ? 'ホーム' : 'タチキャスト一覧');
    useEffect(() => setInput(query), [home, query]);

    // Only public search conditions can reach the directory, even after a mode switch.
    function conditions(name = query, selected: SearchFilters = filters, order: string = sort.value) {
        const next = new URLSearchParams();
        if (name) next.set('q', name);
        if (selected.online) next.set('online_only', '1');
        if (selected.rating) next.set('high_rating', '1');
        if (order === 'rating') next.set('sort', order);
        return next;
    }

    const search = conditions();
    const request = new URLSearchParams(search);
    request.set('limit', String(home ? homePreviewLimit : 12));
    request.set('page', String(page));
    const results = useSearchData<TherapistSearchResult>('/public-therapists?' + request, token);
    const listPath = '/therapists' + (search.size ? '?' + search : '');

    function changePage(nextPage: number) {
        const next = conditions();
        next.set('page', String(nextPage));
        setParams(next);
        window.scrollTo(0, 0);
    }

    return (
        <div className="min-h-screen bg-[#f7f5f0] text-[#17202b] [color-scheme:light]">
            <SearchHeader
                home={home}
                title="タチキャスト一覧"
                actions={[myPage, { ...manage, variant: 'secondary' }]}
                refresh={results.reload}
                loading={results.loading}
                updated={results.updated}
            >
                <form
                    role="search"
                    className="flex gap-2"
                    onSubmit={(event) => {
                        event.preventDefault();
                        const next = conditions(input.trim());
                        if (home) navigate({ pathname: '/therapists', search: next.toString() });
                        else {
                            setInput(input.trim());
                            setParams(next);
                        }
                    }}
                >
                    <label className="flex min-h-12 min-w-0 flex-1 items-center gap-2 rounded-xl bg-white px-3 text-[#17202b] focus-within:ring-2 focus-within:ring-amber-300">
                        <svg
                            aria-hidden="true"
                            className="size-5 shrink-0 text-slate-500"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                        >
                            <circle cx="10" cy="10" r="7" />
                            <path d="m15 15 6 6" />
                        </svg>
                        <input
                            type="search"
                            aria-label="キャスト名で検索"
                            placeholder="名前で検索"
                            maxLength={80}
                            value={input}
                            onChange={(event) => setInput(event.target.value)}
                            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-slate-500"
                        />
                    </label>
                    <button className="flex min-h-12 shrink-0 items-center gap-1 rounded-xl bg-[#f1d8a9] px-3 min-[360px]:px-4 text-sm font-bold text-[#17202b] hover:bg-[#f9e5bf]">
                        {home && !input.trim() ? '一覧を見る' : '検索'}
                    </button>
                </form>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-[13px] font-semibold text-[#f3deb5]">
                    <Link to="/gay-massage" className="flex min-h-11 items-center gap-1">
                        <BookingIcon name="pin" className="size-4" />
                        地域から探す
                    </Link>
                    <Link to={manage.to} className="flex min-h-11 items-center gap-1 md:hidden">
                        {manage.label}
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                </div>
            </SearchHeader>
            <main className={container + ' pt-3'}>
                {home && <GuideLinks />}
                <SearchToolbar
                    options={sorts}
                    sort={sort}
                    changeSort={(value) => setParams(conditions(query, filters, value))}
                    active={active}
                    openFilters={() => setFilterOpen(true)}
                    clear={() => setParams(conditions(query, defaultFilters))}
                >
                    <div className="sm:flex sm:items-center sm:gap-3">
                        <h2 className="text-sm font-bold sm:text-xl">
                            {home ? (
                                <>
                                    <span className="min-[380px]:hidden">タチキャスト</span>
                                    <span className="hidden min-[380px]:inline">公開中のタチキャスト</span>
                                </>
                            ) : (
                                '検索結果'
                            )}
                        </h2>
                        {results.data && (
                            <p role="status" className="text-xs text-slate-600 sm:text-sm">
                                {results.data.length}名を表示
                            </p>
                        )}
                    </div>
                </SearchToolbar>
                {results.loading && (
                    <p role="status" className={notice}>
                        公開プロフィールを読み込み中…
                    </p>
                )}
                {results.error && (
                    <div role="alert" className={notice}>
                        <p>公開プロフィールを取得できませんでした。</p>
                        <button className={action} onClick={results.reload}>
                            もう一度読み込む
                        </button>
                    </div>
                )}
                {results.data && (
                    <>
                        {results.data.length ? (
                            <div className="grid gap-3 md:grid-cols-2 lg:gap-4">
                                {results.data.map((item) => (
                                    <UserSearchCard
                                        key={item.public_id}
                                        item={item}
                                        showOnline
                                        to={'/therapists/' + item.public_id}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className={notice}>
                                {query || active.length || page > 1 ? (
                                    <>
                                        <p>条件に合うタチキャストが見つかりません。</p>
                                        <button className={action} onClick={() => setParams({})}>
                                            条件をクリアして探す
                                        </button>
                                    </>
                                ) : (
                                    <p>現在、公開中のタチキャストはいません。</p>
                                )}
                            </div>
                        )}
                        {home ? (
                            <Link className={action + ' w-full gap-2'} to={listPath}>
                                タチキャスト一覧を見る <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        ) : (
                            (page > 1 || results.hasMore) && (
                                <nav
                                    aria-label="検索結果のページ"
                                    className="mt-4 flex items-center justify-between text-sm"
                                >
                                    <button
                                        className={pagination}
                                        disabled={page <= 1}
                                        onClick={() => changePage(page - 1)}
                                    >
                                        <BookingIcon name="arrow" className="size-4 rotate-180" />
                                        前へ
                                    </button>
                                    {page}ページ
                                    <button
                                        className={pagination}
                                        disabled={!results.hasMore || page >= 10000}
                                        onClick={() => changePage(page + 1)}
                                    >
                                        次へ
                                        <BookingIcon name="arrow" className="size-4" />
                                    </button>
                                </nav>
                            )
                        )}
                    </>
                )}
                <section className="mt-5 rounded-2xl border border-[#e9e4db] bg-white p-4 sm:p-6">
                    <h2 className="font-bold">予約・事前の質問をするには</h2>
                    <p className="mt-1 text-[13px] leading-6 text-slate-600">
                        利用者モードでは、待ち合わせ場所や日時を指定して、移動時間と料金の目安を比較できます。
                    </p>
                    {hasRole('user') ? (
                        <button className={action} onClick={() => selectRole('user')}>
                            利用者モードに切り替えて探す
                        </button>
                    ) : (
                        <Link className={action} to="/role-select?add_role=user&return_to=%2Ftherapists">
                            利用者モードを追加して探す
                        </Link>
                    )}
                </section>
                <SearchNotes home={home} />
                {home && <BlogLatestSection className="mt-12" />}
            </main>
            {home && <BannerPlacementSection placement="home" className="mt-8" />}
            {filterOpen && (
                <UserSearchFilters
                    filters={filters}
                    showOnline
                    apply={(next) => {
                        setParams(conditions(query, next));
                        setFilterOpen(false);
                    }}
                    close={() => setFilterOpen(false)}
                />
            )}
            <DiscoveryFooter
                description="公開プロフィールやレビューを確認できます。予約や事前の質問には利用者モードをご利用ください。"
                primaryAction={myPage}
                secondaryAction={manage}
            />
        </div>
    );
}
