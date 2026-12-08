import type { FrequencyCode, MealRelation, PrescriptionItem } from '../types/hmis';

export type PrintLang = 'en' | 'hi' | 'mr';

// Patient-facing plain language only: never emit Latin abbreviations (OD/BD/TDS/QID/HS/SOS)
const FREQ_MAP: Record<FrequencyCode, Record<PrintLang, string>> = {
  ONCE_DAILY: {
    en: 'Once a day (Morning)',
    hi: 'दिन में एक बार (सुबह)',
    mr: 'दिवसातून एकदा (सकाळी)',
  },
  TWICE_DAILY: {
    en: 'Twice a day (Morning and Night)',
    hi: 'दिन में दो बार (सुबह और रात)',
    mr: 'दिवसातून दोनदा (सकाळी आणि रात्री)',
  },
  THRICE_DAILY: {
    en: 'Three times a day (Morning, Afternoon, and Night)',
    hi: 'दिन में तीन बार (सुबह, दोपहर और रात)',
    mr: 'दिवसातून तीनदा (सकाळी, दुपारी आणि रात्री)',
  },
  FOUR_TIMES: {
    en: 'Four times a day (Every 6 hours)',
    hi: 'दिन में चार बार (हर 6 घंटे में)',
    mr: 'दिवसातून चारदा (दर 6 तासांनी)',
  },
  AT_BEDTIME: {
    en: 'Once at bedtime',
    hi: 'रात को सोने से पहले एक बार',
    mr: 'रात्री झोपण्यापूर्वी एकदा',
  },
  AS_NEEDED: {
    en: 'Only when needed for symptoms',
    hi: 'केवल आवश्यकता होने पर',
    mr: 'फक्त गरज भासल्यास',
  },
};

const MEAL_MAP: Record<MealRelation, Record<PrintLang, string>> = {
  BEFORE_FOOD: {
    en: 'before meals',
    hi: 'भोजन से पहले',
    mr: 'जेवणापूर्वी',
  },
  AFTER_FOOD: {
    en: 'after meals',
    hi: 'भोजन के बाद',
    mr: 'जेवणानंतर',
  },
  ANYTIME: {
    en: 'with or without food',
    hi: 'भोजन के साथ या बिना',
    mr: 'जेवणासोबत किंवा आधी/नंतर',
  },
};

export function formatPlainInstructions(item: PrescriptionItem, lang: PrintLang): string {
  const daysWord = lang === 'en' ? 'days' : lang === 'hi' ? 'दिनों तक' : 'दिवसांसाठी';
  const takeWord = lang === 'en' ? 'Take' : lang === 'hi' ? 'लें' : 'घ्या';
  const freq = FREQ_MAP[item.frequency][lang];
  const meal = MEAL_MAP[item.mealRelation][lang];
  const noteSuffix = item.notes ? ` ${item.notes}` : '';
  if (lang === 'en') {
    return `${takeWord} ${item.dose} (${item.route}) — ${freq}, ${meal}, for ${item.durationDays} ${daysWord}.${noteSuffix}`;
  }
  return `${item.dose} (${item.route}) — ${freq}, ${meal}, ${item.durationDays} ${daysWord} ${takeWord}.${noteSuffix}`;
}

export function buildDemoQrMatrix(payload: string, size = 21): boolean[][] {
  const grid: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const placeFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        grid[r0 + r][c0 + c] = border || inner;
      }
    }
  };
  placeFinder(0, 0);
  placeFinder(0, size - 7);
  placeFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < payload.length; i++) {
    hash ^= payload.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const inFinder =
        (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);
      if (inFinder) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      grid[r][c] = (hash & 1) === 1;
    }
  }
  return grid;
}
