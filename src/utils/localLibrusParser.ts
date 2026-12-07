import type {
  DayOfWeek,
  HomeworkItem,
  ImportBatchResult,
  LessonSlot,
  OneOffTask,
  ScheduleExemption,
  SchoolMessage,
  SchoolTest,
} from '../types';
import { addDaysYmd, daysBetweenYmd, getMondayYmd, parseYmd } from './packingEngine';
import { classifyLibrusEntry, detectOptionalSignal, foldPolish } from './librusClassifier';

const KNOWN_SUBJECTS: Array<{ canonical: string; patterns: string[] }> = [
  { canonical: 'Matematyka', patterns: ['matematyka', 'math', 'matma'] },
  { canonical: 'Język polski', patterns: ['język polski', 'jezyk polski', 'j. polski', 'polski', 'polish'] },
  { canonical: 'Język angielski', patterns: ['język angielski', 'jezyk angielski', 'j. angielski', 'angielski', 'english'] },
  { canonical: 'Język niemiecki', patterns: ['język niemiecki', 'jezyk niemiecki', 'j. niemiecki', 'niemiecki', 'german'] },
  { canonical: 'Język hiszpański', patterns: ['język hiszpański', 'jezyk hiszpanski', 'j. hiszpański', 'hiszpański', 'spanish'] },
  { canonical: 'Język francuski', patterns: ['język francuski', 'jezyk francuski', 'j. francuski', 'francuski', 'french'] },
  { canonical: 'Wychowanie fizyczne', patterns: ['wychowanie fizyczne', 'w-f', 'wf', 'pe'] },
  { canonical: 'Chemia', patterns: ['chemia', 'chemistry'] },
  { canonical: 'Fizyka', patterns: ['fizyka', 'physics'] },
  { canonical: 'Biologia', patterns: ['biologia', 'biology'] },
  { canonical: 'Geografia', patterns: ['geografia', 'geography'] },
  { canonical: 'Historia', patterns: ['historia', 'history'] },
  { canonical: 'Informatyka', patterns: ['informatyka', 'computer science', 'it'] },
  { canonical: 'WOS', patterns: ['wos', 'wiedza o społeczeństwie', 'wiedza o spoleczenstwie', 'civics'] },
  { canonical: 'EDB', patterns: ['edb', 'edukacja dla bezpieczeństwa', 'edukacja dla bezpieczenstwa'] },
  { canonical: 'Biznes i zarządzanie', patterns: ['biznes i zarządzanie', 'biznes i zarzadzanie', 'podstawy przedsiębiorczości'] },
  { canonical: 'Plastyka', patterns: ['plastyka', 'art'] },
  { canonical: 'Muzyka', patterns: ['muzyka', 'music'] },
  { canonical: 'Technika', patterns: ['technika'] },
  { canonical: 'Religia', patterns: ['religia', 'etyka'] },
  { canonical: 'Godzina wychowawcza', patterns: ['godzina wychowawcza', 'wychowawcza', 'zajęcia z wychowawcą'] },
];

const WEEKDAY_REGEXES: Array<{ dow: DayOfWeek; re: RegExp }> = [
  { dow: 1, re: /\b(poniedziałek|poniedzialek|pon\.?|monday|mon)\b/i },
  { dow: 2, re: /\b(wtorek|wt\.?|tuesday|tue)\b/i },
  { dow: 3, re: /\b(środa|sroda|śr\.?|sr\.?|wednesday|wed)\b/i },
  { dow: 4, re: /\b(czwartek|czw\.?|thursday|thu)\b/i },
  { dow: 5, re: /\b(piątek|piatek|pt\.?|friday|fri)\b/i },
];

function detectSubject(text: string): string | null {
  const lower = text.toLowerCase();
  for (const entry of KNOWN_SUBJECTS) {
    for (const pat of entry.patterns) {
      if (pat.length <= 2) {
        const re = new RegExp(`\\b${pat}\\b`, 'i');
        if (re.test(lower)) return entry.canonical;
      } else if (lower.includes(pat)) {
        return entry.canonical;
      }
    }
  }
  return null;
}

function detectWeekday(text: string): DayOfWeek | null {
  for (const w of WEEKDAY_REGEXES) {
    if (w.re.test(text)) return w.dow;
  }
  return null;
}

function extractDateFromLine(line: string, todayYmd: string, weekStartYmd: string): string | null {
  const iso = /\b(20\d{2})-(\d{2})-(\d{2})\b/.exec(line);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;

  const dmy = /\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/.exec(line);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  }

  const dm = /\b(\d{1,2})\.(\d{1,2})\b/.exec(line);
  if (dm) {
    const day = Number.parseInt(dm[1], 10);
    const month = Number.parseInt(dm[2], 10);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const year = parseYmd(todayYmd).getFullYear();
      const candidate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (daysBetweenYmd(todayYmd, candidate) < -60) {
        return `${year + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
      return candidate;
    }
  }

  if (/\b(jutro|tomorrow)\b/i.test(line)) return addDaysYmd(todayYmd, 1);
  if (/\b(dzisiaj|dziś|dzis|today)\b/i.test(line)) return todayYmd;

  const dow = detectWeekday(line);
  if (dow) {
    const inWeek = addDaysYmd(weekStartYmd, dow - 1);
    return inWeek >= todayYmd ? inWeek : addDaysYmd(inWeek, 7);
  }

  return null;
}

function padTime(h: string, m: string): string {
  return `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
}

interface StructuredLibrusBlock {
  date?: string;
  subject?: string;
  category?: string;
  teacher?: string;
  bodyLines: string[];
}

const FIELD_PREFIX_RE =
  /^(data|termin|przedmiot|kategoria|rodzaj|typ|nauczyciel|dodane\s+przez|opis|tre[sś][cć]|temat|klasa|nr\s+lekcji)\s*:\s*(.*)$/i;

/**
 * Detects whether pasted text looks like a structured Librus key-value copy (e.g.,
 * "Data: 2026-05-12 / Kategoria: Sprawdzian / Przedmiot: Matematyka / Opis: ...").
 */
function parseStructuredKeyValueBlocks(
  rawLines: string[],
  todayYmd: string,
  monday: string,
): StructuredLibrusBlock[] {
  let fieldCount = 0;
  for (const line of rawLines) {
    if (FIELD_PREFIX_RE.test(line)) fieldCount += 1;
  }
  if (fieldCount < 2) return [];

  const blocks: StructuredLibrusBlock[] = [];
  let current: StructuredLibrusBlock | null = null;

  const flush = () => {
    if (current && (current.bodyLines.length > 0 || current.category || current.subject)) {
      blocks.push(current);
    }
    current = null;
  };

  for (const line of rawLines) {
    const m = FIELD_PREFIX_RE.exec(line);
    if (m) {
      const key = m[1].toLowerCase();
      const val = m[2].trim();
      if (
        (key.startsWith('data') || key.startsWith('termin')) &&
        current &&
        (current.date || current.bodyLines.length > 0)
      ) {
        flush();
      }
      if (!current) current = { bodyLines: [] };

      if (key.startsWith('data') || key.startsWith('termin')) {
        current.date = extractDateFromLine(val, todayYmd, monday) || current.date;
      } else if (key.startsWith('przedmiot')) {
        current.subject = detectSubject(val) || val.slice(0, 60);
      } else if (key.startsWith('kategoria') || key.startsWith('rodzaj') || key.startsWith('typ')) {
        current.category = val.slice(0, 50);
      } else if (key.startsWith('nauczyciel') || key.startsWith('dodane')) {
        current.teacher = val.slice(0, 80);
      } else if (key.startsWith('opis') || key.startsWith('tre') || key.startsWith('temat')) {
        if (val) current.bodyLines.push(val);
      }
    } else if (current) {
      current.bodyLines.push(line);
    }
  }
  flush();
  return blocks;
}

/**
 * Instant, 100% browser-local 5-way parser for pasted Librus text (zero AI calls).
 * Handles:
 *  - Timetable lines (08:00 - 08:45 Matematyka s. 204)
 *  - Multi-line key:value Librus Terminarz / Zadania domowe copies
 *  - Tab-separated Librus table rows (Date \t Subject \t Category \t Description)
 *  - Single-line notes, exams, homework, action tasks, school notices, and cancellations
 *  - Automatic Optional vs. Mandatory detection ("dla chętnych", "poprawa", "konkurs", "dodatkowe")
 */
export function parseLibrusTextLocally(
  rawText: string,
  todayYmd: string,
  weekStartYmd: string,
): ImportBatchResult {
  const monday = getMondayYmd(weekStartYmd || todayYmd);
  const rawLines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const stamp = Date.now();
  const lessons: LessonSlot[] = [];
  const homework: HomeworkItem[] = [];
  const tests: SchoolTest[] = [];
  const oneOffTasks: OneOffTask[] = [];
  const exemptions: ScheduleExemption[] = [];
  const messages: SchoolMessage[] = [];

  const pushClassifiedEntry = (params: {
    category?: string;
    subject?: string;
    date?: string;
    teacher?: string;
    text: string;
    idx: number;
  }) => {
    const cleanText = params.text.trim();
    if (!cleanText && !params.category) return;

    const classification = classifyLibrusEntry({
      categoryName: params.category,
      title: cleanText.slice(0, 120),
      content: cleanText,
    });

    const resolvedSubject = params.subject || detectSubject(cleanText) || 'Szkoła';
    const resolvedDate = params.date || extractDateFromLine(cleanText, todayYmd, monday);
    const cleanedTitle = cleanText
      .replace(/\b20\d{2}-\d{2}-\d{2}\b|\b\d{1,2}[./]\d{1,2}(?:[./]20\d{2})?\b/g, '')
      .replace(/^[\s:–—|•-]+|[\s:–—|•-]+$/g, '')
      .trim();

    if (classification.kind === 'exemption') {
      exemptions.push({
        id: `loc-ex-${stamp}-${params.idx}`,
        date: resolvedDate || todayYmd,
        kind: classification.exemptionKind || 'skip-subject',
        subject: resolvedSubject !== 'Szkoła' ? resolvedSubject : undefined,
        reason: (cleanedTitle || params.category || 'Zmiana w planie (Librus)').slice(0, 180),
      });
      return;
    }

    if (classification.kind === 'exam') {
      const cat = classification.examCategory || params.category || 'Sprawdzian';
      const title = cleanedTitle || `${resolvedSubject} — ${cat}`;
      tests.push({
        id: `loc-test-${stamp}-${params.idx}`,
        date: resolvedDate || addDaysYmd(todayYmd, 3),
        subject: resolvedSubject,
        category: cat,
        title: title.slice(0, 130),
        description: cleanText.slice(0, 400) || title,
        teacher: params.teacher || '',
        source: 'librus-import',
        isOptional: classification.isOptional,
        optionalDecision: classification.isOptional ? 'pending' : undefined,
      });
      return;
    }

    if (classification.kind === 'task') {
      const deadline = resolvedDate || addDaysYmd(todayYmd, 2);
      oneOffTasks.push({
        id: `loc-task-${stamp}-${params.idx}`,
        title: (cleanedTitle || params.category || 'Zadanie szkolne').slice(0, 150),
        notes: cleanText.length > 150 ? cleanText.slice(0, 350) : undefined,
        priority: classification.isOptional ? 'normal' : 'urgent',
        location: 'at-school',
        beforeSubject: resolvedSubject !== 'Szkoła' ? resolvedSubject : undefined,
        deadlineDate: deadline,
        targetDate: deadline,
        completed: false,
        naturalSource: 'Librus Paste',
        isOptional: classification.isOptional,
        optionalDecision: classification.isOptional ? 'pending' : undefined,
      });
      return;
    }

    if (classification.kind === 'homework') {
      const title = cleanedTitle || `${resolvedSubject} — Praca domowa`;
      homework.push({
        id: `loc-hw-${stamp}-${params.idx}`,
        subject: resolvedSubject,
        dueDate: resolvedDate || addDaysYmd(todayYmd, 1),
        title: title.slice(0, 140),
        notes: cleanText.length > 140 ? cleanText.slice(0, 350) : undefined,
        neededSupplies: classification.neededSupplies,
        completed: false,
        source: 'import',
        isOptional: classification.isOptional,
        optionalDecision: classification.isOptional ? 'pending' : undefined,
      });
      return;
    }

    // School event / announcement / informational notice
    messages.push({
      id: `loc-msg-${stamp}-${params.idx}`,
      kind: 'announcement',
      title: (cleanedTitle || params.category || 'Ogłoszenie').slice(0, 120),
      author: params.teacher || 'Librus',
      date: resolvedDate || todayYmd,
      body: cleanText.slice(0, 3000),
      unread: true,
      source: 'import',
      channel: 'librus',
    });
  };

  // First check if pasted text uses structured Librus key-value blocks (Data: / Przedmiot: / Kategoria: / Opis:)
  const structuredBlocks = parseStructuredKeyValueBlocks(rawLines, todayYmd, monday);
  if (structuredBlocks.length > 0) {
    structuredBlocks.forEach((block, idx) => {
      pushClassifiedEntry({
        category: block.category,
        subject: block.subject,
        date: block.date,
        teacher: block.teacher,
        text: block.bodyLines.join('\n') || [block.category, block.subject].filter(Boolean).join(' — '),
        idx,
      });
    });
  } else {
    let activeDay: DayOfWeek = Math.min(5, Math.max(1, parseYmd(todayYmd).getDay() || 1)) as DayOfWeek;
    let activeContextDate: string | null = null;
    const lessonCounters: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const looseNoticeLines: string[] = [];

    for (let i = 0; i < rawLines.length; i++) {
      const line = rawLines[i];

      // Pure date heading line (e.g., "2026-05-14" or "Czwartek 14.05") -> sets context for following lines
      const pureDate = extractDateFromLine(line, todayYmd, monday);
      const headingDow = detectWeekday(line);
      if (
        line.length <= 30 &&
        !/\d{1,2}:\d{2}/.test(line) &&
        (headingDow || /^\d{4}-\d{2}-\d{2}$/.test(line) || /^\d{1,2}[./]\d{1,2}(?:[./]20\d{2})?$/.test(line)) &&
        !detectSubject(line) &&
        !/(sprawdzian|kartkowk|klasowk|zadani|wycieczk|odwolan|homework|test|quiz|egzamin|dyktand|kolokwi|zaliczeni|diagnoz|odpowiedz|popraw)/i.test(
          foldPolish(line),
        )
      ) {
        if (headingDow) activeDay = headingDow;
        if (pureDate) activeContextDate = pureDate;
        continue;
      }

      // 1. Timetable line with time range (e.g., "08:00 - 08:45 Matematyka s. 204")
      const timeMatch = /(\d{1,2}):(\d{2})\s*[-–—]\s*(\d{1,2}):(\d{2})/.exec(line);
      if (timeMatch) {
        const startTime = padTime(timeMatch[1], timeMatch[2]);
        const endTime = padTime(timeMatch[3], timeMatch[4]);
        const dow = headingDow ?? activeDay;
        const date = addDaysYmd(monday, dow - 1);
        const rest = line
          .replace(timeMatch[0], '')
          .replace(/^\d+\.\s*/, '')
          .trim();

        const roomMatch = /\b(?:s\.|sala|room)\s*([a-z0-9-]+)/i.exec(rest);
        const room = roomMatch ? roomMatch[1] : '';
        const isCancelled = /(odwołan|odwolan|cancel)/i.test(rest);
        const isSubstitution = /(zastępstw|zastepstw|substitut)/i.test(rest);

        const detected = detectSubject(rest);
        const cleanedSubject =
          detected ||
          rest
            .replace(/\b(?:s\.|sala|room)\s*[a-z0-9-]+/gi, '')
            .replace(/(odwołan\w*|odwolan\w*|cancelled|zastępstw\w*|zastepstw\w*|substitution)/gi, '')
            .replace(/[|•·-]+/g, ' ')
            .trim() ||
          'Lekcja';

        lessonCounters[dow] = (lessonCounters[dow] || 0) + 1;
        lessons.push({
          id: `loc-ls-${stamp}-${lessons.length}`,
          date,
          dayOfWeek: dow,
          lessonNumber: lessonCounters[dow],
          startTime,
          endTime,
          subject: cleanedSubject.slice(0, 60),
          teacher: '',
          room,
          isCancelled,
          isSubstitution,
        });
        continue;
      }

      // 2. Tab-separated Librus table row (e.g., "2026-05-14\tMatematyka\tSprawdzian\tFunkcje")
      if (line.includes('\t')) {
        const cols = line
          .split('\t')
          .map((c) => c.trim())
          .filter(Boolean);
        if (cols.length >= 2) {
          let rowDate: string | undefined;
          let rowSubject: string | undefined;
          let rowCategory: string | undefined;
          const descCols: string[] = [];

          for (const col of cols) {
            if (!rowDate) {
              const d = extractDateFromLine(col, todayYmd, monday);
              if (d && col.length <= 25) {
                rowDate = d;
                continue;
              }
            }
            if (!rowSubject) {
              const s = detectSubject(col);
              if (s && col.length <= 40) {
                rowSubject = s;
                continue;
              }
            }
            if (
              !rowCategory &&
              col.length <= 36 &&
              /(sprawdzian|kartk|klasowk|prac[ae]\s+(?:klasow|kontroln|pisemn|domow)|zadani|wycieczk|konkurs|popraw|odpowied|nieobecn|odwolan|informacj|inne|wydarzeni|konsultacj|test|quiz|egzamin|dyktand|zaliczeni|diagnoz|kolokwi|spr\.)/i.test(
                foldPolish(col),
              )
            ) {
              rowCategory = col;
              continue;
            }
            descCols.push(col);
          }

          pushClassifiedEntry({
            category: rowCategory,
            subject: rowSubject,
            date: rowDate || activeContextDate || undefined,
            text: descCols.join(' — ') || line.replace(/\t+/g, ' · '),
            idx: i,
          });
          continue;
        }
      }

      // 3. Smart single-line classification
      const classification = classifyLibrusEntry({ content: line });
      const hasDateOrSubject = Boolean(pureDate || detectSubject(line));
      if (classification.kind !== 'notice' || hasDateOrSubject) {
        pushClassifiedEntry({
          date: pureDate || activeContextDate || undefined,
          text: line,
          idx: i,
        });
      } else {
        looseNoticeLines.push(line);
      }
    }

    if (looseNoticeLines.length > 0 && (lessons.length === 0 || looseNoticeLines.join(' ').length >= 20)) {
      const combinedBody = looseNoticeLines.join('\n');
      messages.push({
        id: `loc-msg-${stamp}-loose`,
        kind: 'announcement',
        title: looseNoticeLines[0].slice(0, 90),
        author: 'Librus',
        date: activeContextDate || todayYmd,
        body: combinedBody.slice(0, 4000),
        unread: true,
        source: 'import',
        channel: 'librus',
      });
    }
  }

  return {
    summary: `Parsed locally (0 AI used): ${lessons.length} classes, ${tests.length} exams, ${homework.length} homework, ${oneOffTasks.length} tasks, ${messages.length} notices.`,
    lessons,
    homework,
    tests,
    oneOffTasks,
    exemptions,
    messages,
  };
}

/**
 * Generates a compact prompt the user can copy into their OWN Gemini/ChatGPT app
 * along with a Librus screenshot or copied text, then paste the JSON reply back into DayBell.
 */
export function buildOwnAiImportPrompt(todayYmd: string, weekStartYmd: string): string {
  return `Extract EVERY item from my Librus screenshot or text and classify each item accurately into the right bucket.
Today is ${todayYmd}. Monday of this week is ${weekStartYmd}.

STRICT CLASSIFICATION RULES:
1. "lessons": Weekly timetable slots (dayOfWeek 1=Mon..5=Fri, lessonNumber, startTime HH:MM, endTime HH:MM, subject, room, isCancelled).
2. "tests": ONLY real graded exams/quizzes/oral checks (Sprawdzian, Kartkówka, Praca klasowa, Odpowiedź ustna, Dyktando, Quiz, Poprawa). Set "isOptional": true for optional retakes ("poprawa", "dla chętnych").
3. "homework": ONLY real study homework or supplies to bring for a subject (Zadanie domowe, Praca domowa, Projekt, Prezentacja, Lektura). NEVER put school trips, parent meetings, or teacher absences here. Set "isOptional": true for "dla chętnych" / "zadanie dodatkowe" / extra credit.
4. "tasks": Action items like permission slips ("zgoda rodziców"), fees ("wpłata/składka"), contests ("konkurs" with isOptional: true), or forms to turn in.
5. "exemptions": Cancelled classes ("nieobecność nauczyciela", "odwołane") or early dismissals (kind: "skip-subject" | "early-dismissal" | "skip-item" | "add-item").
6. "messages": School trips ("wycieczka"), assemblies ("apel"), parent meetings ("zebranie"), general info/announcements that are NOT exams or homework.

Reply ONLY with valid JSON matching this exact schema (use empty arrays [] if none):
{
  "lessons": [{"dayOfWeek": 1, "date": "${weekStartYmd}", "lessonNumber": 1, "startTime": "08:00", "endTime": "08:45", "subject": "Matematyka", "room": "204", "isCancelled": false}],
  "tests": [{"date": "YYYY-MM-DD", "subject": "Matematyka", "category": "Sprawdzian", "title": "Funkcja kwadratowa", "description": "Dział 3", "isOptional": false}],
  "homework": [{"subject": "Plastyka", "dueDate": "YYYY-MM-DD", "title": "Praca akwarelowa", "neededSupplies": ["blok A3", "pędzle"], "isOptional": false}],
  "tasks": [{"title": "Oddać zgodę na wycieczkę", "deadlineDate": "YYYY-MM-DD", "priority": "urgent", "location": "at-school", "isOptional": false}],
  "exemptions": [{"date": "YYYY-MM-DD", "kind": "skip-subject", "subject": "Fizyka", "reason": "Nieobecność nauczyciela"}],
  "messages": [{"kind": "announcement", "title": "Wycieczka klasowa", "author": "Wychowawca", "date": "${todayYmd}", "body": "Szczegóły wydarzenia"}]
}`;
}

function sanitizeYmd(val: unknown, fallback: string): string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim()) ? val.trim() : fallback;
}

function sanitizeHhmm(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const m = /(\d{1,2}):(\d{2})/.exec(val.trim());
  if (!m) return fallback;
  return `${m[1].padStart(2, '0')}:${m[2]}`;
}

function sanitizeStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen) || fallback;
}

function resolveLessonDayOfWeek(rawDay: unknown, rawDate: unknown): DayOfWeek {
  if (typeof rawDay === 'number' && rawDay >= 1 && rawDay <= 5) {
    return Math.floor(rawDay) as DayOfWeek;
  }
  if (typeof rawDay === 'string') {
    const trimmed = rawDay.trim();
    const numeric = Number(trimmed);
    if (!Number.isNaN(numeric) && numeric >= 1 && numeric <= 5) {
      return Math.floor(numeric) as DayOfWeek;
    }
    const detected = detectWeekday(trimmed);
    if (detected) return detected;
  }
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
    const jsDay = parseYmd(rawDate.trim()).getDay();
    if (jsDay >= 1 && jsDay <= 5) return jsDay as DayOfWeek;
  }
  return 1;
}

function extractRawLessonsArray(obj: Record<string, unknown>): Array<Record<string, unknown>> {
  const candidates = [obj.lessons, obj.timetable, obj.schedule, obj.classes, obj.plan, obj.planLekcji];
  for (const cand of candidates) {
    if (Array.isArray(cand)) {
      return cand
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 120);
    }
    if (cand && typeof cand === 'object' && !Array.isArray(cand)) {
      const flattened: Array<Record<string, unknown>> = [];
      for (const [dayKey, dayVal] of Object.entries(cand as Record<string, unknown>)) {
        const dow = detectWeekday(dayKey);
        if (Array.isArray(dayVal)) {
          for (const entry of dayVal) {
            if (entry && typeof entry === 'object') {
              flattened.push({
                ...(entry as Record<string, unknown>),
                dayOfWeek: (entry as Record<string, unknown>).dayOfWeek ?? dow ?? dayKey,
              });
            }
          }
        }
      }
      if (flattened.length > 0) return flattened.slice(0, 120);
    }
  }
  return [];
}

/**
 * Safely parses & validates JSON copied from the user's own Gemini/ChatGPT app.
 */
export function parseOwnAiJsonResponse(
  rawInput: string,
  todayYmd: string,
  weekStartYmd: string,
): { ok: true; batch: ImportBatchResult } | { ok: false; error: string } {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste the JSON reply from your own Gemini or ChatGPT app first.' };
  }

  let candidate = trimmed;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  if (fenced) {
    candidate = fenced[1].trim();
  } else {
    const firstObj = trimmed.indexOf('{');
    const firstArr = trimmed.indexOf('[');
    if (firstArr >= 0 && (firstObj < 0 || firstArr < firstObj)) {
      const lastArr = trimmed.lastIndexOf(']');
      if (lastArr > firstArr) candidate = trimmed.slice(firstArr, lastArr + 1);
    } else if (firstObj >= 0) {
      const lastObj = trimmed.lastIndexOf('}');
      if (lastObj > firstObj) candidate = trimmed.slice(firstObj, lastObj + 1);
    }
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return {
      ok: false,
      error: 'Could not read valid JSON. Copy the entire JSON block from your AI app and paste it here.',
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Expected a JSON object with lessons, homework, tests, or messages.' };
  }

  const obj: Record<string, unknown> = Array.isArray(parsed)
    ? { lessons: parsed }
    : (parsed as Record<string, unknown>);
  const stamp = Date.now();
  const monday = getMondayYmd(weekStartYmd || todayYmd);

  const rawLessons = extractRawLessonsArray(obj);
  const perDayCounter: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const lessons: LessonSlot[] = rawLessons
    .map((l, idx) => {
      const dow = resolveLessonDayOfWeek(l.dayOfWeek ?? l.day ?? l.weekday, l.date);
      const defaultDate = addDaysYmd(monday, dow - 1);
      perDayCounter[dow] = (perDayCounter[dow] || 0) + 1;
      const rawNum = Number(l.lessonNumber ?? l.period ?? l.number ?? l.nr);
      const lessonNum = !Number.isNaN(rawNum) && rawNum > 0 ? Math.floor(rawNum) : perDayCounter[dow];
      const subject = sanitizeStr(l.subject ?? l.name ?? l.title ?? l.przedmiot, 80, '');
      if (!subject) return null;

      let startCandidate = l.startTime ?? l.start ?? l.from;
      let endCandidate = l.endTime ?? l.end ?? l.to;
      if (typeof l.time === 'string' && l.time.includes('-')) {
        const [tStart, tEnd] = l.time.split('-');
        startCandidate = startCandidate ?? tStart;
        endCandidate = endCandidate ?? tEnd;
      }

      const startHour = Math.min(20, 7 + lessonNum);
      return {
        id: `ownai-ls-${stamp}-${idx}`,
        date: sanitizeYmd(l.date, defaultDate),
        dayOfWeek: dow,
        lessonNumber: lessonNum,
        startTime: sanitizeHhmm(startCandidate, `${String(startHour).padStart(2, '0')}:00`),
        endTime: sanitizeHhmm(endCandidate, `${String(startHour).padStart(2, '0')}:45`),
        subject,
        teacher: sanitizeStr(l.teacher ?? l.nauczyciel, 80, ''),
        room: sanitizeStr(l.room ?? l.sala, 30, ''),
        isCancelled: Boolean(l.isCancelled ?? l.cancelled),
        isSubstitution: Boolean(l.isSubstitution ?? l.substitution),
        note: sanitizeStr(l.note ?? l.notes, 200) || undefined,
      } as LessonSlot;
    })
    .filter((item): item is LessonSlot => item !== null);

  const rawHomework = Array.isArray(obj.homework) ? obj.homework.slice(0, 60) : [];
  const homework: HomeworkItem[] = [];
  const promotedTests: SchoolTest[] = [];

  rawHomework
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .forEach((h, idx) => {
      const title = sanitizeStr(h.title, 180, 'Praca domowa');
      const notes = sanitizeStr(h.notes, 300) || undefined;
      const subject = sanitizeStr(h.subject, 80, 'Ogólne');
      const dueDate = sanitizeYmd(h.dueDate ?? h.date, addDaysYmd(todayYmd, 1));
      const cls = classifyLibrusEntry({ title, content: notes });
      const explicitOptional =
        typeof h.isOptional === 'boolean'
          ? h.isOptional
          : typeof h.optional === 'boolean'
            ? h.optional
            : undefined;
      const isOptional =
        explicitOptional !== undefined
          ? explicitOptional
          : cls.isOptional || detectOptionalSignal('', `${title} ${notes ?? ''}`).isOptional;

      if (cls.kind === 'exam') {
        promotedTests.push({
          id: `ownai-hwtest-${stamp}-${idx}`,
          date: dueDate,
          subject,
          category: cls.examCategory || 'Sprawdzian',
          title,
          description: notes || title,
          teacher: '',
          source: 'librus-import',
          isOptional,
          optionalDecision: isOptional ? 'pending' : undefined,
        });
        return;
      }

      homework.push({
        id: `ownai-hw-${stamp}-${idx}`,
        subject,
        dueDate,
        title,
        notes,
        neededSupplies: Array.isArray(h.neededSupplies)
          ? h.neededSupplies
              .map((s) => sanitizeStr(s, 80))
              .filter(Boolean)
              .slice(0, 15)
          : cls.neededSupplies,
        completed: false,
        source: 'import',
        isOptional,
        optionalDecision: isOptional ? 'pending' : undefined,
      });
    });

  const rawTests = Array.isArray(obj.tests) ? obj.tests.slice(0, 40) : [];
  const tests: SchoolTest[] = [
    ...rawTests
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((t, idx) => {
        const category = sanitizeStr(t.category, 40, 'Sprawdzian');
        const title = sanitizeStr(t.title, 160, 'Sprawdzian');
        const description = sanitizeStr(t.description, 400, title);
        const explicitOptional =
          typeof t.isOptional === 'boolean'
            ? t.isOptional
            : typeof t.optional === 'boolean'
              ? t.optional
              : undefined;
        const isOptional =
          explicitOptional !== undefined
            ? explicitOptional
            : detectOptionalSignal(category, `${title} ${description}`).isOptional;

        return {
          id: `ownai-test-${stamp}-${idx}`,
          date: sanitizeYmd(t.date, addDaysYmd(todayYmd, 3)),
          subject: sanitizeStr(t.subject, 80, 'Ogólne'),
          category,
          title,
          description,
          teacher: sanitizeStr(t.teacher, 80, ''),
          source: 'librus-import' as const,
          isOptional,
          optionalDecision: isOptional ? ('pending' as const) : undefined,
        };
      }),
    ...promotedTests,
  ];

  const rawTasks = Array.isArray(obj.tasks)
    ? obj.tasks.slice(0, 40)
    : Array.isArray(obj.oneOffTasks)
      ? obj.oneOffTasks.slice(0, 40)
      : [];
  const oneOffTasks: OneOffTask[] = rawTasks
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((tk, idx) => {
      const title = sanitizeStr(tk.title, 160, '');
      if (!title) return null;
      const notes = sanitizeStr(tk.notes, 300) || undefined;
      const deadlineDate = sanitizeYmd(tk.deadlineDate ?? tk.date, addDaysYmd(todayYmd, 2));
      const targetDate = sanitizeYmd(tk.targetDate, deadlineDate);
      const explicitOptional =
        typeof tk.isOptional === 'boolean'
          ? tk.isOptional
          : typeof tk.optional === 'boolean'
            ? tk.optional
            : undefined;
      const isOptional =
        explicitOptional !== undefined
          ? explicitOptional
          : detectOptionalSignal('', `${title} ${notes ?? ''}`).isOptional;
      const rawLoc = sanitizeStr(tk.location, 24, 'at-school');
      const location: OneOffTask['location'] =
        rawLoc === 'at-school' || rawLoc === 'after-school' || rawLoc === 'at-home' || rawLoc === 'anywhere'
          ? rawLoc
          : 'at-school';

      return {
        id: `ownai-task-${stamp}-${idx}`,
        title,
        notes,
        priority: tk.priority === 'urgent' ? 'urgent' : 'normal',
        location,
        beforeSubject: sanitizeStr(tk.beforeSubject, 80) || undefined,
        deadlineDate,
        targetDate,
        completed: false,
        naturalSource: 'Own-AI Import',
        isOptional,
        optionalDecision: isOptional ? 'pending' : undefined,
      } as OneOffTask;
    })
    .filter((item): item is OneOffTask => item !== null);

  const rawExemptions = Array.isArray(obj.exemptions) ? obj.exemptions.slice(0, 30) : [];
  const exemptions: ScheduleExemption[] = rawExemptions
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((ex, idx) => {
      const rawKind = sanitizeStr(ex.kind, 30, 'skip-subject');
      const kind: ScheduleExemption['kind'] =
        rawKind === 'skip-subject' ||
        rawKind === 'skip-item' ||
        rawKind === 'add-item' ||
        rawKind === 'early-dismissal'
          ? rawKind
          : 'skip-subject';
      return {
        id: `ownai-ex-${stamp}-${idx}`,
        date: sanitizeYmd(ex.date, todayYmd),
        kind,
        subject: sanitizeStr(ex.subject, 80) || undefined,
        itemLabel: sanitizeStr(ex.itemLabel, 80) || undefined,
        customDismissalTime: sanitizeStr(ex.customDismissalTime, 10) || undefined,
        reason: sanitizeStr(ex.reason, 220, 'Zmiana planu'),
      };
    });

  const rawMessages = Array.isArray(obj.messages) ? obj.messages.slice(0, 40) : [];
  const messages: SchoolMessage[] = rawMessages
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map(
      (m, idx): SchoolMessage => ({
        id: `ownai-msg-${stamp}-${idx}`,
        kind: m.kind === 'message' ? 'message' : 'announcement',
        title: sanitizeStr(m.title, 160, 'Ogłoszenie'),
        author: sanitizeStr(m.author, 80, 'Nauczyciel'),
        date: sanitizeYmd(m.date, todayYmd),
        body: sanitizeStr(m.body, 3000, ''),
        unread: true,
        source: 'import',
        channel: 'librus',
      }),
    )
    .filter((m) => m.body.length > 0);

  if (
    lessons.length +
      homework.length +
      tests.length +
      oneOffTasks.length +
      exemptions.length +
      messages.length ===
    0
  ) {
    return {
      ok: false,
      error: 'The JSON was valid, but contained 0 lessons, homework, tests, tasks, or messages.',
    };
  }

  return {
    ok: true,
    batch: {
      summary: `${lessons.length} lekcji · ${tests.length} sprawdzianów · ${homework.length} zadań domowych · ${oneOffTasks.length} zadań · ${messages.length} ogłoszeń`,
      lessons,
      homework,
      tests,
      oneOffTasks,
      exemptions,
      messages,
    },
  };
}
