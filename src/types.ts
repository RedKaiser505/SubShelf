export type SubredditStatus = 'active' | 'low' | 'dormant' | 'restricted';

export type SubredditSource = 'demo' | 'import' | 'reddit';

export interface Subreddit {
  name: string;
  title: string;
  description: string;
  subscribers: number;
  activeUsers: number;
  postsPerDay: number;
  lastPostAt: string; // ISO string
  daysSinceLastPost: number;
  engagementScore: number; // 0 - 100 normalized activity/engagement index
  nsfw: boolean;
  status: SubredditStatus;
  feedId: string | null; // null = Unsorted
  source: SubredditSource;
  whitelisted: boolean;
  queuedForUnsub: boolean;
  pinned?: boolean;
  aiReason?: string;
  aiConfidence?: number;
}

export interface CustomFeed {
  id: string;
  name: string;
  description: string;
  isCollapsed: boolean;
  syncedWithReddit: boolean;
  multipath?: string;
  sortOrder: number;
  accentHex: string;
}

export type RuleMatchField = 'any' | 'name' | 'description';
export type RuleNsfwFilter = 'any' | 'exclude' | 'only';

export interface SortRule {
  id: string;
  name: string;
  enabled: boolean;
  matchField: RuleMatchField;
  keywords: string[]; // lowercase tokens
  minSubscribers?: number;
  maxSubscribers?: number;
  nsfwFilter: RuleNsfwFilter;
  onlyUnsorted: boolean;
  targetFeedId: string;
  lastMatchedCount?: number;
}

export interface ActivityLogEntry {
  id: string;
  timestamp: string;
  label: string;
  affectedCount: number;
  type: 'sort' | 'cleanup' | 'feed' | 'import' | 'sync';
}

export interface UndoSnapshot {
  label: string;
  subreddits: Subreddit[];
  feeds: CustomFeed[];
}

export interface RecommendedSub {
  name: string;
  title: string;
  description: string;
  subscribers: number;
  nsfw: boolean;
  feedId: string | null; // null = universal recommendation
  matchedTopic: string;
  source: 'reddit' | 'local';
  queuedToJoin: boolean;
  dismissed: boolean;
}

export interface WorkspaceState {
  subreddits: Subreddit[];
  feeds: CustomFeed[];
  rules: SortRule[];
  recommendations?: RecommendedSub[];
  logs: ActivityLogEntry[];
  lastUpdated: string;
  dataSourceLabel: string;
  discreetMode?: boolean;
}

export type ActiveView =
  | 'overview'
  | 'feeds'
  | 'clusters'
  | 'discover'
  | 'autosort'
  | 'cleanup'
  | 'exports';

export interface ViewFilterPreset {
  status?: SubredditStatus | 'all' | 'unsorted' | 'queued' | 'whitelisted';
  feedId?: string | 'all' | 'unsorted' | 'overcap';
  search?: string;
  inactivityTier?: 'all' | '90' | '180' | '365' | 'restricted';
}
