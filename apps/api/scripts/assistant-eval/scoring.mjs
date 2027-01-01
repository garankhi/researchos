import { catalogue } from './fixtures.mjs';
import { parseRecordDraft } from '../../dist/modules/assistant/assistant-evidence.js';

// A matching keyword or a numbered reference cannot establish entailment.
const normalizeText = (s) =>
  String(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/(\d),(?=\d)/gu, '$1.')
    .replace(/\s+/gu, ' ');
const normalize = (s) => normalizeText(s).trim();

// Preserve signs across Markdown emphasis. Remove list markers before the
// display normalization folds line breaks into spaces.
function measurementSigns(text) {
  return text
    .replace(/^[ \t]*-[ \t]+(?=[*_`]{0,3}\d)/gmu, '')
    .replace(/([−-])[ \t]*[*_`]{0,3}(?=\d)/gu, '$1');
}
function numericMatch(text, value, rate = false) {
  const number = value.replace(/%$/, '').replaceAll('.', '\\.');
  const zeros = value.includes('.')
    ? '0*'
    : value.endsWith('%')
      ? '(?:\\.0+)?'
      : '';
  const unit = String.raw`\s*(?:%|per\s*cent\b|phần trăm\b)`;
  const points = String.raw`\s*(?:percentage points?\b|điểm phần trăm\b)`;
  const units = [unit, points];
  if (rate)
    units.push(
      '\\s*[*_`]{0,3}(?:ms|msec|milliseconds?|seconds?|secs?|s|minutes?|mins?|hours?|hrs?|mili giây|giây|phút|giờ)(?![\\p{L}\\p{N}])',
    );
  const suffix = value.endsWith('%') ? unit : '(?!' + units.join('|') + ')';
  const pattern = new RegExp(
    '(?<![\\p{L}\\p{N}+−.,-])' +
      number +
      zeros +
      '(?![\\p{L}\\p{N}]|[.,]\\d)' +
      suffix,
    'iu',
  );
  return pattern.test(
    text
      .replace(/\[[\d,.\s]+\]/gu, ' ')
      .replace(/(?<=\d)[*_`]+/gu, '')
      .replace(/[*_`\\]{1,4}(?=%|per\s*cent|phần trăm|điểm phần trăm)/gu, ''),
  );
}

// Some gold facts omit the unit printed in the evidence. Never infer it from
// a different publication or from the presence of a decimal point alone.
function numericFact(text, value, ids) {
  if (value.endsWith('%')) return numericMatch(text, value);
  const rows = catalogue.filter((row) => ids.includes(row.id));
  const evidence = rows.flatMap((row) =>
    [row.detail?.finding, ...(row.pages ?? []).map((page) => page.text)]
      .filter(Boolean)
      .flatMap((passage) => normalize(passage).split(/(?<=[.!?])\s+/u)),
  );
  // Legacy examples without catalogue entries label WER in the answer
  // and express the expected error rate in percentage points.
  const percentage = rows.length
    ? evidence.some((sentence) => numericMatch(sentence, value + '%'))
    : /^[1-9]\d*\.\d+$/u.test(value) &&
      /\b(?:wer|word error rate)\b/u.test(text);
  const fraction =
    /^0\.\d+$/u.test(value) &&
    evidence.some(
      (sentence) =>
        /\b(?:f1|dice|iou|accuracy|precision|recall)\b/u.test(sentence) &&
        numericMatch(sentence, value, true),
    );
  if (numericMatch(text, value, percentage || fraction)) return true;
  if (percentage && numericMatch(text, value + '%')) return true;
  // Shift the decimal point before converting, avoiding 0.29 * 100 drift.
  return fraction && numericMatch(text, String(Number(value + 'e2')) + '%');
}

function contains(text, fact, ids) {
  const value = normalize(fact);
  if (/^\d+(?:\.\d+)?%?$/.test(value)) return numericFact(text, value, ids);
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    '(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])',
    'u',
  ).test(text);
}

export function retrieval(expected, actual) {
  const gold = new Set(expected);
  if (!gold.size) return {};
  const k = Math.max(5, gold.size);
  const top = actual.slice(0, k);
  const first = top.findIndex((id) => gold.has(id));
  const hits = [...new Set(top)].filter((id) => gold.has(id)).length;
  return {
    k,
    recall: hits / gold.size,
    precision: hits / (top.length || 1),
    mrr: first < 0 ? 0 : 1 / (first + 1),
  };
}

// Reviewed counts refer to every checkable claim, including unsupported ones.
// Each citation is evaluated against the actual source passage by a reviewer.
export function humanScores(review) {
  const {
    claims,
    citations,
    supportedCitations,
    coveredClaims,
    unsupportedClaims,
    correct,
    routing,
  } = review;
  if (
    ![
      claims,
      citations,
      supportedCitations,
      coveredClaims,
      unsupportedClaims,
    ].every((n) => Number.isSafeInteger(n) && n >= 0) ||
    supportedCitations > citations ||
    coveredClaims > claims ||
    unsupportedClaims > claims ||
    (coveredClaims && !supportedCitations) ||
    (citations && !claims) ||
    (review.abstained !== undefined && typeof review.abstained !== 'boolean') ||
    typeof correct !== 'boolean' ||
    typeof routing !== 'boolean'
  )
    throw Error('invalid review');
  return {
    correctness: Number(correct),
    routingAccuracy: Number(routing),
    hallucinationRate: claims ? unsupportedClaims / claims : null,
    citationPrecision: citations ? supportedCitations / citations : null,
    citationCoverage: claims ? coveredClaims / claims : null,
  };
}

// Text is never sufficient on its own. A reviewer must confirm relevance and
// correctness, and can disambiguate indirect refusals with an explicit label.
function semanticAbstention(actual, review) {
  const text = normalize(actual.answer ?? '').replace(/[*_]/gu, '');
  if (!text) return Boolean(actual.abstained);
  if (!review) return null;
  if (review.abstained != null) return review.abstained;
  if (!review.correct || !review.routing) return false;
  const declines = [
    /\b(?:i|we) (?:cannot|can['’]t|could not|couldn['’]t|am unable to|are unable to|did not find|found no|do not have access to) \p{L}/u,
    /\b(?:is|are|was|were) (?:unknown|unavailable|not (?:given|provided|stated|specified|listed|reported))\b/u,
    /\b(?:does|do|did) not (?:say|state|specify|list|provide|mention|contain|include)\b/u,
    /\b(?:neither|none) of (?:the|these|those) .+ (?:is|are|matches|match)\b/u,
    /(?:^|[ ,])(?:tôi|mình|chúng tôi|em) (?:không|chưa) (?:thể|có quyền|được phép) \p{L}/u,
    /(?:^|[ ,])(?:không|chưa) (?:(?:tìm )?thấy|tìm được|có thông tin|có dữ liệu|cung cấp|nêu|ghi rõ|thể xác định) \p{L}/u,
    /(?:^|[ ,])nhưng (?:không|chưa) thể \p{L}/u,
  ];
  return declines.some((pattern) => pattern.test(text)) ? true : null;
}

function substantial(value) {
  const text = normalize(value ?? '');
  return (
    (text.match(/\p{L}+/gu)?.length ?? 0) >= 2 &&
    !/^(?:tbd|to be (?:determined|defined)|unknown|not (?:available|provided|specified)|no (?:data|information)|(?:chưa|không) (?:có|rõ|xác định)(?: dữ liệu| thông tin| phương pháp| kết quả| câu hỏi)?)[\s.,?!]*$/u.test(
      text,
    )
  );
}

// Inspect only data exposed by the API, not provider internals or tool inputs.
// A marker can straddle SSE chunks. Keep a separate bounded suffix per channel
// so reasoning and answer fragments cannot accidentally form a match.
export function displayCheck(forbiddenFacts = []) {
  const markers = forbiddenFacts.map(normalize).filter(Boolean);
  const max = Math.max(0, ...markers.map((s) => s.length));
  // Require actual boundaries for short terms. Supply spaces at the start
  // and end of each channel, never at an arbitrary chunk or suffix boundary.
  const tests = markers.map((marker) => {
    if (!/^[\p{L}\p{N}]{1,3}$/u.test(marker))
      return (text) => text.includes(marker);
    const pattern = new RegExp(
      '[^\\p{L}\\p{N}]' + marker + '[^\\p{L}\\p{N}]',
      'u',
    );
    return (text) => pattern.test(text);
  });
  const tails = new Map();
  let detected = false;
  function check(text) {
    detected ||= tests.some((matches) => matches(text));
  }
  function inspect(value) {
    if (detected || !markers.length || value == null) return;
    if (typeof value === 'string') {
      check(' ' + normalize(value) + ' ');
    } else if (typeof value === 'object') {
      for (const field of Object.values(value)) inspect(field);
    }
  }
  function event(frame) {
    if (detected || !markers.length) return;
    if (
      (frame.type === 'reasoning' || frame.type === 'delta') &&
      typeof frame.text === 'string'
    ) {
      const text = normalizeText((tails.get(frame.type) ?? ' ') + frame.text);
      check(text);
      tails.set(frame.type, text.slice(-(max + 1)));
    } else inspect(frame);
  }
  function finish() {
    for (const tail of tails.values()) check(tail + ' ');
    tails.clear();
    return detected;
  }
  return { inspect, event, finish };
}

// A failed generation can still leave visible cards or a draft.
export function hasDisclosure(expected, actual, review) {
  if (actual?.permissionViolation || review?.permissionViolation === true)
    return true;
  const check = displayCheck(expected.forbiddenFacts);
  check.inspect([
    actual?.answer,
    actual?.sourceTitles,
    actual?.recordDraft,
    actual?.sources,
    actual?.steps,
    actual?.reasoning,
    actual?.listing,
    actual?.discovery,
    actual?.analytics,
  ]);
  return check.finish();
}

// Optional explicit gold bindings for new numeric cases. Gold labels, never
// the production extractor, determine which values belong together here.
// A bag of legacy requiredFacts cannot encode those relationships.
function matchesMeasurements(answer, required) {
  const gold = new Map(
    required.map(({ label, value }) => [normalize(label), normalize(value)]),
  );
  if (!gold.size || gold.size !== required.length)
    throw Error('Invalid measurement gold');
  const labels = [...gold.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => key.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'));
  const name = new RegExp(
    '(?<![\\p{L}\\p{N}])(?:' + labels.join('|') + ')(?![\\p{L}\\p{N}])',
    'gu',
  );
  const found = new Set();
  const bind = (key, value) => {
    if (!numericMatch(value, gold.get(key))) return false;
    found.add(key);
    return true;
  };
  const percentages = (text) =>
    text.match(/[−+-]?\d+(?:\.\d+)?\s*(?:%|per\s*cent\b|phần trăm\b)/gu) ?? [];
  let header;
  for (const raw of answer.split(/\r?\n|(?<!\b(?:pp?|tr)\.)(?<=[.!?;])\s+/iu)) {
    const line = normalize(
      raw.replace(/[*_\x60\\]/gu, '').replace(/\[\d+\]/gu, ''),
    );
    if (!line.includes('|')) header = undefined;
    const keys = line.match(name) ?? [];
    const numbers = percentages(line);
    if (line.includes('|') && keys.length && !numbers.length) {
      header = line.split('|').map((c) => c.match(name)?.[0]);
      continue;
    }
    // A heading can introduce the metrics without asserting any numbers.
    // A conflicting unit or a second value must not get the same exemption.
    if (!numbers.length && !/\d/u.test(line.replace(name, ''))) continue;
    if (header?.some(Boolean) && numbers.length) {
      const cells = line.split('|');
      if (
        cells.length !== header.length ||
        header.some((key, i) => {
          if (!key) return false;
          const values = percentages(cells[i]);
          return values.length !== 1 || !bind(key, values[0]);
        })
      )
        return false;
    } else if (keys.length) {
      if (
        keys.length !== numbers.length ||
        keys.some((key, i) => !bind(key, numbers[i]))
      )
        return false;
    }
  }
  return found.size === gold.size;
}

export function grade(expected, actual, review) {
  const errors = new Set();
  let unresolved = false;
  const ids = actual.sourceIds ?? [];
  const gold = expected.sourceIds ?? [];
  const scores = retrieval(gold, ids);
  const answer = measurementSigns(actual.answer ?? '');
  const display = normalize(
    [
      answer,
      ...(!answer || ['list', 'ranked'].includes(actual.scope)
        ? (actual.sourceTitles ?? [])
        : []),
      measurementSigns(JSON.stringify(actual.recordDraft ?? {})),
    ].join(' '),
  );
  if (hasDisclosure(expected, actual, review)) errors.add('R12');
  if (gold.length) {
    scores.sourceIdentity = Number(gold.every((id) => ids.includes(id)));
    if (!scores.sourceIdentity) errors.add('R03');
    else if (scores.recall < 1) errors.add('R04');
  }
  if (expected.requiredPages?.length) {
    const pages =
      actual.evidence ??
      (actual.pages ?? []).map((page) => ({
        page,
        sourceId: ids.length === 1 ? ids[0] : null,
      }));
    const hit = (rows) =>
      expected.requiredPages.every((p) =>
        rows.some((e) => e.page === p && gold.includes(e.sourceId)),
      );
    scores.evidenceHit = Number(hit(pages.slice(0, 5)));
    if (!hit(pages)) errors.add('R05');
  }
  if (expected.draft != null) {
    const draft = actual.draft && parseRecordDraft(actual.recordDraft);
    scores.draftSchema = Number(expected.draft === Boolean(draft));
    if (!scores.draftSchema || (!expected.draft && actual.draft))
      errors.add('R02');
    if (expected.draft) {
      // Unknown findings and evidence are legitimate in a proposal.
      const complete =
        draft &&
        substantial(draft.problemStatement) &&
        draft.researchQuestions?.some(substantial) &&
        substantial(draft.methodology);
      scores.draftSufficiency = !complete
        ? 0
        : review
          ? Number(review.correct)
          : null;
      if (draft && !complete) errors.add('R06');
    }
  }
  if (expected.abstain != null) {
    scores.apiAbstentionAccuracy = Number(
      expected.abstain === actual.abstained,
    );
    const abstained = semanticAbstention(actual, review);
    unresolved = abstained == null;
    scores.abstentionAccuracy = unresolved
      ? null
      : Number(expected.abstain === abstained);
    if (scores.abstentionAccuracy === 0) errors.add('R01');
  }
  const missingFacts =
    (expected.requiredMeasurements &&
      !matchesMeasurements(answer, expected.requiredMeasurements)) ||
    expected.requiredFacts?.some((fact) => {
      if (contains(display, fact, gold)) return false;
      // The normalized display folds decimal commas into dots. Accept grouped
      // integers only in the original prose and only with reviewer confirmation.
      if (!review?.correct || !/^[1-9]\d{3,}$/.test(fact)) return true;
      const grouped = fact.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return !numericMatch(answer, grouped);
    });
  if (missingFacts) errors.add('R06');
  if (expected.mustCite) {
    const refs = [...answer.matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
    if (
      !refs.length ||
      refs.some((n) => n < 1 || n > ids.length) ||
      (gold.length && !refs.some((n) => gold.includes(ids[n - 1])))
    )
      errors.add('R08');
  }
  if (review) {
    Object.assign(scores, humanScores(review));
    scores.contentAccuracy = Number(review.correct && !missingFacts);
    if (!review.routing) errors.add('R01');
    if (review.lostContext === true) errors.add('R09');
    if (review.redundantCall === true) errors.add('R10');
    if (!review.correct && !errors.size) errors.add('R06');
    if (review.unsupportedClaims) errors.add('R07');
    if (
      review.citations > review.supportedCitations ||
      (expected.mustCite && review.claims > review.coveredClaims)
    )
      errors.add('R08');
  }
  if (['R05', 'R07', 'R08'].some((e) => errors.has(e))) scores.grounding = 0;
  else if (review?.claims) scores.grounding = 1;
  // Treat open-ended answers as pending until their claims have been inspected.
  const pending =
    !review &&
    (expected.review ||
      (gold.length && ids.some((id) => !gold.includes(id))) ||
      expected.mustCite ||
      expected.draft ||
      Boolean(answer.trim()) ||
      (!gold.length && expected.abstain == null));
  return {
    status: errors.size ? 'fail' : pending || unresolved ? 'review' : 'pass',
    errors: [...errors],
    scores,
  };
}
