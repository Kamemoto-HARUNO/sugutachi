import type { BookingListRecord } from './types';

type BookingStatus = Pick<BookingListRecord, 'status' | 'pending_adjustment_proposal' | 'pending_no_show_report'>;

export function bookingStatusLabel(booking: BookingStatus, role: 'user' | 'therapist'): string {
    if (booking.pending_no_show_report?.reported_by_role === 'therapist') {
        return role === 'user' ? '未着申告の確認待ち' : '利用者の返答待ち';
    }

    switch (booking.status) {
        case 'payment_authorizing':
            return '与信確認中';
        case 'requested':
            if (!booking.pending_adjustment_proposal) return '承諾待ち';
            return role === 'user' ? '時間変更の確認待ち' : '利用者の確認待ち';
        case 'accepted':
            return '予約確定';
        case 'moving':
            return '移動中';
        case 'arrived':
            return '到着';
        case 'in_progress':
            return '対応中';
        case 'therapist_completed':
            return role === 'user' ? 'あなたの完了確認待ち' : '利用者の完了確認待ち';
        case 'completed':
            return '完了';
        case 'rejected':
            return '辞退';
        case 'expired':
            return '期限切れ';
        case 'payment_canceled':
            return '与信取消';
        case 'canceled':
            return 'キャンセル';
        case 'interrupted':
            return '中断';
        default:
            return booking.status;
    }
}

export function bookingStatusTone(booking: BookingStatus): string {
    if (booking.pending_no_show_report?.reported_by_role === 'therapist') {
        return 'bg-[#fff2dd] text-[#8b5a16]';
    }

    switch (booking.status) {
        case 'completed':
            return 'bg-[#e9f4ea] text-[#24553a]';
        case 'requested':
        case 'payment_authorizing':
        case 'therapist_completed':
            return 'bg-[#fff2dd] text-[#8b5a16]';
        case 'accepted':
        case 'moving':
        case 'arrived':
        case 'in_progress':
            return 'bg-[#eaf2ff] text-[#30527a]';
        case 'rejected':
        case 'expired':
        case 'payment_canceled':
        case 'canceled':
        case 'interrupted':
            return 'bg-[#f7e7e3] text-[#8c4738]';
        default:
            return 'bg-[#f1efe8] text-[#48505a]';
    }
}
