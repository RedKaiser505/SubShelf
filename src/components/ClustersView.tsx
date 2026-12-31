import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  GitMerge,
  Search,
  Trash2,
} from 'lucide-react';
import type { CustomFeed, Subreddit } from '../types';
import { buildTopicClusters } from '../lib/clusters';
import {
  formatCompactNumber,
  formatRelativeDays,
  getStatusLabel,
  getStatusTextColor,
  safeSubredditUrl,
} from '../lib/utils';

interface ClustersViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  discreetMode: boolean;
  onMoveSubreddits: (names: string[], targetFeedId: string | null) => void;
  onToggleQueueUnsub: (names: string[], value: boolean) => void;
}

export function ClustersView({
  subreddits,
  feeds,
  discreetMode,
  onMoveSubreddits,
  onToggleQueueUnsub,
}: ClustersViewProps) {
  const [search, setSearch] = useState('');
  const [onlySplit, setOnlySplit] = useState(false);
  const [nsfwFilter, setNsfwFilter] = useState<'all' | 'sfw' | 'nsfw'>('all');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const feedNameById = useMemo(() => new Map(feeds.map((f) => [f.id, f.name])), [feeds]);

  const clusters = useMemo(() => {
    const filteredSubs = subreddits.filter((s) => {
      if (nsfwFilter === 'sfw' && s.nsfw) return false;
      if (nsfwFilter === 'nsfw' && !s.nsfw) return false;
      return true;
    });
    const all = buildTopicClusters(filteredSubs, 2);
    const q = search.trim().toLowerCase();
    return all.filter((c) => {
      if (onlySplit && !c.hasCrossFeedSplit) return false;
      if (q) {
        const hit =
          c.label.toLowerCase().includes(q) ||
          c.members.some((m) => m.name.toLowerCase().includes(q));
        if (!hit) return false;
      }
      return true;
    });
  }, [subreddits, nsfwFilter, onlySplit, search]);

  const stats = useMemo(() => {
    const clusteredSubs = clusters.reduce((sum, c) => sum + c.members.length, 0);
    const splitAcrossFeeds = clusters.filter((c) => c.hasCrossFeedSplit).length;
    return {
      clusterCount: clusters.length,
      clusteredSubs,
      splitAcrossFeeds,
    };
  }, [clusters]);

  const toggleCluster = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const maskClass = discreetMode ? 'blur-[5px] hover:blur-none transition-all' : '';

  return (
    <div className="space-y-4">
      {/* Header Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-3.5">
          <p className="text-xs text-[#94A3B8]">Same-Topic Clusters</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
            {stats.clusterCount}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Grouped 100% locally & privately</p>
        </div>
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-3.5">
          <p className="text-xs text-[#94A3B8]">Related / Overlapping Subs</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F97316] tabular-nums">
            {stats.clusteredSubs}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Share stems or identical topic focus</p>
        </div>
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-3.5">
          <p className="text-xs text-[#94A3B8]">Split Across Multiple Feeds</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-[#F59E0B] tabular-nums">
            {stats.splitAcrossFeeds}
          </p>
          <p className="text-[11px] text-[#64748B] mt-0.5">Ready to merge into one feed</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative min-w-[200px] max-w-xs flex-1">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter topic or r/name..."
              className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
            />
          </div>

          <select
            value={nsfwFilter}
            onChange={(e) => setNsfwFilter(e.target.value as 'all' | 'sfw' | 'nsfw')}
            aria-label="Filter clusters SFW or NSFW"
            className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#E2E8F0]"
          >
            <option value="all">SFW + NSFW</option>
            <option value="nsfw">NSFW only (18+)</option>
            <option value="sfw">SFW only</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#CBD5E1] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlySplit}
              onChange={(e) => setOnlySplit(e.target.checked)}
              className="accent-[#F97316]"
            />
            Only split across feeds
          </label>
        </div>

        <button
          type="button"
          onClick={() =>
            setExpanded(
              expanded.size === clusters.length
                ? new Set()
                : new Set(clusters.slice(0, 40).map((c) => c.id)),
            )
          }
          className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#E2E8F0] hover:border-[#334155] whitespace-nowrap"
        >
          {expanded.size > 0 ? 'Collapse All' : 'Expand Top Clusters'}
        </button>
      </div>

      {/* Cluster Cards */}
      {clusters.length === 0 ? (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-12 text-center text-xs text-[#64748B]">
          No overlapping same-topic clusters found for these filters.
        </div>
      ) : (
        <div className="space-y-2.5">
          {clusters.slice(0, 80).map((cluster) => {
            const isOpen = expanded.has(cluster.id);
            const primaryFeedId = cluster.primarySub.feedId;
            const duplicates = cluster.members.slice(1).filter((m) => !m.whitelisted);
            const feedNames = cluster.feedIds
              .map((fid) => (fid === '__unsorted__' ? 'Unsorted' : feedNameById.get(fid) || 'Feed'))
              .join(' · ');

            return (
              <section
                key={cluster.id}
                className="rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-[#161F30]/60 transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleCluster(cluster.id)}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className={`text-sm font-semibold text-[#F8FAFC] ${maskClass}`}>
                          {cluster.label}
                        </span>
                        <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
                          {cluster.members.length} related subs
                        </span>
                        {cluster.nsfwCount > 0 && (
                          <span className="text-xs text-[#EF4444]">
                            · {cluster.nsfwCount} NSFW
                          </span>
                        )}
                        {cluster.hasCrossFeedSplit && (
                          <span className="text-xs text-[#F59E0B]">· Split across feeds</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                        Primary: <span className={maskClass}>r/{cluster.primarySub.name}</span> · {feedNames}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    {cluster.hasCrossFeedSplit && primaryFeedId && (
                      <button
                        type="button"
                        onClick={() =>
                          onMoveSubreddits(
                            cluster.members.map((m) => m.name),
                            primaryFeedId,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#F97316]/40 bg-[#F97316]/10 px-2.5 py-1 text-xs font-medium text-[#F97316] hover:bg-[#F97316]/20 whitespace-nowrap"
                      >
                        <GitMerge className="w-3 h-3" />
                        Club Together
                      </button>
                    )}

                    {duplicates.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          onToggleQueueUnsub(
                            duplicates.map((d) => d.name),
                            true,
                          )
                        }
                        className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1 text-xs text-[#94A3B8] hover:text-[#EF4444] hover:border-[#EF4444]/40 whitespace-nowrap"
                      >
                        <Trash2 className="w-3 h-3" />
                        Queue {duplicates.length} Smaller
                      </button>
                    )}
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-[#1E293B] divide-y divide-[#1E293B]/70">
                    {cluster.members.map((sub, idx) => (
                      <div
                        key={sub.name}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-xs hover:bg-[#161F30]/40"
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <a
                            href={safeSubredditUrl(sub.name)}
                            target="_blank"
                            rel="noreferrer"
                            className={`text-sm font-medium text-[#F8FAFC] hover:text-[#F97316] inline-flex items-center gap-1 ${maskClass}`}
                          >
                            r/{sub.name}
                            <ExternalLink className="w-3 h-3 text-[#64748B]" />
                          </a>
                          {idx === 0 && (
                            <span className="text-[11px] text-[#22C55E]">· Primary</span>
                          )}
                          <span className={`text-[11px] ${getStatusTextColor(sub.status)}`}>
                            · {getStatusLabel(sub.status)}
                          </span>
                          <span className="text-[11px] text-[#64748B] truncate">
                            · {sub.feedId ? feedNameById.get(sub.feedId) || 'Unsorted' : 'Unsorted'}
                          </span>
                        </div>
                        <div className="flex items-center gap-4 font-mono tabular-nums text-[#94A3B8] shrink-0">
                          <span>{formatCompactNumber(sub.subscribers)} subs</span>
                          <span>{formatRelativeDays(sub.daysSinceLastPost)}</span>
                          <span className="text-[#E2E8F0]">idx {sub.engagementScore}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
