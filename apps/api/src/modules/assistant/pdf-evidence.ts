import {
  limits,
  isAspectList,
  isPdfAspect,
  type PdfAspect,
} from './assistant-limits.js';
import { createHash } from 'node:crypto';
import {
  displaySources,
  fingerprint,
  modelSources,
  type Snapshot,
} from './assistant-evidence.js';
import {
  passageHash,
  passagePositions,
  type PassagePosition,
  passagesDigest,
  type AssistantPdf,
  type PdfPassage,
} from './assistant-pdf.js';
import {
  GatewayFailure,
  type AssistantModel,
  type ClaimToCheck,
} from './assistant-provider.js';
import type { AssistantSearch } from './assistant-search.js';
import type { StepTracker } from './assistant-steps.js';
import type { AssistantEvidenceDto } from './assistant.dto.js';

type Selection = NonNullable<Snapshot['pdf']>;
type SearchContext = Pick<Snapshot, 'plan' | 'digest'>;

// Fingerprint only verified text reconstructed after a fresh permission check.
// A cheap rolling checksum narrows the candidate windows before SHA-256.
function highlightKey(quote: string) {
  const text = quote.normalize('NFKC').replace(/\s/gu, '').toLowerCase();
  let rolling = 0;
  for (let i = 0; i < text.length; i++)
    rolling = (Math.imul(rolling, 31) + text.charCodeAt(i)) >>> 0;
  return [
    text.length,
    createHash('sha256').update(text).digest('hex'),
    rolling,
  ].join(':');
}

// Read only the exact citation format emitted by render(), including older answers.
function comparison(answer: string, count: number, aspects?: PdfAspect[]) {
  const claims: NonNullable<AssistantEvidenceDto['pdfClaims']> = [];
  for (const line of answer.split('\n')) {
    const match = /^- ([^[\]\r\n]+?)((?: \[[1-9]\d*\])+)$/.exec(line);
    if (!match || claims.length >= limits.pdfClaims) return;
    const refs = match[2].match(/\d+/g)!.map(Number);
    if (refs.some((ref) => ref > count)) return;
    const aspect = aspects?.[claims.length];
    claims.push({ text: match[1], refs, ...(aspect ? { aspect } : {}) });
  }
  return claims;
}

const digest = passagesDigest;

async function retrieve(
  actor: string,
  previous: SearchContext,
  selection: Selection,
  search: AssistantSearch,
  pdf: AssistantPdf,
  pins?: { positions: PassagePosition[]; hashes: string[] },
) {
  const rows = await search.sources(actor, previous.plan);
  if (fingerprint(rows) !== previous.digest) return;
  const works = selection.indices.map((i) => rows[i - 1]);
  if (works.some((w) => w?.kind !== 'OUTPUT' || !w.revision)) return [];
  if (pins)
    return pdf.replay(actor, works, pins.hashes, undefined, pins.positions);
  if (selection.passageHashes)
    return pdf.replay(actor, works, selection.passageHashes);
  return pdf.passages(actor, works, selection.retrieval ?? selection.question);
}

export async function pdfEvidence(
  snapshot: Snapshot,
  actor: string,
  search: AssistantSearch,
  pdf: AssistantPdf,
): Promise<AssistantEvidenceDto> {
  const hidden = { pdf: true, answer: '', sources: [] };
  if (snapshot.notice || !snapshot.pdf?.passageDigest)
    return { ...hidden, notice: snapshot.notice ?? 'changed' };
  const rows = await retrieve(actor, snapshot, snapshot.pdf, search, pdf);
  if (!rows?.length || digest(rows) !== snapshot.pdf.passageDigest)
    return { ...hidden, notice: 'changed' };
  const metadata = displaySources(rows);
  const passages = passagesForModel(rows);
  const marks = rows.map(() => new Set<string>());
  for (const [ref, start, length] of snapshot.pdf.anchors ?? []) {
    const passage = passages[ref - 1];
    if (!passage || passage.ocr || start + length > passage.text.length)
      continue;
    const quote = passage.text.slice(start, start + length);
    if (!quote.includes('[redacted]')) marks[ref - 1].add(highlightKey(quote));
  }
  return {
    pdf: true,
    pdfAspects:
      snapshot.pdf.indices.length > 1 ? snapshot.pdf.requested : undefined,
    pdfClaims:
      snapshot.pdf.indices.length > 1
        ? comparison(snapshot.answer, rows.length, snapshot.pdf.aspects)
        : undefined,
    answer: snapshot.answer,
    partialAnswer: snapshot.pdf.partialAnswer,
    sources: rows.map(({ fileId, page, partial, ocr }, i) => ({
      ...metadata[i],
      highlights: marks[i].size ? [...marks[i]] : undefined,
      fileId,
      page,
      partial,
      ocr,
    })),
  };
}

export function passagesForModel(
  rows: Pick<
    PdfPassage,
    'id' | 'kind' | 'title' | 'text' | 'page' | 'ocr' | 'partial'
  >[],
) {
  const works = [...new Set(rows.map((r) => r.id))];
  const clean = modelSources(
    rows.map(({ kind, id, title, text }) => ({
      kind,
      id,
      title,
      excerpt: text,
    })),
  );
  return rows.map(({ id, page, ocr, partial }, i) => ({
    ref: i + 1,
    work: works.indexOf(id) + 1,
    title: clean[i].title,
    page,
    ocr,
    partial,
    text: normalizePassage(clean[i].excerpt),
  }));
}

// Join line-wrap hyphens between letters only. Keep numeric signs, word
// boundaries and semantic hyphens in ordinary running text.
export function normalizePassage(s: string) {
  return s
    .normalize('NFKC')
    .replace(/\u00ad\s*/gu, '')
    .replace(/(\p{L})[-\u2010]\s+(?=\p{Ll})/gu, '$1')
    .replace(/\s+/gu, ' ')
    .trim();
}

const numericToken = /[-−+]?\d+(?:[.,]\d+)*/gu;
export function evidenceNumbers(text: string) {
  return (text.match(numericToken) ?? []).map((n) =>
    n.replaceAll(',', '.').replace('−', '-'),
  );
}

// A literal substring can still drop a minus sign or split a decimal.
function quoteOffset(text: string, quote: string) {
  const matches = [...text.matchAll(numericToken)];
  let start = text.indexOf(quote);
  while (start >= 0) {
    const end = start + quote.length;
    if (
      !matches.some(
        ({ index, 0: token }) =>
          (index < start && start < index + token.length) ||
          (index < end && end < index + token.length),
      )
    )
      return start;
    start = text.indexOf(quote, start + 1);
  }
  return -1;
}

type Source = ReturnType<typeof passagesForModel>[number];
type Verified = ClaimToCheck & {
  work: number;
  aspect?: PdfAspect;
  refs: number[];
  anchors: NonNullable<Selection['anchors']>;
};
type Review = {
  requested?: PdfAspect[];
  accepted: Verified[];
  rejected: { reason: string; refs?: number[] }[];
  missing: number[];
};

export function reviewClaim(
  value: unknown,
  sources: Source[],
): Verified | string {
  if (!value || typeof value !== 'object') return 'format';
  const { text, evidence, work, aspect } = value as Record<string, unknown>;
  if (aspect !== undefined && !isPdfAspect(aspect)) return 'format';
  // A passage number is not a paper number. Never combine the pool of valid
  // numbers across studies, even when every cited sentence is genuine.
  const owner =
    work === undefined && sources.every((s) => s.work === 1) ? 1 : work;
  if (typeof owner !== 'number' || !Number.isSafeInteger(owner)) return 'work';
  if (
    typeof text !== 'string' ||
    !text.trim() ||
    text.length > limits.claimChars ||
    /[[\]<>\x60\r\n]|https?:\/\/|www\./iu.test(text) ||
    !Array.isArray(evidence) ||
    !evidence.length ||
    evidence.length > sources.length
  )
    return 'format';
  const cited = new Set<number>();
  const quotes: ClaimToCheck['evidence'] = [];
  const anchors: Verified['anchors'] = [];
  const available = new Set<string>();
  for (const item of evidence) {
    if (
      !item ||
      !Number.isSafeInteger(item.ref) ||
      typeof item.quote !== 'string'
    )
      return 'reference';
    const s = sources[item.ref - 1];
    if (!s) return 'reference';
    if (s.work !== owner) return 'work';
    const key = normalizePassage(item.quote);
    const start = quoteOffset(s.text, key);
    if (key.length < limits.minQuoteChars || start < 0) return 'quote';
    anchors.push([s.ref, start, key.length]);
    cited.add(s.ref);
    quotes.push({ work: s.work, title: s.title, quote: key });
    for (const n of evidenceNumbers(key)) available.add(n);
  }
  const normalized = normalizePassage(text);
  if (evidenceNumbers(normalized).some((n) => !available.has(n)))
    return 'number';
  // SI prefixes are case sensitive. Fold only for verbatim overlap below.
  const body = normalized.toLowerCase();
  const words = body.split(' ');
  for (const source of sources) {
    const passage = source.text.toLowerCase();
    if (body.length >= limits.verbatimChars && passage.includes(body))
      return 'verbatim';
    for (let i = 0; i + limits.verbatimWords <= words.length; i++) {
      if (passage.includes(words.slice(i, i + limits.verbatimWords).join(' ')))
        return 'verbatim';
    }
  }
  return {
    text: text.trim(),
    work: owner,
    aspect,
    refs: [...cited],
    evidence: quotes,
    anchors,
  };
}

function review(raw: string, sources: Source[]): Review {
  const accepted: Verified[] = [];
  const rejected: Review['rejected'] = [];
  const missing = new Set(sources.map((s) => s.work));
  let claims: unknown;
  let requested: PdfAspect[] | undefined;
  try {
    const response = JSON.parse(raw);
    if (response.requested === undefined || isAspectList(response.requested)) {
      claims = response.claims;
      requested = response.requested;
    }
  } catch {
    claims = undefined;
  }
  if (!Array.isArray(claims)) rejected.push({ reason: 'format' });
  else if (!claims.length) return { accepted, rejected, missing: [] };
  else {
    for (const c of claims.slice(0, limits.pdfClaims)) {
      const result = reviewClaim(c, sources);
      if (typeof result === 'string') {
        // Only return machine-readable diagnostics, never trust rejected text as a new instruction.
        const refs: number[] = Array.isArray(c?.evidence)
          ? sources
              .filter((s) =>
                c.evidence.some(
                  (item: { ref?: unknown } | null) => item?.ref === s.ref,
                ),
              )
              .map((s) => s.ref)
          : [];
        rejected.push({ reason: result, refs });
      } else {
        accepted.push(result);
        for (const ref of result.refs) missing.delete(sources[ref - 1].work);
      }
    }
    if (claims.length > limits.pdfClaims) rejected.push({ reason: 'limit' });
  }
  return { accepted, rejected, missing: [...missing], requested };
}
function render(claims: Verified[]) {
  return claims
    .map(
      (c) =>
        '- ' + c.text + ' ' + c.refs.map((ref) => '[' + ref + ']').join(' '),
    )
    .join('\n');
}

export function verifiedClaims(raw: string, rows: PdfPassage[]) {
  const result = review(raw, passagesForModel(rows));
  return result.accepted.length || !result.rejected.length
    ? render(result.accepted)
    : undefined;
}

export async function pdfTurn({
  actor,
  previous,
  request,
  previousQuestion,
  model,
  pdf,
  search,
  signal,
  phase,
  steps,
  usage,
  noPdf = false,
}: {
  actor: string;
  previous: SearchContext;
  request: Selection;
  previousQuestion?: string;
  model: AssistantModel;
  pdf: AssistantPdf;
  search: AssistantSearch;
  signal: AbortSignal;
  phase: (s: string) => void;
  steps?: StepTracker;
  usage: (step: { inputTokens?: number; outputTokens?: number }) => void;
  noPdf?: boolean;
}): Promise<Snapshot> {
  const selection: Selection = {
    indices: request.indices,
    question: request.question,
  };
  const saved: Snapshot = { ...previous, pdf: selection, answer: '' };
  const attachSteps = (snapshot: Snapshot): Snapshot =>
    steps ? { ...snapshot, steps: steps.list() } : snapshot;
  const startStep = (
    kind: Parameters<StepTracker['start']>[0],
    detail?: Parameters<StepTracker['start']>[1],
  ) => {
    if (steps) return steps.start(kind, detail);
    phase(kind);
    return undefined;
  };
  let inputTokens: number | undefined = 0,
    outputTokens: number | undefined = 0;
  function count(step: { inputTokens?: number; outputTokens?: number }) {
    inputTokens =
      inputTokens === undefined || step.inputTokens === undefined
        ? undefined
        : inputTokens + step.inputTokens;
    outputTokens =
      outputTokens === undefined || step.outputTokens === undefined
        ? undefined
        : outputTokens + step.outputTokens;
  }
  const searchStep = startStep('searching', { scope: 'pdf' });
  try {
    signal.throwIfAborted();
    // Selecting a PDF is consent to read it, unless the control forbids it.
    if (noPdf) {
      if (searchStep)
        steps?.finish(searchStep, { note: 'metadata_only' }, 'skipped');
      return attachSteps({ ...saved, notice: 'pdfDisabled' });
    }
    const found = await search.sources(actor, previous.plan);
    if (fingerprint(found) !== previous.digest) {
      if (searchStep)
        steps?.finish(searchStep, { note: 'sources_changed', resultCount: 0 });
      return attachSteps({ ...saved, notice: 'changed' });
    }
    const selected = selection.indices.map((i) => found[i - 1]);
    if (
      !model.route ||
      selected.some((w) => w?.kind !== 'OUTPUT' || !w.revision)
    ) {
      if (searchStep) steps?.fail(searchStep, 'pdf_unavailable');
      return attachSteps({ ...saved, notice: 'pdfUnavailable' });
    }
    if (searchStep) steps?.finish(searchStep, { resultCount: selected.length });
    const readStep = startStep('reading', { resultCount: selected.length });
    // A follow-up can omit the entity or metric. Keep the new question first
    // for bounded keyword extraction, and never include an earlier answer.
    const query = previousQuestion
      ? request.question + '\n' + previousQuestion
      : request.question;
    const semantic = await pdf.semantic?.(
      actor,
      selected,
      query,
      signal,
      request.question,
    );
    signal.throwIfAborted();
    if (semantic?.rows.length) selection.passageHashes = semantic.hashes;
    if (!semantic && model.rewrite) {
      const allowed = await pdf.available(actor, selected);
      if (selected.some((w) => !allowed.has(w.id)))
        return { ...saved, notice: 'pdfUnavailable' };
      try {
        const step = await model.rewrite(
          query,
          AbortSignal.any([signal, AbortSignal.timeout(limits.routeMs)]),
        );
        count(step);
        selection.retrieval = step.query;
      } catch (error) {
        signal.throwIfAborted();
        count({});
        if (error instanceof GatewayFailure && error.reason === 'quota')
          throw error;
        // A failed rewrite still allows lexical retrieval from the original question.
      }
    }
    const rows =
      semantic?.rows ??
      (await pdf.passages(
        actor,
        selected,
        selection.retrieval ?? selection.question,
      ));
    signal.throwIfAborted();
    if (!rows.length) {
      if (readStep) steps?.finish(readStep, { resultCount: 0 });
      return attachSteps({ ...saved, notice: 'pdfUnavailable' });
    }
    if (readStep)
      steps?.finish(readStep, {
        resultCount: rows.length,
        semantic: !!semantic?.rows.length || undefined,
      });
    selection.passageDigest = digest(rows);
    const sources = passagesForModel(rows);
    // Recheck the same windows before every send, including the first one.
    // Keep transient coordinates out of the stored direct PDF request.
    const positions = passagePositions(rows);
    const pins = positions && {
      positions,
      hashes: selection.passageHashes ?? rows.map(passageHash),
    };
    const stillAuthorized = async () => {
      const refreshed = await retrieve(
        actor,
        previous,
        selection,
        search,
        pdf,
        pins,
      );
      signal.throwIfAborted();
      return refreshed?.length && digest(refreshed) === selection.passageDigest;
    };
    const synthStep = startStep('synthesizing', { resultCount: rows.length });
    const accepted = new Map<string, Verified>();
    function finish() {
      const claims = [...accepted.values()];
      selection.anchors = claims.flatMap((c) => c.anchors);
      const aspects = claims.map((c) => c.aspect);
      if (aspects.every(isPdfAspect)) selection.aspects = aspects;
      if (
        selection.indices.length > 1 &&
        selection.requested?.some((aspect) =>
          selection.indices.some(
            (_, i) =>
              !claims.some((c) => c.work === i + 1 && c.aspect === aspect),
          ),
        )
      )
        selection.partialAnswer = true;
      return attachSteps({ ...saved, answer: render(claims) });
    }
    const missing = new Set(sources.map((s) => s.work));
    let rejectedCount = 0;
    let repair: object | undefined;
    let activeStep = synthStep;
    for (let attempt = 0; attempt < limits.pdfAttempts; attempt++) {
      if (!(await stillAuthorized()))
        return attachSteps({ ...saved, notice: 'changed' });
      if (attempt) activeStep = startStep('repairing');
      signal.throwIfAborted();
      const payload = JSON.stringify({
        question: request.question,
        previousQuestion,
        sources,
        repair,
      });
      let raw = '',
        complete = false,
        finished = false;
      try {
        for await (const event of model.stream(
          [{ role: 'user', content: payload }],
          AbortSignal.any([signal, AbortSignal.timeout(limits.synthesisMs)]),
          'pdf',
        )) {
          signal.throwIfAborted();
          if (event.type === 'delta') {
            raw += event.text;
            if (raw.length > limits.answerChars) break;
          } else if (event.type === 'finish') {
            count(event);
            finished = true;
            complete = event.complete;
            break;
          }
        }
      } catch (error) {
        signal.throwIfAborted();
        count({});
        if (accepted.size) break;
        throw error;
      }
      if (!finished) count({});
      if (activeStep) steps?.finish(activeStep);
      const verifyStep = startStep('verifying');
      const checked = review(complete ? raw : '', sources);
      selection.requested ??= checked.requested;
      if (!attempt && !checked.accepted.length && !checked.rejected.length) {
        if (verifyStep)
          steps?.finish(verifyStep, { verifiedClaims: 0, rejectedClaims: 0 });
        return attachSteps({ ...saved, notice: 'pdfInsufficient' });
      }
      if (checked.accepted.length) {
        // An unchecked claim is never shown.
        if (!model.verify) throw new GatewayFailure('unavailable');
        if (!(await stillAuthorized()))
          return attachSteps({ ...saved, notice: 'changed' });
        const reviewStep = await model
          .verify(
            checked.accepted.map(({ text, evidence }) => ({ text, evidence })),
            AbortSignal.any([signal, AbortSignal.timeout(limits.routeMs)]),
            request.question,
          )
          .catch((error: unknown) => {
            count({});
            throw error;
          });
        count(reviewStep);
        signal.throwIfAborted();
        if (!(await stillAuthorized()))
          return attachSteps({ ...saved, notice: 'changed' });
        if (reviewStep.verdicts.length !== checked.accepted.length)
          throw new GatewayFailure('invalid');
        checked.accepted = checked.accepted.filter((claim, i) => {
          const reason = reviewStep.verdicts[i];
          if (reason === 'supported') return true;
          checked.rejected.push({ reason, refs: claim.refs });
          return false;
        });
        const covered = new Set(
          checked.accepted.flatMap((c) => c.evidence.map((e) => e.work)),
        );
        checked.missing = [...new Set(sources.map((s) => s.work))].filter(
          (w) => !covered.has(w),
        );
      }
      if (verifyStep)
        steps?.finish(verifyStep, {
          verifiedClaims: checked.accepted.length,
          rejectedClaims: checked.rejected.length,
        });
      // Persist only diagnostic codes. Raw attempts and excerpts stay out of chat history.
      selection.checks ??= [];
      selection.checks.push({
        accepted: checked.accepted.length,
        rejected: checked.rejected.map((r) => r.reason),
        missing: checked.missing.length,
      });
      const before = accepted.size;
      for (const c of checked.accepted) {
        if (accepted.size >= limits.pdfClaims) break;
        const key = c.work + ':' + normalizePassage(c.text).toLowerCase();
        if (accepted.has(key)) continue;
        accepted.set(key, c);
        for (const ref of c.refs) missing.delete(sources[ref - 1].work);
      }
      if (
        !checked.rejected.length &&
        !missing.size &&
        (!attempt || accepted.size > before)
      ) {
        selection.partialAnswer =
          (attempt > 0 && accepted.size - before < rejectedCount) || undefined;
        return finish();
      }
      if (!attempt) {
        rejectedCount = checked.rejected.length;
        repair = {
          rejected: checked.rejected,
          missingWorks: [...missing],
          alreadyVerified: [...accepted.values()].map(
            ({ work, aspect, text }) => ({ work, aspect, text }),
          ),
          instruction:
            'Correct only rejected claims or missing coverage. Split comparisons into separate claims for each work. Check direction, negation, units and attribution. Recopy matching quotes including every reported number. Omit unsupported claims. Do not repeat verified claims.',
        };
      }
    }
    if (!accepted.size) {
      const reasons =
        selection.checks?.flatMap((check) => check.rejected) ?? [];
      const unsupported =
        reasons.length > 0 &&
        reasons.every(
          (reason) => reason === 'insufficient' || reason === 'contradicted',
        );
      return attachSteps({
        ...saved,
        notice: unsupported ? 'pdfInsufficient' : 'invalid',
      });
    }
    selection.partialAnswer = true;
    return finish();
  } catch (error) {
    signal.throwIfAborted();
    return attachSteps({
      ...saved,
      notice: error instanceof GatewayFailure ? error.notice : 'unavailable',
    });
  } finally {
    usage({ inputTokens, outputTokens });
  }
}
