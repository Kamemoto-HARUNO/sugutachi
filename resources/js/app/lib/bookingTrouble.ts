import type { BookingDetailRecord } from './types';

export type BookingTroubleActorRole = 'user' | 'therapist';

const NO_SHOW_ELIGIBLE_STATUSES = ['accepted', 'moving'] as const;
const INTERRUPT_ELIGIBLE_STATUSES = ['accepted', 'moving', 'arrived', 'in_progress'] as const;

export function settlementOnHold(booking: Pick<BookingDetailRecord, 'block_cancellation'>): boolean {
    const status = booking.block_cancellation?.status;
    return !!status && status !== 'resolved';
}

export function canCancelBooking(booking: BookingDetailRecord, role: BookingTroubleActorRole): boolean {
    return (
        !settlementOnHold(booking) &&
        !booking.pending_no_show_report &&
        (['accepted', 'moving', 'arrived'].includes(booking.status) ||
            (role === 'user' && ['payment_authorizing', 'requested'].includes(booking.status)))
    );
}

export function getBookingPlannedStartAt(
    booking: Pick<BookingDetailRecord, 'scheduled_start_at' | 'requested_start_at'>,
): string | null {
    return booking.scheduled_start_at ?? booking.requested_start_at ?? null;
}

export function canOpenBookingNoShowFlow(
    booking: Pick<
        BookingDetailRecord,
        'status' | 'scheduled_start_at' | 'requested_start_at' | 'pending_no_show_report' | 'block_cancellation'
    >,
    _actorRole: BookingTroubleActorRole,
    now: Date = new Date(),
): boolean {
    if (settlementOnHold(booking) || booking.pending_no_show_report) {
        return false;
    }

    if (!NO_SHOW_ELIGIBLE_STATUSES.includes(booking.status as (typeof NO_SHOW_ELIGIBLE_STATUSES)[number])) {
        return false;
    }

    const plannedStartAt = getBookingPlannedStartAt(booking);

    if (!plannedStartAt) {
        return booking.status === 'moving';
    }

    return new Date(plannedStartAt).getTime() <= now.getTime();
}

export function getBookingNoShowUnavailableReason(
    booking: Pick<
        BookingDetailRecord,
        'status' | 'scheduled_start_at' | 'requested_start_at' | 'pending_no_show_report' | 'block_cancellation'
    >,
    actorRole: BookingTroubleActorRole,
    now: Date = new Date(),
): string {
    if (canOpenBookingNoShowFlow(booking, actorRole, now)) {
        return '';
    }

    if (settlementOnHold(booking)) return '運営がこの予約の精算を確認しています。';

    if (booking.pending_no_show_report) {
        return actorRole === 'user'
            ? 'タチキャストから未着申告が届いています。予約詳細で内容を確認し、返答してください。'
            : 'すでに利用者の確認待ちになっている未着申告があります。利用者の返答をお待ちください。';
    }

    if (NO_SHOW_ELIGIBLE_STATUSES.includes(booking.status as (typeof NO_SHOW_ELIGIBLE_STATUSES)[number])) {
        return getBookingPlannedStartAt(booking)
            ? '未着申告は予約の開始予定時刻から利用できます。'
            : '未着申告はタチキャストが移動を開始してから利用できます。';
    }

    return actorRole === 'user'
        ? 'この予約では未着申告はできません。必要に応じてキャンセル、返金申請、または通報をご利用ください。'
        : 'この予約では未着申告はできません。必要に応じて通常キャンセルやメッセージでの連絡をご利用ください。';
}

export function canOpenBookingInterruptFlow(
    booking: Pick<BookingDetailRecord, 'status' | 'pending_no_show_report' | 'block_cancellation'>,
): boolean {
    if (settlementOnHold(booking) || booking.pending_no_show_report) {
        return false;
    }

    return INTERRUPT_ELIGIBLE_STATUSES.includes(booking.status as (typeof INTERRUPT_ELIGIBLE_STATUSES)[number]);
}

export function getBookingInterruptUnavailableReason(
    booking: Pick<BookingDetailRecord, 'status' | 'pending_no_show_report' | 'block_cancellation'>,
    actorRole: BookingTroubleActorRole,
): string {
    if (canOpenBookingInterruptFlow(booking)) {
        return '';
    }

    if (settlementOnHold(booking)) return '運営がこの予約の精算を確認しています。';

    if (booking.pending_no_show_report) {
        return actorRole === 'user'
            ? 'タチキャストから未着申告が届いています。先に予約詳細で返答を完了してください。'
            : '利用者の確認待ちになっている未着申告があります。先にその返答を確認してください。';
    }

    return 'この予約は、現在の状態では対応中断の対象外です。必要に応じてメッセージ、通報、返金申請などをご利用ください。';
}
