import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ArrowRight, Compass, Monitor, ShieldCheck } from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { DemoBanner } from '../components/Layout';
import { PWAInstallButton } from '../components/PWAInstallButton';
import type { Role } from '../types/hmis';

const loginSchema = z.object({
  username: z.string().min(2, 'Enter a valid demo username'),
});

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  FRONT_DESK: 'Register patients, check duplicates, book appointments, and issue tokens.',
  DOCTOR: 'Consult assigned patients, write specialty notes, and print safe prescriptions.',
  NURSE: 'Record triage vitals for assigned patients with abnormal alerts and Break-Glass.',
  PHARMACIST: 'Dispense medicines by FEFO, check expiry alerts, and maintain Schedule H1 register.',
  BILLING: 'Create GST-split invoices, collect Cash/UPI, and issue proportional Credit/Debit notes.',
  ADMIN: 'View executive KPIs, review emergency Break-Glass access, manage masters, and audit logs.',
};

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [accounts, setAccounts] = useState<
    { username: string; fullName: string; role: Role; specialty?: string }[]
  >([]);

  useEffect(() => {
    api.listDemoAccounts().then(setAccounts);
  }, []);

  const handleLogin = async (uname: string) => {
    setError('');
    const parsed = loginSchema.safeParse({ username: uname });
    if (!parsed.success) {
      setError(parsed.error.issues[0].message);
      return;
    }
    setLoading(true);
    try {
      await signIn(parsed.data.username);
      navigate('/home');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <DemoBanner />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <div className="font-display text-lg font-bold tracking-tight text-teal-900 whitespace-nowrap">
            Sunrise Care Hospital · HMIS
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              to="/demo-scenarios"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-teal-300 bg-teal-50 px-3.5 py-2 text-sm font-semibold text-teal-900 hover:bg-teal-100 whitespace-nowrap"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Take the 2-minute tour
            </Link>
            <Link
              to="/lobby"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Monitor className="h-4 w-4" aria-hidden="true" />
              OPD Lobby Display
            </Link>
            <div className="w-36">
              <PWAInstallButton />
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        <div className="grid items-start gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-5">
            <div>
              <h1 className="font-display text-3xl font-bold tracking-tight text-slate-900 text-balance">
                Hospital Management Information System
              </h1>
              <p className="mt-3 text-base leading-relaxed text-slate-600">
                Clinical operations demo for <strong>Sunrise Care Hospital</strong> (50 beds),
                populated exclusively with synthetic Indian healthcare data.
              </p>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
              <div>
                <div className="font-bold">Passwordless Demo Access</div>
                <p className="mt-0.5 text-sm">
                  This demo has no passwords so you can switch between roles freely. In production,
                  every staff account requires MFA and encrypted session tokens.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleLogin(username);
              }}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-5"
            >
              <label htmlFor="demo-username" className="block text-sm font-semibold text-slate-800">
                Or sign in by demo username
              </label>
              <div className="flex gap-2">
                <input
                  id="demo-username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin, frontdesk, doctor, nurse, pharmacist, billing"
                  className="min-h-[44px] min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="min-h-[44px] rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 whitespace-nowrap disabled:opacity-60"
                >
                  Sign In
                </button>
              </div>
              {error && <p className="text-sm font-medium text-red-700">{error}</p>}
            </form>

            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-sm text-teal-950">
              <div className="font-bold">New to Sunrise Care HMIS?</div>
              <p className="mt-1 text-slate-700">
                Try 11 ready-made clinical, GST billing, pharmacy FEFO, and security walkthroughs.
              </p>
              <Link
                to="/demo-scenarios"
                className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
              >
                <Compass className="h-4 w-4" aria-hidden="true" />
                Take the 2-minute tour (11 scenarios)
              </Link>
            </div>
          </div>

          <div className="lg:col-span-7">
            <h2 className="text-base font-bold text-slate-900">Choose a Role to Enter</h2>
            <p className="mt-1 text-sm text-slate-600">
              Each role sees only its authorized screens and patient data.
            </p>

            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              {accounts.map((acc) => (
                <button
                  key={acc.username}
                  type="button"
                  onClick={() => handleLogin(acc.username)}
                  className="group flex min-h-[124px] flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 text-left transition-all hover:border-teal-700 hover:bg-teal-50/30 hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold uppercase tracking-wide text-teal-800">
                        {acc.role.replace('_', ' ')}
                      </span>
                      <span className="font-mono text-slate-500">{acc.username}</span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-base font-bold text-slate-900">{acc.fullName}</span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:text-teal-800"
                        aria-hidden="true"
                      />
                    </div>
                  </div>
                  <p className="mt-2 text-sm leading-snug text-slate-600">
                    {ROLE_DESCRIPTIONS[acc.role]}
                  </p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
export default LoginPage;
