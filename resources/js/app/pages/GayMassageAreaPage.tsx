import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { ListLoadError } from '../components/discovery/DashboardListLayout';
import { UserSearchCard } from '../components/discovery/UserSearchCard';
import { useDiscoveryPosition } from '../hooks/useDiscoveryPosition';
import { useAuth } from '../hooks/useAuth';
import { useSeoMeta } from '../hooks/useSeoMeta';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import type { ApiEnvelope, GayMassageAreaDetailPayload, GayMassageAreaPayload } from '../lib/types';

const indexPath = '/gay-massage';
const indexUrl = window.location.origin + indexPath;
const indexTitle = 'ゲイマッサージ・男性向け出張マッサージを探す';
const site = { '@type': 'WebSite', name: 'すぐタチ', url: window.location.origin + '/' };
const backLink = 'inline-flex min-h-11 items-center gap-2 font-bold text-[#21664e] hover:underline';
const panel = 'rounded-2xl border border-slate-200 bg-white p-5 text-center leading-6 @max-[16rem]:p-[14px]';
const pageLink =
    'inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white px-4 font-bold whitespace-nowrap @max-[16rem]:w-full @max-[16rem]:px-[8px]';

function usePreviousSearch(): { account: string | null; path: string } | undefined {
    const { state } = useLocation();
    const { activeRole, account } = useAuth();
    const search = state?.search;
    if (!account && search?.account === null && typeof search.path === 'string' && search.path.startsWith('/therapists?')) return search;
    if (activeRole !== 'user' || !account || account.public_id !== search?.account) return;
    if (typeof search.path === 'string' && search.path.startsWith('/therapists?')) return search;
}

function useAreaData<T>(path: string) {
    const { token } = useAuth();
    const { key } = useLocation();
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState<{
        key: string;
        token: string | null;
        attempt: number;
        data?: T;
        missing?: boolean;
    }>();
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<T>>(path, { token, signal })
            .then((response) => {
                if (!signal.aborted) setResult({ key, token, attempt, data: unwrapData(response) });
            })
            .catch((error) => {
                if (signal.aborted) return;
                setResult({ key, token, attempt, missing: error instanceof ApiError && error.status === 404 });
            });
        return () => controller.abort();
    }, [key, path, attempt, token]);
    const current = result?.key === key && result.token === token && result.attempt === attempt ? result : undefined;
    return {
        data: current?.data,
        loading: !current,
        missing: current?.missing,
        retry: () => setAttempt((value) => value + 1),
    };
}

function SearchGuide({ searchPath }: { searchPath: string }) {
    const { activeRole } = useAuth();
    return (
        <div className="mt-5 rounded-2xl border border-slate-200 bg-white px-4 pt-4 pb-1 sm:px-5 @max-[16rem]:px-[14px]">
            <h2 className="flex items-center gap-2 font-bold">
                <BookingIcon name="shield" className="size-5 text-[#21664e] @max-[16rem]:hidden" />
                出張できる範囲について
            </h2>
            <p className="mt-2 text-[0.8125rem] leading-6 text-slate-600">
                掲載エリアは目安です。実際に出張できる範囲は、待ち合わせ場所と日時によって変わります。正確な拠点は公開していません。
            </p>
            <Link className={backLink + ' mt-2 w-full justify-between border-t border-slate-100'} to={searchPath}>
                {activeRole === 'user' ? '待ち合わせ場所と日時で探す' : 'タチキャスト一覧を見る'}
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        </div>
    );
}

export function GayMassageIndexPage() {
    const { data, loading, retry } = useAreaData<GayMassageAreaPayload>('/gay-massage-areas');
    const search = usePreviousSearch();
    const content = useDiscoveryPosition(loading ? 'loading' : data ? 'ready' : 'error');
    useSeoMeta({
        title: indexTitle,
        description: '対応エリアからゲイマッサージを探せます。公開中のタチキャストがいる地域だけを掲載し、写真、口コミ、プロフィールを確認できます。',
        canonicalUrl: indexUrl,
        ogImageUrl: site.url + 'images/ogp/default.jpg',
        jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'CollectionPage',
            name: indexTitle,
            description: '対応エリアからゲイマッサージを探せます。',
            url: indexUrl,
            isPartOf: site,
        },
    });

    return (
        <div ref={content} className="@container pt-5 sm:pt-8">
            <div className="mb-5">
                <h1 tabIndex={-1} className="text-2xl font-bold outline-none @max-[14rem]:text-xl">エリアで探す</h1>
                {data && data.areas.length > 0 && (
                    <p className="mt-2 leading-6 text-slate-600">希望の地域を選んでください。</p>
                )}
            </div>

            {loading ? (
                <p role="status" className={panel}>掲載エリアを確認中…</p>
            ) : !data ? (
                <ListLoadError retry={retry} />
            ) : !data.areas.length ? (
                <p role="status" className={panel}>現在、掲載中のエリアはありません。</p>
            ) : (
                <nav aria-label="掲載中のエリア" className="grid grid-cols-1 gap-3 @min-[32rem]:grid-cols-2">
                    {data.areas.map((area) => (
                        <Link
                            key={area.slug}
                            to={indexPath + '/' + area.slug}
                            state={{ search, areaName: area.name }}
                            className="group flex min-h-20 items-center gap-3 rounded-[20px] border border-[#e9e4db] bg-white px-4 py-3 shadow-[0_3px_10px_#17202b08] transition hover:border-[#c4a36a] hover:shadow-md sm:min-h-24 sm:px-5 @max-[17rem]:gap-[10px] @max-[17rem]:px-[14px]"
                        >
                            <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#fbf2df] text-[#815721] @max-[17rem]:size-[38px] @max-[14rem]:hidden">
                                <BookingIcon name="pin" className="size-6 @max-[17rem]:size-[22px]" />
                            </span>
                            <span className="flex-1 text-lg font-bold">{area.name}</span>
                            <span className="shrink-0 font-semibold whitespace-nowrap text-slate-600">{area.therapist_count.toLocaleString('ja-JP')}名</span>
                            <BookingIcon name="arrow" className="size-4 text-slate-500 group-hover:text-slate-800" />
                        </Link>
                    ))}
                </nav>
            )}
            <SearchGuide searchPath={search?.path ?? '/therapists'} />
        </div>
    );
}

export function GayMassageAreaPage() {
    const { slug = '' } = useParams();
    const { key, state } = useLocation();
    const search = usePreviousSearch();
    const [params] = useSearchParams();
    const requested = Number(params.get('page'));
    const page = Number.isInteger(requested) && requested > 0 && requested <= 10000 ? requested : 1;
    const { data, loading, missing, retry } = useAreaData<GayMassageAreaDetailPayload>(
        '/gay-massage-areas/' + encodeURIComponent(slug) + '?page=' + page,
    );
    const area = data?.area;
    const areaName = area?.name ?? (typeof state?.areaName === 'string' ? state.areaName : '');
    const pageState = { search, areaName };
    const base = indexPath + '/' + (area?.slug ?? encodeURIComponent(slug));
    const path = (number: number) => base + (number > 1 ? '?page=' + number : '');
    const outOfRange = data && page > data.last_page;
    const content = useDiscoveryPosition(loading || outOfRange ? 'loading' : data ? 'ready' : 'error');
    const title = missing
        ? 'エリアの掲載がありません'
        : areaName
          ? areaName + 'のゲイマッサージ・男性向け出張マッサージ'
          : 'エリア別タチキャスト一覧';
    const canonicalUrl = window.location.origin + base;
    const description = areaName
        ? areaName + 'で公開中のタチキャストを、写真・口コミ・プロフィールから確認できます。正確な拠点情報は公開せず、予約時も安心して比較できる情報に絞って掲載しています。'
        : '地域別に公開中のタチキャストを確認できます。';
    useSeoMeta({
        title,
        description,
        canonicalUrl,
        ogImageUrl: site.url + 'images/ogp/default.jpg',
        noindex: missing,
        jsonLd: area && {
            '@context': 'https://schema.org',
            '@graph': [
                { '@type': 'CollectionPage', name: title, description, url: canonicalUrl, isPartOf: site },
                {
                    '@type': 'BreadcrumbList',
                    itemListElement: [
                        { '@type': 'ListItem', position: 1, name: 'ホーム', item: site.url },
                        { '@type': 'ListItem', position: 2, name: 'ゲイマッサージ', item: indexUrl },
                        { '@type': 'ListItem', position: 3, name: area.name, item: canonicalUrl },
                    ],
                },
            ],
        },
    });

    if (outOfRange) return <Navigate replace to={path(data.last_page)} state={pageState} />;

    return (
        <div ref={content} className="@container pt-2 sm:pt-4">
            <Link className={backLink} to={indexPath} state={{ search }}>
                <BookingIcon name="back" className="size-4" />
                エリア一覧へ
            </Link>
            <h1 tabIndex={-1} className="mt-1 text-xl font-bold outline-none sm:text-2xl @max-[15rem]:text-base">
                {areaName ? areaName + 'の' : 'エリア別'}<span className="inline-block">タチキャスト</span>{!areaName && '一覧'}
            </h1>
            <div className="mt-3">
                {loading ? (
                    <p role="status" className={panel}>タチキャストを確認中…</p>
                ) : missing ? (
                    <div role="status" className={panel}>
                        <p>現在、この地域に表示できるタチキャストはいません。</p>
                        <Link className={backLink} to={indexPath} state={{ search }}>ほかのエリアを探す</Link>
                    </div>
                ) : !data ? (
                    <ListLoadError retry={retry} />
                ) : (
                    <>
                        <p role="status" className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.8125rem] text-slate-600">
                            <strong className="text-sm text-[#17202b]">全{data.area.therapist_count.toLocaleString('ja-JP')}名</strong>
                            <span>オンライン優先</span>
                            {data.last_page > 1 && (
                                <span className="ml-auto whitespace-nowrap @max-[16rem]:ml-0">{page} / {data.last_page}ページ</span>
                            )}
                        </p>
                        <div className="grid grid-cols-1 gap-3 lg:gap-4 @min-[42rem]:grid-cols-2">
                            {data.therapists.map((item) => (
                                <UserSearchCard
                                    key={item.public_id}
                                    item={item}
                                    showOnline
                                    to={'/therapists/' + item.public_id}
                                    state={{ areaList: { key, path: path(page) } }}
                                />
                            ))}
                        </div>
                        {data.last_page > 1 && (
                            <nav aria-label="ページ切り替え" className="mt-4 grid grid-cols-[1fr_auto_1fr] items-center gap-2 @max-[16rem]:grid-cols-2">
                                <div>
                                    {page > 1 && (
                                        <Link className={pageLink} to={path(page - 1)} state={pageState}>
                                            <BookingIcon name="back" className="size-4" />前へ
                                        </Link>
                                    )}
                                </div>
                                <span className="text-center text-sm font-semibold @max-[16rem]:col-span-2 @max-[16rem]:row-start-1">{page} / {data.last_page}</span>
                                <div className="text-right">
                                    {page < data.last_page && (
                                        <Link className={pageLink} to={path(page + 1)} state={pageState}>
                                            次へ<BookingIcon name="arrow" className="size-4" />
                                        </Link>
                                    )}
                                </div>
                            </nav>
                        )}
                    </>
                )}
            </div>
            <SearchGuide searchPath={search?.path ?? '/therapists'} />
        </div>
    );
}
