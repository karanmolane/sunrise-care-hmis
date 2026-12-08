export type Role = 'ADMIN' | 'FRONT_DESK' | 'DOCTOR' | 'NURSE' | 'PHARMACIST' | 'BILLING';

export type Specialty =
  | 'GENERAL_MEDICINE'
  | 'PAEDIATRICS'
  | 'GYNAECOLOGY'
  | 'DENTAL'
  | 'CARDIOLOGY'
  | 'ORTHOPAEDICS';

export type DrugSchedule = 'OTC' | 'H' | 'H1' | 'X';

export type TariffCategory =
  | 'CONSULTATION'
  | 'PROCEDURE'
  | 'COSMETIC_PROCEDURE'
  | 'ROOM_NON_ICU'
  | 'ROOM_ICU'
  | 'LAB'
  | 'PHARMACY'
  | 'CANTEEN';

export type InvoiceSeries = 'INV-HC' | 'INV-RM' | 'INV-PH' | 'INV-CN' | 'CRN' | 'DBN';

export interface UserAccount {
  id: string;
  username: string;
  fullName: string;
  role: Role;
  specialty?: Specialty;
  registrationNumber?: string;
  active: boolean;
  discountCapPercent: number;
  assignedPatientIds: string[];
  isSynthetic?: true;
}

export interface ConsentRecord {
  id: string;
  patientId: string;
  purpose: string;
  wordingVersion: string;
  acceptedAt: string;
  capturedByUserId: string;
}

export interface Patient {
  id: string;
  uhid: string;
  fullName: string;
  dob: string;
  gender: 'MALE' | 'FEMALE' | 'OTHER';
  mobile: string;
  address: string;
  abhaNumber?: string;
  allergies: string[];
  activeProblems: string[];
  isUnknownEmergency?: boolean;
  mergedIntoPatientId?: string;
  consent: ConsentRecord;
  createdAt: string;
  isSynthetic?: true;
}

export interface DuplicateMatch {
  patient: Patient;
  score: number;
  reasons: string[];
}

export interface Appointment {
  id: string;
  patientId: string;
  doctorId: string;
  date: string;
  slotTime?: string;
  isWalkIn: boolean;
  tokenNumber: number;
  status: 'WAITING' | 'IN_CONSULTATION' | 'COMPLETED' | 'NO_SHOW' | 'CANCELLED';
  arrivalTime: string;
  scheduledTime: string;
  consultantStartTime?: string;
  completedTime?: string;
  isSynthetic?: true;
}

export interface VitalsRecord {
  id: string;
  visitId: string;
  patientId: string;
  recordedByUserId: string;
  recordedAt: string;
  bpSystolic: number;
  bpDiastolic: number;
  pulseBpm: number;
  tempCelsius: number;
  spo2Percent: number;
  weightKg: number;
  heightCm: number;
  isSynthetic?: true;
}

export type FrequencyCode =
  | 'ONCE_DAILY'
  | 'TWICE_DAILY'
  | 'THRICE_DAILY'
  | 'FOUR_TIMES'
  | 'AT_BEDTIME'
  | 'AS_NEEDED';

export type MealRelation = 'BEFORE_FOOD' | 'AFTER_FOOD' | 'ANYTIME';

export interface PrescriptionItem {
  drugId: string;
  genericName: string;
  brandName: string;
  strength: string;
  route: 'Oral' | 'IV' | 'IM' | 'Topical' | 'Inhalation' | 'Drops';
  dose: string;
  frequency: FrequencyCode;
  mealRelation: MealRelation;
  durationDays: number;
  prescribedQuantity?: number;
  dispensedQuantity?: number;
  notes?: string;
}

export interface Prescription {
  id: string;
  visitId: string;
  patientId: string;
  doctorId: string;
  doctorName: string;
  doctorRegNo: string;
  createdAt: string;
  signed?: boolean;
  items: PrescriptionItem[];
  warningsAcknowledged: string[];
  isSynthetic?: true;
}

export interface ClinicalNoteVersion {
  version: number;
  signedAt: string;
  signedByUserId: string;
  specialty: Specialty;
  chiefComplaint: string;
  examination: string;
  diagnosis: string;
  icdCode?: string;
  plan: string;
  specialtyData: Record<string, unknown>;
}

export interface ClinicalNote {
  id: string;
  visitId: string;
  patientId: string;
  doctorId: string;
  versions: readonly ClinicalNoteVersion[];
  isSynthetic?: true;
}

export interface TariffItem {
  id: string;
  code: string;
  name: string;
  category: TariffCategory;
  hsnSac: string;
  baseRate: number;
  unit: 'PER_VISIT' | 'PER_DAY' | 'PER_UNIT';
  active: boolean;
  isSynthetic?: true;
}

export interface TaxRule {
  id: string;
  name: string;
  category: TariffCategory;
  hsnSac: string;
  gstRatePercent: number;
  minUnitRateExclusive?: number;
  maxUnitRateInclusive?: number;
  requiresAestheticFlag?: boolean;
  separateInvoiceSeries?: InvoiceSeries;
  validFrom: string;
  validTo: string;
  isSynthetic?: true;
}

export interface BillLineInput {
  tariffId?: string;
  drugId?: string;
  description: string;
  category: TariffCategory;
  hsnSac: string;
  quantity: number;
  unitRate: number;
  procedureIntent?: 'therapeutic' | 'aesthetic';
}

export interface InvoiceLine extends BillLineInput {
  taxableAmount: number;
  gstRatePercent: number;
  cgstAmount: number;
  sgstAmount: number;
  lineTotal: number;
}

export interface Invoice {
  readonly id: string;
  readonly invoiceNumber: string;
  readonly series: InvoiceSeries;
  readonly patientId: string;
  readonly visitId?: string;
  readonly issuedAt: string;
  readonly createdByUserId: string;
  readonly lines: readonly InvoiceLine[];
  readonly subTotal: number;
  readonly discountPercent: number;
  readonly discountAmount: number;
  readonly totalCgst: number;
  readonly totalSgst: number;
  readonly grandTotal: number;
  readonly referenceInvoiceId?: string;
  readonly adjustmentReason?: string;
  readonly immutable: true;
  readonly isSynthetic?: true;
}

export interface InvoiceCreditSummary {
  invoiceId: string;
  invoiceNumber: string;
  grandTotal: number;
  alreadyCredited: number;
  remainingCreditable: number;
}

export interface PaymentRecord {
  id: string;
  invoiceId: string;
  patientId: string;
  amount: number;
  mode: 'CASH' | 'UPI';
  upiRef?: string;
  shift: 'MORNING' | 'EVENING' | 'NIGHT';
  receivedByUserId: string;
  receivedAt: string;
  isSynthetic?: true;
}

export interface DrugBatch {
  id: string;
  drugId: string;
  batchNumber: string;
  expiryDate: string;
  quantityAvailable: number;
  mrp: number;
}

export interface Drug {
  id: string;
  genericName: string;
  brandName: string;
  strength: string;
  form: string;
  schedule: DrugSchedule;
  hsnSac: string;
  gstRatePercent: number;
  allergyGroup: string;
  batches: DrugBatch[];
  isSynthetic?: true;
}

export interface ScheduleH1Entry {
  id: string;
  dispensedAt: string;
  invoiceNumber: string;
  prescriberName: string;
  prescriberRegNo: string;
  patientName: string;
  patientAddress: string;
  drugName: string;
  batchNumber: string;
  quantity: number;
  dispensedByUserId: string;
  isSynthetic?: true;
}

export interface BreakGlassGrant {
  id: string;
  userId: string;
  userName: string;
  role: Role;
  patientId: string;
  patientUhid: string;
  reason: string;
  grantedAt: string;
  expiresAt: string;
  reviewedAt?: string;
  reviewedByUserId?: string;
  reviewedByName?: string;
  reviewerNote?: string;
  isSynthetic?: true;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  userId: string;
  userName: string;
  role: Role;
  action: 'READ' | 'WRITE' | 'MERGE' | 'BREAK_GLASS' | 'AUTH' | 'EXPORT';
  patientUhid?: string;
  recordType: string;
  recordId: string;
  reason?: string;
  sessionId: string;
  deviceInfo: string;
  // Populated as "demo-local" in client mock; a real Express backend fills this from req.ip / trusted proxy headers
  ipAddress: string;
  isSynthetic?: true;
}

export interface DashboardMetrics {
  dailyFootfall: number;
  avgWaitingMinutes: number;
  revenueByCategory: Record<string, number>;
  topDiagnoses: { diagnosis: string; count: number }[];
  expiringBatches: {
    expired: number;
    within7d: number;
    within30d: number;
    within60d: number;
    within90d: number;
  };
  pendingBreakGlassReviews: number;
}

export interface DemoScenario {
  id: string;
  number: number;
  title: string;
  summary: string;
  recommendedRole: Role;
  recommendedUsername: string;
  targetRoute: string;
  highlights: string[];
}
