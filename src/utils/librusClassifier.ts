import type { AppLanguage, OptionalDecision } from '../types.ts';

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

export function foldPolish(text: string): string {
  return (text || '')
    .replace(/[łŁ]/g, (ch) => (ch === 'Ł' ? 'L' : 'l'))
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

const OPTIONAL_SIGNAL_PATTERNS: Array<{ reasonPl: string; reasonEn: string; regex: RegExp }> = [
  {
    reasonPl: 'Dla chętnych',
    reasonEn: 'For volunteers',
    regex: /\b(dla\s+chetnych|chetni|chetne|dobrowoln\w*|nieobowiazkow\w*|fakultatywn\w*|opcjonaln\w*|optional|voluntary)\b/i,
  },
  {
    reasonPl: 'Zadanie dodatkowe / na ocenę celującą',
    reasonEn: 'Extra credit / bonus',
    regex: /\b(zadanie\s+dodatkow\w*|praca\s+dodatkow\w*|dodatkow[ea]\s+(zadani|prac|punkt|ocen)|na\s+(szostk[ea]|6|ocen[ea]\s+celujac[ea]|celujacy|plusa)|extra\s+credit|bonus\s+(task|work|points?))\b/i,
  },
  {
    reasonPl: 'Poprawa oceny / termin poprawkowy',
    reasonEn: 'Optional retake',
    regex: /\b(popraw(?:a|ka|ki|ke|y|kowy|kowa|owe|ianie)|retake|resit|make[- ]?up\s+(?:test|exam|quiz))\b/i,
  },
  {
    reasonPl: 'Konkurs / olimpiada',
    reasonEn: 'Contest / olympiad',
    regex: /\b(konkurs\w*|olimpiad\w*|turniej\w*|zawod(?:y|ow)\s+sportow\w*|competition|olympiad)\b/i,
  },
  {
    reasonPl: 'Konsultacje / kółko zainteresowań',
    reasonEn: 'Office hours / club',
    regex: /\b(konsultacj\w*|kolk(?:o|a)|zajecia\s+dodatkow\w*|zajecia\s+wyrownawcz\w*|office\s+hours|after[- ]?school\s+club)\b/i,
  },
];

const MANDATORY_OVERRIDE_RE =
  /\b(obowiazkow[eay]|dla\s+wszystkich|wszyscy\s+uczniowie|mandatory|required\s+for\s+all)\b/i;

export function detectOptionalSignal(
  categoryName: string,
  text: string,
): { isOptional: boolean; reason?: string } {
  const combined = foldPolish(`${categoryName || ''} ${text || ''}`).trim();
  if (!combined) return { isOptional: false };

  // Explicit mandatory wording beats weak optional keywords unless "dla chętnych" / "nieobowiązkowe" is explicitly stated
  const explicitVoluntary =
    /\b(dla\s+chetnych|nieobowiazkow\w*|dobrowoln\w*|opcjonaln\w*|optional|extra\s+credit|voluntary)\b/i.test(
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

// All regexes below run against foldPolish(...) (pure ASCII lowercase) so \b word boundaries work reliably on Polish inflections.

// Strong Librus Terminarz category rules
const CATEGORY_EXEMPTION_RE =
  /\b(nieobecnosc\s+nauczyciela|odwolan\w*|dzien\s+wolny|dni\s+wolne|dzien\s+dyrektorski|skrocone\s+lekcje|zwolnienie\s+z\s+lekcji|zastepstw\w*)\b/i;

const CATEGORY_NOTICE_RE =
  /\b(wycieczk\w*|wyjsci[ae]|apel\w*|akademi\w*|zebrani\w*|wywiadowk\w*|wydarzeni\w*|imprez\w*|uroczystosc\w*|dzien\s+(?:otwarty|sportu|wiosny|nauczyciela|edukacji|dziecka|kobiet|chlopaka)|kino|teatr|muzeum|warsztat\w*|spotkani\w*|informacj\w*|ogloszeni\w*|przypomnieni\w*|inne\w*|terminarz|lekcj[ae]|klas[ae]|konsultacj\w*|kolk\w*|konkurs\w*|olimpiad\w*|zawody|turniej\w*|prob[ay]|dyzur\w*|szczepieni\w*|badani\w*|fotograf\w*|zdjeci\w*)\b/i;

const CATEGORY_STRICT_EVENT_RE =
  /\b(wycieczk\w*|wyjsci[ae]|apel\w*|akademi\w*|zebrani\w*|wywiadowk\w*|imprez\w*|uroczystosc\w*|kino|teatr|muzeum|konkurs\w*|olimpiad\w*|zawody|turniej\w*|dyzur\w*|szczepieni\w*|badani\w*|fotograf\w*|zdjeci\w*|konsultacj\w*|kolk\w*)\b/i;

const CATEGORY_EXAM_RE =
  /(?:\b(?:sprawdzian\w*|kartkowk\w*|prac[aeiy]\s+klasow\w*|klasowk\w*|prac[aeiy]\s+kontroln\w*|prac[aeiy]\s+pisemn\w*|wypracowani\w*\s+klasow\w*|rozprawk\w*\s+klasow\w*|test(?:y|u|em|ow|ie)?|quiz\w*|kolokwi\w*|odpowiedz\w*|pytani[ae]\s+ustn\w*|egzamin\w*|zaliczeni\w*|diagnoz\w*|dyktand\w*|popraw(?:a|ka|ki|ke|y|kowy|kowa|owe|ianie)?(?:\s+(?:sprawdzian\w*|kartkowk\w*|klasowk\w*|test\w*|ocen\w*|dzial\w*))?|probn[aeiy]\s+(?:matur\w*|egzamin\w*)|matur\w*\s+probn\w*|exam\w*|midterm\w*|final\s+exam\w*|oral\s+(?:exam|test|quiz)|written\s+(?:exam|test)|class\s+test|unit\s+test|chapter\s+test|vocab(?:ulary)?\s+test|spelling\s+test)\b|(?:\bspr\.|\bkartk\.)(?=\s|$|[,;:\-()]))/i;

const CATEGORY_HOMEWORK_RE =
  /\b(zadani[ae]\s*domow\w*|prac[ae]\s*domow\w*|zadani[ae]\b|homework|hw|projekt\w*|prezentacj\w*|referat\w*|wypracowani\w*|esej\w*|rozprawk\w*|lektur\w*|zeszyt\s+cwiczen|kart[ae]\s+pracy)\b/i;

const CATEGORY_TASK_RE =
  /\b(zgod[aey]|zgod[aey]\s+rodzic\w*|wplat\w*|skladk\w*|oplat\w*|podpis\w*|oswiadczeni\w*|deklaracj\w*|oddani\w*|zwrot\s+ksiaz\w*|legitymacj\w*|dokument\w*|zaswiadczeni\w*|permission\s+slip|bring\s+money|fee)\b/i;

// Body-level patterns (tested against foldPolish(fullText))
const BODY_EXEMPTION_RE =
  /\b(nieobecnosc\s+nauczyciela|lekcj[aei]\s+odwolan\w*|odwolan[ae]\s+(?:lekcj\w*|zajeci\w*|wf)|nie\s+ma\s+(?:lekcji|wf|zajec)|dzien\s+wolny|skrocone\s+lekcje|wczesniejsze\s+wyjscie)\b/i;

const BODY_EXAM_RE =
  /(?:\b(?:sprawdzian\w*|kartkowk\w*|prac[aeiy]\s+klasow\w*|klasowk\w*|prac[aeiy]\s+kontroln\w*|wypracowani\w*\s+klasow\w*|rozprawk\w*\s+klasow\w*|kolokwi\w*|dyktand\w*|odpowiedz\w*\s+ustn\w*|odpowiedz\s+(?:z|ze|na\s+ocene)\b|pytani[ae]\s+ustn\w*|egzamin\w*|probn[aeiy]\s+(?:matur\w*|egzamin\w*)|matur\w*\s+probn\w*|zaliczeni[aeu]|diagnoz[aey]|popraw[aekiy]\s+(?:sprawdzian\w*|kartkowk\w*|klasowk\w*|test\w*|dzial\w*|ocen\w*)|quiz\w*|exam\w*|midterm\w*|final\s+exam\w*|test(?:y|u|em|ow|ie)?)\b|(?:\bspr\.|\bkartk\.)(?=\s|$|[,;:\-()]))/i;

// Guard so homework that merely prepares FOR an upcoming exam stays homework (not an exam itself)
const HOMEWORK_PREP_FOR_EXAM_RE =
  /\b(?:(?:zadani[ae]\s+domow\w*|prac[ae]\s+domow\w*|przygotowani[ae]|przygotowac\s+sie|powtork\w*|powtorz\w*|cwiczeni\w*|zad\.\s*\d+|str\.\s*\d+|strona\s+\d+|zeszyt\w*|kart[ae]\s+pracy|arkusz\w*)\b[^.\n]{0,45}\b(?:do|przed|na)\s+(?:sprawdzian\w*|kartkowk\w*|klasowk\w*|test\w*|egzamin\w*|dyktand\w*|odpowiedz\w*|zaliczeni\w*|quiz\w*)|(?:rozwiazac|zrobic|wykonac|uzupelnic|przerobic|wydrukowac)\s+(?:w\s+domu\s+)?(?:test\w*|arkusz\w*|zadani\w*|cwiczeni\w*)\s+(?:w\s+(?:domu|zeszycie|cwiczeniach|podreczniku)|na\s+str\.|ze\s+str\.|z\s+podrecznika|z\s+cwiczen|online|jako\s+(?:zadanie|praca)\s+domow\w*)|(?:homework|practice|worksheet|review|study\s+sheet|prep(?:aration)?|exercises?)\b[^.\n]{0,40}\b(?:for|before)\s+(?:the\s+)?(?:test|exam|quiz|midterm))\b/i;

const BODY_TASK_RE =
  /\b(zgoda\s+rodzic\w*|podpisan[ae]\s+zgod\w*|wplacic|skladk[aei]|oplat[aey]\s+za|oddac\s+(?:ksiazk\w*|zgod\w*|podrecznik\w*|pieniadz\w*)|przyniesc\s+(?:zgod\w*|pieniadz\w*|zdjeci\w*|legitymacj\w*)|permission\s+slip|sign\s+form)\b/i;

const BODY_HOMEWORK_RE =
  /\b(zadani[ae]\s+domow\w*|prac[ae]\s+domow\w*|zad\.\s*\d+|str\.\s*\d+|strona\s+\d+|cw\.\s*\d+|rozwiazac|napisac\s+(?:wypracowani\w*|rozprawk\w*|esej\w*|list|opowiadani\w*|notatk\w*)|przygotowac\s+(?:prezentacj\w*|projekt\w*|referat\w*|plakat\w*|makiet\w*)|przeczytac\s+(?:lektur\w*|rozdzial\w*|tekst\w*|str)|nauczyc\s+sie\s+(?:wiersz\w*|slowek|na\s+pamiec)|przyniesc\s+(?:blok\w*|farb\w*|kredk\w*|cyrkiel|linijk\w*|nozyczk\w*|klej|stroj|atlas|kalkulator|material\w*)|homework|hw|worksheet|essay|read\s+chapter)\b/i;

const BODY_NOTICE_RE =
  /\b(wycieczk\w*|wyjscie\s+(?:do|na)|apel|akademia|zebranie\s+z\s+rodzic\w*|wywiadowk\w*|uroczystosc\w*|dzien\s+(?:otwarty|sportu|wiosny|nauczyciela)|kino|teatr|muzeum|warsztaty|spotkanie\s+z|zbiorka\s+o\s+godz|informuje|przypominam\s+o\s+(?:zebrani\w*|wycieczc\w*|stroju\s+galowym)|dyzur\w*|szczepieni\w*)\b/i;

const GENERIC_NON_EXAM_CATEGORY_RE =
  /^(?:zadani[ae](?:\s+domow\w*|\s+na\s+lekcji)?|prac[ae]\s+domow\w*|homework|hw|inne|wydarzeni\w*|terminarz|informacj\w*|przypomnieni\w*|lekcj[ae]|klas[ae]|ogolne|szkola)$/i;

export function isExamPrepHomeworkText(text: string): boolean {
  return HOMEWORK_PREP_FOR_EXAM_RE.test(foldPolish(text));
}

function inferExamSubcategory(categoryName: string, content: string): string {
  const combined = foldPolish(`${categoryName} ${content}`);
  if (/\bpopraw(?:a|ka|ki|ke|y|kow\w*)\b/i.test(combined)) return 'Poprawa';
  if (/\bkartkowk\w*\b|\bkartk\.(?=\s|$|[,;:\-()])/i.test(combined)) return 'Kartkówka';
  if (/\bprac[aeiy]\s+klasow\w*|\bklasowk\w*\b/i.test(combined)) return 'Praca klasowa';
  if (/\bprac[aeiy]\s+kontroln\w*/i.test(combined)) return 'Praca kontrolna';
  if (/\bodpowiedz\w*|\bustn\w*/i.test(combined)) return 'Odpowiedź ustna';
  if (/\bdyktand\w*\b/i.test(combined)) return 'Dyktando';
  if (/\begzamin\w*|\bmatur\w*/i.test(combined)) return 'Egzamin';
  if (/\bdiagnoz\w*\b/i.test(combined)) return 'Diagnoza';
  if (/\bquiz\w*\b/i.test(combined)) return 'Quiz';
  if (/\bzaliczeni\w*\b/i.test(combined)) return 'Zaliczenie';
  if (/\bkolokwi\w*\b/i.test(combined)) return 'Kolokwium';
  if (/\bsprawdzian\w*\b|\bspr\.(?=\s|$|[,;:\-()])/i.test(combined)) return 'Sprawdzian';
  if (/\btest(?:y|u|em|ow|ie)?\b/i.test(combined)) return 'Test';

  const trimmedCat = categoryName.trim();
  return trimmedCat && !GENERIC_NON_EXAM_CATEGORY_RE.test(foldPolish(trimmedCat))
    ? trimmedCat.slice(0, 40)
    : 'Sprawdzian';
}

/**
 * Shared 5-way classifier for Librus Terminarz entries, pasted Librus text,
 * bookmarklet payloads, Google Classroom assignments, and Own-AI extractions.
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
  const foldCat = foldPolish(cat);
  const foldFull = foldPolish(fullText);
  const supplies = extractSuppliesFromLibrusText(fullText);
  const optional = detectOptionalSignal(cat, fullText);
  const isPrepHomework = HOMEWORK_PREP_FOR_EXAM_RE.test(foldFull);

  // 1. Check explicit Librus category first (highest signal!)
  if (foldCat) {
    if (CATEGORY_EXEMPTION_RE.test(foldCat)) {
      const earlyDismissal = /skrocon|wczesniejsz/i.test(`${foldCat} ${foldFull}`);
      return {
        kind: 'exemption',
        exemptionKind: earlyDismissal ? 'early-dismissal' : 'skip-subject',
        isOptional: false,
        neededSupplies: [],
      };
    }

    if (CATEGORY_EXAM_RE.test(foldCat)) {
      // Only demote "praca pisemna" if the body explicitly says it is take-home homework
      const isWrittenWorkHomework =
        /\bprac[aeiy]\s+pisemn\w*\b/i.test(foldCat) &&
        /\b(praca\s+domow\w*|zadanie\s+domow\w*|w\s+domu|homework)\b/i.test(foldFull);
      if (!isWrittenWorkHomework) {
        return {
          kind: 'exam',
          examCategory: inferExamSubcategory(cat, fullText),
          isOptional: optional.isOptional,
          optionalReason: optional.reason,
          neededSupplies: supplies,
        };
      }
    }

    if (CATEGORY_TASK_RE.test(foldCat)) {
      return {
        kind: 'task',
        isOptional: optional.isOptional,
        optionalReason: optional.reason,
        neededSupplies: supplies,
      };
    }

    // Notice/Event category (e.g., Wycieczka, Apel, Zebranie, Konkurs, Konsultacje, Informacja, Inne)
    if (CATEGORY_NOTICE_RE.test(foldCat)) {
      // If it's a voluntary contest/olympiad/extra activity, classify as an Optional Task so student can opt in!
      if (/\b(konkurs\w*|olimpiad\w*|turniej\w*|zawody)\b/i.test(foldCat)) {
        return {
          kind: 'task',
          isOptional: true,
          optionalReason: optional.reason || 'Konkurs / olimpiada',
          neededSupplies: supplies,
        };
      }
      // Generic/container notice categories (Inne, Informacja, Przypomnienie, Wydarzenie, Terminarz, Lekcja, Klasa)
      // often hold exams or homework entered by teachers in Librus Terminarz.
      if (!CATEGORY_STRICT_EVENT_RE.test(foldCat)) {
        if (!isPrepHomework && BODY_EXAM_RE.test(foldFull)) {
          return {
            kind: 'exam',
            examCategory: inferExamSubcategory('', fullText),
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_TASK_RE.test(foldFull)) {
          return {
            kind: 'task',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_HOMEWORK_RE.test(foldFull)) {
          return {
            kind: 'homework',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
      }
      return {
        kind: 'notice',
        isOptional: optional.isOptional,
        optionalReason: optional.reason,
        neededSupplies: supplies,
      };
    }

    if (CATEGORY_HOMEWORK_RE.test(foldCat)) {
      // Teachers in Librus frequently file exams/quizzes under "Zadanie", "Zadanie domowe",
      // "Praca domowa", or "Wypracowanie" — promote clear exam entries unless it's prep homework!
      if (!isPrepHomework && BODY_EXAM_RE.test(foldFull)) {
        return {
          kind: 'exam',
          examCategory: inferExamSubcategory('', fullText),
          isOptional: optional.isOptional,
          optionalReason: optional.reason,
          neededSupplies: supplies,
        };
      }
      // Under generic "Zadanie", teachers also sometimes enter cancellations, notices, or action tasks
      if (/^zadani[ae]$/i.test(foldCat)) {
        if (BODY_EXEMPTION_RE.test(foldFull)) {
          return {
            kind: 'exemption',
            exemptionKind: /skrocon|wczesniejsz/i.test(foldFull)
              ? 'early-dismissal'
              : 'skip-subject',
            isOptional: false,
            neededSupplies: [],
          };
        }
        if (BODY_NOTICE_RE.test(foldFull) && !BODY_HOMEWORK_RE.test(foldFull)) {
          return {
            kind: 'notice',
            isOptional: optional.isOptional,
            optionalReason: optional.reason,
            neededSupplies: supplies,
          };
        }
        if (BODY_TASK_RE.test(foldFull) && !BODY_HOMEWORK_RE.test(foldFull)) {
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

  // 2. Fallback to body-text classification (pasted Librus lines, generic categories, Classroom, etc.)
  if (BODY_EXEMPTION_RE.test(foldFull)) {
    return {
      kind: 'exemption',
      exemptionKind: /skrocon|wczesniejsz/i.test(foldFull)
        ? 'early-dismissal'
        : 'skip-subject',
      isOptional: false,
      neededSupplies: [],
    };
  }

  if (!isPrepHomework && BODY_EXAM_RE.test(foldFull)) {
    return {
      kind: 'exam',
      examCategory: inferExamSubcategory(cat, fullText),
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  if (BODY_TASK_RE.test(foldFull)) {
    return {
      kind: 'task',
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  if (BODY_HOMEWORK_RE.test(foldFull) || isPrepHomework || supplies.length > 0) {
    return {
      kind: 'homework',
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  if (BODY_NOTICE_RE.test(foldFull)) {
    return {
      kind: 'notice',
      isOptional: optional.isOptional,
      optionalReason: optional.reason,
      neededSupplies: supplies,
    };
  }

  // Voluntary contest/olympiad in free text
  if (/\b(konkurs\w*|olimpiad\w*|turniej\w*)\b/i.test(foldFull)) {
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
