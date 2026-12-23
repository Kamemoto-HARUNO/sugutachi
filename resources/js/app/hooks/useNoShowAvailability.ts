import { useEffect, useReducer } from 'react';
import {
    getBookingNoShowUnavailableReason,
    getBookingPlannedStartAt,
    type BookingTroubleActorRole,
} from '../lib/bookingTrouble';
import type { BookingDetailRecord } from '../lib/types';

export function useNoShowAvailability(booking: BookingDetailRecord, role: BookingTroubleActorRole) {
    const [, refresh] = useReducer((n: number) => n + 1, 0);
    const start = Date.parse(getBookingPlannedStartAt(booking) ?? '');
    const now = new Date();
    const waiting =
        !booking.pending_no_show_report && ['accepted', 'moving'].includes(booking.status) && start > now.getTime();

    // The booking can stay open while the two participants wait to meet.
    useEffect(() => {
        if (!waiting) return;
        let timer: number;
        function schedule() {
            const remaining = start - Date.now();
            if (remaining <= 0) refresh();
            else timer = window.setTimeout(schedule, Math.min(remaining, 86_400_000));
        }
        schedule();
        return () => window.clearTimeout(timer);
    }, [waiting, start]);

    const reason = getBookingNoShowUnavailableReason(booking, role, now);
    return { available: !reason, reason };
}
