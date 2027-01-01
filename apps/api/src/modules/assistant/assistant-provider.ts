import {
  buildRoutingInstructions,
  CITATION_TAB_INSTRUCTIONS,
  CLAIM_VERIFIER_INSTRUCTIONS,
  FIRST_QUESTION,
  GENERAL_CHAT_INSTRUCTIONS,
  NOTE_CLASSIFIER_INSTRUCTIONS,
  PDF_SYNTHESIS_INSTRUCTIONS,
  QUERY_REWRITE_INSTRUCTIONS,
  SYNTHESIS_INSTRUCTIONS,
} from './assistant-prompts.js';
import { discoveryInstructions, planSchema } from './discovery-schema.js';
import {
  evidenceNeeds,
  parseInvestigation,
  parseNeeds,
  type SourceMode,
  type EvidenceNeed,
} from './assistant-requirements.js';
import {
  listSchema,
  listStatuses,
  moreSchema,
  opportunityListStatuses,
  parseListAlternatives,
  parseListCall,
  parseMore,
  type ListRequest,
} from './list-plan.js';
import {
  labTabs,
  limits,
  pdfAspects,
  type LabTab,
} from './assistant-limits.js';
import { setTimeout as pause } from 'node:timers/promises';
import { createOpenAI } from '@ai-sdk/openai';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  wrapLanguageModel,
  generateText,
  isStepCount,
  jsonSchema,
  type LanguageModel,
  streamText,
  tool,
} from 'ai';
import { parsePlan, scopes, type KeywordPlan } from './assistant-search.js';
import {
  analyticsSchema,
  currentYear,
  parseAnalyticsCall,
  type AnalyticsPlan,
  exactKeys,
} from './analytics-plan.js';

import {
  classify,
  GatewayCapacity,
  GatewayFailure,
} from './assistant-capacity.js';
export { classify, GatewayFailure };

function ceiling(value?: string) {
  const raw = value?.trim();
  if (!raw) return undefined;
  // An invalid configured ceiling must never silently remove the limit.
  return /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw))
    ? Number(raw)
    : 0;
}

export type Turn = { role: 'user' | 'assistant'; content: string };
export type ProviderEvent =
  | { type: 'delta'; text: string }
  | { type: 'reasoning'; text: string }
  | {
      type: 'finish';
      complete: boolean;
      inputTokens?: number;
      outputTokens?: number;
    };
export type ClaimToCheck = {
  text: string;
  // Set if the claim is a reply such as “Yes”, which asserts the question.
  question?: string;
  evidence: { work: number; title: string; page?: number; quote: string }[];
};
export type Verdict = 'supported' | 'contradicted' | 'insufficient';
// How notes present a sentence: something the user saw, or something else.
export const noteKinds = [
  'observed',
  'planned',
  'attributed',
  'withdrawn',
  'inconsistent',
  'unclear',
] as const;
export type NoteKind = (typeof noteKinds)[number];
export type AssistantModel = {
  language?: LanguageModel;
  name: string;
  verify?: (
    claims: ClaimToCheck[],
    signal: AbortSignal,
    question?: string,
  ) => Promise<{
    verdicts: Verdict[];
    // What is wrong with each claim, for the repair step only.
    problems?: string[];
    inputTokens?: number;
    outputTokens?: number;
  }>;
  classifyNotes?: (
    sentences: string[],
    notes: string,
    signal: AbortSignal,
  ) => Promise<{
    kinds: NoteKind[];
    inputTokens?: number;
    outputTokens?: number;
  }>;
  // The tab of a lab page for each mark {cite N} in an answer.
  locateCitations?: (
    answer: string,
    count: number,
    signal: AbortSignal,
  ) => Promise<{
    tabs: LabTab[];
    inputTokens?: number;
    outputTokens?: number;
  }>;
  rewrite?: (
    question: string,
    signal: AbortSignal,
  ) => Promise<{ query?: string; inputTokens?: number; outputTokens?: number }>;
  route?: (
    history: Turn[],
    signal: AbortSignal,
    force: boolean,
  ) => Promise<{
    plan?: KeywordPlan;
    sourceMode?: SourceMode;
    discovery?: unknown;
    investigate?: string;
    needs?: EvidenceNeed[];
    paperTitles?: readonly string[];
    list?: ListRequest;
    alternatives?: ListRequest[];
    more?: number;
    analytics?: AnalyticsPlan;
    unsupported?: boolean;
    // The question is about a specific item, so it cannot be answered as chat.
    lookUp?: boolean;
    // It asks which of all items meet the condition of the previous question.
    everyItem?: boolean;
    // A valid count that answers only a part. The agent starts from it.
    count?: object;
    // The filters of a list that answers only a part.
    proposed?: object;
    reuse?: boolean;
    inputTokens?: number;
    outputTokens?: number;
  }>;
  stream: (
    history: Turn[],
    signal: AbortSignal,
    synthesizing?: boolean | 'pdf',
  ) => AsyncIterable<ProviderEvent>;
};

// Schema-only tools. Neither output can execute a command or retrieve documents.
const submitEvidence = tool({
  description: 'Return the grounded answer for local verification.',
  strict: true,
  inputSchema: jsonSchema<{ claims: unknown[] }>({
    type: 'object',
    additionalProperties: false,
    required: ['requested', 'claims'],
    properties: {
      requested: {
        type: 'array',
        items: { type: 'string', enum: [...pdfAspects] },
      },
      claims: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['work', 'aspect', 'text', 'evidence'],
          properties: {
            work: { type: 'integer' },
            aspect: { type: 'string', enum: [...pdfAspects] },
            text: { type: 'string' },
            evidence: {
              type: 'array',
              items: {
                type: 'object',
                additionalProperties: false,
                required: ['ref', 'quote'],
                properties: {
                  ref: { type: 'integer' },
                  quote: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  }),
});
const decisionTool = (
  description: string,
  field: string,
  values: readonly string[],
  problem?: string,
) =>
  tool({
    description,
    strict: true,
    inputSchema: jsonSchema<{ decisions: Record<string, unknown>[] }>({
      type: 'object',
      additionalProperties: false,
      required: ['decisions'],
      properties: {
        decisions: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['id', field, ...(problem ? ['problem'] : [])],
            properties: {
              id: { type: 'integer' },
              [field]: { type: 'string', enum: [...values] },
              ...(problem && {
                problem: { type: 'string', description: problem },
              }),
            },
          },
        },
      },
    }),
  });

const verdicts = ['supported', 'contradicted', 'insufficient'] as const;
const checks = {
  checkClaims: decisionTool(
    'Judge each numbered claim only against its own quoted evidence.',
    'verdict',
    verdicts,
    'If not supported: which words of the claim the quotes do not support, or what they say instead, in at most 25 words. Otherwise an empty string.',
  ),
  classifyNotes: decisionTool(
    'Say how the notes present each numbered sentence.',
    'kind',
    noteKinds,
  ),
  locateCitations: decisionTool(
    'Choose the tab of the lab page for each numbered citation.',
    'tab',
    labTabs,
  ),
};

// One decision per numbered item. Anything else is an invalid reply.
async function decide<T extends string>(
  model: LanguageModel,
  toolName: keyof typeof checks,
  field: string,
  values: readonly T[],
  count: number,
  system: string,
  prompt: object,
  signal: AbortSignal,
) {
  try {
    const result = await generateText({
      model,
      system,
      prompt: JSON.stringify(prompt),
      tools: { [toolName]: checks[toolName] },
      toolChoice: 'required',
      abortSignal: signal,
      maxRetries: 0,
      maxOutputTokens: limits.synthesisTokens,
      providerOptions: { openai: { store: false, parallelToolCalls: false } },
    });
    const [call] = result.toolCalls;
    if (
      result.toolCalls.length !== 1 ||
      !call ||
      call.invalid ||
      call.toolName !== toolName ||
      result.finishReason === 'length'
    )
      throw new GatewayFailure('invalid');
    const input: unknown = call.input;
    const found =
      input && typeof input === 'object' && 'decisions' in input
        ? input.decisions
        : undefined;
    if (!Array.isArray(found) || found.length !== count)
      throw new GatewayFailure('invalid');
    const problems: string[] = [];
    const decisions = Array.from({ length: count }, (_, i) => {
      const decision: unknown = found.find(
        (d: unknown) =>
          d && typeof d === 'object' && 'id' in d && d.id === i + 1,
      );
      const chosen =
        decision && typeof decision === 'object'
          ? (decision as Record<string, unknown>)[field]
          : undefined;
      const value = values.find((v) => v === chosen);
      if (!value) throw new GatewayFailure('invalid');
      const problem =
        decision && typeof decision === 'object' && 'problem' in decision
          ? decision.problem
          : '';
      problems.push(typeof problem === 'string' ? problem.slice(0, 300) : '');
      return value;
    });
    return {
      decisions,
      problems,
      inputTokens: result.totalUsage.inputTokens,
      outputTokens: result.totalUsage.outputTokens,
    };
  } catch (error) {
    signal.throwIfAborted();
    throw classify(error);
  }
}

function verifier(model: LanguageModel): NonNullable<AssistantModel['verify']> {
  return async (claims, signal, question) => {
    const { decisions, ...rest } = await decide(
      model,
      'checkClaims',
      'verdict',
      verdicts,
      claims.length,
      CLAIM_VERIFIER_INSTRUCTIONS,
      {
        question,
        claims: claims.map(({ text, evidence, question: asked }, i) => ({
          ...(asked && { question: asked }),
          id: i + 1,
          text,
          evidence,
        })),
      },
      signal,
    );
    return { verdicts: decisions, ...rest };
  };
}

function citationLocator(
  model: LanguageModel,
): NonNullable<AssistantModel['locateCitations']> {
  return async (answer, count, signal) => {
    const {
      decisions,
      problems: _,
      ...usage
    } = await decide(
      model,
      'locateCitations',
      'tab',
      labTabs,
      count,
      CITATION_TAB_INSTRUCTIONS,
      { answer },
      signal,
    );
    return { tabs: decisions, ...usage };
  };
}

function noteClassifier(
  model: LanguageModel,
): NonNullable<AssistantModel['classifyNotes']> {
  return async (sentences, notes, signal) => {
    const {
      decisions,
      problems: _,
      ...usage
    } = await decide(
      model,
      'classifyNotes',
      'kind',
      noteKinds,
      sentences.length,
      NOTE_CLASSIFIER_INSTRUCTIONS,
      {
        notes,
        sentences: sentences.map((text, i) => ({ id: i + 1, text })),
      },
      signal,
    );
    return { kinds: decisions, ...usage };
  };
}
const rewriteQuery = tool({
  description: 'Return search terms for passage retrieval.',
  strict: true,
  inputSchema: jsonSchema<{ query: string }>({
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: { query: { type: 'string' } },
  }),
});

const emptyInput = jsonSchema<Record<string, never>>({
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
});

// These fields describe intent only. Strip them before validating the
// executable plan. A model can narrow source access but cannot grant it.
const sourceModeSchema = {
  type: 'string' as const,
  enum: ['standard', 'metadataOnly'],
  description:
    'metadataOnly if the user limits sources to catalogue data, excludes files or disallows full text. standard otherwise. Availability filters alone are not access instructions.',
};
const lookupEvidence = {
  needs: {
    type: 'array' as const,
    items: {
      type: 'string' as const,
      enum: evidenceNeeds.filter((n) => n !== 'draft'),
    },
    description:
      'After lookup: [] just to locate it, itemContent for facts inside a named item of unknown type, paperContent for a study, recordDetails only for an explicit Research Record.',
  },
  sourceMode: sourceModeSchema,
};
const routedListSchema = {
  ...listSchema,
  required: [...listSchema.required, 'asksMore'],
  properties: {
    ...listSchema.properties,
    entity: {
      ...listSchema.properties.entity,
      enum: listSchema.properties.entity.enum.filter((e) => e !== 'records'),
    },
    asksMore: {
      type: 'boolean' as const,
      description:
        'false if showing the matching items is the whole answer. true if the user asks for a stated answer about them, such as which one is oldest, who wrote it, where it was published, its status or lab, a comparison or a calculation.',
    },
  },
};
const routedAnalyticsSchema = {
  ...analyticsSchema,
  required: [...analyticsSchema.required, 'asksMore'],
  properties: {
    ...analyticsSchema.properties,
    asksMore: {
      type: 'boolean' as const,
      description:
        'false if this one count or ranking is the whole answer. true if the answer needs a second count or a further step, such as comparing two journals, authors or labs, a difference, a percentage or naming the items, or if it is the number of distinct authors, labs, years or types, because the report highlights the number of works.',
    },
  },
};
const discoverySchema = {
  ...planSchema,
  required: [...planSchema.required, 'needs', 'sourceMode'],
  properties: {
    ...planSchema.properties,
    sourceMode: sourceModeSchema,
    needs: {
      type: 'array' as const,
      items: {
        type: 'string' as const,
        enum: ['paperDetails', 'paperContent'],
      },
      description:
        'Facts to report about the papers once found: paperDetails for DOI, publisher, journal, authors, year, topics or lab, paperContent for what a study used or found. [] when the user only wants the papers.',
    },
  },
};

const everyItem = {
  type: 'boolean' as const,
  description:
    'true if a short follow-up asks which items of a kind meet the condition that the question right before it asked about an earlier item. For example “which papers are, then?” after “is that paper open access?”, or “vậy ai có?” after “người đó có hồ sơ không?”. It then covers every such item, not the earlier item or its topic. false if the question points to an earlier item or to something that belongs to it, with words such as “it”, “that paper”, “their lab” or “của họ”, as in “which journal is it in?” or “is their lab open to visitors?”, and false for a complete question.',
};

function routeFields(input: unknown, lookup: boolean) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw new GatewayFailure('invalid');
  const { sourceMode, ...args } = input as Record<string, unknown>;
  const intent: { sourceMode?: SourceMode; needs?: EvidenceNeed[] } = {};
  if (sourceMode !== undefined) {
    if (sourceMode !== 'metadataOnly' && sourceMode !== 'standard')
      throw new GatewayFailure('invalid');
    intent.sourceMode = sourceMode;
  }
  if (lookup && 'needs' in args) {
    const needs = parseNeeds(args.needs);
    if (!needs || needs.includes('draft')) throw new GatewayFailure('invalid');
    intent.needs = needs;
    delete args.needs;
  }
  return { args, intent };
}

// No execute callbacks: the server validates a single selection before running a permission-aware query.
const tools = {
  investigateResearchOS: tool({
    description:
      'Inspect details of even one catalogue item, answer questions inside papers or records, propose a Research Record, or combine lookups, comparisons and analytics.',
    strict: true,
    inputSchema: jsonSchema<{
      goal: string;
      needs: EvidenceNeed[];
      paperTitles: string[];
      sourceMode: SourceMode;
      everyItem: boolean;
    }>({
      type: 'object',
      additionalProperties: false,
      required: ['goal', 'needs', 'paperTitles', 'sourceMode', 'everyItem'],
      properties: {
        everyItem,
        sourceMode: sourceModeSchema,
        goal: {
          type: 'string',
          description: 'Concise investigation goal (2–300 characters).',
        },
        needs: {
          type: 'array',
          description:
            'List each required kind of evidence once. Use [] for ordinary multi-part retrieval. Include draft only for an explicit Research Record proposal.',
          items: { type: 'string', enum: [...evidenceNeeds] },
        },
        paperTitles: {
          type: 'array',
          description:
            'For paperContent or paperDetails only, copy up to three unique paper titles or distinctive title fragments verbatim from the latest user question. Use [] for topics, other entities, unknown titles or follow-ups referring to previous results.',
          maxItems: limits.pdfWorks,
          items: { type: 'string', minLength: 3, maxLength: 100 },
        },
      },
    }),
  }),
  discoverPapers: tool({
    description: discoveryInstructions(),
    strict: true,
    inputSchema: jsonSchema(discoverySchema),
  }),
  searchResearchOS: tool({
    description:
      'Find one named item and optionally inspect it. Use scope all for an untyped name. research=papers/outputs, people=profiles, group=labs, project=explicit workspaces, opportunity=calls, record=explicit Research Records.',
    strict: true,
    inputSchema: jsonSchema<
      Pick<KeywordPlan, 'scope' | 'q'> & {
        needs: EvidenceNeed[];
        sourceMode: SourceMode;
      }
    >({
      type: 'object',
      additionalProperties: false,
      properties: {
        ...lookupEvidence,
        scope: { type: 'string', enum: [...scopes] },
        q: {
          type: 'string',
          description:
            'Copy only the requested topic or name verbatim, 2–200 characters. Never append translations, synonyms, entity categories or follow-up instructions.',
        },
      },
      required: ['scope', 'q', 'needs', 'sourceMode'],
    }),
  }),
  listResearchOS: tool({
    description: [
      `Browse papers (published articles), projects (member workspaces), groups (active labs), or opportunities (open/closed calls for researchers and collaborators). Research Records (hồ sơ nghiên cứu) are not among these. For them use investigateResearchOS with recordDetails, also just to list them. Default newest. Omitted quantity MUST be 0. No filters = [].`,
      'For alternative values of status OR keyword, repeat that key once per value, keeping all shared filters. Use investigateResearchOS for combined dimensions, global limits or sampling over alternatives.',
      'Use a literal keyword for a named author, lab, journal or publisher, even with no other filters. For thematic relevance use discoverPapers. Document type, item category and publication state are already encoded by entity, never repeat them in filters. Years refer to publication, project creation, group creation, or opportunity publication. Copy strict boundaries with afterYear/beforeYear. For relative dates include period verbatim as well as years.',
      `Papers only: hasPdf=true/false for accessible indexed PDFs. Projects only: status=${listStatuses.join('|')}. Opportunities only: status=${opportunityListStatuses.join('|')}.`,
    ].join(' '),
    strict: true,
    inputSchema: jsonSchema({
      ...routedListSchema,
      required: [...routedListSchema.required, 'sourceMode'],
      properties: {
        ...routedListSchema.properties,
        sourceMode: sourceModeSchema,
      },
    }),
  }),
  moreResults: tool({
    description:
      'Next batch of a previous list with identical filters and ordering, including more random items. Set limit to 0 to keep the previous size. For changed filters or order use listResearchOS.',
    strict: true,
    inputSchema: jsonSchema(moreSchema),
  }),
  reuseSources: tool({
    description:
      'Recheck the last result set for a follow-up, including ordinal references. Include needs for any evidence beyond the cards. Use investigateResearchOS for combined tasks.',
    strict: true,
    inputSchema: jsonSchema({
      type: 'object',
      properties: {
        ...lookupEvidence,
        everyItem,
        otherItem: {
          type: 'boolean',
          description:
            'Decide by whose facts are asked for, not by the words that point there. false if they are facts of the items shown last. true if they belong to something else that must be looked up: another paper, project, record or opening, the other works of an author (“what else did they write”), a person, colleague or lab behind a paper (“what does its author work on”), “the other one”, an item from an earlier turn, or a subject that does not fit the items shown last.',
        },
      },
      required: ['needs', 'sourceMode', 'otherItem', 'everyItem'],
      additionalProperties: false,
    }),
  }),
  analyzeResearchOS: tool({
    description: [
      'Count distinct catalogue items. Use investigateResearchOS for lab member count or sample size in a study. Totals: groupBy none. Only requested filters as strings, otherwise []. Preserve literal keywords and names.',
      'papers=published articles, outputs=released works. Both allow year/type/group/author, authorName, groupName and inclusive publication years.',
      'Supported join: to find project participants meeting a publication threshold, count papers or outputs by author with minimum and activeProject=true. Combine with keyword for topic constraints.',
      'Projects allow group or researcher. To rank people by project count use projects by researcher. This counts participation directly. Never set activeProject outside author grouping.',
      `Other metrics totals only. minimum=group threshold. For top N set limit=N (max ${limits.analyticsRows}).`,
      'No time constraint means no dates. For strict before/after use beforeYear/afterYear with the original year unchanged. For relative dates also include period copied exactly from the user.',
    ].join(' '),
    strict: true,
    inputSchema: jsonSchema(routedAnalyticsSchema),
  }),
  unsupportedAnalytics: tool({
    description:
      'Analytics outside schema, including unsupported joins or hidden data. Never drop a filter, metric or relationship.',
    strict: true,
    inputSchema: emptyInput,
  }),
  chat: tool({
    description: 'Conversation or text transformation only. Never retrieval.',
    strict: true,
    inputSchema: jsonSchema<{ asksAboutItem: boolean; sourceMode: SourceMode }>(
      {
        type: 'object',
        additionalProperties: false,
        required: ['asksAboutItem', 'sourceMode'],
        properties: {
          asksAboutItem: {
            type: 'boolean',
            description:
              'true if the user wants to know something about a particular paper, dataset, model, person, lab, project or record that they name, describe or point to (“the paper on…”, “their benchmark”), or asks which paper, person or other item mentions, uses or reports something, or how many papers, authors or other items they can see here, even if it may not exist or general knowledge suggests an answer. false for general concepts, writing, translation or small talk.',
          },
          sourceMode: sourceModeSchema,
        },
      },
    ),
  }),
};

const demo = (locale: string): AssistantModel => ({
  name: 'local-demo',
  async *stream(_history, signal) {
    const chunks =
      locale === 'vi'
        ? [
            'Đây là phản hồi mô phỏng. ',
            'Hội thoại đã được lưu. ',
            'Chưa kết nối mô hình hoặc tra cứu dữ liệu.',
          ]
        : [
            'This is a simulated reply. ',
            'The conversation has been saved. ',
            'No model or search service was called.',
          ];
    for (const text of chunks) {
      await pause(350, undefined, { signal });
      yield { type: 'delta', text };
    }
    yield { type: 'finish', complete: true, inputTokens: 0, outputTokens: 0 };
  },
});

@Injectable()
export class AssistantProvider {
  private readonly capacity: GatewayCapacity;
  readonly maxInflight: number;

  constructor(private readonly config: ConfigService) {
    this.maxInflight =
      ceiling(config.get<string>('ASSISTANT_GATEWAY_MAX_INFLIGHT')) ?? 4;
    this.capacity = new GatewayCapacity(this.maxInflight);
  }

  get gatewayRetryAfterSeconds() {
    const settings = this.mode === 'gateway' && this.settings();
    return settings ? this.capacity.retryAfter(settings.model) : undefined;
  }

  policy(actor: string) {
    const users = this.config.get<string>('ASSISTANT_PILOT_USERS')?.trim();
    const allowed =
      !users ||
      users
        .split(',')
        .some((id) => id.trim().toLowerCase() === actor.toLowerCase());
    const monthlyLimit = ceiling(
      this.config.get<string>('ASSISTANT_MONTHLY_TURNS'),
    );
    const systemLimit = ceiling(
      this.config.get<string>('ASSISTANT_SYSTEM_MONTHLY_TURNS'),
    );
    const alert = this.config.get<string>('ASSISTANT_COST_ALERT_USD')?.trim();
    const costAlertUsd =
      alert &&
      /^\d+(?:\.\d+)?$/.test(alert) &&
      Number.isFinite(Number(alert)) &&
      Number(alert) > 0
        ? Number(alert)
        : undefined;
    return { allowed, monthlyLimit, systemLimit, costAlertUsd };
  }

  get mode(): 'disabled' | 'demo' | 'gateway' {
    const mode = this.config.get<string>('ASSISTANT_MODE');
    if (mode === 'demo') return 'demo';
    return mode === 'gateway' && this.settings() ? 'gateway' : 'disabled';
  }

  private settings() {
    const baseURL = this.config.get<string>('ASSISTANT_BASE_URL')?.trim();
    const apiKey = this.config.get<string>('ASSISTANT_API_KEY')?.trim();
    const model = this.config.get<string>('ASSISTANT_MODEL')?.trim();
    const protocol =
      this.config.get<string>('ASSISTANT_PROTOCOL') ?? 'responses';
    if (
      !baseURL ||
      !apiKey ||
      !model ||
      !URL.canParse(baseURL) ||
      !['chat', 'responses'].includes(protocol)
    )
      return;
    const url = new URL(baseURL);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:'))
    )
      return;
    return { baseURL, apiKey, model, protocol };
  }

  resolve(pdf = false, locale = 'en'): AssistantModel {
    if (this.mode === 'demo') return demo(locale);
    const settings = this.settings();
    if (this.mode !== 'gateway' || !settings)
      throw new ServiceUnavailableException();
    if (pdf)
      settings.model =
        this.config.get<string>('ASSISTANT_PDF_MODEL')?.trim() ||
        settings.model;
    return this.gateway(settings);
  }

  resolveFallback(): AssistantModel | undefined {
    const settings = this.settings();
    const model = this.config.get<string>('ASSISTANT_FALLBACK_MODEL')?.trim();
    if (
      this.mode !== 'gateway' ||
      !settings ||
      !model ||
      model === settings.model
    )
      return;
    // Bind opt-in to exact IDs. A changed primary must be approved again.
    const approved = this.config
      .get<string>('ASSISTANT_INTERNAL_MODELS')
      ?.split(',')
      .map((id) => id.trim());
    const provider = (id: string) => /^([\w.-]+)\/[\w.-]+$/.exec(id)?.[1];
    if (
      !approved?.includes(settings.model) ||
      !approved.includes(model) ||
      !provider(model) ||
      provider(model) !== provider(settings.model)
    )
      return;
    return this.gateway({ ...settings, model });
  }

  researchModel(pdf: boolean): { name: string; model: LanguageModel } {
    const settings = this.settings();
    if (this.mode !== 'gateway' || !settings)
      throw new ServiceUnavailableException();
    if (pdf)
      settings.model =
        this.config.get<string>('ASSISTANT_PDF_MODEL')?.trim() ||
        settings.model;
    return { name: settings.model, model: this.languageModel(settings) };
  }

  private languageModel(
    settings: NonNullable<ReturnType<AssistantProvider['settings']>>,
  ) {
    const provider = createOpenAI({
      baseURL: settings.baseURL,
      apiKey: settings.apiKey,
      fetch: (input, init) => fetch(input, { ...init, redirect: 'error' }),
    });
    const model =
      settings.protocol === 'chat'
        ? provider.chat(settings.model)
        : provider.responses(settings.model);
    return wrapLanguageModel({
      model,
      middleware: this.capacity.middleware(settings.model),
    });
  }
  private gateway(
    settings: NonNullable<ReturnType<AssistantProvider['settings']>>,
  ): AssistantModel {
    const model = this.languageModel(settings);
    return {
      name: settings.model,
      language: model,
      verify: verifier(model),
      classifyNotes: noteClassifier(model),
      locateCitations: citationLocator(model),
      async rewrite(question, signal) {
        try {
          const result = await generateText({
            model,
            system: QUERY_REWRITE_INSTRUCTIONS,
            prompt: question,
            tools: { rewriteQuery },
            toolChoice: 'required',
            abortSignal: signal,
            maxRetries: 0,
            maxOutputTokens: limits.routeTokens,
            providerOptions: {
              openai: { store: false, parallelToolCalls: false },
            },
          });
          const [call] = result.toolCalls;
          const query =
            call &&
            !call.invalid &&
            call.toolName === 'rewriteQuery' &&
            result.toolCalls.length === 1 &&
            call.input &&
            typeof call.input === 'object' &&
            'query' in call.input &&
            typeof call.input.query === 'string'
              ? call.input.query.trim()
              : undefined;
          return {
            query:
              query && query.length <= limits.pdfQueryChars ? query : undefined,
            inputTokens: result.totalUsage.inputTokens,
            outputTokens: result.totalUsage.outputTokens,
          };
        } catch (error) {
          signal.throwIfAborted();
          throw classify(error);
        }
      },
      async route(history, signal, force) {
        try {
          const result = await generateText({
            model,
            system:
              buildRoutingInstructions(currentYear()) +
              (history.length > 1 ? '' : ' ' + FIRST_QUESTION),
            messages: history,
            tools,
            activeTools: [
              'investigateResearchOS',
              'discoverPapers',
              'searchResearchOS',
              'listResearchOS',
              'analyzeResearchOS',
              'unsupportedAnalytics',
              ...(history.length > 1
                ? (['moreResults', 'reuseSources'] as const)
                : []),
              ...(force ? [] : (['chat'] as const)),
            ],
            toolChoice: 'required',
            stopWhen: isStepCount(1),
            abortSignal: signal,
            maxRetries: 0,
            maxOutputTokens: limits.routeTokens,
            providerOptions: {
              openai: { store: false, parallelToolCalls: false },
            },
          });
          const [call] = result.toolCalls;
          if (
            result.toolCalls.length !== 1 ||
            !call ||
            call.invalid ||
            result.finishReason === 'length'
          )
            throw new GatewayFailure('invalid');
          const usage = {
            inputTokens: result.totalUsage.inputTokens,
            outputTokens: result.totalUsage.outputTokens,
          };
          const lookup =
            call.toolName === 'searchResearchOS' ||
            call.toolName === 'reuseSources';
          if (
            lookup ||
            call.toolName === 'investigateResearchOS' ||
            call.toolName === 'discoverPapers' ||
            call.toolName === 'listResearchOS'
          ) {
            const { args, intent } = routeFields(
              call.input,
              lookup || call.toolName === 'discoverPapers',
            );
            const flag = (name: string) => {
              const value = args[name];
              delete args[name];
              if (value !== undefined && typeof value !== 'boolean')
                throw new GatewayFailure('invalid');
              return value === true;
            };
            // Cards alone cannot answer these. The agent looks further.
            if (call.toolName === 'listResearchOS' && flag('asksMore'))
              return { ...usage, ...intent, lookUp: true, proposed: args };
            if (
              (call.toolName === 'reuseSources' ||
                call.toolName === 'investigateResearchOS') &&
              flag('everyItem') &&
              // A first question has no earlier condition to take over.
              history.length > 1
            )
              return {
                ...usage,
                sourceMode: intent.sourceMode,
                lookUp: true,
                everyItem: true,
              };
            if (call.toolName === 'reuseSources' && flag('otherItem'))
              return {
                ...usage,
                sourceMode: intent.sourceMode,
                lookUp: true,
              };
            const route = { ...usage, ...intent };
            if (call.toolName === 'searchResearchOS') {
              const plan = parsePlan(JSON.stringify(args));
              if (plan) return { ...route, plan };
            } else if (call.toolName === 'reuseSources') {
              if (!Object.keys(args).length) return { ...route, reuse: true };
            } else if (call.toolName === 'discoverPapers')
              return { ...route, discovery: args };
            else if (call.toolName === 'listResearchOS') {
              const list = parseListCall(args, history);
              if (list) return { ...route, list };
              const alternatives = parseListAlternatives(args, history);
              return alternatives
                ? { ...route, alternatives }
                : { ...usage, unsupported: true };
            } else {
              const latest = history.at(-1);
              const investigation = parseInvestigation(
                args,
                latest?.role === 'user' ? latest.content : '',
              );
              if (investigation) return { ...route, ...investigation };
            }
          } else if (call.toolName === 'moreResults') {
            const more = parseMore(call.input);
            return more !== undefined
              ? { ...usage, more }
              : { ...usage, unsupported: true };
          } else if (call.toolName === 'analyzeResearchOS') {
            const { asksMore, ...count } = (call.input ?? {}) as Record<
              string,
              unknown
            >;
            if (asksMore !== undefined && typeof asksMore !== 'boolean')
              throw new GatewayFailure('invalid');
            const analytics = parseAnalyticsCall(count, history);
            if (analytics && !asksMore) return { ...usage, analytics };
            // A count that one query cannot express, such as papers by either
            // of two authors. The agent can combine several lookups.
            if (exactKeys(count, analyticsSchema.required))
              return {
                ...usage,
                sourceMode: 'metadataOnly',
                lookUp: true,
                ...(analytics && { count }),
              };
          } else if (call.toolName === 'chat' && !force) {
            const { args, intent } = routeFields(call.input, false);
            const { asksAboutItem, ...rest } = args;
            if (
              !Object.keys(rest).length &&
              (asksAboutItem === undefined ||
                typeof asksAboutItem === 'boolean')
            )
              return {
                ...usage,
                ...(asksAboutItem && { ...intent, lookUp: true }),
              };
          } else if (
            call.toolName === 'unsupportedAnalytics' &&
            call.input &&
            typeof call.input === 'object' &&
            !Array.isArray(call.input) &&
            !Object.keys(call.input).length
          )
            return { ...usage, unsupported: true };
          throw new GatewayFailure('invalid');
        } catch (error) {
          signal.throwIfAborted();
          throw classify(error);
        }
      },
      async *stream(history, signal, synthesizing) {
        try {
          if (synthesizing === 'pdf') {
            const result = await generateText({
              model,
              system: PDF_SYNTHESIS_INSTRUCTIONS,
              messages: history,
              tools: { submitEvidence },
              toolChoice: 'required',
              abortSignal: signal,
              maxRetries: 0,
              maxOutputTokens: limits.pdfSynthesisTokens,
              providerOptions: {
                openai: { store: false, parallelToolCalls: false },
              },
            });
            const [call] = result.toolCalls;
            const complete =
              !!call &&
              call.toolName === 'submitEvidence' &&
              !call.invalid &&
              result.toolCalls.length === 1 &&
              result.finishReason !== 'length';
            if (complete)
              yield { type: 'delta', text: JSON.stringify(call.input) };
            yield {
              type: 'finish',
              complete,
              inputTokens: result.totalUsage.inputTokens,
              outputTokens: result.totalUsage.outputTokens,
            };
            return;
          }
          const result = streamText({
            model,
            system: synthesizing
              ? SYNTHESIS_INSTRUCTIONS
              : GENERAL_CHAT_INSTRUCTIONS,
            messages: history,
            abortSignal: signal,
            maxRetries: 0,
            maxOutputTokens: synthesizing
              ? limits.synthesisTokens
              : limits.chatTokens,
            providerOptions: { openai: { store: false } },
            // Provider errors may include request bodies. Only send a generic failure.
            onError: () => {},
          });
          for await (const part of result.fullStream) {
            if (part.type === 'reasoning-delta' && part.text)
              yield { type: 'reasoning', text: part.text.slice(0, 2000) };
            if (part.type === 'text-delta')
              yield { type: 'delta', text: part.text };
            if (part.type === 'error') throw classify(part.error);
            if (part.type === 'abort') throw new GatewayFailure('unavailable');
            if (part.type === 'finish') {
              yield {
                type: 'finish',
                complete: part.finishReason === 'stop',
                inputTokens: part.totalUsage.inputTokens,
                outputTokens: part.totalUsage.outputTokens,
              };
              return;
            }
          }
          throw new GatewayFailure('unavailable');
        } catch (error) {
          signal.throwIfAborted();
          throw classify(error);
        }
      },
    };
  }
}
