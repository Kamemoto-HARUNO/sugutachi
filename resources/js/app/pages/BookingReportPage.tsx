import { Link, useParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout, ListLoadError } from '../components/discovery/DashboardListLayout';
import { RelationshipBlockButton } from '../components/messages/RelationshipBlockButton';
import { ReportForm } from '../components/reports/ReportForm';
import { accent, ReportParty } from '../components/reports/ReportUi';
import { useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { bookingTime } from '../lib/bookingTime';
import type { MessageRole, RelationshipPreview } from '../lib/directMessages';
import type { BookingDetailRecord } from '../lib/types';

const card = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5';

function BookingReport({ role, id }: { role: MessageRole; id: string }) {
    const booking = useDashboardData<BookingDetailRecord>('/bookings/' + id);
    const block = useDashboardData<RelationshipPreview & { legacy_blocked_by_me: boolean }>(
        '/' + role + '/relationships/for-booking/' + id,
    );
    if (!booking.data)
        return booking.failed ? (
            <ListLoadError retry={booking.retry} />
        ) : (
            <p role="status" className="py-8 text-center">
                予約を読み込み中…
            </p>
        );
    const other = booking.data.counterparty;
    if (other && other.role === role)
        return (
            <p role="alert" className={card}>
                このモードでは対象の予約を確認できません。
            </p>
        );
    const { date, time } = bookingTime(booking.data);
    const blocked =
        block.data?.legacy_blocked_by_me || (block.data?.blocked_by_me ?? booking.data.message_thread.blocked_by_me);
    return (
        <>
            <section aria-label="対象の予約" className={card}>
                <ReportParty person={other} blocked={blocked}>
                    {date} {time}
                    <div>
                        {booking.data.therapist_menu?.name} {booking.data.duration_minutes}分
                    </div>
                </ReportParty>
            </section>
            <section className={card}>
                <ReportForm role={role} target={{ kind: 'booking', bookingId: id }} />
            </section>
            <section className={card}>
                <h2 className="flex items-center gap-2 text-base font-bold">
                    <BookingIcon name="cancel" className={'size-5 ' + accent(role)} />
                    ブロック設定
                </h2>
                <p className="my-2 text-[13px] leading-5 text-slate-600">
                    {blocked
                        ? 'ブロック中は、この相手とDM・予約チャットの送信や新規予約ができません。'
                        : role === 'therapist'
                          ? 'ブロックすると、開始前の予約がキャンセルされる場合があります。確定前に対象の予約を確認できます。'
                          : 'ブロックすると、DM・予約チャットの送信と新規予約を停止します。予約のキャンセルは予約詳細からお手続きください。'}
                </p>
                {block.failed ? (
                    <ListLoadError retry={block.retry} />
                ) : !block.data ? (
                    <p role="status">設定を読み込み中…</p>
                ) : blocked ? (
                    <Link
                        to={'/' + role + '/blocks'}
                        className={'flex min-h-11 items-center gap-1 font-semibold ' + accent(role)}
                    >
                        ブロック管理を開く
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                ) : (
                    <RelationshipBlockButton
                        role={role}
                        relationshipId={block.data.public_id}
                        onChanged={block.retry}
                        className="mt-1 min-h-11 w-full rounded-full border border-rose-200 font-semibold text-rose-800 hover:bg-rose-50 disabled:opacity-50"
                    >
                        ブロック前に影響を確認
                    </RelationshipBlockButton>
                )}
            </section>
        </>
    );
}

export function BookingReportPage({ role }: { role: MessageRole }) {
    const { publicId = '' } = useParams();
    usePageTitle('通報・ブロック');
    return (
        <DashboardListLayout
            role={role}
            title="通報・ブロック"
            back={{ to: '/' + role + '/bookings/' + publicId, label: '予約詳細' }}
            action={
                <Link
                    to={'/' + role + '/reports'}
                    className={'flex min-h-11 items-center justify-self-end ' + accent(role)}
                >
                    通報履歴
                </Link>
            }
        >
            <BookingReport key={role + publicId} role={role} id={publicId} />
        </DashboardListLayout>
    );
}
