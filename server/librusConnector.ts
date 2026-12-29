import * as cheerio from 'cheerio';
import type {
  AttendanceSubjectRecord,
  DayOfWeek,
  GradeEntry,
  GradeKind,
  HomeworkItem,
  LessonSlot,
  LibrusSyncPayload,
  LuckyNumberInfo,
  OneOffTask,
  ScheduleExemption,
  SchoolMessage,
  SchoolTest,
} from '../src/types.ts';
import { classifyLibrusEntry } from '../src/utils/librusClassifier.ts';

// Strict SSRF allowlist: outbound requests may ONLY contact official Librus Synergia hosts over HTTPS
const ALLOWED_LIBRUS_HOSTS = new Set([
  'librus.pl',
  'synergia.librus.pl',
  'api.librus.pl',
  'konto.librus.pl',
  'portal.librus.pl',
  'rodzina.librus.pl',
  'www.librus.pl',
]);

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const LESSON_TIME_FALLBACKS: Record<number, { start: string; end: string }> = {
  0: { start: '07:10', end: '07:55' },
  1: { start: '08:00', end: '08:45' },
  2: { start: '08:55', end: '09:40' },
  3: { start: '09:50', end: '10:35' },
  4: { start: '10:45', end: '11:30' },
  5: { start: '11:50', end: '12:35' },
  6: { start: '12:45', end: '13:30' },
  7: { start: '13:40', end: '14:25' },
  8: { start: '14:35', end: '15:20' },
  9: { start: '15:30', end: '16:15' },
  10: { start: '16:25', end: '17:10' },
};

const SUPPLY_KEYWORDS: Array<{ regex: RegExp; label: string }> = [
  { regex: /\bfarb(?:y|ki|ami|ek)\b/i, label: 'Farby' },
  { regex: /\bpędz(?:el|le|elki)\b/i, label: 'Pędzle' },
  { regex: /\bblok\s+techniczny\b/i, label: 'Blok techniczny' },
  { regex: /\bblok\s+rysunkowy\b/i, label: 'Blok rysunkowy' },
  { regex: /\bblok\b/i, label: 'Blok rysunkowy' },
  { regex: /\bkredk(?:i|ami)\b/i, label: 'Kredki' },
  { regex: /\bplastelin(?:a|ę|y)\b/i, label: 'Plastelina' },
  { regex: /\bbibuł(?:a|ę|y)\b/i, label: 'Bibuła' },
  { regex: /\bklej\b/i, label: 'Klej' },
  { regex: /\bnożyczk(?:i|ami)\b/i, label: 'Nożyczki' },
  { regex: /\bcyrk(?:iel|la)\b/i, label: 'Cyrkiel' },
  { regex: /\bkątomierz\b/i, label: 'Kątomierz' },
  { regex: /\blinijk(?:a|ę)\b/i, label: 'Linijka' },
  { regex: /\bekierk(?:a|ę)\b/i, label: 'Ekierka' },
  { regex: /\bkalkulator\b/i, label: 'Kalkulator' },
  { regex: /\batlas\b/i, label: 'Atlas' },
  { regex: /\bstrój\s+(?:sportowy|na\s+wf|gimnastyczny)\b/i, label: 'Strój na WF' },
  { regex: /\bbuty\s+(?:zmienne|sportowe|halowe)\b/i, label: 'Buty sportowe' },
  { regex: /\bćwiczeni(?:a|ówka)\b/i, label: 'Zeszyt ćwiczeń' },
  { regex: /\blektur(?:a|ę)\b/i, label: 'Lektura' },
  { regex: /\bsłownik\b/i, label: 'Słownik' },
  { regex: /\bpendrive\b/i, label: 'Pendrive' },
];

function assertAllowedLibrusUrl(rawUrl: string): URL {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  const allowed = ALLOWED_LIBRUS_HOSTS.has(host) || host.endsWith('.librus.pl');
  if (parsed.protocol !== 'https:' || !allowed) {
    throw new Error(`Blocked non-Librus outbound request host: ${parsed.hostname}`);
  }
  return parsed;
}

class ScopedCookieJar {
  private readonly cookies = new Map<string, { value: string; domain: string }>();

  ingestFromResponse(url: URL, res: Response): void {
    const headerList: string[] = [];
    const headersObj = res.headers as Headers & { getSetCookie?: () => string[] };
    if (typeof headersObj.getSetCookie === 'function') {
      headerList.push(...headersObj.getSetCookie());
    } else {
      const single = res.headers.get('set-cookie');
      if (single) headerList.push(single);
    }

    for (const raw of headerList) {
      const segments = raw.split(';').map((s) => s.trim());
      if (segments.length === 0) continue;
      const eqIdx = segments[0].indexOf('=');
      if (eqIdx <= 0) continue;
      const name = segments[0].slice(0, eqIdx).trim();
      const value = segments[0].slice(eqIdx + 1).trim();
      let domain = url.hostname.toLowerCase();
      let deleted = false;

      for (let i = 1; i < segments.length; i++) {
        const lower = segments[i].toLowerCase();
        if (lower.startsWith('domain=')) {
          domain = segments[i].slice(7).trim().replace(/^\./, '').toLowerCase();
        } else if (lower === 'max-age=0' || lower.startsWith('max-age=-')) {
          deleted = true;
        } else if (lower.startsWith('expires=')) {
          const parsedExp = Date.parse(segments[i].slice(8).trim());
          if (!Number.isNaN(parsedExp) && parsedExp <= Date.now()) {
            deleted = true;
          }
        }
      }

      const key = `${domain}|${name}`;
      // Always delete first so re-insertion updates recency order
      this.cookies.delete(key);
      if (!deleted && value !== 'deleted' && value !== '') {
        this.cookies.set(key, { value, domain });
      }
    }
  }

  getCookieHeader(url: URL): string {
    const host = url.hostname.toLowerCase();
    const pairs = new Map<string, string>();
    for (const [key, entry] of this.cookies.entries()) {
      const sep = key.indexOf('|');
      const name = key.slice(sep + 1);
      if (host === entry.domain || host.endsWith(`.${entry.domain}`)) {
        pairs.set(name, entry.value);
      }
    }
    return Array.from(pairs.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}

async function librusFetch(
  jar: ScopedCookieJar,
  urlStr: string,
  init: RequestInit = {},
  maxRedirects = 10,
): Promise<{ response: Response; finalUrl: string }> {
  let currentUrl = assertAllowedLibrusUrl(urlStr).toString();
  let currentInit: RequestInit = { ...init };

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const parsed = assertAllowedLibrusUrl(currentUrl);
    const headers = new Headers(currentInit.headers);
    if (!headers.has('User-Agent')) headers.set('User-Agent', DEFAULT_USER_AGENT);
    if (!headers.has('Accept-Language')) headers.set('Accept-Language', 'pl-PL,pl;q=0.9,en;q=0.7');
    const cookieHeader = jar.getCookieHeader(parsed);
    if (cookieHeader) headers.set('Cookie', cookieHeader);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20_000);
    let res: Response;
    try {
      res = await fetch(currentUrl, {
        ...currentInit,
        headers,
        redirect: 'manual',
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timeout);
    }

    jar.ingestFromResponse(parsed, res);

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) {
        return { response: res, finalUrl: currentUrl };
      }
      const nextUrl = new URL(location, parsed);
      assertAllowedLibrusUrl(nextUrl.toString());
      currentUrl = nextUrl.toString();
      // Convert POST redirect (301/302/303) to GET per HTTP spec
      if (res.status === 301 || res.status === 302 || res.status === 303) {
        currentInit = { method: 'GET', headers: { Referer: parsed.toString() } };
      }
      continue;
    }

    return { response: res, finalUrl: currentUrl };
  }

  throw new Error('Too many redirects while connecting to Librus Synergia.');
}

function slug(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function stripHtmlToPlainText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!trimmed.includes('<') && !trimmed.includes('&')) {
    return trimmed.replace(/\s+/g, ' ').trim();
  }
  const $ = cheerio.load(`<div>${trimmed}</div>`);
  $('script, style').remove();
  return $.text().replace(/\s+/g, ' ').trim();
}

function stripHtmlPreservingLines(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!trimmed.includes('<') && !trimmed.includes('&')) {
    return trimmed
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const withBreaks = trimmed
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n');
  const $ = cheerio.load(`<div>${withBreaks}</div>`);
  $('script, style').remove();
  return $.text()
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + delta);
  return formatYmd(dt);
}

function getMondayForYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const day = dt.getDay(); // 0=Sun..6=Sat
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  return formatYmd(dt);
}

function getWeekdayFromYmd(ymd: string): DayOfWeek | null {
  const [y, m, d] = ymd.split('-').map(Number);
  if (!y || !m || !d) return null;
  const day = new Date(y, m - 1, d).getDay();
  if (day >= 1 && day <= 5) return day as DayOfWeek;
  return null;
}

function extractSuppliesFromText(text: string): string[] {
  const found: string[] = [];
  for (const rule of SUPPLY_KEYWORDS) {
    if (rule.regex.test(text) && !found.includes(rule.label)) {
      found.push(rule.label);
    }
  }
  return found;
}

function normalizeTime(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const match = /(\d{1,2}):(\d{2})/.exec(raw.trim());
  if (!match) return fallback;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

async function fetchGatewayJson<T>(jar: ScopedCookieJar, endpoint: string): Promise<T | null> {
  const url = `https://synergia.librus.pl/gateway/api/2.0/${endpoint.replace(/^\/+/, '')}`;
  try {
    const { response } = await librusFetch(jar, url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://synergia.librus.pl/uczen/index',
      },
    });
    if (!response.ok) return null;
    const text = await response.text();
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

function buildLibrusBannerHeader(): string {
  const shift20 = (str: string) =>
    str
      .split('')
      .map((ch) => String.fromCharCode(ch.charCodeAt(0) + 20))
      .join('');
  return `${shift20(Math.random().toString())}_${shift20(Date.now().toString())}`;
}

async function authenticateLibrusSynergia(
  jar: ScopedCookieJar,
  login: string,
  password: string,
): Promise<void> {
  const portalStartUrl = 'https://synergia.librus.pl/loguj/portalRodzina';
  const oauthPrimeUrl = 'https://api.librus.pl/OAuth/Authorization?client_id=46&response_type=code&scope=mydata';
  const loginEndpoint = 'https://api.librus.pl/OAuth/Authorization?client_id=46';

  const runOAuthLogin = async (startUrl: string): Promise<{ authenticated: boolean; detail: string }> => {
    // Step 1: Prime session cookies (synergia oauth_state + api.librus.pl session)
    const { finalUrl: primedUrl } = await librusFetch(jar, startUrl, { method: 'GET' });
    let postTargetUrl = primedUrl.includes('api.librus.pl/OAuth/Authorization')
      ? primedUrl
      : loginEndpoint;

    // If portalStartUrl didn't land on api.librus.pl, explicitly prime api.librus.pl OAuth session cookies first
    if (!primedUrl.includes('api.librus.pl/OAuth/Authorization')) {
      const oauthPrime = await librusFetch(jar, oauthPrimeUrl, { method: 'GET' });
      if (oauthPrime.finalUrl.includes('api.librus.pl/OAuth/Authorization')) {
        postTargetUrl = oauthPrime.finalUrl;
      }
    }

    // Step 2: Submit Synergia credentials with Librus's expected AJAX + x-baner headers
    const formBody = new URLSearchParams({
      action: 'login',
      login: login.trim(),
      pass: password,
    }).toString();

    const { response: loginRes } = await librusFetch(jar, postTargetUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: 'https://api.librus.pl',
        Referer: postTargetUrl,
        'x-baner': buildLibrusBannerHeader(),
      },
      body: formBody,
    });

    const loginText = await loginRes.text();
    let goToUrl = 'https://api.librus.pl/OAuth/Authorization/2FA?client_id=46';

    try {
      const parsed = JSON.parse(loginText) as {
        status?: string;
        goTo?: string;
        errors?: Array<{ message?: string; code?: number } | string> | Record<string, unknown>;
        actions?: Array<{ code?: string }>;
      };
      if (parsed.status === 'actionRequired') {
        throw new Error(
          'Librus requires you to sign in once in a regular browser to confirm terms or change your password before automated sync can run.',
        );
      }
      if (
        parsed.status === 'error' ||
        parsed.status === 'clientRestrictionsFailed' ||
        (Array.isArray(parsed.errors) && parsed.errors.length > 0)
      ) {
        let msg = 'Invalid Librus Synergia login or password.';
        if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
          const firstErr = parsed.errors[0];
          msg = typeof firstErr === 'string' ? firstErr : firstErr?.message || msg;
        }
        throw new Error(`Librus login rejected: ${msg}`);
      }
      if (typeof parsed.goTo === 'string' && parsed.goTo.trim()) {
        goToUrl = new URL(parsed.goTo, 'https://api.librus.pl').toString();
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.startsWith('Librus login rejected:') ||
          err.message.startsWith('Librus requires you'))
      ) {
        throw err;
      }
      if (/captcha|recaptcha/i.test(loginText)) {
        throw new Error(
          'Librus requested CAPTCHA verification. Use the 1-Tap SSO Bookmarklet in Settings > Librus Auto-Sync.',
        );
      }
      if (!loginRes.ok) {
        return {
          authenticated: false,
          detail: `HTTP ${loginRes.status} on login POST`,
        };
      }
    }

    // Step 3: Follow OAuth 2FA / Grant redirect chain back into synergia.librus.pl
    const step3 = await librusFetch(jar, goToUrl, {
      method: 'GET',
      headers: { Referer: postTargetUrl },
    });

    // Some accounts go through an extra /OAuth/Authorization/Grant step before redirecting back to synergia.librus.pl
    let postGrantUrl = step3.finalUrl;
    if (postGrantUrl.includes('api.librus.pl')) {
      const grantAttempt = await librusFetch(
        jar,
        'https://api.librus.pl/OAuth/Authorization/Grant?client_id=46',
        { method: 'GET', headers: { Referer: postGrantUrl } },
      );
      postGrantUrl = grantAttempt.finalUrl;
    }

    // Step 4: Hit /uczen/index and verify authenticated session (Gateway API 2.0 or authenticated HTML)
    const uczenRes = await librusFetch(jar, 'https://synergia.librus.pl/uczen/index', {
      method: 'GET',
      headers: { Referer: postGrantUrl },
    });
    const uczenHtml = await uczenRes.response.text();
    const htmlAuthenticated =
      uczenRes.response.ok && /wyloguj|przegladaj_plan_lekcji|terminarz/i.test(uczenHtml);

    const me = await fetchGatewayJson<{ Me?: unknown }>(jar, 'Me');
    if (me?.Me || htmlAuthenticated) {
      return { authenticated: true, detail: 'ok' };
    }

    const safeFinal = (() => {
      try {
        const u = new URL(postGrantUrl);
        return `${u.hostname}${u.pathname}`;
      } catch {
        return 'unknown';
      }
    })();
    return {
      authenticated: false,
      detail: `post-grant: ${safeFinal}, uczen HTTP ${uczenRes.response.status}`,
    };
  };

  // Attempt 1: Full portalRodzina -> api.librus.pl flow
  const firstAttempt = await runOAuthLogin(portalStartUrl);
  if (firstAttempt.authenticated) return;

  // Attempt 2: Direct canonical api.librus.pl OAuth flow (fallback if portalRodzina state/redirect failed)
  const secondAttempt = await runOAuthLogin(oauthPrimeUrl);
  if (secondAttempt.authenticated) return;

  throw new Error(
    `Could not establish a Librus Synergia session after login (${secondAttempt.detail}). Make sure your account uses a Synergia login without 2FA/SSO, or use the 1-Tap SSO Bookmarklet.`,
  );
}

interface GatewayTimetableEntry {
  LessonNo?: number | string;
  HourFrom?: string;
  HourTo?: string;
  Subject?: { Id?: number | string; Name?: string; Short?: string };
  Teacher?: { Id?: number | string; FirstName?: string; LastName?: string };
  Classroom?: { Id?: number | string; Symbol?: string; Name?: string };
  IsCanceled?: boolean;
  IsSubstitutionClass?: boolean;
  SubstitutionNote?: string;
  OrgSubject?: { Name?: string };
  OrgTeacher?: { FirstName?: string; LastName?: string };
}

function parseGatewayTimetableWeek(
  rawTimetable: Record<string, unknown> | undefined,
  subjectMap: Map<string, string>,
  teacherMap: Map<string, string>,
  classroomMap: Map<string, string>,
): { lessons: LessonSlot[]; exemptions: ScheduleExemption[] } {
  const lessons: LessonSlot[] = [];
  const exemptions: ScheduleExemption[] = [];
  if (!rawTimetable || typeof rawTimetable !== 'object') return { lessons, exemptions };

  for (const [dateStr, daySlotsRaw] of Object.entries(rawTimetable)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) continue;
    const dayOfWeek = getWeekdayFromYmd(dateStr);
    if (!dayOfWeek) continue;

    const slotBuckets: Array<{ lessonNo: number; items: GatewayTimetableEntry[] }> = [];
    if (Array.isArray(daySlotsRaw)) {
      daySlotsRaw.forEach((slotVal, idx) => {
        if (Array.isArray(slotVal) && slotVal.length > 0) {
          slotBuckets.push({ lessonNo: idx, items: slotVal as GatewayTimetableEntry[] });
        }
      });
    } else if (daySlotsRaw && typeof daySlotsRaw === 'object') {
      for (const [slotKey, slotVal] of Object.entries(daySlotsRaw as Record<string, unknown>)) {
        const lessonNo = Number(slotKey);
        if (Array.isArray(slotVal) && slotVal.length > 0) {
          slotBuckets.push({
            lessonNo: Number.isFinite(lessonNo) ? lessonNo : 1,
            items: slotVal as GatewayTimetableEntry[],
          });
        }
      }
    }

    for (const bucket of slotBuckets) {
      for (const entry of bucket.items) {
        if (!entry || typeof entry !== 'object') continue;
        const lessonNumber = Number(entry.LessonNo ?? bucket.lessonNo);
        const safeNo = Number.isFinite(lessonNumber) ? lessonNumber : 1;
        const fallbackTime = LESSON_TIME_FALLBACKS[safeNo] ?? { start: '08:00', end: '08:45' };

        const subjectId = entry.Subject?.Id !== undefined ? String(entry.Subject.Id) : '';
        const subject = stripHtmlToPlainText(
          entry.Subject?.Name || subjectMap.get(subjectId) || entry.Subject?.Short || '',
        );
        if (!subject) continue;

        const teacherId = entry.Teacher?.Id !== undefined ? String(entry.Teacher.Id) : '';
        const teacherNameFromObj = [entry.Teacher?.FirstName, entry.Teacher?.LastName]
          .filter(Boolean)
          .join(' ')
          .trim();
        const teacher = stripHtmlToPlainText(teacherNameFromObj || teacherMap.get(teacherId) || '');

        const roomId = entry.Classroom?.Id !== undefined ? String(entry.Classroom.Id) : '';
        const room = stripHtmlToPlainText(
          entry.Classroom?.Symbol || entry.Classroom?.Name || classroomMap.get(roomId) || '',
        );

        const isCancelled = Boolean(entry.IsCanceled);
        const isSubstitution = Boolean(entry.IsSubstitutionClass);
        const noteParts: string[] = [];
        if (isSubstitution) {
          const origSub = stripHtmlToPlainText(entry.OrgSubject?.Name || '');
          noteParts.push(origSub ? `Zastępstwo (za: ${origSub})` : 'Zastępstwo');
        }
        if (entry.SubstitutionNote) {
          noteParts.push(stripHtmlToPlainText(entry.SubstitutionNote));
        }
        if (isCancelled) {
          noteParts.push('Lekcja odwołana (Librus)');
        }

        const externalId = `librus-lesson-${dateStr}-${safeNo}-${slug(subject)}`;
        lessons.push({
          id: externalId,
          externalId,
          date: dateStr,
          dayOfWeek,
          lessonNumber: safeNo,
          startTime: normalizeTime(entry.HourFrom, fallbackTime.start),
          endTime: normalizeTime(entry.HourTo, fallbackTime.end),
          subject,
          teacher,
          room,
          isCancelled,
          isSubstitution,
          note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
        });

        if (isCancelled) {
          const exId = `librus-ex-${dateStr}-${slug(subject)}`;
          if (!exemptions.some((e) => e.externalId === exId)) {
            exemptions.push({
              id: exId,
              externalId: exId,
              date: dateStr,
              kind: 'skip-subject',
              subject,
              reason: `Odwołana lekcja: ${subject} (Librus)`,
            });
          }
        }
      }
    }
  }

  return { lessons, exemptions };
}

/**
 * Fallback HTML scraper for /przegladaj_plan_lekcji when a school disables Gateway Timetables.
 */
async function scrapeHtmlTimetableFallback(
  jar: ScopedCookieJar,
  weekStart: string,
): Promise<{ lessons: LessonSlot[]; exemptions: ScheduleExemption[] }> {
  const { response } = await librusFetch(jar, 'https://synergia.librus.pl/przegladaj_plan_lekcji', {
    method: 'GET',
  });
  if (!response.ok) return { lessons: [], exemptions: [] };
  const html = await response.text();
  const $ = cheerio.load(html);
  const lessons: LessonSlot[] = [];
  const exemptions: ScheduleExemption[] = [];

  $('table.decorated.plan-lekcji tbody tr.line1, table.decorated.plan-lekcji tbody tr.line0').each(
    (_rowIdx, row) => {
      const cells = $(row).children('td');
      if (cells.length < 7) return;
      const lessonNumText = $(cells[0]).text().trim();
      const lessonNumber = Number.parseInt(lessonNumText, 10);
      if (!Number.isFinite(lessonNumber)) return;

      const timeText = $(cells[1]).text().trim();
      const timeMatch = /(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/.exec(timeText);
      const fallback = LESSON_TIME_FALLBACKS[lessonNumber] ?? { start: '08:00', end: '08:45' };
      const startTime = timeMatch ? normalizeTime(timeMatch[1], fallback.start) : fallback.start;
      const endTime = timeMatch ? normalizeTime(timeMatch[2], fallback.end) : fallback.end;

      for (let dayIdx = 0; dayIdx < 5; dayIdx++) {
        const cell = $(cells[2 + dayIdx]);
        const subjectEl = cell.find('.text b').first();
        const subject = subjectEl.text().trim();
        if (!subject) continue;

        const date = addDaysYmd(weekStart, dayIdx);
        const dayOfWeek = (dayIdx + 1) as DayOfWeek;
        const cellText = cell.text().replace(/\s+/g, ' ').trim();
        const isCancelled = /odwołan/i.test(cellText) || cell.find('.plan-lekcji-info').text().toLowerCase().includes('odwołan');
        const isSubstitution = /zastępstw/i.test(cellText);
        const roomMatch = /\bs\.\s*([A-Za-z0-9-]+)/i.exec(cellText);
        const room = roomMatch ? roomMatch[1] : '';

        const externalId = `librus-lesson-${date}-${lessonNumber}-${slug(subject)}`;
        lessons.push({
          id: externalId,
          externalId,
          date,
          dayOfWeek,
          lessonNumber,
          startTime,
          endTime,
          subject,
          teacher: '',
          room,
          isCancelled,
          isSubstitution,
          note: isCancelled
            ? 'Lekcja odwołana (Librus)'
            : isSubstitution
              ? 'Zastępstwo (Librus)'
              : undefined,
        });

        if (isCancelled) {
          const exId = `librus-ex-${date}-${slug(subject)}`;
          exemptions.push({
            id: exId,
            externalId: exId,
            date,
            kind: 'skip-subject',
            subject,
            reason: `Odwołana lekcja: ${subject} (Librus)`,
          });
        }
      }
    },
  );

  return { lessons, exemptions };
}

/**
 * Scrapes recent inbox messages from /wiadomosci via cheerio and fetches full plain-text bodies
 * for the top 15 messages (bounded concurrency 3, strict Librus host allowlist).
 */
async function scrapeInboxMessages(jar: ScopedCookieJar): Promise<SchoolMessage[]> {
  try {
    const { response } = await librusFetch(jar, 'https://synergia.librus.pl/wiadomosci', {
      method: 'GET',
    });
    if (!response.ok) return [];
    const html = await response.text();
    const $ = cheerio.load(html);

    interface InboxRowDraft {
      message: SchoolMessage;
      detailUrl: string | null;
    }

    const drafts: InboxRowDraft[] = [];

    $('table.decorated.stretch tbody tr').each((_idx, trEl) => {
      if (drafts.length >= 15) return;
      const tds = $(trEl).children('td');
      if (tds.length < 5) return;
      const author = stripHtmlToPlainText($(tds[2]).text());
      const title = stripHtmlToPlainText($(tds[3]).text());
      const rawDate = stripHtmlToPlainText($(tds[4]).text());
      if (!title) return;
      const dateMatch = /(\d{4}-\d{2}-\d{2}(?:\s+\d{2}:\d{2})?)/.exec(rawDate);
      const date = dateMatch ? dateMatch[1] : formatYmd(new Date());
      const styleAttr = `${$(tds[3]).attr('style') || ''} ${$(tds[3]).find('a').attr('style') || ''}`;
      const unread = /font-weight:\s*bold/i.test(styleAttr);
      const externalId = `librus-inbox-${date.slice(0, 10)}-${slug(title)}`;

      const rawHref =
        $(tds[3]).find('a[href]').first().attr('href') ||
        $(tds[2]).find('a[href]').first().attr('href') ||
        '';

      let detailUrl: string | null = null;
      if (rawHref && !rawHref.startsWith('javascript:')) {
        try {
          const resolved = new URL(rawHref, 'https://synergia.librus.pl');
          if (
            resolved.protocol === 'https:' &&
            ALLOWED_LIBRUS_HOSTS.has(resolved.hostname.toLowerCase()) &&
            resolved.pathname.includes('/wiadomosci/')
          ) {
            detailUrl = resolved.toString();
          }
        } catch {
          detailUrl = null;
        }
      }

      drafts.push({
        detailUrl,
        message: {
          id: externalId,
          externalId,
          kind: 'message',
          title,
          author: author || 'Nauczyciel',
          date,
          body: title,
          unread,
          source: 'import',
        },
      });
    });

    // Fetch full message bodies with bounded concurrency (3 workers)
    let cursor = 0;
    const workerCount = Math.min(3, drafts.length);
    const workers = Array.from({ length: workerCount }, async () => {
      while (cursor < drafts.length) {
        const current = drafts[cursor++];
        if (!current.detailUrl) continue;
        try {
          const detailRes = await librusFetch(jar, current.detailUrl, {
            method: 'GET',
            headers: { Referer: 'https://synergia.librus.pl/wiadomosci' },
          });
          if (!detailRes.response.ok) continue;
          const detailHtml = await detailRes.response.text();
          const $detail = cheerio.load(detailHtml);
          const contentEl = $detail(
            '.container-message-content, #page .container-message-content, .message-content, td.message-content',
          ).first();
          const rawInner = contentEl.length > 0 ? contentEl.html() || contentEl.text() : '';
          const cleanBody = stripHtmlPreservingLines(rawInner).slice(0, 6000);
          if (cleanBody) {
            current.message.body = cleanBody;
          }
        } catch {
          // Keep title fallback if a single detail request fails
        }
      }
    });

    await Promise.all(workers);

    return drafts.map((d) => d.message);
  } catch {
    return [];
  }
}

function parseLibrusGradeNumeric(rawLabel: string): number | null {
  const clean = rawLabel.trim().replace(',', '.').replace(/=$/, '');
  if (!clean) return null;
  const plusMinus = /^([1-6])([+-])$/.exec(clean);
  if (plusMinus) {
    const base = Number(plusMinus[1]);
    return plusMinus[2] === '+' ? Math.min(6, base + 0.5) : Math.max(1, base - 0.25);
  }
  const reversePlusMinus = /^([+-])([1-6])$/.exec(clean);
  if (reversePlusMinus) {
    const base = Number(reversePlusMinus[2]);
    return reversePlusMinus[1] === '+' ? Math.min(6, base + 0.5) : Math.max(1, base - 0.25);
  }
  const slashGrade = /^([1-6])\/([1-6])$/.exec(clean);
  if (slashGrade) {
    const a = Number(slashGrade[1]);
    const b = Number(slashGrade[2]);
    return Number(((a + b) / 2).toFixed(2));
  }
  const num = Number(clean);
  if (Number.isFinite(num) && num >= 1 && num <= 6) {
    return num;
  }
  return null;
}

interface GatewayGradeItem {
  Id?: number | string;
  Subject?: { Id?: number | string };
  Category?: { Id?: number | string };
  AddedBy?: { Id?: number | string };
  Grade?: string;
  Date?: string;
  AddDate?: string;
  Semester?: number | string;
  IsConstituent?: boolean;
  IsSemester?: boolean;
  IsSemesterProposition?: boolean;
  IsFinal?: boolean;
  IsFinalProposition?: boolean;
  Comments?: Array<{ Id?: number | string }>;
}

interface GatewayGradeCategory {
  Id?: number | string;
  Name?: string;
  Weight?: number | string;
  CountToTheAverage?: boolean;
}

interface GatewayGradeComment {
  Id?: number | string;
  Text?: string;
  Grade?: { Id?: number | string };
}

function parseGatewayGrades(params: {
  rawGrades: GatewayGradeItem[] | undefined;
  rawCategories: GatewayGradeCategory[] | undefined;
  rawComments: GatewayGradeComment[] | undefined;
  subjectMap: Map<string, string>;
  teacherMap: Map<string, string>;
  todayYmd: string;
}): GradeEntry[] {
  const { rawGrades, rawCategories, rawComments, subjectMap, teacherMap, todayYmd } = params;
  if (!Array.isArray(rawGrades) || rawGrades.length === 0) return [];

  const catMap = new Map<
    string,
    { name: string; weight: number | null; countToAvg?: boolean }
  >();
  for (const cat of rawCategories ?? []) {
    if (cat.Id === undefined) continue;
    const rawW = cat.Weight !== undefined ? Number(cat.Weight) : NaN;
    catMap.set(String(cat.Id), {
      name: stripHtmlToPlainText(cat.Name || ''),
      weight: Number.isFinite(rawW) && rawW >= 0 ? Math.min(10, rawW) : null,
      countToAvg: typeof cat.CountToTheAverage === 'boolean' ? cat.CountToTheAverage : undefined,
    });
  }

  const commentById = new Map<string, string>();
  const commentsByGradeId = new Map<string, string[]>();
  for (const c of rawComments ?? []) {
    const text = stripHtmlToPlainText(c.Text || '');
    if (!text) continue;
    if (c.Id !== undefined) {
      commentById.set(String(c.Id), text);
    }
    if (c.Grade?.Id !== undefined) {
      const gKey = String(c.Grade.Id);
      const list = commentsByGradeId.get(gKey) ?? [];
      if (!list.includes(text)) list.push(text);
      commentsByGradeId.set(gKey, list);
    }
  }

  const grades: GradeEntry[] = [];
  const seenExternalIds = new Set<string>();

  for (const item of rawGrades) {
    if (!item || typeof item !== 'object') continue;
    const label = stripHtmlToPlainText(item.Grade || '').slice(0, 16);
    if (!label) continue;

    const subjectId = item.Subject?.Id !== undefined ? String(item.Subject.Id) : '';
    const subject = subjectMap.get(subjectId) || 'Szkoła';
    const catId = item.Category?.Id !== undefined ? String(item.Category.Id) : '';
    const catInfo = catMap.get(catId);
    const teacherId = item.AddedBy?.Id !== undefined ? String(item.AddedBy.Id) : '';
    const teacher = teacherMap.get(teacherId) || undefined;

    const rawDate =
      typeof item.Date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.Date)
        ? item.Date.slice(0, 10)
        : typeof item.AddDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(item.AddDate)
          ? item.AddDate.slice(0, 10)
          : todayYmd;

    const semNum = Number(item.Semester);
    const semester: 1 | 2 | undefined = semNum === 1 ? 1 : semNum === 2 ? 2 : undefined;

    let gradeKind: GradeKind = 'constituent';
    if (item.IsFinal) gradeKind = 'final';
    else if (item.IsFinalProposition) gradeKind = 'final-prop';
    else if (item.IsSemester) gradeKind = 'semester';
    else if (item.IsSemesterProposition) gradeKind = 'semester-prop';

    const numeric = parseLibrusGradeNumeric(label);
    const numericValue = numeric ?? 0;

    const rawWeight = catInfo?.weight;
    let weight =
      gradeKind !== 'constituent'
        ? 0
        : rawWeight !== null && rawWeight !== undefined
          ? rawWeight
          : numeric !== null
            ? 1
            : 0;
    const countsToAverage =
      gradeKind === 'constituent' &&
      numeric !== null &&
      weight > 0 &&
      catInfo?.countToAvg !== false;
    if (!countsToAverage && gradeKind === 'constituent' && catInfo?.countToAvg === false) {
      weight = 0;
    }

    const defaultCategory =
      gradeKind === 'final'
        ? 'Ocena końcowa'
        : gradeKind === 'final-prop'
          ? 'Propozycja końcowa'
          : gradeKind === 'semester'
            ? 'Ocena śródroczna'
            : gradeKind === 'semester-prop'
              ? 'Propozycja śródroczna'
              : 'Ocena';
    const category = catInfo?.name || defaultCategory;

    const commentTexts: string[] = [];
    if (Array.isArray(item.Comments)) {
      for (const ref of item.Comments) {
        if (ref?.Id !== undefined) {
          const txt = commentById.get(String(ref.Id));
          if (txt && !commentTexts.includes(txt)) commentTexts.push(txt);
        }
      }
    }
    if (item.Id !== undefined) {
      for (const txt of commentsByGradeId.get(String(item.Id)) ?? []) {
        if (!commentTexts.includes(txt)) commentTexts.push(txt);
      }
    }
    const note = commentTexts.length > 0 ? commentTexts.join(' · ').slice(0, 300) : undefined;

    const rawId =
      item.Id !== undefined
        ? String(item.Id)
        : `${rawDate}-${slug(subject)}-${slug(label)}-${slug(category)}`;
    const externalId = `librus-grade-${rawId}`;
    if (seenExternalIds.has(externalId)) continue;
    seenExternalIds.add(externalId);

    grades.push({
      id: externalId,
      externalId,
      subject,
      label,
      numericValue,
      weight,
      category,
      date: rawDate,
      note,
      semester,
      teacher,
      source: 'librus',
      countsToAverage,
      gradeKind,
    });
  }

  return grades.sort((a, b) => {
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return a.subject.localeCompare(b.subject, 'pl');
  });
}

/**
 * Fallback HTML scraper for /przegladaj_oceny/uczen when a school disables Gateway Grades.
 */
async function scrapeHtmlGradesFallback(
  jar: ScopedCookieJar,
  todayYmd: string,
): Promise<GradeEntry[]> {
  try {
    const { response } = await librusFetch(jar, 'https://synergia.librus.pl/przegladaj_oceny/uczen', {
      method: 'GET',
      headers: { Referer: 'https://synergia.librus.pl/uczen/index' },
    });
    if (!response.ok) return [];
    const html = await response.text();
    const $ = cheerio.load(html);

    const grades: GradeEntry[] = [];
    const seen = new Set<string>();

    $('table.decorated.stretch > tbody > tr.line0, table.decorated.stretch > tbody > tr.line1').each(
      (_rowIdx, trEl) => {
        const $tr = $(trEl);
        if ($tr.hasClass('detail-grades')) return;
        const tds = $tr.children('td');
        if (tds.length < 4) return;

        // Subject cell is typically td[1] (td[0] is expand "+" button), fallback to first text cell
        let subject = stripHtmlToPlainText($(tds[1]).text());
        if (!subject || subject.length < 2 || /^\d+$/.test(subject)) {
          subject = stripHtmlToPlainText($(tds[0]).text());
        }
        if (!subject || /średnia|zachowanie/i.test(subject)) return;

        tds.each((colIdx, tdEl) => {
          if (colIdx < 2) return;
          const $td = $(tdEl);
          $td.find('a.ocena').each((gradeIdx, aEl) => {
            const $a = $(aEl);
            const label = stripHtmlToPlainText($a.text()).slice(0, 16);
            if (!label) return;

            const rawTitle = ($a.attr('title') || '')
              .replace(/<br\s*\/?>/gi, '\n')
              .replace(/<[^>]+>/g, '');
            const catMatch = /Kategoria:\s*([^\n]+)/i.exec(rawTitle);
            const dateMatch = /Data:\s*(\d{4}-\d{2}-\d{2})/i.exec(rawTitle);
            const teacherMatch = /Nauczyciel:\s*([^\n]+)/i.exec(rawTitle);
            const weightMatch = /Waga:\s*(\d+(?:[.,]\d+)?)/i.exec(rawTitle);
            const countMatch = /Licz do [śs]redniej:\s*([^\n]+)/i.exec(rawTitle);
            const commentMatch = /Komentarz:\s*([^\n]+)/i.exec(rawTitle);

            const category = catMatch ? catMatch[1].trim() : 'Ocena';
            const date = dateMatch ? dateMatch[1] : todayYmd;
            const teacher = teacherMatch ? teacherMatch[1].trim() : undefined;
            const note = commentMatch ? commentMatch[1].trim().slice(0, 300) : undefined;

            const numeric = parseLibrusGradeNumeric(label);
            const numericValue = numeric ?? 0;
            const explicitNoAvg = countMatch ? /nie|false|0/i.test(countMatch[1]) : false;

            // Heuristic grade kind & semester from column class/position or category text
            let gradeKind: GradeKind = 'constituent';
            const lowerCat = category.toLowerCase();
            if (/roczna|ko[ńn]cowa/.test(lowerCat) && /propozycj|przewidywan/.test(lowerCat)) {
              gradeKind = 'final-prop';
            } else if (/roczna|ko[ńn]cowa/.test(lowerCat)) {
              gradeKind = 'final';
            } else if (/[śs]r[óo]droczna|semestralna/.test(lowerCat) && /propozycj|przewidywan/.test(lowerCat)) {
              gradeKind = 'semester-prop';
            } else if (/[śs]r[óo]droczna|semestralna/.test(lowerCat)) {
              gradeKind = 'semester';
            }

            const semester: 1 | 2 | undefined = colIdx <= 5 ? 1 : colIdx <= 8 ? 2 : undefined;
            const parsedWeight = weightMatch ? Number(weightMatch[1].replace(',', '.')) : NaN;
            const weight =
              gradeKind !== 'constituent' || explicitNoAvg || numeric === null
                ? 0
                : Number.isFinite(parsedWeight)
                  ? Math.max(0, Math.min(10, parsedWeight))
                  : 1;
            const countsToAverage =
              gradeKind === 'constituent' && !explicitNoAvg && numeric !== null && weight > 0;

            const hrefMatch = /szczegoly\/(\d+)/i.exec($a.attr('href') || '');
            const idPart = hrefMatch
              ? hrefMatch[1]
              : `${date}-${slug(subject)}-${slug(label)}-${colIdx}-${gradeIdx}`;
            const externalId = `librus-grade-${idPart}`;
            if (seen.has(externalId)) return;
            seen.add(externalId);

            grades.push({
              id: externalId,
              externalId,
              subject,
              label,
              numericValue,
              weight,
              category,
              date,
              note,
              semester,
              teacher,
              source: 'librus',
              countsToAverage,
              gradeKind,
            });
          });
        });
      },
    );

    return grades.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return a.subject.localeCompare(b.subject, 'pl');
    });
  } catch {
    return [];
  }
}

export interface LibrusFetchOptions {
  login: string;
  password: string;
  source: 'github-actions' | 'server-live';
  referenceDateYmd?: string;
}

export async function fetchLibrusSyncPayload(
  options: LibrusFetchOptions,
): Promise<LibrusSyncPayload> {
  const login = options.login.trim();
  const password = options.password;
  if (!login || !password) {
    throw new Error('Missing Librus Synergia login or password.');
  }

  const jar = new ScopedCookieJar();
  await authenticateLibrusSynergia(jar, login, password);

  const todayYmd =
    options.referenceDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(options.referenceDateYmd)
      ? options.referenceDateYmd
      : formatYmd(new Date());
  const weekStart = getMondayForYmd(todayYmd);
  const nextWeekStart = addDaysYmd(weekStart, 7);

  // Fetch metadata lookup maps + Me in parallel
  const [meRes, subjectsRes, teachersRes, classroomsRes, categoriesRes] = await Promise.all([
    fetchGatewayJson<{
      Me?: {
        Account?: { FirstName?: string; LastName?: string; Login?: string };
        User?: { FirstName?: string; LastName?: string };
      };
    }>(jar, 'Me'),
    fetchGatewayJson<{ Subjects?: Array<{ Id: number | string; Name: string }> }>(jar, 'Subjects'),
    fetchGatewayJson<{
      Users?: Array<{ Id: number | string; FirstName?: string; LastName?: string }>;
    }>(jar, 'Users'),
    fetchGatewayJson<{
      Classrooms?: Array<{ Id: number | string; Symbol?: string; Name?: string }>;
    }>(jar, 'Classrooms'),
    fetchGatewayJson<{
      Categories?: Array<{ Id: number | string; Name: string }>;
    }>(jar, 'HomeWorks/Categories'),
  ]);

  const subjectMap = new Map<string, string>();
  for (const s of subjectsRes?.Subjects ?? []) {
    if (s.Id !== undefined && s.Name) subjectMap.set(String(s.Id), stripHtmlToPlainText(s.Name));
  }
  const teacherMap = new Map<string, string>();
  for (const u of teachersRes?.Users ?? []) {
    if (u.Id !== undefined) {
      const full = [u.FirstName, u.LastName].filter(Boolean).join(' ').trim();
      if (full) teacherMap.set(String(u.Id), stripHtmlToPlainText(full));
    }
  }
  const classroomMap = new Map<string, string>();
  for (const c of classroomsRes?.Classrooms ?? []) {
    if (c.Id !== undefined) {
      const label = stripHtmlToPlainText(c.Symbol || c.Name || '');
      if (label) classroomMap.set(String(c.Id), label);
    }
  }
  const categoryMap = new Map<string, string>();
  for (const cat of categoriesRes?.Categories ?? []) {
    if (cat.Id !== undefined && cat.Name) {
      categoryMap.set(String(cat.Id), stripHtmlToPlainText(cat.Name));
    }
  }

  // Fetch Timetables (current + next week), HomeWorks, SchoolNotices, Grades (+ Categories & Comments),
  // Lucky Number, Attendances (+ Types & Lessons), and Inbox in parallel
  const [
    ttCurrent,
    ttNext,
    hwRes,
    noticesRes,
    gradesRes,
    gradeCatsRes,
    gradeCommentsRes,
    luckyRes,
    attendancesRes,
    attendanceTypesRes,
    lessonsMetaRes,
    inboxMessages,
  ] = await Promise.all([
    fetchGatewayJson<{ Timetable?: Record<string, unknown> }>(
      jar,
      `Timetables?weekStart=${encodeURIComponent(weekStart)}`,
    ),
    fetchGatewayJson<{ Timetable?: Record<string, unknown> }>(
      jar,
      `Timetables?weekStart=${encodeURIComponent(nextWeekStart)}`,
    ),
    fetchGatewayJson<{
      HomeWorks?: Array<{
        Id?: number | string;
        Content?: string;
        Date?: string;
        Category?: { Id?: number | string };
        Subject?: { Id?: number | string };
        CreatedBy?: { Id?: number | string };
      }>;
    }>(jar, 'HomeWorks'),
    fetchGatewayJson<{
      SchoolNotices?: Array<{
        Id?: string | number;
        StartDate?: string;
        EndDate?: string;
        Subject?: string;
        Content?: string;
        AddedBy?: { Id?: number | string };
      }>;
    }>(jar, 'SchoolNotices'),
    fetchGatewayJson<{ Grades?: GatewayGradeItem[] }>(jar, 'Grades'),
    fetchGatewayJson<{ Categories?: GatewayGradeCategory[] }>(jar, 'Grades/Categories'),
    fetchGatewayJson<{ Comments?: GatewayGradeComment[] }>(jar, 'Grades/Comments'),
    fetchGatewayJson<{
      LuckyNumber?: { LuckyNumber?: number | string; LuckyNumberDay?: string };
    }>(jar, 'LuckyNumbers'),
    fetchGatewayJson<{
      Attendances?: Array<{
        Id?: number | string;
        Lesson?: { Id?: number | string };
        Type?: { Id?: number | string };
      }>;
    }>(jar, 'Attendances'),
    fetchGatewayJson<{
      Types?: Array<{
        Id?: number | string;
        Name?: string;
        Short?: string;
        IsPresenceKind?: boolean;
      }>;
    }>(jar, 'Attendances/Types'),
    fetchGatewayJson<{
      Lessons?: Array<{
        Id?: number | string;
        Subject?: { Id?: number | string };
      }>;
    }>(jar, 'Lessons'),
    scrapeInboxMessages(jar),
  ]);

  const parsedCurrent = parseGatewayTimetableWeek(
    ttCurrent?.Timetable,
    subjectMap,
    teacherMap,
    classroomMap,
  );
  const parsedNext = parseGatewayTimetableWeek(
    ttNext?.Timetable,
    subjectMap,
    teacherMap,
    classroomMap,
  );

  // Deduplicate timetable lessons (prefer current week's canonical weekly slots + keep next week exemptions)
  let lessons = [...parsedCurrent.lessons];
  const exemptions: ScheduleExemption[] = [...parsedCurrent.exemptions];
  for (const ex of parsedNext.exemptions) {
    if (!exemptions.some((e) => e.externalId === ex.externalId)) {
      exemptions.push(ex);
    }
  }
  // If current week has no lessons (e.g. weekend or break), seed from next week
  if (lessons.length === 0 && parsedNext.lessons.length > 0) {
    lessons = [...parsedNext.lessons];
  }
  // HTML fallback if Gateway API returned empty timetable
  if (lessons.length === 0) {
    const htmlFallback = await scrapeHtmlTimetableFallback(jar, weekStart);
    lessons = htmlFallback.lessons;
    for (const ex of htmlFallback.exemptions) {
      if (!exemptions.some((e) => e.externalId === ex.externalId)) {
        exemptions.push(ex);
      }
    }
  }

  // Classify Gateway /HomeWorks (Terminarz) into 5 distinct semantic buckets:
  // exam | homework | task | exemption | notice, plus Mandatory vs Optional detection
  const cutoffPastYmd = addDaysYmd(todayYmd, -3);
  const tests: SchoolTest[] = [];
  const homework: HomeworkItem[] = [];
  const oneOffTasks: OneOffTask[] = [];
  const messages: SchoolMessage[] = [];

  for (const item of hwRes?.HomeWorks ?? []) {
    const dueDate = typeof item.Date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(item.Date) ? item.Date : '';
    if (!dueDate || dueDate < cutoffPastYmd) continue;

    const subjectId = item.Subject?.Id !== undefined ? String(item.Subject.Id) : '';
    const subject = subjectMap.get(subjectId) || 'Szkoła';
    const categoryId = item.Category?.Id !== undefined ? String(item.Category.Id) : '';
    const categoryName = categoryMap.get(categoryId) || 'Zadanie';
    const teacherId = item.CreatedBy?.Id !== undefined ? String(item.CreatedBy.Id) : '';
    const teacher = teacherMap.get(teacherId) || '';
    const content = stripHtmlToPlainText(item.Content || '');
    const title = content ? content.slice(0, 120) : `${categoryName} — ${subject}`;
    const rawId = item.Id !== undefined ? String(item.Id) : `${dueDate}-${slug(subject)}-${slug(title)}`;

    const cls = classifyLibrusEntry({ categoryName, title, content });
    const mergedSupplies = Array.from(
      new Set([...extractSuppliesFromText(content), ...cls.neededSupplies]),
    );

    if (cls.kind === 'exam') {
      const externalId = `librus-test-${rawId}`;
      tests.push({
        id: externalId,
        externalId,
        date: dueDate,
        subject,
        category: cls.examCategory || categoryName || 'Sprawdzian',
        title,
        description: content || title,
        teacher,
        source: 'librus-import',
        isOptional: cls.isOptional,
        optionalDecision: cls.isOptional ? 'pending' : undefined,
      });
    } else if (cls.kind === 'homework') {
      const externalId = `librus-hw-${rawId}`;
      homework.push({
        id: externalId,
        externalId,
        subject,
        dueDate,
        title,
        notes: content.length > 120 ? content : undefined,
        neededSupplies: mergedSupplies,
        completed: false,
        source: 'import',
        isOptional: cls.isOptional,
        optionalDecision: cls.isOptional ? 'pending' : undefined,
      });
    } else if (cls.kind === 'task') {
      const externalId = `librus-task-${rawId}`;
      oneOffTasks.push({
        id: externalId,
        externalId,
        title: subject !== 'Szkoła' ? `${subject}: ${title}` : title,
        notes: mergedSupplies.length > 0 ? mergedSupplies.join(', ') : content.length > 120 ? content : undefined,
        priority: 'normal',
        location: 'anywhere',
        deadlineDate: dueDate,
        targetDate: dueDate,
        completed: false,
        isOptional: cls.isOptional,
        optionalDecision: cls.isOptional ? 'pending' : undefined,
      });
    } else if (cls.kind === 'exemption') {
      const externalId = `librus-calex-${rawId}`;
      if (!exemptions.some((e) => e.externalId === externalId)) {
        exemptions.push({
          id: externalId,
          externalId,
          date: dueDate,
          kind: cls.exemptionKind || 'skip-subject',
          subject: subject !== 'Szkoła' ? subject : undefined,
          reason: title,
        });
      }
    } else {
      const externalId = `librus-calnotice-${rawId}`;
      messages.push({
        id: externalId,
        externalId,
        kind: 'announcement',
        channel: 'librus',
        title: subject !== 'Szkoła' ? `${categoryName} (${subject}): ${title}` : title,
        author: teacher || 'Librus Terminarz',
        date: dueDate,
        body: content || title,
        unread: true,
        source: 'import',
      });
    }
  }

  // SchoolNotices + scraped inbox messages
  for (const notice of (noticesRes?.SchoolNotices ?? []).slice(0, 25)) {
    const title = stripHtmlToPlainText(notice.Subject || '');
    const body = stripHtmlPreservingLines(notice.Content || '').slice(0, 6000);
    if (!title && !body) continue;
    const date =
      typeof notice.StartDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(notice.StartDate)
        ? notice.StartDate.slice(0, 10)
        : todayYmd;
    const rawEndDate =
      typeof notice.EndDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(notice.EndDate)
        ? notice.EndDate.slice(0, 10)
        : undefined;
    const endDate = rawEndDate && rawEndDate >= date ? rawEndDate : undefined;
    const authorId = notice.AddedBy?.Id !== undefined ? String(notice.AddedBy.Id) : '';
    const author = teacherMap.get(authorId) || 'Szkoła';
    const externalId = `librus-notice-${notice.Id !== undefined ? String(notice.Id) : `${date}-${slug(title)}`}`;

    messages.push({
      id: externalId,
      externalId,
      kind: 'announcement',
      title: title || 'Ogłoszenie szkolne',
      author,
      date,
      endDate,
      body: body || title,
      unread: true,
      source: 'import',
    });
  }

  for (const msg of inboxMessages) {
    if (!messages.some((m) => m.externalId === msg.externalId)) {
      messages.push(msg);
    }
  }

  let grades = parseGatewayGrades({
    rawGrades: gradesRes?.Grades,
    rawCategories: gradeCatsRes?.Categories,
    rawComments: gradeCommentsRes?.Comments,
    subjectMap,
    teacherMap,
    todayYmd,
  });

  if (grades.length === 0) {
    grades = await scrapeHtmlGradesFallback(jar, todayYmd);
  }

  // Parse Lucky Number (Szczęśliwy Numerek) from Gateway API with /uczen/index HTML fallback
  let luckyNumber: LuckyNumberInfo | null = null;
  const rawLuckyNum = Number(luckyRes?.LuckyNumber?.LuckyNumber);
  if (Number.isInteger(rawLuckyNum) && rawLuckyNum > 0 && rawLuckyNum <= 99) {
    const rawLuckyDate = luckyRes?.LuckyNumber?.LuckyNumberDay;
    luckyNumber = {
      number: rawLuckyNum,
      date:
        typeof rawLuckyDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawLuckyDate)
          ? rawLuckyDate.slice(0, 10)
          : todayYmd,
    };
  } else {
    try {
      const homeRes = await librusFetch(jar, 'https://synergia.librus.pl/uczen/index');
      if (homeRes.response.ok) {
        const html = await homeRes.response.text();
        const $ = cheerio.load(html);
        const luckyText = $('.luckyNumber b, .luckyNumber, #lucky-number').first().text().trim();
        const match = luckyText.match(/\b(\d{1,2})\b/);
        if (match) {
          const parsedNum = Number(match[1]);
          if (parsedNum > 0 && parsedNum <= 99) {
            luckyNumber = { number: parsedNum, date: todayYmd };
          }
        }
      }
    } catch {
      // Optional enrichment — ignore HTML fallback failures
    }
  }

  // Aggregate Attendance (Frekwencja) per subject from Gateway API
  const lessonToSubject = new Map<string, string>();
  for (const les of lessonsMetaRes?.Lessons ?? []) {
    if (les.Id !== undefined && les.Subject?.Id !== undefined) {
      const subName = subjectMap.get(String(les.Subject.Id));
      if (subName) lessonToSubject.set(String(les.Id), subName);
    }
  }

  const attTypeBucket = new Map<string, 'attended' | 'absent' | 'late' | 'ignore'>();
  for (const t of attendanceTypesRes?.Types ?? []) {
    if (t.Id === undefined) continue;
    const short = (t.Short || '').trim().toLowerCase();
    const name = (t.Name || '').trim().toLowerCase();
    if (short === 'sp' || name.includes('spóźn') || name.includes('spozn')) {
      attTypeBucket.set(String(t.Id), 'late');
    } else if (
      short === 'nb' ||
      short === 'u' ||
      short === 'us' ||
      name.includes('nieobecn')
    ) {
      attTypeBucket.set(String(t.Id), 'absent');
    } else if (
      short === 'ob' ||
      short === 'zw' ||
      t.IsPresenceKind === true ||
      name.includes('obecn') ||
      name.includes('zwoln')
    ) {
      attTypeBucket.set(String(t.Id), 'attended');
    } else {
      attTypeBucket.set(String(t.Id), 'ignore');
    }
  }

  const attendanceBySubject = new Map<string, AttendanceSubjectRecord>();
  for (const entry of attendancesRes?.Attendances ?? []) {
    const typeId = entry.Type?.Id !== undefined ? String(entry.Type.Id) : '';
    const bucket = attTypeBucket.get(typeId);
    if (!bucket || bucket === 'ignore') continue;
    const lessonId = entry.Lesson?.Id !== undefined ? String(entry.Lesson.Id) : '';
    const subject = lessonToSubject.get(lessonId) || 'Ogólna (Szkoła)';
    const rec = attendanceBySubject.get(subject) ?? {
      subject,
      attended: 0,
      absent: 0,
      late: 0,
    };
    if (bucket === 'attended') rec.attended += 1;
    else if (bucket === 'absent') rec.absent += 1;
    else if (bucket === 'late') rec.late += 1;
    attendanceBySubject.set(subject, rec);
  }
  const attendance = Array.from(attendanceBySubject.values()).sort((a, b) =>
    a.subject.localeCompare(b.subject, 'pl'),
  );

  const studentFirst = meRes?.Me?.Account?.FirstName || meRes?.Me?.User?.FirstName || '';
  const studentLast = meRes?.Me?.Account?.LastName || meRes?.Me?.User?.LastName || '';
  const studentName = [studentFirst, studentLast].filter(Boolean).join(' ').trim() || undefined;

  return {
    schemaVersion: 1,
    kind: 'daybell-librus-sync',
    syncedAt: new Date().toISOString(),
    source: options.source,
    weekStart,
    studentName,
    lessons,
    exemptions,
    tests,
    homework,
    oneOffTasks,
    messages,
    grades,
    attendance,
    luckyNumber,
  };
}
