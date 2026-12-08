import type { AppLanguage, PolishVoivodeship } from '../types';

export interface VoivodeshipOption {
  id: PolishVoivodeship;
  labelPl: string;
  labelEn: string;
}

export const POLISH_VOIVODESHIPS: VoivodeshipOption[] = [
  { id: 'dolnoslaskie', labelPl: 'Dolnośląskie', labelEn: 'Lower Silesia' },
  { id: 'kujawsko-pomorskie', labelPl: 'Kujawsko-pomorskie', labelEn: 'Kuyavia-Pomerania' },
  { id: 'lubelskie', labelPl: 'Lubelskie', labelEn: 'Lublin' },
  { id: 'lubuskie', labelPl: 'Lubuskie', labelEn: 'Lubusz' },
  { id: 'lodzkie', labelPl: 'Łódzkie', labelEn: 'Łódź' },
  { id: 'malopolskie', labelPl: 'Małopolskie', labelEn: 'Lesser Poland' },
  { id: 'mazowieckie', labelPl: 'Mazowieckie', labelEn: 'Masovia' },
  { id: 'opolskie', labelPl: 'Opolskie', labelEn: 'Opole' },
  { id: 'podkarpackie', labelPl: 'Podkarpackie', labelEn: 'Subcarpathia' },
  { id: 'podlaskie', labelPl: 'Podlaskie', labelEn: 'Podlaskie' },
  { id: 'pomorskie', labelPl: 'Pomorskie', labelEn: 'Pomerania' },
  { id: 'slaskie', labelPl: 'Śląskie', labelEn: 'Silesia' },
  { id: 'swietokrzyskie', labelPl: 'Świętokrzyskie', labelEn: 'Świętokrzyskie' },
  { id: 'warminsko-mazurskie', labelPl: 'Warmińsko-mazurskie', labelEn: 'Warmia-Masuria' },
  { id: 'wielkopolskie', labelPl: 'Wielkopolskie', labelEn: 'Greater Poland' },
  { id: 'zachodniopomorskie', labelPl: 'Zachodniopomorskie', labelEn: 'West Pomerania' },
];

export interface SchoolBreakCountdown {
  id: string;
  namePl: string;
  nameEn: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  daysUntil: number;
  inProgress: boolean;
  totalDays: number;
}

function parseYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function diffDaysYmd(fromYmd: string, toYmd: string): number {
  const a = parseYmd(fromYmd).getTime();
  const b = parseYmd(toYmd).getTime();
  return Math.round((b - a) / 86_400_000);
}

/**
 * Anonymous Gregorian algorithm for Easter Sunday (accurate for all modern years).
 */
function getEasterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day, 12, 0, 0);
}

/**
 * Polish MEN winter break (Ferie zimowe) schedule by voivodeship.
 * Uses official MEN 3-turnus windows (2026 & 2027) and a rotating fallback for future years.
 */
function getFerieWindow(
  year: number,
  voivodeship: PolishVoivodeship,
): { start: string; end: string } {
  // 2026 official MEN 3-turnus schedule
  const group2026A: PolishVoivodeship[] = [
    'mazowieckie',
    'pomorskie',
    'podlaskie',
    'swietokrzyskie',
    'warminsko-mazurskie',
  ];
  const group2026B: PolishVoivodeship[] = [
    'dolnoslaskie',
    'kujawsko-pomorskie',
    'lodzkie',
    'zachodniopomorskie',
    'malopolskie',
    'opolskie',
  ];
  // 2027 official MEN 3-turnus schedule
  const group2027A: PolishVoivodeship[] = [
    'podkarpackie',
    'lubelskie',
    'wielkopolskie',
    'lubuskie',
    'slaskie',
  ];
  const group2027B: PolishVoivodeship[] = [
    'mazowieckie',
    'pomorskie',
    'podlaskie',
    'swietokrzyskie',
    'warminsko-mazurskie',
  ];

  if (year === 2026) {
    if (group2026A.includes(voivodeship)) return { start: '2026-01-19', end: '2026-02-01' };
    if (group2026B.includes(voivodeship)) return { start: '2026-02-02', end: '2026-02-15' };
    return { start: '2026-02-16', end: '2026-03-01' };
  }

  if (year === 2027) {
    if (group2027A.includes(voivodeship)) return { start: '2027-01-18', end: '2027-01-31' };
    if (group2027B.includes(voivodeship)) return { start: '2027-02-01', end: '2027-02-14' };
    return { start: '2027-02-15', end: '2027-02-28' };
  }

  // Deterministic 3-turnus rotation for other years starting 3rd Monday of January
  const jan1 = new Date(year, 0, 1, 12, 0, 0);
  const firstMonOffset = (8 - jan1.getDay()) % 7;
  const thirdMonday = addDays(jan1, firstMonOffset + 14);
  const baseGroup = group2026A.includes(voivodeship)
    ? 0
    : group2026B.includes(voivodeship)
      ? 1
      : 2;
  const shift = ((baseGroup + (year - 2026)) % 3 + 3) % 3;
  const start = addDays(thirdMonday, shift * 14);
  const end = addDays(start, 13);
  return { start: formatYmd(start), end: formatYmd(end) };
}

/**
 * Computes the last Friday of June (Polish school year end -> Wakacje start Saturday after).
 */
function getSummerBreakStart(year: number): { start: string; end: string } {
  // Find first Friday after June 20 (standard Polish MEN rule)
  let d = new Date(year, 5, 21, 12, 0, 0);
  while (d.getDay() !== 5) {
    d = addDays(d, 1);
  }
  const start = addDays(d, 1); // Saturday after zakończenie roku
  const end = new Date(year, 7, 31, 12, 0, 0);
  return { start: formatYmd(start), end: formatYmd(end) };
}

export function getUpcomingPolishSchoolBreaks(
  todayYmd: string,
  voivodeship: PolishVoivodeship = 'mazowieckie',
): SchoolBreakCountdown[] {
  const today = parseYmd(todayYmd);
  const year = today.getFullYear();

  const candidates: Array<{
    id: string;
    namePl: string;
    nameEn: string;
    startDate: string;
    endDate: string;
  }> = [];

  for (const y of [year, year + 1]) {
    const ferie = getFerieWindow(y, voivodeship);
    const easter = getEasterSunday(y);
    const springStart = addDays(easter, -3); // Wielki Czwartek
    const springEnd = addDays(easter, 2); // Wtorek po Wielkanocy
    const summer = getSummerBreakStart(y);

    candidates.push(
      {
        id: `ferie-${y}`,
        namePl: 'Ferie zimowe',
        nameEn: 'Winter Break',
        startDate: ferie.start,
        endDate: ferie.end,
      },
      {
        id: `wielkanoc-${y}`,
        namePl: 'Przerwa wiosenna (Wielkanoc)',
        nameEn: 'Easter Spring Break',
        startDate: formatYmd(springStart),
        endDate: formatYmd(springEnd),
      },
      {
        id: `majowka-${y}`,
        namePl: 'Majówka',
        nameEn: 'May Long Weekend',
        startDate: `${y}-05-01`,
        endDate: `${y}-05-03`,
      },
      {
        id: `wakacje-${y}`,
        namePl: 'Wakacje letnie',
        nameEn: 'Summer Holidays',
        startDate: summer.start,
        endDate: summer.end,
      },
      {
        id: `swieta-${y}`,
        namePl: 'Przerwa świąteczna',
        nameEn: 'Christmas Winter Break',
        startDate: `${y}-12-23`,
        endDate: `${y}-12-31`,
      },
    );
  }

  // Keep only active or upcoming breaks, deduplicating by break type (keep nearest occurrence)
  const seenType = new Set<string>();
  const results: SchoolBreakCountdown[] = [];

  const sorted = candidates
    .filter((c) => c.endDate >= todayYmd)
    .sort((a, b) => a.startDate.localeCompare(b.startDate));

  for (const item of sorted) {
    const typeKey = item.id.split('-')[0];
    if (seenType.has(typeKey)) continue;
    seenType.add(typeKey);

    const inProgress = todayYmd >= item.startDate && todayYmd <= item.endDate;
    const daysUntil = inProgress ? 0 : Math.max(0, diffDaysYmd(todayYmd, item.startDate));
    const totalDays = Math.max(1, diffDaysYmd(item.startDate, item.endDate) + 1);
    results.push({
      ...item,
      daysUntil,
      inProgress,
      totalDays,
    });
  }

  return results;
}

export function formatShortDateRange(
  startYmd: string,
  endYmd: string,
  lang: AppLanguage,
): string {
  const locale = lang === 'pl' ? 'pl-PL' : 'en-GB';
  const fmt = (ymd: string) =>
    parseYmd(ymd).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  if (startYmd === endYmd) return fmt(startYmd);
  return `${fmt(startYmd)} – ${fmt(endYmd)}`;
}
