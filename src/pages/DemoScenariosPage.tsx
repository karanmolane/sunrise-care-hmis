import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, CheckCircle2, Compass, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { DemoBanner } from '../components/Layout';
import { DEMO_FIXTURE_IDS } from '../services/seedData';
import type { Role } from '../types/hmis';

interface ScenarioDef {
  number: number;
  title: string;
  category: string;
  roleUsername: string;
  roleLabel: Role;
  summary: string;
  whatToWatch: string;
  targetPath: string;
  enableOffline?: boolean;
}

const SCENARIOS: ScenarioDef[] = [
  {
    number: 1,
    title: 'Duplicate Patient Detection vs Shared Family Mobile',
    category: 'Registration & UHID',
    roleUsername: 'frontdesk',
    roleLabel: 'FRONT_DESK',
    summary:
      'Pre-fills "Ramesh Patel" (DOB 1978-04-15) to compare side-by-side against existing "Ramesh Patil". Then try mobile 9000001050 for a new family member — shared family mobiles never trigger false merges.',
    whatToWatch: 'Side-by-side duplicate warning with "This is the same person" / "Different person" buttons.',
    targetPath: '/registration?prefillName=Ramesh%20Patel&prefillDob=1978-04-15',
  },
  {
    number: 2,
    title: 'Emergency Unknown Patient → Admin Identity Merge',
    category: 'Registration & Audit',
    roleUsername: 'admin',
    roleLabel: 'ADMIN',
    summary:
      'Pre-selects "Unknown Male #1" (casualty admission) inside the Admin Identity Merge tool so you can link it to a verified UHID with a mandatory audit reason.',
    whatToWatch: 'All records transfer cleanly to the surviving UHID and log a MERGE event.',
    targetPath: `/registration?mergeSource=${DEMO_FIXTURE_IDS.unknownEmergency}`,
  },
  {
    number: 3,
    title: 'Paediatric Fever + Penicillin Allergy Warning',
    category: 'OPD Clinical Safety',
    roleUsername: 'doctor',
    roleLabel: 'DOCTOR',
    summary:
      'Opens 6-year-old Aarav Deshmukh (known Penicillin allergy). Search and add "Amoxicillin" in the Prescription Builder to trigger the red clinical safety block.',
    whatToWatch: 'Prominent red allergy banner + mandatory clinical reason required to override.',
    targetPath: `/opd/${DEMO_FIXTURE_IDS.childAllergy}?specialty=PAEDIATRICS`,
  },
  {
    number: 4,
    title: 'Elderly Patient on Warfarin → Aspirin Interaction Alert',
    category: 'OPD Drug Interaction',
    roleUsername: 'doctor',
    roleLabel: 'DOCTOR',
    summary:
      'Opens 71-year-old Vasantrao Kulkarni (active Warfarin therapy). Add "Aspirin" in the Prescription Builder to trigger the Warfarin–Aspirin bleeding interaction warning.',
    whatToWatch: 'Cross-checks active problems & past prescriptions automatically.',
    targetPath: `/opd/${DEMO_FIXTURE_IDS.elderlyWarfarin}?specialty=CARDIOLOGY`,
  },
  {
    number: 5,
    title: 'Specialty Templates: Antenatal (ANC) & Paediatric Growth Chart',
    category: 'Specialty OPD',
    roleUsername: 'doctor',
    roleLabel: 'DOCTOR',
    summary:
      'Opens Sneha Jadhav (24 weeks ANC) directly into the Gynaecology ANC template. Switch to Diya Sharma + Paediatrics template to see growth chart fields and print multi-language Rx.',
    whatToWatch: 'Versioned immutable clinical notes ("Saved as version 1") + Hindi/Marathi Rx print.',
    targetPath: `/opd/${DEMO_FIXTURE_IDS.ancPatient}?specialty=GYNAECOLOGY`,
  },
  {
    number: 6,
    title: 'Indian GST Multi-Series Billing Showcase',
    category: 'Billing & GST',
    roleUsername: 'billing',
    roleLabel: 'BILLING',
    summary:
      'Preloads Deluxe Suite (₹8,000/day → 5% INV-RM), ICU Bed (0% INV-HC), Aesthetic Rhinoplasty (18% GST), and Canteen Thali (5% INV-CN) into one patient bill.',
    whatToWatch: 'Automatic split into separate gap-free GST invoice series with plain-language tax explanation.',
    targetPath: `/billing?patientId=${DEMO_FIXTURE_IDS.billingShowcasePatient}&preset=gst-showcase`,
  },
  {
    number: 7,
    title: 'Supervisor OTP Discount Override (Salted SHA-256 + /demo-phone)',
    category: 'Billing Security',
    roleUsername: 'billing',
    roleLabel: 'BILLING',
    summary:
      'Preloads a 15% discount exceeding the Billing Clerk’s 10% cap. Click "Request Supervisor OTP", then read the random 6-digit code in Admin’s Demo Supervisor Phone (/demo-phone).',
    whatToWatch: 'OTP never appears in API responses or logs, expires in 5 min, and locks after 3 wrong tries.',
    targetPath: `/billing?patientId=${DEMO_FIXTURE_IDS.billingShowcasePatient}&preset=otp-discount`,
  },
  {
    number: 8,
    title: 'Proportional GST Credit Note & Over-Credit Cap',
    category: 'Billing Adjustments',
    roleUsername: 'billing',
    roleLabel: 'BILLING',
    summary:
      'Selects a finalized 5% GST pharmacy invoice (₹525.00). Issue a Credit Note to see CGST & SGST reversed proportionally, then try crediting more than the remaining balance.',
    whatToWatch: 'Displays Remaining Creditable balance and blocks cumulative over-crediting.',
    targetPath: `/billing?patientId=${DEMO_FIXTURE_IDS.billingShowcasePatient}&invoiceId=${DEMO_FIXTURE_IDS.creditableInvoice}&preset=credit-note`,
  },
  {
    number: 9,
    title: 'Pharmacy FEFO, Expired Block, Schedule H / H1 & Schedule X',
    category: 'Pharmacy Compliance',
    roleUsername: 'pharmacist',
    roleLabel: 'PHARMACIST',
    summary:
      'Loads Meena Nair with her verified signed prescription. Test FefoMol (FEFO 5-day + 180-day split), ExpiCare (expired block), Caremox (Sch H), SunriseAz (Sch H1 read-only prescriber), and MorphCare (Sch X blocked).',
    whatToWatch: 'Live FEFO preview before dispense, per-line Rx quantity cap, and printable H1 register.',
    targetPath: `/pharmacy?patientId=${DEMO_FIXTURE_IDS.pharmacyPatient}&drug=FefoMol`,
  },
  {
    number: 10,
    title: 'Nurse Break-Glass Emergency Access → Admin Review',
    category: 'Privacy & Governance',
    roleUsername: 'nurse',
    roleLabel: 'NURSE',
    summary:
      'Signs in as Staff Nurse. Farhan Shaikh is outside her assigned patients — click Break-Glass in the top bar, type a reason to unlock 30-minute access, then switch to Admin -> Emergency access reviews.',
    whatToWatch: 'Live 30-minute countdown banner, mobile-masked reason, and audited Admin review workflow.',
    targetPath: '/vitals',
  },
  {
    number: 11,
    title: 'Encrypted Offline Billing Counter & Auto-Sync',
    category: 'Offline PWA',
    roleUsername: 'billing',
    roleLabel: 'BILLING',
    summary:
      'Turns on "Simulate offline counter" so you can finalize a bill offline (encrypted with a non-extractable AES-GCM session key in IndexedDB), then toggle online to watch idempotent auto-sync.',
    whatToWatch: 'Sidebar shows Encrypted Outbox queue; signing out with unsynced items warns before clearing.',
    targetPath: `/billing?patientId=${DEMO_FIXTURE_IDS.billingShowcasePatient}&preset=gst-showcase`,
    enableOffline: true,
  },
];

export function DemoScenariosPage() {
  const { user, signIn } = useAuth();
  const { showToast } = useToast();
  const { setSimulatedOffline } = useOfflineSync();
  const navigate = useNavigate();
  const [loadingNum, setLoadingNum] = useState<number | null>(null);

  const launchScenario = async (scen: ScenarioDef) => {
    setLoadingNum(scen.number);
    try {
      await signIn(scen.roleUsername);
      setSimulatedOffline(Boolean(scen.enableOffline));
      showToast({
        type: 'info',
        title: `Loaded Scenario #${scen.number}`,
        message: `Signed in as ${scen.roleLabel.replace('_', ' ')}. ${scen.whatToWatch}`,
      });
      navigate(scen.targetPath);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not load scenario',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    } finally {
      setLoadingNum(null);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      <DemoBanner />

      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex items-center gap-3">
            <Compass className="h-6 w-6 text-teal-800" aria-hidden="true" />
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900">
                Sunrise Care Hospital — 11 Guided Demo Scenarios
              </h1>
              <p className="text-xs text-slate-600">
                Click any card to switch to the recommended demo role and preload the exact patient
                or invoice.
              </p>
            </div>
          </div>
          <Link
            to={user ? '/home' : '/login'}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {user ? 'Back to Home' : 'Back to Sign In'}
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-6 py-8">
        <div className="flex items-start gap-3 rounded-2xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-950">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-teal-800" aria-hidden="true" />
          <div>
            <strong>100% Synthetic Dataset:</strong> Populated with 220 synthetic patients, 12
            doctors across 6 specialties, 8 nurses/staff, 90 tariffs, 160 drugs, and 45 days of
            relative-date history. You can reset demo data anytime under{' '}
            <strong>Admin → Reports &amp; Admin → Demo data</strong>.
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          {SCENARIOS.map((s) => (
            <div
              key={s.number}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 shadow-xs"
            >
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-teal-900">
                    SCENARIO {String(s.number).padStart(2, '0')} · {s.category}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                    Role: {s.roleLabel.replace('_', ' ')}
                  </span>
                </div>
                <h2 className="text-base font-bold text-slate-900">{s.title}</h2>
                <p className="text-sm leading-relaxed text-slate-700">{s.summary}</p>
                <div className="flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-xs text-slate-700">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" aria-hidden="true" />
                  <span>
                    <strong>Watch for:</strong> {s.whatToWatch}
                  </span>
                </div>
              </div>

              <div className="mt-4 pt-2">
                <button
                  type="button"
                  disabled={loadingNum === s.number}
                  onClick={() => launchScenario(s)}
                  className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-900 disabled:opacity-60"
                >
                  {loadingNum === s.number ? 'Loading scenario...' : 'Load this scenario'}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </main>
    </div>
  );
}
export default DemoScenariosPage;
