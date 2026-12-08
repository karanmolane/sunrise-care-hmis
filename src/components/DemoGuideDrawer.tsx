import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BookOpen, Compass, X } from 'lucide-react';

interface DemoGuideDrawerProps {
  open: boolean;
  onClose: () => void;
}

const SCREEN_GUIDES: Record<
  string,
  { title: string; summary: string; tryNext: string[]; scenarioHint: string }
> = {
  '/home': {
    title: 'Role Home Dashboard',
    summary:
      'Your starting point after signing in. Every role sees only the screens and live daily numbers relevant to their job.',
    tryNext: [
      'Use any large task card to jump straight into your daily workflow.',
      'Press Ctrl+K (or click Search) to look up any patient in your allowed scope.',
    ],
    scenarioHint: 'Open Demo Scenarios for 11 one-click guided clinical and billing walkthroughs.',
  },
  '/registration': {
    title: 'Patient Registration & UHID',
    summary:
      'Registers new patients in 3 quick steps with a check-digit UHID, standalone DPDP consent notice, duplicate detection, and emergency Unknown registration.',
    tryNext: [
      'Type "Ramesh Patel" with DOB 1978-04-15 to see side-by-side duplicate detection against "Ramesh Patil".',
      'Try registering a family member with mobile 9000001050 — shared family mobiles are never falsely merged.',
      'Use "Unknown Emergency" and then merge the identity once confirmed.',
    ],
    scenarioHint: 'Try Scenarios 1 & 2 from Demo Scenarios.',
  },
  '/appointments': {
    title: 'Appointments & Doctor Queue',
    summary:
      'Books slot-checked appointments, issues sequential walk-in tokens per doctor per day, and tracks true consultant wait time.',
    tryNext: [
      'Use "Call Next" to move the next waiting patient into consultation and stop their wait timer.',
      'Open Lobby Display in a second tab to see real-time Now Serving & Next Waiting tokens.',
    ],
    scenarioHint: 'Switch between doctors to see today’s morning-rush queue.',
  },
  '/vitals': {
    title: 'Nurse Triage & Vitals',
    summary:
      'Captures vital signs for assigned patients with automatic clinical range alerts (e.g., high BP, fever, low SpO2) and one-tap handoff to the doctor.',
    tryNext: [
      'Enter BP 170/100 or SpO2 91% to see instant plain-language abnormal flags.',
      'Try Break-Glass from the top bar to record emergency vitals for an unassigned patient.',
    ],
    scenarioHint: 'Try Scenario 10 (Nurse Break-Glass & Admin Review).',
  },
  '/opd': {
    title: 'OPD Doctor Workbench',
    summary:
      '3-column clinical consultation workspace with patient history, specialty templates (ANC, Paediatrics Growth, Dental FDI, Cardiology), immutable versioned notes, and safe multi-language prescriptions.',
    tryNext: [
      'Add Amoxicillin for a penicillin-allergic child, or Aspirin for a patient on Warfarin, to see mandatory safety warnings.',
      'Edit a signed note to see immutable versioning (v1 -> v2) preserving history.',
      'Switch prescription print language between English, Hindi, and Marathi (no Latin BD/TDS codes).',
    ],
    scenarioHint: 'Try Scenarios 3, 4 & 5 from Demo Scenarios.',
  },
  '/billing': {
    title: 'Consolidated Billing & Indian GST',
    summary:
      '4-step billing counter that automatically splits >₹5,000 non-ICU room rent (5% INV-RM) and canteen (5% INV-CN) into separate GST series, enforces supervisor OTP on discounts, and calculates proportional GST on Credit/Debit notes.',
    tryNext: [
      'Add Deluxe Suite (₹8,000) + ICU Bed (0%) + Aesthetic procedure (18%) + Canteen (5%) to watch live GST splitting.',
      'Request a 15% discount as Billing Clerk to trigger a Supervisor OTP sent to Admin’s /demo-phone.',
      'Issue a Credit Note on a 5% taxable invoice and attempt to over-credit beyond the remaining balance.',
    ],
    scenarioHint: 'Try Scenarios 6, 7, 8 & 11 from Demo Scenarios.',
  },
  '/pharmacy': {
    title: 'Pharmacy Dispensing (FEFO & Schedule H/H1/X)',
    summary:
      'Automatically allocates earliest non-expired batches (FEFO), blocks expired and Schedule X drugs, verifies linked signed prescriptions for Schedule H/H1, and records the statutory H1 register.',
    tryNext: [
      'Attempt to dispense a Schedule H drug without a prescription, or beyond the prescribed quantity.',
      'Dispense a Schedule H1 antibiotic with a linked prescription and inspect the auto-filled read-only prescriber details.',
    ],
    scenarioHint: 'Try Scenario 9 from Demo Scenarios.',
  },
  '/reports': {
    title: 'Executive Dashboard & Admin Masters',
    summary:
      'Hospital KPIs with chart & table views, date range filter, User/Tariff/GST rule management, Emergency Break-Glass reviews, and one-click Demo Data Reset.',
    tryNext: [
      'Review pending Break-Glass emergency access grants with a governance note.',
      'Toggle Revenue chart to Table View for accessible tabular inspection.',
    ],
    scenarioHint: 'Try Scenario 10 (Admin review of Break-Glass).',
  },
  '/audit': {
    title: 'Patient Data Access Audit Log',
    summary:
      'PII-safe governance ledger recording reads, writes, merges, break-glass overrides, and CSV exports with session ID, device, and IP metadata.',
    tryNext: [
      'Filter by Action = BREAK_GLASS or EXPORT, and download a filtered CSV (which itself is audited).',
    ],
    scenarioHint: 'Search queries are SHA-256 hashed so raw patient names never leak into logs.',
  },
  '/demo-phone': {
    title: 'Demo Supervisor Phone',
    summary:
      'Admin-only simulated SMS inbox showing randomly generated 6-digit discount approval OTPs (stored only as salted SHA-256 hashes, 5-minute TTL, 3-attempt lock).',
    tryNext: [
      'Request a >10% discount on Billing, then read the live 6-digit OTP here as Admin.',
    ],
    scenarioHint: 'Try Scenario 7 (Supervisor OTP Discount Override).',
  },
  '/demo-scenarios': {
    title: '11 Built-In Demo Scenarios',
    summary:
      'One-click guided scenarios that switch to the recommended demo account and preload the exact synthetic patient or invoice to test every clinical, GST, pharmacy, and security rule.',
    tryNext: ['Click "Load this scenario" on any card to jump directly into the workflow.'],
    scenarioHint: 'You can reset all synthetic demo data anytime from Reports & Admin -> Demo data.',
  },
};

export function DemoGuideDrawer({ open, onClose }: DemoGuideDrawerProps) {
  const location = useLocation();
  if (!open) return null;

  const basePath = `/${location.pathname.split('/')[1] || 'home'}`;
  const guide = SCREEN_GUIDES[basePath] ?? SCREEN_GUIDES['/home'];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Demo guide"
      className="no-print fixed inset-0 z-[65] flex justify-end bg-slate-950/50"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2 text-base font-bold text-teal-900">
            <BookOpen className="h-5 w-5" aria-hidden="true" />
            Demo Guide
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close demo guide"
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5 text-sm">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-teal-800">
              About This Screen
            </div>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{guide.title}</h2>
            <p className="mt-2 leading-relaxed text-slate-700">{guide.summary}</p>
          </div>

          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="font-bold text-slate-900">Things to Try Here</div>
            <ul className="list-disc space-y-2 pl-5 text-slate-700">
              {guide.tryNext.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>

          <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
            <div className="font-bold">Suggested Demo Scenario</div>
            <p className="mt-1">{guide.scenarioHint}</p>
            <Link
              to="/demo-scenarios"
              onClick={onClose}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
            >
              <Compass className="h-4 w-4" aria-hidden="true" />
              Browse All 11 Scenarios
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
