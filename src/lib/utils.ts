import type { CustomFeed, Subreddit, SubredditStatus } from '../types';

export function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num >= 10_000_000 ? 0 : 1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(num >= 100_000 ? 0 : 1)}K`;
  return String(num);
}

export function formatRelativeDays(days: number): string {
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return `${years}y ago`;
}

export function safeSubredditUrl(name: string): string {
  const cleaned = name.replace(/[^A-Za-z0-9_]/g, '');
  return `https://www.reddit.com/r/${encodeURIComponent(cleaned)}`;
}

export function buildMultiredditUrls(names: string[], chunkSize = 100): string[] {
  const valid = names
    .map((n) => n.replace(/^r\//i, '').replace(/[^A-Za-z0-9_]/g, ''))
    .filter(Boolean);
  const urls: string[] = [];
  for (let i = 0; i < valid.length; i += chunkSize) {
    const chunk = valid.slice(i, i + chunkSize);
    urls.push(`https://www.reddit.com/r/${chunk.join('+')}`);
  }
  return urls;
}

export function getStatusLabel(status: SubredditStatus): string {
  switch (status) {
    case 'active':
      return 'Active';
    case 'low':
      return 'Low Activity';
    case 'dormant':
      return 'Dormant';
    case 'restricted':
      return 'Restricted';
  }
}

export function getStatusTextColor(status: SubredditStatus): string {
  switch (status) {
    case 'active':
      return 'text-[#22C55E]';
    case 'low':
      return 'text-[#F59E0B]';
    case 'dormant':
      return 'text-[#EF4444]';
    case 'restricted':
      return 'text-[#94A3B8]';
  }
}

export function computeEngagementScore(params: {
  subscribers: number;
  activeUsers: number;
  postsPerDay: number;
  daysSinceLastPost: number;
  restricted: boolean;
}): number {
  if (params.restricted) return Math.max(0, Math.min(8, Math.round(params.postsPerDay * 2)));
  const recencyFactor =
    params.daysSinceLastPost <= 1
      ? 38
      : params.daysSinceLastPost <= 7
        ? 30
        : params.daysSinceLastPost <= 30
          ? 20
          : params.daysSinceLastPost <= 90
            ? 10
            : params.daysSinceLastPost <= 180
              ? 4
              : 0;
  const velocityFactor = Math.min(34, Math.round(Math.log10(params.postsPerDay + 1) * 16));
  const activeRatio =
    params.subscribers > 0 ? Math.min(1, (params.activeUsers / params.subscribers) * 250) : 0;
  const densityFactor = Math.round(activeRatio * 28);
  return Math.max(0, Math.min(100, recencyFactor + velocityFactor + densityFactor));
}

export function deriveStatusFromActivity(daysSinceLastPost: number, restricted: boolean): SubredditStatus {
  if (restricted) return 'restricted';
  if (daysSinceLastPost <= 14) return 'active';
  if (daysSinceLastPost <= 89) return 'low';
  return 'dormant';
}

export function slugifyFeedName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'feed'
  );
}

export function splitFeedIntoChunks(
  feed: CustomFeed,
  subreddits: Subreddit[],
  maxPerFeed = 100,
): { newFeeds: CustomFeed[]; updatedSubs: Subreddit[] } {
  const members = subreddits
    .filter((s) => s.feedId === feed.id)
    .sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()));

  if (members.length <= maxPerFeed) {
    return { newFeeds: [feed], updatedSubs: subreddits };
  }

  const parts = Math.ceil(members.length / maxPerFeed);
  const baseName = feed.name.replace(/\s+#\d+$/, '');
  const createdFeeds: CustomFeed[] = [];
  const assignments = new Map<string, string>();

  for (let i = 0; i < parts; i++) {
    const partId = i === 0 ? feed.id : `${feed.id}_p${i + 1}_${Date.now()}`;
    createdFeeds.push({
      ...feed,
      id: partId,
      name: `${baseName} #${i + 1}`,
      sortOrder: feed.sortOrder + i * 0.01,
      syncedWithReddit: false,
      isCollapsed: i > 0,
    });
    const slice = members.slice(i * maxPerFeed, (i + 1) * maxPerFeed);
    for (const sub of slice) {
      assignments.set(sub.name, partId);
    }
  }

  const updatedSubs = subreddits.map((s) => {
    const nextFeedId = assignments.get(s.name);
    return nextFeedId ? { ...s, feedId: nextFeedId } : s;
  });

  return { newFeeds: createdFeeds, updatedSubs };
}
