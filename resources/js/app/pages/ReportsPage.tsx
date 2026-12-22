import { useLayoutEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { accent, categoryName, fill, ReportParty, ReportSelect, severities } from '../components/reports/ReportUi';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { formatJstDateTime } from '../lib/datetime';
import type { MessageRole } from '../lib/directMessages';
import type { ReportRecord } from '../lib/types';

const card = 'rounded-2xl border border-slate-200 bg-white';
const statuses = { all: 'すべて', open: '対応中', resolved: '対応済み' };
const loading = (
    <p role="status" className="py-10 text-center text-slate-600">
        読み込み中…
    </p>
);

function Status({ status }: { status: ReportRecord['status'] }) {
    return (
        <span
            className={
                'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ' +
                (status === 'resolved' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')
            }
        >
            <BookingIcon name={status === 'resolved' ? 'check' : 'clock'} className="size-3.5" />
            {statuses[status]}
        </span>
    );
}

function source(report: ReportRecord) {
    if (report.direct_message_thread_id) return 'DM';
    if (report.booking_public_id) return report.source_booking_message ? '予約チャット' : '予約';
    return report.reporter_role ? '通報' : '過去の通報（モード未記録）';
}

function ReportDetail({ role, id }: { role: MessageRole; id: string }) {
    const { data, failed, retry } = useDashboardData<ReportRecord>(
        '/reports/' + encodeURIComponent(id) + '?role=' + role,
    );
    if (failed) return <ListLoadError retry={retry} />;
    if (!data) return loading;
    const booking = data.booking_public_id;
    const dm = data.direct_message_thread_id;
    const message = data.source_booking_message;
    return (
        <>
            <section className={card + ' space-y-4 p-4 sm:p-5'}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <Status status={data.status} />
                    <span className="text-xs tabular-nums text-slate-600">
                        通報日時　{formatJstDateTime(data.created_at)}
                    </span>
                </div>
                <ReportParty person={data.target_profile} blocked={data.blocked_by_me}>
                    {source(data)}
                    {data.booking_start_at && '　' + formatJstDateTime(data.booking_start_at)}
                </ReportParty>
                <dl className="grid grid-cols-[auto_1fr] gap-x-5 gap-y-2 border-t border-slate-100 pt-4 text-[13px]">
                    <dt className="text-slate-600">通報理由</dt>
                    <dd className="font-semibold">{categoryName(data.category)}</dd>
                    <dt className="text-slate-600">緊急度</dt>
                    <dd>{severities[data.severity]}</dd>
                    {booking && (
                        <>
                            <dt className="text-slate-600">予約ID</dt>
                            <dd className="break-all">{booking}</dd>
                        </>
                    )}
                    {message && (
                        <>
                            <dt className="text-slate-600">対象の発言</dt>
                            <dd>
                                {message.sender?.display_name} {formatJstDateTime(message.sent_at)}
                            </dd>
                        </>
                    )}
                    {data.resolved_at && (
                        <>
                            <dt className="text-slate-600">対応完了</dt>
                            <dd>{formatJstDateTime(data.resolved_at)}</dd>
                        </>
                    )}
                </dl>
                <div>
                    <h2 className="mb-2 font-bold">送信した内容</h2>
                    <p className="rounded-xl bg-slate-50 p-3 leading-6 whitespace-pre-wrap">
                        {data.detail || '本文はありません。'}
                    </p>
                </div>
            </section>
            <div className={card + ' divide-y divide-slate-100 px-4 font-semibold ' + accent(role)}>
                {(booking || dm) && (
                    <Link
                        className="flex min-h-13 items-center justify-between"
                        to={booking ? '/' + role + '/bookings/' + booking : '/' + role + '/direct-messages/' + dm}
                    >
                        {booking ? '予約詳細を見る' : 'DMを見る'}
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                )}
                <Link className="flex min-h-13 items-center justify-between" to={'/' + role + '/blocks'}>
                    ブロック管理を開く
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            </div>
        </>
    );
}

function History({ role }: { role: MessageRole }) {
    const [params, setParams] = useSearchParams();
    const { data, failed, retry } = useDashboardData<ReportRecord[]>('/reports?role=' + role);
    if (failed) return <ListLoadError retry={retry} />;
    if (!data) return loading;
    const statusParam = params.get('status');
    const status = statusParam === 'open' || statusParam === 'resolved' ? statusParam : 'all';
    const severityParam = params.get('severity');
    const severity = severityParam && Object.hasOwn(severities, severityParam) ? severityParam : 'all';
    const category = params.get('category') || '';
    const sort = params.get('sort') === 'resolved_at' ? 'resolved_at' : 'created_at';
    const direction = params.get('direction') === 'asc' ? 'asc' : 'desc';
    const filtered = severity !== 'all' || !!category || sort !== 'created_at' || direction !== 'desc';
    function set(key: string, value: string) {
        const next = new URLSearchParams(params);
        if (!value || value === 'all') next.delete(key);
        else next.set(key, value);
        setParams(next, { replace: true });
    }
    const rows = data
        .filter(
            (r) =>
                (status === 'all' || r.status === status) &&
                (severity === 'all' || r.severity === severity) &&
                (!category || category === r.category),
        )
        .sort((a, b) => (a[sort] ?? '').localeCompare(b[sort] ?? '') * (direction === 'asc' ? 1 : -1));
    const reasons = Object.fromEntries(
        [...new Set(data.map((r) => r.category))].map((code) => [code, categoryName(code)]),
    );
    return (
        <>
            <div className="grid grid-cols-3 gap-1 rounded-2xl border border-slate-200 bg-white p-1">
                {Object.entries(statuses).map(([key, label]) => (
                    <button
                        key={key}
                        type="button"
                        aria-pressed={status === key}
                        onClick={() => set('status', key)}
                        className={
                            'flex min-h-12 flex-wrap items-center justify-center gap-x-1 rounded-xl px-1 text-[13px] font-semibold ' +
                            (status === key ? fill(role) + ' text-white' : 'text-slate-600 hover:bg-slate-50')
                        }
                    >
                        {label}
                        <span className="tabular-nums">
                            {key === 'all' ? data.length : data.filter((r) => r.status === key).length}
                        </span>
                    </button>
                ))}
            </div>
            {!!data.length && (
                <details className={card + ' group px-4'}>
                    <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 font-semibold [&::-webkit-details-marker]:hidden">
                        <BookingIcon name="filter" className={'size-4 ' + accent(role)} />
                        絞り込み・並び替え
                        {filtered && <span className="text-xs text-slate-600">設定中</span>}
                        <BookingIcon
                            name="arrow"
                            className="ml-auto size-4 rotate-90 text-slate-500 group-open:-rotate-90"
                        />
                    </summary>
                    <div className="grid gap-3 border-t border-slate-100 py-4 sm:grid-cols-2">
                        <ReportSelect
                            label="通報理由"
                            value={category}
                            onChange={(v) => set('category', v)}
                            options={{ '': 'すべて', ...reasons }}
                        />
                        <ReportSelect
                            label="緊急度"
                            value={severity}
                            onChange={(v) => set('severity', v)}
                            options={{ all: 'すべて', ...severities }}
                        />
                        <ReportSelect
                            label="並び替えの基準"
                            value={sort}
                            onChange={(v) => set('sort', v)}
                            options={{ created_at: '通報日時', resolved_at: '対応完了日時' }}
                        />
                        <ReportSelect
                            label="表示順"
                            value={direction}
                            onChange={(v) => set('direction', v)}
                            options={{ desc: '新しい順', asc: '古い順' }}
                        />
                    </div>
                    {filtered && (
                        <button
                            type="button"
                            onClick={() => setParams(status === 'all' ? {} : { status }, { replace: true })}
                            className="mb-2 min-h-11 w-full font-semibold underline"
                        >
                            条件をリセット
                        </button>
                    )}
                </details>
            )}
            {rows.length ? (
                <ul className="space-y-3">
                    {rows.map((row) => {
                        const to = new URLSearchParams(params);
                        to.set('report', row.public_id);
                        return (
                            <li key={row.public_id}>
                                <Link
                                    to={'?' + to}
                                    className={card + ' flex items-center gap-2 p-4 hover:border-slate-400'}
                                >
                                    <div className="min-w-0 flex-1 space-y-3">
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <Status status={row.status} />
                                            <time
                                                className="text-xs tabular-nums text-slate-600"
                                                dateTime={row.created_at}
                                            >
                                                {formatJstDateTime(row.created_at)}
                                            </time>
                                        </div>
                                        <ReportParty person={row.target_profile} blocked={row.blocked_by_me}>
                                            {source(row)} ・ {categoryName(row.category)}
                                        </ReportParty>
                                    </div>
                                    <BookingIcon name="arrow" className="size-4 text-slate-400" />
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <section className={card + ' px-3 py-10 text-center'}>
                    <BookingIcon name="flag" className="mx-auto mb-3 size-7 text-slate-400" />
                    <p className="font-semibold">
                        {data.length ? '条件に合う通報はありません' : 'このモードでの通報はありません'}
                    </p>
                    {data.length ? (
                        <button
                            className="mt-2 min-h-11 font-semibold underline"
                            onClick={() => setParams({}, { replace: true })}
                        >
                            すべて表示
                        </button>
                    ) : (
                        <p className="mt-2 text-[13px] leading-5 text-slate-600">
                            予約詳細やDMから通報すると、ここで対応状況を確認できます。
                        </p>
                    )}
                </section>
            )}
            <Link
                to={'/' + role + '/blocks'}
                className={'flex min-h-11 items-center justify-center gap-1 font-semibold ' + accent(role)}
            >
                ブロック管理を開く
                <BookingIcon name="arrow" className="size-4" />
            </Link>
        </>
    );
}

export function ReportsPage({ role }: { role: MessageRole }) {
    const [params] = useSearchParams();
    const id = params.get('report');
    const [refresh, setRefresh] = useState(0);
    useLayoutEffect(() => {
        if (id) window.scrollTo({ top: 0, behavior: 'instant' });
    }, [id]);
    const title = id ? '通報詳細' : '通報履歴';
    usePageTitle(title);
    const list = new URLSearchParams(params);
    list.delete('report');
    return (
        <DashboardListLayout
            role={role}
            title={title}
            action={
                <button
                    type="button"
                    onClick={() => setRefresh((value) => value + 1)}
                    className={'flex min-h-11 min-w-11 items-center justify-end gap-1 justify-self-end ' + accent(role)}
                    aria-label="更新"
                >
                    <BookingIcon name="refresh" className="size-4" />
                    <span className="hidden min-[360px]:inline">更新</span>
                </button>
            }
            back={id ? { to: '/' + role + '/reports' + (list.size ? '?' + list : ''), label: '通報履歴' } : undefined}
        >
            {id ? <ReportDetail key={id + ':' + refresh} role={role} id={id} /> : <History key={refresh} role={role} />}
        </DashboardListLayout>
    );
}
