import { useEffect, useMemo } from 'react';
import { ArrowLeft, BookOpen, Calendar, CheckSquare } from 'lucide-react';
import type { AppLanguage, SchoolTest, SubjectNote } from '../types';
import { BUILTIN_CKE_FORMULAS } from '../data/polishStudyPresets';
import { tr } from '../utils/i18n';
import { formatShortDate } from '../utils/packingEngine';

interface StudyNotesDecoyOverlayProps {
  lang: AppLanguage;
  isOpen: boolean;
  todayYmd: string;
  notes: SubjectNote[];
  tests: SchoolTest[];
  onClose: () => void;
}

export function StudyNotesDecoyOverlay({
  lang,
  isOpen,
  todayYmd,
  notes,
  tests,
  onClose,
}: StudyNotesDecoyOverlayProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const recentNotes = useMemo(() => {
    return [...notes]
      .sort((a, b) => (b.lessonDate || b.updatedAt).localeCompare(a.lessonDate || a.updatedAt))
      .slice(0, 3);
  }, [notes]);

  const nextTests = useMemo(() => {
    return tests
      .filter((t) => t.date >= todayYmd)
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 4);
  }, [tests, todayYmd]);

  const featuredFormulas = useMemo(() => BUILTIN_CKE_FORMULAS.slice(0, 5), []);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={tr(lang, 'Notatki do nauki', 'Study Notes')}
    >
      {/* Clean Academic Header */}
      <header className="sticky top-0 z-10 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-zinc-800 px-4 sm:px-8 py-3 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <BookOpen className="w-4 h-4 text-slate-700 dark:text-zinc-300 shrink-0" />
          <span className="text-sm font-bold tracking-tight truncate">
            {tr(lang, 'Zeszyt powtórkowy i karta wzorów', 'Revision Notebook & Formula Sheet')}
          </span>
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 hidden sm:inline">
            · {formatShortDate(todayYmd, lang)}
          </span>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          {tr(lang, 'Wróć do planu', 'Back to Planner')}
        </button>
      </header>

      <main className="max-w-4xl mx-auto px-4 sm:px-8 py-8 space-y-8">
        {/* Section 1: Real Student Notes (or realistic Polish study outline fallback) */}
        <section className="space-y-4">
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-zinc-50">
            {recentNotes.length > 0
              ? tr(lang, 'Ostatnie notatki z lekcji', 'Recent Lesson Notes')
              : tr(lang, 'Powtórzenie materiału — Funkcja kwadratowa i kinematyka', 'Revision Outline — Quadratic Functions & Kinematics')}
          </h1>

          {recentNotes.length > 0 ? (
            <div className="space-y-4">
              {recentNotes.map((note) => (
                <article
                  key={note.id}
                  className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-zinc-800">
                    <h2 className="text-base font-bold text-slate-900 dark:text-zinc-50">
                      {note.title}
                    </h2>
                    <span className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                      {note.subject} · {formatShortDate(note.lessonDate || note.updatedAt.slice(0, 10), lang)}
                    </span>
                  </div>
                  <div className="text-sm leading-relaxed text-slate-700 dark:text-zinc-300 whitespace-pre-wrap">
                    {note.content}
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <article className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-5 space-y-4 text-sm leading-relaxed text-slate-700 dark:text-zinc-300">
              <div>
                <h2 className="font-bold text-slate-900 dark:text-zinc-100 mb-1">
                  1. {tr(lang, 'Postacie funkcji kwadratowej', 'Forms of a Quadratic Function')}
                </h2>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    {tr(lang, 'Postać ogólna:', 'Standard form:')} <span className="font-mono">f(x) = ax² + bx + c</span>, <span className="font-mono">Δ = b² − 4ac</span>
                  </li>
                  <li>
                    {tr(lang, 'Postać kanoniczna:', 'Vertex form:')} <span className="font-mono">f(x) = a(x − p)² + q</span>,{' '}
                    <span className="font-mono">p = −b / (2a)</span>, <span className="font-mono">q = −Δ / (4a)</span>
                  </li>
                  <li>
                    {tr(lang, 'Wzory Viète’a:', 'Vieta’s formulas:')} <span className="font-mono">x₁ + x₂ = −b/a</span>,{' '}
                    <span className="font-mono">x₁ · x₂ = c/a</span>
                  </li>
                </ul>
              </div>
              <div className="pt-3 border-t border-slate-100 dark:border-zinc-800">
                <h2 className="font-bold text-slate-900 dark:text-zinc-100 mb-1">
                  2. {tr(lang, 'Ruch jednostajnie przyspieszony', 'Uniformly Accelerated Motion')}
                </h2>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <span className="font-mono">v(t) = v₀ + a·t</span> ·{' '}
                    <span className="font-mono">s(t) = v₀·t + ½a·t²</span>
                  </li>
                  <li>
                    {tr(
                      lang,
                      'II zasada dynamiki Newtona: przyspieszenie jest wprost proporcjonalne do siły wypadkowej (a = F_w / m).',
                      'Newton’s Second Law: acceleration is directly proportional to net force (a = F / m).',
                    )}
                  </li>
                </ul>
              </div>
            </article>
          )}
        </section>

        {/* Section 2: Upcoming Exam Checklist */}
        {nextTests.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-slate-500" />
              {tr(lang, 'Nadchodzące sprawdziany i zakres', 'Upcoming Exam Scope')}
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-zinc-800 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              {nextTests.map((t) => (
                <div key={t.id} className="px-4 py-3 flex items-start justify-between gap-4 text-sm">
                  <div className="space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-zinc-100">
                      {t.subject} — {t.title}
                    </div>
                    {t.description && (
                      <div className="text-xs text-slate-500 dark:text-zinc-400">{t.description}</div>
                    )}
                  </div>
                  <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                    {formatShortDate(t.date, lang)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Section 3: CKE Formula Reference */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-slate-900 dark:text-zinc-100 flex items-center gap-2">
            <CheckSquare className="w-4 h-4 text-slate-500" />
            {tr(lang, 'Wybrane wzory CKE', 'Selected Reference Formulas')}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {featuredFormulas.map((f) => (
              <div
                key={f.id}
                className="rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 p-4 space-y-1"
              >
                <div className="text-xs text-slate-500 dark:text-zinc-400">
                  {f.subject} · {f.title}
                </div>
                <div className="font-mono text-sm font-bold text-slate-900 dark:text-zinc-50">
                  {f.formula}
                </div>
                <div className="text-xs text-slate-600 dark:text-zinc-400">{f.explanation}</div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
