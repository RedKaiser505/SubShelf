import { useMemo, useState } from 'react';
import {
  Check,
  ExternalLink,
  Plus,
  Radar,
  Search,
  X,
} from 'lucide-react';
import type { CustomFeed, RecommendedSub, Subreddit } from '../types';
import { formatCompactNumber, safeSubredditUrl } from '../lib/utils';

interface RecommendationsViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  recommendations: RecommendedSub[];
  discreetMode: boolean;
  onToggleJoinQueue: (name: string) => void;
  onDismissRec: (name: string) => void;
  onOpenBridgeDiscover: () => void;
}

export function RecommendationsView({
  subreddits,
  feeds,
  recommendations,
  discreetMode,
  onToggleJoinQueue,
  onDismissRec,
  onOpenBridgeDiscover,
}: RecommendationsViewProps) {
  const [scope, setScope] = useState<'universal' | string>('universal');
  const [nsfwFilter, setNsfwFilter] = useState<'all' | 'nsfw' | 'sfw'>('all');
  const [search, setSearch] = useState('');

  const feedNameById = useMemo(() => new Map(feeds.map((f) => [f.id, f.name])), [feeds]);
  const joinedLower = useMemo(
    () => new Set(subreddits.map((s) => s.name.toLowerCase())),
    [subreddits],
  );

  const visibleRecs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recommendations
      .filter((r) => !r.dismissed && !joinedLower.has(r.name.toLowerCase()))
      .filter((r) => {
        if (scope !== 'universal' && r.feedId !== scope) return false;
        if (nsfwFilter === 'sfw' && r.nsfw) return false;
        if (nsfwFilter === 'nsfw' && !r.nsfw) return false;
        if (q) {
          const hay = `${r.name} ${r.matchedTopic} ${r.description}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.queuedToJoin ? 1 : 0) - (a.queuedToJoin ? 1 : 0) || b.subscribers - a.subscribers);
  }, [recommendations, joinedLower, scope, nsfwFilter, search]);

  const queuedCount = useMemo(
    () => recommendations.filter((r) => r.queuedToJoin && !r.dismissed).length,
    [recommendations],
  );

  const countByFeed = useMemo(() => {
    const map = new Map<string, number>();
    for (const r of recommendations) {
      if (r.dismissed || !r.feedId || joinedLower.has(r.name.toLowerCase())) continue;
      map.set(r.feedId, (map.get(r.feedId) ?? 0) + 1);
    }
    return map;
  }, [recommendations, joinedLower]);

  const maskClass = discreetMode ? 'blur-[5px] hover:blur-none transition-all' : '';

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-lg border border-[#1E293B] bg-[#111827] px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-[#F8FAFC]">
            Recommendations — Universal & Per Category
          </h2>
          <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
            {visibleRecs.length} unjoined communities matched · {queuedCount} queued to join via Update All Changes
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenBridgeDiscover}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] whitespace-nowrap shrink-0"
        >
          <Radar className="w-3.5 h-3.5" />
          Discover Live via Console
        </button>
      </div>

      {/* Universal + Per-Category Selector */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setScope('universal')}
          className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap tabular-nums ${
            scope === 'universal'
              ? 'border-[#F97316] bg-[#F97316]/15 text-[#F8FAFC]'
              : 'border-[#1E293B] bg-[#111827] text-[#94A3B8] hover:text-[#F8FAFC]'
          }`}
        >
          Universal Feed ({recommendations.filter((r) => !r.dismissed && !joinedLower.has(r.name.toLowerCase())).length})
        </button>

        {feeds
          .filter((f) => (countByFeed.get(f.id) ?? 0) > 0)
          .map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setScope(f.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap tabular-nums ${
                scope === f.id
                  ? 'border-[#F97316] bg-[#F97316]/15 text-[#F8FAFC]'
                  : 'border-[#1E293B] bg-[#111827] text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              {f.name} ({countByFeed.get(f.id) ?? 0})
            </button>
          ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative flex-1 min-w-[200px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter recommendations or topic..."
            className="w-full rounded-md border border-[#1E293B] bg-[#111827] pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
          />
        </div>
        <select
          value={nsfwFilter}
          onChange={(e) => setNsfwFilter(e.target.value as 'all' | 'nsfw' | 'sfw')}
          aria-label="Filter recommendations SFW or NSFW"
          className="rounded-md border border-[#1E293B] bg-[#111827] px-2.5 py-1.5 text-xs text-[#E2E8F0]"
        >
          <option value="all">SFW + NSFW</option>
          <option value="nsfw">NSFW only (18+)</option>
          <option value="sfw">SFW only</option>
        </select>
      </div>

      {/* Recommendation List */}
      {visibleRecs.length === 0 ? (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-14 text-center space-y-2">
          <p className="text-sm font-medium text-[#F8FAFC]">No recommendations in this feed yet</p>
          <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
            Run <strong>Discover Live via Console</strong> on your logged-in Reddit tab to search related SFW and 18+ communities for every category automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {visibleRecs.map((rec) => (
            <div
              key={rec.name}
              className="rounded-lg border border-[#1E293B] bg-[#111827] p-4 flex flex-col justify-between gap-3 hover:border-[#2D3B52] transition-colors"
            >
              <div className="space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <a
                      href={safeSubredditUrl(rec.name)}
                      target="_blank"
                      rel="noreferrer"
                      className={`text-sm font-semibold text-[#F8FAFC] hover:text-[#F97316] inline-flex items-center gap-1 ${maskClass}`}
                    >
                      r/{rec.name}
                      <ExternalLink className="w-3 h-3 text-[#64748B] shrink-0" />
                    </a>
                    <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                      <span className="font-mono">{formatCompactNumber(rec.subscribers)} members</span>
                      <span>·</span>
                      <span>Topic: {rec.matchedTopic}</span>
                      {rec.feedId && (
                        <>
                          <span>·</span>
                          <span className="text-[#94A3B8]">
                            {feedNameById.get(rec.feedId) || 'Feed'}
                          </span>
                        </>
                      )}
                      {rec.nsfw && (
                        <>
                          <span>·</span>
                          <span className="text-[#EF4444]">NSFW</span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onDismissRec(rec.name)}
                    className="p-1 text-[#64748B] hover:text-[#F8FAFC] rounded hover:bg-[#1E293B]"
                    title="Dismiss recommendation"
                    aria-label={`Dismiss r/${rec.name}`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {rec.description && (
                  <p className="text-xs text-[#94A3B8] line-clamp-2">{rec.description}</p>
                )}
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#1E293B]">
                <a
                  href={safeSubredditUrl(rec.name)}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
                >
                  Preview on Reddit
                </a>
                <button
                  type="button"
                  onClick={() => onToggleJoinQueue(rec.name)}
                  className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    rec.queuedToJoin
                      ? 'border border-[#22C55E]/50 bg-[#22C55E]/10 text-[#22C55E]'
                      : 'bg-[#F97316] text-[#0B0F17] hover:bg-[#EA580C]'
                  }`}
                >
                  {rec.queuedToJoin ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Queued to Join
                    </>
                  ) : (
                    <>
                      <Plus className="w-3.5 h-3.5" />
                      Join
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
