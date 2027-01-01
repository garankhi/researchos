import { limits } from './assistant-limits.js';
import {
  GatewayFailure,
  type AssistantModel,
  type ClaimToCheck,
  type NoteKind,
} from './assistant-provider.js';

type Usage = { inputTokens?: number; outputTokens?: number };

/**
 * Returns the claims that their quotes do not support. A missing verifier,
 * an error or a timeout throws, so an unchecked claim is never shown.
 */
export async function unsupportedClaims(
  model: AssistantModel,
  claims: readonly ClaimToCheck[],
  signal: AbortSignal,
  question: string,
  onUsage: (usage: Usage) => void,
  problems?: Map<ClaimToCheck, string>,
): Promise<ClaimToCheck[]> {
  if (!claims.length) return [];
  const { verify } = model;
  if (!verify) throw new GatewayFailure('unavailable');
  if (claims.length > limits.verifyBatches * limits.pdfClaims)
    throw new GatewayFailure('invalid');
  const batches: ClaimToCheck[][] = [];
  for (let i = 0; i < claims.length; i += limits.pdfClaims)
    batches.push(claims.slice(i, i + limits.pdfClaims));
  const results = await Promise.all(
    batches.map(async (batch) => {
      const check = () =>
        verify(
          batch,
          AbortSignal.any([signal, AbortSignal.timeout(limits.routeMs)]),
          question,
        ).catch((error: unknown) => {
          onUsage({});
          throw error;
        });
      // One failed request must not hide a good answer. Do not add load when
      // the provider is limited.
      const step = await check().catch((error: unknown) => {
        signal.throwIfAborted();
        if (
          error instanceof GatewayFailure &&
          (error.reason === 'unavailable' || error.reason === 'invalid')
        )
          return check();
        throw error;
      });
      onUsage(step);
      if (step.verdicts.length !== batch.length)
        throw new GatewayFailure('invalid');
      return batch.filter((claim, i) => {
        if (step.verdicts[i] === 'supported') return false;
        problems?.set(claim, step.problems?.[i] ?? '');
        return true;
      });
    }),
  );
  return results.flat();
}

/** How the user's notes present each sentence that was copied from them. */
export async function presentedAs(
  { classifyNotes }: AssistantModel,
  sentences: string[],
  notes: string,
  signal: AbortSignal,
  onUsage: (usage: Usage) => void,
): Promise<NoteKind[]> {
  if (!sentences.length) return [];
  if (!classifyNotes) throw new GatewayFailure('unavailable');
  const step = await classifyNotes(
    sentences,
    notes,
    AbortSignal.any([signal, AbortSignal.timeout(limits.routeMs)]),
  ).catch((error: unknown) => {
    onUsage({});
    throw error;
  });
  onUsage(step);
  if (step.kinds.length !== sentences.length)
    throw new GatewayFailure('invalid');
  return step.kinds;
}
