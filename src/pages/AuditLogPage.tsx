import React, { useEffect, useState } from 'react';
import { Download, Search } from 'lucide-react';
import { api } from '../services/api';
import type { AuditLogEntry, UserAccount } from '../types/hmis';

export function AuditLogPage() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState('');
  const [action, setAction] = useState('');
  const [uhid, setUhid] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [exportMsg, setExportMsg] = useState('');
  const [error, setError] = useState('');

  const buildFilters = () => ({
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    userId: userId || undefined,
    role: role || undefined,
    action: action || undefined,
    uhid: uhid || undefined,
    search: search || undefined,
  });

  const load = async () => {
    setLoading(true);
    try {
      const [data, userList] = await Promise.all([
        api.listAuditLogs(buildFilters()),
        users.length === 0 ? api.listUsers() : Promise.resolve(users),
      ]);
      setLogs(data);
      if (users.length === 0) setUsers(userList);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load audit log.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [dateFrom, dateTo, userId, role, action]);

  const handleExportCsv = async () => {
    setError('');
    setExportMsg('');
    try {
      const csv = await api.exportAuditLogsCsv(buildFilters());
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `sunrise-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setExportMsg('Audit log exported to CSV and recorded as an EXPORT audit event.');
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to export CSV.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Patient Data Access Audit Log</h1>
          <p className="mt-0.5 text-sm text-slate-600">
            Admin-only PII-safe ledger recording reads, writes, merges, break-glass overrides, and
            exports with session, device, and IP metadata.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="font-mono text-xs tabular-nums text-slate-600">
            Showing {logs.length} event{logs.length === 1 ? '' : 's'}
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          load();
        }}
        className="grid gap-2.5 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="relative sm:col-span-2">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search user, record type, or reason..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
          />
        </div>

        <input
          value={uhid}
          onChange={(e) => setUhid(e.target.value)}
          placeholder="Patient UHID (e.g. SCH-...)"
          aria-label="Filter by patient UHID"
          className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
        />

        <select
          aria-label="Filter by user"
          value={userId}
          onChange={(e) => setUserId(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Users</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.fullName} ({u.role.replace('_', ' ')})
            </option>
          ))}
        </select>

        <input
          type="date"
          aria-label="Date from"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
        />

        <input
          type="date"
          aria-label="Date to"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
        />

        <select
          aria-label="Filter by role"
          value={role}
          onChange={(e) => setRole(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
        >
          <option value="">All Roles</option>
          {['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE', 'PHARMACIST', 'BILLING'].map((r) => (
            <option key={r} value={r}>
              {r.replace('_', ' ')}
            </option>
          ))}
        </select>

        <div className="flex gap-2">
          <select
            aria-label="Filter by action"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="">All Actions</option>
            {['READ', 'WRITE', 'MERGE', 'BREAK_GLASS', 'AUTH', 'EXPORT'].map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
          >
            Filter
          </button>
        </div>
      </form>

      {exportMsg && (
        <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">
          {exportMsg}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Timestamp</th>
              <th className="px-4 py-3 font-semibold">User & Role</th>
              <th className="px-4 py-3 font-semibold">Action</th>
              <th className="px-4 py-3 font-semibold">Patient UHID</th>
              <th className="px-4 py-3 font-semibold">Record</th>
              <th className="px-4 py-3 font-semibold">Session / Device / IP</th>
              <th className="px-4 py-3 font-semibold">Reason / Details (PII-Safe)</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  Loading audit trail...
                </td>
              </tr>
            ) : logs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No audit entries match the current filters.
                </td>
              </tr>
            ) : (
              logs.map((l) => (
                <tr
                  key={l.id}
                  className={
                    l.action === 'BREAK_GLASS'
                      ? 'bg-red-50/70 hover:bg-red-50'
                      : l.action === 'EXPORT'
                        ? 'bg-amber-50/50 hover:bg-amber-50'
                        : 'hover:bg-slate-50'
                  }
                >
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                    {new Date(l.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{l.userName}</div>
                    <div className="text-slate-500">{l.role.replace('_', ' ')}</div>
                  </td>
                  <td className="px-4 py-3 font-semibold">
                    <span
                      className={
                        l.action === 'BREAK_GLASS'
                          ? 'text-red-700'
                          : l.action === 'MERGE' || l.action === 'EXPORT'
                            ? 'text-amber-800'
                            : 'text-slate-800'
                      }
                    >
                      {l.action}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono tabular-nums text-slate-800">
                    {l.patientUhid ?? '—'}
                  </td>
                  <td className="px-4 py-3 text-slate-700">
                    <span>{l.recordType}</span>
                    <span className="mx-1 text-slate-400">·</span>
                    <span className="font-mono text-slate-500">{l.recordId.slice(0, 18)}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    <div className="font-mono text-[11px] text-slate-700">{l.sessionId}</div>
                    <div className="text-[11px] text-slate-500">
                      {l.deviceInfo} · {l.ipAddress}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{l.reason ?? '—'}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
