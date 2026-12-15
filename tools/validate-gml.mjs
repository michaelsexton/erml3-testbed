#!/usr/bin/env node
/**
 * Encodes every feature of the dataset as ERML 3.0 GML (with the browser's writer, erml-gml.ts)
 * and validates the documents against the ERML 3.0 XSDs with xmllint.
 *
 *   node tools/validate-gml.mjs [--cache DIR] [--out DIR] [--limit N]
 *
 * --cache  where the imported OGC and ISO schemas are kept (default: .cache/schemas, gitignored)
 * --out    keep the GML documents in DIR (default: a temporary directory, removed afterwards)
 * --limit  validate only the first N features of each type (quick runs)
 *
 * The ERML XSDs import GML 3.2, SWE Common 2.0, GeoSciML Basic 4.1 and ISO 19115-3, which import
 * many more; relations to stratigraphic units use the GeoSciML 4.1 Extension
 * (gsmle:GeologicFeatureRelation), so documents are validated against a wrapper schema that imports
 * both. They are fetched once with curl (from schemas.opengis.net and schemas.isotc211.org, or
 * GitHub mirrors of them when those hosts are unreachable) and xmllint then runs offline through an
 * XML catalog. Needs curl and xmllint (libxml2-utils).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { register } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

register('./ts-resolve.mjs', import.meta.url);
const { featureToGml } = await import('../ui/src/app/erml-gml.ts');
const { DATA_FILES, FEATURE_TYPES } = await import('../ui/src/app/erml-schema.ts');

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = join(ROOT, 'ui', 'public', 'data');
const XSD = join(ROOT, 'ui', 'public', 'schemas', 'erml-3.0', 'earthresourceml.xsd');
const EXTENSION = 'http://schemas.opengis.net/gsml/4.1/geoSciMLExtension.xsd';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const CACHE = resolve(option('--cache', join(ROOT, '.cache', 'schemas')));
const LIMIT = Number(option('--limit', Infinity));
const keep = option('--out');

// ---------------------------------------------------------------- schemas

/** Canonical schema hosts, and where to fetch them from (first that answers wins). */
const MIRRORS = [
  ['http://schemas.opengis.net/', [
    'http://schemas.opengis.net/',
    'https://raw.githubusercontent.com/highsource/ogc-schemas/master/schemas/src/main/resources/ogc/',
  ]],
  ['https://schemas.isotc211.org/', [
    'https://schemas.isotc211.org/',
    'https://raw.githubusercontent.com/ISO-TC211/XML/master/schemas.isotc211.org/',
  ]],
  ['http://www.w3.org/', [
    'http://www.w3.org/',
    'https://raw.githubusercontent.com/highsource/ogc-schemas/master/demos/csw/2.0.2/schemas/w3c/',
  ]],
];

function localPath(url) {
  const { host, pathname } = new URL(url);
  return join(CACHE, host, pathname);
}

function download(url) {
  const target = localPath(url);
  if (existsSync(target)) return readFileSync(target, 'utf8');
  const [prefix, sources] = MIRRORS.find(([p]) => url.startsWith(p)) ?? [url, [url]];
  for (const source of sources) {
    const from = source + url.slice(prefix.length);
    const result = spawnSync('curl', ['-sfL', '--max-time', '60', from], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    if (result.status === 0 && result.stdout.includes('<')) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, result.stdout);
      return result.stdout;
    }
  }
  throw new Error(`cannot fetch ${url} (tried ${sources.length} source${sources.length > 1 ? 's' : ''})`);
}

/** Fetches every schema the ERML XSDs import, transitively. Returns the number of files. */
function fetchSchemas() {
  const seen = new Set();
  const queue = [];
  const visit = (text, base) => {
    for (const m of text.matchAll(/<(?:xs:|xsd:)?(?:import|include|redefine)\b[^>]*\bschemaLocation="([^"]+)"/g)) {
      const url = new URL(m[1], base).href;
      if (url.startsWith('file:') || seen.has(url)) continue;
      seen.add(url);
      queue.push(url);
    }
  };
  for (const file of ['earthresourceml.xsd', 'mine.xsd', 'mineralOccurrence.xsd']) {
    const path = join(dirname(XSD), file);
    visit(readFileSync(path, 'utf8'), pathToFileURL(path).href);
  }
  seen.add(EXTENSION);
  queue.push(EXTENSION);
  while (queue.length) {
    const url = queue.shift();
    visit(download(url), url);
  }
  return seen.size;
}

function writeCatalog() {
  const entries = MIRRORS.map(([prefix]) => {
    const host = new URL(prefix).host;
    const local = pathToFileURL(join(CACHE, host)).href + '/';
    return [prefix, prefix.replace(/^http:/, 'https:'), prefix.replace(/^https:/, 'http:')]
      .filter((p, i, all) => all.indexOf(p) === i)
      .map((p) => `  <rewriteSystem systemIdStartString="${p}" rewritePrefix="${local}"/>\n  <rewriteURI uriStartString="${p}" rewritePrefix="${local}"/>`)
      .join('\n');
  });
  const catalog = join(CACHE, 'catalog.xml');
  writeFileSync(catalog, `<?xml version="1.0"?>\n<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">\n${entries.join('\n')}\n</catalog>\n`);
  return catalog;
}

// ---------------------------------------------------------------- documents

const features = [];
for (const type of FEATURE_TYPES) {
  const collection = JSON.parse(readFileSync(join(DATA, DATA_FILES[type]), 'utf8'));
  features.push(...collection.features.slice(0, LIMIT));
}
const byIdentifier = new Map();
for (const type of FEATURE_TYPES) {
  for (const f of JSON.parse(readFileSync(join(DATA, DATA_FILES[type]), 'utf8')).features) byIdentifier.set(f.properties.identifier, f);
}

const count = fetchSchemas();
const catalog = writeCatalog();
// ERML and the GeoSciML Extension in one schema set
const wrapper = join(CACHE, 'erml-gsmle.xsd');
writeFileSync(wrapper, `<?xml version="1.0" encoding="UTF-8"?>
<schema xmlns="http://www.w3.org/2001/XMLSchema" elementFormDefault="qualified">
  <import namespace="http://xmlns.earthresourceml.org/EarthResource/3.0" schemaLocation="${pathToFileURL(XSD).href}"/>
  <import namespace="http://www.opengis.net/gsml/4.1/GeoSciML-Extension" schemaLocation="${EXTENSION}"/>
</schema>
`);
const out = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'erml-gml-'));
mkdirSync(out, { recursive: true });
const files = features.map((f) => {
  const path = join(out, `${f.id}.xml`);
  writeFileSync(path, featureToGml(f, { schemaLocation: '../schemas/erml-3.0/earthresourceml.xsd', resolve: (id) => byIdentifier.get(id) }));
  return path;
});

// ---------------------------------------------------------------- validate

const failures = [];
const BATCH = 150;
for (let i = 0; i < files.length; i += BATCH) {
  const batch = files.slice(i, i + BATCH);
  const result = spawnSync('xmllint', ['--noout', '--nonet', '--schema', wrapper, ...batch], {
    encoding: 'utf8',
    env: { ...process.env, XML_CATALOG_FILES: catalog },
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  for (const line of result.stderr.split('\n')) {
    if (!line || line.endsWith(' validates')) continue;
    if (/fails to validate$/.test(line)) continue;
    if (/Schemas parser warning .*Skipping import of schema/.test(line)) continue; // one schema reached by two URLs
    failures.push(line.replace(`${out}/`, ''));
  }
  if (result.status !== 0 && !failures.length) failures.push(result.stderr.trim() || `xmllint exited with ${result.status}`);
}
if (!keep) rmSync(out, { recursive: true, force: true });

if (failures.length) {
  console.error(failures.slice(0, 40).join('\n'));
  if (failures.length > 40) console.error(`... and ${failures.length - 40} more`);
  console.error(`\n${failures.length} schema error${failures.length === 1 ? '' : 's'} in ${files.length} GML documents`);
  process.exit(1);
}
console.log(`${files.length} GML documents valid against ERML 3.0 (${count} imported schemas, cached in ${CACHE})`);
