import type { DuplicateMatch, Patient } from '../types/hmis';

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

// Luhn mod-10 check digit over YYYY + 6-digit sequence
export function computeCheckDigit(digits: string): number {
  let sum = 0;
  let shouldDouble = true;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (shouldDouble) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    shouldDouble = !shouldDouble;
  }
  return (10 - (sum % 10)) % 10;
}

export function generateUhid(year: number, sequence: number): string {
  const padded = String(sequence).padStart(6, '0');
  const check = computeCheckDigit(`${year}${padded}`);
  return `SCH-${year}-${padded}-${check}`;
}

export function isValidUhid(uhid: string): boolean {
  const m = /^SCH-(\d{4})-(\d{6})-(\d)$/.exec(uhid);
  if (!m) return false;
  return computeCheckDigit(`${m[1]}${m[2]}`) === Number(m[3]);
}

export function isValidAbha(abha?: string): boolean {
  if (!abha || !abha.trim()) return true;
  const cleaned = abha.replace(/-/g, '').trim();
  return /^\d{14}$/.test(cleaned);
}

export function maskMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX';
  return `${'X'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
}

// Masks any 10-digit Indian mobile numbers appearing inside free-text audit reasons
export function maskMobilesInText(text?: string): string | undefined {
  if (!text) return text;
  return text.replace(/(?<!\d)(\+91[\s-]?)?([6-9]\d{9})(?!\d)/g, (_m, prefix, digits) => {
    return `${prefix ?? ''}${maskMobile(digits)}`;
  });
}

export async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function classifySearchType(query: string): 'UHID' | 'mobile' | 'name' {
  const trimmed = query.trim();
  if (/^sch-\d{0,4}/i.test(trimmed)) return 'UHID';
  const digitsOnly = trimmed.replace(/[\s-]/g, '');
  if (/^\d{4,12}$/.test(digitsOnly)) return 'mobile';
  return 'name';
}

export function getSafeDeviceInfo(): string {
  if (typeof navigator === 'undefined') return 'Server/Test Runtime';
  const ua = navigator.userAgent || '';
  let browser = 'Browser';
  if (ua.includes('Edg/')) browser = 'Edge';
  else if (ua.includes('Chrome/')) browser = 'Chrome';
  else if (ua.includes('Firefox/')) browser = 'Firefox';
  else if (ua.includes('Safari/')) browser = 'Safari';

  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    'Unknown OS';

  return `${browser} on ${platform}`;
}

export function calculateAgeYears(dob: string): number {
  const birth = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(birth.getTime())) return 0;
  const now = new Date();
  let age = now.getUTCFullYear() - birth.getUTCFullYear();
  const m = now.getUTCMonth() - birth.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < birth.getUTCDate())) {
    age--;
  }
  return Math.max(0, age);
}

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|dr|smt|shri|kumari|master|baby)\b\.?/g, '')
    .replace(/[^a-z\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return dp[m][n];
}

function stringSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 0;
  return 1 - levenshtein(a, b) / maxLen;
}

/**
 * Detects possible duplicate patients while explicitly avoiding false positives on shared
 * family mobile numbers: a matching mobile number alone NEVER flags a duplicate unless
 * the normalized name OR date of birth also matches.
 */
export function detectDuplicates(
  candidate: { fullName: string; dob: string; mobile: string },
  existing: Patient[]
): DuplicateMatch[] {
  const normCand = normalizeName(candidate.fullName);
  const candFirst = normCand.split(' ')[0] ?? '';
  const candMobile = candidate.mobile.replace(/\D/g, '').slice(-10);
  if (!normCand && !candMobile && !candidate.dob) return [];

  const matches: DuplicateMatch[] = [];
  for (const p of existing) {
    if (p.mergedIntoPatientId) continue;

    const normP = normalizeName(p.fullName);
    const pFirst = normP.split(' ')[0] ?? '';
    const fullNameSim = normCand.length >= 3 && normP.length >= 3 ? stringSimilarity(normCand, normP) : 0;
    const firstNameSim = candFirst.length >= 3 && pFirst.length >= 3 ? stringSimilarity(candFirst, pFirst) : 0;

    const strongNameMatch = fullNameSim >= 0.8 && firstNameSim >= 0.72;
    const dobMatch = Boolean(candidate.dob && p.dob && p.dob === candidate.dob);
    const dobMismatch = Boolean(candidate.dob && p.dob && p.dob !== candidate.dob);
    const pMobile = p.mobile.replace(/\D/g, '').slice(-10);
    const mobileMatch = candMobile.length === 10 && pMobile === candMobile;

    // Shared family mobile with neither matching name nor matching DOB must NOT be flagged
    if (mobileMatch && !strongNameMatch && !dobMatch) {
      continue;
    }

    // If both DOBs are known and different, only flag if it's an almost-exact name + same mobile
    if (dobMismatch && !(fullNameSim >= 0.92 && firstNameSim >= 0.88 && mobileMatch)) {
      continue;
    }

    let score = 0;
    const reasons: string[] = [];

    if (strongNameMatch) {
      score += Math.round(fullNameSim * 50);
      reasons.push(`Similar name (${Math.round(fullNameSim * 100)}%)`);
    }
    if (dobMatch) {
      score += 35;
      reasons.push('Exact DOB match');
    }
    if (mobileMatch && (strongNameMatch || dobMatch)) {
      score += 25;
      reasons.push('Same mobile number');
    }

    // Require either strong name match (with matching/blank DOB) or DOB + mobile match
    if (score >= 45 && (strongNameMatch || (dobMatch && mobileMatch))) {
      matches.push({ patient: p, score: Math.min(100, score), reasons });
    }
  }
  return matches.sort((a, b) => b.score - a.score).slice(0, 5);
}
