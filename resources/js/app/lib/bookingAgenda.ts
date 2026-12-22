import { bookingStart, bookingTime } from './bookingTime';
import { buildJstDateValue, formatJstDateValue } from './datetime';
import type { BookingListRecord } from './types';

const active = ['accepted', 'moving', 'arrived', 'in_progress', 'therapist_completed'];
const closed = ['rejected', 'expired', 'payment_canceled', 'canceled', 'interrupted'];
type Group = 'active' | 'requested' | 'history' | 'completed' | 'closed' | 'all';
type Sort = 'upcoming' | 'recent' | 'latest' | 'deadline';

function matches(booking: BookingListRecord, group: Group) {
    switch (group) {
        case 'active':
            return active.includes(booking.status);
        case 'requested':
            return booking.status === 'requested' || booking.status === 'payment_authorizing';
        case 'history':
            return booking.status === 'completed' || closed.includes(booking.status);
        case 'completed':
            return booking.status === 'completed';
        case 'closed':
            return closed.includes(booking.status);
        case 'all':
            return true;
    }
}

export function agendaOptions(bookings: BookingListRecord[], params: URLSearchParams) {
    const activeCount = bookings.filter((b) => matches(b, 'active')).length;
    const requestCount = bookings.filter((b) => matches(b, 'requested')).length;
    const groupParam = params.get('group');
    const group: Group =
        groupParam === 'active' ||
        groupParam === 'requested' ||
        groupParam === 'completed' ||
        groupParam === 'closed' ||
        groupParam === 'history' ||
        groupParam === 'all'
            ? groupParam
            : !activeCount && requestCount
              ? 'requested'
              : 'active';
    const tab = group === 'completed' || group === 'closed' ? 'history' : group;
    const sortParam = params.get('sort');
    const sort: Sort =
        sortParam === 'upcoming' ||
        sortParam === 'recent' ||
        sortParam === 'latest' ||
        (tab === 'requested' && sortParam === 'deadline')
            ? sortParam
            : tab === 'requested'
              ? 'deadline'
              : tab === 'active'
                ? 'upcoming'
                : 'latest';
    const type = params.get('request_type');
    const requestType = type === 'scheduled' || type === 'on_demand' ? type : 'all';
    const unread = params.get('unread') === '1';
    return { group, tab, sort, requestType, unread, activeCount, requestCount };
}

function timestamp(value: string | null) {
    return value ? Date.parse(value) : Infinity;
}

export function buildAgenda(
    bookings: BookingListRecord[],
    { group, sort, requestType, unread }: ReturnType<typeof agendaOptions>,
    today: string,
) {
    const rows = bookings
        .filter(
            (b) =>
                matches(b, group) &&
                (requestType === 'all' || requestType === b.request_type) &&
                (!unread || b.unread_message_count > 0),
        )
        .map((booking) => {
            const { start, time } = bookingTime(booking);
            return { booking, time, day: buildJstDateValue(start), start: timestamp(start) };
        });
    rows.sort((a, b) => {
        if (sort === 'recent') return timestamp(b.booking.created_at) - timestamp(a.booking.created_at);
        if (sort === 'deadline') {
            const delta = timestamp(a.booking.request_expires_at) - timestamp(b.booking.request_expires_at);
            if (delta) return delta;
        }
        if (sort === 'latest' && a.day && b.day) return b.start - a.start;
        return a.start - b.start;
    });
    // Keep consecutive days together without changing creation or deadline order.
    const sections: { day: string | null; label: string; rows: typeof rows }[] = [];
    for (const row of rows) {
        let section = sections[sections.length - 1];
        if (!section || section.day !== row.day) {
            const label = row.day
                ? formatJstDateValue(row.day, {
                      year: row.day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
                      month: 'long',
                      day: 'numeric',
                      weekday: 'short',
                  })
                : null;
            section = { day: row.day, label: label ?? '日時未定', rows: [] };
            sections.push(section);
        }
        section.rows.push(row);
    }
    return { sections, count: rows.length };
}

export function pendingReplies(bookings: BookingListRecord[], role: 'therapist' | 'user') {
    return bookings
        .filter(
            (b) =>
                b.status === 'requested' &&
                (role === 'therapist' ? !b.pending_adjustment_proposal : !!b.pending_adjustment_proposal),
        )
        .sort((a, b) => timestamp(a.request_expires_at) - timestamp(b.request_expires_at));
}

// Show time-sensitive confirmations separately from the nearest booking.
export function dashboardBookings(bookings: BookingListRecord[]) {
    const action: BookingListRecord[] = [];
    const upcoming: BookingListRecord[] = [];
    for (const booking of bookings) {
        if (!matches(booking, 'active') && !matches(booking, 'requested')) continue;
        if (
            booking.pending_no_show_report?.reported_by_role === 'therapist' ||
            booking.status === 'therapist_completed' ||
            (booking.status === 'requested' && booking.pending_adjustment_proposal)
        ) {
            action.push(booking);
        } else {
            upcoming.push(booking);
        }
    }
    const ongoing = (b: BookingListRecord) => ['in_progress', 'arrived', 'moving'].includes(b.status);
    action.sort((a, b) => timestamp(a.request_expires_at) - timestamp(b.request_expires_at));
    upcoming.sort(
        (a, b) => Number(ongoing(b)) - Number(ongoing(a)) || timestamp(bookingStart(a)) - timestamp(bookingStart(b)),
    );
    const [next, ...remaining] = upcoming;
    return {
        action,
        next,
        activeCount: remaining.filter((b) => matches(b, 'active')).length,
        requestCount: remaining.filter((b) => matches(b, 'requested')).length,
    };
}
