import type {
  Appointment,
  AuditLogEntry,
  BreakGlassGrant,
  ClinicalNote,
  Drug,
  DrugBatch,
  DrugSchedule,
  Invoice,
  Patient,
  PaymentRecord,
  Prescription,
  ScheduleH1Entry,
  Specialty,
  TariffItem,
  TaxRule,
  UserAccount,
  VitalsRecord,
} from '../types/hmis';
import { buildSplitInvoiceDrafts, finalizeImmutableInvoice } from '../domain/gstEngine';
import { generateUhid, newUuid } from '../utils/security';

export interface SeedDatabase {
  users: UserAccount[];
  patients: Patient[];
  appointments: Appointment[];
  vitals: VitalsRecord[];
  clinicalNotes: ClinicalNote[];
  prescriptions: Prescription[];
  tariffs: TariffItem[];
  taxRules: TaxRule[];
  invoices: Invoice[];
  payments: PaymentRecord[];
  drugs: Drug[];
  h1Register: ScheduleH1Entry[];
  breakGlassGrants: BreakGlassGrant[];
  auditLogs: AuditLogEntry[];
  invoiceCounters: Record<string, number>;
  uhidSequence: number;
  unknownCounter: number;
  lastResetAt: string;
}

/** Stable fixture IDs used by /demo-scenarios one-click loaders */
export const DEMO_FIXTURE_IDS = {
  rameshPatil: 'p-scen-ramesh',
  unknownEmergency: 'p-scen-unknown',
  childAllergy: 'p-scen-child-allergy',
  elderlyWarfarin: 'p-scen-warfarin',
  ancPatient: 'p-scen-anc',
  paedGrowthPatient: 'p-scen-paed',
  billingShowcasePatient: 'p-scen-billing',
  pharmacyPatient: 'p-scen-pharmacy',
  unassignedPatient: 'p-scen-unassigned',
  creditableInvoice: 'inv-scen-credit',
} as const;

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDaysIso(baseDate: Date, offsetDays: number): string {
  const d = new Date(baseDate.getTime() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

function fakeAbha(seq: number): string {
  const tail = String(1000 + seq).slice(-4);
  return `91-0000-0001-${tail}`;
}

export function createSeedDatabase(): SeedDatabase {
  const rand = mulberry32(20261207);
  const now = new Date();
  const year = now.getFullYear();

  const specialties: Specialty[] = [
    'GENERAL_MEDICINE',
    'PAEDIATRICS',
    'GYNAECOLOGY',
    'DENTAL',
    'CARDIOLOGY',
    'ORTHOPAEDICS',
  ];

  // 12 Doctors across 6 specialties (obviously synthetic MMC-DEMO-xxxx registration numbers)
  const doctorNames = [
    'Dr. Aarav Kulkarni',
    'Dr. Meera Deshmukh',
    'Dr. Rohan Joshi',
    'Dr. Snehal Patil',
    'Dr. Ananya Nair',
    'Dr. Priya Iyer',
    'Dr. Vikram Sawant',
    'Dr. Kavita Gokhale',
    'Dr. Rajeshwar Rao',
    'Dr. Sunita Menon',
    'Dr. Nikhil Sharma',
    'Dr. Deepa Verma',
  ];

  const doctors: UserAccount[] = doctorNames.map((fullName, idx) => ({
    id: idx === 0 ? 'u-doctor-primary' : newUuid(),
    username: idx === 0 ? 'doctor' : `dr.${fullName.split(' ')[1].toLowerCase()}`,
    fullName,
    role: 'DOCTOR',
    specialty: specialties[Math.floor(idx / 2)],
    registrationNumber: `MMC-DEMO-${String(idx + 1).padStart(4, '0')}`,
    active: true,
    discountCapPercent: 0,
    assignedPatientIds: [],
    isSynthetic: true,
  }));

  // 8 Nurses & Staff accounts
  const staffUsers: UserAccount[] = [
    {
      id: 'u-admin-1',
      username: 'admin',
      fullName: 'Suresh Kamat (Medical Superintendent)',
      role: 'ADMIN',
      active: true,
      discountCapPercent: 25,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-frontdesk-1',
      username: 'frontdesk',
      fullName: 'Pooja Bhosale (Front Desk)',
      role: 'FRONT_DESK',
      active: true,
      discountCapPercent: 0,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-nurse-1',
      username: 'nurse',
      fullName: 'Lata Shinde (Senior Staff Nurse)',
      role: 'NURSE',
      active: true,
      discountCapPercent: 0,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-pharmacist-1',
      username: 'pharmacist',
      fullName: 'Pravin Pawar (Chief Pharmacist)',
      role: 'PHARMACIST',
      active: true,
      discountCapPercent: 5,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-billing-1',
      username: 'billing',
      fullName: 'Neha More (Billing Executive)',
      role: 'BILLING',
      active: true,
      discountCapPercent: 10,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-nurse-2',
      username: 'nurse.anita',
      fullName: 'Anita Gaikwad (OPD Triage Nurse)',
      role: 'NURSE',
      active: true,
      discountCapPercent: 0,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-nurse-3',
      username: 'nurse.reshma',
      fullName: 'Reshma Shaikh (Ward Sister)',
      role: 'NURSE',
      active: true,
      discountCapPercent: 0,
      assignedPatientIds: [],
      isSynthetic: true,
    },
    {
      id: 'u-frontdesk-2',
      username: 'frontdesk.kiran',
      fullName: 'Kiran Jadhav (Evening Reception)',
      role: 'FRONT_DESK',
      active: true,
      discountCapPercent: 0,
      assignedPatientIds: [],
      isSynthetic: true,
    },
  ];

  const users: UserAccount[] = [...staffUsers, ...doctors];
  const adminUser = staffUsers[0];
  const frontDeskUser = staffUsers[1];
  const nurseUser = staffUsers[2];
  const pharmacistUser = staffUsers[3];
  const billingUser = staffUsers[4];
  const primaryDoctor = doctors[0];

  // Culturally diverse Indian synthetic names (Marathi, Hindi, Gujarati, Tamil, Bengali, Muslim)
  const firstNamesMale = [
    'Rajesh', 'Amit', 'Prakash', 'Sandeep', 'Ganesh', 'Nitin', 'Yogesh', 'Milind',
    'Mahesh', 'Santosh', 'Ashish', 'Sachin', 'Kiran', 'Omkar', 'Pranav', 'Siddharth',
    'Arjun', 'Rohan', 'Vihaan', 'Kabir', 'Imran', 'Zaid', 'Subhash', 'Arvind',
    'Karthik', 'Senthil', 'Sourav', 'Debashish', 'Jignesh', 'Bhavesh', 'Harsh', 'Devansh',
  ];
  const firstNamesFemale = [
    'Sunita', 'Kavita', 'Priya', 'Sneha', 'Pooja', 'Swati', 'Manisha', 'Archana',
    'Rohini', 'Vaishali', 'Pallavi', 'Shraddha', 'Nandini', 'Kalyani', 'Aarti', 'Komal',
    'Ananya', 'Ishita', 'Diya', 'Aaradhya', 'Zoya', 'Ayesha', 'Fatima', 'Lakshmi',
    'Revathi', 'Anindita', 'Ritu', 'Krupa', 'Hetal', 'Nidhi', 'Meenakshi', 'Shalini',
  ];
  const lastNames = [
    'Patil', 'Deshmukh', 'Kulkarni', 'Joshi', 'Shinde', 'Pawar', 'Jadhav', 'Sawant',
    'Gokhale', 'Bhosale', 'Chavan', 'Kale', 'More', 'Gaikwad', 'Kadam', 'Naik',
    'Sharma', 'Verma', 'Gupta', 'Tiwari', 'Shah', 'Patel', 'Mehta', 'Desai',
    'Nair', 'Iyer', 'Subramanian', 'Banerjee', 'Chatterjee', 'Das', 'Shaikh', 'Khan',
  ];
  const localities = [
    'Sunrise Nagar, Sector 4, Pune',
    'Sahyadri Enclave, Kothrud, Pune',
    'Kaveri Park, Baner Road, Pune',
    'Shantiniketan Lane, Aundh, Pune',
    'Deccan Terrace, Shivajinagar, Pune',
    'Gulmohar Heights, Wakad, Pune',
    'Lotus Courtyard, Hadapsar, Pune',
    'Indrayani Vihar, Pimpri, Pune',
    'Vasant Residency, Nashik Road',
    'Prabhat Colony, Thane West',
  ];

  // Build 220 synthetic patients (indices 0..9 are dedicated scenario fixtures; index 40 is unassigned Break-Glass fixture)
  const patients: Patient[] = [];
  let uhidSeq = 0;

  const pushPatient = (p: Omit<Patient, 'uhid' | 'consent' | 'isSynthetic'> & { id: string }) => {
    uhidSeq += 1;
    const createdIso = p.createdAt;
    patients.push({
      ...p,
      uhid: generateUhid(year, uhidSeq),
      consent: {
        id: newUuid(),
        patientId: p.id,
        purpose: 'OPD/IPD clinical care, diagnostics, pharmacy dispensing & GST billing',
        wordingVersion: 'SCH-CONSENT-v2.1',
        acceptedAt: createdIso,
        capturedByUserId: frontDeskUser.id,
      },
      isSynthetic: true,
    });
  };

  // Scenario 1: Ramesh Patil + wife + son sharing one family mobile 9000001050
  pushPatient({
    id: DEMO_FIXTURE_IDS.rameshPatil,
    fullName: 'Ramesh Patil',
    dob: '1978-04-15',
    gender: 'MALE',
    mobile: '9000001050',
    address: '14 Sunrise Nagar, Sector 4, Pune',
    abhaNumber: fakeAbha(1),
    allergies: [],
    activeProblems: ['Hypertension (controlled)'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -42)}T05:30:00.000Z`,
  });

  pushPatient({
    id: 'p-scen-family-wife',
    fullName: 'Sunita Patil',
    dob: '1982-11-20',
    gender: 'FEMALE',
    mobile: '9000001050', // Shared family mobile (must NOT be flagged as duplicate!)
    address: '14 Sunrise Nagar, Sector 4, Pune',
    abhaNumber: fakeAbha(2),
    allergies: [],
    activeProblems: ['Hypothyroidism'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -40)}T06:00:00.000Z`,
  });

  pushPatient({
    id: 'p-scen-family-son',
    fullName: 'Atharv Patil',
    dob: `${year - 9}-06-10`,
    gender: 'MALE',
    mobile: '9000001050', // Shared family mobile
    address: '14 Sunrise Nagar, Sector 4, Pune',
    allergies: [],
    activeProblems: ['Seasonal Allergic Rhinitis'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -38)}T06:15:00.000Z`,
  });

  // Scenario 2: Unknown emergency patient awaiting identity merge
  pushPatient({
    id: DEMO_FIXTURE_IDS.unknownEmergency,
    fullName: 'Unknown Male #1',
    dob: `${year - 35}-01-01`,
    gender: 'MALE',
    mobile: '9000000001',
    address: 'Emergency Casualty Bay — Brought by 108 Ambulance',
    allergies: [],
    activeProblems: ['Road Traffic Injury — Awaiting Identity Verification'],
    isUnknownEmergency: true,
    createdAt: `${addDaysIso(now, -1)}T16:10:00.000Z`,
  });

  // Scenario 3: Child with fever and Penicillin allergy
  pushPatient({
    id: DEMO_FIXTURE_IDS.childAllergy,
    fullName: 'Aarav Deshmukh',
    dob: `${year - 6}-03-14`,
    gender: 'MALE',
    mobile: '9000001055',
    address: '204 Sahyadri Enclave, Kothrud, Pune',
    abhaNumber: fakeAbha(5),
    allergies: ['Penicillin'],
    activeProblems: ['Acute Febrile Illness (3 days)'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -30)}T04:45:00.000Z`,
  });

  // Scenario 4: Elderly patient on Warfarin (Aspirin triggers interaction alert)
  pushPatient({
    id: DEMO_FIXTURE_IDS.elderlyWarfarin,
    fullName: 'Vasantrao Kulkarni',
    dob: `${year - 71}-08-22`,
    gender: 'MALE',
    mobile: '9000001056',
    address: '8 Deccan Terrace, Shivajinagar, Pune',
    abhaNumber: fakeAbha(6),
    allergies: [],
    activeProblems: ['Atrial Fibrillation (on Warfarin 5 mg daily)', 'Hypertension'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -44)}T05:10:00.000Z`,
  });

  // Scenario 5A: Antenatal (ANC) patient
  pushPatient({
    id: DEMO_FIXTURE_IDS.ancPatient,
    fullName: 'Sneha Jadhav',
    dob: `${year - 28}-02-19`,
    gender: 'FEMALE',
    mobile: '9000001057',
    address: '302 Kaveri Park, Baner Road, Pune',
    abhaNumber: fakeAbha(7),
    allergies: [],
    activeProblems: ['Antenatal Care — 24 Weeks Primigravida'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -35)}T05:20:00.000Z`,
  });

  // Scenario 5B: Paediatric growth chart patient
  pushPatient({
    id: DEMO_FIXTURE_IDS.paedGrowthPatient,
    fullName: 'Diya Sharma',
    dob: `${year - 4}-09-05`,
    gender: 'FEMALE',
    mobile: '9000001058',
    address: '12 Shantiniketan Lane, Aundh, Pune',
    abhaNumber: fakeAbha(8),
    allergies: [],
    activeProblems: ['Well-child growth & immunisation review'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -28)}T06:40:00.000Z`,
  });

  // Scenario 6, 7 & 8: Billing showcase patient
  pushPatient({
    id: DEMO_FIXTURE_IDS.billingShowcasePatient,
    fullName: 'Prakash Shah',
    dob: `${year - 54}-12-03`,
    gender: 'MALE',
    mobile: '9000001059',
    address: '501 Gulmohar Heights, Wakad, Pune',
    abhaNumber: fakeAbha(9),
    allergies: [],
    activeProblems: ['Post-operative Inpatient Care'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -20)}T04:15:00.000Z`,
  });

  // Scenario 9: Pharmacy compliance showcase patient
  pushPatient({
    id: DEMO_FIXTURE_IDS.pharmacyPatient,
    fullName: 'Meena Nair',
    dob: `${year - 41}-07-11`,
    gender: 'FEMALE',
    mobile: '9000001060',
    address: '19 Lotus Courtyard, Hadapsar, Pune',
    abhaNumber: fakeAbha(10),
    allergies: [],
    activeProblems: ['Community-Acquired Sinusitis'],
    isUnknownEmergency: false,
    createdAt: `${addDaysIso(now, -15)}T07:00:00.000Z`,
  });

  // Fill remaining 210 patients (total 220; index 40 is dedicated unassigned Break-Glass patient!)
  const allergyPool = [['Penicillin'], ['Sulfa'], ['Aspirin'], ['NSAIDs'], []];
  const problemPool = [
    ['Type 2 Diabetes Mellitus'],
    ['Essential Hypertension'],
    ['Mild Persistent Asthma'],
    ['Hypothyroidism'],
    ['Osteoarthritis Knee'],
    ['Iron Deficiency Anaemia'],
    ['Chronic Migraine'],
    [],
  ];

  for (let i = patients.length; i < 220; i++) {
    if (i === 40) {
      // Scenario 10: Unassigned patient for Nurse Break-Glass -> Admin Review
      pushPatient({
        id: DEMO_FIXTURE_IDS.unassignedPatient,
        fullName: 'Farhan Shaikh',
        dob: `${year - 47}-05-18`,
        gender: 'MALE',
        mobile: '9000001140',
        address: '77 Prabhat Colony, Thane West',
        abhaNumber: fakeAbha(41),
        allergies: ['Sulfa'],
        activeProblems: ['Acute Bronchial Asthma — Ward B'],
        isUnknownEmergency: false,
        createdAt: `${addDaysIso(now, -12)}T06:00:00.000Z`,
      });
      continue;
    }

    const isChild = i >= 10 && i < 24; // Guarantee >= 14 children under 12!
    const gender: Patient['gender'] = i % 37 === 0 ? 'OTHER' : i % 2 === 0 ? 'MALE' : 'FEMALE';
    const first =
      gender === 'FEMALE'
        ? firstNamesFemale[i % firstNamesFemale.length]
        : firstNamesMale[i % firstNamesMale.length];
    const last = lastNames[(i * 7 + 3) % lastNames.length];
    const ageYears = isChild ? 1 + (i % 10) : 14 + Math.floor(rand() * 76);
    const birthYear = year - ageYears;
    const birthMonth = String(1 + (i % 12)).padStart(2, '0');
    const birthDay = String(1 + (i % 27)).padStart(2, '0');
    const mobileTail = String(2000 + i).padStart(4, '0');

    pushPatient({
      id: newUuid(),
      fullName: `${first} ${last}`,
      dob: `${birthYear}-${birthMonth}-${birthDay}`,
      gender,
      mobile: `900000${mobileTail}`,
      address: `${10 + (i % 80)} ${localities[i % localities.length]}`,
      abhaNumber: i % 3 === 0 ? fakeAbha(i + 1) : undefined,
      allergies: i % 9 === 0 ? allergyPool[i % allergyPool.length] : [],
      activeProblems: problemPool[i % problemPool.length],
      isUnknownEmergency: false,
      createdAt: `${addDaysIso(now, -44 + (i % 44))}T05:00:00.000Z`,
    });
  }

  // Assign first 35 patients (including Scenario 1–9 fixtures!) to primary doctor & primary nurse.
  // Patient at index 40 (Farhan Shaikh) remains UNASSIGNED for Scenario 10 Break-Glass & unit tests!
  primaryDoctor.assignedPatientIds = patients.slice(0, 35).map((p) => p.id);
  nurseUser.assignedPatientIds = patients.slice(0, 35).map((p) => p.id);
  for (let d = 1; d < doctors.length; d++) {
    const start = (d * 18) % patients.length;
    doctors[d].assignedPatientIds = patients.slice(start, start + 25).map((p) => p.id);
  }

  // Date-effective Indian GST Tax Rules
  const taxRules: TaxRule[] = [
    {
      id: 'tr-consult',
      name: 'OPD / Specialist Consultation (Healthcare Exempt)',
      category: 'CONSULTATION',
      hsnSac: '999312',
      gstRatePercent: 0,
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-lab',
      name: 'Pathology & Radiology Diagnostics (Healthcare Exempt)',
      category: 'LAB',
      hsnSac: '999316',
      gstRatePercent: 0,
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-proc',
      name: 'Therapeutic Clinical Procedures (Healthcare Exempt)',
      category: 'PROCEDURE',
      hsnSac: '999311',
      gstRatePercent: 0,
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-icu',
      name: 'ICU / NICU / CCU Bed Charges (Always Exempt)',
      category: 'ROOM_ICU',
      hsnSac: '999311',
      gstRatePercent: 0,
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-room-exempt',
      name: 'Non-ICU Room Rent ≤ ₹5,000/day (Exempt)',
      category: 'ROOM_NON_ICU',
      hsnSac: '999311',
      gstRatePercent: 0,
      maxUnitRateInclusive: 5000,
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-room-5',
      name: 'Non-ICU Room Rent > ₹5,000/day (5% GST No ITC — Separate INV-RM)',
      category: 'ROOM_NON_ICU',
      hsnSac: '999311',
      gstRatePercent: 5,
      minUnitRateExclusive: 5000,
      separateInvoiceSeries: 'INV-RM',
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-cosmetic-18',
      name: 'Cosmetic / Aesthetic Procedure (18% GST)',
      category: 'COSMETIC_PROCEDURE',
      hsnSac: '999729',
      gstRatePercent: 18,
      requiresAestheticFlag: true,
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-pharmacy-5',
      name: 'Retail Pharmacy Formulations (5% GST — Separate INV-PH)',
      category: 'PHARMACY',
      hsnSac: '3004',
      gstRatePercent: 5,
      separateInvoiceSeries: 'INV-PH',
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
    {
      id: 'tr-canteen-5',
      name: 'Hospital Canteen & Attendant Meals (5% GST — Separate INV-CN)',
      category: 'CANTEEN',
      hsnSac: '996331',
      gstRatePercent: 5,
      separateInvoiceSeries: 'INV-CN',
      validFrom: '2022-07-18',
      validTo: '2030-12-31',
      isSynthetic: true,
    },
  ];

  // 90 Tariff items (including 6 room categories with Rs 8,000 Deluxe Suite & ICU)
  const coreTariffs: Omit<TariffItem, 'id' | 'isSynthetic'>[] = [
    { code: 'CON-001', name: 'General Medicine OPD Consultation', category: 'CONSULTATION', hsnSac: '999312', baseRate: 600, unit: 'PER_VISIT', active: true },
    { code: 'CON-002', name: 'Paediatrics OPD Consultation', category: 'CONSULTATION', hsnSac: '999312', baseRate: 650, unit: 'PER_VISIT', active: true },
    { code: 'CON-003', name: 'Gynaecology & ANC Consultation', category: 'CONSULTATION', hsnSac: '999312', baseRate: 700, unit: 'PER_VISIT', active: true },
    { code: 'CON-004', name: 'Cardiology Specialist Consultation', category: 'CONSULTATION', hsnSac: '999312', baseRate: 900, unit: 'PER_VISIT', active: true },
    { code: 'CON-005', name: 'Dental Consultation & Charting', category: 'CONSULTATION', hsnSac: '999312', baseRate: 500, unit: 'PER_VISIT', active: true },
    { code: 'CON-006', name: 'Orthopaedics Consultation', category: 'CONSULTATION', hsnSac: '999312', baseRate: 750, unit: 'PER_VISIT', active: true },
    // 6 Room Categories
    { code: 'RM-001', name: 'General Ward Bed (Non-ICU)', category: 'ROOM_NON_ICU', hsnSac: '999311', baseRate: 1200, unit: 'PER_DAY', active: true },
    { code: 'RM-002', name: 'Twin Sharing Room (Non-ICU)', category: 'ROOM_NON_ICU', hsnSac: '999311', baseRate: 2800, unit: 'PER_DAY', active: true },
    { code: 'RM-003', name: 'Single Private Room (Non-ICU)', category: 'ROOM_NON_ICU', hsnSac: '999311', baseRate: 4500, unit: 'PER_DAY', active: true },
    { code: 'RM-004', name: 'Deluxe Suite Room (Non-ICU > ₹5,000)', category: 'ROOM_NON_ICU', hsnSac: '999311', baseRate: 8000, unit: 'PER_DAY', active: true },
    { code: 'RM-005', name: 'Intensive Care Unit (ICU) Bed', category: 'ROOM_ICU', hsnSac: '999311', baseRate: 9500, unit: 'PER_DAY', active: true },
    { code: 'RM-006', name: 'Neonatal ICU (NICU) Bed', category: 'ROOM_ICU', hsnSac: '999311', baseRate: 7500, unit: 'PER_DAY', active: true },
    // Cosmetic / Reconstructive Procedures
    { code: 'COS-001', name: 'Rhinoplasty (Specify Aesthetic vs Therapeutic)', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', baseRate: 28000, unit: 'PER_UNIT', active: true },
    { code: 'COS-002', name: 'Laser Skin Resurfacing (Specify Intent)', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', baseRate: 12000, unit: 'PER_UNIT', active: true },
    { code: 'COS-003', name: 'Scar Revision Plastic Surgery (Specify Intent)', category: 'COSMETIC_PROCEDURE', hsnSac: '999729', baseRate: 18500, unit: 'PER_UNIT', active: true },
    // Canteen
    { code: 'CAN-001', name: 'Attendant Veg Thali Meal', category: 'CANTEEN', hsnSac: '996331', baseRate: 180, unit: 'PER_UNIT', active: true },
    { code: 'CAN-002', name: 'Canteen Breakfast Combo', category: 'CANTEEN', hsnSac: '996331', baseRate: 120, unit: 'PER_UNIT', active: true },
    { code: 'CAN-003', name: 'Fresh Fruit Bowl & Tea', category: 'CANTEEN', hsnSac: '996331', baseRate: 90, unit: 'PER_UNIT', active: true },
    // Core Diagnostics & Procedures
    { code: 'LAB-001', name: 'Complete Blood Count (CBC)', category: 'LAB', hsnSac: '999316', baseRate: 350, unit: 'PER_UNIT', active: true },
    { code: 'LAB-002', name: 'HbA1c (Glycosylated Haemoglobin)', category: 'LAB', hsnSac: '999316', baseRate: 550, unit: 'PER_UNIT', active: true },
    { code: 'LAB-003', name: 'Lipid Profile Fasting', category: 'LAB', hsnSac: '999316', baseRate: 750, unit: 'PER_UNIT', active: true },
    { code: 'LAB-004', name: 'Liver Function Test (LFT)', category: 'LAB', hsnSac: '999316', baseRate: 800, unit: 'PER_UNIT', active: true },
    { code: 'LAB-005', name: 'Kidney Function Test (KFT / RFT)', category: 'LAB', hsnSac: '999316', baseRate: 700, unit: 'PER_UNIT', active: true },
    { code: 'LAB-006', name: 'Thyroid Profile (T3, T4, TSH)', category: 'LAB', hsnSac: '999316', baseRate: 650, unit: 'PER_UNIT', active: true },
    { code: 'LAB-007', name: '12-Lead ECG with Reporting', category: 'PROCEDURE', hsnSac: '999311', baseRate: 400, unit: 'PER_UNIT', active: true },
    { code: 'LAB-008', name: '2D Echocardiography', category: 'PROCEDURE', hsnSac: '999311', baseRate: 2400, unit: 'PER_UNIT', active: true },
    { code: 'LAB-009', name: 'Obstetric Ultrasound (ANC Scan)', category: 'LAB', hsnSac: '999316', baseRate: 1600, unit: 'PER_UNIT', active: true },
    { code: 'LAB-010', name: 'Digital Chest X-Ray (PA View)', category: 'LAB', hsnSac: '999316', baseRate: 550, unit: 'PER_UNIT', active: true },
    { code: 'PRC-001', name: 'Wound Dressing & Sterile Suturing', category: 'PROCEDURE', hsnSac: '999311', baseRate: 900, unit: 'PER_UNIT', active: true },
    { code: 'PRC-002', name: 'Nebulisation Therapy Session', category: 'PROCEDURE', hsnSac: '999311', baseRate: 250, unit: 'PER_UNIT', active: true },
  ];

  const tariffs: TariffItem[] = coreTariffs.map((t) => ({
    ...t,
    id: newUuid(),
    isSynthetic: true,
  }));

  const extraDiagNames = [
    'Serum Electrolytes', 'Dengue NS1 Antigen', 'Malaria Rapid Card', 'Urine Routine & Microscopy',
    'Vitamin D3 Total', 'Vitamin B12 Assay', 'Serum Ferritin', 'C-Reactive Protein (CRP)',
    'PT / INR Coagulation Panel', 'Blood Culture & Sensitivity', 'Sputum AFB Smear',
    'Fasting Blood Glucose', 'Post-Prandial Blood Glucose', 'ESR Automated',
    'Dental Scaling & Polishing', 'Composite Tooth Restoration', 'Root Canal Treatment (Single)',
    'Plaster Cast Application', 'IV Cannulation & Fluid Infusion', 'Spirometry Lung Function',
  ];
  while (tariffs.length < 90) {
    const idx = tariffs.length - coreTariffs.length;
    const baseName = extraDiagNames[idx % extraDiagNames.length];
    const isProc = idx % 3 === 0;
    tariffs.push({
      id: newUuid(),
      code: `${isProc ? 'PRC' : 'LAB'}-${String(100 + idx)}`,
      name: idx >= extraDiagNames.length ? `${baseName} (Panel ${Math.floor(idx / extraDiagNames.length) + 1})` : baseName,
      category: isProc ? 'PROCEDURE' : 'LAB',
      hsnSac: isProc ? '999311' : '999316',
      baseRate: 250 + (idx % 12) * 150,
      unit: 'PER_UNIT',
      active: true,
      isSynthetic: true,
    });
  }

  // 160 Synthetic Drugs with fictional brand names, real generic names, and 1–4 batches each
  const drugCatalog: {
    id?: string;
    genericName: string;
    brandName: string;
    strength: string;
    form: string;
    schedule: DrugSchedule;
    allergyGroup: string;
    mrp: number;
    customBatches?: { batchNumber: string; offsetDays: number; qty: number }[];
  }[] = [
    {
      id: 'drug-scen-fefo',
      genericName: 'Paracetamol',
      brandName: 'FefoMol',
      strength: '650 mg',
      form: 'Tab',
      schedule: 'OTC',
      allergyGroup: 'None',
      mrp: 3.5,
      customBatches: [
        { batchNumber: 'FM-EXP-OLD', offsetDays: -12, qty: 25 },
        { batchNumber: 'FM-SOON-5D', offsetDays: 5, qty: 4 },
        { batchNumber: 'FM-FRESH-180D', offsetDays: 180, qty: 60 },
      ],
    },
    {
      id: 'drug-scen-expired',
      genericName: 'Cetirizine',
      brandName: 'ExpiCare',
      strength: '10 mg',
      form: 'Tab',
      schedule: 'OTC',
      allergyGroup: 'None',
      mrp: 4,
      customBatches: [{ batchNumber: 'EC-EXPIRED-10D', offsetDays: -10, qty: 30 }],
    },
    {
      id: 'drug-scen-sch-h',
      genericName: 'Amoxicillin + Clavulanate',
      brandName: 'Caremox',
      strength: '625 mg',
      form: 'Tab',
      schedule: 'H',
      allergyGroup: 'Penicillin',
      mrp: 22,
      customBatches: [
        { batchNumber: 'CM-20D', offsetDays: 20, qty: 18 },
        { batchNumber: 'CM-240D', offsetDays: 240, qty: 80 },
      ],
    },
    {
      id: 'drug-scen-sch-h1',
      genericName: 'Azithromycin',
      brandName: 'SunriseAz',
      strength: '500 mg',
      form: 'Tab',
      schedule: 'H1',
      allergyGroup: 'Macrolide',
      mrp: 26,
      customBatches: [
        { batchNumber: 'SA-25D', offsetDays: 25, qty: 24 },
        { batchNumber: 'SA-300D', offsetDays: 300, qty: 90 },
      ],
    },
    {
      id: 'drug-scen-sch-x',
      genericName: 'Morphine Sulfate',
      brandName: 'MorphCare',
      strength: '10 mg',
      form: 'Tab',
      schedule: 'X',
      allergyGroup: 'Opioid',
      mrp: 45,
      customBatches: [{ batchNumber: 'MC-VAULT-1', offsetDays: 200, qty: 20 }],
    },
    { genericName: 'Warfarin', brandName: 'Vascofin', strength: '5 mg', form: 'Tab', schedule: 'H', allergyGroup: 'Anticoagulant', mrp: 8 },
    { genericName: 'Aspirin', brandName: 'CardioSpirin', strength: '75 mg', form: 'Tab', schedule: 'OTC', allergyGroup: 'Aspirin', mrp: 2.5 },
    { genericName: 'Pantoprazole', brandName: 'SunPanto', strength: '40 mg', form: 'Tab', schedule: 'H', allergyGroup: 'PPI', mrp: 9.5 },
    { genericName: 'Cefixime', brandName: 'CareCef', strength: '200 mg', form: 'Tab', schedule: 'H1', allergyGroup: 'Cephalosporin', mrp: 18 },
    { genericName: 'Alprazolam', brandName: 'CalmDemo', strength: '0.25 mg', form: 'Tab', schedule: 'H1', allergyGroup: 'Benzodiazepine', mrp: 6 },
    { genericName: 'Metformin', brandName: 'GlucoSun', strength: '500 mg', form: 'Tab', schedule: 'H', allergyGroup: 'Biguanide', mrp: 4.5 },
    { genericName: 'Amlodipine', brandName: 'PressCare', strength: '5 mg', form: 'Tab', schedule: 'H', allergyGroup: 'CCB', mrp: 5.5 },
    { genericName: 'Atorvastatin', brandName: 'LipiSun', strength: '20 mg', form: 'Tab', schedule: 'H', allergyGroup: 'Statin', mrp: 14 },
    { genericName: 'Ibuprofen', brandName: 'PainEase', strength: '400 mg', form: 'Tab', schedule: 'OTC', allergyGroup: 'NSAIDs', mrp: 3 },
    { genericName: 'Sulfamethoxazole + Trimethoprim', brandName: 'SulfaDemo', strength: '800/160 mg', form: 'Tab', schedule: 'H', allergyGroup: 'Sulfa', mrp: 7 },
    { genericName: 'Ferrous Ascorbate + Folic Acid', brandName: 'HemoSun', strength: '100 mg', form: 'Tab', schedule: 'OTC', allergyGroup: 'None', mrp: 12 },
    { genericName: 'Calcium Carbonate + Vitamin D3', brandName: 'OsteoCare', strength: '500 mg', form: 'Tab', schedule: 'OTC', allergyGroup: 'None', mrp: 10 },
    { genericName: 'Salbutamol', brandName: 'BreathSun', strength: '100 mcg', form: 'Inhaler', schedule: 'H', allergyGroup: 'None', mrp: 145 },
    { genericName: 'Levofloxacin', brandName: 'QuinoCare', strength: '500 mg', form: 'Tab', schedule: 'H1', allergyGroup: 'Fluoroquinolone', mrp: 19 },
    { genericName: 'Ketamine Hydrochloride', brandName: 'KetaDemo', strength: '50 mg/ml', form: 'Inj', schedule: 'X', allergyGroup: 'None', mrp: 110 },
  ];

  const extraGenerics: [string, string, string, DrugSchedule, string][] = [
    ['Telmisartan', 'TelmiSun', '40 mg', 'H', 'None'],
    ['Losartan', 'LosarCare', '50 mg', 'H', 'None'],
    ['Glimepiride', 'GlimSun', '2 mg', 'H', 'Sulfa'],
    ['Omeprazole', 'OmeCare', '20 mg', 'OTC', 'PPI'],
    ['Ondansetron', 'EmesSun', '4 mg', 'H', 'None'],
    ['Montelukast', 'MonteCare', '10 mg', 'H', 'None'],
    ['Fexofenadine', 'FexoSun', '120 mg', 'OTC', 'None'],
    ['Diclofenac', 'DicloCare', '50 mg', 'H', 'NSAIDs'],
    ['Clopidogrel', 'ClopiSun', '75 mg', 'H', 'None'],
    ['Rosuvastatin', 'RosuCare', '10 mg', 'H', 'Statin'],
    ['Levothyroxine', 'ThyroSun', '50 mcg', 'H', 'None'],
    ['Ciprofloxacin', 'CiproCare', '500 mg', 'H1', 'Fluoroquinolone'],
    ['Doxycycline', 'DoxySun', '100 mg', 'H', 'Tetracycline'],
    ['Metronidazole', 'MetroCare', '400 mg', 'H', 'None'],
    ['Oral Rehydration Salts', 'HydraSun', '21.8 g', 'OTC', 'None'],
    ['Domperidone', 'DomCare', '10 mg', 'H', 'None'],
    ['Amoxicillin', 'AmoxiSun', '500 mg', 'H', 'Penicillin'],
    ['Prednisolone', 'PredCare', '10 mg', 'H', 'Steroid'],
    ['Furosemide', 'FuroSun', '40 mg', 'H', 'Sulfa'],
    ['Tramadol', 'TramaCare', '50 mg', 'H1', 'Opioid'],
  ];

  const drugs: Drug[] = [];
  const expiryPresets = [-10, 5, 20, 48, 78, 160, 290, 420];

  for (let i = 0; i < 160; i++) {
    let base = drugCatalog[i];
    if (!base) {
      const idx = i - drugCatalog.length;
      const [gen, brand, str, sch, allergy] = extraGenerics[idx % extraGenerics.length];
      const suffix = Math.floor(idx / extraGenerics.length) + 1;
      base = {
        genericName: gen,
        brandName: suffix === 1 ? brand : `${brand}-${suffix}`,
        strength: str,
        form: idx % 7 === 0 ? 'Syrup' : idx % 11 === 0 ? 'Cap' : 'Tab',
        schedule: sch,
        allergyGroup: allergy,
        mrp: Number((4 + (idx % 20) * 2.5).toFixed(2)),
      };
    }

    const drugId = base.id ?? newUuid();
    let batches: DrugBatch[];
    if (base.customBatches) {
      batches = base.customBatches.map((cb) => ({
        id: newUuid(),
        drugId,
        batchNumber: cb.batchNumber,
        expiryDate: addDaysIso(now, cb.offsetDays),
        quantityAvailable: cb.qty,
        mrp: base.mrp,
      }));
    } else {
      const batchCount = 1 + (i % 4); // 1–4 batches each
      batches = [];
      for (let b = 0; b < batchCount; b++) {
        const offset =
          b === 0 && i % 11 === 0
            ? expiryPresets[i % 5]
            : 60 + ((i * 19 + b * 75) % 360);
        batches.push({
          id: newUuid(),
          drugId,
          batchNumber: `SCH-${String(i + 1).padStart(3, '0')}-B${b + 1}`,
          expiryDate: addDaysIso(now, offset),
          quantityAvailable: 12 + ((i * 7 + b * 15) % 90),
          mrp: base.mrp,
        });
      }
    }

    drugs.push({
      id: drugId,
      genericName: base.genericName,
      brandName: base.brandName,
      strength: base.strength,
      form: base.form,
      schedule: base.schedule,
      hsnSac: '3004',
      gstRatePercent: 5,
      allergyGroup: base.allergyGroup,
      batches,
      isSynthetic: true,
    });
  }

  // 45 days of synthetic visits, vitals, clinical notes, prescriptions, invoices & payments
  const appointments: Appointment[] = [];
  const vitals: VitalsRecord[] = [];
  const clinicalNotes: ClinicalNote[] = [];
  const prescriptions: Prescription[] = [];
  const invoices: Invoice[] = [];
  const payments: PaymentRecord[] = [];
  const h1Register: ScheduleH1Entry[] = [];
  const breakGlassGrants: BreakGlassGrant[] = [];
  const auditLogs: AuditLogEntry[] = [];

  const invoiceCounters: Record<string, number> = {
    'INV-HC': 0,
    'INV-RM': 0,
    'INV-PH': 0,
    'INV-CN': 0,
    CRN: 0,
    DBN: 0,
  };

  const nextInvoiceNo = (series: string) => {
    invoiceCounters[series] = (invoiceCounters[series] ?? 0) + 1;
    return `${series}-${year}-${String(invoiceCounters[series]).padStart(5, '0')}`;
  };

  const diagnosesPool = [
    'Acute Viral Upper Respiratory Infection',
    'Essential Hypertension',
    'Type 2 Diabetes Mellitus (Follow-up)',
    'Acute Gastroenteritis',
    'Iron Deficiency Anaemia',
    'Dental Caries (Tooth 36)',
    'Antenatal Routine Checkup (24 Weeks)',
    'Lumbar Spondylosis',
    'Seasonal Allergic Rhinitis',
    'Acute Sinusitis',
  ];

  // Seed Scenario 4 Warfarin prior prescription so Aspirin triggers interaction alert
  const warfarinDrug = drugs.find((d) => d.genericName === 'Warfarin')!;
  prescriptions.push({
    id: 'rx-scen-warfarin',
    visitId: 'visit-scen-warfarin',
    patientId: DEMO_FIXTURE_IDS.elderlyWarfarin,
    doctorId: primaryDoctor.id,
    doctorName: primaryDoctor.fullName,
    doctorRegNo: primaryDoctor.registrationNumber!,
    createdAt: `${addDaysIso(now, -14)}T05:30:00.000Z`,
    signed: true,
    items: [
      {
        drugId: warfarinDrug.id,
        genericName: warfarinDrug.genericName,
        brandName: warfarinDrug.brandName,
        strength: warfarinDrug.strength,
        route: 'Oral',
        dose: '1 tablet',
        frequency: 'AT_BEDTIME',
        mealRelation: 'AFTER_FOOD',
        durationDays: 30,
        prescribedQuantity: 30,
        dispensedQuantity: 30,
      },
    ],
    warningsAcknowledged: [],
    isSynthetic: true,
  });

  // Seed Scenario 9 signed prescriptions for Meena Nair (Schedule H Caremox & Schedule H1 SunriseAz)
  const schHDrug = drugs.find((d) => d.id === 'drug-scen-sch-h')!;
  const schH1Drug = drugs.find((d) => d.id === 'drug-scen-sch-h1')!;
  prescriptions.push({
    id: 'rx-scen-pharmacy-verified',
    visitId: 'visit-scen-pharmacy',
    patientId: DEMO_FIXTURE_IDS.pharmacyPatient,
    doctorId: primaryDoctor.id,
    doctorName: primaryDoctor.fullName,
    doctorRegNo: primaryDoctor.registrationNumber!,
    createdAt: `${addDaysIso(now, 0)}T04:10:00.000Z`,
    signed: true,
    items: [
      {
        drugId: schHDrug.id,
        genericName: schHDrug.genericName,
        brandName: schHDrug.brandName,
        strength: schHDrug.strength,
        route: 'Oral',
        dose: '1 tablet',
        frequency: 'TWICE_DAILY',
        mealRelation: 'AFTER_FOOD',
        durationDays: 5,
        prescribedQuantity: 10,
        dispensedQuantity: 0,
      },
      {
        drugId: schH1Drug.id,
        genericName: schH1Drug.genericName,
        brandName: schH1Drug.brandName,
        strength: schH1Drug.strength,
        route: 'Oral',
        dose: '1 tablet',
        frequency: 'ONCE_DAILY',
        mealRelation: 'AFTER_FOOD',
        durationDays: 6,
        prescribedQuantity: 6,
        dispensedQuantity: 0,
      },
    ],
    warningsAcknowledged: [],
    isSynthetic: true,
  });

  // Seed Scenario 8: A 5% GST pharmacy invoice ready for Credit Note testing (grand total ₹525.00 = ₹500 + ₹12.50 CGST + ₹12.50 SGST)
  const [creditableDraft] = buildSplitInvoiceDrafts(
    [
      {
        drugId: drugs[0].id,
        description: 'FefoMol (Paracetamol 650 mg) + Caremox Course',
        category: 'PHARMACY',
        hsnSac: '3004',
        quantity: 20,
        unitRate: 25,
      },
    ],
    taxRules,
    0,
    now.toISOString()
  );
  const creditableInv = finalizeImmutableInvoice({
    draft: creditableDraft,
    invoiceNumber: nextInvoiceNo('INV-PH'),
    patientId: DEMO_FIXTURE_IDS.billingShowcasePatient,
    createdByUserId: billingUser.id,
    issuedAt: `${addDaysIso(now, 0)}T07:30:00.000Z`,
  });
  // Keep stable fixture ID while preserving deep freeze
  const stableCreditableInv = Object.freeze({
    ...creditableInv,
    id: DEMO_FIXTURE_IDS.creditableInvoice,
  });
  invoices.push(stableCreditableInv);

  // 45 days of historical visits + today's morning-rush queue (12 waiting + 4 in consultation + 4 completed)
  for (let dayOffset = -44; dayOffset <= 0; dayOffset++) {
    const dateStr = addDaysIso(now, dayOffset);
    const isToday = dayOffset === 0;
    const visitsToday = isToday ? 20 : 4;
    const tokenPerDoc: Record<string, number> = {};

    for (let v = 0; v < visitsToday; v++) {
      const doc =
        isToday && v < 6
          ? primaryDoctor
          : doctors[(v + Math.abs(dayOffset)) % Math.min(6, doctors.length)];
      const pat = patients[(v + Math.abs(dayOffset) * 3) % 35];
      tokenPerDoc[doc.id] = (tokenPerDoc[doc.id] ?? 0) + 1;

      const baseTime = new Date(`${dateStr}T03:45:00.000Z`);
      const arrivalMs = baseTime.getTime() + v * 12 * 60000;
      const waitMins = 10 + Math.floor(rand() * 25); // Realistic 10–35 min wait
      const isWaitingToday = isToday && v >= 8; // 12 waiting tokens across doctors!
      const isInConsultToday = isToday && v >= 4 && v < 8;

      const apptId = newUuid();
      appointments.push({
        id: apptId,
        patientId: pat.id,
        doctorId: doc.id,
        date: dateStr,
        slotTime: `${String(9 + Math.floor(v / 4)).padStart(2, '0')}:${v % 2 === 0 ? '00' : '30'}`,
        isWalkIn: v % 3 === 0,
        tokenNumber: tokenPerDoc[doc.id],
        status: isWaitingToday ? 'WAITING' : isInConsultToday ? 'IN_CONSULTATION' : 'COMPLETED',
        arrivalTime: new Date(arrivalMs).toISOString(),
        scheduledTime: new Date(arrivalMs + 5 * 60000).toISOString(),
        consultantStartTime: isWaitingToday
          ? undefined
          : new Date(arrivalMs + waitMins * 60000).toISOString(),
        completedTime:
          isWaitingToday || isInConsultToday
            ? undefined
            : new Date(arrivalMs + (waitMins + 14) * 60000).toISOString(),
        isSynthetic: true,
      });

      vitals.push({
        id: newUuid(),
        visitId: apptId,
        patientId: pat.id,
        recordedByUserId: nurseUser.id,
        recordedAt: new Date(arrivalMs + 4 * 60000).toISOString(),
        bpSystolic: 114 + (v % 4) * 8,
        bpDiastolic: 74 + (v % 3) * 4,
        pulseBpm: 72 + (v % 5) * 4,
        tempCelsius: Number((36.6 + (v % 3) * 0.4).toFixed(1)),
        spo2Percent: 97 + (v % 3),
        weightKg: 54 + (v % 22),
        heightCm: 160 + (v % 16),
        isSynthetic: true,
      });

      if (!isWaitingToday) {
        const diag = diagnosesPool[(v + Math.abs(dayOffset)) % diagnosesPool.length];
        clinicalNotes.push({
          id: newUuid(),
          visitId: apptId,
          patientId: pat.id,
          doctorId: doc.id,
          versions: Object.freeze([
            Object.freeze({
              version: 1,
              signedAt: new Date(arrivalMs + (waitMins + 10) * 60000).toISOString(),
              signedByUserId: doc.id,
              specialty: doc.specialty ?? 'GENERAL_MEDICINE',
              chiefComplaint: 'OPD consultation for ongoing symptoms (synthetic demo note)',
              examination: 'Conscious, oriented, vitals recorded at triage.',
              diagnosis: diag,
              plan: 'Oral medication, hydration, and follow-up in 7 days.',
              specialtyData: {},
            }),
          ]),
          isSynthetic: true,
        });

        if (v < 2) {
          const rxDrug = drugs[0];
          prescriptions.push({
            id: newUuid(),
            visitId: apptId,
            patientId: pat.id,
            doctorId: doc.id,
            doctorName: doc.fullName,
            doctorRegNo: doc.registrationNumber!,
            createdAt: new Date(arrivalMs + (waitMins + 12) * 60000).toISOString(),
            signed: true,
            items: [
              {
                drugId: rxDrug.id,
                genericName: rxDrug.genericName,
                brandName: rxDrug.brandName,
                strength: rxDrug.strength,
                route: 'Oral',
                dose: '1 tablet',
                frequency: 'TWICE_DAILY',
                mealRelation: 'AFTER_FOOD',
                durationDays: 5,
                prescribedQuantity: 10,
                dispensedQuantity: 10,
              },
            ],
            warningsAcknowledged: [],
            isSynthetic: true,
          });
        }

        // Generate GST invoices for completed visits
        const billLines = [
          {
            tariffId: tariffs[0].id,
            description: tariffs[0].name,
            category: tariffs[0].category,
            hsnSac: tariffs[0].hsnSac,
            quantity: 1,
            unitRate: tariffs[0].baseRate,
          },
          {
            tariffId: tariffs[18].id,
            description: tariffs[18].name,
            category: tariffs[18].category,
            hsnSac: tariffs[18].hsnSac,
            quantity: 1,
            unitRate: tariffs[18].baseRate,
          },
        ];
        if (Math.abs(dayOffset) % 5 === 0 && v === 0) {
          // Include Rs 8,000 Deluxe Suite (5% INV-RM) and Canteen (5% INV-CN)
          billLines.push({
            tariffId: tariffs[9].id,
            description: tariffs[9].name,
            category: tariffs[9].category,
            hsnSac: tariffs[9].hsnSac,
            quantity: 1,
            unitRate: tariffs[9].baseRate,
          });
          billLines.push({
            tariffId: tariffs[15].id,
            description: tariffs[15].name,
            category: tariffs[15].category,
            hsnSac: tariffs[15].hsnSac,
            quantity: 2,
            unitRate: tariffs[15].baseRate,
          });
        }

        const drafts = buildSplitInvoiceDrafts(billLines, taxRules, 0, `${dateStr}T06:00:00.000Z`);
        for (const d of drafts) {
          const inv = finalizeImmutableInvoice({
            draft: d,
            invoiceNumber: nextInvoiceNo(d.series),
            patientId: pat.id,
            visitId: apptId,
            createdByUserId: billingUser.id,
            issuedAt: new Date(arrivalMs + (waitMins + 18) * 60000).toISOString(),
          });
          invoices.unshift(inv);
          payments.unshift({
            id: newUuid(),
            invoiceId: inv.id,
            patientId: pat.id,
            amount: inv.grandTotal,
            mode: v % 2 === 0 ? 'UPI' : 'CASH',
            shift: v % 3 === 0 ? 'MORNING' : v % 3 === 1 ? 'EVENING' : 'NIGHT',
            receivedAt: inv.issuedAt,
            receivedByUserId: billingUser.id,
            isSynthetic: true,
          });
        }
      }
    }
  }
  invoices.sort((a, b) => b.issuedAt.localeCompare(a.issuedAt));
  // Ensure Scenario 8 creditable invoice is always near the top of recent invoices
  const scenIdx = invoices.findIndex((i) => i.id === DEMO_FIXTURE_IDS.creditableInvoice);
  if (scenIdx > 0) {
    const [scenInv] = invoices.splice(scenIdx, 1);
    invoices.unshift(scenInv);
  }

  // Seed one historical Schedule H1 register entry
  h1Register.push({
    id: newUuid(),
    dispensedAt: `${addDaysIso(now, -2)}T06:45:00.000Z`,
    invoiceNumber: nextInvoiceNo('INV-PH'),
    prescriberName: primaryDoctor.fullName,
    prescriberRegNo: primaryDoctor.registrationNumber!,
    patientName: patients[0].fullName,
    patientAddress: patients[0].address,
    drugName: 'SunriseAz (Azithromycin 500 mg)',
    batchNumber: 'SA-300D',
    quantity: 3,
    dispensedByUserId: pharmacistUser.id,
    isSynthetic: true,
  });

  // Seed 2 Break-Glass grants: 1 historical reviewed, 1 pending Admin review
  const bgPat = patients[40];
  breakGlassGrants.push(
    {
      id: 'bg-seed-pending',
      userId: nurseUser.id,
      userName: nurseUser.fullName,
      role: 'NURSE',
      patientId: bgPat.id,
      patientUhid: bgPat.uhid,
      reason: 'Emergency wheezing & SpO2 drop in waiting lobby while primary ward nurse was on break',
      grantedAt: `${addDaysIso(now, -1)}T09:15:00.000Z`,
      expiresAt: `${addDaysIso(now, -1)}T09:45:00.000Z`,
      isSynthetic: true,
    },
    {
      id: 'bg-seed-reviewed',
      userId: primaryDoctor.id,
      userName: primaryDoctor.fullName,
      role: 'DOCTOR',
      patientId: patients[45].id,
      patientUhid: patients[45].uhid,
      reason: 'Cross-coverage emergency ECG review during cardiology consultant OT procedure',
      grantedAt: `${addDaysIso(now, -4)}T11:00:00.000Z`,
      expiresAt: `${addDaysIso(now, -4)}T11:30:00.000Z`,
      reviewedAt: `${addDaysIso(now, -4)}T14:20:00.000Z`,
      reviewedByUserId: adminUser.id,
      reviewedByName: adminUser.fullName,
      reviewerNote: 'Verified against OT cross-cover roster; clinically justified.',
      isSynthetic: true,
    }
  );

  // Seed ~40 realistic PII-safe audit log entries (including Break-Glass, OTP override, merge, exports, reads, writes)
  const auditTemplates: {
    user: UserAccount;
    action: AuditLogEntry['action'];
    patient?: Patient;
    recordType: string;
    recordId: string;
    reason: string;
    offsetHours: number;
  }[] = [
    {
      user: nurseUser,
      action: 'BREAK_GLASS',
      patient: bgPat,
      recordType: 'PATIENT_ACCESS',
      recordId: bgPat.id,
      reason: 'Emergency wheezing & SpO2 drop in waiting lobby while primary ward nurse was on break',
      offsetHours: -22,
    },
    {
      user: billingUser,
      action: 'AUTH',
      recordType: 'SUPERVISOR_OTP_VERIFIED',
      recordId: 'otp-seed-01',
      reason: 'Supervisor OTP verified for 15% senior citizen bill discount',
      offsetHours: -18,
    },
    {
      user: adminUser,
      action: 'WRITE',
      patient: patients[45],
      recordType: 'BREAK_GLASS_REVIEW',
      recordId: 'bg-seed-reviewed',
      reason: 'Verified against OT cross-cover roster; clinically justified.',
      offsetHours: -90,
    },
    {
      user: adminUser,
      action: 'EXPORT',
      recordType: 'AUDIT_LOG_CSV',
      recordId: 'rows:38',
      reason: 'Monthly compliance audit ledger export (CSV)',
      offsetHours: -72,
    },
    {
      user: pharmacistUser,
      action: 'WRITE',
      patient: patients[0],
      recordType: 'PHARMACY_DISPENSE',
      recordId: h1Register[0].invoiceNumber,
      reason: 'FEFO dispensed 3 of SunriseAz (Schedule H1)',
      offsetHours: -48,
    },
  ];

  for (let i = 0; i < 36; i++) {
    const actor = [frontDeskUser, primaryDoctor, nurseUser, billingUser, pharmacistUser, adminUser][i % 6];
    const pat = patients[i % 20];
    auditTemplates.push({
      user: actor,
      action: i % 3 === 0 ? 'READ' : 'WRITE',
      patient: pat,
      recordType:
        actor.role === 'FRONT_DESK'
          ? 'APPOINTMENT'
          : actor.role === 'DOCTOR'
            ? 'CLINICAL_NOTE'
            : actor.role === 'NURSE'
              ? 'VITALS'
              : actor.role === 'BILLING'
                ? 'INVOICE'
                : actor.role === 'PHARMACIST'
                  ? 'PHARMACY_DISPENSE'
                  : 'MASTER_CONFIG',
      recordId: `rec-demo-${String(i + 1).padStart(3, '0')}`,
      reason: `Routine synthetic ${actor.role.toLowerCase()} operation #${i + 1}`,
      offsetHours: -(i + 2) * 3,
    });
  }

  for (const t of auditTemplates) {
    auditLogs.push({
      id: newUuid(),
      timestamp: new Date(now.getTime() + t.offsetHours * 3600000).toISOString(),
      userId: t.user.id,
      userName: t.user.fullName,
      role: t.user.role,
      action: t.action,
      patientUhid: t.patient?.uhid,
      recordType: t.recordType,
      recordId: t.recordId,
      reason: t.reason,
      sessionId: `sess-demo-${t.user.role.toLowerCase()}`,
      deviceInfo: 'Browser · Desktop',
      ipAddress: 'demo-local',
      isSynthetic: true,
    });
  }
  auditLogs.sort((a, b) => b.timestamp.localeCompare(a.timestamp));

  return {
    users,
    patients,
    appointments,
    vitals,
    clinicalNotes,
    prescriptions,
    tariffs,
    taxRules,
    invoices,
    payments,
    drugs,
    h1Register,
    breakGlassGrants,
    auditLogs,
    invoiceCounters,
    uhidSequence: uhidSeq,
    unknownCounter: 1,
    lastResetAt: now.toISOString(),
  };
}
