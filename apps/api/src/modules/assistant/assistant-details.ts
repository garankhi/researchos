import { createHash } from 'node:crypto';
import { limits } from './assistant-limits.js';
import type { AssistantPdf } from './assistant-pdf.js';
import type { AssistantSearch, SearchSource } from './assistant-search.js';
import { redactSensitiveText } from './assistant-steps.js';

export type DetailEvidence = { indices: number[]; digest: string };
type Selection = { ref: number; row: SearchSource };

async function pdfAvailabilityMap(
  pdf: AssistantPdf | undefined,
  actor: string,
  works: SearchSource[],
): Promise<Map<string, { pageCount: number | null }>> {
  if (!pdf || !works.length) return new Map();
  if (typeof pdf.availableInfo === 'function')
    return pdf.availableInfo(actor, works);
  const ids = await pdf.available(actor, works);
  return new Map([...ids].map((id) => [id, { pageCount: null }]));
}

function withCitations<T extends { ref: number | undefined }>(items: T[]) {
  return items.flatMap((item) =>
    item.ref === undefined
      ? []
      : [{ ...item, ref: item.ref, citation: `[${item.ref}]` }],
  );
}

// Hash exactly the redacted projection the model saw, including nested items
// whose visibility can change independently of their parent.
export function detailEvidence(
  details: Map<number, object>,
): DetailEvidence | undefined {
  if (!details.size) return;
  const indices = [...details.keys()].sort((a, b) => a - b);
  const digest = createHash('sha256')
    .update(JSON.stringify(indices.map((ref) => details.get(ref))))
    .digest('hex');
  return { indices, digest };
}

type Reader = { actor: string; search: AssistantSearch; pdf?: AssistantPdf };

export async function readDetails(ctx: Reader, selected: Selection[]) {
  const kind = selected[0]?.row.kind;
  if (!kind || selected.some(({ row }) => row.kind !== kind)) return [];
  if (kind === 'OUTPUT') {
    const works = selected.map((s) => s.row);
    const [details, pdfInfo] = await Promise.all([
      ctx.search.outputDetails(ctx.actor, works),
      pdfAvailabilityMap(ctx.pdf, ctx.actor, works),
    ]);
    const refByKey = new Map(
      selected.map((s) => [`${s.row.id}:${s.row.revision}`, s.ref]),
    );
    return withCitations(
      details.map((d) => {
        const pdfMeta = pdfInfo.get(d.id);
        const pdfAvailable = Boolean(pdfMeta);
        return {
          ref: refByKey.get(`${d.id}:${d.revision}`),
          title: redactSensitiveText(d.title.slice(0, limits.titleChars)),
          abstract: d.abstract
            ? redactSensitiveText(
                d.abstract.slice(0, limits.detailAbstractChars),
              )
            : '',
          venue: d.venue ? redactSensitiveText(d.venue) : undefined,
          publisher: d.publisher ? redactSensitiveText(d.publisher) : undefined,
          doi: d.doi ?? undefined,
          year: d.year ?? undefined,
          outputType: d.outputType,
          publicationStatus: d.publicationStatus,
          authors: d.authors.map((a) => redactSensitiveText(a)),
          topics: d.topics.map((t) => redactSensitiveText(t)),
          outputGroup: d.outputGroup
            ? redactSensitiveText(d.outputGroup)
            : undefined,
          projectTitle: d.projectTitle
            ? redactSensitiveText(d.projectTitle)
            : undefined,
          pdfAvailable,
          ...(pdfAvailable && pdfMeta?.pageCount
            ? { pageCount: pdfMeta.pageCount }
            : {}),
        };
      }),
    );
  }
  const refById = new Map(selected.map((s) => [s.row.id, s.ref]));
  if (kind === 'GROUP') {
    const details = await ctx.search.groupDetails(
      ctx.actor,
      selected.map((s) => s.row),
    );
    return withCitations(
      details.map((g) => ({
        ref: refById.get(g.id),
        code: g.code ? redactSensitiveText(g.code) : undefined,
        name: redactSensitiveText(g.name),
        description: g.description
          ? redactSensitiveText(
              g.description.slice(0, limits.detailAbstractChars),
            )
          : undefined,
        directions: g.directions.map((d) => redactSensitiveText(d)),
        activeMemberCount: g.activeMemberCount,
        members: g.members.map(
          ({ name, leads }) =>
            redactSensitiveText(name) + (leads ? ' (leader)' : ''),
        ),
        opportunities: g.opportunities.map((op) => ({
          title: redactSensitiveText(op.title),
          status: op.status,
          expectedRole: op.expectedRole
            ? redactSensitiveText(op.expectedRole)
            : undefined,
          expertiseTags: op.expertiseTags.map((tag) =>
            redactSensitiveText(tag),
          ),
          deadline: op.deadline ?? undefined,
        })),
        visibleProjects: g.visibleProjects.map((p) => ({
          title: redactSensitiveText(p.title),
          status: p.status,
          description: p.description
            ? redactSensitiveText(p.description.slice(0, limits.excerptChars))
            : undefined,
        })),
      })),
    );
  }
  if (kind === 'PROJECT') {
    const details = await ctx.search.projectDetails(
      ctx.actor,
      selected.map((s) => s.row),
    );
    return withCitations(
      details.map((p) => ({
        ref: refById.get(p.id),
        title: redactSensitiveText(p.title),
        description: p.description
          ? redactSensitiveText(
              p.description.slice(0, limits.detailAbstractChars),
            )
          : undefined,
        status: p.status,
        lab: p.groupName ? redactSensitiveText(p.groupName) : undefined,
      })),
    );
  }
  if (kind === 'RESEARCH_RECORD') {
    const details = await ctx.search.recordDetails(
      ctx.actor,
      selected.map((s) => s.row),
    );
    const clip = (value: string | null) =>
      value
        ? redactSensitiveText(value.slice(0, limits.detailAbstractChars))
        : undefined;
    return withCitations(
      details.map((r) => ({
        ref: refById.get(r.id),
        title: redactSensitiveText(r.title.slice(0, limits.titleChars)),
        problemStatement: clip(r.problemStatement),
        researchQuestions: r.researchQuestions.map((q) =>
          redactSensitiveText(q),
        ),
        claim: clip(r.claim),
        methodology: clip(r.methodology),
        evidence: clip(r.evidence),
        finding: clip(r.finding),
        recordStatus: r.recordStatus,
        visibility: r.visibility,
      })),
    );
  }
  return [];
}

export async function verifyDetails(
  ctx: Reader,
  evidence: DetailEvidence,
  rows: SearchSource[],
) {
  const details = new Map<number, object>();
  const groups = new Map<string, Selection[]>();
  for (const ref of evidence.indices) {
    const row = rows[ref - 1];
    if (!row) return false;
    const group = groups.get(row.kind) ?? [];
    group.push({ ref, row });
    groups.set(row.kind, group);
  }
  for (const selected of groups.values()) {
    for (const item of await readDetails(ctx, selected))
      details.set(item.ref, item);
  }
  return (
    details.size === evidence.indices.length &&
    detailEvidence(details)?.digest === evidence.digest
  );
}
