import {
  BookOpen,
  CalendarClock,
  CalendarPlus,
  CheckSquare,
  ChevronRight,
  Clock,
  FileWarning,
  MessageSquare,
  Mic,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type { AppLanguage } from '../types';
import { tr } from '../utils/i18n';
import type { WizardKind } from './StepAddWizard';

interface QuickActionSheetProps {
  open: boolean;
  onClose: () => void;
  lang: AppLanguage;
  onPickWizard: (kind: WizardKind) => void;
  onAddLesson: () => void;
  onAddRoutineBlock: () => void;
  onOpenImport: () => void;
  onOpenQuestCapture: (tab: 'chat-drop' | 'class-capture') => void;
}

export function QuickActionSheet({
  open,
  onClose,
  lang,
  onPickWizard,
  onAddLesson,
  onAddRoutineBlock,
  onOpenImport,
  onOpenQuestCapture,
}: QuickActionSheetProps) {
  if (!open) return null;

  const actions = [
    {
      id: 'class-capture',
      title: tr(lang, 'Na lekcji: Głos lub zdjęcie tablicy', 'In-Class: Voice or Whiteboard Snap'),
      subtitle: tr(
        lang,
        'Dyktuj kartkówkę, transkrybuj lekcję na żywo lub zrób zdjęcie tablicy',
        'Dictate a quiz, run live transcript, or snap the whiteboard',
      ),
      icon: Mic,
      tone: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60',
      onClick: () => {
        onClose();
        onOpenQuestCapture('class-capture');
      },
    },
    {
      id: 'chat-drop',
      title: tr(lang, 'Wklej czat (Messenger / Discord)', 'Chat Drop (Messenger / Discord)'),
      subtitle: tr(
        lang,
        'Wklej rozmowę lub screena z grupy klasy → darmowy skrót dla AI',
        'Paste class chat or screenshot → free Own-AI quest extraction',
      ),
      icon: MessageSquare,
      tone: 'text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/60',
      onClick: () => {
        onClose();
        onOpenQuestCapture('chat-drop');
      },
    },
    {
      id: 'homework',
      title: tr(lang, 'Praca domowa', 'Homework'),
      subtitle: tr(
        lang,
        'Dodaj zadanie i przybory — dopasujemy najlepszy dzień',
        'Add an assignment & supplies — we schedule the best day',
      ),
      icon: BookOpen,
      tone: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/60',
      onClick: () => {
        onClose();
        onPickWizard('homework');
      },
    },
    {
      id: 'test',
      title: tr(lang, 'Sprawdzian lub kartkówka', 'Exam or Quiz'),
      subtitle: tr(
        lang,
        'Utworzy odliczanie i codzienny plan powtórek',
        'Creates countdowns and daily revision sessions',
      ),
      icon: FileWarning,
      tone: 'text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60',
      onClick: () => {
        onClose();
        onPickWizard('test');
      },
    },
    {
      id: 'one-off-task',
      title: tr(lang, 'Zadanie lub sprawa', 'Task or Errand'),
      subtitle: tr(
        lang,
        'Np. kup blok na plastykę, oddaj książkę, podpisz zgodę',
        'E.g. buy art supplies, return library book, sign slip',
      ),
      icon: CheckSquare,
      tone: 'text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60',
      onClick: () => {
        onClose();
        onPickWizard('one-off-task');
      },
    },
    {
      id: 'lesson',
      title: tr(lang, 'Lekcja w planie', 'Timetable Lesson'),
      subtitle: tr(
        lang,
        'Dodaj lub edytuj lekcje w wybranym dniu tygodnia',
        'Add or edit classes on any weekday',
      ),
      icon: CalendarPlus,
      tone: 'text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800',
      onClick: () => {
        onClose();
        onAddLesson();
      },
    },
    {
      id: 'routine',
      title: tr(lang, 'Blok dnia (dojazd, obiad, sen)', 'Routine Block (Transit, Meal, Sleep)'),
      subtitle: tr(
        lang,
        'Automatycznie dopasowany przed lub po lekcjach i nauce',
        'Anchored automatically before or after school and study',
      ),
      icon: Clock,
      tone: 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60',
      onClick: () => {
        onClose();
        onAddRoutineBlock();
      },
    },
    {
      id: 'exemption',
      title: tr(lang, 'Zwolnienie lub reguła', 'Exemption or Auto Rule'),
      subtitle: tr(
        lang,
        'Odwołane lekcje jednego dnia albo stała reguła pakowania',
        'Skip classes on a specific date or add a recurring rule',
      ),
      icon: CalendarClock,
      tone: 'text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-zinc-800',
      onClick: () => {
        onClose();
        onPickWizard('exemption');
      },
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-xs sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-action-sheet-title"
    >
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />
      <div className="relative z-10 w-full sm:max-w-md bg-white dark:bg-zinc-900 border-t sm:border border-slate-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl max-h-[88dvh] flex flex-col overflow-hidden sheet-enter shadow-xl">
        {/* Mobile grab handle */}
        <div className="sm:hidden flex justify-center pt-3 pb-1 shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200/80 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="quick-action-sheet-title"
              className="text-base font-bold text-slate-900 dark:text-zinc-50"
            >
              {tr(lang, 'Co chcesz dodać?', 'What would you like to add?')}
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              {tr(lang, 'Wybierz akcję poniżej', 'Pick an action below')}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr(lang, 'Zamknij', 'Close')}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-100 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Action Rows */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1.5">
          {actions.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                className="w-full min-h-[58px] px-3.5 py-2.5 rounded-xl flex items-center gap-3.5 text-left hover:bg-slate-100 dark:hover:bg-zinc-800/80 active:scale-[0.99] transition-all"
              >
                <div
                  className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${item.tone}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-900 dark:text-zinc-50 leading-snug">
                    {item.title}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-zinc-400 truncate mt-0.5">
                    {item.subtitle}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-slate-400 dark:text-zinc-500 shrink-0" />
              </button>
            );
          })}

          {/* Import from Librus / AI Bridge */}
          <div className="pt-2 mt-2 border-t border-slate-200/80 dark:border-zinc-800">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenImport();
              }}
              className="w-full min-h-[58px] px-3.5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex items-center gap-3.5 text-left active:scale-[0.99] transition-all"
            >
              <div className="h-10 w-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <Upload className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold leading-snug flex items-center gap-1.5">
                  <span>{tr(lang, 'Importuj plan z Librusa', 'Import Timetable from Librus')}</span>
                  <Sparkles className="h-3.5 w-3.5 opacity-85" />
                </div>
                <div className="text-xs text-blue-100 truncate mt-0.5">
                  {tr(
                    lang,
                    'Wklej tekst, użyj własnego AI albo zrzutu ekranu',
                    'Paste text, copy an AI prompt, or upload a screenshot',
                  )}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 text-white/80 shrink-0" />
            </button>
          </div>
        </div>
        <div className="pb-safe shrink-0" />
      </div>
    </div>
  );
}
