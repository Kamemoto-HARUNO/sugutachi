import { useEffect, useRef, type ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useDashboardData } from '../../hooks/useDashboardData';
import { usePageTitle } from '../../hooks/usePageTitle';
import { bookingStatusLabel, bookingStatusTone } from '../../lib/bookingStatus';
import type { BookingTroubleActorRole as Role } from '../../lib/bookingTrouble';
import { bookingTime } from '../../lib/bookingTime';
import { formatCurrency, getBookingPlaceLabel } from '../../lib/discovery';
import type { BookingDetailRecord } from '../../lib/types';
import { DashboardListLayout, ListLoadError } from '../discovery/DashboardListLayout';
import { BookingIcon } from './BookingIcon';

export const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';
export const actionButton =
    'flex min-h-12 w-full items-center justify-center rounded-full px-4 font-bold disabled:bg-slate-200 disabled:text-slate-600';

type ActionProps = {
    role: Role;
    title: string;
    refreshMs?: number;
    children: (booking: BookingDetailRecord, retry: () => void) => ReactNode;
};

export function BookingActionPage(props: ActionProps) {
    const { publicId } = useParams();
    usePageTitle(props.title);
    return <BookingActionBody key={props.role + ':' + publicId} id={publicId!} {...props} />;
}

function BookingActionBody({ id, role, title, children, refreshMs }: ActionProps & { id: string }) {
    const { data, failed, retry } = useDashboardData<BookingDetailRecord>('/bookings/' + id, refreshMs);
    const path = '/' + role + '/bookings/' + id;
    return (
        <DashboardListLayout title={title} role={role} back={{ to: path, label: '予約詳細' }}>
            {!data ? (
                failed ? (
                    <ListLoadError retry={retry} />
                ) : (
                    <p role="status" className="py-10 text-center">
                        予約情報を確認中…
                    </p>
                )
            ) : data.counterparty?.role !== (role === 'user' ? 'therapist' : 'user') ? (
                <p role="alert" className={card}>
                    {role === 'user'
                        ? '利用者として予約した内容のみ確認できます。'
                        : 'タチキャストとして受けた予約のみ確認できます。'}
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

export function otherParty(booking: BookingDetailRecord, role: Role) {
    return (
        booking.counterparty?.display_name ||
        (role === 'user' ? booking.therapist_profile?.public_name || 'タチキャスト' : '利用者')
    );
}

export function BookingSummary({ booking, role }: { booking: BookingDetailRecord; role: Role }) {
    const { date, time } = bookingTime(booking);
    return (
        <section aria-label="対象の予約" className={card}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold [overflow-wrap:anywhere]">{otherParty(booking, role)}</h2>
                <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + bookingStatusTone(booking)}>
                    {bookingStatusLabel(booking, role)}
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
                        {getBookingPlaceLabel(booking, role)}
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
    required = false,
    placeholder,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    limit: number;
    hint: string;
    required?: boolean;
    placeholder?: string;
}) {
    return (
        <label className="block">
            <span className="flex items-center gap-2 text-[13px] font-semibold">
                {label}
                {required ? (
                    <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[11px] text-rose-800">必須</span>
                ) : (
                    <span className="text-xs font-normal text-slate-500">任意</span>
                )}
                <span className="ml-auto text-xs font-normal tabular-nums text-slate-500">
                    {value.length} / {limit.toLocaleString('ja-JP')}
                </span>
            </span>
            <textarea
                value={value}
                rows={3}
                required={required}
                placeholder={placeholder}
                maxLength={limit}
                onChange={(e) => onChange(e.target.value)}
                className="mt-1.5 block w-full rounded-xl border border-slate-300 p-3 text-base leading-6 focus-visible:outline-2 focus-visible:outline-slate-600"
            />
            <span className="mt-1.5 block text-xs leading-5 text-slate-600">{hint}</span>
        </label>
    );
}

export function BookingActionDialog({
    booking,
    role,
    title,
    confirmLabel,
    backLabel = '入力に戻る',
    busy,
    onBack,
    onConfirm,
    children,
}: {
    booking: BookingDetailRecord;
    role: Role;
    title: string;
    confirmLabel: string;
    backLabel?: string;
    busy: boolean;
    onBack: () => void;
    onConfirm: () => void;
    children: ReactNode;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const { date, time } = bookingTime(booking);
    useEffect(() => {
        const dialog = ref.current!;
        dialog.showModal();
        return () => dialog.close();
    }, []);
    return (
        <dialog
            ref={ref}
            aria-labelledby="booking-action-title"
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) onBack();
            }}
            className="m-auto [overflow-wrap:anywhere] max-h-[90dvh] w-[min(420px,calc(100vw-24px))] space-y-4 overflow-y-auto overscroll-contain rounded-2xl bg-white p-4 text-sm text-slate-900 shadow-xl backdrop:bg-slate-950/50 sm:p-6"
        >
            <h2 id="booking-action-title" className="text-lg font-bold">
                {title}
            </h2>
            <p className="leading-6">
                {otherParty(booking, role)}
                <br />
                {date} {time}
            </p>
            {children}
            <button
                type="button"
                disabled={busy}
                onClick={onBack}
                className={actionButton + ' border border-slate-300 focus-visible:outline-slate-500'}
            >
                {backLabel}
            </button>
            <button
                type="button"
                disabled={busy}
                onClick={onConfirm}
                className={actionButton + ' bg-rose-800 text-white'}
            >
                {busy ? '処理中…' : confirmLabel}
            </button>
        </dialog>
    );
}
