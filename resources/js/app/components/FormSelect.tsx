import { BookingIcon } from './booking/BookingIcon';

export function FormSelect({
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
