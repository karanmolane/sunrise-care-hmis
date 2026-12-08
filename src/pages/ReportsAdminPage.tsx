import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  CheckCircle2,
  Info,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Table2,
} from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import { ConfirmDialog } from '../components/ConfirmDialog';
import type {
  BreakGlassGrant,
  DashboardMetrics,
  Role,
  TariffCategory,
  TariffItem,
  TaxRule,
  UserAccount,
} from '../types/hmis';

type AdminTab =
  | 'DASHBOARD'
  | 'USERS'
  | 'TARIFFS'
  | 'TAX_RULES'
  | 'EMERGENCY_REVIEWS'
  | 'DEMO_DATA';

export function ReportsAdminPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as AdminTab | null) ?? 'DASHBOARD';

  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [metrics, setMetrics] = useState<DashboardMetrics | null>(null);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [chartView, setChartView] = useState<'CHART' | 'TABLE'>('CHART');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [tariffs, setTariffs] = useState<TariffItem[]>([]);
  const [taxRules, setTaxRules] = useState<TaxRule[]>([]);
  const [grants, setGrants] = useState<BreakGlassGrant[]>([]);
  const [lastResetAt, setLastResetAt] = useState('');
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});

  // New user form
  const [newUser, setNewUser] = useState({
    username: '',
    fullName: '',
    role: 'FRONT_DESK' as Role,
    discountCapPercent: 0,
  });

  // New tariff form
  const [newTariff, setNewTariff] = useState({
    code: '',
    name: '',
    category: 'PROCEDURE' as TariffCategory,
    hsnSac: '999312',
    baseRate: 500,
    unit: 'PER_UNIT' as TariffItem['unit'],
  });

  // New tax rule form
  const [newTaxRule, setNewTaxRule] = useState({
    name: '',
    category: 'CANTEEN' as TariffCategory,
    hsnSac: '996331',
    gstRatePercent: 5,
    validFrom: '2026-01-01',
    validTo: '2030-12-31',
  });

  const load = async () => {
    const [m, u, t, r, g, resetTs] = await Promise.all([
      api.getDashboardMetrics({ from: dateFrom || undefined, to: dateTo || undefined }),
      api.listUsers(),
      api.listTariffs(),
      api.listTaxRules(),
      api.listBreakGlassReviews(),
      api.getLastResetAt(),
    ]);
    setMetrics(m);
    setUsers(u);
    setTariffs(t);
    setTaxRules(r);
    setGrants(g);
    setLastResetAt(resetTs);
  };

  useEffect(() => {
    load();
  }, [dateFrom, dateTo]);

  useEffect(() => {
    const t = searchParams.get('tab') as AdminTab | null;
    if (t) setTab(t);
  }, [searchParams]);

  const addUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUser.username.trim() || !newUser.fullName.trim()) return;
    await api.upsertUser({ ...newUser, active: true });
    setNewUser({ username: '', fullName: '', role: 'FRONT_DESK', discountCapPercent: 0 });
    showToast({ type: 'success', title: 'User account saved', message: 'Recorded in audit log.' });
    load();
  };

  const toggleUserActive = async (u: UserAccount) => {
    await api.upsertUser({
      id: u.id,
      username: u.username,
      fullName: u.fullName,
      role: u.role,
      discountCapPercent: u.discountCapPercent,
      active: !u.active,
    });
    showToast({
      type: 'info',
      title: `Updated ${u.fullName}`,
      message: u.active ? 'Account disabled.' : 'Account enabled.',
    });
    load();
  };

  const addTariff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTariff.code.trim() || !newTariff.name.trim()) return;
    await api.upsertTariff({ ...newTariff, active: true });
    setNewTariff({
      code: '',
      name: '',
      category: 'PROCEDURE',
      hsnSac: '999312',
      baseRate: 500,
      unit: 'PER_UNIT',
    });
    showToast({ type: 'success', title: 'Tariff item added' });
    load();
  };

  const addTaxRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTaxRule.name.trim()) return;
    await api.upsertTaxRule(newTaxRule);
    setNewTaxRule({
      name: '',
      category: 'CANTEEN',
      hsnSac: '996331',
      gstRatePercent: 5,
      validFrom: '2026-01-01',
      validTo: '2030-12-31',
    });
    showToast({ type: 'success', title: 'Date-effective GST rule added' });
    load();
  };

  const markReviewed = async (grantId: string) => {
    try {
      const note = reviewNotes[grantId] ?? '';
      await api.reviewBreakGlassGrant(grantId, note);
      showToast({
        type: 'success',
        title: 'Break-Glass grant reviewed',
        message: 'Governance note saved and audited.',
      });
      setReviewNotes((prev) => {
        const next = { ...prev };
        delete next[grantId];
        return next;
      });
      load();
    } catch (e) {
      showToast({
        type: 'error',
        title: 'Review failed',
        message: e instanceof Error ? e.message : 'Enter a reviewer note (at least 5 characters).',
      });
    }
  };

  const confirmResetDemoData = async () => {
    setResetDialogOpen(false);
    try {
      const res = await api.resetDemoData();
      setLastResetAt(res.resetAt);
      showToast({
        type: 'success',
        title: 'Demo data reset to fresh synthetic baseline',
        message: 'All queues, expiry alerts, invoices, and scenarios are freshly seeded relative to today.',
      });
      load();
    } catch (e) {
      showToast({
        type: 'error',
        title: 'Reset failed',
        message: e instanceof Error ? e.message : 'Please try again.',
      });
    }
  };

  if (!metrics) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading clinical reports...</div>;
  }

  const revenueEntries = Object.entries(metrics.revenueByCategory).sort((a, b) => b[1] - a[1]);
  const totalRevenue = revenueEntries.reduce((s, [, v]) => s + v, 0);
  const maxRev = revenueEntries[0]?.[1] ?? 1;
  const unreviewedCount = grants.filter((g) => !g.reviewedAt).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Executive Dashboard &amp; Admin Masters</h1>
          <p className="text-sm text-slate-600">
            Hospital KPIs, Users, Tariffs, GST Rules, Emergency Break-Glass reviews, and Demo Data reset.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/demo-phone"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50"
          >
            <Smartphone className="h-4 w-4 text-teal-800" aria-hidden="true" />
            Supervisor Phone
          </Link>
        </div>
      </div>

      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-200/70 p-1.5">
        {(
          [
            ['DASHBOARD', 'Dashboard'],
            ['USERS', `Users (${users.length})`],
            ['TARIFFS', `Tariffs (${tariffs.length})`],
            ['TAX_RULES', `GST Rules (${taxRules.length})`],
            [
              'EMERGENCY_REVIEWS',
              `Emergency access reviews${unreviewedCount > 0 ? ` (${unreviewedCount})` : ''}`,
            ],
            ['DEMO_DATA', 'Demo data'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`min-h-[40px] rounded-lg px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
              tab === key ? 'bg-white text-teal-900 shadow-sm' : 'text-slate-700 hover:text-slate-950'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'DASHBOARD' && (
        <div className="space-y-6">
          {/* Date Range Picker */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="font-bold text-slate-800">Report Window:</span>
              <input
                type="date"
                aria-label="Report start date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-3 py-1 font-mono text-xs"
              />
              <span className="text-slate-500">to</span>
              <input
                type="date"
                aria-label="Report end date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-3 py-1 font-mono text-xs"
              />
              {(dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                  className="text-xs font-semibold text-teal-800 underline"
                >
                  Clear filter
                </button>
              )}
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
              <button
                type="button"
                onClick={() => setChartView('CHART')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-3 text-xs font-semibold ${
                  chartView === 'CHART' ? 'bg-white text-teal-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                Chart view
              </button>
              <button
                type="button"
                onClick={() => setChartView('TABLE')}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-md px-3 text-xs font-semibold ${
                  chartView === 'TABLE' ? 'bg-white text-teal-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                Table view
              </button>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div
              className="rounded-2xl border border-slate-200 bg-white p-5"
              title="Total scheduled and walk-in OPD patients checked in during today's date."
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Today&apos;s OPD Footfall</span>
                <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-900">
                {metrics.dailyFootfall}
              </div>
              <div className="mt-1 text-xs text-slate-500">Scheduled &amp; walk-in OPD visits today.</div>
            </div>

            <div
              className="rounded-2xl border border-slate-200 bg-white p-5"
              title="Average minutes between patient arrival and the moment the assigned doctor starts consultation."
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Avg Consultant Wait Time</span>
                <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-teal-900">
                {metrics.avgWaitingMinutes} min
              </div>
              <div className="mt-1 text-xs text-slate-500">Arrival until doctor begins consult.</div>
            </div>

            <div
              className="rounded-2xl border border-slate-200 bg-white p-5"
              title="Net billed revenue across INV-HC, INV-RM, INV-PH, INV-CN, CRN, and DBN series in the selected date window."
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Gross Revenue</span>
                <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-slate-900">
                ₹{Math.round(totalRevenue).toLocaleString('en-IN')}
              </div>
              <div className="mt-1 text-xs text-slate-500">Net billed across all GST invoice series.</div>
            </div>

            <div
              className="rounded-2xl border border-slate-200 bg-white p-5"
              title="Pharmacy batches currently expired or expiring within 30 days."
            >
              <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                <span>Expiring Stock Alerts</span>
                <Info className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </div>
              <div className="mt-2 font-mono text-3xl font-bold tabular-nums text-red-700">
                {metrics.expiringBatches.expired +
                  metrics.expiringBatches.within30d +
                  metrics.expiringBatches.within7d}
              </div>
              <div className="mt-1 font-mono text-[11px] tabular-nums text-slate-600">
                Exp {metrics.expiringBatches.expired} · 7d {metrics.expiringBatches.within7d} · 30d{' '}
                {metrics.expiringBatches.within30d} · 60d {metrics.expiringBatches.within60d} · 90d{' '}
                {metrics.expiringBatches.within90d}
              </div>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-bold text-slate-900">Revenue by Service Category</h2>
              {chartView === 'CHART' ? (
                <div className="space-y-3">
                  {revenueEntries.map(([cat, amount]) => (
                    <div key={cat} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold text-slate-700">{cat.replace('_', ' ')}</span>
                        <span className="font-mono font-bold tabular-nums text-slate-900">
                          ₹{amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-teal-700"
                          style={{ width: `${Math.max(4, Math.round((amount / maxRev) * 100))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2 font-semibold">Category</th>
                      <th className="py-2 text-right font-semibold">Share</th>
                      <th className="py-2 text-right font-semibold">Revenue (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                    {revenueEntries.map(([cat, amount]) => (
                      <tr key={cat}>
                        <td className="py-2 font-sans font-medium text-slate-800">
                          {cat.replace('_', ' ')}
                        </td>
                        <td className="py-2 text-right text-slate-600">
                          {totalRevenue > 0 ? `${Math.round((amount / totalRevenue) * 100)}%` : '0%'}
                        </td>
                        <td className="py-2 text-right font-bold text-slate-900">
                          ₹{amount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
              <h2 className="text-base font-bold text-slate-900">Top OPD Diagnoses</h2>
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="py-2 font-semibold">Diagnosis</th>
                    <th className="py-2 text-right font-semibold">Cases</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {metrics.topDiagnoses.map((d) => (
                    <tr key={d.diagnosis}>
                      <td className="py-2.5 text-slate-800">{d.diagnosis}</td>
                      <td className="py-2.5 text-right font-mono font-bold tabular-nums text-slate-900">
                        {d.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'EMERGENCY_REVIEWS' && (
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-950">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
            <div>
              <div className="font-bold">Emergency Break-Glass Governance</div>
              <p className="mt-1">
                Each emergency access grant lasts 30 minutes and requires an Admin governance review.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            {grants.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                No emergency break-glass access grants have been recorded yet.
              </div>
            ) : (
              grants.map((g) => {
                const isExpired = Date.now() > new Date(g.expiresAt).getTime();
                return (
                  <div
                    key={g.id}
                    className={`space-y-3 rounded-2xl border bg-white p-4 ${
                      g.reviewedAt ? 'border-slate-200' : 'border-red-300'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                          <span>{g.userName}</span>
                          <span className="text-xs font-medium text-slate-500">
                            ({g.role.replace('_', ' ')})
                          </span>
                          <span className="font-mono text-xs text-teal-900">{g.patientUhid}</span>
                        </div>
                        <div className="mt-1 text-sm text-slate-700">
                          <strong>Reason:</strong> {g.reason}
                        </div>
                        <div className="mt-1 font-mono text-xs tabular-nums text-slate-500">
                          Granted: {new Date(g.grantedAt).toLocaleString()} · Expires:{' '}
                          {new Date(g.expiresAt).toLocaleString()} (
                          {isExpired ? 'Expired' : 'Active'})
                        </div>
                      </div>

                      {g.reviewedAt ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Reviewed
                        </span>
                      ) : (
                        <span className="rounded-md bg-red-100 px-2.5 py-1 text-xs font-bold text-red-800">
                          Pending Admin Review
                        </span>
                      )}
                    </div>

                    {g.reviewedAt ? (
                      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">
                        <strong>Reviewed by {g.reviewedByName}</strong> on{' '}
                        {new Date(g.reviewedAt).toLocaleString()}: {g.reviewerNote}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                        <input
                          value={reviewNotes[g.id] ?? ''}
                          onChange={(e) =>
                            setReviewNotes((prev) => ({ ...prev, [g.id]: e.target.value }))
                          }
                          placeholder="Enter reviewer verification note (min 5 characters)..."
                          className="min-h-[44px] min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => markReviewed(g.id)}
                          className="min-h-[44px] rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
                        >
                          Mark reviewed
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {tab === 'DEMO_DATA' && (
        <div className="max-w-2xl space-y-4 rounded-2xl border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-bold text-slate-900">Synthetic Demo Data Controls</h2>
          <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">
            <strong>Last reset:</strong>{' '}
            <span className="font-mono">
              {lastResetAt ? new Date(lastResetAt).toLocaleString() : 'Current session'}
            </span>
          </div>
          <p className="text-sm leading-relaxed text-slate-700">
            Resetting demo data restores all synthetic patients, doctors, morning-rush queues,
            pharmacy expiry scenarios, GST invoices, and audit entries cleanly relative to today&apos;s
            date. Your current Admin session stays signed in.
          </p>
          <button
            type="button"
            onClick={() => setResetDialogOpen(true)}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-red-800"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset demo data
          </button>
        </div>
      )}

      {tab === 'USERS' && (
        <div className="space-y-4">
          <form
            onSubmit={addUser}
            className="grid items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-5"
          >
            <input
              placeholder="Username"
              value={newUser.username}
              onChange={(e) => setNewUser({ ...newUser, username: e.target.value })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <input
              placeholder="Full Name"
              value={newUser.fullName}
              onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={newUser.role}
              onChange={(e) => setNewUser({ ...newUser, role: e.target.value as Role })}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white p-2 text-sm"
            >
              {['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE', 'PHARMACIST', 'BILLING'].map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={0}
              max={50}
              placeholder="Discount Cap %"
              value={newUser.discountCapPercent}
              onChange={(e) =>
                setNewUser({ ...newUser, discountCapPercent: Number(e.target.value) })
              }
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
            >
              Add User
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Full Name</th>
                  <th className="px-4 py-3">Role / Specialty</th>
                  <th className="px-4 py-3 text-right">Discount Cap</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-2.5 font-mono">{u.username}</td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900">{u.fullName}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {u.role}
                      {u.specialty ? ` · ${u.specialty.replace('_', ' ')}` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                      {u.discountCapPercent}%
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={u.active ? 'font-semibold text-emerald-700' : 'text-red-700'}>
                        {u.active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => toggleUserActive(u)}
                        className="text-xs font-semibold text-teal-800 underline"
                      >
                        {u.active ? 'Disable' : 'Enable'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'TARIFFS' && (
        <div className="space-y-4">
          <form
            onSubmit={addTariff}
            className="grid items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-6"
          >
            <input
              placeholder="Code (e.g., LAB-099)"
              value={newTariff.code}
              onChange={(e) => setNewTariff({ ...newTariff, code: e.target.value })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <input
              placeholder="Tariff Item Name"
              value={newTariff.name}
              onChange={(e) => setNewTariff({ ...newTariff, name: e.target.value })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
            />
            <select
              value={newTariff.category}
              onChange={(e) =>
                setNewTariff({ ...newTariff, category: e.target.value as TariffCategory })
              }
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white p-2 text-xs"
            >
              {[
                'CONSULTATION',
                'PROCEDURE',
                'COSMETIC_PROCEDURE',
                'ROOM_NON_ICU',
                'ROOM_ICU',
                'LAB',
                'CANTEEN',
              ].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              placeholder="Rate (₹)"
              value={newTariff.baseRate}
              onChange={(e) => setNewTariff({ ...newTariff, baseRate: Number(e.target.value) })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-teal-800 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-900"
            >
              Add Tariff
            </button>
          </form>

          <div className="max-h-[480px] overflow-y-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">Code</th>
                  <th className="px-4 py-3">Service Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">HSN/SAC</th>
                  <th className="px-4 py-3 text-right">Base Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tariffs.map((t) => (
                  <tr key={t.id}>
                    <td className="px-4 py-2 font-mono">{t.code}</td>
                    <td className="px-4 py-2 font-medium text-slate-900">{t.name}</td>
                    <td className="px-4 py-2 text-slate-600">{t.category}</td>
                    <td className="px-4 py-2 font-mono">{t.hsnSac}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">
                      ₹{t.baseRate.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'TAX_RULES' && (
        <div className="space-y-4">
          <form
            onSubmit={addTaxRule}
            className="grid items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:grid-cols-6"
          >
            <input
              placeholder="Rule Description"
              value={newTaxRule.name}
              onChange={(e) => setNewTaxRule({ ...newTaxRule, name: e.target.value })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-xs sm:col-span-2"
            />
            <select
              value={newTaxRule.category}
              onChange={(e) =>
                setNewTaxRule({ ...newTaxRule, category: e.target.value as TariffCategory })
              }
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white p-2 text-xs"
            >
              {[
                'CONSULTATION',
                'PROCEDURE',
                'COSMETIC_PROCEDURE',
                'ROOM_NON_ICU',
                'ROOM_ICU',
                'LAB',
                'PHARMACY',
                'CANTEEN',
              ].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              placeholder="HSN/SAC"
              value={newTaxRule.hsnSac}
              onChange={(e) => setNewTaxRule({ ...newTaxRule, hsnSac: e.target.value })}
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <input
              type="number"
              min={0}
              max={28}
              placeholder="GST %"
              value={newTaxRule.gstRatePercent}
              onChange={(e) =>
                setNewTaxRule({ ...newTaxRule, gstRatePercent: Number(e.target.value) })
              }
              className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-teal-800 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-900"
            >
              Add GST Rule
            </button>
          </form>

          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3">Rule Name</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">HSN/SAC</th>
                  <th className="px-4 py-3 text-right">GST Rate</th>
                  <th className="px-4 py-3">Series</th>
                  <th className="px-4 py-3">Effective Window</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {taxRules.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5 font-medium text-slate-900">{r.name}</td>
                    <td className="px-4 py-2.5 text-slate-600">{r.category}</td>
                    <td className="px-4 py-2.5 font-mono">{r.hsnSac}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                      {r.gstRatePercent}%
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {r.separateInvoiceSeries ?? 'INV-HC'}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {r.validFrom} → {r.validTo}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={resetDialogOpen}
        title="Reset All Synthetic Demo Data?"
        description="This clears any changes made during this session and regenerates all 220 synthetic patients, 160 drugs, 90 tariffs, morning queues, and 11 demo scenarios fresh relative to today."
        confirmLabel="Reset demo data"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={confirmResetDemoData}
        onCancel={() => setResetDialogOpen(false)}
      />
    </div>
  );
}
export default ReportsAdminPage;
