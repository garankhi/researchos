// Results a user must be able to trust. They need a source or their own words.
export const draftResults = ['claim', 'evidence', 'finding'] as const;
export type DraftResult = (typeof draftResults)[number];

export type RecordDraftProposal = {
  title: string;
  problemStatement?: string;
  researchQuestions?: string[];
  claim?: string;
  methodology?: string;
  evidence?: string;
  finding?: string;
  // Results left out because they could not be verified.
  omitted?: DraftResult[];
  // Results that lost a part for the same reason. The rest is still there.
  shortened?: DraftResult[];
};

const draftAllowedKeys = [
  'title',
  'problemStatement',
  'researchQuestions',
  'claim',
  'methodology',
  'evidence',
  'finding',
  'omitted',
  'shortened',
] as const;

export const htmlTagPattern = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s[^>]*)?>/;

function validDraftText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) return undefined;
  if (htmlTagPattern.test(trimmed) || /https?:\/\//i.test(trimmed))
    return undefined;
  return trimmed;
}

export function parseRecordDraft(
  raw: unknown,
): RecordDraftProposal | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (
    Object.keys(obj).some(
      (k) => !(draftAllowedKeys as readonly string[]).includes(k),
    )
  )
    return undefined;
  const title = validDraftText(obj.title, 500);
  if (!title) return undefined;
  const draft: RecordDraftProposal = { title };
  for (const key of [
    'problemStatement',
    'claim',
    'methodology',
    'evidence',
    'finding',
  ] as const) {
    if (obj[key] === undefined) continue;
    const cleaned = validDraftText(obj[key], 4000);
    if (!cleaned) return undefined;
    draft[key] = cleaned;
  }
  if (obj.researchQuestions !== undefined) {
    if (
      !Array.isArray(obj.researchQuestions) ||
      obj.researchQuestions.length > 10
    )
      return undefined;
    const questions: string[] = [];
    for (const q of obj.researchQuestions) {
      const cleaned = validDraftText(q, 500);
      if (!cleaned) return undefined;
      questions.push(cleaned);
    }
    if (questions.length) draft.researchQuestions = questions;
  }
  for (const list of ['omitted', 'shortened'] as const) {
    const value = obj[list];
    if (value === undefined) continue;
    if (!Array.isArray(value)) return undefined;
    const keys = draftResults.filter((key) => value.includes(key));
    if (
      !keys.length ||
      keys.length !== value.length ||
      keys.some((key) => (draft[key] === undefined) !== (list === 'omitted'))
    )
      return undefined;
    draft[list] = keys;
  }
  return draft;
}
