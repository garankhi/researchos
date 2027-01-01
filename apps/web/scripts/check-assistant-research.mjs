// Synthetic browser fixtures only. Never forward API calls outside this process.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:' + Number(process.argv[2] ?? 3419);

// A fourth PDF no longer fits in Chat. A small server-supplied ceiling catches
// clients that silently assume the production review size.
function handoffFixture(papers) {
  const sources = [
    ...papers,
    ...['Marsh plants', 'Salt marshes', 'Coastal birds'].map((title) => ({
      ...papers[0],
      title,
      id: randomUUID(),
    })),
  ];
  return {
    sources,
    max: 4,
    writes: [],
    workspace: undefined,
    rejection: null,
  };
}

async function checkHandoff(page, fixture, locale, messageId) {
  const vi = locale === 'vi';
  fixture.rejection = vi ? 404 : 409;
  const button = (name) => page.getByRole('button', { name, exact: true });
  const choose = (index) =>
    button((vi ? 'Chọn PDF' : 'Select PDF') + ' [' + index + ']');
  const open = button(
    vi ? 'Tiếp tục trong không gian nghiên cứu' : 'Continue in Workspace',
  );
  const dialog = page.getByRole('dialog');
  await page
    .context()
    .addCookies([{ name: 'NEXT_LOCALE', value: locale, url: origin }]);
  await page.goto(origin + '/assistant');
  // Reproduce the selection order from the report, then add another paper.
  const indices = [2, 1, 3, 4];
  for (const index of indices.slice(0, 3)) await choose(index).click();
  await page
    .getByText(vi ? 'So sánh các PDF' : 'Compare PDFs', { exact: true })
    .waitFor();
  await choose(4).click();
  await open.waitFor();
  await page
    .getByRole('status')
    .filter({ hasText: vi ? /Đã chọn 4.*3.*4/ : /4 selected.*3.*4/ })
    .waitFor();
  assert.ok(await choose(5).isDisabled());
  if (process.argv.includes('--screenshots'))
    await page.screenshot({
      path: join(
        tmpdir(),
        `researchos-selection-${locale}-${page.viewportSize().width}.png`,
      ),
    });
  await button(
    (vi ? 'Bỏ' : 'Remove') + ' [4] ' + fixture.sources[3].title,
  ).click();
  assert.ok(await choose(5).isEnabled());
  await choose(4).click();
  await open.click();
  await dialog.getByRole('button', { name: vi ? 'Đóng' : 'Close' }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual(fixture.writes, []);
  await button(vi ? 'Bỏ chọn' : 'Clear selection').click();
  for (const index of indices) await choose(index).click();
  await open.click();
  for (const index of indices)
    await dialog
      .getByText('[' + index + '] ' + fixture.sources[index - 1].title, {
        exact: true,
      })
      .waitFor();
  const title = vi ? 'Thực vật ven biển' : 'Coastal vegetation';
  await dialog.getByRole('textbox').fill(title);
  const confirm = dialog.getByRole('button', {
    name: vi ? 'Tạo không gian' : 'Create workspace',
    exact: true,
  });
  await confirm.click();
  await dialog
    .getByRole('alert')
    .filter({ hasText: vi ? /Danh sách đã thay đổi/ : /The selection changed/ })
    .waitFor();
  assert.equal(fixture.workspace, undefined);
  assert.equal(fixture.writes.length, 1);
  const body = fixture.writes[0];
  assert.match(body.requestId, /^[\da-f-]{36}$/i);
  assert.deepEqual(body, {
    requestId: body.requestId,
    indices,
    messageId,
    title,
  });
  fixture.rejection = null;
  await confirm.click();
  const panel = page.getByRole('tabpanel', {
    name: vi ? 'Tổng quan' : 'Review',
  });
  const question = panel.getByRole('textbox', {
    name: vi ? 'Câu hỏi nghiên cứu' : 'Research question',
  });
  await question.waitFor();
  const url = new URL(page.url());
  assert.equal(url.pathname, '/assistant/research');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    id: fixture.workspace.id,
    review: 'selected',
  });
  const boxes = panel
    .locator('fieldset')
    .getByRole('checkbox', { checked: true });
  assert.equal(await boxes.count(), indices.length);
  assert.deepEqual(
    await panel.locator('fieldset label').allTextContents(),
    indices.map((index) => fixture.sources[index - 1].title),
  );
  if (process.argv.includes('--screenshots'))
    await page.screenshot({
      path: join(
        tmpdir(),
        `researchos-transfer-${locale}-${page.viewportSize().width}.png`,
      ),
      fullPage: true,
    });
  // A handoff must not authorize analysis or leak a question to the gateway.
  await question.fill('Which coastal species were observed?');
  const start = button(vi ? 'Bắt đầu tổng hợp' : 'Start review');
  assert.ok(await start.isDisabled());
  await panel.getByText(vi ? /Tôi đồng ý gửi/ : /I agree to send/).click();
  assert.ok(await start.isEnabled());
  assert.deepEqual(fixture.writes, [body, body]);
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
}

const browser = await chromium.launch();
try {
  for (const width of [1366, 390]) {
    const page = await browser.newPage({
      viewport: { width, height: 850 },
      locale: 'en-US',
      colorScheme: width === 390 ? 'dark' : 'light',
    });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const me = {
      id: randomUUID(),
      email: 'sample@example.invalid',
      fullName: 'Synthetic Researcher',
      userType: 'FACULTY',
      roles: ['RESEARCHER'],
      onboardingCompleted: true,
      profileConfirmed: true,
      mustChangePassword: false,
      academicRank: 'NONE',
      academicDegree: 'NONE',
    };
    const account = page.context();
    await account.addCookies([
      { name: 'NEXT_LOCALE', value: 'en', url: origin },
    ]);
    const now = new Date().toISOString();
    const topic = 'Estuary ecology';
    const chat = {
      id: randomUUID(),
      title: topic,
      archived: false,
      updatedAt: now,
    };
    const promptId = randomUUID(),
      messageId = randomUUID();
    const papers = ['Coastal wetlands', 'Plant diversity'].map((title, i) => ({
      id: randomUUID(),
      title,
      year: 2022 + i,
      authors: 'Researcher Example',
      pdfAvailable: true,
      unavailable: false,
    }));
    const root = '/assistant/workspaces';
    const summary = { id: randomUUID(), title: topic, updatedAt: now };
    const detail = {
      ...summary,
      papers: [],
      notes: [],
      runs: [],
      minPapers: 2,
      maxPapers: 4,
    };
    const question = 'How were coastal plants surveyed?';
    const queryTerms = 'đất ngập nước · tidal wetlands';
    const rankingReason = '“thủy triều” → “Surveyed tidal marshes”';
    let ranked = [papers[0], { ...papers[1], pdfAvailable: false }];
    let handoff;
    const claim = 'Both teams sampled plants on transects.';
    const note = 'Synthetic private note';
    let created = false,
      revoked = false,
      blockedReason,
      discoveryError,
      cancelled = false;
    const warnings = ['quota', 'busy', 'system_limit'];
    const requests = [];
    await page.route('**/*', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname,
        method = request.method();
      if (
        url.origin === origin &&
        method === 'GET' &&
        !path.startsWith(root) &&
        !path.startsWith('/assistant/conversations') &&
        !path.startsWith('/assistant/messages/') &&
        path !== '/assistant/usage' &&
        path !== '/me'
      )
        return route.continue();
      if (!['xhr', 'fetch'].includes(request.resourceType()))
        return route.abort();
      const headers = {
        'access-control-allow-origin': origin,
        'access-control-allow-credentials': 'true',
        'access-control-allow-methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'access-control-allow-headers': 'Content-Type,Accept-Language',
      };
      if (method === 'OPTIONS') return route.fulfill({ status: 204, headers });
      const json = (data, status = 200) =>
        route.fulfill({
          headers,
          status,
          json: { success: status === 200, message: '', data },
        });
      if (path === '/me') return json(me);
      if (path === '/assistant/usage')
        return json({
          mode: 'gateway',
          enabled: !blockedReason,
          blockedReason,
          pdfWorks: 3,
          reviewWorks: handoff?.max,
          inputTokens: 20,
          outputTokens: 5,
          unknownCalls: 0,
          unpricedCalls: 0,
        });
      if (handoff && path.startsWith('/assistant/') && method !== 'GET') {
        const body = request.postData() ? request.postDataJSON() : {};
        handoff.writes.push(body);
        if (path !== root + '/from-selection' || method !== 'POST')
          return json(null, 400);
        if (handoff.rejection) return json(null, handoff.rejection);
        handoff.workspace = {
          id: randomUUID(),
          title: body.title,
          updatedAt: now,
          minPapers: 2,
          maxPapers: handoff.max,
          papers: body.indices.map((index) => handoff.sources[index - 1]),
          notes: [],
          runs: [],
        };
        return json({ id: handoff.workspace.id });
      }
      if (handoff && path.startsWith(root)) {
        const item = handoff.workspace;
        if (path === root) return json(item ? [item] : []);
        if (item && path === root + '/' + item.id) return json(item);
        return json(null, 404);
      }
      if (path === '/assistant/conversations') return json([chat]);
      if (path === '/assistant/conversations/' + chat.id + '/messages')
        return json([
          {
            id: promptId,
            role: 'user',
            status: 'complete',
            content:
              'Tìm và xếp hạng các bài về đất ngập nước có thủy triều, kèm tác giả.',
            createdAt: now,
            replyToId: null,
          },
          {
            id: messageId,
            role: 'assistant',
            status: 'complete',
            content: queryTerms,
            createdAt: now,
            searchScope: 'ranked',
            evidence: true,
            replyToId: promptId,
          },
        ]);
      if (path === '/assistant/messages/' + messageId + '/evidence')
        return json(
          revoked
            ? { answer: '', sources: [], notice: 'changed' }
            : {
                answer: '',
                sources: ranked.map((paper) => ({
                  ...paper,
                  kind: 'OUTPUT',
                  excerpt: 'Wetlands',
                })),
                discovery: {
                  steps: [
                    'Checked publication years',
                    'Ranked studies by relevance',
                  ],
                  candidates: ranked.map((paper, i) => ({
                    paper,
                    reason:
                      i === 0
                        ? rankingReason
                        : '“đất ngập nước” → “Wetland plant diversity”',
                    researchers:
                      i === 0
                        ? [{ id: me.id, name: 'Researcher Example', works: 2 }]
                        : [],
                  })),
                },
              },
        );
      if (!path.startsWith(root)) return json([]);
      const body = request.postData() ? request.postDataJSON() : {};
      requests.push({ path, method, body });
      if (path === root) {
        if (method === 'GET') return json(created ? [summary] : []);
        created = true;
        return json(summary);
      }
      const part = path.slice((root + '/' + summary.id).length);
      if (!part) {
        if (method === 'DELETE') {
          created = false;
          return json({ id: summary.id });
        }
        if (revoked)
          return json({
            ...detail,
            papers: papers.map((p) => ({
              id: p.id,
              title: '',
              unavailable: true,
              pdfAvailable: false,
            })),
            notes: detail.notes.map((n) => ({
              ...n,
              text: '',
              unavailable: true,
            })),
            runs: detail.runs.map((r) => ({
              ...r,
              status: 'unavailable',
              warning: 'changed',
              sections: [],
              references: [],
            })),
          });
        return json(detail);
      }
      if (part === '/papers') {
        detail.papers.push(papers.find((paper) => paper.id === body.outputId));
        return json({ id: body.outputId });
      }
      if (part === '/discover' && discoveryError) {
        if (discoveryError === 429) blockedReason = 'system_limit';
        return json(null, discoveryError);
      }
      if (part === '/discover')
        return json({
          steps: ['Search visible papers', 'Check authors'],
          candidates: [
            {
              paper: papers[1],
              reason: 'Contains transect surveys',
              researchers: [
                { id: me.id, name: 'Researcher Example', works: 2 },
              ],
            },
          ],
        });
      if (part === '/notes') {
        const saved = { ...body, id: randomUUID(), unavailable: false };
        detail.notes.push(saved);
        return json({ id: saved.id });
      }
      if (part.startsWith('/notes/')) {
        const item = detail.notes[0];
        item.text = body.text;
        return json({ id: item.id });
      }
      if (part === '/runs') {
        const result = {
          id: randomUUID(),
          status: 'pending',
          processed: 0,
          total: 2,
          question: body.question,
          locale: body.locale,
          sections: [],
          references: [],
        };
        detail.runs.unshift(result);
        return json(result);
      }
      const run = detail.runs[0];
      if (part.endsWith('/cancel')) {
        cancelled = true;
        run.status = 'cancelled';
        return json(run);
      }
      if (part.endsWith('/advance')) {
        if (detail.runs.length > 1) {
          run.status = 'running';
          return json(run);
        }
        if (warnings.length) {
          run.status = 'failed';
          run.warning = warnings.shift();
        } else if (run.processed < run.total) {
          run.processed++;
          run.status = 'pending';
          delete run.warning;
        } else {
          run.status = 'complete';
          run.sections = [
            { heading: 'Methods', claims: [{ text: claim, refs: [1, 2] }] },
          ];
          run.references = papers.map((paper) => ({
            outputId: paper.id,
            title: paper.title,
            page: 3,
          }));
        }
        return json(run);
      }
      if (part.includes('/export/'))
        return route.fulfill({
          headers,
          contentType: 'application/octet-stream',
          body: 'Synthetic report',
        });
      return json(null, 404);
    });
    const button = (name) => page.getByRole('button', { name, exact: true });
    const tab = (name) => page.getByRole('tab', { name });
    const text = (name) => page.getByRole('textbox', { name });
    try {
      await page.goto(origin + '/assistant');
      await page.getByText(queryTerms, { exact: true }).waitFor();
      await page.getByText(rankingReason, { exact: true }).waitFor();
      await page.getByText('How these papers were found').click();
      await page.getByText('Ranked studies by relevance').waitFor();
      const profile = page.getByRole('link', { name: /Researcher Example/ });
      assert.ok(
        (await profile.getAttribute('href')).endsWith('/profile/' + me.id),
      );
      assert.equal(
        await page
          .getByRole('link', { name: papers[0].title, exact: true })
          .count(),
        1,
      );
      assert.equal(await button('Select PDF [2]').count(), 0);
      await button('Select PDF [1]').click();
      await button('Remove PDF [1]').click();
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.argv.includes('--screenshots'))
        await page.screenshot({
          path: join(tmpdir(), 'researchos-ranked-' + width + '.png'),
          fullPage: true,
        });
      await page
        .getByRole('button', { name: /Save .*Coastal wetlands/ })
        .click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('textbox').fill(topic);
      await dialog.getByRole('button', { name: 'New workspace' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('link', { name: 'Workspaces', exact: true }).click();
      await page
        .getByRole('tabpanel', { name: /Papers/ })
        .getByRole('link', { name: papers[0].title, exact: true })
        .waitFor();
      await tab('Discover').click();
      await text('What are you researching?').fill(question);
      discoveryError = 503;
      await button('Find and rank papers').click();
      await page.getByText(/AI is busy or temporarily unavailable/).waitFor();
      discoveryError = 429;
      await button('Find and rank papers').click();
      await page
        .getByText(/ResearchOS has reached its monthly request limit/)
        .waitFor();
      assert.ok(await button('Find and rank papers').isDisabled());
      assert.equal(
        requests.filter((r) => r.path.endsWith('/discover')).length,
        2,
      );
      blockedReason = undefined;
      discoveryError = undefined;
      await button('Check access again').click();
      await button('Find and rank papers').click();
      await page.getByText('Contains transect surveys').waitFor();
      await page
        .getByRole('button', { name: /Save .*Plant diversity/ })
        .click();
      await page
        .getByRole('button', { name: /Plant diversity.*in this workspace/ })
        .waitFor();
      await tab('Notes').click();
      await button('Add note').click();
      await dialog.getByRole('combobox').selectOption(papers[0].id);
      await dialog.getByRole('spinbutton').fill('3');
      await dialog.getByRole('textbox').fill(note);
      await button('Save note').click();
      await page.getByText(note).waitFor();
      await button('Edit note').click();
      await dialog.getByRole('textbox').fill(note + ' updated');
      await button('Save note').click();
      await page.getByText(note + ' updated').waitFor();
      await tab('Review').click();
      assert.equal(await text('Research question').inputValue(), question);
      for (const paper of papers)
        await page
          .getByText(paper.title, { exact: true })
          .filter({ visible: true })
          .click();
      assert.equal(await button('Start review').isDisabled(), true);
      await page.getByText(/I agree to send/).click();
      await button('Start review').click();
      await page.getByText(/AI usage limit reached/).waitFor();
      await button('Retry review').click();
      await page.getByText(/AI is busy or temporarily unavailable/).waitFor();
      await button('Retry review').click();
      await page
        .getByText(/ResearchOS reached its monthly request limit/)
        .waitFor();
      await button('Retry review').click();
      await page.getByText(claim, { exact: false }).waitFor();
      assert.ok(
        requests
          .filter((r) => /\/(discover|runs)$/.test(r.path))
          .every((r) => !JSON.stringify(r.body).includes(note)),
      );
      const request = requests.find((r) => r.path.endsWith('/runs'));
      assert.equal(request.body.consent, true);
      assert.deepEqual(
        request.body.outputIds,
        papers.map((p) => p.id),
      );
      assert.equal(detail.notes[0].page, 3);
      for (const [name, ext] of [
        ['Markdown', 'md'],
        ['DOCX', 'docx'],
      ]) {
        const download = page.waitForEvent('download');
        await button(name).click();
        assert.equal(
          (await download).suggestedFilename(),
          'research-review.' + ext,
        );
      }
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      if (process.argv.includes('--screenshots'))
        await page.screenshot({
          path: join(tmpdir(), 'researchos-review-' + width + '.png'),
          fullPage: true,
        });
      await page.getByText(/I agree to send/).click();
      await button('Start review').click();
      await button('Cancel review').click();
      await page.getByText(/Review cancelled/).waitFor();
      assert.ok(cancelled);
      revoked = true;
      await account.addCookies([
        { name: 'NEXT_LOCALE', value: 'vi', url: origin },
      ]);
      await page.reload();
      await tab('Ghi chú').click();
      assert.equal(await page.getByText(note, { exact: false }).count(), 0);
      await tab('Tổng quan').click();
      await page
        .getByText(/Nguồn không còn khả dụng/)
        .first()
        .waitFor();
      assert.equal(await page.getByText(claim, { exact: false }).count(), 0);
      assert.equal(await button('DOCX').count(), 0);
      await button('Xóa không gian').click();
      await dialog.getByRole('button', { name: 'Xóa không gian' }).click();
      await page.getByText('Bắt đầu nghiên cứu').waitFor();
      assert.equal(created, false);
      await page.goto(origin + '/assistant');
      await page.getByText('Tìm bài báo', { exact: true }).waitFor();
      await page
        .getByText(/Nguồn đã thay đổi hoặc bạn không còn quyền xem/)
        .waitFor();
      assert.equal(await page.getByText(rankingReason).count(), 0);
      assert.equal(await button('Chọn PDF [1]').count(), 0);
      revoked = false;
      for (const locale of ['en', 'vi']) {
        handoff = handoffFixture(papers);
        ranked = handoff.sources;
        await checkHandoff(page, handoff, locale, messageId);
      }
      assert.deepEqual(errors, []);
      console.log(
        width,
        'ranked chat, author links, PDF selection, research workspace, discovery, consent, notes, retry, citations, export, cancel, revoked access, delete, Chat to Workspace handoff EN/VI OK',
      );
    } catch (e) {
      console.log(
        (await page.locator('body').innerText()).slice(0, 900),
        errors,
      );
      throw e;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
