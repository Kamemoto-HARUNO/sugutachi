import { useEffect, useLayoutEffect, useRef } from 'react';
import {
    BrowserRouter,
    Navigate,
    Outlet,
    Route,
    Routes,
    useLocation,
    useNavigationType,
    useParams,
} from 'react-router-dom';
import { ModeBar } from './components/account/ModeBar';
import { ProfileDiscoveryPage } from './pages/ProfileDiscoveryPage';
import { TherapistBrowsePage } from './pages/TherapistBrowsePage';
import { RoleAccessPrompt } from './components/account/RoleAccessPrompt';
import { ActiveUserBookingDock } from './components/booking';
import { LoadingScreen } from './components/LoadingScreen';
import { PushOptInModal } from './components/notifications/PushOptInModal';
import { PlaceholderScreen } from './components/PlaceholderScreen';
import { useAuth } from './hooks/useAuth';
import { useInitialPageScroll } from './hooks/useInitialPageScroll';
import {
    adminNavItems,
    adminPlaceholderRoutes,
    therapistNavItems,
    therapistPlaceholderRoutes,
    userNavItems,
    userPlaceholderRoutes,
} from './lib/navigation';
import { getActiveRoles, getPostAuthPath, getRoleDashboardPath, type RoleName } from './lib/account';
import { trackVirtualPageView } from './lib/analytics';
import { DashboardLayout } from './layouts/DashboardLayout';
import { BookingFlowLayout } from './layouts/BookingFlowLayout';
import { PublicLayout } from './layouts/PublicLayout';
import { HelpPage } from './pages/HelpPage';
import { LegalDocumentPage } from './pages/LegalDocumentPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminAccountsPage } from './pages/AdminAccountsPage';
import { AdminCampaignsPage } from './pages/AdminCampaignsPage';
import { AdminBannersPage } from './pages/AdminBannersPage';
import { AdminBlogPostsPage } from './pages/AdminBlogPostsPage';
import { AdminBlogPreviewPage } from './pages/AdminBlogPreviewPage';
import { AdminLegalDocumentsPage } from './pages/AdminLegalDocumentsPage';
import { AdminBookingsPage } from './pages/AdminBookingsPage';
import { AdminBookingMessagesPage } from './pages/AdminBookingMessagesPage';
import { AdminContactInquiriesPage } from './pages/AdminContactInquiriesPage';
import { AdminIdentityVerificationsPage } from './pages/AdminIdentityVerificationsPage';
import { AdminAuditLogsPage } from './pages/AdminAuditLogsPage';
import { AdminPlatformFeeSettingsPage } from './pages/AdminPlatformFeeSettingsPage';
import { AdminPricingRulesPage } from './pages/AdminPricingRulesPage';
import { AdminProfilePhotosPage } from './pages/AdminProfilePhotosPage';
import { AdminPayoutRequestsPage } from './pages/AdminPayoutRequestsPage';
import { AdminRefundRequestsPage } from './pages/AdminRefundRequestsPage';
import { AdminMessageOperationsPage } from './pages/AdminMessageOperationsPage';
import { AdminReportsPage } from './pages/AdminReportsPage';
import { AdminStripeDisputesPage } from './pages/AdminStripeDisputesPage';
import { AdminSupportStepScenariosPage } from './pages/AdminSupportStepScenariosPage';
import { AdminSupportTicketsPage } from './pages/AdminSupportTicketsPage';
import { AdminTherapistProfilesPage } from './pages/AdminTherapistProfilesPage';
import { AdminTravelRequestsPage } from './pages/AdminTravelRequestsPage';
import { AccountIdentityVerificationPage } from './pages/AccountIdentityVerificationPage';
import { AccountProfilePage } from './pages/AccountProfilePage';
import { AccountWithdrawalCompletePage } from './pages/AccountWithdrawalCompletePage';
import { AccountWithdrawalPage } from './pages/AccountWithdrawalPage';
import { TherapistBookingInterruptPage, UserBookingInterruptPage } from './pages/BookingInterruptPage';
import { TherapistBookingNoShowPage, UserBookingNoShowPage } from './pages/BookingNoShowPage';
import { ContactPage } from './pages/ContactPage';
import { FirstTimeGuidePage } from './pages/FirstTimeGuidePage';
import { GayMassageAreaPage, GayMassageIndexPage } from './pages/GayMassageAreaPage';
import { MessagesLayout, MessageEmptyPane } from './layouts/MessagesLayout';
import { DirectMessagePage } from './pages/DirectMessagePage';
import { BlogDetailPage } from './pages/BlogDetailPage';
import { BlogIndexPage } from './pages/BlogIndexPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PublicHomePage } from './pages/PublicHomePage';
import { RegisterPage } from './pages/RegisterPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { RoleSelectPage } from './pages/RoleSelectPage';
import { SectionHomePage } from './pages/SectionHomePage';
import { SupportTicketPage } from './pages/SupportTicketPage';
import { TherapistIdentityVerificationPage } from './pages/TherapistIdentityVerificationPage';
import { TherapistAvailabilityPage } from './pages/TherapistAvailabilityPage';
import { TherapistBalancePage } from './pages/TherapistBalancePage';
import { TherapistBookingDetailPage } from './pages/TherapistBookingDetailPage';
import { BookingsPage } from './pages/BookingsPage';
import { TherapistBookingMessagesPage } from './pages/TherapistBookingMessagesPage';
import { TherapistOnboardingPage } from './pages/TherapistOnboardingPage';
import { TherapistPricingPage } from './pages/TherapistPricingPage';
import { TherapistMenusPage } from './pages/TherapistMenusPage';
import { TherapistProfilePage } from './pages/TherapistProfilePage';
import { TherapistRequestsPage } from './pages/TherapistRequestsPage';
import { TherapistReviewsPage } from './pages/TherapistReviewsPage';
import { TherapistSettingsHubPage } from './pages/TherapistSettingsHubPage';
import { TherapistStripeConnectPage } from './pages/TherapistStripeConnectPage';
import { TherapistTravelRequestsPage } from './pages/TherapistTravelRequestsPage';
import { TherapistFavoritesPage } from './pages/TherapistFavoritesPage';
import { UserBookingDetailPage } from './pages/UserBookingDetailPage';
import { UserBookingMessagesPage } from './pages/UserBookingMessagesPage';
import { UserBookingCancelPage } from './pages/UserBookingCancelPage';
import { UserBookingPaymentPage } from './pages/UserBookingPaymentPage';
import { TherapistBookingReviewPage, UserBookingReviewPage } from './pages/UserBookingReviewPage';
import { UserBookingQuotePage } from './pages/UserBookingQuotePage';
import { UserBookingRequestPage } from './pages/UserBookingRequestPage';
import { UserBookingRefundPage } from './pages/UserBookingRefundPage';
import { TherapistBookingReportPage, UserBookingReportPage } from './pages/UserBookingReportPage';
import { UserBookingWaitingPage } from './pages/UserBookingWaitingPage';
import { UserIdentityVerificationPage } from './pages/UserIdentityVerificationPage';
import { UserBlocksPage } from './pages/UserBlocksPage';
import { UserCampaignOffersPage } from './pages/UserCampaignOffersPage';
import { UserFavoriteTherapistsPage } from './pages/UserFavoriteTherapistsPage';
import { UserProfilePage } from './pages/UserProfilePage';
import { UserReportsPage } from './pages/UserReportsPage';
import { UserServiceAddressesPage } from './pages/UserServiceAddressesPage';
import { UserTherapistAvailabilityPage } from './pages/UserTherapistAvailabilityPage';
import { UserTherapistDetailPage } from './pages/UserTherapistDetailPage';
import { UserTherapistTravelRequestPage } from './pages/UserTherapistTravelRequestPage';
import { UserTherapistSearchPage } from './pages/UserTherapistSearchPage';
import { AuthProvider } from './providers/AuthProvider';
import { NotificationProvider } from './providers/NotificationProvider';
import { ToastProvider } from './providers/ToastProvider';
import { TherapistSettingsOverviewPanel } from './components/therapist/TherapistSettingsOverviewPanel';

function BookingDetailRoute({ role }: { role: 'user' | 'therapist' }) {
    const { publicId } = useParams();
    const Page = role === 'user' ? UserBookingDetailPage : TherapistBookingDetailPage;

    return <Page key={publicId} />;
}

function AppRoutes() {
    const { account, activeRole, hasRole, isAuthenticated, isBootstrapping, selectRole } = useAuth();

    if (isBootstrapping) {
        return <LoadingScreen title="起動中" message="認証状態とアプリ設定を確認しています。" />;
    }

    const browseProfiles = activeRole === 'therapist' || activeRole === 'admin';

    return (
        <>
            <ModeBar />
            <div className="mode-page-content" key={`${account?.public_id}:${activeRole}`}>
            <Routes>
                <Route path="/" element={browseProfiles ? <ProfileDiscoveryPage home /> : <PublicHomePage />} />
                <Route path="/gay-massage" element={<GayMassageIndexPage />} />
                <Route path="/gay-massage/:slug" element={<GayMassageAreaPage />} />
                <Route path="/withdrawal/completed" element={<AccountWithdrawalCompletePage />} />
                <Route
                    path="/therapists"
                    element={browseProfiles ? <ProfileDiscoveryPage /> : activeRole === 'user' ? <UserTherapistSearchPage /> : <TherapistBrowsePage />}
                />
                <Route path="/user/therapists" element={<TherapistSearchRedirect />} />
                <Route path="/therapists/:publicId" element={<UserTherapistDetailPage />} />
                <Route path="/user/therapists/:publicId" element={<LegacyUserTherapistDetailRedirect />} />

                <Route element={<PublicLayout />}>
                    <Route path="/first-time" element={<FirstTimeGuidePage />} />
                    <Route path="/help" element={<HelpPage />} />
                    <Route path="/blog" element={<BlogIndexPage />} />
                    <Route path="/blog/:slug" element={<BlogDetailPage />} />
                    <Route path="/terms" element={<LegalDocumentPage documentType="terms" title="利用規約" />} />
                    <Route path="/privacy" element={<LegalDocumentPage documentType="privacy" title="プライバシーポリシー" />} />
                    <Route path="/commerce" element={<LegalDocumentPage documentType="commerce" title="特定商取引法に基づく表記" />} />
                    <Route path="/contact" element={<ContactPage />} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />
                    <Route element={<ProtectedRoute isAuthenticated={isAuthenticated} />}>
                        <Route path="/notifications" element={<NotificationsEntryRedirect account={account} activeRole={activeRole} />} />
                        <Route path="/messages" element={<MessagesEntryRedirect account={account} activeRole={activeRole} />} />
                    </Route>
                    <Route element={<GuestOnlyRoute isAuthenticated={isAuthenticated} accountPath={getPostAuthPath(account, activeRole)} />}>
                        <Route path="/login" element={<LoginPage />} />
                        <Route path="/register" element={<RegisterPage />} />
                        <Route path="/admin/login" element={<LoginPage targetRole="admin" />} />
                    </Route>
                </Route>

                <Route element={<ProtectedRoute isAuthenticated={isAuthenticated} />}>
                    <Route path="/role-select" element={<RoleSelectPage />} />
                    <Route path="/identity-verification" element={<AccountIdentityVerificationPage />} />
                    <Route path="/profile" element={<AccountProfilePage />} />
                    <Route path="/profile/withdrawal" element={<AccountWithdrawalPage />} />
                    <Route path="/help/tickets/:publicId" element={<SupportTicketPage />} />
                </Route>

            <Route element={<RoleRoute role="user" hasRole={hasRole} isAuthenticated={isAuthenticated} activeRole={activeRole} selectRole={selectRole} />}>
                <Route path="/user/therapists/:publicId/availability" element={<UserTherapistAvailabilityPage />} />
                <Route path="/user/booking-request" element={<BookingFlowLayout />}>
                    <Route index element={<UserBookingRequestPage />} />
                    <Route path="quote" element={<UserBookingQuotePage />} />
                    <Route path="payment" element={<UserBookingPaymentPage />} />
                    <Route path="waiting" element={<UserBookingWaitingPage />} />
                </Route>
                <Route path="/user/service-addresses" element={<UserServiceAddressesPage />} />
                <Route path="/user/notifications" element={<NotificationsPage />} />
                <Route path="/user/bookings" element={<BookingsPage role="user" />} />
                <Route path="/user/bookings/:publicId" element={<BookingDetailRoute role="user" />} />
                <Route element={<MessagesLayout role="user" />}>
                    <Route path="/user/messages" element={<MessageEmptyPane />} />
                    <Route path="/user/messages/support/:publicId" element={<SupportTicketPage role="user" />} />
                    <Route path="/user/direct-messages/new" element={<DirectMessagePage role="user" />} />
                    <Route path="/user/direct-messages/:publicId" element={<DirectMessagePage role="user" />} />
                    <Route path="/user/bookings/:publicId/messages" element={<UserBookingMessagesPage />} />
                </Route>
                <Route
                    path="/user"
                    element={<DashboardLayout role="user" navItems={userNavItems} />}
                >
                    <Route
                        index
                        element={<RoleEntryRedirect role="user" account={account} />}
                    />
                    <Route
                        path="dashboard"
                        element={
                            <SectionHomePage
                                eyebrow="利用者マイページ"
                                title="利用者ダッシュボード"
                                description="検索から予約、レビュー、通報までの利用者フローをここから組み上げていきます。"
                                actions={[
                                    { label: 'タチキャストを探す', to: '/user/therapists', description: '検索一覧、詳細、空き枠の導線をつなぎます。' },
                                    { label: '保有オファー', to: '/user/offers', description: '初回予約オファーや現在の割引特典を確認できます。' },
                                    { label: '予約一覧', to: '/user/bookings', description: '進行中の予約や未読メッセージへすぐ戻れます。' },
                                    { label: '待ち合わせ場所', to: '/user/service-addresses', description: '来てほしい場所とデフォルト住所を管理します。' },
                                ]}
                            />
                        }
                    />
                    <Route path="offers" element={<UserCampaignOffersPage />} />
                    <Route path="favorites" element={<UserFavoriteTherapistsPage />} />
                    <Route path="bookings/:publicId/review" element={<UserBookingReviewPage />} />
                    <Route path="bookings/:publicId/interrupt" element={<UserBookingInterruptPage />} />
                    <Route path="bookings/:publicId/cancel" element={<UserBookingCancelPage />} />
                    <Route path="bookings/:publicId/no-show" element={<UserBookingNoShowPage />} />
                    <Route path="bookings/:publicId/refund" element={<UserBookingRefundPage />} />
                    <Route path="bookings/:publicId/report" element={<UserBookingReportPage />} />
                    <Route path="identity-verification" element={<UserIdentityVerificationPage />} />
                    <Route path="profile" element={<UserProfilePage />} />
                    <Route path="reports" element={<UserReportsPage />} />
                    <Route path="blocks" element={<UserBlocksPage />} />
                    <Route path="therapists/:publicId/travel-request" element={<UserTherapistTravelRequestPage />} />
                    {userPlaceholderRoutes
                        .filter(
                            (route) =>
                                route.path !== 'therapists'
                                && route.path !== 'bookings'
                                && route.path !== 'bookings/:publicId'
                                && route.path !== 'bookings/:publicId/messages'
                                && route.path !== 'bookings/:publicId/review'
                                && route.path !== 'bookings/:publicId/interrupt'
                                && route.path !== 'bookings/:publicId/cancel'
                                && route.path !== 'bookings/:publicId/no-show'
                                && route.path !== 'bookings/:publicId/refund'
                                && route.path !== 'bookings/:publicId/report'
                                && route.path !== 'identity-verification'
                                && route.path !== 'profile'
                                && route.path !== 'favorites'
                                && route.path !== 'reports'
                                && route.path !== 'blocks'
                                && route.path !== 'service-addresses'
                                && route.path !== 'booking-request'
                                && route.path !== 'booking-request/quote'
                                && route.path !== 'booking-request/payment'
                                && route.path !== 'booking-request/waiting'
                                && route.path !== 'therapists/:publicId'
                                && route.path !== 'therapists/:publicId/availability'
                                && route.path !== 'therapists/:publicId/travel-request'
                        )
                        .map((route) => (
                        <Route
                            key={route.path}
                            path={route.path}
                            element={<PlaceholderScreen title={route.title} description={route.description} apiPath={route.apiPath} />}
                        />
                        ))}
                </Route>
            </Route>

            <Route
                element={<RoleRoute role="therapist" hasRole={hasRole} isAuthenticated={isAuthenticated} activeRole={activeRole} selectRole={selectRole} />}
            >
                <Route path="/therapist/availability" element={<TherapistAvailabilityPage />} />
                <Route path="/therapist/menus" element={<TherapistMenusPage />} />
                <Route path="/therapist/pricing" element={<TherapistPricingPage />} />
                <Route path="/therapist/notifications" element={<NotificationsPage />} />
                <Route path="/therapist/bookings" element={<BookingsPage role="therapist" />} />
                <Route path="/therapist/bookings/:publicId" element={<BookingDetailRoute role="therapist" />} />
                <Route element={<MessagesLayout role="therapist" />}>
                    <Route path="/therapist/messages" element={<MessageEmptyPane />} />
                    <Route path="/therapist/messages/support/:publicId" element={<SupportTicketPage role="therapist" />} />
                    <Route path="/therapist/direct-messages/:publicId" element={<DirectMessagePage role="therapist" />} />
                    <Route path="/therapist/bookings/:publicId/messages" element={<TherapistBookingMessagesPage />} />
                </Route>
                <Route
                    path="/therapist"
                    element={
                        <DashboardLayout
                            role="therapist"
                            navItems={therapistNavItems}
                        />
                    }
                >
                    <Route
                        index
                        element={<RoleEntryRedirect role="therapist" account={account} />}
                    />
                    <Route
                        path="dashboard"
                        element={
                            <SectionHomePage
                                eyebrow="タチキャストマイページ"
                                title="タチキャストダッシュボード"
                                description="プロフィール審査から空き枠、料金ルール、売上管理までをここからつないでいきます。"
                                hideHero
                                compactActions
                                actions={[]}
                            >
                                <TherapistSettingsOverviewPanel />
                            </SectionHomePage>
                        }
                    />
                    <Route path="onboarding" element={<TherapistOnboardingPage />} />
                    <Route path="identity-verification" element={<TherapistIdentityVerificationPage />} />
                    <Route path="stripe-connect" element={<TherapistStripeConnectPage />} />
                    <Route path="photos" element={<Navigate to="/therapist/profile#profile-photos" replace />} />
                    <Route path="profile" element={<TherapistProfilePage />} />
                    <Route path="favorites" element={<TherapistFavoritesPage />} />
                    <Route path="bases" element={<TherapistAvailabilityPage tab="bases" />} />
                    <Route path="requests" element={<Navigate to="/therapist/bookings?group=requested" replace />} />
                    <Route path="requests/:publicId" element={<TherapistRequestsPage />} />
                    <Route path="reviews" element={<TherapistReviewsPage />} />
                    <Route path="bookings/:publicId/review" element={<TherapistBookingReviewPage />} />
                    <Route path="bookings/:publicId/interrupt" element={<TherapistBookingInterruptPage />} />
                    <Route path="bookings/:publicId/no-show" element={<TherapistBookingNoShowPage />} />
                    <Route path="bookings/:publicId/report" element={<TherapistBookingReportPage />} />
                    <Route path="travel-requests" element={<TherapistTravelRequestsPage />} />
                    <Route path="travel-requests/:publicId" element={<TherapistTravelRequestsPage />} />
                    <Route path="balance" element={<TherapistBalancePage />} />
                    <Route path="payouts" element={<Navigate to="/therapist/balance" replace />} />
                    <Route path="settings" element={<TherapistSettingsHubPage />} />
                    {therapistPlaceholderRoutes
                        .filter((route) => !['onboarding', 'identity-verification', 'stripe-connect', 'photos', 'profile', 'menus', 'pricing', 'availability', 'bases', 'requests', 'requests/:publicId', 'reviews', 'bookings', 'bookings/:publicId', 'bookings/:publicId/review', 'bookings/:publicId/interrupt', 'bookings/:publicId/no-show', 'bookings/:publicId/messages',
                            'messages', 'direct-messages/new', 'direct-messages/:publicId', 'bookings/:publicId/report', 'travel-requests', 'travel-requests/:publicId', 'balance', 'payouts', 'settings'].includes(route.path))
                        .map((route) => (
                        <Route
                            key={route.path}
                            path={route.path}
                            element={<PlaceholderScreen title={route.title} description={route.description} apiPath={route.apiPath} />}
                        />
                        ))}
                </Route>
            </Route>

            <Route element={<RoleRoute role="admin" hasRole={hasRole} isAuthenticated={isAuthenticated} activeRole={activeRole} selectRole={selectRole} />}>
                <Route path="/admin/notifications" element={<NotificationsPage />} />
                <Route
                    path="/admin"
                    element={<DashboardLayout role="admin" navItems={adminNavItems} />}
                >
                    <Route index element={<AdminDashboardPage />} />
                    <Route path="accounts" element={<AdminAccountsPage />} />
                    <Route path="accounts/:publicId" element={<AdminAccountsPage />} />
                    <Route path="identity-verifications" element={<AdminIdentityVerificationsPage />} />
                    <Route path="therapist-profiles" element={<AdminTherapistProfilesPage />} />
                    <Route path="therapist-profiles/:publicId" element={<AdminTherapistProfilesPage />} />
                    <Route path="profile-photos" element={<AdminProfilePhotosPage />} />
                    <Route path="bookings" element={<AdminBookingsPage />} />
                    <Route path="bookings/:publicId" element={<AdminBookingsPage />} />
                    <Route path="bookings/:publicId/messages" element={<AdminBookingMessagesPage />} />
                    <Route path="campaigns" element={<AdminCampaignsPage />} />
                    <Route path="banners" element={<AdminBannersPage />} />
                    <Route path="blog-posts" element={<AdminBlogPostsPage />} />
                    <Route path="blog-posts/new" element={<AdminBlogPostsPage />} />
                    <Route path="blog-posts/preview" element={<AdminBlogPreviewPage />} />
                    <Route path="blog-posts/:publicId/edit" element={<AdminBlogPostsPage />} />
                    <Route path="message-operations" element={<AdminMessageOperationsPage />} />
                    <Route path="reports" element={<AdminReportsPage />} />
                    <Route path="reports/:publicId" element={<AdminReportsPage />} />
                    <Route path="refund-requests" element={<AdminRefundRequestsPage />} />
                    <Route path="payout-requests" element={<AdminPayoutRequestsPage />} />
                    <Route path="stripe-disputes" element={<AdminStripeDisputesPage />} />
                    <Route path="contact-inquiries" element={<AdminContactInquiriesPage />} />
                    <Route path="contact-inquiries/:publicId" element={<AdminContactInquiriesPage />} />
                    <Route path="support-tickets" element={<AdminSupportTicketsPage />} />
                    <Route path="support-tickets/:publicId" element={<AdminSupportTicketsPage />} />
                    <Route path="support-step-scenarios" element={<AdminSupportStepScenariosPage />} />
                    <Route path="support-step-scenarios/:publicId" element={<AdminSupportStepScenariosPage />} />
                    <Route path="travel-requests" element={<AdminTravelRequestsPage />} />
                    <Route path="travel-requests/:publicId" element={<AdminTravelRequestsPage />} />
                    <Route path="pricing-rules" element={<AdminPricingRulesPage />} />
                    <Route path="pricing-rules/:id" element={<AdminPricingRulesPage />} />
                    <Route path="legal-documents" element={<AdminLegalDocumentsPage />} />
                    <Route path="platform-fee-settings" element={<AdminPlatformFeeSettingsPage />} />
                    <Route path="audit-logs" element={<AdminAuditLogsPage />} />
                    {adminPlaceholderRoutes
                        .filter((route) => ![
                            'accounts',
                            'accounts/:publicId',
                            'identity-verifications',
                            'therapist-profiles',
                            'therapist-profiles/:publicId',
                            'profile-photos',
                            'bookings',
                            'bookings/:publicId',
                            'bookings/:publicId/messages',
                            'messages', 'direct-messages/new', 'direct-messages/:publicId',
                            'campaigns',
                            'blog-posts',
                            'blog-posts/new',
                            'blog-posts/preview',
                            'blog-posts/:publicId/edit',
                            'reports',
                            'reports/:publicId',
                            'refund-requests',
                            'payout-requests',
                            'stripe-disputes',
                            'contact-inquiries',
                            'contact-inquiries/:publicId',
                            'support-tickets',
                            'support-tickets/:publicId',
                            'support-step-scenarios',
                            'support-step-scenarios/:publicId',
                            'travel-requests',
                            'travel-requests/:publicId',
                            'pricing-rules',
                            'pricing-rules/:id',
                            'legal-documents',
                            'platform-fee-settings',
                            'audit-logs',
                        ].includes(route.path))
                        .map((route) => (
                        <Route
                            key={route.path}
                            path={route.path}
                            element={<PlaceholderScreen title={route.title} description={route.description} apiPath={route.apiPath} />}
                        />
                        ))}
                </Route>
            </Route>

                <Route path="*" element={<NotFoundPage />} />
            </Routes>
            <ActiveUserBookingDock />
            </div>
        </>
    );
}

function TherapistSearchRedirect() {
    const location = useLocation();
    return <Navigate to={`/therapists${location.search}`} replace />;
}

function GuestOnlyRoute({
    accountPath,
    isAuthenticated,
}: {
    accountPath: string;
    isAuthenticated: boolean;
}) {
    if (isAuthenticated) {
        return <Navigate to={accountPath} replace />;
    }

    return <Outlet />;
}

function ProtectedRoute({ isAuthenticated }: { isAuthenticated: boolean }) {
    const location = useLocation();

    if (!isAuthenticated) {
        return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}` }} />;
    }

    return <Outlet />;
}

function RoleRoute({
    role,
    hasRole,
    isAuthenticated,
    activeRole,
    selectRole,
}: {
    role: RoleName;
    hasRole: (role: RoleName) => boolean;
    isAuthenticated: boolean;
    activeRole: RoleName | null;
    selectRole: (role: RoleName) => void;
}) {
    const location = useLocation();
    if (!isAuthenticated) {
        return <Navigate to={role === 'admin' ? '/admin/login' : '/login'} replace state={{ from: `${location.pathname}${location.search}` }} />;
    }

    if (!hasRole(role)) {
        return <Navigate to="/role-select" replace state={{ from: `${location.pathname}${location.search}` }} />;
    }
    if (activeRole !== role) {
        return <RoleAccessPrompt role={role} onContinue={() => selectRole(role)} />;
    }
    return <Outlet />;
}

function RoleEntryRedirect({
    account,
    role,
}: {
    account: ReturnType<typeof useAuth>['account'];
    role: RoleName;
}) {
    const activeRoles = getActiveRoles(account);

    if (activeRoles.includes(role)) {
        return <Navigate to={getRoleDashboardPath(role)} replace />;
    }

    return <Navigate to={`/role-select?return_to=${encodeURIComponent(getRoleDashboardPath(role))}`} replace />;
}

function MessagesEntryRedirect({
    account,
    activeRole,
}: {
    account: ReturnType<typeof useAuth>['account'];
    activeRole: RoleName | null;
}) {
    const availableInboxRoles = getActiveRoles(account).filter((role): role is 'user' | 'therapist' => (
        role === 'user' || role === 'therapist'
    ));

    if (activeRole === 'user' || activeRole === 'therapist') {
        return <Navigate to={`/${activeRole}/messages`} replace />;
    }

    if (availableInboxRoles.length > 1) return <Navigate to="/role-select?return_to=%2Fmessages" replace />;

    if (availableInboxRoles.length > 0) {
        return <Navigate to={`/${availableInboxRoles[0]}/messages`} replace />;
    }

    return <Navigate to="/notifications" replace />;
}

function NotificationsEntryRedirect({
    account,
    activeRole,
}: {
    account: ReturnType<typeof useAuth>['account'];
    activeRole: RoleName | null;
}) {
    if (activeRole === 'user' || activeRole === 'therapist' || activeRole === 'admin') {
        return <Navigate to={`/${activeRole}/notifications`} replace />;
    }

    const availableRoles = getActiveRoles(account);

    if (availableRoles.length > 0) {
        return <Navigate to={`/${availableRoles[0]}/notifications`} replace />;
    }

    return <Navigate to="/" replace />;
}

function LegacyUserTherapistDetailRedirect() {
    const location = useLocation();
    const { publicId } = useParams();

    if (!publicId) {
        return <Navigate to="/" replace />;
    }

    return <Navigate to={`/therapists/${publicId}${location.search}`} replace />;
}

function ScrollToTopOnPageChange() {
    useInitialPageScroll();
    const location = useLocation();
    const navigationType = useNavigationType();
    const previousPathnameRef = useRef(location.pathname);

    useLayoutEffect(() => {
        const previousPathname = previousPathnameRef.current;
        previousPathnameRef.current = location.pathname;

        if (previousPathname === location.pathname || navigationType === 'POP') {
            return;
        }

        if (location.hash) {
            window.requestAnimationFrame(() => {
                const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));

                if (target) {
                    target.scrollIntoView({ block: 'start' });
                    return;
                }

                window.scrollTo({ top: 0, left: 0 });
            });
            return;
        }

        window.scrollTo({ top: 0, left: 0 });
    }, [location.hash, location.pathname, navigationType]);

    return null;
}

function AnalyticsPageViewTracker() {
    const location = useLocation();
    const { activeRole, isAuthenticated } = useAuth();

    useEffect(() => {
        trackVirtualPageView({
            page_path: `${location.pathname}${location.search}`,
            page_title: document.title,
            user_type: activeRole,
            is_logged_in: isAuthenticated,
        });
    }, [activeRole, isAuthenticated, location.pathname, location.search]);

    return null;
}

export function App() {
    return (
        <BrowserRouter>
            <ScrollToTopOnPageChange />
            <ToastProvider>
                <AuthProvider>
                    <NotificationProvider>
                        <AnalyticsPageViewTracker />
                        <AppRoutes />
                        <PushOptInModal />
                    </NotificationProvider>
                </AuthProvider>
            </ToastProvider>
        </BrowserRouter>
    );
}
