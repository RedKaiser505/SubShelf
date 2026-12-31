import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  GitMerge,
  Layers,
  LayoutDashboard,
  Link2,
  Menu,
  Radar,
  Search,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  ActiveView,
  ActivityLogEntry,
  CustomFeed,
  RecommendedSub,
  SortRule,
  Subreddit,
  UndoSnapshot,
  ViewFilterPreset,
  WorkspaceState,
} from './types';
import { generateDemoWorkspace } from './data/demoData';
import { applyAllRules } from './lib/rules';
import {
  buildDemoRecommendations,
  buildTopicClusters,
  extractTopTopicsByFeed,
} from './lib/clusters';
import {
  computeEngagementScore,
  deriveStatusFromActivity,
  splitFeedIntoChunks,
} from './lib/utils';
import { OverviewView } from './components/OverviewView';
import { FeedsView } from './components/FeedsView';
import { AutoSortView } from './components/AutoSortView';
import { ClustersView } from './components/ClustersView';
import { RecommendationsView } from './components/RecommendationsView';
import { CleanupView } from './components/CleanupView';
import { ExportsView } from './components/ExportsView';
import {
  ImportSyncModal,
  type BridgeImportPayload,
  type ImportModalTab,
} from './components/ImportSyncModal';
import { ApplyChangesModal } from './components/ApplyChangesModal';
import { getPendingChangesSummary } from './lib/redditScript';

const STORAGE_KEY = 'subshelf_workspace_v1';

const FEED_COLORS = [
  '#38BDF8',
  '#A78BFA',
  '#F97316',
  '#22C55E',
  '#F43F5E',
  '#06B6D4',
  '#EAB308',
  '#2DD4BF',
];

function loadInitialWorkspace(): WorkspaceState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as WorkspaceState;
      if (Array.isArray(parsed.subreddits) && Array.isArray(parsed.feeds)) {
        return {
          ...parsed,
          recommendations: Array.isArray(parsed.recommendations)
            ? parsed.recommendations
            : buildDemoRecommendations(parsed.subreddits, parsed.feeds),
          discreetMode: Boolean(parsed.discreetMode),
        };
      }
    }
  } catch {
    // Fallback to deterministic demo workspace
  }
  const fresh = generateDemoWorkspace();
  return {
    ...fresh,
    recommendations: buildDemoRecommendations(fresh.subreddits, fresh.feeds),
    discreetMode: false,
  };
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceState>(loadInitialWorkspace);
  const [activeView, setActiveView] = useState<ActiveView>('overview');
  const [viewPreset, setViewPreset] = useState<ViewFilterPreset>({});
  const [aiPreselected, setAiPreselected] = useState<string[]>([]);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importInitialTab, setImportInitialTab] = useState<ImportModalTab>('bridge');
  const [bridgeMode, setBridgeMode] = useState<'sync' | 'discover'>('sync');
  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');

  const [undoSnapshot, setUndoSnapshot] = useState<UndoSnapshot | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const [redditStatus, setRedditStatus] = useState<{
    configured: boolean;
    connected: boolean;
    username: string | null;
  }>({ configured: false, connected: false, username: null });

  // Persist workspace locally whenever state changes
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Ignore storage quota issues on very large datasets
    }
  }, [workspace]);

  const showToast = useCallback((message: string, undo?: UndoSnapshot) => {
    setToastMessage(message);
    if (undo) setUndoSnapshot(undo);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const timer = window.setTimeout(() => {
      setToastMessage(null);
    }, 6000);
    return () => window.clearTimeout(timer);
  }, [toastMessage]);

  const refreshRedditStatus = useCallback(async () => {
    try {
      const resp = await fetch('/api/auth/status', { credentials: 'include' });
      if (resp.ok) {
        const data = (await resp.json()) as {
          configured: boolean;
          connected: boolean;
          username: string | null;
        };
        setRedditStatus(data);
      }
    } catch {
      // Keep current status on transient error
    }
  }, []);

  useEffect(() => {
    void refreshRedditStatus();
  }, [refreshRedditStatus]);

  const pushLog = (
    prevLogs: ActivityLogEntry[],
    label: string,
    affectedCount: number,
    type: ActivityLogEntry['type'],
  ): ActivityLogEntry[] => {
    const entry: ActivityLogEntry = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      label,
      affectedCount,
      type,
    };
    return [entry, ...prevLogs].slice(0, 30);
  };

  const navigate = (view: ActiveView, preset?: ViewFilterPreset) => {
    setActiveView(view);
    setViewPreset(preset ?? {});
    setMobileNavOpen(false);
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    setWorkspace((prev) => ({
      ...prev,
      subreddits: undoSnapshot.subreddits,
      feeds: undoSnapshot.feeds,
      lastUpdated: new Date().toISOString(),
      logs: pushLog(prev.logs, `Undid: ${undoSnapshot.label}`, 0, 'sort'),
    }));
    setUndoSnapshot(null);
    setToastMessage('Previous workspace state restored.');
  };

  const handleGlobalSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    setActiveView('feeds');
    setViewPreset({ search: globalSearch.trim(), feedId: 'all' });
  };

  // Feed CRUD
  const handleToggleCollapse = (feedId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.map((f) =>
        f.id === feedId ? { ...f, isCollapsed: !f.isCollapsed } : f,
      ),
    }));
  };

  const handleSetAllCollapsed = (collapsed: boolean) => {
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.map((f) => ({ ...f, isCollapsed: collapsed })),
    }));
  };

  const handleCreateFeed = (name: string, description: string) => {
    const newFeed: CustomFeed = {
      id: `feed_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      description,
      isCollapsed: false,
      syncedWithReddit: false,
      sortOrder: workspace.feeds.length + 1,
      accentHex: FEED_COLORS[workspace.feeds.length % FEED_COLORS.length],
    };
    setWorkspace((prev) => ({
      ...prev,
      feeds: [...prev.feeds, newFeed],
      logs: pushLog(prev.logs, `Created custom feed "${name}"`, 1, 'feed'),
    }));
    showToast(`Created feed "${name}"`);
  };

  const handleRenameFeed = (feedId: string, name: string) => {
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.map((f) =>
        f.id === feedId ? { ...f, name, syncedWithReddit: false } : f,
      ),
      logs: pushLog(prev.logs, `Renamed feed to "${name}"`, 1, 'feed'),
    }));
  };

  const handleDeleteFeed = (feedId: string) => {
    const feed = workspace.feeds.find((f) => f.id === feedId);
    if (!feed) return;
    const snap: UndoSnapshot = {
      label: `Delete feed "${feed.name}"`,
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.filter((f) => f.id !== feedId),
      subreddits: prev.subreddits.map((s) =>
        s.feedId === feedId ? { ...s, feedId: null } : s,
      ),
      logs: pushLog(
        prev.logs,
        `Deleted feed "${feed.name}" (moved members to Unsorted)`,
        prev.subreddits.filter((s) => s.feedId === feedId).length,
        'feed',
      ),
    }));
    showToast(`Deleted "${feed.name}" — subreddits moved to Unsorted.`, snap);
  };

  const handleSplitFeed = (feedId: string) => {
    const feed = workspace.feeds.find((f) => f.id === feedId);
    if (!feed) return;
    const snap: UndoSnapshot = {
      label: `Auto-split "${feed.name}"`,
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };
    const { newFeeds, updatedSubs } = splitFeedIntoChunks(feed, workspace.subreddits, 100);
    if (newFeeds.length <= 1) return;

    const mergedFeeds = workspace.feeds
      .flatMap((f) => (f.id === feedId ? newFeeds : [f]))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((f, idx) => ({ ...f, sortOrder: idx + 1 }));

    setWorkspace((prev) => ({
      ...prev,
      feeds: mergedFeeds,
      subreddits: updatedSubs,
      logs: pushLog(
        prev.logs,
        `Split "${feed.name}" into ${newFeeds.length} feeds (≤100 each)`,
        newFeeds.length,
        'feed',
      ),
    }));
    showToast(`Split "${feed.name}" into ${newFeeds.length} Reddit-safe feeds.`, snap);
  };

  const handleAutoSplitAll = () => {
    const snap: UndoSnapshot = {
      label: 'Auto-split all over-cap feeds',
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };
    let nextSubs = workspace.subreddits;
    let nextFeeds: CustomFeed[] = [];
    let splitCount = 0;

    for (const feed of workspace.feeds) {
      const count = nextSubs.filter((s) => s.feedId === feed.id).length;
      if (count > 100) {
        const res = splitFeedIntoChunks(feed, nextSubs, 100);
        nextSubs = res.updatedSubs;
        nextFeeds = [...nextFeeds, ...res.newFeeds];
        splitCount += 1;
      } else {
        nextFeeds.push(feed);
      }
    }

    if (splitCount === 0) return;
    setWorkspace((prev) => ({
      ...prev,
      feeds: nextFeeds.map((f, idx) => ({ ...f, sortOrder: idx + 1 })),
      subreddits: nextSubs,
      logs: pushLog(prev.logs, `Auto-split ${splitCount} over-cap feeds`, splitCount, 'feed'),
    }));
    showToast(`Split ${splitCount} over-cap feeds to stay under Reddit's 100 limit.`, snap);
  };

  // Subreddit mutations
  const handleMoveSubreddits = (names: string[], targetFeedId: string | null) => {
    const nameSet = new Set(names);
    const snap: UndoSnapshot = {
      label: `Move ${names.length} subreddit(s)`,
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };
    const feedLabel = targetFeedId
      ? workspace.feeds.find((f) => f.id === targetFeedId)?.name || 'feed'
      : 'Unsorted Inbox';
    setWorkspace((prev) => {
      const touched = new Set<string>();
      if (targetFeedId) touched.add(targetFeedId);
      for (const s of prev.subreddits) {
        if (nameSet.has(s.name) && s.feedId) touched.add(s.feedId);
      }
      return {
        ...prev,
        feeds: prev.feeds.map((f) =>
          touched.has(f.id) ? { ...f, syncedWithReddit: false } : f,
        ),
        subreddits: prev.subreddits.map((s) =>
          nameSet.has(s.name) ? { ...s, feedId: targetFeedId } : s,
        ),
        logs: pushLog(prev.logs, `Moved ${names.length} sub(s) to ${feedLabel}`, names.length, 'sort'),
      };
    });
    showToast(`Moved ${names.length} to ${feedLabel}`, snap);
  };

  const handleToggleWhitelist = (names: string[], value: boolean) => {
    const nameSet = new Set(names);
    setWorkspace((prev) => ({
      ...prev,
      subreddits: prev.subreddits.map((s) =>
        nameSet.has(s.name)
          ? { ...s, whitelisted: value, queuedForUnsub: value ? false : s.queuedForUnsub }
          : s,
      ),
    }));
    showToast(value ? `Kept ${names.length} safe from cleanup` : `Removed keep flag from ${names.length}`);
  };

  const handleToggleQueueUnsub = (names: string[], value: boolean) => {
    const nameSet = new Set(names);
    setWorkspace((prev) => ({
      ...prev,
      subreddits: prev.subreddits.map((s) =>
        nameSet.has(s.name)
          ? { ...s, queuedForUnsub: value, whitelisted: value ? false : s.whitelisted }
          : s,
      ),
    }));
    showToast(
      value
        ? `Queued ${names.length} for unsubscribe`
        : `Removed ${names.length} from unsubscribe queue`,
    );
  };

  const handleTogglePin = (name: string) => {
    setWorkspace((prev) => ({
      ...prev,
      subreddits: prev.subreddits.map((s) =>
        s.name === name ? { ...s, pinned: !s.pinned } : s,
      ),
    }));
  };

  const handleRemoveLocally = (names: string[]) => {
    const nameSet = new Set(names);
    const snap: UndoSnapshot = {
      label: `Remove ${names.length} subreddit(s)`,
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };
    setWorkspace((prev) => ({
      ...prev,
      subreddits: prev.subreddits.filter((s) => !nameSet.has(s.name)),
      logs: pushLog(prev.logs, `Removed ${names.length} subreddit(s) from workspace`, names.length, 'cleanup'),
    }));
    showToast(`Removed ${names.length} subreddits locally.`, snap);
  };

  // Rules & AI
  const handleAddRule = (rule: Omit<SortRule, 'id'>) => {
    const created: SortRule = { ...rule, id: `rule_${Date.now()}` };
    setWorkspace((prev) => ({
      ...prev,
      rules: [...prev.rules, created],
      logs: pushLog(prev.logs, `Created auto-sort rule "${rule.name}"`, 1, 'sort'),
    }));
    showToast(`Saved rule "${rule.name}"`);
  };

  const handleToggleRule = (ruleId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      rules: prev.rules.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r)),
    }));
  };

  const handleDeleteRule = (ruleId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== ruleId),
    }));
  };

  const handleRunAllRules = () => {
    const snap: UndoSnapshot = {
      label: 'Run keyword auto-sort rules',
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };
    const { updated, movedCount, matchesByRule } = applyAllRules(workspace.subreddits, workspace.rules);
    const touchedFeedIds = new Set(
      workspace.rules
        .filter((r) => (matchesByRule[r.id] ?? 0) > 0)
        .map((r) => r.targetFeedId),
    );
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.map((f) =>
        touchedFeedIds.has(f.id) ? { ...f, syncedWithReddit: false } : f,
      ),
      subreddits: updated,
      logs: pushLog(prev.logs, `Ran keyword rules — sorted ${movedCount} subreddits`, movedCount, 'sort'),
    }));
    showToast(
      movedCount > 0
        ? `Sorted ${movedCount} subreddits into custom feeds.`
        : 'All enabled rules matched existing assignments.',
      movedCount > 0 ? snap : undefined,
    );
  };

  const handleApplyAICategorization = (payload: {
    assignments: Array<{
      name: string;
      feedName: string;
      confidence: number;
      reason: string;
    }>;
    suggestedNewFeeds: Array<{ name: string; description: string }>;
  }) => {
    const snap: UndoSnapshot = {
      label: 'Apply AI categorization',
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };

    const nextFeeds = [...workspace.feeds];
    const feedIdByLowerName = new Map(nextFeeds.map((f) => [f.name.toLowerCase(), f.id]));

    const ensureFeed = (name: string, description = ''): string => {
      const key = name.trim().toLowerCase();
      const existing = feedIdByLowerName.get(key);
      if (existing) return existing;
      const newFeed: CustomFeed = {
        id: `feed_ai_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: name.trim(),
        description: description || 'Created by AI categorizer',
        isCollapsed: false,
        syncedWithReddit: false,
        sortOrder: nextFeeds.length + 1,
        accentHex: FEED_COLORS[nextFeeds.length % FEED_COLORS.length],
      };
      nextFeeds.push(newFeed);
      feedIdByLowerName.set(key, newFeed.id);
      return newFeed.id;
    };

    for (const nf of payload.suggestedNewFeeds) {
      if (nf.name.trim()) ensureFeed(nf.name, nf.description);
    }

    const assignmentMap = new Map<string, { feedId: string; reason: string; confidence: number }>();
    for (const a of payload.assignments) {
      const fid = ensureFeed(a.feedName);
      assignmentMap.set(a.name.toLowerCase(), {
        feedId: fid,
        reason: `AI: ${a.reason}`,
        confidence: a.confidence,
      });
    }

    const nextSubs = workspace.subreddits.map((s) => {
      const hit = assignmentMap.get(s.name.toLowerCase());
      if (!hit) return s;
      return {
        ...s,
        feedId: hit.feedId,
        aiReason: hit.reason,
        aiConfidence: hit.confidence,
      };
    });

    const touchedAiFeedIds = new Set(Array.from(assignmentMap.values()).map((v) => v.feedId));
    const syncedFeeds = nextFeeds.map((f) =>
      touchedAiFeedIds.has(f.id) ? { ...f, syncedWithReddit: false } : f,
    );

    setWorkspace((prev) => ({
      ...prev,
      feeds: syncedFeeds,
      subreddits: nextSubs,
      logs: pushLog(
        prev.logs,
        `Applied ${payload.assignments.length} AI feed assignments`,
        payload.assignments.length,
        'sort',
      ),
    }));
    showToast(`Applied ${payload.assignments.length} AI assignments.`, snap);
  };

  // Reddit live sync & mutations
  const handleSyncFromReddit = async () => {
    const resp = await fetch('/api/reddit/sync', { credentials: 'include' });
    const data = (await resp.json()) as {
      error?: string;
      username?: string;
      subreddits?: Array<{
        name: string;
        title: string;
        description: string;
        subscribers: number;
        activeUsers: number;
        nsfw: boolean;
        restricted: boolean;
      }>;
      customFeeds?: Array<{
        name: string;
        description: string;
        multipath: string;
        subreddits: string[];
      }>;
    };
    if (!resp.ok || !data.subreddits) {
      throw new Error(data.error || 'Failed to sync subscriptions from Reddit.');
    }

    const nextFeeds: CustomFeed[] = (data.customFeeds ?? []).map((cf, idx) => ({
      id: `reddit_feed_${idx}_${Date.now()}`,
      name: cf.name,
      description: cf.description,
      isCollapsed: idx > 0,
      syncedWithReddit: true,
      multipath: cf.multipath,
      sortOrder: idx + 1,
      accentHex: FEED_COLORS[idx % FEED_COLORS.length],
    }));

    const subToFeedId = new Map<string, string>();
    (data.customFeeds ?? []).forEach((cf, idx) => {
      const fid = nextFeeds[idx]?.id;
      if (!fid) return;
      for (const sName of cf.subreddits) {
        subToFeedId.set(sName.toLowerCase(), fid);
      }
    });

    const nextSubs: Subreddit[] = data.subreddits.map((rs) => {
      // Reddit /subreddits/mine/subscriber does not include last post date; mark active density honestly
      const estimatedDays = rs.restricted ? 240 : rs.activeUsers > 10 ? 2 : rs.activeUsers > 0 ? 12 : 45;
      const estimatedPosts = rs.restricted ? 0 : rs.activeUsers > 100 ? 18 : rs.activeUsers > 10 ? 4 : 0.4;
      const status = deriveStatusFromActivity(estimatedDays, rs.restricted);
      return {
        name: rs.name,
        title: rs.title,
        description: rs.description,
        subscribers: rs.subscribers,
        activeUsers: rs.activeUsers,
        postsPerDay: estimatedPosts,
        lastPostAt: new Date(Date.now() - estimatedDays * 86_400_000).toISOString(),
        daysSinceLastPost: estimatedDays,
        engagementScore: computeEngagementScore({
          subscribers: rs.subscribers,
          activeUsers: rs.activeUsers,
          postsPerDay: estimatedPosts,
          daysSinceLastPost: estimatedDays,
          restricted: rs.restricted,
        }),
        nsfw: rs.nsfw,
        status,
        feedId: subToFeedId.get(rs.name.toLowerCase()) ?? null,
        source: 'reddit',
        whitelisted: false,
        queuedForUnsub: false,
      };
    });

    setWorkspace((prev) => ({
      ...prev,
      subreddits: nextSubs,
      feeds: nextFeeds.length > 0 ? nextFeeds : prev.feeds,
      dataSourceLabel: `Reddit (u/${data.username || 'connected'})`,
      lastUpdated: new Date().toISOString(),
      logs: pushLog(
        prev.logs,
        `Synced ${nextSubs.length} subreddits & ${nextFeeds.length} feeds from u/${data.username}`,
        nextSubs.length,
        'sync',
      ),
    }));
    showToast(`Synced ${nextSubs.length} subreddits from Reddit.`);
  };

  const handleDisconnectReddit = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' });
    } finally {
      await refreshRedditStatus();
      showToast('Disconnected Reddit account.');
    }
  };

  const handleSyncFeedToReddit = async (feedId: string) => {
    const feed = workspace.feeds.find((f) => f.id === feedId);
    if (!feed) return;
    const members = workspace.subreddits.filter((s) => s.feedId === feedId).map((s) => s.name);
    const resp = await fetch('/api/reddit/multireddit', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: feed.name,
        description: feed.description,
        subreddits: members,
      }),
    });
    const data = (await resp.json()) as { error?: string; multipath?: string };
    if (!resp.ok) {
      showToast(data.error || 'Could not sync feed to Reddit.');
      return;
    }
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.map((f) =>
        f.id === feedId ? { ...f, syncedWithReddit: true, multipath: data.multipath } : f,
      ),
      logs: pushLog(prev.logs, `Synced custom feed "${feed.name}" to Reddit`, members.length, 'sync'),
    }));
    showToast(`Synced "${feed.name}" (${members.length} subs) to Reddit.`);
  };

  const handleExecuteRedditUnsub = async (names: string[]) => {
    const removed: string[] = [];
    for (let i = 0; i < names.length; i += 50) {
      const batch = names.slice(i, i + 50);
      const resp = await fetch('/api/reddit/unsubscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subreddits: batch }),
      });
      const data = (await resp.json()) as { error?: string; unsubscribed?: string[] };
      if (!resp.ok) {
        throw new Error(data.error || `Reddit unsubscribe failed (HTTP ${resp.status})`);
      }
      removed.push(...(data.unsubscribed ?? batch));
    }
    const removedSet = new Set(removed);
    setWorkspace((prev) => ({
      ...prev,
      subreddits: prev.subreddits.filter((s) => !removedSet.has(s.name)),
      logs: pushLog(prev.logs, `Unsubscribed from ${removed.length} subreddits on Reddit`, removed.length, 'cleanup'),
    }));
    showToast(`Unsubscribed from ${removed.length} subreddits on Reddit.`);
  };

  const handleImportData = (payload: {
    subreddits: Subreddit[];
    feeds?: CustomFeed[];
    mode: 'replace' | 'merge';
    label: string;
  }) => {
    const snap: UndoSnapshot = {
      label: payload.label,
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };

    setWorkspace((prev) => {
      if (payload.mode === 'replace') {
        return {
          ...prev,
          subreddits: payload.subreddits,
          feeds: payload.feeds?.length ? payload.feeds : prev.feeds,
          dataSourceLabel: `Imported (${payload.subreddits.length} subs)`,
          lastUpdated: new Date().toISOString(),
          logs: pushLog(prev.logs, payload.label, payload.subreddits.length, 'import'),
        };
      }
      const existing = new Set(prev.subreddits.map((s) => s.name.toLowerCase()));
      const additions = payload.subreddits.filter((s) => !existing.has(s.name.toLowerCase()));
      return {
        ...prev,
        subreddits: [...prev.subreddits, ...additions],
        lastUpdated: new Date().toISOString(),
        logs: pushLog(prev.logs, `${payload.label} (${additions.length} new)`, additions.length, 'import'),
      };
    });
    showToast(payload.label, snap);
  };

  const handleBridgeImported = (payload: BridgeImportPayload, mode: 'sync' | 'discover') => {
    const snap: UndoSnapshot = {
      label: mode === 'sync' ? 'Background Reddit sync' : 'Live Reddit discovery',
      subreddits: workspace.subreddits,
      feeds: workspace.feeds,
    };

    const rawSubs = payload.subreddits ?? [];
    const rawFeeds = payload.customFeeds ?? [];
    const rawRecs = payload.recommendations ?? [];

    const normalizedRecs: RecommendedSub[] = [];
    const seenRec = new Set<string>();
    for (const r of rawRecs) {
      const name = String(r['name'] || r['display_name'] || '')
        .replace(/^\/?r\//i, '')
        .replace(/[^A-Za-z0-9_]/g, '');
      if (!name || name.length < 2 || seenRec.has(name.toLowerCase())) continue;
      seenRec.add(name.toLowerCase());
      normalizedRecs.push({
        name,
        title: String(r['title'] || name),
        description: String(r['description'] || r['public_description'] || ''),
        subscribers: Number(r['subscribers'] || 0),
        nsfw: Boolean(r['nsfw'] ?? r['over18']),
        feedId: typeof r['feedId'] === 'string' && r['feedId'] ? r['feedId'] : null,
        matchedTopic: String(r['matchedTopic'] || 'related'),
        source: 'reddit',
        queuedToJoin: false,
        dismissed: false,
      });
    }

    if (mode === 'discover' || rawSubs.length === 0) {
      setWorkspace((prev) => {
        const existingRecs = new Set((prev.recommendations ?? []).map((x) => x.name.toLowerCase()));
        const joinedLower = new Set(prev.subreddits.map((x) => x.name.toLowerCase()));
        const additions = normalizedRecs.filter(
          (r) => !existingRecs.has(r.name.toLowerCase()) && !joinedLower.has(r.name.toLowerCase()),
        );
        return {
          ...prev,
          recommendations: [...additions, ...(prev.recommendations ?? [])],
          lastUpdated: new Date().toISOString(),
          logs: pushLog(
            prev.logs,
            `Discovered ${additions.length} new related subreddits via console`,
            additions.length,
            'import',
          ),
        };
      });
      showToast(`Found ${normalizedRecs.length} related recommendations from Reddit.`, snap);
      return;
    }

    const nextFeeds: CustomFeed[] = [];
    rawFeeds.forEach((f, idx) => {
      const fName = String(f['name'] || f['display_name'] || '').trim();
      if (!fName) return;
      nextFeeds.push({
        id: `bridge_feed_${idx}_${Date.now()}`,
        name: fName,
        description: String(f['description'] || ''),
        isCollapsed: idx > 1,
        syncedWithReddit: true,
        multipath: typeof f['path'] === 'string' ? f['path'] : undefined,
        sortOrder: nextFeeds.length + 1,
        accentHex: FEED_COLORS[nextFeeds.length % FEED_COLORS.length],
      });
    });

    const subToFeedId = new Map<string, string>();
    rawFeeds.forEach((f, idx) => {
      const feedObj = nextFeeds[idx];
      if (!feedObj) return;
      const members = Array.isArray(f['subreddits']) ? f['subreddits'] : [];
      for (const m of members) {
        if (typeof m === 'string') {
          subToFeedId.set(m.replace(/^\/?r\//i, '').toLowerCase(), feedObj.id);
        }
      }
    });

    const seenSub = new Set<string>();
    const nextSubs: Subreddit[] = [];
    for (const s of rawSubs) {
      const name = String(s['name'] || s['display_name'] || '')
        .replace(/^\/?r\//i, '')
        .replace(/[^A-Za-z0-9_]/g, '');
      if (!name || name.length < 2 || seenSub.has(name.toLowerCase())) continue;
      seenSub.add(name.toLowerCase());
      const subscribers = Number(s['subscribers'] || 0);
      const activeUsers = Number(s['accounts_active'] || s['activeUsers'] || 0);
      const restricted = Boolean(
        s['quarantine'] ||
          s['restricted'] ||
          s['subreddit_type'] === 'private' ||
          s['subreddit_type'] === 'restricted' ||
          s['subreddit_type'] === 'archived',
      );
      const estimatedDays = restricted ? 240 : activeUsers > 10 ? 2 : activeUsers > 0 ? 12 : 45;
      const estimatedPosts = restricted ? 0 : activeUsers > 100 ? 18 : activeUsers > 10 ? 4 : 0.4;
      nextSubs.push({
        name,
        title: String(s['title'] || name),
        description: String(s['public_description'] || s['description'] || ''),
        subscribers,
        activeUsers,
        postsPerDay: estimatedPosts,
        lastPostAt: new Date(Date.now() - estimatedDays * 86_400_000).toISOString(),
        daysSinceLastPost: estimatedDays,
        engagementScore: computeEngagementScore({
          subscribers,
          activeUsers,
          postsPerDay: estimatedPosts,
          daysSinceLastPost: estimatedDays,
          restricted,
        }),
        nsfw: Boolean(s['over18'] ?? s['nsfw']),
        status: deriveStatusFromActivity(estimatedDays, restricted),
        feedId: subToFeedId.get(name.toLowerCase()) ?? null,
        source: 'import',
        whitelisted: false,
        queuedForUnsub: false,
      });
    }

    const joinedLower = new Set(nextSubs.map((s) => s.name.toLowerCase()));
    const filteredRecs = normalizedRecs.filter((r) => !joinedLower.has(r.name.toLowerCase()));
    const clusterCount = buildTopicClusters(nextSubs, 2).length;

    setWorkspace((prev) => ({
      ...prev,
      subreddits: nextSubs,
      feeds: nextFeeds.length > 0 ? nextFeeds : prev.feeds,
      recommendations: filteredRecs.length > 0 ? filteredRecs : prev.recommendations ?? [],
      dataSourceLabel: payload.username
        ? `Console (u/${payload.username})`
        : `Console (${nextSubs.length} subs)`,
      lastUpdated: new Date().toISOString(),
      logs: pushLog(
        prev.logs,
        `Background sync: ${nextSubs.length} subs, ${clusterCount} topic clusters, ${filteredRecs.length} recs`,
        nextSubs.length,
        'sync',
      ),
    }));

    showToast(
      `Imported ${nextSubs.length} subs, grouped ${clusterCount} same-topic clusters, found ${filteredRecs.length} recommendations.`,
      snap,
    );
  };

  const handleToggleJoinQueue = (name: string) => {
    setWorkspace((prev) => ({
      ...prev,
      recommendations: (prev.recommendations ?? []).map((r) =>
        r.name === name ? { ...r, queuedToJoin: !r.queuedToJoin } : r,
      ),
    }));
  };

  const handleDismissRec = (name: string) => {
    setWorkspace((prev) => ({
      ...prev,
      recommendations: (prev.recommendations ?? []).map((r) =>
        r.name === name ? { ...r, dismissed: true, queuedToJoin: false } : r,
      ),
    }));
  };

  const handleToggleDiscreetMode = () => {
    setWorkspace((prev) => ({ ...prev, discreetMode: !prev.discreetMode }));
  };

  const handleLoadDemo = () => {
    const fresh = generateDemoWorkspace();
    setWorkspace({
      ...fresh,
      recommendations: buildDemoRecommendations(fresh.subreddits, fresh.feeds),
      discreetMode: false,
    });
    setViewPreset({});
    showToast('Loaded fresh 1,080-subreddit demo workspace.');
  };

  const pendingSummary = useMemo(
    () =>
      getPendingChangesSummary(
        workspace.subreddits,
        workspace.feeds,
        workspace.recommendations ?? [],
      ),
    [workspace.subreddits, workspace.feeds, workspace.recommendations],
  );

  const handleMarkAllSyncedLocally = (
    feedIds: string[],
    unsubNames: string[],
    joinNames: string[],
  ) => {
    const feedSet = new Set(feedIds);
    const unsubSet = new Set(unsubNames);
    const joinSet = new Set(joinNames);
    setWorkspace((prev) => {
      const existingLower = new Set(prev.subreddits.map((s) => s.name.toLowerCase()));
      const newlyJoined: Subreddit[] = (prev.recommendations ?? [])
        .filter((r) => joinSet.has(r.name) && !existingLower.has(r.name.toLowerCase()))
        .map((r) => ({
          name: r.name,
          title: r.title || r.name,
          description: r.description,
          subscribers: r.subscribers,
          activeUsers: Math.round(r.subscribers * 0.002),
          postsPerDay: 4,
          lastPostAt: new Date().toISOString(),
          daysSinceLastPost: 1,
          engagementScore: computeEngagementScore({
            subscribers: r.subscribers,
            activeUsers: Math.round(r.subscribers * 0.002),
            postsPerDay: 4,
            daysSinceLastPost: 1,
            restricted: false,
          }),
          nsfw: r.nsfw,
          status: 'active',
          feedId: r.feedId,
          source: 'import',
          whitelisted: false,
          queuedForUnsub: false,
        }));

      return {
        ...prev,
        feeds: prev.feeds.map((f) =>
          feedSet.has(f.id) ? { ...f, syncedWithReddit: true } : f,
        ),
        subreddits: [
          ...newlyJoined,
          ...prev.subreddits.filter((s) => !unsubSet.has(s.name)),
        ],
        recommendations: (prev.recommendations ?? []).filter((r) => !joinSet.has(r.name)),
        logs: pushLog(
          prev.logs,
          `Applied ${joinNames.length} joins, ${unsubNames.length} unsubs & ${feedIds.length} feeds`,
          joinNames.length + unsubNames.length + feedIds.length,
          'sync',
        ),
      };
    });
    showToast('Marked all pending changes as applied.');
  };

  const handleApplyAllViaOAuth = async (
    onProgress: (done: number, total: number, label: string) => void,
  ): Promise<{ unsubscribed: number; feedsSynced: number; skippedOverCap: number }> => {
    const { unsubNames, readyFeeds, overCapFeeds } = getPendingChangesSummary(
      workspace.subreddits,
      workspace.feeds,
    );
    const totalSteps = (unsubNames.length > 0 ? Math.ceil(unsubNames.length / 50) : 0) + readyFeeds.length;
    let doneSteps = 0;
    const unsubscribedList: string[] = [];

    for (let i = 0; i < unsubNames.length; i += 50) {
      const batch = unsubNames.slice(i, i + 50);
      onProgress(doneSteps, totalSteps, `Unsubscribing batch ${Math.floor(i / 50) + 1}...`);
      const resp = await fetch('/api/reddit/unsubscribe', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ subreddits: batch }),
      });
      const data = (await resp.json()) as { error?: string; unsubscribed?: string[] };
      if (!resp.ok) {
        throw new Error(data.error || `Unsubscribe failed (HTTP ${resp.status})`);
      }
      unsubscribedList.push(...(data.unsubscribed ?? batch));
      doneSteps += 1;
    }

    const syncedFeedIds: string[] = [];
    for (const item of readyFeeds) {
      onProgress(doneSteps, totalSteps, `Syncing "${item.feed.name}"...`);
      const resp = await fetch('/api/reddit/multireddit', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: item.feed.name,
          description: item.feed.description,
          subreddits: item.subreddits,
        }),
      });
      const data = (await resp.json()) as { error?: string; multipath?: string };
      if (!resp.ok) {
        throw new Error(data.error || `Failed syncing "${item.feed.name}"`);
      }
      syncedFeedIds.push(item.feed.id);
      doneSteps += 1;
    }

    onProgress(totalSteps, totalSteps, 'All updates applied');
    const unsubSet = new Set(unsubscribedList);
    const feedSet = new Set(syncedFeedIds);
    setWorkspace((prev) => ({
      ...prev,
      feeds: prev.feeds.map((f) =>
        feedSet.has(f.id) ? { ...f, syncedWithReddit: true } : f,
      ),
      subreddits: prev.subreddits.filter((s) => !unsubSet.has(s.name)),
      logs: pushLog(
        prev.logs,
        `One-click update: ${unsubscribedList.length} unsubs, ${syncedFeedIds.length} feeds synced`,
        unsubscribedList.length + syncedFeedIds.length,
        'sync',
      ),
    }));

    return {
      unsubscribed: unsubscribedList.length,
      feedsSynced: syncedFeedIds.length,
      skippedOverCap: overCapFeeds.length,
    };
  };

  const clusterTopics = useMemo(
    () => extractTopTopicsByFeed(workspace.subreddits, workspace.feeds, 3),
    [workspace.subreddits, workspace.feeds],
  );

  const navCounts = useMemo(() => {
    const joinedLower = new Set(workspace.subreddits.map((s) => s.name.toLowerCase()));
    const clusters = buildTopicClusters(workspace.subreddits, 2);
    return {
      total: workspace.subreddits.length,
      unsorted: workspace.subreddits.filter((s) => s.feedId === null).length,
      queued: workspace.subreddits.filter((s) => s.queuedForUnsub).length,
      nsfw: workspace.subreddits.filter((s) => s.nsfw).length,
      clusters: clusters.length,
      discover: (workspace.recommendations ?? []).filter(
        (r) => !r.dismissed && !joinedLower.has(r.name.toLowerCase()),
      ).length,
    };
  }, [workspace.subreddits, workspace.recommendations]);

  const navItems: Array<{
    key: ActiveView;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'feeds', label: 'Feeds', icon: Layers, count: workspace.feeds.length },
    { key: 'clusters', label: 'Clusters', icon: GitMerge, count: navCounts.clusters },
    { key: 'discover', label: 'Discover', icon: Radar, count: navCounts.discover },
    { key: 'autosort', label: 'Auto-Sort', icon: Sparkles, count: navCounts.unsorted },
    { key: 'cleanup', label: 'Cleanup', icon: Trash2, count: navCounts.queued },
    { key: 'exports', label: 'Exports', icon: Download },
  ];

  const viewTitle: Record<ActiveView, string> = {
    overview: 'Overview',
    feeds: 'OneTab Feeds',
    clusters: 'Topic Clusters',
    discover: 'Recommendations',
    autosort: 'Auto-Sort Studio',
    cleanup: 'Cleanup Queue',
    exports: 'Export Center',
  };

  const presetKey = JSON.stringify(viewPreset);
  const discreetMode = Boolean(workspace.discreetMode);

  return (
    <div className="min-h-screen bg-[#0B0F17] text-[#F8FAFC] flex">
      {/* Desktop Sidebar (248px) */}
      <aside className="hidden lg:flex flex-col w-[248px] shrink-0 border-r border-[#1E293B] bg-[#0E131D] sticky top-0 h-screen">
        <div className="h-14 px-5 flex items-center border-b border-[#1E293B]">
          <span className="text-base font-bold tracking-tight text-[#F8FAFC] whitespace-nowrap">
            SubShelf
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map(({ key, label, icon: Icon, count }) => {
            const active = activeView === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => navigate(key)}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#161F30] text-[#F8FAFC]'
                    : 'text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#111827]'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon
                    className={`w-4 h-4 ${active ? 'text-[#F97316]' : 'text-[#64748B]'}`}
                  />
                  {label}
                </span>
                {typeof count === 'number' && (
                  <span className="font-mono text-xs text-[#64748B] tabular-nums">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* One-Click Update All + Privacy Toggle + Source Footer */}
        <div className="p-3 border-t border-[#1E293B] space-y-2.5">
          <button
            type="button"
            onClick={handleToggleDiscreetMode}
            className={`w-full flex items-center justify-between gap-2 rounded-md border px-3 py-1.5 text-xs transition-colors whitespace-nowrap ${
              discreetMode
                ? 'border-[#F97316]/50 bg-[#F97316]/10 text-[#F97316]'
                : 'border-[#1E293B] bg-[#111827] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              {discreetMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {discreetMode ? 'Discreet Mode On' : 'Discreet Mode'}
            </span>
            <span className="text-[10px] opacity-75">{discreetMode ? 'Blur' : 'Clear'}</span>
          </button>

          <button
            type="button"
            onClick={() => setApplyModalOpen(true)}
            className={`w-full flex items-center justify-between gap-2 rounded-md px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              pendingSummary.totalPendingItems > 0
                ? 'bg-[#F97316] text-[#0B0F17] hover:bg-[#EA580C]'
                : 'border border-[#1E293B] bg-[#111827] text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <CloudUpload className="w-3.5 h-3.5 shrink-0" />
              Update All Changes
            </span>
            {pendingSummary.totalPendingItems > 0 && (
              <span className="font-mono tabular-nums">
                {pendingSummary.totalPendingItems}
              </span>
            )}
          </button>

          <div className="px-1 space-y-1.5 text-xs">
            <div className="flex items-baseline justify-between">
              <span className="text-[#64748B]">Source</span>
              <span className="text-[#CBD5E1] truncate max-w-[140px]">
                {redditStatus.connected ? `u/${redditStatus.username}` : 'Local'}
              </span>
            </div>
            <div className="flex items-baseline justify-between font-mono tabular-nums">
              <span className="text-[#64748B] font-sans">Tracked</span>
              <span className="text-[#CBD5E1]">
                {navCounts.total.toLocaleString()} · {navCounts.nsfw} NSFW
              </span>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#0E131D] border-r border-[#1E293B] flex flex-col">
            <div className="h-14 px-5 flex items-center justify-between border-b border-[#1E293B]">
              <span className="text-base font-bold text-[#F8FAFC]">SubShelf</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1 text-[#94A3B8]"
                aria-label="Close navigation"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="p-3 space-y-1">
              {navItems.map(({ key, label, icon: Icon, count }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigate(key)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-sm font-medium ${
                    activeView === key
                      ? 'bg-[#161F30] text-[#F8FAFC]'
                      : 'text-[#94A3B8]'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className="w-4 h-4" />
                    {label}
                  </span>
                  {typeof count === 'number' && (
                    <span className="font-mono text-xs tabular-nums">{count}</span>
                  )}
                </button>
              ))}
            </nav>
            <div className="p-3 mt-auto border-t border-[#1E293B] space-y-2">
              <button
                type="button"
                onClick={handleToggleDiscreetMode}
                className={`w-full inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs ${
                  discreetMode
                    ? 'border-[#F97316]/50 bg-[#F97316]/10 text-[#F97316]'
                    : 'border-[#1E293B] bg-[#111827] text-[#94A3B8]'
                }`}
              >
                {discreetMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                {discreetMode ? 'Discreet Mode On' : 'Discreet Mode'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  setApplyModalOpen(true);
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F97316] px-3 py-2 text-xs font-semibold text-[#0B0F17]"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                Update All Changes ({pendingSummary.totalPendingItems})
              </button>
            </div>
          </div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileNavOpen(false)}
          />
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb | Quick Search | 1 Primary Action */}
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 border-b border-[#1E293B] bg-[#0B0F17]/95 backdrop-blur flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 rounded text-[#94A3B8] hover:text-[#F8FAFC] hover:bg-[#161F30]"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm whitespace-nowrap truncate">
              <span className="text-[#64748B] hidden sm:inline">SubShelf</span>
              <span className="text-[#475569] hidden sm:inline">/</span>
              <span className="font-semibold text-[#F8FAFC]">{viewTitle[activeView]}</span>
            </div>
          </div>

          <form
            onSubmit={handleGlobalSearchSubmit}
            className="hidden md:flex items-center flex-1 max-w-md relative"
          >
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 pointer-events-none" />
            <input
              type="text"
              value={globalSearch}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Jump to r/subreddit..."
              className="w-full rounded-md border border-[#1E293B] bg-[#111827] pl-8 pr-3 py-1.5 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
            />
          </form>

          <button
            type="button"
            onClick={() => {
              setBridgeMode('sync');
              setImportInitialTab(redditStatus.connected ? 'reddit' : 'bridge');
              setImportModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-3.5 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] transition-colors whitespace-nowrap shrink-0"
          >
            <Link2 className="w-3.5 h-3.5" />
            {redditStatus.connected ? 'Sync Reddit' : 'Console Sync'}
          </button>
        </header>

        {/* Active View Canvas */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeView === 'overview' && (
            <OverviewView
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              logs={workspace.logs}
              onNavigate={navigate}
              onAutoSplitAll={handleAutoSplitAll}
            />
          )}

          {activeView === 'feeds' && (
            <FeedsView
              key={presetKey}
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              preset={viewPreset}
              redditConnected={redditStatus.connected}
              discreetMode={discreetMode}
              onClearPreset={() => setViewPreset({})}
              onToggleCollapse={handleToggleCollapse}
              onSetAllCollapsed={handleSetAllCollapsed}
              onCreateFeed={handleCreateFeed}
              onRenameFeed={handleRenameFeed}
              onDeleteFeed={handleDeleteFeed}
              onSplitFeed={handleSplitFeed}
              onSyncFeedToReddit={handleSyncFeedToReddit}
              onMoveSubreddits={handleMoveSubreddits}
              onToggleWhitelist={handleToggleWhitelist}
              onToggleQueueUnsub={handleToggleQueueUnsub}
              onTogglePin={handleTogglePin}
              onSendToAISort={(names) => {
                setAiPreselected(names);
                setActiveView('autosort');
              }}
            />
          )}

          {activeView === 'clusters' && (
            <ClustersView
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              discreetMode={discreetMode}
              onMoveSubreddits={handleMoveSubreddits}
              onToggleQueueUnsub={handleToggleQueueUnsub}
            />
          )}

          {activeView === 'discover' && (
            <RecommendationsView
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              recommendations={workspace.recommendations ?? []}
              discreetMode={discreetMode}
              onToggleJoinQueue={handleToggleJoinQueue}
              onDismissRec={handleDismissRec}
              onOpenBridgeDiscover={() => {
                setBridgeMode('discover');
                setImportInitialTab('bridge');
                setImportModalOpen(true);
              }}
            />
          )}

          {activeView === 'autosort' && (
            <AutoSortView
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              rules={workspace.rules}
              preselectedNames={aiPreselected}
              onClearPreselected={() => setAiPreselected([])}
              onAddRule={handleAddRule}
              onToggleRule={handleToggleRule}
              onDeleteRule={handleDeleteRule}
              onRunAllRules={handleRunAllRules}
              onApplyAICategorization={handleApplyAICategorization}
            />
          )}

          {activeView === 'cleanup' && (
            <CleanupView
              key={presetKey}
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              preset={viewPreset}
              redditConnected={redditStatus.connected}
              onToggleWhitelist={handleToggleWhitelist}
              onToggleQueueUnsub={handleToggleQueueUnsub}
              onRemoveLocally={handleRemoveLocally}
              onExecuteRedditUnsub={handleExecuteRedditUnsub}
            />
          )}

          {activeView === 'exports' && (
            <ExportsView
              subreddits={workspace.subreddits}
              feeds={workspace.feeds}
              onOpenImportModal={() => {
                setImportInitialTab('import');
                setImportModalOpen(true);
              }}
            />
          )}
        </main>
      </div>

      {/* Sync / Import Modal */}
      <ImportSyncModal
        open={importModalOpen}
        initialTab={importInitialTab}
        bridgeMode={bridgeMode}
        topics={clusterTopics}
        redditStatus={redditStatus}
        onClose={() => setImportModalOpen(false)}
        onRefreshRedditStatus={refreshRedditStatus}
        onSyncFromReddit={handleSyncFromReddit}
        onDisconnectReddit={handleDisconnectReddit}
        onImportData={handleImportData}
        onBridgeImported={handleBridgeImported}
        onLoadDemo={handleLoadDemo}
      />

      {/* One-Click Update All Changes Modal */}
      <ApplyChangesModal
        open={applyModalOpen}
        subreddits={workspace.subreddits}
        feeds={workspace.feeds}
        recommendations={workspace.recommendations ?? []}
        redditConnected={redditStatus.connected}
        onClose={() => setApplyModalOpen(false)}
        onAutoSplitAll={handleAutoSplitAll}
        onMarkAllSyncedLocally={handleMarkAllSyncedLocally}
        onApplyAllViaOAuth={handleApplyAllViaOAuth}
      />

      {/* Feedback & Undo Toast */}
      {toastMessage && (
        <div className="fixed top-16 right-4 z-50 flex items-center gap-3 rounded-lg border border-[#2D3B52] bg-[#161F30] px-4 py-2.5 text-xs text-[#F8FAFC] max-w-md">
          <span className="truncate">{toastMessage}</span>
          {undoSnapshot && (
            <button
              type="button"
              onClick={handleUndo}
              className="inline-flex items-center gap-1 text-[#F97316] hover:text-[#FB923C] font-medium whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="text-[#64748B] hover:text-[#F8FAFC] shrink-0"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
