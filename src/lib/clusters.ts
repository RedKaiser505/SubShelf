import type { CustomFeed, RecommendedSub, Subreddit } from '../types';

export interface TopicCluster {
  id: string;
  stem: string;
  label: string;
  members: Subreddit[];
  primarySub: Subreddit;
  feedIds: string[];
  hasCrossFeedSplit: boolean;
  totalSubscribers: number;
  activeCount: number;
  nsfwCount: number;
}

// Common Reddit qualifiers stripped when grouping same-topic or duplicate subreddits
const NOISE_SUFFIXES = [
  'gonewild',
  'nsfw',
  'porn',
  'pics',
  'pic',
  'gifs',
  'gif',
  'vids',
  'vid',
  'videos',
  'video',
  'clips',
  'clip',
  'club',
  'hub',
  'daily',
  'best',
  'true',
  'real',
  'pure',
  'raw',
  'only',
  'fans',
  'zone',
  'hq',
  'irl',
  'gw',
  'xxx',
  '18',
  '2',
  '3',
  'alt',
  'pro',
  'tips',
  'help',
  'talk',
  'log',
  'lab',
  'vault',
  'notes',
  'guide',
  'news',
  'mods',
  'builds',
  'dev',
  'ops',
  'craft',
  'space',
  'world',
  'community',
];

const NOISE_PREFIXES = [
  'true',
  'real',
  'best',
  'daily',
  'ask',
  'learn',
  'pro',
  'mini',
  'micro',
  'indie',
  'retro',
  'alt',
  'open',
  'classic',
  'deep',
  'dark',
  'soft',
  'hard',
  'wild',
  'solo',
  'slow',
  'fine',
  'home',
  'local',
  'global',
  'pure',
  'hot',
  'all',
  'my',
  'r_',
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'about', 'from', 'that', 'this', 'your', 'into',
  'more', 'only', 'pics', 'gifs', 'videos', 'posts', 'clips', 'reddit', 'sub',
  'subreddit', 'community', 'discussions', 'focused', 'sharing', 'dedicated',
  'guides', 'tips', 'news', 'daily', 'best', 'true', 'real', 'content', 'nsfw',
  'over', '18', 'all', 'new', 'ask', 'help', 'club', 'hub', 'vault', 'list',
]);

export function extractTopicStem(name: string): string {
  let clean = name.toLowerCase().replace(/^r\//, '').replace(/[^a-z0-9]/g, '');
  if (clean.length <= 4) return clean;

  // Iteratively strip common noisy prefixes/suffixes so e.g. realXgonewild -> X
  for (let pass = 0; pass < 2; pass++) {
    for (const suf of NOISE_SUFFIXES) {
      if (clean.length > suf.length + 3 && clean.endsWith(suf)) {
        clean = clean.slice(0, clean.length - suf.length);
      }
    }
    for (const pre of NOISE_PREFIXES) {
      if (clean.length > pre.length + 3 && clean.startsWith(pre)) {
        clean = clean.slice(pre.length);
      }
    }
  }

  return clean.replace(/\d+$/g, '') || name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function prettifyStem(stem: string): string {
  if (!stem) return 'Related';
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

/**
 * Groups subreddits that share the same normalized topic stem or high name/topic overlap.
 * Runs 100% locally in the browser — ideal for private NSFW/kink/fetish collections.
 */
export function buildTopicClusters(subreddits: Subreddit[], minSize = 2): TopicCluster[] {
  const buckets = new Map<string, Subreddit[]>();

  for (const sub of subreddits) {
    const stem = extractTopicStem(sub.name);
    if (!stem || stem.length < 3) continue;
    const list = buckets.get(stem) ?? [];
    list.push(sub);
    buckets.set(stem, list);
  }

  // Merge exact-prefix sub-buckets into the strongest short stem when very close
  // (e.g., "shibar" / "shibarirope" -> "shibari" if >= 5 chars)
  const stems = Array.from(buckets.keys()).sort((a, b) => a.length - b.length);
  const absorbed = new Set<string>();

  for (let i = 0; i < stems.length; i++) {
    const base = stems[i];
    if (base.length < 5 || absorbed.has(base)) continue;
    const baseMembers = buckets.get(base);
    if (!baseMembers) continue;

    for (let j = i + 1; j < stems.length; j++) {
      const candidate = stems[j];
      if (absorbed.has(candidate)) continue;
      if (candidate.startsWith(base) && candidate.length - base.length <= 6) {
        const candMembers = buckets.get(candidate) ?? [];
        baseMembers.push(...candMembers);
        absorbed.add(candidate);
      }
    }
  }

  const clusters: TopicCluster[] = [];
  for (const [stem, members] of buckets.entries()) {
    if (absorbed.has(stem)) continue;
    if (members.length < minSize) continue;

    const sorted = [...members].sort(
      (a, b) => b.engagementScore - a.engagementScore || b.subscribers - a.subscribers,
    );
    const feedIds = Array.from(new Set(sorted.map((m) => m.feedId ?? '__unsorted__')));

    clusters.push({
      id: `cluster_${stem}`,
      stem,
      label: prettifyStem(stem),
      members: sorted,
      primarySub: sorted[0],
      feedIds,
      hasCrossFeedSplit: feedIds.length > 1,
      totalSubscribers: sorted.reduce((sum, m) => sum + m.subscribers, 0),
      activeCount: sorted.filter((m) => m.status === 'active').length,
      nsfwCount: sorted.filter((m) => m.nsfw).length,
    });
  }

  return clusters.sort(
    (a, b) =>
      (b.hasCrossFeedSplit ? 1 : 0) - (a.hasCrossFeedSplit ? 1 : 0) ||
      b.members.length - a.members.length ||
      b.totalSubscribers - a.totalSubscribers,
  );
}

/**
 * Extracts top topic keywords per feed so the Reddit console discovery script
 * can search for unjoined related subreddits in each category AND universally.
 */
export function extractTopTopicsByFeed(
  subreddits: Subreddit[],
  feeds: CustomFeed[],
  maxPerFeed = 3,
): Array<{ feedId: string | null; feedName: string; topics: string[]; nsfw: boolean }> {
  const result: Array<{ feedId: string | null; feedName: string; topics: string[]; nsfw: boolean }> = [];

  for (const feed of feeds) {
    const members = subreddits.filter((s) => s.feedId === feed.id);
    if (members.length === 0) continue;

    const counts = new Map<string, number>();
    let nsfwCount = 0;
    for (const m of members) {
      if (m.nsfw) nsfwCount++;
      const stem = extractTopicStem(m.name);
      if (stem.length >= 4 && !STOP_WORDS.has(stem)) {
        counts.set(stem, (counts.get(stem) ?? 0) + 1);
      }
      const words = m.name
        .toLowerCase()
        .split(/[_\-\s]+/)
        .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
      for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
    }

    const top = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, maxPerFeed)
      .map(([k]) => k);

    if (top.length > 0) {
      result.push({
        feedId: feed.id,
        feedName: feed.name,
        topics: top,
        nsfw: nsfwCount > members.length * 0.35,
      });
    }
  }

  return result;
}

/**
 * Generates local starter recommendations for the demo workspace (and safe offline fallback).
 */
export function buildDemoRecommendations(
  subreddits: Subreddit[],
  feeds: CustomFeed[],
): RecommendedSub[] {
  const joined = new Set(subreddits.map((s) => s.name.toLowerCase()));
  const catalog: Array<{
    name: string;
    feedHint: string;
    topic: string;
    subscribers: number;
    nsfw: boolean;
    description: string;
  }> = [
    { name: 'selfhosting', feedHint: 'tech', topic: 'selfhosted', subscribers: 192000, nsfw: false, description: 'Alternative self-hosted apps, Docker compose setups, and guides.' },
    { name: 'proxmox', feedHint: 'tech', topic: 'homelab', subscribers: 118000, nsfw: false, description: 'Virtualization, clustering, and LXC container workflows.' },
    { name: 'tailscale', feedHint: 'tech', topic: 'networking', subscribers: 36000, nsfw: false, description: 'Zero-config WireGuard mesh networking and private homelab access.' },
    { name: 'localai', feedHint: 'ai', topic: 'localllama', subscribers: 41000, nsfw: false, description: 'Running open-weight models privately on local hardware.' },
    { name: 'ollama', feedHint: 'ai', topic: 'llm', subscribers: 92000, nsfw: false, description: 'Simple local model runner tips, Modelfiles, and benchmarks.' },
    { name: 'roguelites', feedHint: 'gaming', topic: 'roguelike', subscribers: 145000, nsfw: false, description: 'Meta-progression action roguelites and indie releases.' },
    { name: 'handhelds', feedHint: 'gaming', topic: 'steamdeck', subscribers: 54000, nsfw: false, description: 'Portable PC and retro emulation handheld comparisons.' },
    { name: 'pourover', feedHint: 'cooking', topic: 'coffee', subscribers: 88000, nsfw: false, description: 'Filter coffee dialing, grinders, and water chemistry.' },
    { name: 'sousvide', feedHint: 'cooking', topic: 'cooking', subscribers: 174000, nsfw: false, description: 'Precision temperature cooking times, sears, and recipes.' },
    { name: 'streetwear', feedHint: 'design', topic: 'gear', subscribers: 290000, nsfw: false, description: 'Minimal everyday silhouettes, textiles, and lookbooks.' },
    { name: 'sffpc', feedHint: 'design', topic: 'desksetup', subscribers: 135000, nsfw: false, description: 'Compact small-form-factor builds and clean desk layouts.' },
    { name: 'bogleheads', feedHint: 'finance', topic: 'investing', subscribers: 340000, nsfw: false, description: 'Low-cost index fund portfolio strategies.' },
    { name: 'trailmeals', feedHint: 'travel', topic: 'hiking', subscribers: 44000, nsfw: false, description: 'Ultralight backpacking food prep and calorie planning.' },
    { name: 'criterion', feedHint: 'media', topic: 'film', subscribers: 165000, nsfw: false, description: 'Restored world cinema, essays, and physical media releases.' },
    { name: 'analogcommunity', feedHint: 'design', topic: 'photography', subscribers: 185000, nsfw: false, description: '35mm film camera repair, scanning, and darkroom craft.' },
    { name: 'mobility', feedHint: 'fitness', topic: 'fitness', subscribers: 64000, nsfw: false, description: 'Joint range-of-motion routines and injury prevention.' },
  ];

  const feedIdForHint = (hint: string): string | null => {
    const match = feeds.find(
      (f) => f.id.toLowerCase().includes(hint) || f.name.toLowerCase().includes(hint),
    );
    return match?.id ?? null;
  };

  return catalog
    .filter((item) => !joined.has(item.name.toLowerCase()))
    .map((item) => ({
      name: item.name,
      title: item.name,
      description: item.description,
      subscribers: item.subscribers,
      nsfw: item.nsfw,
      feedId: feedIdForHint(item.feedHint),
      matchedTopic: item.topic,
      source: 'local',
      queuedToJoin: false,
      dismissed: false,
    }));
}
