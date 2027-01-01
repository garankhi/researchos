import type { Prisma, PrismaService } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { limits } from './assistant-limits.js';
import { AssistantList } from './assistant-list.js';
import type { ListPlan } from './list-plan.js';

const base: ListPlan = {
  entity: 'papers',
  keyword: null,
  fromYear: null,
  toYear: null,
  hasPdf: null,
  status: null,
  order: 'random',
  limit: 5,
  seed: 'replay-seed',
  offset: 0,
};

async function query(plan: Partial<ListPlan>, rows: object[] = []) {
  const execute = vi.fn();
  const read = vi.fn((_q: Prisma.Sql) => rows);
  const tx = { $executeRaw: execute, $queryRaw: read };
  const db = {
    $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  };
  const list = new AssistantList(db as unknown as PrismaService);
  const result = await list.sources('actor', { ...base, ...plan });
  expect(execute.mock.calls[0][0]).toEqual(['SET TRANSACTION READ ONLY']);
  expect(execute.mock.calls[1][1]).toBe(limits.sqlMs + 'ms');
  expect(read).toHaveBeenCalledTimes(1);
  return { result, q: read.mock.calls[0][0] };
}

describe('AssistantList', () => {
  it('samples only current visible published articles without synthetic keywords', async () => {
    const row = {
      id: 'paper',
      revision: 'release',
      title: 'Title',
      year: 2025,
      authors: 'Author',
      outputGroup: 'Group',
      excerpt: 'Abstract',
    };
    const { result, q } = await query({}, [row]);
    expect(result).toEqual([{ ...row, kind: 'OUTPUT' }]);
    expect(q.text).toContain('visible_search_index(');
    expect(q.text).toContain('r.id = o.current_release_id');
    expect(q.text).toContain('v.revision_id = r.id');
    expect(q.text).toContain("o.sharing_status = 'SHARED'");
    expect(q.text).toContain("r.publication_status = 'PUBLISHED'");
    expect(q.text).toContain("r.output_type = 'ARTICLE'");
    expect(q.text).toContain('r.released_at IS NOT NULL');
    expect(q.text).toContain('can_view_output(');
    expect(q.text).not.toMatch(/strpos|output_files|random\(\)/);
    expect(q.text).toMatch(/ORDER BY md5\(\$\d+::text \|\| id::text\), id/);
    expect(q.values.slice(-3)).toEqual([base.seed, 5, 0]);
    const next = await query({ offset: 5 });
    expect(next.q.text).toBe(q.text);
    expect(next.q.values.slice(-3)).toEqual([base.seed, 5, 5]);
  });

  it.each([true, false])(
    'uses readable nonempty files for hasPdf=%s',
    async (hasPdf) => {
      const { q } = await query({ hasPdf });
      expect(q.text).toContain('SELECT FROM output_revision_files rf');
      expect(q.text).toContain('rf.output_id = o.id AND rf.revision_id = r.id');
      expect(q.text).toContain(
        "f.is_available AND f.mime_type = 'application/pdf'",
      );
      expect(q.text).toContain('can_view_output_file(');
      expect(q.text).toContain("e.status IN ('INDEXED', 'PARTIAL')");
      expect(q.text).toContain("btrim(c.content) <> ''");
      expect(q.values).toContain(hasPdf);
    },
  );

  it('binds literal filters and sorts publication dates with undated releases last', async () => {
    const keyword = "50%_x' OR true";
    const { q } = await query({
      keyword,
      fromYear: 2019,
      toYear: 2026,
      order: 'newest',
    });
    // Matched from the start of a word, with every symbol taken literally.
    expect(q.values).toEqual(
      expect.arrayContaining([
        'actor',
        2019,
        2026,
        String.raw`(^|[^0-9a-zß-ɏḁ-ỿ])50\%\_x\' OR true`,
      ]),
    );
    expect(q.text).not.toContain(keyword);
    expect(q.text).toContain('lower(eligible.title) ~ lower(');
    expect(q.text).toContain('lower(eligible.body) ~ lower(');
    // “BERT” is a word of “PhoBERT”.
    expect(q.text).toContain('lower(regexp_replace(eligible.title, ');
    expect(q.text).toContain('ORDER BY year DESC NULLS LAST, stamp DESC, id');
    expect(q.text).not.toContain('md5(');
  });

  it('finds a word written without spaces anywhere in the text', async () => {
    const { q } = await query({ keyword: '学习' });
    expect(q.text).toContain('strpos(lower(eligible.title), lower(');
    expect(q.values).toContain('学习');
  });

  it('finds papers by a tagged topic in either language', async () => {
    const { q } = await query({ keyword: 'Bioacoustics' });
    expect(q.text).toContain('ot.revision_id = eligible.revision');
    expect(q.text).toContain('lower(t.name)');
    expect(q.text).toContain('lower(t.name_vi)');
  });

  it('lists only the records that the reader may open', async () => {
    const row = { id: 'record', title: 'Pilot', excerpt: '', year: 2024 };
    const { q, result } = await query({ entity: 'records' }, [row]);
    expect(result).toEqual([{ ...row, kind: 'RESEARCH_RECORD' }]);
    expect(q.text).toContain('r.owner_id = u.id');
    expect(q.text).toContain("r.visibility = 'RESEARCH_GROUP'");
    expect(q.text).toContain('is_researcher(u.id)');
  });

  it('requires active project access and filters by creation year and status', async () => {
    const row = { id: 'project', title: 'Project', excerpt: '', year: 2024 };
    const { q, result } = await query(
      {
        entity: 'projects',
        order: 'oldest',
        status: 'IN_PROGRESS',
        fromYear: 2024,
      },
      [row],
    );
    expect(result).toEqual([{ ...row, kind: 'PROJECT' }]);
    expect(q.text).toContain('visible_search_index(');
    expect(q.text).toContain(
      "p.archived_at IS NULL AND p.status <> 'CANCELLED'",
    );
    expect(q.text).toContain('is_group_member(');
    expect(q.text).toContain('pm.project_id = p.id AND pm.user_id =');
    expect(q.text).toContain("p.created_at AT TIME ZONE 'UTC'");
    expect(q.text).toMatch(/ORDER BY\s+stamp ASC, id/);
    expect(q.text).not.toContain('IN_PROGRESS');
    expect(q.values).toEqual(expect.arrayContaining(['IN_PROGRESS', 2024]));
  });

  it('binds release metadata within the visible paper set without changing source cards', async () => {
    const keyword = "Publisher %_ O'Brien";
    const { q } = await query({ keyword, hasPdf: true, fromYear: 2024 });
    expect(q.text).toContain('r.venue, r.publisher, o.doi');
    expect(q.text).toContain('r.id = o.current_release_id');
    expect(q.text).toContain('v.revision_id = r.id');
    expect(q.text).toContain('can_view_output_file(');
    expect(q.text).toContain('can_view_output(');
    for (const field of ['venue', 'publisher', 'authors', '"outputGroup"'])
      expect(q.text).toContain(`lower(eligible.${field}) ~ lower(`);
    expect(q.text).toContain('year::text = ');
    expect(q.values).toEqual(expect.arrayContaining([2024, true]));
    expect(q.text).not.toContain(keyword);
    expect(
      q.text.split('SELECT id, title, year,')[1].split('FROM eligible')[0],
    ).not.toMatch(/venue|publisher|doi/);
  });

  it.each([
    'DOI:10.1000/TEST',
    'https://doi.org/10.1000%2Ftest',
    '10.1000/test',
  ])(
    'looks up an exact DOI %s instead of matching an abstract that cites it',
    async (keyword) => {
      const { q } = await query({ keyword });
      expect(q.values).toContain('10.1000/test');
      expect(q.text).toMatch(/AND eligible\.doi = \$\d+/);
      expect(q.text).not.toContain(keyword);
      expect(q.text).not.toContain('strpos');
      expect(q.text).toContain('can_view_output(');
    },
  );

  it.each([
    ['.2025', true],
    ['10.1234/abc', false],
    ['v2.0 release', false],
    ['4.0', false],
    ['/access.2024', true],
    ['reef', false],
  ] as const)('finds papers by a part of a DOI: %s', async (keyword, part) => {
    const { q } = await query({ keyword });
    expect(q.text.includes('strpos(lower(eligible.doi)')).toBe(part);
  });

  it('labels the role and the expertise of an opportunity', async () => {
    const { q } = await query({ entity: 'opportunities' });
    expect(q.text).toContain("'Expected role: '");
    expect(q.text).toContain("'Required expertise: '");
    expect(q.text).toMatch(/left\(coalesce\(summary/);
  });

  it.each(['projects', 'groups', 'opportunities'] as const)(
    'keeps %s keyword search independent of paper metadata',
    async (entity) => {
      const { q } = await query({ entity, keyword: '10.1000/test' });
      expect(q.text).toContain('lower(title) ~ lower(');
      expect(q.text).not.toMatch(/venue|publisher|doi|research_outputs/);
    },
  );

  it.each(['OPEN', 'FILLED', 'CLOSED'] as const)(
    'selects published %s opportunities for active readers outside the open-only index',
    async (status) => {
      const { q } = await query({ entity: 'opportunities', status });
      expect(q.text).toContain('FROM research_opportunities op');
      expect(q.text).toContain('reader.is_active');
      expect(q.text).toContain('op.archived_at IS NULL');
      expect(q.text).toContain("op.status <> 'DRAFT'");
      expect(q.text).toContain('op.published_at IS NOT NULL');
      expect(q.text).not.toMatch(
        /visible_search_index|can_manage_opportunity|opportunity_applications/,
      );
      expect(q.text).toContain('g.is_active AND g.archived_at IS NULL');
      expect(q.values).toEqual(expect.arrayContaining(['actor', status]));
      expect(q.text).not.toContain(status);
    },
  );

  it('lists visible active groups and published opportunities with status binding', async () => {
    const groupRow = {
      id: 'group-1',
      title: 'Vision Lab',
      excerpt: 'Surface defects',
      year: 2025,
    };
    const groups = await query(
      { entity: 'groups', order: 'newest', limit: 20 },
      [groupRow],
    );
    expect(groups.result).toEqual([{ ...groupRow, kind: 'GROUP' }]);
    expect(groups.q.text).toContain('visible_search_index(');
    expect(groups.q.text).toContain("v.entity_type = 'GROUP'");
    expect(groups.q.text).toContain('g.is_active AND g.archived_at IS NULL');
    expect(groups.q.text).toContain('group_directions');

    const oppRow = {
      id: 'opp-1',
      title: 'Co-author wanted',
      excerpt: 'Vision Lab · OPEN',
      year: 2026,
      outputGroup: 'Vision Lab',
    };
    const opps = await query(
      { entity: 'opportunities', order: 'newest', status: 'OPEN', limit: 20 },
      [oppRow],
    );
    expect(opps.result).toEqual([{ ...oppRow, kind: 'OPPORTUNITY' }]);
    expect(opps.q.text).toContain('FROM research_opportunities op');
    expect(opps.q.text).toContain("op.status <> 'DRAFT'");
    expect(opps.q.text).not.toContain("'OPEN'");
    expect(opps.q.values).toContain('OPEN');
  });
});
