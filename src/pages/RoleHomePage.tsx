import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  CalendarClock,
  ClipboardList,
  Compass,
  CreditCard,
  LayoutDashboard,
  Monitor,
  Pill,
  ShieldAlert,
  Smartphone,
  Stethoscope,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import type { Role } from '../types/hmis';

interface TaskCard {
  to: string;
  title: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  external?: boolean;
}

const ROLE_TASKS: Record<Role, TaskCard[]> = {
  FRONT_DESK: [
    {
      to: '/registration',
      title: 'Register New Patient',
      description: 'Generate UHID, check duplicates, capture consent, or create Unknown Emergency record.',
      icon: UserPlus,
    },
    {
      to: '/appointments',
      title: 'Appointments & Walk-In Queue',
      description: 'Book doctor slots, issue sequential tokens, and manage waiting patients.',
      icon: CalendarClock,
    },
    {
      to: '/lobby',
      title: 'Open Lobby Queue Screen',
      description: 'Full-screen waiting room display with Now Serving and Next tokens.',
      icon: Monitor,
      external: true,
    },
    {
      to: '/demo-scenarios',
      title: 'Guided Demo Scenarios',
      description: 'Try duplicate detection, family mobile check, and emergency merge.',
      icon: Compass,
    },
  ],
  DOCTOR: [
    {
      to: '/opd',
      title: 'Open OPD Workbench',
      description: 'Consult assigned patients, write specialty notes, and print multi-language prescriptions.',
      icon: Stethoscope,
    },
    {
      to: '/appointments',
      title: 'My Queue & Appointments',
      description: 'Call next waiting patient, track wait times, or mark no-shows.',
      icon: CalendarClock,
    },
    {
      to: '/demo-scenarios',
      title: 'Guided Clinical Scenarios',
      description: 'Test allergy alerts, warfarin-aspirin interaction, ANC & paediatric growth charts.',
      icon: Compass,
    },
  ],
  NURSE: [
    {
      to: '/vitals',
      title: 'Record Patient Vitals',
      description: 'Capture BP, pulse, SpO2, temperature, and weight with automatic abnormal flags.',
      icon: Activity,
    },
    {
      to: '/appointments',
      title: 'OPD Queue Overview',
      description: 'View waiting patients and check consultant room readiness.',
      icon: CalendarClock,
    },
    {
      to: '/demo-scenarios',
      title: 'Emergency Break-Glass Demo',
      description: 'Practice emergency access to an unassigned patient and 30-minute audit expiry.',
      icon: ShieldAlert,
    },
  ],
  PHARMACIST: [
    {
      to: '/pharmacy',
      title: 'Dispense Medicine (FEFO)',
      description: 'Allocate earliest non-expired batch, verify Schedule H/H1 prescriptions, print H1 register.',
      icon: Pill,
    },
    {
      to: '/demo-scenarios',
      title: 'Pharmacy Compliance Scenarios',
      description: 'Test expired batch block, FEFO multi-batch split, Schedule H1 & Schedule X.',
      icon: Compass,
    },
  ],
  BILLING: [
    {
      to: '/billing',
      title: 'Create GST Invoice & Collect Payment',
      description: 'Auto-split room rent > ₹5,000 (5% INV-RM) and canteen (5% INV-CN), record Cash/UPI.',
      icon: CreditCard,
    },
    {
      to: '/demo-scenarios',
      title: 'Billing, OTP & Credit Note Scenarios',
      description: 'Test mixed GST rates, supervisor OTP discounts, proportional Credit Notes, and offline billing.',
      icon: Compass,
    },
  ],
  ADMIN: [
    {
      to: '/reports',
      title: 'Dashboard, Masters & Break-Glass Reviews',
      description: 'Monitor KPIs, review emergency access grants, edit tariffs/GST rules, or reset demo data.',
      icon: LayoutDashboard,
    },
    {
      to: '/audit',
      title: 'Patient Data Audit Log',
      description: 'Filter every read, write, merge, and export event; download PII-safe CSV.',
      icon: ClipboardList,
    },
    {
      to: '/demo-phone',
      title: 'Demo Supervisor Phone',
      description: 'Read live out-of-band 6-digit OTP codes for billing discount overrides.',
      icon: Smartphone,
    },
    {
      to: '/registration',
      title: 'Registration & Duplicate Merge',
      description: 'Review and merge duplicate or Unknown Emergency patient records.',
      icon: UserPlus,
    },
    {
      to: '/demo-scenarios',
      title: 'All 11 Demo Scenarios',
      description: 'Launch any pre-configured clinical, billing, pharmacy, or security walkthrough.',
      icon: Compass,
    },
  ],
};

interface TodayStat {
  label: string;
  value: string;
  hint: string;
  tone?: 'default' | 'alert' | 'good';
}

export function RoleHomePage() {
  const { user } = useAuth();
  const [stats, setStats] = useState<TodayStat[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    let active = true;

    const loadSummary = async () => {
      setLoading(true);
      try {
        const today = new Date().toISOString().slice(0, 10);
        if (user.role === 'FRONT_DESK') {
          const appts = await api.listAppointments(today);
          const waiting = appts.filter((a) => a.status === 'WAITING').length;
          const remaining = appts.filter(
            (a) => a.status === 'WAITING' || a.status === 'IN_CONSULTATION'
          ).length;
          const walkIns = appts.filter((a) => a.isWalkIn).length;
          if (active) {
            setStats([
              { label: 'Patients Waiting Now', value: String(waiting), hint: 'Across all OPD doctors' },
              { label: 'Appointments Remaining', value: String(remaining), hint: 'Waiting or in consultation today' },
              { label: 'Walk-In Tokens Today', value: String(walkIns), hint: 'Sequential per doctor' },
            ]);
          }
        } else if (user.role === 'DOCTOR') {
          const appts = (await api.listAppointments(today)).filter((a) => a.doctorId === user.id);
          const waiting = appts.filter((a) => a.status === 'WAITING').length;
          const inConsult = appts.filter((a) => a.status === 'IN_CONSULTATION').length;
          const completed = appts.filter((a) => a.status === 'COMPLETED').length;
          if (active) {
            setStats([
              { label: 'Waiting in Your Queue', value: String(waiting), hint: 'Ready for consultation' },
              { label: 'Currently in Consultation', value: String(inConsult), hint: 'Active OPD visit' },
              { label: 'Completed Today', value: String(completed), hint: 'Signed & closed visits', tone: 'good' },
            ]);
          }
        } else if (user.role === 'NURSE') {
          const [patients, grants, appts] = await Promise.all([
            api.searchPatients(''),
            api.listActiveBreakGlassGrants(),
            api.listAppointments(today),
          ]);
          const waiting = appts.filter((a) => a.status === 'WAITING').length;
          if (active) {
            setStats([
              { label: 'Assigned Patients', value: String(patients.length), hint: 'In your triage scope' },
              { label: 'OPD Patients Waiting', value: String(waiting), hint: 'Check vitals before consult' },
              {
                label: 'Active Break-Glass Grants',
                value: String(grants.length),
                hint: '30-minute audited emergency access',
                tone: grants.length > 0 ? 'alert' : 'default',
              },
            ]);
          }
        } else if (user.role === 'PHARMACIST') {
          const [alerts, h1] = await Promise.all([
            api.getExpiryAlerts(),
            api.listScheduleH1Register(),
          ]);
          const expired = alerts.filter((a) => a.bucket === 'EXPIRED').length;
          const soon = alerts.filter((a) => a.bucket === 'DAYS_7' || a.bucket === 'DAYS_30').length;
          if (active) {
            setStats([
              {
                label: 'Expired Batches (Blocked)',
                value: String(expired),
                hint: 'Quarantined from FEFO counter',
                tone: expired > 0 ? 'alert' : 'default',
              },
              {
                label: 'Expiring Within 30 Days',
                value: String(soon),
                hint: 'Prioritised by FEFO allocation',
                tone: soon > 0 ? 'alert' : 'default',
              },
              {
                label: 'Schedule H1 Register Entries',
                value: String(h1.length),
                hint: 'Printable statutory register',
              },
            ]);
          }
        } else if (user.role === 'BILLING') {
          const [shiftRep, invoices] = await Promise.all([
            api.getShiftCashReport(),
            api.listInvoices(),
          ]);
          const todayTotal =
            shiftRep.MORNING.total + shiftRep.EVENING.total + shiftRep.NIGHT.total;
          const todayCount =
            shiftRep.MORNING.count + shiftRep.EVENING.count + shiftRep.NIGHT.count;
          if (active) {
            setStats([
              {
                label: "Today's Collection",
                value: `₹${Math.round(todayTotal).toLocaleString('en-IN')}`,
                hint: `${todayCount} cash/UPI receipt(s) recorded`,
                tone: 'good',
              },
              {
                label: 'Saved Invoices in Ledger',
                value: String(invoices.length),
                hint: 'Immutable GST multi-series bills',
              },
              {
                label: 'Your Discount Cap',
                value: `${user.discountCapPercent}%`,
                hint: 'Higher discounts require Supervisor OTP',
              },
            ]);
          }
        } else if (user.role === 'ADMIN') {
          const [metrics, reviews] = await Promise.all([
            api.getDashboardMetrics(),
            api.listBreakGlassReviews(),
          ]);
          const pendingReviews = reviews.filter((r) => !r.reviewedAt).length;
          const criticalStock =
            metrics.expiringBatches.expired +
            metrics.expiringBatches.within7d +
            metrics.expiringBatches.within30d;
          if (active) {
            setStats([
              {
                label: "Today's OPD Footfall",
                value: String(metrics.dailyFootfall),
                hint: `Avg wait ${metrics.avgWaitingMinutes} min`,
              },
              {
                label: 'Pending Break-Glass Reviews',
                value: String(pendingReviews),
                hint: 'Requires Admin governance note',
                tone: pendingReviews > 0 ? 'alert' : 'good',
              },
              {
                label: 'Critical Expiry Alerts',
                value: String(criticalStock),
                hint: 'Expired or < 30 days in pharmacy',
                tone: criticalStock > 0 ? 'alert' : 'default',
              },
            ]);
          }
        }
      } catch {
        if (active) setStats([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    loadSummary();
    return () => {
      active = false;
    };
  }, [user]);

  if (!user) return null;

  const tasks = ROLE_TASKS[user.role];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-teal-200 bg-white p-6">
        <div className="text-xs font-semibold uppercase tracking-wider text-teal-800">
          {user.role.replace('_', ' ')} Workspace
          {user.specialty ? ` · ${user.specialty.replace('_', ' ')}` : ''}
        </div>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          Welcome, {user.fullName}
        </h1>
        <p className="mt-1 text-base text-slate-600">
          Choose a task below to begin, or press <kbd className="rounded border border-slate-300 bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-800">Ctrl+K</kbd> to search any patient.
        </p>

        {/* Live Today Summary */}
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          {loading
            ? [0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-xl border border-slate-200 bg-slate-50"
                />
              ))
            : stats.map((s) => (
                <div
                  key={s.label}
                  className={`rounded-xl border p-4 ${
                    s.tone === 'alert'
                      ? 'border-red-200 bg-red-50/70'
                      : s.tone === 'good'
                        ? 'border-emerald-200 bg-emerald-50/60'
                        : 'border-slate-200 bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-600">{s.label}</div>
                  <div
                    className={`mt-1 font-mono text-3xl font-bold tabular-nums ${
                      s.tone === 'alert'
                        ? 'text-red-800'
                        : s.tone === 'good'
                          ? 'text-emerald-900'
                          : 'text-slate-900'
                    }`}
                  >
                    {s.value}
                  </div>
                  <div className="mt-1 text-xs text-slate-600">{s.hint}</div>
                </div>
              ))}
        </div>
      </div>

      {/* Role Task Launchers */}
      <div>
        <h2 className="mb-3 text-base font-bold text-slate-900">Quick Actions</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tasks.map((task) => {
            const Icon = task.icon;
            return (
              <Link
                key={task.to}
                to={task.to}
                target={task.external ? '_blank' : undefined}
                className="group flex min-h-[120px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 transition-all hover:border-teal-600 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-teal-700"
              >
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-50 text-teal-800 group-hover:bg-teal-800 group-hover:text-white">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-base font-bold text-slate-900 group-hover:text-teal-900">
                      {task.title}
                    </div>
                    <p className="mt-1 text-sm text-slate-600">{task.description}</p>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
export default RoleHomePage;
