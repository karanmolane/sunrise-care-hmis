import React from 'react';
import { Printer } from 'lucide-react';
import type { Invoice, Patient } from '../types/hmis';
import { buildDemoQrMatrix } from '../utils/prescriptionLang';

export function ThermalReceipt({ invoice, patient }: { invoice: Invoice; patient?: Patient }) {
  const upiQr = buildDemoQrMatrix(
    `upi://pay?pa=sunrisecare.demo@upi&pn=SunriseCareHospital&am=${Math.abs(invoice.grandTotal).toFixed(2)}`
  );

  return (
    <div className="thermal-80mm mx-auto w-full max-w-[320px] rounded-xl border border-dashed border-slate-400 bg-white p-4 font-mono text-xs text-slate-900">
      <div className="border-b border-dashed border-slate-300 pb-2 text-center">
        <div className="text-sm font-bold">SUNRISE CARE HOSPITAL</div>
        <div className="text-[11px] text-slate-600">Demo Only · Synthetic GST Receipt</div>
        <div className="text-[11px] text-slate-600">GSTIN: 27AABCS1429B1Z5</div>
      </div>

      <div className="mt-2 space-y-0.5 border-b border-dashed border-slate-300 pb-2 text-[11px]">
        <div>
          Invoice: <strong>{invoice.invoiceNumber}</strong>
        </div>
        <div>Series: {invoice.series}</div>
        <div>Date: {new Date(invoice.issuedAt).toLocaleString()}</div>
        {patient && (
          <div>
            Patient: {patient.fullName} ({patient.uhid})
          </div>
        )}
        {invoice.referenceInvoiceId && (
          <div>Adjustment Note: {invoice.adjustmentReason ?? 'Billing correction'}</div>
        )}
      </div>

      <table className="mt-2 w-full text-[11px]">
        <thead>
          <tr className="border-b border-slate-300">
            <th className="py-1 text-left">Item / HSN</th>
            <th className="py-1 text-right">Amt (₹)</th>
          </tr>
        </thead>
        <tbody>
          {invoice.lines.map((l, i) => (
            <tr key={i} className="border-b border-dotted border-slate-200">
              <td className="py-1.5 pr-2">
                <div>{l.description}</div>
                <div className="text-[10px] text-slate-500 tabular-nums">
                  HSN {l.hsnSac} · {l.quantity} × ₹{l.unitRate.toFixed(2)} · GST {l.gstRatePercent}%
                </div>
              </td>
              <td className="py-1.5 text-right align-top tabular-nums">{l.lineTotal.toFixed(2)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-2 space-y-0.5 border-b border-dashed border-slate-300 pb-2 text-right text-[11px] tabular-nums">
        <div>Subtotal: ₹{invoice.subTotal.toFixed(2)}</div>
        {invoice.discountAmount > 0 && (
          <div>
            Discount ({invoice.discountPercent}%): -₹{invoice.discountAmount.toFixed(2)}
          </div>
        )}
        <div>
          CGST: ₹{invoice.totalCgst.toFixed(2)} | SGST: ₹{invoice.totalSgst.toFixed(2)}
        </div>
        <div className="pt-1 text-sm font-bold">TOTAL: ₹{invoice.grandTotal.toFixed(2)}</div>
      </div>

      <div className="mt-3 flex flex-col items-center">
        <div className="mb-1 text-[10px] text-slate-600">Static Demo UPI QR (sunrisecare.demo@upi)</div>
        <svg
          width="80"
          height="80"
          viewBox={`0 0 ${upiQr.length} ${upiQr.length}`}
          role="img"
          aria-label="Static Demo UPI Payment QR Code"
        >
          {upiQr.map((row, r) =>
            row.map((cell, c) =>
              cell ? <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#000000" /> : null
            )
          )}
        </svg>
      </div>

      <button
        type="button"
        onClick={() => window.print()}
        className="no-print mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-2 font-sans text-xs font-semibold text-white hover:bg-slate-800"
      >
        <Printer className="h-3.5 w-3.5" aria-hidden="true" />
        Print 80mm Thermal Receipt
      </button>
    </div>
  );
}
