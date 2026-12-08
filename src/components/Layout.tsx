import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BookOpen,
  CalendarClock,
  ChevronRight,
  ClipboardList,
  Clock,
  Compass,
  CreditCard,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Pill,
  Search,
  ShieldAlert,
  Smartphone,
  Stethoscope,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { api } from '../services/api';
import type { BreakGlassGrant, Role } from '../types/hmis';
import { BreakGlassModal } from './BreakGlassModal';
import { ConfirmDialog } from './ConfirmDialog';
import { DemoGuideDrawer } from './DemoGuideDrawer';
import { GlobalSearchModal } from './GlobalSearchModal';
import { PWAInstallButton } from './PWAInstallButton';

interface NavItem {
  to: string;
  label: string;
  roles: Role[];
  icon: React.ComponentType<{ className?: string }>;
}

const ALL_ROLES: Role[] = ['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE', 'PHARMACIST', 'BILLING'];

const NAV_ITEMS: NavItem[] = [
  { to: '/home', label: 'Home', roles: ALL_ROLES, icon: Home },
  { to: '/registration', label: 'Registration & UHID', roles: ['ADMIN', 'FRONT_DESK'], icon: UserPlus },
  { to: '/appointments', label: 'Appointments & Queue', roles: ['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE'], icon: CalendarClock },
  { to: '/vitals', label: 'Nurse Vitals', roles: ['NURSE', 'ADMIN'], icon: Activity },
  { to: '/opd', label: 'OPD Workbench', roles: ['DOCTOR'], icon: Stethoscope },
  { to: '/billing', label: 'Billing & GST', roles: ['ADMIN', 'BILLING'], icon: CreditCard },
  { to: '/pharmacy', label: 'Pharmacy (FEFO)', roles: ['ADMIN', 'PHARMACIST'], icon: Pill },
  { to: '/reports', label: 'Reports & Admin', roles: ['ADMIN'], icon: LayoutDashboard },
  { to: '/audit', label: 'Audit Log', roles: ['ADMIN'], icon: ClipboardList },
  { to: '/demo-phone', label: 'Supervisor Phone', roles: ['ADMIN'], icon: Smartphone },
  { to: '/demo-scenarios', label: 'Demo Scenarios', roles: ALL_ROLES, icon: Compass },
];

const ROUTE_TITLES: Record<string, string> = {
  '/home': 'Home',
  '/registration': 'Patient Registration & UHID',
  '/appointments': 'OPD Appointments & Queue',
  '/vitals': 'Nurse Triage & Vitals',
  '/opd': 'OPD Doctor Workbench',
  '/billing': 'Consolidated Billing & GST',
  '/pharmacy': 'Pharmacy Dispensing & Schedule H1',
  '/reports': 'Executive Dashboard & Admin Masters',
  '/audit': 'Patient Data Audit Log',
  '/demo-phone': 'Demo Supervisor Phone',
  '/demo-scenarios': 'Guided Demo Scenarios',
};

const IDLE_WARNING_MS = 14 * 60 * 1000; // Warn at 14 min
const IDLE_SIGNOUT_MS = 15 * 60 * 1000; // Auto sign out at 15 min

export function DemoBanner() {
  return (
    <div
      role="banner"
      className="no-print sticky top-0 z-40 w-full border-b border-amber-400 bg-amber-100 px-4 py-1.5 text-center text-xs font-bold tracking-wide text-slate-950"
    >
      Demo only: do not enter real patient data
    </div>
  );
}

function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, signOut } = useAuth();
  const {
    isOnline,
    simulatedOffline,
    setSimulatedOffline,
    pendingCount,
    pendingItems,
    syncing,
    lastSyncMessage,
    syncNow,
    clearOutbox,
  } = useOfflineSync();
  const [breakGlassOpen, setBreakGlassOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [activeGrants, setActiveGrants] = useState<BreakGlassGrant[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [offlinePanelOpen, setOfflinePanelOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);
  const [idleWarningOpen, setIdleWarningOpen] = useState(false);
  const [idleRemainingSec, setIdleRemainingSec] = useState(60);

  const lastActivityRef = useRef<number>(Date.now());
  const navigate = useNavigate();
  const location = useLocation();

  const visibleNav = user ? NAV_ITEMS.filter((item) => item.roles.includes(user.role)) : [];
  const basePath = `/${location.pathname.split('/')[1] || 'home'}`;
  const pageTitle = ROUTE_TITLES[basePath] ?? 'Sunrise Care Hospital HMIS';

  const executeSignOut = useCallback(async () => {
    setSignOutConfirmOpen(false);
    setIdleWarningOpen(false);
    await clearOutbox();
    await signOut();
    navigate('/login');
  }, [clearOutbox, signOut, navigate]);

  const handleSignOutClick = async () => {
    if (pendingCount > 0) {
      setSignOutConfirmOpen(true);
      return;
    }
    await executeSignOut();
  };

  // Global Ctrl+K / Cmd+K search shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 15-minute idle session timeout warning
  useEffect(() => {
    if (!user) return;
    const bumpActivity = () => {
      if (!idleWarningOpen) {
        lastActivityRef.current = Date.now();
      }
    };
    const events = ['mousedown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, bumpActivity, { passive: true }));

    const timer = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityRef.current;
      if (elapsed >= IDLE_SIGNOUT_MS) {
        executeSignOut();
      } else if (elapsed >= IDLE_WARNING_MS) {
        setIdleWarningOpen(true);
        setIdleRemainingSec(Math.max(1, Math.ceil((IDLE_SIGNOUT_MS - elapsed) / 1000)));
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bumpActivity));
      window.clearInterval(timer);
    };
  }, [user, idleWarningOpen, executeSignOut]);

  const refreshActiveGrants = useCallback(async () => {
    if (!user || (user.role !== 'DOCTOR' && user.role !== 'NURSE')) {
      setActiveGrants([]);
      return;
    }
    try {
      const grants = await api.listActiveBreakGlassGrants();
      setActiveGrants(grants);
    } catch {
      setActiveGrants([]);
    }
  }, [user]);

  useEffect(() => {
    refreshActiveGrants();
  }, [refreshActiveGrants, location.pathname]);

  useEffect(() => {
    if (activeGrants.length === 0) return;
    const timer = window.setInterval(() => {
      const current = Date.now();
      setNowTick(current);
      if (activeGrants.some((g) => new Date(g.expiresAt).getTime() <= current)) {
        refreshActiveGrants();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [activeGrants, refreshActiveGrants]);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <DemoBanner />

      <div className="flex flex-1">
        {/* Desktop Sidebar */}
        <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
          <div className="border-b border-slate-200 px-5 py-4">
            <Link
              to="/home"
              className="block font-display text-base font-bold tracking-tight text-teal-900"
            >
              Sunrise Care Hospital
            </Link>
            <div className="mt-0.5 text-xs text-slate-600">50-Bed Clinical HMIS</div>
          </div>

          <nav className="flex-1 space-y-1 px-3 py-4" aria-label="Primary navigation">
            {visibleNav.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-teal-50 font-semibold text-teal-900'
                        : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </nav>

          <div className="space-y-3 border-t border-slate-200 p-4">
            {/* Offline Demo Mode Toggle & Encrypted Queue */}
            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-800">
                  {isOnline ? 'Network: Online' : `Offline · ${pendingCount} waiting`}
                </span>
                {pendingCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setOfflinePanelOpen((v) => !v)}
                    className="font-semibold text-teal-800 underline"
                  >
                    {offlinePanelOpen ? 'Hide' : 'Queue'}
                  </button>
                )}
              </div>
              <label className="flex min-h-[36px] cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="checkbox"
                  checked={simulatedOffline}
                  onChange={(e) => setSimulatedOffline(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-400"
                />
                Simulate offline counter
              </label>
              {offlinePanelOpen && pendingItems.length > 0 && (
                <div className="space-y-1 border-t border-slate-200 pt-2 text-xs text-slate-700">
                  <div className="font-semibold text-slate-900">Encrypted Outbox</div>
                  {pendingItems.map((item) => (
                    <div
                      key={item.operationId}
                      className="flex items-center justify-between font-mono text-[11px] tabular-nums"
                    >
                      <span>{item.type === 'REGISTER_PATIENT' ? 'Registration' : 'Invoice'}</span>
                      <span className="text-slate-500">
                        {new Date(item.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {pendingCount > 0 && isOnline && (
                <button
                  type="button"
                  onClick={syncNow}
                  disabled={syncing}
                  className="min-h-[40px] w-full rounded-md bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-900"
                >
                  {syncing ? 'Syncing...' : `Sync ${pendingCount} waiting`}
                </button>
              )}
            </div>

            <PWAInstallButton />
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/50"
              onClick={() => setMobileNavOpen(false)}
            />
            <div className="relative flex w-72 max-w-full flex-col bg-white p-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <span className="font-display text-base font-bold text-teal-900">
                  Sunrise Care Hospital
                </span>
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation"
                  className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-700 hover:bg-slate-100"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="mt-3 flex-1 space-y-1 overflow-y-auto">
                {visibleNav.map((item) => {
                  const Icon = item.icon;
                  return (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileNavOpen(false)}
                      className={({ isActive }) =>
                        `flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-2.5 text-sm font-medium ${
                          isActive ? 'bg-teal-50 font-semibold text-teal-900' : 'text-slate-700'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                      {item.label}
                    </NavLink>
                  );
                })}
              </nav>
              <div className="space-y-2 border-t border-slate-200 pt-3">
                <label className="flex min-h-[40px] cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={simulatedOffline}
                    onChange={(e) => setSimulatedOffline(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400"
                  />
                  Simulate offline counter
                </label>
                <PWAInstallButton />
                {user && (
                  <button
                    type="button"
                    onClick={handleSignOutClick}
                    className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 py-2 text-sm font-semibold text-slate-800"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    Sign Out ({user.role.replace('_', ' ')})
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Persistent Top Bar */}
          <header className="no-print flex min-h-[60px] flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2 lg:px-6">
            <div className="flex min-w-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open menu"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              {/* Breadcrumbs */}
              <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
                <Link to="/home" className="font-medium text-slate-500 hover:text-teal-900">
                  Home
                </Link>
                {basePath !== '/home' && (
                  <>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <span className="truncate font-bold text-slate-900">{pageTitle}</span>
                  </>
                )}
              </nav>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
              >
                <Search className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Search patients</span>
                <kbd className="hidden rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-600 md:inline">
                  Ctrl+K
                </kbd>
              </button>

              <button
                type="button"
                onClick={() => setGuideOpen(true)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 hover:bg-teal-100"
              >
                <BookOpen className="h-4 w-4" aria-hidden="true" />
                <span>Demo guide</span>
              </button>

              {(!isOnline || pendingCount > 0) && (
                <button
                  type="button"
                  onClick={() => (isOnline ? syncNow() : setOfflinePanelOpen((v) => !v))}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950 whitespace-nowrap"
                >
                  <WifiOff className="h-4 w-4" aria-hidden="true" />
                  {!isOnline
                    ? `Offline (${pendingCount})`
                    : syncing
                      ? 'Syncing...'
                      : `Sync ${pendingCount}`}
                </button>
              )}

              <Link
                to="/lobby"
                target="_blank"
                className="hidden min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap md:inline-flex"
              >
                <Monitor className="h-4 w-4" aria-hidden="true" />
                Lobby
              </Link>

              {user && (user.role === 'DOCTOR' || user.role === 'NURSE') && (
                <button
                  type="button"
                  onClick={() => setBreakGlassOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-red-700 px-3 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
                >
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  Break-Glass
                </button>
              )}

              {user && (
                <div className="flex items-center gap-2 border-l border-slate-200 pl-2">
                  <div className="hidden text-right xl:block">
                    <div className="text-xs font-bold text-slate-900">{user.fullName}</div>
                    <div className="text-[11px] font-medium text-slate-600">
                      {user.role.replace('_', ' ')}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOutClick}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                    title="Sign out"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span className="hidden sm:inline">Sign out</span>
                  </button>
                </div>
              )}
            </div>
          </header>

          {/* Active Break-Glass 30-Minute Countdown Timer Banner */}
          {activeGrants.length > 0 && (
            <div
              role="status"
              className="no-print border-b border-red-300 bg-red-50 px-6 py-2.5 text-xs text-red-950"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold">
                  <Clock className="h-4 w-4 text-red-700" aria-hidden="true" />
                  <span>Emergency Break-Glass Access Active (Audited):</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeGrants.map((g) => {
                    const remainingMs = new Date(g.expiresAt).getTime() - nowTick;
                    return (
                      <span
                        key={g.id}
                        className="rounded-md border border-red-300 bg-white px-2.5 py-1 font-mono font-bold text-red-900 tabular-nums"
                      >
                        {g.patientUhid} · expires in {formatCountdown(remainingMs)}
                      </span>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {lastSyncMessage && (
            <div className="no-print border-b border-teal-200 bg-teal-50 px-6 py-2 text-xs font-medium text-teal-900">
              {lastSyncMessage}
            </div>
          )}

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">{children}</main>
        </div>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      <DemoGuideDrawer open={guideOpen} onClose={() => setGuideOpen(false)} />

      <BreakGlassModal
        open={breakGlassOpen}
        onClose={() => setBreakGlassOpen(false)}
        onGranted={(patient) => {
          refreshActiveGrants();
          if (user?.role === 'DOCTOR') navigate(`/opd/${patient.id}`);
          if (user?.role === 'NURSE') navigate(`/vitals?patientId=${patient.id}`);
        }}
      />

      {/* Sign out warning when offline encrypted outbox has unsynced items */}
      <ConfirmDialog
        open={signOutConfirmOpen}
        title="Unsynced Offline Changes Will Be Lost"
        description={`${pendingCount} unsynced change${pendingCount === 1 ? '' : 's'} will be lost because the encrypted offline outbox is cleared on sign-out for patient privacy. Sign out anyway?`}
        confirmLabel="Sign out anyway"
        cancelLabel="Stay signed in"
        variant="danger"
        onConfirm={executeSignOut}
        onCancel={() => setSignOutConfirmOpen(false)}
      />

      {/* 15-minute Idle Session Timeout Warning */}
      <ConfirmDialog
        open={idleWarningOpen}
        title="Session Timeout Warning"
        description={`For clinical privacy, your session will automatically sign out after 15 minutes of inactivity (${idleRemainingSec} seconds remaining).`}
        confirmLabel="Stay signed in"
        cancelLabel="Sign out now"
        variant="primary"
        onConfirm={() => {
          lastActivityRef.current = Date.now();
          setIdleWarningOpen(false);
        }}
        onCancel={executeSignOut}
      />
    </div>
  );
}
