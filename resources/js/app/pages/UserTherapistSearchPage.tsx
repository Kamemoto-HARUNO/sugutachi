import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BlogLatestSection } from '../components/blog/BlogLatestSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DiscoveryFooter } from '../components/discovery/DiscoveryFooter';
import { StickyHeroHeader } from '../components/discovery/StickyHeroHeader';
import { UserSearchCard } from '../components/discovery/UserSearchCard';
import {
    UserSearchFilters,
    defaultFilters,
    filterNames,
    filterResults,
    filterParams,
    readSearchFilters,
} from '../components/discovery/UserSearchFilters';
import { AddressEditor } from '../components/location/AddressEditor';
import { addressEndpoint } from '../components/location/AddressPlace';
import { AddressPrivacyNotice } from '../components/location/AddressPrivacyNotice';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { getMyPageEntryPath } from '../lib/account';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { buildCurrentJstDateTimeLocalValue, formatJstDateTime } from '../lib/datetime';
import {
    buildDiscoverySearchParams,
    buildDefaultDiscoveryScheduledStartAt,
    DISCOVERY_BOOKING_TYPE_OPTIONS,
    DISCOVERY_DURATION_OPTIONS,
    DISCOVERY_HERO_TITLE,
    DISCOVERY_SORT_OPTIONS,
    formatDiscoveryScheduledApiValue,
    getDefaultServiceAddress,
    getServiceAddressLabel,
    normalizeDiscoveryDuration,
    type BookingStartType,
} from '../lib/discovery';
import type { ApiEnvelope, ServiceAddress, TherapistSearchResult } from '../lib/types';

const container = 'mx-auto w-full max-w-[1080px] px-3.5 sm:px-6';
const notice = 'rounded-2xl border border-[#e9e4db] bg-white p-5 text-center text-sm leading-6 text-slate-600';
const action =
    'mt-3 inline-flex min-h-12 items-center justify-center rounded-xl bg-[#17202b] px-5 text-sm font-bold text-white';

// Keep results tied to their exact conditions, including while a previous request is completing.
function useSearchData<T>(path: string | null, token: string | null) {
    const [revision, setRevision] = useState(0);
    const [response, setResponse] = useState<{
        path: string;
        token: string;
        revision: number;
        data?: T[];
        error?: string;
        updated?: Date;
    } | null>(null);

    useEffect(() => {
        if (!path || !token) {
            setResponse(null);
            return;
        }
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<T[]>>(path, { token, signal })
            .then((payload) => {
                if (!signal.aborted)
                    setResponse({ path, token, revision, data: unwrapData(payload), updated: new Date() });
            })
            .catch((error) => {
                if (!signal.aborted) {
                    setResponse({
                        path,
                        token,
                        revision,
                        error: error instanceof ApiError ? error.message : '読み込みに失敗しました。',
                    });
                }
            });
        return () => controller.abort();
    }, [path, token, revision]);

    const current =
        response && response.token === token && response.path === path && response.revision === revision
            ? response
            : null;
    return {
        data: current?.data,
        error: current?.error,
        updated: current?.updated,
        loading: Boolean(path && !current),
        reload: () => setRevision((value) => value + 1),
    };
}

const homePreviewLimit = 4;

export function UserTherapistSearchPage({ home = false }: { home?: boolean }) {
    const { account, activeRole, token } = useAuth();
    const myPagePath = getMyPageEntryPath(account, activeRole);
    const [params, setParams] = useSearchParams();
    const [editor, setEditor] = useState<'notice' | 'add' | null>(null);
    const [filterOpen, setFilterOpen] = useState(false);
    const filters = readSearchFilters(params);
    usePageTitle(home ? 'ホーム' : 'タチキャスト検索');

    const addresses = useSearchData<ServiceAddress>(addressEndpoint, token);
    const places = addresses.data ?? [];
    const addressId = params.get('service_address_id');
    const address = addressId
        ? places.find((place) => place.public_id === addressId)
        : getDefaultServiceAddress(places);
    const duration = normalizeDiscoveryDuration(Number(params.get('menu_duration_minutes')));
    const scheduled = params.get('start_type') === 'scheduled';
    const startType = scheduled ? 'scheduled' : 'now';
    const sort =
        DISCOVERY_SORT_OPTIONS.find((option) => option.value === params.get('sort')) ?? DISCOVERY_SORT_OPTIONS[0];
    const date = params.get('scheduled_start_at') ?? '';
    const minimum = buildCurrentJstDateTimeLocalValue();
    const apiDate = scheduled ? formatDiscoveryScheduledApiValue(date) : '';
    const dateError = !scheduled
        ? null
        : !apiDate
          ? '開始日時を入力してください。'
          : date < minimum
            ? 'これからの日時を選んでください。'
            : null;
    const conditions = {
        serviceAddressId: address?.public_id,
        durationMinutes: duration,
        startType,
        sort: sort.value,
    } as const;
    const detailParams = buildDiscoverySearchParams({ ...conditions, scheduledStartAt: date });
    const apiParams = buildDiscoverySearchParams({ ...conditions, scheduledStartAt: apiDate });
    if (!scheduled) apiParams.set('include_offline', '1');
    const path = address && !dateError ? `/therapists?${apiParams}` : null;
    const results = useSearchData<TherapistSearchResult>(path, token);
    const applied = scheduled ? { ...filters, online: false } : filters;
    // Keep local filters on the return trip from a profile, without sending them to the search API.
    for (const [key, value] of Object.entries(filterParams(applied))) {
        if (value) detailParams.set(key, value);
    }
    const active = filterNames(applied);
    const items = filterResults(results.data ?? [], applied);
    const visibleItems = home ? items.slice(0, homePreviewLimit) : items;
    const searchPath = `/therapists?${detailParams}`;

    function update(changes: Record<string, string | null>) {
        setParams((previous) => {
            const next = new URLSearchParams(previous);
            for (const [key, value] of Object.entries(changes)) {
                if (value) next.set(key, value);
                else next.delete(key);
            }
            return next;
        });
    }

    function selectType(type: BookingStartType) {
        if (type === startType) return;
        update({
            start_type: type,
            scheduled_start_at: type === 'scheduled' ? buildDefaultDiscoveryScheduledStartAt() : null,
        });
    }

    function finishAddress(_message?: string, id?: string) {
        setEditor(null);
        if (!id) return;
        addresses.reload();
        update({ service_address_id: id });
    }

    return (
        <div className="min-h-screen bg-[#f7f5f0] text-[#17202b] [color-scheme:light]">
            <header className="bg-linear-to-br from-[#14202e] to-[#25374c] text-white">
                <div
                    className={
                        container +
                        ' pt-2 pb-4 sm:py-5 md:max-lg:[&_a.rounded-full]:px-2 md:max-lg:[&_a.rounded-full]:whitespace-nowrap'
                    }
                >
                    <StickyHeroHeader
                        actions={[
                            { label: 'マイページ', to: myPagePath },
                            { label: '予約一覧', to: '/user/bookings', variant: 'secondary' },
                        ]}
                    />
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
                            <h1 className="text-lg font-bold tracking-wide sm:text-2xl">タチキャストを探す</h1>
                            {path && (
                                <button
                                    type="button"
                                    aria-label="検索結果を更新"
                                    onClick={results.reload}
                                    disabled={results.loading}
                                    className="flex min-h-11 min-w-11 items-center justify-center gap-1 text-xs font-semibold text-[#f3deb5]"
                                >
                                    <BookingIcon
                                        name="refresh"
                                        className={`size-4 ${results.loading ? 'motion-safe:animate-spin' : ''}`}
                                    />
                                    {results.updated &&
                                        formatJstDateTime(results.updated, { hour: '2-digit', minute: '2-digit' })}{' '}
                                    更新
                                </button>
                            )}
                        </div>
                    )}
                    {addresses.loading ? (
                        <p role="status" className="py-4 text-sm">
                            待ち合わせ場所を確認中…
                        </p>
                    ) : addresses.error ? (
                        <div role="alert" className={notice}>
                            <p>待ち合わせ場所を取得できませんでした。</p>
                            <button className={action} onClick={addresses.reload}>
                                もう一度読み込む
                            </button>
                        </div>
                    ) : !places.length ? (
                        <div className="mx-auto max-w-lg rounded-2xl bg-white p-5 text-[#17202b]">
                            <BookingIcon name="pin" className="mb-3 size-7 text-[#986725]" />
                            <h2 className="text-lg font-bold">どこで待ち合わせますか？</h2>
                            <p className="mt-2 text-sm leading-6 text-slate-600">
                                来てほしい場所を登録すると、近くのタチキャストの移動時間と料金の目安がわかります。
                            </p>
                            <p className="mt-4 flex items-start gap-2 rounded-xl bg-[#eaf5ef] p-3 text-[13px] leading-5 text-[#19543f]">
                                <BookingIcon name="shield" />
                                <span>
                                    <strong>登録や検索だけで住所が相手に伝わることはありません。</strong>
                                    予約を申し込んでも、確定までは都道府県と市区町村だけが伝わります。
                                </span>
                            </p>
                            <button className={action + ' w-full'} onClick={() => setEditor('notice')}>
                                待ち合わせ場所を追加
                            </button>
                        </div>
                    ) : (
                        <div className="grid min-w-0 gap-2.5 md:grid-cols-2">
                            <div className="flex min-w-0 items-center rounded-xl bg-white text-[#17202b]">
                                <label className="relative flex min-h-14 min-w-0 flex-1 items-center gap-2.5 px-3 focus-within:ring-2 focus-within:ring-amber-400">
                                    <BookingIcon name="pin" className="size-5 text-[#966524]" />
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-[11px] text-slate-600">待ち合わせ場所</span>
                                        <span className="block truncate text-[15px] font-bold">
                                            {address ? getServiceAddressLabel(address) : '場所を選び直してください'}
                                        </span>
                                    </span>
                                    <BookingIcon name="arrow" className="size-4 rotate-90" />
                                    <select
                                        aria-label="待ち合わせ場所"
                                        className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                                        value={address?.public_id ?? ''}
                                        onChange={(event) => update({ service_address_id: event.target.value })}
                                    >
                                        {!address && (
                                            <option value="" disabled>
                                                待ち合わせ場所を選択
                                            </option>
                                        )}
                                        {places.map((place) => (
                                            <option key={place.public_id} value={place.public_id}>
                                                {getServiceAddressLabel(place)}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <button
                                    type="button"
                                    onClick={() => setEditor('notice')}
                                    className="min-h-11 shrink-0 border-l border-slate-200 px-3 text-[13px] font-bold"
                                    aria-label="待ち合わせ場所を追加"
                                >
                                    ＋ 追加
                                </button>
                            </div>
                            <div className="flex items-center gap-2.5">
                                <div className="grid flex-1 grid-cols-2 rounded-xl bg-black/25 p-1">
                                    {(['now', 'scheduled'] as const).map((type) => (
                                        <button
                                            key={type}
                                            type="button"
                                            aria-pressed={startType === type}
                                            onClick={() => selectType(type)}
                                            className="flex min-h-11 items-center justify-center gap-1 rounded-[9px] text-[13px] font-bold text-slate-200 aria-pressed:bg-[#f1d8a9] aria-pressed:text-[#17202b] sm:text-sm"
                                        >
                                            <BookingIcon
                                                name={type === 'now' ? 'clock' : 'calendar'}
                                                className="size-4"
                                            />
                                            {DISCOVERY_BOOKING_TYPE_OPTIONS[type]}
                                        </button>
                                    ))}
                                </div>
                                <label className="relative flex min-h-12 items-center gap-1 rounded-xl border border-white/30 px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-amber-400">
                                    {duration}分 <BookingIcon name="arrow" className="size-4 rotate-90" />
                                    <select
                                        aria-label="利用時間"
                                        value={duration}
                                        onChange={(event) => update({ menu_duration_minutes: event.target.value })}
                                        className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                                    >
                                        {DISCOVERY_DURATION_OPTIONS.map((value) => (
                                            <option key={value} value={value}>
                                                {value}分
                                            </option>
                                        ))}
                                    </select>
                                </label>
                            </div>
                            {scheduled && (
                                <label className="flex min-w-0 items-center gap-2 rounded-xl bg-white px-3 text-[#17202b] md:col-start-2">
                                    <span className="shrink-0 text-xs font-semibold">開始日時</span>
                                    <input
                                        type="datetime-local"
                                        min={minimum}
                                        value={date}
                                        onChange={(event) => update({ scheduled_start_at: event.target.value })}
                                        className="min-h-12 w-0 min-w-0 flex-1 bg-transparent text-base"
                                    />
                                </label>
                            )}
                        </div>
                    )}
                    {home && (
                        <Link
                            to={searchPath}
                            className={
                                address && !dateError
                                    ? 'mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f1d8a9] text-[15px] font-bold text-[#17202b] hover:bg-[#f9e5bf]'
                                    : 'mt-1 flex min-h-11 items-center justify-center gap-1 text-sm font-semibold text-[#f3deb5]'
                            }
                        >
                            {address && !dateError ? 'タチキャストを検索' : 'タチキャスト検索画面へ'}
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    )}
                </div>
            </header>

            <main className={container + ' pt-3'}>
                {home && (
                    <nav
                        aria-label="ご利用ガイド"
                        className="mb-2 grid grid-cols-2 divide-x divide-[#e9e4db] rounded-xl border border-[#e9e4db] bg-white text-[13px] font-bold"
                    >
                        <Link
                            to="/first-time"
                            className="flex min-h-11 items-center justify-center gap-1 hover:underline"
                        >
                            はじめての方へ <BookingIcon name="arrow" className="size-4 text-[#966524]" />
                        </Link>
                        <Link to="/help" className="flex min-h-11 items-center justify-center gap-1 hover:underline">
                            よくある質問 <BookingIcon name="arrow" className="size-4 text-[#966524]" />
                        </Link>
                    </nav>
                )}
                {address && dateError && (
                    <p role="status" className={notice}>
                        {dateError}
                    </p>
                )}
                {results.loading && (
                    <p role="status" className={notice}>
                        タチキャストを検索中…
                    </p>
                )}
                {results.error && (
                    <div role="alert" className={notice}>
                        <p>{results.error}</p>
                        <button className={action} onClick={results.reload}>
                            もう一度検索
                        </button>
                    </div>
                )}
                {results.data && (
                    <>
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
                            {home ? (
                                <div className="sm:flex sm:items-center sm:gap-3">
                                    <h2 className="text-sm font-bold sm:text-xl">
                                        <span className="sm:hidden">近くの候補</span>
                                        <span className="hidden sm:inline">近くのタチキャスト</span>
                                    </h2>
                                    <p role="status" className="text-xs text-slate-600 sm:text-sm">
                                        {items.length > visibleItems.length && `全${items.length}名中`}
                                        {visibleItems.length}名を表示
                                    </p>
                                </div>
                            ) : (
                                <p role="status" className="min-w-0 text-sm font-semibold">
                                    <strong className="mr-1 text-xl tabular-nums">{items.length}</strong>名
                                </p>
                            )}
                            <div className="flex items-center gap-2">
                                <label className="relative flex min-h-11 items-center gap-1 rounded-lg text-[13px] font-semibold focus-within:ring-2 focus-within:ring-amber-600">
                                    {sort.label}
                                    <BookingIcon name="arrow" className="size-3.5 rotate-90" />
                                    <select
                                        aria-label="並び順"
                                        value={sort.value}
                                        onChange={(event) => update({ sort: event.target.value })}
                                        className="absolute inset-0 size-full cursor-pointer text-base opacity-0"
                                    >
                                        {DISCOVERY_SORT_OPTIONS.map((option) => (
                                            <option key={option.value} value={option.value}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <button
                                    className={`flex min-h-11 items-center gap-1 rounded-xl border px-2.5 text-[13px] font-semibold ${active.length ? 'border-[#17202b] bg-[#17202b] text-white' : 'border-slate-300 bg-white'}`}
                                    onClick={() => setFilterOpen(true)}
                                >
                                    <BookingIcon name="filter" className="size-4" />
                                    絞り込み{active.length > 0 && ` (${active.length})`}
                                </button>
                            </div>
                        </div>
                        {active.length > 0 && (
                            <div className="mb-3 flex items-center justify-between gap-2 rounded-xl bg-[#ebe7de] px-3 text-xs">
                                <span className="py-2 leading-5">{active.join(' ／ ')}</span>
                                <button
                                    className="min-h-11 min-w-11 shrink-0 font-bold underline"
                                    onClick={() => update(filterParams(defaultFilters))}
                                >
                                    解除
                                </button>
                            </div>
                        )}
                        {!scheduled && items.length > 0 && !items.some((item) => item.is_online) && (
                            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-2 rounded-xl bg-[#f5e9d2] px-3 py-1 text-[13px] text-[#674818]">
                                <p className="py-2">現在、条件に合う人は全員オフラインです。</p>
                                <button
                                    className="min-h-11 font-bold underline"
                                    onClick={() => selectType('scheduled')}
                                >
                                    日時を指定して探す
                                </button>
                            </div>
                        )}
                        {items.length ? (
                            <div className="grid gap-3 md:grid-cols-2 lg:gap-4">
                                {visibleItems.map((item) => (
                                    <UserSearchCard
                                        key={item.public_id}
                                        item={item}
                                        duration={duration}
                                        showOnline={!scheduled}
                                        to={`/therapists/${item.public_id}?${detailParams}`}
                                    />
                                ))}
                            </div>
                        ) : results.data.length ? (
                            <div className={notice}>
                                <p>絞り込み条件に合う人がいません。</p>
                                <button className={action} onClick={() => update(filterParams(defaultFilters))}>
                                    絞り込みを解除して{results.data.length}名を見る
                                </button>
                            </div>
                        ) : (
                            <div className={notice}>
                                <h2 className="text-base font-bold text-[#17202b]">条件に合う人が見つかりません</h2>
                                <p className="mt-2">場所や利用時間を変えてみてください。</p>
                                <button className={action} onClick={() => selectType(scheduled ? 'now' : 'scheduled')}>
                                    {scheduled ? '今すぐで探す' : '日時を指定して探す'}
                                </button>
                            </div>
                        )}
                        {home && items.length > visibleItems.length && (
                            <Link className={action + ' w-full gap-2'} to={searchPath}>
                                全{items.length}名を見る <BookingIcon name="arrow" className="size-4" />
                            </Link>
                        )}
                        {filterOpen && (
                            <UserSearchFilters
                                filters={applied}
                                showOnline={!scheduled}
                                results={results.data}
                                apply={(next) => {
                                    update(filterParams(next));
                                    setFilterOpen(false);
                                }}
                                close={() => setFilterOpen(false)}
                            />
                        )}
                    </>
                )}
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
                        <Link
                            className="inline-flex min-h-11 items-center font-bold underline"
                            to="/user/service-addresses"
                        >
                            待ち合わせ場所を管理
                        </Link>
                    </div>
                </details>
                <BlogLatestSection className="mt-12" />
            </main>
            {home && <BannerPlacementSection placement="home" className="mt-8" />}
            {editor === 'notice' && (
                <AddressPrivacyNotice cancel={() => setEditor(null)} proceed={() => setEditor('add')} />
            )}
            {editor === 'add' && <AddressEditor address={null} first={places.length === 0} finish={finishAddress} />}
            <DiscoveryFooter
                description={
                    home
                        ? 'リラクゼーション目的の出張タチキャストを探して、予約やメッセージのやり取りができます。'
                        : '待ち合わせ場所と希望の日時を選んで、移動時間や料金の目安を比較できます。'
                }
                primaryAction={{ label: 'マイページ', to: myPagePath }}
                secondaryAction={{ label: '予約一覧', to: '/user/bookings' }}
            />
        </div>
    );
}
