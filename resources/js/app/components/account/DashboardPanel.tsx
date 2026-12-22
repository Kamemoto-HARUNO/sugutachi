import type { ReactNode } from 'react';
import { BookingIcon } from '../booking/BookingIcon';

export function DashboardPanel<T>({
    label,
    result,
    children,
}: {
    label: string;
    result: { data?: T; failed: boolean; retry: () => void };
    children: (data: T) => ReactNode;
}) {
    if (result.failed)
        return (
            <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-x-2 rounded-2xl border border-slate-200 bg-white px-4 py-2 text-[13px]"
            >
                <p>{label}を取得できませんでした。</p>
                <button
                    type="button"
                    onClick={result.retry}
                    className="flex min-h-11 items-center gap-1 font-bold text-[#815721] hover:underline"
                >
                    <BookingIcon name="refresh" className="size-4" />
                    再読み込み
                </button>
            </div>
        );
    if (result.data === undefined)
        return (
            <p role="status" className="rounded-2xl bg-white p-4 text-[13px] text-slate-600">
                {label}を読み込み中…
            </p>
        );
    return children(result.data);
}
