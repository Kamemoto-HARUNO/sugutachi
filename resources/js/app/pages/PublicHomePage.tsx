import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { DiscoveryFilterPanel } from '../components/discovery/DiscoveryFilterPanel';
import { DiscoveryInfoCards } from '../components/discovery/DiscoveryInfoCards';
import { DiscoveryFooter } from '../components/discovery/DiscoveryFooter';
import { DiscoveryHeroShell } from '../components/discovery/DiscoveryHeroShell';
import { DiscoverySearchPanel } from '../components/discovery/DiscoverySearchPanel';
import { DiscoverySortBar } from '../components/discovery/DiscoverySortBar';
import { TherapistDiscoveryGrid } from '../components/discovery/TherapistDiscoveryGrid';
import { BannerPlacementSection } from '../components/banners/BannerPlacementSection';
import { BlogLatestSection } from '../components/blog/BlogLatestSection';
import { useAuth } from '../hooks/useAuth';
import { usePageTitle } from '../hooks/usePageTitle';
import { useToastOnMessage } from '../hooks/useToastOnMessage';
import { ApiError, apiRequest, unwrapData } from '../lib/api';
import { getMyPageEntryPath } from '../lib/account';
import {
    DISCOVERY_HERO_BULLETS,
    DISCOVERY_LOCATION_LABEL,
    DISCOVERY_LOCATION_PRIVACY_NOTE,
    DISCOVERY_TOP_BADGE,
    DEFAULT_DISCOVERY_DURATION,
    buildDefaultDiscoveryScheduledStartAt,
    matchesPriceRange,
    resolveWalkingTimeMaxMinutes,
    type BookingStartType,
    type DiscoveryPriceRange,
    type DiscoverySort,
    sortTherapistSearchResults,
} from '../lib/discovery';
import type { ApiEnvelope, ServiceMeta, TherapistSearchResult } from '../lib/types';
import { UserTherapistSearchPage } from './UserTherapistSearchPage';

export function PublicHomePage() {
    const { activeRole, hasRole, isAuthenticated } = useAuth();
    if (isAuthenticated && activeRole === 'user' && hasRole('user')) {
        return <UserTherapistSearchPage home />;
    }
    return <VisitorHomePage />;
}

function VisitorHomePage() {
    const { account, activeRole, hasRole, isAuthenticated, token } = useAuth();
    const [serviceMeta, setServiceMeta] = useState<ServiceMeta | null>(null);
    const [previewTherapists, setPreviewTherapists] = useState<TherapistSearchResult[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [previewError, setPreviewError] = useState<string | null>(null);
    const [isLoadingPreview, setIsLoadingPreview] = useState(false);
    const [selectedStartType, setSelectedStartType] = useState<BookingStartType>('now');
    const [scheduledStartAt, setScheduledStartAt] = useState('');
    const [ratingOnly, setRatingOnly] = useState(false);
    const [walkingOnly, setWalkingOnly] = useState(false);
    const [priceRange, setPriceRange] = useState<DiscoveryPriceRange>('all');
    const [selectedSort, setSelectedSort] = useState<DiscoverySort>('recommended');
    const [isFilterSheetOpen, setIsFilterSheetOpen] = useState(false);
    usePageTitle('ホーム');
    useToastOnMessage(error, 'error');

    const canUseTherapistMode = isAuthenticated && hasRole('therapist');
    const filteredPreviewTherapists = useMemo(() => {
        const filtered = previewTherapists.filter((therapist) => {
            if (ratingOnly && therapist.rating_average < 4.5) {
                return false;
            }

            if (walkingOnly && resolveWalkingTimeMaxMinutes(therapist.walking_time_range) > 30) {
                return false;
            }

            if (!matchesPriceRange(therapist.estimated_total_amount, priceRange)) {
                return false;
            }

            return true;
        });

        return sortTherapistSearchResults(filtered, selectedSort);
    }, [previewTherapists, priceRange, ratingOnly, selectedSort, walkingOnly]);
    const heroMyPagePath = getMyPageEntryPath(account, activeRole);

    useEffect(() => {
        let isMounted = true;

        void apiRequest<ApiEnvelope<ServiceMeta>>('/service-meta')
            .then((metaPayload) => {
                if (!isMounted) {
                    return;
                }

                setServiceMeta(unwrapData(metaPayload));
            })
            .catch((requestError: unknown) => {
                if (!isMounted) {
                    return;
                }

                const message =
                    requestError instanceof ApiError ? requestError.message : '公開トップの読み込みに失敗しました。';

                setError(message);
            });

        return () => {
            isMounted = false;
        };
    }, []);

    useEffect(() => {
        let isMounted = true;

        setIsLoadingPreview(true);
        setPreviewError(null);
        void apiRequest<ApiEnvelope<TherapistSearchResult[]>>('/public-therapists?limit=4', { token })
            .then((payload) => {
                if (isMounted) setPreviewTherapists(unwrapData(payload));
            })
            .catch((error: unknown) => {
                if (!isMounted) return;
                setPreviewError(error instanceof ApiError ? error.message : '公開プロフィールの読み込みに失敗しました。');
                setPreviewTherapists([]);
            })
            .finally(() => {
                if (isMounted) setIsLoadingPreview(false);
            });

        return () => {
            isMounted = false;
        };
    }, [token]);

    const primaryAction = useMemo(() => {
        if (isAuthenticated) {
            return {
                label: 'マイページ',
                to: heroMyPagePath,
                icon: 'mypage' as const,
            };
        }

        return {
            label: 'ログイン',
            to: '/login',
            icon: 'login' as const,
        };
    }, [heroMyPagePath, isAuthenticated]);

    const secondaryAction = useMemo(() => {
        if (isAuthenticated) {
            return null;
        }

        return {
            label: '会員登録',
            to: '/register',
            variant: 'secondary' as const,
            icon: 'register' as const,
        };
    }, [isAuthenticated]);

    const footerPrimaryAction = isAuthenticated
        ? { label: 'マイページ', to: heroMyPagePath }
        : { label: 'ログイン・無料登録', to: '/register' };
    const footerSecondaryAction = canUseTherapistMode
        ? { label: 'マイページ', to: heroMyPagePath }
        : isAuthenticated
            ? { label: 'タチキャストモードを追加', to: '/role-select?add_role=therapist&return_to=%2Ftherapist%2Fonboarding' }
            : { label: 'タチキャストとして登録', to: '/register' };
    const panelAction = isAuthenticated
        ? { label: 'タチキャスト一覧を見る', to: '/therapists' }
        : { label: 'ログインして検索', to: '/register' };

    const handleSelectStartType = (startType: BookingStartType) => {
        setSelectedStartType(startType);

        if (startType === 'scheduled' && !scheduledStartAt) {
            setScheduledStartAt(buildDefaultDiscoveryScheduledStartAt());
        }
    };
    const discoverySectionDescription = isAuthenticated
        ? '公開プロフィールを閲覧できます。予約・質問は利用者モードに切り替えて行います。'
        : 'ログイン後は、移動時間目安レンジ、料金、レビューを見ながら自分の条件で比較できます。';
    const filterPanel = (
        <DiscoveryFilterPanel
            selectedStartType={selectedStartType}
            onSelectStartType={handleSelectStartType}
            scheduledStartAt={scheduledStartAt}
            onScheduledStartAtChange={setScheduledStartAt}
            ratingOnly={ratingOnly}
            onToggleRating={() => setRatingOnly((value) => !value)}
            walkingOnly={walkingOnly}
            onToggleWalking={() => setWalkingOnly((value) => !value)}
            priceRange={priceRange}
            onSelectPriceRange={setPriceRange}
        />
    );
    const discoveryInfoCards = (
        <DiscoveryInfoCards
            cards={[
                {
                    label: '掲載条件',
                    title: '掲載条件',
                    body: '本人確認が完了し、公開条件を満たしたタチキャストのみ表示。安心感を損なうアカウントは掲載対象外です。',
                },
                {
                    label: '距離表示',
                    title: '表示ロジック',
                    body: '位置情報は移動時間目安レンジで表示し、正確な地点は非公開。比較しやすさと安全性を両立します。',
                },
                {
                    label: 'ご利用上の注意',
                    title: '禁止事項',
                    body: '医療・治療・性的サービスを想起させる表現は使わず、リラクゼーション目的としてご利用ください。',
                },
            ]}
        />
    );

    return (
        <div className="min-h-screen bg-[#f6f1e7] text-[#17202b]">
            <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-16 px-6 py-10 md:px-10 md:py-14 xl:gap-[60px] xl:px-0">
                <DiscoveryHeroShell
                    domain={serviceMeta?.domain}
                    title={(
                        <>
                            今すぐ会える、
                            <span className="inline-block">近くで探せる。</span>
                        </>
                    )}
                    description="リラクゼーション / ボディケア / もみほぐし目的のマッチングサービスです。移動時間目安、料金、レビューを見ながら、自分に合う相手を落ち着いて探せます。"
                    topBadge={DISCOVERY_TOP_BADGE}
                    bullets={[...DISCOVERY_HERO_BULLETS]}
                    primaryAction={primaryAction}
                    secondaryAction={secondaryAction}
                >
                    <DiscoverySearchPanel
                        description={isAuthenticated ? "現在のモードのまま、公開プロフィールを閲覧できます。" : "待ち合わせ場所と予約タイプを決めて一覧を更新できます。"}
                        addressField={(
                            <div className="rounded-[24px] bg-white px-5 py-3 text-[#121a23]">
                                <p className="text-xs font-semibold text-[#69707a]">{DISCOVERY_LOCATION_LABEL}</p>
                                <p className="mt-1 text-lg font-semibold">
                                    {isAuthenticated ? '待ち合わせ場所の指定は利用者モードで' : 'ログイン後に待ち合わせ場所を選択'}
                                </p>
                            </div>
                        )}
                        selectedStartType={selectedStartType}
                        onSelectStartType={handleSelectStartType}
                        scheduledStartAt={scheduledStartAt}
                        onScheduledStartAtChange={setScheduledStartAt}
                        action={panelAction}
                        helperText={DISCOVERY_LOCATION_PRIVACY_NOTE}
                    />
                </DiscoveryHeroShell>

                {!isAuthenticated ? discoveryInfoCards : null}

                <section className="rounded-[32px] bg-[#fff9f0] p-6 text-[#17202b] shadow-[0_10px_24px_rgba(23,32,43,0.08)] md:p-8">
                    <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
                        <div className="max-w-3xl space-y-3">
                            <p className="text-xs font-semibold tracking-[0.2em] text-[#9a7a49]">FIRST GUIDE</p>
                            <h2 className="text-[2rem] font-semibold leading-tight">
                                サービスの流れと、安心して使うためのポイントを先に確認できます。
                            </h2>
                            <p className="text-sm leading-7 text-[#5b6470] md:text-base md:leading-8">
                                「何ができるのか」「予約はどう進むのか」「料金や安全面はどうなっているのか」を、
                                はじめての方向けに1ページでまとめました。
                            </p>
                        </div>

                        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
                            <Link
                                to="/first-time"
                                className="inline-flex items-center justify-center rounded-full bg-[linear-gradient(168deg,#d2b179_0%,#b5894d_100%)] px-5 py-3 text-sm font-bold text-[#1a2430] transition hover:brightness-105"
                            >
                                はじめての方へ
                            </Link>
                            <Link
                                to="/help"
                                className="inline-flex items-center justify-center rounded-full bg-[#f2ebe0] px-5 py-3 text-sm font-bold text-[#1a2430] transition hover:bg-[#ebe0cf]"
                            >
                                よくある質問を見る
                            </Link>
                        </div>
                    </div>
                </section>


                <section className="space-y-6">
                    <div className="space-y-1">
                        <h2 className="text-[2rem] font-semibold text-[#17202b] md:text-[2.2rem]">
                            タチキャストを探す
                        </h2>
                        <p className="text-sm text-[#68707a] md:text-base">
                            {discoverySectionDescription}
                        </p>
                    </div>

                    <div className="flex items-center justify-between gap-4 lg:hidden">
                        <button
                            type="button"
                            onClick={() => setIsFilterSheetOpen(true)}
                            className="inline-flex items-center gap-2 rounded-[24px] bg-[#fffcf7] px-5 py-4 text-lg font-semibold text-[#17202b] shadow-[0_10px_24px_rgba(23,32,43,0.08)]"
                        >
                            絞り込み
                        </button>
                        <p className="text-sm text-[#68707a]">{filteredPreviewTherapists.length}名を表示</p>
                    </div>

                    <div className="grid gap-8 lg:grid-cols-[304px_minmax(0,1fr)] lg:items-start">
                        <aside className="hidden rounded-[32px] bg-[#fffcf7] p-6 shadow-[0_10px_24px_rgba(23,32,43,0.08)] lg:block">
                            {filterPanel}
                        </aside>

                        <div className="space-y-5">
                            <DiscoverySortBar
                                selectedSort={selectedSort}
                                onSelectSort={setSelectedSort}
                                aside={(
                                    <>
                                        <span>公開プロフィールから表示</span>
                                        <span>{filteredPreviewTherapists.length}名を表示</span>
                                    </>
                                )}
                            />

                            {previewError ? (
                                <div className="rounded-[28px] bg-[#fffcf7] p-6 text-sm text-[#9a4b35] shadow-[0_10px_24px_rgba(23,32,43,0.08)]">
                                    {previewError}
                                </div>
                            ) : null}

                            {isLoadingPreview ? (
                                <div className="rounded-[28px] bg-[#fffcf7] p-6 text-sm text-[#5b6470] shadow-[0_10px_24px_rgba(23,32,43,0.08)]">
                                    タチキャスト候補を更新しています…
                                </div>
                            ) : null}

                            {!previewError && !isLoadingPreview ? (
                                <TherapistDiscoveryGrid
                                    therapists={filteredPreviewTherapists}
                                    durationMinutes={DEFAULT_DISCOVERY_DURATION}
                                    footerHint="公開プロフィールを見る"
                                    buildLink={(therapist) => `/therapists/${therapist.public_id}`}
                                    hideTravelTimePlaceholder={!isAuthenticated}
                                    hideEstimatedPricePlaceholder={!isAuthenticated}
                                    emptyState={(
                                        <article className="rounded-[28px] bg-[#fffcf7] p-8 text-sm leading-7 text-[#5b6470] shadow-[0_10px_24px_rgba(23,32,43,0.08)] xl:col-span-2">
                                            現在、公開中のプロフィールを準備しています。
                                        </article>
                                    )}
                                />
                            ) : null}
                        </div>
                    </div>
                </section>

                {isAuthenticated ? discoveryInfoCards : null}

                <BlogLatestSection />
            </div>

            {isFilterSheetOpen ? (
                <div className="fixed inset-0 z-50 bg-[#17202b]/45 px-4 py-6 lg:hidden">
                    <div className="mx-auto flex h-full max-w-lg flex-col rounded-[32px] bg-[#fffcf7] p-6 shadow-[0_18px_36px_rgba(23,32,43,0.14)]">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xl font-semibold text-[#17202b]">絞り込み</h3>
                            <button
                                type="button"
                                onClick={() => setIsFilterSheetOpen(false)}
                                className="rounded-full bg-[#f6f1e7] px-4 py-2 text-sm font-semibold text-[#17202b]"
                            >
                                閉じる
                            </button>
                        </div>
                        <div className="mt-5 flex-1 overflow-y-auto pr-1">{filterPanel}</div>
                    </div>
                </div>
            ) : null}

            <BannerPlacementSection placement="home" className="pb-12" />

            <DiscoveryFooter
                domain={serviceMeta?.domain ?? 'sugutachi.com'}
                description="リラクゼーション目的の出張タチキャストを、近さ・料金・レビューから比較できる公開トップです。ログイン後は一覧検索、予約、メッセージまでそのまま進めます。"
                primaryAction={footerPrimaryAction}
                secondaryAction={footerSecondaryAction}
            />
        </div>
    );
}
