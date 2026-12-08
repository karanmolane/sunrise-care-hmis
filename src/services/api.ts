import type {
  Appointment,
  AuditLogEntry,
  BillLineInput,
  BreakGlassGrant,
  ClinicalNote,
  ClinicalNoteVersion,
  DashboardMetrics,
  Drug,
  DuplicateMatch,
  Invoice,
  InvoiceCreditSummary,
  Patient,
  PaymentRecord,
  Prescription,
  PrescriptionItem,
  Role,
  ScheduleH1Entry,
  TariffItem,
  TaxRule,
  UserAccount,
  VitalsRecord,
} from '../types/hmis';
import {
  buildAdjustmentNoteDraft,
  buildSplitInvoiceDrafts,
  finalizeImmutableInvoice,
} from '../domain/gstEngine';
import {
  allocateFefo,
  classifyExpiry,
  estimatePrescribedQuantity,
  validateDrugSchedule,
  verifyLinkedPrescriptionLine,
} from '../domain/fefoEngine';
import {
  classifySearchType,
  detectDuplicates,
  generateUhid,
  getSafeDeviceInfo,
  isValidAbha,
  maskMobilesInText,
  newUuid,
  sha256Hex,
} from '../utils/security';
import { clearDemoSupervisorSms, pushDemoSupervisorSms } from './demoPhoneChannel';
import { createSeedDatabase, type SeedDatabase } from './seedData';

const DEMO_INTERACTIONS: [string, string, string][] = [
  ['warfarin', 'aspirin', 'Major bleeding risk: Warfarin + Aspirin'],
  ['warfarin', 'ibuprofen', 'Increased bleeding risk: Warfarin + NSAID'],
  ['metformin', 'ibuprofen', 'Monitor renal function: Metformin + NSAID'],
  ['alprazolam', 'ketamine', 'Severe CNS depression risk'],
];

const BREAK_GLASS_DURATION_MS = 30 * 60 * 1000;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 3;

interface OtpChallengeRecord {
  challengeId: string;
  salt: string;
  hashHex: string;
  expiresAtMs: number;
  attemptsRemaining: number;
  locked: boolean;
}

function generateRandomSixDigitOtp(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(buf[0] % 1000000).padStart(6, '0');
}

function generateRandomSaltHex(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function csvEscape(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

class HmisService {
  private db: SeedDatabase = createSeedDatabase();
  private currentUserId: string | null = null;
  private currentSessionId: string = newUuid();
  private activeOtpChallenges = new Map<string, OtpChallengeRecord>();
  private processedOps = new Map<string, unknown>();

  // Test-only hooks (never exposed to production UI callers)
  private nowOverride: Date | null = null;
  private failNextTxCommit = false;

  /** Single server-owned clock used across invoices, expiry, tokens, grants, OTPs, and audits */
  private now(): Date {
    return this.nowOverride ? new Date(this.nowOverride.getTime()) : new Date();
  }

  public _setNowForTests(isoOrNull: string | null): void {
    this.nowOverride = isoOrNull ? new Date(isoOrNull) : null;
  }

  public _failNextTransactionCommitForTests(): void {
    this.failNextTxCommit = true;
  }

  public _resetForTests(): void {
    this.nowOverride = null;
    this.failNextTxCommit = false;
    this.db = createSeedDatabase();
    this.currentUserId = null;
    this.currentSessionId = newUuid();
    this.activeOtpChallenges.clear();
    this.processedOps.clear();
    clearDemoSupervisorSms();
  }

  /**
   * Snapshot-and-rollback transaction helper ensuring all-or-nothing writes
   * for dispensing and multi-series invoice creation.
   */
  private runTransaction<T>(fn: () => T): T {
    const snapshot = structuredClone(this.db);
    // Re-freeze immutable invoice records on snapshot restore
    const restoreSnapshot = () => {
      snapshot.invoices = snapshot.invoices.map((inv) =>
        Object.freeze({
          ...inv,
          lines: Object.freeze(inv.lines.map((l) => Object.freeze({ ...l }))),
        })
      );
      this.db = snapshot;
    };

    try {
      const result = fn();
      if (this.failNextTxCommit) {
        this.failNextTxCommit = false;
        throw new Error('Simulated transaction commit failure');
      }
      return result;
    } catch (err) {
      restoreSnapshot();
      throw err;
    }
  }

  private requireAuth(): UserAccount {
    if (!this.currentUserId) throw new Error('401 Unauthorized: Please sign in.');
    const user = this.db.users.find((u) => u.id === this.currentUserId && u.active);
    if (!user) throw new Error('401 Unauthorized: Session user inactive.');
    return user;
  }

  private requireRoles(allowed: Role[]): UserAccount {
    const user = this.requireAuth();
    if (!allowed.includes(user.role)) {
      throw new Error(`403 Forbidden: Role ${user.role} cannot perform this action.`);
    }
    return user;
  }

  private hasActiveBreakGlass(userId: string, patientId: string): boolean {
    const nowMs = this.now().getTime();
    return this.db.breakGlassGrants.some(
      (g) =>
        g.userId === userId &&
        g.patientId === patientId &&
        nowMs < new Date(g.expiresAt).getTime()
    );
  }

  private assertPatientScope(user: UserAccount, patientId: string): void {
    if (user.role === 'DOCTOR' || user.role === 'NURSE') {
      const assigned = user.assignedPatientIds.includes(patientId);
      const breakGlass = this.hasActiveBreakGlass(user.id, patientId);
      if (!assigned && !breakGlass) {
        throw new Error(
          '403 Forbidden: Patient is outside your assignment or break-glass access has expired. Use Break-glass emergency access with a documented reason.'
        );
      }
    }
  }

  private logAudit(params: {
    user: UserAccount;
    action: AuditLogEntry['action'];
    patient?: Patient;
    recordType: string;
    recordId: string;
    reason?: string;
  }): void {
    this.db.auditLogs.unshift({
      id: newUuid(),
      timestamp: this.now().toISOString(),
      userId: params.user.id,
      userName: params.user.fullName,
      role: params.user.role,
      action: params.action,
      patientUhid: params.patient?.uhid,
      recordType: params.recordType,
      recordId: params.recordId,
      reason: maskMobilesInText(params.reason),
      sessionId: this.currentSessionId,
      deviceInfo: getSafeDeviceInfo(),
      // Real Express backend replaces this with req.ip / validated X-Forwarded-For
      ipAddress: 'demo-local',
      isSynthetic: true,
    });
  }

  private nextInvoiceNumber(series: string): string {
    const year = this.now().getUTCFullYear();
    this.db.invoiceCounters[series] = (this.db.invoiceCounters[series] ?? 0) + 1;
    return `${series}-${year}-${String(this.db.invoiceCounters[series]).padStart(5, '0')}`;
  }

  // ---------------- AUTH, BREAK-GLASS & DEMO RESET ----------------

  async listDemoAccounts(): Promise<
    Pick<UserAccount, 'username' | 'fullName' | 'role' | 'specialty'>[]
  > {
    return this.db.users
      .filter((u) =>
        ['admin', 'frontdesk', 'doctor', 'nurse', 'pharmacist', 'billing'].includes(u.username)
      )
      .map(({ username, fullName, role, specialty }) => ({ username, fullName, role, specialty }));
  }

  async login(username: string): Promise<UserAccount> {
    const user = this.db.users.find(
      (u) => u.username === username.trim().toLowerCase() && u.active
    );
    if (!user) throw new Error('Invalid demo username.');
    this.currentUserId = user.id;
    this.currentSessionId = newUuid();
    this.logAudit({
      user,
      action: 'AUTH',
      recordType: 'SESSION',
      recordId: this.currentSessionId,
      reason: 'User signed in',
    });
    return structuredClone(user);
  }

  async logout(): Promise<void> {
    if (this.currentUserId) {
      const user = this.db.users.find((u) => u.id === this.currentUserId);
      if (user) {
        this.logAudit({
          user,
          action: 'AUTH',
          recordType: 'SESSION',
          recordId: this.currentSessionId,
          reason: 'User signed out',
        });
      }
    }
    this.currentUserId = null;
    this.currentSessionId = newUuid();
  }

  async getCurrentUser(): Promise<UserAccount | null> {
    if (!this.currentUserId) return null;
    const u = this.db.users.find((x) => x.id === this.currentUserId);
    return u ? structuredClone(u) : null;
  }

  async requestBreakGlassAccess(patientIdOrUhid: string, reason: string): Promise<Patient> {
    const user = this.requireAuth();
    if (!reason || reason.trim().length < 10) {
      throw new Error(
        'Break-glass requires a clear clinical or emergency reason (minimum 10 characters).'
      );
    }
    const patient = this.db.patients.find(
      (p) =>
        !p.mergedIntoPatientId &&
        (p.id === patientIdOrUhid || p.uhid.toLowerCase() === patientIdOrUhid.trim().toLowerCase())
    );
    if (!patient) throw new Error('Patient not found for the supplied UHID or record ID.');

    const grantedAt = this.now();
    const expiresAt = new Date(grantedAt.getTime() + BREAK_GLASS_DURATION_MS);
    const grant: BreakGlassGrant = {
      id: newUuid(),
      userId: user.id,
      userName: user.fullName,
      role: user.role,
      patientId: patient.id,
      patientUhid: patient.uhid,
      reason: maskMobilesInText(reason.trim()) ?? reason.trim(),
      grantedAt: grantedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
      isSynthetic: true,
    };
    this.db.breakGlassGrants.unshift(grant);

    this.logAudit({
      user,
      action: 'BREAK_GLASS',
      patient,
      recordType: 'BREAK_GLASS_GRANT',
      recordId: grant.id,
      reason: `30-minute emergency access granted: ${reason.trim()}`,
    });
    return structuredClone(patient);
  }

  async listActiveBreakGlassGrants(): Promise<BreakGlassGrant[]> {
    const user = this.requireAuth();
    const nowMs = this.now().getTime();
    return structuredClone(
      this.db.breakGlassGrants.filter(
        (g) => g.userId === user.id && nowMs < new Date(g.expiresAt).getTime()
      )
    );
  }

  async listBreakGlassReviews(): Promise<BreakGlassGrant[]> {
    this.requireRoles(['ADMIN']);
    return structuredClone(this.db.breakGlassGrants);
  }

  async reviewBreakGlassGrant(grantId: string, reviewerNote: string): Promise<BreakGlassGrant> {
    const admin = this.requireRoles(['ADMIN']);
    if (!reviewerNote || reviewerNote.trim().length < 5) {
      throw new Error('Provide a reviewer note (minimum 5 characters) before marking reviewed.');
    }
    const grant = this.db.breakGlassGrants.find((g) => g.id === grantId);
    if (!grant) throw new Error('Emergency access grant not found.');

    grant.reviewedAt = this.now().toISOString();
    grant.reviewedByUserId = admin.id;
    grant.reviewedByName = admin.fullName;
    grant.reviewerNote = maskMobilesInText(reviewerNote.trim());

    const pat = this.db.patients.find((p) => p.id === grant.patientId);
    this.logAudit({
      user: admin,
      action: 'WRITE',
      patient: pat,
      recordType: 'BREAK_GLASS_REVIEW',
      recordId: grant.id,
      reason: `Reviewed emergency access: ${reviewerNote.trim()}`,
    });
    return structuredClone(grant);
  }

  async getLastResetAt(): Promise<string> {
    return this.db.lastResetAt;
  }

  async resetDemoData(): Promise<{ resetAt: string }> {
    const admin = this.requireRoles(['ADMIN']);
    const adminUsername = admin.username;
    this.db = createSeedDatabase();
    this.activeOtpChallenges.clear();
    this.processedOps.clear();
    clearDemoSupervisorSms();

    // Re-bind active admin session to the freshly seeded admin user
    const freshAdmin = this.db.users.find((u) => u.username === adminUsername) ?? this.db.users[0];
    this.currentUserId = freshAdmin.id;
    this.db.lastResetAt = this.now().toISOString();
    this.logAudit({
      user: freshAdmin,
      action: 'WRITE',
      recordType: 'DEMO_RESET',
      recordId: 'SEED_RESET',
      reason: 'Admin reset synthetic demo data',
    });
    return { resetAt: this.db.lastResetAt };
  }

  // ---------------- MODULE 1: PATIENTS & UHID ----------------

  async searchPatients(query = ''): Promise<Patient[]> {
    const user = this.requireAuth();
    const q = query.trim().toLowerCase();
    let list = this.db.patients.filter((p) => !p.mergedIntoPatientId);

    if (user.role === 'DOCTOR' || user.role === 'NURSE') {
      list = list.filter(
        (p) => user.assignedPatientIds.includes(p.id) || this.hasActiveBreakGlass(user.id, p.id)
      );
    }

    if (q) {
      list = list.filter(
        (p) =>
          p.fullName.toLowerCase().includes(q) ||
          p.uhid.toLowerCase().includes(q) ||
          p.mobile.includes(q)
      );
    }

    const result = list.slice(0, 60).map((p) => {
      const clone = structuredClone(p);
      if (user.role === 'FRONT_DESK' || user.role === 'BILLING') {
        clone.activeProblems = [];
      }
      return clone;
    });

    // Privacy rule: NEVER write the raw search query into the audit log
    let reason = `Listed visible patients (count=${result.length})`;
    if (q) {
      const searchType = classifySearchType(q);
      const queryHash = (await sha256Hex(q)).slice(0, 16);
      reason = `Search type=${searchType} count=${result.length} hash=${queryHash}`;
    }

    this.logAudit({
      user,
      action: 'READ',
      recordType: 'PATIENT_SEARCH',
      recordId: `count:${result.length}`,
      reason,
    });
    return result;
  }

  async getPatientById(patientId: string): Promise<Patient> {
    const user = this.requireAuth();
    this.assertPatientScope(user, patientId);
    const patient = this.db.patients.find((p) => p.id === patientId);
    if (!patient) throw new Error('Patient not found.');
    this.logAudit({ user, action: 'READ', patient, recordType: 'PATIENT', recordId: patient.id });

    const clone = structuredClone(patient);
    if (user.role === 'FRONT_DESK' || user.role === 'BILLING') {
      clone.activeProblems = [];
    }
    return clone;
  }

  async findPossibleDuplicates(candidate: {
    fullName: string;
    dob: string;
    mobile: string;
  }): Promise<DuplicateMatch[]> {
    this.requireRoles(['ADMIN', 'FRONT_DESK']);
    return detectDuplicates(candidate, this.db.patients);
  }

  async registerPatient(
    input: {
      fullName: string;
      dob: string;
      gender: 'MALE' | 'FEMALE' | 'OTHER';
      mobile: string;
      address: string;
      abhaNumber?: string;
      allergies: string[];
      consentAccepted: boolean;
      consentWordingVersion: string;
    },
    operationId?: string
  ): Promise<Patient> {
    const user = this.requireRoles(['ADMIN', 'FRONT_DESK']);
    if (operationId && this.processedOps.has(operationId)) {
      return structuredClone(this.processedOps.get(operationId) as Patient);
    }
    if (!input.consentAccepted) {
      throw new Error('Patient consent must be recorded before registration.');
    }
    if (!isValidAbha(input.abhaNumber)) {
      throw new Error('ABHA number must be 14 digits.');
    }

    const nowDate = this.now();
    const id = newUuid();
    const patient: Patient = {
      id,
      uhid: generateUhid(nowDate.getUTCFullYear(), this.db.uhidSequence++),
      fullName: input.fullName.trim(),
      dob: input.dob,
      gender: input.gender,
      mobile: input.mobile.replace(/\D/g, ''),
      address: input.address.trim(),
      abhaNumber: input.abhaNumber?.trim() || undefined,
      allergies: input.allergies.filter(Boolean),
      activeProblems: [],
      consent: {
        id: newUuid(),
        patientId: id,
        purpose: 'Clinical care, diagnostics, pharmacy dispensing, and billing',
        wordingVersion: input.consentWordingVersion,
        acceptedAt: nowDate.toISOString(),
        capturedByUserId: user.id,
      },
      createdAt: nowDate.toISOString(),
      isSynthetic: true,
    };

    this.db.patients.unshift(patient);
    if (operationId) this.processedOps.set(operationId, patient);
    this.logAudit({
      user,
      action: 'WRITE',
      patient,
      recordType: 'PATIENT_REGISTRATION',
      recordId: patient.id,
      reason: `Consent ${input.consentWordingVersion} captured`,
    });
    return structuredClone(patient);
  }

  async registerUnknownEmergency(gender: 'MALE' | 'FEMALE'): Promise<Patient> {
    const user = this.requireRoles(['ADMIN', 'FRONT_DESK']);
    const num = this.db.unknownCounter++;
    const nowDate = this.now();
    const id = newUuid();
    const label = gender === 'MALE' ? `Unknown Male #${num}` : `Unknown Female #${num}`;
    const patient: Patient = {
      id,
      uhid: generateUhid(nowDate.getUTCFullYear(), this.db.uhidSequence++),
      fullName: label,
      dob: '1990-01-01',
      gender,
      mobile: '9000000000',
      address: 'Emergency Arrival — Address Pending Verification',
      allergies: ['Unknown — Verify'],
      activeProblems: [],
      isUnknownEmergency: true,
      consent: {
        id: newUuid(),
        patientId: id,
        purpose: 'Emergency life-saving stabilization (deferred consent)',
        wordingVersion: 'SCH-EMERGENCY-v1.0',
        acceptedAt: nowDate.toISOString(),
        capturedByUserId: user.id,
      },
      createdAt: nowDate.toISOString(),
      isSynthetic: true,
    };
    this.db.patients.unshift(patient);
    this.logAudit({
      user,
      action: 'WRITE',
      patient,
      recordType: 'EMERGENCY_UNKNOWN',
      recordId: patient.id,
      reason: 'Quick emergency registration',
    });
    return structuredClone(patient);
  }

  async mergePatients(
    sourcePatientId: string,
    targetPatientId: string,
    reason: string
  ): Promise<Patient> {
    const user = this.requireRoles(['ADMIN']);
    if (sourcePatientId === targetPatientId) {
      throw new Error('Cannot merge a patient into themselves.');
    }
    if (!reason.trim()) throw new Error('Audit reason is mandatory for patient merge.');

    const source = this.db.patients.find((p) => p.id === sourcePatientId);
    const target = this.db.patients.find((p) => p.id === targetPatientId);
    if (!source || !target) throw new Error('Source or target patient not found.');

    source.mergedIntoPatientId = target.id;
    this.db.appointments.forEach((a) => {
      if (a.patientId === source.id) a.patientId = target.id;
    });
    this.db.vitals.forEach((v) => {
      if (v.patientId === source.id) v.patientId = target.id;
    });
    this.db.clinicalNotes.forEach((n) => {
      if (n.patientId === source.id) n.patientId = target.id;
    });
    this.db.prescriptions.forEach((rx) => {
      if (rx.patientId === source.id) rx.patientId = target.id;
    });
    target.allergies = Array.from(
      new Set([...target.allergies, ...source.allergies.filter((a) => !a.startsWith('Unknown'))])
    );

    this.logAudit({
      user,
      action: 'MERGE',
      patient: target,
      recordType: 'PATIENT_MERGE',
      recordId: `${source.uhid}->${target.uhid}`,
      reason: reason.trim(),
    });
    return structuredClone(target);
  }

  // ---------------- MODULE 2: APPOINTMENTS & QUEUE ----------------

  async listDoctors(): Promise<UserAccount[]> {
    return this.db.users
      .filter((u) => u.role === 'DOCTOR' && u.active)
      .map((d) => structuredClone(d));
  }

  async listAppointments(
    date: string
  ): Promise<(Appointment & { patientName: string; patientUhid: string; doctorName: string })[]> {
    const user = this.requireRoles(['ADMIN', 'FRONT_DESK', 'DOCTOR', 'NURSE', 'BILLING']);
    let appts = this.db.appointments.filter((a) => a.date === date);
    if (user.role === 'DOCTOR') {
      appts = appts.filter(
        (a) => a.doctorId === user.id || this.hasActiveBreakGlass(user.id, a.patientId)
      );
    } else if (user.role === 'NURSE') {
      appts = appts.filter(
        (a) =>
          user.assignedPatientIds.includes(a.patientId) ||
          this.hasActiveBreakGlass(user.id, a.patientId)
      );
    }
    return appts
      .map((a) => {
        const p = this.db.patients.find((x) => x.id === a.patientId);
        const d = this.db.users.find((x) => x.id === a.doctorId);
        return {
          ...a,
          patientName: p?.fullName ?? 'Unknown',
          patientUhid: p?.uhid ?? '',
          doctorName: d?.fullName ?? '',
        };
      })
      .sort((a, b) => a.tokenNumber - b.tokenNumber);
  }

  async bookAppointment(input: {
    patientId: string;
    doctorId: string;
    date: string;
    slotTime: string;
  }): Promise<Appointment> {
    const user = this.requireRoles(['ADMIN', 'FRONT_DESK']);
    const conflict = this.db.appointments.find(
      (a) =>
        a.doctorId === input.doctorId &&
        a.date === input.date &&
        a.slotTime === input.slotTime &&
        a.status !== 'CANCELLED'
    );
    if (conflict) throw new Error(`Slot ${input.slotTime} is already booked for this doctor.`);

    const tokenNumber =
      this.db.appointments.filter((a) => a.doctorId === input.doctorId && a.date === input.date)
        .length + 1;

    const nowIso = this.now().toISOString();
    const appt: Appointment = {
      id: newUuid(),
      patientId: input.patientId,
      doctorId: input.doctorId,
      date: input.date,
      slotTime: input.slotTime,
      isWalkIn: false,
      tokenNumber,
      status: 'WAITING',
      arrivalTime: nowIso,
      scheduledTime: `${input.date}T${input.slotTime}:00.000Z`,
      isSynthetic: true,
    };
    this.db.appointments.push(appt);

    const doc = this.db.users.find((u) => u.id === input.doctorId);
    if (doc && !doc.assignedPatientIds.includes(input.patientId)) {
      doc.assignedPatientIds.push(input.patientId);
    }
    const nurses = this.db.users.filter((u) => u.role === 'NURSE');
    nurses.forEach((n) => {
      if (!n.assignedPatientIds.includes(input.patientId)) {
        n.assignedPatientIds.push(input.patientId);
      }
    });

    const pat = this.db.patients.find((p) => p.id === input.patientId);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'APPOINTMENT',
      recordId: appt.id,
    });
    return { ...appt };
  }

  async generateWalkInToken(patientId: string, doctorId: string): Promise<Appointment> {
    const user = this.requireRoles(['ADMIN', 'FRONT_DESK']);
    const nowDate = this.now();
    const date = nowDate.toISOString().slice(0, 10);
    const tokenNumber =
      this.db.appointments.filter((a) => a.doctorId === doctorId && a.date === date).length + 1;
    const nowIso = nowDate.toISOString();
    const appt: Appointment = {
      id: newUuid(),
      patientId,
      doctorId,
      date,
      isWalkIn: true,
      tokenNumber,
      status: 'WAITING',
      arrivalTime: nowIso,
      scheduledTime: nowIso,
      isSynthetic: true,
    };
    this.db.appointments.push(appt);

    const doc = this.db.users.find((u) => u.id === doctorId);
    if (doc && !doc.assignedPatientIds.includes(patientId)) {
      doc.assignedPatientIds.push(patientId);
    }
    const nurses = this.db.users.filter((u) => u.role === 'NURSE');
    nurses.forEach((n) => {
      if (!n.assignedPatientIds.includes(patientId)) {
        n.assignedPatientIds.push(patientId);
      }
    });

    const pat = this.db.patients.find((p) => p.id === patientId);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'WALKIN_TOKEN',
      recordId: appt.id,
    });
    return { ...appt };
  }

  async startConsultation(appointmentId: string): Promise<Appointment> {
    const user = this.requireRoles(['DOCTOR']);
    const appt = this.db.appointments.find((a) => a.id === appointmentId);
    if (!appt) throw new Error('Appointment not found.');
    if (appt.doctorId !== user.id && !this.hasActiveBreakGlass(user.id, appt.patientId)) {
      throw new Error('Only the assigned consultant may start this consultation.');
    }
    appt.status = 'IN_CONSULTATION';
    if (!appt.consultantStartTime) {
      appt.consultantStartTime = this.now().toISOString();
    }
    const pat = this.db.patients.find((p) => p.id === appt.patientId);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'CONSULTATION_START',
      recordId: appt.id,
    });
    return { ...appt };
  }

  async callNextWaitingPatient(doctorId: string): Promise<Appointment | null> {
    const user = this.requireRoles(['DOCTOR', 'FRONT_DESK', 'ADMIN']);
    const today = this.now().toISOString().slice(0, 10);
    const next = this.db.appointments
      .filter((a) => a.doctorId === doctorId && a.date === today && a.status === 'WAITING')
      .sort((a, b) => a.tokenNumber - b.tokenNumber)[0];
    if (!next) return null;

    if (user.role === 'DOCTOR') {
      return this.startConsultation(next.id);
    }
    // Front Desk / Admin calling next flags IN_CONSULTATION on lobby without stopping consultantStartTime
    // Wait clock still stops ONLY when the assigned consultant starts the consultation.
    next.status = 'IN_CONSULTATION';
    const pat = this.db.patients.find((p) => p.id === next.patientId);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'QUEUE_CALL_NEXT',
      recordId: next.id,
      reason: `Called token #${next.tokenNumber} to consultant room`,
    });
    return { ...next };
  }

  async markAppointmentNoShow(appointmentId: string): Promise<Appointment> {
    const user = this.requireRoles(['FRONT_DESK', 'ADMIN', 'DOCTOR']);
    const appt = this.db.appointments.find((a) => a.id === appointmentId);
    if (!appt) throw new Error('Appointment not found.');
    appt.status = 'NO_SHOW';
    const pat = this.db.patients.find((p) => p.id === appt.patientId);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'APPOINTMENT_NO_SHOW',
      recordId: appt.id,
    });
    return { ...appt };
  }

  async completeConsultation(appointmentId: string): Promise<Appointment> {
    const user = this.requireRoles(['DOCTOR']);
    const appt = this.db.appointments.find((a) => a.id === appointmentId);
    if (!appt) throw new Error('Appointment not found.');
    appt.status = 'COMPLETED';
    appt.completedTime = this.now().toISOString();
    return { ...appt };
  }

  async getLobbyQueue(): Promise<
    {
      doctorId: string;
      doctorName: string;
      specialty: string;
      nowServingToken: number | null;
      nextTokens: number[];
      avgWaitMins: number;
    }[]
  > {
    const today = this.now().toISOString().slice(0, 10);
    const doctors = this.db.users.filter((u) => u.role === 'DOCTOR' && u.active).slice(0, 6);
    return doctors.map((doc) => {
      const todays = this.db.appointments
        .filter((a) => a.doctorId === doc.id && a.date === today)
        .sort((a, b) => a.tokenNumber - b.tokenNumber);
      const serving = todays.find((a) => a.status === 'IN_CONSULTATION');
      const waiting = todays.filter((a) => a.status === 'WAITING').map((a) => a.tokenNumber);
      const measured = todays.filter((a) => a.consultantStartTime);
      const avgWaitMins = measured.length
        ? Math.round(
            measured.reduce(
              (sum, a) =>
                sum +
                (new Date(a.consultantStartTime!).getTime() - new Date(a.arrivalTime).getTime()) /
                  60000,
              0
            ) / measured.length
          )
        : 0;
      return {
        doctorId: doc.id,
        doctorName: doc.fullName,
        specialty: (doc.specialty ?? 'GENERAL_MEDICINE').replace('_', ' '),
        nowServingToken: serving?.tokenNumber ?? null,
        nextTokens: waiting.slice(0, 3),
        avgWaitMins,
      };
    });
  }

  // ---------------- MODULE 3: NURSE VITALS & OPD WORKBENCH ----------------

  async recordVitals(
    input: Omit<VitalsRecord, 'id' | 'recordedByUserId' | 'recordedAt'>
  ): Promise<VitalsRecord> {
    const user = this.requireRoles(['NURSE', 'DOCTOR']);
    this.assertPatientScope(user, input.patientId);
    const rec: VitalsRecord = {
      ...input,
      id: newUuid(),
      recordedByUserId: user.id,
      recordedAt: this.now().toISOString(),
      isSynthetic: true,
    };
    this.db.vitals.unshift(rec);
    const pat = this.db.patients.find((p) => p.id === input.patientId);
    this.logAudit({ user, action: 'WRITE', patient: pat, recordType: 'VITALS', recordId: rec.id });
    return { ...rec };
  }

  async getOpdSummary(patientId: string): Promise<{
    patient: Patient;
    vitals: VitalsRecord[];
    notes: ClinicalNote[];
    prescriptions: Prescription[];
    visits: Appointment[];
  }> {
    const user = this.requireRoles(['DOCTOR', 'NURSE', 'ADMIN']);
    this.assertPatientScope(user, patientId);

    const patient = this.db.patients.find((p) => p.id === patientId);
    if (!patient) throw new Error('Patient not found.');

    this.logAudit({
      user,
      action: 'READ',
      patient,
      recordType: 'OPD_SUMMARY',
      recordId: patient.id,
    });

    return {
      patient: structuredClone(patient),
      vitals: this.db.vitals.filter((v) => v.patientId === patientId),
      notes:
        user.role === 'NURSE'
          ? []
          : structuredClone(this.db.clinicalNotes.filter((n) => n.patientId === patientId)),
      prescriptions:
        user.role === 'NURSE'
          ? []
          : structuredClone(this.db.prescriptions.filter((rx) => rx.patientId === patientId)),
      visits: this.db.appointments.filter((a) => a.patientId === patientId),
    };
  }

  async saveClinicalNote(input: {
    existingNoteId?: string;
    visitId: string;
    patientId: string;
    chiefComplaint: string;
    examination: string;
    diagnosis: string;
    plan: string;
    specialtyData: Record<string, unknown>;
  }): Promise<ClinicalNote> {
    const user = this.requireRoles(['DOCTOR']);
    this.assertPatientScope(user, input.patientId);
    const pat = this.db.patients.find((p) => p.id === input.patientId);
    if (!pat) throw new Error('Patient not found.');

    const nowIso = this.now().toISOString();

    if (input.existingNoteId) {
      const existing = this.db.clinicalNotes.find((n) => n.id === input.existingNoteId);
      if (!existing) throw new Error('Clinical note not found.');
      const nextVersion: ClinicalNoteVersion = Object.freeze({
        version: existing.versions.length + 1,
        signedAt: nowIso,
        signedByUserId: user.id,
        specialty: user.specialty ?? 'GENERAL_MEDICINE',
        chiefComplaint: input.chiefComplaint,
        examination: input.examination,
        diagnosis: input.diagnosis,
        plan: input.plan,
        specialtyData: structuredClone(input.specialtyData),
      });
      existing.versions = Object.freeze([...existing.versions, nextVersion]);
      this.logAudit({
        user,
        action: 'WRITE',
        patient: pat,
        recordType: 'CLINICAL_NOTE_AMENDMENT',
        recordId: existing.id,
        reason: `Created immutable version v${nextVersion.version}`,
      });
      return structuredClone(existing);
    }

    const note: ClinicalNote = {
      id: newUuid(),
      visitId: input.visitId,
      patientId: input.patientId,
      doctorId: user.id,
      versions: Object.freeze([
        Object.freeze({
          version: 1,
          signedAt: nowIso,
          signedByUserId: user.id,
          specialty: user.specialty ?? 'GENERAL_MEDICINE',
          chiefComplaint: input.chiefComplaint,
          examination: input.examination,
          diagnosis: input.diagnosis,
          plan: input.plan,
          specialtyData: structuredClone(input.specialtyData),
        }),
      ]),
      isSynthetic: true,
    };
    this.db.clinicalNotes.unshift(note);
    if (input.diagnosis && !pat.activeProblems.includes(input.diagnosis)) {
      pat.activeProblems.push(input.diagnosis);
    }
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'CLINICAL_NOTE',
      recordId: note.id,
    });
    return structuredClone(note);
  }

  async checkPrescriptionSafety(patientId: string, items: PrescriptionItem[]): Promise<string[]> {
    const user = this.requireRoles(['DOCTOR', 'PHARMACIST']);
    if (user.role === 'DOCTOR') this.assertPatientScope(user, patientId);
    const pat = this.db.patients.find((p) => p.id === patientId);
    if (!pat) return [];

    const warnings: string[] = [];
    const seenGenerics = new Set<string>();

    // Include patient's active medications from their most recent prescription for interaction checks
    const priorGenerics = new Set<string>();
    const latestRx = this.db.prescriptions.find((r) => r.patientId === patientId);
    if (latestRx) {
      latestRx.items.forEach((it) => priorGenerics.add(it.genericName.toLowerCase()));
    }

    for (const item of items) {
      const drug = this.db.drugs.find((d) => d.id === item.drugId);
      const genLower = item.genericName.toLowerCase();

      if (seenGenerics.has(genLower)) {
        warnings.push(`Duplicate therapy detected: ${item.genericName} appears more than once.`);
      }
      seenGenerics.add(genLower);

      for (const allergy of pat.allergies) {
        const aLower = allergy.toLowerCase();
        if (
          genLower.includes(aLower) ||
          (drug && drug.allergyGroup.toLowerCase().includes(aLower))
        ) {
          warnings.push(
            `ALLERGY ALERT: Patient is allergic to ${allergy} (conflicts with ${item.brandName} / ${item.genericName}).`
          );
        }
      }
    }

    const combinedGenerics = [
      ...items.map((i) => i.genericName.toLowerCase()),
      ...Array.from(priorGenerics),
    ];
    for (const [d1, d2, msg] of DEMO_INTERACTIONS) {
      if (
        combinedGenerics.some((g) => g.includes(d1)) &&
        combinedGenerics.some((g) => g.includes(d2)) &&
        items.some((i) => i.genericName.toLowerCase().includes(d1) || i.genericName.toLowerCase().includes(d2))
      ) {
        warnings.push(`INTERACTION WARNING: ${msg}`);
      }
    }
    return warnings;
  }

  async createPrescription(input: {
    visitId: string;
    patientId: string;
    items: PrescriptionItem[];
    warningsAcknowledged: string[];
  }): Promise<Prescription> {
    const user = this.requireRoles(['DOCTOR']);
    this.assertPatientScope(user, input.patientId);
    if (input.items.length === 0) throw new Error('Add at least one medicine to the prescription.');

    const pat = this.db.patients.find((p) => p.id === input.patientId);
    const normalizedItems: PrescriptionItem[] = input.items.map((it) => ({
      ...it,
      prescribedQuantity:
        it.prescribedQuantity ?? estimatePrescribedQuantity(it.frequency, it.durationDays),
      dispensedQuantity: it.dispensedQuantity ?? 0,
    }));

    const rx: Prescription = {
      id: newUuid(),
      visitId: input.visitId,
      patientId: input.patientId,
      doctorId: user.id,
      doctorName: user.fullName,
      doctorRegNo: user.registrationNumber ?? 'MMC-DEMO-0000',
      createdAt: this.now().toISOString(),
      signed: true,
      items: normalizedItems,
      warningsAcknowledged: input.warningsAcknowledged,
      isSynthetic: true,
    };
    this.db.prescriptions.unshift(rx);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'PRESCRIPTION',
      recordId: rx.id,
    });
    return structuredClone(rx);
  }

  async listPrescriptionsForPatient(patientId: string): Promise<Prescription[]> {
    const user = this.requireRoles(['DOCTOR', 'PHARMACIST', 'ADMIN']);
    if (user.role === 'DOCTOR') this.assertPatientScope(user, patientId);
    const pat = this.db.patients.find((p) => p.id === patientId);
    this.logAudit({
      user,
      action: 'READ',
      patient: pat,
      recordType: 'PRESCRIPTION_LIST',
      recordId: patientId,
    });
    return structuredClone(this.db.prescriptions.filter((r) => r.patientId === patientId));
  }

  // ---------------- MODULE 4: BILLING & GST ----------------

  async listTariffs(): Promise<TariffItem[]> {
    this.requireRoles(['ADMIN', 'BILLING', 'FRONT_DESK', 'DOCTOR']);
    return structuredClone(this.db.tariffs);
  }

  async upsertTariff(tariff: Omit<TariffItem, 'id'> & { id?: string }): Promise<TariffItem> {
    const user = this.requireRoles(['ADMIN']);
    if (tariff.id) {
      const idx = this.db.tariffs.findIndex((t) => t.id === tariff.id);
      if (idx === -1) throw new Error('Tariff item not found.');
      this.db.tariffs[idx] = { ...tariff, id: tariff.id, isSynthetic: true };
      this.logAudit({ user, action: 'WRITE', recordType: 'TARIFF', recordId: tariff.id });
      return structuredClone(this.db.tariffs[idx]);
    }
    const created: TariffItem = { ...tariff, id: newUuid(), isSynthetic: true };
    this.db.tariffs.unshift(created);
    this.logAudit({ user, action: 'WRITE', recordType: 'TARIFF', recordId: created.id });
    return structuredClone(created);
  }

  async listTaxRules(): Promise<TaxRule[]> {
    this.requireRoles(['ADMIN', 'BILLING']);
    return structuredClone(this.db.taxRules);
  }

  async upsertTaxRule(rule: Omit<TaxRule, 'id'> & { id?: string }): Promise<TaxRule> {
    const user = this.requireRoles(['ADMIN']);
    if (rule.id) {
      const idx = this.db.taxRules.findIndex((r) => r.id === rule.id);
      if (idx === -1) throw new Error('Tax rule not found.');
      this.db.taxRules[idx] = { ...rule, id: rule.id, isSynthetic: true };
      this.logAudit({ user, action: 'WRITE', recordType: 'TAX_RULE', recordId: rule.id });
      return structuredClone(this.db.taxRules[idx]);
    }
    const created: TaxRule = { ...rule, id: newUuid(), isSynthetic: true };
    this.db.taxRules.unshift(created);
    this.logAudit({ user, action: 'WRITE', recordType: 'TAX_RULE', recordId: created.id });
    return structuredClone(created);
  }

  async previewBillingSplit(lines: BillLineInput[], discountPercent: number, _dateIso?: string) {
    this.requireRoles(['ADMIN', 'BILLING', 'PHARMACIST']);
    // Server owns the clock: client-supplied dateIso is ignored
    return buildSplitInvoiceDrafts(lines, this.db.taxRules, discountPercent, this.now().toISOString());
  }

  /**
   * Generates a cryptographically random 6-digit OTP, stores ONLY its salted SHA-256 hash,
   * expires after 5 minutes, allows max 3 attempts, and delivers the code exclusively to the
   * in-memory demo supervisor phone channel (never in API responses, logs, URLs, or storage).
   */
  async requestSupervisorOtp(
    reason: string
  ): Promise<{ challengeId: string; expiresAt: string; maxAttempts: number }> {
    const user = this.requireRoles(['BILLING', 'PHARMACIST', 'ADMIN']);
    const challengeId = newUuid();
    const nowDate = this.now();
    const expiresAtMs = nowDate.getTime() + OTP_TTL_MS;
    const rawCode = generateRandomSixDigitOtp();
    const salt = generateRandomSaltHex();
    const hashHex = await sha256Hex(`${salt}:${rawCode}`);

    this.activeOtpChallenges.set(challengeId, {
      challengeId,
      salt,
      hashHex,
      expiresAtMs,
      attemptsRemaining: OTP_MAX_ATTEMPTS,
      locked: false,
    });

    // Deliver strictly to in-memory Admin-only simulated phone (never returned here, never logged)
    pushDemoSupervisorSms({
      id: newUuid(),
      challengeId,
      code: rawCode,
      requestedBy: user.fullName,
      reason: maskMobilesInText(reason) ?? reason,
      receivedAt: nowDate.toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
    });

    this.logAudit({
      user,
      action: 'WRITE',
      recordType: 'SUPERVISOR_OTP_CHALLENGE',
      recordId: challengeId,
      reason: `Discount override requested: ${reason}`,
    });

    return {
      challengeId,
      expiresAt: new Date(expiresAtMs).toISOString(),
      maxAttempts: OTP_MAX_ATTEMPTS,
    };
  }

  private async verifySupervisorOtp(challengeId: string, suppliedOtp: string): Promise<void> {
    const challenge = this.activeOtpChallenges.get(challengeId);
    if (!challenge) {
      throw new Error('Supervisor OTP challenge not found. Request a new OTP.');
    }
    if (challenge.locked || challenge.attemptsRemaining <= 0) {
      throw new Error(
        'Supervisor OTP challenge is locked after 3 failed attempts. Request a new OTP.'
      );
    }
    if (this.now().getTime() > challenge.expiresAtMs) {
      this.activeOtpChallenges.delete(challengeId);
      throw new Error('Supervisor OTP has expired (5-minute limit). Request a new OTP.');
    }

    const candidateHash = await sha256Hex(`${challenge.salt}:${suppliedOtp.trim()}`);
    if (candidateHash !== challenge.hashHex) {
      challenge.attemptsRemaining -= 1;
      if (challenge.attemptsRemaining <= 0) {
        challenge.locked = true;
        throw new Error(
          'Invalid Supervisor OTP. Maximum 3 attempts reached — challenge locked. Request a new OTP.'
        );
      }
      throw new Error(
        `Invalid Supervisor OTP. ${challenge.attemptsRemaining} attempt${challenge.attemptsRemaining === 1 ? '' : 's'} remaining.`
      );
    }

    this.activeOtpChallenges.delete(challengeId);
  }

  async createInvoicesForVisit(
    input: {
      patientId: string;
      visitId?: string;
      lines: BillLineInput[];
      discountPercent: number;
      supervisorChallengeId?: string;
      supervisorOtp?: string;
      invoiceDateIso?: string; // Ignored in production paths: server owns clock
    },
    operationId?: string
  ): Promise<Invoice[]> {
    const user = this.requireRoles(['BILLING', 'ADMIN', 'PHARMACIST']);
    if (operationId && this.processedOps.has(operationId)) {
      return structuredClone(this.processedOps.get(operationId) as Invoice[]);
    }

    if (input.discountPercent > user.discountCapPercent) {
      if (!input.supervisorChallengeId || !input.supervisorOtp) {
        throw new Error(
          `Discount ${input.discountPercent}% exceeds your role cap (${user.discountCapPercent}%). Supervisor OTP is required.`
        );
      }
      await this.verifySupervisorOtp(input.supervisorChallengeId, input.supervisorOtp);
    }

    // Server owns the clock: ignore client-supplied invoiceDateIso
    const issuedAt = this.now().toISOString();
    const drafts = buildSplitInvoiceDrafts(
      input.lines,
      this.db.taxRules,
      input.discountPercent,
      issuedAt
    );

    const created = this.runTransaction(() => {
      const invoicesCreated: Invoice[] = [];
      const pat = this.db.patients.find((p) => p.id === input.patientId);

      for (const draft of drafts) {
        const inv = finalizeImmutableInvoice({
          draft,
          invoiceNumber: this.nextInvoiceNumber(draft.series),
          patientId: input.patientId,
          visitId: input.visitId,
          createdByUserId: user.id,
          issuedAt,
        });
        this.db.invoices.unshift(inv);
        invoicesCreated.push(inv);
        this.logAudit({
          user,
          action: 'WRITE',
          patient: pat,
          recordType: 'INVOICE',
          recordId: inv.invoiceNumber,
        });
      }
      return invoicesCreated;
    });

    if (operationId) this.processedOps.set(operationId, created);
    return created;
  }

  async attemptEditInvoice(_invoiceId: string): Promise<never> {
    this.requireAuth();
    throw new Error(
      'Saved invoices are immutable. Issue a Credit Note or Debit Note for adjustments.'
    );
  }

  async getInvoiceCreditSummary(invoiceId: string): Promise<InvoiceCreditSummary> {
    this.requireRoles(['BILLING', 'ADMIN', 'PHARMACIST']);
    const refInv = this.db.invoices.find((i) => i.id === invoiceId);
    if (!refInv) throw new Error('Invoice not found.');

    const alreadyCredited = round2(
      this.db.invoices
        .filter((i) => i.series === 'CRN' && i.referenceInvoiceId === refInv.id)
        .reduce((sum, n) => sum + Math.abs(n.grandTotal), 0)
    );
    const remainingCreditable = Math.max(0, round2(refInv.grandTotal - alreadyCredited));
    return {
      invoiceId: refInv.id,
      invoiceNumber: refInv.invoiceNumber,
      grandTotal: refInv.grandTotal,
      alreadyCredited,
      remainingCreditable,
    };
  }

  async createCreditOrDebitNote(input: {
    referenceInvoiceId: string;
    type: 'CRN' | 'DBN';
    amount: number;
    amountMode?: 'taxable' | 'inclusive';
    reason: string;
  }): Promise<Invoice> {
    const user = this.requireRoles(['BILLING', 'ADMIN']);
    if (!input.reason.trim()) throw new Error('Reason is mandatory for credit/debit notes.');
    if (input.amount <= 0) throw new Error('Adjustment amount must be positive.');

    const refInv = this.db.invoices.find((i) => i.id === input.referenceInvoiceId);
    if (!refInv) throw new Error('Reference invoice not found.');
    if (refInv.series === 'CRN' || refInv.series === 'DBN') {
      throw new Error('Cannot issue a credit or debit note against another adjustment note.');
    }

    const amountMode = input.amountMode ?? 'inclusive';
    const draft = buildAdjustmentNoteDraft({
      referenceInvoice: refInv,
      type: input.type,
      amount: input.amount,
      amountMode,
      reason: input.reason,
    });

    if (input.type === 'CRN') {
      const alreadyCredited = round2(
        this.db.invoices
          .filter((i) => i.series === 'CRN' && i.referenceInvoiceId === refInv.id)
          .reduce((sum, n) => sum + Math.abs(n.grandTotal), 0)
      );
      const remaining = Math.max(0, round2(refInv.grandTotal - alreadyCredited));
      const requestedTotal = Math.abs(draft.grandTotal);
      if (round2(alreadyCredited + requestedTotal) > round2(refInv.grandTotal + 0.01)) {
        throw new Error(
          `Credit note total (₹${requestedTotal.toFixed(2)}) exceeds the remaining creditable amount of ₹${remaining.toFixed(2)} for invoice ${refInv.invoiceNumber} (Invoice total ₹${refInv.grandTotal.toFixed(2)}, already credited ₹${alreadyCredited.toFixed(2)}).`
        );
      }
    }

    return this.runTransaction(() => {
      const note = finalizeImmutableInvoice({
        draft,
        invoiceNumber: this.nextInvoiceNumber(input.type),
        patientId: refInv.patientId,
        visitId: refInv.visitId,
        createdByUserId: user.id,
        issuedAt: this.now().toISOString(),
        referenceInvoiceId: refInv.id,
        adjustmentReason: input.reason.trim(),
      });

      this.db.invoices.unshift(note);
      const pat = this.db.patients.find((p) => p.id === refInv.patientId);
      this.logAudit({
        user,
        action: 'WRITE',
        patient: pat,
        recordType: input.type,
        recordId: note.invoiceNumber,
        reason: `${input.type} (${amountMode}) against ${refInv.invoiceNumber}: ${input.reason}`,
      });
      return note;
    });
  }

  async listInvoices(patientId?: string): Promise<Invoice[]> {
    const user = this.requireRoles(['ADMIN', 'BILLING', 'PHARMACIST']);
    const list = patientId
      ? this.db.invoices.filter((i) => i.patientId === patientId)
      : this.db.invoices.slice(0, 100);
    this.logAudit({
      user,
      action: 'READ',
      recordType: 'INVOICE_LIST',
      recordId: patientId ?? 'ALL',
    });
    return list;
  }

  async recordPayment(input: {
    invoiceId: string;
    amount: number;
    mode: 'CASH' | 'UPI';
    upiRef?: string;
    shift: 'MORNING' | 'EVENING' | 'NIGHT';
  }): Promise<PaymentRecord> {
    const user = this.requireRoles(['BILLING', 'PHARMACIST', 'ADMIN']);
    const inv = this.db.invoices.find((i) => i.id === input.invoiceId);
    if (!inv) throw new Error('Invoice not found.');
    if (input.amount <= 0) throw new Error('Payment amount must be positive.');

    const nowIso = this.now().toISOString();
    const payment: PaymentRecord = {
      id: newUuid(),
      invoiceId: inv.id,
      patientId: inv.patientId,
      amount: input.amount,
      mode: input.mode,
      upiRef:
        input.mode === 'UPI'
          ? input.upiRef || `UPI-DEMO-${this.now().getTime().toString().slice(-6)}`
          : undefined,
      shift: input.shift,
      receivedByUserId: user.id,
      receivedAt: nowIso,
      isSynthetic: true,
    };
    this.db.payments.unshift(payment);
    const pat = this.db.patients.find((p) => p.id === inv.patientId);
    this.logAudit({
      user,
      action: 'WRITE',
      patient: pat,
      recordType: 'PAYMENT',
      recordId: payment.id,
    });
    return { ...payment };
  }

  async getShiftCashReport(
    dateIso?: string
  ): Promise<
    Record<'MORNING' | 'EVENING' | 'NIGHT', { cash: number; upi: number; total: number; count: number }>
  > {
    this.requireRoles(['BILLING', 'ADMIN']);
    const day = (dateIso ?? this.now().toISOString()).slice(0, 10);
    const report = {
      MORNING: { cash: 0, upi: 0, total: 0, count: 0 },
      EVENING: { cash: 0, upi: 0, total: 0, count: 0 },
      NIGHT: { cash: 0, upi: 0, total: 0, count: 0 },
    };
    for (const p of this.db.payments) {
      if (!p.receivedAt.startsWith(day)) continue;
      const bucket = report[p.shift];
      if (p.mode === 'CASH') bucket.cash = round2(bucket.cash + p.amount);
      else bucket.upi = round2(bucket.upi + p.amount);
      bucket.total = round2(bucket.total + p.amount);
      bucket.count += 1;
    }
    return report;
  }

  // ---------------- MODULE 5: PHARMACY (FEFO, RX VERIFICATION & ATOMIC COMMIT) ----------------

  async listDrugs(query = ''): Promise<Drug[]> {
    this.requireRoles(['PHARMACIST', 'DOCTOR', 'ADMIN']);
    const q = query.trim().toLowerCase();
    const list = q
      ? this.db.drugs.filter(
          (d) =>
            d.brandName.toLowerCase().includes(q) || d.genericName.toLowerCase().includes(q)
        )
      : this.db.drugs;
    return structuredClone(list);
  }

  async getExpiryAlerts(_todayIso?: string) {
    this.requireRoles(['PHARMACIST', 'ADMIN']);
    // Server owns clock
    const nowIso = this.now().toISOString();
    const alerts: {
      drugId: string;
      drugName: string;
      schedule: string;
      batchNumber: string;
      expiryDate: string;
      qty: number;
      bucket: string;
    }[] = [];
    for (const d of this.db.drugs) {
      for (const b of d.batches) {
        if (b.quantityAvailable <= 0) continue;
        const bucket = classifyExpiry(b.expiryDate, nowIso);
        if (bucket !== 'OK') {
          alerts.push({
            drugId: d.id,
            drugName: `${d.brandName} (${d.genericName})`,
            schedule: d.schedule,
            batchNumber: b.batchNumber,
            expiryDate: b.expiryDate,
            qty: b.quantityAvailable,
            bucket,
          });
        }
      }
    }
    return alerts.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  }

  async dispensePharmacyOrder(input: {
    patientId: string;
    drugId: string;
    quantity: number;
    prescriptionId?: string;
    prescriberName?: string;
    prescriberRegNo?: string;
    patientName?: string;
    patientAddress?: string;
    todayIso?: string; // Ignored: server owns clock
  }): Promise<{
    invoice: Invoice;
    allocations: ReturnType<typeof allocateFefo>;
    h1Entries: ScheduleH1Entry[];
  }> {
    const user = this.requireRoles(['PHARMACIST', 'ADMIN']);
    const drug = this.db.drugs.find((d) => d.id === input.drugId);
    if (!drug) throw new Error('Drug not found.');

    const pat = this.db.patients.find((p) => p.id === input.patientId);
    if (!pat) throw new Error('Patient not found.');

    // Verify Schedule H & H1 linked prescription before touching any stock
    let verifiedRx: Prescription | undefined;
    let verifiedLineIdx = -1;
    let effectivePrescriberName = input.prescriberName;
    let effectivePrescriberRegNo = input.prescriberRegNo;

    if (drug.schedule === 'H' || drug.schedule === 'H1') {
      if (!input.prescriptionId) {
        throw new Error(
          `Schedule ${drug.schedule} drug "${drug.brandName}" requires a linked signed prescription.`
        );
      }
      verifiedRx = this.db.prescriptions.find((r) => r.id === input.prescriptionId);
      const verification = verifyLinkedPrescriptionLine({
        prescription: verifiedRx,
        patientId: pat.id,
        drug,
        requestedQty: input.quantity,
      });
      verifiedLineIdx = verification.lineIndex;

      // For H1, auto-fill prescriber name and registration number strictly from the linked prescription
      if (drug.schedule === 'H1' && verifiedRx) {
        effectivePrescriberName = verifiedRx.doctorName;
        effectivePrescriberRegNo = verifiedRx.doctorRegNo;
      }
    }

    validateDrugSchedule({
      drug,
      prescriptionId: input.prescriptionId,
      prescriberName: effectivePrescriberName,
      prescriberRegNo: effectivePrescriberRegNo,
      patientName: input.patientName || pat.fullName,
      patientAddress: input.patientAddress || pat.address,
      quantity: input.quantity,
    });

    // Server owns clock; allocate FEFO without mutating stock yet
    const nowIso = this.now().toISOString();
    const allocations = allocateFefo(drug.batches, input.quantity, nowIso);

    // Build GST invoice draft BEFORE any mutation
    const lines: BillLineInput[] = allocations.map((a) => ({
      drugId: drug.id,
      description: `${drug.brandName} (${drug.genericName} ${drug.strength}) [Batch ${a.batchNumber}, Exp ${a.expiryDate}]`,
      category: 'PHARMACY',
      hsnSac: drug.hsnSac,
      quantity: a.quantity,
      unitRate: a.mrp,
    }));
    const [invoiceDraft] = buildSplitInvoiceDrafts(lines, this.db.taxRules, 0, nowIso);
    if (!invoiceDraft) throw new Error('Unable to prepare pharmacy GST invoice draft.');

    // Commit stock deduction, prescription dispensed qty, invoice, H1 register, and audit atomically
    return this.runTransaction(() => {
      const txDrug = this.db.drugs.find((d) => d.id === input.drugId)!;
      for (const alloc of allocations) {
        const batch = txDrug.batches.find((x) => x.id === alloc.batchId);
        if (!batch || batch.quantityAvailable < alloc.quantity) {
          throw new Error(`Stock changed during dispensing for batch ${alloc.batchNumber}.`);
        }
        batch.quantityAvailable -= alloc.quantity;
      }

      if (verifiedRx && verifiedLineIdx >= 0) {
        const txRx = this.db.prescriptions.find((r) => r.id === verifiedRx!.id)!;
        const rxLine = txRx.items[verifiedLineIdx];
        rxLine.dispensedQuantity = (rxLine.dispensedQuantity ?? 0) + input.quantity;
      }

      const invoice = finalizeImmutableInvoice({
        draft: invoiceDraft,
        invoiceNumber: this.nextInvoiceNumber(invoiceDraft.series),
        patientId: pat.id,
        createdByUserId: user.id,
        issuedAt: nowIso,
      });
      this.db.invoices.unshift(invoice);

      const h1Entries: ScheduleH1Entry[] = [];
      if (drug.schedule === 'H1') {
        for (const alloc of allocations) {
          const entry: ScheduleH1Entry = {
            id: newUuid(),
            dispensedAt: nowIso,
            invoiceNumber: invoice.invoiceNumber,
            prescriberName: effectivePrescriberName!.trim(),
            prescriberRegNo: effectivePrescriberRegNo!.trim(),
            patientName: (input.patientName || pat.fullName).trim(),
            patientAddress: (input.patientAddress || pat.address).trim(),
            drugName: `${drug.brandName} (${drug.genericName} ${drug.strength})`,
            batchNumber: alloc.batchNumber,
            quantity: alloc.quantity,
            dispensedByUserId: user.id,
            isSynthetic: true,
          };
          this.db.h1Register.unshift(entry);
          h1Entries.push(entry);
        }
      }

      this.logAudit({
        user,
        action: 'WRITE',
        patient: pat,
        recordType: 'PHARMACY_DISPENSE',
        recordId: invoice.invoiceNumber,
        reason: `FEFO dispensed ${input.quantity} of ${drug.brandName} (Schedule ${drug.schedule})`,
      });

      return { invoice, allocations, h1Entries };
    });
  }

  async listScheduleH1Register(): Promise<ScheduleH1Entry[]> {
    this.requireRoles(['PHARMACIST', 'ADMIN']);
    return structuredClone(this.db.h1Register);
  }

  // ---------------- MODULE 6: REPORTS, ADMIN & AUDIT LOG ----------------

  async getDashboardMetrics(dateRange?: { from?: string; to?: string }): Promise<DashboardMetrics> {
    this.requireRoles(['ADMIN', 'BILLING']);
    const nowIso = this.now().toISOString();
    const today = nowIso.slice(0, 10);
    const from = dateRange?.from;
    const to = dateRange?.to;

    const inRange = (iso: string) => {
      const d = iso.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    };

    const todaysAppts = this.db.appointments.filter((a) => a.date === today);
    const rangeAppts = this.db.appointments.filter((a) => inRange(a.date));

    const started = rangeAppts.filter((a) => a.consultantStartTime);
    const avgWaitingMinutes = started.length
      ? Math.round(
          started.reduce(
            (s, a) =>
              s +
              (new Date(a.consultantStartTime!).getTime() - new Date(a.arrivalTime).getTime()) /
                60000,
            0
          ) / started.length
        )
      : 0;

    const revenueByCategory: Record<string, number> = {};
    for (const inv of this.db.invoices) {
      if (!inRange(inv.issuedAt)) continue;
      for (const line of inv.lines) {
        revenueByCategory[line.category] = round2(
          (revenueByCategory[line.category] ?? 0) + line.lineTotal
        );
      }
    }

    const diagCounts = new Map<string, number>();
    for (const note of this.db.clinicalNotes) {
      const latest = note.versions[note.versions.length - 1];
      if (latest?.diagnosis && inRange(latest.signedAt)) {
        diagCounts.set(latest.diagnosis, (diagCounts.get(latest.diagnosis) ?? 0) + 1);
      }
    }
    const topDiagnoses = Array.from(diagCounts.entries())
      .map(([diagnosis, count]) => ({ diagnosis, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const expiringBatches = { expired: 0, within7d: 0, within30d: 0, within60d: 0, within90d: 0 };
    for (const d of this.db.drugs) {
      for (const b of d.batches) {
        if (b.quantityAvailable <= 0) continue;
        const bucket = classifyExpiry(b.expiryDate, nowIso);
        if (bucket === 'EXPIRED') expiringBatches.expired++;
        else if (bucket === 'DAYS_7') expiringBatches.within7d++;
        else if (bucket === 'DAYS_30') expiringBatches.within30d++;
        else if (bucket === 'DAYS_60') expiringBatches.within60d++;
        else if (bucket === 'DAYS_90') expiringBatches.within90d++;
      }
    }

    const pendingBreakGlassReviews = this.db.breakGlassGrants.filter((g) => !g.reviewedAt).length;

    return {
      dailyFootfall: todaysAppts.length,
      avgWaitingMinutes,
      revenueByCategory,
      topDiagnoses,
      expiringBatches,
      pendingBreakGlassReviews,
    };
  }

  async listUsers(): Promise<UserAccount[]> {
    this.requireRoles(['ADMIN']);
    return structuredClone(this.db.users);
  }

  async upsertUser(
    input: Pick<
      UserAccount,
      'username' | 'fullName' | 'role' | 'discountCapPercent' | 'active'
    > & { id?: string }
  ): Promise<UserAccount> {
    const admin = this.requireRoles(['ADMIN']);
    if (input.id) {
      const idx = this.db.users.findIndex((u) => u.id === input.id);
      if (idx === -1) throw new Error('User not found.');
      this.db.users[idx] = { ...this.db.users[idx], ...input };
      this.logAudit({ user: admin, action: 'WRITE', recordType: 'USER', recordId: input.id });
      return structuredClone(this.db.users[idx]);
    }
    const created: UserAccount = {
      id: newUuid(),
      username: input.username.toLowerCase().trim(),
      fullName: input.fullName.trim(),
      role: input.role,
      active: input.active,
      discountCapPercent: input.discountCapPercent,
      assignedPatientIds: [],
      isSynthetic: true,
    };
    this.db.users.push(created);
    this.logAudit({ user: admin, action: 'WRITE', recordType: 'USER', recordId: created.id });
    return structuredClone(created);
  }

  async listAuditLogs(filters?: {
    dateFrom?: string;
    dateTo?: string;
    userId?: string;
    role?: string;
    action?: string;
    uhid?: string;
    search?: string;
  }): Promise<AuditLogEntry[]> {
    this.requireRoles(['ADMIN']);
    let list = this.db.auditLogs;
    if (filters?.dateFrom) {
      list = list.filter((l) => l.timestamp.slice(0, 10) >= filters.dateFrom!);
    }
    if (filters?.dateTo) {
      list = list.filter((l) => l.timestamp.slice(0, 10) <= filters.dateTo!);
    }
    if (filters?.userId) {
      list = list.filter((l) => l.userId === filters.userId);
    }
    if (filters?.role) {
      list = list.filter((l) => l.role === filters.role);
    }
    if (filters?.action) {
      list = list.filter((l) => l.action === filters.action);
    }
    if (filters?.uhid?.trim()) {
      const uq = filters.uhid.trim().toLowerCase();
      list = list.filter((l) => (l.patientUhid ?? '').toLowerCase().includes(uq));
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      list = list.filter(
        (l) =>
          l.userName.toLowerCase().includes(q) ||
          (l.patientUhid ?? '').toLowerCase().includes(q) ||
          l.recordType.toLowerCase().includes(q) ||
          (l.reason ?? '').toLowerCase().includes(q)
      );
    }
    return structuredClone(list.slice(0, 400));
  }

  async exportAuditLogsCsv(filters?: {
    dateFrom?: string;
    dateTo?: string;
    userId?: string;
    role?: string;
    action?: string;
    uhid?: string;
    search?: string;
  }): Promise<string> {
    const admin = this.requireRoles(['ADMIN']);
    const rows = await this.listAuditLogs(filters);
    this.logAudit({
      user: admin,
      action: 'EXPORT',
      recordType: 'AUDIT_LOG_CSV',
      recordId: `rows:${rows.length}`,
      reason: `Exported ${rows.length} audit log records to CSV`,
    });

    const header = [
      'Timestamp',
      'User',
      'Role',
      'Action',
      'Patient UHID',
      'Record Type',
      'Record ID',
      'Session ID',
      'Device',
      'IP Address',
      'Reason',
    ].join(',');
    const lines = rows.map((r) =>
      [
        r.timestamp,
        r.userName,
        r.role,
        r.action,
        r.patientUhid ?? '',
        r.recordType,
        r.recordId,
        r.sessionId,
        r.deviceInfo,
        r.ipAddress,
        r.reason ?? '',
      ]
        .map(csvEscape)
        .join(',')
    );
    return [header, ...lines].join('\n');
  }
}

export const api = new HmisService();
