// Syncs institution logos from OpenAlex (Wikimedia Commons logos) and
// high-resolution domain favicons into SeaweedFS object storage, storing
// `logo_storage_key` and `logo_mime_type` on `institutions`.
//
// Usage:
//   node packages/database/scripts/sync-institution-logos.mjs
//   node packages/database/scripts/sync-institution-logos.mjs --force
//   node packages/database/scripts/sync-institution-logos.mjs --ror=03esj4g97,02jmfj006,04nyv3z04
//   node packages/database/scripts/sync-institution-logos.mjs --limit=50

import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { createS3Storage } from '../../storage/dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../.env') });

const OPENALEX_BATCH_SIZE = 50;
const DOWNLOAD_CONCURRENCY = 8;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_LOGO_BYTES = 2 * 1024 * 1024;
const USER_AGENT = 'ResearchOS/1.0 (https://github.com/garankhi/researchos)';

// Filenames on Wikimedia Commons that represent an actual logo/emblem rather
// than a campus or building photograph.
const LOGO_FILENAME_RE =
  /\.svg(?:$|[?&])|logo|emblem|seal|crest|coat|badge|symbol|hcmcut/i;

const MIME_TO_EXT = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/jpg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/x-icon', 'ico'],
  ['image/vnd.microsoft.icon', 'ico'],
]);

function parseArgs(argv) {
  const args = { force: false, limit: null, rors: null };
  for (const token of argv) {
    if (token === '--force') {
      args.force = true;
    } else if (token.startsWith('--limit=')) {
      const value = Number.parseInt(token.slice('--limit='.length), 10);
      if (Number.isFinite(value) && value > 0) args.limit = value;
    } else if (token.startsWith('--ror=')) {
      args.rors = token
        .slice('--ror='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
    }
  }
  return args;
}

function chunks(list, size) {
  const result = [];
  for (let i = 0; i < list.length; i += size) {
    result.push(list.slice(i, i + size));
  }
  return result;
}

async function runPool(items, concurrency, worker) {
  const queue = [...items];
  const runners = Array.from(
    { length: Math.min(concurrency, queue.length) },
    async () => {
      while (queue.length > 0) {
        const item = queue.shift();
        if (item !== undefined) {
          await worker(item);
        }
      }
    },
  );
  await Promise.all(runners);
}

async function fetchOpenAlexBatch(rors) {
  const filter = rors.map((r) => `https://ror.org/${r}`).join('|');
  const url =
    `https://api.openalex.org/institutions?filter=ror:${encodeURIComponent(filter)}` +
    `&per-page=${OPENALEX_BATCH_SIZE}` +
    `&select=id,ror,display_name,image_url,image_thumbnail_url,homepage_url`;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'user-agent': USER_AGENT },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
        continue;
      }
      if (!res.ok) return new Map();
      const body = await res.json();
      const map = new Map();
      for (const item of body.results ?? []) {
        const ror = item.ror?.replace(/^https?:\/\/ror\.org\//i, '').trim();
        if (ror) map.set(ror, item);
      }
      return map;
    } catch {
      await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
    }
  }
  return new Map();
}

function extractCandidateHosts(homepageUrl) {
  if (!homepageUrl) return [];
  try {
    const parsed = new URL(
      homepageUrl.startsWith('http') ? homepageUrl : `https://${homepageUrl}`,
    );
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    if (!host) return [];
    const hosts = [host];
    const parts = host.split('.');
    // For subdomains like portal.ptit.edu.vn, also try ptit.edu.vn
    if (parts.length >= 4 && (parts[0] === 'portal' || parts[0] === 'en' || parts[0] === 'web')) {
      hosts.push(parts.slice(1).join('.'));
    }
    return hosts;
  } catch {
    return [];
  }
}

function isLikelyLogoImageUrl(imageUrl) {
  if (!imageUrl) return false;
  try {
    const decoded = decodeURIComponent(imageUrl);
    return LOGO_FILENAME_RE.test(decoded);
  } catch {
    return LOGO_FILENAME_RE.test(imageUrl);
  }
}

function getPngDimensions(bytes) {
  // PNG magic header: 89 50 4E 47 0D 0A 1A 0A, IHDR width/height at offset 16..23
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
  }
  return null;
}

async function downloadLogo(url, { rejectTinyPng = false } = {}) {
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: {
        'user-agent': USER_AGENT,
        accept: 'image/png,image/webp,image/jpeg,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;

    const rawContentType = (res.headers.get('content-type') ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    const ext = MIME_TO_EXT.get(rawContentType);
    if (!ext) return null;

    const buffer = new Uint8Array(await res.arrayBuffer());
    if (buffer.byteLength < 200 || buffer.byteLength > MAX_LOGO_BYTES) {
      return null;
    }

    if (rejectTinyPng) {
      const dims = getPngDimensions(buffer);
      // Google S2 returns a 16x16 default globe PNG when no favicon exists.
      if (dims && dims.width <= 16 && dims.height <= 16) {
        return null;
      }
    }

    const mimeType =
      rawContentType === 'image/jpg' ? 'image/jpeg' : rawContentType;
    return { bytes: buffer, mimeType, ext };
  } catch {
    return null;
  }
}

async function resolveLogo(openAlexRecord) {
  if (!openAlexRecord) return null;

  // 1. Prefer OpenAlex Wikimedia thumbnail when the filename clearly indicates a logo/emblem/SVG.
  const openAlexImage =
    openAlexRecord.image_thumbnail_url ?? openAlexRecord.image_url;
  if (openAlexImage && isLikelyLogoImageUrl(openAlexRecord.image_url ?? openAlexImage)) {
    const downloaded = await downloadLogo(openAlexImage);
    if (downloaded) {
      return { ...downloaded, source: 'openalex' };
    }
  }

  // 2. Fallback to high-res domain favicon via homepage_url (rejecting 16x16 generic globes).
  const hosts = extractCandidateHosts(openAlexRecord.homepage_url);
  for (const host of hosts) {
    const faviconUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=128`;
    const downloaded = await downloadLogo(faviconUrl, { rejectTinyPng: true });
    if (downloaded) {
      return { ...downloaded, source: 'favicon' };
    }
  }

  return null;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });
  const storage = createS3Storage();

  const stats = {
    total: 0,
    syncedFromOpenAlex: 0,
    syncedFromFavicon: 0,
    skippedNoLogo: 0,
    failed: 0,
  };

  try {
    const institutions = await prisma.institutions.findMany({
      where: {
        is_active: true,
        ...(args.rors ? { ror: { in: args.rors } } : {}),
        ...(args.force ? {} : { logo_storage_key: null }),
      },
      select: { id: true, ror: true, name: true },
      orderBy: { name: 'asc' },
      ...(args.limit ? { take: args.limit } : {}),
    });

    stats.total = institutions.length;
    console.log(`Found ${institutions.length} institutions to sync logos for.`);

    for (const batch of chunks(institutions, OPENALEX_BATCH_SIZE)) {
      const openAlexMap = await fetchOpenAlexBatch(batch.map((i) => i.ror));

      await runPool(batch, DOWNLOAD_CONCURRENCY, async (inst) => {
        try {
          const oa = openAlexMap.get(inst.ror);
          const logo = await resolveLogo(oa);
          if (!logo) {
            stats.skippedNoLogo += 1;
            return;
          }

          const key = `institutions/${inst.ror}.${logo.ext}`;
          await storage.putObject(key, logo.bytes, logo.mimeType, {
            overwrite: true,
          });
          await prisma.institutions.update({
            where: { id: inst.id },
            data: {
              logo_storage_key: key,
              logo_mime_type: logo.mimeType,
            },
          });

          if (logo.source === 'openalex') stats.syncedFromOpenAlex += 1;
          else stats.syncedFromFavicon += 1;
        } catch (err) {
          stats.failed += 1;
          console.warn(
            `Failed syncing logo for ${inst.ror} (${inst.name}): ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      });
    }

    console.log('Logo sync complete:', JSON.stringify(stats, null, 2));
  } finally {
    await prisma.$disconnect();
  }
}

await main();
