import type {
  AiCatchUpDigest,
  AiCatchUpExemptionDraft,
  AiCatchUpHomeworkDraft,
  AiCatchUpTaskDraft,
  AiCatchUpTestDraft,
  AppLanguage,
  ExemptionKind,
  SchoolMessage,
  TaskLocationConstraint,
} from '../types';
import { tr } from './i18n';
import { classifyLibrusEntry, detectOptionalSignal } from './librusClassifier';

const POLISH_MONTHS: Record<string, number> = {
  styczen: 1,
  stycznia: 1,
  styc: 1,
  luty: 2,
  lutego: 2,
  marzec: 3,
  marca: 3,
  kwiecien: 4,
  kwietnia: 4,
  maj: 5,
  maja: 5,
  czerwiec: 6,
  czerwca: 6,
  lipiec: 7,
  lipca: 7,
  sierpien: 8,
  sierpnia: 8,
  wrzesien: 9,
  wrzesnia: 9,
  pazdziernik: 10,
  pazdziernika: 10,
  listopad: 11,
  listopada: 11,
  grudzien: 12,
  grudnia: 12,
};

const ENGLISH_MONTHS: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const SUBJECT_ALIAS_PATTERNS: Array<{ aliasRegex: RegExp; targetTokens: string[] }> = [
  { aliasRegex: /\b(?:wf|w-f|w\.f\.|wychowania\s+fizycznego|wychowanie\s+fizyczne|gimnastyk)/i, targetTokens: ['wychowanie fizyczne', 'wf'] },
  { aliasRegex: /\b(?:j\.?\s*pol(?:ski|skiego)?|jezyka?\s+polsk|polsk(?:i|iego|im))\b/i, targetTokens: ['jezyk polski', 'polski'] },
  { aliasRegex: /\b(?:j\.?\s*ang(?:ielski|ielskiego)?|jezyka?\s+angielsk|angielsk(?:i|iego|im))\b/i, targetTokens: ['jezyk angielski', 'angielski'] },
  { aliasRegex: /\b(?:j\.?\s*niem(?:iecki|ieckiego)?|jezyka?\s+niemieck|niemieck(?:i|iego|im))\b/i, targetTokens: ['jezyk niemiecki', 'niemiecki'] },
  { aliasRegex: /\b(?:j\.?\s*hiszp|hiszpansk)/i, targetTokens: ['jezyk hiszpanski', 'hiszpanski'] },
  { aliasRegex: /\b(?:j\.?\s*franc|francusk)/i, targetTokens: ['jezyk francuski', 'francuski'] },
  { aliasRegex: /\b(?:wos|wiedza\s+o\s+spoleczenstwie|wiedzy\s+o\s+spoleczenstwie)\b/i, targetTokens: ['wiedza o spoleczenstwie', 'wos'] },
  { aliasRegex: /\b(?:edb|edukacj[ai]\s+dla\s+bezpieczenstwa)\b/i, targetTokens: ['edukacja dla bezpieczenstwa', 'edb'] },
  { aliasRegex: /\b(?:wdz|wychowani[ae]\s+do\s+zycia)\b/i, targetTokens: ['wychowanie do zycia', 'wdz'] },
  { aliasRegex: /\b(?:godz\.?\s*wych|godzin[ay]\s+wychowawcz|zajeci[ae]\s+z\s+wychowawca)\b/i, targetTokens: ['godzina wychowawcza', 'wychowawcza', 'zajecia z wychowawca'] },
  { aliasRegex: /\b(?:matm[ay]|matematy[ck])/i, targetTokens: ['matematyka'] },
  { aliasRegex: /\b(?:histori[iaey]|historyczn)/i, targetTokens: ['historia'] },
  { aliasRegex: /\b(?:biologi[iaey])/i, targetTokens: ['biologia'] },
  { aliasRegex: /\b(?:geografi[iaey])/i, targetTokens: ['geografia'] },
  { aliasRegex: /\b(?:chemi[iaey])/i, targetTokens: ['chemia'] },
  { aliasRegex: /\b(?:fizy[ck][iaey]?)/i, targetTokens: ['fizyka'] },
  { aliasRegex: /\b(?:informaty[ck])/i, targetTokens: ['informatyka'] },
  { aliasRegex: /\b(?:plasty[ck])/i, targetTokens: ['plastyka'] },
  { aliasRegex: /\b(?:muzy[ck])/i, targetTokens: ['muzyka'] },
  { aliasRegex: /\b(?:techni[ck])/i, targetTokens: ['technika'] },
  { aliasRegex: /\b(?:religi[iaey])/i, targetTokens: ['religia'] },
  { aliasRegex: /\b(?:etyk[ai]|etyce)\b/i, targetTokens: ['etyka'] },
];

export function normalizePolishText(input: string): string {
  return input
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isValidYmd(value: string | undefined | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function formatYmdParts(year: number, month: number, day: number): string | null {
  const candidate = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return isValidYmd(candidate) ? candidate : null;
}

function diffDaysYmd(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const ta = Date.UTC(ay, am - 1, ad);
  const tb = Date.UTC(by, bm - 1, bd);
  return Math.round((tb - ta) / 86_400_000);
}

function addDaysYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + delta);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function inferYearForMonthDay(month: number, day: number, referenceYmd: string): number {
  const refYear = Number(referenceYmd.slice(0, 4)) || new Date().getFullYear();
  const refMonth = Number(referenceYmd.slice(5, 7)) || 1;
  // If we're in Nov/Dec and the message mentions Jan/Feb, infer next year;
  // if we're in Jan/Feb and it mentions Nov/Dec, infer previous year.
  if (refMonth >= 11 && month <= 2) return refYear + 1;
  if (refMonth <= 2 && month >= 11) return refYear - 1;
  return refYear;
}

export function compareMessagesNewestFirst(a: SchoolMessage, b: SchoolMessage): number {
  const dateCmp = (b.date || '').localeCompare(a.date || '');
  if (dateCmp !== 0) return dateCmp;
  return (b.id || '').localeCompare(a.id || '');
}

export interface MessageLinkAnalysis {
  mentionedDates: string[];
  activeDates: string[];
  linkedSubjects: string[];
  primaryDate: string;
  primarySubject?: string;
}

export function extractMentionedDatesFromText(text: string, referenceYmd: string): string[] {
  const found = new Set<string>();
  const normalized = normalizePolishText(text);

  // 1. ISO YYYY-MM-DD
  for (const match of text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)) {
    const ymd = formatYmdParts(Number(match[1]), Number(match[2]), Number(match[3]));
    if (ymd) found.add(ymd);
  }

  // 2. DD.MM.YYYY or DD/MM/YYYY
  for (const match of text.matchAll(/\b(\d{1,2})[./](\d{1,2})[./](20\d{2})\b/g)) {
    const ymd = formatYmdParts(Number(match[3]), Number(match[2]), Number(match[1]));
    if (ymd) found.add(ymd);
  }

  // 3. DD.MM (skip time patterns like 12:30 and decimal numbers followed by currency/units)
  for (const match of text.matchAll(/(?<![\d:])\b(\d{1,2})\.(\d{1,2})\b(?![.\d])/g)) {
    const day = Number(match[1]);
    const month = Number(match[2]);
    if (day >= 1 && day <= 31 && month >= 1 && month <= 12) {
      const year = inferYearForMonthDay(month, day, referenceYmd);
      const ymd = formatYmdParts(year, month, day);
      if (ymd) found.add(ymd);
    }
  }

  // 4. Polish written dates: "15 maja", "4 grudnia 2026"
  for (const match of normalized.matchAll(/\b(\d{1,2})\s+([a-z]{3,14})(?:\s+(20\d{2}))?\b/g)) {
    const day = Number(match[1]);
    const monthToken = match[2];
    const month = POLISH_MONTHS[monthToken] ?? ENGLISH_MONTHS[monthToken];
    if (month && day >= 1 && day <= 31) {
      const year = match[3] ? Number(match[3]) : inferYearForMonthDay(month, day, referenceYmd);
      const ymd = formatYmdParts(year, month, day);
      if (ymd) found.add(ymd);
    }
  }

  // 5. English Month Day: "May 15", "Dec 4, 2026"
  for (const match of normalized.matchAll(/\b([a-z]{3,10})\s+(\d{1,2})(?:,?\s+(20\d{2}))?\b/g)) {
    const month = ENGLISH_MONTHS[match[1]];
    const day = Number(match[2]);
    if (month && day >= 1 && day <= 31) {
      const year = match[3] ? Number(match[3]) : inferYearForMonthDay(month, day, referenceYmd);
      const ymd = formatYmdParts(year, month, day);
      if (ymd) found.add(ymd);
    }
  }

  return Array.from(found).sort();
}

export function matchSubjectsFromText(text: string, timetableSubjects: string[]): string[] {
  if (!text.trim() || timetableSubjects.length === 0) return [];
  const normalizedText = normalizePolishText(text);
  const uniqueSubjects = Array.from(new Set(timetableSubjects.map((s) => s.trim()).filter(Boolean)));
  const matched: string[] = [];

  for (const subject of uniqueSubjects) {
    const normSub = normalizePolishText(subject);
    if (!normSub) continue;

    // Direct normalized substring match
    if (normSub.length >= 3 && normalizedText.includes(normSub)) {
      matched.push(subject);
      continue;
    }

    // Stem match for significant words in the subject name (e.g. "matematyka" -> "matematyk")
    const words = normSub.split(' ').filter((w) => w.length >= 5 && w !== 'jezyk' && w !== 'zajecia');
    const stemMatched = words.some((word) => {
      const stem = word.slice(0, Math.max(5, word.length - 2));
      return normalizedText.includes(stem);
    });
    if (stemMatched) {
      matched.push(subject);
      continue;
    }

    // Polish school alias patterns
    const aliasHit = SUBJECT_ALIAS_PATTERNS.some(
      (rule) =>
        rule.targetTokens.some((tok) => normSub.includes(tok)) &&
        rule.aliasRegex.test(normalizedText),
    );
    if (aliasHit) {
      matched.push(subject);
    }
  }

  return matched;
}

export function analyzeMessageLinks(
  msg: SchoolMessage,
  timetableSubjects: string[],
  todayYmd: string,
): MessageLinkAnalysis {
  const combinedText = `${msg.title || ''}\n${msg.body || ''}`;
  const startDate = isValidYmd(msg.date?.slice(0, 10)) ? msg.date.slice(0, 10) : todayYmd;
  const mentionedDates = extractMentionedDatesFromText(combinedText, startDate);

  const activeSet = new Set<string>(mentionedDates);
  if (msg.kind === 'announcement') {
    activeSet.add(startDate);
    if (isValidYmd(msg.endDate) && msg.endDate >= startDate) {
      const span = diffDaysYmd(startDate, msg.endDate);
      // Expand reasonable multi-day notice ranges (up to 14 days) so short school notices show across their active window
      if (span >= 0 && span <= 14) {
        for (let i = 0; i <= span; i++) {
          activeSet.add(addDaysYmd(startDate, i));
        }
      }
    }
  }

  const activeDates = Array.from(activeSet).sort();
  const linkedSubjects = matchSubjectsFromText(combinedText, timetableSubjects);

  // Pick the best target date for 1-tap conversion: prefer earliest mentioned date >= todayYmd,
  // else latest mentioned date, else endDate (if upcoming), else todayYmd
  const upcomingMentioned = mentionedDates.find((d) => d >= todayYmd);
  const primaryDate =
    upcomingMentioned ||
    (mentionedDates.length > 0 ? mentionedDates[mentionedDates.length - 1] : null) ||
    (isValidYmd(msg.endDate) && msg.endDate >= todayYmd ? msg.endDate : null) ||
    (startDate >= todayYmd ? startDate : todayYmd);

  return {
    mentionedDates,
    activeDates,
    linkedSubjects,
    primaryDate,
    primarySubject: linkedSubjects[0],
  };
}

export interface DateNoticesResult {
  dayNotices: Array<{ message: SchoolMessage; analysis: MessageLinkAnalysis }>;
  noticesBySubject: Record<string, Array<{ message: SchoolMessage; analysis: MessageLinkAnalysis }>>;
}

export function getActiveNoticesForDate(
  messages: SchoolMessage[],
  dateYmd: string,
  timetableSubjects: string[],
  todayYmd: string,
): DateNoticesResult {
  const activeMessages = messages
    .filter((m) => !m.dismissed)
    .sort((a, b) => {
      const aUnread = a.unread !== false ? 1 : 0;
      const bUnread = b.unread !== false ? 1 : 0;
      if (aUnread !== bUnread) return bUnread - aUnread;
      return compareMessagesNewestFirst(a, b);
    });

  const dayNotices: Array<{ message: SchoolMessage; analysis: MessageLinkAnalysis }> = [];
  const noticesBySubject: Record<
    string,
    Array<{ message: SchoolMessage; analysis: MessageLinkAnalysis }>
  > = {};

  for (const msg of activeMessages) {
    const analysis = analyzeMessageLinks(msg, timetableSubjects, todayYmd);
    const startDate = isValidYmd(msg.date?.slice(0, 10)) ? msg.date.slice(0, 10) : todayYmd;
    const isMentioningDate = analysis.mentionedDates.includes(dateYmd);
    const isWithinNoticeRange =
      msg.kind === 'announcement' &&
      isValidYmd(msg.endDate) &&
      startDate <= dateYmd &&
      dateYmd <= msg.endDate &&
      diffDaysYmd(startDate, msg.endDate) <= 21;
    const isPublishedOnDate = msg.kind === 'announcement' && startDate === dateYmd;

    if (isMentioningDate || isWithinNoticeRange || isPublishedOnDate) {
      dayNotices.push({ message: msg, analysis });
    }

    // Subject-linked notices: attach to matching lessons on `dateYmd` when either active on `dateYmd`
    // OR posted recently (within 10 days before `dateYmd` and not explicitly dated for a different day)
    if (analysis.linkedSubjects.length > 0) {
      const ageFromPost = diffDaysYmd(startDate, dateYmd);
      const recentRelevant =
        ageFromPost >= 0 &&
        ageFromPost <= 10 &&
        (analysis.mentionedDates.length === 0 || isMentioningDate);

      if (isMentioningDate || isWithinNoticeRange || isPublishedOnDate || recentRelevant) {
        for (const subject of analysis.linkedSubjects) {
          const key = normalizePolishText(subject);
          if (!noticesBySubject[key]) noticesBySubject[key] = [];
          if (!noticesBySubject[key].some((entry) => entry.message.id === msg.id)) {
            noticesBySubject[key].push({ message: msg, analysis });
          }
        }
      }
    }
  }

  return { dayNotices, noticesBySubject };
}

/**
 * Collects all non-dismissed messages and ogłoszenia newer than the most recently read item.
 * Falls back to all unread non-dismissed items if nothing has been read yet (capped at 25 newest).
 */
export function getMessagesAfterLastRead(messages: SchoolMessage[]): SchoolMessage[] {
  const active = messages.filter((m) => !m.dismissed).sort(compareMessagesNewestFirst);
  if (active.length === 0) return [];

  const lastReadIdx = active.findIndex((m) => m.unread === false);
  if (lastReadIdx === -1) {
    // None read yet -> include all unread active messages (newest 25)
    return active.filter((m) => m.unread !== false).slice(0, 25);
  }
  if (lastReadIdx > 0) {
    // Every message & ogłoszenie strictly newer than the last read one
    return active.slice(0, lastReadIdx).slice(0, 25);
  }
  // Newest message is already read -> fall back to any remaining unread items below it
  return active.filter((m) => m.unread !== false).slice(0, 25);
}

export function formatMessageChannelLabel(
  channel: SchoolMessage['channel'],
  lang: AppLanguage,
): string {
  switch (channel) {
    case 'discord':
      return 'Discord';
    case 'messenger':
      return 'Messenger';
    case 'classroom':
      return 'Google Classroom';
    case 'gmail':
      return 'Gmail';
    case 'voice':
      return tr(lang, 'Notatka głosowa', 'Voice Note');
    case 'whiteboard':
      return tr(lang, 'Tablica', 'Whiteboard');
    case 'librus':
    default:
      return 'Librus';
  }
}

/**
 * Builds a copy-ready prompt + full message/ogłoszenia bodies for any external AI (ChatGPT, Gemini, Claude)
 * returning DayBell's preset JSON schema (`daybell-ai-messages-digest`) for instant calendar import
 * + TL;DR Catch-Up Summary popup.
 */
export function buildOwnAiMessagesDigestPrompt(params: {
  messages: SchoolMessage[];
  timetableSubjects: string[];
  todayYmd: string;
  lang: AppLanguage;
}): string {
  const { messages, timetableSubjects, todayYmd, lang } = params;
  const uniqueSubjects = Array.from(new Set(timetableSubjects.map((s) => s.trim()).filter(Boolean)));
  const subjectList = uniqueSubjects.length > 0 ? uniqueSubjects.join(', ') : '(brak / none)';

  const formattedMessages = messages
    .map((m, idx) => {
      const kindLabel =
        m.kind === 'announcement'
          ? tr(lang, 'OGŁOSZENIE', 'ANNOUNCEMENT')
          : tr(lang, 'WIADOMOŚĆ', 'MESSAGE');
      const sourceLabel = formatMessageChannelLabel(m.channel, lang);
      const sourceMeta = m.channelDetail ? `${sourceLabel} (${m.channelDetail})` : sourceLabel;
      const dateStr = m.endDate ? `${m.date} -> ${m.endDate}` : m.date;
      const bodyText = (m.body || m.title || '').trim().slice(0, 2500);
      return [
        `--- [${idx + 1}] ${kindLabel} | ${sourceMeta} | ${dateStr} | ${m.author} ---`,
        `${tr(lang, 'Tytuł', 'Title')}: ${m.title}`,
        `${tr(lang, 'Treść', 'Body')}:\n${bodyText}`,
      ].join('\n');
    })
    .join('\n\n');

  const schemaExample = buildDayBellDigestSchemaExample(lang);

  if (lang === 'pl') {
    return [
      'Jesteś asystentem ucznia w aplikacji DayBell. Przeanalizuj poniższe nieprzeczytane wiadomości, ogłoszenia i notatki szkolne (z Librusa, Discorda, Messengera, Classroom, Gmaila lub lekcji).',
      `Dzisiejsza data: ${todayYmd}`,
      `Przedmioty z mojego planu lekcji (używaj dokładnie tych nazw, jeśli pasują): ${subjectList}`,
      '',
      'ZADANIE:',
      '1. Napisz zwięzłe, przyjazne podsumowanie najważniejszych spraw (summaryHeadline + 2–6 krótkich punktów keyTakeaways) dla kogoś, komu nie chce się czytać wszystkich długich wiadomości.',
      '2. Rozróżniaj dokładnie kategorie: tests (TYLKO prawdziwe sprawdziany, kartkówki, odpowiedzi ustne, poprawy), homework (TYLKO prawdziwe zadania domowe i potrzebne materiały z przedmiotu), tasks (sprawy organizacyjne: zgody, opłaty, konkursy, formularze) oraz exemptions (odwołane lekcje, wcześniejsze wyjście, co dodatkowego zabrać). Wycieczki i zwykłe informacje wpisz w keyTakeaways, a nie jako zadanie domowe!',
      '3. Dla każdego wpisu w tests, homework i tasks ustaw "isOptional": true, jeśli jest nieobowiązkowy ("dla chętnych", "dodatkowe", "poprawa", "konkurs", "konsultacje", "na 6"), albo false, jeśli jest obowiązkowy.',
      '4. Dla exemptions używaj wyłącznie kind: "skip-subject" (odwołana lekcja), "skip-item" (czego nie brać), "add-item" (co dodatkowego zabrać), lub "early-dismissal" (wcześniejsze wyjście ze szkoły, podaj customDismissalTime "HH:MM").',
      '5. Dla tasks używaj priority: "urgent" lub "normal" oraz location: "at-school" | "after-school" | "at-home" | "anywhere".',
      '6. Wszystkie daty podaj w formacie YYYY-MM-DD (przelicz "jutro", "w piątek", "za tydzień" względem dzisiejszej daty). Jeśli dana tablica nie ma elementów, zwróć pustą tablicę [].',
      '7. Zwróć WYŁĄCZNIE poprawny obiekt JSON (bez dodatkowego komentarza przed ani po) w dokładnie poniższym formacie:',
      '',
      '```json',
      schemaExample,
      '```',
      '',
      `WIADOMOŚCI I OGŁOSZENIA DO PRZEANALIZOWANIA (${messages.length}):`,
      '',
      formattedMessages,
    ].join('\n');
  }

  return [
    'You are a student assistant for the DayBell school planner app. Analyze the unread school messages, notices, and captures below (from Librus, Discord, Messenger, Classroom, Gmail, or class notes).',
    `Today's date: ${todayYmd}`,
    `My timetable subjects (use these exact names when matching): ${subjectList}`,
    '',
    'INSTRUCTIONS:',
    '1. Write a concise, scannable TL;DR summary of the important stuff (summaryHeadline + 2–6 short keyTakeaways) so I can catch up without reading every wall of text.',
    '2. Classify accurately: tests (ONLY real exams, quizzes, oral checks, retakes), homework (ONLY subject homework & required class supplies), tasks (forms, permission slips, fees, contests), and exemptions (cancelled classes, early dismissal, extra items to pack). Put pure info/trips in keyTakeaways, NOT homework!',
    '3. For every item in tests, homework, and tasks, set "isOptional": true if it is optional/voluntary ("dla chętnych", extra credit, optional retake, contest, office hours), or false if mandatory.',
    '4. For exemptions, use only kind: "skip-subject" (cancelled class), "skip-item" (leave item home), "add-item" (pack extra item), or "early-dismissal" (include customDismissalTime "HH:MM").',
    '5. For tasks, use priority: "urgent" or "normal" and location: "at-school" | "after-school" | "at-home" | "anywhere".',
    '6. Resolve all dates ("tomorrow", "this Friday", etc.) to strict YYYY-MM-DD relative to today. Use empty arrays [] when a section has no items.',
    '7. Reply with ONLY valid JSON (no commentary before or after) matching this exact schema:',
    '',
    '```json',
    schemaExample,
    '```',
    '',
    `MESSAGES & ANNOUNCEMENTS TO ANALYZE (${messages.length}):`,
    '',
    formattedMessages,
  ].join('\n');
}

function buildDayBellDigestSchemaExample(lang: AppLanguage): string {
  return JSON.stringify(
    {
      kind: 'daybell-ai-messages-digest',
      summaryHeadline:
        lang === 'pl'
          ? 'Jedno krótkie zdanie podsumowujące najważniejsze zmiany i informacje.'
          : 'One short sentence summarizing the most important updates.',
      keyTakeaways: [
        lang === 'pl'
          ? 'Krótki konkretny punkt z najważniejszą informacją (np. data, strona z podręcznika, zmiana sali, zgoda do podpisu).'
          : 'Short concrete takeaway with the key detail (date, textbook page, room change, permission slip).',
      ],
      tests: [
        {
          date: 'YYYY-MM-DD',
          subject: 'Matematyka',
          category: 'Sprawdzian',
          title: 'Funkcje kwadratowe',
          description: 'Zakres materiału z wiadomości / lekcji',
          isOptional: false,
        },
      ],
      homework: [
        {
          dueDate: 'YYYY-MM-DD',
          subject: 'Plastyka',
          title: 'Przynieść blok i farby na zajęcia',
          notes: 'Opcjonalne uwagi',
          neededSupplies: ['Blok rysunkowy', 'Farby'],
          isOptional: false,
        },
      ],
      tasks: [
        {
          title: 'Oddać podpisaną zgodę na wycieczkę',
          notes: 'Do wychowawcy',
          priority: 'urgent',
          deadlineDate: 'YYYY-MM-DD',
          targetDate: 'YYYY-MM-DD',
          location: 'at-school',
          isOptional: false,
        },
      ],
      exemptions: [
        {
          date: 'YYYY-MM-DD',
          kind: 'skip-subject',
          subject: 'Wychowanie fizyczne',
          itemLabel: '',
          customDismissalTime: '',
          reason: 'Krótki powód (np. odwołany WF / skrócone lekcje / przynieść coś extra)',
        },
      ],
    },
    null,
    2,
  );
}

export type CapturePromptKind =
  | 'messenger'
  | 'discord'
  | 'voice-snippet'
  | 'live-transcript'
  | 'whiteboard-photo';

/**
 * Builds a tailored zero-cost Own-AI prompt for Universal Chat Drops (Messenger/Discord),
 * In-Class Voice Snippets, Continuous Live Lesson Transcripts, and Whiteboard/Worksheet Photo Snaps.
 * Output matches DayBell's unified `daybell-ai-messages-digest` JSON schema.
 */
export function buildOwnAiCapturePrompt(params: {
  captureKind: CapturePromptKind;
  rawText: string;
  subjectHint?: string;
  channelLabel?: string;
  hasAttachedImage?: boolean;
  timetableSubjects: string[];
  todayYmd: string;
  lang: AppLanguage;
}): string {
  const {
    captureKind,
    rawText,
    subjectHint,
    channelLabel,
    hasAttachedImage,
    timetableSubjects,
    todayYmd,
    lang,
  } = params;

  const uniqueSubjects = Array.from(new Set(timetableSubjects.map((s) => s.trim()).filter(Boolean)));
  const subjectList = uniqueSubjects.length > 0 ? uniqueSubjects.join(', ') : '(brak / none)';
  const schemaExample = buildDayBellDigestSchemaExample(lang);
  const trimmedBody = rawText.trim().slice(0, 12000);

  const contextLinesPl: Record<CapturePromptKind, string> = {
    messenger:
      'Poniżej jest wklejony fragment grupowego czatu klasowego z Messengera. Odfiltruj memy, żarty i luźne pogaduszki — wyciągnij wyłącznie realne zadania domowe, sprawdziany/kartkówki, zastępstwa/odwołania, zbiórki oraz rzeczy do zabrania.',
    discord:
      'Poniżej jest fragment czatu z klasowego serwera Discord. Odfiltruj spam i luźne rozmowy — wyciągnij wyłącznie realne zadania domowe, sprawdziany/kartkówki, zmiany w planie i ważne ogłoszenia.',
    'voice-snippet':
      'Poniżej jest szybka notatka głosowa nagrana podczas/po lekcji (rozpoznawanie mowy może zawierać drobne literówki fonetyczne — popraw je kontekstowo). Wyciągnij zapowiedziane kartkówki, sprawdziany, numery zadań/stron i rzeczy do przyniesienia.',
    'live-transcript':
      'Poniżej jest transkrypcja na żywo z lekcji (mowa potoczna może zawierać błędy rozpoznawania). Zwróć szczególną uwagę na fragmenty oznaczone [WAŻNE] / [PIN]. Przygotuj krótki skrót najważniejszych informacji organizacyjnych i tematycznych oraz wyciągnij wszystkie terminy, prace domowe i sprawdziany.',
    'whiteboard-photo':
      'Dołączam zdjęcie tablicy szkolnej / karty pracy / planu (lub zrzutu ekranu). Odczytaj uważnie cały tekst ze zdjęcia (daty, strony podręcznika, numery zadań, tematy sprawdzianów, materiały do przyniesienia) oraz uwzględnij ewentualne dodatkowe notatki poniżej.',
  };

  const contextLinesEn: Record<CapturePromptKind, string> = {
    messenger:
      'Below is a pasted chunk from our class Messenger group chat. Filter out jokes and casual chatter — extract only real homework, exams/quizzes, cancellations, fees/forms, and items to bring.',
    discord:
      'Below is a chunk from our class Discord server. Filter out spam and off-topic chat — extract only real homework, exams/quizzes, schedule changes, and important notices.',
    'voice-snippet':
      'Below is a quick voice dictation captured during/after class (speech-to-text may have minor transcription quirks — fix them from context). Extract announced quizzes, exams, textbook page/exercise numbers, and supplies to bring.',
    'live-transcript':
      'Below is a live speech transcript from a class lesson (may contain speech-to-text noise). Pay extra attention to lines marked [PIN] / [WAŻNE]. Summarize key takeaways and extract every announced homework, exam/quiz date, and action item.',
    'whiteboard-photo':
      'I am attaching a photo of the classroom whiteboard / worksheet / screenshot. Read all handwritten or printed text from the attached image (dates, page numbers, exercise numbers, exam topics, required supplies) plus any extra notes below.',
  };

  const imageLine = hasAttachedImage
    ? tr(
        lang,
        'WAŻNE: Do tej wiadomości wklejam/dołączam również ZDJĘCIE / ZRZUT EKRANU — przeanalizuj jego treść razem z poniższym tekstem.',
        'IMPORTANT: I am also attaching a PHOTO / SCREENSHOT with this message — analyze the image together with the text below.',
      )
    : null;

  const subjectLine = subjectHint
    ? tr(lang, `Domyślny przedmiot tej notatki: ${subjectHint}`, `Default subject for this capture: ${subjectHint}`)
    : null;

  const channelLine = channelLabel
    ? tr(lang, `Kanał / źródło: ${channelLabel}`, `Channel / source: ${channelLabel}`)
    : null;

  if (lang === 'pl') {
    return [
      'Jesteś asystentem ucznia w aplikacji DayBell.',
      contextLinesPl[captureKind],
      imageLine,
      `Dzisiejsza data: ${todayYmd}`,
      subjectLine,
      channelLine,
      `Przedmioty z mojego planu lekcji (używaj dokładnie tych nazw, jeśli pasują): ${subjectList}`,
      '',
      'ZASADY:',
      '1. Zwróć krótkie podsumowanie najważniejszych ustaleń (summaryHeadline + 2–6 konkretnych punktów keyTakeaways).',
      '2. Przelicz wszystkie względne daty ("jutro", "w czwartek", "za tydzień") na format YYYY-MM-DD względem dzisiejszej daty.',
      '3. Dla exemptions używaj wyłącznie kind: "skip-subject" | "skip-item" | "add-item" | "early-dismissal".',
      '4. Dla tasks używaj priority: "urgent" | "normal" i location: "at-school" | "after-school" | "at-home" | "anywhere".',
      '5. Zwróć WYŁĄCZNIE poprawny obiekt JSON w poniższym formacie (bez tekstu przed ani po):',
      '',
      '```json',
      schemaExample,
      '```',
      '',
      trimmedBody ? `TREŚĆ DO PRZEANALIZOWANIA:\n${trimmedBody}` : 'TREŚĆ DO PRZEANALIZOWANIA: (patrz dołączone zdjęcie / zrzut ekranu)',
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  }

  return [
    'You are a student assistant for the DayBell school planner app.',
    contextLinesEn[captureKind],
    imageLine,
    `Today's date: ${todayYmd}`,
    subjectLine,
    channelLine,
    `My timetable subjects (use these exact names when matching): ${subjectList}`,
    '',
    'RULES:',
    '1. Write a concise TL;DR summary (summaryHeadline + 2–6 concrete keyTakeaways).',
    '2. Resolve all relative dates ("tomorrow", "next Thursday", etc.) to strict YYYY-MM-DD relative to today.',
    '3. For exemptions, use only kind: "skip-subject" | "skip-item" | "add-item" | "early-dismissal".',
    '4. For tasks, use priority: "urgent" | "normal" and location: "at-school" | "after-school" | "at-home" | "anywhere".',
    '5. Reply with ONLY valid JSON matching this exact schema (no commentary before or after):',
    '',
    '```json',
    schemaExample,
    '```',
    '',
    trimmedBody ? `CONTENT TO ANALYZE:\n${trimmedBody}` : 'CONTENT TO ANALYZE: (see attached photo / screenshot)',
  ]
    .filter((line): line is string => line !== null)
    .join('\n');
}

const VALID_LOCATIONS = new Set<TaskLocationConstraint>([
  'at-school',
  'after-school',
  'at-home',
  'anywhere',
]);

const VALID_EXEMPTION_KINDS = new Set<ExemptionKind>([
  'skip-subject',
  'skip-item',
  'add-item',
  'early-dismissal',
]);

function extractJsonObjectString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Prefer fenced ```json ... ``` block if present
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;

  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  return candidate.slice(firstBrace, lastBrace + 1);
}

function cleanStr(val: unknown, maxLen = 280): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function coerceYmd(val: unknown, fallback: string): string {
  if (typeof val === 'string') {
    const trimmed = val.trim().slice(0, 10);
    if (isValidYmd(trimmed)) return trimmed;
  }
  return fallback;
}

export function parseOwnAiMessagesDigestResponse(params: {
  rawText: string;
  processedMessageIds: string[];
  todayYmd: string;
  lang: AppLanguage;
}): { ok: true; digest: AiCatchUpDigest } | { ok: false; error: string } {
  const { rawText, processedMessageIds, todayYmd, lang } = params;
  const jsonStr = extractJsonObjectString(rawText);
  if (!jsonStr) {
    return {
      ok: false,
      error: tr(
        lang,
        'Nie znaleziono poprawnego obiektu JSON w odpowiedzi AI. Wklej pełną odpowiedź z blokiem JSON.',
        'No valid JSON object found in the AI response. Paste the full reply containing the JSON block.',
      ),
    };
  }

  let parsed: Record<string, unknown>;
  try {
    const value: unknown = JSON.parse(jsonStr);
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('Not an object');
    }
    parsed = value as Record<string, unknown>;
  } catch {
    return {
      ok: false,
      error: tr(
        lang,
        'Błąd składni JSON. Upewnij się, że skopiowano całą odpowiedź AI bez uciętego końca.',
        'Invalid JSON syntax. Make sure you copied the complete AI response without cutting off the end.',
      ),
    };
  }

  // Accept either exact kind or compatible structure containing summaryHeadline/keyTakeaways/tests/homework/tasks/exemptions
  const hasKnownShape =
    parsed.kind === 'daybell-ai-messages-digest' ||
    typeof parsed.summaryHeadline === 'string' ||
    Array.isArray(parsed.keyTakeaways) ||
    Array.isArray(parsed.tests) ||
    Array.isArray(parsed.homework) ||
    Array.isArray(parsed.tasks) ||
    Array.isArray(parsed.exemptions);

  if (!hasKnownShape) {
    return {
      ok: false,
      error: tr(
        lang,
        'Ten JSON nie pasuje do formatu DayBell AI Catch-Up. Użyj przycisku „Kopiuj nowe dla AI”.',
        'This JSON does not match the DayBell AI Catch-Up format. Use "Copy New for AI" first.',
      ),
    };
  }

  const keyTakeaways = Array.isArray(parsed.keyTakeaways)
    ? parsed.keyTakeaways
        .map((item) => cleanStr(item, 240))
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const summaryHeadline =
    cleanStr(parsed.summaryHeadline, 240) ||
    keyTakeaways[0] ||
    tr(lang, 'Podsumowanie nowych wiadomości szkolnych', 'Summary of your new school messages');

  const tests: AiCatchUpTestDraft[] = Array.isArray(parsed.tests)
    ? parsed.tests
        .map((item): AiCatchUpTestDraft | null => {
          if (!item || typeof item !== 'object') return null;
          const obj = item as Record<string, unknown>;
          const title = cleanStr(obj.title, 140);
          const subject = cleanStr(obj.subject, 80) || tr(lang, 'Szkoła', 'School');
          if (!title) return null;
          const category = cleanStr(obj.category, 40) || 'Sprawdzian';
          const description = cleanStr(obj.description, 400) || title;
          const explicitOpt =
            typeof obj.isOptional === 'boolean'
              ? obj.isOptional
              : typeof obj.optional === 'boolean'
                ? obj.optional
                : undefined;
          const isOptional =
            explicitOpt !== undefined
              ? explicitOpt
              : detectOptionalSignal(category, `${title} ${description}`).isOptional;
          return {
            date: coerceYmd(obj.date, todayYmd),
            subject,
            category,
            title,
            description,
            isOptional,
          };
        })
        .filter((x): x is AiCatchUpTestDraft => x !== null)
        .slice(0, 20)
    : [];

  const homework: AiCatchUpHomeworkDraft[] = [];
  if (Array.isArray(parsed.homework)) {
    for (const item of parsed.homework) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const title = cleanStr(obj.title, 160);
      const subject = cleanStr(obj.subject, 80) || tr(lang, 'Szkoła', 'School');
      if (!title) continue;
      const supplies = Array.isArray(obj.neededSupplies)
        ? obj.neededSupplies
            .map((s) => cleanStr(s, 60))
            .filter(Boolean)
            .slice(0, 10)
        : [];
      const notes = cleanStr(obj.notes, 300) || undefined;
      const dueDate = coerceYmd(obj.dueDate ?? obj.date, todayYmd);
      const cls = classifyLibrusEntry({ title, content: notes });
      const explicitOpt =
        typeof obj.isOptional === 'boolean'
          ? obj.isOptional
          : typeof obj.optional === 'boolean'
            ? obj.optional
            : undefined;
      const isOptional =
        explicitOpt !== undefined
          ? explicitOpt
          : cls.isOptional || detectOptionalSignal('', `${title} ${notes ?? ''}`).isOptional;

      if (cls.kind === 'exam') {
        const dupKey = `${dueDate}|${subject.toLowerCase()}|${title.toLowerCase().slice(0, 50)}`;
        const alreadyInTests = tests.some(
          (t) => `${t.date}|${t.subject.toLowerCase()}|${t.title.toLowerCase().slice(0, 50)}` === dupKey,
        );
        if (!alreadyInTests && tests.length < 20) {
          tests.push({
            date: dueDate,
            subject,
            category: cls.examCategory || 'Sprawdzian',
            title,
            description: notes || title,
            isOptional,
          });
        }
        continue;
      }

      if (homework.length < 20) {
        homework.push({
          dueDate,
          subject,
          title,
          notes,
          neededSupplies: supplies.length > 0 ? supplies : cls.neededSupplies,
          isOptional,
        });
      }
    }
  }

  const tasks: AiCatchUpTaskDraft[] = Array.isArray(parsed.tasks)
    ? parsed.tasks
        .map((item): AiCatchUpTaskDraft | null => {
          if (!item || typeof item !== 'object') return null;
          const obj = item as Record<string, unknown>;
          const title = cleanStr(obj.title, 160);
          if (!title) return null;
          const deadlineDate = coerceYmd(obj.deadlineDate ?? obj.date, todayYmd);
          const targetDate = coerceYmd(obj.targetDate, deadlineDate);
          const rawLoc = cleanStr(obj.location, 30) as TaskLocationConstraint;
          const location: TaskLocationConstraint = VALID_LOCATIONS.has(rawLoc)
            ? rawLoc
            : 'anywhere';
          const priority = obj.priority === 'urgent' ? 'urgent' : 'normal';
          const notes = cleanStr(obj.notes, 300) || undefined;
          const beforeSubject = cleanStr(obj.beforeSubject, 80) || undefined;
          const explicitOpt =
            typeof obj.isOptional === 'boolean'
              ? obj.isOptional
              : typeof obj.optional === 'boolean'
                ? obj.optional
                : undefined;
          const isOptional =
            explicitOpt !== undefined
              ? explicitOpt
              : detectOptionalSignal('', `${title} ${notes ?? ''}`).isOptional;
          return {
            title,
            notes,
            priority,
            deadlineDate,
            targetDate,
            location,
            beforeSubject,
            isOptional,
          };
        })
        .filter((x): x is AiCatchUpTaskDraft => x !== null)
        .slice(0, 20)
    : [];

  const exemptions: AiCatchUpExemptionDraft[] = Array.isArray(parsed.exemptions)
    ? parsed.exemptions
        .map((item): AiCatchUpExemptionDraft | null => {
          if (!item || typeof item !== 'object') return null;
          const obj = item as Record<string, unknown>;
          const rawKind = cleanStr(obj.kind, 30) as ExemptionKind;
          if (!VALID_EXEMPTION_KINDS.has(rawKind)) return null;
          const subject = cleanStr(obj.subject, 80) || undefined;
          const itemLabel = cleanStr(obj.itemLabel, 80) || undefined;
          const timeRaw = cleanStr(obj.customDismissalTime, 10);
          const customDismissalTime = /^\d{1,2}:\d{2}$/.test(timeRaw)
            ? timeRaw.padStart(5, '0')
            : undefined;
          const reason =
            cleanStr(obj.reason, 220) ||
            subject ||
            itemLabel ||
            tr(lang, 'Zmiana z wiadomości szkolnej', 'Update from school message');
          return {
            date: coerceYmd(obj.date, todayYmd),
            kind: rawKind,
            subject,
            itemLabel,
            customDismissalTime,
            reason,
          };
        })
        .filter((x): x is AiCatchUpExemptionDraft => x !== null)
        .slice(0, 20)
    : [];

  return {
    ok: true,
    digest: {
      kind: 'daybell-ai-messages-digest',
      generatedAt: new Date().toISOString(),
      processedMessageIds,
      summaryHeadline,
      keyTakeaways,
      tests,
      homework,
      tasks,
      exemptions,
    },
  };
}
