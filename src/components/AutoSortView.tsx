import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Play,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  CustomFeed,
  RuleMatchField,
  RuleNsfwFilter,
  SortRule,
  Subreddit,
} from '../types';
import { previewRuleMatches } from '../lib/rules';

interface AutoSortViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  rules: SortRule[];
  preselectedNames: string[];
  onClearPreselected: () => void;
  onAddRule: (rule: Omit<SortRule, 'id'>) => void;
  onToggleRule: (ruleId: string) => void;
  onDeleteRule: (ruleId: string) => void;
  onRunAllRules: () => void;
  onApplyAICategorization: (payload: {
    assignments: Array<{
      name: string;
      feedName: string;
      confidence: number;
      reason: string;
    }>;
    suggestedNewFeeds: Array<{ name: string; description: string }>;
  }) => void;
}

interface PendingAIProposal {
  assignments: Array<{
    name: string;
    feedName: string;
    confidence: number;
    reason: string;
    accepted: boolean;
  }>;
  suggestedNewFeeds: Array<{ name: string; description: string }>;
}

export function AutoSortView({
  subreddits,
  feeds,
  rules,
  preselectedNames,
  onClearPreselected,
  onAddRule,
  onToggleRule,
  onDeleteRule,
  onRunAllRules,
  onApplyAICategorization,
}: AutoSortViewProps) {
  const [activeTab, setActiveTab] = useState<'ai' | 'rules'>(
    preselectedNames.length > 0 ? 'ai' : 'rules',
  );

  // Rule builder state
  const [ruleName, setRuleName] = useState('');
  const [keywordsText, setKeywordsText] = useState('');
  const [matchField, setMatchField] = useState<RuleMatchField>('any');
  const [nsfwFilter, setNsfwFilter] = useState<RuleNsfwFilter>('any');
  const [onlyUnsorted, setOnlyUnsorted] = useState(true);
  const [targetFeedId, setTargetFeedId] = useState(feeds[0]?.id ?? '');
  const [minSubs, setMinSubs] = useState('');

  // AI batch sorter state
  const [aiScope, setAiScope] = useState<'unsorted' | 'selected' | 'all_sample'>(
    preselectedNames.length > 0 ? 'selected' : 'unsorted',
  );
  const [allowNewFeeds, setAllowNewFeeds] = useState(true);
  const [skipNsfwInAI, setSkipNsfwInAI] = useState(true);
  const [maxToProcess, setMaxToProcess] = useState(80);
  const [aiRunning, setAiRunning] = useState(false);
  const [aiProgress, setAiProgress] = useState<{ done: number; total: number } | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<PendingAIProposal | null>(null);

  const unsortedCount = useMemo(
    () => subreddits.filter((s) => s.feedId === null).length,
    [subreddits],
  );

  const draftRule: SortRule = useMemo(
    () => ({
      id: '__draft__',
      name: ruleName || 'Draft Rule',
      enabled: true,
      matchField,
      keywords: keywordsText
        .split(',')
        .map((k) => k.trim().toLowerCase())
        .filter(Boolean),
      minSubscribers: minSubs.trim() ? Number(minSubs) : undefined,
      nsfwFilter,
      onlyUnsorted,
      targetFeedId,
    }),
    [ruleName, keywordsText, matchField, nsfwFilter, onlyUnsorted, targetFeedId, minSubs],
  );

  const draftMatches = useMemo(
    () =>
      draftRule.keywords.length > 0 || draftRule.minSubscribers !== undefined
        ? previewRuleMatches(subreddits, draftRule)
        : [],
    [subreddits, draftRule],
  );

  const totalRuleMatches = useMemo(() => {
    const matchedNames = new Set<string>();
    for (const r of rules) {
      if (!r.enabled) continue;
      for (const m of previewRuleMatches(subreddits, r)) matchedNames.add(m.name);
    }
    return matchedNames.size;
  }, [subreddits, rules]);

  const feedNameById = useMemo(() => new Map(feeds.map((f) => [f.id, f.name])), [feeds]);

  const handleCreateRule = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = ruleName.trim();
    const keywords = keywordsText
      .split(',')
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (!trimmedName || !targetFeedId || (keywords.length === 0 && !minSubs.trim())) return;

    onAddRule({
      name: trimmedName,
      enabled: true,
      matchField,
      keywords,
      minSubscribers: minSubs.trim() ? Number(minSubs) : undefined,
      nsfwFilter,
      onlyUnsorted,
      targetFeedId,
    });

    setRuleName('');
    setKeywordsText('');
    setMinSubs('');
  };

  const getAiTargetSubs = (): Subreddit[] => {
    const base =
      aiScope === 'selected' && preselectedNames.length > 0
        ? subreddits.filter((s) => new Set(preselectedNames).has(s.name))
        : aiScope === 'all_sample'
          ? subreddits
          : subreddits.filter((s) => s.feedId === null);
    const filtered = skipNsfwInAI ? base.filter((s) => !s.nsfw) : base;
    return filtered.slice(0, maxToProcess);
  };

  const handleRunAI = async () => {
    const targets = getAiTargetSubs();
    if (targets.length === 0) {
      setAiError('No subreddits found in the selected scope.');
      return;
    }

    setAiError(null);
    setProposal(null);
    setAiRunning(true);
    setAiProgress({ done: 0, total: targets.length });

    const chunkSize = 40;
    const allAssignments: PendingAIProposal['assignments'] = [];
    const newFeedsMap = new Map<string, { name: string; description: string }>();

    try {
      for (let i = 0; i < targets.length; i += chunkSize) {
        const chunk = targets.slice(i, i + chunkSize);
        const resp = await fetch('/api/ai/categorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            subreddits: chunk.map((s) => ({
              name: s.name,
              title: s.title,
              description: s.description,
              subscribers: s.subscribers,
              nsfw: s.nsfw,
            })),
            existingFeeds: feeds.map((f) => ({
              id: f.id,
              name: f.name,
              description: f.description,
            })),
            allowNewFeeds,
          }),
        });

        const data = (await resp.json()) as {
          error?: string;
          assignments?: Array<{
            name: string;
            feedName: string;
            confidence: number;
            reason: string;
          }>;
          suggestedNewFeeds?: Array<{ name: string; description: string }>;
        };

        if (!resp.ok) {
          throw new Error(data.error || `AI categorization failed (HTTP ${resp.status})`);
        }

        for (const a of data.assignments ?? []) {
          allAssignments.push({ ...a, accepted: true });
        }
        for (const nf of data.suggestedNewFeeds ?? []) {
          if (nf.name && !newFeedsMap.has(nf.name.toLowerCase())) {
            newFeedsMap.set(nf.name.toLowerCase(), nf);
          }
        }

        setAiProgress({ done: Math.min(i + chunk.length, targets.length), total: targets.length });
      }

      setProposal({
        assignments: allAssignments,
        suggestedNewFeeds: Array.from(newFeedsMap.values()),
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach AI categorization service.');
    } finally {
      setAiRunning(false);
    }
  };

  const handleCommitProposal = () => {
    if (!proposal) return;
    const accepted = proposal.assignments.filter((a) => a.accepted);
    onApplyAICategorization({
      assignments: accepted.map(({ name, feedName, confidence, reason }) => ({
        name,
        feedName,
        confidence,
        reason,
      })),
      suggestedNewFeeds: proposal.suggestedNewFeeds,
    });
    setProposal(null);
    onClearPreselected();
  };

  const targetSubsCount = getAiTargetSubs().length;

  return (
    <div className="space-y-5">
      {/* Mode Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-[#1E293B] bg-[#111827]">
          <button
            type="button"
            onClick={() => setActiveTab('rules')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'rules'
                ? 'bg-[#1E293B] text-[#F8FAFC]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            Keyword Rules ({rules.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ai')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              activeTab === 'ai'
                ? 'bg-[#F97316] text-[#0B0F17]'
                : 'text-[#94A3B8] hover:text-[#F8FAFC]'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            AI Semantic Sorter
          </button>
        </div>

        <div className="text-xs text-[#94A3B8] tabular-nums">
          {unsortedCount.toLocaleString()} unsorted · {totalRuleMatches.toLocaleString()} rule matches ready
        </div>
      </div>

      {activeTab === 'rules' ? (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
          {/* Existing Rules List */}
          <div className="lg:col-span-3 rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden">
            <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#1E293B]">
              <div>
                <h2 className="text-sm font-semibold text-[#F8FAFC]">Active Sorting Rules</h2>
                <p className="text-xs text-[#94A3B8]">
                  Runs instantaneously in priority order before AI sorting
                </p>
              </div>
              <button
                type="button"
                onClick={onRunAllRules}
                disabled={totalRuleMatches === 0}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-3.5 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40 whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5" />
                Run All Rules ({totalRuleMatches})
              </button>
            </div>

            {rules.length === 0 ? (
              <div className="px-5 py-12 text-center text-xs text-[#64748B]">
                No rules configured yet. Create your first keyword rule on the right.
              </div>
            ) : (
              <div className="divide-y divide-[#1E293B]">
                {rules.map((rule) => {
                  const matchCount = previewRuleMatches(subreddits, rule).length;
                  return (
                    <div
                      key={rule.id}
                      className="flex items-start justify-between gap-4 px-5 py-3.5 hover:bg-[#161F30]/50 transition-colors"
                    >
                      <div className="min-w-0 flex items-start gap-3">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={() => onToggleRule(rule.id)}
                          aria-label={`Toggle rule ${rule.name}`}
                          className="accent-[#F97316] mt-1 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span
                              className={`text-sm font-medium ${
                                rule.enabled ? 'text-[#F8FAFC]' : 'text-[#64748B] line-through'
                              }`}
                            >
                              {rule.name}
                            </span>
                            <span className="text-xs text-[#94A3B8]">
                              → {feedNameById.get(rule.targetFeedId) || 'Deleted Feed'}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-[#64748B] break-words">
                            {rule.keywords.join(', ') || 'All sizes'} · Field: {rule.matchField} ·{' '}
                            {rule.onlyUnsorted ? 'Unsorted only' : 'All subs'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono text-xs text-[#E2E8F0] tabular-nums">
                          {matchCount} match{matchCount === 1 ? '' : 'es'}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteRule(rule.id)}
                          className="p-1 text-[#64748B] hover:text-[#EF4444] rounded hover:bg-[#1E293B]"
                          aria-label={`Delete rule ${rule.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* New Rule Builder */}
          <form
            onSubmit={handleCreateRule}
            className="lg:col-span-2 rounded-lg border border-[#1E293B] bg-[#111827] p-5 space-y-3.5 h-fit"
          >
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">New Keyword Rule</h2>
              <p className="text-xs text-[#94A3B8] mt-0.5">Live match preview updates as you type</p>
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">Rule name</label>
              <input
                type="text"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                placeholder="e.g., Homelab & Self-Hosting"
                className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
              />
            </div>

            <div>
              <label className="block text-xs text-[#94A3B8] mb-1">
                Keywords (comma-separated)
              </label>
              <input
                type="text"
                value={keywordsText}
                onChange={(e) => setKeywordsText(e.target.value)}
                placeholder="docker, proxmox, nas, linux"
                className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B] focus:outline-none focus:border-[#F97316]"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Match field</label>
                <select
                  value={matchField}
                  onChange={(e) => setMatchField(e.target.value as RuleMatchField)}
                  className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-2 text-xs text-[#E2E8F0]"
                >
                  <option value="any">Name + description</option>
                  <option value="name">Subreddit name only</option>
                  <option value="description">Description only</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">NSFW filter</label>
                <select
                  value={nsfwFilter}
                  onChange={(e) => setNsfwFilter(e.target.value as RuleNsfwFilter)}
                  className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-2 text-xs text-[#E2E8F0]"
                >
                  <option value="any">Include all</option>
                  <option value="exclude">SFW only</option>
                  <option value="only">NSFW only</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Target feed</label>
                <select
                  value={targetFeedId}
                  onChange={(e) => setTargetFeedId(e.target.value)}
                  className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-2.5 py-2 text-xs text-[#E2E8F0]"
                >
                  {feeds.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#94A3B8] mb-1">Min members</label>
                <input
                  type="number"
                  value={minSubs}
                  onChange={(e) => setMinSubs(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2 text-xs text-[#F8FAFC] placeholder:text-[#64748B]"
                />
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyUnsorted}
                onChange={(e) => setOnlyUnsorted(e.target.checked)}
                className="accent-[#F97316]"
              />
              Apply only to Unsorted Inbox
            </label>

            {/* Live Preview */}
            <div className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2.5">
              <p className="font-mono text-xs text-[#94A3B8] tabular-nums">
                Live preview: {draftMatches.length} matching {draftMatches.length === 1 ? 'subreddit' : 'subreddits'}
              </p>
              {draftMatches.length > 0 && (
                <p className="mt-1 text-xs text-[#CBD5E1] truncate">
                  {draftMatches
                    .slice(0, 8)
                    .map((m) => `r/${m.name}`)
                    .join(', ')}
                  {draftMatches.length > 8 ? ` +${draftMatches.length - 8} more` : ''}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={!ruleName.trim() || !targetFeedId}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40"
            >
              <Plus className="w-3.5 h-3.5" />
              Save Rule
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          {/* AI Control Card */}
          <div className="rounded-lg border border-[#1E293B] bg-[#111827] p-5">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Scope</label>
                  <select
                    value={aiScope}
                    onChange={(e) => setAiScope(e.target.value as 'unsorted' | 'selected' | 'all_sample')}
                    className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value="unsorted">Unsorted Inbox ({unsortedCount})</option>
                    {preselectedNames.length > 0 && (
                      <option value="selected">
                        Selected from Feeds ({preselectedNames.length})
                      </option>
                    )}
                    <option value="all_sample">Re-evaluate batch from All</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-[#94A3B8] mb-1">Batch limit</label>
                  <select
                    value={maxToProcess}
                    onChange={(e) => setMaxToProcess(Number(e.target.value))}
                    className="w-full rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-2 text-xs text-[#F8FAFC]"
                  >
                    <option value={25}>Up to 25 subreddits</option>
                    <option value={40}>Up to 40 subreddits</option>
                    <option value={80}>Up to 80 subreddits</option>
                    <option value={120}>Up to 120 subreddits</option>
                  </select>
                </div>

                <div className="flex flex-col justify-end gap-1.5 pb-1">
                  <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowNewFeeds}
                      onChange={(e) => setAllowNewFeeds(e.target.checked)}
                      className="accent-[#F97316]"
                    />
                    Suggest new custom feeds
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-[#94A3B8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={skipNsfwInAI}
                      onChange={(e) => setSkipNsfwInAI(e.target.checked)}
                      className="accent-[#F97316]"
                    />
                    Skip NSFW (use over18 rules instead)
                  </label>
                </div>
              </div>

              <button
                type="button"
                disabled={aiRunning || targetSubsCount === 0}
                onClick={handleRunAI}
                className="inline-flex items-center justify-center gap-2 rounded-md bg-[#F97316] px-4 py-2 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {aiRunning
                  ? `Analyzing ${aiProgress?.done ?? 0}/${aiProgress?.total ?? targetSubsCount}...`
                  : `Classify ${targetSubsCount} Subreddits`}
              </button>
            </div>

            {aiRunning && aiProgress && (
              <div className="mt-4">
                <div className="h-1.5 w-full rounded bg-[#0B0F17] overflow-hidden">
                  <div
                    className="h-full bg-[#F97316] transition-all"
                    style={{
                      width: `${Math.max(4, (aiProgress.done / Math.max(1, aiProgress.total)) * 100)}%`,
                    }}
                  />
                </div>
                <p className="mt-1.5 text-xs text-[#94A3B8] font-mono tabular-nums">
                  Processing batch via Gemini semantic classifier ({aiProgress.done} / {aiProgress.total})
                </p>
              </div>
            )}

            {aiError && (
              <div className="mt-4 flex items-start gap-2.5 rounded-md border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs text-[#FCA5A5]">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#EF4444]" />
                <span>{aiError}</span>
              </div>
            )}
          </div>

          {/* Review & Commit Table */}
          {proposal ? (
            <div className="rounded-lg border border-[#1E293B] bg-[#111827] overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#1E293B]">
                <div>
                  <h3 className="text-sm font-semibold text-[#F8FAFC]">
                    Review AI Feed Proposals ({proposal.assignments.filter((a) => a.accepted).length} selected)
                  </h3>
                  {proposal.suggestedNewFeeds.length > 0 && (
                    <p className="text-xs text-[#F97316] mt-0.5">
                      New feeds to create: {proposal.suggestedNewFeeds.map((f) => f.name).join(' · ')}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setProposal(null)}
                    className="rounded-md border border-[#1E293B] px-3 py-1.5 text-xs text-[#94A3B8] hover:text-[#F8FAFC]"
                  >
                    Discard
                  </button>
                  <button
                    type="button"
                    onClick={handleCommitProposal}
                    disabled={proposal.assignments.filter((a) => a.accepted).length === 0}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-3.5 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Apply Assignments
                  </button>
                </div>
              </div>

              <div className="divide-y divide-[#1E293B] max-h-[460px] overflow-y-auto">
                {proposal.assignments.map((row, idx) => (
                  <div
                    key={`${row.name}-${idx}`}
                    className="grid grid-cols-[24px_minmax(0,1fr)_160px_60px] items-center gap-3 px-5 py-2.5 text-xs hover:bg-[#161F30]/60"
                  >
                    <input
                      type="checkbox"
                      checked={row.accepted}
                      onChange={() =>
                        setProposal((prev) =>
                          prev
                            ? {
                                ...prev,
                                assignments: prev.assignments.map((a, i) =>
                                  i === idx ? { ...a, accepted: !a.accepted } : a,
                                ),
                              }
                            : prev,
                        )
                      }
                      className="accent-[#F97316]"
                    />
                    <div className="min-w-0">
                      <span className="font-medium text-[#F8FAFC]">r/{row.name}</span>
                      <span className="text-[#64748B] ml-2">· {row.reason}</span>
                    </div>
                    <span className="text-[#F97316] font-medium truncate">{row.feedName}</span>
                    <span className="font-mono text-[#94A3B8] text-right tabular-nums">
                      {Math.round(row.confidence * 100)}%
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            !aiRunning && (
              <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-6 py-10 text-center">
                <p className="text-sm font-medium text-[#F8FAFC]">
                  Stage ambiguous subreddits through Gemini semantic sorting
                </p>
                <p className="text-xs text-[#94A3B8] mt-1 max-w-lg mx-auto">
                  Best used after running deterministic keyword rules. You review every suggested feed move, confidence score, and proposed new feed before committing changes.
                </p>
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}
