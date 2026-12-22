import { useState, type ReactNode } from 'react';
import { BookingIcon } from '../booking/BookingIcon';
import { BlockedBadge } from '../messages/BlockedBadge';
import type { MessageRole } from '../../lib/directMessages';

export const categories: Record<string, string> = {
    safety_concern: '安全上の不安',
    boundary_violation: '対応範囲・境界の違反',
    prohibited_request: '禁止行為の要求',
    prohibited_contact_exchange: '連絡先交換の誘導',
    violence: '暴力・威圧・脅し',
    other: 'その他',
};
export const severities = { low: '低い', medium: '通常', high: '高い', critical: '緊急' };
export function categoryName(code: string) {
    if (code === 'booking_interrupted') return '対応の中断';
    return Object.hasOwn(categories, code) ? categories[code] : 'その他';
}
export const accent = (role: MessageRole) => (role === 'user' ? 'text-[#815721]' : 'text-[#21664e]');
export const fill = (role: MessageRole) => (role === 'user' ? 'bg-[#815721]' : 'bg-[#21664e]');

export function ReportParty({
    person,
    blocked,
    children,
}: {
    person?: { display_name: string | null; avatar_url?: string | null } | null;
    blocked?: boolean;
    children?: ReactNode;
}) {
    const [failed, setFailed] = useState(false);
    return (
        <div className="flex min-w-0 items-center gap-3">
            <span
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-100 font-bold text-slate-600"
            >
                {person?.avatar_url && !failed ? (
                    <img
                        src={person.avatar_url}
                        alt=""
                        className="size-full object-cover"
                        onError={() => setFailed(true)}
                    />
                ) : person?.display_name ? (
                    Array.from(person.display_name)[0]
                ) : (
                    <BookingIcon name="flag" />
                )}
            </span>
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-bold">{person?.display_name || '対象の記録なし'}</span>
                    {blocked && <BlockedBadge />}
                </div>
                {children && <div className="mt-1 text-xs leading-5 text-slate-600">{children}</div>}
            </div>
        </div>
    );
}
export function ReportSelect({
    label,
    value,
    onChange,
    options,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: Record<string, string>;
}) {
    return (
        <label className="block min-w-0 text-[13px] font-semibold">
            {label}
            <span className="relative mt-1.5 block">
                <select
                    className="min-h-12 w-full appearance-none truncate rounded-xl border border-slate-300 bg-white py-2 pr-10 pl-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-slate-600"
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                >
                    {Object.entries(options).map(([code, text]) => (
                        <option key={code} value={code}>
                            {text}
                        </option>
                    ))}
                </select>
                <BookingIcon
                    name="arrow"
                    className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 rotate-90 text-slate-500"
                />
            </span>
        </label>
    );
}
