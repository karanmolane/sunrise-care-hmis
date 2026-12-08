import React, { useState } from 'react';
import { Printer } from 'lucide-react';
import type { Patient, Prescription } from '../types/hmis';
import {
  buildDemoQrMatrix,
  formatPlainInstructions,
  type PrintLang,
} from '../utils/prescriptionLang';
import { calculateAgeYears } from '../utils/security';

export function PrintablePrescription({
  patient,
  prescription,
}: {
  patient: Patient;
  prescription: Prescription;
}) {
  const [lang, setLang] = useState<PrintLang>('en');
  const qr = buildDemoQrMatrix(
    `SCH|${prescription.id}|${patient.uhid}|${prescription.doctorRegNo}`
  );

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-slate-700">Instruction Language:</span>
          <div className="inline-flex rounded-lg bg-slate-100 p-0.5">
            {(['en', 'hi', 'mr'] as PrintLang[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLang(l)}
                className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                  lang === l ? 'bg-white text-teal-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {l === 'en' ? 'English' : l === 'hi' ? 'हिन्दी (Hindi)' : 'मराठी (Marathi)'}
              </button>
            ))}
          </div>
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
        >
          <Printer className="h-3.5 w-3.5" aria-hidden="true" />
          Print Prescription
        </button>
      </div>

      <div className="space-y-4 text-sm">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-teal-900">Sunrise Care Hospital</h2>
            <p className="text-xs text-slate-600">
              50-Bed Multi-Specialty Demo Hospital, Pune · Demo only: synthetic data
            </p>
            <p className="mt-1.5 text-xs font-semibold text-slate-900">
              {prescription.doctorName} · Reg. No:{' '}
              <span className="font-mono">{prescription.doctorRegNo}</span>
            </p>
          </div>

          <div className="text-center">
            <svg
              width="72"
              height="72"
              viewBox={`0 0 ${qr.length} ${qr.length}`}
              role="img"
              aria-label="Prescription verification QR code"
              className="border border-slate-200 p-0.5"
            >
              {qr.map((row, r) =>
                row.map((cell, c) =>
                  cell ? (
                    <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0f172a" />
                  ) : null
                )
              )}
            </svg>
            <div className="mt-0.5 font-mono text-[9px] text-slate-500">Verify Rx</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs text-slate-800">
          <div>
            <span className="text-slate-500">Patient:</span>{' '}
            <strong>
              {patient.fullName} ({patient.gender}, {calculateAgeYears(patient.dob)}y)
            </strong>
          </div>
          <div>
            <span className="text-slate-500">UHID:</span>{' '}
            <span className="font-mono font-semibold">{patient.uhid}</span>
          </div>
          <div>
            <span className="text-slate-500">Date of Birth:</span>{' '}
            <span className="font-mono">{patient.dob}</span>
          </div>
          <div>
            <span className="text-slate-500">Issued:</span>{' '}
            <span className="font-mono">{new Date(prescription.createdAt).toLocaleString()}</span>
          </div>
        </div>

        <table className="w-full border-collapse border border-slate-300 text-xs">
          <thead className="bg-slate-50 text-slate-700">
            <tr>
              <th className="border border-slate-300 p-2.5 text-left font-semibold">
                Medicine (Generic & Brand)
              </th>
              <th className="border border-slate-300 p-2.5 text-left font-semibold">
                Plain-Language Patient Instructions
              </th>
            </tr>
          </thead>
          <tbody>
            {prescription.items.map((item, idx) => (
              <tr key={idx}>
                <td className="border border-slate-300 p-2.5 align-top">
                  <div className="font-bold text-slate-900">
                    {item.genericName} {item.strength}
                  </div>
                  <div className="text-slate-600">Brand: {item.brandName}</div>
                </td>
                <td className="border border-slate-300 p-2.5 align-top text-slate-800">
                  {formatPlainInstructions(item, lang)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex items-end justify-between pt-4 text-xs text-slate-600">
          <div>Rx ID: <span className="font-mono">{prescription.id.slice(0, 12)}</span></div>
          <div className="text-right">
            <div className="font-bold text-slate-900">{prescription.doctorName}</div>
            <div className="font-mono text-slate-500">Reg. No: {prescription.doctorRegNo}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
