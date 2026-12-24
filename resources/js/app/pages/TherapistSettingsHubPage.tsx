import { useEffect, useState } from 'react';
import { useAuth } from '../hooks/useAuth';
import { apiRequest } from '../lib/api';
import type { ApiEnvelope, TherapistBookingSettingRecord } from '../lib/types';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { BookingIcon } from '../components/booking/BookingIcon';
import { DashboardListLayout } from '../components/discovery/DashboardListLayout';
import { usePageTitle } from '../hooks/usePageTitle';

const groups = [
    {
        title: '受付とスケジュール',
        items: [
            [
                'settings',
                '公開・受付設定',
                '/therapist/dashboard#settings-overview',
                '公開状態、オンライン受付、現在地',
            ],
            ['calendar', '空き枠管理', '/therapist/availability', '空き枠の追加・編集と公開設定'],
            ['pin', '拠点設定', '/therapist/bases', '出発地点、移動手段、受付締切'],
            ['go', '出張リクエスト', '/therapist/travel-requests', '利用者から届いた出張の希望エリア'],
        ],
    },
    {
        title: 'プロフィールとメニュー',
        items: [
            ['shield', '準備状況', '/therapist/onboarding', '本人確認の状況と公開に必要な項目'],
            ['person', '公開プロフィール', '/therapist/profile', '公開名、写真、自己紹介'],
            ['menu', 'メニュー設定', '/therapist/menus', 'サービス内容、時間、基本料金'],
            ['filter', '料金ルール', '/therapist/pricing', '追加料金や割引の条件'],
            ['message', 'レビュー', '/therapist/reviews', '利用者から届いた評価とコメント'],
        ],
    },
    {
        title: '売上と受け取り',
        items: [
            ['money', '売上と出金', '/therapist/balance', '売上の確認と出金申請'],
            ['bank', '受取口座設定', '/therapist/stripe-connect', '振込先の登録と出金準備の確認'],
        ],
    },
    {
        title: '通知とアカウント',
        items: [
            ['bell', '通知一覧', '/therapist/notifications', 'タチキャスト宛の通知とお知らせ'],
            ['settings', 'アカウント設定', '/profile', 'ログイン情報と共通プロフィール'],
        ],
    },
] as const;

function BaseStatus() {
    const { token } = useAuth();
    const [configured, setConfigured] = useState<boolean>();
    useEffect(() => {
        if (!token) return;
        const controller = new AbortController();
        const { signal } = controller;
        void apiRequest<ApiEnvelope<TherapistBookingSettingRecord>>('/me/therapist/scheduled-booking-settings', {
            token,
            signal,
        })
            .then(({ data }) => {
                if (!signal.aborted) setConfigured(data.has_scheduled_base_location);
            })
            .catch(() => {
                if (!signal.aborted) setConfigured(undefined);
            });
        return () => controller.abort();
    }, [token]);
    if (configured === undefined) return null;
    return (
        <span
            className={
                'rounded-md px-2 py-0.5 text-[11px] font-semibold ' +
                (configured ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900')
            }
        >
            {configured ? '設定済み' : '未設定'}
        </span>
    );
}

export function TherapistSettingsHubPage() {
    usePageTitle('各種設定');
    const [params] = useSearchParams();
    if (params.get('support') === 'open') return <Navigate to="/therapist/messages?tab=support" replace />;

    return (
        <DashboardListLayout role="therapist" title="各種設定">
            {groups.map(({ title, items }) => (
                <section key={title}>
                    <h2 className="mb-2 px-1 font-bold text-slate-700">{title}</h2>
                    <nav
                        aria-label={title}
                        className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white"
                    >
                        {items.map(([icon, label, to, detail]) => (
                            <Link
                                key={to}
                                to={to}
                                state={to === '/therapist/bases' ? { fromSettings: true } : undefined}
                                className="flex items-center gap-3 px-3 py-3.5 hover:bg-slate-50 focus-visible:outline-offset-[-3px] sm:px-4"
                            >
                                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#eaf5ef] text-[#21664e]">
                                    <BookingIcon name={icon} />
                                </span>
                                <span className="min-w-0 grow">
                                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[15px] font-bold">
                                        {label}
                                        {to === '/therapist/bases' && <BaseStatus />}
                                    </span>
                                    <span className="mt-0.5 block text-xs leading-5 text-slate-600 sm:text-[13px]">
                                        {detail}
                                    </span>
                                </span>
                                <BookingIcon name="arrow" className="size-4 text-slate-500" />
                            </Link>
                        ))}
                    </nav>
                </section>
            ))}
        </DashboardListLayout>
    );
}
