import type {
  BillLineInput,
  Invoice,
  InvoiceLine,
  InvoiceSeries,
  TaxRule,
} from '../types/hmis';
import { newUuid } from '../utils/security';

export interface SplitInvoiceDraft {
  series: InvoiceSeries;
  lines: InvoiceLine[];
  subTotal: number;
  discountPercent: number;
  discountAmount: number;
  totalCgst: number;
  totalSgst: number;
  grandTotal: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function resolveTaxRule(
  line: BillLineInput,
  taxRules: TaxRule[],
  invoiceDateIso: string
): { gstRatePercent: number; series: InvoiceSeries } {
  const dateOnly = invoiceDateIso.slice(0, 10);

  const activeRules = taxRules.filter(
    (r) => r.category === line.category && dateOnly >= r.validFrom && dateOnly <= r.validTo
  );

  if (line.category === 'COSMETIC_PROCEDURE') {
    if (!line.procedureIntent) {
      throw new Error(`Procedure "${line.description}" requires a therapeutic vs aesthetic flag.`);
    }
    if (line.procedureIntent === 'therapeutic') {
      return { gstRatePercent: 0, series: 'INV-HC' };
    }
    const aestheticRule = activeRules.find((r) => r.requiresAestheticFlag) ?? activeRules[0];
    return { gstRatePercent: aestheticRule?.gstRatePercent ?? 18, series: 'INV-HC' };
  }

  if (line.category === 'ROOM_NON_ICU') {
    const matched = activeRules.find((r) => {
      const aboveMin = r.minUnitRateExclusive == null || line.unitRate > r.minUnitRateExclusive;
      const belowMax = r.maxUnitRateInclusive == null || line.unitRate <= r.maxUnitRateInclusive;
      return aboveMin && belowMax;
    });
    if (matched) {
      return {
        gstRatePercent: matched.gstRatePercent,
        series: matched.separateInvoiceSeries ?? 'INV-HC',
      };
    }
  }

  const matched =
    activeRules.find((r) => r.hsnSac === line.hsnSac) ?? activeRules[0];

  const defaultSeries: InvoiceSeries =
    line.category === 'CANTEEN'
      ? 'INV-CN'
      : line.category === 'PHARMACY'
        ? 'INV-PH'
        : 'INV-HC';

  return {
    gstRatePercent: matched?.gstRatePercent ?? 0,
    series: matched?.separateInvoiceSeries ?? defaultSeries,
  };
}

export function buildSplitInvoiceDrafts(
  lines: BillLineInput[],
  taxRules: TaxRule[],
  discountPercent: number,
  invoiceDateIso: string
): SplitInvoiceDraft[] {
  if (lines.length === 0) throw new Error('At least one billable item is required.');
  if (discountPercent < 0 || discountPercent > 100) {
    throw new Error('Discount percentage must be between 0 and 100.');
  }

  const buckets = new Map<InvoiceSeries, InvoiceLine[]>();

  for (const input of lines) {
    const { gstRatePercent, series } = resolveTaxRule(input, taxRules, invoiceDateIso);
    const gross = round2(input.quantity * input.unitRate);
    const disc = round2((gross * discountPercent) / 100);
    const taxableAmount = round2(gross - disc);
    const totalTax = round2((taxableAmount * gstRatePercent) / 100);
    const cgstAmount = round2(totalTax / 2);
    const sgstAmount = round2(totalTax - cgstAmount);
    const lineTotal = round2(taxableAmount + cgstAmount + sgstAmount);

    const computed: InvoiceLine = {
      ...input,
      taxableAmount,
      gstRatePercent,
      cgstAmount,
      sgstAmount,
      lineTotal,
    };
    const arr = buckets.get(series) ?? [];
    arr.push(computed);
    buckets.set(series, arr);
  }

  const drafts: SplitInvoiceDraft[] = [];
  for (const [series, seriesLines] of buckets.entries()) {
    const subTotal = round2(seriesLines.reduce((s, l) => s + l.quantity * l.unitRate, 0));
    const taxableSum = round2(seriesLines.reduce((s, l) => s + l.taxableAmount, 0));
    const discountAmount = round2(subTotal - taxableSum);
    const totalCgst = round2(seriesLines.reduce((s, l) => s + l.cgstAmount, 0));
    const totalSgst = round2(seriesLines.reduce((s, l) => s + l.sgstAmount, 0));
    const grandTotal = round2(taxableSum + totalCgst + totalSgst);

    drafts.push({
      series,
      lines: seriesLines,
      subTotal,
      discountPercent,
      discountAmount,
      totalCgst,
      totalSgst,
      grandTotal,
    });
  }
  return drafts;
}

/**
 * Builds a Credit Note (CRN) or Debit Note (DBN) draft carrying proportional GST
 * matching the original invoice lines. Mixed-rate invoices split cleanly into one
 * adjustment line per GST rate.
 */
export function buildAdjustmentNoteDraft(params: {
  referenceInvoice: Invoice;
  type: 'CRN' | 'DBN';
  amount: number;
  amountMode: 'taxable' | 'inclusive';
  reason: string;
}): SplitInvoiceDraft {
  const { referenceInvoice, type, amount, amountMode, reason } = params;
  if (amount <= 0) throw new Error('Adjustment amount must be positive.');
  if (referenceInvoice.lines.length === 0) {
    throw new Error('Reference invoice contains no lines.');
  }

  const sign = type === 'CRN' ? -1 : 1;
  const label = type === 'CRN' ? 'Credit Note' : 'Debit Note';

  // Aggregate original invoice lines by GST rate so mixed-rate invoices split cleanly per rate
  const rateBuckets = new Map<
    number,
    {
      gstRatePercent: number;
      taxableBase: number;
      grossBase: number;
      category: InvoiceLine['category'];
      hsnSac: string;
    }
  >();

  for (const line of referenceInvoice.lines) {
    const existing = rateBuckets.get(line.gstRatePercent);
    if (existing) {
      existing.taxableBase = round2(existing.taxableBase + Math.abs(line.taxableAmount));
      existing.grossBase = round2(existing.grossBase + Math.abs(line.lineTotal));
    } else {
      rateBuckets.set(line.gstRatePercent, {
        gstRatePercent: line.gstRatePercent,
        taxableBase: Math.abs(line.taxableAmount),
        grossBase: Math.abs(line.lineTotal),
        category: line.category,
        hsnSac: line.hsnSac,
      });
    }
  }

  const buckets = Array.from(rateBuckets.values()).sort(
    (a, b) => a.gstRatePercent - b.gstRatePercent
  );
  const totalBase =
    amountMode === 'inclusive'
      ? buckets.reduce((s, b) => s + b.grossBase, 0)
      : buckets.reduce((s, b) => s + b.taxableBase, 0);

  if (totalBase <= 0) {
    throw new Error('Reference invoice has zero adjustable value.');
  }

  const adjLines: InvoiceLine[] = [];
  let allocatedTarget = 0;

  buckets.forEach((b, idx) => {
    const isLast = idx === buckets.length - 1;
    const bucketWeight =
      (amountMode === 'inclusive' ? b.grossBase : b.taxableBase) / totalBase;
    const sliceAmount = isLast
      ? round2(amount - allocatedTarget)
      : round2(amount * bucketWeight);
    allocatedTarget = round2(allocatedTarget + sliceAmount);

    let taxableUnsigned: number;
    let totalTaxUnsigned: number;
    let lineTotalUnsigned: number;

    if (amountMode === 'inclusive') {
      lineTotalUnsigned = sliceAmount;
      taxableUnsigned = round2(sliceAmount / (1 + b.gstRatePercent / 100));
      totalTaxUnsigned = round2(lineTotalUnsigned - taxableUnsigned);
    } else {
      taxableUnsigned = sliceAmount;
      totalTaxUnsigned = round2((taxableUnsigned * b.gstRatePercent) / 100);
      lineTotalUnsigned = round2(taxableUnsigned + totalTaxUnsigned);
    }

    const cgstUnsigned = round2(totalTaxUnsigned / 2);
    const sgstUnsigned = round2(totalTaxUnsigned - cgstUnsigned);

    adjLines.push({
      description: `${label} against ${referenceInvoice.invoiceNumber} (${b.gstRatePercent}% GST): ${reason.trim()}`,
      category: b.category,
      hsnSac: b.hsnSac,
      quantity: 1,
      unitRate: round2(sign * taxableUnsigned),
      taxableAmount: round2(sign * taxableUnsigned),
      gstRatePercent: b.gstRatePercent,
      cgstAmount: round2(sign * cgstUnsigned),
      sgstAmount: round2(sign * sgstUnsigned),
      lineTotal: round2(sign * lineTotalUnsigned),
    });
  });

  const subTotal = round2(adjLines.reduce((s, l) => s + l.taxableAmount, 0));
  const totalCgst = round2(adjLines.reduce((s, l) => s + l.cgstAmount, 0));
  const totalSgst = round2(adjLines.reduce((s, l) => s + l.sgstAmount, 0));
  const grandTotal = round2(adjLines.reduce((s, l) => s + l.lineTotal, 0));

  return {
    series: type,
    lines: adjLines,
    subTotal,
    discountPercent: 0,
    discountAmount: 0,
    totalCgst,
    totalSgst,
    grandTotal,
  };
}

export function finalizeImmutableInvoice(params: {
  draft: SplitInvoiceDraft;
  invoiceNumber: string;
  patientId: string;
  visitId?: string;
  createdByUserId: string;
  issuedAt: string;
  referenceInvoiceId?: string;
  adjustmentReason?: string;
}): Invoice {
  const frozenLines = Object.freeze(params.draft.lines.map((l) => Object.freeze({ ...l })));
  return Object.freeze({
    id: newUuid(),
    invoiceNumber: params.invoiceNumber,
    series: params.draft.series,
    patientId: params.patientId,
    visitId: params.visitId,
    issuedAt: params.issuedAt,
    createdByUserId: params.createdByUserId,
    lines: frozenLines,
    subTotal: params.draft.subTotal,
    discountPercent: params.draft.discountPercent,
    discountAmount: params.draft.discountAmount,
    totalCgst: params.draft.totalCgst,
    totalSgst: params.draft.totalSgst,
    grandTotal: params.draft.grandTotal,
    referenceInvoiceId: params.referenceInvoiceId,
    adjustmentReason: params.adjustmentReason,
    immutable: true as const,
    isSynthetic: true as const,
  });
}
