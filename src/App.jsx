import React, { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import { RemiChatProvider } from './context/RemiChatContext';
import Layout from './components/Layout';

import ErrorBoundary, { PageLoadError } from './components/common/ErrorBoundary';

const safeLazy = (importPage) => lazy(() => importPage().catch((error) => {
  if (/dynamically imported module|Loading chunk|module script|Unable to preload/i.test(error.message)) {
    try {
      const now = Date.now();
      if (now - Number(sessionStorage.getItem('chunk_last_reload')) > 10000) {
        sessionStorage.setItem('chunk_last_reload', String(now));
        window.location.reload();
      }
    } catch {
      // The manual reload remains available when session storage is blocked.
    }
  }
  throw error;
}));

// Lazy-loaded pages for optimized bundle splitting
const Login = safeLazy(() => import('./pages/Login'));
const Signup = safeLazy(() => import('./pages/Signup'));
const Dashboard = safeLazy(() => import('./pages/Dashboard'));
const RenewalsList = safeLazy(() => import('./pages/RenewalsList'));
const Intelligence = safeLazy(() => import('./pages/Intelligence'));
const BusinessSetup = safeLazy(() => import('./pages/BusinessSetup'));
const Onboarding = safeLazy(() => import('./pages/Onboarding'));
const IntegrationHub = safeLazy(() => import('./pages/IntegrationHub'));
const Clients = safeLazy(() => import('./pages/Clients'));
const NotificationSettings = safeLazy(() => import('./pages/NotificationSettings'));
const FinanceIntel = safeLazy(() => import('./pages/FinanceIntel'));
const CeoBrief = safeLazy(() => import('./pages/ceo/CeoBrief'));
const Ask = safeLazy(() => import('./pages/Ask'));
const SsoSettings = safeLazy(() => import('./pages/SsoSettings'));
const Reports = safeLazy(() => import('./pages/Reports'));
const Settings = safeLazy(() => import('./pages/Settings'));
const CeoQuarterReview = safeLazy(() => import('./pages/ceo/CeoQuarterReview'));
const EditsHistory = safeLazy(() => import('./pages/EditsHistory'));
const Trash = safeLazy(() => import('./pages/Trash'));
const Notifications = safeLazy(() => import('./pages/Notifications'));
const ActivityLogs = safeLazy(() => import('./pages/ActivityLogs'));
const Visits = safeLazy(() => import('./pages/Visits'));
const EmailAutomation = safeLazy(() => import('./pages/EmailAutomation'));
const ClientDetails = safeLazy(() => import('./pages/ClientDetails'));
const Pricing = safeLazy(() => import('./pages/Pricing'));
const Departments = safeLazy(() => import('./pages/Departments'));
const UserManagement = safeLazy(() => import('./pages/UserManagement'));
const DepartmentAnalytics = safeLazy(() => import('./pages/DepartmentAnalytics'));
const QuotationResponse = safeLazy(() => import('./pages/QuotationResponse'));
const QuotationsPage = safeLazy(() => import('./pages/QuotationsPage'));
const SetPassword = safeLazy(() => import('./pages/SetPassword'));
const Billing = safeLazy(() => import('./pages/Billing'));
const ClientPortal = safeLazy(() => import('./pages/ClientPortal'));
const MasterDashboard = safeLazy(() => import('./pages/master/MasterDashboard'));
const NotificationChannels = safeLazy(() => import('./pages/NotificationChannels'));
const ThemeChangerStudio = safeLazy(() => import('./components/themeChanger/ThemeChangerStudio'));

// CEO Executive Pages
const CeoLayout = safeLazy(() => import('./components/ceo/CeoLayout'));
const InfraLayout = safeLazy(() => import('./components/infra/InfraLayout'));
const InfraDashboard = safeLazy(() => import('./pages/infra/InfraDashboard'));
const InfraRenewals = safeLazy(() => import('./pages/infra/InfraRenewals'));
const CeoDashboard = safeLazy(() => import('./pages/ceo/CeoDashboard'));
const CeoCompanyPerformance = safeLazy(() => import('./pages/ceo/CeoCompanyPerformance'));
const CeoDepartments = safeLazy(() => import('./pages/ceo/CeoDepartments'));

const CeoServices = safeLazy(() => import('./pages/ceo/CeoServices'));
const CeoVendors = safeLazy(() => import('./pages/ceo/CeoVendors'));
const CeoRenewals = safeLazy(() => import('./pages/ceo/CeoRenewals'));
const CeoTrends = safeLazy(() => import('./pages/ceo/CeoTrends'));
const CeoForecastOutlook = safeLazy(() => import('./pages/ceo/CeoForecastOutlook'));
const CeoRiskAttention = safeLazy(() => import('./pages/ceo/CeoRiskAttention'));
const CeoReports = safeLazy(() => import('./pages/ceo/CeoReports'));
const CeoHealthDetail = safeLazy(() => import('./pages/ceo/CeoHealthDetail'));

const PageLoader = () => (
  <div className="min-h-[60vh] w-full flex items-center justify-center">
    <div className="flex flex-col items-center gap-3">
      <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-500"></div>
      <span className="text-xs font-medium text-surface-400">Loading...</span>
    </div>
  </div>
);

const AuthStatus = () => {
  const { loading, restoreSession } = useAuth();
  if (loading) return <PageLoader />;
  return (
    <div className="min-h-[60vh] flex flex-col gap-3 items-center justify-center" role="alert">
      <p>Could not restore your session. Please try again.</p>
      <button type="button" className="btn-primary" onClick={restoreSession}>Retry</button>
    </div>
  );
};

const MasterRoute = ({ children }) => {
  const { user, loading, restoreError } = useAuth();
  if (loading || restoreError) return <AuthStatus />;
  const activeUser = user || (() => {
    try {
      const s = sessionStorage.getItem('master_user');
      return s ? JSON.parse(s) : null;
    } catch (_) { return null; }
  })();
  if (!activeUser) return <Navigate to="/login" replace />;
  if (activeUser.role !== 'master_admin' && activeUser.role !== 'master') return <Navigate to="/" replace />;
  return children;
};

/** The Infra Manager sees exactly two screens: Dashboard (/) and Renewals (/renewals). Any other URL goes home. */
const InfraShell = () => {
  const { pathname } = useLocation();
  if (pathname === '/') return <InfraLayout><InfraDashboard /></InfraLayout>;
  if (pathname === '/renewals') return <InfraLayout><InfraRenewals /></InfraLayout>;
  if (pathname === '/settings') return <InfraLayout><Settings /></InfraLayout>;
  if (pathname === '/support') return <Navigate to="/settings?tab=support" replace />;
  return <Navigate to="/" replace />;
};

const ProtectedRoute = ({ children }) => {
  const { user, loading, restoreError } = useAuth();
  if (loading || restoreError) return <AuthStatus />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'master_admin' || user.role === 'master') return <Navigate to="/master/dashboard" replace />;
  if (user.role === 'ceo') return <Navigate to="/ceo/dashboard" replace />;
  if (user.role === 'infra_manager') return <InfraShell />;
  return <Layout>{children}</Layout>;
};

const AdminRoute = ({ children }) => {
  const { user, loading, restoreError } = useAuth();
  if (loading || restoreError) return <AuthStatus />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role === 'master_admin' || user.role === 'master') return <Navigate to="/master/dashboard" replace />;
  if (user.role === 'ceo') return <Navigate to="/ceo/dashboard" replace />;
  if (user.role === 'infra_manager') return <Navigate to="/" replace />;
  if (user.role !== 'super_admin' && user.role !== 'dept_admin') return <Navigate to="/" replace />;
  return <Layout>{children}</Layout>;
};

const CeoRoute = ({ children }) => {
  const { user, loading, restoreError } = useAuth();
  if (loading || restoreError) return <AuthStatus />;
  if (!user) return <Navigate to="/login" replace />;
  if (user.role !== 'ceo' && user.role !== 'super_admin') return <Navigate to="/" replace />;
  return <CeoLayout>{children}</CeoLayout>;
};

function AppRoutes() {
  const { pathname } = useLocation();
  return (
    <ErrorBoundary resetKey={pathname} fallback={<PageLoadError />}>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/login/demo" element={<Login isDemo={true} />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/register" element={<Navigate to="/signup" replace />} />
          <Route path="/set-password" element={<SetPassword />} />
          <Route path="/reset-password" element={<SetPassword />} />
          <Route path="/quotation-response" element={<QuotationResponse />} />
          <Route path="/portal/:token" element={<ClientPortal />} />
          {/* Master Platform Operator Routes */}
          <Route path="/master" element={<Navigate to="/master/dashboard" replace />} />
          <Route path="/master/dashboard" element={<MasterRoute><MasterDashboard /></MasterRoute>} />
          <Route path="/master/settings" element={<MasterRoute><MasterDashboard initialTab="settings" /></MasterRoute>} />
          
          {/* CEO Executive Intelligence Cockpit Routes */}
          <Route path="/ceo" element={<Navigate to="/ceo/dashboard" replace />} />
          <Route path="/ceo/brief" element={<CeoRoute><CeoBrief /></CeoRoute>} />
          <Route path="/ceo/compare" element={<CeoRoute><CeoQuarterReview /></CeoRoute>} />
          <Route path="/ceo/dashboard" element={<CeoRoute><CeoDashboard /></CeoRoute>} />
          <Route path="/ceo/performance" element={<CeoRoute><CeoCompanyPerformance /></CeoRoute>} />
          <Route path="/ceo/departments" element={<CeoRoute><CeoDepartments /></CeoRoute>} />
          <Route path="/ceo/products" element={<Navigate to="/ceo/services" replace />} />
          <Route path="/ceo/services" element={<CeoRoute><CeoServices /></CeoRoute>} />
          <Route path="/ceo/vendors" element={<CeoRoute><CeoVendors /></CeoRoute>} />
          <Route path="/ceo/renewals" element={<CeoRoute><CeoRenewals /></CeoRoute>} />
          <Route path="/ceo/trends" element={<CeoRoute><CeoTrends /></CeoRoute>} />
          <Route path="/ceo/forecast" element={<CeoRoute><CeoForecastOutlook /></CeoRoute>} />
          <Route path="/ceo/attention" element={<CeoRoute><CeoRiskAttention /></CeoRoute>} />
          <Route path="/ceo/reports" element={<CeoRoute><CeoReports /></CeoRoute>} />
          <Route path="/ceo/settings" element={<CeoRoute><Settings /></CeoRoute>} />
          <Route path="/ceo/support" element={<Navigate to="/ceo/settings?tab=support" replace />} />
          <Route path="/ceo/health" element={<CeoRoute><CeoHealthDetail /></CeoRoute>} />

          {/* Operational Protected Routes */}
          <Route path="/" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
          <Route path="/renewals" element={<ProtectedRoute><RenewalsList /></ProtectedRoute>} />
          <Route path="/integrations" element={<AdminRoute><IntegrationHub /></AdminRoute>} />
          <Route path="/clients" element={<ProtectedRoute><Clients /></ProtectedRoute>} />
          <Route path="/notification-settings" element={<ProtectedRoute><NotificationSettings /></ProtectedRoute>} />
          <Route path="/finance-intel" element={<AdminRoute><FinanceIntel /></AdminRoute>} />
          <Route path="/ask" element={<ProtectedRoute><Ask /></ProtectedRoute>} />
          <Route path="/sso" element={<AdminRoute><SsoSettings /></AdminRoute>} />
          <Route path="/onboarding" element={<AdminRoute><Onboarding /></AdminRoute>} />
          <Route path="/setup" element={<AdminRoute><BusinessSetup /></AdminRoute>} />
          <Route path="/intelligence" element={<ProtectedRoute><Intelligence /></ProtectedRoute>} />
          <Route path="/renewals/:id" element={<ProtectedRoute><ClientDetails /></ProtectedRoute>} />
          <Route path="/reports" element={<ProtectedRoute><Reports /></ProtectedRoute>} />
          <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
          <Route path="/theme-changer" element={<ProtectedRoute><ThemeChangerStudio /></ProtectedRoute>} />
          <Route path="/sintonia" element={<Navigate to="/theme-changer" replace />} />
          <Route path="/support" element={<Navigate to="/settings?tab=support" replace />} />
          <Route path="/edits-history" element={<ProtectedRoute><EditsHistory /></ProtectedRoute>} />
          <Route path="/trash" element={<AdminRoute><Trash /></AdminRoute>} />
          <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
          <Route path="/activity-logs" element={<AdminRoute><ActivityLogs /></AdminRoute>} />
          <Route path="/visits" element={<ProtectedRoute><Visits /></ProtectedRoute>} />
          <Route path="/automation" element={<ProtectedRoute><EmailAutomation /></ProtectedRoute>} />
          <Route path="/channels" element={<AdminRoute><NotificationChannels /></AdminRoute>} />
          <Route path="/pricing" element={<ProtectedRoute><Pricing /></ProtectedRoute>} />
          <Route path="/billing" element={<AdminRoute><Billing /></AdminRoute>} />
          <Route path="/quotations" element={<ProtectedRoute><QuotationsPage /></ProtectedRoute>} />
          <Route path="/approval-inbox" element={<Navigate to="/" replace />} />
          <Route path="/agent-health" element={<Navigate to="/" replace />} />
          
          <Route path="/analytics" element={<AdminRoute><DepartmentAnalytics /></AdminRoute>} />
          <Route path="/admin/users" element={<AdminRoute><UserManagement /></AdminRoute>} />
          <Route path="/admin/departments" element={<AdminRoute><Departments /></AdminRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

export default function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <RemiChatProvider>
        <AppRoutes />
      </RemiChatProvider>
    </Router>
  );
}
