import React from 'react';
import type { Specialty } from '../types/hmis';

// FDI Permanent Teeth Numbering (Upper 18-11 | 21-28, Lower 48-41 | 31-38)
const FDI_UPPER = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const FDI_LOWER = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];

export function SpecialtyTemplates({
  specialty,
  data,
  onChange,
}: {
  specialty: Specialty;
  data: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
}) {
  if (specialty === 'DENTAL') {
    const selectedTeeth = (data.affectedTeeth as number[]) ?? [];
    const toggleTooth = (tooth: number) => {
      const next = selectedTeeth.includes(tooth)
        ? selectedTeeth.filter((t) => t !== tooth)
        : [...selectedTeeth, tooth].sort((a, b) => a - b);
      onChange({ ...data, affectedTeeth: next });
    };

    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-bold text-teal-900">
            Dental — FDI Tooth Chart (Select affected teeth)
          </div>
          <div className="font-mono text-xs text-slate-600">
            Selected: {selectedTeeth.length ? selectedTeeth.join(', ') : 'None'}
          </div>
        </div>

        <div className="space-y-1.5 overflow-x-auto">
          <div className="text-[11px] font-medium text-slate-500">Upper Arch (Q1 Right · Q2 Left)</div>
          <div className="grid grid-cols-8 sm:grid-cols-16 gap-1">
            {FDI_UPPER.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleTooth(t)}
                className={`rounded border py-1.5 font-mono text-xs tabular-nums transition-colors ${
                  selectedTeeth.includes(t)
                    ? 'border-red-700 bg-red-700 font-bold text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="pt-1 text-[11px] font-medium text-slate-500">
            Lower Arch (Q4 Right · Q3 Left)
          </div>
          <div className="grid grid-cols-8 sm:grid-cols-16 gap-1">
            {FDI_LOWER.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => toggleTooth(t)}
                className={`rounded border py-1.5 font-mono text-xs tabular-nums transition-colors ${
                  selectedTeeth.includes(t)
                    ? 'border-red-700 bg-red-700 font-bold text-white'
                    : 'border-slate-300 bg-white text-slate-800 hover:bg-slate-100'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <input
          value={String(data.dentalProcedureNotes ?? '')}
          onChange={(e) => onChange({ ...data, dentalProcedureNotes: e.target.value })}
          placeholder="Periodontal / caries / restoration notes"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
        />
      </div>
    );
  }

  if (specialty === 'PAEDIATRICS') {
    const ageMonths = Number(data.ageMonths ?? 36);
    const weight = Number(data.weightKg ?? 14);
    const height = Number(data.heightCm ?? 95);
    const plotX = Math.min(260, Math.max(30, 30 + (ageMonths / 60) * 230));
    const plotY = Math.min(110, Math.max(15, 110 - (weight / 25) * 95));

    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3">
        <div className="text-xs font-bold text-teal-900">
          Paediatrics — WHO Weight-for-Age Growth Chart & Immunisation
        </div>
        <div className="grid gap-2 sm:grid-cols-4">
          <div>
            <label className="block text-[11px] font-medium text-slate-600">Age (months)</label>
            <input
              type="number"
              min={0}
              max={60}
              value={ageMonths}
              onChange={(e) => onChange({ ...data, ageMonths: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600">Weight (kg)</label>
            <input
              type="number"
              step="0.1"
              value={weight}
              onChange={(e) => onChange({ ...data, weightKg: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600">Height (cm)</label>
            <input
              type="number"
              step="0.5"
              value={height}
              onChange={(e) => onChange({ ...data, heightCm: Number(e.target.value) })}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-slate-600">Immunisation</label>
            <input
              value={String(data.immunisation ?? 'Up to date')}
              onChange={(e) => onChange({ ...data, immunisation: e.target.value })}
              className="mt-1 w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs"
            />
          </div>
        </div>

        <svg
          viewBox="0 0 280 130"
          className="w-full max-w-md rounded-lg border border-slate-200 bg-white"
          role="img"
          aria-label="Paediatric weight-for-age growth chart"
        >
          <line x1="30" y1="110" x2="265" y2="110" stroke="#94a3b8" strokeWidth="1" />
          <line x1="30" y1="15" x2="30" y2="110" stroke="#94a3b8" strokeWidth="1" />
          <polyline fill="none" stroke="#94a3b8" strokeDasharray="3,3" strokeWidth="1" points="30,100 100,82 180,64 260,46" />
          <polyline fill="none" stroke="#0f766e" strokeWidth="1.75" points="30,92 100,72 180,52 260,32" />
          <polyline fill="none" stroke="#94a3b8" strokeDasharray="3,3" strokeWidth="1" points="30,84 100,62 180,40 260,20" />
          <circle cx={plotX} cy={plotY} r="4.5" fill="#dc2626" />
          <text x="36" y="24" fontSize="8.5" fill="#334155">
            WHO Median (Teal) · Patient Plot: {weight} kg at {ageMonths}m (Red)
          </text>
          <text x="125" y="124" fontSize="8" fill="#64748b">
            Age (0 – 60 months)
          </text>
        </svg>
      </div>
    );
  }

  if (specialty === 'GYNAECOLOGY') {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3 text-xs font-bold text-teal-900">
          Gynaecology — Antenatal Care (ANC) Record
        </div>
        <input
          placeholder="LMP (YYYY-MM-DD)"
          value={String(data.lmp ?? '')}
          onChange={(e) => onChange({ ...data, lmp: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="Obstetric Score (e.g., G2P1L1)"
          value={String(data.obstetricScore ?? '')}
          onChange={(e) => onChange({ ...data, obstetricScore: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="EDD / Gestational Age (weeks)"
          value={String(data.gestationalAge ?? '')}
          onChange={(e) => onChange({ ...data, gestationalAge: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="Fundal Height (cm)"
          value={String(data.fundalHeight ?? '')}
          onChange={(e) => onChange({ ...data, fundalHeight: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="Fetal Heart Rate (bpm)"
          value={String(data.fhr ?? '')}
          onChange={(e) => onChange({ ...data, fhr: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="TT / Td & IFA Supplementation"
          value={String(data.supplements ?? '')}
          onChange={(e) => onChange({ ...data, supplements: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
      </div>
    );
  }

  if (specialty === 'CARDIOLOGY') {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 grid gap-3 sm:grid-cols-3">
        <div className="sm:col-span-3 text-xs font-bold text-teal-900">
          Cardiology — Cardiac Risk, ECG & Echo Findings
        </div>
        <input
          placeholder="NYHA Functional Class (I–IV)"
          value={String(data.nyha ?? '')}
          onChange={(e) => onChange({ ...data, nyha: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="12-Lead ECG Rhythm / ST-T Changes"
          value={String(data.ecg ?? '')}
          onChange={(e) => onChange({ ...data, ecg: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
        <input
          placeholder="2D Echo LVEF (%)"
          value={String(data.lvef ?? '')}
          onChange={(e) => onChange({ ...data, lvef: e.target.value })}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
        />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 grid gap-3 sm:grid-cols-2">
      <div className="sm:col-span-2 text-xs font-bold text-teal-900">
        General Medicine — Systemic Examination
      </div>
      <input
        placeholder="CVS / Respiratory System Findings"
        value={String(data.cvsRs ?? '')}
        onChange={(e) => onChange({ ...data, cvsRs: e.target.value })}
        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
      />
      <input
        placeholder="Per Abdomen / CNS Findings"
        value={String(data.paCns ?? '')}
        onChange={(e) => onChange({ ...data, paCns: e.target.value })}
        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
      />
    </div>
  );
}
