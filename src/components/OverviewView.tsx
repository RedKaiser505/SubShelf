import { useMemo } from 'react';
import {
  ArrowRight,
  ExternalLink,
  Layers,
  Scissors,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  ActiveView,
  ActivityLogEntry,
  CustomFeed,
  Subreddit,
  ViewFilterPreset,
} from '../types';
import {
  formatCompactNumber,
  formatRelativeDays,
  getStatusLabel,
  getStatusTextColor,
  safeSubredditUrl,
} from '../lib/utils';

interface OverviewViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  logs: ActivityLogEntry[];
  onNavigate: (view: ActiveView, preset?: ViewFilterPreset) => void;
  onAutoSplitAll: () => void;
}

export function OverviewView({
  subreddits,
  feeds,
  logs,
  onNavigate,
  onAutoSplitAll,
}: OverviewViewProps) {
  const stats = useMemo(() => {
    const total = subreddits.length;
    const active = subreddits.filter((s) => s.status === 'active').length;
    const low = subreddits.filter((s) => s.status === 'low').length;
    const dormant = subreddits.filter((s) => s.status === 'dormant').length;
    const restricted = subreddits.filter((s) => s.status === 'restricted').length;
    const unsorted = subreddits.filter((s) => s.feedId === null).length;
    const queued = subreddits.filter((s) => s.queuedForUnsub).length;
    const avgEngagement = total
      ? Math.round(subreddits.reduce((sum, s) => sum + s.engagementScore, 0) / total)
      : 0;

    const countsByFeed = new Map<string, number>();
    const activeByFeed = new Map<string, number>();
    for (const s of subreddits) {
      if (!s.feedId) continue;
      countsByFeed.set(s.feedId, (countsByFeed.get(s.feedId) ?? 0) + 1);
      if (s.status === 'active') {
        activeByFeed.set(s.feedId, (activeByFeed.get(s.feedId) ?? 0) + 1);
      }
    }

    const overCapFeeds = feeds.filter((f) => (countsByFeed.get(f.id) ?? 0) > 100);

    const chartData = feeds
      .map((f) => {
        const count = countsByFeed.get(f.id) ?? 0;
        const activeCount = activeByFeed.get(f.id) ?? 0;
        return {
          id: f.id,
          name: f.name.length > 16 ? `${f.name.slice(0, 15)}…` : f.name,
          fullName: f.name,
          count,
          activeCount,
          overCap: count > 100,
        };
      })
      .sort((a, b) => b.count - a.count)
      .slice(0, 14);

    const healthBuckets = [
      { label: 'Active (≤14d)', count: active, color: '#22C55E', status: 'active' as const },
      { label: 'Low Activity (15–89d)', count: low, color: '#F59E0B', status: 'low' as const },
      { label: 'Dormant (90d+)', count: dormant, color: '#EF4444', status: 'dormant' as const },
      { label: 'Restricted / Archived', count: restricted, color: '#64748B', status: 'restricted' as const },
    ];

    const topEngaged = [...subreddits]
      .sort((a, b) => b.engagementScore - a.engagementScore || b.postsPerDay - a.postsPerDay)
      .slice(0, 7);

    const stalest = [...subreddits]
      .filter((s) => !s.whitelisted)
      .sort((a, b) => b.daysSinceLastPost - a.daysSinceLastPost)
      .slice(0, 7);

    return {
      total,
      active,
      low,
      dormant,
      restricted,
      unsorted,
      queued,
      avgEngagement,
      overCapFeeds,
      chartData,
      healthBuckets,
      topEngaged,
      stalest,
    };
  }, [subreddits, feeds]);

  const feedNameById = useMemo(() => new Map(feeds.map((f) => [f.id, f.name])), [feeds]);

  if (subreddits.length === 0) {
    return (
      <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-8 py-16 text-center">
        <h2 className="text-xl font-semibold text-[#F8FAFC]">No subreddits loaded yet</h2>
        <p className="mt-2 max-w-md mx-auto text-sm text-[#94A3B8]">
          Connect your Reddit account, import a JSON/CSV export, or restore the sample 1,080-subreddit workspace to start organizing.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('feeds')}
          className="mt-6 inline-flex items-center gap-2 rounded-md bg-[#F97316] px-4 py-2 text-sm font-medium text-[#0B0F17] hover:bg-[#EA580C] transition-colors whitespace-nowrap"
        >
          Open Feeds Workspace
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip — Flat single-elevation grid separated by 1px borders */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('feeds', { feedId: 'all', status: 'all' })}
          className="text-left rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-4 hover:border-[#334155] transition-colors"
        >
          <p className="text-xs font-medium text-[#94A3B8]">Total Subreddits</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#F8FAFC] tabular-nums">
            {stats.total.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            Across {feeds.length} custom feeds
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('feeds', { status: 'active' })}
          className="text-left rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-4 hover:border-[#334155] transition-colors"
        >
          <p className="text-xs font-medium text-[#94A3B8]">Active Ratio</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#22C55E] tabular-nums">
            {stats.total ? `${Math.round((stats.active / stats.total) * 100)}%` : '0%'}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {stats.active.toLocaleString()} active · avg index {stats.avgEngagement}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('autosort')}
          className="text-left rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-4 hover:border-[#334155] transition-colors"
        >
          <p className="text-xs font-medium text-[#94A3B8]">Unsorted Inbox</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#F97316] tabular-nums">
            {stats.unsorted.toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">Ready for AI or rules</p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('cleanup', { inactivityTier: '90' })}
          className="text-left rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-4 hover:border-[#334155] transition-colors"
        >
          <p className="text-xs font-medium text-[#94A3B8]">Cleanup Candidates</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#EF4444] tabular-nums">
            {(stats.dormant + stats.restricted).toLocaleString()}
          </p>
          <p className="mt-1 text-xs text-[#64748B] tabular-nums">
            {stats.queued} queued to unsub
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('feeds', { feedId: 'overcap' })}
          className="text-left rounded-lg border border-[#1E293B] bg-[#111827] px-4 py-4 hover:border-[#334155] transition-colors col-span-2 lg:col-span-1"
        >
          <p className="text-xs font-medium text-[#94A3B8]">Feeds Over 100 Cap</p>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              stats.overCapFeeds.length > 0 ? 'text-[#F59E0B]' : 'text-[#F8FAFC]'
            }`}
          >
            {stats.overCapFeeds.length}
          </p>
          <p className="mt-1 text-xs text-[#64748B]">
            {stats.overCapFeeds.length > 0 ? 'Reddit multireddit limit' : 'All feeds within limit'}
          </p>
        </button>
      </section>

      {/* Actionable banner only when feeds exceed Reddit's 100-sub multireddit cap */}
      {stats.overCapFeeds.length > 0 && (
        <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-lg border border-[#F59E0B]/35 bg-[#F59E0B]/5 px-5 py-3.5">
          <div>
            <p className="text-sm font-medium text-[#F8FAFC]">
              {stats.overCapFeeds.length} custom {stats.overCapFeeds.length === 1 ? 'feed exceeds' : 'feeds exceed'} Reddit&apos;s 100-subreddit multireddit limit
            </p>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              {stats.overCapFeeds.map((f) => f.name).join(' · ')} — split automatically before syncing to Reddit or exporting single-feed links.
            </p>
          </div>
          <button
            type="button"
            onClick={onAutoSplitAll}
            className="inline-flex items-center justify-center gap-2 rounded-md border border-[#F59E0B]/50 bg-[#111827] px-3.5 py-2 text-xs font-medium text-[#F59E0B] hover:bg-[#161F30] transition-colors whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5" />
            Auto-Split Over-Cap Feeds
          </button>
        </section>
      )}

      {/* Charts Row: Feed Volume vs 100 Cap + Activity Health Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 rounded-lg border border-[#1E293B] bg-[#111827] p-5">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Subreddits per Custom Feed</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">
                Dashed line marks Reddit&apos;s 100-subreddit multireddit ceiling
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('feeds')}
              className="text-xs font-medium text-[#F97316] hover:text-[#FB923C] transition-colors whitespace-nowrap shrink-0"
            >
              Manage feeds
            </button>
          </div>

          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.chartData} margin={{ top: 8, right: 12, left: -12, bottom: 24 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={{ stroke: '#1E293B' }}
                  tickLine={false}
                  angle={-28}
                  textAnchor="end"
                  height={56}
                />
                <YAxis
                  tick={{ fill: '#94A3B8', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#161F30' }}
                  contentStyle={{
                    backgroundColor: '#0B0F17',
                    border: '1px solid #2D3B52',
                    borderRadius: '6px',
                    color: '#F8FAFC',
                    fontSize: '12px',
                  }}
                  formatter={(value: unknown, _name: unknown, props: { payload?: { fullName?: string; activeCount?: number } }) => [
                    `${value} subs (${props.payload?.activeCount ?? 0} active)`,
                    props.payload?.fullName ?? 'Feed',
                  ]}
                />
                <ReferenceLine
                  y={100}
                  stroke="#F59E0B"
                  strokeDasharray="4 4"
                  label={{
                    value: '100 cap',
                    position: 'insideTopRight',
                    fill: '#F59E0B',
                    fontSize: 11,
                  }}
                />
                <Bar
                  dataKey="count"
                  radius={[3, 3, 0, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    if (entry && typeof entry.id === 'string') {
                      onNavigate('feeds', { feedId: entry.id });
                    }
                  }}
                >
                  {stats.chartData.map((entry) => (
                    <Cell
                      key={entry.id}
                      fill={entry.overCap ? '#F59E0B' : '#3B82F6'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="rounded-lg border border-[#1E293B] bg-[#111827] p-5 flex flex-col">
          <div className="mb-4">
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Activity Health Breakdown</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Click any tier to inspect or clean up
            </p>
          </div>

          <div className="space-y-4 flex-1">
            {stats.healthBuckets.map((bucket) => {
              const pct = stats.total ? (bucket.count / stats.total) * 100 : 0;
              return (
                <button
                  key={bucket.label}
                  type="button"
                  onClick={() =>
                    bucket.status === 'dormant' || bucket.status === 'restricted'
                      ? onNavigate('cleanup', {
                          inactivityTier: bucket.status === 'restricted' ? 'restricted' : '90',
                        })
                      : onNavigate('feeds', { status: bucket.status })
                  }
                  className="w-full text-left group"
                >
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="text-[#E2E8F0] group-hover:text-[#F8FAFC] font-medium">
                      {bucket.label}
                    </span>
                    <span className="font-mono text-[#94A3B8] tabular-nums">
                      {bucket.count.toLocaleString()} · {pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-sm bg-[#0B0F17] overflow-hidden">
                    <div
                      className="h-full rounded-sm transition-transform origin-left"
                      style={{
                        width: `${Math.max(pct, bucket.count > 0 ? 1.5 : 0)}%`,
                        backgroundColor: bucket.color,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Quick Jump Workflows */}
          <div className="mt-6 pt-4 border-t border-[#1E293B] grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onNavigate('feeds')}
              className="flex flex-col items-start gap-1 rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-2 hover:border-[#334155] transition-colors text-left"
            >
              <Layers className="w-3.5 h-3.5 text-[#94A3B8]" />
              <span className="text-xs font-medium text-[#E2E8F0] whitespace-nowrap">OneTab</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('autosort')}
              className="flex flex-col items-start gap-1 rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-2 hover:border-[#334155] transition-colors text-left"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F97316]" />
              <span className="text-xs font-medium text-[#E2E8F0] whitespace-nowrap">Auto-Sort</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('cleanup')}
              className="flex flex-col items-start gap-1 rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-2 hover:border-[#334155] transition-colors text-left"
            >
              <Trash2 className="w-3.5 h-3.5 text-[#EF4444]" />
              <span className="text-xs font-medium text-[#E2E8F0] whitespace-nowrap">Cleanup</span>
            </button>
          </div>
        </div>
      </section>

      {/* Tables Row: High-Engagement Leaders + Stalest Communities */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#1E293B]">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Highest Engagement</h2>
              <p className="text-xs text-[#94A3B8]">Scored by recency, post velocity, and active density</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('feeds', { status: 'active' })}
              className="text-xs text-[#94A3B8] hover:text-[#F8FAFC] whitespace-nowrap"
            >
              View all
            </button>
          </div>
          <div className="divide-y divide-[#1E293B]">
            {stats.topEngaged.map((sub) => (
              <div
                key={sub.name}
                className="flex items-center justify-between gap-3 px-5 h-11 hover:bg-[#161F30]/60 transition-colors"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <a
                    href={safeSubredditUrl(sub.name)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-medium text-[#F8FAFC] hover:text-[#F97316] truncate inline-flex items-center gap-1"
                  >
                    r/{sub.name}
                    <ExternalLink className="w-3 h-3 text-[#64748B] shrink-0" />
                  </a>
                  <span className="text-xs text-[#64748B] truncate hidden sm:inline">
                    · {sub.feedId ? feedNameById.get(sub.feedId) || 'Unsorted' : 'Unsorted'}
                  </span>
                </div>
                <div className="flex items-center gap-4 shrink-0 font-mono text-xs tabular-nums">
                  <span className="text-[#94A3B8] hidden sm:inline">
                    {formatCompactNumber(sub.subscribers)} subs
                  </span>
                  <span className="text-[#94A3B8]">{sub.postsPerDay}/d</span>
                  <span className="text-[#22C55E] font-medium w-8 text-right">
                    {sub.engagementScore}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#1E293B]">
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">Stalest Communities</h2>
              <p className="text-xs text-[#94A3B8]">Longest time since last observed post</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('cleanup', { inactivityTier: '180' })}
              className="text-xs text-[#F97316] hover:text-[#FB923C] whitespace-nowrap"
            >
              Open queue
            </button>
          </div>
          <div className="divide-y divide-[#1E293B]">
            {stats.stalest.map((sub) => (
              <div
                key={sub.name}
                className="flex items-center justify-between gap-3 px-5 h-11 hover:bg-[#161F30]/60 transition-colors"
              >
                <div className="min-w-0 flex items-center gap-2">
                  <a
                    href={safeSubredditUrl(sub.name)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-medium text-[#E2E8F0] hover:text-[#F97316] truncate"
                  >
                    r/{sub.name}
                  </a>
                  <span className={`text-xs shrink-0 ${getStatusTextColor(sub.status)}`}>
                    · {getStatusLabel(sub.status)}
                  </span>
                </div>
                <div className="flex items-center gap-4 shrink-0 font-mono text-xs tabular-nums">
                  <span className="text-[#94A3B8] hidden sm:inline">
                    {formatCompactNumber(sub.subscribers)} subs
                  </span>
                  <span className="text-[#EF4444]">
                    {formatRelativeDays(sub.daysSinceLastPost)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Recent Workspace Activity */}
      {logs.length > 0 && (
        <section className="rounded-lg border border-[#1E293B] bg-[#111827] px-5 py-4">
          <h2 className="text-xs font-medium text-[#94A3B8] mb-3">Recent Workspace Changes</h2>
          <div className="divide-y divide-[#1E293B]">
            {logs.slice(0, 5).map((entry) => (
              <div
                key={entry.id}
                className="flex items-center justify-between gap-4 py-2 text-xs"
              >
                <span className="text-[#E2E8F0] truncate">{entry.label}</span>
                <span className="font-mono text-[#64748B] shrink-0 tabular-nums">
                  {new Date(entry.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
