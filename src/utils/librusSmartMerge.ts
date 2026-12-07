import type {
  AppLanguage,
  GradeEntry,
  HomeworkItem,
  LessonSlot,
  LibrusSyncDiffSummary,
  LibrusSyncPayload,
  LibrusSyncScope,
  LibrusWorkspaceData,
  OneOffTask,
  ScheduleExemption,
  SchoolMessage,
  SchoolTest,
} from '../types';
import { tr } from './i18n';

function norm(s: string | undefined): string {
  return (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function lessonCompositeKey(l: Pick<LessonSlot, 'dayOfWeek' | 'startTime' | 'subject'>): string {
  return `${l.dayOfWeek}|${l.startTime.trim()}|${norm(l.subject)}`;
}

function testCompositeKey(t: Pick<SchoolTest, 'date' | 'subject' | 'title'>): string {
  return `${t.date.trim()}|${norm(t.subject)}|${norm(t.title).slice(0, 60)}`;
}

function hwCompositeKey(h: Pick<HomeworkItem, 'dueDate' | 'subject' | 'title'>): string {
  return `${h.dueDate.trim()}|${norm(h.subject)}|${norm(h.title).slice(0, 60)}`;
}

function msgCompositeKey(m: Pick<SchoolMessage, 'date' | 'title'>): string {
  return `${m.date.slice(0, 10)}|${norm(m.title).slice(0, 70)}`;
}

function exemptionCompositeKey(e: Pick<ScheduleExemption, 'date' | 'kind' | 'subject'>): string {
  return `${e.date.trim()}|${e.kind}|${norm(e.subject)}`;
}

function taskCompositeKey(t: Pick<OneOffTask, 'deadlineDate' | 'title'>): string {
  return `${(t.deadlineDate ?? '').trim()}|${norm(t.title).slice(0, 60)}`;
}

function gradeCompositeKey(
  g: Pick<GradeEntry, 'date' | 'subject' | 'label' | 'category' | 'semester' | 'gradeKind'>,
): string {
  return `${(g.date ?? '').trim()}|${norm(g.subject)}|${norm(g.label)}|${norm(g.category)}|${g.semester ?? ''}|${g.gradeKind ?? 'constituent'}`;
}

function isLibrusManagedId(id: string | undefined, externalId: string | undefined): boolean {
  return Boolean(
    (externalId && externalId.startsWith('librus-')) || (id && id.startsWith('librus-')),
  );
}

export interface SmartMergeResult {
  workspace: LibrusWorkspaceData;
  diff: LibrusSyncDiffSummary;
  newlyCancelledLessons: LessonSlot[];
  syncedLessonsForKits: LessonSlot[];
}

/**
 * Idempotent, non-destructive Smart-Merge engine for Librus Synergia sync payloads.
 * - Matches records by stable externalId or composite key so repeated syncs never duplicate items.
 * - Strictly preserves completed checkmarks, shared exam notes, personal smart rules,
 *   commute places, one-off tasks, and manually created lessons/exemptions.
 */
export function smartMergeLibrusSync(params: {
  currentWorkspace: LibrusWorkspaceData | null;
  payload: LibrusSyncPayload;
  scope: LibrusSyncScope;
  defaultWeekStart: string;
  lang: AppLanguage;
}): SmartMergeResult {
  const { payload, scope, defaultWeekStart, lang } = params;

  const base: LibrusWorkspaceData = params.currentWorkspace
    ? { ...params.currentWorkspace }
    : {
        studentName: payload.studentName || tr(lang, 'Moje biurko szkolne', 'My School Desk'),
        schoolClass: payload.schoolClass || 'Librus Synergia',
        accountMode: 'local',
        lastUpdatedAt: payload.syncedAt,
        weekStart: payload.weekStart || defaultWeekStart,
        timetable: [],
        tests: [],
        messages: [],
        homework: [],
        commutePlaces: [
          {
            id: 'place-default-shop',
            name: tr(lang, 'Galeria / Sklep', 'Shopping Centre'),
            daysOfWeek: [1, 3, 4],
            when: 'after-school',
          },
        ],
        smartRules: [],
        oneOffTasks: [],
        exemptions: [],
      };

  // Switch out of sample workspace mode automatically once real Librus data arrives
  const replacingSample = base.accountMode === 'sample';
  let nextTimetable = replacingSample ? [] : [...base.timetable];
  let nextExemptions = replacingSample ? [] : [...base.exemptions];
  let nextTests = replacingSample ? [] : [...base.tests];
  let nextHomework = replacingSample ? [] : [...base.homework];
  let nextOneOffTasks = replacingSample ? [] : [...base.oneOffTasks];
  let nextMessages = replacingSample ? [] : [...base.messages];
  let nextGrades = replacingSample ? [] : [...(base.grades ?? [])];

  let addedLessons = 0;
  let updatedLessons = 0;
  let cancelledLessons = 0;
  let addedTests = 0;
  let addedHomework = 0;
  let addedTasks = 0;
  let addedMessages = 0;
  let addedGrades = 0;
  let updatedGrades = 0;
  const newlyCancelledLessons: LessonSlot[] = [];

  // 1. Timetable & Cancellations / Substitutions
  if (scope.timetable && payload.lessons.length > 0) {
    const existingByExt = new Map<string, LessonSlot>();
    const existingByKey = new Map<string, LessonSlot>();
    for (const l of nextTimetable) {
      if (l.externalId) existingByExt.set(l.externalId, l);
      existingByKey.set(lessonCompositeKey(l), l);
    }

    const incomingDays = new Set(payload.lessons.map((l) => l.dayOfWeek));
    const incomingSlotKeys = new Set<string>();
    const incomingMerged: LessonSlot[] = [];

    for (const incoming of payload.lessons) {
      const key = lessonCompositeKey(incoming);
      incomingSlotKeys.add(key);
      const prev =
        (incoming.externalId ? existingByExt.get(incoming.externalId) : undefined) ??
        existingByKey.get(key);

      if (!prev) {
        addedLessons += 1;
        if (incoming.isCancelled) {
          cancelledLessons += 1;
          newlyCancelledLessons.push(incoming);
        }
        incomingMerged.push(incoming);
      } else {
        const changed =
          prev.room !== incoming.room ||
          prev.teacher !== incoming.teacher ||
          Boolean(prev.isCancelled) !== Boolean(incoming.isCancelled) ||
          Boolean(prev.isSubstitution) !== Boolean(incoming.isSubstitution) ||
          prev.endTime !== incoming.endTime ||
          prev.note !== incoming.note;

        if (changed) {
          updatedLessons += 1;
        }
        if (incoming.isCancelled && !prev.isCancelled) {
          cancelledLessons += 1;
          newlyCancelledLessons.push(incoming);
        }
        incomingMerged.push({
          ...prev,
          ...incoming,
          id: prev.id,
          externalId: incoming.externalId || prev.externalId,
        });
      }
    }

    // Preserve manual lessons (non-Librus) and lessons from days not present in this sync batch
    const preservedLessons = nextTimetable.filter((existing) => {
      if (!incomingDays.has(existing.dayOfWeek)) return true;
      if (isLibrusManagedId(existing.id, existing.externalId)) return false;
      return !incomingSlotKeys.has(lessonCompositeKey(existing));
    });

    nextTimetable = [...preservedLessons, ...incomingMerged].sort((a, b) => {
      if (a.dayOfWeek !== b.dayOfWeek) return a.dayOfWeek - b.dayOfWeek;
      return a.startTime.localeCompare(b.startTime);
    });

    // Upsert Librus cancellation exemptions while keeping 100% of manual exemptions
    const manualExemptions = nextExemptions.filter(
      (ex) => !isLibrusManagedId(ex.id, ex.externalId),
    );
    const existingLibrusExMap = new Map<string, ScheduleExemption>();
    for (const ex of nextExemptions) {
      if (isLibrusManagedId(ex.id, ex.externalId)) {
        existingLibrusExMap.set(ex.externalId || exemptionCompositeKey(ex), ex);
      }
    }

    const syncedExemptions: ScheduleExemption[] = [];
    for (const incomingEx of payload.exemptions ?? []) {
      const exKey = incomingEx.externalId || exemptionCompositeKey(incomingEx);
      const prevEx = existingLibrusExMap.get(exKey);
      syncedExemptions.push(prevEx ? { ...prevEx, ...incomingEx, id: prevEx.id } : incomingEx);
    }

    nextExemptions = [...manualExemptions, ...syncedExemptions];
  }

  // 2. Upcoming Tests & Quizzes (strictly preserves sharedNotes!)
  if (scope.tests && payload.tests.length > 0) {
    const byExt = new Map<string, number>();
    const byKey = new Map<string, number>();
    nextTests.forEach((t, idx) => {
      if (t.externalId) byExt.set(t.externalId, idx);
      byKey.set(testCompositeKey(t), idx);
    });

    for (const incoming of payload.tests) {
      const idx =
        (incoming.externalId !== undefined ? byExt.get(incoming.externalId) : undefined) ??
        byKey.get(testCompositeKey(incoming));

      if (idx === undefined) {
        addedTests += 1;
        nextTests.push(incoming);
        const newIdx = nextTests.length - 1;
        if (incoming.externalId) byExt.set(incoming.externalId, newIdx);
        byKey.set(testCompositeKey(incoming), newIdx);
      } else {
        const existing = nextTests[idx];
        const keepDecision =
          existing.optionalDecision !== undefined && existing.optionalDecision !== 'pending';
        nextTests[idx] = {
          ...existing,
          ...incoming,
          id: existing.id,
          externalId: incoming.externalId || existing.externalId,
          sharedNotes: existing.sharedNotes,
          isOptional: keepDecision ? existing.isOptional : (incoming.isOptional ?? existing.isOptional),
          optionalDecision: keepDecision
            ? existing.optionalDecision
            : (incoming.optionalDecision ?? existing.optionalDecision),
        };
      }
    }
    nextTests.sort((a, b) => a.date.localeCompare(b.date));
  }

  // 3. Homework (strictly preserves user `completed` checkmarks & custom neededSupplies!)
  if (scope.homework && payload.homework.length > 0) {
    const byExt = new Map<string, number>();
    const byKey = new Map<string, number>();
    nextHomework.forEach((h, idx) => {
      if (h.externalId) byExt.set(h.externalId, idx);
      byKey.set(hwCompositeKey(h), idx);
    });

    for (const incoming of payload.homework) {
      const idx =
        (incoming.externalId !== undefined ? byExt.get(incoming.externalId) : undefined) ??
        byKey.get(hwCompositeKey(incoming));

      if (idx === undefined) {
        addedHomework += 1;
        nextHomework.unshift(incoming);
        // Rebuild indices cleanly on unshift
        byExt.clear();
        byKey.clear();
        nextHomework.forEach((h, i) => {
          if (h.externalId) byExt.set(h.externalId, i);
          byKey.set(hwCompositeKey(h), i);
        });
      } else {
        const existing = nextHomework[idx];
        const mergedSupplies = Array.from(
          new Set([...(existing.neededSupplies ?? []), ...(incoming.neededSupplies ?? [])]),
        );
        const keepDecision =
          existing.optionalDecision !== undefined && existing.optionalDecision !== 'pending';
        nextHomework[idx] = {
          ...existing,
          ...incoming,
          id: existing.id,
          externalId: incoming.externalId || existing.externalId,
          completed: existing.completed,
          neededSupplies: mergedSupplies,
          isOptional: keepDecision ? existing.isOptional : (incoming.isOptional ?? existing.isOptional),
          optionalDecision: keepDecision
            ? existing.optionalDecision
            : (incoming.optionalDecision ?? existing.optionalDecision),
        };
      }
    }
  }

  // 3b. Actionable One-Off School Tasks (bring item, return form, etc.)
  if (scope.homework && (payload.oneOffTasks?.length ?? 0) > 0) {
    const byExt = new Map<string, number>();
    const byKey = new Map<string, number>();
    nextOneOffTasks.forEach((t, idx) => {
      if (t.externalId) byExt.set(t.externalId, idx);
      byKey.set(taskCompositeKey(t), idx);
    });

    for (const incoming of payload.oneOffTasks ?? []) {
      const idx =
        (incoming.externalId !== undefined ? byExt.get(incoming.externalId) : undefined) ??
        byKey.get(taskCompositeKey(incoming));

      if (idx === undefined) {
        addedTasks += 1;
        nextOneOffTasks.unshift(incoming);
        byExt.clear();
        byKey.clear();
        nextOneOffTasks.forEach((t, i) => {
          if (t.externalId) byExt.set(t.externalId, i);
          byKey.set(taskCompositeKey(t), i);
        });
      } else {
        const existing = nextOneOffTasks[idx];
        const keepDecision =
          existing.optionalDecision !== undefined && existing.optionalDecision !== 'pending';
        nextOneOffTasks[idx] = {
          ...existing,
          ...incoming,
          id: existing.id,
          externalId: incoming.externalId || existing.externalId,
          completed: existing.completed,
          isOptional: keepDecision ? existing.isOptional : (incoming.isOptional ?? existing.isOptional),
          optionalDecision: keepDecision
            ? existing.optionalDecision
            : (incoming.optionalDecision ?? existing.optionalDecision),
        };
      }
    }
  }

  // 4. Messages & School Announcements (preserves unread & dismissed states while upgrading bodies/endDates)
  if (scope.messages && payload.messages.length > 0) {
    const byExt = new Map<string, number>();
    const byKey = new Map<string, number>();
    nextMessages.forEach((m, idx) => {
      if (m.externalId) byExt.set(m.externalId, idx);
      byKey.set(msgCompositeKey(m), idx);
    });

    const freshMessages: SchoolMessage[] = [];
    for (const incoming of payload.messages) {
      const idx =
        (incoming.externalId !== undefined ? byExt.get(incoming.externalId) : undefined) ??
        byKey.get(msgCompositeKey(incoming));

      if (idx === undefined) {
        addedMessages += 1;
        freshMessages.push(incoming);
      } else {
        const existing = nextMessages[idx];
        const existingBody = (existing.body || '').trim();
        const incomingBody = (incoming.body || '').trim();
        const existingIsTitleOnly =
          !existingBody || norm(existingBody) === norm(existing.title);
        const incomingIsTitleOnly =
          !incomingBody || norm(incomingBody) === norm(incoming.title);
        const bestBody =
          !incomingIsTitleOnly && (existingIsTitleOnly || incomingBody.length >= existingBody.length)
            ? incoming.body
            : existing.body || incoming.body;

        nextMessages[idx] = {
          ...existing,
          ...incoming,
          id: existing.id,
          externalId: incoming.externalId || existing.externalId,
          body: bestBody,
          endDate: incoming.endDate || existing.endDate,
          unread: existing.unread,
          dismissed: existing.dismissed,
        };
      }
    }
    if (freshMessages.length > 0) {
      nextMessages = [...freshMessages, ...nextMessages].slice(0, 80);
    }
  }

  // 5. Grades (strictly preserves manually entered & pasted grades while syncing Librus gradebook)
  if (scope.grades !== false && (payload.grades?.length ?? 0) > 0) {
    const manualGrades = nextGrades.filter(
      (g) => g.source !== 'librus' && !isLibrusManagedId(g.id, g.externalId),
    );
    const existingLibrusByExt = new Map<string, GradeEntry>();
    const existingLibrusByKey = new Map<string, GradeEntry>();
    for (const g of nextGrades) {
      if (g.source === 'librus' || isLibrusManagedId(g.id, g.externalId)) {
        if (g.externalId) existingLibrusByExt.set(g.externalId, g);
        existingLibrusByKey.set(gradeCompositeKey(g), g);
      }
    }

    const mergedLibrusGrades: GradeEntry[] = [];
    for (const incoming of payload.grades ?? []) {
      const prev =
        (incoming.externalId ? existingLibrusByExt.get(incoming.externalId) : undefined) ??
        existingLibrusByKey.get(gradeCompositeKey(incoming));

      if (!prev) {
        addedGrades += 1;
        mergedLibrusGrades.push({ ...incoming, source: 'librus' });
      } else {
        const changed =
          prev.label !== incoming.label ||
          prev.numericValue !== incoming.numericValue ||
          prev.weight !== incoming.weight ||
          prev.category !== incoming.category ||
          prev.note !== incoming.note ||
          prev.countsToAverage !== incoming.countsToAverage ||
          prev.gradeKind !== incoming.gradeKind;
        if (changed) {
          updatedGrades += 1;
        }
        mergedLibrusGrades.push({
          ...prev,
          ...incoming,
          id: prev.id,
          externalId: incoming.externalId || prev.externalId,
          source: 'librus',
        });
      }
    }

    nextGrades = [...mergedLibrusGrades, ...manualGrades].sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      return a.subject.localeCompare(b.subject, 'pl');
    });
  }

  const totalChanges =
    addedLessons +
    updatedLessons +
    cancelledLessons +
    addedTests +
    addedHomework +
    addedTasks +
    addedMessages +
    addedGrades +
    updatedGrades;

  const updatedWorkspace: LibrusWorkspaceData = {
    ...base,
    accountMode: 'local',
    studentName: payload.studentName || base.studentName,
    schoolClass: payload.schoolClass || base.schoolClass,
    weekStart: payload.weekStart || base.weekStart,
    lastUpdatedAt: payload.syncedAt || new Date().toISOString(),
    timetable: nextTimetable,
    exemptions: nextExemptions,
    tests: nextTests,
    homework: nextHomework,
    oneOffTasks: nextOneOffTasks,
    messages: nextMessages,
    grades: nextGrades,
  };

  return {
    workspace: updatedWorkspace,
    diff: {
      syncedAt: payload.syncedAt,
      source: payload.source,
      addedLessons,
      updatedLessons,
      cancelledLessons,
      addedTests,
      addedHomework,
      addedMessages,
      addedGrades,
      updatedGrades,
      totalChanges,
    },
    newlyCancelledLessons,
    syncedLessonsForKits: scope.timetable ? payload.lessons : [],
  };
}

export function formatSyncDiffSummary(diff: LibrusSyncDiffSummary, lang: AppLanguage): string {
  const parts: string[] = [];
  if (diff.cancelledLessons > 0) {
    parts.push(
      tr(
        lang,
        `${diff.cancelledLessons} odwołan${diff.cancelledLessons === 1 ? 'a lekcja' : 'e lekcje'}`,
        `${diff.cancelledLessons} cancelled class${diff.cancelledLessons === 1 ? '' : 'es'}`,
      ),
    );
  }
  if (diff.addedTests > 0) {
    parts.push(
      tr(
        lang,
        `+${diff.addedTests} sprawdzian${diff.addedTests === 1 ? '' : 'y'}`,
        `+${diff.addedTests} exam${diff.addedTests === 1 ? '' : 's'}`,
      ),
    );
  }
  if (diff.addedHomework > 0) {
    parts.push(
      tr(
        lang,
        `+${diff.addedHomework} zadani${diff.addedHomework === 1 ? 'e' : 'a'}`,
        `+${diff.addedHomework} homework`,
      ),
    );
  }
  if (diff.addedLessons > 0 || diff.updatedLessons > 0) {
    const count = diff.addedLessons + diff.updatedLessons;
    parts.push(
      tr(
        lang,
        `${count} zmian${count === 1 ? 'a' : ''} w planie`,
        `${count} schedule update${count === 1 ? '' : 's'}`,
      ),
    );
  }
  if (diff.addedMessages > 0) {
    parts.push(
      tr(
        lang,
        `+${diff.addedMessages} ogłosze${diff.addedMessages === 1 ? 'nie' : 'nia'}`,
        `+${diff.addedMessages} notice${diff.addedMessages === 1 ? '' : 's'}`,
      ),
    );
  }
  const gradeDelta = (diff.addedGrades ?? 0) + (diff.updatedGrades ?? 0);
  if (gradeDelta > 0) {
    parts.push(
      tr(
        lang,
        `+${gradeDelta} ${gradeDelta === 1 ? 'ocena' : gradeDelta < 5 ? 'oceny' : 'ocen'}`,
        `+${gradeDelta} grade${gradeDelta === 1 ? '' : 's'}`,
      ),
    );
  }
  if (parts.length === 0) {
    return tr(lang, 'Plan jest w pełni aktualny', 'Everything is already up to date');
  }
  return parts.join(', ');
}
