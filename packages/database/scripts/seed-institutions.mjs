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
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../dist/generated/prisma/client.js';
import { resolveDatabaseUrl, redactDatabaseUrl } from './database-url.mjs';
import { readInstitutionSnapshot } from './ror.mjs';
import { DEPARTMENTS, POSITIONS } from './reference-lists.mjs';
import {
  deactivateMissing,
  seedDepartments,
  seedInstitutions,
  seedPositions,
} from './seed-reference-data.mjs';
import { log } from './openalex.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The snapshot the offline seed reads.
 *
 * The snapshot of Vietnam, and only that one. The whole registry is
 * fifty megabytes and belongs to the online seed, which is the one that
 * will feed the cron job; a development machine and a CI run do not need
 * it, and reading it on every setup would cost a minute each time.
 */
const SNAPSHOT_PATH = resolve(
  packageRoot,
  'scripts',
  'data',
  'ror-institutions-vn.json',
);

async function main() {
  const databaseUrl = resolveDatabaseUrl();

  log('ResearchOS reference seed');
  log(`  database ${redactDatabaseUrl(databaseUrl)}`);
  log('');

  const snapshot = readInstitutionSnapshot(SNAPSHOT_PATH);

  log(`  snapshot ${SNAPSHOT_PATH}`);
  log(`  release  ${snapshot.release?.version ?? 'unknown'}`);
  log('');

  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const prisma = new PrismaClient({ adapter });

  try {
    const records = snapshot.institutions;

    log(`  writing ${records.length} institution(s) ...`);

    const { idsByRor, syncedAt } = await seedInstitutions(prisma, records);

    log(`  writing ${DEPARTMENTS.length} department(s) ...`);

    await seedDepartments(prisma, DEPARTMENTS, idsByRor);

    log(`  writing ${POSITIONS.length} position(s) ...`);

    await seedPositions(prisma, POSITIONS);

    const deactivated = await deactivateMissing(prisma, syncedAt);

    if (deactivated > 0) {
      log(`  deactivated ${deactivated} institution(s) outside Vietnam`);
    }

    const counts = {
      institutions: await prisma.institutions.count(),
      active: await prisma.institutions.count({ where: { is_active: true } }),
      aliases: await prisma.institution_aliases.count(),
      departments: await prisma.departments.count(),
      positions: await prisma.positions.count(),
    };

    log('');
    log('Reference seed complete.');
    log(`  institutions ${counts.institutions}`);
    log(`  active       ${counts.active}`);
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
