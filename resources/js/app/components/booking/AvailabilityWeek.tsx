import type { SelectHTMLAttributes } from 'react';
import {
    addDaysToJstDateValue as shift,
    buildCurrentJstDateValue,
    formatJstDateValue,
    weekdayIndexFromJstDateValue,
} from '../../lib/datetime';
import { BookingIcon } from './BookingIcon';

export const primaryButton =
    'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#21664e] px-4 text-sm font-bold text-white transition hover:bg-[#184d3c] disabled:bg-slate-200 disabled:text-slate-500';
export const secondaryButton =
    'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
const fieldStyle =
    'block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-slate-300 bg-white px-2.5 text-base font-medium text-slate-900 focus:border-emerald-700';
export const fieldClass = 'mt-1.5 ' + fieldStyle;

export function AvailabilitySelect(props: SelectHTMLAttributes<HTMLSelectElement>) {
    return (
        <span className="relative mt-1.5 block min-w-0">
            <select {...props} className={fieldStyle + ' appearance-none truncate pr-10'} />
            <BookingIcon
                name="arrow"
                className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 rotate-90 text-slate-600"
            />
        </span>
    );
}

export const panelClass = 'rounded-2xl border border-slate-200 bg-white';
export const dayLabel = (date: string) =>
    formatJstDateValue(date, { month: 'numeric', day: 'numeric', weekday: 'short' });

type Mark = { text: string; active: boolean };
export function AvailabilityWeek({
    start,
    selected,
    onChange,
    mark,
    noPast = false,
}: {
    start: string;
    selected: string;
    onChange: (date: string, start: string) => void;
    mark: (date: string) => Mark;
    noPast?: boolean;
}) {
    const today = buildCurrentJstDateValue();
    const end = shift(start, 6);
    const fmt = (d: string) => formatJstDateValue(d, { month: 'numeric', day: 'numeric' });
    const jump = (d: string) => {
        const next = noPast && d < today ? today : d;
        onChange(next, next);
    };
    return (
        <div className="px-3 pb-3 sm:px-5">
            <div className="mb-1 flex items-center justify-between">
                <button
                    type="button"
                    aria-label="前の週"
                    disabled={noPast && start <= today}
                    onClick={() => jump(shift(start, -7))}
                    className="grid size-11 place-items-center rounded-full hover:bg-slate-100 disabled:text-slate-300"
                >
                    <BookingIcon name="arrow" className="size-4 rotate-180" />
                </button>
                <div className="flex items-center gap-2">
                    <label className="relative flex min-h-11 items-center gap-1.5 rounded-lg text-sm font-bold focus-within:ring-2">
                        <BookingIcon name="calendar" className="size-4 text-[#21664e]" />
                        {fmt(start)} 〜 {fmt(end)}
                        <input
                            aria-label="日付を指定"
                            type="date"
                            min={noPast ? today : undefined}
                            value={selected}
                            onClick={(e) => {
                                try {
                                    e.currentTarget.showPicker?.();
                                } catch {
                                    /* Use the native picker. */
                                }
                            }}
                            onChange={(e) => {
                                if (e.target.value) jump(e.target.value);
                            }}
                            className="absolute inset-0 size-full cursor-pointer opacity-0"
                        />
                    </label>
                    <button
                        type="button"
                        onClick={() => jump(today)}
                        className="min-h-11 px-1 text-xs font-bold text-[#21664e]"
                    >
                        今日
                    </button>
                </div>
                <button
                    type="button"
                    aria-label="次の週"
                    onClick={() => jump(shift(start, 7))}
                    className="grid size-11 place-items-center rounded-full hover:bg-slate-100"
                >
                    <BookingIcon name="arrow" className="size-4" />
                </button>
            </div>
            <div role="group" aria-label="日付を選択" className="grid grid-cols-7 gap-0.5 sm:gap-2">
                {Array.from({ length: 7 }, (_, i) => {
                    const day = shift(start, i),
                        weekday = weekdayIndexFromJstDateValue(day),
                        chosen = day === selected;
                    const { text, active } = mark(day);
                    return (
                        <button
                            key={day}
                            type="button"
                            aria-pressed={chosen}
                            aria-current={today === day ? 'date' : undefined}
                            aria-label={dayLabel(day) + ' ' + text}
                            onClick={() => onChange(day, start)}
                            className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-xl ${chosen ? 'bg-[#21664e] text-white' : 'hover:bg-slate-100'}`}
                        >
                            <span
                                className={`text-xs font-medium ${chosen ? 'text-white' : weekday === 0 ? 'text-rose-600' : weekday === 6 ? 'text-blue-600' : 'text-slate-500'}`}
                            >
                                {day === today ? '今日' : formatJstDateValue(day, { weekday: 'short' })}
                            </span>
                            <span className="text-lg font-bold leading-5 tabular-nums">{Number(day.slice(8))}</span>
                            <span
                                className={`text-[11px] font-bold ${chosen ? 'text-white' : active ? 'text-emerald-800' : 'text-slate-400'}`}
                            >
                                {text}
                            </span>
                        </button>
                    );
                })}
            </div>
        </div>
    );
}
