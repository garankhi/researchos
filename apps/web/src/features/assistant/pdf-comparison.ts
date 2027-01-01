import type { AssistantEvidenceDto } from '@/lib/api/models';

type Claims = NonNullable<AssistantEvidenceDto['pdfClaims']>;
const aspects = ['method', 'data', 'results', 'limitations', 'other'] as const;
type Aspect = (typeof aspects)[number];
type Criterion = {
  aspect: Aspect;
  cells: Claims[];
  shared: { titles: string[]; claim: Claims[number] }[];
};

export function comparisonRows(
  sources: AssistantEvidenceDto['sources'],
  claims?: Claims,
  requested: readonly string[] = [],
) {
  if (!claims?.length) return;
  const papers = new Map<string, string>();
  for (const source of sources) {
    if (
      source.kind !== 'OUTPUT' ||
      !source.id ||
      !source.fileId ||
      !source.page ||
      !Number.isInteger(source.page) ||
      source.page < 1
    )
      return;
    if (!papers.has(source.id)) papers.set(source.id, source.title);
  }
  if (papers.size < 2 || papers.size > 3) return;
  const titles = [...papers.values()];
  const ids = [...papers.keys()];
  const criteria: Criterion[] = aspects.map((aspect) => ({
    aspect,
    cells: titles.map(() => []),
    shared: [],
  }));

  // Citation indices address passages, so two refs may belong to one paper.
  for (const claim of claims) {
    if (!claim.refs.length || !claim.text.trim()) return;
    const works = new Set<string>();
    for (const ref of claim.refs) {
      if (!Number.isInteger(ref) || ref < 1 || ref > sources.length) return;
      works.add(sources[ref - 1].id);
    }
    // Older snapshots have no aspect. Never infer one from the sentence.
    const row =
      criteria.find((item) => item.aspect === claim.aspect) ?? criteria.at(-1)!;
    const cited = ids.filter((id) => works.has(id));
    if (cited.length === 1) row.cells[ids.indexOf(cited[0])].push(claim);
    else row.shared.push({ titles: cited.map((id) => papers.get(id)!), claim });
  }
  return {
    titles,
    criteria: criteria.filter(
      (row) =>
        requested.includes(row.aspect) ||
        row.shared.length ||
        row.cells.some((cell) => cell.length),
    ),
  };
}
