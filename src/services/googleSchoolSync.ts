import type {
  GoogleSchoolSyncSettings,
  HomeworkItem,
  SchoolMessage,
  SchoolTest,
} from '../types';
import { classifyLibrusEntry } from '../utils/librusClassifier';

export interface GoogleClassroomCourse {
  id: string;
  name: string;
  section?: string;
  courseState?: string;
}

export interface GoogleSchoolSyncSummary {
  coursesFound: number;
  addedHomework: number;
  addedTests?: number;
  addedClassroomMessages: number;
  addedGmailMessages: number;
  syncedAt: string;
  warnings: string[];
}

export interface GoogleSchoolSyncPayload {
  courses: GoogleClassroomCourse[];
  homework: HomeworkItem[];
  tests: SchoolTest[];
  messages: SchoolMessage[];
  syncedAt: string;
  warnings: string[];
}

export const DEFAULT_GOOGLE_SCHOOL_SYNC_SETTINGS: GoogleSchoolSyncSettings = {
  syncClassroomAssignments: true,
  syncClassroomAnnouncements: true,
  syncGmail: true,
  gmailQuery:
    'newer_than:14d (sprawdzian OR kartkówka OR zadanie OR praca OR ogłoszenie OR classroom OR librus OR nauczyciel OR klasa OR homework OR exam OR quiz OR assignment)',
  selectedCourseIds: [],
  lastSyncedAt: null,
};

export class GoogleSchoolAuthError extends Error {
  constructor(message = 'Google session expired. Sign in again to sync Classroom and Gmail.') {
    super(message);
    this.name = 'GoogleSchoolAuthError';
  }
}

export class GoogleSchoolScopeError extends Error {
  constructor(
    message = 'Google Classroom or Gmail permission was not granted yet. Sign in again and approve read-only access.',
  ) {
    super(message);
    this.name = 'GoogleSchoolScopeError';
  }
}

interface GoogleApiErrorBody {
  error?: {
    code?: number;
    status?: string;
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

function isScopeInsufficientError(status: number, body: GoogleApiErrorBody | null): boolean {
  if (status !== 403) return false;
  const msg = (body?.error?.message || '').toLowerCase();
  const reasons = (body?.error?.errors || []).map((e) => (e.reason || '').toLowerCase());
  return (
    reasons.includes('insufficientpermissions') ||
    msg.includes('insufficient authentication scopes') ||
    msg.includes('insufficient permission') ||
    msg.includes('access_token_scope_insufficient')
  );
}

async function googleApiGet<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
  });

  if (res.status === 401) {
    throw new GoogleSchoolAuthError();
  }

  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as GoogleApiErrorBody | null;
    if (isScopeInsufficientError(res.status, body)) {
      throw new GoogleSchoolScopeError();
    }
    const detail = body?.error?.message || `HTTP ${res.status}`;
    throw new Error(detail);
  }

  return (await res.json()) as T;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseClassroomDueDate(dueDate?: {
  year?: number;
  month?: number;
  day?: number;
}): string | null {
  if (!dueDate || !dueDate.year || !dueDate.month || !dueDate.day) return null;
  if (dueDate.month < 1 || dueDate.month > 12 || dueDate.day < 1 || dueDate.day > 31) return null;
  return `${dueDate.year}-${pad2(dueDate.month)}-${pad2(dueDate.day)}`;
}

function addDaysYmd(baseYmd: string, deltaDays: number): string {
  const [y, m, d] = baseYmd.split('-').map(Number);
  if (!y || !m || !d) return baseYmd;
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function isoToYmd(iso: string | undefined, fallbackYmd: string): string {
  if (!iso) return fallbackYmd;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return fallbackYmd;
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function stripHtmlToPlainText(input: string): string {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function decodeBase64UrlUtf8(raw: string): string {
  try {
    const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
    const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
    const binary = window.atob(normalized + pad);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return '';
  }
}

interface GmailPartLike {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPartLike[];
}

function extractGmailPlainText(payload?: GmailPartLike): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64UrlUtf8(payload.body.data).trim();
  }
  if (Array.isArray(payload.parts) && payload.parts.length > 0) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        const text = decodeBase64UrlUtf8(part.body.data).trim();
        if (text) return text;
      }
    }
    for (const part of payload.parts) {
      const nested = extractGmailPlainText(part);
      if (nested) return nested;
    }
    for (const part of payload.parts) {
      if (part.mimeType === 'text/html' && part.body?.data) {
        const cleaned = stripHtmlToPlainText(decodeBase64UrlUtf8(part.body.data));
        if (cleaned) return cleaned;
      }
    }
  }
  if (payload.mimeType === 'text/html' && payload.body?.data) {
    return stripHtmlToPlainText(decodeBase64UrlUtf8(payload.body.data));
  }
  return '';
}

function formatSenderName(rawFrom: string): string {
  const cleaned = rawFrom.trim();
  if (!cleaned) return 'Gmail';
  const match = cleaned.match(/^"?([^"<]+?)"?\s*<([^>]+)>$/);
  if (match) {
    return match[1].trim() || match[2].trim();
  }
  return cleaned.replace(/[<>]/g, '').slice(0, 80);
}

function extractSenderDomain(rawFrom: string): string {
  const emailMatch = rawFrom.match(/([a-zA-Z0-9._%+-]+@([a-zA-Z0-9.-]+\.[a-zA-Z]{2,}))/);
  if (emailMatch?.[2]) return emailMatch[2].toLowerCase();
  return 'Gmail';
}

async function runInBatches<T, R>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize);
    const results = await Promise.all(slice.map((item) => worker(item)));
    out.push(...results);
  }
  return out;
}

interface ClassroomCoursesResponse {
  courses?: Array<{
    id?: string;
    name?: string;
    section?: string;
    courseState?: string;
  }>;
}

interface ClassroomCourseWorkResponse {
  courseWork?: Array<{
    id?: string;
    title?: string;
    description?: string;
    state?: string;
    creationTime?: string;
    updateTime?: string;
    dueDate?: { year?: number; month?: number; day?: number };
    dueTime?: { hours?: number; minutes?: number };
    alternateLink?: string;
  }>;
}

interface ClassroomAnnouncementsResponse {
  announcements?: Array<{
    id?: string;
    text?: string;
    state?: string;
    creationTime?: string;
    updateTime?: string;
    materials?: Array<{
      driveFile?: { driveFile?: { title?: string } };
      link?: { title?: string; url?: string };
      youtubeVideo?: { title?: string };
      form?: { title?: string };
    }>;
  }>;
}

interface GmailListResponse {
  messages?: Array<{ id?: string; threadId?: string }>;
}

interface GmailMessageResponse {
  id?: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailPartLike & {
    headers?: Array<{ name?: string; value?: string }>;
  };
}

export async function fetchClassroomCourses(
  accessToken: string,
): Promise<GoogleClassroomCourse[]> {
  const data = await googleApiGet<ClassroomCoursesResponse>(
    'https://classroom.googleapis.com/v1/courses?courseStates=ACTIVE&pageSize=30',
    accessToken,
  );
  return (data.courses ?? [])
    .filter((c): c is { id: string; name: string; section?: string; courseState?: string } =>
      Boolean(c.id && c.name),
    )
    .map((c) => ({
      id: c.id,
      name: c.name.trim(),
      section: c.section?.trim() || undefined,
      courseState: c.courseState,
    }));
}

export async function syncGoogleSchoolData(
  accessToken: string,
  settings: GoogleSchoolSyncSettings,
  todayYmd: string,
): Promise<GoogleSchoolSyncPayload> {
  const syncedAt = new Date().toISOString();
  const warnings: string[] = [];
  let courses: GoogleClassroomCourse[] = [];
  const homework: HomeworkItem[] = [];
  const tests: SchoolTest[] = [];
  const messages: SchoolMessage[] = [];
  const pastCutoffYmd = addDaysYmd(todayYmd, -14);

  const wantClassroom = settings.syncClassroomAssignments || settings.syncClassroomAnnouncements;

  if (wantClassroom) {
    try {
      courses = await fetchClassroomCourses(accessToken);
      const selectedSet =
        settings.selectedCourseIds.length > 0 ? new Set(settings.selectedCourseIds) : null;
      const targetCourses = (
        selectedSet ? courses.filter((c) => selectedSet.has(c.id)) : courses
      ).slice(0, 15);

      await runInBatches(targetCourses, 5, async (course) => {
        if (settings.syncClassroomAssignments) {
          try {
            const cwRes = await googleApiGet<ClassroomCourseWorkResponse>(
              `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(course.id)}/courseWork?courseWorkStates=PUBLISHED&orderBy=dueDate%20desc&pageSize=15`,
              accessToken,
            );
            for (const item of cwRes.courseWork ?? []) {
              if (!item.id || !item.title?.trim()) continue;
              const dueYmd = parseClassroomDueDate(item.dueDate);
              if (dueYmd && dueYmd < pastCutoffYmd) continue;

              const cleanDesc = (item.description || '').trim();
              if (dueYmd) {
                const dueClock =
                  typeof item.dueTime?.hours === 'number'
                    ? `${pad2(item.dueTime.hours)}:${pad2(item.dueTime.minutes ?? 0)}`
                    : '';
                const noteParts = [
                  dueClock ? `Due ${dueClock}` : '',
                  cleanDesc,
                ].filter(Boolean);
                const cleanTitle = item.title.trim().slice(0, 140);
                const cls = classifyLibrusEntry({
                  title: cleanTitle,
                  content: cleanDesc,
                });

                if (cls.kind === 'exam') {
                  tests.push({
                    id: `classroom-test-${course.id}-${item.id}`,
                    externalId: `classroom-cw-${course.id}-${item.id}`,
                    date: dueYmd,
                    subject: course.name,
                    category: cls.examCategory || 'Sprawdzian',
                    title: cleanTitle,
                    description: (noteParts.join(' · ') || cleanTitle).slice(0, 800),
                    teacher: '',
                    source: 'librus-import',
                    isOptional: cls.isOptional,
                    optionalDecision: cls.isOptional ? 'pending' : undefined,
                  });
                } else {
                  homework.push({
                    id: `classroom-hw-${course.id}-${item.id}`,
                    externalId: `classroom-cw-${course.id}-${item.id}`,
                    subject: course.name,
                    dueDate: dueYmd,
                    title: cleanTitle,
                    notes: noteParts.join(' · ').slice(0, 800) || undefined,
                    neededSupplies: cls.neededSupplies,
                    completed: false,
                    source: 'import',
                    isOptional: cls.isOptional,
                    optionalDecision: cls.isOptional ? 'pending' : undefined,
                  });
                }
              } else {
                const updatedYmd = isoToYmd(item.updateTime || item.creationTime, todayYmd);
                if (updatedYmd < pastCutoffYmd) continue;
                messages.push({
                  id: `classroom-cw-msg-${course.id}-${item.id}`,
                  externalId: `classroom-cw-msg-${course.id}-${item.id}`,
                  kind: 'announcement',
                  author: course.name,
                  title: item.title.trim().slice(0, 110),
                  date: updatedYmd,
                  body: (cleanDesc || item.title).trim().slice(0, 2000),
                  source: 'import',
                  unread: true,
                  channel: 'classroom',
                  channelDetail: course.name,
                });
              }
            }
          } catch (err) {
            if (err instanceof GoogleSchoolAuthError || err instanceof GoogleSchoolScopeError) {
              throw err;
            }
            warnings.push(
              `Classroom assignments (${course.name}): ${err instanceof Error ? err.message : 'sync error'}`,
            );
          }
        }

        if (settings.syncClassroomAnnouncements) {
          try {
            const annRes = await googleApiGet<ClassroomAnnouncementsResponse>(
              `https://classroom.googleapis.com/v1/courses/${encodeURIComponent(course.id)}/announcements?announcementStates=PUBLISHED&pageSize=10`,
              accessToken,
            );
            for (const ann of annRes.announcements ?? []) {
              const rawText = (ann.text || '').trim();
              if (!ann.id || !rawText) continue;
              const annYmd = isoToYmd(ann.updateTime || ann.creationTime, todayYmd);
              if (annYmd < pastCutoffYmd) continue;

              const materialTitles = (ann.materials ?? [])
                .map(
                  (m) =>
                    m.driveFile?.driveFile?.title ||
                    m.link?.title ||
                    m.youtubeVideo?.title ||
                    m.form?.title ||
                    '',
                )
                .filter(Boolean);
              const firstLine =
                rawText
                  .split(/\r?\n/)
                  .map((line) => line.trim())
                  .find(Boolean) || course.name;
              const bodyWithAttachments =
                materialTitles.length > 0
                  ? `${rawText}\n\n[Attachments: ${materialTitles.join(', ')}]`
                  : rawText;

              messages.push({
                id: `classroom-ann-${course.id}-${ann.id}`,
                externalId: `classroom-ann-${course.id}-${ann.id}`,
                kind: 'announcement',
                author: course.name,
                title: firstLine.slice(0, 100),
                date: annYmd,
                body: bodyWithAttachments.slice(0, 2400),
                source: 'import',
                unread: true,
                channel: 'classroom',
                channelDetail: course.name,
              });
            }
          } catch (err) {
            if (err instanceof GoogleSchoolAuthError || err instanceof GoogleSchoolScopeError) {
              throw err;
            }
            warnings.push(
              `Classroom announcements (${course.name}): ${err instanceof Error ? err.message : 'sync error'}`,
            );
          }
        }
      });
    } catch (err) {
      if (err instanceof GoogleSchoolAuthError || err instanceof GoogleSchoolScopeError) {
        throw err;
      }
      warnings.push(
        `Google Classroom: ${err instanceof Error ? err.message : 'Could not load courses.'}`,
      );
    }
  }

  if (settings.syncGmail) {
    try {
      const cleanQuery = (
        settings.gmailQuery.trim() || DEFAULT_GOOGLE_SCHOOL_SYNC_SETTINGS.gmailQuery
      ).slice(0, 400);
      const listRes = await googleApiGet<GmailListResponse>(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${encodeURIComponent(cleanQuery)}&maxResults=15`,
        accessToken,
      );
      const ids = (listRes.messages ?? [])
        .map((m) => m.id)
        .filter((id): id is string => Boolean(id))
        .slice(0, 15);

      const detailed = await runInBatches(ids, 5, async (msgId) => {
        try {
          return await googleApiGet<GmailMessageResponse>(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(msgId)}?format=full`,
            accessToken,
          );
        } catch (err) {
          if (err instanceof GoogleSchoolAuthError || err instanceof GoogleSchoolScopeError) {
            throw err;
          }
          return null;
        }
      });

      for (const msg of detailed) {
        if (!msg?.id) continue;
        const headers = msg.payload?.headers ?? [];
        const getHeader = (name: string) =>
          headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

        const rawFrom = getHeader('From');
        const rawSubject = getHeader('Subject').trim() || '(No subject)';
        const rawDate = getHeader('Date');
        const parsedDate = rawDate
          ? isoToYmd(rawDate, todayYmd)
          : msg.internalDate
            ? isoToYmd(new Date(Number(msg.internalDate)).toISOString(), todayYmd)
            : todayYmd;

        const plainBody =
          extractGmailPlainText(msg.payload) || stripHtmlToPlainText(msg.snippet || '');
        if (!plainBody && !rawSubject) continue;

        const isUnread = Array.isArray(msg.labelIds)
          ? msg.labelIds.includes('UNREAD')
          : true;

        messages.push({
          id: `gmail-${msg.id}`,
          externalId: `gmail-${msg.id}`,
          kind: 'message',
          author: formatSenderName(rawFrom),
          title: rawSubject.slice(0, 120),
          date: parsedDate,
          body: (plainBody || rawSubject).slice(0, 2600),
          source: 'import',
          unread: isUnread,
          channel: 'gmail',
          channelDetail: extractSenderDomain(rawFrom),
        });
      }
    } catch (err) {
      if (err instanceof GoogleSchoolAuthError || err instanceof GoogleSchoolScopeError) {
        throw err;
      }
      warnings.push(`Gmail: ${err instanceof Error ? err.message : 'Could not load emails.'}`);
    }
  }

  return {
    courses,
    homework,
    tests,
    messages,
    syncedAt,
    warnings,
  };
}

function normHwKey(item: HomeworkItem): string {
  return `${item.dueDate}|${item.subject.trim().toLowerCase()}|${item.title
    .trim()
    .toLowerCase()
    .slice(0, 60)}`;
}

function normTestKey(item: SchoolTest): string {
  return `${item.date}|${item.subject.trim().toLowerCase()}|${item.title
    .trim()
    .toLowerCase()
    .slice(0, 60)}`;
}

/**
 * Idempotently merges synced Classroom quizzes/tests into the existing Tests list,
 * preserving shared notes and user optional decisions.
 */
export function mergeExternalTests(
  existing: SchoolTest[],
  incoming: SchoolTest[],
): { tests: SchoolTest[]; addedCount: number } {
  const next = [...existing];
  const byExt = new Map<string, number>();
  const byKey = new Map<string, number>();

  next.forEach((t, idx) => {
    if (t.externalId) byExt.set(t.externalId, idx);
    byKey.set(normTestKey(t), idx);
  });

  let addedCount = 0;
  const fresh: SchoolTest[] = [];

  for (const item of incoming) {
    const idx =
      (item.externalId !== undefined ? byExt.get(item.externalId) : undefined) ??
      byKey.get(normTestKey(item));

    if (idx === undefined) {
      addedCount += 1;
      fresh.push(item);
      if (item.externalId) byExt.set(item.externalId, -1);
      byKey.set(normTestKey(item), -1);
    } else if (idx >= 0) {
      const prev = next[idx];
      const keepDecision =
        prev.optionalDecision !== undefined && prev.optionalDecision !== 'pending';
      next[idx] = {
        ...prev,
        ...item,
        id: prev.id,
        sharedNotes: prev.sharedNotes,
        isOptional: keepDecision ? prev.isOptional : (item.isOptional ?? prev.isOptional),
        optionalDecision: keepDecision
          ? prev.optionalDecision
          : (item.optionalDecision ?? prev.optionalDecision),
      };
    }
  }

  const combined = [...fresh, ...next].sort((a, b) => a.date.localeCompare(b.date));
  return { tests: combined, addedCount };
}

/**
 * Idempotently merges synced Classroom assignments into the existing Homework list,
 * preserving student completion flags (`completed`).
 */
export function mergeExternalHomework(
  existing: HomeworkItem[],
  incoming: HomeworkItem[],
): { homework: HomeworkItem[]; addedCount: number } {
  const next = [...existing];
  const byExt = new Map<string, number>();
  const byKey = new Map<string, number>();

  next.forEach((h, idx) => {
    if (h.externalId) byExt.set(h.externalId, idx);
    byKey.set(normHwKey(h), idx);
  });

  let addedCount = 0;
  const fresh: HomeworkItem[] = [];

  for (const item of incoming) {
    const idx =
      (item.externalId !== undefined ? byExt.get(item.externalId) : undefined) ??
      byKey.get(normHwKey(item));

    if (idx === undefined) {
      addedCount += 1;
      fresh.push(item);
      if (item.externalId) byExt.set(item.externalId, -1);
      byKey.set(normHwKey(item), -1);
    } else if (idx >= 0) {
      const prev = next[idx];
      next[idx] = {
        ...prev,
        ...item,
        id: prev.id,
        completed: prev.completed,
        neededSupplies:
          prev.neededSupplies.length > 0 ? prev.neededSupplies : item.neededSupplies,
      };
    }
  }

  const combined = [...fresh, ...next].sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return { homework: combined, addedCount };
}
