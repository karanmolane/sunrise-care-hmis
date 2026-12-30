import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildAdjustmentNoteDraft,
  buildSplitInvoiceDrafts,
  finalizeImmutableInvoice,
} from '../domain/gstEngine';
import { allocateFefo, classifyExpiry, validateDrugSchedule } from '../domain/fefoEngine';
import { detectDuplicates, generateUhid, isValidUhid, maskMobile } from '../utils/security';
import { formatPlainInstructions } from '../utils/prescriptionLang';
import { api } from '../services/api';
import { _getLatestCodeForTests, listDemoSupervisorSms } from '../services/demoPhoneChannel';
import {
  decryptOutboxPayload,
  encryptOutboxPayload,
  rotateOutboxSessionKey,
} from '../offline/outbox';
import { createSeedDatabase, DEMO_FIXTURE_IDS } from '../services/seedData';
import type { Drug, DrugBatch, Patient, TaxRule } from '../types/hmis';

// Seed data is generated relative to the real clock, so tests that move the clock
// use a day a few days AFTER today. Seeded demo Break-Glass grants are then always expired.
const TEST_DAY = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

const SAMPLE_TAX_RULES: TaxRule[] = [
  { id: '1', name: 'Consult', category: 'CONSULTATION', hsnSac: '999312', gstRatePercent: 0, validFrom: '2022-07-18', validTo: '2030-12-31' },
  { id: '2', name: 'ICU', category: 'ROOM_ICU', hsnSac: '999311', gstRatePercent: 0, validFrom: '2022-07-18', validTo: '2030-12-31' },
  { id: '3', name: 'Non-ICU <= 5000', category: 'ROOM_NON_ICU', hsnSac: '999311', gstRatePercent: 0, maxUnitRateInclusive: 5000, validFrom: '2022-07-18', validTo: '2030-12-31' },
  { id: '4', name: 'Non-ICU > 5000', category: 'ROOM_NON_ICU', hsnSac: '999311', gstRatePercent: 5, minUnitRateExclusive: 5000, separateInvoiceSeries: 'INV-RM', validFrom: '2022-07-18', validTo: '2030-12-31' },
  { id: '5', name: 'Pharmacy', category: 'PHARMACY', hsnSac: '3004', gstRatePercent: 5, separateInvoiceSeries: 'INV-PH', validFrom: '2022-07-18', validTo: '2030-12-31' },
  { id: '6', name: 'Cosmetic Aesthetic', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', gstRatePercent: 18, requiresAestheticFlag: true, validFrom: '2022-07-18', validTo: '2030-12-31' },
  { id: '7', name: 'Canteen', category: 'CANTEEN', hsnSac: '996331', gstRatePercent: 5, separateInvoiceSeries: 'INV-CN', validFrom: '2022-07-18', validTo: '2030-12-31' },
];

describe('GST calculation & multi-series invoice splitting', () => {
  it('applies 0% on core healthcare/ICU/non-ICU <= Rs 5000 and splits > Rs 5000 room rent & canteen into separate 5% series', () => {
    const drafts = buildSplitInvoiceDrafts(
      [
        { description: 'OPD Consultation', category: 'CONSULTATION', hsnSac: '999312', quantity: 1, unitRate: 600 },
        { description: 'ICU Bed', category: 'ROOM_ICU', hsnSac: '999311', quantity: 1, unitRate: 9500 },
        { description: 'Private Room', category: 'ROOM_NON_ICU', hsnSac: '999311', quantity: 1, unitRate: 4900 },
        { description: 'Deluxe Suite', category: 'ROOM_NON_ICU', hsnSac: '999311', quantity: 2, unitRate: 6500 },
        { description: 'Veg Thali', category: 'CANTEEN', hsnSac: '996331', quantity: 2, unitRate: 150 },
      ],
      SAMPLE_TAX_RULES,
      0,
      `${TEST_DAY}T10:00:00Z`
    );

    const hc = drafts.find((d) => d.series === 'INV-HC')!;
    const rm = drafts.find((d) => d.series === 'INV-RM')!;
    const cn = drafts.find((d) => d.series === 'INV-CN')!;

    expect(hc.totalCgst + hc.totalSgst).toBe(0);
    expect(hc.grandTotal).toBe(15000);

    expect(rm.subTotal).toBe(13000);
    expect(rm.totalCgst).toBe(325);
    expect(rm.totalSgst).toBe(325);
    expect(rm.grandTotal).toBe(13650);

    expect(cn.subTotal).toBe(300);
    expect(cn.totalCgst + cn.totalSgst).toBe(15);
    expect(cn.grandTotal).toBe(315);
  });

  it('requires therapeutic vs aesthetic flag for cosmetic procedures (0% vs 18%)', () => {
    expect(() =>
      buildSplitInvoiceDrafts(
        [{ description: 'Rhinoplasty', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', quantity: 1, unitRate: 10000 }],
        SAMPLE_TAX_RULES,
        0,
        '2026-12-07'
      )
    ).toThrow(/therapeutic vs aesthetic/i);

    const [aesthetic] = buildSplitInvoiceDrafts(
      [{ description: 'Rhinoplasty', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', quantity: 1, unitRate: 10000, procedureIntent: 'aesthetic' }],
      SAMPLE_TAX_RULES,
      0,
      '2026-12-07'
    );
    expect(aesthetic.totalCgst + aesthetic.totalSgst).toBe(1800);

    const [therapeutic] = buildSplitInvoiceDrafts(
      [{ description: 'Rhinoplasty', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', quantity: 1, unitRate: 10000, procedureIntent: 'therapeutic' }],
      SAMPLE_TAX_RULES,
      0,
      '2026-12-07'
    );
    expect(therapeutic.totalCgst + therapeutic.totalSgst).toBe(0);
  });
});

describe('Credit & Debit Notes with proportional GST and cap enforcement', () => {
  beforeEach(() => api._resetForTests());
  afterEach(() => api._setNowForTests(null));

  it('reverses proportional CGST/SGST on single-rate and mixed-rate invoices in both taxable and inclusive modes', () => {
    // Mixed-rate invoice: Rs 1000 @ 0% + Rs 1000 @ 18% => Grand Total = Rs 2180 (taxable 2000, CGST 90, SGST 90)
    const [mixedDraft] = buildSplitInvoiceDrafts(
      [
        { description: 'Consultation', category: 'CONSULTATION', hsnSac: '999312', quantity: 1, unitRate: 1000 },
        { description: 'Aesthetic Peel', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', quantity: 1, unitRate: 1000, procedureIntent: 'aesthetic' },
      ],
      SAMPLE_TAX_RULES,
      0,
      '2026-12-07'
    );
    const mixedInv = finalizeImmutableInvoice({
      draft: mixedDraft,
      invoiceNumber: 'INV-HC-2026-00010',
      patientId: 'p1',
      createdByUserId: 'u1',
      issuedAt: `${TEST_DAY}T10:00:00Z`,
    });

    // Credit 50% using inclusive amount Rs 1090 -> should split into 2 lines (0% and 18%) reversing CGST 45 + SGST 45
    const crnIncl = buildAdjustmentNoteDraft({
      referenceInvoice: mixedInv,
      type: 'CRN',
      amount: 1090,
      amountMode: 'inclusive',
      reason: '50% courtesy waiver',
    });
    expect(crnIncl.lines).toHaveLength(2);
    expect(crnIncl.totalCgst).toBe(-45);
    expect(crnIncl.totalSgst).toBe(-45);
    expect(crnIncl.grandTotal).toBe(-1090);

    // Debit Rs 1000 taxable -> should add CGST 45 + SGST 45 = Rs 1090 grand total
    const dbnTaxable = buildAdjustmentNoteDraft({
      referenceInvoice: mixedInv,
      type: 'DBN',
      amount: 1000,
      amountMode: 'taxable',
      reason: 'Additional procedure component',
    });
    expect(dbnTaxable.lines).toHaveLength(2);
    expect(dbnTaxable.totalCgst).toBe(45);
    expect(dbnTaxable.totalSgst).toBe(45);
    expect(dbnTaxable.grandTotal).toBe(1090);
  });

  it('freezes invoices, reverses 5% room GST on credit notes, and blocks cumulative over-crediting', async () => {
    await api.login('billing');
    const patients = await api.searchPatients('');
    const [rmInv] = await api.createInvoicesForVisit({
      patientId: patients[0].id,
      lines: [
        { description: 'Deluxe Suite', category: 'ROOM_NON_ICU', hsnSac: '999311', quantity: 1, unitRate: 6000 },
      ],
      discountPercent: 0,
    });
    expect(rmInv.series).toBe('INV-RM');
    expect(rmInv.grandTotal).toBe(6300); // 6000 + 150 CGST + 150 SGST
    expect(Object.isFrozen(rmInv)).toBe(true);
    await expect(api.attemptEditInvoice(rmInv.id)).rejects.toThrow(/immutable/i);

    const crn1 = await api.createCreditOrDebitNote({
      referenceInvoiceId: rmInv.id,
      type: 'CRN',
      amount: 2100,
      amountMode: 'inclusive',
      reason: 'Early checkout adjustment',
    });
    expect(crn1.series).toBe('CRN');
    expect(crn1.subTotal).toBe(-2000);
    expect(crn1.totalCgst).toBe(-50);
    expect(crn1.totalSgst).toBe(-50);
    expect(crn1.grandTotal).toBe(-2100);

    const summary = await api.getInvoiceCreditSummary(rmInv.id);
    expect(summary.alreadyCredited).toBe(2100);
    expect(summary.remainingCreditable).toBe(4200);

    await expect(
      api.createCreditOrDebitNote({
        referenceInvoiceId: rmInv.id,
        type: 'CRN',
        amount: 4500,
        amountMode: 'inclusive',
        reason: 'Over-credit attempt',
      })
    ).rejects.toThrow(/remaining creditable amount of ₹4200\.00/i);
  });
});

describe('FEFO, Schedule H/H1 prescription verification, and atomic rollback', () => {
  beforeEach(() => api._resetForTests());
  afterEach(() => api._setNowForTests(null));

  const batches: DrugBatch[] = [
    { id: 'b-expired', drugId: 'd1', batchNumber: 'EXP01', expiryDate: '2026-11-01', quantityAvailable: 50, mrp: 20 },
    { id: 'b-late', drugId: 'd1', batchNumber: 'LATE03', expiryDate: '2027-08-15', quantityAvailable: 40, mrp: 20 },
    { id: 'b-soon', drugId: 'd1', batchNumber: 'SOON02', expiryDate: '2026-12-20', quantityAvailable: 10, mrp: 20 },
  ];

  it('skips expired batches and allocates earliest non-expired batch first (FEFO)', () => {
    const alloc = allocateFefo(batches, 15, '2026-12-07');
    expect(alloc).toHaveLength(2);
    expect(alloc[0].batchNumber).toBe('SOON02');
    expect(alloc[0].quantity).toBe(10);
    expect(alloc[1].batchNumber).toBe('LATE03');
    expect(alloc[1].quantity).toBe(5);
  });

  it('blocks dispensing when only expired stock exists and classifies expiry buckets', () => {
    expect(() => allocateFefo([batches[0]], 5, '2026-12-07')).toThrow(/expired/i);
    expect(classifyExpiry('2026-12-01', '2026-12-07')).toBe('EXPIRED');
    expect(classifyExpiry('2026-12-12', '2026-12-07')).toBe('DAYS_7');
    expect(classifyExpiry('2026-12-30', '2026-12-07')).toBe('DAYS_30');
    expect(classifyExpiry('2027-01-25', '2026-12-07')).toBe('DAYS_60');
    expect(classifyExpiry('2027-02-20', '2026-12-07')).toBe('DAYS_90');
  });

  it('enforces Schedule X prohibition, Schedule H/H1 Rx ownership, drug match, quantity cap, and H1 auto-filled prescriber', async () => {
    const baseDrug: Drug = {
      id: 'd1',
      genericName: 'Test',
      brandName: 'TestBrand',
      strength: '10mg',
      form: 'Tab',
      schedule: 'X',
      hsnSac: '3004',
      gstRatePercent: 5,
      allergyGroup: 'None',
      batches,
    };
    expect(() => validateDrugSchedule({ drug: baseDrug, quantity: 1 })).toThrow(/Schedule X/i);

    await api.login('doctor');
    const docPatients = await api.searchPatients('');
    const patA = docPatients[0];
    const patB = docPatients[1];
    const drugs = await api.listDrugs('');
    const h1Drug = drugs.find((d) => d.schedule === 'H1')!;
    const hDrug = drugs.find((d) => d.schedule === 'H')!;

    // Doctor creates a signed prescription for patA containing h1Drug (prescribedQuantity: 6)
    const rx = await api.createPrescription({
      visitId: 'visit-test-1',
      patientId: patA.id,
      warningsAcknowledged: [],
      items: [
        {
          drugId: h1Drug.id,
          genericName: h1Drug.genericName,
          brandName: h1Drug.brandName,
          strength: h1Drug.strength,
          route: 'Oral',
          dose: '1 tablet',
          frequency: 'ONCE_DAILY',
          mealRelation: 'AFTER_FOOD',
          durationDays: 6,
          prescribedQuantity: 6,
        },
      ],
    });

    await api.login('pharmacist');

    // Missing Rx rejected
    await expect(
      api.dispensePharmacyOrder({ patientId: patA.id, drugId: h1Drug.id, quantity: 3 })
    ).rejects.toThrow(/requires a linked signed prescription/i);

    // Wrong patient rejected
    await expect(
      api.dispensePharmacyOrder({
        patientId: patB.id,
        drugId: h1Drug.id,
        quantity: 3,
        prescriptionId: rx.id,
      })
    ).rejects.toThrow(/different patient/i);

    // Drug not on prescription rejected
    await expect(
      api.dispensePharmacyOrder({
        patientId: patA.id,
        drugId: hDrug.id,
        quantity: 2,
        prescriptionId: rx.id,
      })
    ).rejects.toThrow(/not prescribed on the linked prescription/i);

    // Valid H1 dispense auto-fills prescriber from Rx even if caller passes tampered prescriberName
    const res1 = await api.dispensePharmacyOrder({
      patientId: patA.id,
      drugId: h1Drug.id,
      quantity: 4,
      prescriptionId: rx.id,
      prescriberName: 'Tampered Fake Doctor',
      prescriberRegNo: 'FAKE-999',
    });
    expect(res1.h1Entries[0].prescriberName).toBe(rx.doctorName);
    expect(res1.h1Entries[0].prescriberRegNo).toBe(rx.doctorRegNo);

    // Over-dispensing beyond prescribed quantity (6 - 4 = 2 remaining) rejected
    await expect(
      api.dispensePharmacyOrder({
        patientId: patA.id,
        drugId: h1Drug.id,
        quantity: 3,
        prescriptionId: rx.id,
      })
    ).rejects.toThrow(/exceeds remaining prescribed quantity \(2 of 6/i);
  });

  it('rolls back stock, dispensed quantity, invoices, and H1 register atomically if commit fails', async () => {
    await api.login('doctor');
    const pat = (await api.searchPatients(''))[0];
    const h1Drug = (await api.listDrugs('')).find((d) => d.schedule === 'H1')!;
    const rx = await api.createPrescription({
      visitId: 'visit-test-2',
      patientId: pat.id,
      warningsAcknowledged: [],
      items: [
        {
          drugId: h1Drug.id,
          genericName: h1Drug.genericName,
          brandName: h1Drug.brandName,
          strength: h1Drug.strength,
          route: 'Oral',
          dose: '1 tablet',
          frequency: 'ONCE_DAILY',
          mealRelation: 'AFTER_FOOD',
          durationDays: 5,
          prescribedQuantity: 5,
        },
      ],
    });

    await api.login('pharmacist');
    const stockBefore = (await api.listDrugs(h1Drug.brandName))[0].batches.reduce(
      (s, b) => s + b.quantityAvailable,
      0
    );
    const invoicesBefore = (await api.listInvoices()).length;
    const h1Before = (await api.listScheduleH1Register()).length;

    api._failNextTransactionCommitForTests();
    await expect(
      api.dispensePharmacyOrder({
        patientId: pat.id,
        drugId: h1Drug.id,
        quantity: 3,
        prescriptionId: rx.id,
      })
    ).rejects.toThrow(/Simulated transaction commit failure/i);

    const stockAfter = (await api.listDrugs(h1Drug.brandName))[0].batches.reduce(
      (s, b) => s + b.quantityAvailable,
      0
    );
    const invoicesAfter = (await api.listInvoices()).length;
    const h1After = (await api.listScheduleH1Register()).length;
    const rxsAfter = await api.listPrescriptionsForPatient(pat.id);

    expect(stockAfter).toBe(stockBefore);
    expect(invoicesAfter).toBe(invoicesBefore);
    expect(h1After).toBe(h1Before);
    expect(rxsAfter.find((r) => r.id === rx.id)!.items[0].dispensedQuantity ?? 0).toBe(0);
  });
});

describe('Server clock, Break-glass 30-min expiry & reviews, Supervisor OTP, Encrypted Outbox, Audit PII', () => {
  beforeEach(() => api._resetForTests());
  afterEach(() => api._setNowForTests(null));

  it('uses server-owned clock and ignores client-supplied dates', async () => {
    api._setNowForTests('2026-08-15T09:30:00.000Z');
    await api.login('billing');
    const pat = (await api.searchPatients(''))[0];
    const [inv] = await api.createInvoicesForVisit({
      patientId: pat.id,
      lines: [{ description: 'CBC', category: 'LAB', hsnSac: '999316', quantity: 1, unitRate: 300 }],
      discountPercent: 0,
      invoiceDateIso: '2020-01-01T00:00:00.000Z', // Client attempt to backdate — must be ignored
    });
    expect(inv.issuedAt).toBe('2026-08-15T09:30:00.000Z');
  });

  it('expires Break-glass grants after 30 minutes and supports Admin governance review', async () => {
    api._setNowForTests(`${TEST_DAY}T10:00:00.000Z`);
    await api.login('admin');
    const allPatients = await api.searchPatients('');
    const unassigned = allPatients[40];

    await api.login('nurse');
    await expect(api.getPatientById(unassigned.id)).rejects.toThrow(/Break-glass/i);

    await api.requestBreakGlassAccess(
      unassigned.uhid,
      'Emergency hypoxia in triage; patient relative mobile 9876543210 notified'
    );
    const unlocked = await api.getPatientById(unassigned.id);
    expect(unlocked.uhid).toBe(unassigned.uhid);

    // 25 minutes later: still active
    api._setNowForTests(`${TEST_DAY}T10:25:00.000Z`);
    expect((await api.listActiveBreakGlassGrants()).length).toBe(1);
    await expect(api.getPatientById(unassigned.id)).resolves.toMatchObject({ uhid: unassigned.uhid });

    // 31 minutes later: expired & denied
    api._setNowForTests(`${TEST_DAY}T10:31:00.000Z`);
    expect((await api.listActiveBreakGlassGrants()).length).toBe(0);
    await expect(api.getPatientById(unassigned.id)).rejects.toThrow(/Break-glass/i);

    // Admin reviews the grant
    await api.login('admin');
    const reviews = await api.listBreakGlassReviews();
    const targetGrant = reviews.find((g) => g.patientUhid === unassigned.uhid)!;
    expect(targetGrant.reviewedAt).toBeUndefined();
    // Reason must mask the 10-digit mobile number!
    expect(targetGrant.reason).not.toContain('9876543210');
    expect(targetGrant.reason).toContain('XXXXXX3210');

    const reviewed = await api.reviewBreakGlassGrant(
      targetGrant.id,
      'Verified emergency triage log with duty medical officer'
    );
    expect(reviewed.reviewedAt).toBeTruthy();

    const auditLogs = await api.listAuditLogs({ uhid: unassigned.uhid });
    expect(auditLogs.some((l) => l.recordType === 'BREAK_GLASS_REVIEW')).toBe(true);
  });

  it('hardens Supervisor OTP with random code, salted SHA-256, 3-attempt lock, 5-min expiry, and Admin-only demo phone', async () => {
    api._setNowForTests(`${TEST_DAY}T11:00:00.000Z`);
    await api.login('billing');
    const pat = (await api.searchPatients(''))[0];

    const challenge = await api.requestSupervisorOtp('Senior citizen 15% discount');
    // API response must NOT contain the OTP code
    expect(JSON.stringify(challenge)).not.toMatch(/\b\d{6}\b/);
    // Non-admin cannot read demo supervisor phone
    expect(() => listDemoSupervisorSms(false)).toThrow(/403 Forbidden/);

    const realCode = _getLatestCodeForTests(challenge.challengeId)!;
    expect(realCode).toMatch(/^\d{6}$/);

    // 3 failed attempts lock the challenge
    for (let i = 1; i <= 3; i++) {
      await expect(
        api.createInvoicesForVisit({
          patientId: pat.id,
          lines: [{ description: 'CBC', category: 'LAB', hsnSac: '999316', quantity: 1, unitRate: 500 }],
          discountPercent: 15,
          supervisorChallengeId: challenge.challengeId,
          supervisorOtp: realCode === '000000' ? '111111' : '000000',
        })
      ).rejects.toThrow(i < 3 ? /attempts? remaining/i : /locked/i);
    }

    // Even valid code fails after lockout
    await expect(
      api.createInvoicesForVisit({
        patientId: pat.id,
        lines: [{ description: 'CBC', category: 'LAB', hsnSac: '999316', quantity: 1, unitRate: 500 }],
        discountPercent: 15,
        supervisorChallengeId: challenge.challengeId,
        supervisorOtp: realCode,
      })
    ).rejects.toThrow(/locked/i);

    // Fresh challenge expires after 5 minutes
    const ch2 = await api.requestSupervisorOtp('Second discount attempt');
    const code2 = _getLatestCodeForTests(ch2.challengeId)!;
    api._setNowForTests(`${TEST_DAY}T11:06:00.000Z`);
    await expect(
      api.createInvoicesForVisit({
        patientId: pat.id,
        lines: [{ description: 'CBC', category: 'LAB', hsnSac: '999316', quantity: 1, unitRate: 500 }],
        discountPercent: 15,
        supervisorChallengeId: ch2.challengeId,
        supervisorOtp: code2,
      })
    ).rejects.toThrow(/expired/i);

    // Valid fresh challenge succeeds within 5 minutes and code never appears in audit logs
    const ch3 = await api.requestSupervisorOtp('Valid discount');
    const code3 = _getLatestCodeForTests(ch3.challengeId)!;
    const created = await api.createInvoicesForVisit({
      patientId: pat.id,
      lines: [{ description: 'CBC', category: 'LAB', hsnSac: '999316', quantity: 1, unitRate: 500 }],
      discountPercent: 15,
      supervisorChallengeId: ch3.challengeId,
      supervisorOtp: code3,
    });
    expect(created).toHaveLength(1);

    await api.login('admin');
    const logs = await api.listAuditLogs();
    expect(JSON.stringify(logs)).not.toContain(code3);
  });

  it('encrypts offline outbox payloads with a non-extractable AES-GCM session key and invalidates ciphertext after rotation', async () => {
    const secretPayload = { fullName: 'Synthetic Offline Patient', mobile: '9000001234' };
    const { iv, ciphertext } = await encryptOutboxPayload(secretPayload);
    const cipherTextStr = new TextDecoder().decode(new Uint8Array(ciphertext));
    expect(cipherTextStr).not.toContain('Synthetic Offline Patient');

    const decoded = await decryptOutboxPayload(iv, ciphertext);
    expect(decoded).toEqual(secretPayload);

    // After sign-out key rotation, previous ciphertext is permanently unreadable
    rotateOutboxSessionKey();
    await expect(decryptOutboxPayload(iv, ciphertext)).rejects.toThrow();
  });

  it('keeps raw search queries out of audit logs, captures session/device/IP, and audits CSV export', async () => {
    await api.login('frontdesk');
    await api.searchPatients('Aarav Kulkarni 9876543210');

    await api.login('admin');
    const logs = await api.listAuditLogs();
    const searchEntry = logs.find((l) => l.recordType === 'PATIENT_SEARCH')!;
    expect(searchEntry).toBeDefined();
    expect(searchEntry.reason).not.toContain('Aarav Kulkarni');
    expect(searchEntry.reason).not.toContain('9876543210');
    expect(searchEntry.reason).toMatch(/hash=/);
    expect(searchEntry.sessionId).toBeTruthy();
    expect(searchEntry.deviceInfo).toBeTruthy();
    expect(searchEntry.ipAddress).toBe('demo-local');

    const csv = await api.exportAuditLogsCsv({ action: 'READ' });
    expect(csv).toContain('Session ID');
    const exportLogs = await api.listAuditLogs({ action: 'EXPORT' });
    expect(exportLogs.length).toBeGreaterThanOrEqual(1);
  });

  it('flags phonetic/typo duplicates with same DOB while NOT flagging family members sharing one mobile number', () => {
    const existing: Patient[] = [
      {
        id: 'p-ramesh',
        uhid: generateUhid(2026, 101),
        fullName: 'Ramesh Patil',
        dob: '1978-04-15',
        gender: 'MALE',
        mobile: '9000001050',
        address: 'Pune',
        allergies: [],
        activeProblems: [],
        isUnknownEmergency: false,
        createdAt: '2026-01-01T00:00:00Z',
        consent: {
          id: 'c-1',
          patientId: 'p-ramesh',
          purpose: 'Care',
          wordingVersion: 'v2.1',
          acceptedAt: '2026-01-01T00:00:00Z',
          capturedByUserId: 'u-fd',
        },
      },
    ];

    // Ramesh Patel + same DOB -> MUST flag possible duplicate
    const typoDupes = detectDuplicates(
      { fullName: 'Ramesh Patel', dob: '1978-04-15', mobile: '9000009999' },
      existing
    );
    expect(typoDupes).toHaveLength(1);

    // Wife Sunita Patil sharing the exact same family mobile number -> MUST NOT flag duplicate
    const familyMember = detectDuplicates(
      { fullName: 'Sunita Patil', dob: '1982-11-20', mobile: '9000001050' },
      existing
    );
    expect(familyMember).toHaveLength(0);
  });

  it('enforces RBAC, UHID check digit, mobile masking, plain-language Rx, and offline idempotency', async () => {
    const uhid = generateUhid(2026, 42);
    expect(isValidUhid(uhid)).toBe(true);
    expect(isValidUhid(`${uhid.slice(0, -1)}9`)).toBe(uhid.endsWith('9'));
    expect(maskMobile('9876543210')).toBe('XXXXXX3210');

    const en = formatPlainInstructions(
      {
        drugId: 'd',
        genericName: 'Paracetamol',
        brandName: 'Dolo',
        strength: '650 mg',
        route: 'Oral',
        dose: '1 tablet',
        frequency: 'TWICE_DAILY',
        mealRelation: 'AFTER_FOOD',
        durationDays: 5,
      },
      'en'
    );
    expect(en).not.toMatch(/\b(BD|TDS|OD|QID)\b/);
    expect(en).toMatch(/Twice a day/i);

    await api.login('frontdesk');
    const fdPatients = await api.searchPatients('');
    expect(fdPatients[0].activeProblems).toEqual([]);
    await expect(api.getOpdSummary(fdPatients[0].id)).rejects.toThrow(/403 Forbidden/);
    await expect(api.listAuditLogs()).rejects.toThrow(/403 Forbidden/);

    const opId = 'op-idempotent-test-1';
    const payload = {
      fullName: 'Ramesh Deshpande',
      dob: '1984-05-12',
      gender: 'MALE' as const,
      mobile: '9000001223',
      address: 'Kothrud, Pune',
      allergies: [],
      consentAccepted: true,
      consentWordingVersion: 'SCH-CONSENT-v2.1',
    };
    const first = await api.registerPatient(payload, opId);
    const replay = await api.registerPatient(payload, opId);
    expect(replay.id).toBe(first.id);
    expect(replay.uhid).toBe(first.uhid);
  });

  it('seeds realistic synthetic hospital volumes (220 patients, 12 doctors, 90 tariffs, 160 drugs) and all 11 scenario fixtures', async () => {
    const seed = createSeedDatabase();
    expect(seed.patients.length).toBe(220);
    expect(seed.patients.every((p) => p.isSynthetic === true)).toBe(true);

    await api.login('admin');
    const today = new Date().toISOString().slice(0, 10);
    const [doctors, users, tariffs, drugs, appointments, invoices] = await Promise.all([
      api.listDoctors(),
      api.listUsers(),
      api.listTariffs(),
      api.listDrugs(''),
      api.listAppointments(today),
      api.listInvoices(),
    ]);

    expect(doctors.length).toBe(12);
    expect(users.length).toBeGreaterThanOrEqual(20); // 12 doctors + 8 nurses & staff
    expect(tariffs.length).toBe(90);
    expect(drugs.length).toBe(160);
    expect(appointments.filter((a) => a.status === 'WAITING').length).toBeGreaterThanOrEqual(10);

    // Key scenario fixtures exist
    expect(seed.patients.some((p) => p.id === DEMO_FIXTURE_IDS.rameshPatil)).toBe(true);
    expect(seed.patients.some((p) => p.id === DEMO_FIXTURE_IDS.unknownEmergency)).toBe(true);
    expect(seed.patients.some((p) => p.id === DEMO_FIXTURE_IDS.childAllergy)).toBe(true);
    expect(seed.patients.some((p) => p.id === DEMO_FIXTURE_IDS.elderlyWarfarin)).toBe(true);
    expect(seed.patients.some((p) => p.id === DEMO_FIXTURE_IDS.paedGrowthPatient)).toBe(true);
    expect(seed.patients.some((p) => p.id === DEMO_FIXTURE_IDS.unassignedPatient)).toBe(true);
    expect(invoices.some((i) => i.id === DEMO_FIXTURE_IDS.creditableInvoice)).toBe(true);
    expect(drugs.some((d) => d.schedule === 'X')).toBe(true);
  });
});
