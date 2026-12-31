import type { CustomFeed, Subreddit } from '../types';
import {
  buildMultiredditUrls,
  computeEngagementScore,
  deriveStatusFromActivity,
} from './utils';

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: string | number | boolean): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportAsJson(subreddits: Subreddit[], feeds: CustomFeed[]): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      app: 'SubShelf',
      totals: {
        subreddits: subreddits.length,
        feeds: feeds.length,
      },
      feeds,
      subreddits,
    },
    null,
    2,
  );
}

export function exportAsCsv(subreddits: Subreddit[], feeds: CustomFeed[]): string {
  const feedNameById = new Map(feeds.map((f) => [f.id, f.name]));
  const headers = [
    'subreddit',
    'feed',
    'status',
    'subscribers',
    'active_users',
    'posts_per_day',
    'days_since_last_post',
    'engagement_score',
    'nsfw',
    'whitelisted',
    'queued_for_unsub',
    'url',
    'description',
  ];

  const rows = subreddits.map((s) =>
    [
      `r/${s.name}`,
      s.feedId ? feedNameById.get(s.feedId) || 'Unsorted' : 'Unsorted',
      s.status,
      s.subscribers,
      s.activeUsers,
      s.postsPerDay,
      s.daysSinceLastPost,
      s.engagementScore,
      s.nsfw,
      s.whitelisted,
      s.queuedForUnsub,
      `https://www.reddit.com/r/${s.name}`,
      s.description,
    ]
      .map(escapeCsvCell)
      .join(','),
  );

  return [headers.join(','), ...rows].join('\n');
}

export function exportAsMarkdown(subreddits: Subreddit[], feeds: CustomFeed[]): string {
  const lines: string[] = [
    `# SubShelf Reddit Export`,
    ``,
    `Generated: ${new Date().toLocaleDateString()} · ${subreddits.length} subreddits · ${feeds.length} custom feeds`,
    ``,
  ];

  const byFeed = new Map<string, Subreddit[]>();
  for (const s of subreddits) {
    const key = s.feedId || '__unsorted__';
    const list = byFeed.get(key) ?? [];
    list.push(s);
    byFeed.set(key, list);
  }

  for (const feed of feeds) {
    const members = byFeed.get(feed.id) ?? [];
    if (members.length === 0) continue;
    lines.push(`## ${feed.name} (${members.length})`);
    if (feed.description) lines.push(feed.description);
    lines.push('');
    const urls = buildMultiredditUrls(
      members.map((m) => m.name),
      100,
    );
    urls.forEach((u, idx) => {
      const label = urls.length > 1 ? `Open Feed Part ${idx + 1}` : 'Open Combined Feed';
      lines.push(`- [${label}](${u})`);
    });
    lines.push('');
    for (const s of members) {
      lines.push(`- [r/${s.name}](https://www.reddit.com/r/${s.name}) — ${s.subscribers.toLocaleString()} members · ${s.status}`);
    }
    lines.push('');
  }

  const unsorted = byFeed.get('__unsorted__') ?? [];
  if (unsorted.length > 0) {
    lines.push(`## Unsorted (${unsorted.length})`);
    lines.push('');
    for (const s of unsorted) {
      lines.push(`- [r/${s.name}](https://www.reddit.com/r/${s.name}) — ${s.status}`);
    }
  }

  return lines.join('\n');
}

export function exportAsMultiredditUrls(subreddits: Subreddit[], feeds: CustomFeed[]): string {
  const blocks: string[] = [];
  for (const feed of feeds) {
    const members = subreddits.filter((s) => s.feedId === feed.id).map((s) => s.name);
    if (members.length === 0) continue;
    const urls = buildMultiredditUrls(members, 100);
    urls.forEach((u, idx) => {
      const suffix = urls.length > 1 ? ` (Part ${idx + 1})` : '';
      blocks.push(`# ${feed.name}${suffix} [${Math.min(100, members.length - idx * 100)} subs]\n${u}`);
    });
  }
  const unsorted = subreddits.filter((s) => s.feedId === null).map((s) => s.name);
  if (unsorted.length > 0) {
    buildMultiredditUrls(unsorted, 100).forEach((u, idx) => {
      blocks.push(`# Unsorted (Part ${idx + 1})\n${u}`);
    });
  }
  return blocks.join('\n\n');
}

export function exportAsPlainText(subreddits: Subreddit[]): string {
  return subreddits.map((s) => `r/${s.name}`).join('\n');
}

export interface ParsedImportResult {
  subreddits: Subreddit[];
  feeds?: CustomFeed[];
  detectedFormat: 'json' | 'csv' | 'text';
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseImportPayload(raw: string): ParsedImportResult {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Paste content or select a file before importing.');
  }

  // 1. JSON format (SubShelf backup, Reddit export, or array of names/objects)
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const parsed = JSON.parse(trimmed) as unknown;
    let items: unknown[] = [];
    let feeds: CustomFeed[] | undefined;

    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj['subreddits'])) {
        items = obj['subreddits'];
      } else if (
        obj['data'] &&
        typeof obj['data'] === 'object' &&
        Array.isArray((obj['data'] as Record<string, unknown>)['children'])
      ) {
        items = (obj['data'] as { children: Array<{ data?: unknown }> }).children.map(
          (c) => c.data ?? c,
        );
      }
      if (Array.isArray(obj['feeds'])) {
        feeds = obj['feeds'].filter(
          (f): f is CustomFeed =>
            Boolean(f && typeof f === 'object' && 'id' in f && 'name' in f),
        );
      }
    }

    const seen = new Set<string>();
    const subreddits: Subreddit[] = [];
    for (const entry of items) {
      if (typeof entry === 'string') {
        const name = entry.replace(/^\/?r\//i, '').replace(/[^A-Za-z0-9_]/g, '');
        if (!name || name.length < 2 || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        subreddits.push(makeImportedSubreddit(name));
      } else if (entry && typeof entry === 'object') {
        const e = entry as Record<string, unknown>;
        const rawName = String(e['name'] || e['display_name'] || e['subreddit'] || '')
          .replace(/^\/?r\//i, '')
          .replace(/[^A-Za-z0-9_]/g, '');
        if (!rawName || rawName.length < 2 || seen.has(rawName.toLowerCase())) continue;
        seen.add(rawName.toLowerCase());

        const subscribers = Number(e['subscribers'] || 0);
        const activeUsers = Number(e['activeUsers'] || e['accounts_active'] || 0);
        const postsPerDay = Number(e['postsPerDay'] || 0);
        const daysSinceLastPost = Number(e['daysSinceLastPost'] ?? 15);
        const restricted = Boolean(
          e['restricted'] ||
            e['quarantine'] ||
            e['status'] === 'restricted' ||
            e['subreddit_type'] === 'private' ||
            e['subreddit_type'] === 'restricted' ||
            e['subreddit_type'] === 'archived',
        );
        const status =
          e['status'] === 'active' ||
          e['status'] === 'low' ||
          e['status'] === 'dormant' ||
          e['status'] === 'restricted'
            ? e['status']
            : deriveStatusFromActivity(daysSinceLastPost, restricted);

        subreddits.push({
          name: rawName,
          title: String(e['title'] || rawName),
          description: String(e['description'] || e['public_description'] || ''),
          subscribers: Number.isFinite(subscribers) ? subscribers : 0,
          activeUsers: Number.isFinite(activeUsers) ? activeUsers : 0,
          postsPerDay: Number.isFinite(postsPerDay) ? postsPerDay : 0,
          lastPostAt:
            typeof e['lastPostAt'] === 'string'
              ? e['lastPostAt']
              : new Date(Date.now() - daysSinceLastPost * 86_400_000).toISOString(),
          daysSinceLastPost,
          engagementScore:
            typeof e['engagementScore'] === 'number'
              ? e['engagementScore']
              : computeEngagementScore({
                  subscribers,
                  activeUsers,
                  postsPerDay,
                  daysSinceLastPost,
                  restricted,
                }),
          nsfw: Boolean(e['nsfw'] || e['over18']),
          status,
          feedId: typeof e['feedId'] === 'string' ? e['feedId'] : null,
          source: 'import',
          whitelisted: Boolean(e['whitelisted']),
          queuedForUnsub: Boolean(e['queuedForUnsub']),
          pinned: Boolean(e['pinned']),
          aiReason: typeof e['aiReason'] === 'string' ? e['aiReason'] : undefined,
        });
      }
    }

    if (subreddits.length === 0) {
      throw new Error('No valid subreddit entries found in JSON payload.');
    }

    return { subreddits, feeds, detectedFormat: 'json' };
  }

  // 2. CSV format
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2 && lines[0].includes(',')) {
    const header = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const nameIdx = header.findIndex((h) =>
      ['subreddit', 'subreddit_name', 'name', 'display_name', 'sr'].includes(h),
    );
    if (nameIdx !== -1) {
      const subsIdx = header.findIndex((h) => h.includes('subscriber'));
      const descIdx = header.findIndex((h) => h.includes('desc'));
      const daysIdx = header.findIndex((h) => h.includes('days'));
      const nsfwIdx = header.findIndex((h) => h.includes('nsfw'));
      const seen = new Set<string>();
      const subreddits: Subreddit[] = [];

      for (let i = 1; i < lines.length; i++) {
        const cols = parseCsvLine(lines[i]);
        const rawName = (cols[nameIdx] || '')
          .replace(/^\/?r\//i, '')
          .replace(/[^A-Za-z0-9_]/g, '');
        if (!rawName || rawName.length < 2 || seen.has(rawName.toLowerCase())) continue;
        seen.add(rawName.toLowerCase());
        subreddits.push(
          makeImportedSubreddit(rawName, {
            subscribers: subsIdx >= 0 ? Number(cols[subsIdx] || 0) : undefined,
            description: descIdx >= 0 ? cols[descIdx] || '' : '',
            daysSinceLastPost: daysIdx >= 0 ? Number(cols[daysIdx] || 20) : 20,
            nsfw: nsfwIdx >= 0 ? /^(true|1|yes)$/i.test(cols[nsfwIdx] || '') : false,
          }),
        );
      }

      if (subreddits.length > 0) {
        return { subreddits, detectedFormat: 'csv' };
      }
    }
  }

  // 3. Plain text list (r/sub, comma-separated, whitespace-separated, or reddit URLs)
  const matches = trimmed.match(/(?:reddit\.com\/r\/|\/?r\/)?([A-Za-z0-9_]{2,25})/g) ?? [];
  const seen = new Set<string>();
  const subreddits: Subreddit[] = [];
  const ignoredTokens = new Set([
    'http',
    'https',
    'www',
    'old',
    'new',
    'com',
    'reddit',
    'subreddits',
    'subreddit',
    'subreddit_name',
    'display_name',
    'mine',
    'subscriber',
  ]);
  for (const m of matches) {
    const clean = m.replace(/^.*r\//i, '').replace(/[^A-Za-z0-9_]/g, '');
    if (!clean || clean.length < 2 || seen.has(clean.toLowerCase())) continue;
    if (ignoredTokens.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    subreddits.push(makeImportedSubreddit(clean));
  }

  if (subreddits.length === 0) {
    throw new Error('Could not find any subreddit names to import.');
  }

  return { subreddits, detectedFormat: 'text' };
}

function makeImportedSubreddit(
  name: string,
  overrides?: {
    subscribers?: number;
    description?: string;
    daysSinceLastPost?: number;
    nsfw?: boolean;
  },
): Subreddit {
  const days = overrides?.daysSinceLastPost ?? 18;
  const subscribers = overrides?.subscribers && Number.isFinite(overrides.subscribers) ? overrides.subscribers : 0;
  return {
    name,
    title: name,
    description: overrides?.description || '',
    subscribers,
    activeUsers: 0,
    postsPerDay: 0,
    lastPostAt: new Date(Date.now() - days * 86_400_000).toISOString(),
    daysSinceLastPost: days,
    engagementScore: computeEngagementScore({
      subscribers,
      activeUsers: 0,
      postsPerDay: 0,
      daysSinceLastPost: days,
      restricted: false,
    }),
    nsfw: Boolean(overrides?.nsfw),
    status: deriveStatusFromActivity(days, false),
    feedId: null,
    source: 'import',
    whitelisted: false,
    queuedForUnsub: false,
  };
}
