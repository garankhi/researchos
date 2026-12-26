import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { PrismaService, type Prisma } from '@researchos/database';
import { limits } from './assistant-limits.js';
import { AssistantPdf } from './assistant-pdf.js';
import { GatewayFailure } from './assistant-provider.js';
import { SystemLimitException } from './assistant-reservations.js';
import { ResearchDiscovery } from './research-discovery.js';
import { ResearchExport } from './research-export.js';
import { ResearchLibrary, type Release } from './research-library.js';
import { ResearchMeter, type ResearchModel } from './research-model.js';
import {
  extractFindings,
  synthesizeReview,
  type Finding,
} from './research-synthesis.js';
import {
  researchLimits,
  type CreateResearchRunDto,
  type DiscoverResearchDto,
  type ResearchRunDto,
  type ResearchWorkspaceDto,
  type ResearchSectionDto,
  type ResearchReferenceDto,
} from './research.dto.js';

type Row = Prisma.assistant_runsGetPayload<object>;
type State = {
  ids: string[];
  digest: string;
  processed: number;
  findings: Finding[];
  sections: ResearchSectionDto[];
  warning?: string;
};
function checkpoint(row: Row) {
  const s = row.state as unknown as State;
  if (
    !s ||
    !Array.isArray(s.ids) ||
    !Array.isArray(s.findings) ||
    !Array.isArray(s.sections) ||
    s.ids.length < researchLimits.minPapers ||
    s.ids.length > researchLimits.maxPapers ||
    new Set(s.ids).size !== s.ids.length ||
    !Number.isInteger(s.processed) ||
    s.processed < 0 ||
    s.processed > s.ids.length
  )
    throw new ConflictException();
  return s;
}
function encode(s: State): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(s)) as Prisma.InputJsonValue;
}
function fingerprint(ids: string[], visible: Map<string, Release>) {
  const keys = [];
  for (const id of ids) {
    const item = visible.get(id);
    if (!item?.fileId || !item.extraction || !item.stamp) return;
    keys.push([
      id,
      item.revision,
      item.title,
      item.year,
      item.authors,
      item.fileId,
      item.extraction,
      item.stamp,
    ]);
  }
  return createHash('sha256').update(JSON.stringify(keys)).digest('hex');
}
function stale(row: Row) {
  return (
    row.status === 'running' &&
    Date.now() - row.updated_at.getTime() >= researchLimits.leaseMs
  );
}
// Bibliography order follows first use. Multiple findings on one page share
// a reference. The model cannot set page numbers, file IDs or titles.
export function presentReview(
  row: Row,
  visible: Map<string, Release>,
): ResearchRunDto {
  const s = checkpoint(row);
  const changed =
    row.status === 'unavailable' || fingerprint(s.ids, visible) !== s.digest;
  const hidden = {
    id: row.id,
    locale: row.locale,
    question: row.question,
    total: s.ids.length,
    processed: s.processed,
    status: changed ? 'unavailable' : stale(row) ? 'failed' : row.status,
    sections: [],
    references: [],
    warning: changed ? 'changed' : s.warning,
  } satisfies ResearchRunDto;
  if (hidden.status !== 'complete') return hidden;
  const bibliography = new Map<string, number>();
  const references: ResearchReferenceDto[] = [];
  const sections = s.sections.map((section) => ({
    heading: section.heading,
    claims: section.claims.map((c) => {
      const refs = c.refs.map((ref) => {
        const finding = s.findings[ref - 1];
        const item = finding && visible.get(finding.outputId);
        if (
          !Number.isInteger(ref) ||
          !finding ||
          !item?.fileId ||
          !s.ids.includes(item.id) ||
          !item.pages.includes(finding.page)
        )
          throw new ConflictException();
        const key = item.id + '#' + finding.page;
        if (!bibliography.has(key)) {
          references.push({
            outputId: item.id,
            title: item.title,
            page: finding.page,
            year: item.year ?? undefined,
            authors: item.authors ?? undefined,
            fileId: item.fileId,
          });
          bibliography.set(key, references.length);
        }
        return bibliography.get(key)!;
      });
      if (!refs.length) throw new ConflictException();
      return { text: c.text, refs: [...new Set(refs)] };
    }),
  }));
  const count = new Set(references.map((r) => r.outputId)).size;
  if (count < researchLimits.minPapers) throw new ConflictException();
  return {
    ...hidden,
    sections,
    references,
    warning: count < s.ids.length ? 'incomplete' : undefined,
  };
}

@Injectable()
export class ResearchReviews {
  constructor(
    private readonly db: PrismaService,
    private readonly library: ResearchLibrary,
    private readonly meter: ResearchMeter,
    private readonly discovery: ResearchDiscovery,
    private readonly pdf: AssistantPdf,
    private readonly exporter: ResearchExport,
  ) {}
  async detail(actor: string, id: string): Promise<ResearchWorkspaceDto> {
    const { workspace, visible, runs } = await this.library.load(actor, id);
    return {
      ...workspace,
      minPapers: researchLimits.minPapers,
      maxPapers: researchLimits.maxPapers,
      runs: runs.map((r) => presentReview(r, visible)),
    };
  }
  async discover(actor: string, id: string, body: DiscoverResearchDto) {
    const authorize = async () => {
      await this.library.owned(actor, id);
    };
    await authorize();
    try {
      const result = await this.meter.stage(
        actor,
        body.requestId,
        false,
        authorize,
        (model, signal) =>
          this.discovery.discover(actor, body.question, model, signal),
      );
      await authorize();
      return result;
    } catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof GatewayFailure && error.reason === 'quota')
        throw new HttpException('Provider quota', 429);
      throw new ServiceUnavailableException();
    }
  }
  async createRun(actor: string, id: string, body: CreateResearchRunDto) {
    if (body.consent !== true) throw new BadRequestException();
    return this.db.$transaction(async (tx) => {
      await this.library.touch(actor, id, tx);
      const ids = body.outputIds;
      const pins = await tx.assistant_pins.findMany({
        where: { workspace_id: id, output_id: { in: ids } },
      });
      const visible = await this.library.resolve(actor, pins, tx);
      const digest = fingerprint(ids, visible);
      if (!digest || pins.length !== ids.length) throw new ConflictException();
      const state = encode({
        ids,
        digest,
        processed: 0,
        sections: [],
        findings: [],
      });
      const row = await tx.assistant_runs.upsert({
        where: {
          workspace_id_request_id: {
            workspace_id: id,
            request_id: body.requestId,
          },
        },
        create: {
          workspace_id: id,
          request_id: body.requestId,
          question: body.question,
          locale: body.locale,
          state,
        },
        update: {},
      });
      if (
        row.question !== body.question ||
        row.locale !== body.locale ||
        checkpoint(row).digest !== digest
      )
        throw new ConflictException();
      return presentReview(row, visible);
    });
  }
  private async load(actor: string, id: string, runId: string) {
    const row = await this.db.assistant_runs.findFirst({
      where: { id: runId, workspace_id: id, workspace: { owner_id: actor } },
    });
    if (!row) throw new NotFoundException();
    const state = checkpoint(row);
    const pins = await this.db.assistant_pins.findMany({
      where: {
        workspace_id: id,
        output_id: { in: state.ids },
        workspace: { owner_id: actor },
      },
    });
    const visible = await this.library.resolve(actor, pins);
    return { row, state, visible, view: presentReview(row, visible) };
  }
  async cancel(actor: string, id: string, runId: string) {
    await this.db.assistant_runs.updateMany({
      where: {
        id: runId,
        workspace_id: id,
        workspace: { owner_id: actor },
        status: { in: ['running', 'pending', 'failed'] },
      },
      data: {
        version: { increment: 1 },
        status: 'cancelled',
        updated_at: new Date(),
      },
    });
    return (await this.load(actor, id, runId)).view;
  }
  async advance(actor: string, id: string, runId: string) {
    const { row, state, visible, view } = await this.load(actor, id, runId);
    if (
      !['pending', 'failed'].includes(view.status) ||
      view.warning === 'insufficient'
    )
      return view;
    // Claim one stage using an optimistic lease. Never hold a transaction or a
    // connection during model I/O. A crashed client can resume from the last batch.
    const owned = {
      id: row.id,
      workspace_id: id,
      workspace: { owner_id: actor },
    };
    const locked = await this.db.assistant_runs.updateMany({
      where: { ...owned, version: row.version, status: row.status },
      data: {
        version: { increment: 1 },
        status: 'running',
        updated_at: new Date(),
      },
    });
    if (!locked.count) return (await this.load(actor, id, runId)).view;
    const token = row.version + 1;
    const authorize = async () => {
      const current = await this.load(actor, id, runId);
      if (current.row.version !== token || current.view.status !== 'running')
        throw new ConflictException();
    };
    let next: State = state;
    let status = 'failed';
    try {
      const result = await this.meter.stage(
        actor,
        randomUUID(),
        true,
        authorize,
        (model, signal) =>
          this.process(actor, row, state, visible, model, signal),
      );
      await authorize();
      next = result;
      status =
        next.warning === 'insufficient'
          ? 'failed'
          : next.sections.length
            ? 'complete'
            : 'pending';
    } catch (error) {
      const quota =
        (error instanceof GatewayFailure && error.reason === 'quota') ||
        (error instanceof HttpException && error.getStatus() === 429);
      const warning =
        error instanceof SystemLimitException
          ? 'system_limit'
          : error instanceof GatewayFailure && error.reason === 'busy'
            ? 'busy'
            : quota
              ? 'quota'
              : 'failed';
      next = { ...state, warning };
    }
    await this.db.assistant_runs.updateMany({
      where: { ...owned, status: 'running', version: token },
      data: {
        status,
        version: { increment: 1 },
        state: encode(next),
        updated_at: new Date(),
      },
    });
    return (await this.load(actor, id, runId)).view;
  }
  private async process(
    actor: string,
    row: Row,
    state: State,
    visible: Map<string, Release>,
    model: ResearchModel,
    signal: AbortSignal,
  ): Promise<State> {
    const { ids, processed, findings } = state;
    if (processed === ids.length) {
      const sections = await synthesizeReview(
        model,
        row.question,
        row.locale,
        findings,
        signal,
      );
      if (!sections.length) throw new GatewayFailure('invalid');
      return { ...state, sections, warning: undefined };
    }
    const batch = ids
      .slice(processed, processed + limits.pdfWorks)
      .map((id) => visible.get(id)!);
    const works = batch.map((p) => ({
      kind: 'OUTPUT',
      id: p.id,
      title: p.title,
      revision: p.revision,
      fileId: p.fileId ?? undefined,
      excerpt: '',
    }));
    const semantic = await this.pdf.semantic(
      actor,
      works,
      row.question,
      signal,
    );
    const rows = semantic?.rows.length
      ? semantic.rows
      : await this.pdf.passages(actor, works, row.question);
    const passages = rows.flatMap((r) => {
      const source = visible.get(r.id);
      if (
        !source ||
        source.fileId !== r.fileId ||
        source.extraction !== r.extraction ||
        !source.pages.includes(r.page)
      )
        return [];
      return [
        {
          outputId: r.id,
          title: r.title,
          page: r.page,
          text: r.text,
          year: source.year ?? undefined,
          ocr: r.ocr,
          partial: r.partial,
        },
      ];
    });
    if (!passages.length) throw new ConflictException();
    const added = await extractFindings(
      model,
      row.question,
      row.locale,
      passages,
      signal,
    );
    const all = [...findings, ...added];
    const done = processed + batch.length;
    // Replaying synthesis with the same one-paper checkpoint can never
    // produce a supported comparison. Stop before reserving another turn.
    const insufficient =
      done === ids.length &&
      new Set(all.map((f) => f.outputId)).size < researchLimits.minPapers;
    return {
      ...state,
      findings: all,
      processed: done,
      warning: insufficient ? 'insufficient' : undefined,
    };
  }
  async download(actor: string, id: string, runId: string, format: string) {
    if (format !== 'md' && format !== 'docx') throw new BadRequestException();
    const { row, view } = await this.load(actor, id, runId);
    if (view.status !== 'complete') throw new ConflictException();
    const data = await this.exporter.render(format, view, row.locale);
    const fresh = await this.load(actor, id, runId);
    if (fresh.view.status !== 'complete' || fresh.row.version !== row.version)
      throw new ConflictException();
    return data;
  }
}
