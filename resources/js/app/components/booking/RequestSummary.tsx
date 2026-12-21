import { useEffect, useState, type ReactNode } from 'react';

import { buildJstDateValue, formatJstDateTime, formatJstTime } from '../../lib/datetime';
import { formatCurrency } from '../../lib/discovery';
import type { BookingDetailRecord } from '../../lib/types';

import { panelClass } from './AvailabilityWeek';

export const requestPanel = panelClass + ' p-4 sm:p-5 space-y-3';
export const note = 'text-[13px] leading-5 text-slate-600';
export const warning = 'rounded-xl bg-[#fff5e3] px-3 py-2.5 text-[13px] leading-5 text-[#794612]';
export const danger =
    'min-h-11 rounded-xl border border-red-200 bg-white px-3 text-sm font-bold text-red-700 disabled:opacity-50';

export function useDeadline(value: string | null | undefined) {
    const [now, setNow] = useState(Date.now);
    const deadline = value ? Date.parse(value) : NaN;
    useEffect(() => {
        if (!Number.isFinite(deadline)) return;
        let timer: number;
        function update() {
            const time = Date.now();
            setNow(time);
            if (time < deadline) timer = window.setTimeout(update, Math.min(30000, deadline - time));
        }
        update();
        document.addEventListener('visibilitychange', updateOnFocus);
        function updateOnFocus() {
            window.clearTimeout(timer);
            update();
        }
        return () => {
            window.clearTimeout(timer);
            document.removeEventListener('visibilitychange', updateOnFocus);
        };
    }, [deadline]);
    return Number.isFinite(deadline) ? Math.ceil((deadline - now) / 1000) : null;
}

export function requestTime(start: string | null | undefined, end?: string | null) {
    const date = (value: string) =>
        formatJstDateTime(value, {
            month: 'numeric',
            day: 'numeric',
            weekday: 'short',
            hour: '2-digit',
            minute: '2-digit',
        });
    if (!start) return '時間未定';
    const to = end && (buildJstDateValue(start) === buildJstDateValue(end) ? formatJstTime(end) : date(end));
    return (date(start) ?? '時間未定') + (to ? '〜' + to : '');
}

export function RequestRow({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex items-baseline justify-between gap-3">
            <span className="shrink-0 text-[13px] text-slate-600">{label}</span>
            <span className="text-right font-semibold whitespace-pre-line">{children}</span>
        </div>
    );
}

export function ProposalComparison({ booking, cast = false }: { booking: BookingDetailRecord; cast?: boolean }) {
    const proposal = booking.pending_adjustment_proposal;
    if (!proposal) return null;
    return (
        <div className="space-y-2">
            {[booking, proposal].map((item, i) => (
                <div
                    key={i}
                    className={
                        'rounded-xl px-3 py-2.5 ' + (i ? 'bg-[#eaf5ef] text-[#174d39]' : 'bg-slate-50 text-slate-600')
                    }
                >
                    <p className="text-xs font-semibold">{i ? '変更案' : '元の希望'}</p>
                    <p className="my-1 text-[16px] font-bold tabular-nums">
                        {requestTime(item.scheduled_start_at ?? booking.requested_start_at, item.scheduled_end_at)}
                    </p>
                    <div className="flex flex-wrap gap-x-3 text-[13px]">
                        <span>{item.duration_minutes}分</span>
                        <span>
                            {cast ? '合計' : 'お支払い予定'} {formatCurrency(item.total_amount)}
                        </span>
                        {cast && <strong>受取予定 {formatCurrency(item.therapist_net_amount)}</strong>}
                    </div>
                </div>
            ))}
        </div>
    );
}
