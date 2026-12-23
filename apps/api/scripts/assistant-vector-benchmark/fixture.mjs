import { createHash } from 'node:crypto';
import { PdfEmbeddings } from '@researchos/database';

export const sizes = [1000, 2048, 2049, 10000, 100000];
export const dimensions = 1024;
export const k = 10;
const topics = [
  ['solar panel cracks', 'electroluminescence imaging'],
  ['coastal erosion', 'satellite shoreline monitoring'],
  ['rice yield', 'irrigation scheduling'],
  ['urban air quality', 'low cost particulate sensors'],
  ['traffic forecasting', 'temporal graph networks'],
  ['marine biodiversity', 'underwater acoustic surveys'],
  ['battery longevity', 'adaptive charging'],
  ['drought prediction', 'seasonal weather models'],
  ['wind turbine faults', 'vibration spectrum analysis'],
  ['campus energy use', 'occupancy modelling'],
  ['water salinity', 'river flow simulation'],
  ['text classification', 'multilingual sentence encoders'],
  ['supply chains', 'demand estimation'],
  ['soil moisture', 'radar backscatter'],
  ['network latency', 'queue scheduling'],
  ['flood risk', 'rainfall intensity mapping'],
  ['land cover', 'multispectral image fusion'],
  ['paper citation counts', 'bibliometric analysis'],
  ['road congestion', 'signal timing'],
  ['building ventilation', 'indoor airflow modelling'],
];

function random(seed) {
  return () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return (seed >>> 0) / 4294967296 - 0.5;
  };
}

function jitter(anchor, seed, amount) {
  const rnd = random(seed);
  const vector = Float32Array.from(anchor, (n) => n + rnd() * amount);
  const norm = Math.hypot(...vector);
  for (let i = 0; i < dimensions; i++) vector[i] /= norm;
  return vector;
}

export async function fixture(localURL) {
  const texts = topics.map(
    ([subject, method]) => 'We studied ' + subject + ' using ' + method + '.',
  );
  const questions = topics.map(
    ([subject, method]) => 'How is ' + method + ' applied to ' + subject + '?',
  );
  let anchors, probes, digest;
  if (localURL) {
    const model = new PdfEmbeddings({
      baseURL: localURL,
      model: 'qwen3-embedding:0.6b',
      batchSize: 4,
    });
    const signal = AbortSignal.timeout(100000);
    digest = await model.digest(signal);
    anchors = await model.documents(texts, digest, signal);
    probes = await model.documents(
      questions.map(
        (q) =>
          'Instruct: Given a scientific question, retrieve a passage that answers it.\nQuery: ' +
          q,
      ),
      digest,
      signal,
    );
  } else {
    digest = createHash('sha256').update('phase20-synthetic-v1').digest('hex');
    const zero = new Float32Array(dimensions);
    anchors = topics.map((_, i) => jitter(zero, 1001 + i, 1));
    probes = anchors.map((a, i) => jitter(a, 2001 + i, 0.07));
  }
  return {
    digest,
    queries: probes.map((vector, i) => ({
      vector,
      question: questions[i],
      group: i % 4,
    })),
    row(id) {
      // Each topic is represented in every ACL group, including at 1k.
      const anchor = anchors[(id - 1) % anchors.length];
      return {
        id,
        group: Math.floor((id - 1) / anchors.length) % 4,
        vector: jitter(anchor, 0x31415926 ^ id, 0.08),
      };
    },
  };
}

export function dot(left, right) {
  let sum = 0;
  for (let i = 0; i < dimensions; i++) sum += left[i] * right[i];
  return sum;
}

// Independent brute-force oracle. One window per paper in this capacity test.
export function exact(rows, query) {
  const hits = [];
  for (const row of rows) {
    if (query.group !== null && row.group !== query.group) continue;
    const score = dot(row.vector, query.vector);
    if (hits.length === k && score <= hits[k - 1].score) continue;
    hits.push({ id: row.id, score });
    hits.sort((a, b) => b.score - a.score || a.id - b.id);
    if (hits.length > k) hits.pop();
  }
  return hits.map((r) => r.id);
}

export function summarize(results) {
  const latencies = results.map((r) => r.ms).sort((a, b) => a - b);
  const percentile = (fraction) =>
    +latencies[Math.ceil(latencies.length * fraction) - 1].toFixed(2);
  const hits = results.reduce(
    (count, { expected, actual }) =>
      count + expected.filter((id) => actual.slice(0, k).includes(id)).length,
    0,
  );
  const possible = results.reduce((count, r) => count + r.expected.length, 0);
  return {
    queries: results.length,
    hits,
    possible,
    recall: hits / possible,
    p50: percentile(0.5),
    p95: percentile(0.95),
    lexicalOnly: results.filter((r) => !r.actual.length).length,
  };
}
