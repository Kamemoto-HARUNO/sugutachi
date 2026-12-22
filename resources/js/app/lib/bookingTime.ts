import { formatJstDate, formatJstTime } from './datetime';
import type { BookingListRecord } from './types';

export function bookingStart(booking: BookingListRecord) {
    return booking.request_type === 'on_demand'
        ? (booking.accepted_at ?? booking.created_at)
        : (booking.scheduled_start_at ?? booking.requested_start_at);
}

export function bookingTime(booking: BookingListRecord) {
    const immediate = booking.request_type === 'on_demand';
    const start = bookingStart(booking);
    const end = immediate ? null : booking.scheduled_end_at;
    const date = formatJstDate(start, { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
    const endDate =
        end && formatJstDate(start) !== formatJstDate(end)
            ? formatJstDate(end, { month: 'long', day: 'numeric' }) + ' '
            : '';
    const prefix = immediate ? (booking.accepted_at ? '確定 ' : '受付 ') : '';
    return {
        start,
        date,
        time: start
            ? prefix + formatJstTime(start) + (end ? ' – ' + endDate + formatJstTime(end) : '')
            : '開始時刻を確認中',
    };
}
