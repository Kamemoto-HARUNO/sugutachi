import type { ApiEnvelope, SupportTicketRecord } from './types';
import { apiRequest, unwrapData } from './api';

export const supportTicketRefreshEvent = 'support-ticket-summary:refresh';

export const supportCategories = [
    { value: 'service', label: 'サービス全般' },
    { value: 'account', label: 'アカウント' },
    { value: 'booking', label: '予約' },
    { value: 'payment', label: '決済' },
    { value: 'safety', label: '安全' },
    { value: 'other', label: 'その他' },
] as const;

export const inquiryOptions: Record<string, string> = {
    ...Object.fromEntries(supportCategories.map(({ value, label }) => [value, label])),
    payment: '支払い',
    safety: '安全・通報',
};

export function inquiryCategory(value: string | null) {
    return supportCategories.find(category => category.value === value)?.value;
}

export function formatSupportCategory(value: string | null | undefined): string {
    return supportCategories.find((category) => category.value === value)?.label ?? 'その他';
}

export function notifySupportTicketsChanged() {
    window.dispatchEvent(new CustomEvent(supportTicketRefreshEvent));
    window.dispatchEvent(new Event('booking-message-summary:refresh'));
}

export async function fetchSupportTickets(token: string, role: SupportTicketRecord['requester_role'], signal: AbortSignal): Promise<SupportTicketRecord[]> {
    const payload = await apiRequest<ApiEnvelope<SupportTicketRecord[]>>(`/support/tickets?requester_role=${role}`, { token, signal });

    return unwrapData(payload);
}
