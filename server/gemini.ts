import { GoogleGenAI } from '@google/genai';

export interface SubredditForAI {
  name: string;
  title: string;
  description: string;
  subscribers: number;
  nsfw: boolean;
}

export interface FeedForAI {
  id: string;
  name: string;
  description: string;
}

export interface AICategorizationResult {
  assignments: Array<{
    name: string;
    feedName: string;
    confidence: number;
    reason: string;
  }>;
  suggestedNewFeeds: Array<{
    name: string;
    description: string;
  }>;
}

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured. Add it in Settings > Secrets.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export async function categorizeSubredditsWithAI(params: {
  subreddits: SubredditForAI[];
  existingFeeds: FeedForAI[];
  allowNewFeeds: boolean;
}): Promise<AICategorizationResult> {
  const ai = getGeminiClient();

  const feedsListText = params.existingFeeds.length
    ? params.existingFeeds
        .map((f) => `- ${f.name}: ${f.description || 'General custom feed'}`)
        .join('\n')
    : '(None yet — propose crisp, intuitive category feed names.)';

  const subsText = params.subreddits
    .map((s) => {
      const desc = (s.description || '').replace(/\s+/g, ' ').slice(0, 140);
      return `r/${s.name} | title: ${s.title || s.name} | subs: ${s.subscribers} | nsfw: ${s.nsfw} | desc: ${desc}`;
    })
    .join('\n');

  const systemInstruction = [
    'You categorize Reddit subreddits into clean, practical custom feed groups.',
    params.allowNewFeeds
      ? 'Prefer existing feeds whenever they are a good fit. Only propose a new feed name if a subreddit clearly belongs to a distinct topic missing from existing feeds. Keep feed names concise (1–3 words, Title Case).'
      : 'Assign every subreddit strictly to one of the provided existing feed names (exact string match). If uncertain, pick the closest existing feed.',
    'Return a short 3–8 word reason for each assignment and a calibrated confidence between 0.35 and 0.99.',
    'Assign every subreddit provided in the input list exactly once using its exact name without the r/ prefix.',
  ].join(' ');

  const prompt = `Existing custom feeds:\n${feedsListText}\n\nSubreddits to categorize (${params.subreddits.length}):\n${subsText}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction: systemInstruction,
    generation_config: { thinking_level: 'low' },
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          assignments: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', description: 'Exact subreddit name without r/ prefix.' },
                feedName: { type: 'string', description: 'Target custom feed name.' },
                confidence: { type: 'number', description: 'Confidence from 0 to 1.' },
                reason: { type: 'string', description: 'Brief explanation for assignment.' },
              },
              required: ['name', 'feedName', 'confidence', 'reason'],
            },
          },
          suggestedNewFeeds: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                description: { type: 'string' },
              },
              required: ['name', 'description'],
            },
          },
        },
        required: ['assignments', 'suggestedNewFeeds'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini returned an empty response for categorization.');
  }

  const parsed = JSON.parse(rawText) as AICategorizationResult;
  return {
    assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
    suggestedNewFeeds: Array.isArray(parsed.suggestedNewFeeds) ? parsed.suggestedNewFeeds : [],
  };
}
