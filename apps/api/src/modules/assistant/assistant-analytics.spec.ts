import type { Prisma, PrismaService } from '@researchos/database';
import { describe, expect, it, vi } from 'vitest';
import { AssistantAnalytics } from './assistant-analytics.js';
import type { AnalyticsPlan } from './analytics-plan.js';

const base: AnalyticsPlan = {
  metric: 'papers',
  groupBy: 'none',
  keyword: null,
  fromYear: null,
  toYear: null,
  minimum: 1,
  limit: 10,
  activeProject: false,
  groupName: null,
  authorName: null,
};

async function query(plan: Partial<AnalyticsPlan>) {
  const execute = vi.fn();
  const result = { total: 0, groupCount: 0, rows: [], sources: [] };
  const read = vi.fn((_q: Prisma.Sql) => [result]);
  const tx = { $executeRaw: execute, $queryRaw: read };
  const db = {
    $transaction: (work: (client: typeof tx) => unknown) => work(tx),
  };
  const analytics = new AssistantAnalytics(db as unknown as PrismaService);
  expect(await analytics.run('actor', { ...base, ...plan })).toEqual(result);
  expect(execute.mock.calls[0][0]).toEqual(['SET TRANSACTION READ ONLY']);
  expect(execute.mock.calls[1]).toEqual([
    ["SELECT set_config('statement_timeout', ", ', true)'],
    '3000ms',
  ]);
  expect(read).toHaveBeenCalledTimes(1);
  return read.mock.calls[0][0];
}

describe('AssistantAnalytics', () => {
  it('counts the same published opportunities as the catalogue, including closed postings', async () => {
    const q = await query({ metric: 'opportunities', keyword: 'Mapping' });
    expect(q.text).toContain('FROM research_opportunities op');
    expect(q.text).toContain('reader.is_active');
    expect(q.text).toContain('op.archived_at IS NULL');
    expect(q.text).toContain("op.status <> 'DRAFT'");
    expect(q.text).toContain('op.published_at IS NOT NULL');
    expect(q.values).toEqual(
      expect.arrayContaining(['actor', '(^|[^0-9a-zß-ɏḁ-ỿ])Mapping']),
    );
  });
  it('binds literal text, identities, time range and limit separately from SQL', async () => {
    const keyword = "A%_x' OR TRUE";
    const q = await query({
      keyword,
      groupName: 'Test Lab',
      authorName: 'Test Person',
      fromYear: 2021,
      toYear: 2025,
      limit: 4,
    });
    expect(q.values).toEqual(
      expect.arrayContaining([
        'actor',
        String.raw`(^|[^0-9a-zß-ɏḁ-ỿ])A\%\_x\' OR TRUE`,
        'Test Lab',
        'Test Person',
        2021,
        2025,
        4,
      ]),
    );
    for (const value of [keyword, 'Test Lab', 'Test Person', '2021', '2025'])
      expect(q.text).not.toContain(value);
    expect(q.text).toContain('lower(e.body) ~ lower(');
    expect(q.text).toContain('lower(person.title), lower(person.full_name)');
    expect(q.text).toContain("l.status = 'ACCEPTED'");
    expect(q.text).toContain('o.current_release_id');
    expect(q.text).toContain('can_view_output(');
    expect(q.text).toContain("r.publication_status = 'PUBLISHED'");
    expect(q.text).toContain("r.output_type = 'ARTICLE'");
  });

  // The database test compares the results of a count and a list.
  it('matches a keyword on the fields that a list of papers matches', async () => {
    const byName = await query({ keyword: 'Nguyen An' });
    for (const field of ['authors', '"outputGroup"', 'venue', 'publisher'])
      expect(byName.text).toContain(`lower(e.${field}) ~`);
    expect(byName.text).toContain('e.year::text =');
    const byDoi = await query({ keyword: 'https://doi.org/10.1234/a.2023' });
    expect(byDoi.text).toContain('AND e.doi =');
    expect(byDoi.text).not.toContain('lower(e.title)');
    expect(byDoi.values).toContain('10.1234/a.2023');
    // Without a keyword nothing has to be joined for it.
    expect((await query({})).text).not.toContain('"outputGroup"');
  });

  it('counts distinct works after filtering author buckets, before pagination', async () => {
    const q = await query({
      metric: 'outputs',
      groupBy: 'author',
      activeProject: true,
      minimum: 3,
      limit: 1,
    });
    expect(q.text).not.toContain("r.output_type = 'ARTICLE'");
    expect(q.text).toContain('JOIN visible person');
    expect(q.text).toContain("p.status = 'IN_PROGRESS'");
    expect(q.text).toContain('pm.user_id = person.entity_id');
    expect(q.text).toContain('PARTITION BY ref, label');
    expect(q.text).toContain('count(DISTINCT id)::int FROM qualified');
    expect(q.text).toContain('count(*)::int FROM buckets');
    expect(q.text).toContain('FROM qualified ORDER BY id LIMIT $');
  });

  it('counts items without a lab in the total of a breakdown by lab', async () => {
    const grouped = await query({ groupBy: 'group' });
    expect(grouped.text).toContain('matching AS (');
    expect(grouped.text).toContain('AS ungrouped');
    // These ask only for the items that qualify.
    for (const plan of [
      { groupBy: 'none' },
      { groupBy: 'group', minimum: 2 },
      { groupBy: 'author', activeProject: true },
    ] as const)
      expect((await query(plan)).text).not.toContain('ungrouped');
  });

  it('requires reachable, non-cancelled projects and visible members', async () => {
    const q = await query({ metric: 'projects', groupBy: 'researcher' });
    expect(q.text).toContain("p.status <> 'CANCELLED'");
    expect(q.text).toContain('is_group_member(');
    expect(q.text).toContain('JOIN project_members a ON a.project_id = e.id');
    expect(q.text).toContain('person.entity_id = a.user_id');
  });

  it('uses record-specific community and container permissions', async () => {
    const q = await query({ metric: 'records' });
    expect(q.text).toContain('FROM research_records r');
    expect(q.text).toContain('r.owner_id = u.id');
    expect(q.text).toContain(
      "r.visibility = 'FPTU_COMMUNITY' AND is_researcher(u.id)",
    );
    expect(q.text).toContain('gm.group_id = r.group_id');
    expect(q.text).toContain('pm.project_id = r.project_id');
    expect(q.text).toContain(
      'p.id = r.project_id AND gm.user_id = u.id AND gm.archived_at IS NULL',
    );
  });
});
