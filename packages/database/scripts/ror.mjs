// The ROR registry, as a reusable module.
//
// The institutions the platform knows about are mirrored from the Research
// Organization Registry. Two consumers use this module: the online seed,
// which reads the registry dump from Zenodo, and the export script, which
// writes what it read to a snapshot file. Keeping the fetching and the
// normalisation in one place means the snapshot and the online seed can
// never disagree about what a record looks like.
//
// ## Why the dump and not the API
//
// The ROR API is the obvious way to read the registry, and it is used for
// the small reads. It cannot be used for the full mirror: the list
// endpoint is capped at twenty records per page and five hundred pages, so
// ten thousand records are as much as one query can reach, and the registry
// holds a hundred and forty-eight thousand active ones. Reading the whole
// registry through the API would mean tens of thousands of requests against
// a shared public service, which is both slow and the kind of load the
// service does not exist to carry.
//
// The dump is one file, published monthly under CC0, and it is the
// supported way to take the whole registry. So the full mirror reads the
// dump, and the API stays out of it.
//
// ## The ROR identifier
//
// A ROR id is the last path segment of the record URL — "03esj4g97" for
// "https://ror.org/03esj4g97". It is nine characters long and it is the
// identity of the institution: it survives the renames and the merges that
// break a display name, so the history of a researcher who worked there
// stays attached to the same row.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { unzipSync } from 'fflate';
import { fail, log } from './openalex.mjs';

/**
 * The ROR API root.
 *
 * The API is used for the single-record read, not for the full mirror.
 */
export const ROR_API = 'https://api.ror.org/v2';

/**
 * The Zenodo concept that holds the ROR data releases.
 *
 * The dump is published under this concept, and the releases are the
 * versions of it.
 */
export const ROR_DUMP_CONCEPT = '10.5281/zenodo.6347574';

/**
 * The user agent sent with every request.
 *
 * ROR asks for a contact address in the user agent, and a shared public
 * service deserves to be able to reach the person who is using it.
 */
export const ROR_USER_AGENT = 'ResearchOS institutions seed (mailto:dev@researchos.local)';

/**
 * The number of attempts for a request that fails with a transient error.
 */
const FETCH_ATTEMPTS = 4;

/**
 * The base delay between the attempts, in milliseconds.
 */
const FETCH_RETRY_BASE_MS = 2000;

/**
 * The status codes that are worth retrying.
 *
 * A rate limit and a gateway timeout both mean the same thing here: the
 * request was fine, the server was busy. A 404 is a wrong URL and a 400 is
 * a wrong parameter, so neither is retried.
 */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/**
 * Waits for the given number of milliseconds.
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * The ROR id of a record: the last segment of its URL.
 *
 * The registry writes the id as a full URL, and the id itself is the last
 * segment of it.
 */
export function rorId(record) {
  const url = record?.id;

  if (typeof url !== 'string' || url.length === 0) {
    fail(`A ROR record has no id: ${JSON.stringify(record).slice(0, 200)}`);
  }

  const id = url.replace(/\/+$/, '').split('/').pop();

  if (!id) {
    fail(`A ROR record has no id: ${url}`);
  }

  return id;
}

/**
 * The names of a ROR record, keyed by language.
 *
 * A record carries three kinds of name: the display name (the one the
 * registry shows), the labels (the same name in another language) and the
 * acronyms. The labels are the ones that matter here — a Vietnamese
 * institution carries "Trường Đại học FPT" as a `vi` label — and the
 * display name is the fallback for the languages the registry has no label
 * for.
 */
export function recordNames(record) {
  const labels = new Map();
  const display = { value: null, lang: null };

  for (const name of record?.names ?? []) {
    const types = name?.types ?? [];
    const value = name?.value;

    if (typeof value !== 'string' || value.length === 0) {
      continue;
    }

    if (types.includes('ror_display')) {
      display.value = value;
      display.lang = name.lang ?? null;
    }

    if (types.includes('label')) {
      // A display name is often a label as well — the registry lists the
      // name it shows and the language it is written in, and the two
      // overlap. The label is kept, because it is what carries the
      // language.
      const lang = name.lang ?? '';

      if (!labels.has(lang)) {
        labels.set(lang, value);
      }
    }
  }

  return { labels, display };
}

/**
 * The aliases of a ROR record: the alternative names it is known by.
 *
 * "ĐH FPT", "FPT University" and "Trường Đại học FPT" all name the same
 * institution, and a researcher types the spelling they know rather than
 * the one the registry happens to use. The aliases are therefore part of
 * what the dropdown searches over.
 *
 * The acronym is an alias as well — "FPTU" finds nothing otherwise — and
 * the names that are already the display name or the Vietnamese label are
 * dropped, because they are not alternatives to anything.
 */
export function recordAliases(record) {
  const { labels, display } = recordNames(record);

  const known = new Set(
    [display.value, ...labels.values()].filter(
      (value) => typeof value === 'string' && value.length > 0,
    ),
  );

  const aliases = [];

  for (const name of record?.names ?? []) {
    const types = name?.types ?? [];

    if (!types.includes('alias') && !types.includes('acronym')) {
      continue;
    }

    const value = name?.value;

    if (typeof value !== 'string' || value.length === 0) {
      continue;
    }

    if (known.has(value)) {
      continue;
    }

    aliases.push(value);
  }

  return [...new Set(aliases)];
}

/**
 * The country of a ROR record.
 *
 * The country lives on the geonames details of a location. A record can
 * have more than one location, and the first one is the one the registry
 * itself leads with.
 */
export function recordCountry(record) {
  const location = record?.locations?.[0];

  return location?.geonames_details?.country_code ?? null;
}

/**
 * The country subdivision of a ROR record: the state, province or region.
 *
 * It is the subdivision code rather than the name, because the code is
 * what a country list joins on. "HN" is the code of Hanoi; the name
 * would have to be translated and would drift.
 */
export function recordCountrySubdivision(record) {
  const location = record?.locations?.[0];

  return location?.geonames_details?.country_subdivision_code ?? null;
}

/**
 * The city of a ROR record.
 *
 * The registry carries it on the geonames details of the location. It is
 * what the affiliation form shows next to the country, and it is why the
 * form does not ask the researcher for it.
 */
export function recordCity(record) {
  const location = record?.locations?.[0];

  const name = location?.geonames_details?.name;

  return typeof name === 'string' && name.trim() !== '' ? name.trim() : null;
}

/**
 * The types of a ROR record: the kinds of organisation it is.
 *
 * The registry types an institution in more than one way more often than
 * not — a university is an education and a funder at the same time — so
 * this is a list and not a single value.
 */
export function recordTypes(record) {
  const types = [];

  for (const type of record?.types ?? []) {
    const value = typeof type === 'string' ? type.trim() : '';

    if (value && !types.includes(value)) {
      types.push(value);
    }
  }

  return types;
}

/**
 * The moment a ROR record was last changed.
 *
 * It is the record's own last-modified date, and it is what tells a stale
 * mirror from a current one.
 */
export function recordUpdatedAt(record) {
  const value = record?.admin?.last_modified?.date;

  if (typeof value !== 'string') {
    return null;
  }

  const date = new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The diacritic-free, lowercased form of a name.
 *
 * A researcher types "Truong Dai hoc FPT" as readily as "Trường Đại học
 * FPT", and both have to find the same institution. The folding is done
 * here rather than in the database, because PostgreSQL's `unaccent`
 * extension has to be installed on the server and is not part of the
 * schema.
 *
 * The `đ` is mapped by hand. It is a Vietnamese letter that Unicode treats
 * as a letter of its own rather than as a base letter with a mark, so the
 * normalisation leaves it alone and it would never match a `d`. The
 * registry uses it heavily, and a search for "Dai hoc" has to find "Đại
 * học".
 */
export function foldSearchText(value) {
  return String(value ?? '')
    .replace(/[đĐ]/g, (character) => (character === 'đ' ? 'd' : 'D'))
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalises a ROR record into the row the institutions table holds.
 *
 * The snapshot stores exactly these fields, so the online seed and the
 * local seed write the same columns from the same values.
 */
export function normalizeInstitution(record) {
  const { labels, display } = recordNames(record);
  const aliases = recordAliases(record);

  const name = display.value ?? labels.get('en') ?? labels.get('') ?? null;

  if (!name) {
    fail(`A ROR record has no name: ${JSON.stringify(record).slice(0, 200)}`);
  }

  const nameVi = labels.get('vi') ?? null;

  return {
    ror: rorId(record),
    name,
    name_vi: nameVi,
    country_code: recordCountry(record),
    country_subdivision_code: recordCountrySubdivision(record),
    city: recordCity(record),
    types: recordTypes(record),
    aliases,
    search_text: foldSearchText([name, nameVi, ...aliases].filter(Boolean).join(' ')),
    source_updated_at: recordUpdatedAt(record)?.toISOString() ?? null,
  };
}

/**
 * The status of a ROR record.
 *
 * An inactive record is one that no longer operates, and a withdrawn one
 * has been taken out of the registry. Both are kept out of the mirror:
 * the platform offers the institutions a researcher can currently be at,
 * and a record that has been merged away would send them to a row that no
 * longer means anything.
 */
export function recordIsActive(record) {
  return record?.status === 'active';
}

/**
 * Reads the latest ROR data release from Zenodo.
 *
 * The concept holds every release, and the releases are the versions of
 * it. The latest one is the current registry.
 */
export async function fetchLatestRelease() {
  const url = `https://zenodo.org/api/records?q=conceptdoi:%22${encodeURIComponent(
    ROR_DUMP_CONCEPT,
  )}%22&sort=mostrecent&size=1`;

  const body = await fetchJson(url);

  const record = body?.hits?.hits?.[0];

  if (!record) {
    fail(`Zenodo has no ROR data release for the concept ${ROR_DUMP_CONCEPT}.`);
  }

  const file = (record.files ?? []).find((entry) => entry.key?.endsWith('.zip'));

  if (!file) {
    fail(`The ROR release ${record.id} has no zip file.`);
  }

  return {
    id: record.id,
    version: record.metadata?.version ?? null,
    published: record.metadata?.publication_date ?? null,
    file: file.key,
    size: file.size ?? null,
    url: file.links?.self ?? null,
  };
}

/**
 * Fetches a URL and reads it as JSON.
 *
 * A transient failure is retried, because both the registry and the
 * archive that serves it are shared.
 */
async function fetchJson(url) {
  let lastError;

  for (let attempt = 1; attempt <= FETCH_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { 'User-Agent': ROR_USER_AGENT },
      });

      if (response.ok) {
        return response.json();
      }

      if (!RETRYABLE_STATUS.has(response.status)) {
        fail(
          `The request failed: ${response.status} ${response.statusText}\n  ${url}`,
        );
      }

      lastError = `${response.status} ${response.statusText}`;
    } catch (error) {
      lastError = error.message;
    }

    if (attempt < FETCH_ATTEMPTS) {
      const delay = FETCH_RETRY_BASE_MS * attempt;

      log(`  retrying in ${delay / 1000}s (attempt ${attempt}/${FETCH_ATTEMPTS})`);

      await sleep(delay);
    }
  }

  fail(`The request failed after ${FETCH_ATTEMPTS} attempts: ${lastError}\n  ${url}`);
}

/**
 * Downloads the ROR data release and reads the records out of it.
 *
 * The release is a zip holding one JSON file, and the file holds the whole
 * registry as an array of records.
 */
export async function fetchRorRecords() {
  const release = await fetchLatestRelease();

  log(`  release ${release.version ?? release.id} (${release.file})`);

  if (!release.url) {
    fail(`The ROR release ${release.id} has no download url.`);
  }

  const response = await fetch(release.url, {
    headers: { 'User-Agent': ROR_USER_AGENT },
  });

  if (!response.ok) {
    fail(
      `The ROR release could not be downloaded: ${response.status} ${response.statusText}\n  ${release.url}`,
    );
  }

  const bytes = new Uint8Array(await response.arrayBuffer());

  log(`  downloaded ${(bytes.length / 1e6).toFixed(1)}MB, unpacking ...`);

  const entries = unzipSync(bytes);

  const names = Object.keys(entries);

  const jsonName = names.find((name) => name.endsWith('.json'));

  if (!jsonName) {
    fail(`The ROR release has no JSON file: ${names.join(', ')}`);
  }

  log(`  parsing ${jsonName} ...`);

  const records = JSON.parse(new TextDecoder().decode(entries[jsonName]));

  if (!Array.isArray(records)) {
    fail(`The ROR release is not a list of records.`);
  }

  log(`  ${records.length} record(s)`);

  return { records, release };
}

/**
 * The schema version of a snapshot file.
 *
 * The seed checks it, so a snapshot written by an older version of the
 * export script is rejected instead of being read in a way that would seed
 * the wrong columns.
 *
 * Version 2 adds the country subdivision and the city, which the
 * affiliation form reads to show where an institution is.
 */
export const SNAPSHOT_VERSION = 2;

/**
 * Reads the ROR records of a snapshot file.
 *
 * The snapshot is the trimmed form of the release: the columns the
 * institutions table holds, and nothing else.
 *
 * The version is checked, because the columns of a snapshot written by an
 * older version of the export script do not match the columns of the
 * table, and reading it anyway would seed the wrong values.
 */
export function readInstitutionSnapshot(path) {
  if (!existsSync(path)) {
    fail(
      `The institutions snapshot is missing: ${path}\n` +
        'Regenerate it with:\n' +
        '  pnpm db:institutions:export\n',
    );
  }

  let snapshot;

  try {
    snapshot = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    fail(`The institutions snapshot is not valid JSON: ${error.message}`);
  }

  if (snapshot?.version !== SNAPSHOT_VERSION) {
    fail(
      `The institutions snapshot has the version ${snapshot?.version ?? 'none'}, ` +
        `but this seed reads the version ${SNAPSHOT_VERSION}.\n` +
        `  ${path}\n` +
        'Regenerate it with:\n' +
        '  pnpm db:institutions:export\n',
    );
  }

  if (!Array.isArray(snapshot?.institutions)) {
    fail(`The institutions snapshot has no institutions list.`);
  }

  return snapshot;
}

/**
 * Writes the institutions snapshot to a file.
 *
 * The file is written in a stable order, so that refreshing it produces a
 * small diff instead of rewriting the whole file.
 */
export function writeInstitutionSnapshot(path, snapshot) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
}
