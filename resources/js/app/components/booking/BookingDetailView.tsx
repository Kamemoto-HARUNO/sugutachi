import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { bookingStatusLabel, bookingStatusTone } from '../../lib/bookingStatus';
import { useNoShowAvailability } from '../../hooks/useNoShowAvailability';
import { canOpenBookingInterruptFlow } from '../../lib/bookingTrouble';
import { bookingTime } from '../../lib/bookingTime';
import { useAuth } from '../../hooks/useAuth';
import { useNotifications } from '../../hooks/useNotifications';
import { useVisibleRead } from '../../hooks/useVisibleRead';
import { ApiError, apiRequest } from '../../lib/api';
import { BookingIcon } from './BookingIcon';
import { formatJstDateTime } from '../../lib/datetime';
import { getBookingPlaceLabel, getTherapistBookingAddress } from '../../lib/discovery';
import type { BookingConsentRecord, BookingDetailRecord, BookingHealthCheckRecord } from '../../lib/types';
import { BlockCancellationStatus } from '../messages/BlockCancellationStatus';

type Role = 'user' | 'therapist';

export function BookingPanel({
    icon,
    title,
    value,
    children,
}: {
    icon: React.ComponentProps<typeof BookingIcon>['name'];
    title: string;
    value?: ReactNode;
    children: ReactNode;
}) {
    return (
        <details className="group/panel">
            <summary className="flex min-h-15 cursor-pointer list-none items-center gap-3 px-4 py-4 text-sm font-semibold hover:bg-slate-50 sm:px-5 [&::-webkit-details-marker]:hidden">
                <BookingIcon name={icon} className="size-5 text-slate-500" />
                <span className="flex-1">{title}</span>
                {value}
                <BookingIcon name="arrow" className="size-4 rotate-90 text-slate-500 group-open/panel:rotate-270" />
            </summary>
            <div className="space-y-3 px-4 pb-5 text-sm leading-6 text-slate-600 sm:px-5">{children}</div>
        </details>
    );
}

function Progress({ status }: { status: string }) {
    const steps = [
        ['accepted', '予約確定'],
        ['moving', '移動中'],
        ['arrived', '到着'],
        ['in_progress', '対応中'],
        ['therapist_completed', '確認待ち'],
        ['completed', '完了'],
    ];
    const current = steps.findIndex(([key]) => key === status);
    if (current < 0) return null;
    return (
        <ol aria-label="予約の進み具合" className="flex py-4 sm:py-5">
            {steps.map(([key, label], index) => (
                <li
                    key={key}
                    aria-current={current === index ? 'step' : undefined}
                    className={`relative flex flex-1 flex-col items-center gap-1.5 whitespace-nowrap text-[10px] min-[360px]:text-[11px] sm:text-xs ${index <= current ? 'font-semibold text-[#21664e]' : 'text-slate-500'}`}
                >
                    {index > 0 && (
                        <span
                            className={`absolute right-1/2 top-[9px] h-0.5 w-full ${index <= current ? 'bg-[#367d65]' : 'bg-slate-200'}`}
                        />
                    )}
                    <span className="relative z-10 grid size-5 place-items-center rounded-full bg-white">
                        {index < current || status === 'completed' ? (
                            <BookingIcon name="check" className="size-4 rounded-full bg-[#286d54] p-0.5 text-white" />
                        ) : (
                            <span
                                className={
                                    index === current
                                        ? 'size-4 rounded-full border-[4px] border-[#286d54]'
                                        : 'size-2 rounded-full bg-slate-300'
                                }
                            />
                        )}
                    </span>
                    {label}
                </li>
            ))}
        </ol>
    );
}

function History({ booking }: { booking: BookingDetailRecord }) {
    const history = [
        ['予約作成', booking.created_at],
        ['予約確定', booking.accepted_at],
        ['出発', booking.moving_at],
        ['到着', booking.arrived_at],
        ['対応開始', booking.started_at],
        ['対応終了', booking.ended_at],
        ['完了', booking.completed_at],
        ['キャンセル', booking.canceled_at],
        ['中断', booking.interrupted_at],
    ];
    return (
        <BookingPanel icon="history" title="予約の履歴">
            <dl className="space-y-2">
                {history.map(
                    ([label, date]) =>
                        date && (
                            <div key={label} className="flex flex-wrap justify-between gap-x-3">
                                <dt>{label}</dt>
                                <dd className="tabular-nums">{formatJstDateTime(date)}</dd>
                            </div>
                        ),
                )}
            </dl>
        </BookingPanel>
    );
}

function BookingHelp({
    booking,
    role,
}: {
    booking: BookingDetailRecord;
    role: Role;
}) {
    const url = `/${role}/bookings/${booking.public_id}`;
    const noShow = useNoShowAvailability(booking, role);
    const canCancel = !booking.pending_no_show_report && (
        ['accepted', 'moving', 'arrived'].includes(booking.status) ||
        (role === 'user' && ['payment_authorizing', 'requested'].includes(booking.status))
    );
    const links = [
        ...(noShow.available ? [['no-show', '未着申告（来ない・連絡が取れない）']] : []),
        ...(canOpenBookingInterruptFlow(booking) ? [['interrupt', '対応を中断する']] : []),
        ...(role === 'user' &&
        ['therapist_completed', 'completed', 'canceled'].includes(booking.status) &&
        !booking.is_free_booking
            ? [['refund', '返金申請を見る']]
            : []),
        ['report', '通報・ブロック'],
    ];
    return (
        <section
            aria-label="予約の変更とサポート"
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
        >
            {canCancel && (
                <Link to={url + '/cancel'} className="flex min-h-14 items-center gap-3 border-b border-slate-100 px-4 text-sm font-semibold hover:bg-slate-50 sm:px-5">
                    <BookingIcon name="cancel" className="size-5 text-slate-500" />
                    キャンセル条件を確認
                    <BookingIcon name="arrow" className="ml-auto size-4 text-slate-400" />
                </Link>
            )}
            <div className="divide-y divide-slate-100 px-4 sm:px-5">
                {links.map(([path, label]) => (
                    <Link
                        key={path}
                        to={`${url}/${path}`}
                        className="flex min-h-12 items-center justify-between gap-2 text-sm text-slate-700 hover:underline"
                    >
                        {label}
                        <BookingIcon name="arrow" className="size-4 text-slate-400" />
                    </Link>
                ))}
            </div>
            <div className="border-t border-slate-100 bg-slate-50 px-4 py-3 sm:px-5">
                <div className="flex flex-wrap items-center justify-between gap-x-3 text-sm font-semibold">
                    <span>緊急時の連絡先</span>
                    <div className="flex gap-4 text-[#984531]">
                        <a href="tel:110" className="inline-flex min-h-11 items-center underline underline-offset-4">
                            警察 110
                        </a>
                        <a href="tel:119" className="inline-flex min-h-11 items-center underline underline-offset-4">
                            救急 119
                        </a>
                    </div>
                </div>
                <p className="text-xs leading-5 text-slate-600">
                    身の危険や体調の急変を感じたら、アプリでの通報より先に警察・救急へ連絡してください。
                </p>
            </div>
        </section>
    );
}

export function BookingDetailView({
    booking,
    role,
    address,
    mapUrl,
    children,
    details,
}: {
    booking: BookingDetailRecord;
    role: Role;
    address?: string | null;
    mapUrl?: string | null;
    children: ReactNode;
    details: ReactNode;
}) {
    const { state } = useLocation();
    const { token } = useAuth();
    const { refreshNotificationSummary } = useNotifications();
    const ids = booking.unread_status_notification_ids ?? [];
    const statusRef = useVisibleRead<HTMLSpanElement>(
        token && ids.length ? `${role}:${booking.public_id}:${booking.status}:${ids.join(',')}` : null,
        async () => {
            const results = await Promise.allSettled(ids.map(id =>
                apiRequest(`/notifications/${id}/read?role=${role}`, { token, method: 'POST' })
            ));
            if (results.some(result => result.status === 'fulfilled')) void refreshNotificationSummary();
            // Do not retry revoked access or removed notifications.
            return results.every(result => result.status === 'fulfilled' ||
                (result.reason instanceof ApiError && [401, 403, 404].includes(result.reason.status)));
        },
    );
    const listSearch = typeof state?.bookingListSearch === 'string' ? state.bookingListSearch : '';
    const cast = role === 'therapist';
    const name = (!cast && booking.therapist_profile?.public_name) || booking.counterparty?.display_name || '確認中';
    const { date, time } = bookingTime(booking);
    const place = getBookingPlaceLabel(booking, role);
    const meetingAddress = cast ? getTherapistBookingAddress(booking) : null;
    const restricted = cast && !meetingAddress;
    const base = `/${role}/bookings`;
    const reviewable = booking.status === 'completed' || (cast && booking.status === 'therapist_completed');
    return (
        <main className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-30 border-b border-slate-200 bg-white">
                <div className="mx-auto grid min-h-15 max-w-[1060px] grid-cols-[1fr_auto_1fr] items-center gap-2 px-4 sm:min-h-17 sm:px-6">
                    <Link
                        to={{ pathname: base, search: listSearch }}
                        className="inline-flex min-h-11 items-center gap-1.5 justify-self-start text-sm font-semibold hover:underline"
                    >
                        <BookingIcon name="back" />
                        予約一覧
                    </Link>
                    <h1 className="text-base font-bold sm:text-lg">予約詳細</h1>
                    {booking.message_thread.can_view ? (
                        <Link
                            to={`${base}/${booking.public_id}/messages`}
                            aria-label="メッセージを見る"
                            className="relative inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 justify-self-end text-sm font-semibold hover:underline"
                        >
                            <BookingIcon name="message" />
                            <span className="hidden min-[360px]:inline">メッセージ</span>
                            {booking.unread_message_count > 0 && (
                                <span className="absolute -right-1 top-2 size-2 rounded-full bg-rose-500">
                                    <span className="sr-only">未読あり</span>
                                </span>
                            )}
                        </Link>
                    ) : (
                        <span className="justify-self-end text-xs text-slate-500">チャット終了</span>
                    )}
                </div>
            </header>
            <div className="mx-auto grid max-w-[1060px] items-start gap-4 px-3 py-4 pb-16 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_370px]">
                <section className="min-w-0 space-y-4">
                    <BlockCancellationStatus status={booking.block_cancellation?.status} />
                    <div className="rounded-2xl border border-slate-200 bg-white px-4 pt-5 sm:px-7 sm:pt-6">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-medium text-slate-600">
                                {date}
                                {booking.request_type === 'on_demand' && ' · 今すぐ'}
                            </span>
                            <span ref={statusRef} className={`rounded-full px-3 py-1 text-xs font-bold ${bookingStatusTone(booking)}`}>
                                {bookingStatusLabel(booking, role)}
                            </span>
                        </div>
                        <h2 className="mt-1 text-[26px] font-bold leading-tight tracking-tight tabular-nums sm:text-[32px]">
                            {time}
                        </h2>
                        <div className="mt-4 space-y-3 border-t border-slate-100 py-4 text-sm sm:space-y-4 sm:py-5">
                            <div className="flex items-center gap-3">
                                <BookingIcon name="person" className="size-5 text-slate-500" />
                                <span className="font-bold">{name}</span>
                                <span className="shrink-0 text-xs text-slate-500">
                                    {cast ? '利用者' : 'タチキャスト'}
                                </span>
                            </div>
                            <div className="flex items-center gap-3">
                                <BookingIcon name="menu" className="size-5 text-slate-500" />
                                <span>
                                    {booking.therapist_menu?.name ?? 'メニュー確認中'} · {booking.duration_minutes}分
                                </span>
                            </div>
                            <div className="flex items-start gap-3">
                                <BookingIcon name="pin" className="size-5 text-slate-500" />
                                <div className="min-w-0 flex-1 space-y-1">
                                    <p className="font-semibold">
                                        <span className="sr-only">待ち合わせ場所 </span>
                                        {place}
                                    </p>
                                    {!restricted && address && address !== place && (
                                        <p className="text-[13px] text-slate-600">{address}</p>
                                    )}
                                    {restricted && !booking.confirmed_at && (
                                        <p className="text-[13px] text-slate-600">
                                            {['requested', 'payment_authorizing'].includes(booking.status)
                                                ? '詳しい住所と地図は予約確定後に表示されます。'
                                                : '詳しい住所と地図は非公開です。'}
                                        </p>
                                    )}
                                    {meetingAddress?.access_notes && (
                                        <p className="text-[13px] text-slate-600">
                                            {meetingAddress.access_notes}
                                        </p>
                                    )}
                                </div>
                                {!restricted && mapUrl && (
                                    <a
                                        href={mapUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="-my-2 flex min-h-11 items-center gap-1 text-sm font-semibold text-[#24614b] hover:underline"
                                    >
                                        地図
                                        <BookingIcon name="map" className="size-4" />
                                    </a>
                                )}
                            </div>
                            {booking.status === 'requested' && booking.request_expires_at && (
                                <p>返答期限　{formatJstDateTime(booking.request_expires_at)}</p>
                            )}
                            {booking.cancel_reason_note && (
                                <div className="mt-2 rounded-xl bg-slate-50 p-3 text-sm">
                                    <p className="text-xs font-bold">
                                        {booking.status === 'interrupted' ? '中断理由' : 'キャンセル理由'}
                                    </p>
                                    <p className="mt-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                                        {booking.cancel_reason_note}
                                    </p>
                                </div>
                            )}
                        </div>
                        <div className="-mx-2 border-t border-slate-100">
                            <Progress status={booking.status} />
                        </div>
                    </div>
                    {children}
                    {reviewable && (
                        <Link
                            to={`${base}/${booking.public_id}/review`}
                            className="flex min-h-12 items-center justify-center rounded-xl bg-[#17202b] text-sm font-semibold text-white"
                        >
                            {booking.my_review ? '投稿したレビューを見る' : cast ? '利用者をレビューする' : 'レビューを書く'}
                        </Link>
                    )}
                </section>
                <aside className="min-w-0 space-y-4">
                    <section
                        aria-label="予約の内訳と記録"
                        className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                        {details}
                        <History booking={booking} />
                        <SafetyRecords booking={booking} />
                    </section>
                    <BookingHelp booking={booking} role={role} />
                </aside>
            </div>
        </main>
    );
}

function formatBooleanLabel(value: boolean): string {
    return value ? 'あり' : 'なし';
}

function renderConsentLabel(consent: BookingConsentRecord): string {
    switch (consent.consent_type) {
        case 'terms':
            return '利用規約';
        case 'privacy':
            return 'プライバシーポリシー';
        case 'booking_safety':
            return '安全確認';
        default:
            return consent.consent_type;
    }
}

function renderHealthCheckSummary(check: BookingHealthCheckRecord): string {
    const parts = [
        `飲酒 ${check.drinking_status ?? '未回答'}`,
        `怪我 ${formatBooleanLabel(check.has_injury)}`,
        `発熱 ${formatBooleanLabel(check.has_fever)}`,
    ];

    return parts.join(' / ');
}

function SafetyRecords({ booking }: { booking: BookingDetailRecord }) {
    if (!booking.consents.length && !booking.health_checks.length) return null;
    return (
        <BookingPanel icon="shield" title="同意・体調の記録">
            {booking.consents.length > 0 && <h3 className="font-semibold">同意記録</h3>}
            {booking.consents.map((consent) => (
                <div key={consent.id} className="flex flex-wrap justify-between gap-2">
                    <span>{renderConsentLabel(consent)}</span>
                    <span>{formatJstDateTime(consent.consented_at ?? consent.created_at)}</span>
                </div>
            ))}
            {booking.health_checks.length > 0 && <h3 className="font-semibold">体調確認</h3>}
            {booking.health_checks.map((check) => (
                <div key={check.id}>
                    <p>{check.role === 'user' ? '利用者' : 'タチキャスト'}</p>
                    <p>{renderHealthCheckSummary(check)}</p>
                    {check.notes && <p>{check.notes}</p>}
                </div>
            ))}
        </BookingPanel>
    );
}
