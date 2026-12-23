import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, PrismaService } from '@researchos/database';
import type {
  AddResearchNoteDto,
  ResearchNoteDto,
  ResearchPaperDto,
} from './research.dto.js';

type Client = Prisma.TransactionClient;
type Pin = { output_id: string; revision_id: string };
export type Release = {
  id: string;
  revision: string;
  title: string;
  year: number | null;
  authors: string | null;
  fileId: string | null;
  extraction: string | null;
  stamp: string | null;
  pages: number[];
};
type Note = Prisma.assistant_notesGetPayload<object>;

const summary = { id: true, title: true, updated_at: true };
const toSummary = ({
  id,
  title,
  updated_at,
}: {
  id: string;
  title: string;
  updated_at: Date;
}) => ({ id, title, updatedAt: updated_at });
export function paper(id: string, item?: Release): ResearchPaperDto {
  return {
    id,
    title: item?.title ?? '',
    authors: item?.authors ?? undefined,
    year: item?.year ?? undefined,
    fileId: item?.fileId ?? undefined,
    pdfAvailable: !!item?.fileId,
    unavailable: !item,
  };
}
export function note(n: Note, visible: Map<string, Release>): ResearchNoteDto {
  const item = n.output_id ? visible.get(n.output_id) : undefined;
  const hidden =
    !!n.output_id &&
    (!item ||
      (n.page !== null &&
        (item.fileId !== n.file_id ||
          item.extraction !== n.extraction ||
          item.stamp !== n.stamp ||
          !item.pages.includes(n.page))));
  return {
    id: n.id,
    outputId: n.output_id ?? undefined,
    text: hidden ? '' : n.text,
    page: !hidden && n.page !== null ? n.page : undefined,
    unavailable: hidden,
  };
}

@Injectable()
export class ResearchLibrary {
  constructor(private readonly db: PrismaService) {}
  async list(actor: string) {
    return (
      await this.db.assistant_workspaces.findMany({
        where: { owner_id: actor },
        select: summary,
        orderBy: [{ updated_at: 'desc' }, { id: 'asc' }],
      })
    ).map(toSummary);
  }
  async create(actor: string, title: string) {
    return toSummary(
      await this.db.assistant_workspaces.create({
        data: { owner_id: actor, title },
        select: summary,
      }),
    );
  }
  async remove(actor: string, id: string) {
    const removed = await this.db.assistant_workspaces.deleteMany({
      where: { id, owner_id: actor },
    });
    if (!removed.count) throw new NotFoundException();
    return { id };
  }
  async owned(actor: string, id: string, db: Client = this.db) {
    const row = await db.assistant_workspaces.findFirst({
      where: { id, owner_id: actor },
      select: summary,
    });
    if (!row) throw new NotFoundException();
    return toSummary(row);
  }
  async touch(actor: string, id: string, db: Client) {
    if (
      !(
        await db.assistant_workspaces.updateMany({
          where: { id, owner_id: actor },
          data: { updated_at: new Date() },
        })
      ).count
    )
      throw new NotFoundException();
  }
  // Only current releases and individually readable files can participate. Compute
  // a content fingerprint per extraction so an in-place re-index also invalidates a report.
  private async releases(actor: string, ids: string[], db: Client) {
    if (!ids.length) return [];
    return db.$queryRaw<Release[]>(Prisma.sql`
   SELECT o.id,r.id AS revision,r.title,r.publication_year AS year, v.authors_text AS authors,
          pdf."fileId",pdf.extraction,pdf.stamp,coalesce(pdf.pages,ARRAY[]::int[]) AS pages
   FROM visible_search_index(${actor}::uuid) v
   JOIN research_outputs o ON o.id=v.entity_id
   JOIN output_revisions r ON r.id=o.current_release_id AND r.output_id=o.id AND v.revision_id=r.id
   LEFT JOIN LATERAL (
     SELECT f.id AS "fileId",e.id AS extraction, array_agg(DISTINCT c.page_number) AS pages,
       md5(string_agg(concat_ws(':',c.page_number,c.chunk_no,c.text_source,md5(c.content)),',' ORDER BY c.page_number,c.chunk_no)) AS stamp
     FROM output_revision_files rf JOIN output_files f ON f.id=rf.file_id AND f.output_id=o.id
     JOIN article_full_text_extractions e ON e.file_id=f.id
     JOIN article_full_text_chunks c ON c.extraction_id=e.id AND btrim(c.content)<>''
     WHERE rf.output_id=o.id AND rf.revision_id=r.id AND f.is_available AND f.mime_type='application/pdf'
     AND can_view_output_file(${actor}::uuid,f.id) AND e.status IN ('INDEXED','PARTIAL')
     GROUP BY f.id,e.id ORDER BY f.id LIMIT 1
   ) pdf ON true
   WHERE v.entity_type='OUTPUT' AND o.sharing_status='SHARED' AND r.released_at IS NOT NULL
     AND r.output_type='ARTICLE' AND r.publication_status='PUBLISHED' AND can_view_output(${actor}::uuid,o.id)
     AND o.id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})`);
  }
  async resolve(actor: string, pins: Pin[], db: Client = this.db) {
    const versions = new Map(pins.map((p) => [p.output_id, p.revision_id]));
    const releases = await this.releases(actor, [...versions.keys()], db);
    return new Map(
      releases
        .filter((r) => versions.get(r.id) === r.revision)
        .map((r) => [r.id, r]),
    );
  }
  async load(actor: string, id: string) {
    const row = await this.db.assistant_workspaces.findFirst({
      where: { id, owner_id: actor },
      include: {
        papers: { orderBy: { created_at: 'asc' } },
        notes: { orderBy: { created_at: 'desc' } },
        runs: { orderBy: { created_at: 'desc' } },
      },
    });
    if (!row) throw new NotFoundException();
    const visible = await this.resolve(actor, row.papers);
    return {
      workspace: {
        ...toSummary(row),
        papers: row.papers.map((p) =>
          paper(p.output_id, visible.get(p.output_id)),
        ),
        notes: row.notes.map((n) => note(n, visible)),
      },
      runs: row.runs,
      visible,
    };
  }
  async pin(actor: string, id: string, outputId: string) {
    return this.db.$transaction(async (db) => {
      await this.touch(actor, id, db);
      const [item] = await this.releases(actor, [outputId], db);
      if (!item) throw new NotFoundException();
      const row = await db.assistant_pins.upsert({
        where: {
          workspace_id_output_id: { workspace_id: id, output_id: outputId },
        },
        create: {
          workspace_id: id,
          output_id: outputId,
          revision_id: item.revision,
        },
        update: {},
      });
      if (row.revision_id !== item.revision) throw new ConflictException();
      return { id: outputId };
    });
  }
  async unpin(actor: string, id: string, outputId: string) {
    return this.db.$transaction(async (db) => {
      await this.touch(actor, id, db);
      if (
        !(
          await db.assistant_pins.deleteMany({
            where: { workspace_id: id, output_id: outputId },
          })
        ).count
      )
        throw new NotFoundException();
      // A later re-pin must not silently restore a report that the user detached.
      await db.assistant_runs.updateMany({
        where: {
          workspace_id: id,
          state: { path: ['ids'], array_contains: [outputId] },
        },
        data: { status: 'unavailable', version: { increment: 1 } },
      });
      return { id: outputId };
    });
  }
  async addNote(actor: string, id: string, body: AddResearchNoteDto) {
    return this.db.$transaction(async (db) => {
      await this.touch(actor, id, db);
      const { outputId, page, text } = body;
      let source: Release | undefined;
      if (outputId) {
        const pins = await db.assistant_pins.findMany({
          where: { workspace_id: id, output_id: outputId },
        });
        source = (await this.resolve(actor, pins, db)).get(outputId);
        if (!source) throw new NotFoundException();
      }
      if (page !== undefined && !source?.pages.includes(page))
        throw new BadRequestException();
      return db.assistant_notes.create({
        data: {
          workspace_id: id,
          output_id: outputId,
          text,
          page,
          file_id: page ? source?.fileId : null,
          extraction: page ? source?.extraction : null,
          stamp: page ? source?.stamp : null,
        },
        select: { id: true },
      });
    });
  }
  async changeNote(actor: string, id: string, noteId: string, text?: string) {
    return this.db.$transaction(async (db) => {
      await this.touch(actor, id, db);
      const where = { workspace_id: id, id: noteId };
      if (text !== undefined) {
        const current = await db.assistant_notes.findFirst({
          where,
          include: { paper: true },
        });
        if (!current) throw new NotFoundException();
        if (current.output_id) {
          const visible = await this.resolve(
            actor,
            current.paper ? [current.paper] : [],
            db,
          );
          if (note(current, visible).unavailable) throw new ConflictException();
        }
      }
      const result =
        text === undefined
          ? await db.assistant_notes.deleteMany({ where })
          : await db.assistant_notes.updateMany({ where, data: { text } });
      if (!result.count) throw new NotFoundException();
      return { id: noteId };
    });
  }
}
