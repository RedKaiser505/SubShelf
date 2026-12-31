import { useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, Upload } from 'lucide-react';
import type { CustomFeed, Subreddit } from '../types';
import {
  exportAsCsv,
  exportAsJson,
  exportAsMarkdown,
  exportAsMultiredditUrls,
  exportAsPlainText,
  triggerFileDownload,
} from '../lib/exporters';
import { buildMultiredditUrls } from '../lib/utils';

interface ExportsViewProps {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  onOpenImportModal: () => void;
}

type ExportFormat = 'json' | 'csv' | 'markdown' | 'multireddit' | 'text';
type ExportScope = 'all' | 'active' | 'unsorted' | 'queued' | string;

export function ExportsView({ subreddits, feeds, onOpenImportModal }: ExportsViewProps) {
  const [format, setFormat] = useState<ExportFormat>('multireddit');
  const [scope, setScope] = useState<ExportScope>('all');
  const [nsfwMode, setNsfwMode] = useState<'all' | 'sfw' | 'nsfw'>('all');
  const [copied, setCopied] = useState(false);

  const scopedSubs = useMemo(() => {
    return subreddits.filter((s) => {
      if (nsfwMode === 'sfw' && s.nsfw) return false;
      if (nsfwMode === 'nsfw' && !s.nsfw) return false;
      if (scope === 'all') return true;
      if (scope === 'active') return s.status === 'active';
      if (scope === 'unsorted') return s.feedId === null;
      if (scope === 'queued') return s.queuedForUnsub;
      return s.feedId === scope;
    });
  }, [subreddits, scope, nsfwMode]);

  const scopedFeeds = useMemo(() => {
    if (scope === 'all' || scope === 'active' || scope === 'queued') return feeds;
    if (scope === 'unsorted') return [];
    return feeds.filter((f) => f.id === scope);
  }, [feeds, scope]);

  const output = useMemo(() => {
    switch (format) {
      case 'json':
        return exportAsJson(scopedSubs, scopedFeeds);
      case 'csv':
        return exportAsCsv(scopedSubs, scopedFeeds);
      case 'markdown':
        return exportAsMarkdown(scopedSubs, scopedFeeds);
      case 'multireddit':
        return exportAsMultiredditUrls(scopedSubs, scopedFeeds);
      case 'text':
      default:
        return exportAsPlainText(scopedSubs);
    }
  }, [format, scopedSubs, scopedFeeds]);

  const formatMeta: Record<ExportFormat, { label: string; ext: string; mime: string; desc: string }> = {
    multireddit: {
      label: 'Reddit Feed URLs',
      ext: 'txt',
      mime: 'text/plain;charset=utf-8',
      desc: 'Auto-chunked reddit.com/r/sub1+sub2 links capped at 100 subreddits each.',
    },
    json: {
      label: 'JSON Backup',
      ext: 'json',
      mime: 'application/json;charset=utf-8',
      desc: 'Full SubShelf snapshot including feeds, metrics, rules metadata, and health flags.',
    },
    csv: {
      label: 'CSV Spreadsheet',
      ext: 'csv',
      mime: 'text/csv;charset=utf-8',
      desc: 'Open in Excel, Google Sheets, or Notion with engagement & activity columns.',
    },
    markdown: {
      label: 'Markdown Directory',
      ext: 'md',
      mime: 'text/markdown;charset=utf-8',
      desc: 'Grouped directory with clickable links and combined multireddit headers.',
    },
    text: {
      label: 'Plain List',
      ext: 'txt',
      mime: 'text/plain;charset=utf-8',
      desc: 'One r/subreddit per line for scripts or quick pasting.',
    },
  };

  const quickLaunchUrls = useMemo(() => {
    if (format !== 'multireddit') return [];
    const results: Array<{ label: string; url: string }> = [];
    for (const feed of scopedFeeds) {
      const members = scopedSubs.filter((s) => s.feedId === feed.id).map((s) => s.name);
      const urls = buildMultiredditUrls(members, 100);
      urls.forEach((url, idx) => {
        results.push({
          label: urls.length > 1 ? `${feed.name} #${idx + 1}` : feed.name,
          url,
        });
      });
    }
    return results.slice(0, 12);
  }, [format, scopedFeeds, scopedSubs]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(output);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in restricted contexts
    }
  };

  const handleDownload = () => {
    const meta = formatMeta[format];
    triggerFileDownload(
      output,
      `subshelf-${scope}-${scopedSubs.length}.${meta.ext}`,
      meta.mime,
    );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-[#1E293B] bg-[#111827] p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-[#F8FAFC]">Export Center</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5 tabular-nums">
              {scopedSubs.length.toLocaleString()} subreddits selected for export
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenImportModal}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#E2E8F0] hover:border-[#334155] whitespace-nowrap w-fit"
          >
            <Upload className="w-3.5 h-3.5" />
            Import Backup
          </button>
        </div>

        {/* Format Selection Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2">
          {(Object.keys(formatMeta) as ExportFormat[]).map((key) => {
            const active = format === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFormat(key)}
                className={`text-left rounded-md border px-3 py-2.5 transition-colors ${
                  active
                    ? 'border-[#F97316] bg-[#F97316]/10 text-[#F8FAFC]'
                    : 'border-[#1E293B] bg-[#0B0F17] text-[#94A3B8] hover:border-[#334155] hover:text-[#E2E8F0]'
                }`}
              >
                <p className="text-xs font-medium whitespace-nowrap">{formatMeta[key].label}</p>
                <p className="text-[11px] text-[#64748B] mt-0.5 font-mono">.{formatMeta[key].ext}</p>
              </button>
            );
          })}
        </div>

        {/* Scope + NSFW Filter + Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              aria-label="Export scope"
              className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#F8FAFC]"
            >
              <option value="all">All Subreddits ({subreddits.length})</option>
              <option value="active">Active Only</option>
              <option value="unsorted">Unsorted Inbox</option>
              <option value="queued">Unsubscribe Queue</option>
              {feeds.map((f) => (
                <option key={f.id} value={f.id}>
                  Feed: {f.name}
                </option>
              ))}
            </select>

            <select
              value={nsfwMode}
              onChange={(e) => setNsfwMode(e.target.value as 'all' | 'sfw' | 'nsfw')}
              aria-label="Export NSFW filter"
              className="rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#F8FAFC]"
            >
              <option value="all">Include SFW + NSFW</option>
              <option value="sfw">SFW Only</option>
              <option value="nsfw">NSFW Only (18+)</option>
            </select>

            <span className="text-xs text-[#64748B] hidden xl:inline">
              {formatMeta[format].desc}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              disabled={!output}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs font-medium text-[#E2E8F0] hover:border-[#334155] disabled:opacity-40 whitespace-nowrap"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-[#22C55E]" /> : <Copy className="w-3.5 h-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              disabled={!output}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#F97316] px-3.5 py-1.5 text-xs font-medium text-[#0B0F17] hover:bg-[#EA580C] disabled:opacity-40 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Download .{formatMeta[format].ext}
            </button>
          </div>
        </div>
      </div>

      {/* Quick Launch Chunked Links */}
      {quickLaunchUrls.length > 0 && (
        <div className="rounded-lg border border-[#1E293B] bg-[#111827] px-5 py-4">
          <p className="text-xs font-medium text-[#94A3B8] mb-3">
            One-click Reddit feed links (auto-chunked at 100 subs)
          </p>
          <div className="flex flex-wrap gap-2">
            {quickLaunchUrls.map((item) => (
              <a
                key={item.label}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#0B0F17] px-3 py-1.5 text-xs text-[#E2E8F0] hover:border-[#F97316] hover:text-[#F97316] transition-colors whitespace-nowrap"
              >
                {item.label}
                <ExternalLink className="w-3 h-3" />
              </a>
            ))}
          </div>
        </div>
      )}

      {/* Preview Box */}
      <div className="rounded-lg border border-[#1E293B] bg-[#0B0F17] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[#1E293B] bg-[#111827] text-xs text-[#94A3B8]">
          <span>Preview</span>
          <span className="font-mono tabular-nums">
            {output.length.toLocaleString()} chars
          </span>
        </div>
        <pre className="p-4 font-mono text-xs text-[#CBD5E1] max-h-[380px] overflow-auto whitespace-pre-wrap break-all">
          {output ? output.slice(0, 12000) : 'No matching subreddits for this scope.'}
          {output.length > 12000 ? '\n\n… (preview truncated — download or copy for full export)' : ''}
        </pre>
      </div>
    </div>
  );
}
