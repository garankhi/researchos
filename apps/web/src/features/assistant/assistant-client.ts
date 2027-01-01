import {
  assistantControllerCreate,
  assistantControllerList,
  assistantControllerMessages,
  assistantControllerRemove,
  assistantControllerUpdate,
  assistantControllerUsage,
} from '@/lib/api';
import type {
  AssistantConversationDto,
  AssistantMessageDto,
  AssistantStepDetailDto,
  AssistantStepDto,
  AssistantUsageDto,
} from '@/lib/api/models';
import { resolveApiUrl } from '@/lib/api-url';

export type Conversation = AssistantConversationDto;
export type Message = AssistantMessageDto;
export type Usage = AssistantUsageDto;

const messagesUrl = (id: string) =>
  '/assistant/conversations/' + encodeURIComponent(id) + '/messages';
export const assistantClient = {
  list: (signal: AbortSignal) => assistantControllerList(undefined, signal),
  messages: (id: string, signal: AbortSignal) =>
    assistantControllerMessages(id, undefined, signal),
  usage: (signal: AbortSignal) => assistantControllerUsage(undefined, signal),
  create: (title: string) => assistantControllerCreate({ title }),
  update: (
    id: string,
    data: Partial<Pick<Conversation, 'title' | 'archived'>>,
  ) => assistantControllerUpdate(id, data),
  remove: (id: string) => assistantControllerRemove(id),
};
export type Turn = { content: string } | { retryOf: string };
export const stepKinds = [
  'thinking',
  'searching',
  'discovering',
  'listing',
  'analyzing',
  'reading',
  'synthesizing',
  'verifying',
  'repairing',
] as const;
export type StepKind = (typeof stepKinds)[number];
export const stepStatuses = ['running', 'done', 'skipped', 'error'] as const;
export type StepStatus = (typeof stepStatuses)[number];
export type AssistantStep = AssistantStepDto;
type LegacyStepDetail = AssistantStepDetailDto & {
  queries?: unknown;
  filters?: unknown;
};
export function isAssistantStep(value: unknown): value is AssistantStep {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === 'string' &&
    /^s\d{1,3}$/.test(item.id) &&
    stepKinds.some((kind) => item.kind === kind) &&
    stepStatuses.some((status) => item.status === status) &&
    (item.durationMs === undefined ||
      (typeof item.durationMs === 'number' &&
        Number.isSafeInteger(item.durationMs) &&
        item.durationMs >= 0)) &&
    (item.detail === undefined ||
      (typeof item.detail === 'object' &&
        item.detail !== null &&
        !Array.isArray(item.detail)))
  );
}
const phases = [
  'thinking',
  'searching',
  'calculating',
  'reading',
  'synthesizing',
  'verifying',
  'repairing',
] as const;
export type Phase = (typeof phases)[number];
export function isPhase(value: unknown): value is Phase {
  return phases.some((phase) => value === phase);
}

// A repair can return to verification. Only coalesce consecutive duplicates.
export function recordPhase(history: Phase[] = [], phase: Phase): Phase[] {
  return history.at(-1) === phase ? history : [...history.slice(-7), phase];
}

export async function sendTurn(
  id: string,
  turn: Turn,
  signal: AbortSignal,
  onDelta: (text: string) => void,
  onPhase?: (phase: Phase) => void,
  locale?: string,
  onStep?: (step: AssistantStep) => void,
) {
  const response = await fetch(resolveApiUrl(messagesUrl(id))!, {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...(locale && { 'Accept-Language': locale }),
    },
    body: JSON.stringify({ ...turn, requestId: crypto.randomUUID() }),
  });
  if (response.status === 403) throw new Error('assistant_forbidden');
  if (response.status === 429) throw new Error('assistant_rate_limited');
  if (
    !response.ok ||
    !response.body ||
    !response.headers.get('content-type')?.startsWith('text/event-stream')
  )
    throw new Error('assistant_unavailable');
  await readAssistantStream(response.body, onDelta, onPhase, onStep);
}

// A decoded chunk may end inside a UTF-8 character or in the middle of an SSE frame.
export async function readAssistantStream(
  body: ReadableStream<Uint8Array>,
  onDelta: (text: string) => void,
  onPhase?: (phase: Phase) => void,
  onStep?: (step: AssistantStep) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  let messageId: string | undefined;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) throw new Error('assistant_interrupted');
      const events = (pending + decoder.decode(value, { stream: true })).split(
        /\r?\n\r?\n/,
      );
      pending = events.pop()!;
      for (const event of events) {
        const data = event
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5))
          .join('\n');
        if (!data) continue;
        const frame = JSON.parse(data);
        if (
          frame.type === 'start' &&
          !messageId &&
          typeof frame.messageId === 'string'
        ) {
          messageId = frame.messageId;
        } else if (
          frame.type === 'phase' &&
          messageId &&
          isPhase(frame.phase)
        ) {
          onPhase?.(frame.phase);
        } else if (
          frame.type === 'step' &&
          messageId &&
          isAssistantStep(frame.step)
        ) {
          // Older gateways may include evidence in search terms and filters.
          const step: AssistantStep = frame.step;
          const detail: LegacyStepDetail = { ...step.detail };
          delete detail.queries;
          delete detail.filters;
          onStep?.(step.detail ? { ...step, detail } : step);
        } else if (
          frame.type === 'reasoning' &&
          messageId &&
          typeof frame.text === 'string'
        ) {
          // Ignore legacy reasoning frames without interrupting the answer.
          continue;
        } else if (
          frame.type === 'delta' &&
          messageId &&
          typeof frame.text === 'string'
        ) {
          onDelta(frame.text);
        } else if (
          frame.type === 'done' &&
          messageId &&
          messageId === frame.messageId
        ) {
          return;
        } else if (frame.type === 'error') {
          throw new Error(
            frame.code === 'assistant_timeout' ||
              frame.code === 'assistant_busy' ||
              frame.code === 'assistant_unavailable' ||
              frame.code === 'assistant_quota'
              ? frame.code
              : 'assistant_failed',
          );
        } else {
          throw new Error('assistant_interrupted');
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}
