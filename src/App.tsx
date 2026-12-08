import React, { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { OfflineProvider } from './hooks/useOfflineSync';
import { Layout } from './components/Layout';
import type { Role } from './types/hmis';

const LoginPage = lazy(() => import('./pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RoleHomePage = lazy(() =>
  import('./pages/RoleHomePage').then((m) => ({ default: m.RoleHomePage }))
);
const RegistrationPage = lazy(() =>
  import('./pages/RegistrationPage').then((m) => ({ default: m.RegistrationPage }))
);
const AppointmentsPage = lazy(() =>
  import('./pages/AppointmentsPage').then((m) => ({ default: m.AppointmentsPage }))
);
const LobbyDisplayPage = lazy(() =>
  import('./pages/LobbyDisplayPage').then((m) => ({ default: m.LobbyDisplayPage }))
);
const NurseVitalsPage = lazy(() =>
  import('./pages/NurseVitalsPage').then((m) => ({ default: m.NurseVitalsPage }))
);
const OpdWorkbenchPage = lazy(() =>
  import('./pages/OpdWorkbenchPage').then((m) => ({ default: m.OpdWorkbenchPage }))
);
const BillingPage = lazy(() =>
  import('./pages/BillingPage').then((m) => ({ default: m.BillingPage }))
);
const PharmacyPage = lazy(() =>
  import('./pages/PharmacyPage').then((m) => ({ default: m.PharmacyPage }))
);
const ReportsAdminPage = lazy(() =>
  import('./pages/ReportsAdminPage').then((m) => ({ default: m.ReportsAdminPage }))
);
const AuditLogPage = lazy(() =>
  import('./pages/AuditLogPage').then((m) => ({ default: m.AuditLogPage }))
);
const DemoPhonePage = lazy(() =>
  import('./pages/DemoPhonePage').then((m) => ({ default: m.DemoPhonePage }))
);
const DemoScenariosPage = lazy(() =>
  import('./pages/DemoScenariosPage').then((m) => ({ default: m.DemoScenariosPage }))
);

const ALL_ROLES: Role[] = ['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE', 'PHARMACIST', 'BILLING'];

function PageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center text-base font-medium text-slate-600">
      Loading clinical module...
    </div>
  );
}

function ProtectedRoute({
  allowedRoles,
  children,
}: {
  allowedRoles: Role[];
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (!allowedRoles.includes(user.role)) {
    return <Navigate to="/home" replace />;
  }
  return <Layout>{children}</Layout>;
}

function RootRedirect() {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to="/home" replace />;
}

export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <OfflineProvider>
          <BrowserRouter>
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/lobby" element={<LobbyDisplayPage />} />
                <Route path="/demo-scenarios" element={<DemoScenariosPage />} />

                <Route
                  path="/home"
                  element={
                    <ProtectedRoute allowedRoles={ALL_ROLES}>
                      <RoleHomePage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/registration"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN', 'FRONT_DESK']}>
                      <RegistrationPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/appointments"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE']}>
                      <AppointmentsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/vitals"
                  element={
                    <ProtectedRoute allowedRoles={['NURSE', 'ADMIN']}>
                      <NurseVitalsPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/opd"
                  element={
                    <ProtectedRoute allowedRoles={['DOCTOR']}>
                      <OpdWorkbenchPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/opd/:patientId"
                  element={
                    <ProtectedRoute allowedRoles={['DOCTOR']}>
                      <OpdWorkbenchPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/billing"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN', 'BILLING']}>
                      <BillingPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/pharmacy"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN', 'PHARMACIST']}>
                      <PharmacyPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/reports"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN']}>
                      <ReportsAdminPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/audit"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN']}>
                      <AuditLogPage />
                    </ProtectedRoute>
                  }
                />
                <Route
                  path="/demo-phone"
                  element={
                    <ProtectedRoute allowedRoles={['ADMIN']}>
                      <DemoPhonePage />
                    </ProtectedRoute>
                  }
                />

                <Route path="/" element={<RootRedirect />} />
                <Route path="*" element={<RootRedirect />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </OfflineProvider>
      </ToastProvider>
    </AuthProvider>
  );
}
