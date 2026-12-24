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
import { PageLeaveProvider } from './providers/PageLeaveProvider';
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
import { getActiveRoles, getRoleDashboardPath, type RoleName } from './lib/account';
import { trackVirtualPageView } from './lib/analytics';
import { DashboardLayout } from './layouts/DashboardLayout';
import { AuthLayout } from './layouts/AuthLayout';
import { SupportLayout } from './layouts/SupportLayout';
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
import { BookingSafetyPage } from './pages/BookingSafetyPage';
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
import { UserDashboardPage } from './pages/UserDashboardPage';
import { SupportTicketPage } from './pages/SupportTicketPage';
import { TherapistAvailabilityPage } from './pages/TherapistAvailabilityPage';
import { TherapistBalancePage } from './pages/TherapistBalancePage';
import { TherapistDashboardPage } from './pages/TherapistDashboardPage';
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
import { BookingCancelPage } from './pages/BookingCancelPage';
import { UserBookingPaymentPage } from './pages/UserBookingPaymentPage';
import { BookingReviewPage } from './pages/BookingReviewPage';
import { UserBookingQuotePage } from './pages/UserBookingQuotePage';
import { UserBookingRequestPage } from './pages/UserBookingRequestPage';
import { UserBookingRefundPage } from './pages/UserBookingRefundPage';
import { BookingReportPage } from './pages/BookingReportPage';
import { UserBookingWaitingPage } from './pages/UserBookingWaitingPage';
import { IdentityVerificationPage } from './pages/IdentityVerificationPage';
import { BlocksPage } from './pages/BlocksPage';
import { UserCampaignOffersPage } from './pages/UserCampaignOffersPage';
import { UserFavoriteTherapistsPage } from './pages/UserFavoriteTherapistsPage';
import { UserProfilePage } from './pages/UserProfilePage';
import { ReportsPage } from './pages/ReportsPage';
import { UserServiceAddressesPage } from './pages/UserServiceAddressesPage';
import { UserTherapistAvailabilityPage } from './pages/UserTherapistAvailabilityPage';
import { UserTherapistDetailPage } from './pages/UserTherapistDetailPage';
import { UserTherapistTravelRequestPage } from './pages/UserTherapistTravelRequestPage';
import { UserTherapistSearchPage } from './pages/UserTherapistSearchPage';
import { AuthProvider } from './providers/AuthProvider';
import { NotificationProvider } from './providers/NotificationProvider';
import { ToastProvider } from './providers/ToastProvider';

function BookingDetailRoute({ role }: { role: 'user' | 'therapist' }) {
    const { publicId } = useParams();
    const Page = role === 'user' ? UserBookingDetailPage : TherapistBookingDetailPage;

    return <Page key={publicId} />;
}

function legacyTravelSearch(pathname: string, search: string) {
    if (!/^\/therapist\/travel-requests(?:\/|$)/i.test(pathname)) return null;
    const params = new URLSearchParams(search);
    if (!params.has('q')) return null;
    const travelQuery = params.get('q');
    params.delete('q');
    return { travelQuery, search: params.toString() };
}

function AppRoutes() {
    const { account, activeRole, hasRole, isAuthenticated, isBootstrapping, selectRole } = useAuth();

    // Also cover in-app navigation and history entries created by the old inbox.
    const location = useLocation();
    const legacy = legacyTravelSearch(location.pathname, location.search);
    if (legacy) {
        return (
            <Navigate
                replace
                to={{ pathname: location.pathname, search: legacy.search, hash: location.hash }}
                state={{ ...location.state, travelQuery: legacy.travelQuery }}
            />
        );
    }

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
                <Route path="/withdrawal/completed" element={<AccountWithdrawalCompletePage />} />
                <Route
                    path="/therapists"
                    element={browseProfiles ? <ProfileDiscoveryPage /> : activeRole === 'user' ? <UserTherapistSearchPage /> : <TherapistBrowsePage />}
                />
                <Route path="/user/therapists" element={<TherapistSearchRedirect />} />
                <Route path="/therapists/:publicId" element={<UserTherapistDetailPage />} />
                <Route path="/user/therapists/:publicId" element={<LegacyUserTherapistDetailRedirect />} />

                <Route path="/first-time" element={<FirstTimeGuidePage />} />
                <Route element={<SupportLayout />}>
                    <Route path="/help" element={<HelpPage />} />
                    <Route path="/contact" element={<ContactPage />} />
                </Route>

                <Route path="/terms" element={<LegalDocumentPage documentType="terms" title="利用規約" />} />
                <Route path="/privacy" element={<LegalDocumentPage documentType="privacy" title="プライバシーポリシー" />} />
                <Route path="/commerce" element={<LegalDocumentPage documentType="commerce" title="特定商取引法に基づく表記" />} />

                <Route element={<PublicLayout />}>
                    <Route path="/gay-massage" element={<GayMassageIndexPage />} />
                    <Route path="/gay-massage/:slug" element={<GayMassageAreaPage />} />
                    <Route path="/blog" element={<BlogIndexPage />} />
                    <Route path="/blog/:slug" element={<BlogDetailPage />} />
                    <Route element={<ProtectedRoute isAuthenticated={isAuthenticated} />}>
                        <Route path="/notifications" element={<NotificationsEntryRedirect account={account} activeRole={activeRole} />} />
                        <Route path="/messages" element={<MessagesEntryRedirect account={account} activeRole={activeRole} />} />
                    </Route>
                </Route>

                <Route element={<AuthLayout />}>
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/admin/login" element={<LoginPage targetRole="admin" />} />
                    <Route path="/register" element={<RegisterPage />} />
                    <Route path="/reset-password" element={<ResetPasswordPage />} />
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
                <Route path="/user/booking-request">
                    <Route index element={<UserBookingRequestPage />} />
                    <Route path="quote" element={<UserBookingQuotePage />} />
                    <Route path="payment" element={<UserBookingPaymentPage />} />
                    <Route path="waiting" element={<UserBookingWaitingPage />} />
                </Route>
                <Route path="/user/therapists/:publicId/travel-request" element={<UserTherapistTravelRequestPage />} />
                <Route path="/user/dashboard" element={<UserDashboardPage />} />
                <Route path="/user/offers" element={<UserCampaignOffersPage />} />
                <Route path="/user/profile" element={<UserProfilePage />} />
                <Route path="/user/identity-verification" element={<IdentityVerificationPage role="user" />} />
                <Route path="/user/service-addresses" element={<UserServiceAddressesPage />} />
                <Route path="/user/reports" element={<ReportsPage key="user" role="user" />} />
                <Route path="/user/bookings/:publicId/cancel" element={<BookingCancelPage role="user" />} />
                <Route path="/user/bookings/:publicId/no-show" element={<BookingSafetyPage role="user" kind="no-show" />} />
                <Route path="/user/bookings/:publicId/interrupt" element={<BookingSafetyPage role="user" kind="interrupt" />} />
                <Route path="/user/bookings/:publicId/report" element={<BookingReportPage role="user" />} />
                <Route path="/user/bookings/:publicId/refund" element={<UserBookingRefundPage />} />
                <Route path="/user/bookings/:publicId/review" element={<BookingReviewPage role="user" />} />
                <Route path="/user/blocks" element={<BlocksPage key="user" role="user" />} />
                <Route path="/user/favorites" element={<UserFavoriteTherapistsPage />} />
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
                <Route path="/therapist/requests/:publicId" element={<TherapistRequestsPage />} />
                <Route path="/therapist/photos" element={<Navigate to="/therapist/profile#profile-photos" replace />} />
                <Route path="/therapist/travel-requests" element={<TherapistTravelRequestsPage />} />
                <Route path="/therapist/travel-requests/:publicId" element={<TherapistTravelRequestsPage />} />
                <Route path="/therapist/dashboard" element={<TherapistDashboardPage />} />
                <Route path="/therapist/balance" element={<TherapistBalancePage />} />
                <Route path="/therapist/stripe-connect" element={<TherapistStripeConnectPage />} />
                <Route path="/therapist/onboarding" element={<TherapistOnboardingPage />} />
                <Route path="/therapist/identity-verification" element={<IdentityVerificationPage role="therapist" />} />
                <Route path="/therapist/profile" element={<TherapistProfilePage />} />
                <Route path="/therapist/settings" element={<TherapistSettingsHubPage />} />
                <Route path="/therapist/bases" element={<TherapistAvailabilityPage key="bases" tab="bases" />} />
                <Route path="/therapist/availability" element={<TherapistAvailabilityPage />} />
                <Route path="/therapist/menus" element={<TherapistMenusPage />} />
                <Route path="/therapist/pricing" element={<TherapistPricingPage />} />
                <Route path="/therapist/reports" element={<ReportsPage key="therapist" role="therapist" />} />
                <Route path="/therapist/bookings/:publicId/cancel" element={<BookingCancelPage role="therapist" />} />
                <Route path="/therapist/bookings/:publicId/no-show" element={<BookingSafetyPage role="therapist" kind="no-show" />} />
                <Route path="/therapist/bookings/:publicId/interrupt" element={<BookingSafetyPage role="therapist" kind="interrupt" />} />
                <Route path="/therapist/bookings/:publicId/report" element={<BookingReportPage role="therapist" />} />
                <Route path="/therapist/reviews" element={<TherapistReviewsPage />} />
                <Route path="/therapist/bookings/:publicId/review" element={<BookingReviewPage role="therapist" />} />
                <Route path="/therapist/blocks" element={<BlocksPage key="therapist" role="therapist" />} />
                <Route path="/therapist/favorites" element={<TherapistFavoritesPage />} />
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
                    <Route path="requests" element={<Navigate to="/therapist/bookings?group=requested" replace />} />
                    <Route path="payouts" element={<Navigate to="/therapist/balance" replace />} />
                    {therapistPlaceholderRoutes
                        .filter((route) => !['onboarding', 'identity-verification', 'stripe-connect', 'photos', 'profile', 'menus', 'pricing', 'availability', 'bases', 'requests', 'requests/:publicId', 'reviews', 'bookings', 'bookings/:publicId', 'bookings/:publicId/review', 'bookings/:publicId/interrupt', 'bookings/:publicId/no-show', 'bookings/:publicId/messages',
                            'messages', 'direct-messages/new', 'direct-messages/:publicId', 'bookings/:publicId/report', 'travel-requests', 'travel-requests/:publicId', 'balance', 'payouts', 'settings', 'favorites'].includes(route.path))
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

function ProtectedRoute({ isAuthenticated }: { isAuthenticated: boolean }) {
    const location = useLocation();

    if (!isAuthenticated) {
        return <Navigate to="/login" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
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
        return <Navigate to={role === 'admin' ? '/admin/login' : '/login'} replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
    }

    if (!hasRole(role)) {
        return <Navigate to="/role-select" replace state={{ from: `${location.pathname}${location.search}${location.hash}` }} />;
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
        if (legacyTravelSearch(location.pathname, location.search)) return;
        const omitQuery = location.pathname === '/reset-password' || location.pathname === '/blog'
            || (location.pathname === '/therapists' && new URLSearchParams(location.search).has('q'));
        trackVirtualPageView({
            page_path: omitQuery ? location.pathname : location.pathname + location.search,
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
            <AuthProvider>
                <ToastProvider>
                    <NotificationProvider>
                        <AnalyticsPageViewTracker />
                        <PageLeaveProvider>
                            <AppRoutes />
                        </PageLeaveProvider>
                        <PushOptInModal />
                    </NotificationProvider>
                </ToastProvider>
            </AuthProvider>
        </BrowserRouter>
    );
}
