import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { z } from 'zod';
import { AlertTriangle, Send } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import { maskMobile } from '../utils/security';
import type { Patient, VitalsRecord } from '../types/hmis';

const vitalsSchema = z.object({
  patientId: z.string().min(1, 'Select an assigned patient'),
  bpSystolic: z.number().min(50, 'BP systolic 50–260').max(260),
  bpDiastolic: z.number().min(30, 'BP diastolic 30–160').max(160),
  pulseBpm: z.number().min(30, 'Pulse 30–220 bpm').max(220),
  tempCelsius: z.number().min(34, 'Temp 34–43 °C').max(43),
  spo2Percent: z.number().min(50, 'SpO2 50–100%').max(100),
  weightKg: z.number().min(1, 'Weight 1–250 kg').max(250),
  heightCm: z.number().min(30, 'Height 30–230 cm').max(230),
});

interface VitalAlert {
  level: 'critical' | 'warning';
  text: string;
}

function evaluateAbnormalVitals(v: {
  bpSystolic: number;
  bpDiastolic: number;
  pulseBpm: number;
  tempCelsius: number;
  spo2Percent: number;
}): VitalAlert[] {
  const alerts: VitalAlert[] = [];
  if (v.bpSystolic >= 160 || v.bpDiastolic >= 100) {
    alerts.push({
      level: 'critical',
      text: `BP ${v.bpSystolic}/${v.bpDiastolic} mmHg: High (Hypertensive range — alert consultant promptly)`,
    });
  } else if (v.bpSystolic >= 140 || v.bpDiastolic >= 90) {
    alerts.push({
      level: 'warning',
      text: `BP ${v.bpSystolic}/${v.bpDiastolic} mmHg: Elevated`,
    });
  } else if (v.bpSystolic < 90 || v.bpDiastolic < 60) {
    alerts.push({
      level: 'critical',
      text: `BP ${v.bpSystolic}/${v.bpDiastolic} mmHg: Low (Hypotension)`,
    });
  }

  if (v.spo2Percent < 94) {
    alerts.push({
      level: 'critical',
      text: `SpO2 ${v.spo2Percent}%: Low oxygen saturation (Normal ≥ 95%)`,
    });
  }

  if (v.tempCelsius >= 38.0) {
    alerts.push({
      level: v.tempCelsius >= 39.5 ? 'critical' : 'warning',
      text: `Temp ${v.tempCelsius.toFixed(1)} °C: Fever`,
    });
  } else if (v.tempCelsius < 35.5) {
    alerts.push({
      level: 'warning',
      text: `Temp ${v.tempCelsius.toFixed(1)} °C: Low body temperature`,
    });
  }

  if (v.pulseBpm > 100) {
    alerts.push({
      level: v.pulseBpm >= 120 ? 'critical' : 'warning',
      text: `Pulse ${v.pulseBpm} bpm: High heart rate (Tachycardia)`,
    });
  } else if (v.pulseBpm < 55) {
    alerts.push({
      level: 'warning',
      text: `Pulse ${v.pulseBpm} bpm: Low heart rate (Bradycardia)`,
    });
  }

  return alerts;
}

export function NurseVitalsPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [history, setHistory] = useState<VitalsRecord[]>([]);
  const [form, setForm] = useState({
    patientId: searchParams.get('patientId') ?? '',
    bpSystolic: 120,
    bpDiastolic: 80,
    pulseBpm: 76,
    tempCelsius: 36.8,
    spo2Percent: 98,
    weightKg: 65,
    heightCm: 168,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    api.searchPatients('').then((list) => {
      setPatients(list);
      const requested = searchParams.get('patientId');
      if (requested && list.some((p) => p.id === requested)) {
        setForm((f) => ({ ...f, patientId: requested }));
      } else if (!form.patientId && list[0]) {
        setForm((f) => ({ ...f, patientId: list[0].id }));
      }
    });
  }, [searchParams]);

  const loadHistory = async (pid: string) => {
    if (!pid) return;
    try {
      const summary = await api.getOpdSummary(pid);
      setHistory(summary.vitals);
    } catch {
      setHistory([]);
    }
  };

  useEffect(() => {
    loadHistory(form.patientId);
  }, [form.patientId]);

  const abnormalFlags = evaluateAbnormalVitals(form);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = vitalsSchema.safeParse(form);
    if (!parsed.success) {
      const fieldErrs: Record<string, string> = {};
      parsed.error.issues.forEach((i) => {
        fieldErrs[String(i.path[0])] = i.message;
      });
      setErrors(fieldErrs);
      return;
    }
    setErrors({});
    try {
      await api.recordVitals({ ...parsed.data, visitId: 'opd-triage' });
      showToast({
        type: 'success',
        title: 'Vitals sent to doctor',
        message:
          abnormalFlags.length > 0
            ? `Recorded with ${abnormalFlags.length} abnormal alert(s) highlighted on the doctor’s OPD screen.`
            : 'Vitals recorded and synced to the doctor’s OPD workbench.',
      });
      loadHistory(parsed.data.patientId);
    } catch (e2) {
      showToast({
        type: 'error',
        title: 'Unable to save vitals',
        message:
          e2 instanceof Error
            ? e2.message
            : 'If this patient is unassigned, use the Break-Glass button in the top bar.',
      });
    }
  };

  const activePatient = patients.find((p) => p.id === form.patientId);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <section className="space-y-4 lg:col-span-7">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Nurse Triage & Vitals Capture</h1>
          <p className="text-sm text-slate-600">
            Assigned patients only. Use Break-Glass in the top bar for emergency cover.
          </p>
        </div>

        <form
          onSubmit={submit}
          className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5"
        >
          <div>
            <label htmlFor="vit-pat" className="block text-sm font-semibold text-slate-800">
              Assigned Patient
            </label>
            <select
              id="vit-pat"
              value={form.patientId}
              onChange={(e) => setForm({ ...form, patientId: e.target.value })}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2.5 text-base"
            >
              {patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.uhid} — {p.fullName} ({maskMobile(p.mobile)})
                </option>
              ))}
            </select>
            {activePatient && activePatient.allergies.length > 0 && (
              <div className="mt-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-bold text-red-900">
                Allergies: {activePatient.allergies.join(', ')}
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
            {(
              [
                ['bpSystolic', 'BP Systolic', 'mmHg', '1'],
                ['bpDiastolic', 'BP Diastolic', 'mmHg', '1'],
                ['pulseBpm', 'Pulse', 'bpm', '1'],
                ['tempCelsius', 'Temp', '°C', '0.1'],
                ['spo2Percent', 'SpO2', '%', '1'],
                ['weightKg', 'Weight', 'kg', '0.1'],
                ['heightCm', 'Height', 'cm', '0.5'],
              ] as const
            ).map(([key, label, unit, step]) => (
              <div key={key}>
                <label htmlFor={`vit-${key}`} className="block text-xs font-bold text-slate-700">
                  {label} <span className="font-normal text-slate-500">({unit})</span>
                </label>
                <input
                  id={`vit-${key}`}
                  type="number"
                  step={step}
                  value={form[key]}
                  onChange={(e) => setForm({ ...form, [key]: Number(e.target.value) })}
                  className="mt-1 min-h-[48px] w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-lg font-semibold tabular-nums text-slate-900"
                />
                {errors[key] && <p className="mt-1 text-xs font-semibold text-red-700">{errors[key]}</p>}
              </div>
            ))}
          </div>

          {/* Automatic Abnormal Value Flags */}
          {abnormalFlags.length > 0 && (
            <div className="space-y-1.5 rounded-xl border-2 border-red-300 bg-red-50 p-4 text-sm text-red-950">
              <div className="flex items-center gap-2 font-bold text-red-800">
                <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
                Abnormal Vitals Flagged
              </div>
              {abnormalFlags.map((flag, i) => (
                <div key={i} className="font-medium">
                  • {flag.text}
                </div>
              ))}
            </div>
          )}

          <button
            type="submit"
            className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-teal-800 px-5 py-3 text-base font-bold text-white hover:bg-teal-900 sm:w-auto"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            Save &amp; Send to Doctor
          </button>
        </form>
      </section>

      <aside className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
        <h2 className="text-base font-bold text-slate-900">Recorded Vitals History</h2>
        {history.length === 0 ? (
          <p className="text-sm text-slate-500">No prior vitals recorded for this patient.</p>
        ) : (
          <div className="divide-y divide-slate-100 text-sm">
            {history.slice(0, 10).map((v) => {
              const pastAlerts = evaluateAbnormalVitals(v);
              return (
                <div key={v.id} className="space-y-1 py-3">
                  <div className="flex items-center justify-between gap-2 font-mono text-xs text-slate-500">
                    <span>{new Date(v.recordedAt).toLocaleString()}</span>
                    {pastAlerts.length > 0 && (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 font-sans font-bold text-red-800">
                        Abnormal
                      </span>
                    )}
                  </div>
                  <div className="font-mono text-sm tabular-nums text-slate-900">
                    BP {v.bpSystolic}/{v.bpDiastolic} · HR {v.pulseBpm} · T{' '}
                    {v.tempCelsius.toFixed(1)}°C · SpO2 {v.spo2Percent}% · {v.weightKg}kg
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </aside>
    </div>
  );
}
export default NurseVitalsPage;
