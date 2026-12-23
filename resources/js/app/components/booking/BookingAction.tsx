import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useDashboardData } from '../../hooks/useDashboardData';
import { usePageTitle } from '../../hooks/usePageTitle';
import { bookingStatusLabel, bookingStatusTone } from '../../lib/bookingStatus';
import { bookingTime } from '../../lib/bookingTime';
import { formatCurrency, getBookingPlaceLabel } from '../../lib/discovery';
import type { BookingDetailRecord } from '../../lib/types';
import { DashboardListLayout, ListLoadError } from '../discovery/DashboardListLayout';
import { BookingIcon } from './BookingIcon';

export const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';
export const actionButton =
    'flex min-h-12 w-full items-center justify-center rounded-full px-4 font-bold disabled:bg-slate-200 disabled:text-slate-600';

type ActionProps = {
    title: string;
    children: (booking: BookingDetailRecord, retry: () => void) => ReactNode;
};

export function BookingActionPage(props: ActionProps) {
    const { publicId } = useParams();
    usePageTitle(props.title);
    return <BookingActionBody key={publicId} id={publicId!} {...props} />;
}

function BookingActionBody({ id, title, children }: ActionProps & { id: string }) {
    const { data, failed, retry } = useDashboardData<BookingDetailRecord>('/bookings/' + id);
    const path = '/user/bookings/' + id;
    return (
        <DashboardListLayout title={title} role="user" back={{ to: path, label: '予約詳細' }}>
            {!data ? (
                failed ? (
                    <ListLoadError retry={retry} />
                ) : (
                    <p role="status" className="py-10 text-center">
                        予約情報を確認中…
                    </p>
                )
            ) : data.counterparty?.role === 'user' ? (
                <p role="alert" className={card}>
                    利用者として予約した内容のみ確認できます。
                </p>
            ) : (
                children(data, retry)
            )}
            <Link to={path} className={actionButton + ' border border-slate-300 bg-white'}>
                予約詳細へ戻る
            </Link>
        </DashboardListLayout>
    );
}

export function BookingSummary({ booking }: { booking: BookingDetailRecord }) {
    const { date, time } = bookingTime(booking);
    return (
        <section aria-label="対象の予約" className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold">
                    {booking.counterparty?.display_name || booking.therapist_profile?.public_name || 'タチキャスト'}
                </h2>
                <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + bookingStatusTone(booking)}>
                    {bookingStatusLabel(booking, 'user')}
                </span>
            </div>
            <div className="mt-2 space-y-1.5 text-[13px] leading-5 text-slate-600">
                <p className="flex items-start gap-2">
                    <BookingIcon name="calendar" className="mt-0.5 size-4" />
                    {date} {time}
                </p>
                {booking.service_address && (
                    <p className="flex items-start gap-2">
                        <BookingIcon name="pin" className="mt-0.5 size-4" />
                        {getBookingPlaceLabel(booking, 'user')}
                    </p>
                )}
                <p className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <span>
                        {booking.request_type === 'scheduled' ? '予定予約' : '今すぐ予約'} ・{' '}
                        {booking.therapist_menu?.name} {booking.duration_minutes}分
                    </span>
                    <span>
                        予約金額 <b className="text-slate-900">{formatCurrency(booking.total_amount)}</b>
                    </span>
                </p>
            </div>
        </section>
    );
}

export function BookingNote({
    label,
    value,
    onChange,
    limit,
    hint,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    limit: number;
    hint: string;
}) {
    return (
        <label className="block">
            <span className="flex items-center gap-2 text-[13px] font-semibold">
                {label}
                <span className="text-xs font-normal text-slate-500">任意</span>
                <span className="ml-auto text-xs font-normal tabular-nums text-slate-500">
                    {value.length} / {limit.toLocaleString('ja-JP')}
                </span>
            </span>
            <textarea
                value={value}
                rows={3}
                maxLength={limit}
                onChange={(e) => onChange(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 p-3 text-base leading-6 focus-visible:outline-2 focus-visible:outline-slate-600"
            />
            <span className="mt-1.5 block text-xs leading-5 text-slate-600">{hint}</span>
        </label>
    );
}
