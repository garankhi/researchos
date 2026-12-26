import { unexplained } from './ranked-papers.js';
import { createHash } from 'node:crypto';
import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '@researchos/database';
import { fingerprint } from './assistant-evidence.js';
import { AssistantSearch } from './assistant-search.js';
import { AssistantStore } from './assistant-store.js';
import { ResearchDiscovery } from './research-discovery.js';
import { ResearchLibrary } from './research-library.js';
import type { CreateFromSelectionDto } from './research.dto.js';

// Derive an actor-scoped UUIDv8 so retries use the existing workspace primary
// key. A client-supplied request ID must never address someone else's workspace.
function workspaceId(actor: string, request: string) {
  const bytes = createHash('sha256')
    .update(
      ['research-selection', actor.toLowerCase(), request.toLowerCase()].join(
        '/',
      ),
    )
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  return bytes
    .toString('hex')
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

@Injectable()
export class ResearchSelection {
  constructor(
    private readonly db: PrismaService,
    private readonly store: AssistantStore,
    private readonly search: AssistantSearch,
    private readonly discovery: ResearchDiscovery,
    private readonly library: ResearchLibrary,
  ) {}

  async create(actor: string, body: CreateFromSelectionDto) {
    const { messageId, indices, title, requestId } = body;
    const saved = await this.store.snapshot(actor, messageId);
    if ('analytics' in saved || saved.pdf || saved.notice === 'changed')
      throw new ConflictException();
    const rows = await this.search.sources(actor, saved.plan);
    if (
      fingerprint(rows) !== saved.digest ||
      (saved.plan.scope === 'ranked' &&
        !unexplained(saved.plan) &&
        !(await this.discovery.present(actor, saved.plan, rows)))
    )
      throw new ConflictException();

    const pins = indices.map((position) => {
      const row = rows[position - 1];
      if (row?.kind !== 'OUTPUT' || !row.revision)
        throw new ConflictException();
      return { output_id: row.id, revision_id: row.revision };
    });
    const id = workspaceId(actor, requestId);
    return this.db.$transaction(async (tx) => {
      // The search may have taken time. Check the owner and current releases
      // again before saving anything, including on a retry after a lost reply.
      const origin = await tx.assistant_messages.findFirst({
        where: {
          id: messageId,
          role: 'assistant',
          status: 'complete',
          conversation: { owner_id: actor, archived: false },
        },
        select: { id: true },
      });
      if (!origin) throw new NotFoundException();
      const visible = await this.library.resolve(actor, pins, tx);
      if (
        visible.size !== pins.length ||
        pins.some((p) => !visible.get(p.output_id)?.fileId)
      )
        throw new ConflictException();

      const { count } = await tx.assistant_workspaces.createMany({
        data: [{ id, owner_id: actor, title }],
        skipDuplicates: true,
      });
      if (!count) {
        const existing = await tx.assistant_workspaces.findFirst({
          where: { id, owner_id: actor, title },
          select: {
            papers: {
              orderBy: { created_at: 'asc' },
              select: { output_id: true, revision_id: true },
            },
          },
        });
        if (
          existing?.papers.length !== pins.length ||
          pins.some(
            (p, i) =>
              p.output_id !== existing.papers[i].output_id ||
              p.revision_id !== existing.papers[i].revision_id,
          )
        )
          throw new ConflictException();
        return { id };
      }
      // The default now() is identical for all pins in this transaction.
      const start = Date.now() - pins.length;
      await tx.assistant_pins.createMany({
        data: pins.map((pin, i) => ({
          ...pin,
          workspace_id: id,
          created_at: new Date(start + i),
        })),
      });
      return { id };
    });
  }
}
