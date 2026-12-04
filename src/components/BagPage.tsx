import { useMemo, useState, type FormEvent } from 'react';
import {
  Backpack,
  Check,
  ChevronDown,
  ChevronUp,
  PackageMinus,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  CustomPackingItem,
  ExtractedPackingItem,
  HomeworkItem,
  LessonSlot,
  ScheduleExemption,
  SchoolTest,
  SmartRule,
  SubjectKit,
  UserSettings,
} from '../types';
import { tr } from '../utils/i18n';
import { useSavedScroll } from '../hooks/useSavedScroll';
import {
  buildDailyPackingPlan,
  formatShortDate,
  formatWeekdayShort,
  getEssentialDailyItems,
  getNextSchoolDayYmd,
  getPrevSchoolDayYmd,
} from '../utils/packingEngine';

interface BagPageProps {
  todayYmd: string;
  timetable: LessonSlot[];
  tests: SchoolTest[];
  homework: HomeworkItem[];
  exemptions: ScheduleExemption[];
  smartRules: SmartRule[];
  subjectKits: SubjectKit[];
  extractedPackingItems: ExtractedPackingItem[];
  customPackingItems: CustomPackingItem[];
  checkedPackIds: Record<string, boolean>;
  settings: UserSettings;
  onTogglePackItem: (id: string) => void;
  onUpdateKits: (kits: SubjectKit[]) => void;
  onUpdateDailyEssentials: (items: string[]) => void;
  onOpenQuickAdd: () => void;
}

export function BagPage({
  todayYmd,
  timetable,
  tests,
  homework,
  exemptions,
  smartRules,
  subjectKits,
  extractedPackingItems,
  customPackingItems,
  checkedPackIds,
  settings,
  onTogglePackItem,
  onUpdateKits,
  onUpdateDailyEssentials,
  onOpenQuickAdd,
}: BagPageProps) {
  const lang: AppLanguage = settings.language || 'pl';
  const nextSchoolDay = useMemo(() => getNextSchoolDayYmd(todayYmd), [todayYmd]);
  const [targetMode, setTargetModeState] = useState<'next' | 'today'>(() => {
    try {
      return window.localStorage.getItem('daybell_bag_mode_v1') === 'today' ? 'today' : 'next';
    } catch {
      return 'next';
    }
  });
  const setTargetMode = (mode: 'next' | 'today') => {
    setTargetModeState(mode);
    try {
      window.localStorage.setItem('daybell_bag_mode_v1', mode);
    } catch {
      // ignore
    }
  };
  const activeDate = targetMode === 'next' ? nextSchoolDay : todayYmd;
  const scroll = useSavedScroll(`bag-${targetMode}`);

  const [newDailyItem, setNewDailyItem] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newItems, setNewItems] = useState('');
  const [expandedSubjects, setExpandedSubjects] = useState<Record<string, boolean>>({});
  const [itemDrafts, setItemDrafts] = useState<Record<string, string>>({});
  const [showKitEditor, setShowKitEditor] = useState(false);

  const dailyEssentials = Array.isArray(settings.dailyEssentials)
    ? settings.dailyEssentials
    : getEssentialDailyItems(lang);

  const packingPlan = useMemo(
    () =>
      buildDailyPackingPlan({
        date: activeDate,
        timetable,
        subjectKits,
        extractedItems: extractedPackingItems,
        customItems: customPackingItems,
        tests,
        homework,
        exemptions,
        smartRules,
        packingSteps: settings.packingSteps,
        dailyEssentials: settings.dailyEssentials,
        lang,
      }),
    [
      activeDate,
      timetable,
      subjectKits,
      extractedPackingItems,
      customPackingItems,
      tests,
      homework,
      exemptions,
      smartRules,
      settings.packingSteps,
      settings.dailyEssentials,
      lang,
    ],
  );

  const prevSchoolDate = useMemo(() => getPrevSchoolDayYmd(activeDate), [activeDate]);
  const prevPackingPlan = useMemo(
    () =>
      buildDailyPackingPlan({
        date: prevSchoolDate,
        timetable,
        subjectKits,
        extractedItems: extractedPackingItems,
        customItems: customPackingItems,
        tests,
        homework,
        exemptions,
        smartRules,
        packingSteps: settings.packingSteps,
        dailyEssentials: settings.dailyEssentials,
        lang,
      }),
    [
      prevSchoolDate,
      timetable,
      subjectKits,
      extractedPackingItems,
      customPackingItems,
      tests,
      homework,
      exemptions,
      smartRules,
      settings.packingSteps,
      settings.dailyEssentials,
      lang,
    ],
  );

  const unpackItems = useMemo(() => {
    if (settings.showUnpacking === false) return [];
    const nextKeys = new Set(packingPlan.items.map((i) => i.label.trim().toLowerCase()));
    return prevPackingPlan.items.filter(
      (i) => i.category !== 'essential' && !nextKeys.has(i.label.trim().toLowerCase()),
    );
  }, [packingPlan.items, prevPackingPlan.items, settings.showUnpacking]);

  const packedCount = packingPlan.items.filter((i) => Boolean(checkedPackIds[i.id])).length;
  const totalPackCount = packingPlan.items.length;
  const pct = totalPackCount > 0 ? Math.round((packedCount / totalPackCount) * 100) : 0;

  // Subjects from timetable come first
  const timetableSubjects = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const l of timetable) {
      const clean = l.subject.trim();
      const key = clean.toLowerCase();
      if (clean && !seen.has(key)) {
        seen.add(key);
        list.push(clean);
      }
    }
    return list;
  }, [timetable]);

  const sortedKits = useMemo(() => {
    const ttLower = new Set(timetableSubjects.map((s) => s.toLowerCase()));
    const map = new Map<string, SubjectKit>();
    for (const kit of subjectKits) {
      map.set(kit.subject.trim().toLowerCase(), kit);
    }
    const merged: Array<{ kit: SubjectKit; inTimetable: boolean }> = [];
    for (const subj of timetableSubjects) {
      const existing = map.get(subj.toLowerCase());
      merged.push({
        kit: existing ?? { subject: subj, items: [] },
        inTimetable: true,
      });
    }
    for (const kit of subjectKits) {
      const key = kit.subject.trim().toLowerCase();
      if (!ttLower.has(key)) {
        merged.push({ kit, inTimetable: false });
      }
    }
    return merged;
  }, [timetableSubjects, subjectKits]);

  const handleAddDailyEssential = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = newDailyItem.trim();
    if (!cleaned) return;
    if (dailyEssentials.some((i) => i.toLowerCase() === cleaned.toLowerCase())) {
      setNewDailyItem('');
      return;
    }
    onUpdateDailyEssentials([...dailyEssentials, cleaned]);
    setNewDailyItem('');
  };

  const handleAddKit = (e: FormEvent) => {
    e.preventDefault();
    const cleanSubject = newSubject.trim();
    if (!cleanSubject) return;
    const parsedItems = newItems
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const exists = subjectKits.some((k) => k.subject.toLowerCase() === cleanSubject.toLowerCase());
    if (exists) {
      onUpdateKits(
        subjectKits.map((k) =>
          k.subject.toLowerCase() === cleanSubject.toLowerCase()
            ? { ...k, items: Array.from(new Set([...k.items, ...parsedItems])) }
            : k,
        ),
      );
    } else {
      onUpdateKits([...subjectKits, { subject: cleanSubject, items: parsedItems }]);
    }
    setNewSubject('');
    setNewItems('');
    setExpandedSubjects((prev) => ({ ...prev, [cleanSubject]: true }));
  };

  const handleAddItemToSubject = (subject: string, e: FormEvent) => {
    e.preventDefault();
    const cleaned = (itemDrafts[subject] ?? '').trim();
    if (!cleaned) return;
    const exists = subjectKits.some((k) => k.subject.toLowerCase() === subject.toLowerCase());
    if (exists) {
      onUpdateKits(
        subjectKits.map((k) =>
          k.subject.toLowerCase() === subject.toLowerCase()
            ? { ...k, items: Array.from(new Set([...k.items, cleaned])) }
            : k,
        ),
      );
    } else {
      onUpdateKits([...subjectKits, { subject, items: [cleaned] }]);
    }
    setItemDrafts((prev) => ({ ...prev, [subject]: '' }));
  };

  const handleRemoveItemFromSubject = (subject: string, idx: number) => {
    onUpdateKits(
      subjectKits.map((k) =>
        k.subject.toLowerCase() === subject.toLowerCase()
          ? { ...k, items: k.items.filter((_, i) => i !== idx) }
          : k,
      ),
    );
  };

  return (
    <div
      ref={scroll.containerRef}
      onScroll={scroll.handleScroll}
      className="h-full w-full overflow-y-auto overscroll-contain"
    >
      <div className="w-full max-w-5xl mx-auto px-4 sm:px-6 py-4 sm:py-6 pb-28 lg:pb-10 space-y-5">
        {/* Page Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
              {tr(lang, 'Plecak', 'Bag')}
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(
                lang,
                'Co dokładnie spakować i wyjąć przed kolejnym dniem szkolnym',
                'Exactly what to pack and unpack for your next school day',
              )}
            </p>
          </div>

          <div
            role="group"
            aria-label={tr(lang, 'Dzień pakowania', 'Packing day')}
            className="flex items-center p-1 bg-slate-200/70 dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl"
          >
            <button
              type="button"
              onClick={() => setTargetMode('next')}
              className={`px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                targetMode === 'next'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              {tr(lang, 'Następny dzień', 'Next School Day')}
            </button>
            <button
              type="button"
              onClick={() => setTargetMode('today')}
              className={`px-3 min-h-[36px] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                targetMode === 'today'
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-50 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400'
              }`}
            >
              {tr(lang, 'Dziś', 'Today')}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Active Packing & Unpacking Checklist */}
          <div className="lg:col-span-7 space-y-5">
            {/* Packing Checklist Card */}
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200/80 dark:border-zinc-800 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50 flex items-center gap-2">
                      <Backpack className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span>
                        {tr(lang, 'Spakuj na', 'Pack for')} {formatWeekdayShort(activeDate, lang)}{' '}
                        <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400 font-medium">
                          {formatShortDate(activeDate, lang)}
                        </span>
                      </span>
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      {packingPlan.activeLessons.length > 0
                        ? tr(
                            lang,
                            `${packingPlan.activeLessons.length} lekcji w planie`,
                            `${packingPlan.activeLessons.length} classes scheduled`,
                          )
                        : tr(lang, 'Brak lekcji w tym dniu', 'No classes scheduled for this day')}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-zinc-50">
                      {packedCount}/{totalPackCount}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {pct === 100 && totalPackCount > 0
                        ? tr(lang, 'Gotowe!', 'Ready!')
                        : `${pct}%`}
                    </div>
                  </div>
                </div>
                {totalPackCount > 0 && (
                  <div className="h-1.5 w-full bg-slate-100 dark:bg-zinc-800 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-blue-600 dark:bg-blue-500 transition-all duration-200"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>

              {packingPlan.items.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    {tr(
                      lang,
                      'Brak rzeczy do spakowania na ten dzień. Dodaj plan lekcji lub zadania, a lista utworzy się automatycznie.',
                      'Nothing to pack for this day yet. Add your timetable or tasks to auto-generate your checklist.',
                    )}
                  </p>
                  <button
                    type="button"
                    onClick={onOpenQuickAdd}
                    className="inline-flex items-center gap-1.5 px-4 min-h-[44px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl"
                  >
                    <Plus className="h-4 w-4" />
                    {tr(lang, 'Dodaj plan lub zadanie', 'Add Timetable or Task')}
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {packingPlan.items.map((item) => {
                    const checked = Boolean(checkedPackIds[item.id]);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => onTogglePackItem(item.id)}
                          className="w-full min-h-[52px] px-5 py-3 flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
                        >
                          <span
                            className={`h-6 w-6 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? 'bg-blue-600 border-blue-600 text-white'
                                : 'border-slate-300 dark:border-zinc-600 bg-white dark:bg-zinc-950'
                            }`}
                          >
                            {checked && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              className={`text-sm font-medium leading-snug ${
                                checked
                                  ? 'line-through text-slate-400 dark:text-zinc-500'
                                  : 'text-slate-900 dark:text-zinc-100'
                              }`}
                            >
                              {item.label}
                            </div>
                            {item.detail && (
                              <div className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                                {item.detail}
                              </div>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Unpack Items Card (only if there are items to take out) */}
            {unpackItems.length > 0 && (
              <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
                    <PackageMinus className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    {tr(lang, 'Wyjmij z plecaka (niepotrzebne)', 'Take Out of Bag (Not Needed)')}
                  </h3>
                  <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                    {unpackItems.length}
                  </span>
                </div>
                <ul className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {unpackItems.map((item) => {
                    const unpackKey = `unpack:${activeDate}:${item.label.toLowerCase()}`;
                    const checked = Boolean(checkedPackIds[unpackKey]);
                    return (
                      <li key={unpackKey}>
                        <button
                          type="button"
                          onClick={() => onTogglePackItem(unpackKey)}
                          className="w-full min-h-[48px] px-5 py-2.5 flex items-center gap-3.5 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
                        >
                          <span
                            className={`h-5 w-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                              checked
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-zinc-600'
                            }`}
                          >
                            {checked && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                          <span
                            className={`text-sm ${
                              checked
                                ? 'line-through text-slate-400 dark:text-zinc-500'
                                : 'text-slate-700 dark:text-zinc-300'
                            }`}
                          >
                            {item.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          {/* Right Column: Customize Daily Essentials & Subject Kits */}
          <div className="lg:col-span-5 space-y-5">
            {/* Mobile toggle button so checklist stays hero on phones */}
            <button
              type="button"
              onClick={() => setShowKitEditor((v) => !v)}
              className="lg:hidden w-full min-h-[48px] px-4 py-3 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl flex items-center justify-between text-sm font-semibold text-slate-900 dark:text-zinc-100"
            >
              <span>{tr(lang, 'Edytuj stałe rzeczy i zestawy przedmiotów', 'Edit Daily Items & Subject Kits')}</span>
              {showKitEditor ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </button>

            <div className={`${showKitEditor ? 'block' : 'hidden'} lg:block space-y-5`}>
              {/* Daily Essentials */}
              <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                      {tr(lang, 'Codzienne rzeczy', 'Daily Essentials')}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      {tr(lang, 'Pakowane w każdy dzień szkolny', 'Packed every school day')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onUpdateDailyEssentials(getEssentialDailyItems(lang))}
                    className="inline-flex items-center gap-1 px-2.5 min-h-[34px] text-xs font-medium text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-lg"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {tr(lang, 'Domyślne', 'Reset')}
                  </button>
                </div>

                <ul className="divide-y divide-slate-100 dark:divide-zinc-800/80">
                  {dailyEssentials.map((item, idx) => (
                    <li
                      key={`${item}-${idx}`}
                      className="py-2 flex items-center justify-between gap-2 text-sm text-slate-700 dark:text-zinc-200"
                    >
                      <span className="truncate">{item}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateDailyEssentials(dailyEssentials.filter((_, i) => i !== idx))
                        }
                        aria-label={tr(lang, `Usuń ${item}`, `Remove ${item}`)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 dark:text-zinc-500 hover:text-rose-500 rounded-lg"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>

                <form onSubmit={handleAddDailyEssential} className="flex gap-2">
                  <input
                    type="text"
                    value={newDailyItem}
                    onChange={(e) => setNewDailyItem(e.target.value)}
                    placeholder={tr(lang, 'Np. Klucze, Powerbank...', 'E.g. Keys, Water bottle...')}
                    className="flex-1 min-w-0 min-h-[42px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 placeholder:text-slate-400 dark:placeholder:text-zinc-500 border border-slate-200 dark:border-zinc-800 rounded-xl"
                  />
                  <button
                    type="submit"
                    className="px-3.5 min-h-[42px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap"
                  >
                    {tr(lang, 'Dodaj', 'Add')}
                  </button>
                </form>
              </section>

              {/* Subject Kits Accordion */}
              <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3.5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                    {tr(lang, 'Zestawy przedmiotów', 'Subject Kits')}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {tr(lang, 'Kliknij przedmiot, żeby edytować jego zawartość', 'Tap any subject to edit what to pack')}
                  </p>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-zinc-800/80 border border-slate-200/80 dark:border-zinc-800 rounded-xl overflow-hidden">
                  {sortedKits.map(({ kit, inTimetable }) => {
                    const isOpen = Boolean(expandedSubjects[kit.subject]);
                    return (
                      <div key={kit.subject} className="bg-white dark:bg-zinc-900">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubjects((prev) => ({ ...prev, [kit.subject]: !isOpen }))
                          }
                          className="w-full min-h-[48px] px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-zinc-800/50 transition-colors"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                              {kit.subject}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400">
                              {kit.items.length} {tr(lang, 'rzeczy', 'items')}
                              {inTimetable ? ` · ${tr(lang, 'w planie', 'in timetable')}` : ''}
                            </div>
                          </div>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" />
                          ) : (
                            <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" />
                          )}
                        </button>

                        {isOpen && (
                          <div className="px-3.5 pb-3.5 pt-1 space-y-2.5 bg-slate-50/70 dark:bg-zinc-950/60 border-t border-slate-100 dark:border-zinc-800/80">
                            {kit.items.length === 0 ? (
                              <p className="text-xs text-slate-400 dark:text-zinc-500">
                                {tr(lang, 'Brak przypisanych rzeczy.', 'No items assigned yet.')}
                              </p>
                            ) : (
                              <ul className="space-y-1">
                                {kit.items.map((item, idx) => (
                                  <li
                                    key={`${item}-${idx}`}
                                    className="flex items-center justify-between gap-2 text-xs text-slate-700 dark:text-zinc-300 py-1"
                                  >
                                    <span>{item}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveItemFromSubject(kit.subject, idx)}
                                      className="p-1.5 text-slate-400 hover:text-rose-500"
                                      aria-label={tr(lang, 'Usuń', 'Remove')}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  </li>
                                ))}
                              </ul>
                            )}

                            <form
                              onSubmit={(e) => handleAddItemToSubject(kit.subject, e)}
                              className="flex gap-2"
                            >
                              <input
                                type="text"
                                value={itemDrafts[kit.subject] ?? ''}
                                onChange={(e) =>
                                  setItemDrafts((prev) => ({
                                    ...prev,
                                    [kit.subject]: e.target.value,
                                  }))
                                }
                                placeholder={tr(lang, 'Dodaj rzecz (np. Zeszyt)...', 'Add item (e.g. Notebook)...')}
                                className="flex-1 min-w-0 min-h-[38px] px-3 text-xs bg-white dark:bg-zinc-900 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-lg"
                              />
                              <button
                                type="submit"
                                className="px-3 min-h-[38px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </form>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add New Subject Kit */}
                <form onSubmit={handleAddKit} className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                  <div className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {tr(lang, 'Dodaj nowy przedmiot', 'Add New Subject Kit')}
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={newSubject}
                      onChange={(e) => setNewSubject(e.target.value)}
                      placeholder={tr(lang, 'Przedmiot (np. Biologia)', 'Subject (e.g. Biology)')}
                      className="flex-1 min-h-[40px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                    />
                    <input
                      type="text"
                      value={newItems}
                      onChange={(e) => setNewItems(e.target.value)}
                      placeholder={tr(lang, 'Rzeczy po przecinku', 'Items, comma-separated')}
                      className="flex-1 min-h-[40px] px-3 text-xs bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 border border-slate-200 dark:border-zinc-800 rounded-xl"
                    />
                    <button
                      type="submit"
                      className="px-3.5 min-h-[40px] text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-xl whitespace-nowrap"
                    >
                      {tr(lang, 'Dodaj', 'Add')}
                    </button>
                  </div>
                </form>
              </section>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
