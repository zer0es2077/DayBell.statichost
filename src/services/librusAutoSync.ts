import type {
  EncryptedLibrusFeed,
  LibrusSyncPayload,
  LibrusSyncSettings,
} from '../types';

// Local-only device passphrase key — NEVER exported into PersonalSyncPayload or Google Drive backups
const PASSPHRASE_STORAGE_KEY = 'daybell_librus_passphrase_v1';

export const DEFAULT_LIBRUS_SYNC_SETTINGS: LibrusSyncSettings = {
  enabled: false,
  mode: 'github-feed',
  feedUrl: './librus-sync.enc.json',
  autoSyncOnOpen: true,
  lastSyncedAt: null,
  lastPayloadHash: null,
  lastSource: null,
  scope: {
    timetable: true,
    tests: true,
    homework: true,
    messages: true,
  },
};

export function getSavedSyncPassphrase(): string {
  try {
    return window.localStorage.getItem(PASSPHRASE_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveSyncPassphrase(passphrase: string): void {
  try {
    const trimmed = passphrase.trim();
    if (!trimmed) {
      window.localStorage.removeItem(PASSPHRASE_STORAGE_KEY);
    } else {
      window.localStorage.setItem(PASSPHRASE_STORAGE_KEY, trimmed);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearSyncPassphrase(): void {
  try {
    window.localStorage.removeItem(PASSPHRASE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Decrypts an AES-256-GCM encrypted Librus feed purely in-memory via browser Web Crypto API.
 */
export async function decryptLibrusFeed(
  feed: EncryptedLibrusFeed,
  passphrase: string,
): Promise<LibrusSyncPayload> {
  const cleanPass = passphrase.trim();
  if (!cleanPass) {
    throw new Error('Enter your sync passphrase first.');
  }
  if (!window.crypto?.subtle) {
    throw new Error('Web Crypto API requires HTTPS or localhost.');
  }
  if (
    !feed ||
    feed.kind !== 'daybell-librus-encrypted-feed' ||
    !feed.salt ||
    !feed.iv ||
    !feed.ciphertext
  ) {
    throw new Error('Invalid encrypted Librus feed format.');
  }

  const encoder = new TextEncoder();
  const saltBytes = base64ToUint8Array(feed.salt);
  const ivBytes = base64ToUint8Array(feed.iv);
  const cipherBytes = base64ToUint8Array(feed.ciphertext);

  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    encoder.encode(cleanPass),
    { name: 'PBKDF2' },
    false,
    ['deriveKey'],
  );

  const aesKey = await window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations:
        typeof feed.iterations === 'number' && feed.iterations >= 100_000
          ? feed.iterations
          : 250_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  );

  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes },
      aesKey,
      cipherBytes,
    );
  } catch {
    throw new Error('Wrong sync passphrase — could not decrypt the Librus feed.');
  }

  const jsonText = new TextDecoder().decode(plainBuffer);
  const parsed = JSON.parse(jsonText) as LibrusSyncPayload;
  return validateSyncPayload(parsed);
}

export function validateSyncPayload(candidate: unknown): LibrusSyncPayload {
  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Sync payload is not a valid JSON object.');
  }
  const obj = candidate as Partial<LibrusSyncPayload>;
  if (obj.kind !== 'daybell-librus-sync') {
    throw new Error('Unrecognized sync payload format.');
  }
  return {
    schemaVersion: 1,
    kind: 'daybell-librus-sync',
    syncedAt: typeof obj.syncedAt === 'string' ? obj.syncedAt : new Date().toISOString(),
    source:
      obj.source === 'github-actions' ||
      obj.source === 'server-live' ||
      obj.source === 'bookmarklet'
        ? obj.source
        : 'bookmarklet',
    weekStart: typeof obj.weekStart === 'string' ? obj.weekStart : '',
    studentName: typeof obj.studentName === 'string' ? obj.studentName : undefined,
    schoolClass: typeof obj.schoolClass === 'string' ? obj.schoolClass : undefined,
    lessons: Array.isArray(obj.lessons) ? obj.lessons : [],
    exemptions: Array.isArray(obj.exemptions) ? obj.exemptions : [],
    tests: Array.isArray(obj.tests) ? obj.tests : [],
    homework: Array.isArray(obj.homework) ? obj.homework : [],
    messages: Array.isArray(obj.messages) ? obj.messages : [],
  };
}

/**
 * Resolves and fetches the encrypted Librus feed JSON with cache-busting.
 * Strictly blocks unsafe protocols (only relative, http:, or https:).
 */
export async function fetchEncryptedLibrusFeed(feedUrl: string): Promise<EncryptedLibrusFeed> {
  const cleanUrl = (feedUrl || './librus-sync.enc.json').trim() || './librus-sync.enc.json';
  const resolved = new URL(cleanUrl, window.location.href);
  if (resolved.protocol !== 'https:' && resolved.protocol !== 'http:') {
    throw new Error('Feed URL must be relative or HTTPS.');
  }
  resolved.searchParams.set('_t', String(Date.now()));

  const res = await fetch(resolved.toString(), {
    method: 'GET',
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });

  if (res.status === 404 || !res.ok) {
    throw new Error('FEED_NOT_FOUND');
  }

  const rawText = (await res.text()).trim();
  if (!rawText.startsWith('{')) {
    throw new Error('FEED_NOT_FOUND');
  }

  let data: EncryptedLibrusFeed;
  try {
    data = JSON.parse(rawText) as EncryptedLibrusFeed;
  } catch {
    throw new Error('FEED_NOT_FOUND');
  }
  if (!data || data.kind !== 'daybell-librus-encrypted-feed') {
    throw new Error('FEED_NOT_FOUND');
  }
  return data;
}

export async function computePayloadHash(payload: LibrusSyncPayload): Promise<string> {
  const stable = JSON.stringify({
    weekStart: payload.weekStart,
    lessons: payload.lessons,
    exemptions: payload.exemptions,
    tests: payload.tests,
    homework: payload.homework,
    messages: payload.messages,
  });

  if (window.crypto?.subtle) {
    const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(stable));
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Lightweight deterministic fallback hash
  let hash = 2166136261;
  for (let i = 0; i < stable.length; i++) {
    hash ^= stable.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

export interface LibrusServerStatus {
  available: boolean;
  envConfigured: boolean;
  feedExists: boolean;
}

export async function fetchLibrusServerStatus(): Promise<LibrusServerStatus> {
  try {
    const res = await fetch('/api/librus/status', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return { available: false, envConfigured: false, feedExists: false };
    }
    const data = (await res.json()) as Partial<LibrusServerStatus>;
    return {
      available: Boolean(data.available),
      envConfigured: Boolean(data.envConfigured),
      feedExists: Boolean(data.feedExists),
    };
  } catch {
    return { available: false, envConfigured: false, feedExists: false };
  }
}

export async function triggerLiveServerLibrusSync(params: {
  useServerCredentials?: boolean;
  ownerToken?: string | null;
  login?: string;
  password?: string;
  todayYmd: string;
}): Promise<LibrusSyncPayload> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (params.ownerToken) {
    headers.Authorization = `Bearer ${params.ownerToken}`;
  }

  const res = await fetch('/api/librus/sync', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      useServerCredentials: Boolean(params.useServerCredentials),
      login: params.login,
      password: params.password,
      today: params.todayYmd,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    payload?: LibrusSyncPayload;
    error?: string;
  };
  if (!res.ok || !data.payload) {
    throw new Error(data.error || 'Could not sync with Librus Synergia.');
  }
  return validateSyncPayload(data.payload);
}

/**
 * Parses either raw JSON pasted from the bookmarklet or a base64url `#librus-sync=` fragment.
 */
export function parseBookmarkletInput(raw: string): LibrusSyncPayload {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Paste the data copied by the DayBell Bookmarklet.');
  }

  // Handle direct JSON
  if (trimmed.startsWith('{')) {
    return validateSyncPayload(JSON.parse(trimmed));
  }

  // Handle base64url token (either raw or prefixed with #librus-sync=)
  const token = trimmed.replace(/^.*#librus-sync=/i, '').trim();
  const padded = token.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (token.length % 4)) % 4);
  const bytes = base64ToUint8Array(padded);
  const decoded = new TextDecoder().decode(bytes);
  return validateSyncPayload(JSON.parse(decoded));
}

/**
 * Generates a compact, zero-password 1-tap bookmarklet that runs inside an already-signed-in
 * https://synergia.librus.pl browser tab, reads Gateway API 2.0 using the user's own session,
 * copies the clean DayBell JSON payload to clipboard, and optionally opens DayBell.
 */
export function buildLibrusBookmarkletCode(daybellUrl: string): string {
  const safeTargetUrl = daybellUrl.split('#')[0].split('?')[0];
  const script = `(async()=>{if(!location.hostname.endsWith('librus.pl')){alert('Open synergia.librus.pl and sign in first, then tap this bookmark.');return;}const g=async(p)=>{const r=await fetch('/gateway/api/2.0/'+p,{credentials:'include'});return r.ok?r.json():null;};const d=new Date(),dy=d.getDay(),m=new Date(d);m.setDate(d.getDate()+(dy===0?-6:1-dy));const fmt=(x)=>x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');const ws=fmt(m);const [me,su,us,cl,ca,tt,hw,no]=await Promise.all([g('Me'),g('Subjects'),g('Users'),g('Classrooms'),g('HomeWorks/Categories'),g('Timetables?weekStart='+ws),g('HomeWorks'),g('SchoolNotices')]);if(!me){alert('Please sign in to Librus Synergia first.');return;}const sm=new Map((su?.Subjects||[]).map(x=>[String(x.Id),x.Name]));const tm=new Map((us?.Users||[]).map(x=>[String(x.Id),[x.FirstName,x.LastName].filter(Boolean).join(' ')]));const cm=new Map((cl?.Classrooms||[]).map(x=>[String(x.Id),x.Symbol||x.Name||'']));const km=new Map((ca?.Categories||[]).map(x=>[String(x.Id),x.Name]));const sl=(s)=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').slice(0,36);const lessons=[],exemptions=[],tests=[],homework=[],messages=[];for(const[dt,slots]of Object.entries(tt?.Timetable||{})){const w=new Date(dt+'T12:00:00').getDay();if(w<1||w>5)continue;const arr=Array.isArray(slots)?slots.map((v,i)=>[i,v]):Object.entries(slots||{});for(const[noKey,list]of arr){if(!Array.isArray(list))continue;for(const e of list){const sub=e?.Subject?.Name||sm.get(String(e?.Subject?.Id))||'';if(!sub)continue;const ln=Number(e.LessonNo||noKey)||1;const eid='librus-lesson-'+dt+'-'+ln+'-'+sl(sub);lessons.push({id:eid,externalId:eid,date:dt,dayOfWeek:w,lessonNumber:ln,startTime:(e.HourFrom||'08:00').slice(0,5),endTime:(e.HourTo||'08:45').slice(0,5),subject:sub,teacher:tm.get(String(e?.Teacher?.Id))||'',room:cm.get(String(e?.Classroom?.Id))||'',isCancelled:!!e.IsCanceled,isSubstitution:!!e.IsSubstitutionClass,note:e.IsCanceled?'Lekcja odwołana (Librus)':e.IsSubstitutionClass?'Zastępstwo (Librus)':undefined});if(e.IsCanceled){const xid='librus-ex-'+dt+'-'+sl(sub);exemptions.push({id:xid,externalId:xid,date:dt,kind:'skip-subject',subject:sub,reason:'Odwołana lekcja: '+sub+' (Librus)'});}}}}const cut=fmt(new Date(Date.now()-3*864e5));for(const h of hw?.HomeWorks||[]){if(!h.Date||h.Date<cut)continue;const sub=sm.get(String(h?.Subject?.Id))||'Szkoła';const cat=km.get(String(h?.Category?.Id))||'Zadanie';const txt=String(h.Content||'').replace(/<[^>]+>/g,' ').replace(/\\s+/g,' ').trim();const title=txt.slice(0,120)||cat+' — '+sub;if(/sprawdzian|kartk|klasow|test|quiz|odpowied|egzamin/i.test(cat+' '+txt)){const eid='librus-test-'+(h.Id||h.Date+'-'+sl(sub));tests.push({id:eid,externalId:eid,date:h.Date,subject:sub,category:cat,title,description:txt||title,teacher:tm.get(String(h?.CreatedBy?.Id))||'',source:'librus-import'});}else{const eid='librus-hw-'+(h.Id||h.Date+'-'+sl(sub));homework.push({id:eid,externalId:eid,subject:sub,dueDate:h.Date,title,neededSupplies:[],completed:false,source:'import'});}}for(const n of(no?.SchoolNotices||[]).slice(0,25)){const eid='librus-notice-'+(n.Id||sl(n.Subject));const sd=String(n.StartDate||fmt(d)).slice(0,10);const ed=n.EndDate?String(n.EndDate).slice(0,10):undefined;messages.push({id:eid,externalId:eid,kind:'announcement',title:n.Subject||'Ogłoszenie',author:tm.get(String(n?.AddedBy?.Id))||'Szkoła',date:sd,endDate:ed&&ed>=sd?ed:undefined,body:String(n.Content||'').replace(/<br\\s*\\/?>/gi,'\\n').replace(/<[^>]+>/g,' ').trim(),unread:true,source:'import'});}const payload={schemaVersion:1,kind:'daybell-librus-sync',syncedAt:new Date().toISOString(),source:'bookmarklet',weekStart:ws,lessons,exemptions,tests,homework,messages};const json=JSON.stringify(payload);try{await navigator.clipboard.writeText(json);}catch{}const b64=btoa(unescape(encodeURIComponent(json))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');if(b64.length<12000){location.href=${JSON.stringify(safeTargetUrl)}+'#librus-sync='+b64;}else{prompt('Copied to clipboard! Paste this in DayBell -> Settings -> Librus Auto-Sync:',json);}})();`;
  return `javascript:${script}`;
}
