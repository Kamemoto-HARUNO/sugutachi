import { Fragment, type ComponentProps } from 'react';
import { addDaysToJstDateValue, buildCurrentJstDateValue, buildJstDateValue, formatJstDateValue, formatJstTime } from '../../lib/datetime';
import { formatNotificationTypeLabel } from '../../lib/notifications';
import type { AppNotificationRecord } from '../../lib/types';
import { BookingIcon } from '../booking/BookingIcon';

type Category = [string, ComponentProps<typeof BookingIcon>['name'], string];

function category(type: string): Category {
    if (type === 'booking_message_received') return ['予約の連絡', 'message', 'bg-sky-50 text-sky-800'];
    if (type === 'direct_message_received' || type === 'dm_system_notice') return ['DM', 'message', 'bg-sky-50 text-sky-800'];
    if (type.startsWith('support_ticket_')) return ['サポート', 'support', 'bg-violet-50 text-violet-800'];
    if (type.includes('favorite')) return [type === 'therapist_favorite_added' ? 'お気に入り登録者' : 'お気に入り', 'bookmark', 'bg-amber-50 text-amber-800'];
    if (type.includes('refund') || type.startsWith('payout_')) return ['返金・出金', 'money', 'bg-amber-50 text-amber-800'];
    if (type.startsWith('booking_')) return ['予約', 'calendar', 'bg-emerald-50 text-emerald-800'];
    if (type.startsWith('travel_request_')) return ['出張リクエスト', 'pin', 'bg-teal-50 text-teal-800'];
    if (type.startsWith('campaign_')) return ['キャンペーン', 'bell', 'bg-amber-50 text-amber-800'];
    const label = formatNotificationTypeLabel(type);
    return [label === 'アプリ通知' ? 'お知らせ' : label, 'bell', 'bg-slate-100 text-slate-600'];
}

function dateLabel(date: string | null, today: string) {
    if (!date) return '日付不明';
    if (date === today) return '今日';
    if (date === addDaysToJstDateValue(today, -1)) return '昨日';
    return formatJstDateValue(date, {
        year: date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
        month: 'long', day: 'numeric', weekday: 'short',
    });
}

export function NotificationList({ items, pending, pathFor, onOpen }: {
    items: AppNotificationRecord[];
    pending: number | 'all' | null;
    pathFor: (item: AppNotificationRecord) => string | null;
    onOpen: (item: AppNotificationRecord, path: string | null) => void;
}) {
    const today = buildCurrentJstDateValue();
    const dates = items.map(item => buildJstDateValue(item.sent_at ?? item.created_at));

    return (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
            {items.map((item, index) => {
                const date = dates[index];
                const path = pathFor(item);
                const [label, icon, color] = category(item.notification_type);
                const clickable = !!path || !item.is_read;
                const content = (
                    <>
                        <span className={`relative flex size-10 shrink-0 items-center justify-center rounded-full ${color}`}>
                            <BookingIcon name={icon} />
                            {!item.is_read && <span aria-hidden="true" className="absolute top-0 right-0 size-2.5 rounded-full bg-[#e25350] ring-2 ring-white" />}
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className={`mb-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500 ${path ? '' : 'mr-7'}`}>
                                <span className="font-semibold">{label}</span>
                                {!item.is_read && <span className="sr-only">未読</span>}
                                <time dateTime={item.sent_at ?? item.created_at} className="ml-auto tabular-nums">
                                    {formatJstTime(item.sent_at ?? item.created_at)}
                                </time>
                            </span>
                            <span className={`block text-[15px] leading-[1.5] text-balance ${item.is_read ? 'font-medium text-slate-700' : 'font-bold'}`}>
                                {item.title}
                            </span>
                            <span className="mt-1 block whitespace-pre-wrap text-[13px] text-pretty leading-[1.65] text-slate-600 sm:text-sm">{item.body}</span>
                            {!path && !item.is_read && <span className="mt-1 block text-xs font-semibold text-emerald-800">既読にする</span>}
                        </span>
                        {path && <BookingIcon name="arrow" className="size-4 self-center text-slate-400" />}
                    </>
                );
                const row = 'flex w-full scroll-mt-32 items-start gap-3 border-t border-slate-100 px-3 py-4 text-left sm:px-5';
                return (
                    <Fragment key={item.id}>
                        {(index === 0 || date !== dates[index - 1]) && (
                            <h2 className="border-t border-slate-200 bg-slate-100/80 px-4 py-2 text-xs font-bold text-slate-600 first:border-0 sm:px-5">
                                {dateLabel(date, today)}
                            </h2>
                        )}
                        {clickable ? (
                            <button
                                type="button"
                                disabled={pending !== null}
                                onClick={() => onOpen(item, path)}
                                className={`${row} focus-visible:-outline-offset-2 enabled:hover:bg-slate-50 ${item.is_read ? '' : 'bg-[#fffaf1]'} ${pending === item.id ? 'opacity-60' : ''}`}
                            >
                                {content}
                            </button>
                        ) : (
                            <div className={row}>{content}</div>
                        )}
                    </Fragment>
                );
            })}
        </div>
    );
}
