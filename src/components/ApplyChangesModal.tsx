import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CloudUpload,
  Copy,
  Download,
  Scissors,
  X,
} from 'lucide-react';
import type { CustomFeed, RecommendedSub, Subreddit } from '../types';
import { exportAsJson, triggerFileDownload } from '../lib/exporters';
import {
  buildOneClickRedditUpdateScript,
  getPendingChangesSummary,
} from '../lib/redditScript';

interface ApplyChangesModalProps {
  open: boolean;
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  recommendations: RecommendedSub[];
  redditConnected: boolean;
  onClose: () => void;
  onAutoSplitAll: () => void;
  onMarkAllSyncedLocally: (feedIds: string[], unsubNames: string[], joinNames: string[]) => void;
  onApplyAllViaOAuth: (
    onProgress: (done: number, total: number, label: string) => void,
  ) => Promise<{ unsubscribed: number; feedsSynced: number; skippedOverCap: number }>;
}

export function ApplyChangesModal({
  open,
  subreddits,
  feeds,
  recommendations,
  redditConnected,
  onClose,
  onAutoSplitAll,
  onMarkAllSyncedLocally,
  onApplyAllViaOAuth,
}: ApplyChangesModalProps) {
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedScript, setCopiedScript] = useState(false);

  const summary = useMemo(
    () => getPendingChangesSummary(subreddits, feeds, recommendations),
    [subreddits, feeds, recommendations],
  );

  const updateScript = useMemo(
    () =>
      buildOneClickRedditUpdateScript({
        subscribes: summary.joinNames,
        unsubscribes: summary.unsubNames,
        feedsToSync: summary.readyFeeds,
      }),
    [summary.joinNames, summary.unsubNames, summary.readyFeeds],
  );

  if (!open) return null;

  const handleRunOAuth = async () => {
    setError(null);
    setResult(null);
    setRunning(true);
    setProgress({ done: 0, total: Math.max(1, summary.totalActions), label: 'Starting update...' });
    try {
      const res = await onApplyAllViaOAuth((done, total, label) => {
        setProgress({ done, total, label });
      });
      const joinNote =
        summary.joinNames.length > 0
          ? ` Use the console update script below to apply ${summary.joinNames.length} queued joins.`
          : '';
      setResult(
        `Applied ${res.unsubscribed} unsubscribes and synced ${res.feedsSynced} custom feeds${
          res.skippedOverCap > 0 ? ` (${res.skippedOverCap} over-cap feeds skipped)` : ''
        }.${joinNote}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to apply changes to Reddit.');
    } finally {
      setRunning(false);
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(updateScript);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2200);
    } catch {
      setError('Clipboard access was blocked by your browser.');
    }
  };

  const handleBackup = () => {
    triggerFileDownload(
      exportAsJson(subreddits, feeds),
      'subshelf-backup-before-sync.json',
      'application/json;charset=utf-8',
    );
  };

  const handleMarkDone = () => {
    onMarkAllSyncedLocally(
      summary.readyFeeds.map((r) => r.feed.id),
      summary.unsubNames,
      summary.joinNames,
    );
    setResult(
      `Marked ${summary.joinNames.length} joins, ${summary.unsubNames.length} unsubscribes, and ${summary.readyFeeds.length} feeds as applied.`,
    );
  };

  const hasReadyChanges =
    summary.joinNames.length > 0 || summary.unsubNames.length > 0 || summary.readyFeeds.length > 0;
  const hasOAuthChanges = summary.unsubNames.length > 0 || summary.readyFeeds.length > 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 overflow-y-auto">
      <div className="w-full max-w-xl rounded-lg border border-[#2D3B52] bg-[#111827] overflow-hidden my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1E293B]">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">One-Click Update All Changes</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Push queued joins, unsubscribes, and modified custom feeds in one step
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#1E293B]"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Pending Summary Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3.5 py-3">
              <p className="text-[11px] text-[#94A3B8]">Queued Joins</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#22C55E] tabular-nums">
                +{summary.joinNames.length}
              </p>
            </div>
            <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3.5 py-3">
              <p className="text-[11px] text-[#94A3B8]">Queued Unsubs</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#EF4444] tabular-nums">
                -{summary.unsubNames.length}
              </p>
            </div>
            <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3.5 py-3">
              <p className="text-[11px] text-[#94A3B8]">Feeds Ready</p>
              <p className="mt-1 font-mono text-xl font-semibold text-[#F8FAFC] tabular-nums">
                {summary.readyFeeds.length}
              </p>
            </div>
            <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3.5 py-3">
              <p className="text-[11px] text-[#94A3B8]">Over 100 Cap</p>
              <p
                className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                  summary.overCapFeeds.length > 0 ? 'text-[#F59E0B]' : 'text-[#64748B]'
                }`}
              >
                {summary.overCapFeeds.length}
              </p>
            </div>
          </div>

          {/* Over-cap warning + 1-click split */}
          {summary.overCapFeeds.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-md border border-[#F59E0B]/40 bg-[#F59E0B]/5 px-4 py-3 text-xs">
              <span className="text-[#FCD34D]">
                {summary.overCapFeeds.map((x) => `${x.feed.name} (${x.subreddits.length})`).join(', ')} exceed Reddit&apos;s 100-sub feed limit and will be skipped until split.
              </span>
              <button
                type="button"
                onClick={onAutoSplitAll}
                className="inline-flex items-center gap-1 rounded border border-[#F59E0B]/50 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-[#F59E0B] hover:bg-[#161F30] whitespace-nowrap shrink-0"
              >
                <Scissors className="w-3.5 h-3.5" />
                Auto-Split All
              </button>
            </div>
          )}

          {/* Pending Feeds Preview */}
          {summary.unsyncedFeeds.length > 0 && (
            <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] max-h-36 overflow-y-auto divide-y divide-[#1E293B]">
              {summary.unsyncedFeeds.map(({ feed, subreddits: members }) => (
                <div
                  key={feed.id}
                  className="flex items-center justify-between px-3.5 py-2 text-xs"
                >
                  <span className="text-[#E2E8F0] truncate">{feed.name}</span>
                  <span
                    className={`font-mono tabular-nums shrink-0 ${
                      members.length > 100 ? 'text-[#F59E0B]' : 'text-[#94A3B8]'
                    }`}
                  >
                    {members.length} / 100
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Primary Actions */}
          {!hasReadyChanges && summary.overCapFeeds.length === 0 ? (
            <div className="rounded-md border border-[#22C55E]/35 bg-[#22C55E]/5 px-4 py-4 flex items-center gap-2.5 text-xs text-[#22C55E]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>All joins, custom feeds, and cleanup queues are already up to date.</span>
            </div>
          ) : (
            <div className="space-y-3">
              {redditConnected && hasOAuthChanges && (
                <button
                  type="button"
                  disabled={running}
                  onClick={handleRunOAuth}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#F97316] px-4 py-2.5 text-xs font-semibold text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40"
                >
                  <CloudUpload className="w-4 h-4" />
                  {running
                    ? progress?.label || 'Updating Reddit...'
                    : `Apply Unsubs & Feeds via OAuth (${summary.unsubNames.length} unsubs · ${summary.readyFeeds.length} feeds)`}
                </button>
              )}

              {/* No-OAuth One-Click Script Option */}
              <div className="rounded-md border border-[#2D3B52] bg-[#0B0F17] p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#F8FAFC]">
                    No-OAuth one-click Reddit update script
                  </span>
                  <button
                    type="button"
                    disabled={!hasReadyChanges}
                    onClick={handleCopyScript}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap disabled:opacity-40 ${
                      redditConnected && hasOAuthChanges
                        ? 'border border-[#2D3B52] bg-[#111827] text-[#E2E8F0] hover:border-[#F97316]'
                        : 'bg-[#F97316] text-[#0B0F17] hover:bg-[#EA580C]'
                    }`}
                  >
                    {copiedScript ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedScript ? 'Copied Update Script!' : 'Copy One-Click Update Script'}
                  </button>
                </div>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  Paste once in your <span className="font-mono text-[#CBD5E1]">old.reddit.com</span> DevTools Console (<span className="font-mono text-[#CBD5E1]">F12</span>) while logged in. It applies{' '}
                  <span className="font-mono text-[#22C55E]">+{summary.joinNames.length}</span> joins,{' '}
                  <span className="font-mono text-[#EF4444]">-{summary.unsubNames.length}</span> unsubscribes, and syncs all{' '}
                  <span className="font-mono text-[#F8FAFC]">{summary.readyFeeds.length}</span> custom feeds automatically.
                </p>
              </div>
            </div>
          )}

          {/* Progress Bar */}
          {running && progress && (
            <div className="space-y-1">
              <div className="h-1.5 w-full rounded bg-[#0B0F17] overflow-hidden">
                <div
                  className="h-full bg-[#F97316] transition-all"
                  style={{
                    width: `${Math.max(4, (progress.done / Math.max(1, progress.total)) * 100)}%`,
                  }}
                />
              </div>
              <p className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
                {progress.done} / {progress.total} · {progress.label}
              </p>
            </div>
          )}

          {result && (
            <div className="flex items-start gap-2 rounded-md border border-[#22C55E]/40 bg-[#22C55E]/10 px-3 py-2 text-xs text-[#86EFAC]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#22C55E]" />
              <span>{result}</span>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
              <span>{error}</span>
            </div>
          )}

          {/* Footer Utilities */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#1E293B]">
            <button
              type="button"
              onClick={handleBackup}
              className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
            >
              <Download className="w-3.5 h-3.5" />
              Save JSON backup first
            </button>
            <div className="flex items-center gap-2">
              {hasReadyChanges && (
                <button
                  type="button"
                  onClick={handleMarkDone}
                  className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#CBD5E1] hover:border-[#334155]"
                >
                  Mark All Applied
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-md border border-[#1E293B] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
