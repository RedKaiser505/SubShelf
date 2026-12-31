import type { CustomFeed, SortRule, Subreddit, WorkspaceState } from '../types';
import { computeEngagementScore, deriveStatusFromActivity } from '../lib/utils';

// Deterministic PRNG so demo data is crisp and stable across reloads
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const INITIAL_FEEDS: CustomFeed[] = [
  {
    id: 'feed_tech',
    name: 'Technology & Dev',
    description: 'Software engineering, open source, homelabbing, Linux, and hardware.',
    isCollapsed: false,
    syncedWithReddit: true,
    multipath: '/user/demo/m/tech_dev',
    sortOrder: 1,
    accentHex: '#38BDF8',
  },
  {
    id: 'feed_gaming',
    name: 'Gaming',
    description: 'PC gaming, indie releases, retro emulation, esports, and hardware deals.',
    isCollapsed: true,
    syncedWithReddit: true,
    multipath: '/user/demo/m/gaming',
    sortOrder: 2,
    accentHex: '#A78BFA',
  },
  {
    id: 'feed_ai',
    name: 'AI & Data',
    description: 'Machine learning papers, local LLMs, data visualization, and robotics.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 3,
    accentHex: '#F97316',
  },
  {
    id: 'feed_finance',
    name: 'Finance & Investing',
    description: 'Personal finance, index investing, tax strategy, and macroeconomics.',
    isCollapsed: true,
    syncedWithReddit: true,
    multipath: '/user/demo/m/finance',
    sortOrder: 4,
    accentHex: '#22C55E',
  },
  {
    id: 'feed_news',
    name: 'News & World',
    description: 'Global journalism, regional updates, longform analysis, and geopolitics.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 5,
    accentHex: '#F43F5E',
  },
  {
    id: 'feed_science',
    name: 'Science & Space',
    description: 'Astronomy, physics, biology, history, and peer-reviewed research.',
    isCollapsed: true,
    syncedWithReddit: true,
    multipath: '/user/demo/m/science',
    sortOrder: 6,
    accentHex: '#06B6D4',
  },
  {
    id: 'feed_design',
    name: 'Design & Gear',
    description: 'UI/UX design, mechanical keyboards, EDC, photography, and industrial design.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 7,
    accentHex: '#EAB308',
  },
  {
    id: 'feed_cooking',
    name: 'Cooking & Coffee',
    description: 'Recipes, espresso dialing, sourdough baking, fermentation, and cookware.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 8,
    accentHex: '#FB923C',
  },
  {
    id: 'feed_fitness',
    name: 'Fitness & Health',
    description: 'Running, strength training, nutrition science, cycling, and mobility.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 9,
    accentHex: '#34D399',
  },
  {
    id: 'feed_media',
    name: 'Film, Books & Music',
    description: 'Cinema criticism, sci-fi books, vinyl collecting, and music discovery.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 10,
    accentHex: '#C084FC',
  },
  {
    id: 'feed_hobbies',
    name: 'DIY & Hobbies',
    description: 'Woodworking, 3D printing, gardening, electronics, and restoration.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 11,
    accentHex: '#FBBF24',
  },
  {
    id: 'feed_travel',
    name: 'Travel & Outdoors',
    description: 'Solo travel, hiking, camping gear, rail trips, and national parks.',
    isCollapsed: true,
    syncedWithReddit: false,
    sortOrder: 12,
    accentHex: '#2DD4BF',
  },
];

interface SeedBucket {
  feedId: string | null;
  targetCount: number;
  coreNames: string[];
  prefixes: string[];
  roots: string[];
  suffixes: string[];
  descTemplate: (name: string) => string;
}

const SEED_BUCKETS: SeedBucket[] = [
  {
    // Intentionally over 100 so user sees Reddit's 100-sub multireddit cap warning + Auto-Split immediately
    feedId: 'feed_tech',
    targetCount: 138,
    coreNames: [
      'programming', 'webdev', 'reactjs', 'typescript', 'rust', 'golang', 'python',
      'linux', 'selfhosted', 'homelab', 'sysadmin', 'devops', 'kubernetes', 'docker',
      'neovim', 'vim', 'git', 'javascript', 'nextjs', 'node', 'PostgreSQL', 'sqlite',
      'cybersecurity', 'netsec', 'hardware', 'buildapc', 'sffpc', 'commandline', 'unixporn',
      'opensource', 'foss', 'privacy', 'networking', 'homeassistant', 'esp32', 'raspberry_pi',
      'arduino', 'embedded', 'compsci', 'algorithms', 'backend', 'frontend', 'css',
      'softwareengineering', 'experienceddevs', 'cscareerquestions', 'aws', 'cloud',
      'terraform', 'zig', 'cpp', 'csharp', 'swift', 'androiddev', 'iosprogramming',
    ],
    prefixes: ['learn', 'ask', 'pro', 'daily', 'mini', 'open', 'core', 'dev', 'cloud', 'edge'],
    roots: ['linux', 'rust', 'python', 'docker', 'server', 'shell', 'script', 'code', 'api', 'db', 'mesh', 'ops', 'kernel', 'cache', 'dns', 'git', 'node', 'react', 'vue', 'svelte'],
    suffixes: ['', 'dev', 'tips', 'hq', 'help', 'lab', 'notes', 'craft', 'tools', 'stack'],
    descTemplate: (n) => `Discussions, guides, and tooling releases for ${n} practitioners and builders.`,
  },
  {
    // Intentionally over 100 as well
    feedId: 'feed_gaming',
    targetCount: 124,
    coreNames: [
      'pcgaming', 'gaming', 'indiegaming', 'patientgamers', 'gamedeals', 'steamdeck',
      'emulation', 'retrogaming', 'roguelikes', 'metroidvania', 'strategy', '4Xgaming',
      'rpg_gamers', 'jrpg', 'crpg', 'eldenring', 'baldur3', 'hollowknight', 'factorio',
      'satisfactory', 'rimworld', 'civilization', 'eu4', 'stellaris', 'dota2', 'cs2',
      'valorant', 'apexlegends', 'helldivers', 'speedrun', 'gamedev', 'godot', 'unity3d',
      'unrealengine', 'consoles', 'nintendoswitch', 'playstation', 'xbox', 'fightinggames',
      'simracing', 'flightsim', 'vr', 'oculus', 'boardgames', 'soloboardgaming',
    ],
    prefixes: ['true', 'cozy', 'retro', 'indie', 'pro', 'classic', 'daily', 'hardcore', 'mod'],
    roots: ['quest', 'pixel', 'arcade', 'guild', 'craft', 'raid', 'boss', 'deck', 'speed', 'strat', 'sim', 'mech', 'souls', 'dungeon', 'tactics', 'loot', 'arena', 'rpg'],
    suffixes: ['', 'gaming', 'club', 'mods', 'builds', 'meta', 'lore', 'vault', 'zone'],
    descTemplate: (n) => `Community reviews, patches, builds, and clips focused on ${n}.`,
  },
  {
    feedId: 'feed_ai',
    targetCount: 84,
    coreNames: [
      'MachineLearning', 'LocalLLaMA', 'artificial', 'datascience', 'dataisbeautiful',
      'visualization', 'analytics', 'deeplearning', 'computervision', 'robotics', 'singularity',
      'statistics', 'math', 'pytorch', 'tensorflow', 'huggingface', 'stablediffusion',
      'comfyui', 'aiagents', 'promptengineering', 'nlp', 'quantumcomputing', 'bioinformatics',
    ],
    prefixes: ['applied', 'open', 'deep', 'local', 'neural', 'data', 'ml', 'ai', 'auto'],
    roots: ['vision', 'tensor', 'graph', 'model', 'agent', 'eval', 'synth', 'vector', 'prompt', 'metric', 'signal', 'bayes', 'bot', 'llm'],
    suffixes: ['', 'research', 'ops', 'lab', 'hub', 'notes', 'papers', 'craft'],
    descTemplate: (n) => `Paper breakdowns, benchmarks, and practical workflows for ${n}.`,
  },
  {
    feedId: 'feed_finance',
    targetCount: 72,
    coreNames: [
      'personalfinance', 'bogleheads', 'financialindependence', 'investing', 'stocks',
      'economics', 'tax', 'accounting', 'realestate', 'frugality', 'buyitforlife', 'povertyfinance',
      'fatfire', 'leanfire', 'valueinvesting', 'options', 'dividends', 'creditcards', 'budget',
    ],
    prefixes: ['smart', 'frugal', 'global', 'index', 'daily', 'macro', 'calm', 'wise'],
    roots: ['wealth', 'saving', 'market', 'ledger', 'equity', 'bond', 'yield', 'tax', 'budget', 'capital', 'asset', 'fund', 'econ'],
    suffixes: ['', 'talk', 'plan', 'tips', 'watch', '101', 'flow'],
    descTemplate: (n) => `Long-term planning, budgeting breakdowns, and economic analysis around ${n}.`,
  },
  {
    feedId: 'feed_news',
    targetCount: 68,
    coreNames: [
      'worldnews', 'news', 'neutralnews', 'geopolitics', 'crediblereading', 'longform',
      'economicsnews', 'europe', 'asia', 'upliftingnews', 'energy', 'urbanplanning', 'transit',
      'climate', 'environment', 'policy', 'technologynews', 'businessnews',
    ],
    prefixes: ['world', 'global', 'local', 'daily', 'brief', 'civic', 'metro'],
    roots: ['digest', 'wire', 'press', 'report', 'policy', 'transit', 'civic', 'region', 'urban', 'climate', 'trade', 'grid'],
    suffixes: ['', 'news', 'watch', 'brief', 'desk', 'today', 'pulse'],
    descTemplate: (n) => `Curated headlines, primary reporting, and discussion on ${n}.`,
  },
  {
    feedId: 'feed_science',
    targetCount: 76,
    coreNames: [
      'science', 'space', 'astronomy', 'astrophysics', 'physics', 'chemistry', 'biology',
      'askscience', 'askhistorians', 'history', 'archaeology', 'geology', 'paleontology',
      'neuroscience', 'psychology', 'medicine', 'everythingscience', 'nature', 'ecology',
      'engineering', 'materialscience', 'optics', 'acoustics', 'spaceflight',
    ],
    prefixes: ['ask', 'deep', 'bio', 'astro', 'geo', 'micro', 'macro', 'open'],
    roots: ['orbit', 'atom', 'cell', 'fossil', 'earth', 'flora', 'fauna', 'wave', 'chrono', 'lab', 'field', 'nova', 'flora'],
    suffixes: ['', 'facts', 'news', 'study', 'club', 'vault', 'log'],
    descTemplate: (n) => `Evidence-based threads, discoveries, and academic Q&A covering ${n}.`,
  },
  {
    feedId: 'feed_design',
    targetCount: 82,
    coreNames: [
      'design', 'UI_Design', 'UXDesign', 'web_design', 'typography', 'graphic_design',
      'industrialdesign', 'architecture', 'battlestations', 'mechanicalkeyboards', 'desksetup',
      'edc', 'watches', 'headphones', 'audiophile', 'fountainpens', 'photography', 'analog',
      'minimalism', 'malelivingspace', 'interiordesign', 'furniture', 'industrial',
    ],
    prefixes: ['minimal', 'custom', 'clean', 'modern', 'vintage', 'studio', 'mono', 'fine'],
    roots: ['type', 'grid', 'desk', 'keycap', 'lens', 'frame', 'watch', 'audio', 'synth', 'pack', 'craft', 'form', 'chair'],
    suffixes: ['', 'gear', 'porn', 'club', 'lab', 'showcase', 'critique'],
    descTemplate: (n) => `Visual inspiration, gear teardowns, and craft feedback for ${n}.`,
  },
  {
    feedId: 'feed_cooking',
    targetCount: 68,
    coreNames: [
      'cooking', 'AskCulinary', 'breadit', 'sourdough', 'espresso', 'coffee', 'pourover',
      'fermentation', 'ramen', 'pizza', 'castiron', 'carbonsteel', 'chefknives', 'seriouseats',
      'mealprepsunday', 'baking', 'smoking', 'bbq', 'vegetarian', 'tea', 'cocktails',
    ],
    prefixes: ['home', 'craft', 'slow', 'artisan', 'weekday', 'budget', 'classic'],
    roots: ['broth', 'crust', 'roast', 'spice', 'knife', 'pan', 'ferment', 'pasta', 'noodle', 'grill', 'oven', 'brew', 'bake'],
    suffixes: ['', 'club', 'recipes', 'tips', 'lab', 'notes', 'crew'],
    descTemplate: (n) => `Techniques, ingredient experiments, and kitchen setups for ${n}.`,
  },
  {
    feedId: 'feed_fitness',
    targetCount: 62,
    coreNames: [
      'fitness', 'running', 'bodyweightfitness', 'weightroom', 'powerlifting', 'cycling',
      'bicycling', 'swimming', 'climbing', 'bouldering', 'flexibility', 'nutrition',
      'advancedrunning', 'trailrunning', 'sleep', 'ergonomics', 'posture', 'rowing',
    ],
    prefixes: ['daily', 'lean', 'trail', 'iron', 'enduro', 'calm', 'peak'],
    roots: ['lift', 'stride', 'mile', 'climb', 'cycle', 'core', 'pace', 'rep', 'track', 'stretch', 'swim', 'run'],
    suffixes: ['', 'club', 'form', 'log', 'training', 'science', 'prep'],
    descTemplate: (n) => `Training plans, form checks, and recovery discussions for ${n}.`,
  },
  {
    feedId: 'feed_media',
    targetCount: 80,
    coreNames: [
      'movies', 'TrueFilm', 'television', 'books', 'suggestmeabook', 'printSF', 'fantasy',
      'music', 'vinyl', 'listentothis', 'indieheads', 'hiphopheads', 'jazz', 'classicalmusic',
      'ambientmusic', 'synthesizers', 'musicproduction', 'anime', 'manga', 'comics', 'podcasts',
    ],
    prefixes: ['true', 'indie', 'classic', 'deep', 'rare', 'obscure', 'late', 'alt'],
    roots: ['film', 'reel', 'track', 'vinyl', 'album', 'synth', 'novel', 'verse', 'zine', 'comic', 'cast', 'scene', 'stage'],
    suffixes: ['', 'club', 'heads', 'vault', 'picks', 'recs', 'talk'],
    descTemplate: (n) => `Recommendations, deep dives, and weekly listening/reading lists for ${n}.`,
  },
  {
    feedId: 'feed_hobbies',
    targetCount: 74,
    coreNames: [
      'woodworking', '3Dprinting', 'functionalprint', 'DIY', 'gardening', 'houseplants',
      'bonsai', 'electronics', 'soldering', 'metalworking', 'leathercraft', 'sewing',
      'origami', 'modelmakers', 'gunpla', 'miniatures', 'aquariums', 'restoration', 'tools',
    ],
    prefixes: ['hand', 'mini', 'home', 'tiny', 'maker', 'backyard', 'fine', 'urban'],
    roots: ['wood', 'print', 'bench', 'garden', 'plant', 'wire', 'weld', 'clay', 'loom', 'stitch', 'craft', 'build', 'tool'],
    suffixes: ['', 'shop', 'club', 'craft', 'build', 'builds', 'notes'],
    descTemplate: (n) => `Project logs, troubleshooting, and workshop tips for ${n}.`,
  },
  {
    feedId: 'feed_travel',
    targetCount: 56,
    coreNames: [
      'travel', 'solotravel', 'onebag', 'hiking', 'camping', 'ultralight', 'nationalpark',
      'backpacking', 'japan', 'japantravel', 'europetravel', 'trains', 'aviation',
      'maps', 'outdoors', 'bushcraft', 'vanlife', 'digitalnomad', 'roadtrip',
    ],
    prefixes: ['solo', 'slow', 'light', 'wild', 'rail', 'alpine', 'coast'],
    roots: ['trek', 'trail', 'camp', 'pack', 'path', 'pass', 'summit', 'atlas', 'nomad', 'route', 'fjord', 'peak'],
    suffixes: ['', 'guide', 'club', 'gear', 'log', 'trips', 'maps'],
    descTemplate: (n) => `Itineraries, gear lists, and route reports dedicated to ${n}.`,
  },
  {
    // Unsorted inbox so Auto-Sort Rules + AI Sorter have meaningful work immediately
    feedId: null,
    targetCount: 96,
    coreNames: [
      'coolguides', 'todayilearned', 'explainlikeimfive', 'lifeprotips', 'internetisbeautiful',
      'oddlysatisfying', 'interestingasfuck', 'mildlyinteresting', 'askreddit', 'casualconversation',
      'depthhub', 'bestof', 'futurology', 'documentaries', 'lectures', 'productivity',
      'obsidianmd', 'notion', 'pkm', 'languagelearning', 'chess', 'puzzles', 'rubiks',
      'vintageads', 'abandonedporn', 'earthporn', 'cityporn', 'skyporn', 'spaceporn',
      'pixelart', 'lowpoly', 'generative', 'creativecoding', 'blender', 'godotengine',
      'kerbalspaceprogram', 'factoriomods', 'homelabhardware', 'selfhostapps', 'espressobar',
      'artisanbread', 'streetphotography', 'mechanicalwatches', 'bogleheadtips', 'indexfunds',
    ],
    prefixes: ['ask', 'micro', 'retro', 'daily', 'hidden', 'niche', 'weird', 'quiet', 'curious', 'wild'],
    roots: ['notes', 'ideas', 'finds', 'archive', 'atlas', 'synth', 'craft', 'trail', 'lens', 'desk', 'cook', 'code', 'game', 'fin', 'read'],
    suffixes: ['hub', 'club', 'list', 'corner', 'vault', 'feed', 'space', ''],
    descTemplate: (n) => `Mixed community feed item awaiting categorization — ${n} discussions and links.`,
  },
];

export const INITIAL_RULES: SortRule[] = [
  {
    id: 'rule_ai',
    name: 'AI & LLM Communities',
    enabled: true,
    matchField: 'any',
    keywords: ['llm', 'machine', 'neural', 'tensor', 'agent', 'prompt', 'vision', 'diffusion', 'data', 'bayes'],
    nsfwFilter: 'any',
    onlyUnsorted: true,
    targetFeedId: 'feed_ai',
  },
  {
    id: 'rule_dev',
    name: 'Programming & Self-Hosted',
    enabled: true,
    matchField: 'any',
    keywords: ['code', 'coding', 'selfhost', 'homelab', 'docker', 'linux', 'python', 'rust', 'dev', 'godot', 'blender'],
    nsfwFilter: 'any',
    onlyUnsorted: true,
    targetFeedId: 'feed_tech',
  },
  {
    id: 'rule_coffee_food',
    name: 'Coffee, Bread & Cooking',
    enabled: true,
    matchField: 'any',
    keywords: ['espresso', 'coffee', 'bread', 'cook', 'recipe', 'ramen', 'pizza', 'bake', 'kitchen'],
    nsfwFilter: 'any',
    onlyUnsorted: true,
    targetFeedId: 'feed_cooking',
  },
  {
    id: 'rule_design_photo',
    name: 'Photo, Watches & Design',
    enabled: true,
    matchField: 'any',
    keywords: ['photo', 'lens', 'watch', 'desk', 'keycap', 'pixel', 'generative', 'lowpoly', 'design'],
    nsfwFilter: 'any',
    onlyUnsorted: true,
    targetFeedId: 'feed_design',
  },
  {
    id: 'rule_finance',
    name: 'Investing & Index Funds',
    enabled: true,
    matchField: 'any',
    keywords: ['bogle', 'index', 'fund', 'finance', 'invest', 'tax', 'budget', 'frugal', 'market'],
    nsfwFilter: 'any',
    onlyUnsorted: true,
    targetFeedId: 'feed_finance',
  },
  {
    id: 'rule_travel',
    name: 'Travel, Rail & Outdoors',
    enabled: true,
    matchField: 'any',
    keywords: ['travel', 'trail', 'hike', 'camp', 'atlas', 'map', 'rail', 'nomad', 'earth'],
    nsfwFilter: 'any',
    onlyUnsorted: true,
    targetFeedId: 'feed_travel',
  },
];

export function generateDemoWorkspace(): WorkspaceState {
  const rand = mulberry32(20261231);
  const used = new Set<string>();
  const subreddits: Subreddit[] = [];
  const now = Date.now();

  for (const bucket of SEED_BUCKETS) {
    const names: string[] = [];

    for (const core of bucket.coreNames) {
      if (names.length >= bucket.targetCount) break;
      const lower = core.toLowerCase();
      if (!used.has(lower)) {
        used.add(lower);
        names.push(core);
      }
    }

    let attempts = 0;
    while (names.length < bucket.targetCount && attempts < 2000) {
      attempts++;
      const p = bucket.prefixes[Math.floor(rand() * bucket.prefixes.length)];
      const r = bucket.roots[Math.floor(rand() * bucket.roots.length)];
      const s = bucket.suffixes[Math.floor(rand() * bucket.suffixes.length)];
      const candidate = `${p}${r}${s}`.replace(/[^A-Za-z0-9_]/g, '').slice(0, 24);
      const lower = candidate.toLowerCase();
      if (candidate.length >= 4 && !used.has(lower)) {
        used.add(lower);
        names.push(candidate);
      }
    }

    names.forEach((name, idx) => {
      const isCore = idx < 18 && bucket.feedId !== null;
      const roll = rand();
      const restricted = !isCore && roll > 0.968;
      let daysSinceLastPost: number;

      if (restricted) {
        daysSinceLastPost = 220 + Math.floor(rand() * 480);
      } else if (isCore) {
        daysSinceLastPost = Math.floor(rand() * 3);
      } else if (roll < 0.56) {
        daysSinceLastPost = Math.floor(rand() * 12);
      } else if (roll < 0.78) {
        daysSinceLastPost = 15 + Math.floor(rand() * 72);
      } else if (roll < 0.9) {
        daysSinceLastPost = 95 + Math.floor(rand() * 130);
      } else {
        daysSinceLastPost = 240 + Math.floor(rand() * 460);
      }

      const subscribers = isCore
        ? Math.floor(180_000 + Math.pow(rand(), 1.4) * 9_500_000)
        : Math.floor(600 + Math.pow(rand(), 2.1) * 420_000);

      const postsPerDay = restricted
        ? 0
        : daysSinceLastPost <= 2
          ? Number((8 + rand() * 180).toFixed(1))
          : daysSinceLastPost <= 14
            ? Number((1 + rand() * 22).toFixed(1))
            : daysSinceLastPost <= 89
              ? Number((0.05 + rand() * 0.8).toFixed(2))
              : Number((rand() * 0.03).toFixed(2));

      const activeUsers = restricted
        ? 0
        : Math.max(
            0,
            Math.round(subscribers * (daysSinceLastPost <= 14 ? 0.0018 + rand() * 0.008 : 0.0001 + rand() * 0.0005)),
          );

      const status = deriveStatusFromActivity(daysSinceLastPost, restricted);
      const engagementScore = computeEngagementScore({
        subscribers,
        activeUsers,
        postsPerDay,
        daysSinceLastPost,
        restricted,
      });

      const nsfw = rand() > 0.965;
      const whitelisted = isCore && rand() > 0.85;
      const queuedForUnsub =
        !whitelisted && (restricted || (daysSinceLastPost > 300 && rand() > 0.6));

      subreddits.push({
        name,
        title: name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '),
        description: bucket.descTemplate(name),
        subscribers,
        activeUsers,
        postsPerDay,
        lastPostAt: new Date(now - daysSinceLastPost * 86_400_000).toISOString(),
        daysSinceLastPost,
        engagementScore,
        nsfw,
        status,
        feedId: bucket.feedId,
        source: 'demo',
        whitelisted,
        queuedForUnsub,
        pinned: isCore && idx < 2,
      });
    });
  }

  return {
    subreddits,
    feeds: INITIAL_FEEDS,
    rules: INITIAL_RULES,
    logs: [
      {
        id: 'log_init',
        timestamp: new Date().toISOString(),
        label: 'Loaded 1,080 demo subreddits across 12 custom feeds + Unsorted inbox',
        affectedCount: subreddits.length,
        type: 'import',
      },
    ],
    lastUpdated: new Date().toISOString(),
    dataSourceLabel: 'Demo Workspace (1,080 subs)',
  };
}
