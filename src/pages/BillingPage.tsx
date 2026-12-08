import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Download,
  Info,
  Plus,
  Printer,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { api } from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useOfflineSync } from '../hooks/useOfflineSync';
import { enqueueOfflineOperation } from '../offline/outbox';
import { ThermalReceipt } from '../components/ThermalReceipt';
import type { SplitInvoiceDraft } from '../domain/gstEngine';
import type {
  BillLineInput,
  Invoice,
  InvoiceCreditSummary,
  Patient,
  TariffItem,
} from '../types/hmis';

export function BillingPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const { isOnline, refreshCount } = useOfflineSync();
  const [searchParams] = useSearchParams();

  const [billStep, setBillStep] = useState<1 | 2 | 3 | 4>(1);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [tariffs, setTariffs] = useState<TariffItem[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [patientId, setPatientId] = useState(searchParams.get('patientId') ?? '');
  const [tariffSearch, setTariffSearch] = useState('');
  const [tariffId, setTariffId] = useState('');
  const [qty, setQty] = useState(1);
  const [intent, setIntent] = useState<'therapeutic' | 'aesthetic'>('aesthetic');
  const [lines, setLines] = useState<BillLineInput[]>([]);
  const [previewDrafts, setPreviewDrafts] = useState<SplitInvoiceDraft[]>([]);
  const [discountPercent, setDiscountPercent] = useState(0);

  // Supervisor OTP modal state
  const [otpModalOpen, setOtpModalOpen] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpError, setOtpError] = useState('');

  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [creditSummary, setCreditSummary] = useState<InvoiceCreditSummary | null>(null);
  const [shift, setShift] = useState<'MORNING' | 'EVENING' | 'NIGHT'>('MORNING');
  const [shiftReport, setShiftReport] = useState<Awaited<
    ReturnType<typeof api.getShiftCashReport>
  > | null>(null);
  const [noteReason, setNoteReason] = useState('');
  const [noteAmount, setNoteAmount] = useState(100);
  const [amountMode, setAmountMode] = useState<'inclusive' | 'taxable'>('inclusive');

  const load = async () => {
    const [p, t, inv, rep] = await Promise.all([
      api.searchPatients(''),
      api.listTariffs(),
      api.listInvoices(),
      api.getShiftCashReport(),
    ]);
    setPatients(p);
    setTariffs(t);
    setInvoices(inv);
    setShiftReport(rep);

    const reqPat = searchParams.get('patientId');
    if (reqPat && p.some((x) => x.id === reqPat)) setPatientId(reqPat);
    else if (!patientId && p[0]) setPatientId(p[0].id);

    if (!tariffId && t[0]) setTariffId(t[0].id);

    const reqInv = searchParams.get('invoiceId');
    if (reqInv) {
      const found = inv.find((i) => i.id === reqInv);
      if (found) setSelectedInvoice(found);
    } else if (!selectedInvoice && inv[0]) {
      setSelectedInvoice(inv[0]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Preload demo scenarios via query preset
  useEffect(() => {
    const preset = searchParams.get('preset');
    if (!preset || tariffs.length === 0) return;

    if (preset === 'gst-showcase') {
      const suite = tariffs.find((t) => t.category === 'ROOM_NON_ICU' && t.baseRate > 5000);
      const icu = tariffs.find((t) => t.category === 'ROOM_ICU');
      const cosmetic = tariffs.find((t) => t.category === 'COSMETIC_PROCEDURE');
      const canteen = tariffs.find((t) => t.category === 'CANTEEN');
      const demoLines: BillLineInput[] = [];
      if (suite) {
        demoLines.push({
          tariffId: suite.id,
          description: suite.name,
          category: suite.category,
          hsnSac: suite.hsnSac,
          quantity: 2,
          unitRate: suite.baseRate,
        });
      }
      if (icu) {
        demoLines.push({
          tariffId: icu.id,
          description: icu.name,
          category: icu.category,
          hsnSac: icu.hsnSac,
          quantity: 1,
          unitRate: icu.baseRate,
        });
      }
      if (cosmetic) {
        demoLines.push({
          tariffId: cosmetic.id,
          description: `${cosmetic.name} (Aesthetic)`,
          category: cosmetic.category,
          hsnSac: cosmetic.hsnSac,
          quantity: 1,
          unitRate: cosmetic.baseRate,
          procedureIntent: 'aesthetic',
        });
      }
      if (canteen) {
        demoLines.push({
          tariffId: canteen.id,
          description: canteen.name,
          category: canteen.category,
          hsnSac: canteen.hsnSac,
          quantity: 2,
          unitRate: canteen.baseRate,
        });
      }
      setLines(demoLines);
      setBillStep(3);
    } else if (preset === 'otp-discount') {
      const consult = tariffs.find((t) => t.category === 'CONSULTATION');
      const lab = tariffs.find((t) => t.category === 'LAB');
      const demoLines: BillLineInput[] = [];
      if (consult) {
        demoLines.push({
          tariffId: consult.id,
          description: consult.name,
          category: consult.category,
          hsnSac: consult.hsnSac,
          quantity: 1,
          unitRate: consult.baseRate,
        });
      }
      if (lab) {
        demoLines.push({
          tariffId: lab.id,
          description: lab.name,
          category: lab.category,
          hsnSac: lab.hsnSac,
          quantity: 2,
          unitRate: lab.baseRate,
        });
      }
      setLines(demoLines);
      setDiscountPercent(15);
      setBillStep(3);
    } else if (preset === 'credit-note') {
      const taxableInv = invoices.find((i) => i.series === 'INV-PH' || i.series === 'INV-RM');
      if (taxableInv) setSelectedInvoice(taxableInv);
      setBillStep(4);
    }
  }, [searchParams, tariffs.length]);

  useEffect(() => {
    if (!selectedInvoice || selectedInvoice.series === 'CRN' || selectedInvoice.series === 'DBN') {
      setCreditSummary(null);
      return;
    }
    api
      .getInvoiceCreditSummary(selectedInvoice.id)
      .then(setCreditSummary)
      .catch(() => setCreditSummary(null));
  }, [selectedInvoice, invoices.length]);

  useEffect(() => {
    if (lines.length === 0) {
      setPreviewDrafts([]);
      return;
    }
    api
      .previewBillingSplit(lines, discountPercent)
      .then(setPreviewDrafts)
      .catch(() => setPreviewDrafts([]));
  }, [lines, discountPercent]);

  const filteredTariffs = tariffs.filter((t) => {
    if (!t.active) return false;
    const q = tariffSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.name.toLowerCase().includes(q) ||
      t.category.toLowerCase().includes(q) ||
      t.code.toLowerCase().includes(q)
    );
  });

  const addLine = () => {
    const t = tariffs.find((x) => x.id === tariffId) ?? filteredTariffs[0];
    if (!t || qty <= 0) return;
    setLines([
      ...lines,
      {
        tariffId: t.id,
        description: t.name,
        category: t.category,
        hsnSac: t.hsnSac,
        quantity: qty,
        unitRate: t.baseRate,
        procedureIntent: t.category === 'COSMETIC_PROCEDURE' ? intent : undefined,
      },
    ]);
  };

  const needsOtp = discountPercent > (user?.discountCapPercent ?? 0);
  const hasHighRoomSplit = previewDrafts.some((d) => d.series === 'INV-RM');
  const hasCanteenSplit = previewDrafts.some((d) => d.series === 'INV-CN');
  const totalPreviewAmount = previewDrafts.reduce((s, d) => s + d.grandTotal, 0);
  const totalPreviewTax = previewDrafts.reduce((s, d) => s + d.totalCgst + d.totalSgst, 0);

  const triggerOtp = async () => {
    setOtpError('');
    try {
      const res = await api.requestSupervisorOtp(`Requested ${discountPercent}% discount`);
      setChallengeId(res.challengeId);
      setOtpInput('');
      setOtpModalOpen(true);
      showToast({
        type: 'info',
        title: 'Supervisor OTP sent',
        message: 'Read the 6-digit code from Admin -> Demo Supervisor Phone (/demo-phone).',
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Unable to request Supervisor OTP',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const generateBills = async () => {
    if (!patientId || lines.length === 0) {
      showToast({
        type: 'error',
        title: 'Cannot finalize empty bill',
        message: 'Select a patient and add at least one tariff item first.',
      });
      return;
    }

    if (needsOtp && (!challengeId || otpInput.trim().length !== 6)) {
      if (!challengeId) {
        await triggerOtp();
      } else {
        setOtpModalOpen(true);
      }
      return;
    }

    const payload = {
      patientId,
      lines,
      discountPercent,
      supervisorChallengeId: challengeId || undefined,
      supervisorOtp: otpInput || undefined,
    };

    if (!isOnline) {
      await enqueueOfflineOperation('CREATE_INVOICE', payload);
      await refreshCount();
      showToast({
        type: 'info',
        title: 'Invoice queued offline',
        message: 'Encrypted in IndexedDB outbox and will sync automatically when online.',
      });
      setLines([]);
      return;
    }

    try {
      const created = await api.createInvoicesForVisit(payload);
      setOtpModalOpen(false);
      setOtpError('');
      showToast({
        type: 'success',
        title: `Finalized ${created.length} GST invoice(s)`,
        message: created.map((c) => `${c.invoiceNumber} (₹${c.grandTotal.toFixed(2)})`).join(' · '),
      });
      setSelectedInvoice(created[0]);
      setLines([]);
      setDiscountPercent(0);
      setChallengeId('');
      setOtpInput('');
      setBillStep(4);
      load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Billing failed.';
      if (needsOtp) {
        setOtpError(msg);
        setOtpModalOpen(true);
      }
      showToast({
        type: 'error',
        title: 'Billing blocked',
        message: msg,
      });
    }
  };

  const pay = async (mode: 'CASH' | 'UPI') => {
    if (!selectedInvoice) return;
    try {
      await api.recordPayment({
        invoiceId: selectedInvoice.id,
        amount: Math.abs(selectedInvoice.grandTotal),
        mode,
        shift,
      });
      showToast({
        type: 'success',
        title: `${mode} payment recorded`,
        message: `₹${Math.abs(selectedInvoice.grandTotal).toFixed(2)} credited to ${shift} shift for ${selectedInvoice.invoiceNumber}.`,
      });
      load();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Payment failed',
        message: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const issueNote = async (type: 'CRN' | 'DBN') => {
    if (!selectedInvoice) return;
    try {
      const n = await api.createCreditOrDebitNote({
        referenceInvoiceId: selectedInvoice.id,
        type,
        amount: noteAmount,
        amountMode,
        reason: noteReason,
      });
      showToast({
        type: 'success',
        title: `${type === 'CRN' ? 'Credit' : 'Debit'} Note ${n.invoiceNumber} issued`,
        message: `Taxable ₹${Math.abs(n.subTotal).toFixed(2)} · GST ₹${Math.abs(n.totalCgst + n.totalSgst).toFixed(2)} · Total ₹${Math.abs(n.grandTotal).toFixed(2)}`,
      });
      setSelectedInvoice(n);
      setNoteReason('');
      load();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Adjustment rejected',
        message: err instanceof Error ? err.message : 'Check remaining creditable balance and reason.',
      });
    }
  };

  const selectedTariff = tariffs.find((t) => t.id === tariffId);

  return (
    <div className="grid items-start gap-6 lg:grid-cols-12">
      <section className="no-print space-y-5 lg:col-span-8">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Consolidated Billing &amp; Indian GST</h1>
          <p className="text-sm text-slate-600">
            4-step counter: Select patient → Add items → Review GST &amp; discount → Pay &amp; print.
          </p>
        </div>

        {/* 4-Step Progress Bar */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            [
              [1, '1. Select patient'],
              [2, '2. Add items'],
              [3, '3. Tax & discount'],
              [4, '4. Pay & adjust'],
            ] as const
          ).map(([s, label]) => (
            <button
              key={s}
              type="button"
              onClick={() => setBillStep(s)}
              className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                billStep === s
                  ? 'border-teal-700 bg-teal-50 text-teal-950'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Step 1–3: Bill Builder */}
        {billStep <= 3 && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
            <div>
              <label htmlFor="bill-pat" className="block text-sm font-bold text-slate-800">
                1. Patient Account
              </label>
              <select
                id="bill-pat"
                value={patientId}
                onChange={(e) => {
                  setPatientId(e.target.value);
                  if (billStep === 1) setBillStep(2);
                }}
                className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
              >
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.uhid} — {p.fullName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2.5 border-t border-slate-100 pt-4">
              <div className="text-sm font-bold text-slate-800">2. Add Tariff Charges</div>
              <input
                value={tariffSearch}
                onChange={(e) => setTariffSearch(e.target.value)}
                placeholder="Search tariffs (e.g., Suite, ICU, Cosmetic, Canteen, CBC)..."
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <select
                id="bill-tar"
                aria-label="Tariff item"
                value={tariffId}
                onChange={(e) => setTariffId(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white p-2 text-sm"
              >
                {filteredTariffs.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.category}] {t.name} — ₹{t.baseRate} (HSN/SAC {t.hsnSac})
                  </option>
                ))}
              </select>

              <div className="flex flex-wrap items-center gap-2.5">
                <label htmlFor="bill-qty" className="text-sm font-medium text-slate-700">
                  Qty / Days
                </label>
                <input
                  id="bill-qty"
                  type="number"
                  min={1}
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="min-h-[44px] w-24 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
                {selectedTariff?.category === 'COSMETIC_PROCEDURE' && (
                  <select
                    aria-label="Procedure intent"
                    value={intent}
                    onChange={(e) => setIntent(e.target.value as 'therapeutic' | 'aesthetic')}
                    className="min-h-[44px] rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950"
                  >
                    <option value="aesthetic">Aesthetic / Cosmetic (18% GST)</option>
                    <option value="therapeutic">Therapeutic / Reconstructive (0% Exempt)</option>
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => {
                    addLine();
                    setBillStep(3);
                  }}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add Item
                </button>
              </div>
            </div>

            {lines.length > 0 && (
              <div className="space-y-4 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-bold text-slate-900">
                    3. Running Total &amp; GST Split Breakdown
                  </span>
                  <span className="font-mono text-base font-bold tabular-nums text-teal-900">
                    Grand Total: ₹{totalPreviewAmount.toFixed(2)} (Tax ₹{totalPreviewTax.toFixed(2)})
                  </span>
                </div>

                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                  {lines.map((l, idx) => (
                    <li key={idx} className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                      <span>
                        <strong>{l.description}</strong>
                        {l.procedureIntent ? ` (${l.procedureIntent})` : ''} · {l.quantity} × ₹
                        {l.unitRate}
                      </span>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold tabular-nums">
                          ₹{(l.quantity * l.unitRate).toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          aria-label="Remove line"
                          className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-red-700 hover:bg-red-50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                {/* Plain-language GST split explanation */}
                {(hasHighRoomSplit || hasCanteenSplit) && (
                  <div className="flex items-start gap-2.5 rounded-xl border border-teal-300 bg-teal-50 p-3.5 text-xs text-teal-950">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-800" aria-hidden="true" />
                    <div className="space-y-1">
                      <div className="font-bold">Why are multiple invoices being generated?</div>
                      {hasHighRoomSplit && (
                        <p>
                          Under Indian GST rules, non-ICU room rent above ₹5,000/day is taxed at 5%
                          without ITC, so it is automatically split into a separate{' '}
                          <strong>INV-RM</strong> invoice series (ICU beds stay 0% exempt).
                        </p>
                      )}
                      {hasCanteenSplit && (
                        <p>
                          Canteen / dietary items attract 5% GST and are issued in a separate{' '}
                          <strong>INV-CN</strong> invoice series.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* GST Breakdown Table */}
                {previewDrafts.length > 0 && (
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Invoice Series</th>
                          <th className="px-3 py-2 text-right font-semibold">Taxable</th>
                          <th className="px-3 py-2 text-right font-semibold">CGST</th>
                          <th className="px-3 py-2 text-right font-semibold">SGST</th>
                          <th className="px-3 py-2 text-right font-semibold">Invoice Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                        {previewDrafts.map((d) => (
                          <tr key={d.series}>
                            <td className="px-3 py-2 font-bold text-teal-900">
                              {d.series} ({d.lines.length} line{d.lines.length > 1 ? 's' : ''})
                            </td>
                            <td className="px-3 py-2 text-right">₹{d.subTotal.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right">₹{d.totalCgst.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right">₹{d.totalSgst.toFixed(2)}</td>
                            <td className="px-3 py-2 text-right font-bold">
                              ₹{d.grandTotal.toFixed(2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-3">
                  <label htmlFor="bill-disc" className="text-sm font-semibold text-slate-800">
                    Discount % (Your role cap: {user?.discountCapPercent ?? 0}%)
                  </label>
                  <input
                    id="bill-disc"
                    type="number"
                    min={0}
                    max={50}
                    value={discountPercent}
                    onChange={(e) => setDiscountPercent(Number(e.target.value))}
                    className="min-h-[44px] w-24 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                  {needsOtp && (
                    <button
                      type="button"
                      onClick={triggerOtp}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-sm font-bold text-white hover:bg-amber-700"
                    >
                      <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      {challengeId ? 'Enter Supervisor OTP' : 'Request Supervisor OTP'}
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={generateBills}
                  className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-teal-800 px-6 py-3 text-sm font-bold text-white hover:bg-teal-900"
                >
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  {isOnline ? 'Finalize Immutable GST Invoice(s)' : 'Queue Invoice Offline'}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Saved Invoices, Payments & Proportional GST Credit/Debit Notes */}
        <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              4. Saved Invoices — Payments &amp; GST Credit / Debit Notes
            </h2>
            <span className="font-mono text-xs text-slate-500">{invoices.length} invoices</span>
          </div>

          <div className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 text-xs">
            {invoices.slice(0, 30).map((inv) => (
              <button
                key={inv.id}
                type="button"
                onClick={() => setSelectedInvoice(inv)}
                className={`flex min-h-[44px] w-full items-center justify-between px-3.5 py-2.5 text-left transition-colors ${
                  selectedInvoice?.id === inv.id
                    ? 'bg-teal-50 font-bold text-teal-950'
                    : 'text-slate-800 hover:bg-slate-50'
                }`}
              >
                <span className="font-mono">
                  {inv.invoiceNumber} · {inv.series}
                </span>
                <span className="font-mono tabular-nums">
                  GST ₹{(inv.totalCgst + inv.totalSgst).toFixed(2)} · Total ₹
                  {inv.grandTotal.toFixed(2)}
                </span>
              </button>
            ))}
          </div>

          {selectedInvoice && (
            <div className="space-y-4 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Cashier shift"
                  value={shift}
                  onChange={(e) => setShift(e.target.value as 'MORNING' | 'EVENING' | 'NIGHT')}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="MORNING">Morning Shift</option>
                  <option value="EVENING">Evening Shift</option>
                  <option value="NIGHT">Night Shift</option>
                </select>
                <button
                  type="button"
                  onClick={() => pay('CASH')}
                  className="min-h-[44px] rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  Record Cash Payment
                </button>
                <button
                  type="button"
                  onClick={() => pay('UPI')}
                  className="min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
                >
                  Record UPI Payment
                </button>
              </div>

              {creditSummary && (
                <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs sm:grid-cols-3">
                  <div>
                    <div className="text-slate-500">Invoice Grand Total</div>
                    <div className="font-mono text-base font-bold tabular-nums text-slate-900">
                      ₹{creditSummary.grandTotal.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Already Credited</div>
                    <div className="font-mono text-base font-bold tabular-nums text-amber-900">
                      ₹{creditSummary.alreadyCredited.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Remaining Creditable</div>
                    <div className="font-mono text-base font-bold tabular-nums text-teal-900">
                      ₹{creditSummary.remainingCreditable.toFixed(2)}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid gap-2.5 sm:grid-cols-12">
                <select
                  aria-label="Adjustment amount mode"
                  value={amountMode}
                  onChange={(e) => setAmountMode(e.target.value as 'inclusive' | 'taxable')}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs sm:col-span-4"
                >
                  <option value="inclusive">Tax-Inclusive Amount</option>
                  <option value="taxable">Taxable Value (+ GST)</option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={noteAmount}
                  onChange={(e) => setNoteAmount(Number(e.target.value))}
                  aria-label="Adjustment amount"
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm sm:col-span-3"
                />
                <input
                  value={noteReason}
                  onChange={(e) => setNoteReason(e.target.value)}
                  placeholder="Mandatory reason for Credit / Debit Note"
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-2 text-sm sm:col-span-5"
                />
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => issueNote('CRN')}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Issue Credit Note (Reverses GST)
                </button>
                <button
                  type="button"
                  onClick={() => issueNote('DBN')}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
                >
                  Issue Debit Note (Adds GST)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Shift-Wise Cash Closing Report */}
        {shiftReport && (
          <div className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="text-base font-bold text-slate-900">
              Shift-Wise Cash Closing Report (Today)
            </h2>
            <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
              {(['MORNING', 'EVENING', 'NIGHT'] as const).map((s) => (
                <div
                  key={s}
                  className="space-y-1 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                >
                  <div className="text-xs font-bold text-slate-900">{s} SHIFT</div>
                  <div className="flex justify-between font-mono text-xs tabular-nums text-slate-600">
                    <span>Cash</span>
                    <span>₹{shiftReport[s].cash.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between font-mono text-xs tabular-nums text-slate-600">
                    <span>UPI</span>
                    <span>₹{shiftReport[s].upi.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 font-mono text-sm font-bold tabular-nums text-teal-900">
                    <span>Total ({shiftReport[s].count})</span>
                    <span>₹{shiftReport[s].total.toFixed(2)}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Thermal Receipt Preview + Print / Save PDF Actions */}
      <aside className="space-y-3 lg:col-span-4">
        {selectedInvoice && (
          <>
            <div className="no-print flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
                Print 80mm Receipt
              </button>
              <button
                type="button"
                onClick={() => {
                  showToast({
                    type: 'info',
                    title: 'Save as PDF',
                    message: 'Choose "Save as PDF" as the destination in the browser print dialog.',
                  });
                  window.print();
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                PDF
              </button>
            </div>
            <ThermalReceipt
              invoice={selectedInvoice}
              patient={patients.find((p) => p.id === selectedInvoice.patientId)}
            />
          </>
        )}
      </aside>

      {/* Clear Supervisor OTP Dialog */}
      {otpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="otp-dialog-title"
          className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-lg font-bold text-slate-900">
              <ShieldCheck className="h-5 w-5 text-amber-600" aria-hidden="true" />
              <h2 id="otp-dialog-title">Supervisor Discount Approval</h2>
            </div>
            <p className="text-sm text-slate-700">
              Discount <strong>{discountPercent}%</strong> exceeds your role cap (
              {user?.discountCapPercent ?? 0}%). Enter the 6-digit one-time code sent to the
              Supervisor Duty Phone.
            </p>
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <strong>Demo tip:</strong> Open a second tab or sign in as <strong>Admin</strong> and
              visit <code>/demo-phone</code> to read the live 6-digit code. Expires in 5 minutes;
              locks after 3 wrong attempts.
            </div>
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              autoComplete="off"
              value={otpInput}
              onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, ''))}
              placeholder="Enter 6-digit OTP"
              className="min-h-[48px] w-full rounded-xl border border-slate-300 px-4 py-2 text-center font-mono text-2xl tracking-[0.3em]"
            />
            {otpError && (
              <div role="alert" className="rounded-lg bg-red-50 p-3 text-xs font-semibold text-red-800">
                {otpError}
              </div>
            )}
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOtpModalOpen(false)}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={triggerOtp}
                className="min-h-[44px] rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-xs font-bold text-amber-950"
              >
                New Code
              </button>
              <button
                type="button"
                onClick={generateBills}
                className="min-h-[44px] rounded-lg bg-teal-800 px-5 py-2 text-sm font-bold text-white hover:bg-teal-900"
              >
                Verify &amp; Finalize
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default BillingPage;
