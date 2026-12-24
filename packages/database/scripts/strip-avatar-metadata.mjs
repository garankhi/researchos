// Removes the metadata of the avatars stored before RES-234, such as the
// place and time a photo was taken. The picture itself does not change.
//
// Without a flag the script only counts, and writes nothing.
//
// Usage:
//   pnpm --filter @researchos/database db:strip:avatar-metadata
//   pnpm --filter @researchos/database db:strip:avatar-metadata --apply
//
// Running it again is safe: a clean avatar is left alone. A file counted as
// `notWebp` is damaged or of another type. The script names it and does not
// change it, and it may still hold metadata, so check it by hand.

import { config as loadEnv } from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import {
  createS3Storage,
  inspectWebp,
  removeWebpMetadata,
  StorageObjectNotFoundError,
} from '../../storage/dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: resolve(__dirname, '../../../.env') });

const apply = process.argv.includes('--apply');
const unknown = process.argv.slice(2).filter((flag) => flag !== '--apply');
if (unknown.length > 0) {
  console.error(`Unknown argument: ${unknown.join(' ')}`);
  process.exit(1);
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }),
});
const storage = createS3Storage();

const stats = {
  avatars: 0,
  clean: 0,
  withMetadata: 0,
  cleaned: 0,
  notWebp: 0,
  missing: 0,
  failed: 0,
};

async function stripAvatar(userId, key) {
  const parts = [];
  for await (const part of await storage.getObject(key)) parts.push(part);
  const file = Buffer.concat(parts);

  const content = await inspectWebp([file]);
  if (content === 'clean') {
    stats.clean += 1;
    return;
  }
  if (content === 'invalid') {
    stats.notWebp += 1;
    console.warn(`Not a complete WebP image, check it by hand: ${key}`);
    return;
  }

  stats.withMetadata += 1;
  if (!apply) return;
  const cleaned = removeWebpMetadata(file);
  if ((await inspectWebp([cleaned])) !== 'clean') {
    throw new Error('the metadata could not be removed');
  }
  await storage.putObject(key, cleaned, 'image/webp', { overwrite: true });

  // The researcher may have replaced the avatar in the meantime. The API
  // then deleted this object, and the write above brought it back.
  const profile = await prisma.researcher_profiles.findUnique({
    where: { user_id: userId },
    select: { avatar_storage_key: true },
  });
  if (profile?.avatar_storage_key !== key) await storage.deleteObject(key);
  stats.cleaned += 1;
}

try {
  const profiles = await prisma.researcher_profiles.findMany({
    where: { avatar_storage_key: { not: null } },
    select: { user_id: true, avatar_storage_key: true },
  });
  stats.avatars = profiles.length;

  for (const { user_id: userId, avatar_storage_key: key } of profiles) {
    try {
      await stripAvatar(userId, key);
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) {
        stats.missing += 1;
        continue;
      }
      stats.failed += 1;
      console.warn(
        `Failed for ${key}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  console.log(JSON.stringify(stats, null, 2));
  if (!apply && stats.withMetadata > 0) {
    console.log('Nothing was written. Run again with --apply to clean them.');
  }
  if (stats.failed > 0) process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
