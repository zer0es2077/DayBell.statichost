import type {
  AppLanguage,
  DailyHabit,
  MajorExamProfile,
  MajorExamSubject,
  MajorExamTrack,
} from '../types';

export interface BuiltInFormulaEntry {
  id: string;
  subject: 'Matematyka' | 'Fizyka' | 'Chemia' | 'Język polski' | 'Język angielski';
  category: string;
  title: string;
  formula: string;
  explanation: string;
  levelTag: 'E8' | 'Matura' | 'E8 & Matura';
}

export const BUILTIN_CKE_FORMULAS: BuiltInFormulaEntry[] = [
  // MATEMATYKA
  {
    id: 'math-skrocone-1',
    subject: 'Matematyka',
    category: 'Algebra',
    title: 'Wzory skróconego mnożenia (2. stopnia)',
    formula: '(a ± b)² = a² ± 2ab + b²   |   a² − b² = (a − b)(a + b)',
    explanation: 'Podstawa przekształceń algebraicznych i równań na E8 i Maturze.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'math-kwadratowa',
    subject: 'Matematyka',
    category: 'Funkcja kwadratowa',
    title: 'Delta i miejsca zerowe',
    formula: 'Δ = b² − 4ac   |   x₁,₂ = (−b ± √Δ) / (2a)   |   p = −b/(2a), q = −Δ/(4a)',
    explanation: 'Gdy Δ > 0 są 2 pierwiastki, Δ = 0 jeden podwójny (x₀ = p), Δ < 0 brak pierwiastków rzeczywistych.',
    levelTag: 'Matura',
  },
  {
    id: 'math-ciag-aryt',
    subject: 'Matematyka',
    category: 'Ciągi',
    title: 'Ciąg arytmetyczny',
    formula: 'aₙ = a₁ + (n − 1)r   |   Sₙ = ((a₁ + aₙ) / 2) · n',
    explanation: 'Stała różnica r = aₙ₊₁ − aₙ. Środkowy wyraz: aₙ = (aₙ₋₁ + aₙ₊₁) / 2.',
    levelTag: 'Matura',
  },
  {
    id: 'math-ciag-geom',
    subject: 'Matematyka',
    category: 'Ciągi',
    title: 'Ciąg geometryczny',
    formula: 'aₙ = a₁ · qⁿ⁻¹   |   Sₙ = a₁ · (1 − qⁿ) / (1 − q)  (q ≠ 1)',
    explanation: 'Stały iloraz q = aₙ₊₁ / aₙ. Zależność trzech kolejnych wyrazów: aₙ² = aₙ₋₁ · aₙ₊₁.',
    levelTag: 'Matura',
  },
  {
    id: 'math-logarytmy',
    subject: 'Matematyka',
    category: 'Potęgi i logarytmy',
    title: 'Definicja i własności logarytmów',
    formula: 'logₐ b = c ⇔ aᶜ = b   |   logₐ(xy) = logₐx + logₐy   |   logₐ(x/y) = logₐx − logₐy',
    explanation: 'Założenia: a > 0, a ≠ 1, b > 0. Dodatkowo: logₐ(xʳ) = r · logₐx.',
    levelTag: 'Matura',
  },
  {
    id: 'math-trygonometria',
    subject: 'Matematyka',
    category: 'Trygonometria',
    title: 'Jedynka trygonometryczna i tangens',
    formula: 'sin²α + cos²α = 1   |   tg α = sin α / cos α',
    explanation: 'Wartości dla 30°, 45°, 60°: sin = 1/2, √2/2, √3/2; cos = √3/2, √2/2, 1/2.',
    levelTag: 'Matura',
  },
  {
    id: 'math-pitagoras-pola',
    subject: 'Matematyka',
    category: 'Planimetria',
    title: 'Pitagoras i pola figur',
    formula: 'a² + b² = c²   |   P△ = ½ah = ½ab·sinγ   |   P_trapezu = ½(a+b)h   |   P_koła = πr²',
    explanation: 'Przekątna kwadratu d = a√2, wysokość trójkąta równobocznego h = a√3/2.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'math-procenty',
    subject: 'Matematyka',
    category: 'Arytmetyka',
    title: 'Procent składany i punkty procentowe',
    formula: 'Kₙ = K₀ · (1 + p / 100)ⁿ',
    explanation: 'Kapitalizacja odsetek po n okresach przy oprocentowaniu p% w okresie.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'math-geometria-analityczna',
    subject: 'Matematyka',
    category: 'Geometria analityczna',
    title: 'Odległość, środek odcinka i proste',
    formula: '|AB| = √((x₂−x₁)² + (y₂−y₁)²)   |   S = ((x₁+x₂)/2, (y₁+y₂)/2)',
    explanation: 'Proste równoległe: a₁ = a₂. Proste prostopadłe: a₁ · a₂ = −1.',
    levelTag: 'E8 & Matura',
  },

  // FIZYKA
  {
    id: 'phys-kinematyka',
    subject: 'Fizyka',
    category: 'Kinematyka',
    title: 'Ruch jednostajnie przyspieszony',
    formula: 'v = v₀ + a·t   |   s = v₀·t + ½a·t²   |   a = Δv / Δt',
    explanation: 'W spadku swobodnym v₀ = 0 oraz a = g ≈ 9,81 m/s² (na zadaniach często 10 m/s²).',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'phys-dynamika',
    subject: 'Fizyka',
    category: 'Dynamika',
    title: 'II zasada dynamiki i tarcie',
    formula: 'F_w = m · a   |   F_g = m · g   |   T = f · F_N',
    explanation: 'Siła wypadkowa nadaje ciału przyspieszenie wprost proporcjonalne do siły i odwrotnie do masy.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'phys-energia',
    subject: 'Fizyka',
    category: 'Praca i energia',
    title: 'Energia mechaniczna, praca i moc',
    formula: 'W = F · s · cosα   |   E_k = ½mv²   |   E_p = mgh   |   P = W / t',
    explanation: 'Jednostki: Praca i energia [J], Moc [W = J/s]. Zasada zachowania energii: E_k + E_p = const.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'phys-prad',
    subject: 'Fizyka',
    category: 'Elektryczność',
    title: 'Prawo Ohma i moc prądu',
    formula: 'I = U / R   |   P = U · I = I²R = U²/R   |   W = U · I · t',
    explanation: 'Połączenie szeregowe: R = R₁ + R₂. Równoległe: 1/R = 1/R₁ + 1/R₂.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'phys-cieplo',
    subject: 'Fizyka',
    category: 'Termodynamika',
    title: 'Bilans cieplny i równanie Clapeyrona',
    formula: 'Q = m · c_w · ΔT   |   p · V = n · R · T',
    explanation: 'Stała gazowa R = 8,31 J/(mol·K). Temperatura w kelwinach: T[K] = t[°C] + 273,15.',
    levelTag: 'Matura',
  },

  // CHEMIA
  {
    id: 'chem-mol',
    subject: 'Chemia',
    category: 'Stechiometria',
    title: 'Liczba moli i objętość molowa',
    formula: 'n = m / M   |   n = V / V_m (V_m = 22,4 dm³/mol w war. norm.)   |   N = n · N_A',
    explanation: 'Liczba Avogadra N_A ≈ 6,02 · 10²³ 1/mol. Warunki normalne: T = 273 K (0°C), p = 1013 hPa.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'chem-stezenia',
    subject: 'Chemia',
    category: 'Roztwory',
    title: 'Stężenie procentowe i molowe',
    formula: 'C_p = (m_s / m_r) · 100%   |   C_m = n / V_r   |   C_m = (C_p · d) / (M · 100%)',
    explanation: 'm_r = m_s + m_rozp. Gęstość d podstawiaj w g/dm³ (1 g/cm³ = 1000 g/dm³).',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'chem-ph',
    subject: 'Chemia',
    category: 'Kwasy i zasady',
    title: 'Skala pH i iloczyn jonowy wody',
    formula: 'pH = −log[H⁺]   |   pOH = −log[OH⁻]   |   pH + pOH = 14 (25°C)',
    explanation: 'pH < 7 odczyn kwasowy, pH = 7 obojętny, pH > 7 zasadowy.',
    levelTag: 'Matura',
  },
  {
    id: 'chem-organiczna',
    subject: 'Chemia',
    category: 'Chemia organiczna',
    title: 'Szeregi homologiczne węglowodorów',
    formula: 'Alkany: CₙH₂ₙ₊₂   |   Alkeny: CₙH₂ₙ   |   Alkiny: CₙH₂ₙ₋₂',
    explanation: 'Grupy funkcyjne: −OH (alkohole), −CHO (aldehydy), −COOH (kwasy karboksylowe), −COO− (estry).',
    levelTag: 'E8 & Matura',
  },

  // JĘZYK POLSKI
  {
    id: 'pl-epoki',
    subject: 'Język polski',
    category: 'Epoki literackie',
    title: 'Chronologia epok (ściągawka)',
    formula: 'Antyk → Średniowiecze → Renesans → Barok → Oświecenie → Romantyzm → Pozytywizm → Młoda Polska → Dwudziestolecie → Współczesność',
    explanation: 'Zasada sinusoidy Krzyżanowskiego: epoki racjonalne (klasyczne) przeplatają się z emocjonalnymi (romantycznymi).',
    levelTag: 'Matura',
  },
  {
    id: 'pl-srodki',
    subject: 'Język polski',
    category: 'Środki stylistyczne',
    title: 'Najczęstsze środki w arkuszach CKE',
    formula: 'Metafora · Epitet · Porównanie · Anafora · Personifikacja · Hiperbola · Oksymoron · Pytanie retoryczne',
    explanation: 'Zawsze podawaj nie tylko nazwę środka, ale też jego FUNKCJĘ w utworze (np. podkreśla dramatyzm, rytmizuje tekst).',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'pl-rozprawka',
    subject: 'Język polski',
    category: 'Wypracowanie',
    title: 'Struktura rozprawki na maksa punktów',
    formula: 'Wstęp + Teza → Argument 1 (lektura obowiązkowa + kontekst) → Argument 2 (drugi utwór) → Podsumowanie',
    explanation: 'Sprawdź: czy teza odpowiada na temat, czy brak błędów rzeczowych w fabule oraz czy kontekst jest funkcjonalny.',
    levelTag: 'E8 & Matura',
  },

  // JĘZYK ANGIELSKI
  {
    id: 'en-conditionals',
    subject: 'Język angielski',
    category: 'Gramatyka',
    title: 'Tryby warunkowe (Conditionals 0–3)',
    formula: '0: If + Present, Present | 1: If + Present, will + V | 2: If + Past Simple, would + V | 3: If + Past Perfect, would have + V3',
    explanation: 'Mixed (przeszłość → teraźniejszość): If + Past Perfect, would + V.',
    levelTag: 'E8 & Matura',
  },
  {
    id: 'en-essay-linkers',
    subject: 'Język angielski',
    category: 'Pisanie (Writing)',
    title: 'Łączniki do rozprawki i e-maila',
    formula: 'Firstly · Furthermore · On the other hand · However · Consequently · All things considered',
    explanation: 'W rozprawce (For & Against) zachowaj styl formalny — unikaj skrótów (don’t → do not) i kolokwializmów.',
    levelTag: 'E8 & Matura',
  },
];

export interface PolishSchoolCalendarMarker {
  date: string; // YYYY-MM-DD
  labelPl: string;
  labelEn: string;
  kind: 'holiday' | 'exam-window' | 'break';
}

/**
 * Computes Polish national holidays & typical CKE school exam windows for a given year/month.
 */
export function getPolishSchoolMarkersForMonth(
  year: number,
  monthIndex: number, // 0..11
): PolishSchoolCalendarMarker[] {
  const m = monthIndex + 1;
  const pad = (n: number) => String(n).padStart(2, '0');
  const ymd = (day: number) => `${year}-${pad(m)}-${pad(day)}`;
  const markers: PolishSchoolCalendarMarker[] = [];

  // Fixed Polish public holidays
  if (m === 1) {
    markers.push({ date: ymd(1), labelPl: 'Nowy Rok (wolne)', labelEn: 'New Year (Holiday)', kind: 'holiday' });
    markers.push({ date: ymd(6), labelPl: 'Trzech Króli (wolne)', labelEn: 'Epiphany (Holiday)', kind: 'holiday' });
  }
  if (m === 5) {
    markers.push({ date: ymd(1), labelPl: 'Święto Pracy (Majówka)', labelEn: 'Labour Day (Holiday)', kind: 'holiday' });
    markers.push({ date: ymd(2), labelPl: 'Dzień Flagi (Majówka)', labelEn: 'Flag Day (Break)', kind: 'break' });
    markers.push({ date: ymd(3), labelPl: 'Konstytucja 3 Maja (wolne)', labelEn: 'Constitution Day (Holiday)', kind: 'holiday' });
    // Typical CKE Matura start (first weekday on or after May 4)
    let maturaDay = 4;
    while (new Date(year, 4, maturaDay).getDay() === 0 || new Date(year, 4, maturaDay).getDay() === 6) {
      maturaDay += 1;
    }
    markers.push({ date: ymd(maturaDay), labelPl: 'Matura — Język polski (okno CKE)', labelEn: 'Matura — Polish (CKE window)', kind: 'exam-window' });
    markers.push({ date: ymd(maturaDay + 1), labelPl: 'Matura — Matematyka (okno CKE)', labelEn: 'Matura — Math (CKE window)', kind: 'exam-window' });
    markers.push({ date: ymd(maturaDay + 2), labelPl: 'Matura — Język obcy (okno CKE)', labelEn: 'Matura — Foreign Lang (CKE)', kind: 'exam-window' });

    // Typical E8 window (mid-May Tue–Thu around May 12-16)
    let e8Day = 12;
    while (new Date(year, 4, e8Day).getDay() !== 2 && e8Day <= 18) {
      e8Day += 1;
    }
    if (e8Day <= 20) {
      markers.push({ date: ymd(e8Day), labelPl: 'Egzamin Ósmoklasisty (okno CKE)', labelEn: '8th Grade Exam E8 (CKE window)', kind: 'exam-window' });
    }
  }
  if (m === 6) {
    // End of school year (first Friday after June 20)
    let endDay = 21;
    while (new Date(year, 5, endDay).getDay() !== 5 && endDay <= 28) {
      endDay += 1;
    }
    markers.push({ date: ymd(endDay), labelPl: 'Zakończenie roku szkolnego', labelEn: 'End of School Year', kind: 'break' });
  }
  if (m === 8) {
    markers.push({ date: ymd(15), labelPl: 'Wniebowzięcie NMP (wolne)', labelEn: 'Assumption Day (Holiday)', kind: 'holiday' });
  }
  if (m === 9) {
    let startDay = 1;
    while (new Date(year, 8, startDay).getDay() === 0 || new Date(year, 8, startDay).getDay() === 6) {
      startDay += 1;
    }
    markers.push({ date: ymd(startDay), labelPl: 'Rozpoczęcie roku szkolnego', labelEn: 'First Day of School', kind: 'break' });
  }
  if (m === 10) {
    markers.push({ date: ymd(14), labelPl: 'Dzień Edukacji Narodowej', labelEn: 'Teachers’ Day (DEN)', kind: 'break' });
  }
  if (m === 11) {
    markers.push({ date: ymd(1), labelPl: 'Wszystkich Świętych (wolne)', labelEn: 'All Saints’ Day (Holiday)', kind: 'holiday' });
    markers.push({ date: ymd(11), labelPl: 'Święto Niepodległości (wolne)', labelEn: 'Independence Day (Holiday)', kind: 'holiday' });
  }
  if (m === 12) {
    for (let d = 23; d <= 31; d++) {
      markers.push({
        date: ymd(d),
        labelPl: d === 25 || d === 26 ? 'Boże Narodzenie (wolne)' : 'Zimowa przerwa świąteczna',
        labelEn: d === 25 || d === 26 ? 'Christmas (Holiday)' : 'Winter School Break',
        kind: d === 25 || d === 26 ? 'holiday' : 'break',
      });
    }
  }

  return markers;
}

export interface ProjectTemplate {
  id: string;
  labelPl: string;
  labelEn: string;
  stepsPl: string[];
  stepsEn: string[];
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: 'presentation',
    labelPl: 'Prezentacja multimedialna',
    labelEn: 'Slide Presentation',
    stepsPl: [
      'Zebrać materiały i źródła',
      'Ułożyć plan slajdów i podział treści',
      'Zrobić slajdy + grafiki / wykresy',
      'Przećwiczyć wystąpienie na głos',
    ],
    stepsEn: [
      'Gather sources and key facts',
      'Outline slide structure and flow',
      'Build slides and visual assets',
      'Rehearse presentation aloud',
    ],
  },
  {
    id: 'essay',
    labelPl: 'Rozprawka / Referat',
    labelEn: 'Essay / Paper',
    stepsPl: [
      'Wybrać tezę i argumenty z lektur / źródeł',
      'Napisać pierwszą wersję (brudnopis)',
      'Sprawdzić styl, błędy i limit słów',
      'Przygotować wersję końcową do oddania',
    ],
    stepsEn: [
      'Draft thesis and supporting arguments',
      'Write full first draft',
      'Edit structure, grammar, and word count',
      'Finalize and submit',
    ],
  },
  {
    id: 'group',
    labelPl: 'Projekt grupowy',
    labelEn: 'Group Project',
    stepsPl: [
      'Podzielić zadania w grupie i ustalić terminy',
      'Wykonać swoją część merytoryczną',
      'Połączyć materiały wszystkich osób',
      'Sprawdzić całość przed prezentacją',
    ],
    stepsEn: [
      'Assign roles and team deadlines',
      'Complete my individual section',
      'Merge everyone’s contributions',
      'Final review before hand-in',
    ],
  },
];

export function getStarterHabits(lang: AppLanguage): DailyHabit[] {
  if (lang === 'pl') {
    return [
      { id: 'hab-review', title: '20 min powtórek lub fiszek', category: 'study', targetDaysPerWeek: 5, completedDates: [] },
      { id: 'hab-sleep', title: 'Sen min. 7,5–8h', category: 'health', targetDaysPerWeek: 6, completedDates: [] },
      { id: 'hab-phone', title: 'Nauka bez telefonu pod ręką', category: 'study', targetDaysPerWeek: 5, completedDates: [] },
      { id: 'hab-desk', title: 'Spakowany plecak wieczorem', category: 'routine', targetDaysPerWeek: 5, completedDates: [] },
    ];
  }
  return [
    { id: 'hab-review', title: '20 min flashcards or review', category: 'study', targetDaysPerWeek: 5, completedDates: [] },
    { id: 'hab-sleep', title: 'Sleep 7.5–8h minimum', category: 'health', targetDaysPerWeek: 6, completedDates: [] },
    { id: 'hab-phone', title: 'Phone-free study block', category: 'study', targetDaysPerWeek: 5, completedDates: [] },
    { id: 'hab-desk', title: 'Pack school bag in evening', category: 'routine', targetDaysPerWeek: 5, completedDates: [] },
  ];
}

function getNextMayYear(todayYmd: string): number {
  const year = Number(todayYmd.slice(0, 4)) || new Date().getFullYear();
  const month = Number(todayYmd.slice(5, 7)) || 1;
  return month > 5 ? year + 1 : year;
}

export function createStarterMajorExamProfile(
  track: MajorExamTrack,
  todayYmd: string,
  customYear?: number,
): MajorExamProfile {
  const examYear = customYear ?? getNextMayYear(todayYmd);

  if (track === 'e8') {
    const subjects: MajorExamSubject[] = [
      {
        id: 'e8-polski',
        name: 'Język polski',
        level: 'podstawowy',
        examDate: `${examYear}-05-13`,
        targetPercent: 85,
        topics: [
          { id: 'e8-pl-1', title: 'Lektury obowiązkowe (Kamienie na szaniec, Pan Tadeusz, Balladyna, Opowieść wigilijna)', done: false },
          { id: 'e8-pl-2', title: 'Rozprawka i opowiadanie twórcze (struktura + argumentacja)', done: false },
          { id: 'e8-pl-3', title: 'Krótkie formy: zaproszenie, ogłoszenie, dedykacja', done: false },
          { id: 'e8-pl-4', title: 'Części mowy, części zdania i interpunkcja', done: false },
          { id: 'e8-pl-5', title: 'Środki stylistyczne i rodzaje literackie', done: false },
        ],
        mockScores: [],
      },
      {
        id: 'e8-matematyka',
        name: 'Matematyka',
        level: 'podstawowy',
        examDate: `${examYear}-05-14`,
        targetPercent: 85,
        topics: [
          { id: 'e8-ma-1', title: 'Ułamki, potęgi i pierwiastki', done: false },
          { id: 'e8-ma-2', title: 'Procenty, proporcje i zadania z treścią', done: false },
          { id: 'e8-ma-3', title: 'Wyrażenia algebraiczne i równania pierwszego stopnia', done: false },
          { id: 'e8-ma-4', title: 'Planimetria: Pitagoras, pola, kąty i skala', done: false },
          { id: 'e8-ma-5', title: 'Stereometria (graniastosłupy, ostrosłupy) i prawdopodobieństwo', done: false },
        ],
        mockScores: [],
      },
      {
        id: 'e8-angielski',
        name: 'Język angielski',
        level: 'podstawowy',
        examDate: `${examYear}-05-15`,
        targetPercent: 90,
        topics: [
          { id: 'e8-en-1', title: 'Czasy gramatyczne (Present, Past, Future, Present Perfect)', done: false },
          { id: 'e8-en-2', title: 'Reakcje językowe i środki językowe (tłumaczenia, parafrazy)', done: false },
          { id: 'e8-en-3', title: 'Rozumienie ze słuchu i czytanie ze zrozumieniem', done: false },
          { id: 'e8-en-4', title: 'E-mail i wpis na bloga (50–120 słów, 3 kropki)', done: false },
        ],
        mockScores: [],
      },
    ];
    return { track: 'e8', examYear, subjects };
  }

  // Default: Matura (Polish, Math, English + option to add extensions)
  const subjects: MajorExamSubject[] = [
    {
      id: 'mat-polski-pp',
      name: 'Język polski',
      level: 'podstawowy',
      examDate: `${examYear}-05-05`,
      targetPercent: 75,
      topics: [
        { id: 'mat-pl-1', title: 'Antyk, Biblia i Średniowiecze (Antygona, Iliada, Treny)', done: false },
        { id: 'mat-pl-2', title: 'Renesans, Barok, Oświecenie (Makbet, Skąpiec, Odprawa)', done: false },
        { id: 'mat-pl-3', title: 'Romantyzm (Dziady cz. III, Pan Tadeusz, Kordian)', done: false },
        { id: 'mat-pl-4', title: 'Pozytywizm i Młoda Polska (Lalka, Wesele, Zbrodnia i kara)', done: false },
        { id: 'mat-pl-5', title: 'Dwudziestolecie i Współczesność (Przedwiośnie, Ferdydurke, Inny świat, Zdążyć przed Panem Bogiem)', done: false },
        { id: 'mat-pl-6', title: 'Notatka syntetyzująca + rozprawka maturalna + pytania jawne ustne', done: false },
      ],
      mockScores: [],
    },
    {
      id: 'mat-matma-pp',
      name: 'Matematyka',
      level: 'podstawowy',
      examDate: `${examYear}-05-06`,
      targetPercent: 80,
      topics: [
        { id: 'mat-ma-1', title: 'Liczby rzeczywiste, potęgi, pierwiastki, logarytmy i procenty', done: false },
        { id: 'mat-ma-2', title: 'Wyrażenia algebraiczne, równania, nierówności i układy', done: false },
        { id: 'mat-ma-3', title: 'Funkcje (liniowa, kwadratowa, wykładnicza, przekształcenia)', done: false },
        { id: 'mat-ma-4', title: 'Ciągi arytmetyczne i geometryczne', done: false },
        { id: 'mat-ma-5', title: 'Trygonometria i planimetria', done: false },
        { id: 'mat-ma-6', title: 'Geometria analityczna i stereometria', done: false },
        { id: 'mat-ma-7', title: 'Kombinatoryka, rachunek prawdopodobieństwa i statystyka', done: false },
      ],
      mockScores: [],
    },
    {
      id: 'mat-ang-pp',
      name: 'Język angielski',
      level: 'podstawowy',
      examDate: `${examYear}-05-07`,
      targetPercent: 90,
      topics: [
        { id: 'mat-en-1', title: 'Listening & Reading (strategie CKE, parafrazy)', done: false },
        { id: 'mat-en-2', title: 'Use of English (słowotwórstwo, transformacje, gramatyka)', done: false },
        { id: 'mat-en-3', title: 'Wypowiedź pisemna (e-mail / wpis na blogu / rozprawka)', done: false },
        { id: 'mat-en-4', title: 'Matura ustna (rozmowa z odgrywaniem roli, opis obrazka, materiał stymulujący)', done: false },
      ],
      mockScores: [],
    },
  ];
  return { track, examYear, subjects };
}

export const MATURA_EXTENSION_PRESETS: Array<{ name: string; topics: string[] }> = [
  {
    name: 'Matematyka',
    topics: [
      'Wielomiany, równania z parametrem i wzory Viète’a',
      'Granice, pochodne i zadania optymalizacyjne',
      'Trygonometria rozszerzona (równania i tożsamości)',
      'Planimetria i stereometria dowodowa',
      'Kombinatoryka i prawdopodobieństwo warunkowe',
    ],
  },
  {
    name: 'Język angielski',
    topics: [
      'Zaawansowane transformacje i słowotwórstwo (C1)',
      'Rozprawka (For & Against / Opinion) i artykuł',
      'Idiomy, phrasal verbs i kolokacje maturalne',
      'Czytanie tekstów akademickich i prasowych',
    ],
  },
  {
    name: 'Biologia',
    topics: [
      'Cytologia, metabolizm (oddychanie, fotosynteza)',
      'Genetyka molekularna i klasyczna',
      'Fizjologia człowieka (układy narządów)',
      'Botanika, zoologia i ekologia / ewolucja',
    ],
  },
  {
    name: 'Chemia',
    topics: [
      'Budowa atomu, wiązania i stechiometria',
      'Kinetyka, równowaga chemiczna i pH roztworów',
      'Reakcje redoks i elektrochemia',
      'Chemia organiczna (mechanizmy, izomeria, wielofunkcyjne)',
    ],
  },
  {
    name: 'Fizyka',
    topics: [
      'Mechanika (dynamika, bryła sztywna, grawitacja)',
      'Termodynamika i fizyka molekularna',
      'Elektromagnetyzm i prąd przemienny',
      'Drgania, fale, optyka i fizyka jądrowa',
    ],
  },
  {
    name: 'Historia',
    topics: [
      'Starożytność i Średniowiecze',
      'Nowożytność i Rzeczpospolita Obojga Narodów',
      'Wiek XIX (zabory, powstania, Europa)',
      'Wiek XX (I i II WŚ, PRL, zimna wojna)',
    ],
  },
  {
    name: 'Geografia',
    topics: [
      'Ziemia we Wszechświecie, atmosfera i hydrosfera',
      'Litosfera, geologia i mapy topograficzne',
      'Geografia społeczno-ekonomiczna świata',
      'Geografia Polski (regiony, gospodarka, demografia)',
    ],
  },
  {
    name: 'Informatyka',
    topics: [
      'Algorytmy i struktury danych (Python / C++)',
      'Arkusze kalkulacyjne (Excel / Calc)',
      'Relacyjne bazy danych i SQL',
      'Systemy liczbowe, sieci i teoria obliczeń',
    ],
  },
];
