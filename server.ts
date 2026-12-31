import crypto from 'node:crypto';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { categorizeSubredditsWithAI, type FeedForAI, type SubredditForAI } from './server/gemini.ts';
import {
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  consumeOAuthState,
  createOAuthState,
  deleteRedditSession,
  getRedirectUri,
  getRedditSession,
  isAllowedRequestOrigin,
  isValidSubredditName,
  renderOAuthCallbackHtml,
  saveRedditSession,
  type RedditSessionEntry,
} from './server/oauthHelpers.ts';

dotenv.config();

const REDDIT_AUTHORIZE_URL = 'https://www.reddit.com/api/v1/authorize';
const REDDIT_TOKEN_URL = 'https://www.reddit.com/api/v1/access_token';
const REDDIT_OAUTH_API = 'https://oauth.reddit.com';
const REDDIT_SCOPES = 'identity mysubreddits read subscribe';
const REDDIT_USER_AGENT = 'web:SubShelf:1.0.0 (by /u/subshelf_manager)';

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function getRedditCredentials(): { clientId: string; clientSecret: string } | null {
  const clientId = process.env['REDDIT_CLIENT_ID']?.trim();
  const clientSecret = process.env['REDDIT_CLIENT_SECRET']?.trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

async function ensureValidRedditToken(
  sessionId: string,
  session: RedditSessionEntry,
): Promise<string> {
  if (Date.now() < session.tokenExpiresAt - 60_000) {
    return session.accessToken;
  }
  const creds = getRedditCredentials();
  if (!creds || !session.refreshToken) {
    return session.accessToken;
  }

  const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
  const tokenResp = await fetch(REDDIT_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': REDDIT_USER_AGENT,
    },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: session.refreshToken,
    }),
  });

  if (!tokenResp.ok) {
    throw new Error('Reddit session expired. Please reconnect your Reddit account.');
  }

  const tokenData = (await tokenResp.json()) as {
    access_token?: string;
    expires_in?: number;
    refresh_token?: string;
  };
  if (!tokenData.access_token) {
    throw new Error('Reddit token refresh failed. Please reconnect your account.');
  }

  saveRedditSession(sessionId, {
    accessToken: tokenData.access_token,
    refreshToken: tokenData.refresh_token || session.refreshToken,
    tokenExpiresAt: Date.now() + (tokenData.expires_in || 3600) * 1000,
    username: session.username,
  });

  return tokenData.access_token;
}

interface BridgePayload {
  username?: string;
  subreddits: Array<Record<string, unknown>>;
  customFeeds: Array<Record<string, unknown>>;
  recommendations: Array<Record<string, unknown>>;
}

interface BridgeEntry {
  state: 'waiting' | 'receiving' | 'ready' | 'error';
  message: string;
  receivedCount: number;
  recsCount: number;
  username?: string;
  payload: BridgePayload;
  expiresAt: number;
}

const BRIDGE_TTL_MS = 15 * 60 * 1000;
const MAX_BRIDGES = 200;
const ALLOWED_BRIDGE_ORIGINS = new Set([
  'https://old.reddit.com',
  'https://www.reddit.com',
  'https://reddit.com',
  'https://new.reddit.com',
  'https://sh.reddit.com',
]);

const bridgeGlobal = globalThis as typeof globalThis & {
  __subshelfBridges?: Map<string, BridgeEntry>;
};
const bridges = (bridgeGlobal.__subshelfBridges ??= new Map());

function pruneBridges() {
  const now = Date.now();
  for (const [k, v] of bridges.entries()) {
    if (v.expiresAt <= now) bridges.delete(k);
  }
  while (bridges.size >= MAX_BRIDGES) {
    const oldest = bridges.keys().next().value;
    if (!oldest) break;
    bridges.delete(oldest);
  }
}

function setBridgeCors(req: express.Request, res: express.Response) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_BRIDGE_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

app.options('/api/bridge/import', (req, res) => {
  setBridgeCors(req, res);
  res.status(204).end();
});

app.post('/api/bridge/session', (_req, res) => {
  pruneBridges();
  const token = crypto.randomBytes(24).toString('hex');
  bridges.set(token, {
    state: 'waiting',
    message: 'Waiting for Reddit console script to connect...',
    receivedCount: 0,
    recsCount: 0,
    payload: { subreddits: [], customFeeds: [], recommendations: [] },
    expiresAt: Date.now() + BRIDGE_TTL_MS,
  });
  const baseUrl = (process.env['APP_URL'] || 'http://localhost:3000').replace(/\/+$/, '');
  res.json({
    token,
    importUrl: `${baseUrl}/api/bridge/import`,
    expiresInMs: BRIDGE_TTL_MS,
  });
});

app.post('/api/bridge/import', (req, res) => {
  setBridgeCors(req, res);
  const body = req.body as {
    token?: unknown;
    phase?: unknown;
    username?: unknown;
    message?: unknown;
    subreddits?: unknown;
    customFeeds?: unknown;
    recommendations?: unknown;
  };
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const entry = token ? bridges.get(token) : undefined;
  if (!entry || entry.expiresAt <= Date.now()) {
    res.status(404).json({ error: 'Bridge session expired or not found.' });
    return;
  }

  const phase = typeof body.phase === 'string' ? body.phase : 'complete';
  if (typeof body.username === 'string' && body.username.trim()) {
    entry.username = body.username.trim().slice(0, 40);
    entry.payload.username = entry.username;
  }

  if (Array.isArray(body.subreddits)) {
    const incoming = body.subreddits
      .slice(0, 1000)
      .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'));
    entry.payload.subreddits.push(...incoming);
    if (entry.payload.subreddits.length > 5000) {
      entry.payload.subreddits = entry.payload.subreddits.slice(0, 5000);
    }
    entry.receivedCount = entry.payload.subreddits.length;
  }

  if (Array.isArray(body.customFeeds)) {
    const feeds = body.customFeeds
      .slice(0, 200)
      .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'));
    entry.payload.customFeeds = feeds;
  }

  if (Array.isArray(body.recommendations)) {
    const recs = body.recommendations
      .slice(0, 500)
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'));
    entry.payload.recommendations.push(...recs);
    if (entry.payload.recommendations.length > 2000) {
      entry.payload.recommendations = entry.payload.recommendations.slice(0, 2000);
    }
    entry.recsCount = entry.payload.recommendations.length;
  }

  if (phase === 'error') {
    entry.state = 'error';
    entry.message =
      typeof body.message === 'string'
        ? body.message.slice(0, 200)
        : 'Console script reported an error.';
  } else if (phase === 'complete') {
    entry.state = 'ready';
    entry.message =
      typeof body.message === 'string'
        ? body.message.slice(0, 200)
        : `Ready to import ${entry.receivedCount} subreddits and ${entry.recsCount} recommendations.`;
  } else {
    entry.state = 'receiving';
    entry.message =
      typeof body.message === 'string'
        ? body.message.slice(0, 200)
        : `Receiving from Reddit... ${entry.receivedCount} subreddits loaded.`;
  }

  res.json({
    ok: true,
    state: entry.state,
    receivedCount: entry.receivedCount,
    recsCount: entry.recsCount,
  });
});

app.get('/api/bridge/status', (req, res) => {
  const token = typeof req.query['token'] === 'string' ? req.query['token'].trim() : '';
  const entry = token ? bridges.get(token) : undefined;
  if (!entry || entry.expiresAt <= Date.now()) {
    res.status(404).json({ error: 'Bridge session expired.' });
    return;
  }
  res.json({
    state: entry.state,
    message: entry.message,
    receivedCount: entry.receivedCount,
    recsCount: entry.recsCount,
    username: entry.username || null,
  });
});

app.post('/api/bridge/consume', (req, res) => {
  const body = req.body as { token?: unknown };
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const entry = token ? bridges.get(token) : undefined;
  if (!entry || entry.expiresAt <= Date.now()) {
    res.status(404).json({ error: 'Bridge session expired.' });
    return;
  }
  if (entry.state !== 'ready') {
    res.status(409).json({ error: 'Bridge payload is not ready yet.' });
    return;
  }
  const payload = entry.payload;
  bridges.delete(token);
  res.json(payload);
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/auth/status', (req, res) => {
  const configured = Boolean(getRedditCredentials());
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getRedditSession(sid);
  res.json({
    configured,
    connected: Boolean(session),
    username: session?.username || null,
  });
});

app.get('/api/auth/url', (_req, res) => {
  const creds = getRedditCredentials();
  if (!creds) {
    res.status(400).json({
      error:
        'REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET are not configured yet. Add them in Settings > Secrets to enable live Reddit OAuth.',
    });
    return;
  }

  const { state, nonce } = createOAuthState();
  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: creds.clientId,
    response_type: 'code',
    state,
    redirect_uri: getRedirectUri('/auth/callback'),
    duration: 'permanent',
    scope: REDDIT_SCOPES,
  });

  res.json({ url: `${REDDIT_AUTHORIZE_URL}?${params.toString()}` });
});

app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

  if (error || !code || !consumeOAuthState(state, stateNonce)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, error || 'Invalid or expired OAuth state'));
    return;
  }

  const creds = getRedditCredentials();
  if (!creds) {
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Reddit OAuth credentials missing on server'));
    return;
  }

  try {
    const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const tokenResp = await fetch(REDDIT_TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': REDDIT_USER_AGENT,
      },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: getRedirectUri('/auth/callback'),
      }),
    });

    const tokenData = (await tokenResp.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Token exchange failed');
    }

    let username: string | undefined;
    try {
      const meResp = await fetch(`${REDDIT_OAUTH_API}/api/v1/me`, {
        headers: {
          Authorization: `bearer ${tokenData.access_token}`,
          'User-Agent': REDDIT_USER_AGENT,
        },
      });
      if (meResp.ok) {
        const me = (await meResp.json()) as { name?: string };
        username = me.name;
      }
    } catch {
      // Non-fatal: continue with token stored
    }

    const sessionId = crypto.randomBytes(32).toString('hex');
    saveRedditSession(sessionId, {
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token,
      tokenExpiresAt: Date.now() + (tokenData.expires_in || 3600) * 1000,
      username,
    });

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...BASE_COOKIE_OPTIONS,
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
    res.type('html').send(renderOAuthCallbackHtml(true));
  } catch (err) {
    console.error('Reddit OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(renderOAuthCallbackHtml(false, 'Failed to complete Reddit sign-in'));
  }
});

app.post('/api/auth/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteRedditSession(sid);
  res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
  res.json({ ok: true });
});

app.get('/api/reddit/sync', async (req, res) => {
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getRedditSession(sid);
  if (!sid || !session) {
    res.status(401).json({ error: 'Connect your Reddit account first.' });
    return;
  }

  try {
    const accessToken = await ensureValidRedditToken(sid, session);
    const headers = {
      Authorization: `bearer ${accessToken}`,
      'User-Agent': REDDIT_USER_AGENT,
    };

    const collected: Array<{
      name: string;
      title: string;
      description: string;
      subscribers: number;
      activeUsers: number;
      nsfw: boolean;
      restricted: boolean;
      createdUtc: number;
    }> = [];

    let after: string | null = null;
    const maxPages = 25; // Up to 2,500 subscriptions
    for (let page = 0; page < maxPages; page++) {
      const url = new URL(`${REDDIT_OAUTH_API}/subreddits/mine/subscriber`);
      url.searchParams.set('limit', '100');
      if (after) url.searchParams.set('after', after);

      const resp = await fetch(url.toString(), { headers });
      if (!resp.ok) {
        if (resp.status === 401) {
          deleteRedditSession(sid);
          res.status(401).json({ error: 'Reddit session expired. Please reconnect.' });
          return;
        }
        throw new Error(`Reddit API returned ${resp.status} while fetching subscriptions.`);
      }

      const payload = (await resp.json()) as {
        data?: {
          after?: string | null;
          children?: Array<{
            data: {
              display_name?: string;
              title?: string;
              public_description?: string;
              subscribers?: number;
              accounts_active?: number;
              over18?: boolean;
              subreddit_type?: string;
              quarantine?: boolean;
              created_utc?: number;
            };
          }>;
        };
      };

      const children = payload.data?.children ?? [];
      if (children.length === 0) break;

      for (const item of children) {
        const d = item.data;
        if (!d.display_name || !isValidSubredditName(d.display_name)) continue;
        collected.push({
          name: d.display_name,
          title: d.title || d.display_name,
          description: (d.public_description || '').trim(),
          subscribers: Number(d.subscribers || 0),
          activeUsers: Number(d.accounts_active || 0),
          nsfw: Boolean(d.over18),
          restricted:
            Boolean(d.quarantine) ||
            d.subreddit_type === 'private' ||
            d.subreddit_type === 'restricted' ||
            d.subreddit_type === 'archived',
          createdUtc: Number(d.created_utc || 0),
        });
      }

      after = payload.data?.after || null;
      if (!after) break;
    }

    const customFeeds: Array<{
      name: string;
      description: string;
      multipath: string;
      subreddits: string[];
    }> = [];

    try {
      const multiResp = await fetch(`${REDDIT_OAUTH_API}/api/multi/mine`, { headers });
      if (multiResp.ok) {
        const multis = (await multiResp.json()) as Array<{
          data?: {
            display_name?: string;
            name?: string;
            description_md?: string;
            path?: string;
            subreddits?: Array<{ name?: string }>;
          };
        }>;
        for (const m of multis) {
          const d = m.data;
          if (!d?.display_name && !d?.name) continue;
          customFeeds.push({
            name: d.display_name || d.name || 'Custom Feed',
            description: (d.description_md || '').trim(),
            multipath: d.path || '',
            subreddits: (d.subreddits || [])
              .map((s) => s.name || '')
              .filter((n) => isValidSubredditName(n)),
          });
        }
      }
    } catch {
      // Non-fatal: still return subscribed subreddits
    }

    res.json({
      username: session.username || 'reddit_user',
      subreddits: collected,
      customFeeds,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Reddit sync error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to sync with Reddit.',
    });
  }
});

app.post('/api/reddit/unsubscribe', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getRedditSession(sid);
  if (!sid || !session) {
    res.status(401).json({ error: 'Connect your Reddit account first.' });
    return;
  }

  const body = req.body as { subreddits?: unknown };
  const rawList = Array.isArray(body?.subreddits) ? body.subreddits : [];
  const validSubs = rawList
    .filter((n): n is string => typeof n === 'string' && isValidSubredditName(n.trim()))
    .map((n) => n.trim())
    .slice(0, 50);

  if (validSubs.length === 0) {
    res.status(400).json({ error: 'Provide up to 50 valid subreddit names.' });
    return;
  }

  try {
    const accessToken = await ensureValidRedditToken(sid, session);
    const resp = await fetch(`${REDDIT_OAUTH_API}/api/subscribe`, {
      method: 'POST',
      headers: {
        Authorization: `bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': REDDIT_USER_AGENT,
      },
      body: new URLSearchParams({
        action: 'unsub',
        sr_name: validSubs.join(','),
      }),
    });

    if (!resp.ok) {
      throw new Error(`Reddit unsubscribe returned HTTP ${resp.status}`);
    }

    res.json({ ok: true, unsubscribed: validSubs });
  } catch (err) {
    console.error('Reddit unsubscribe error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to unsubscribe on Reddit.',
    });
  }
});

app.post('/api/reddit/multireddit', async (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin)) {
    res.status(403).json({ error: 'Forbidden origin' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const session = getRedditSession(sid);
  if (!sid || !session || !session.username) {
    res.status(401).json({ error: 'Connect your Reddit account first.' });
    return;
  }

  const body = req.body as {
    name?: unknown;
    description?: unknown;
    subreddits?: unknown;
  };
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 50) : '';
  const description = typeof body?.description === 'string' ? body.description.trim().slice(0, 500) : '';
  const subreddits = (Array.isArray(body?.subreddits) ? body.subreddits : [])
    .filter((n): n is string => typeof n === 'string' && isValidSubredditName(n.trim()))
    .map((n) => n.trim());

  if (!name || subreddits.length === 0) {
    res.status(400).json({ error: 'Feed name and at least one subreddit are required.' });
    return;
  }
  if (subreddits.length > 100) {
    res.status(400).json({
      error: 'Reddit limits custom feeds to 100 subreddits. Use Auto-Split before syncing.',
    });
    return;
  }

  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'custom_feed';

  const multipath = `/user/${encodeURIComponent(session.username)}/m/${encodeURIComponent(slug)}`;

  try {
    const accessToken = await ensureValidRedditToken(sid, session);
    const model = JSON.stringify({
      display_name: name,
      description_md: description,
      visibility: 'private',
      subreddits: subreddits.map((s) => ({ name: s })),
    });

    const resp = await fetch(`${REDDIT_OAUTH_API}/api/multi${multipath}`, {
      method: 'PUT',
      headers: {
        Authorization: `bearer ${accessToken}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': REDDIT_USER_AGENT,
      },
      body: new URLSearchParams({ model }),
    });

    if (!resp.ok) {
      throw new Error(`Reddit multireddit sync returned HTTP ${resp.status}`);
    }

    res.json({ ok: true, multipath, url: `https://www.reddit.com${multipath}` });
  } catch (err) {
    console.error('Reddit multireddit error:', err);
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to sync custom feed to Reddit.',
    });
  }
});

app.post('/api/ai/categorize', async (req, res) => {
  const body = req.body as {
    subreddits?: unknown;
    existingFeeds?: unknown;
    allowNewFeeds?: unknown;
  };

  const rawSubs = Array.isArray(body?.subreddits) ? body.subreddits : [];
  const rawFeeds = Array.isArray(body?.existingFeeds) ? body.existingFeeds : [];
  const allowNewFeeds = Boolean(body?.allowNewFeeds);

  const subreddits: SubredditForAI[] = rawSubs
    .slice(0, 80)
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
    .map((s) => ({
      name: String(s['name'] || '').replace(/^r\//i, '').trim(),
      title: String(s['title'] || '').slice(0, 120),
      description: String(s['description'] || '').slice(0, 200),
      subscribers: Number(s['subscribers'] || 0),
      nsfw: Boolean(s['nsfw']),
    }))
    .filter((s) => s.name.length > 0);

  const existingFeeds: FeedForAI[] = rawFeeds
    .slice(0, 60)
    .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
    .map((f) => ({
      id: String(f['id'] || ''),
      name: String(f['name'] || '').slice(0, 60),
      description: String(f['description'] || '').slice(0, 160),
    }))
    .filter((f) => f.name.length > 0);

  if (subreddits.length === 0) {
    res.status(400).json({ error: 'No subreddits provided for categorization.' });
    return;
  }

  try {
    const result = await categorizeSubredditsWithAI({
      subreddits,
      existingFeeds,
      allowNewFeeds,
    });
    res.json(result);
  } catch (err) {
    console.error('AI categorization error:', err);
    const message = err instanceof Error ? err.message : 'AI categorization failed.';
    const status = message.includes('GEMINI_API_KEY') ? 400 : 500;
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    // Serve a WebSocket-free /@vite/client shim since HMR is disabled behind the reverse proxy
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheets = new Map();
export function updateStyle(id, content) {
  let style = sheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.type = 'text/css';
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheets.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheets.get(id);
  if (style) {
    style.remove();
    sheets.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url.startsWith('.') && !url.startsWith('/')) return url;
  const idx = url.indexOf('#');
  const hash = idx === -1 ? '' : url.slice(idx);
  const path = idx === -1 ? url : url.slice(0, idx);
  return path + (path.includes('?') ? '&' : '?') + queryToInject + hash;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`SubShelf server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
