import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  CloudUpload,
  ExternalLink,
  FolderPlus,
  Pencil,
  Pin,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  CustomFeed,
  Subreddit,
  SubredditStatus,
  ViewFilterPreset,
} from '../types';
import {
  buildMultiredditUrls,
  formatCompactNumber,
  formatRelativeDays,
  getStatusLabel,
  getStatusTextColor,
  safeSubredditUrl,
} from '../lib/utils';

interface FeedsViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  preset: ViewFilterPreset;
  redditConnected: boolean;
  discreetMode?: boolean;
  onClearPreset: () => void;
  onToggleCollapse: (feedId: string) => void;
  onSetAllCollapsed: (collapsed: boolean) => void;
  onCreateFeed: (name: string, description: string) => void;
  onRenameFeed: (feedId: string, name: string) => void;
  onDeleteFeed: (feedId: string) => void;
  onSplitFeed: (feedId: string) => void;
  onSyncFeedToReddit: (feedId: string) => Promise<void>;
  onMoveSubreddits: (names: string[], targetFeedId: string | null) => void;
  onToggleWhitelist: (names: string[], value: boolean) => void;
  onToggleQueueUnsub: (names: string[], value: boolean) => void;
  onTogglePin: (name: string) => void;
  onSendToAISort: (names: string[]) => void;
}

type SortMode = 'name' | 'subscribers' | 'engagement' | 'stalest';

const UNSORTED_ID = '__unsorted__';
const ROW_PAGE_SIZE = 40;

export function FeedsView({
  subreddits,
  feeds,
  preset,
  redditConnected,
  discreetMode = false,
  onClearPreset,
  onToggleCollapse,
  onSetAllCollapsed,
  onCreateFeed,
  onRenameFeed,
  onDeleteFeed,
  onSplitFeed,
  onSyncFeedToReddit,
  onMoveSubreddits,
  onToggleWhitelist,
  onToggleQueueUnsub,
  onTogglePin,
  onSendToAISort,
}: FeedsViewProps) {
  const [search, setSearch] = useState(preset.search ?? '');
  const [statusFilter, setStatusFilter] = useState<SubredditStatus | 'all'>(
    preset.status && preset.status !== 'unsorted' && preset.status !== 'queued' && preset.status !== 'whitelisted'
      ? preset.status
      : 'all',
  );
  const [nsfwFilter, setNsfwFilter] = useState<'all' | 'sfw' | 'nsfw'>('all');
  const [feedScope, setFeedScope] = useState<string>(preset.feedId ?? 'all');
  const [sortMode, setSortMode] = useState<SortMode>('engagement');
  const [hideEmpty, setHideEmpty] = useState(true);
  const [unsortedCollapsed, setUnsortedCollapsed] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState<Record<string, number>>({});
  const [bulkTargetFeed, setBulkTargetFeed] = useState<string>(feeds[0]?.id ?? UNSORTED_ID);

  const [creatingFeed, setCreatingFeed] = useState(false);
  const [newFeedName, setNewFeedName] = useState('');
  const [newFeedDesc, setNewFeedDesc] = useState('');
  const [editingFeedId, setEditingFeedId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [syncingFeedId, setSyncingFeedId] = useState<string | null>(null);

  const query = search.trim().toLowerCase();

  const grouped = useMemo(() => {
    const compare = (a: Subreddit, b: Subreddit) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      switch (sortMode) {
        case 'subscribers':
          return b.subscribers - a.subscribers;
        case 'engagement':
          return b.engagementScore - a.engagementScore || b.subscribers - a.subscribers;
        case 'stalest':
          return b.daysSinceLastPost - a.daysSinceLastPost;
        case 'name':
        default:
          return a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      }
    };

    const filtered = subreddits.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (nsfwFilter === 'sfw' && s.nsfw) return false;
      if (nsfwFilter === 'nsfw' && !s.nsfw) return false;
      if (query) {
        const hay = `${s.name} ${s.title} ${s.description}`.toLowerCase();
        if (!hay.includes(query)) return false;
      }
      return true;
    });

    const totalCountsByFeed = new Map<string, number>();
    for (const s of subreddits) {
      const k = s.feedId ?? UNSORTED_ID;
      totalCountsByFeed.set(k, (totalCountsByFeed.get(k) ?? 0) + 1);
    }

    const byFeed = new Map<string, Subreddit[]>();
    for (const s of filtered) {
      const k = s.feedId ?? UNSORTED_ID;
      const list = byFeed.get(k) ?? [];
      list.push(s);
      byFeed.set(k, list);
    }
    for (const list of byFeed.values()) list.sort(compare);

    return { byFeed, totalCountsByFeed, filteredTotal: filtered.length };
  }, [subreddits, statusFilter, nsfwFilter, query, sortMode]);

  const orderedGroups = useMemo(() => {
    const sortedFeeds = [...feeds].sort((a, b) => a.sortOrder - b.sortOrder);
    const items: Array<{ id: string; feed: CustomFeed | null; label: string; desc: string }> = [
      {
        id: UNSORTED_ID,
        feed: null,
        label: 'Unsorted Inbox',
        desc: 'Subreddits awaiting keyword rule or AI categorization.',
      },
      ...sortedFeeds.map((f) => ({
        id: f.id,
        feed: f,
        label: f.name,
        desc: f.description,
      })),
    ];

    return items.filter((item) => {
      const totalInGroup = grouped.totalCountsByFeed.get(item.id) ?? 0;
      const matchingInGroup = (grouped.byFeed.get(item.id) ?? []).length;
      if (feedScope === 'unsorted') return item.id === UNSORTED_ID;
      if (feedScope === 'overcap') return item.id !== UNSORTED_ID && totalInGroup > 100;
      if (feedScope !== 'all') return item.id === feedScope;
      if (query || statusFilter !== 'all' || nsfwFilter !== 'all') return matchingInGroup > 0;
      if (hideEmpty && item.id !== UNSORTED_ID && totalInGroup === 0) return false;
      return true;
    });
  }, [feeds, grouped, feedScope, query, statusFilter, nsfwFilter, hideEmpty]);

  const toggleSelected = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const toggleSelectGroup = (members: Subreddit[]) => {
    const allSelected = members.length > 0 && members.every((m) => selected.has(m.name));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const m of members) {
        if (allSelected) next.delete(m.name);
        else next.add(m.name);
      }
      return next;
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFeedName.trim();
    if (!name) return;
    onCreateFeed(name, newFeedDesc.trim());
    setNewFeedName('');
    setNewFeedDesc('');
    setCreatingFeed(false);
  };

  const handleRenameSubmit = (feedId: string) => {
    const trimmed = editingName.trim();
    if (trimmed) onRenameFeed(feedId, trimmed);
    setEditingFeedId(null);
  };

  const handleSync = async (feedId: string) => {
    setSyncingFeedId(feedId);
    try {
      await onSyncFeedToReddit(feedId);
    } finally {
      setSyncingFeedId(null);
    }
  };

  const selectedArray = Array.from(selected);
  const allExpanded = feeds.every((f) => !f.isCollapsed) && !unsortedCollapsed;

  return (
    <div className="space-y-4 pb-20">
      {/* Compact Command Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter r/name or description..."
              className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
            />
          </div>

          <select
            value={feedScope}
            onChange={(e) => {
              setFeedScope(e.target.value);
              onClearPreset();
            }}
            aria-label="Filter by feed"
            className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#F97316]"
          >
            <option value="all">All feeds ({feeds.length + 1})</option>
            <option value="overcap">Over 100 cap only</option>
            <option value="unsorted">Unsorted Inbox</option>
            {feeds.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name} ({grouped.totalCountsByFeed.get(f.id) ?? 0})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as SubredditStatus | 'all')}
            aria-label="Filter by activity status"
            className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#F97316]"
          >
            <option value="all">All health states</option>
            <option value="active">Active</option>
            <option value="low">Low Activity</option>
            <option value="dormant">Dormant</option>
            <option value="restricted">Restricted</option>
          </select>

          <select
            value={nsfwFilter}
            onChange={(e) => setNsfwFilter(e.target.value as 'all' | 'sfw' | 'nsfw')}
            aria-label="Filter SFW or NSFW"
            className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#F97316]"
          >
            <option value="all">SFW + NSFW</option>
            <option value="sfw">SFW only</option>
            <option value="nsfw">NSFW only (18+)</option>
          </select>

          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="Sort subreddits"
            className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#E2E8F0] focus:outline-none focus:border-[#F97316]"
          >
            <option value="engagement">Sort: Engagement</option>
            <option value="subscribers">Sort: Subscribers</option>
            <option value="stalest">Sort: Stalest first</option>
            <option value="name">Sort: A–Z</option>
          </select>

          <label className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={hideEmpty}
              onChange={(e) => setHideEmpty(e.target.checked)}
              className="accent-[#F97316] rounded"
            />
            Hide empty
          </label>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = allExpanded;
              setUnsortedCollapsed(next);
              onSetAllCollapsed(next);
            }}
            className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#334155] transition-colors whitespace-nowrap"
          >
            {allExpanded ? 'Collapse All' : 'Expand All'}
          </button>
          <button
            type="button"
            onClick={() => setCreatingFeed((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-3 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] transition-colors whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            New Feed
          </button>
        </div>
      </div>

      {/* Inline New Feed Creator */}
      {creatingFeed && (
        <form
          onSubmit={handleCreateSubmit}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 rounded-lg border border-[#2D3B52] bg-[#161F30] px-4 py-3"
        >
          <input
            type="text"
            value={newFeedName}
            onChange={(e) => setNewFeedName(e.target.value)}
            placeholder="Custom feed name (e.g., Robotics & Hardware)"
            autoFocus
            className="flex-1 rounded-md border border-[#2D3B52] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
          />
          <input
            type="text"
            value={newFeedDesc}
            onChange={(e) => setNewFeedDesc(e.target.value)}
            placeholder="Optional description for AI categorization"
            className="flex-1 rounded-md border border-[#2D3B52] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              className="rounded-md bg-[#F97316] px-3.5 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C]"
            >
              Create
            </button>
            <button
              type="button"
              onClick={() => setCreatingFeed(false)}
              className="rounded-md border border-[#2D3B52] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Results count summary */}
      <div className="flex items-center justify-between text-xs text-[#94A3B8] px-1">
        <span className="tabular-nums">
          Showing {grouped.filteredTotal.toLocaleString()} of {subreddits.length.toLocaleString()} subreddits across {orderedGroups.length} collapsible {orderedGroups.length === 1 ? 'group' : 'groups'}
        </span>
        {(query || statusFilter !== 'all' || nsfwFilter !== 'all' || feedScope !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatusFilter('all');
              setNsfwFilter('all');
              setFeedScope('all');
              onClearPreset();
            }}
            className="text-[#F97316] hover:text-[#FB923C]"
          >
            Reset filters
          </button>
        )}
      </div>

      {/* OneTab-Style Collapsible Groups */}
      {orderedGroups.length === 0 ? (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-12 text-center">
          <p className="text-sm font-medium text-[#F8FAFC]">No groups match the current filters</p>
          <p className="text-xs text-[#94A3B8] mt-1">
            Adjust search terms, health state, or feed scope to view your subreddits.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {orderedGroups.map(({ id, feed, label, desc }) => {
            const members = grouped.byFeed.get(id) ?? [];
            const totalInGroup = grouped.totalCountsByFeed.get(id) ?? 0;
            const isUnsorted = id === UNSORTED_ID;
            const isCollapsed = isUnsorted ? unsortedCollapsed : Boolean(feed?.isCollapsed);
            const overCap = !isUnsorted && totalInGroup > 100;
            const activeCount = members.filter((m) => m.status === 'active').length;
            const activePct = members.length ? Math.round((activeCount / members.length) * 100) : 0;
            const groupUrls = buildMultiredditUrls(
              members.map((m) => m.name),
              100,
            );
            const allGroupSelected =
              members.length > 0 && members.every((m) => selected.has(m.name));
            const limit = visibleLimit[id] ?? ROW_PAGE_SIZE;
            const visibleMembers = members.slice(0, limit);

            return (
              <section
                key={id}
                className="rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden"
              >
                {/* Collapsible Group Header */}
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-[#111827] hover:bg-[#161F30]/60 transition-colors">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        isUnsorted
                          ? setUnsortedCollapsed((v) => !v)
                          : onToggleCollapse(id)
                      }
                      className="inline-flex items-center justify-center w-6 h-6 rounded text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B] shrink-0"
                      aria-label={isCollapsed ? `Expand ${label}` : `Collapse ${label}`}
                    >
                      {isCollapsed ? (
                        <ChevronRight className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>

                    {!isUnsorted && editingFeedId === id ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingName}
                          onChange={(e) => setEditingName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleRenameSubmit(id);
                            if (e.key === 'Escape') setEditingFeedId(null);
                          }}
                          autoFocus
                          className="rounded border border-[#F97316] bg-[#0B0F17] px-2 py-0.5 text-sm text-[#F8FAFC] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameSubmit(id)}
                          className="p-1 text-[#22C55E] hover:bg-[#1E293B] rounded"
                          aria-label="Save name"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingFeedId(null)}
                          className="p-1 text-[#94A3B8] hover:bg-[#1E293B] rounded"
                          aria-label="Cancel rename"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          isUnsorted
                            ? setUnsortedCollapsed((v) => !v)
                            : onToggleCollapse(id)
                        }
                        className="text-left min-w-0 flex flex-wrap items-baseline gap-x-2"
                      >
                        <span className="text-sm font-semibold text-[#F8FAFC] truncate">
                          {label}
                        </span>
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            overCap ? 'text-[#F59E0B] font-medium' : 'text-[#94A3B8]'
                          }`}
                        >
                          {isUnsorted
                            ? `${members.length} subs`
                            : `${totalInGroup} / 100`}
                        </span>
                        {overCap && (
                          <span className="text-xs text-[#F59E0B]">· Over cap</span>
                        )}
                        <span className="text-xs text-[#64748B] tabular-nums hidden sm:inline">
                          · {activePct}% active
                        </span>
                        {!isUnsorted && feed?.syncedWithReddit && (
                          <span className="text-xs text-[#22C55E] hidden md:inline">
                            · Synced
                          </span>
                        )}
                      </button>
                    )}
                  </div>

                  {/* Group Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {isUnsorted && members.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onSendToAISort(members.map((m) => m.name))}
                        className="inline-flex items-center gap-1 rounded border border-[#F97316]/40 bg-[#F97316]/10 px-2.5 py-1 text-xs font-medium text-[#F97316] hover:bg-[#F97316]/20 whitespace-nowrap"
                      >
                        <Sparkles className="w-3 h-3" />
                        AI Sort Inbox
                      </button>
                    )}

                    {overCap && (
                      <button
                        type="button"
                        onClick={() => onSplitFeed(id)}
                        className="inline-flex items-center gap-1 rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-2.5 py-1 text-xs font-medium text-[#F59E0B] hover:bg-[#F59E0B]/20 whitespace-nowrap"
                      >
                        <Scissors className="w-3 h-3" />
                        Auto-Split
                      </button>
                    )}

                    {!isUnsorted && redditConnected && !overCap && totalInGroup > 0 && (
                      <button
                        type="button"
                        disabled={syncingFeedId === id}
                        onClick={() => handleSync(id)}
                        className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1 text-xs text-[#E2E8F0] hover:border-[#334155] disabled:opacity-50 whitespace-nowrap"
                      >
                        <CloudUpload className="w-3 h-3" />
                        {syncingFeedId === id ? 'Syncing...' : 'Sync Feed'}
                      </button>
                    )}

                    {groupUrls.length > 0 && (
                      <a
                        href={groupUrls[0]}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1 text-xs text-[#E2E8F0] hover:border-[#334155] whitespace-nowrap"
                      >
                        <ExternalLink className="w-3 h-3" />
                        {groupUrls.length > 1 ? `Open 1/${groupUrls.length}` : 'Open Feed'}
                      </a>
                    )}

                    {!isUnsorted && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingFeedId(id);
                            setEditingName(label);
                          }}
                          className="p-1.5 rounded text-[#64748B] hover:text-[#F8FAFC] hover:bg-[#1E293B]"
                          aria-label={`Rename ${label}`}
                          title="Rename feed"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteFeed(id)}
                          className="p-1.5 rounded text-[#64748B] hover:text-[#EF4444] hover:bg-[#1E293B]"
                          aria-label={`Delete ${label}`}
                          title="Delete feed (moves subs to Unsorted)"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Expanded OneTab Dense Rows */}
                {!isCollapsed && (
                  <div className="border-t border-[#1E293B]">
                    {desc && (
                      <div className="px-4 py-2 text-xs text-[#64748B] bg-[#0B0F17]/50 border-b border-[#1E293B] flex items-center justify-between gap-4">
                        <span className="truncate">{desc}</span>
                        {members.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleSelectGroup(members)}
                            className="text-[#94A3B8] hover:text-[#F8FAFC] shrink-0 whitespace-nowrap"
                          >
                            {allGroupSelected ? 'Deselect group' : `Select all ${members.length}`}
                          </button>
                        )}
                      </div>
                    )}

                    {members.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-[#64748B]">
                        No subreddits in this group. Move items here or run Auto-Sort.
                      </div>
                    ) : (
                      <>
                        {/* Column header */}
                        <div className="hidden md:grid grid-cols-[28px_minmax(0,1.6fr)_100px_80px_80px_76px_150px_68px] items-center gap-3 px-4 h-8 text-[11px] font-medium text-[#64748B] border-b border-[#1E293B] bg-[#0B0F17]/30">
                          <span />
                          <span>Subreddit</span>
                          <span>Health</span>
                          <span className="text-right">Members</span>
                          <span className="text-right">Last Post</span>
                          <span className="text-right">Index</span>
                          <span>Custom Feed</span>
                          <span className="text-right">Actions</span>
                        </div>

                        <div className="divide-y divide-[#1E293B]/80">
                          {visibleMembers.map((sub) => {
                            const isChecked = selected.has(sub.name);
                            return (
                              <div
                                key={sub.name}
                                className={`grid grid-cols-[28px_minmax(0,1fr)_auto] md:grid-cols-[28px_minmax(0,1.6fr)_100px_80px_80px_76px_150px_68px] items-center gap-3 px-4 min-h-[38px] py-1.5 transition-colors ${
                                  isChecked ? 'bg-[#F97316]/8' : 'hover:bg-[#161F30]/60'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => toggleSelected(sub.name)}
                                  aria-label={`Select r/${sub.name}`}
                                  className="accent-[#F97316] cursor-pointer"
                                />

                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    {sub.pinned && (
                                      <Pin className="w-3 h-3 text-[#F97316] shrink-0" />
                                    )}
                                    <a
                                      href={safeSubredditUrl(sub.name)}
                                      target="_blank"
                                      rel="noreferrer"
                                      className={`text-sm font-medium text-[#F8FAFC] hover:text-[#F97316] truncate ${
                                        discreetMode ? 'blur-[5px] hover:blur-none transition-all' : ''
                                      }`}
                                    >
                                      r/{sub.name}
                                    </a>
                                    {sub.nsfw && (
                                      <span className="text-[11px] text-[#EF4444] shrink-0">
                                        · NSFW
                                      </span>
                                    )}
                                    {sub.whitelisted && (
                                      <span className="text-[11px] text-[#22C55E] shrink-0">
                                        · Kept
                                      </span>
                                    )}
                                    {sub.queuedForUnsub && (
                                      <span className="text-[11px] text-[#F59E0B] shrink-0">
                                        · Unsub queued
                                      </span>
                                    )}
                                  </div>
                                  {sub.aiReason && (
                                    <p className="text-[11px] text-[#64748B] truncate">
                                      {sub.aiReason}
                                    </p>
                                  )}
                                </div>

                                <span
                                  className={`hidden md:inline text-xs font-medium whitespace-nowrap ${getStatusTextColor(
                                    sub.status,
                                  )}`}
                                >
                                  {getStatusLabel(sub.status)}
                                </span>

                                <span className="hidden md:inline font-mono text-xs text-[#94A3B8] text-right tabular-nums">
                                  {formatCompactNumber(sub.subscribers)}
                                </span>

                                <span className="hidden md:inline font-mono text-xs text-[#94A3B8] text-right tabular-nums">
                                  {formatRelativeDays(sub.daysSinceLastPost)}
                                </span>

                                <span className="hidden md:inline font-mono text-xs text-[#E2E8F0] text-right tabular-nums">
                                  {sub.engagementScore}
                                </span>

                                <select
                                  value={sub.feedId ?? UNSORTED_ID}
                                  onChange={(e) =>
                                    onMoveSubreddits(
                                      [sub.name],
                                      e.target.value === UNSORTED_ID ? null : e.target.value,
                                    )
                                  }
                                  aria-label={`Move r/${sub.name} to feed`}
                                  className="hidden md:block w-full rounded border border-[#1E293B] bg-[#0B0F17] px-2 py-1 text-xs text-[#CBD5E1] focus:outline-none focus:border-[#F97316]"
                                >
                                  <option value={UNSORTED_ID}>Unsorted</option>
                                  {feeds.map((f) => (
                                    <option key={f.id} value={f.id}>
                                      {f.name}
                                    </option>
                                  ))}
                                </select>

                                <div className="flex items-center justify-end gap-1 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => onTogglePin(sub.name)}
                                    className={`p-1 rounded hover:bg-[#1E293B] ${
                                      sub.pinned ? 'text-[#F97316]' : 'text-[#64748B] hover:text-[#F8FAFC]'
                                    }`}
                                    title={sub.pinned ? 'Unpin' : 'Pin to top'}
                                    aria-label={sub.pinned ? `Unpin r/${sub.name}` : `Pin r/${sub.name}`}
                                  >
                                    <Pin className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onToggleQueueUnsub([sub.name], !sub.queuedForUnsub)
                                    }
                                    className={`p-1 rounded hover:bg-[#1E293B] ${
                                      sub.queuedForUnsub
                                        ? 'text-[#EF4444]'
                                        : 'text-[#64748B] hover:text-[#EF4444]'
                                    }`}
                                    title={
                                      sub.queuedForUnsub
                                        ? 'Remove from unsubscribe queue'
                                        : 'Queue for unsubscribe'
                                    }
                                    aria-label={`Queue unsubscribe r/${sub.name}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {members.length > visibleMembers.length && (
                          <div className="flex items-center justify-between px-4 py-2.5 border-t border-[#1E293B] bg-[#0B0F17]/40 text-xs text-[#94A3B8]">
                            <span className="tabular-nums">
                              Showing {visibleMembers.length} of {members.length}
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleLimit((prev) => ({
                                    ...prev,
                                    [id]: (prev[id] ?? ROW_PAGE_SIZE) + ROW_PAGE_SIZE,
                                  }))
                                }
                                className="text-[#F97316] hover:text-[#FB923C] font-medium"
                              >
                                Show {Math.min(ROW_PAGE_SIZE, members.length - visibleMembers.length)} more
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setVisibleLimit((prev) => ({ ...prev, [id]: members.length }))
                                }
                                className="text-[#CBD5E1] hover:text-[#F8FAFC]"
                              >
                                Show all
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Sticky Bulk Action Bar */}
      {selectedArray.length > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-2rem)] max-w-4xl rounded-lg border border-[#2D3B52] bg-[#161F30] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs font-semibold text-[#F8FAFC] tabular-nums">
              {selectedArray.length} selected
            </span>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              Clear
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={bulkTargetFeed}
              onChange={(e) => setBulkTargetFeed(e.target.value)}
              aria-label="Bulk move target feed"
              className="rounded-md border border-[#2D3B52] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#F8FAFC]"
            >
              <option value={UNSORTED_ID}>Unsorted Inbox</option>
              {feeds.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                onMoveSubreddits(
                  selectedArray,
                  bulkTargetFeed === UNSORTED_ID ? null : bulkTargetFeed,
                );
                setSelected(new Set());
              }}
              className="rounded-md bg-[#F97316] px-3 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] whitespace-nowrap"
            >
              Move Selected
            </button>
            <button
              type="button"
              onClick={() => {
                onSendToAISort(selectedArray);
                setSelected(new Set());
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#2D3B52] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#E2E8F0] hover:border-[#F97316] whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
              AI Sort
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleWhitelist(selectedArray, true);
                setSelected(new Set());
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#2D3B52] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#22C55E] hover:border-[#22C55E] whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Keep
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleQueueUnsub(selectedArray, true);
                setSelected(new Set());
              }}
              className="inline-flex items-center gap-1 rounded-md border border-[#2D3B52] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#EF4444] hover:border-[#EF4444] whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Queue Unsub
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
