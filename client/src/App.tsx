import { useEffect, useState, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { Permission, UserRole } from '@rcms/shared';
import { AuthProvider, useAuth } from './lib/auth.js';
import { LanguageProvider, useLang } from './lib/i18n.js';
import Layout from './components/Layout.js';
import { Spinner, Toasts, type ToastItem } from './components/ui.js';
import LoginPage from './pages/Login.js';
import DashboardPage from './pages/Dashboard.js';
import CourtsPage from './pages/Courts.js';
import UsersPage from './pages/Users.js';
import CasesPage from './pages/Cases.js';
import CaseDetailPage from './pages/CaseDetail.js';
import RegistrarReviewPage from './pages/RegistrarReview.js';
import JudicialAssignmentPage from './pages/JudicialAssignment.js';
import HearingsPage from './pages/Hearings.js';
import JudgmentsPage from './pages/Judgments.js';
import AppealsPage from './pages/Appeals.js';
import ArchivesPage from './pages/Archives.js';
import ReportsPage from './pages/Reports.js';
import AuditLogsPage from './pages/AuditLogs.js';
import SettingsPage from './pages/Settings.js';

function ToastHost() {
  const [items, setItems] = useState<ToastItem[]>([]);
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<ToastItem>).detail;
      setItems((prev) => [...prev.slice(-4), detail]);
    };
    window.addEventListener('rcms-toast', handler);
    return () => window.removeEventListener('rcms-toast', handler);
  }, []);
  return <Toasts items={items} dismiss={(id) => setItems((prev) => prev.filter((i) => i.id !== id))} />;
}

function AccessDenied() {
  const { t } = useLang();
  return (
    <div className="mx-auto max-w-xl py-16 text-center">
      <ShieldAlert className="mx-auto h-14 w-14 text-amber-600" />
      <h1 className="mt-4 font-display text-2xl font-bold text-navy-900">{t('accessDeniedTitle')}</h1>
      <p className="mt-2 text-sm leading-relaxed text-slate-600">{t('accessDeniedMessage')}</p>
    </div>
  );
}

function ProtectedRoute({ permission, roles, children }: { permission: Permission; roles?: UserRole[]; children: ReactNode }) {
  const { user, loading, can } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-ivory">
        <Spinner />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!can(permission)) return <AccessDenied />;
  if (roles && !roles.includes(user.role)) return <AccessDenied />;
  return <>{children}</>;
}

function PublicOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy-950">
        <Spinner />
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          <ToastHost />
          <Routes>
            <Route
              path="/login"
              element={
                <PublicOnly>
                  <LoginPage />
                </PublicOnly>
              }
            />
            <Route element={<Layout />}>
              <Route
                index
                element={
                  <ProtectedRoute permission="dashboard:view">
                    <DashboardPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/courts"
                element={
                  <ProtectedRoute permission="courts:view">
                    <CourtsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/users"
                element={
                  <ProtectedRoute permission="users:view">
                    <UsersPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cases"
                element={
                  <ProtectedRoute permission="cases:view">
                    <CasesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/cases/:id"
                element={
                  <ProtectedRoute permission="cases:view">
                    <CaseDetailPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/review"
                element={
                  <ProtectedRoute permission="cases:update" roles={['court_clerk', 'court_admin', 'chief_justice']}>
                    <RegistrarReviewPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/assignments"
                element={
                  <ProtectedRoute permission="cases:update" roles={['court_admin', 'chief_justice']}>
                    <JudicialAssignmentPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/hearings"
                element={
                  <ProtectedRoute permission="hearings:view">
                    <HearingsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/judgments"
                element={
                  <ProtectedRoute permission="judgments:view">
                    <JudgmentsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/appeals"
                element={
                  <ProtectedRoute permission="appeals:view">
                    <AppealsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/archives"
                element={
                  <ProtectedRoute permission="archives:view">
                    <ArchivesPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/reports"
                element={
                  <ProtectedRoute permission="reports:view">
                    <ReportsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/audit-logs"
                element={
                  <ProtectedRoute permission="audit:view">
                    <AuditLogsPage />
                  </ProtectedRoute>
                }
              />
              <Route
                path="/settings"
                element={
                  <ProtectedRoute permission="settings:view">
                    <SettingsPage />
                  </ProtectedRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  );
}
