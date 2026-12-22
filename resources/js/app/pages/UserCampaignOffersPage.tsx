import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { DashboardPanel } from '../components/account/DashboardPanel';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { useCampaignOffers, useDashboardData } from '../hooks/useDashboardData';
import { usePageTitle } from '../hooks/usePageTitle';
import { groupOffers, offerExpiry, offerTime } from '../lib/campaignOffers';
import { formatCurrency } from '../lib/discovery';
import type { CampaignOfferRecord, ServiceMeta } from '../lib/types';

const container = 'mx-auto w-full max-w-2xl px-3 sm:px-4';

function OfferCard({ offer }: { offer: CampaignOfferRecord }) {
    const reserved = offer.status === 'reserved';
    return (
        <article
            className={
                'overflow-hidden rounded-2xl border bg-white ' + (reserved ? 'border-slate-200' : 'border-[#e2c797]')
            }
        >
            <div className={'flex items-start gap-3 p-4 ' + (reserved ? 'bg-slate-50' : 'bg-[#fff8e9]')}>
                <span
                    className={
                        'flex size-10 shrink-0 items-center justify-center rounded-xl ' +
                        (reserved ? 'bg-sky-100 text-sky-800' : 'bg-[#f6e5c5] text-[#815721]')
                    }
                >
                    <BookingIcon name={reserved ? 'calendar' : 'ticket'} className="size-6" />
                </span>
                <div>
                    <p className={'text-xs font-bold ' + (reserved ? 'text-sky-800' : 'text-[#815721]')}>
                        {offer.trigger_label || '予約特典'}
                    </p>
                    <h3 className="mt-1 text-base leading-6 font-bold text-balance">
                        {offer.offer_text || offer.benefit_summary || '予約割引'}
                    </h3>
                </div>
            </div>
            {reserved ? (
                <Link
                    to={offer.booking_public_id ? '/user/bookings/' + offer.booking_public_id : '/user/bookings'}
                    className="flex min-h-12 items-center justify-between gap-2 border-t border-slate-200 px-4 font-bold text-sky-800 hover:underline"
                >
                    {offer.booking_public_id ? '対象の予約を見る' : '予約一覧を見る'}
                    <BookingIcon name="arrow" className="size-4" />
                </Link>
            ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[#e2c797] px-4 py-3 text-[13px]">
                    {offer.benefit_summary && <strong className="text-[#815721]">{offer.benefit_summary}</strong>}
                    <span className="inline-flex items-center gap-1.5 tabular-nums text-slate-700">
                        <BookingIcon name="clock" className="size-4" />
                        {offerExpiry(offer)}
                    </span>
                </div>
            )}
        </article>
    );
}

function OfferHistory({ history }: { history: CampaignOfferRecord[] }) {
    const consumed = history.filter((o) => o.status === 'consumed').length;
    return (
        <details className="group overflow-hidden rounded-2xl border border-slate-200 bg-white">
            <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2 px-4 font-bold [&::-webkit-details-marker]:hidden">
                <span>
                    利用済み {consumed}件<span className="mx-2 text-slate-300">/</span>期限切れ{' '}
                    {history.length - consumed}件
                </span>
                <BookingIcon name="arrow" className="size-4 rotate-90 group-open:rotate-270" />
            </summary>
            <ul className="px-4">
                {history.map((offer) => (
                    <li key={offer.id} className="space-y-1.5 border-t border-slate-100 py-4">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[13px] font-semibold text-slate-600">
                            <span>{offer.status_label}</span>
                            {offer.applied_amount > 0 && <span>適用額 {formatCurrency(offer.applied_amount)}</span>}
                        </div>
                        <p className="font-semibold">{offer.offer_text || offer.benefit_summary}</p>
                        {offer.consumed_at && (
                            <p className="text-[13px] text-slate-600">利用日時　{offerTime(offer.consumed_at)}</p>
                        )}
                        {offer.offer_expires_at && (
                            <p className="text-[13px] text-slate-600">有効期限　{offerTime(offer.offer_expires_at)}</p>
                        )}
                    </li>
                ))}
            </ul>
        </details>
    );
}

function PersonalOffers({ offers }: { offers: CampaignOfferRecord[] }) {
    const { available, reserved, history } = groupOffers(offers);
    return (
        <>
            {(available.length > 0 || !reserved.length) && (
                <section className="space-y-3">
                    <h2 className="px-1 text-base font-bold">利用可能　{available.length}件</h2>
                    {available.length > 0 ? (
                        <>
                            {available.map((offer) => (
                                <OfferCard key={offer.id} offer={offer} />
                            ))}
                            <p className="px-1 text-[13px] leading-5 text-slate-600">
                                対象の特典のうち、割引額が最も大きいものを自動で適用します。見積もりで割引額をご確認ください。
                            </p>
                            <Link
                                to="/therapists"
                                className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#815721] text-[15px] font-bold text-white hover:bg-[#684313]"
                            >
                                <BookingIcon name="search" />
                                タチキャストを探す
                            </Link>
                        </>
                    ) : (
                        <div className="rounded-2xl border border-slate-200 bg-white px-4 py-6 text-center">
                            <BookingIcon name="ticket" className="mx-auto mb-2 size-7 text-[#96661f]" />
                            <p className="font-semibold">今使えるオファーはありません</p>
                            <p className="mt-1 text-[13px] leading-5 text-slate-600">
                                新しい特典が付与されるとここに表示されます。
                            </p>
                            <Link
                                to="/therapists"
                                className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-full border border-[#dfcba6] bg-[#fff8e9] px-5 font-bold text-[#815721]"
                            >
                                <BookingIcon name="search" className="size-4" />
                                タチキャストを探す
                            </Link>
                        </div>
                    )}
                </section>
            )}
            {reserved.length > 0 && (
                <section className="space-y-3">
                    <h2 className="px-1 text-base font-bold">予約に適用中　{reserved.length}件</h2>
                    {reserved.map((offer) => (
                        <OfferCard key={offer.id} offer={offer} />
                    ))}
                </section>
            )}
            {!!history.length && <OfferHistory history={history} />}
        </>
    );
}

function Campaigns({ meta }: { meta: ServiceMeta }) {
    const campaigns = meta.campaigns.filter((c) => c.target_role === 'user');
    if (!campaigns.length) return null;
    return (
        <section className="space-y-2">
            <h2 className="px-1 text-base font-bold">開催中のキャンペーン</h2>
            <p className="px-1 text-[13px] text-slate-600">条件を満たす方が対象です。</p>
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4">
                {campaigns.map((c) => (
                    <article key={c.id} className="space-y-1.5 py-4">
                        <p className="flex flex-wrap justify-between gap-2 text-xs font-semibold text-[#815721]">
                            <span>{c.trigger_label}</span>
                            <span>{c.benefit_summary}</span>
                        </p>
                        <h3 className="text-[15px] font-bold">{c.offer_text}</h3>
                        <p className="flex flex-wrap gap-x-1 text-xs leading-5 text-slate-600">
                            {c.starts_at && <span>{offerTime(c.starts_at)} 〜 </span>}
                            <span>{c.ends_at ? offerTime(c.ends_at) : '終了日未定'}</span>
                        </p>
                        {c.offer_valid_days != null && c.offer_valid_days > 0 && (
                            <p className="text-xs text-slate-600">有効期限は付与から{c.offer_valid_days}日間です。</p>
                        )}
                    </article>
                ))}
            </div>
        </section>
    );
}

function Offers() {
    usePageTitle('保有オファー');
    const offers = useCampaignOffers();
    const meta = useDashboardData<ServiceMeta>('/service-meta');
    return (
        <div className="min-h-[calc(100dvh-var(--mode-bar-height,0px))] bg-[#f5f6f7] text-sm text-[#17202b] [color-scheme:light] [overflow-wrap:anywhere]">
            <header className="mode-sticky-header sticky z-20 border-b border-slate-200 bg-white">
                <div className={container + ' grid min-h-15 grid-cols-[1fr_auto_1fr] items-center'}>
                    <Link
                        to="/user/dashboard"
                        aria-label="マイページに戻る"
                        className="flex min-h-11 min-w-11 items-center gap-1 justify-self-start text-[13px] font-semibold hover:underline"
                    >
                        <BookingIcon name="back" />
                        <span className="hidden min-[360px]:inline">マイページ</span>
                    </Link>
                    <h1 className="text-base font-bold sm:text-lg">保有オファー</h1>
                </div>
            </header>
            <main className={container + ' space-y-5 pt-4 pb-28'}>
                <DashboardPanel label="保有オファー" result={offers}>
                    {(data) => <PersonalOffers offers={data} />}
                </DashboardPanel>
                <DashboardPanel label="キャンペーン" result={meta}>
                    {(data) => <Campaigns meta={data} />}
                </DashboardPanel>
                <BannerPlacementSection placement="dashboard" />
            </main>
        </div>
    );
}

export function UserCampaignOffersPage() {
    const [params] = useSearchParams();
    if (params.get('support') === 'open') return <Navigate to="/user/messages?tab=support" replace />;
    return <Offers />;
}
