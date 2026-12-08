import type { Drug, DrugBatch, FrequencyCode, Prescription } from '../types/hmis';

export interface FefoAllocation {
  batchId: string;
  batchNumber: string;
  expiryDate: string;
  quantity: number;
  mrp: number;
}

export type ExpiryBucket = 'EXPIRED' | 'DAYS_7' | 'DAYS_30' | 'DAYS_60' | 'DAYS_90' | 'OK';

export function classifyExpiry(expiryDate: string, todayIso: string): ExpiryBucket {
  const exp = new Date(`${expiryDate}T00:00:00Z`).getTime();
  const now = new Date(`${todayIso.slice(0, 10)}T00:00:00Z`).getTime();
  const diffDays = Math.floor((exp - now) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return 'EXPIRED';
  if (diffDays <= 7) return 'DAYS_7';
  if (diffDays <= 30) return 'DAYS_30';
  if (diffDays <= 60) return 'DAYS_60';
  if (diffDays <= 90) return 'DAYS_90';
  return 'OK';
}

export function estimatePrescribedQuantity(frequency: FrequencyCode, durationDays: number): number {
  const perDay: Record<FrequencyCode, number> = {
    ONCE_DAILY: 1,
    TWICE_DAILY: 2,
    THRICE_DAILY: 3,
    FOUR_TIMES: 4,
    AT_BEDTIME: 1,
    AS_NEEDED: 2,
  };
  return Math.max(1, (perDay[frequency] ?? 1) * Math.max(1, durationDays));
}

export function allocateFefo(
  batches: DrugBatch[],
  requestedQty: number,
  todayIso: string
): FefoAllocation[] {
  if (requestedQty <= 0) throw new Error('Dispense quantity must be greater than zero.');

  const today = todayIso.slice(0, 10);
  const eligible = batches
    .filter((b) => b.quantityAvailable > 0 && b.expiryDate >= today)
    .sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));

  const totalEligible = eligible.reduce((s, b) => s + b.quantityAvailable, 0);
  if (totalEligible < requestedQty) {
    throw new Error(
      `Insufficient non-expired stock (requested ${requestedQty}, available ${totalEligible}). Expired batches are blocked.`
    );
  }

  let remaining = requestedQty;
  const allocations: FefoAllocation[] = [];
  for (const batch of eligible) {
    if (remaining <= 0) break;
    const take = Math.min(batch.quantityAvailable, remaining);
    allocations.push({
      batchId: batch.id,
      batchNumber: batch.batchNumber,
      expiryDate: batch.expiryDate,
      quantity: take,
      mrp: batch.mrp,
    });
    remaining -= take;
  }
  return allocations;
}

export interface ScheduleValidationInput {
  drug: Drug;
  prescriptionId?: string;
  prescriberName?: string;
  prescriberRegNo?: string;
  patientName?: string;
  patientAddress?: string;
  quantity: number;
}

export function validateDrugSchedule(input: ScheduleValidationInput): void {
  const { drug } = input;
  if (drug.schedule === 'X') {
    throw new Error(
      `Schedule X drug "${drug.brandName}" is prohibited from sale at the demo retail counter.`
    );
  }
  if ((drug.schedule === 'H' || drug.schedule === 'H1') && !input.prescriptionId) {
    throw new Error(
      `Schedule ${drug.schedule} drug "${drug.brandName}" requires a linked signed prescription.`
    );
  }
  if (drug.schedule === 'H1') {
    const missing: string[] = [];
    if (!input.prescriberName?.trim()) missing.push('Prescriber Name');
    if (!input.prescriberRegNo?.trim()) missing.push('Prescriber Registration Number');
    if (!input.patientName?.trim()) missing.push('Patient Name');
    if (!input.patientAddress?.trim()) missing.push('Patient Address');
    if (!input.quantity || input.quantity <= 0) missing.push('Quantity');
    if (missing.length > 0) {
      throw new Error(
        `Schedule H1 billing blocked for "${drug.brandName}". Missing required register fields: ${missing.join(', ')}.`
      );
    }
  }
}

function normalizeGeneric(name: string): string {
  return name.toLowerCase().replace(/\s*\(.*?\)\s*/g, '').replace(/\s+/g, ' ').trim();
}

export function verifyLinkedPrescriptionLine(params: {
  prescription: Prescription | undefined;
  patientId: string;
  drug: Drug;
  requestedQty: number;
}): { lineIndex: number; remainingAfter: number } {
  const { prescription, patientId, drug, requestedQty } = params;
  if (!prescription) {
    throw new Error(
      `Linked prescription not found. Schedule ${drug.schedule} drugs require an existing prescription.`
    );
  }
  if (prescription.patientId !== patientId) {
    throw new Error(
      'Prescription mismatch: the selected prescription belongs to a different patient.'
    );
  }
  if (prescription.signed === false) {
    throw new Error(
      'Prescription is unsigned. Only doctor-signed prescriptions may be dispensed.'
    );
  }

  const targetGeneric = normalizeGeneric(drug.genericName);
  const lineIndex = prescription.items.findIndex(
    (item) =>
      item.drugId === drug.id || normalizeGeneric(item.genericName) === targetGeneric
  );

  if (lineIndex === -1) {
    throw new Error(
      `Drug mismatch: "${drug.genericName}" is not prescribed on the linked prescription.`
    );
  }

  const line = prescription.items[lineIndex];
  const prescribedTotal =
    line.prescribedQuantity ?? estimatePrescribedQuantity(line.frequency, line.durationDays);
  const alreadyDispensed = line.dispensedQuantity ?? 0;
  const remaining = prescribedTotal - alreadyDispensed;

  if (remaining <= 0) {
    throw new Error(
      `Prescription already fully dispensed for "${drug.genericName}" (${alreadyDispensed}/${prescribedTotal} units dispensed).`
    );
  }
  if (requestedQty > remaining) {
    throw new Error(
      `Requested quantity (${requestedQty}) exceeds remaining prescribed quantity (${remaining} of ${prescribedTotal} units remaining).`
    );
  }

  return { lineIndex, remainingAfter: remaining - requestedQty };
}
