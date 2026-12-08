import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Printer,
  Search,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { api } from '../services/api';
import { enqueueOfflineOperation } from '../offline/outbox';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { calculateAgeYears, isValidAbha, maskMobile } from '../utils/security';
import type { DuplicateMatch, Patient } from '../types/hmis';

const CONSENT_VERSION = 'SCH-CONSENT-v2.1';

const regSchema = z.object({
  fullName: z.string().min(2, 'Full name is required'),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date of birth (YYYY-MM-DD)'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  mobile: z.string().regex(/^\d{10}$/, 'Enter a valid 10-digit Indian mobile number'),
  address: z.string().min(5, 'Residential address is required'),
  abhaNumber: z
    .string()
    .optional()
    .refine((v) => isValidAbha(v), 'ABHA number must contain exactly 14 digits'),
  allergiesText: z.string().optional(),
  consentAccepted: z.boolean().refine((v) => v === true, {
    message: 'Patient consent must be recorded before generating a UHID.',
  }),
});

export function RegistrationPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { isOnline, refreshCount } = useOfflineSync();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [form, setForm] = useState({
    fullName: searchParams.get('prefillName') ?? '',
    dob: searchParams.get('prefillDob') ?? '',
    ageInput: '',
    gender: 'MALE' as 'MALE' | 'FEMALE' | 'OTHER',
    mobile: searchParams.get('prefillMobile') ?? '',
    address: '',
    abhaNumber: '',
    allergiesText: '',
    consentAccepted: false,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [dismissedDuplicates, setDismissedDuplicates] = useState(false);
  const [registeredPatient, setRegisteredPatient] = useState<Patient | null>(null);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [search, setSearch] = useState('');

  // Admin merge state
  const [mergeSource, setMergeSource] = useState(searchParams.get('mergeSource') ?? '');
  const [mergeTarget, setMergeTarget] = useState('');
  const [mergeReason, setMergeReason] = useState('');

  const loadPatients = async (q = '') => {
    setPatients(await api.searchPatients(q));
  };

  useEffect(() => {
    loadPatients();
  }, []);

  // Pre-fill from query params (e.g., Demo Scenarios)
  useEffect(() => {
    const pName = searchParams.get('prefillName');
    const pDob = searchParams.get('prefillDob');
    const pMob = searchParams.get('prefillMobile');
    const mSource = searchParams.get('mergeSource');
    if (pName || pDob || pMob) {
      setForm((f) => ({
        ...f,
        fullName: pName ?? f.fullName,
        dob: pDob ?? f.dob,
        ageInput: pDob ? String(calculateAgeYears(pDob)) : f.ageInput,
        mobile: pMob ?? f.mobile,
      }));
      setDismissedDuplicates(false);
    }
    if (mSource) setMergeSource(mSource);
  }, [searchParams]);

  // Live duplicate detection while typing
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      if (
        form.fullName.trim().length >= 3 ||
        form.mobile.replace(/\D/g, '').length >= 10 ||
        form.dob
      ) {
        try {
          const matches = await api.findPossibleDuplicates({
            fullName: form.fullName,
            dob: form.dob,
            mobile: form.mobile,
          });
          setDuplicates(matches);
        } catch {
          setDuplicates([]);
        }
      } else {
        setDuplicates([]);
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [form.fullName, form.dob, form.mobile]);

  const handleAgeChange = (val: string) => {
    const ageNum = Number(val);
    if (val && !Number.isNaN(ageNum) && ageNum >= 0 && ageNum <= 120) {
      const approxYear = new Date().getFullYear() - Math.floor(ageNum);
      setForm((f) => ({ ...f, ageInput: val, dob: `${approxYear}-01-01` }));
    } else {
      setForm((f) => ({ ...f, ageInput: val }));
    }
  };

  const handleDobChange = (val: string) => {
    const yrs = val ? String(calculateAgeYears(val)) : '';
    setForm((f) => ({ ...f, dob: val, ageInput: yrs }));
  };

  const goNextStep = () => {
    const nextErrs: Record<string, string> = {};
    if (step === 1) {
      if (form.fullName.trim().length < 2) nextErrs.fullName = 'Full name is required';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(form.dob)) {
        nextErrs.dob = 'Enter a valid date of birth (YYYY-MM-DD)';
      }
      if (Object.keys(nextErrs).length > 0) {
        setErrors(nextErrs);
        return;
      }
      setErrors({});
      setStep(2);
    } else if (step === 2) {
      if (!/^\d{10}$/.test(form.mobile.replace(/\D/g, ''))) {
        nextErrs.mobile = 'Enter a valid 10-digit Indian mobile number';
      }
      if (form.address.trim().length < 5) nextErrs.address = 'Residential address is required';
      if (!isValidAbha(form.abhaNumber)) {
        nextErrs.abhaNumber = 'ABHA number must contain exactly 14 digits';
      }
      if (Object.keys(nextErrs).length > 0) {
        setErrors(nextErrs);
        return;
      }
      setErrors({});
      setStep(3);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();

    const parsed = regSchema.safeParse({
      ...form,
      mobile: form.mobile.replace(/\D/g, ''),
    });
    if (!parsed.success) {
      const errs: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        errs[String(i.path[0])] = i.message;
      });
      setErrors(errs);
      if (errs.fullName || errs.dob) setStep(1);
      else if (errs.mobile || errs.address || errs.abhaNumber) setStep(2);
      else setStep(3);
      return;
    }
    setErrors({});

    const payload = {
      fullName: parsed.data.fullName,
      dob: parsed.data.dob,
      gender: parsed.data.gender,
      mobile: parsed.data.mobile,
      address: parsed.data.address,
      abhaNumber: parsed.data.abhaNumber,
      allergies: (parsed.data.allergiesText ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      consentAccepted: true,
      consentWordingVersion: CONSENT_VERSION,
    };

    if (!isOnline) {
      await enqueueOfflineOperation('REGISTER_PATIENT', payload);
      await refreshCount();
      showToast({
        type: 'info',
        title: 'Registration queued offline',
        message: 'Saved in the encrypted outbox and will sync automatically when online.',
      });
      setForm({
        fullName: '',
        dob: '',
        ageInput: '',
        gender: 'MALE',
        mobile: '',
        address: '',
        abhaNumber: '',
        allergiesText: '',
        consentAccepted: false,
      });
      setStep(1);
      return;
    }

    try {
      const created = await api.registerPatient(payload);
      setRegisteredPatient(created);
      showToast({
        type: 'success',
        title: `Registered ${created.fullName}`,
        message: `Permanent UHID ${created.uhid} generated.`,
      });
      setForm({
        fullName: '',
        dob: '',
        ageInput: '',
        gender: 'MALE',
        mobile: '',
        address: '',
        abhaNumber: '',
        allergiesText: '',
        consentAccepted: false,
      });
      setStep(1);
      setDuplicates([]);
      setDismissedDuplicates(false);
      loadPatients(search);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Registration failed',
        message: err instanceof Error ? err.message : 'Check the highlighted fields and try again.',
      });
    }
  };

  const quickUnknown = async (gender: 'MALE' | 'FEMALE') => {
    try {
      const created = await api.registerUnknownEmergency(gender);
      setRegisteredPatient(created);
      showToast({
        type: 'success',
        title: `Emergency record created: ${created.fullName}`,
        message: `UHID ${created.uhid} issued. Merge into verified identity once known.`,
      });
      loadPatients(search);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Emergency registration failed',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleMerge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mergeSource || !mergeTarget || !mergeReason.trim()) {
      showToast({
        type: 'error',
        title: 'Incomplete merge details',
        message: 'Select both the retiring source record and surviving target UHID, and type a reason.',
      });
      return;
    }
    try {
      const target = await api.mergePatients(mergeSource, mergeTarget, mergeReason);
      showToast({
        type: 'success',
        title: `Merged into ${target.uhid}`,
        message: 'All visits, notes, and invoices have been linked to the surviving UHID.',
      });
      setMergeSource('');
      setMergeTarget('');
      setMergeReason('');
      loadPatients(search);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Merge failed',
        message: err instanceof Error ? err.message : 'Verify both records are distinct.',
      });
    }
  };

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <section className="space-y-5 lg:col-span-7">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Patient Registration & UHID</h1>
            <p className="text-sm text-slate-600">
              3-step registration with check-digit UHID, duplicate screening, and DPDP consent.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => quickUnknown('MALE')}
              className="min-h-[44px] rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
            >
              Emergency Unknown Male
            </button>
            <button
              type="button"
              onClick={() => quickUnknown('FEMALE')}
              className="min-h-[44px] rounded-lg bg-red-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-800 whitespace-nowrap"
            >
              Emergency Unknown Female
            </button>
          </div>
        </div>

        {/* Success Card with Printable Wristband / ID Card + Next Action */}
        {registeredPatient && (
          <div className="space-y-4 rounded-2xl border-2 border-emerald-400 bg-emerald-50 p-5">
            <div className="no-print flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
                <div>
                  <div className="text-base font-bold text-emerald-950">
                    Patient Registered Successfully
                  </div>
                  <div className="mt-0.5 text-sm text-emerald-900">
                    {registeredPatient.fullName} · Permanent UHID:{' '}
                    <span className="font-mono font-bold">{registeredPatient.uhid}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRegisteredPatient(null)}
                className="text-xs font-semibold text-emerald-900 underline"
              >
                Dismiss
              </button>
            </div>

            {/* Printable Wristband / Patient Card */}
            <div className="rounded-xl border border-slate-300 bg-white p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-2">
                <span className="font-display font-bold text-teal-900">
                  Sunrise Care Hospital — Patient ID Card
                </span>
                <span className="font-mono text-base font-bold text-slate-950">
                  {registeredPatient.uhid}
                </span>
              </div>
              <div className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                <div>
                  <strong>Name:</strong> {registeredPatient.fullName}
                </div>
                <div>
                  <strong>DOB / Sex:</strong> {registeredPatient.dob} ({registeredPatient.gender})
                </div>
                <div>
                  <strong>Mobile:</strong> {maskMobile(registeredPatient.mobile)}
                </div>
                <div>
                  <strong>Allergies:</strong>{' '}
                  <span className="font-semibold text-red-700">
                    {registeredPatient.allergies.length > 0
                      ? registeredPatient.allergies.join(', ')
                      : 'None recorded'}
                  </span>
                </div>
              </div>
            </div>

            <div className="no-print flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print wristband / card
              </button>
              <Link
                to={`/appointments?patientId=${registeredPatient.id}`}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900"
              >
                <CalendarClock className="h-4 w-4" aria-hidden="true" />
                Book appointment
              </Link>
            </div>
          </div>
        )}

        {/* 3-Step Registration Wizard */}
        <form
          onSubmit={handleRegister}
          className="no-print space-y-5 rounded-2xl border border-slate-200 bg-white p-5"
        >
          {/* Stepper Header */}
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                [1, '1. Identity'],
                [2, '2. Contact & ABHA'],
                [3, '3. Consent'],
              ] as const
            ).map(([num, label]) => (
              <button
                key={num}
                type="button"
                onClick={() => setStep(num)}
                className={`min-h-[44px] rounded-lg border px-3 py-2 text-xs font-bold transition-colors sm:text-sm ${
                  step === num
                    ? 'border-teal-700 bg-teal-50 text-teal-950'
                    : step > num
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                      : 'border-slate-200 bg-slate-50 text-slate-600'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {step === 1 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label htmlFor="reg-name" className="block text-sm font-semibold text-slate-800">
                  Full Name *
                </label>
                <input
                  id="reg-name"
                  value={form.fullName}
                  onChange={(e) => {
                    setDismissedDuplicates(false);
                    setForm({ ...form, fullName: e.target.value });
                  }}
                  placeholder="e.g., Ramesh Patel"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
                />
                {errors.fullName && (
                  <p className="mt-1 text-xs font-semibold text-red-700">{errors.fullName}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-dob" className="block text-sm font-semibold text-slate-800">
                  Date of Birth *
                </label>
                <input
                  id="reg-dob"
                  type="date"
                  value={form.dob}
                  onChange={(e) => {
                    setDismissedDuplicates(false);
                    handleDobChange(e.target.value);
                  }}
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
                />
                {errors.dob && (
                  <p className="mt-1 text-xs font-semibold text-red-700">{errors.dob}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-age" className="block text-sm font-semibold text-slate-800">
                  Or Approximate Age (Years)
                </label>
                <input
                  id="reg-age"
                  type="number"
                  min={0}
                  max={120}
                  value={form.ageInput}
                  onChange={(e) => handleAgeChange(e.target.value)}
                  placeholder="e.g., 45"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base tabular-nums"
                />
              </div>

              <div>
                <label htmlFor="reg-gender" className="block text-sm font-semibold text-slate-800">
                  Gender *
                </label>
                <select
                  id="reg-gender"
                  value={form.gender}
                  onChange={(e) =>
                    setForm({ ...form, gender: e.target.value as 'MALE' | 'FEMALE' | 'OTHER' })
                  }
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base"
                >
                  <option value="MALE">Male</option>
                  <option value="FEMALE">Female</option>
                  <option value="OTHER">Other</option>
                </select>
              </div>

              <div>
                <label htmlFor="reg-allergies" className="block text-sm font-semibold text-slate-800">
                  Known Allergies (comma-separated)
                </label>
                <input
                  id="reg-allergies"
                  value={form.allergiesText}
                  onChange={(e) => setForm({ ...form, allergiesText: e.target.value })}
                  placeholder="Penicillin, Aspirin"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="reg-mobile" className="block text-sm font-semibold text-slate-800">
                  Mobile Number (10 digits) *
                </label>
                <input
                  id="reg-mobile"
                  value={form.mobile}
                  onChange={(e) => setForm({ ...form, mobile: e.target.value })}
                  placeholder="900000XXXX"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base"
                />
                <p className="mt-1 text-xs text-slate-500">
                  Family members can safely share one mobile number without triggering false merges.
                </p>
                {errors.mobile && (
                  <p className="mt-1 text-xs font-semibold text-red-700">{errors.mobile}</p>
                )}
              </div>

              <div>
                <label htmlFor="reg-abha" className="block text-sm font-semibold text-slate-800">
                  ABHA Number (Optional 14 digits)
                </label>
                <input
                  id="reg-abha"
                  value={form.abhaNumber}
                  onChange={(e) => setForm({ ...form, abhaNumber: e.target.value })}
                  placeholder="91-0000-0000-0001"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-base"
                />
                {errors.abhaNumber && (
                  <p className="mt-1 text-xs font-semibold text-red-700">{errors.abhaNumber}</p>
                )}
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="reg-address" className="block text-sm font-semibold text-slate-800">
                  Residential Address *
                </label>
                <input
                  id="reg-address"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="Flat / Street, Locality, City, PIN"
                  className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
                />
                {errors.address && (
                  <p className="mt-1 text-xs font-semibold text-red-700">{errors.address}</p>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm">
                <div className="font-bold text-slate-900">Review Before Generating UHID</div>
                <div className="mt-2 grid gap-1 sm:grid-cols-2">
                  <div>
                    <span className="text-slate-600">Name:</span> <strong>{form.fullName}</strong>
                  </div>
                  <div>
                    <span className="text-slate-600">DOB / Sex:</span>{' '}
                    <strong>
                      {form.dob} · {form.gender}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Mobile:</span>{' '}
                    <strong className="font-mono">{form.mobile}</strong>
                  </div>
                  <div>
                    <span className="text-slate-600">Address:</span> <strong>{form.address}</strong>
                  </div>
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-teal-200 bg-teal-50/50 p-4">
                <div className="text-sm font-bold text-slate-900">
                  Standalone Patient Consent Notice · {CONSENT_VERSION}
                </div>
                <p className="text-sm leading-relaxed text-slate-700">
                  I consent to Sunrise Care Hospital collecting and storing my demographic and
                  clinical records for clinical treatment, diagnostics, pharmacy dispensing, and GST
                  billing. Access is role-restricted and every view or edit is logged for audit.
                </p>
                <label className="flex min-h-[44px] cursor-pointer items-center gap-3 pt-1 text-sm font-semibold text-slate-900">
                  <input
                    type="checkbox"
                    checked={form.consentAccepted}
                    onChange={(e) => setForm({ ...form, consentAccepted: e.target.checked })}
                    className="h-5 w-5 rounded border-slate-400"
                  />
                  Patient or authorized attendant has read and accepted this consent notice
                </label>
                {errors.consentAccepted && (
                  <p className="text-xs font-semibold text-red-700">{errors.consentAccepted}</p>
                )}
              </div>
            </div>
          )}

          {/* Live Inline Duplicate Side-by-Side Comparison */}
          {duplicates.length > 0 && !dismissedDuplicates && (
            <div className="space-y-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-950">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                Possible Duplicate Patient — Compare Side-by-Side
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1 rounded-lg border border-amber-200 bg-white p-3 text-sm">
                  <div className="text-xs font-semibold uppercase text-slate-500">
                    New Entry You Are Typing
                  </div>
                  <div className="font-bold text-slate-900">{form.fullName || '—'}</div>
                  <div className="font-mono text-xs text-slate-700">DOB: {form.dob || '—'}</div>
                  <div className="font-mono text-xs text-slate-700">
                    Mobile: {form.mobile ? maskMobile(form.mobile) : '—'}
                  </div>
                </div>

                {duplicates.map((d) => (
                  <div
                    key={d.patient.id}
                    className="space-y-2 rounded-lg border border-amber-300 bg-white p-3 text-sm"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-teal-900">
                        {d.patient.uhid}
                      </span>
                      <span className="text-xs font-bold text-amber-900 tabular-nums">
                        {d.score}% match
                      </span>
                    </div>
                    <div className="font-bold text-slate-900">{d.patient.fullName}</div>
                    <div className="font-mono text-xs text-slate-700">
                      DOB: {d.patient.dob} · Mobile: {maskMobile(d.patient.mobile)}
                    </div>
                    <div className="text-xs text-amber-900">{d.reasons.join(' · ')}</div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          showToast({
                            type: 'info',
                            title: `Using existing UHID ${d.patient.uhid}`,
                            message: `Opening Appointments for ${d.patient.fullName}.`,
                          });
                          navigate(`/appointments?patientId=${d.patient.id}`);
                        }}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-teal-800 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-900"
                      >
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        This is the same person
                      </button>
                      <button
                        type="button"
                        onClick={() => setDismissedDuplicates(true)}
                        className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                      >
                        Different person
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Step Navigation Buttons */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4">
            {step > 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                Back
              </button>
            ) : (
              <div />
            )}

            {step < 3 ? (
              <button
                type="button"
                onClick={goNextStep}
                className="min-h-[44px] rounded-lg bg-teal-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-900"
              >
                Continue to Step {step + 1}
              </button>
            ) : (
              <button
                type="submit"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-800 px-5 py-2.5 text-sm font-semibold text-white hover:bg-teal-900"
              >
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                {isOnline ? 'Generate Permanent UHID & Register' : 'Queue Registration Offline'}
              </button>
            )}
          </div>
        </form>

        {/* Role-restricted Admin Merge for Duplicates & Unknown Emergency Identity Resolution */}
        {user?.role === 'ADMIN' && (
          <form
            onSubmit={handleMerge}
            className="no-print space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
          >
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Admin Identity & Duplicate UHID Merge
              </h2>
              <p className="text-sm text-slate-600">
                Merge a duplicate or Unknown Male/Female #N emergency entry into the surviving UHID.
                Preserves full audit history.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <select
                aria-label="Source patient record to retire"
                value={mergeSource}
                onChange={(e) => setMergeSource(e.target.value)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white p-2 text-sm"
              >
                <option value="">Source Record (Retire / Unknown #N)</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.uhid} — {p.fullName}
                  </option>
                ))}
              </select>
              <select
                aria-label="Target surviving UHID"
                value={mergeTarget}
                onChange={(e) => setMergeTarget(e.target.value)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white p-2 text-sm"
              >
                <option value="">Surviving Target UHID</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.uhid} — {p.fullName}
                  </option>
                ))}
              </select>
            </div>
            <input
              value={mergeReason}
              onChange={(e) => setMergeReason(e.target.value)}
              placeholder="Mandatory audit reason (e.g., Verified identity of Unknown Male #1 via family ID)"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
            >
              Execute Audited Merge
            </button>
          </form>
        )}
      </section>

      <aside className="no-print space-y-3 lg:col-span-5">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              loadPatients(e.target.value);
            }}
            placeholder="Search UHID, patient name, or mobile..."
            className="min-h-[44px] w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm"
          />
        </div>

        <div className="max-h-[720px] divide-y divide-slate-100 overflow-y-auto rounded-2xl border border-slate-200 bg-white">
          {patients.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              No matching synthetic patients found.
            </div>
          ) : (
            patients.slice(0, 60).map((p) => (
              <div key={p.id} className="px-4 py-3 text-sm hover:bg-slate-50">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">{p.fullName}</span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-teal-900">
                    {p.uhid}
                  </span>
                </div>
                <div className="mt-1 text-xs tabular-nums text-slate-600">
                  {p.gender} · DOB {p.dob} ({calculateAgeYears(p.dob)}y) · Mobile{' '}
                  <span className="font-mono">{maskMobile(p.mobile)}</span>
                </div>
                <div className="mt-1 text-xs text-slate-500">
                  Consent {p.consent.wordingVersion} ·{' '}
                  {new Date(p.consent.acceptedAt).toLocaleDateString()}
                  {p.abhaNumber ? ` · ABHA ${p.abhaNumber}` : ''}
                </div>
                {p.isUnknownEmergency && (
                  <div className="mt-1 text-xs font-bold text-red-700">
                    Emergency Unknown — Pending Identity Merge
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </aside>
    </div>
  );
}
export default RegistrationPage;
