import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Lock, Printer, Search } from 'lucide-react';
import { api } from '../services/api';
import { useToast } from '../context/ToastContext';
import {
  allocateFefo,
  classifyExpiry,
  estimatePrescribedQuantity,
  type ExpiryBucket,
} from '../domain/fefoEngine';
import type { Drug, Patient, Prescription, ScheduleH1Entry } from '../types/hmis';

function ExpiryBadge({ bucket }: { bucket: ExpiryBucket | string }) {
  if (bucket === 'EXPIRED') {
    return (
      <span className="rounded-md border border-red-400 bg-red-100 px-2 py-0.5 text-[11px] font-bold text-red-900">
        EXPIRED · BLOCKED
      </span>
    );
  }
  if (bucket === 'DAYS_7' || bucket === 'DAYS_30') {
    return (
      <span className="rounded-md border border-orange-400 bg-orange-100 px-2 py-0.5 text-[11px] font-bold text-orange-950">
        {bucket === 'DAYS_7' ? '< 7 DAYS' : '< 30 DAYS'}
      </span>
    );
  }
  if (bucket === 'DAYS_60' || bucket === 'DAYS_90') {
    return (
      <span className="rounded-md border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-950">
        {bucket === 'DAYS_60' ? '< 60 DAYS' : '< 90 DAYS'}
      </span>
    );
  }
  return (
    <span className="rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-900">
      OK
    </span>
  );
}

export function PharmacyPage() {
  const { showToast } = useToast();
  const [searchParams] = useSearchParams();
  const [drugs, setDrugs] = useState<Drug[]>([]);
  const [drugSearch, setDrugSearch] = useState(searchParams.get('drug') ?? '');
  const [patients, setPatients] = useState<Patient[]>([]);
  const [alerts, setAlerts] = useState<Awaited<ReturnType<typeof api.getExpiryAlerts>>>([]);
  const [expiryFilter, setExpiryFilter] = useState('ALL');
  const [h1Rows, setH1Rows] = useState<ScheduleH1Entry[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);

  const [patientId, setPatientId] = useState(searchParams.get('patientId') ?? '');
  const [drugId, setDrugId] = useState('');
  const [quantity, setQuantity] = useState(5);
  const [prescriptionId, setPrescriptionId] = useState('');

  const load = async (q = drugSearch) => {
    const [d, p, a, h1] = await Promise.all([
      api.listDrugs(q),
      api.searchPatients(''),
      api.getExpiryAlerts(),
      api.listScheduleH1Register(),
    ]);
    setDrugs(d);
    setPatients(p);
    setAlerts(a);
    setH1Rows(h1);
    if (d[0] && (!drugId || !d.some((x) => x.id === drugId))) {
      setDrugId(d[0].id);
    }
    const reqPat = searchParams.get('patientId');
    if (reqPat && p.some((x) => x.id === reqPat)) {
      setPatientId(reqPat);
    } else if (!patientId && p[0]) {
      setPatientId(p[0].id);
    }
  };

  useEffect(() => {
    load(searchParams.get('drug') ?? '');
  }, [searchParams]);

  const loadPatientPrescriptions = async (pid: string) => {
    const rxs = await api.listPrescriptionsForPatient(pid);
    setPrescriptions(rxs);
    setPrescriptionId((prev) => (rxs.some((r) => r.id === prev) ? prev : rxs[0]?.id ?? ''));
  };

  useEffect(() => {
    if (patientId) {
      loadPatientPrescriptions(patientId);
    }
  }, [patientId]);

  const selectedDrug = drugs.find((d) => d.id === drugId);
  const selectedPatient = patients.find((p) => p.id === patientId);
  const selectedRx = prescriptions.find((r) => r.id === prescriptionId);
  const todayIso = new Date().toISOString().slice(0, 10);

  // Live FEFO preview BEFORE confirming dispense
  const fefoPreview = useMemo(() => {
    if (!selectedDrug) return null;
    if (selectedDrug.schedule === 'X') {
      return {
        ok: false as const,
        reason: `Schedule X drug "${selectedDrug.brandName}" is prohibited at the retail counter.`,
        hint: 'Schedule X narcotics require separate inpatient narcotics vault authorization.',
      };
    }
    try {
      const allocs = allocateFefo(selectedDrug.batches, quantity, todayIso);
      return { ok: true as const, allocations: allocs };
    } catch (e) {
      return {
        ok: false as const,
        reason: e instanceof Error ? e.message : 'Insufficient non-expired stock.',
        hint: 'Reduce quantity or replenish fresh non-expired batches before dispensing.',
      };
    }
  }, [selectedDrug, quantity, todayIso]);

  const dispense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.dispensePharmacyOrder({
        patientId,
        drugId,
        quantity,
        prescriptionId: prescriptionId || undefined,
        prescriberName: selectedRx?.doctorName,
        prescriberRegNo: selectedRx?.doctorRegNo,
        patientName: selectedPatient?.fullName,
        patientAddress: selectedPatient?.address,
      });
      showToast({
        type: 'success',
        title: `Dispensed via FEFO · ${res.invoice.invoiceNumber}`,
        message: `${res.allocations
          .map((a) => `${a.batchNumber} × ${a.quantity}`)
          .join(', ')} · GST Invoice ₹${res.invoice.grandTotal.toFixed(2)}`,
      });
      await Promise.all([
        load(),
        patientId ? loadPatientPrescriptions(patientId) : Promise.resolve(),
      ]);
    } catch (e2) {
      showToast({
        type: 'error',
        title: 'Dispensing blocked',
        message: e2 instanceof Error ? e2.message : 'Check prescription link and batch expiry.',
      });
    }
  };

  const filteredAlerts =
    expiryFilter === 'ALL' ? alerts : alerts.filter((a) => a.bucket === expiryFilter);

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="text-xl font-bold text-slate-900">
          Pharmacy — FEFO Dispensing &amp; Schedule H / H1 / X Compliance
        </h1>
        <p className="text-sm text-slate-600">
          Preview exact FEFO batch selection before dispensing. Blocks expired stock, Schedule X
          drugs, and unverified Schedule H/H1 orders.
        </p>
      </div>

      <div className="no-print grid items-start gap-6 lg:grid-cols-12">
        <form
          onSubmit={dispense}
          className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-7"
        >
          <div className="space-y-2">
            <label htmlFor="ph-search" className="block text-sm font-bold text-slate-900">
              Scan Barcode or Search Medicine
            </label>
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="ph-search"
                value={drugSearch}
                onChange={(e) => {
                  setDrugSearch(e.target.value);
                  load(e.target.value);
                }}
                placeholder="Type drug brand, generic name, or schedule (e.g., Azithromycin, Morphine)..."
                className="min-h-[44px] w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="ph-pat" className="block text-xs font-bold text-slate-800">
                Patient
              </label>
              <select
                id="ph-pat"
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.uhid} — {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ph-drug" className="block text-xs font-bold text-slate-800">
                Medicine ({drugs.length} matched)
              </label>
              <select
                id="ph-drug"
                value={drugId}
                onChange={(e) => setDrugId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              >
                {drugs.slice(0, 80).map((d) => (
                  <option key={d.id} value={d.id}>
                    [Sch {d.schedule}] {d.brandName} ({d.genericName} {d.strength})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="ph-qty" className="block text-xs font-bold text-slate-800">
                Quantity to Dispense
              </label>
              <input
                id="ph-qty"
                type="number"
                min={1}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 p-2 font-mono text-base font-semibold"
              />
            </div>

            <div>
              <label htmlFor="ph-rx" className="block text-xs font-bold text-slate-800">
                Linked Prescription{' '}
                {selectedDrug?.schedule === 'H' || selectedDrug?.schedule === 'H1'
                  ? `(Mandatory for Sch ${selectedDrug.schedule})`
                  : '(Optional for OTC)'}
              </label>
              <select
                id="ph-rx"
                value={prescriptionId}
                onChange={(e) => setPrescriptionId(e.target.value)}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              >
                <option value="">No linked prescription</option>
                {prescriptions.map((rx) => (
                  <option key={rx.id} value={rx.id}>
                    {rx.doctorName} ({rx.doctorRegNo}) ·{' '}
                    {new Date(rx.createdAt).toLocaleDateString()} ({rx.items.length} item
                    {rx.items.length === 1 ? '' : 's'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Linked Prescription Verification Summary */}
          {selectedRx && (
            <div className="space-y-1.5 rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs">
              <div className="font-bold text-teal-950">
                Linked Prescription Balance ({selectedRx.doctorName} · {selectedRx.doctorRegNo})
              </div>
              <div className="divide-y divide-teal-200/70">
                {selectedRx.items.map((item, i) => {
                  const prescribed =
                    item.prescribedQuantity ??
                    estimatePrescribedQuantity(item.frequency, item.durationDays);
                  const dispensed = item.dispensedQuantity ?? 0;
                  const remaining = Math.max(0, prescribed - dispensed);
                  return (
                    <div
                      key={`${item.drugId}-${i}`}
                      className="flex flex-wrap items-center justify-between gap-2 py-1.5"
                    >
                      <span className="text-slate-900">
                        <strong>{item.brandName}</strong> ({item.genericName} {item.strength})
                      </span>
                      <span className="font-mono text-xs tabular-nums text-slate-700">
                        Dispensed {dispensed}/{prescribed} · Remaining:{' '}
                        <strong className={remaining === 0 ? 'text-red-700' : 'text-teal-900'}>
                          {remaining}
                        </strong>
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* FEFO Allocation Preview BEFORE confirming */}
          {fefoPreview && (
            <div
              className={`rounded-xl border-2 p-3.5 text-xs ${
                fefoPreview.ok
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
                  : 'border-red-300 bg-red-50 text-red-950'
              }`}
            >
              {fefoPreview.ok ? (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    FEFO Batch Preview (Will Be Picked Automatically)
                  </div>
                  {fefoPreview.allocations.map((a) => (
                    <div
                      key={a.batchId}
                      className="flex items-center justify-between font-mono tabular-nums"
                    >
                      <span>
                        Batch <strong>{a.batchNumber}</strong> · Exp {a.expiryDate}
                      </span>
                      <span>
                        Pick <strong>{a.quantity}</strong> × ₹{a.mrp.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-red-800">
                    <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Dispensing Blocked: {fefoPreview.reason}
                  </div>
                  <p className="text-red-900">How to fix: {fefoPreview.hint}</p>
                </div>
              )}
            </div>
          )}

          {/* Available Batches with Colour + Text Expiry Badges */}
          {selectedDrug && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs">
              <div className="font-bold text-slate-800">
                All Stock Batches (HSN {selectedDrug.hsnSac} · GST {selectedDrug.gstRatePercent}% ·
                Schedule {selectedDrug.schedule})
              </div>
              <div className="divide-y divide-slate-200">
                {[...selectedDrug.batches]
                  .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
                  .map((b) => {
                    const bucket = classifyExpiry(b.expiryDate, todayIso);
                    return (
                      <div
                        key={b.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-1.5 font-mono tabular-nums"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={
                              bucket === 'EXPIRED' ? 'text-red-700 line-through' : 'text-slate-900'
                            }
                          >
                            {b.batchNumber} · Exp {b.expiryDate}
                          </span>
                          <ExpiryBadge bucket={bucket} />
                        </div>
                        <span className="font-semibold text-slate-800">
                          Qty {b.quantityAvailable} · ₹{b.mrp}
                        </span>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {selectedDrug?.schedule === 'H1' && (
            <div className="space-y-2.5 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-amber-950">
                <Lock className="h-4 w-4" aria-hidden="true" />
                Schedule H1 Statutory Details (Auto-Filled Read-Only From Linked Prescription)
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2">
                <div>
                  <label className="block text-[11px] font-bold text-amber-950">
                    Prescriber Full Name (Read-Only)
                  </label>
                  <input
                    readOnly
                    value={selectedRx?.doctorName ?? ''}
                    placeholder="Select linked prescription above"
                    className="mt-1 min-h-[40px] w-full cursor-not-allowed rounded-lg border border-amber-300 bg-amber-100/80 px-2.5 py-1.5 text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-amber-950">
                    Prescriber Reg. Number (Read-Only)
                  </label>
                  <input
                    readOnly
                    value={selectedRx?.doctorRegNo ?? ''}
                    placeholder="Auto-filled from prescription"
                    className="mt-1 min-h-[40px] w-full cursor-not-allowed rounded-lg border border-amber-300 bg-amber-100/80 px-2.5 py-1.5 font-mono text-slate-900"
                  />
                </div>
              </div>
              <div className="text-slate-800">
                Patient: <strong>{selectedPatient?.fullName}</strong> · Address:{' '}
                {selectedPatient?.address}
              </div>
            </div>
          )}

          <button
            type="submit"
            className="min-h-[48px] w-full rounded-xl bg-teal-800 px-5 py-3 text-sm font-bold text-white hover:bg-teal-900 sm:w-auto"
          >
            Confirm FEFO Dispense &amp; Issue 5% GST Invoice
          </button>
        </form>

        {/* Expiry Alert Monitor */}
        <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">Batch Expiry Alerts</h2>
            <select
              aria-label="Filter expiry window"
              value={expiryFilter}
              onChange={(e) => setExpiryFilter(e.target.value)}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value="ALL">All Alerts ({alerts.length})</option>
              <option value="EXPIRED">Expired</option>
              <option value="DAYS_7">Within 7 Days</option>
              <option value="DAYS_30">Within 30 Days</option>
              <option value="DAYS_60">Within 60 Days</option>
              <option value="DAYS_90">Within 90 Days</option>
            </select>
          </div>

          <div className="max-h-96 divide-y divide-slate-100 overflow-y-auto text-xs">
            {filteredAlerts.slice(0, 50).map((a, i) => (
              <div key={i} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="truncate font-bold text-slate-900">{a.drugName}</div>
                  <div className="font-mono text-[11px] tabular-nums text-slate-600">
                    {a.batchNumber} · Exp {a.expiryDate} · Qty {a.qty}
                  </div>
                </div>
                <ExpiryBadge bucket={a.bucket} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Printable Statutory Schedule H1 Register */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Statutory Schedule H1 Register — Sunrise Care Hospital
            </h2>
            <p className="text-xs text-slate-600">
              Automatically appended whenever a Schedule H1 medicine is dispensed · Total entries:{' '}
              {h1Rows.length}
            </p>
          </div>
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print H1 Register (with Page Numbers)
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse border border-slate-300 text-xs">
            <thead className="bg-slate-50 text-slate-700">
              <tr>
                <th className="border border-slate-300 p-2 text-left">Date</th>
                <th className="border border-slate-300 p-2 text-left">Prescriber &amp; Reg. No</th>
                <th className="border border-slate-300 p-2 text-left">Patient &amp; Address</th>
                <th className="border border-slate-300 p-2 text-left">Drug &amp; Batch</th>
                <th className="border border-slate-300 p-2 text-right">Qty</th>
                <th className="border border-slate-300 p-2 text-left">Invoice</th>
              </tr>
            </thead>
            <tbody>
              {h1Rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="border border-slate-300 p-5 text-center text-slate-500">
                    No Schedule H1 drugs dispensed yet.
                  </td>
                </tr>
              ) : (
                h1Rows.map((r) => (
                  <tr key={r.id}>
                    <td className="border border-slate-300 p-2 font-mono">
                      {new Date(r.dispensedAt).toLocaleDateString()}
                    </td>
                    <td className="border border-slate-300 p-2">
                      {r.prescriberName} (<span className="font-mono">{r.prescriberRegNo}</span>)
                    </td>
                    <td className="border border-slate-300 p-2">
                      {r.patientName} — {r.patientAddress}
                    </td>
                    <td className="border border-slate-300 p-2">
                      {r.drugName} · <span className="font-mono">{r.batchNumber}</span>
                    </td>
                    <td className="border border-slate-300 p-2 text-right font-mono tabular-nums">
                      {r.quantity}
                    </td>
                    <td className="border border-slate-300 p-2 font-mono">{r.invoiceNumber}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="print-only hidden pt-2 text-right font-mono text-[10px] text-slate-600">
          Sunrise Care Hospital Statutory H1 Register · Page 1 of {Math.max(1, Math.ceil(h1Rows.length / 25))}
        </div>
      </div>
    </div>
  );
}
export default PharmacyPage;
