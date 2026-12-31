import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Link2,
  Loader2,
  LogOut,
  Radar,
  RefreshCw,
  Terminal,
  Upload,
  X,
} from 'lucide-react';
import type { CustomFeed, RecommendedSub, Subreddit } from '../types';
import { parseImportPayload } from '../lib/exporters';
import { buildBackgroundBridgeImportScript } from '../lib/redditScript';
import { isTrustedOAuthOrigin } from '../lib/utils';

export type ImportModalTab = 'bridge' | 'reddit' | 'import' | 'demo';

export interface BridgeImportPayload {
  username?: string;
  subreddits: Array<Record<string, unknown>>;
  customFeeds: Array<Record<string, unknown>>;
  recommendations: Array<Record<string, unknown>>;
}

interface BridgeTopicGroup {
  feedId: string | null;
  feedName: string;
  topics: string[];
  nsfw: boolean;
}

interface BridgeStatusState {
  token: string;
  importUrl: string;
  script: string;
  state: 'waiting' | 'receiving' | 'ready' | 'importing' | 'done' | 'error';
  message: string;
  receivedCount: number;
  recsCount: number;
  username?: string;
}

interface ImportSyncModalProps {
  open: boolean;
  initialTab?: ImportModalTab;
  bridgeMode?: 'sync' | 'discover';
  topics?: BridgeTopicGroup[];
  redditStatus: {
    configured: boolean;
    connected: boolean;
    username: string | null;
  };
  onClose: () => void;
  onRefreshRedditStatus: () => Promise<void>;
  onSyncFromReddit: () => Promise<void>;
  onDisconnectReddit: () => Promise<void>;
  onImportData: (payload: {
    subreddits: Subreddit[];
    feeds?: CustomFeed[];
    recommendations?: RecommendedSub[];
    mode: 'replace' | 'merge';
    label: string;
  }) => void;
  onBridgeImported: (payload: BridgeImportPayload, mode: 'sync' | 'discover') => void;
  onLoadDemo: () => void;
}

export function ImportSyncModal({
  open,
  initialTab = 'bridge',
  bridgeMode = 'sync',
  topics = [],
  redditStatus,
  onClose,
  onRefreshRedditStatus,
  onSyncFromReddit,
  onDisconnectReddit,
  onImportData,
  onBridgeImported,
  onLoadDemo,
}: ImportSyncModalProps) {
  const [tab, setTab] = useState<ImportModalTab>(initialTab);
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Live background console bridge state
  const [includeSubs, setIncludeSubs] = useState(bridgeMode === 'sync');
  const [includeRecs, setIncludeRecs] = useState(true);
  const [bridgeStarting, setBridgeStarting] = useState(false);
  const [bridge, setBridge] = useState<BridgeStatusState | null>(null);
  const [bridgeCopied, setBridgeCopied] = useState(false);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const bridgePollRef = useRef<number | null>(null);
  const bridgeConsumingRef = useRef(false);

  // Manual file/text import state
  const [rawText, setRawText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importError, setImportError] = useState<string | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopOAuthPolling = () => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const stopBridgePolling = () => {
    if (bridgePollRef.current !== null) {
      window.clearInterval(bridgePollRef.current);
      bridgePollRef.current = null;
    }
  };

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setIncludeSubs(bridgeMode === 'sync');
      setIncludeRecs(true);
      setBridgeError(null);
      bridgeConsumingRef.current = false;
    } else {
      stopBridgePolling();
    }
  }, [initialTab, bridgeMode, open]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopOAuthPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(null);
        void onRefreshRedditStatus();
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopOAuthPolling();
        popupRef.current = null;
        setConnecting(false);
        setAuthError(String(event.data.error || 'Reddit authentication failed.'));
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopOAuthPolling();
      stopBridgePolling();
    };
  }, [onRefreshRedditStatus]);

  if (!open) return null;

  const callbackUrl = `${window.location.origin}/auth/callback`;

  const startBridgePolling = (token: string, runMode: 'sync' | 'discover') => {
    stopBridgePolling();
    bridgePollRef.current = window.setInterval(async () => {
      try {
        const resp = await fetch(`/api/bridge/status?token=${encodeURIComponent(token)}`);
        if (!resp.ok) {
          stopBridgePolling();
          setBridge((prev) =>
            prev
              ? {
                  ...prev,
                  state: 'error',
                  message: 'Bridge session expired. Start a fresh background sync to continue.',
                }
              : null,
          );
          return;
        }
        const status = (await resp.json()) as {
          state: 'waiting' | 'receiving' | 'ready' | 'error';
          message: string;
          receivedCount: number;
          recsCount: number;
          username?: string;
        };

        if (status.state === 'ready' && !bridgeConsumingRef.current) {
          bridgeConsumingRef.current = true;
          stopBridgePolling();
          setBridge((prev) =>
            prev
              ? {
                  ...prev,
                  state: 'importing',
                  message: 'Clustering related topics & importing into workspace...',
                  receivedCount: status.receivedCount,
                  recsCount: status.recsCount,
                  username: status.username,
                }
              : null,
          );

          const consumeResp = await fetch('/api/bridge/consume', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token }),
          });
          if (!consumeResp.ok) {
            throw new Error('Could not retrieve completed bridge payload.');
          }
          const payload = (await consumeResp.json()) as BridgeImportPayload;
          onBridgeImported(payload, runMode);
          setBridge((prev) =>
            prev
              ? {
                  ...prev,
                  state: 'done',
                  message: `Imported ${payload.subreddits.length} subreddits, ${payload.customFeeds.length} custom feeds & ${payload.recommendations.length} recommendations.`,
                  receivedCount: payload.subreddits.length,
                  recsCount: payload.recommendations.length,
                  username: payload.username,
                }
              : null,
          );
          return;
        }

        if (status.state === 'error') {
          stopBridgePolling();
        }

        setBridge((prev) =>
          prev
            ? {
                ...prev,
                state: status.state,
                message: status.message,
                receivedCount: status.receivedCount,
                recsCount: status.recsCount,
                username: status.username,
              }
            : null,
        );
      } catch (err) {
        stopBridgePolling();
        setBridge((prev) =>
          prev
            ? {
                ...prev,
                state: 'error',
                message: err instanceof Error ? err.message : 'Lost connection to live bridge.',
              }
            : null,
        );
      }
    }, 1500);
  };

  const handleStartBridge = async () => {
    if (!includeSubs && !includeRecs) {
      setBridgeError('Select at least one option to export or discover.');
      return;
    }
    setBridgeError(null);
    setBridgeStarting(true);
    setBridgeCopied(false);
    bridgeConsumingRef.current = false;

    try {
      const resp = await fetch('/api/bridge/session', { method: 'POST' });
      const data = (await resp.json()) as { token?: string; importUrl?: string; error?: string };
      if (!resp.ok || !data.token || !data.importUrl) {
        throw new Error(data.error || 'Could not initialize background bridge session.');
      }

      const effectiveImportUrl =
        data.importUrl.startsWith('http://localhost') &&
        !window.location.origin.startsWith('http://localhost')
          ? `${window.location.origin}/api/bridge/import`
          : data.importUrl;

      const script = buildBackgroundBridgeImportScript({
        importUrl: effectiveImportUrl,
        token: data.token,
        topics: includeRecs ? topics : [],
        includeSubscriptions: includeSubs,
        includeRecommendations: includeRecs,
      });

      const runMode: 'sync' | 'discover' = includeSubs ? 'sync' : 'discover';
      setBridge({
        token: data.token,
        importUrl: effectiveImportUrl,
        script,
        state: 'waiting',
        message: 'Waiting for console script on old.reddit.com...',
        receivedCount: 0,
        recsCount: 0,
      });

      try {
        await navigator.clipboard.writeText(script);
        setBridgeCopied(true);
        window.setTimeout(() => setBridgeCopied(false), 3000);
      } catch {
        // User can use the manual copy button below
      }

      startBridgePolling(data.token, runMode);
    } catch (err) {
      setBridgeError(err instanceof Error ? err.message : 'Failed to start background sync.');
    } finally {
      setBridgeStarting(false);
    }
  };

  const handleCopyBridgeScript = async () => {
    if (!bridge?.script) return;
    try {
      await navigator.clipboard.writeText(bridge.script);
      setBridgeCopied(true);
      window.setTimeout(() => setBridgeCopied(false), 2500);
    } catch {
      setBridgeError('Clipboard access was blocked. Copy manually from the box below.');
    }
  };

  const handleCancelBridge = () => {
    stopBridgePolling();
    setBridge(null);
    setBridgeError(null);
    bridgeConsumingRef.current = false;
  };

  const handleConnectReddit = async () => {
    setAuthError(null);
    setConnecting(true);
    try {
      const resp = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await resp.json()) as { url?: string; error?: string };
      if (!resp.ok || !data.url) {
        throw new Error(data.error || 'Failed to start Reddit OAuth.');
      }

      const popup = window.open(data.url, 'reddit_oauth_popup', 'width=620,height=720');
      if (!popup) {
        setConnecting(false);
        setAuthError('Popups were blocked. Allow popups for this site to sign in with Reddit.');
        return;
      }

      popupRef.current = popup;
      stopOAuthPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopOAuthPolling();
        popupRef.current = null;
        setConnecting(false);
        await onRefreshRedditStatus();
      }, 500);
    } catch (err) {
      setConnecting(false);
      setAuthError(err instanceof Error ? err.message : 'Unable to start Reddit sign-in.');
    }
  };

  const handleSync = async () => {
    setAuthError(null);
    setSyncing(true);
    try {
      await onSyncFromReddit();
      onClose();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Failed to sync Reddit subscriptions.');
    } finally {
      setSyncing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleParseImport = () => {
    setImportError(null);
    try {
      const trimmed = rawText.trim();
      // Support fallback file downloaded by the console bridge script (preserves customFeeds + recommendations)
      if (trimmed.startsWith('{')) {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        if (
          Array.isArray(obj['subreddits']) &&
          (Array.isArray(obj['customFeeds']) || Array.isArray(obj['recommendations']))
        ) {
          onBridgeImported(
            {
              username: typeof obj['username'] === 'string' ? obj['username'] : undefined,
              subreddits: obj['subreddits'].filter(
                (s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'),
              ),
              customFeeds: Array.isArray(obj['customFeeds'])
                ? obj['customFeeds'].filter(
                    (f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'),
                  )
                : [],
              recommendations: Array.isArray(obj['recommendations'])
                ? obj['recommendations'].filter(
                    (r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'),
                  )
                : [],
            },
            'sync',
          );
          setRawText('');
          onClose();
          return;
        }
      }

      const parsed = parseImportPayload(rawText);
      onImportData({
        subreddits: parsed.subreddits,
        feeds: parsed.feeds,
        mode: importMode,
        label: `Imported ${parsed.subreddits.length} subreddits (${parsed.detectedFormat.toUpperCase()})`,
      });
      setRawText('');
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid import payload.');
    }
  };

  const statusTone =
    bridge?.state === 'done'
      ? 'border-[#22C55E]/40 bg-[#22C55E]/5 text-[#86EFAC]'
      : bridge?.state === 'error'
        ? 'border-[#EF4444]/40 bg-[#EF4444]/10 text-[#FCA5A5]'
        : bridge?.state === 'receiving' || bridge?.state === 'importing'
          ? 'border-[#F97316]/40 bg-[#F97316]/5 text-[#FDBA74]'
          : 'border-[#2D3B52] bg-[#0B0F17] text-[#CBD5E1]';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 overflow-y-auto">
      <div className="w-full max-w-xl rounded-lg border border-[#2D3B52] bg-[#111827] overflow-hidden my-auto">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1E293B]">
          <div>
            <h2 className="text-base font-semibold text-[#F8FAFC]">Sync & Import Data</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Background console sync (no OAuth needed), Reddit OAuth, or file import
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

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1 px-5 pt-4">
          {[
            { key: 'bridge' as const, label: 'Console Sync', icon: Terminal },
            { key: 'import' as const, label: 'JSON / CSV / Text', icon: Upload },
            { key: 'reddit' as const, label: 'Reddit OAuth', icon: Link2 },
            { key: 'demo' as const, label: 'Demo', icon: Database },
          ].map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                tab === key
                  ? 'bg-[#1E293B] text-[#F8FAFC]'
                  : 'text-[#94A3B8] hover:text-[#F8FAFC]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="p-5">
          {tab === 'bridge' && (
            <div className="space-y-4">
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                Runs quietly inside your logged-in <span className="font-mono text-[#F8FAFC]">old.reddit.com</span> tab, streams your subscriptions (including 18+ / NSFW), custom feeds, and related discoveries straight back into SubShelf in the background.
              </p>

              {/* Scope options */}
              {!bridge && (
                <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] p-3.5 space-y-2.5 text-xs">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSubs}
                      onChange={(e) => setIncludeSubs(e.target.checked)}
                      className="mt-0.5 accent-[#F97316]"
                    />
                    <span>
                      <span className="font-medium text-[#F8FAFC]">
                        Export all subscriptions & custom feeds
                      </span>
                      <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                        Reads up to 3,000 joined subs (full NSFW flags + metadata) and groups duplicate topics locally.
                      </span>
                    </span>
                  </label>

                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeRecs}
                      onChange={(e) => setIncludeRecs(e.target.checked)}
                      className="mt-0.5 accent-[#F97316]"
                    />
                    <span>
                      <span className="font-medium text-[#F8FAFC]">
                        Discover related unjoined subreddits
                      </span>
                      <span className="block text-[11px] text-[#94A3B8] mt-0.5">
                        Searches Reddit (including 18+) using top stems from each category ({topics.length} categories ready) for your per-category & universal recommendation feeds.
                      </span>
                    </span>
                  </label>
                </div>
              )}

              {!bridge ? (
                <button
                  type="button"
                  disabled={bridgeStarting || (!includeSubs && !includeRecs)}
                  onClick={handleStartBridge}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-md bg-[#F97316] px-4 py-2.5 text-xs font-semibold text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-45"
                >
                  {bridgeStarting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : includeSubs ? (
                    <Terminal className="w-4 h-4" />
                  ) : (
                    <Radar className="w-4 h-4" />
                  )}
                  {bridgeStarting
                    ? 'Preparing background bridge...'
                    : includeSubs
                      ? 'Start Background Sync & Copy Script'
                      : 'Start Live Discovery & Copy Script'}
                </button>
              ) : (
                <div className="space-y-3">
                  {/* Live Status Box */}
                  <div className={`rounded-md border px-4 py-3 text-xs space-y-2 ${statusTone}`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-medium">
                        {(bridge.state === 'waiting' ||
                          bridge.state === 'receiving' ||
                          bridge.state === 'importing') && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-[#F97316]" />
                        )}
                        {bridge.state === 'done' && (
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-[#22C55E]" />
                        )}
                        {bridge.state === 'error' && (
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-[#EF4444]" />
                        )}
                        <span className="capitalize">
                          {bridge.state === 'waiting'
                            ? 'Waiting for console paste'
                            : bridge.state === 'receiving'
                              ? 'Receiving in background'
                              : bridge.state === 'importing'
                                ? 'Updating workspace'
                                : bridge.state === 'done'
                                  ? 'Sync complete'
                                  : 'Sync interrupted'}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] tabular-nums opacity-90">
                        {bridge.receivedCount} subs · {bridge.recsCount} recs
                      </span>
                    </div>
                    <p className="text-[11px] opacity-90">{bridge.message}</p>
                    {bridge.username && (
                      <p className="text-[11px] font-mono opacity-75">Account: u/{bridge.username}</p>
                    )}
                  </div>

                  {/* Step-by-step paste box */}
                  {bridge.state !== 'done' && (
                    <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] p-3.5 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-[#F8FAFC]">
                          Paste in <span className="font-mono">old.reddit.com</span> DevTools Console (<span className="font-mono">F12</span>)
                        </span>
                        <button
                          type="button"
                          onClick={handleCopyBridgeScript}
                          className="inline-flex items-center gap-1 rounded border border-[#2D3B52] bg-[#111827] px-2.5 py-1 text-[11px] font-medium text-[#F97316] hover:border-[#F97316]"
                        >
                          {bridgeCopied ? (
                            <Check className="w-3 h-3 text-[#22C55E]" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {bridgeCopied ? 'Copied!' : 'Copy script'}
                        </button>
                      </div>
                      <textarea
                        readOnly
                        value={bridge.script}
                        rows={4}
                        onFocus={(e) => e.currentTarget.select()}
                        className="w-full rounded border border-[#1E293B] bg-[#0E131D] p-2 font-mono text-[10px] text-[#94A3B8] focus:outline-none"
                      />
                      <p className="text-[11px] text-[#64748B] leading-relaxed">
                        If a browser extension or Reddit CSP blocks direct background upload, the script automatically downloads <span className="font-mono text-[#94A3B8]">subshelf-reddit-export.json</span> — drop it in the <strong className="text-[#94A3B8]">JSON / CSV / Text</strong> tab.
                      </p>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-2">
                    {bridge.state === 'done' ? (
                      <>
                        <button
                          type="button"
                          onClick={handleCancelBridge}
                          className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#CBD5E1] hover:border-[#334155]"
                        >
                          Run Again
                        </button>
                        <button
                          type="button"
                          onClick={onClose}
                          className="rounded-md bg-[#F97316] px-4 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C]"
                        >
                          Done
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCancelBridge}
                        className="rounded-md border border-[#1E293B] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
                      >
                        Cancel Session
                      </button>
                    )}
                  </div>
                </div>
              )}

              {bridgeError && (
                <div className="flex items-start gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                  <span>{bridgeError}</span>
                </div>
              )}

              <p className="text-[11px] text-[#64748B]">
                Bridge tokens expire after 15 minutes and accept uploads only from Reddit origins. Same-topic clustering runs 100% locally in your browser so private names stay on your device.
              </p>
            </div>
          )}

          {tab === 'import' && (
            <div className="space-y-3.5">
              <p className="text-xs text-[#94A3B8] leading-relaxed">
                Drop a <span className="font-mono text-[#CBD5E1]">subshelf-reddit-export.json</span> fallback file, Reddit&apos;s official <span className="font-mono text-[#CBD5E1]">subscribed_subreddits.csv</span>, or paste a multireddit URL/list.
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-md border border-[#2D3B52] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#E2E8F0] hover:border-[#F97316] cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  Choose JSON / CSV / TXT File
                  <input
                    type="file"
                    accept=".json,.csv,.txt"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                  aria-label="Import merge mode"
                  className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-1.5 text-xs text-[#E2E8F0]"
                >
                  <option value="merge">Merge with existing</option>
                  <option value="replace">Replace workspace</option>
                </select>
              </div>

              <textarea
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                rows={7}
                placeholder={'Paste SubShelf JSON, subshelf-reddit-export.json, CSV rows, or a plain list:\nr/programming\nr/selfhosted\nr/espresso'}
                className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] p-3 font-mono text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
              />

              {importError && <p className="text-xs text-[#FCA5A5]">{importError}</p>}

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-md border border-[#1E293B] px-3.5 py-2 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleParseImport}
                  disabled={!rawText.trim()}
                  className="rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40"
                >
                  Import Subreddits
                </button>
              </div>
            </div>
          )}

          {tab === 'reddit' && (
            <div className="space-y-4">
              {redditStatus.connected ? (
                <div className="rounded-md border border-[#22C55E]/35 bg-[#22C55E]/5 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-sm font-medium text-[#22C55E]">
                    <CheckCircle2 className="w-4 h-4" />
                    Connected as u/{redditStatus.username || 'reddit_user'}
                  </div>
                  <p className="text-xs text-[#94A3B8]">
                    Pulls up to 2,500 subscriptions via paginated API requests (100 per page), including your NSFW (`over18`) flags and existing custom feeds.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={syncing}
                      onClick={handleSync}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      {syncing ? 'Syncing Subscriptions...' : 'Sync Subreddits & Feeds'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDisconnectReddit()}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">
                    Optional if you have an existing Reddit OAuth web app. Otherwise, use the <strong className="text-[#F8FAFC]">Console Sync</strong> tab — no OAuth registration required.
                  </p>

                  {!redditStatus.configured && (
                    <div className="rounded-md border border-[#F59E0B]/35 bg-[#F59E0B]/5 p-3.5 text-xs text-[#FCD34D] space-y-2">
                      <p className="font-medium">Reddit OAuth credentials not set yet</p>
                      <p className="text-[#CBD5E1]">
                        If you have a web app at <span className="font-mono">reddit.com/prefs/apps</span>, add this redirect URI:
                      </p>
                      <p className="font-mono text-[11px] bg-[#0B0F17] border border-[#1E293B] rounded px-2.5 py-1.5 break-all text-[#F8FAFC]">
                        {callbackUrl}
                      </p>
                      <p className="text-[#94A3B8]">
                        Then add <span className="font-mono">REDDIT_CLIENT_ID</span> and <span className="font-mono">REDDIT_CLIENT_SECRET</span> in <strong>Settings &gt; Secrets</strong>.
                      </p>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={connecting}
                    onClick={handleConnectReddit}
                    className="inline-flex items-center gap-2 rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-50"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    {connecting ? 'Waiting for Reddit popup...' : 'Connect Reddit Account'}
                  </button>
                </div>
              )}

              {authError && (
                <div className="flex items-start gap-2 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3 py-2 text-xs text-[#FCA5A5]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                  <span>{authError}</span>
                </div>
              )}
            </div>
          )}

          {tab === 'demo' && (
            <div className="space-y-4">
              <p className="text-xs text-[#CBD5E1] leading-relaxed">
                Load a fresh deterministic workspace with <strong>1,080 realistic subreddits</strong> across 12 custom feeds, including two feeds intentionally over Reddit&apos;s 100-sub cap, overlapping topic clusters, starter recommendations, dormant/restricted cleanup items, and 6 keyword rules.
              </p>
              <button
                type="button"
                onClick={() => {
                  onLoadDemo();
                  onClose();
                }}
                className="rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C]"
              >
                Reset to 1,080-Sub Demo Workspace
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
