import React, { useEffect, useState } from 'react';
import { RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  listDemoSupervisorSms,
  type DemoSupervisorSms,
} from '../services/demoPhoneChannel';

export function DemoPhonePage() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<DemoSupervisorSms[]>([]);
  const [error, setError] = useState('');

  const load = () => {
    try {
      const list = listDemoSupervisorSms(user?.role === 'ADMIN');
      setMessages(list);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to access demo supervisor phone.');
    }
  };

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 2500);
    return () => window.clearInterval(timer);
  }, [user?.role]);

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Demo Supervisor Phone (Simulated Out-of-Band SMS)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Admin-only inbox for demo discount override OTPs. Codes are randomly generated, stored
            only as salted SHA-256 hashes on the service layer, expire in 5 minutes, and lock after
            3 failed attempts.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          Refresh Inbox
        </button>
      </div>

      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
        <strong>Demo security note:</strong> In production, this code is delivered to a hospital
        supervisor&apos;s verified mobile number via SMS gateway. It is never returned in API
        responses, audit logs, URLs, or browser storage.
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="rounded-2xl border-2 border-slate-800 bg-slate-900 p-5 text-white shadow-lg">
        <div className="flex items-center justify-between border-b border-slate-700 pb-3">
          <div className="flex items-center gap-2">
            <Smartphone className="h-5 w-5 text-teal-400" aria-hidden="true" />
            <span className="font-semibold">Supervisor Duty Phone · Sunrise Care Hospital</span>
          </div>
          <span className="font-mono text-xs text-slate-400">
            {messages.length} message{messages.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="mt-4 space-y-3">
          {messages.length === 0 ? (
            <div className="rounded-xl border border-slate-700 bg-slate-800/70 p-6 text-center text-sm text-slate-300">
              No supervisor OTP messages yet. To test, request a discount above the Billing
              Clerk&apos;s 10% cap on the Billing page, then open this inbox as Admin.
            </div>
          ) : (
            messages.map((m) => {
              const expired = Date.now() > new Date(m.expiresAt).getTime();
              return (
                <div
                  key={m.id}
                  className="rounded-xl border border-slate-700 bg-slate-800 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-teal-300">
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      SCH-OTP Alert
                    </span>
                    <span className="font-mono tabular-nums">
                      {new Date(m.receivedAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="text-sm text-slate-200">
                    Requested by <strong>{m.requestedBy}</strong> · {m.reason}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950 px-4 py-3">
                    <div>
                      <div className="text-xs text-slate-400">One-Time Approval Code</div>
                      <div className="font-mono text-2xl font-bold tracking-[0.25em] text-white tabular-nums">
                        {m.code}
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                        expired
                          ? 'bg-red-900/80 text-red-200'
                          : 'bg-emerald-900/80 text-emerald-200'
                      }`}
                    >
                      {expired
                        ? 'Expired'
                        : `Expires ${new Date(m.expiresAt).toLocaleTimeString()}`}
                    </span>
                  </div>
                  <div className="font-mono text-xs text-slate-400">
                    Challenge ID: {m.challengeId}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
export default DemoPhonePage;
