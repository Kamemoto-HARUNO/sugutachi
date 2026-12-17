import { Link } from 'react-router-dom';
import { bookingStatusLabel, bookingStatusTone } from '../../lib/bookingStatus';
import { formatJstDateTime } from '../../lib/datetime';
import { formatCurrency, getServiceAddressLabel } from '../../lib/discovery';
import type { BookingListRecord } from '../../lib/types';
import { BookingIcon } from './BookingIcon';

function paymentLabel(booking: BookingListRecord) {
    if (booking.is_free_booking) return '決済不要';
    switch (booking.current_payment_intent?.status) {
        case 'requires_capture':
            return '与信確保済み';
        case 'succeeded':
            return '決済完了';
        case 'canceled':
            return '与信取消';
        default:
            return '未作成';
    }
}

export function requestDeadline(value: string | null) {
    return formatJstDateTime(value, { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function nextStep(booking: BookingListRecord, cast: boolean) {
    if (booking.pending_no_show_report?.reported_by_role === 'therapist') {
        return cast ? '未着申告の返答を待っています' : '未着申告を確認する';
    }
    switch (booking.status) {
        case 'requested':
            if (booking.pending_adjustment_proposal) return cast ? '提案内容を見る' : '時間変更の提案を確認する';
            return cast ? '依頼内容を確認する' : '依頼内容を見る';
        case 'moving':
            return cast ? '合流したら到着確認コードを入力' : '到着確認コードを見る';
        case 'arrived':
            return cast ? '対応開始の手続きへ' : null;
        case 'in_progress':
            return cast ? '対応終了の手続きへ' : null;
        case 'therapist_completed':
            return cast ? null : '対応終了を確認する';
        default:
            return null;
    }
}

export function BookingListItem({
    booking,
    role,
    time,
    search,
}: {
    booking: BookingListRecord;
    role: 'user' | 'therapist';
    time: string;
    search: string;
}) {
    const cast = role === 'therapist';
    const name =
        (!cast && booking.therapist_profile?.public_name) || booking.counterparty?.display_name || '相手を確認中';
    const detail = `/${role}/bookings/${booking.public_id}`;
    const request = booking.status === 'requested';
    const path = cast && request ? `/therapist/requests/${booking.public_id}${search}` : detail;
    const step = nextStep(booking, cast);
    const deadline = request && requestDeadline(booking.request_expires_at);
    const inactive = ['completed', 'canceled', 'rejected', 'expired', 'payment_canceled', 'interrupted'].includes(
        booking.status,
    );
    const amountLabel = inactive ? (cast ? '予約時の受取予定' : '予約時の金額') : cast ? '受取予定' : '支払い予定';
    const unread = booking.unread_message_count;
    return (
        <article className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <Link
                to={path}
                state={{ bookingListSearch: search }}
                className="block px-4 py-3.5 hover:bg-slate-50 focus-visible:outline-offset-[-3px] sm:px-5 sm:py-4"
            >
                <div className="flex items-center gap-2">
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="text-[19px] font-bold tracking-tight tabular-nums sm:text-xl">{time}</h3>
                        {booking.request_type === 'on_demand' && <span className="text-xs text-slate-600">今すぐ</span>}
                        <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${bookingStatusTone(booking)}`}>
                            {bookingStatusLabel(booking, role)}
                        </span>
                    </div>
                    <BookingIcon name="arrow" className="size-4 text-slate-400" />
                </div>
                <div className="mt-2 flex flex-wrap items-baseline gap-x-2 text-sm">
                    <span className="text-[15px] font-bold">{name}</span>
                    {booking.message_thread.blocked_by_me && (
                        <span className="rounded bg-slate-100 px-1.5 text-xs text-slate-600">ブロック済み</span>
                    )}
                    <span className="text-[13px] text-slate-600">
                        {booking.therapist_menu?.name ?? 'メニュー確認中'} · {booking.duration_minutes}分
                    </span>
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-slate-600">
                    <BookingIcon name="pin" className="size-4" />
                    {booking.service_address
                        ? getServiceAddressLabel(booking.service_address)
                        : '待ち合わせ場所は未設定'}
                </p>
                {step && (
                    <div
                        className={`mt-3 flex flex-wrap items-center justify-between gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold ${request ? 'bg-[#fff7e9] text-[#80501c]' : 'bg-[#eff7f3] text-[#19543f]'}`}
                    >
                        <span>{step}</span>
                        {deadline && <span className="text-xs tabular-nums">返答期限 {deadline}</span>}
                    </div>
                )}
            </Link>
            <div className="mx-4 flex flex-wrap items-start justify-between gap-x-2 border-t border-slate-100 text-[13px] sm:mx-5">
                <details className="group min-w-0 flex-1">
                    <summary className="flex min-h-12 cursor-pointer list-none flex-wrap items-center gap-x-1.5 text-slate-600 hover:text-slate-950 [&::-webkit-details-marker]:hidden">
                        <span className="text-xs">{amountLabel}</span>
                        <strong className="text-sm tabular-nums text-[#17202b]">
                            {formatCurrency(cast ? booking.therapist_net_amount : booking.total_amount)}
                        </strong>
                        <BookingIcon name="arrow" className="size-3.5 rotate-90 group-open:rotate-270" />
                    </summary>
                    <div className="space-y-1 pb-4 text-xs leading-5 text-slate-600">
                        <p>
                            {booking.request_type === 'scheduled' ? '予定予約' : '今すぐ'} · {paymentLabel(booking)}
                        </p>
                        <p>最終メッセージ　{formatJstDateTime(booking.latest_message_sent_at) ?? 'なし'}</p>
                    </div>
                </details>
                {booking.message_thread.can_view && (
                    <Link
                        to={detail + '/messages'}
                        aria-label={`${name}とのメッセージ、未読${unread}件`}
                        className="flex min-h-12 min-w-11 items-center justify-center gap-1.5 font-semibold text-slate-700 hover:underline"
                    >
                        <BookingIcon name="message" className="size-[18px]" />
                        <span className="hidden min-[360px]:inline">メッセージ</span>
                        {unread > 0 && (
                            <span className="min-w-5 rounded-full bg-[#bf3e43] px-1 text-center text-[11px] leading-5 text-white">
                                {unread}
                            </span>
                        )}
                    </Link>
                )}
            </div>
            {(booking.refund_count > 0 ||
                booking.open_report_count > 0 ||
                (!booking.message_thread.can_view && unread > 0)) && (
                <div className="flex flex-wrap gap-x-4 px-4 pb-3 text-xs font-medium text-[#8b5a16] sm:px-5">
                    {booking.refund_count > 0 && <span>返金 {booking.refund_count}件</span>}
                    {booking.open_report_count > 0 && <span>未解決の通報 {booking.open_report_count}件</span>}
                    {!booking.message_thread.can_view && unread > 0 && <span>未読 {unread}件</span>}
                </div>
            )}
        </article>
    );
}
