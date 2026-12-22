import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BookingIcon } from '../components/booking/BookingIcon';
import { BrandMark } from '../components/brand/BrandMark';
import { BookingMessagesLink } from '../components/messages/BookingMessagesLink';
import { NotificationBellLink } from '../components/notifications/NotificationBellLink';
import { SupportCenterButton } from '../components/support/SupportCenterButton';
import { TherapistSettingsOverviewPanel } from '../components/therapist/TherapistSettingsOverviewPanel';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { apiRequest } from '../lib/api';
import type { ApiEnvelope, PublicCampaignRecord, ServiceMeta } from '../lib/types';

const shortcuts = [
    ['bookings', '予約管理', 'calendar'],
    ['balance', '売上と出金', 'money'],
    ['reviews', 'レビュー', 'message'],
    ['menus', 'メニュー', 'menu'],
    ['pricing', '料金ルール', 'filter'],
    ['identity-verification', '本人確認', 'shield'],
    ['favorites', 'お気に入り登録者', 'bookmark'],
    ['settings', '各種設定', 'settings'],
] as const;

function DashboardCampaigns() {
    const [campaigns, setCampaigns] = useState<PublicCampaignRecord[]>([]);
    useEffect(() => {
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<ServiceMeta>>('/service-meta', { signal })
            .then(({ data }) => {
                if (!signal.aborted)
                    setCampaigns(
                        data.campaigns.filter(
                            (c) => c.target_role === 'therapist' && c.placements.includes('therapist_dashboard'),
                        ),
                    );
            })
            .catch(() => {});
        return () => controller.abort();
    }, []);
    return campaigns.map((campaign) => (
        <article key={campaign.id} className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-amber-950">
            <p className="text-xs font-semibold text-amber-800">期間限定キャンペーン適用中</p>
            <h2 className="mt-1 text-base font-bold">{campaign.offer_text}</h2>
            <p className="mt-1 text-[13px] leading-5">
                {campaign.trigger_label}として {campaign.benefit_summary} が適用されます。
            </p>
        </article>
    ));
}

const container = 'mx-auto w-full max-w-2xl px-3 sm:px-4';
const iconButton = '!text-[#21664e] hover:!bg-emerald-50';

export function TherapistDashboardPage() {
    const { logout } = useAuth();
    const [params] = useSearchParams();
    usePageTitle('タチキャストマイページ');
    if (params.get('support') === 'open') return <Navigate to="/therapist/messages?tab=support" replace />;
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
            <main className={container + ' space-y-3.5 pt-2 pb-12'}>
                <TherapistSettingsOverviewPanel />
                <DashboardCampaigns />
                <nav aria-label="タチキャストメニュー" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {shortcuts.map(([path, label, icon]) => (
                        <Link
                            key={path}
                            to={'/therapist/' + path}
                            className="flex min-h-14 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-[13px] font-semibold hover:border-[#80b39f] max-[360px]:gap-1 max-[360px]:px-2 max-[360px]:text-xs sm:min-h-20 sm:flex-col sm:justify-center sm:text-sm"
                        >
                            <BookingIcon name={icon} className="size-5 text-[#21664e]" />
                            {label}
                        </Link>
                    ))}
                </nav>
                <nav
                    aria-label="安全に関する設定"
                    className="grid grid-cols-2 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white text-[13px] font-semibold"
                >
                    <Link
                        to="/therapist/blocks"
                        className="flex min-h-12 items-center justify-center gap-2 hover:underline"
                    >
                        <BookingIcon name="cancel" className="size-4 text-[#21664e]" />
                        ブロック管理
                    </Link>
                    <Link
                        to="/therapist/reports"
                        className="flex min-h-12 items-center justify-center gap-2 hover:underline"
                    >
                        <BookingIcon name="flag" className="size-4 text-[#21664e]" />
                        通報履歴
                    </Link>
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
