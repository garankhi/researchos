// Run against a local Next build. Only the browser sees these synthetic API fixtures.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] ?? 3419);
const browser = await chromium.launch();
try {
  const quote = 'Synthetic evidence from the fourth page';
  const text = quote.replace(/\s/g, '').toLowerCase();
  const checksum = [...text].reduce(
    (sum, c) => (Math.imul(sum, 31) + c.charCodeAt(0)) >>> 0,
    0,
  );
  const highlight = [
    text.length,
    createHash('sha256').update(text).digest('hex'),
    checksum,
  ].join(':');
  const print = await browser.newPage();
  await print.setContent(
    '<p style="break-after:page">Cover</p>'.repeat(3) +
      '<p>Study findings. ' +
      quote +
      '.</p>',
  );
  const pdfBytes = await print.pdf();
  await print.close();
  for (const width of [1366, 390]) {
    const colorScheme = width === 1366 ? 'light' : 'dark';
    const p = await browser.newPage({
      viewport: { width, height: 800 },
      colorScheme,
      locale: 'en-US',
    });
    p.setDefaultTimeout(8000);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    const me = {
      id: randomUUID(),
      email: 'reader@example.invalid',
      fullName: 'Sample Reader',
      roles: ['RESEARCHER'],
      userType: 'FACULTY',
      onboardingCompleted: true,
      profileConfirmed: true,
      mustChangePassword: false,
      academicRank: 'NONE',
      academicDegree: 'NONE',
    };
    const rows = [],
      messages = [];
    let signedIn = false;
    let blockedReason;
    let cooldown;
    let nextRejection;
    let visible = true;
    const sourceId = randomUUID();
    const sourceRow = {
      id: sourceId,
      kind: 'PROJECT',
      title: 'Solar pilot',
      excerpt: 'Synthetic evidence',
    };
    let notice;
    let pdfWorks = 1;
    let partialAnswer = false;
    const papers = ['Methods A', 'Methods B', 'Methods C', 'Metadata only'].map(
      (title) => ({
        id: randomUUID(),
        kind: 'OUTPUT',
        title,
        excerpt: 'Synthetic paper',
        fileId: randomUUID(),
      }),
    );
    const paperPrompt = 'Find papers on solar cells';
    const listPrompt = 'Tìm random 5 bài báo trong hệ thống';
    const reuseListPrompt = 'Summarize this page.';
    const morePrompt = 'Show 5 more results with the same filters and order.';
    const morePromptVi = 'Xem thêm 5 kết quả với cùng bộ lọc và thứ tự.';
    const lists = new Map();
    const listItems = Array.from({ length: 6 }, (_, index) => ({
      id: randomUUID(),
      kind: 'OUTPUT',
      title: 'Sample article ' + (index + 1),
      excerpt: 'Synthetic publication',
      pdfAvailable: index === 0,
    }));
    const statsPrompt = 'Count projects about solar by researcher';
    const analytics = {
      total: 12,
      groupCount: 4,
      metric: 'projects',
      groupBy: 'researcher',
      keyword: 'solar',
      minimum: 1,
      limit: 2,
      activeProject: false,
      rows: [
        {
          label: 'Researcher Example',
          count: 9,
          kind: 'RESEARCHER',
          id: me.id,
        },
        { label: 'Researcher Two', count: 6 },
      ],
    };
    const root = '/assistant/conversations';
    const headers = {
      'access-control-allow-origin': origin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'access-control-allow-headers': 'Content-Type',
    };
    await p
      .context()
      .addCookies([{ name: 'NEXT_LOCALE', value: 'en', url: origin }]);
    await p.route('**/*', async (route) => {
      const request = route.request(),
        url = new URL(request.url()),
        method = request.method(),
        path = url.pathname;
      if (url.origin === origin && method === 'GET' && !path.startsWith(root))
        return route.continue();
      if (!['xhr', 'fetch'].includes(request.resourceType()))
        return route.abort();
      if (method === 'OPTIONS') return route.fulfill({ headers, status: 204 });
      const json = (data, status = 200) =>
        route.fulfill({
          status,
          headers,
          json: { success: status === 200, data, message: '' },
        });
      if (path === '/me') return signedIn ? json(me) : json(null, 401);
      if (path === '/assistant/usage')
        return json({
          inputTokens: 20,
          outputTokens: 5,
          unknownCalls: 1,
          unpricedCalls: 2,
          estimatedUsd: 0.0000045,
          costAlertUsd: 0.000004,
          costAlertReached: true,
          gatewayRetryAfterSeconds: cooldown,
          enabled: !blockedReason,
          blockedReason,
          monthlyLimit: 25,
          monthlyUsed: blockedReason === 'monthly_limit' ? 25 : 4,
          mode: 'gateway',
          pdfWorks,
        });
      if (path.startsWith('/output-files/') && path.endsWith('/download'))
        return route.fulfill({
          headers,
          contentType: 'application/octet-stream',
          body: pdfBytes,
        });
      if (
        path.endsWith('/evidence') &&
        messages.some((m) => m.pdf && path.includes(m.id))
      )
        return json({
          pdf: true,
          pdfAspects: ['method', 'results', 'limitations'],
          pdfClaims:
            notice || partialAnswer
              ? undefined
              : [
                  { aspect: 'method', text: 'A uses sensors', refs: [1] },
                  { aspect: 'method', text: 'B uses interviews', refs: [3] },
                  { aspect: 'method', text: 'C uses field surveys', refs: [4] },
                  { aspect: 'results', text: 'Shared finding', refs: [2, 3] },
                ],
          partialAnswer,
          sources: notice
            ? []
            : partialAnswer
              ? [{ ...papers[0], page: 4 }]
              : [
                  {
                    ...papers[0],
                    page: 4,
                    partial: true,
                    highlights: [highlight],
                  },
                  { ...papers[0], page: 6, ocr: true },
                  { ...papers[1], page: 8 },
                  { ...papers[2], page: 2 },
                ],
          answer: partialAnswer
            ? 'Verified finding [1]'
            : 'Comparison [1] [3] [4]',
          notice,
        });
      if (
        path.endsWith('/evidence') &&
        messages.some(
          (m) => m.searchScope === 'research' && path.includes(m.id),
        )
      )
        return json({
          answer: 'Paper matches [1]',
          sources: papers.map(({ id, title, kind, excerpt }, index) => ({
            pdfAvailable: index < 3,
            id,
            title,
            kind,
            excerpt,
          })),
        });
      if (path.endsWith('/sources')) return json(visible ? [sourceRow] : []);
      if (
        path.endsWith('/evidence') &&
        messages.some((m) => m.analytics && path.includes(m.id))
      )
        return json({
          analytics,
          sources: analytics.total ? [sourceRow] : [],
          notice,
          answer: '',
        });
      if (path.endsWith('/evidence') && lists.has(path.split('/').at(-2))) {
        const { listing, reuse } = lists.get(path.split('/').at(-2));
        const sources = visible
          ? listItems.slice(listing.offset, listing.offset + listing.limit)
          : [];
        return json({
          listing,
          sources,
          answer: visible && reuse ? 'List summary [1]' : '',
          notice: visible ? (sources.length ? undefined : 'empty') : 'changed',
        });
      }
      if (path.endsWith('/evidence'))
        return json({
          sources: [sourceRow],
          notice,
          answer:
            '**Checked summary** [1]\n\n|Study|Year|\n|---|---|\n|Pilot [1]|2026|\n\n[unsafe](https://invalid.example/) ![tracking](https://invalid.example/pixel) <img src="https://invalid.example/test">',
        });
      if (path === root) {
        if (method === 'POST') {
          const row = {
            id: randomUUID(),
            title: request.postDataJSON().title,
            archived: false,
            updatedAt: new Date().toISOString(),
          };
          rows.push(row);
          return json(row);
        }
        return json(rows);
      }
      if (path.startsWith(root + '/')) {
        const row = rows[0];
        if (method === 'PATCH') {
          Object.assign(row, request.postDataJSON());
          return json(row);
        }
        if (method === 'DELETE') {
          rows.pop();
          messages.length = 0;
          lists.clear();
          return json({ id: row.id });
        }
        if (method === 'GET') return json(messages);
        if (nextRejection) {
          const { status, reason } = nextRejection;
          nextRejection = undefined;
          blockedReason = reason;
          return json(null, status);
        }
        const { content: raw, retryOf, requestId } = request.postDataJSON();
        if (raw === 'Sample prompt') cooldown = 1;
        const next = raw?.startsWith('/more ');
        const content = next
          ? raw.slice(('/more ' + messages.at(-1).id + ' ').length)
          : raw;
        if (next) {
          assert.ok(lists.has(messages.at(-1).id));
          assert.equal(raw, '/more ' + messages.at(-1).id + ' ' + content);
          assert.ok([morePrompt, morePromptVi].includes(content));
        }
        assert.ok(requestId);
        if (retryOf) assert.equal(retryOf, messages.at(-1).id);
        else
          messages.push({
            id: randomUUID(),
            role: 'user',
            status: 'complete',
            content,
            replyToId: null,
            createdAt: new Date().toISOString(),
          });
        const stats = content === statsPrompt;
        const more = next;
        const reuse = content?.endsWith(reuseListPrompt);
        const list =
          content === '/search ' + listPrompt ||
          content === listPrompt ||
          more ||
          reuse;
        const pdf = content?.startsWith('/pdf ');
        const research = pdf || content === paperPrompt;
        const evidence =
          list ||
          stats ||
          research ||
          content === 'Which projects study solar energy?';
        const search = content?.startsWith('/search ') || evidence;
        const answer = {
          id: randomUUID(),
          role: 'assistant',
          status: retryOf || search ? 'complete' : 'failed',
          content: list
            ? ''
            : stats
              ? content
              : search
                ? 'solar'
                : retryOf
                  ? 'Completed response'
                  : 'Partial response',
          analytics: stats,
          pdf,
          searchScope: list
            ? 'list'
            : stats
              ? 'analytics'
              : research
                ? 'research'
                : search
                  ? 'project'
                  : undefined,
          evidence,
          replyToId: search ? messages.at(-1).id : messages[0].id,
          createdAt: new Date().toISOString(),
        };
        messages.push(answer);
        if (list)
          lists.set(answer.id, {
            reuse,
            listing: {
              entity: 'papers',
              order: 'random',
              limit: 5,
              offset: more || reuse ? 5 : 0,
            },
          });
        const messageId = answer.id;
        const body = [
          { type: 'start', messageId },
          { type: 'phase', phase: 'thinking' },
          ...(search
            ? [
                { type: 'phase', phase: 'searching' },
                ...(pdf ? [{ type: 'phase', phase: 'reading' }] : []),
                {
                  type: 'phase',
                  phase: stats ? 'calculating' : 'synthesizing',
                },
              ]
            : []),
          ...(pdf ? [{ type: 'phase', phase: 'verifying' }] : []),
          { type: 'delta', text: answer.content },
          retryOf || search
            ? { type: 'done', messageId }
            : {
                type: 'error',
                code:
                  content === 'Gateway unavailable'
                    ? 'assistant_unavailable'
                    : content === 'Gateway busy'
                      ? 'assistant_busy'
                      : 'assistant_quota',
              },
        ]
          .map((event) => 'data: ' + JSON.stringify(event) + '\n\n')
          .join('');
        return route.fulfill({
          headers,
          contentType: 'text/event-stream',
          body,
        });
      }
      return json([]);
    });
    const open = () => p.goto(origin + '/assistant');
    const button = (name) => p.getByRole('button', { name, exact: true });
    try {
      await open();
      await p
        .getByRole('main')
        .getByRole('link', { name: /Sign in/i })
        .first()
        .waitFor();
      signedIn = true;
      await p.reload();
      await button('New conversation').last().click();
      await p.locator('html.' + colorScheme + '[lang=en]').waitFor();
      for (const [status, reason, expected] of [
        [403, 'pilot', /pilot participants only/],
        [429, 'monthly_limit', /reached your monthly request limit/],
        [
          429,
          'system_limit',
          /ResearchOS has reached its monthly request limit/,
        ],
      ]) {
        nextRejection = { status, reason };
        await p.getByRole('textbox').fill('Access changed');
        await p.getByRole('textbox').press('Enter');
        await p.getByText(expected).waitFor();
        assert.equal(await p.getByRole('textbox').count(), 0);
        assert.equal(messages.length, 0);
        blockedReason = undefined;
        await button('Check access again').click();
        await p.getByRole('textbox').waitFor();
      }
      if (width === 1366) {
        await p
          .getByText('Requests this month (UTC) · 4 / 25')
          .first()
          .waitFor();
        await p.getByText('Partial estimate · 0.0000045 USD').first().waitFor();
        await p.getByText('2 requests have no price').first().waitFor();
        await p.getByText('1 request has incomplete usage').first().waitFor();
      }
      await p.getByText(/0.000004 USD alert threshold/).waitFor();
      await p.getByText(/estimate excludes requests/).waitFor();
      await p.getByRole('textbox').fill('Sample prompt');
      await p.getByRole('textbox').press('Enter');
      await p.getByText(/AI quota reached. Try again/).waitFor();
      const advisory = p.getByText(/check again in 1 second/);
      await advisory.waitFor();
      assert.ok(await button('Search ResearchOS').isEnabled());
      cooldown = undefined;
      await advisory.waitFor({ state: 'hidden' });
      assert.equal(messages.length, 2);
      await button('Retry').click();
      await p.getByText('Completed response').waitFor();
      assert.equal(messages.length, 3);
      await p.getByRole('textbox').fill('Gateway busy');
      await p.getByRole('textbox').press('Enter');
      await p.getByText(/AI is busy.*Search ResearchOS/).waitFor();
      await p.getByRole('textbox').fill('Gateway unavailable');
      await p.getByRole('textbox').press('Enter');
      await p
        .getByText(
          /AI is unavailable.*turn on Search ResearchOS and enter keywords only/,
        )
        .waitFor();
      assert.equal(messages.at(-1).status, 'failed');
      await p.reload();
      await p.getByText('Completed response').waitFor();
      const question = 'Which projects study solar energy?';
      await p.getByRole('textbox').fill(question);
      await p.getByRole('textbox').press('Enter');
      const summary = p.getByText('Checked summary', { exact: true });
      await summary.waitFor();
      assert.equal(messages.at(-2).content, question);
      const citation = p.getByRole('link', {
        name: '[1] Solar pilot',
        exact: true,
      });
      assert.equal(await citation.count(), 2);
      assert.ok(
        (await citation.first().getAttribute('href')).endsWith(
          '/projects/' + sourceId,
        ),
      );
      await p.getByRole('cell', { name: '2026' }).waitFor();
      assert.equal(
        await p
          .locator('[href*="invalid.example"],[src*="invalid.example"]')
          .count(),
        0,
      );
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      notice = 'changed';
      await p.reload();
      await p.getByText(/A source changed/).waitFor();
      assert.equal(await summary.count(), 0);
      assert.equal(await citation.count(), 0);
      notice = 'quota';
      await p.reload();
      await p.getByText(/AI quota reached. Showing keyword results/).waitFor();
      await p.getByRole('link', { name: 'Solar pilot', exact: true }).waitFor();
      assert.equal(await summary.count(), 0);
      await button('Hide answer and sources').click();
      await button('Search ResearchOS').click();
      await p.getByRole('textbox').fill('solar panels');
      await p.getByRole('textbox').press('Enter');
      const source = p.getByRole('link', { name: 'Solar pilot', exact: true });
      await source.waitFor();
      assert.ok(
        (await source.getAttribute('href')).endsWith('/projects/' + sourceId),
      );
      assert.equal(messages.at(-2).content, '/search solar panels');
      visible = false;
      await p.reload();
      await p.getByText(/No visible matches/).waitFor();
      assert.equal(await source.count(), 0);
      notice = undefined;
      await p.getByRole('textbox').fill(statsPrompt);
      await p.getByRole('textbox').press('Enter');
      const report = p.getByRole('region', { name: 'ResearchOS statistics' });
      await report.getByText('12', { exact: true }).waitFor();
      await report.getByText(/Showing 2 of 4/).waitFor();
      assert.equal(
        await p
          .getByText(/ResearchOS calculated these results locally/)
          .count(),
        0,
      );
      await p.getByText(/Examples from the results/).waitFor();
      assert.ok(
        (
          await report
            .getByRole('link', { name: 'Researcher Example' })
            .getAttribute('href')
        ).endsWith('/profile/' + me.id),
      );
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.argv.includes('--screenshots')) {
        await report.screenshot({
          path: join(tmpdir(), 'researchos-phase3-' + width + '.png'),
        });
      }
      notice = 'changed';
      await p.reload();
      await p.getByText(/A source changed/).waitFor();
      assert.equal(await report.count(), 0);
      notice = 'unsupported';
      await p.reload();
      await p.getByText(/can’t apply all the conditions/).waitFor();
      assert.equal(await report.count(), 0);
      notice = undefined;
      Object.assign(analytics, { total: 0, groupCount: 0, rows: [] });
      await p.reload();
      await report.getByText(/No matches in your current view/).waitFor();
      assert.equal(await report.getByRole('link').count(), 0);
      visible = true;
      await button('Search ResearchOS').click();
      await p.getByRole('textbox').fill(listPrompt);
      await p.getByRole('textbox').press('Enter');
      const list = p.getByRole('region', { name: '5 papers' });
      await list.getByText('Random selection').waitFor();
      assert.equal(messages.at(-2).content, '/search ' + listPrompt);
      await p.getByText('Results in ResearchOS', { exact: true }).waitFor();
      assert.equal(await list.getByRole('link').count(), 5);
      assert.equal(await p.getByText(/Search terms “(bài báo)?”/).count(), 0);
      await list.getByRole('button', { name: 'Select PDF [1]' }).click();
      assert.equal(await button('Show 5 more').count(), 0);
      await button('Clear selection').click();
      await p.getByRole('textbox').fill('Draft question');
      await button('Show 5 more').click();
      const nextList = p.getByRole('region', { name: '1 paper', exact: true });
      await nextList.getByRole('link', { name: 'Sample article 6' }).waitFor();
      assert.equal(messages.at(-2).content, morePrompt);
      assert.equal(await p.getByRole('textbox').inputValue(), 'Draft question');
      await nextList.getByText(/No more results/).waitFor();
      await p.getByRole('textbox').fill(reuseListPrompt);
      await p.getByRole('textbox').press('Enter');
      await p.getByText(/List summary/).waitFor();
      assert.equal(await button('Show 5 more').count(), 0);
      visible = false;
      await p.reload();
      await p.getByText(/A source changed/).waitFor();
      assert.equal(await p.getByText(/List summary/).count(), 0);
      assert.equal(
        await p.getByRole('link', { name: /Sample article/ }).count(),
        0,
      );
      assert.equal(await button('Show 5 more').count(), 0);
      assert.equal(await button('Select PDF [1]').count(), 0);
      await p.getByRole('textbox').fill(paperPrompt);
      await p.getByRole('textbox').press('Enter');
      await p.getByText(/Select one accessible, indexed PDF/).waitFor();
      await button('Select PDF [1]').click();
      assert.equal(await button('Select PDF [2]').isDisabled(), true);
      pdfWorks = 2;
      await p.reload();
      await p.getByText(/Select up to 2 accessible, indexed PDFs/).waitFor();
      await button('Select PDF [1]').click();
      assert.equal(await button('Select PDF [4]').count(), 0);
      const originId = messages.at(-1).id;
      await p
        .getByText(/selected PDF passages go to the AI model via OmniRoute/)
        .waitFor();
      await button('Select PDF [2]').click();
      assert.equal(await button('Select PDF [3]').isDisabled(), true);
      await button('Remove PDF [2]').click();
      await button('Clear selection').click();
      pdfWorks = 3;
      await p.reload();
      await p.getByText(/Select up to 3 accessible, indexed PDFs/).waitFor();
      await button('Select PDF [1]').click();
      await button('Select PDF [2]').click();
      await button('Select PDF [3]').click();
      await p.getByRole('textbox').fill('Compare methods');
      await p.getByRole('textbox').press('Enter');
      await p.getByText(/Based on selected passages/).waitFor();
      assert.equal(
        messages.at(-2).content,
        '/pdf ' + originId + ' [1] [2] [3] Compare methods',
      );
      assert.ok(!(await p.locator('body').innerText()).includes(originId));
      await button('Remove PDF [1]').waitFor();
      const comparison = p.getByRole('table', {
        name: 'Comparison of findings',
      });
      const sharedFinding = comparison
        .getByRole('cell')
        .getByText(/Shared finding\b/);
      await sharedFinding.waitFor();
      assert.equal(await sharedFinding.count(), 1);
      const methods = comparison.getByRole('row').filter({
        has: p.getByRole('rowheader', { name: 'Methods', exact: true }),
      });
      assert.equal(await methods.getByRole('cell').count(), 3);
      await methods
        .getByRole('cell')
        .nth(2)
        .getByRole('button', { name: '[4] Page 2 Methods C', exact: true })
        .waitFor();
      const subset = comparison
        .getByRole('row')
        .filter({ hasText: 'Shared finding' });
      assert.match(await subset.innerText(), /Methods A.*Methods B/);
      assert.doesNotMatch(await subset.innerText(), /Methods C/);
      const missing = comparison
        .getByRole('row')
        .filter({ has: p.getByRole('rowheader', { name: 'Limitations' }) });
      assert.equal(
        await missing.getByText('No verified finding for this paper.').count(),
        3,
      );
      assert.equal(await missing.getByRole('button').count(), 0);
      assert.ok(
        await comparison.evaluate(
          (table) => table.scrollWidth <= table.clientWidth,
        ),
      );
      if (process.argv.includes('--screenshots'))
        await comparison.screenshot({
          path: join(tmpdir(), 'researchos-comparison-' + width + '.png'),
        });
      await p.getByText(/Partially indexed/).waitFor();
      await p.getByText(/OCR text/).waitFor();
      await button('[1] Page 4 Methods A').click();
      const viewer = p.getByRole('dialog');
      await viewer
        .getByText('Cited text highlighted')
        .waitFor({ timeout: 20000 });
      assert.equal(
        (await viewer.locator('mark').allTextContents())
          .join('')
          .replace(/\s/g, ''),
        quote.replace(/\s/g, ''),
      );
      await viewer.locator('mark').first().waitFor({ state: 'visible' });
      if (process.argv.includes('--screenshots'))
        await p.screenshot({
          path: join(tmpdir(), 'researchos-highlight-' + width + '.png'),
        });
      await viewer.getByText('View full PDF').click();
      await viewer
        .locator('iframe[src$="#page=4"]')
        .waitFor({ state: 'attached' });
      await viewer.getByRole('button', { name: 'Close', exact: true }).click();
      await viewer.waitFor({ state: 'hidden' });
      await button('[2] Page 6 Methods A').click();
      await viewer
        .locator('iframe[src$="#page=6"]')
        .waitFor({ state: 'attached' });
      assert.equal(await viewer.locator('mark').count(), 0);
      await viewer.getByRole('button', { name: 'Close', exact: true }).click();
      await viewer.waitFor({ state: 'hidden' });
      await p.getByRole('textbox').fill('What limitations did they report?');
      await p.getByRole('textbox').press('Enter');
      await p
        .getByText('What limitations did they report?', { exact: false })
        .last()
        .waitFor();
      await button('Clear selection').click();
      assert.equal(
        messages.at(-2).content,
        '/pdf ' + originId + ' [1] [2] [3] What limitations did they report?',
      );
      await button('Select PDF [1]').waitFor();
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.argv.includes('--screenshots'))
        await p.screenshot({
          path: join(tmpdir(), 'researchos-phase4-' + width + '.png'),
        });
      partialAnswer = true;
      await p.reload();
      await p.getByText(/Only findings with verified citations/).waitFor();
      await p.getByText(/Verified finding/).waitFor();
      await button('[1] Page 4 Methods A').waitFor();
      assert.equal(await button('[3] Page 8 Methods B').count(), 0);
      assert.equal(await p.getByText(/Comparison/).count(), 0);
      partialAnswer = false;
      notice = 'invalid';
      await p.reload();
      await p.getByText(/The PDF citations could not be verified/).waitFor();
      assert.equal(await p.getByText(/Verified finding/).count(), 0);
      notice = 'pdfInsufficient';
      await p.reload();
      await p
        .getByText(/The selected passages do not provide enough evidence/)
        .waitFor();
      notice = 'pdfUnavailable';
      await p.reload();
      await p.getByText(/The selected PDFs could not be analyzed/).waitFor();
      assert.equal(await p.getByText(/Based on selected passages/).count(), 0);
      notice = 'changed';
      await p.reload();
      await p.getByText(/A source changed/).waitFor();
      assert.equal(await button('[1] Page 4 Methods A').count(), 0);
      const menu = async (name) => {
        await button('Conversation options').click();
        await p.getByRole('menuitem', { name, exact: true }).click();
      };
      await menu('Rename');
      await p.getByRole('dialog').getByRole('textbox').fill('Solar study');
      await button('Rename').click();
      await p.getByRole('heading', { name: 'Solar study' }).waitFor();
      if (process.argv.includes('--screenshots')) {
        await p.screenshot({
          path: join(tmpdir(), 'researchos-phase1-' + width + '.png'),
        });
      }
      await menu('Archive');
      await p.getByText('Restore this conversation to continue.').waitFor();
      await menu('Restore');
      await p.getByRole('textbox').waitFor();
      await menu('Delete conversation');
      await button('Delete conversation').click();
      await p.getByText('What would you like to discuss?').waitFor();
      assert.equal(rows.length, 0);
      const viScheme = colorScheme === 'light' ? 'dark' : 'light';
      await p.emulateMedia({ colorScheme: viScheme });
      await p
        .context()
        .addCookies([{ name: 'NEXT_LOCALE', value: 'vi', url: origin }]);
      blockedReason = 'pilot';
      await p.reload();
      await p.locator('html.' + viScheme + '[lang=vi]').waitFor();
      await p.getByText(/Chỉ người tham gia thử nghiệm/).waitFor();
      blockedReason = 'monthly_limit';
      await button('Kiểm tra lại quyền truy cập').click();
      await p.getByText(/Bạn đã dùng hết số lượt/).waitFor();
      blockedReason = undefined;
      await button('Kiểm tra lại quyền truy cập').click();
      await button('Tạo hội thoại').last().click();
      await p.getByRole('textbox').waitFor();
      visible = true;
      await p.getByRole('textbox').fill(listPrompt);
      await p.getByRole('textbox').press('Enter');
      await p
        .getByRole('region', { name: '5 bài báo' })
        .getByText('Chọn ngẫu nhiên')
        .waitFor();
      assert.equal(messages.at(-2).content, listPrompt);
      await button('Xem thêm 5').click();
      await p.getByText(/Đã hết kết quả phù hợp/).waitFor();
      assert.equal(messages.at(-2).content, morePromptVi);
      assert.ok(
        await p.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      assert.deepEqual(errors, []);
      console.log(
        width,
        'EN ' +
          colorScheme +
          ', VI ' +
          viScheme +
          ', pilot, personal and system limits, cost alert, cooldown refresh, busy,',
        'guest gate, create, quota, retry, automatic search, Markdown, citations, revoked access, local fallback, forced search, random lists and bilingual continuation, live statistics, unsupported and zero results, server PDF limit, selection, consent, comparison, partial citations, failed verification, page links, unavailable and changed PDFs, reload, rename, archive, restore, delete OK',
      );
    } catch (error) {
      console.log((await p.locator('body').innerText()).slice(0, 650), errors);
      throw error;
    }
    await p.close();
  }
} finally {
  await browser.close();
}
