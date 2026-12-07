// Writes the ROR institutions of Vietnam to a snapshot file, so that the
// setup of a new machine does not depend on the registry.
//
// Run with: pnpm db:institutions:export
//
// The snapshot is committed to the repository. It is refreshed by hand when
// the registry should be brought up to date, not by the seed. The seed
// only reads it.
//
// The snapshot holds Vietnam only. A researcher may have worked anywhere,
// and the dropdown that eventually offers every institution worldwide is
// fed by the online seed, which reads the whole registry from the Zenodo
// dump. The offline seed is the one a development machine and a CI run
// use, and Vietnam is what they need: it is small, it is committed, and it
// keeps the setup quick.
//
// The file is written in a stable order, so that refreshing it produces a
// small diff instead of rewriting the whole file.
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  fetchRorRecords,
  normalizeInstitution,
  recordIsActive,
  SNAPSHOT_VERSION,
  writeInstitutionSnapshot,
} from './ror.mjs';
import { log } from './openalex.mjs';

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * The snapshot file. It lives next to the scripts that read it, because it
 * belongs to the seed rather than to the schema.
 */
const SNAPSHOT_PATH = resolve(
  packageRoot,
  'scripts',
  'data',
  'ror-institutions-vn.json',
);

/**
 * The country the snapshot holds.
 *
 * Vietnam is the country the platform is built around.
 */
const COUNTRY = 'VN';

async function main() {
  log('Exporting the ROR institutions of Vietnam ...');
  log(`  country ${COUNTRY}`);
  log('');

  const { records, release } = await fetchRorRecords();

  const institutions = [];

  for (const record of records) {
    if (!recordIsActive(record)) {
      continue;
    }

    const normalized = normalizeInstitution(record);

    if (normalized.country_code !== COUNTRY) {
      continue;
    }

    institutions.push(normalized);
  }

  institutions.sort((a, b) => a.ror.localeCompare(b.ror));

  log('');
  log(`  institutions            ${institutions.length}`);
  log(`  with a Vietnamese name  ${institutions.filter((i) => i.name_vi).length}`);
  log(`  with aliases            ${institutions.filter((i) => i.aliases.length > 0).length}`);

  const snapshot = {
    version: SNAPSHOT_VERSION,
    source: 'ROR',
    release: {
      id: release.id,
      version: release.version,
      published: release.published,
    },
    country: COUNTRY,
    counts: {
      institutions: institutions.length,
    },
    institutions,
  };

  writeInstitutionSnapshot(SNAPSHOT_PATH, snapshot);

  log('');
  log('Export complete.');
  log(`  ${SNAPSHOT_PATH}`);
  log('');
  log('Commit the refreshed file together with the code that changed it.');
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
