import type {
  DiscordChannelConfig,
  DiscordSyncSettings,
  SchoolMessage,
} from '../types';
import { compareMessagesNewestFirst } from '../utils/messageLinker';

export interface DiscordServerStatus {
  available: boolean;
  configured: boolean;
  hasAllowlist: boolean;
  allowedChannelCount: number;
}

export interface DiscordChannelSyncResult {
  id: string;
  label: string;
  count: number;
  error?: string;
}

export interface DiscordSyncResponse {
  messages: SchoolMessage[];
  syncedAt: string;
  channelResults: DiscordChannelSyncResult[];
}

export const DEFAULT_DISCORD_SYNC_SETTINGS: DiscordSyncSettings = {
  enabled: false,
  channels: [],
  maxMessagesPerChannel: 20,
  lastSyncedAt: null,
  lastAddedCount: 0,
};

export function isValidDiscordChannelId(value: string): boolean {
  return /^\d{17,21}$/.test(value.trim());
}

export async function fetchDiscordServerStatus(): Promise<DiscordServerStatus> {
  try {
    const res = await fetch('/api/discord/status', { method: 'GET', cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      return {
        available: false,
        configured: false,
        hasAllowlist: false,
        allowedChannelCount: 0,
      };
    }
    const data = (await res.json()) as Partial<DiscordServerStatus>;
    return {
      available: Boolean(data.available),
      configured: Boolean(data.configured),
      hasAllowlist: Boolean(data.hasAllowlist),
      allowedChannelCount: Number(data.allowedChannelCount) || 0,
    };
  } catch {
    return {
      available: false,
      configured: false,
      hasAllowlist: false,
      allowedChannelCount: 0,
    };
  }
}

export async function syncDiscordChannels(params: {
  channels: DiscordChannelConfig[];
  limit?: number;
}): Promise<DiscordSyncResponse> {
  const res = await fetch('/api/discord/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      channels: params.channels,
      limit: params.limit ?? 20,
    }),
  });

  const data = (await res.json().catch(() => ({}))) as Partial<DiscordSyncResponse> & {
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || `Discord sync failed (HTTP ${res.status}).`);
  }

  return {
    messages: Array.isArray(data.messages) ? data.messages : [],
    syncedAt: typeof data.syncedAt === 'string' ? data.syncedAt : new Date().toISOString(),
    channelResults: Array.isArray(data.channelResults) ? data.channelResults : [],
  };
}

function normMsgKey(m: SchoolMessage): string {
  return `${m.channel || 'librus'}|${(m.date || '').slice(0, 16)}|${(m.title || '')
    .trim()
    .toLowerCase()
    .slice(0, 70)}`;
}

/**
 * Idempotently merges newly synced external messages (Discord, Classroom, Gmail, etc.)
 * into the existing Inbox while preserving user `unread` and `dismissed` flags.
 */
export function mergeExternalMessages(
  existing: SchoolMessage[],
  incoming: SchoolMessage[],
): { messages: SchoolMessage[]; addedCount: number } {
  const next = [...existing];
  const byExt = new Map<string, number>();
  const byKey = new Map<string, number>();

  next.forEach((m, idx) => {
    if (m.externalId) byExt.set(m.externalId, idx);
    byKey.set(normMsgKey(m), idx);
  });

  let addedCount = 0;
  const fresh: SchoolMessage[] = [];

  for (const item of incoming) {
    const idx =
      (item.externalId !== undefined ? byExt.get(item.externalId) : undefined) ??
      byKey.get(normMsgKey(item));

    if (idx === undefined) {
      addedCount += 1;
      fresh.push(item);
      if (item.externalId) byExt.set(item.externalId, -1);
      byKey.set(normMsgKey(item), -1);
    } else if (idx >= 0) {
      const prev = next[idx];
      const bestBody =
        (item.body || '').trim().length > (prev.body || '').trim().length
          ? item.body
          : prev.body;
      next[idx] = {
        ...prev,
        ...item,
        id: prev.id,
        externalId: item.externalId || prev.externalId,
        body: bestBody,
        unread: prev.unread,
        dismissed: prev.dismissed,
      };
    }
  }

  const combined = [...fresh, ...next].sort(compareMessagesNewestFirst).slice(0, 120);
  return { messages: combined, addedCount };
}
