import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CloudOff,
  Download,
  ExternalLink,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { CustomFeed, Subreddit, ViewFilterPreset } from '../types';
import { exportAsPlainText, triggerFileDownload } from '../lib/exporters';
import {
  formatCompactNumber,
  formatRelativeDays,
  getStatusLabel,
  getStatusTextColor,
  safeSubredditUrl,
} from '../lib/utils';

interface CleanupViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  preset: ViewFilterPreset;
  redditConnected: boolean;
  onToggleWhitelist: (names: string[], value: boolean) => void;
  onToggleQueueUnsub: (names: string[], value: boolean) => void;
  onRemoveLocally: (names: string[]) => void;
  onExecuteRedditUnsub: (names: string[]) => Promise<void>;
}

type TierFilter = 'all' | '90' | '180' | '365' | 'restricted' | 'queued' | 'whitelisted';

export function CleanupView({
  subreddits,
  feeds,
  preset,
  redditConnected,
  onToggleWhitelist,
  onToggleQueueUnsub,
  onRemoveLocally,
  onExecuteRedditUnsub,
}: CleanupViewProps) {
  const [tier, setTier] = useState<TierFilter>(preset.inactivityTier ?? '90');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [executing, setExecuting] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const feedNameById = useMemo(() => new Map(feeds.map((f) => [f.id, f.name])), [feeds]);

  const counts = useMemo(
    () => ({
      d90: subreddits.filter((s) => s.daysSinceLastPost >= 90 && !s.whitelisted).length,
      d180: subreddits.filter((s) => s.daysSinceLastPost >= 180 && !s.whitelisted).length,
      d365: subreddits.filter((s) => s.daysSinceLastPost >= 365 && !s.whitelisted).length,
      restricted: subreddits.filter((s) => s.status === 'restricted').length,
      queued: subreddits.filter((s) => s.queuedForUnsub).length,
      whitelisted: subreddits.filter((s) => s.whitelisted).length,
    }),
    [subreddits],
  );

  const filtered = useMemo(() => {
    return subreddits
      .filter((s) => {
        switch (tier) {
          case '90':
            return s.daysSinceLastPost >= 90 && !s.whitelisted;
          case '180':
            return s.daysSinceLastPost >= 180 && !s.whitelisted;
          case '365':
            return s.daysSinceLastPost >= 365 && !s.whitelisted;
          case 'restricted':
            return s.status === 'restricted';
          case 'queued':
            return s.queuedForUnsub;
          case 'whitelisted':
            return s.whitelisted;
          case 'all':
          default:
            return s.status !== 'active' || s.queuedForUnsub;
        }
      })
      .sort((a, b) => b.daysSinceLastPost - a.daysSinceLastPost);
  }, [subreddits, tier]);

  const queuedList = useMemo(
    () => subreddits.filter((s) => s.queuedForUnsub).map((s) => s.name),
    [subreddits],
  );

  const toggleSelect = (name: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const allSelected = filtered.length > 0 && filtered.every((s) => selected.has(s.name));
    setSelected(allSelected ? new Set() : new Set(filtered.map((s) => s.name)));
  };

  const handleExportQueue = () => {
    const queueSubs = subreddits.filter((s) => s.queuedForUnsub);
    if (queueSubs.length === 0) return;
    triggerFileDownload(
      exportAsPlainText(queueSubs),
      `subshelf-unsubscribe-queue-${queueSubs.length}.txt`,
      'text/plain;charset=utf-8',
    );
  };

  const handleConfirmExecute = async () => {
    setConfirmOpen(false);
    setExecError(null);
    if (queuedList.length === 0) return;

    if (!redditConnected) {
      onRemoveLocally(queuedList);
      return;
    }

    setExecuting(true);
    try {
      await onExecuteRedditUnsub(queuedList);
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Failed to unsubscribe on Reddit.');
    } finally {
      setExecuting(false);
    }
  };

  const selectedArray = Array.from(selected);
  const tabs: Array<{ key: TierFilter; label: string; count: number }> = [
    { key: '90', label: '90+ days', count: counts.d90 },
    { key: '180', label: '180+ days', count: counts.d180 },
    { key: '365', label: '1+ year', count: counts.d365 },
    { key: 'restricted', label: 'Restricted', count: counts.restricted },
    { key: 'queued', label: 'Queued Unsub', count: counts.queued },
    { key: 'whitelisted', label: 'Kept Safe', count: counts.whitelisted },
  ];

  return (
    <div className="space-y-4">
      {/* Summary & Action Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 rounded-lg border border-[#1E293B] bg-[#111827] px-5 py-4">
        <div>
          <h2 className="text-sm font-semibold text-[#F8FAFC]">
            Inactive & Restricted Cleanup Queue
          </h2>
          <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
            {counts.queued} queued to unsubscribe · {counts.d90} dormant (90d+) · {counts.whitelisted} whitelisted safe
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={counts.queued === 0}
            onClick={handleExportQueue}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#334155] disabled:opacity-40 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Unsub List
          </button>
          <button
            type="button"
            disabled={counts.queued === 0 || executing}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#EF4444] px-3.5 py-1.5 text-xs font-medium text-[#F8FAFC] hover:bg-[#DC2626] disabled:opacity-40 whitespace-nowrap"
          >
            {redditConnected ? (
              <CloudOff className="w-3.5 h-3.5" />
            ) : (
              <Trash2 className="w-3.5 h-3.5" />
            )}
            {executing
              ? 'Processing...'
              : redditConnected
                ? `Unsubscribe on Reddit (${counts.queued})`
                : `Remove Queued Locally (${counts.queued})`}
          </button>
        </div>
      </div>

      {execError && (
        <div className="flex items-center gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-4 py-2.5 text-xs text-[#FCA5A5]">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#EF4444]" />
          <span>{execError}</span>
        </div>
      )}

      {/* Tier Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg border border-[#1E293B] bg-[#111827] w-fit max-w-full">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTier(t.key);
              setSelected(new Set());
            }}
            className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap tabular-nums ${
              tier === t.key
                ? 'bg-[#1E293B] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            {t.label} ({t.count})
          </button>
        ))}
      </div>

      {/* Bulk Toolbar when rows checked */}
      {selectedArray.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#2D3B52] bg-[#161F30] px-4 py-2.5">
          <span className="font-mono text-xs text-[#F8FAFC] tabular-nums">
            {selectedArray.length} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onToggleWhitelist(selectedArray, true);
                setSelected(new Set());
              }}
              className="inline-flex items-center gap-1 rounded border border-[#22C55E]/40 bg-[#0B0F17] px-2.5 py-1 text-xs text-[#22C55E] hover:bg-[#22C55E]/10"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Keep / Whitelist
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleQueueUnsub(selectedArray, true);
                setSelected(new Set());
              }}
              className="inline-flex items-center gap-1 rounded border border-[#F59E0B]/40 bg-[#0B0F17] px-2.5 py-1 text-xs text-[#F59E0B] hover:bg-[#F59E0B]/10"
            >
              Queue Unsub
            </button>
            <button
              type="button"
              onClick={() => {
                onToggleQueueUnsub(selectedArray, false);
                setSelected(new Set());
              }}
              className="rounded border border-[#2D3B52] bg-[#0B0F17] px-2.5 py-1 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              Dequeue
            </button>
            <button
              type="button"
              onClick={() => {
                onRemoveLocally(selectedArray);
                setSelected(new Set());
              }}
              className="rounded border border-[#EF4444]/40 bg-[#0B0F17] px-2.5 py-1 text-xs text-[#EF4444] hover:bg-[#EF4444]/10"
            >
              Remove Locally
            </button>
          </div>
        </div>
      )}

      {/* Dense Queue Table */}
      <div className="rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden">
        <div className="grid grid-cols-[28px_minmax(0,1.5fr)_110px_86px_96px_150px] items-center gap-3 px-4 h-9 text-[11px] font-medium text-[#64748B] border-b border-[#1E293B] bg-[#0B0F17]/40">
          <input
            type="checkbox"
            checked={filtered.length > 0 && filtered.every((s) => selected.has(s.name))}
            onChange={toggleSelectAllVisible}
            aria-label="Select all visible"
            className="accent-[#F97316]"
          />
          <span>Subreddit</span>
          <span>Status</span>
          <span className="text-right">Members</span>
          <span className="text-right">Inactive</span>
          <span className="text-right">Decision</span>
        </div>

        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[#64748B]">
            No subreddits match this cleanup tier.
          </div>
        ) : (
          <div className="divide-y divide-[#1E293B] max-h-[540px] overflow-y-auto">
            {filtered.map((sub) => (
              <div
                key={sub.name}
                className={`grid grid-cols-[28px_minmax(0,1.5fr)_110px_86px_96px_150px] items-center gap-3 px-4 min-h-[42px] py-1.5 text-xs transition-colors ${
                  selected.has(sub.name) ? 'bg-[#F97316]/8' : 'hover:bg-[#161F30]/60'
                }`}
              >
                <input
                  type="checkbox"
                  checked={selected.has(sub.name)}
                  onChange={() => toggleSelect(sub.name)}
                  aria-label={`Select r/${sub.name}`}
                  className="accent-[#F97316]"
                />

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <a
                      href={safeSubredditUrl(sub.name)}
                      target="_blank"
                      rel="noreferrer"
                      className="text-sm font-medium text-[#F8FAFC] hover:text-[#F97316] truncate inline-flex items-center gap-1"
                    >
                      r/{sub.name}
                      <ExternalLink className="w-3 h-3 text-[#64748B] shrink-0" />
                    </a>
                    {sub.nsfw && (
                      <span className="text-[11px] text-[#EF4444] shrink-0">· NSFW</span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#64748B] truncate">
                    {sub.feedId ? feedNameById.get(sub.feedId) || 'Unsorted' : 'Unsorted'}
                  </p>
                </div>

                <span className={`font-medium ${getStatusTextColor(sub.status)}`}>
                  {getStatusLabel(sub.status)}
                </span>

                <span className="font-mono text-[#94A3B8] text-right tabular-nums">
                  {formatCompactNumber(sub.subscribers)}
                </span>

                <span className="font-mono text-[#EF4444] text-right tabular-nums">
                  {formatRelativeDays(sub.daysSinceLastPost)}
                </span>

                <div className="flex items-center justify-end gap-1.5">
                  <button
                    type="button"
                    onClick={() => onToggleWhitelist([sub.name], !sub.whitelisted)}
                    className={`rounded border px-2 py-1 text-[11px] transition-colors whitespace-nowrap ${
                      sub.whitelisted
                        ? 'border-[#22C55E]/50 text-[#22C55E] bg-[#22C55E]/10'
                        : 'border-[#1E293B] text-[#94A3B8] hover:text-[#22C55E] hover:border-[#22C55E]/40'
                    }`}
                  >
                    {sub.whitelisted ? 'Kept' : 'Keep'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleQueueUnsub([sub.name], !sub.queuedForUnsub)}
                    className={`rounded border px-2 py-1 text-[11px] transition-colors whitespace-nowrap ${
                      sub.queuedForUnsub
                        ? 'border-[#EF4444]/50 text-[#EF4444] bg-[#EF4444]/10'
                        : 'border-[#1E293B] text-[#94A3B8] hover:text-[#EF4444] hover:border-[#EF4444]/40'
                    }`}
                  >
                    {sub.queuedForUnsub ? 'Queued' : 'Queue'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Inline Confirmation Dialog (never window.confirm/alert) */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4">
          <div className="w-full max-w-md rounded-lg border border-[#2D3B52] bg-[#111827] p-6 space-y-4">
            <h3 className="text-base font-semibold text-[#F8FAFC]">
              {redditConnected
                ? `Unsubscribe from ${counts.queued} subreddits on Reddit?`
                : `Remove ${counts.queued} queued subreddits locally?`}
            </h3>
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              {redditConnected
                ? 'This sends batched unsubscribe requests directly to your connected Reddit account and removes them from this workspace. Export your list first if you want a backup.'
                : 'These subreddits will be removed from your local SubShelf workspace (Undo is available). Connect Reddit OAuth to apply unsubscribes on your live account.'}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmOpen(false)}
                className="rounded-md border border-[#1E293B] px-3.5 py-2 text-xs text-[#CBD5E1] hover:border-[#334155]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmExecute}
                className="rounded-md bg-[#EF4444] px-3.5 py-2 text-xs font-medium text-[#F8FAFC] hover:bg-[#DC2626]"
              >
                Confirm ({counts.queued})
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
