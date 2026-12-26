// Synthetic fixtures only. The caller owns gateway isolation, budget and deadlines.
import 'reflect-metadata';
import {
  extractFindings,
  passageHash,
  synthesizeReview,
} from '../dist/modules/assistant/research-synthesis.js';

const fixtures = {
  vi: {
    question:
      'Các nghiên cứu ghi nhận hiệu quả giữ nước ra sao? Tổng hợp điểm chung, khác biệt và giới hạn bằng chứng, kèm hướng nghiên cứu tiếp theo.',
    rows: [
      'Mulching reduced seasonal water loss by 12 percent relative to bare soil. All plots were on a single farm and long-term effects were not measured.',
      'Drip irrigation reduced water demand by 18 percent compared with overhead sprinklers. We did not assess the costs of maintenance.',
      'A field trial found that shade cloth lowered evaporative loss by 22 percent. The trial lasted only one growing season.',
      'A second mulching experiment found no measurable change in water loss. Results were limited to a single clay-rich soil.',
    ],
  },
  en: {
    question:
      'Compare the effects of rest breaks on performance across the studies. Discuss patterns, limitations and open questions within this evidence.',
    rows: [
      'Short breaks raised proofreading accuracy by 8 percent versus uninterrupted work. The trial recruited volunteers from one campus.',
      'Rest pauses were associated with a 15 percent increase in recall scores relative to continuous practice. The researchers did not measure fatigue.',
      'Giving participants a mid-task break had no measurable effect on proofreading errors. The sample included only experienced editors.',
      'During a laboratory session, recall rose by 10 percent after regularly scheduled rests. Durability of the improvement was not assessed.',
    ],
  },
};

async function evaluateOne(model, signal, locale) {
  const { question, rows } = fixtures[locale];
  const passages = rows.map((text, i) => ({
    outputId: 'fixture-' + i,
    page: i + 2,
    title: 'Trial ' + String.fromCharCode(65 + i),
    year: 2019 + i,
    text,
  }));
  const findings = [];
  const start = performance.now();
  for (const batch of [passages.slice(0, 2), passages.slice(2)]) {
    findings.push(
      ...(await extractFindings(model, question, locale, batch, signal)),
    );
  }
  const sections = await synthesizeReview(
    model,
    question,
    locale,
    findings,
    signal,
  );
  const claims = sections.flatMap((section) => section.claims);
  const works = new Set();
  let valid = claims.length > 0;
  for (const claim of claims) {
    if (!claim.refs.length) valid = false;
    for (const ref of claim.refs) {
      const finding = findings[ref - 1];
      const passage = passages.find((p) => p.outputId === finding?.outputId);
      if (
        !passage ||
        passage.page !== finding.page ||
        passageHash(passage) !== finding.passageHash
      )
        valid = false;
      else works.add(passage.outputId);
    }
  }
  return {
    locale,
    ms: Math.round(performance.now() - start),
    findings: findings.length,
    extractedPapers: new Set(findings.map((f) => f.outputId)).size,
    citedPapers: works.size,
    claims: claims.length,
    sections: sections.length,
    validReferences: valid,
    // Structural evidence coverage only. This cannot grade the factual quality of prose.
    passed: valid && works.size === passages.length && sections.length === 3,
  };
}

// At most 6 calls per locale. Stop at the first transport error, including quota.
export async function evaluateSynthesis(model, signal, locale) {
  if (locale !== undefined && !Object.hasOwn(fixtures, locale))
    throw Error('locale');
  const reports = [];
  for (const language of locale ? [locale] : Object.keys(fixtures)) {
    signal.throwIfAborted();
    reports.push(await evaluateOne(model, signal, language));
  }
  return reports;
}
