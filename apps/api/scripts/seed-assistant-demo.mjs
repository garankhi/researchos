// Adds what `pnpm db:seed` does not have and the research assistant needs:
// articles with readable PDFs, one private PDF, a filled and a closed
// opportunity. Every name and number in the PDFs is made up.
//
// It goes through the public API as the seeded accounts, so the worker indexes
// the PDFs as it does for a real upload. Run `pnpm db:seed` first and keep the
// API, the worker, Redis and the file store running:
//
//   SEED_DEMO_PASSWORD=<password of the seeded accounts> \
//     node apps/api/scripts/seed-assistant-demo.mjs
//
// SEED_DEMO_API_URL defaults to http://localhost:4000. Only a local API is
// accepted. Running it again adds nothing.

import { createHash, randomUUID } from 'node:crypto';

const api = new URL(process.env.SEED_DEMO_API_URL ?? 'http://localhost:4000');
const password = process.env.SEED_DEMO_PASSWORD;

// Both are accounts of `db:seed`. The author needs the RESEARCHER role; the
// lead runs the computer vision lab.
const AUTHOR = 'student@researchos.local';
const LAB_LEAD = 'dung.tran@researchos.local';
const SEEDED_LAB_CALL =
  'Co-author wanted on visual inspection for surface defects';

const ARTICLES = [
  {
    key: 1,
    visibility: 'FPTU_COMMUNITY',
    title: 'Surface defect detection on brushed aluminium (synthetic demo)',
    abstract:
      'A compact detector for surface defects on a production line. All data in this demo article is made up.',
    pages: [
      'Method. The detector is a small convolutional network with a recall-weighted loss. It runs on one CPU core next to the camera.',
      'Data. The study uses the SynthSurface-A dataset: 1200 images of brushed aluminium in four defect classes, namely scratch, dent, stain and pit. The split is 800 images for training, 200 for validation and 200 for testing.',
      'Results. On the test split the detector reaches a recall of 0.91 and a precision of 0.87. Limitations. Lighting changes lower recall to 0.78, and pits smaller than two millimetres are often missed.',
    ],
  },
  {
    key: 2,
    visibility: 'FPTU_COMMUNITY',
    title: 'Few-shot anomaly detection for surface defects (synthetic demo)',
    abstract:
      'Anomaly detection that learns from normal parts only. All data in this demo article is made up.',
    pages: [
      'Method. A memory of features from normal parts is compared with each new image. No defect example is needed for training.',
      'Data. The study uses the SynthTile-B dataset: 640 images of ceramic tiles, of which 520 are normal and 120 are defective. Only normal images are used for training.',
      'Results. The method reaches a recall of 0.84 and a precision of 0.93. Limitations. Glossy tiles cause false alarms, and the memory grows with every new product.',
    ],
  },
  {
    key: 3,
    visibility: 'FPTU_COMMUNITY',
    title: 'Fault detection from vibration telemetry (synthetic demo)',
    abstract:
      'Early warning of equipment faults from vibration sensors. All data in this demo article is made up.',
    pages: [
      'Method. A sliding window of vibration spectra is scored against the normal behaviour of the same machine.',
      'Data. The study uses the SynthVibe-C dataset: 90 days of telemetry from 12 machines, with 31 recorded faults.',
      'Results. Faults are flagged 36 hours before failure on average, with a recall of 0.74. Limitations. A machine needs two weeks of normal data before the first warning.',
    ],
  },
  {
    key: 4,
    visibility: 'PRIVATE',
    title: 'Solder joint inspection pilot (synthetic demo, private PDF)',
    abstract:
      'A pilot whose PDF only its owner may read. All data in this demo article is made up.',
    pages: [
      'Data. The private pilot uses the SynthSolder-D dataset: 300 images of solder joints. Results. The pilot reaches a recall of 0.69.',
    ],
  },
];

const OPPORTUNITIES = [
  {
    title: 'Annotator for a defect image set (synthetic demo, filled)',
    steps: ['open', 'fill'],
  },
  {
    title: 'Camera calibration study (synthetic demo, closed)',
    steps: ['open', 'fill', 'close'],
  },
];

/** A plain A4 PDF with real text lines, so the viewer and the index read it. */
function textPdf(title, pages) {
  const escape = (line) => line.replace(/[\\()]/g, '\\$&');
  const wrap = (text) => text.match(/.{1,80}(?:\s|$)|\S+/g) ?? [];
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  pages.forEach((text, i) => {
    const lines = [...wrap(title), '', ...wrap(text)];
    const body = `BT /F1 11 Tf 15 TL 56 780 Td ${lines.map((line) => `(${escape(line.trim())}) '`).join(' ')} ET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    );
  });
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.join('')}`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** Creating needs a key. Titles, not keys, keep a second run from adding. */
const newKey = () => ({ 'idempotency-key': randomUUID() });

async function signIn(email) {
  let cookie = '';
  const call = async (method, path, body, headers = {}) => {
    const response = await fetch(new URL(path, api), {
      method,
      headers: { cookie, 'content-type': 'application/json', ...headers },
      ...(body && { body: JSON.stringify(body) }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(
        `${method} ${path} -> ${response.status} ${JSON.stringify(payload)}`,
      );
    }
    cookie ||= response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
    return payload.data;
  };
  const me = await call('POST', '/auth/login', { email, password });
  return { call, me };
}

async function addArticles() {
  const { call, me } = await signIn(AUTHOR);
  const { items } = await call('GET', `/outputs?userId=${me.id}&limit=100`);
  const existing = new Set(items.map((item) => item.currentRevision?.title));

  for (const article of ARTICLES) {
    if (existing.has(article.title)) {
      console.log(`kept     ${article.title}`);
      continue;
    }
    const pdf = textPdf(article.title, article.pages);
    const upload = await call('POST', '/outputs/creation-uploads', {
      sha256: createHash('sha256').update(pdf).digest('hex'),
      fileName: `assistant-demo-${article.key}.pdf`,
      mimeType: 'application/pdf',
      sizeBytes: pdf.length,
    });
    const stored = await fetch(upload.uploadUrl, {
      method: 'PUT',
      headers: upload.headers,
      body: pdf,
    });
    if (!stored.ok) throw new Error(`PDF upload -> ${stored.status}`);
    await call('POST', `/outputs/creation-uploads/${upload.uploadId}/confirm`);
    await call(
      'POST',
      '/outputs',
      {
        title: article.title,
        abstract: article.abstract,
        publicationDate: '15-03-2026',
        doi: `10.5555/researchos.assistant-demo.${article.key}`,
        authors: [{ displayName: me.fullName, userId: me.id }],
        uploadId: upload.uploadId,
        fileVisibility: article.visibility,
      },
      newKey(),
    );
    console.log(`created  ${article.title}`);
  }
}

async function addOpportunities() {
  const { call, me } = await signIn(LAB_LEAD);
  const { items } = await call(
    'GET',
    `/opportunities?creatorId=${me.id}&limit=100`,
  );
  const groupId = items.find((item) => item.title === SEEDED_LAB_CALL)?.groupId;
  if (!groupId) throw new Error('Run `pnpm db:seed` first.');
  // The step that leaves each status, so that a stopped run is picked up.
  const done = { DRAFT: 0, OPEN: 1, FILLED: 2, CLOSED: 3 };

  for (const { title, steps } of OPPORTUNITIES) {
    const opportunity =
      items.find((item) => item.title === title) ??
      (await call(
        'POST',
        '/opportunities',
        {
          groupId,
          title,
          opportunityKind: 'RESEARCH_COLLABORATION',
          targetAudience: 'ANY_RESEARCHER',
          expectedRole: 'Research assistant',
          requiredExpertiseTags: ['Computer Vision'],
          description: 'Demo call for the research assistant. It is made up.',
          applicationDeadline: new Date(Date.now() + 90 * 864e5).toISOString(),
        },
        newKey(),
      ));
    for (const step of steps.slice(done[opportunity.status])) {
      await call('POST', `/opportunities/${opportunity.id}/${step}`);
    }
    console.log(`ready    ${title}`);
  }
}

if (!['localhost', '127.0.0.1', '[::1]'].includes(api.hostname)) {
  throw new Error('Only a local API may be seeded.');
}
if (!password) throw new Error('Set SEED_DEMO_PASSWORD.');
await addArticles();
await addOpportunities();
