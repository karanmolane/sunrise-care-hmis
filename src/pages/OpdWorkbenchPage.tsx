import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { SpecialtyTemplates } from '../components/SpecialtyTemplates';
import { PrintablePrescription } from '../components/PrintablePrescription';
import { calculateAgeYears, maskMobile } from '../utils/security';
import type {
  Drug,
  FrequencyCode,
  MealRelation,
  Patient,
  Prescription,
  PrescriptionItem,
  Specialty,
} from '../types/hmis';

const DOSAGE_PRESETS: {
  label: string;
  dose: string;
  frequency: FrequencyCode;
  mealRelation: MealRelation;
  durationDays: number;
}[] = [
  { label: '1-0-1 · 5 days', dose: '1 tablet', frequency: 'TWICE_DAILY', mealRelation: 'AFTER_FOOD', durationDays: 5 },
  { label: '1-1-1 · 3 days', dose: '1 tablet', frequency: 'THRICE_DAILY', mealRelation: 'AFTER_FOOD', durationDays: 3 },
  { label: '1-0-0 · 7 days', dose: '1 tablet', frequency: 'ONCE_DAILY', mealRelation: 'BEFORE_FOOD', durationDays: 7 },
  { label: '0-0-1 · 10 days', dose: '1 tablet', frequency: 'AT_BEDTIME', mealRelation: 'AFTER_FOOD', durationDays: 10 },
];

const FAVOURITE_GENERICS = ['Paracetamol', 'Pantoprazole', 'Cetirizine', 'Amoxicillin'];

export function OpdWorkbenchPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { patientId: routePatientId } = useParams();
  const [searchParams] = useSearchParams();
  const visitIdParam = searchParams.get('visitId') ?? '';
  const specialtyParam = searchParams.get('specialty') as Specialty | null;

  const [assignedPatients, setAssignedPatients] = useState<Patient[]>([]);
  const [activePatientId, setActivePatientId] = useState(routePatientId ?? '');
  const [summary, setSummary] = useState<Awaited<ReturnType<typeof api.getOpdSummary>> | null>(
    null
  );
  const [drugs, setDrugs] = useState<Drug[]>([]);
  const [drugQuery, setDrugQuery] = useState('');
  const [specialty, setSpecialty] = useState<Specialty>(
    specialtyParam ?? user?.specialty ?? 'GENERAL_MEDICINE'
  );

  // Clinical note editor state
  const [editingNoteId, setEditingNoteId] = useState<string | undefined>(undefined);
  const [lastSavedVersion, setLastSavedVersion] = useState<number | null>(null);
  const [chiefComplaint, setChiefComplaint] = useState('');
  const [examination, setExamination] = useState('');
  const [diagnosis, setDiagnosis] = useState('');
  const [plan, setPlan] = useState('');
  const [specialtyData, setSpecialtyData] = useState<Record<string, unknown>>({});

  // Prescription builder state
  const [selectedDrugId, setSelectedDrugId] = useState('');
  const [dose, setDose] = useState('1 tablet');
  const [route, setRoute] = useState<PrescriptionItem['route']>('Oral');
  const [frequency, setFrequency] = useState<FrequencyCode>('TWICE_DAILY');
  const [mealRelation, setMealRelation] = useState<MealRelation>('AFTER_FOOD');
  const [durationDays, setDurationDays] = useState(5);
  const [itemNotes, setItemNotes] = useState('');
  const [rxItems, setRxItems] = useState<PrescriptionItem[]>([]);
  const [rxWarnings, setRxWarnings] = useState<string[]>([]);
  const [overrideReason, setOverrideReason] = useState('');
  const [warningsDismissed, setWarningsDismissed] = useState(false);
  const [printedRx, setPrintedRx] = useState<Prescription | null>(null);

  useEffect(() => {
    Promise.all([api.searchPatients(''), api.listDrugs('')]).then(([pList, dList]) => {
      setAssignedPatients(pList);
      setDrugs(dList);
      if (dList[0]) setSelectedDrugId(dList[0].id);
      if (!activePatientId && pList[0]) setActivePatientId(pList[0].id);
    });
  }, []);

  useEffect(() => {
    if (routePatientId) setActivePatientId(routePatientId);
  }, [routePatientId]);

  useEffect(() => {
    if (specialtyParam) setSpecialty(specialtyParam);
  }, [specialtyParam]);

  const loadSummary = async (pid: string) => {
    if (!pid) return;
    try {
      const data = await api.getOpdSummary(pid);
      setSummary(data);
      setPrintedRx(data.prescriptions[0] ?? null);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Cannot open patient chart',
        message:
          err instanceof Error
            ? err.message
            : 'If this patient is outside your assignment, use Break-Glass in the top bar.',
      });
    }
  };

  useEffect(() => {
    loadSummary(activePatientId);
    setRxItems([]);
    setRxWarnings([]);
    setWarningsDismissed(false);
    setOverrideReason('');
    setLastSavedVersion(null);
  }, [activePatientId]);

  const filteredDrugs = useMemo(() => {
    const q = drugQuery.trim().toLowerCase();
    if (!q) return drugs.slice(0, 60);
    return drugs
      .filter(
        (d) =>
          d.genericName.toLowerCase().includes(q) ||
          d.brandName.toLowerCase().includes(q) ||
          d.strength.toLowerCase().includes(q)
      )
      .slice(0, 40);
  }, [drugs, drugQuery]);

  const favouriteDrugs = useMemo(
    () =>
      FAVOURITE_GENERICS.map((g) =>
        drugs.find((d) => d.genericName.toLowerCase().includes(g.toLowerCase()))
      ).filter((d): d is Drug => Boolean(d)),
    [drugs]
  );

  const startConsult = async () => {
    const visit =
      summary?.visits.find((v) => v.id === visitIdParam) ??
      summary?.visits.find((v) => v.status === 'WAITING') ??
      summary?.visits[0];
    if (!visit) {
      showToast({
        type: 'error',
        title: 'No active visit found',
        message: 'Book an appointment or walk-in token for this patient first.',
      });
      return;
    }
    try {
      await api.startConsultation(visit.id);
      showToast({
        type: 'success',
        title: 'Consultation started',
        message: 'Waiting time clock stopped for this visit.',
      });
      loadSummary(activePatientId);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not start consultation',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const signNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary || !chiefComplaint.trim() || !diagnosis.trim()) {
      showToast({
        type: 'error',
        title: 'Missing required note fields',
        message: 'Enter both Chief Complaint and Diagnosis before signing.',
      });
      return;
    }
    try {
      const visitId = visitIdParam || summary.visits[0]?.id || 'ad-hoc';
      const saved = await api.saveClinicalNote({
        existingNoteId: editingNoteId,
        visitId,
        patientId: summary.patient.id,
        chiefComplaint,
        examination,
        diagnosis,
        plan,
        specialtyData,
      });
      const ver = saved.versions.length;
      setLastSavedVersion(ver);
      showToast({
        type: 'success',
        title: `Saved as version ${ver}`,
        message:
          ver > 1
            ? `Amendment v${ver} locked; prior versions remain visible and immutable.`
            : 'Clinical note signed and locked.',
      });
      setEditingNoteId(undefined);
      setChiefComplaint('');
      setExamination('');
      setDiagnosis('');
      setPlan('');
      setSpecialtyData({});
      loadSummary(activePatientId);
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to sign note',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const runSafetyCheck = async (items: PrescriptionItem[]) => {
    if (!summary) return;
    const warnings = await api.checkPrescriptionSafety(summary.patient.id, items);
    setRxWarnings(warnings);
    setWarningsDismissed(false);
  };

  const addMedicineByDrug = async (d: Drug) => {
    if (!summary) return;
    const next: PrescriptionItem[] = [
      ...rxItems,
      {
        drugId: d.id,
        genericName: d.genericName,
        brandName: d.brandName,
        strength: d.strength,
        route,
        dose,
        frequency,
        mealRelation,
        durationDays,
        notes: itemNotes.trim() || undefined,
      },
    ];
    setRxItems(next);
    setItemNotes('');
    await runSafetyCheck(next);
  };

  const addSelectedMedicine = async () => {
    const d = drugs.find((x) => x.id === selectedDrugId) ?? filteredDrugs[0];
    if (!d) return;
    await addMedicineByDrug(d);
  };

  const removeMedicine = async (idx: number) => {
    const next = rxItems.filter((_, i) => i !== idx);
    setRxItems(next);
    await runSafetyCheck(next);
  };

  const repeatLastPrescription = async () => {
    const last = summary?.prescriptions[0];
    if (!last || last.items.length === 0) {
      showToast({
        type: 'info',
        title: 'No past prescription found',
        message: 'Add medicines manually for this patient’s first prescription.',
      });
      return;
    }
    const cloned = last.items.map((it) => ({ ...it, dispensedQuantity: 0 }));
    setRxItems(cloned);
    await runSafetyCheck(cloned);
    showToast({
      type: 'info',
      title: 'Repeated last prescription',
      message: `Loaded ${cloned.length} medicine(s) and re-ran allergy/interaction checks.`,
    });
  };

  const signAndPrintPrescription = async (triggerPrint: boolean) => {
    if (!summary || rxItems.length === 0) return;
    if (rxWarnings.length > 0 && !warningsDismissed) {
      showToast({
        type: 'error',
        title: 'Safety warning requires acknowledgement',
        message:
          'Review the red clinical warning panel and enter a clinical override reason (or remove the conflicting drug) before signing.',
      });
      return;
    }
    try {
      const visitId = visitIdParam || summary.visits[0]?.id || 'ad-hoc';
      const acknowledged =
        rxWarnings.length > 0
          ? [...rxWarnings, `Override reason: ${overrideReason.trim()}`]
          : [];
      const created = await api.createPrescription({
        visitId,
        patientId: summary.patient.id,
        items: rxItems,
        warningsAcknowledged: acknowledged,
      });
      setPrintedRx(created);
      setRxItems([]);
      setRxWarnings([]);
      setWarningsDismissed(false);
      setOverrideReason('');
      showToast({
        type: 'success',
        title: 'Prescription signed',
        message: 'Ready to print in English, Hindi, or Marathi (plain language, no Latin codes).',
      });
      await loadSummary(activePatientId);
      if (triggerPrint) {
        window.setTimeout(() => window.print(), 200);
      }
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Failed to save prescription',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const latestVitals = summary?.vitals[0];

  return (
    <div className="space-y-4">
      {/* Patient Selector & Sticky Patient Safety Header */}
      <div className="no-print sticky top-8 z-20 space-y-2 rounded-2xl border border-slate-200 bg-white/95 p-3.5 shadow-sm backdrop-blur">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <label htmlFor="opd-patient" className="text-xs font-bold text-slate-700">
              Patient
            </label>
            <select
              id="opd-patient"
              value={activePatientId}
              onChange={(e) => setActivePatientId(e.target.value)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium"
            >
              {assignedPatients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.uhid} — {p.fullName}
                </option>
              ))}
            </select>
            {summary && (
              <div className="text-sm text-slate-700">
                <strong className="text-slate-950">{summary.patient.fullName}</strong> ·{' '}
                {calculateAgeYears(summary.patient.dob)}y · {summary.patient.gender} ·{' '}
                <span className="font-mono text-xs text-teal-900">{summary.patient.uhid}</span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Specialty template"
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value as Specialty)}
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="GENERAL_MEDICINE">General Medicine</option>
              <option value="PAEDIATRICS">Paediatrics (Growth Chart)</option>
              <option value="GYNAECOLOGY">Gynaecology (ANC)</option>
              <option value="DENTAL">Dental (FDI Tooth Chart)</option>
              <option value="CARDIOLOGY">Cardiology</option>
            </select>
            <button
              type="button"
              onClick={startConsult}
              className="min-h-[44px] rounded-lg bg-teal-800 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-900 whitespace-nowrap"
            >
              Start Consultation
            </button>
          </div>
        </div>

        {/* Prominent Red Allergy Banner */}
        {summary && summary.patient.allergies.length > 0 && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 rounded-xl border-2 border-red-400 bg-red-600 px-4 py-2 text-sm font-bold text-white"
          >
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>KNOWN ALLERGIES: {summary.patient.allergies.join(' · ')}</span>
          </div>
        )}
      </div>

      {summary && (
        <>
          {/* 3-Column Clinical Desktop Workspace */}
          <div className="no-print grid items-start gap-5 lg:grid-cols-12">
            {/* Column 1: Patient History Timeline & Latest Vitals */}
            <aside className="space-y-4 lg:col-span-3">
              <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
                <div className="font-bold text-slate-900">Demographics & Active Problems</div>
                <div className="text-slate-600">
                  DOB {summary.patient.dob} · Mobile {maskMobile(summary.patient.mobile)}
                </div>
                <div className="border-t border-slate-100 pt-2">
                  <div className="font-semibold text-slate-800">Active Problems</div>
                  <div className="mt-1 text-slate-700">
                    {summary.patient.activeProblems.length > 0
                      ? summary.patient.activeProblems.join(' · ')
                      : 'None recorded'}
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-bold text-slate-900">Latest Nurse Vitals</h3>
                  {latestVitals && (
                    <span className="font-mono text-[11px] text-slate-500">
                      {new Date(latestVitals.recordedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
                {latestVitals ? (
                  <div className="mt-2.5 grid grid-cols-2 gap-2 font-mono tabular-nums">
                    <div>
                      <span className="font-sans text-slate-500">BP </span>
                      <strong>
                        {latestVitals.bpSystolic}/{latestVitals.bpDiastolic}
                      </strong>
                    </div>
                    <div>
                      <span className="font-sans text-slate-500">HR </span>
                      <strong>{latestVitals.pulseBpm}</strong>
                    </div>
                    <div>
                      <span className="font-sans text-slate-500">Temp </span>
                      <strong>{latestVitals.tempCelsius.toFixed(1)}°C</strong>
                    </div>
                    <div>
                      <span className="font-sans text-slate-500">SpO2 </span>
                      <strong>{latestVitals.spo2Percent}%</strong>
                    </div>
                    <div className="col-span-2">
                      <span className="font-sans text-slate-500">Wt / Ht </span>
                      <strong>
                        {latestVitals.weightKg} kg · {latestVitals.heightCm} cm
                      </strong>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-slate-500">No vitals recorded yet.</p>
                )}
              </div>

              <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 text-xs">
                <h3 className="font-bold text-slate-900">
                  History Timeline ({summary.notes.length} notes · {summary.prescriptions.length}{' '}
                  Rx)
                </h3>
                {summary.notes.length === 0 ? (
                  <p className="text-slate-500">No signed notes yet.</p>
                ) : (
                  <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
                    {summary.notes.map((n) => (
                      <div
                        key={n.id}
                        className="space-y-1.5 border-l-2 border-teal-600 pl-3"
                      >
                        {n.versions.map((v) => (
                          <div key={v.version}>
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-900">
                                v{v.version} · {v.diagnosis}
                              </span>
                              <span className="font-mono text-[10px] text-slate-500">
                                {new Date(v.signedAt).toLocaleDateString()}
                              </span>
                            </div>
                            <div className="text-slate-600">{v.chiefComplaint}</div>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const latest = n.versions[n.versions.length - 1];
                            setEditingNoteId(n.id);
                            setChiefComplaint(latest.chiefComplaint);
                            setExamination(latest.examination);
                            setDiagnosis(latest.diagnosis);
                            setPlan(latest.plan);
                            setSpecialtyData(latest.specialtyData);
                          }}
                          className="text-xs font-semibold text-teal-800 underline"
                        >
                          Amend (creates v{n.versions.length + 1})
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {summary.prescriptions.length > 0 && (
                  <div className="border-t border-slate-100 pt-2">
                    <div className="mb-1 font-semibold text-slate-800">Past Prescriptions</div>
                    <div className="divide-y divide-slate-100">
                      {summary.prescriptions.slice(0, 4).map((rx) => (
                        <button
                          key={rx.id}
                          type="button"
                          onClick={() => setPrintedRx(rx)}
                          className="flex min-h-[36px] w-full items-center justify-between py-1.5 text-left hover:text-teal-900"
                        >
                          <span>
                            {new Date(rx.createdAt).toLocaleDateString()} · {rx.items.length} drug(s)
                          </span>
                          <span className="font-semibold text-teal-800">View</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </aside>

            {/* Column 2: Today's Clinical Note & Specialty Templates */}
            <form
              onSubmit={signNote}
              className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">
                  {editingNoteId ? 'Amending Signed Note (New Version)' : "Today's Clinical Note"}
                </h2>
                <div className="flex items-center gap-2">
                  {lastSavedVersion !== null && (
                    <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Saved as version {lastSavedVersion}
                    </span>
                  )}
                  {editingNoteId && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingNoteId(undefined);
                        setChiefComplaint('');
                        setExamination('');
                        setDiagnosis('');
                        setPlan('');
                      }}
                      className="text-xs font-semibold text-slate-600 underline"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>

              <SpecialtyTemplates
                specialty={specialty}
                data={specialtyData}
                onChange={setSpecialtyData}
              />

              <div className="space-y-3">
                <div>
                  <label htmlFor="note-cc" className="block text-xs font-bold text-slate-800">
                    Chief Complaint *
                  </label>
                  <input
                    id="note-cc"
                    value={chiefComplaint}
                    onChange={(e) => setChiefComplaint(e.target.value)}
                    placeholder="Presenting symptoms and duration"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="note-diag" className="block text-xs font-bold text-slate-800">
                    Diagnosis *
                  </label>
                  <input
                    id="note-diag"
                    value={diagnosis}
                    onChange={(e) => setDiagnosis(e.target.value)}
                    placeholder="Provisional or final diagnosis"
                    className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="note-exam" className="block text-xs font-bold text-slate-800">
                    Clinical Examination
                  </label>
                  <textarea
                    id="note-exam"
                    rows={2}
                    value={examination}
                    onChange={(e) => setExamination(e.target.value)}
                    placeholder="Key physical findings"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="note-plan" className="block text-xs font-bold text-slate-800">
                    Management Plan
                  </label>
                  <textarea
                    id="note-plan"
                    rows={2}
                    value={plan}
                    onChange={(e) => setPlan(e.target.value)}
                    placeholder="Investigations, diet/lifestyle advice, and follow-up"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="min-h-[44px] w-full rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-900"
              >
                {editingNoteId ? 'Sign Amended Version (Immutable)' : 'Sign & Lock Clinical Note'}
              </button>
            </form>

            {/* Column 3: Prescription Builder with Autocomplete, Presets, Favourites & Repeat */}
            <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">Prescription Builder</h2>
                <button
                  type="button"
                  onClick={repeatLastPrescription}
                  className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-teal-300 bg-teal-50 px-2.5 py-1 text-xs font-bold text-teal-900 hover:bg-teal-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Repeat last Rx
                </button>
              </div>

              {/* Quick Doctor Favourites */}
              {favouriteDrugs.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                    <Star className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
                    Quick Favourites
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {favouriteDrugs.map((fav) => (
                      <button
                        key={fav.id}
                        type="button"
                        onClick={() => addMedicineByDrug(fav)}
                        className="min-h-[36px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:border-teal-600 hover:bg-teal-50"
                      >
                        + {fav.genericName}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Searchable Drug Autocomplete */}
              <div className="space-y-2">
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    value={drugQuery}
                    onChange={(e) => {
                      setDrugQuery(e.target.value);
                      const match = drugs.find(
                        (d) =>
                          d.genericName.toLowerCase().includes(e.target.value.toLowerCase()) ||
                          d.brandName.toLowerCase().includes(e.target.value.toLowerCase())
                      );
                      if (match) setSelectedDrugId(match.id);
                    }}
                    placeholder="Type generic or brand (e.g., Amoxicillin, Aspirin)..."
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
                  />
                </div>
                <select
                  aria-label="Matching medicines"
                  value={selectedDrugId}
                  onChange={(e) => setSelectedDrugId(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-xs"
                >
                  {filteredDrugs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.genericName} — {d.brandName} ({d.strength}) · Sch {d.schedule}
                    </option>
                  ))}
                </select>
              </div>

              {/* Plain-Language Dosage Presets */}
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-600">Plain-Language Presets</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {DOSAGE_PRESETS.map((p) => (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => {
                        setDose(p.dose);
                        setFrequency(p.frequency);
                        setMealRelation(p.mealRelation);
                        setDurationDays(p.durationDays);
                      }}
                      className="min-h-[38px] rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-semibold text-slate-800 hover:border-teal-600 hover:bg-teal-50"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={dose}
                  onChange={(e) => setDose(e.target.value)}
                  aria-label="Dose"
                  placeholder="1 tablet"
                  className="min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <select
                  aria-label="Route"
                  value={route}
                  onChange={(e) => setRoute(e.target.value as PrescriptionItem['route'])}
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-white p-1.5 text-xs"
                >
                  {['Oral', 'IV', 'IM', 'Topical', 'Inhalation', 'Drops'].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Frequency"
                  value={frequency}
                  onChange={(e) => setFrequency(e.target.value as FrequencyCode)}
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-white p-1.5 text-xs"
                >
                  <option value="ONCE_DAILY">Once a day</option>
                  <option value="TWICE_DAILY">Twice a day</option>
                  <option value="THRICE_DAILY">Three times a day</option>
                  <option value="FOUR_TIMES">Four times a day</option>
                  <option value="AT_BEDTIME">At bedtime</option>
                  <option value="AS_NEEDED">When needed</option>
                </select>
                <select
                  aria-label="Meal timing"
                  value={mealRelation}
                  onChange={(e) => setMealRelation(e.target.value as MealRelation)}
                  className="min-h-[40px] rounded-lg border border-slate-300 bg-white p-1.5 text-xs"
                >
                  <option value="AFTER_FOOD">After meals</option>
                  <option value="BEFORE_FOOD">Before meals</option>
                  <option value="ANYTIME">Anytime</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={durationDays}
                  onChange={(e) => setDurationDays(Number(e.target.value))}
                  aria-label="Duration in days"
                  className="min-h-[40px] rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={addSelectedMedicine}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Drug
                </button>
              </div>

              {/* Prominent Safety Warning Panel with Dismiss-With-Reason */}
              {rxWarnings.length > 0 && (
                <div
                  role="alert"
                  className="space-y-2.5 rounded-xl border-2 border-red-400 bg-red-50 p-3.5 text-xs text-red-950"
                >
                  <div className="flex items-center gap-1.5 font-bold text-red-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Clinical Safety Warning ({rxWarnings.length})
                  </div>
                  {rxWarnings.map((w, i) => (
                    <div key={i} className="font-medium">
                      • {w}
                    </div>
                  ))}
                  {!warningsDismissed ? (
                    <div className="space-y-2 border-t border-red-200 pt-2">
                      <input
                        value={overrideReason}
                        onChange={(e) => setOverrideReason(e.target.value)}
                        placeholder="Clinical reason to override warning (min 5 chars)..."
                        className="min-h-[40px] w-full rounded-lg border border-red-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                      <button
                        type="button"
                        disabled={overrideReason.trim().length < 5}
                        onClick={() => setWarningsDismissed(true)}
                        className="min-h-[38px] w-full rounded-lg bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        Acknowledge &amp; Override With Reason
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-md bg-white px-2.5 py-1.5 font-semibold text-red-900">
                      Override documented: &ldquo;{overrideReason}&rdquo;
                    </div>
                  )}
                </div>
              )}

              {rxItems.length > 0 && (
                <div className="space-y-3">
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-xs">
                    {rxItems.map((it, i) => (
                      <li key={i} className="flex items-center justify-between gap-2 px-3 py-2.5">
                        <div>
                          <div className="font-bold text-slate-900">
                            {it.genericName}{' '}
                            <span className="font-normal text-slate-600">
                              ({it.brandName} {it.strength})
                            </span>
                          </div>
                          <div className="text-slate-600">
                            {it.dose} · {it.durationDays} days
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeMedicine(i)}
                          aria-label="Remove medicine"
                          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={() => signAndPrintPrescription(true)}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-teal-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-900"
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    Sign and Print Prescription
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Printable Multilingual Prescription Preview */}
          {printedRx && (
            <PrintablePrescription patient={summary.patient} prescription={printedRx} />
          )}
        </>
      )}
    </div>
  );
}
export default OpdWorkbenchPage;
