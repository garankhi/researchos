// The offline reference seed.
//
// Run with: pnpm db:seed:institutions
//
// The seed reads the committed snapshot of the ROR registry and writes the
// institutions, the departments and the positions into the database. It
// needs no network: everything it reads is in the repository.
//
// This is the seed a new machine, a CI run and the e2e suite use. The
// online seed is the one that brings the whole registry in.
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { resolveDatabaseUrl, redactDatabaseUrl } from './database-url.mjs';
import { readInstitutionSnapshot } from './ror.mjs';
import { DEPARTMENTS, POSITIONS } from './reference-lists.mjs';
import {
  seedDepartments,
  seedInstitutions,
  seedPositions,
} from './seed-reference-data.mjs';
import { fail, log } from './openalex.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The snapshots the offline seed reads, in the order it prefers them.
 *
 * The whole registry is the better snapshot, so it comes first. It is not
 * committed — it is about fifty megabytes — so the committed Vietnam one
 * is the fallback, and the seed falls back to it silently rather than
 * failing: a developer who has never run the export still gets a working
 * dropdown.
 */
const SNAPSHOT_PATHS = [
  resolve(packageRoot, 'scripts', 'data', 'ror-institutions.json'),
  resolve(packageRoot, 'scripts', 'data', 'ror-institutions-vn.json'),
];

/**
 * Reads the first snapshot that exists.
 */
function readSnapshot() {
  for (const path of SNAPSHOT_PATHS) {
    if (existsSync(path)) {
      return { path, snapshot: readInstitutionSnapshot(path) };
    }
  }

  fail(
    `No institutions snapshot was found. Expected one of:\n` +
      SNAPSHOT_PATHS.map((path) => `  ${path}`).join('\n') +
      '\n\nRegenerate it with:\n' +
      '  pnpm db:institutions:export -- --country VN\n',
  );
}

async function main() {
  const databaseUrl = resolveDatabaseUrl();

  log('ResearchOS reference seed');
  log(`  database ${redactDatabaseUrl(databaseUrl)}`);
  log('');

  const { path: snapshotPath, snapshot } = readSnapshot();

  log(`  snapshot ${snapshotPath}`);
  log(`  release  ${snapshot.release?.version ?? 'unknown'}`);
  log('');

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    const records = snapshot.institutions;

    log(`  writing ${records.length} institution(s) ...`);

    const { idsByRor } = await seedInstitutions(prisma, records);

    log(`  writing ${DEPARTMENTS.length} department(s) ...`);

    await seedDepartments(prisma, DEPARTMENTS, idsByRor);

    log(`  writing ${POSITIONS.length} position(s) ...`);

    await seedPositions(prisma, POSITIONS);

    const counts = {
      institutions: await prisma.institutions.count(),
      aliases: await prisma.institution_aliases.count(),
      departments: await prisma.departments.count(),
      positions: await prisma.positions.count(),
    };

    log('');
    log('Reference seed complete.');
    log(`  institutions ${counts.institutions}`);
    log(`  aliases      ${counts.aliases}`);
    log(`  departments  ${counts.departments}`);
    log(`  positions    ${counts.positions}`);
  } finally {
    await prisma.$disconnect();
  }
}

try {
  await main();
} catch (error) {
  if (error?.name === 'SeedError') {
    process.stderr.write(`\n${error.message}\n`);
    process.exit(1);
  }

  throw error;
}
