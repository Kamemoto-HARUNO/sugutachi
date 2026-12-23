import { useState } from 'react';
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom';
import { actionButton, card } from '../components/booking/BookingAction';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { useAuth } from '../hooks/useAuth';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { ApiError, apiRequest } from '../lib/api';
import { formatJstDateTime } from '../lib/datetime';
import type { ApiEnvelope, TherapistTravelRequestRecord as TravelRequest } from '../lib/types';

const listPath = '/therapist/travel-requests';
const endpoint = '/me' + listPath;
const labels = { all: 'すべて', unread: '未読', read: '確認済み', archived: 'アーカイブ' };
const filters = ['all', 'unread', 'read', 'archived'] as const;
const colors = {
    unread: 'bg-amber-100 text-amber-950',
    read: 'bg-emerald-50 text-emerald-900',
    archived: 'bg-slate-100 text-slate-700',
};
const primary = actionButton + ' gap-2 bg-[#21664e] text-white';
const secondary = actionButton + ' gap-2 border border-slate-300 bg-white';

function Badge({ status }: { status: TravelRequest['status'] }) {
    return (
        <span className={'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ' + colors[status]}>
            {status === 'unread' && <span className="size-1.5 rounded-full bg-amber-700" />}
            {labels[status]}
        </span>
    );
}

function Sender({ item }: { item: TravelRequest }) {
    const [failedPhoto, setFailedPhoto] = useState<string>();
    const photo = item.sender?.avatar_url;
    return (
        <div className="flex min-w-0 items-center gap-2.5">
            {photo && photo !== failedPhoto ? (
                <img
                    alt=""
                    src={photo}
                    onError={() => setFailedPhoto(photo)}
                    className="size-10 shrink-0 rounded-full object-cover"
                />
            ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[#e6f2e9] text-[#21664e]">
                    <BookingIcon name="person" />
                </span>
            )}
            <div className="min-w-0">
                <p className="truncate font-bold">{item.sender?.display_name || '利用者'}</p>
                <time dateTime={item.created_at} className="text-xs tabular-nums text-slate-600">
                    {formatJstDateTime(item.created_at)}
                </time>
            </div>
        </div>
    );
}

function AvailabilityLink({ item }: { item?: TravelRequest }) {
    const { search, state } = useLocation();
    return (
        <Link
            to="/therapist/availability"
            state={
                item
                    ? {
                          travelRequest: {
                              id: item.public_id,
                              prefecture: item.prefecture,
                              search,
                              query: state?.travelQuery,
                          },
                      }
                    : undefined
            }
            className={primary}
        >
            <BookingIcon name="calendar" />
            空き枠を設定する
        </Link>
    );
}

function RequestList() {
    const { data, failed, retry } = useDashboardData<TravelRequest[]>(endpoint);
    const [params, setParams] = useSearchParams();
    const { search, state } = useLocation();
    const [expanded, setExpanded] = useState(false);
    const status = filters.find((f) => f === params.get('status')) ?? 'all';
    const area = params.get('prefecture') ?? '';
    // Free text can contain names and messages. Keep it out of URLs and page analytics.
    const [query, setQuery] = useState<string>(state?.travelQuery ?? '');
    const term = query.trim().toLowerCase();
    function change(key: string, value: string) {
        const next = new URLSearchParams(params);
        next.delete('q');
        if (key === 'q') setQuery(value);
        else if (value) next.set(key, value);
        else next.delete(key);
        setParams(next, { replace: true, state: { travelQuery: key === 'q' ? value : query } });
    }
    const requests = data ?? [];
    const areas = new Map<string, number>();
    for (const item of requests) {
        areas.set(item.prefecture, (areas.get(item.prefecture) ?? 0) + 1);
    }
    const ranked = Array.from(areas).sort((a, b) => b[1] - a[1]);
    const matching = requests.filter(
        (item) =>
            (!area || item.prefecture === area) &&
            (!term ||
                [item.prefecture, item.sender?.display_name, item.message].some((value) =>
                    value?.toLowerCase().includes(term),
                )),
    );
    const counts = { all: matching.length, unread: 0, read: 0, archived: 0 };
    for (const item of matching) counts[item.status]++;
    const shown = status === 'all' ? matching : matching.filter((item) => item.status === status);
    const selected = ranked.findIndex(([name]) => name === area);
    const areaRows = expanded ? ranked : selected >= 3 ? [...ranked.slice(0, 2), ranked[selected]] : ranked.slice(0, 3);
    return (
        <DashboardListLayout
            title="出張リクエスト"
            role="therapist"
            action={
                <button
                    type="button"
                    aria-label="一覧を更新"
                    onClick={retry}
                    disabled={!failed && !data}
                    className="grid size-11 place-items-center justify-self-end text-[#21664e]"
                >
                    <BookingIcon name="refresh" />
                </button>
            }
        >
            {failed ? (
                <ListLoadError retry={retry} />
            ) : !data ? (
                <p role="status" className="py-10 text-center">
                    読み込み中…
                </p>
            ) : !data.length ? (
                <section className={card + ' py-10 text-center'}>
                    <BookingIcon name="pin" className="mx-auto size-8 text-[#21664e]" />
                    <h2 className="mt-3 text-base font-bold">リクエストはまだありません</h2>
                    <p className="mt-2 text-[13px] leading-6 text-slate-600">
                        利用者から出張の希望が届くと、ここでエリアやメッセージを確認できます。
                    </p>
                    <div className="mt-5">
                        <AvailabilityLink />
                    </div>
                </section>
            ) : (
                <>
                    <section className="rounded-2xl bg-[#185740] px-4 pb-4 pt-3 text-white">
                        <div className="flex min-h-10 items-center justify-between gap-2">
                            <h2 className="flex items-center gap-1.5 font-bold">
                                <BookingIcon name="pin" className="size-4" />
                                希望エリア別の件数
                            </h2>
                            {ranked.length > 3 ? (
                                <button
                                    type="button"
                                    className="min-h-11 text-xs font-semibold underline underline-offset-4"
                                    aria-expanded={expanded}
                                    onClick={() => setExpanded(!expanded)}
                                >
                                    {expanded ? '閉じる' : 'すべて見る（' + ranked.length + '）'}
                                </button>
                            ) : (
                                <span className="text-xs text-emerald-50">全{requests.length}件</span>
                            )}
                        </div>
                        <div className="mt-1 grid grid-cols-3 gap-2">
                            {areaRows.map(([name, count]) => (
                                <button
                                    key={name}
                                    type="button"
                                    aria-pressed={area === name}
                                    onClick={() => change('prefecture', area === name ? '' : name)}
                                    className={
                                        'min-h-16 rounded-xl px-1 py-2 text-[13px] font-semibold ' +
                                        (area === name ? 'bg-white text-[#185740]' : 'bg-white/10 hover:bg-white/20')
                                    }
                                >
                                    {name}
                                    <span className="mt-0.5 block text-xs">
                                        <b className="mr-0.5 text-xl tabular-nums">{count}</b>件
                                    </span>
                                </button>
                            ))}
                        </div>
                        <p className="mt-3 text-xs text-emerald-50">エリアを選ぶと、下の一覧を絞り込めます。</p>
                    </section>
                    <section aria-label="絞り込み" className="space-y-3">
                        <div className="grid grid-cols-[1fr_1fr_1.15fr_1.45fr] gap-1 rounded-xl border border-slate-200 bg-white p-1">
                            {filters.map((f) => (
                                <button
                                    key={f}
                                    aria-pressed={status === f}
                                    onClick={() => change('status', f === 'all' ? '' : f)}
                                    className={
                                        'flex min-h-12 flex-col items-center justify-center rounded-lg text-xs font-bold ' +
                                        (status === f ? 'bg-[#21664e] text-white' : 'text-slate-600 hover:bg-slate-50')
                                    }
                                >
                                    {labels[f]}
                                    <span className="mt-0.5 text-[13px] tabular-nums">{counts[f]}</span>
                                </button>
                            ))}
                        </div>
                        <label className="flex min-h-12 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 focus-within:ring-2 focus-within:ring-[#21664e]">
                            <BookingIcon name="search" className="size-5 text-slate-500" />
                            <input
                                type="search"
                                className="min-w-0 flex-1 text-base outline-none"
                                value={query}
                                placeholder="エリア・利用者名・メッセージ"
                                aria-label="リクエストを検索"
                                onChange={(e) => change('q', e.target.value)}
                            />
                        </label>
                    </section>
                    <section aria-label="リクエスト一覧">
                        <div className="mb-2 flex min-h-8 items-center justify-between gap-2 px-1">
                            <h2 aria-live="polite" className="font-bold">
                                {area || '受信一覧'}{' '}
                                <span className="ml-1 text-[13px] text-slate-600">{shown.length}件</span>
                            </h2>
                            {area || query || status !== 'all' ? (
                                <button
                                    onClick={() => {
                                        setQuery('');
                                        setParams({}, { replace: true });
                                    }}
                                    className="min-h-11 shrink-0 text-[13px] font-semibold text-[#21664e]"
                                >
                                    絞り込みを解除
                                </button>
                            ) : (
                                <span className="text-xs text-slate-600">新しい順</span>
                            )}
                        </div>
                        {shown.length ? (
                            <ul className="space-y-3">
                                {shown.map((item) => (
                                    <li key={item.public_id}>
                                        <Link
                                            to={listPath + '/' + item.public_id + search}
                                            state={{ travelQuery: query }}
                                            className={card + ' block transition hover:border-emerald-600'}
                                        >
                                            <div className="mb-3 flex items-center justify-between gap-2">
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <h3 className="text-base font-bold text-[#185740]">
                                                        {item.prefecture}
                                                    </h3>
                                                    <Badge status={item.status} />
                                                </div>
                                                <BookingIcon name="arrow" className="size-4 text-slate-500" />
                                            </div>
                                            <Sender item={item} />
                                            <p className="mt-2 line-clamp-2 leading-6 text-slate-700">
                                                {item.message ?? '本文を表示できません。'}
                                            </p>
                                        </Link>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className={card + ' text-center text-slate-600'}>条件に合うリクエストはありません。</p>
                        )}
                    </section>
                    <AvailabilityLink />
                </>
            )}
        </DashboardListLayout>
    );
}

function RequestDetail({ id }: { id: string }) {
    const { token } = useAuth();
    const { search, state } = useLocation();
    const path = endpoint + '/' + id;
    const { data, failed, errorStatus, retry } = useDashboardData<TravelRequest>(path);
    const [removed, setRemoved] = useState(false);
    const [updated, setUpdated] = useState<TravelRequest>();
    const [busy, setBusy] = useState<'read' | 'archive'>();
    const [error, setError] = useState('');
    const item = data?.status === 'archived' ? data : (updated ?? data);
    async function apply(action: 'read' | 'archive') {
        if (!token || busy || !item || item.status === 'archived' || (action === 'read' && item.status !== 'unread'))
            return;
        setBusy(action);
        setError('');
        try {
            const result = await apiRequest<ApiEnvelope<TravelRequest>>(path + '/' + action, { method: 'POST', token });
            setUpdated(result.data);
        } catch (err) {
            if (err instanceof ApiError && [403, 404].includes(err.status)) setRemoved(true);
            else setError('更新できませんでした。通信状況をご確認ください。');
        } finally {
            setBusy(undefined);
        }
    }
    return (
        <DashboardListLayout
            role="therapist"
            title="リクエスト詳細"
            back={{ to: listPath + search, label: '一覧', state: { travelQuery: state?.travelQuery } }}
        >
            {removed || errorStatus === 403 || errorStatus === 404 ? (
                <section className={card + ' space-y-4 text-center'}>
                    <p role="alert">この出張リクエストは現在表示できません。</p>
                    <Link className={primary} to={listPath + search} state={{ travelQuery: state?.travelQuery }}>
                        受信一覧を見る
                    </Link>
                </section>
            ) : failed ? (
                <ListLoadError retry={retry} />
            ) : !item ? (
                <p role="status" className="py-10 text-center">
                    読み込み中…
                </p>
            ) : (
                <>
                    <article className={card + ' space-y-4'}>
                        <div className="flex items-center justify-between gap-2">
                            <h2 className="flex items-center gap-1.5 text-xl font-bold text-[#185740]">
                                <BookingIcon name="pin" />
                                {item.prefecture}
                            </h2>
                            <span className="shrink-0" role="status">
                                <Badge status={item.status} />
                            </span>
                        </div>
                        <Sender item={item} />
                        <div className="rounded-xl bg-slate-50 p-4">
                            <h3 className="text-xs font-semibold text-slate-600">希望メッセージ</h3>
                            <p className="mt-2 whitespace-pre-wrap text-[15px] leading-7">
                                {item.message ?? '本文を表示できません。'}
                            </p>
                        </div>
                        {item.read_at && (
                            <p className="text-xs text-slate-600">確認済み　{formatJstDateTime(item.read_at)}</p>
                        )}
                        {item.archived_at && (
                            <p className="text-xs text-slate-600">アーカイブ　{formatJstDateTime(item.archived_at)}</p>
                        )}
                        {error && (
                            <p role="alert" className="text-rose-800">
                                {error}
                            </p>
                        )}
                        {item.status !== 'archived' && (
                            <div className="flex flex-wrap gap-2">
                                {item.status === 'unread' && (
                                    <button
                                        className={
                                            secondary + ' flex-1 whitespace-nowrap px-2 text-[13px] text-[#21664e]'
                                        }
                                        onClick={() => apply('read')}
                                        disabled={!!busy}
                                    >
                                        <BookingIcon name="check" className="size-4" />
                                        {busy === 'read' ? '更新中…' : '既読にする'}
                                    </button>
                                )}
                                <button
                                    className={secondary + ' flex-1 whitespace-nowrap px-2 text-[13px]'}
                                    onClick={() => apply('archive')}
                                    disabled={!!busy}
                                >
                                    {busy === 'archive' ? '更新中…' : 'アーカイブする'}
                                </button>
                            </div>
                        )}
                    </article>
                    <section className={card}>
                        <h2 className="font-bold">{item.prefecture}での出張を検討する</h2>
                        <p className="my-3 text-[13px] leading-5 text-slate-600">
                            このリクエストには返信できません。出張できる日が決まったら、空き枠と拠点を設定してください。
                        </p>
                        <AvailabilityLink item={item} />
                    </section>
                </>
            )}
        </DashboardListLayout>
    );
}

export function TherapistTravelRequestsPage() {
    const { publicId } = useParams();
    usePageTitle(publicId ? 'リクエスト詳細' : '出張リクエスト');
    return publicId ? <RequestDetail key={publicId} id={publicId} /> : <RequestList />;
}
