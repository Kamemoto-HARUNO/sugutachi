import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { DashboardPanel } from '../components/account/DashboardPanel';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { bookingNextStep, requestDeadline } from '../components/booking/BookingListItem';
import { BrandMark } from '../components/brand/BrandMark';
import { BookingMessagesLink } from '../components/messages/BookingMessagesLink';
import { NotificationBellLink } from '../components/notifications/NotificationBellLink';
import { SupportCenterButton } from '../components/support/SupportCenterButton';
import { useAuth } from '../hooks/useAuth';
import { useCampaignOffers, useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { dashboardBookings } from '../lib/bookingAgenda';
import { bookingStatusLabel, bookingStatusTone } from '../lib/bookingStatus';
import { bookingTime } from '../lib/bookingTime';
import { groupOffers, offerExpiry } from '../lib/campaignOffers';
import type { BookingListRecord, CampaignOfferRecord, FavoriteTherapistRecord } from '../lib/types';

const container = 'mx-auto w-full max-w-2xl px-3 sm:px-4';
const iconButton = '!text-[#815721] hover:!bg-amber-50';
const shortcuts = [
    ['bookings?group=history', '予約履歴', 'history'],
    ['service-addresses', '待ち合わせ場所', 'pin'],
    ['profile', 'プロフィール', 'person'],
    ['identity-verification', '本人確認', 'shield'],
    ['blocks', 'ブロック管理', 'cancel'],
    ['reports', '通報履歴', 'flag'],
] as const;

function BookingSummary({ booking, attention = false }: { booking: BookingListRecord; attention?: boolean }) {
    const { date, time } = bookingTime(booking);
    const name = booking.therapist_profile?.public_name || booking.counterparty?.display_name || 'タチキャスト';
    const step = bookingNextStep(booking, false);
    const deadline = booking.status === 'requested' && requestDeadline(booking.request_expires_at);
    const detail = '/user/bookings/' + booking.public_id;
    return (
        <article
            className={
                'overflow-hidden rounded-2xl border bg-white ' + (attention ? 'border-[#dcac61]' : 'border-slate-200')
            }
        >
            <Link to={detail} className="flex items-center gap-2 px-4 py-3 hover:bg-amber-50/50">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <strong className="text-base">{name}</strong>
                        <span className={'rounded-full px-2 py-1 text-xs font-semibold ' + bookingStatusTone(booking)}>
                            {bookingStatusLabel(booking, 'user')}
                        </span>
                    </div>
                    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 text-[15px] font-semibold tabular-nums">
                        {date && <span>{date}</span>}
                        <span>{time}</span>
                    </p>
                    {step && (
                        <p className="mt-2 flex flex-wrap items-center gap-x-2 text-[13px] font-bold text-[#865511]">
                            {step}
                            {deadline && <span className="text-xs font-medium">返答期限 {deadline}</span>}
                        </p>
                    )}
                </div>
                <BookingIcon name="arrow" className="size-4 text-slate-500" />
            </Link>
            {booking.message_thread.can_view && booking.unread_message_count > 0 && (
                <Link
                    to={detail + '/messages'}
                    className="flex min-h-11 items-center gap-2 border-t border-slate-100 px-4 text-[13px] font-semibold hover:underline"
                >
                    <BookingIcon name="message" className="size-4" />
                    未読メッセージ {booking.unread_message_count}件
                </Link>
            )}
        </article>
    );
}

function BookingPreview({ bookings }: { bookings: BookingListRecord[] }) {
    const { action, next, activeCount, requestCount } = dashboardBookings(bookings);
    return (
        <>
            {action.length > 0 && (
                <section className="space-y-2" aria-label="確認が必要な予約">
                    <h2 className="flex items-center gap-1.5 px-1 text-sm font-bold text-[#865511]">
                        <BookingIcon name="clock" className="size-4" />
                        確認が必要な予約 {action.length}件
                    </h2>
                    {action.map((booking) => (
                        <BookingSummary key={booking.public_id} booking={booking} attention />
                    ))}
                </section>
            )}
            {next && <BookingSummary booking={next} />}
            {(activeCount > 0 || requestCount > 0) && (
                <div className="flex flex-wrap justify-end gap-x-4 text-[13px] font-semibold text-[#815721]">
                    {activeCount > 0 && (
                        <Link
                            to="/user/bookings?group=active"
                            className="flex min-h-11 items-center gap-1 hover:underline"
                        >
                            ほかの予約 {activeCount}件<BookingIcon name="arrow" className="size-4" />
                        </Link>
                    )}
                    {requestCount > 0 && (
                        <Link
                            to="/user/bookings?group=requested"
                            className="flex min-h-11 items-center gap-1 hover:underline"
                        >
                            ほかの依頼 {requestCount}件<BookingIcon name="arrow" className="size-4" />
                        </Link>
                    )}
                </div>
            )}
            {!next && !action.length && (
                <div className="flex items-center justify-between gap-2 overflow-hidden rounded-2xl border border-[#ecdfc9] bg-[#fffaf1] pl-4">
                    <div className="py-4">
                        <p className="text-[15px] font-bold text-balance">現在の予約はありません</p>
                        <p className="mt-1 text-[13px] leading-5 text-pretty text-slate-600">
                            予約・依頼の状況をここで確認できます。
                        </p>
                    </div>
                    <img
                        src="/images/register/tachi-card.webp"
                        className="size-24 shrink-0 mix-blend-multiply min-[360px]:size-28"
                        alt=""
                    />
                </div>
            )}
        </>
    );
}

function FavoritePreview({ therapist }: { therapist: FavoriteTherapistRecord['therapist'] }) {
    const [failed, setFailed] = useState(false);
    return (
        <li className="min-w-0">
            <Link to={'/therapists/' + therapist.public_id} className="block text-center hover:underline">
                <div className="relative mx-auto flex aspect-square max-w-24 items-center justify-center rounded-full bg-[#f5ead6] text-xl font-bold text-[#815721]">
                    {therapist.photo?.url && !failed ? (
                        <img
                            alt=""
                            src={therapist.photo.url}
                            onError={() => setFailed(true)}
                            className="size-full rounded-full object-cover"
                        />
                    ) : (
                        <span aria-hidden="true">{Array.from(therapist.public_name)[0]}</span>
                    )}
                    {therapist.is_online && (
                        <span className="absolute right-[5%] bottom-[5%] size-3.5 rounded-full bg-emerald-600 ring-2 ring-white" />
                    )}
                </div>
                <p className="mt-2 truncate text-[13px] font-bold">{therapist.public_name}</p>
                <p
                    className={
                        'text-[11px] ' + (therapist.is_online ? 'font-semibold text-emerald-800' : 'text-slate-500')
                    }
                >
                    {therapist.is_online ? 'オンライン' : 'オフライン'}
                </p>
            </Link>
        </li>
    );
}

function FavoritesPreview({ favorites }: { favorites: FavoriteTherapistRecord[] }) {
    const preview = [...favorites]
        .sort((a, b) => Number(b.therapist.is_online) - Number(a.therapist.is_online))
        .slice(0, 4);
    return preview.length ? (
        <ul className="grid grid-cols-4 gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-4">
            {preview.map(({ therapist }) => (
                <FavoritePreview key={therapist.public_id + ':' + (therapist.photo?.url ?? '')} therapist={therapist} />
            ))}
        </ul>
    ) : (
        <Link
            to="/therapists"
            className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 text-[13px] leading-5 text-slate-600"
        >
            <BookingIcon name="bookmark" className="size-6 text-[#96661f]" />
            <span>タチキャストの詳細画面でしおりを押すと、ここに表示されます。</span>
            <BookingIcon name="arrow" className="size-4" />
        </Link>
    );
}

function OfferPreview({ offers }: { offers: CampaignOfferRecord[] }) {
    const { available, reserved } = groupOffers(offers);
    const first = available[0] ?? reserved[0];
    return (
        <Link
            to="/user/offers"
            className="flex items-center gap-3 rounded-2xl border border-[#ead7b5] bg-[#fff8e9] px-4 py-3.5 text-[#674415] hover:border-[#b78435]"
        >
            <BookingIcon name="ticket" className="size-6" />
            <div className="min-w-0 flex-1 border-l border-dashed border-[#d2b581] pl-3">
                <h2 className="flex flex-wrap items-center gap-x-2 text-[13px] font-semibold">
                    保有オファー
                    {available.length > 0 && <span>利用可能 {available.length}件</span>}
                    {reserved.length > 0 && <span>予約に適用中 {reserved.length}件</span>}
                </h2>
                {first ? (
                    <>
                        <p className="mt-1 text-[15px] font-bold text-balance text-[#17202b]">
                            {first.offer_text || first.benefit_summary}
                        </p>
                        {first.status === 'available' && (
                            <p className="mt-1 text-xs tabular-nums">{offerExpiry(first)}</p>
                        )}
                    </>
                ) : (
                    <p className="mt-0.5 text-xs">履歴・キャンペーンを見る</p>
                )}
            </div>
            <BookingIcon name="arrow" className="size-4" />
        </Link>
    );
}

function UserHome() {
    const { logout } = useAuth();
    const bookings = useDashboardData<BookingListRecord[]>(
        '/bookings?role=user&sort=scheduled_start_at&direction=asc',
        30000,
    );
    const favorites = useDashboardData<FavoriteTherapistRecord[]>('/me/favorite-therapists');
    const offers = useCampaignOffers();
    usePageTitle('利用者マイページ');
    return (
        <div className="min-h-screen bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-20 border-b border-slate-200 bg-white">
                <div className={container + ' flex min-h-15 items-center justify-between gap-2'}>
                    <BrandMark compact />
                    <div className="flex items-center gap-1 sm:gap-2">
                        <NotificationBellLink compact className={iconButton} />
                        <SupportCenterButton compact className={iconButton} />
                        <BookingMessagesLink compact className={iconButton} />
                    </div>
                </div>
            </header>
            <main className={container + ' space-y-4 pt-2 pb-12'}>
                <section className="space-y-2">
                    <div className="flex items-center justify-between px-1">
                        <h1 className="text-lg font-bold">マイページ</h1>
                        <Link
                            to="/user/bookings"
                            className="flex min-h-11 items-center gap-1 text-[13px] font-semibold text-[#815721] hover:underline"
                        >
                            <BookingIcon name="calendar" className="size-4" />
                            予約一覧
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    </div>
                    <DashboardPanel label="予約状況" result={bookings}>
                        {(data) => <BookingPreview bookings={data} />}
                    </DashboardPanel>
                    <Link
                        to="/therapists"
                        className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#815721] px-3 text-[15px] font-bold text-white hover:bg-[#684313]"
                    >
                        <BookingIcon name="search" />
                        タチキャストを探す
                    </Link>
                </section>
                <DashboardPanel label="保有オファー" result={offers}>
                    {(data) => <OfferPreview offers={data} />}
                </DashboardPanel>
                {offers.failed && (
                    <Link
                        to="/user/offers"
                        className="flex min-h-11 items-center justify-end gap-1 font-semibold text-[#815721]"
                    >
                        保有オファーを見る
                        <BookingIcon name="arrow" className="size-4" />
                    </Link>
                )}
                <section>
                    <div className="flex items-center justify-between px-1">
                        <h2 className="flex items-center gap-1.5 text-base font-bold">
                            <BookingIcon name="bookmark" className="size-4 text-[#815721]" />
                            お気に入り
                        </h2>
                        <Link
                            to="/user/favorites"
                            className="flex min-h-11 items-center gap-1 text-[13px] font-semibold text-[#815721] hover:underline"
                        >
                            すべて見る
                            <BookingIcon name="arrow" className="size-4" />
                        </Link>
                    </div>
                    <DashboardPanel label="お気に入り" result={favorites}>
                        {(data) => <FavoritesPreview favorites={data} />}
                    </DashboardPanel>
                </section>
                <nav aria-label="利用者メニュー" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {shortcuts.map(([path, label, icon]) => (
                        <Link
                            key={path}
                            to={'/user/' + path}
                            className="flex min-h-14 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-semibold hover:border-[#b78435] max-[360px]:gap-1 max-[360px]:px-2 max-[360px]:text-xs"
                        >
                            <BookingIcon name={icon} className="size-5 text-[#815721]" />
                            {label}
                        </Link>
                    ))}
                </nav>
                <BannerPlacementSection placement="dashboard" />
                <div className="flex items-center justify-center gap-6 text-[13px] font-semibold text-slate-600">
                    <Link to="/profile" className="flex min-h-11 items-center hover:underline">
                        アカウント設定
                    </Link>
                    <button type="button" onClick={() => void logout()} className="min-h-11 hover:underline">
                        ログアウト
                    </button>
                </div>
            </main>
        </div>
    );
}

export function UserDashboardPage() {
    const [params] = useSearchParams();
    if (params.get('support') === 'open') return <Navigate to="/user/messages?tab=support" replace />;
    return <UserHome />;
}
