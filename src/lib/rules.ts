import type { SortRule, Subreddit } from '../types';

export function subredditMatchesRule(sub: Subreddit, rule: SortRule): boolean {
  if (!rule.enabled) return false;
  if (rule.onlyUnsorted && sub.feedId !== null) return false;
  if (rule.nsfwFilter === 'exclude' && sub.nsfw) return false;
  if (rule.nsfwFilter === 'only' && !sub.nsfw) return false;
  if (typeof rule.minSubscribers === 'number' && sub.subscribers < rule.minSubscribers) {
    return false;
  }
  if (typeof rule.maxSubscribers === 'number' && sub.subscribers > rule.maxSubscribers) {
    return false;
  }

  const keywords = rule.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (keywords.length === 0) return true;

  const nameHaystack = sub.name.toLowerCase();
  const descHaystack = `${sub.title} ${sub.description}`.toLowerCase();
  const haystack =
    rule.matchField === 'name'
      ? nameHaystack
      : rule.matchField === 'description'
        ? descHaystack
        : `${nameHaystack} ${descHaystack}`;

  return keywords.some((kw) => haystack.includes(kw));
}

export function previewRuleMatches(subreddits: Subreddit[], rule: SortRule): Subreddit[] {
  return subreddits.filter((s) => subredditMatchesRule(s, rule));
}

export function applyAllRules(
  subreddits: Subreddit[],
  rules: SortRule[],
): {
  updated: Subreddit[];
  movedCount: number;
  matchesByRule: Record<string, number>;
} {
  const matchesByRule: Record<string, number> = {};
  for (const r of rules) matchesByRule[r.id] = 0;

  let movedCount = 0;
  const updated = subreddits.map((sub) => {
    for (const rule of rules) {
      if (subredditMatchesRule(sub, rule)) {
        matchesByRule[rule.id] = (matchesByRule[rule.id] ?? 0) + 1;
        if (sub.feedId !== rule.targetFeedId) {
          movedCount += 1;
          return {
            ...sub,
            feedId: rule.targetFeedId,
            aiReason: `Matched rule: ${rule.name}`,
          };
        }
        return sub;
      }
    }
    return sub;
  });

  return { updated, movedCount, matchesByRule };
}
