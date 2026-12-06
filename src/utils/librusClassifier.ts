import type { AppLanguage, OptionalDecision } from '../types';

const tr = (lang: AppLanguage, pl: string, en: string): string => (lang === 'en' ? en : pl);

export type ClassifiedLibrusKind = 'exam' | 'homework' | 'task' | 'notice' | 'exemption';

export interface LibrusClassificationResult {
  kind: ClassifiedLibrusKind;
  examCategory?: string;
  isOptional: boolean;
  optionalReason?: string;
  neededSupplies: string[];
  exemptionKind?: 'skip-subject' | 'early-dismissal' | 'add-item';
}

const SUPPLY_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Blok rysunkowy', regex: /\bblok(u|iem|i)?\s*(rysunkow|techniczn|a3|a4)?/i },
  { label: 'Farby', regex: /\bfarb(y|ami|ek|ki|y\s+plakatow|y\s+akwarelow)?/i },
  { label: 'Pędzle', regex: /\bp[eę]dz(el|le|li|elki)/i },
  { label: 'Kredki / flamastry', regex: /\b(kredk|flamastr|mazak|pastel)/i },
  { label: 'Nożyczki / klej', regex: /\b(no[zż]yczk|klej)/i },
  { label: 'Cyrkiel / linijka / ekierka', regex: /\b(cyrkiel|linijk|ekierk|k[aą]tomierz|przybory\s+geometrycz)/i },
  { label: 'Kalkulator', regex: /\bkalkulator/i },
  { label: 'Strój na WF', regex: /\b(str[oó]j\s*(na\s*wf|sportow|gimnastycz)|obuwie\s+zmienne|buty\s+na\s+hal)/i },
  { label: 'Atlas / mapy', regex: /\batlas/i },
  { label: 'Lektura', regex: /\blektur(a|[eę]|y)/i },
  { label: 'Strój galowy', regex: /\bstr[oó]j\s+galow/i },
  { label: 'Karta pracy / wydruk', regex: /\b(kart[aęy]\s+pracy|wydruk|kser[oó])/i },
];

export function extractSuppliesFromLibrusText(text: string): string[] {
  const found: string[] = [];
  for (const item of SUPPLY_PATTERNS) {
    if (item.regex.test(text) && !found.includes(item.label)) {
      found.push(item.label);
    }
  }
  const explicit = /(?:przynie[sś][cć]|zabra[cć]|potrzebne|bring|supplies)\s*:?\s*([^\n.;]{3,100})/i.exec(
    text,
  );
  if (explicit?.[1]) {
    const parts = explicit[1]
      .split(/,|;|\boraz\b|\band\b/i)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2 && s.length <= 50);
    for (const part of parts) {
      if (!found.some((f) => f.toLowerCase() === part.toLowerCase())) {
        found.push(part);
      }
    }
  }
  return found.slice(0, 8);
}

const OPTIONAL_SIGNAL_PATTERNS: Array<{ reasonPl: string; reasonEn: string; regex: RegExp }> = [
  {
    reasonPl: 'Dla chętnych',
    reasonEn: 'For volunteers',
    regex: /\b(dla\s+ch[eę]tnych|ch[eę]tni|ch[eę]tne|dobrowoln\w*|nieobowi[aą]zkow\w*|fakultatywn\w*|opcjonaln\w*|optional|voluntary)\b/i,
  },
  {
    reasonPl: 'Zadanie dodatkowe / na ocenę celującą',
    reasonEn: 'Extra credit / bonus',
    regex: /\b(zadanie\s+dodatkow\w*|praca\s+dodatkow\w*|dodatkow[ea]\s+(zadani|prac|punkt|ocen)|na\s+(sz[oó]stk[eę]|6|ocen[eę]\s+celuj[aą]c[aą]|celuj[aą]cy|plusa)|extra\s+credit|bonus\s+(task|work|points?))\b/i,
  },
  {
    reasonPl: 'Poprawa oceny / termin poprawkowy',
    reasonEn: 'Optional retake',
    regex: /\b(popraw(a|ka|ki|kowy|kow[aą]|ianie)\b|retake|resit|make[- ]?up\s+(test|exam|quiz))\b/i,
  },
  {
    reasonPl: 'Konkurs / olimpiada',
    reasonEn: 'Contest / olympiad',
    regex: /\b(konkurs\w*|olimpiad\w*|turniej\w*|zawod(y|[oó]w)\s+sportow|competition|olympiad)\b/i,
  },
  {
    reasonPl: 'Konsultacje / kółko zainteresowań',
    reasonEn: 'Office hours / club',
    regex: /\b(konsultacj\w*|k[oó][lł]k(o|a)\b|zaj[eę]cia\s+dodatkow|zaj[eę]cia\s+wyr[oó]wnawcz|office\s+hours|after[- ]?school\s+club)\b/i,
  },
];

const MANDATORY_OVERRIDE_RE =
  /\b(obowi[aą]zkow[eay]|dla\s+wszystkich|wszyscy\s+uczniowie|mandatory|required\s+for\s+all)\b/i;

export function detectOptionalSignal(
  categoryName: string,
  text: string,
): { isOptional: boolean; reason?: string } {
  const combined = `${categoryName || ''} ${text || ''}`.trim();
  if (!combined) return { isOptional: false };

  // Explicit mandatory wording beats weak optional keywords unless "dla chętnych" / "nieobowiązkowe" is explicitly stated
  const explicitVoluntary =
    /\b(dla\s+ch[eę]tnych|nieobowi[aą]zkow\w*|dobrowoln\w*|opcjonaln\w*|optional|extra\s+credit|voluntary)\b/i.test(
      combined,
    );
  if (!explicitVoluntary && MANDATORY_OVERRIDE_RE.test(combined)) {
    return { isOptional: false };
  }

  for (const sig of OPTIONAL_SIGNAL_PATTERNS) {
    if (sig.regex.test(combined)) {
      return { isOptional: true, reason: sig.reasonPl };
    }
  }
  return { isOptional: false };
}

// Strong Librus Terminarz category rules (checked BEFORE noisy body text)
const CATEGORY_EXEMPTION_RE =
  /\b(nieobecno[sś][cć]\s+nauczyciela|odwo[lł]an|dzie[nń]\s+wolny|dni\s+wolne|dzie[nń]\s+dyrektorski|skr[oó]cone\s+lekcje|zwolnienie\s+z\s+lekcji|zast[eę]pstw)/i;

const CATEGORY_NOTICE_RE =
  /\b(wycieczk|wyj[sś]ci[ae]|apel|akademia|zebrani|wywiad[oó]wk|wydarzeni|imprez|uroczysto[sś]|dzie[nń]\s+(otwarty|sportu|wiosny|nauczyciela|edukacji|dziecka|kobiet|ch[lł]opaka)|kino|teatr|muzeum|warsztat|spotkani|informacj|og[lł]oszeni|przypomnieni|inne|konsultacj|k[oó][lł]k|konkurs|olimpiad|zawody|turniej|pr[oó]ba|dy[zż]ur|szczepieni|badani|fotograf|zdj[eę]ci)/i;

const CATEGORY_EXAM_RE =
  /\b(sprawdzian|kartk[oó]wk|praca\s+klasowa|klas[oó]wk|test\b|quiz|kolokwium|odpowied[zź]\s*ustn|odpowied[zź]|egzamin|zaliczeni|diagnoz|dyktando|popraw(a|ka)\s*(sprawdzian|kartk|klas[oó]wk|ocen)?|pr[oó]bn(a|y)\s+(matur|egzamin))/i;

const CATEGORY_HOMEWORK_RE =
  /\b(zadanie\s*domow|praca\s*domow|zadanie\b|homework|\bhw\b|projekt|prezentacj|referat|wypracowani|esej|rozprawk|lektur|zeszyt\s+[cć]wicze[nń]|karta\s+pracy)/i;

const CATEGORY_TASK_RE =
  /\b(zgoda|zgod[eęy]\s+rodzic|wp[lł]at|sk[lł]adk|op[lł]at|podpis|o[sś]wiadczeni|deklaracj|oddani|zwrot\s+ksi[aą][zż]|legitymacj|dokument|za[sś]wiadczeni|permission\s+slip|bring\s+money|fee)\b/i;

// Body-level patterns when Librus category is generic ("Inne", "Zadanie", empty, or pasted text)
const BODY_EXEMPTION_RE =
  /\b(nieobecno[sś][cć]\s+nauczyciela|lekcj[aei]\s+odwo[lł]an|odwo[lł]an[ae]\s+(lekcj|zaj[eę]ci|wf)|nie\s+ma\s+(lekcji|wf|zaj[eę][cć])|dzie[nń]\s+wolny|skr[oó]cone\s+lekcje|wcze[sś]niejsze\s+wyj[sś]cie)\b/i;

const BODY_EXAM_RE =
  /\b(sprawdzian\w*|kartk[oó]wk\w*|praca\s+klasow\w*|klas[oó]wk\w*|kolokwium|dyktando|odpowied[zź]\s+ustn\w*|pytanie\s+ustne|egzamin\w*|pr[oó]bn[ay]\s+(matur|egzamin)|zaliczeni[ae]|diagnoz[ay]|popraw[aek]\s+(sprawdzian|kartk|test|dzia[lł])|\bquiz\b|\bexam\b|\btest\s+(z|ze|on|from)\b)\b/i;

const BODY_TASK_RE =
  /\b(zgoda\s+rodzic|podpisan[aąe]\s+zgod|wp[lł]aci[cć]|sk[lł]adk[aęi]|op[lł]at[aęy]\s+za|odda[cć]\s+(ksi[aą][zż]k|zgod|podr[eę]cznik|pieni[aą]dze)|przynie[sś][cć]\s+(zgod|pieni[aą]dze|zdj[eę]ci|legitymacj)|permission\s+slip|sign\s+form)\b/i;

const BODY_HOMEWORK_RE =
  /\b(zadanie\s+domow\w*|praca\s+domow\w*|zad\.\s*\d+|str\.\s*\d+|\bstrona\s+\d+|\b[cć]w\.\s*\d+|rozwi[aą]za[cć]|napisa[cć]\s+(wypracowani|rozprawk|esej|list|opowiadani|notatk)|przygotowa[cć]\s+(prezentacj|projekt|referat|plakat|makieta)|przeczyta[cć]\s+(lektur|rozdzia[lł]|tekst|str)|nauczy[cć]\s+si[eę]\s+(wiersz|s[lł][oó]wek|na\s+pami[eę][cć])|przynie[sś][cć]\s+(blok|farb|kredk|cyrkiel|linijk|no[zż]yczk|klej|str[oó]j|atlas|kalkulator|materia[lł])|homework|\bhw\b|worksheet|essay|read\s+chapter)\b/i;

const BODY_NOTICE_RE =
  /\b(wycieczk\w*|wyj[sś]cie\s+(do|na)|apel\b|akademia|zebranie\s+z\s+rodzic|wywiad[oó]wk|uroczysto[sś][cć]|dzie[nń]\s+(otwarty|sportu|wiosny|nauczyciela)|kino\b|teatr\b|muzeum\b|warsztaty|spotkanie\s+z|zbi[oó]rka\s+o\s+godz|informuj[eę]|przypominam\s+o\s+(zebrani|wycieczce|stroju\s+galowym)|dy[zż]ur|szczepieni)\b/i;

function inferExamSubcategory(categoryName: string, content: string): string {
  const combined = `${categoryName} ${content}`.toLowerCase();
  if (/popraw(a|k)/i.test(combined)) return 'Poprawa';
  if (/kartk[oó]wk/i.test(combined)) return 'Kartkówka';
  if (/praca\s+klasowa|klas[oó]wk/i.test(combined)) return 'Praca klasowa';
  if (/odpowied[zź]|ustn/i.test(combined)) return 'Odpowiedź ustna';
  if (/dyktando/i.test(combined)) return 'Dyktando';
  if (/egzamin|matur/i.test(combined)) return 'Egzamin';
  if (/quiz/i.test(combined)) return 'Quiz';
  if (/zaliczeni/i.test(combined)) return 'Zaliczenie';
  return categoryName.trim() && !/^(zadanie|inne|wydarzenie|terminarz)$/i.test(categoryName.trim())
    ? categoryName.trim().slice(0, 40)
    : 'Sprawdzian';
}

/**
 * Shared 5-way classifier for Librus Terminarz entries, pasted Librus text,
 * bookmarklet payloads, and Own-AI extractions.
 * Accurately separates Exams, Homework, Action Tasks, School Notices/Events,
 * and Lesson Cancellations/Exemptions — and detects Optional vs. Mandatory items.
 */
export function classifyLibrusEntry(params: {
  categoryName?: string;
  title?: string;
  content?: string;
}): LibrusClassificationResult {
  const cat = (params.categoryName || '').trim();
  const title = (params.title || '').trim();
  const body = (params.content || '').trim();
  const fullText = [title, body].filter(Boolean).join(' ').trim();
  const supplies = extractSuppliesFromLibrusText(fullText);
  const optional = detectOptionalSignal(cat, fullText);

  // 1. Check explicit Librus category first (highest signal!)
  if (cat) {
    if (CATEGORY_EXEMPTION_RE.test(cat)) {
      const earlyDismissal = /skr[oó]con|wcze[sś]niejsz/i.test(`${cat} ${fullText}`);
      return {
        kind: 'exemption',
        exemptionKind: earlyDismissal ? 'early-dismissal' : 'skip-subject',
        isOptional: false,
        neededSupplies: [],
      };
    }

    if (CATEGORY_EXAM_RE.test(cat)) {
      return {
        kind: 'exam',
        examCategory: inferExamSubcategory(cat, fullText),
        isOptional: optional.isOptional,
        optionalReason: optional.reason,
        neededSupplies: supplies,
      };
    }

    if (CATEGORY_TASK_RE.test(cat)) {
      return {
        kind: 'task',
        isOptional: optional.isOptional,
        optionalReason: optional.reason,
        neededSupplies: supplies,
      };
    }

    // Notice/Event category (e.g., Wycieczka, Apel, Zebranie, Konkurs, Konsultacje, Informacja, Inne)
    if (CATEGORY_NOTICE_RE.test(cat)) {
      // Exception: if a "Konkurs" or "Inne" explicitly talks about a test or homework
      if (/^(inne|informacj|przypomnieni)/i.test(cat)) {
        if (BODY_EXAM_RE.test(fullText)) {
          return {
            kind: 'exam',
            examCategory: inferExamSubcategory('', fullText),
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_TASK_RE.test(fullText)) {
          return {
            kind: 'task',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_HOMEWORK_RE.test(fullText)) {
          return {
            kind: 'homework',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
      }
      // If it's a voluntary contest/olympiad/extra activity, classify as an Optional Task so student can opt in!
      if (/\b(konkurs|olimpiad|turniej|zawody)\b/i.test(cat)) {
        return {
          kind: 'task',
          isOptional: true,
          optionalReason: optional.reason || 'Konkurs / olimpiada',
          neededSupplies: supplies,
        };
      }
      return {
        kind: 'notice',
        isOptional: optional.isOptional,
        optionalReason: optional.reason,
        neededSupplies: supplies,
      };
    }

    if (CATEGORY_HOMEWORK_RE.test(cat)) {
      // Even under generic "Zadanie", teachers sometimes write "Sprawdzian z działu 4" or "Wycieczka"
      if (/^zadanie$/i.test(cat)) {
        if (BODY_EXAM_RE.test(fullText)) {
          return {
            kind: 'exam',
            examCategory: inferExamSubcategory('', fullText),
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_EXEMPTION_RE.test(fullText)) {
          return {
            kind: 'exemption',
            exemptionKind: /skr[oó]con|wcze[sś]niejsz/i.test(fullText)
              ? 'early-dismissal'
              : 'skip-subject',
            isOptional: false,
            neededSupplies: [],
          };
        }
        if (BODY_NOTICE_RE.test(fullText) && !BODY_HOMEWORK_RE.test(fullText)) {
          return {
            kind: 'notice',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_TASK_RE.test(fullText) && !BODY_HOMEWORK_RE.test(fullText)) {
          return {
            kind: 'task',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
      }
      return {
        kind: 'homework',
        isOptional: optional.isOptional,
        optionalReason: optional.reason,
        neededSupplies: supplies,
      };
    }
  }

  // 2. Fallback to body-text classification (pasted Librus lines, generic categories, etc.)
  if (BODY_EXEMPTION_RE.test(fullText)) {
    return {
      kind: 'exemption',
      exemptionKind: /skr[oó]con|wcze[sś]niejsz/i.test(fullText)
        ? 'early-dismissal'
        : 'skip-subject',
      isOptional: false,
      neededSupplies: [],
    };
  }

  if (BODY_EXAM_RE.test(fullText)) {
    return {
      kind: 'exam',
      examCategory: inferExamSubcategory(cat, fullText),
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  if (BODY_TASK_RE.test(fullText)) {
    return {
      kind: 'task',
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  if (BODY_HOMEWORK_RE.test(fullText) || supplies.length > 0) {
    return {
      kind: 'homework',
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  if (BODY_NOTICE_RE.test(fullText)) {
    return {
      kind: 'notice',
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  // Voluntary contest/olympiad in free text
  if (/\b(konkurs|olimpiad|turniej)\b/i.test(fullText)) {
    return {
      kind: 'task',
      isOptional: true,
      optionalReason: optional.reason || 'Konkurs / olimpiada',
      neededSupplies: supplies,
    };
  }

  return {
    kind: 'notice',
    isOptional: optional.isOptional,
    optionalReason: optional.reason,
    neededSupplies: supplies,
  };
}

/**
 * Helper to check if an item is an optional task that the student explicitly chose to skip.
 */
export function isSkippedOptional(item?: {
  isOptional?: boolean;
  optionalDecision?: OptionalDecision;
}): boolean {
  return Boolean(item?.isOptional && item?.optionalDecision === 'skipped');
}

export type SemanticItemType =
  | 'exam'
  | 'study'
  | 'homework'
  | 'task'
  | 'lesson'
  | 'bag'
  | 'personal'
  | 'notice'
  | 'exemption';

export interface SemanticVisualSpec {
  type: SemanticItemType;
  label: string;
  leftBorderClass: string;
  iconBgClass: string;
  textClass: string;
  tagClass: string;
}

/**
 * Unified color + text grammar shared across Today, Schedule, and Interactive Import Review
 * so students immediately recognize every item type in both Dark and Light mode.
 */
export function getSemanticItemVisual(
  type: SemanticItemType,
  lang: AppLanguage,
): SemanticVisualSpec {
  switch (type) {
    case 'exam':
      return {
        type,
        label: tr(lang, 'Sprawdzian', 'Exam / Quiz'),
        leftBorderClass: 'border-l-[3px] border-l-rose-500',
        iconBgClass: 'bg-rose-50 dark:bg-rose-950/55 text-rose-600 dark:text-rose-400',
        textClass: 'text-rose-700 dark:text-rose-400',
        tagClass:
          'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200/80 dark:border-rose-900/70',
      };
    case 'study':
      return {
        type,
        label: tr(lang, 'Nauka', 'Study Prep'),
        leftBorderClass: 'border-l-[3px] border-l-indigo-500',
        iconBgClass: 'bg-indigo-50 dark:bg-indigo-950/55 text-indigo-600 dark:text-indigo-400',
        textClass: 'text-indigo-700 dark:text-indigo-400',
        tagClass:
          'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-900/70',
      };
    case 'homework':
      return {
        type,
        label: tr(lang, 'Praca domowa', 'Homework'),
        leftBorderClass: 'border-l-[3px] border-l-amber-500',
        iconBgClass: 'bg-amber-50 dark:bg-amber-950/55 text-amber-600 dark:text-amber-400',
        textClass: 'text-amber-700 dark:text-amber-400',
        tagClass:
          'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/70',
      };
    case 'task':
      return {
        type,
        label: tr(lang, 'Zadanie', 'Task'),
        leftBorderClass: 'border-l-[3px] border-l-blue-500',
        iconBgClass: 'bg-blue-50 dark:bg-blue-950/55 text-blue-600 dark:text-blue-400',
        textClass: 'text-blue-700 dark:text-blue-400',
        tagClass:
          'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-900/70',
      };
    case 'lesson':
      return {
        type,
        label: tr(lang, 'Lekcja', 'Lesson'),
        leftBorderClass: 'border-l-[3px] border-l-teal-500',
        iconBgClass: 'bg-teal-50 dark:bg-teal-950/55 text-teal-600 dark:text-teal-400',
        textClass: 'text-teal-700 dark:text-teal-400',
        tagClass:
          'bg-teal-50 dark:bg-teal-950/50 text-teal-700 dark:text-teal-300 border border-teal-200/80 dark:border-teal-900/70',
      };
    case 'bag':
      return {
        type,
        label: tr(lang, 'Plecak', 'Bag'),
        leftBorderClass: 'border-l-[3px] border-l-emerald-500',
        iconBgClass: 'bg-emerald-50 dark:bg-emerald-950/55 text-emerald-600 dark:text-emerald-400',
        textClass: 'text-emerald-700 dark:text-emerald-400',
        tagClass:
          'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-900/70',
      };
    case 'personal':
      return {
        type,
        label: tr(lang, 'Prywatne', 'Personal'),
        leftBorderClass: 'border-l-[3px] border-l-violet-500',
        iconBgClass: 'bg-violet-50 dark:bg-violet-950/55 text-violet-600 dark:text-violet-400',
        textClass: 'text-violet-700 dark:text-violet-400',
        tagClass:
          'bg-violet-50 dark:bg-violet-950/50 text-violet-700 dark:text-violet-300 border border-violet-200/80 dark:border-violet-900/70',
      };
    case 'exemption':
      return {
        type,
        label: tr(lang, 'Zmiana planu', 'Schedule Change'),
        leftBorderClass: 'border-l-[3px] border-l-orange-500',
        iconBgClass: 'bg-orange-50 dark:bg-orange-950/55 text-orange-600 dark:text-orange-400',
        textClass: 'text-orange-700 dark:text-orange-400',
        tagClass:
          'bg-orange-50 dark:bg-orange-950/50 text-orange-700 dark:text-orange-300 border border-orange-200/80 dark:border-orange-900/70',
      };
    case 'notice':
    default:
      return {
        type: 'notice',
        label: tr(lang, 'Ogłoszenie', 'Notice'),
        leftBorderClass: 'border-l-[3px] border-l-slate-400 dark:border-l-zinc-500',
        iconBgClass: 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300',
        textClass: 'text-slate-600 dark:text-zinc-300',
        tagClass:
          'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border border-slate-200 dark:border-zinc-700',
      };
  }
}

export function formatRequirementBadge(
  isOptional: boolean | undefined,
  lang: AppLanguage,
): { label: string; className: string } {
  if (isOptional) {
    return {
      label: tr(lang, 'Opcjonalne · Dla chętnych', 'Optional'),
      className:
        'text-sky-700 dark:text-sky-300 bg-sky-50 dark:bg-sky-950/50 border border-sky-200/80 dark:border-sky-800/80',
    };
  }
  return {
    label: tr(lang, 'Obowiązkowe', 'Mandatory'),
    className:
      'text-slate-700 dark:text-zinc-300 bg-slate-100 dark:bg-zinc-800/90 border border-slate-200 dark:border-zinc-700',
  };
}
