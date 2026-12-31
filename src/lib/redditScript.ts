import type { CustomFeed, RecommendedSub, Subreddit } from '../types';
import { slugifyFeedName } from './utils';

export function buildBackgroundBridgeImportScript(params: {
  importUrl: string;
  token: string;
  topics?: Array<{ feedId: string | null; feedName: string; topics: string[]; nsfw: boolean }>;
  includeSubscriptions?: boolean;
  includeRecommendations?: boolean;
}): string {
  const config = JSON.stringify({
    importUrl: params.importUrl,
    token: params.token,
    topics: (params.topics ?? []).slice(0, 14),
    includeSubscriptions: params.includeSubscriptions !== false,
    includeRecommendations: Boolean(params.includeRecommendations),
  });

  return `(async () => {
  const cfg = ${config};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const postBridge = async (body) => {
    try {
      const r = await fetch(cfg.importUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: cfg.token, ...body }),
      });
      return r.ok;
    } catch {
      return false;
    }
  };

  let bridgeOk = await postBridge({ phase: 'receiving', message: 'Connected to Reddit tab — starting background export...' });
  const subreddits = [];
  const customFeeds = [];
  const recommendations = [];
  let username = '';
  const joinedSet = new Set();

  try {
    const me = await (await fetch('/api/me.json')).json();
    username = me?.data?.name || '';
  } catch {}

  if (cfg.includeSubscriptions) {
    let after = null;
    let page = 0;
    do {
      const url = '/subreddits/mine/subscriber.json?limit=100' + (after ? '&after=' + encodeURIComponent(after) : '');
      const resp = await fetch(url);
      if (!resp.ok) throw new Error('Reddit returned HTTP ' + resp.status);
      const j = await resp.json();
      const children = j?.data?.children || [];
      const batch = [];
      for (const item of children) {
        const d = item.data;
        if (!d?.display_name) continue;
        joinedSet.add(d.display_name.toLowerCase());
        const rec = {
          name: d.display_name,
          title: d.title || d.display_name,
          public_description: (d.public_description || '').slice(0, 300),
          subscribers: d.subscribers || 0,
          accounts_active: d.accounts_active || 0,
          over18: Boolean(d.over18),
          subreddit_type: d.subreddit_type || 'public',
          quarantine: Boolean(d.quarantine),
        };
        batch.push(rec);
        subreddits.push(rec);
      }
      page++;
      console.log('SubShelf export page ' + page + ': ' + subreddits.length + ' subreddits');
      if (bridgeOk && batch.length > 0) {
        bridgeOk = await postBridge({
          phase: 'receiving',
          username,
          subreddits: batch,
          message: 'Exporting subscriptions... ' + subreddits.length + ' loaded (page ' + page + ')',
        });
      }
      after = j?.data?.after || null;
      await sleep(260);
    } while (after && page < 30);

    try {
      const mfResp = await fetch('/api/multi/mine.json');
      if (mfResp.ok) {
        const mfs = await mfResp.json();
        for (const m of mfs) {
          const d = m?.data;
          if (!d?.display_name && !d?.name) continue;
          customFeeds.push({
            name: d.display_name || d.name,
            description: d.description_md || '',
            path: d.path || '',
            subreddits: (d.subreddits || []).map((s) => s.name).filter(Boolean),
          });
        }
      }
    } catch {}
  }

  if (cfg.includeRecommendations && cfg.topics.length > 0) {
    const seenRecs = new Set();
    let idx = 0;
    for (const group of cfg.topics) {
      for (const topic of group.topics.slice(0, 2)) {
        idx++;
        const q = encodeURIComponent(topic);
        const nsfwFlag = group.nsfw ? '&include_over_18=on' : '&include_over_18=on';
        try {
          const r = await fetch('/subreddits/search.json?q=' + q + '&limit=12' + nsfwFlag);
          if (!r.ok) continue;
          const j = await r.json();
          const kids = j?.data?.children || [];
          const recBatch = [];
          for (const item of kids) {
            const d = item.data;
            if (!d?.display_name) continue;
            const lower = d.display_name.toLowerCase();
            if (joinedSet.has(lower) || seenRecs.has(lower)) continue;
            seenRecs.add(lower);
            const recObj = {
              name: d.display_name,
              title: d.title || d.display_name,
              description: (d.public_description || '').slice(0, 240),
              subscribers: d.subscribers || 0,
              nsfw: Boolean(d.over18),
              feedId: group.feedId || null,
              matchedTopic: topic,
            };
            recBatch.push(recObj);
            recommendations.push(recObj);
          }
          if (bridgeOk && recBatch.length > 0) {
            await postBridge({
              phase: 'receiving',
              recommendations: recBatch,
              message: 'Discovering related subs for ' + group.feedName + ' (' + recommendations.length + ' found)...',
            });
          }
        } catch {}
        await sleep(320);
      }
    }
  }

  if (bridgeOk) {
    await postBridge({
      phase: 'complete',
      username,
      customFeeds,
      message: 'Done! Sent ' + subreddits.length + ' subreddits & ' + recommendations.length + ' recommendations.',
    });
    console.log('SubShelf: Sent directly to app in background! Return to SubShelf to view status.');
  } else {
    const out = JSON.stringify({ username, subreddits, customFeeds, recommendations }, null, 2);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([out], { type: 'application/json' }));
    a.download = 'subshelf-reddit-export.json';
    a.click();
    console.warn('SubShelf: Direct background transfer was blocked by browser CSP — downloaded subshelf-reddit-export.json instead. Drop it in SubShelf Import.');
  }
})();`;
}

export function buildOneClickRedditUpdateScript(params: {
  subscribes: string[];
  unsubscribes: string[];
  feedsToSync: Array<{ feed: CustomFeed; subreddits: string[] }>;
}): string {
  const safeSubs = params.subscribes
    .map((n) => n.replace(/^r\//i, '').replace(/[^A-Za-z0-9_]/g, ''))
    .filter((n) => n.length >= 2);

  const safeUnsubs = params.unsubscribes
    .map((n) => n.replace(/^r\//i, '').replace(/[^A-Za-z0-9_]/g, ''))
    .filter((n) => n.length >= 2);

  const safeFeeds = params.feedsToSync
    .map(({ feed, subreddits }) => ({
      name: feed.name.slice(0, 50),
      slug: slugifyFeedName(feed.name).slice(0, 40),
      description: (feed.description || '').slice(0, 500),
      subreddits: subreddits
        .map((n) => n.replace(/^r\//i, '').replace(/[^A-Za-z0-9_]/g, ''))
        .filter((n) => n.length >= 2)
        .slice(0, 100),
    }))
    .filter((f) => f.subreddits.length > 0);

  const payload = JSON.stringify({
    subscribes: safeSubs,
    unsubscribes: safeUnsubs,
    feeds: safeFeeds,
  });

  return `(async () => {
  const data = ${payload};
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const meResp = await fetch('/api/me.json');
  const me = await meResp.json();
  const uh = me?.data?.modhash;
  const user = me?.data?.name;
  if (!uh || !user) {
    console.error('SubShelf: Please run this while logged in on old.reddit.com');
    return;
  }
  console.log('SubShelf: Starting one-click update for u/' + user);
  let subOk = 0, unsubOk = 0, feedOk = 0, failed = 0;

  for (let i = 0; i < data.subscribes.length; i += 50) {
    const batch = data.subscribes.slice(i, i + 50);
    const r = await fetch('/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'sub', sr_name: batch.join(','), uh }),
    });
    if (r.ok) { subOk += batch.length; console.log('Joined batch (' + subOk + '/' + data.subscribes.length + ')'); }
    else { failed++; console.warn('Join batch failed:', r.status); }
    await sleep(350);
  }

  for (let i = 0; i < data.unsubscribes.length; i += 50) {
    const batch = data.unsubscribes.slice(i, i + 50);
    const r = await fetch('/api/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'unsub', sr_name: batch.join(','), uh }),
    });
    if (r.ok) { unsubOk += batch.length; console.log('Unsubscribed batch (' + unsubOk + '/' + data.unsubscribes.length + ')'); }
    else { failed++; console.warn('Unsubscribe batch failed:', r.status); }
    await sleep(350);
  }

  for (let i = 0; i < data.feeds.length; i++) {
    const f = data.feeds[i];
    const path = '/api/multi/user/' + encodeURIComponent(user) + '/m/' + encodeURIComponent(f.slug);
    const model = JSON.stringify({
      display_name: f.name,
      description_md: f.description,
      visibility: 'private',
      subreddits: f.subreddits.map((name) => ({ name })),
    });
    const r = await fetch(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ model, uh }),
    });
    if (r.ok) { feedOk++; console.log('Synced feed [' + feedOk + '/' + data.feeds.length + ']: ' + f.name + ' (' + f.subreddits.length + ' subs)'); }
    else { failed++; console.warn('Feed sync failed for ' + f.name + ':', r.status); }
    await sleep(400);
  }

  console.log('SubShelf done! Joined: ' + subOk + ', Unsubscribed: ' + unsubOk + ', Feeds synced: ' + feedOk + ', Errors: ' + failed);
})();`;
}

export function getPendingChangesSummary(
  subreddits: Subreddit[],
  feeds: CustomFeed[],
  recommendations: RecommendedSub[] = [],
) {
  const joinNames = recommendations.filter((r) => r.queuedToJoin && !r.dismissed).map((r) => r.name);
  const unsubNames = subreddits.filter((s) => s.queuedForUnsub).map((s) => s.name);
  const membersByFeed = new Map<string, string[]>();
  for (const s of subreddits) {
    if (!s.feedId || s.queuedForUnsub) continue;
    const list = membersByFeed.get(s.feedId) ?? [];
    list.push(s.name);
    membersByFeed.set(s.feedId, list);
  }

  const unsyncedFeeds = feeds
    .filter((f) => !f.syncedWithReddit)
    .map((f) => ({
      feed: f,
      subreddits: membersByFeed.get(f.id) ?? [],
    }))
    .filter((item) => item.subreddits.length > 0);

  const readyFeeds = unsyncedFeeds.filter((item) => item.subreddits.length <= 100);
  const overCapFeeds = unsyncedFeeds.filter((item) => item.subreddits.length > 100);

  return {
    joinNames,
    unsubNames,
    unsyncedFeeds,
    readyFeeds,
    overCapFeeds,
    totalActions: (joinNames.length > 0 ? 1 : 0) + (unsubNames.length > 0 ? 1 : 0) + readyFeeds.length,
    totalPendingItems: joinNames.length + unsubNames.length + unsyncedFeeds.length,
  };
}
