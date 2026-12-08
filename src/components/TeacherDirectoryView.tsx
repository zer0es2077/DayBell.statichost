import { useMemo, useState } from 'react';
import { BookOpen, DoorOpen, Pencil, Search, UserCheck } from 'lucide-react';
import type { AppLanguage, LessonSlot, SchoolMessage, SchoolTest } from '../types';
import { tr } from '../utils/i18n';

interface TeacherDirectoryEntry {
  name: string;
  subjects: string[];
  rooms: string[];
  upcomingExamsCount: number;
  lessonCountPerWeek: number;
}

interface TeacherDirectoryViewProps {
  lang: AppLanguage;
  todayYmd: string;
  timetable: LessonSlot[];
  tests: SchoolTest[];
  messages: SchoolMessage[];
  teacherNotes: Record<string, string>;
  onSaveTeacherNotes: (notes: Record<string, string>) => void;
}

export function TeacherDirectoryView({
  lang,
  todayYmd,
  timetable,
  tests,
  messages,
  teacherNotes,
  onSaveTeacherNotes,
}: TeacherDirectoryViewProps) {
  const [query, setQuery] = useState('');
  const [editingTeacher, setEditingTeacher] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState('');

  const { teachers, roomsSummary } = useMemo(() => {
    const teacherMap = new Map<
      string,
      { subjects: Set<string>; rooms: Set<string>; lessons: number; exams: number }
    >();
    const roomMap = new Map<string, Set<string>>();

    for (const lesson of timetable) {
      const tName = (lesson.teacher || '').trim();
      const room = (lesson.room || '').trim();
      const sub = (lesson.subject || '').trim();
      if (room && sub) {
        const set = roomMap.get(room) ?? new Set<string>();
        set.add(sub);
        roomMap.set(room, set);
      }
      if (!tName) continue;
      const entry = teacherMap.get(tName) ?? {
        subjects: new Set<string>(),
        rooms: new Set<string>(),
        lessons: 0,
        exams: 0,
      };
      if (sub) entry.subjects.add(sub);
      if (room) entry.rooms.add(room);
      entry.lessons += 1;
      teacherMap.set(tName, entry);
    }

    for (const test of tests) {
      const tName = (test.teacher || '').trim();
      if (!tName) continue;
      const entry = teacherMap.get(tName) ?? {
        subjects: new Set<string>(),
        rooms: new Set<string>(),
        lessons: 0,
        exams: 0,
      };
      const testSubject = (test.subject || '').trim();
      if (testSubject) entry.subjects.add(testSubject);
      if (test.date >= todayYmd) entry.exams += 1;
      teacherMap.set(tName, entry);
    }

    for (const msg of messages) {
      const author = (msg.author || '').trim();
      if (!author || author === 'Szkoła' || author === 'Librus Terminarz') continue;
      if (!teacherMap.has(author) && author.includes(' ')) {
        teacherMap.set(author, {
          subjects: new Set<string>(),
          rooms: new Set<string>(),
          lessons: 0,
          exams: 0,
        });
      }
    }

    const list: TeacherDirectoryEntry[] = Array.from(teacherMap.entries())
      .map(([name, info]) => ({
        name,
        subjects: Array.from(info.subjects).sort((a, b) => a.localeCompare(b, 'pl')),
        rooms: Array.from(info.rooms).sort((a, b) => a.localeCompare(b, 'pl')),
        upcomingExamsCount: info.exams,
        lessonCountPerWeek: info.lessons,
      }))
      .sort((a, b) => b.lessonCountPerWeek - a.lessonCountPerWeek || a.name.localeCompare(b.name, 'pl'));

    const rooms = Array.from(roomMap.entries())
      .map(([room, subs]) => ({
        room,
        subjects: Array.from(subs).sort((a, b) => a.localeCompare(b, 'pl')),
      }))
      .sort((a, b) => a.room.localeCompare(b.room, 'pl', { numeric: true }));

    return { teachers: list, roomsSummary: rooms };
  }, [messages, tests, timetable, todayYmd]);

  const q = query.trim().toLowerCase();

  const filteredTeachers = useMemo(() => {
    if (!q) return teachers;
    return teachers.filter(
      (t) =>
        t.name.toLowerCase().includes(q) ||
        t.subjects.some((s) => s.toLowerCase().includes(q)) ||
        t.rooms.some((r) => r.toLowerCase().includes(q)) ||
        (teacherNotes[t.name] || '').toLowerCase().includes(q),
    );
  }, [q, teacherNotes, teachers]);

  const filteredRooms = useMemo(() => {
    if (!q) return roomsSummary;
    return roomsSummary.filter(
      (r) =>
        r.room.toLowerCase().includes(q) ||
        r.subjects.some((s) => s.toLowerCase().includes(q)),
    );
  }, [q, roomsSummary]);

  const handleSaveNote = (teacherName: string) => {
    const cleaned = draftNote.trim();
    const next = { ...teacherNotes };
    if (cleaned) next[teacherName] = cleaned;
    else delete next[teacherName];
    onSaveTeacherNotes(next);
    setEditingTeacher(null);
    setDraftNote('');
  };

  return (
    <div className="space-y-5">
      {/* Search Bar */}
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={tr(
            lang,
            'Szukaj nauczyciela, przedmiotu lub numeru sali (np. 214, Fizyka)...',
            'Search teacher, subject, or classroom number (e.g. 214, Physics)...',
          )}
          className="w-full min-h-[44px] pl-10 pr-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm text-slate-900 dark:text-zinc-100 placeholder:text-slate-400"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Teachers Column */}
        <div className="lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span className="font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
              <UserCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              {tr(lang, 'Nauczyciele', 'Teachers')}
            </span>
            <span className="font-mono tabular-nums">{filteredTeachers.length}</span>
          </div>

          {filteredTeachers.length === 0 ? (
            <div className="p-8 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
              {tr(
                lang,
                'Brak pasujących nauczycieli. Zaimportuj plan lekcji z Librusa, aby automatycznie uzupełnić katalog.',
                'No matching teachers. Sync your timetable from Librus to populate the directory automatically.',
              )}
            </div>
          ) : (
            <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800">
              {filteredTeachers.map((teacher) => {
                const savedNote = teacherNotes[teacher.name] || '';
                const isEditing = editingTeacher === teacher.name;
                return (
                  <div key={teacher.name} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-slate-900 dark:text-zinc-50">
                          {teacher.name}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {teacher.subjects.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-slate-700 dark:text-zinc-300 font-medium">
                              <BookOpen className="h-3 w-3 text-blue-600 dark:text-blue-400" />
                              {teacher.subjects.join(', ')}
                            </span>
                          )}
                          {teacher.rooms.length > 0 && (
                            <span className="font-mono tabular-nums">
                              · {tr(lang, 'Sale', 'Rooms')}: {teacher.rooms.join(', ')}
                            </span>
                          )}
                          {teacher.upcomingExamsCount > 0 && (
                            <span className="text-rose-600 dark:text-rose-400 font-medium">
                              · {teacher.upcomingExamsCount}{' '}
                              {tr(lang, 'nadchodzące spr.', 'upcoming exams')}
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingTeacher(isEditing ? null : teacher.name);
                          setDraftNote(savedNote);
                        }}
                        className="min-h-[34px] px-2.5 inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 text-xs font-medium text-slate-600 dark:text-zinc-300 hover:border-blue-500"
                      >
                        <Pencil className="h-3 w-3" />
                        {savedNote ? tr(lang, 'Edytuj notatkę', 'Edit Note') : tr(lang, 'Notatka', 'Add Note')}
                      </button>
                    </div>

                    {savedNote && !isEditing && (
                      <p className="text-xs text-slate-600 dark:text-zinc-300 bg-slate-50 dark:bg-zinc-950 rounded-lg px-3 py-2 border border-slate-100 dark:border-zinc-800/80">
                        {savedNote}
                      </p>
                    )}

                    {isEditing && (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={draftNote}
                          onChange={(e) => setDraftNote(e.target.value)}
                          placeholder={tr(
                            lang,
                            'np. Konsultacje: wtorek 14:30, poprawy do 2 tyg.',
                            'e.g. Office hours Tue 14:30, retakes within 2 weeks',
                          )}
                          className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs text-slate-900 dark:text-zinc-100"
                        />
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSaveNote(teacher.name)}
                            className="min-h-[34px] px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold"
                          >
                            {tr(lang, 'Zapisz', 'Save')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTeacher(null)}
                            className="min-h-[34px] px-3 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-zinc-100"
                          >
                            {tr(lang, 'Anuluj', 'Cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Classrooms Quick Lookup Column */}
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
            <span className="font-semibold text-slate-900 dark:text-zinc-100 flex items-center gap-1.5">
              <DoorOpen className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              {tr(lang, 'Sale lekcyjne', 'Classrooms')}
            </span>
            <span className="font-mono tabular-nums">{filteredRooms.length}</span>
          </div>

          <div className="rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 divide-y divide-slate-100 dark:divide-zinc-800">
            {filteredRooms.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-zinc-400">
                {tr(lang, 'Brak sal w planie.', 'No classrooms found.')}
              </div>
            ) : (
              filteredRooms.map((item) => (
                <div key={item.room} className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-slate-900 dark:text-zinc-100 shrink-0">
                    {tr(lang, 'Sala', 'Rm')} {item.room}
                  </span>
                  <span className="text-slate-600 dark:text-zinc-300 truncate text-right">
                    {item.subjects.join(', ')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
