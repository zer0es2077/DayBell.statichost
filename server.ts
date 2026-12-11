import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeMessagesAndPacking,
  generateSpeedrunQuizPack,
  generateStudyPlan,
  importFromScreenshot,
  parseNaturalCommand,
  parsePastedLibrusContent,
} from './server/aiService.ts';
import { fetchLibrusSyncPayload } from './server/librusConnector.ts';
import type { CommutePlace, LessonSlot, SchoolMessage, SchoolTest } from './src/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

// Server-only HMAC signing secret for owner AI session tokens (in-memory fallback if env unset)
const TOKEN_SIGNING_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

// One-time first-run claimed PIN hash (used only when process.env.OWNER_AI_PIN is unset)
let claimedPinRecord: { saltHex: string; hashHex: string } | null = null;
const revokedTokenIds = new Set<string>();

// Simple per-IP brute-force rate limiter for PIN unlock attempts
const pinAttemptsByIp = new Map<string, { count: number; resetAt: number }>();
const MAX_PIN_ATTEMPTS = 8;
const PIN_WINDOW_MS = 15 * 60 * 1000;

// Per-IP rate limiter for live Librus Synergia sync requests (protects against abuse & Librus throttling)
const librusSyncByIp = new Map<string, { count: number; resetAt: number }>();
const MAX_LIBRUS_SYNCS_PER_WINDOW = 6;
const LIBRUS_SYNC_WINDOW_MS = 15 * 60 * 1000;

function checkLibrusRateLimit(ip: string): { allowed: boolean; retryMinutes?: number } {
  const now = Date.now();
  const entry = librusSyncByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    librusSyncByIp.set(ip, { count: 1, resetAt: now + LIBRUS_SYNC_WINDOW_MS });
    return { allowed: true };
  }
  if (entry.count >= MAX_LIBRUS_SYNCS_PER_WINDOW) {
    return { allowed: false, retryMinutes: Math.ceil((entry.resetAt - now) / 60000) };
  }
  entry.count += 1;
  return { allowed: true };
}

function getEnvOwnerPin(): string | null {
  const raw = process.env.OWNER_AI_PIN;
  if (typeof raw === 'string' && raw.trim().length > 0) {
    return raw.trim();
  }
  return null;
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function hashPin(pin: string): { saltHex: string; hashHex: string } {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(pin, salt, 64);
  return { saltHex: salt.toString('hex'), hashHex: derived.toString('hex') };
}

function verifyClaimedPin(pin: string, record: { saltHex: string; hashHex: string }): boolean {
  const salt = Buffer.from(record.saltHex, 'hex');
  const expected = Buffer.from(record.hashHex, 'hex');
  const actual = crypto.scryptSync(pin, salt, 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function signOwnerToken(): string {
  const payload = {
    jti: crypto.randomBytes(12).toString('hex'),
    role: 'owner-ai',
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyOwnerToken(token: string | undefined): { valid: boolean; jti?: string } {
  if (!token || typeof token !== 'string') return { valid: false };
  const parts = token.split('.');
  if (parts.length !== 2) return { valid: false };
  const [encoded, sig] = parts;
  if (!encoded || !sig) return { valid: false };

  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return { valid: false };
  }

  try {
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as {
      jti?: string;
      role?: string;
      exp?: number;
    };
    if (
      decoded.role !== 'owner-ai' ||
      typeof decoded.exp !== 'number' ||
      decoded.exp < Date.now() ||
      typeof decoded.jti !== 'string' ||
      revokedTokenIds.has(decoded.jti)
    ) {
      return { valid: false };
    }
    return { valid: true, jti: decoded.jti };
  } catch {
    return { valid: false };
  }
}

function extractBearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return undefined;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match?.[1]?.trim();
}

function requireOwnerAiAuth(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  const verified = verifyOwnerToken(token);
  if (!verified.valid) {
    res.status(403).json({
      error:
        'Built-in AI is locked with the Owner PIN. Use Step-by-Step Add, Local Paste, or Your Own AI import instead (0 quota used).',
      code: 'OWNER_PIN_REQUIRED',
    });
    return;
  }
  next();
}

function checkPinRateLimit(ip: string): { allowed: boolean; retryMinutes?: number } {
  const now = Date.now();
  const entry = pinAttemptsByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true };
  }
  if (entry.count >= MAX_PIN_ATTEMPTS) {
    return { allowed: false, retryMinutes: Math.ceil((entry.resetAt - now) / 60000) };
  }
  return { allowed: true };
}

function recordPinFailure(ip: string): void {
  const now = Date.now();
  const entry = pinAttemptsByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    pinAttemptsByIp.set(ip, { count: 1, resetAt: now + PIN_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearPinFailures(ip: string): void {
  pinAttemptsByIp.delete(ip);
}

function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : 'Unexpected server error.';
  if (
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('GEMINI_API_KEY')
  ) {
    return {
      status: 503,
      message:
        'AI service key is missing or invalid. Please verify your API key in Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message: 'AI quota reached temporarily. Please retry in a moment.',
    };
  }
  return { status: 500, message: raw };
}

function sanitizeDate(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });
  app.use(express.json({ limit: '8mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Owner AI PIN status (never leaks PIN or secret)
  app.get('/api/owner/status', (req, res) => {
    const envPin = getEnvOwnerPin();
    const source: 'env' | 'claimed' | 'unclaimed' = envPin
      ? 'env'
      : claimedPinRecord
        ? 'claimed'
        : 'unclaimed';
    const token = extractBearerToken(req);
    const unlocked = verifyOwnerToken(token).valid;
    res.json({
      configured: source !== 'unclaimed',
      source,
      unlocked,
    });
  });

  // One-time bootstrap route when OWNER_AI_PIN env var is not configured yet
  app.post('/api/owner/setup', (req, res) => {
    if (getEnvOwnerPin() || claimedPinRecord) {
      res.status(409).json({ error: 'Owner PIN is already configured. Please unlock instead.' });
      return;
    }
    const body = req.body as { pin?: unknown };
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
    if (pin.length < 4 || pin.length > 32) {
      res.status(400).json({ error: 'Choose an Owner PIN between 4 and 32 characters.' });
      return;
    }
    claimedPinRecord = hashPin(pin);
    const token = signOwnerToken();
    res.json({ unlocked: true, token, source: 'claimed' });
  });

  // Verify Owner PIN and return an in-memory Bearer token
  app.post('/api/owner/unlock', (req, res) => {
    const ip = req.ip || 'unknown';
    const rateCheck = checkPinRateLimit(ip);
    if (!rateCheck.allowed) {
      res.status(429).json({
        error: `Too many wrong PIN attempts. Try again in ${rateCheck.retryMinutes ?? 15} minutes.`,
      });
      return;
    }

    const envPin = getEnvOwnerPin();
    if (!envPin && !claimedPinRecord) {
      res.status(409).json({
        error: 'No Owner PIN set yet. Claim your Owner PIN first.',
        code: 'PIN_NOT_CONFIGURED',
      });
      return;
    }

    const body = req.body as { pin?: unknown };
    const pin = typeof body?.pin === 'string' ? body.pin.trim() : '';
    if (!pin || pin.length > 64) {
      res.status(400).json({ error: 'Enter your Owner PIN.' });
      return;
    }

    const valid = envPin
      ? constantTimeStringMatch(pin, envPin)
      : claimedPinRecord
        ? verifyClaimedPin(pin, claimedPinRecord)
        : false;

    if (!valid) {
      recordPinFailure(ip);
      res.status(401).json({ error: 'Incorrect Owner PIN.' });
      return;
    }

    clearPinFailures(ip);
    const token = signOwnerToken();
    res.json({ unlocked: true, token, source: envPin ? 'env' : 'claimed' });
  });

  // Revoke current Bearer token immediately
  app.post('/api/owner/lock', (req, res) => {
    const token = extractBearerToken(req);
    const verified = verifyOwnerToken(token);
    if (verified.valid && verified.jti) {
      revokedTokenIds.add(verified.jti);
    }
    res.json({ unlocked: false });
  });

  // Librus live sync capability status (never exposes credentials or secrets)
  app.get('/api/librus/status', (_req, res) => {
    const envConfigured = Boolean(
      process.env.LIBRUS_LOGIN?.trim() && process.env.LIBRUS_PASSWORD?.trim(),
    );
    const feedPath = path.resolve(__dirname, 'public', 'librus-sync.enc.json');
    const distFeedPath = path.resolve(__dirname, 'dist', 'librus-sync.enc.json');
    const feedExists = fs.existsSync(feedPath) || fs.existsSync(distFeedPath);
    res.json({ available: true, envConfigured, feedExists });
  });

  // On-demand live Librus Synergia sync (uses Owner PIN + env creds, OR one-time per-request creds)
  app.post('/api/librus/sync', async (req, res) => {
    const ip = req.ip || 'unknown';
    const rate = checkLibrusRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many Librus sync requests. Try again in ${rate.retryMinutes ?? 15} minutes.`,
      });
      return;
    }

    const body = req.body as {
      useServerCredentials?: unknown;
      login?: unknown;
      password?: unknown;
      today?: unknown;
    };

    const wantsServerCreds = body?.useServerCredentials === true;
    const today = sanitizeDate(body?.today, new Date().toISOString().slice(0, 10));

    let login = '';
    let password = '';

    if (wantsServerCreds) {
      const token = extractBearerToken(req);
      if (!verifyOwnerToken(token).valid) {
        res.status(403).json({
          error: 'Unlock Owner PIN to sync with server-stored Librus credentials.',
          code: 'OWNER_PIN_REQUIRED',
        });
        return;
      }
      login = process.env.LIBRUS_LOGIN?.trim() ?? '';
      password = process.env.LIBRUS_PASSWORD ?? '';
      if (!login || !password) {
        res.status(400).json({
          error: 'LIBRUS_LOGIN and LIBRUS_PASSWORD are not set in server environment secrets.',
        });
        return;
      }
    } else {
      login = typeof body?.login === 'string' ? body.login.trim() : '';
      password = typeof body?.password === 'string' ? body.password : '';
      if (!login || !password || login.length > 120 || password.length > 200) {
        res.status(400).json({ error: 'Enter your Librus Synergia login and password.' });
        return;
      }
    }

    try {
      const payload = await fetchLibrusSyncPayload({
        login,
        password,
        source: 'server-live',
        referenceDateYmd: today,
      });
      res.json({ payload });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to sync with Librus Synergia.';
      const status = /rejected|session|CAPTCHA|login/i.test(message) ? 401 : 502;
      res.status(status).json({ error: message });
    }
  });

  // Per-IP rate limiter for read-only Discord channel sync requests
  const discordSyncByIp = new Map<string, { count: number; resetAt: number }>();
  const MAX_DISCORD_SYNCS_PER_WINDOW = 15;
  const DISCORD_SYNC_WINDOW_MS = 15 * 60 * 1000;
  const DISCORD_SNOWFLAKE_RE = /^\d{17,21}$/;

  function checkDiscordRateLimit(ip: string): { allowed: boolean; retryMinutes?: number } {
    const now = Date.now();
    const entry = discordSyncByIp.get(ip);
    if (!entry || entry.resetAt <= now) {
      discordSyncByIp.set(ip, { count: 1, resetAt: now + DISCORD_SYNC_WINDOW_MS });
      return { allowed: true };
    }
    if (entry.count >= MAX_DISCORD_SYNCS_PER_WINDOW) {
      return { allowed: false, retryMinutes: Math.ceil((entry.resetAt - now) / 60000) };
    }
    entry.count += 1;
    return { allowed: true };
  }

  function getAllowedDiscordChannels(): Set<string> | null {
    const raw = process.env.DISCORD_ALLOWED_CHANNELS?.trim();
    if (!raw) return null;
    const ids = raw
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter((s) => DISCORD_SNOWFLAKE_RE.test(s));
    return ids.length > 0 ? new Set(ids) : null;
  }

  function sanitizeDiscordText(input: string): string {
    return input
      .replace(/\r\n?/g, '\n')
      .replace(/<@!?\d+>/g, '@user')
      .replace(/<@&\d+>/g, '@role')
      .replace(/<#\d+>/g, '#channel')
      .replace(/<a?:([a-zA-Z0-9_]{1,32}):\d+>/g, ':$1:')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim();
  }

  function formatDiscordTimestamp(iso: string | undefined): string {
    if (!iso) return new Date().toISOString().slice(0, 10);
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return new Date().toISOString().slice(0, 10);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    const hh = String(dt.getHours()).padStart(2, '0');
    const mm = String(dt.getMinutes()).padStart(2, '0');
    return `${y}-${m}-${d} ${hh}:${mm}`;
  }

  // Discord read-only bot sync capability status (never leaks token)
  app.get('/api/discord/status', (_req, res) => {
    const configured = Boolean(process.env.DISCORD_BOT_TOKEN?.trim());
    const allowlist = getAllowedDiscordChannels();
    res.json({
      available: true,
      configured,
      hasAllowlist: Boolean(allowlist),
      allowedChannelCount: allowlist ? allowlist.size : 0,
    });
  });

  // Read-only Discord class channel sync proxy
  app.post('/api/discord/sync', async (req, res) => {
    const ip = req.ip || 'unknown';
    const rate = checkDiscordRateLimit(ip);
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many Discord sync requests. Try again in ${rate.retryMinutes ?? 15} minutes.`,
      });
      return;
    }

    const botToken = process.env.DISCORD_BOT_TOKEN?.trim();
    if (!botToken) {
      res.status(503).json({
        error:
          'DISCORD_BOT_TOKEN is not configured in server Secrets yet. Add your read-only Discord bot token or use Universal Chat Drop.',
        code: 'DISCORD_TOKEN_MISSING',
      });
      return;
    }

    const body = req.body as {
      channels?: unknown;
      limit?: unknown;
    };

    if (!Array.isArray(body?.channels) || body.channels.length === 0) {
      res.status(400).json({ error: 'Provide at least one Discord channel ID to sync.' });
      return;
    }

    const cleanChannels: Array<{ id: string; label: string }> = [];
    const seenIds = new Set<string>();
    for (const rawCh of body.channels.slice(0, 8)) {
      if (!rawCh || typeof rawCh !== 'object') continue;
      const obj = rawCh as { id?: unknown; label?: unknown };
      const id = typeof obj.id === 'string' ? obj.id.trim() : '';
      if (!DISCORD_SNOWFLAKE_RE.test(id) || seenIds.has(id)) continue;
      seenIds.add(id);
      const label =
        typeof obj.label === 'string' && obj.label.trim()
          ? obj.label.trim().slice(0, 48)
          : `#${id.slice(-6)}`;
      cleanChannels.push({ id, label });
    }

    if (cleanChannels.length === 0) {
      res.status(400).json({
        error: 'Enter valid numeric Discord Channel IDs (17–21 digits, copy via Developer Mode).',
      });
      return;
    }

    const allowlist = getAllowedDiscordChannels();
    if (allowlist) {
      const forbidden = cleanChannels.find((ch) => !allowlist.has(ch.id));
      if (forbidden) {
        res.status(403).json({
          error: `Channel ${forbidden.label} (${forbidden.id}) is not in the server DISCORD_ALLOWED_CHANNELS allowlist.`,
        });
        return;
      }
    }

    const rawLimit = typeof body.limit === 'number' ? Math.round(body.limit) : 20;
    const limit = Math.max(5, Math.min(50, Number.isFinite(rawLimit) ? rawLimit : 20));

    interface RawDiscordMessage {
      id?: string;
      content?: string;
      timestamp?: string;
      author?: { username?: string; global_name?: string; bot?: boolean };
      embeds?: Array<{ title?: string; description?: string }>;
      attachments?: Array<{ filename?: string; content_type?: string }>;
    }

    const syncedMessages: SchoolMessage[] = [];
    const channelResults: Array<{ id: string; label: string; count: number; error?: string }> = [];

    for (const ch of cleanChannels) {
      try {
        const discordUrl = `https://discord.com/api/v10/channels/${ch.id}/messages?limit=${limit}`;
        const response = await fetch(discordUrl, {
          method: 'GET',
          headers: {
            Authorization: `Bot ${botToken}`,
            'User-Agent': 'DayBellStudentPlanner/1.0',
          },
          signal: AbortSignal.timeout(10000),
        });

        if (!response.ok) {
          const hint =
            response.status === 401
              ? 'Invalid DISCORD_BOT_TOKEN.'
              : response.status === 403
                ? 'Bot lacks Read Messages / View Channel permission on this channel.'
                : response.status === 404
                  ? 'Channel not found or bot is not in that server.'
                  : `Discord API returned HTTP ${response.status}.`;
          channelResults.push({ id: ch.id, label: ch.label, count: 0, error: hint });
          continue;
        }

        const rawList = (await response.json()) as unknown;
        if (!Array.isArray(rawList)) {
          channelResults.push({ id: ch.id, label: ch.label, count: 0, error: 'Unexpected Discord response.' });
          continue;
        }

        const isNoticeChannel = /ogłosz|oglosz|announc|ważn|wazn|info|sprawdzian|news|pin/i.test(
          ch.label,
        );
        let addedForChannel = 0;

        for (const item of rawList as RawDiscordMessage[]) {
          if (!item || typeof item.id !== 'string' || !DISCORD_SNOWFLAKE_RE.test(item.id)) continue;

          const parts: string[] = [];
          const cleanContent = typeof item.content === 'string' ? sanitizeDiscordText(item.content) : '';
          if (cleanContent) parts.push(cleanContent);

          if (Array.isArray(item.embeds)) {
            for (const emb of item.embeds.slice(0, 3)) {
              const embTitle = typeof emb?.title === 'string' ? sanitizeDiscordText(emb.title) : '';
              const embDesc =
                typeof emb?.description === 'string' ? sanitizeDiscordText(emb.description) : '';
              if (embTitle || embDesc) {
                parts.push([embTitle, embDesc].filter(Boolean).join('\n'));
              }
            }
          }

          if (Array.isArray(item.attachments) && item.attachments.length > 0) {
            const fileNames = item.attachments
              .map((a) => (typeof a?.filename === 'string' ? a.filename.slice(0, 80) : ''))
              .filter(Boolean)
              .slice(0, 4);
            if (fileNames.length > 0) {
              parts.push(`[Attachments: ${fileNames.join(', ')}]`);
            }
          }

          const fullBody = parts.join('\n\n').trim().slice(0, 3500);
          if (!fullBody) continue;

          const firstLine = fullBody.split('\n').find((l) => l.trim().length > 0) || fullBody;
          const title = firstLine.trim().slice(0, 110);
          const author =
            (typeof item.author?.global_name === 'string' && item.author.global_name.trim()) ||
            (typeof item.author?.username === 'string' && item.author.username.trim()) ||
            'Discord';

          syncedMessages.push({
            id: `discord-${item.id}`,
            externalId: `discord:${ch.id}:${item.id}`,
            kind: isNoticeChannel ? 'announcement' : 'message',
            title,
            author: author.slice(0, 80),
            date: formatDiscordTimestamp(item.timestamp),
            body: fullBody,
            unread: true,
            source: 'import',
            channel: 'discord',
            channelDetail: ch.label,
          });
          addedForChannel += 1;
        }

        channelResults.push({ id: ch.id, label: ch.label, count: addedForChannel });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error contacting Discord.';
        channelResults.push({ id: ch.id, label: ch.label, count: 0, error: msg });
      }
    }

    const allFailed =
      channelResults.length > 0 && channelResults.every((r) => Boolean(r.error));
    if (allFailed) {
      res.status(502).json({
        error: channelResults[0]?.error || 'Could not read messages from Discord.',
        channelResults,
      });
      return;
    }

    res.json({
      messages: syncedMessages,
      syncedAt: new Date().toISOString(),
      channelResults,
    });
  });

  // Protect ALL built-in AI endpoints behind Owner PIN auth
  app.use('/api/ai', requireOwnerAiAuth);

  // Natural-language parser for smart rules, urgent one-off tasks, homework, exemptions, commute places
  app.post('/api/ai/parse-command', async (req, res) => {
    const body = req.body as {
      text?: unknown;
      today?: unknown;
      timetable?: unknown;
      commutePlaces?: unknown;
    };

    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    if (text.length < 4 || text.length > 2000) {
      res.status(400).json({ error: 'Enter a sentence between 4 and 2,000 characters.' });
      return;
    }

    const today = sanitizeDate(body.today, new Date().toISOString().slice(0, 10));

    try {
      const result = await parseNaturalCommand({
        text,
        today,
        timetable: Array.isArray(body.timetable)
          ? (body.timetable as LessonSlot[]).slice(0, 120)
          : [],
        commutePlaces: Array.isArray(body.commutePlaces)
          ? (body.commutePlaces as CommutePlace[]).slice(0, 30)
          : [],
      });
      res.json({ result });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Multimodal Librus screenshot importer (PNG / JPEG / WebP up to 5MB)
  app.post('/api/ai/import-screenshot', async (req, res) => {
    const body = req.body as {
      imageBase64?: unknown;
      mimeType?: unknown;
      hint?: unknown;
      today?: unknown;
      weekStart?: unknown;
    };

    const mimeType = typeof body?.mimeType === 'string' ? body.mimeType.toLowerCase().trim() : '';
    if (!ALLOWED_IMAGE_MIMES.has(mimeType)) {
      res.status(400).json({ error: 'Only PNG, JPEG, or WebP screenshots are supported.' });
      return;
    }

    const rawBase64 = typeof body?.imageBase64 === 'string' ? body.imageBase64.trim() : '';
    const cleanedBase64 = rawBase64.replace(/^data:image\/[a-z+]+;base64,/i, '');
    if (!cleanedBase64 || !/^[A-Za-z0-9+/=]+$/.test(cleanedBase64)) {
      res.status(400).json({ error: 'Invalid screenshot image data.' });
      return;
    }

    const estimatedBytes = Math.floor((cleanedBase64.length * 3) / 4);
    if (estimatedBytes > MAX_IMAGE_BYTES) {
      res.status(413).json({ error: 'Screenshot exceeds the 5 MB upload limit.' });
      return;
    }

    const today = sanitizeDate(body.today, new Date().toISOString().slice(0, 10));
    const weekStart = sanitizeDate(body.weekStart, today);
    const hint = typeof body.hint === 'string' ? body.hint.trim().slice(0, 300) : undefined;

    try {
      const imported = await importFromScreenshot({
        imageBase64: cleanedBase64,
        mimeType: mimeType as 'image/png' | 'image/jpeg' | 'image/webp',
        hint,
        today,
        weekStart,
      });
      res.json({ imported });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Paste text importer (Owner AI deep parse)
  app.post('/api/ai/parse-paste', async (req, res) => {
    const body = req.body as { rawText?: unknown; today?: unknown; weekStart?: unknown };
    const rawText = typeof body?.rawText === 'string' ? body.rawText.trim() : '';

    if (rawText.length < 10 || rawText.length > 20000) {
      res.status(400).json({ error: 'Paste between 10 and 20,000 characters of Librus content.' });
      return;
    }

    const today = sanitizeDate(body.today, new Date().toISOString().slice(0, 10));
    const weekStart = sanitizeDate(body.weekStart, today);

    try {
      const imported = await parsePastedLibrusContent({ rawText, today, weekStart });
      res.json({ imported });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // AI summarization + packing item & hidden test extraction
  app.post('/api/ai/analyze', async (req, res) => {
    const body = req.body as {
      messages?: unknown;
      timetable?: unknown;
      existingTests?: unknown;
      today?: unknown;
    };

    if (!Array.isArray(body?.messages) || body.messages.length === 0) {
      res.status(400).json({ error: 'Provide at least one message or announcement to summarize.' });
      return;
    }
    if (body.messages.length > 40) {
      res.status(400).json({ error: 'Too many messages in a single analysis batch (max 40).' });
      return;
    }

    const today = sanitizeDate(body.today, new Date().toISOString().slice(0, 10));

    try {
      const analysis = await analyzeMessagesAndPacking({
        messages: (body.messages as SchoolMessage[]).slice(0, 40),
        timetable: Array.isArray(body.timetable)
          ? (body.timetable as LessonSlot[]).slice(0, 120)
          : [],
        existingTests: Array.isArray(body.existingTests)
          ? (body.existingTests as SchoolTest[]).slice(0, 80)
          : [],
        today,
      });
      res.json({ analysis });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // AI advance study plan generator
  app.post('/api/ai/study-plan', async (req, res) => {
    const body = req.body as {
      test?: unknown;
      today?: unknown;
      leadDays?: unknown;
      dailyStudyMinutes?: unknown;
    };
    const test = body?.test as SchoolTest | undefined;

    if (
      !test ||
      typeof test.id !== 'string' ||
      typeof test.subject !== 'string' ||
      typeof test.date !== 'string'
    ) {
      res.status(400).json({ error: 'Valid test details are required to create a study plan.' });
      return;
    }

    const today = sanitizeDate(body.today, new Date().toISOString().slice(0, 10));
    const leadDays = typeof body.leadDays === 'number' ? body.leadDays : undefined;
    const dailyStudyMinutes =
      typeof body.dailyStudyMinutes === 'number' ? body.dailyStudyMinutes : undefined;

    try {
      const studyPlan = await generateStudyPlan({ test, today, leadDays, dailyStudyMinutes });
      res.json({ studyPlan });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // AI speedrun quiz pack generator (notes, syllabus, or worksheet photo -> rich deck)
  app.post('/api/ai/generate-quiz-pack', async (req, res) => {
    const body = req.body as {
      subject?: unknown;
      topic?: unknown;
      notesText?: unknown;
      count?: unknown;
      difficulty?: unknown;
      lang?: unknown;
      today?: unknown;
      existingFronts?: unknown;
      imageBase64?: unknown;
      imageMimeType?: unknown;
      grounding?: unknown;
      focus?: unknown;
      answerLength?: unknown;
      languageMode?: unknown;
      appendStrategy?: unknown;
      enrichCards?: unknown;
      customRule?: unknown;
    };

    const subject = typeof body?.subject === 'string' ? body.subject.trim().slice(0, 120) : '';
    const topic = typeof body?.topic === 'string' ? body.topic.trim().slice(0, 180) : '';
    const notesText = typeof body?.notesText === 'string' ? body.notesText.trim().slice(0, 14000) : '';
    const count =
      typeof body?.count === 'number' && Number.isFinite(body.count)
        ? Math.max(10, Math.min(40, Math.round(body.count)))
        : 20;
    const difficulty =
      body?.difficulty === 'basics' || body?.difficulty === 'boss' ? body.difficulty : 'standard';
    const lang = body?.lang === 'en' ? 'en' : 'pl';
    const today = sanitizeDate(body?.today, new Date().toISOString().slice(0, 10));
    const existingFronts = Array.isArray(body?.existingFronts)
      ? body.existingFronts.filter((x): x is string => typeof x === 'string').slice(0, 45)
      : [];
    const grounding =
      body?.grounding === 'strict-notes' || body?.grounding === 'curriculum'
        ? body.grounding
        : 'hybrid';
    const allowedFocus = new Set([
      'balanced',
      'definitions',
      'dates-formulas',
      'traps',
      'cause-effect',
      'vocab',
    ]);
    const focus =
      typeof body?.focus === 'string' && allowedFocus.has(body.focus)
        ? (body.focus as 'balanced' | 'definitions' | 'dates-formulas' | 'traps' | 'cause-effect' | 'vocab')
        : 'balanced';
    const answerLength =
      body?.answerLength === 'concise' || body?.answerLength === 'detailed'
        ? body.answerLength
        : 'ultra-short';
    const allowedLangModes = new Set(['pl', 'en', 'pl-en', 'en-pl', 'pl-de', 'de-pl', 'pl-es', 'pl-fr']);
    const languageMode =
      typeof body?.languageMode === 'string' && allowedLangModes.has(body.languageMode)
        ? (body.languageMode as 'pl' | 'en' | 'pl-en' | 'en-pl' | 'pl-de' | 'de-pl' | 'pl-es' | 'pl-fr')
        : lang;
    const appendStrategy = body?.appendStrategy === 'enrich-existing' ? 'enrich-existing' : 'add-new';
    const enrichCards = Array.isArray(body?.enrichCards)
      ? body.enrichCards
          .filter(
            (x): x is { front: string; back: string } =>
              Boolean(x) &&
              typeof (x as { front?: unknown }).front === 'string' &&
              typeof (x as { back?: unknown }).back === 'string',
          )
          .slice(0, 35)
      : [];
    const customRule =
      typeof body?.customRule === 'string' ? body.customRule.trim().slice(0, 240) : '';

    let imageBase64: string | undefined;
    let imageMimeType: string | undefined;
    if (typeof body?.imageBase64 === 'string' && body.imageBase64.trim()) {
      const mime = typeof body?.imageMimeType === 'string' ? body.imageMimeType.trim() : '';
      if (!ALLOWED_IMAGE_MIMES.has(mime)) {
        res.status(400).json({ error: 'Only PNG, JPEG, or WebP images are supported.' });
        return;
      }
      const cleanB64 = body.imageBase64.replace(/^data:[^;]+;base64,/, '').trim();
      const approxBytes = Math.ceil((cleanB64.length * 3) / 4);
      if (approxBytes > MAX_IMAGE_BYTES) {
        res.status(400).json({ error: 'Image is too large (max 5 MB).' });
        return;
      }
      imageBase64 = cleanB64;
      imageMimeType = mime;
    }

    if (!topic && !notesText && !imageBase64 && enrichCards.length === 0) {
      res
        .status(400)
        .json({ error: 'Enter a topic, paste notes, or attach a worksheet photo to generate a pack.' });
      return;
    }

    try {
      const pack = await generateSpeedrunQuizPack({
        subject,
        topic,
        notesText,
        count,
        difficulty,
        lang,
        today,
        existingFronts,
        imageBase64,
        imageMimeType,
        grounding,
        focus,
        answerLength,
        languageMode,
        appendStrategy,
        enrichCards,
        customRule,
      });
      res.json({ pack });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Return JSON 404 for any unmatched API route before SPA fallback
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  const httpServer = http.createServer(app);

  const distPath = path.resolve(__dirname, 'dist');
  const distIndexPath = path.join(distPath, 'index.html');
  const isDevRun =
    process.env.NODE_ENV === 'development' ||
    process.env.npm_lifecycle_event === 'dev';
  const serveStaticProd =
    process.env.NODE_ENV === 'production' ||
    (!isDevRun && fs.existsSync(distIndexPath));

  if (!serveStaticProd) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      plugins: hmrDisabled
        ? [
            {
              name: 'disable-vite-client-ws-when-hmr-off',
              enforce: 'post',
              transform(code, id) {
                if (id.includes('vite/dist/client/client.mjs')) {
                  return code.replace(
                    /const transport = normalizeModuleRunnerTransport\(\(\(\) => \{[\s\S]*?\}\)\(\)\);/,
                    'const transport = normalizeModuleRunnerTransport({ connect() {}, disconnect() {}, send() {} });',
                  );
                }
              },
            },
          ]
        : [],
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: !hmrDisabled,
        ws: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      }),
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(distIndexPath);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`DayBell server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
