export const refundReasons: Record<string, string> = {
    service_not_delivered: 'サービスが提供されなかった',
    service_issue: '対応内容に問題があった',
    billing_issue: '請求内容を確認したい',
    therapist_cancel: 'タチキャスト都合のキャンセル',
    other: 'その他',
};

export function refundReason(code: string | null) {
    if (code === 'booking_cancellation_auto') return 'キャンセルによる自動返金';
    if (code === 'therapist_relationship_block') return '予約キャンセルに伴う返金';
    return code && Object.hasOwn(refundReasons, code) ? refundReasons[code] : 'その他の返金';
}

export function refundState(status: string) {
    switch (status) {
        case 'requested':
            return { label: '申請中', tone: 'bg-amber-50 text-amber-900' };
        case 'approved':
            return { label: '承認済み', tone: 'bg-blue-50 text-blue-800' };
        case 'processed':
            return { label: '返金完了', tone: 'bg-emerald-50 text-emerald-800' };
        case 'rejected':
            return { label: '却下', tone: 'bg-rose-50 text-rose-800' };
        default:
            return { label: '確認中', tone: 'bg-slate-100 text-slate-700' };
    }
}
