import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BookingListItem, requestDeadline } from '../components/booking/BookingListItem';
import { LoadingScreen } from '../components/LoadingScreen';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { agendaOptions, buildAgenda, pendingReplies } from '../lib/bookingAgenda';
import { addDaysToJstDateValue, buildCurrentJstDateValue } from '../lib/datetime';
import type { ApiEnvelope, BookingListRecord } from '../lib/types';

type Role = 'user' | 'therapist';

function useBookings(role: Role) {
    const { token } = useAuth();
    const [bookings, setBookings] = useState<BookingListRecord[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);
    const [revision, setRevision] = useState(0);
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        setRefreshing(true);
        apiRequest<ApiEnvelope<BookingListRecord[]>>(`/bookings?role=${role}&sort=scheduled_start_at&direction=asc`, {
            token,
            signal,
        })
            .then((payload) => {
                if (signal.aborted) return;
                setBookings(unwrapData(payload));
                setError(null);
            })
            .catch((reason) => {
                if (!signal.aborted)
                    setError(reason instanceof ApiError ? reason.message : '予約一覧を取得できませんでした。');
            })
            .finally(() => {
                if (!signal.aborted) setRefreshing(false);
            });
        return () => controller.abort();
    }, [role, token, revision]);
    return { bookings, error, refreshing, refresh: () => setRevision((value) => value + 1) };
}

const emptyBookings: BookingListRecord[] = [];
const container = 'mx-auto w-full max-w-[880px] px-3 sm:px-6';

export function BookingsPage({ role }: { role: Role }) {
    const cast = role === 'therapist';
    const title = cast ? '予約管理' : '予約一覧';
    usePageTitle(title);
    const { bookings, error, refreshing, refresh } = useBookings(role);
    const [params, setParams] = useSearchParams();
    const [showFilters, setShowFilters] = useState(false);
    const data = bookings ?? emptyBookings;
    const today = buildCurrentJstDateValue();
    const tomorrow = addDaysToJstDateValue(today, 1);
    const options = useMemo(() => agendaOptions(data, params), [data, params]);
    const { tab, group, sort, requestType, unread, activeCount, requestCount } = options;
    const replies = useMemo(() => pendingReplies(data, role), [data, role]);
    const repliesOnly = tab === 'requested' && params.get('needs_reply') === '1';
    const source = repliesOnly ? replies : data;
    const { sections, count } = useMemo(() => buildAgenda(source, options, today), [source, options, today]);
    const listParams = new URLSearchParams(params);
    listParams.set('group', group);
    const search = '?' + listParams.toString();
    const subgroups =
        tab === 'history'
            ? [
                  ['history', '全履歴'],
                  ['completed', '完了'],
                  ['closed', '辞退・キャンセル等'],
              ]
            : tab === 'requested'
              ? [
                    ['requested', 'すべての依頼'],
                    ['reply', `返答が必要な依頼（${replies.length}）`],
                ]
              : [];
    const selectedSubgroup = repliesOnly ? 'reply' : group;
    const filtered = requestType !== 'all' || unread;
    const tabs = [
        { id: 'active', label: '予定・進行中', count: activeCount },
        { id: 'requested', label: cast ? '依頼' : '依頼中', count: requestCount },
        { id: 'history', label: '履歴' },
        { id: 'all', label: 'すべて' },
    ];
    const firstDeadline = requestDeadline(replies[0]?.request_expires_at ?? null);

    function change(values: Record<string, string | null>) {
        const next = new URLSearchParams(params);
        for (const [key, value] of Object.entries(values)) {
            if (value === null) next.delete(key);
            else next.set(key, value);
        }
        setParams(next, { replace: true });
    }

    function switchTab(id: string, needsReply = false) {
        change({ group: id, sort: null, request_type: null, unread: null, needs_reply: needsReply ? '1' : null });
        setShowFilters(false);
        window.scrollTo({ top: 0 });
    }

    if (!bookings && !error)
        return <LoadingScreen title={title + 'を読み込み中'} message="予約状況を確認しています。" />;

    return (
        <main className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-30 border-b border-slate-200 bg-white">
                <div className={container}>
                    <div className="grid min-h-15 grid-cols-[1fr_auto_1fr] items-center px-1 sm:min-h-17">
                        <Link
                            to={`/${role}/dashboard`}
                            className="flex min-h-11 items-center gap-1 justify-self-start text-[13px] font-semibold hover:underline sm:text-sm"
                        >
                            <BookingIcon name="back" />
                            マイページ
                        </Link>
                        <h1 className="text-base font-bold sm:text-lg">{title}</h1>
                        <button
                            type="button"
                            className="flex min-h-11 items-center gap-1.5 justify-self-end text-sm font-semibold hover:underline disabled:opacity-60"
                            onClick={refresh}
                            disabled={refreshing}
                        >
                            <BookingIcon
                                name="refresh"
                                className={refreshing ? 'size-4 motion-safe:animate-spin' : 'size-4'}
                            />
                            {refreshing ? '更新中' : '更新'}
                        </button>
                    </div>
                    <nav
                        aria-label="予約の分類"
                        className="flex items-stretch justify-between gap-1 sm:justify-start sm:gap-8"
                    >
                        {tabs.map((item) => (
                            <button
                                type="button"
                                key={item.id}
                                onClick={() => switchTab(item.id)}
                                aria-pressed={tab === item.id}
                                className={`flex min-h-11 items-center justify-center gap-1 border-b-[3px] px-0.5 text-xs font-semibold min-[360px]:px-1 min-[360px]:text-sm sm:px-3 ${tab === item.id ? 'border-[#21664e] text-[#19543f]' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
                            >
                                {item.label}
                                {!!item.count && (
                                    <span
                                        className={`min-w-[18px] rounded-full px-1.5 text-center text-[11px] leading-[18px] ${item.id === 'requested' && replies.length ? 'bg-[#fff0d4] text-[#8b5316]' : tab === item.id ? 'bg-[#e5f2ea] text-[#19543f]' : 'bg-slate-100'}`}
                                    >
                                        {item.count}
                                    </span>
                                )}
                            </button>
                        ))}
                    </nav>
                </div>
            </header>
            <div className={container + ' pb-16'}>
                {error && (
                    <p
                        role="alert"
                        className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900"
                    >
                        {error} {bookings ? '前回取得した予約を表示しています。' : ''}
                        <button
                            className="ml-3 min-h-11 underline"
                            type="button"
                            onClick={refresh}
                            disabled={refreshing}
                        >
                            再試行
                        </button>
                    </p>
                )}
                {bookings && (
                    <>
                        {tab === 'active' && replies.length > 0 && (
                            <button
                                onClick={() => switchTab('requested', true)}
                                type="button"
                                className="mt-4 flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border border-[#ebdbbc] bg-[#fffaef] px-3.5 py-2 text-left text-[#80501c] hover:bg-amber-50 sm:px-5"
                            >
                                <BookingIcon name="clock" className="size-5" />
                                <span className="flex flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                                    <strong className="text-sm">
                                        {cast ? '返答が必要な依頼' : '時間変更の確認'}　{replies.length}件
                                    </strong>
                                    {firstDeadline && (
                                        <span className="text-xs font-medium tabular-nums">
                                            {replies.length > 1 ? '最も早い期限' : '返答期限'} {firstDeadline}
                                        </span>
                                    )}
                                </span>
                                <BookingIcon name="arrow" className="size-4" />
                            </button>
                        )}
                        <div className="flex min-h-14 flex-wrap items-center justify-between gap-1 px-1 text-[13px] text-slate-600">
                            <span aria-live="polite">{count}件</span>
                            <div className="flex items-center gap-4">
                                <label className="relative flex items-center font-medium">
                                    <select
                                        aria-label="並び順"
                                        value={sort}
                                        onChange={(e) => change({ sort: e.target.value })}
                                        className="min-h-11 cursor-pointer appearance-none bg-transparent pr-5"
                                    >
                                        {tab === 'requested' && <option value="deadline">返答期限が近い順</option>}
                                        <option value="upcoming">開始が早い順</option>
                                        <option value="latest">予約日時が新しい順</option>
                                        <option value="recent">受付が新しい順</option>
                                    </select>
                                    <BookingIcon
                                        name="arrow"
                                        className="pointer-events-none absolute right-0 size-3.5 rotate-90"
                                    />
                                </label>
                                <button
                                    type="button"
                                    aria-expanded={showFilters}
                                    aria-controls="booking-filters"
                                    onClick={() => setShowFilters((v) => !v)}
                                    className={`flex min-h-11 items-center gap-1.5 font-semibold ${filtered || showFilters ? 'text-[#19543f]' : ''}`}
                                >
                                    <BookingIcon name="filter" className="size-4" />
                                    {filtered ? '絞り込み中' : '絞り込み'}
                                </button>
                            </div>
                        </div>
                        <div
                            hidden={!showFilters}
                            id="booking-filters"
                            className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-2"
                        >
                            <div className="flex flex-wrap items-center gap-x-5 text-sm">
                                <label className="flex min-h-11 items-center gap-2">
                                    予約タイプ
                                    <select
                                        className="rounded-lg border border-slate-200 bg-white p-2"
                                        value={requestType}
                                        onChange={(e) => change({ request_type: e.target.value })}
                                    >
                                        <option value="all">すべて</option>
                                        <option value="scheduled">予定予約</option>
                                        <option value="on_demand">今すぐ</option>
                                    </select>
                                </label>
                                <label className="flex min-h-11 items-center gap-2">
                                    <input
                                        type="checkbox"
                                        className="size-4 accent-[#19543f]"
                                        checked={unread}
                                        onChange={(e) => change({ unread: e.target.checked ? '1' : null })}
                                    />
                                    未読あり
                                </label>
                                <button
                                    type="button"
                                    className="ml-auto min-h-11 text-sm underline"
                                    onClick={() => change({ request_type: null, unread: null })}
                                >
                                    解除
                                </button>
                            </div>
                        </div>
                        {subgroups.length > 0 && (
                            <div className="mb-4 flex flex-wrap gap-2">
                                {subgroups.map(([id, label]) => (
                                    <button
                                        type="button"
                                        key={id}
                                        aria-pressed={selectedSubgroup === id}
                                        onClick={() =>
                                            change({
                                                group: id === 'reply' ? 'requested' : id,
                                                needs_reply: id === 'reply' ? '1' : null,
                                            })
                                        }
                                        className={`min-h-10 rounded-full border px-3 text-xs font-semibold ${selectedSubgroup === id ? 'border-[#19543f] bg-[#19543f] text-white' : 'border-slate-200 bg-white'}`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        )}
                        {count === 0 && (
                            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-10 text-center">
                                <BookingIcon name="calendar" className="mx-auto size-9 text-slate-400" />
                                <p className="mt-4 font-semibold">
                                    {filtered
                                        ? '条件に合う予約はありません'
                                        : repliesOnly
                                          ? '返答が必要な依頼はありません'
                                          : tab === 'active'
                                            ? '現在、予定・進行中の予約はありません'
                                            : tab === 'requested'
                                              ? '現在、依頼はありません'
                                              : '該当する予約はありません'}
                                </p>
                                {filtered ? (
                                    <button
                                        type="button"
                                        className="mt-3 min-h-11 text-sm font-semibold underline"
                                        onClick={() => change({ request_type: null, unread: null })}
                                    >
                                        絞り込みを解除
                                    </button>
                                ) : (
                                    tab !== 'all' &&
                                    data.length > 0 && (
                                        <button
                                            type="button"
                                            className="mt-3 min-h-11 text-sm font-semibold underline"
                                            onClick={() => switchTab(repliesOnly ? 'requested' : 'all')}
                                        >
                                            {repliesOnly ? 'すべての依頼を見る' : 'すべての予約を見る'}
                                        </button>
                                    )
                                )}
                            </div>
                        )}
                        <div className="space-y-6 sm:space-y-7">
                            {sections.map((section) => (
                                <section
                                    key={section.rows[0].booking.public_id}
                                    className="grid min-w-0 items-start gap-2 sm:grid-cols-[144px_minmax(0,1fr)] sm:gap-5"
                                >
                                    <h2 className="flex flex-wrap items-center gap-2 px-1 text-sm font-bold sm:flex-col sm:items-start sm:pt-4 sm:text-base">
                                        {(section.day === today || section.day === tomorrow) && (
                                            <span
                                                className={section.day === today ? 'text-[#21664e]' : 'text-slate-500'}
                                            >
                                                {section.day === today ? '今日' : '明日'}
                                            </span>
                                        )}
                                        <span>{section.label}</span>
                                    </h2>
                                    <div className="min-w-0 space-y-3">
                                        {section.rows.map(({ booking, time }) => (
                                            <BookingListItem
                                                role={role}
                                                key={booking.public_id}
                                                time={time}
                                                booking={booking}
                                                search={search}
                                            />
                                        ))}
                                    </div>
                                </section>
                            ))}
                        </div>
                    </>
                )}
                <div className="mt-6 flex flex-wrap justify-center gap-x-6 text-sm font-semibold text-slate-600">
                    {cast ? (
                        <>
                            <Link
                                className="flex min-h-11 items-center gap-2 hover:underline"
                                to="/therapist/availability"
                            >
                                <BookingIcon name="calendar" className="size-4" />
                                空き枠を管理
                            </Link>
                            <Link className="flex min-h-11 items-center gap-2 hover:underline" to="/therapist/balance">
                                <BookingIcon name="money" className="size-4" />
                                売上を確認
                            </Link>
                        </>
                    ) : (
                        <Link className="flex min-h-11 items-center gap-2 hover:underline" to="/user/therapists">
                            タチキャストを探す
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    )}
                </div>
            </div>
        </main>
    );
}
