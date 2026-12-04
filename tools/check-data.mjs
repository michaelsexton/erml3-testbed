#!/usr/bin/env node
/**
 * Checks the ERML 3.0 JSON dataset in ui/public/data/ against the encoding
 * (docs/2-specification/erml-json.md, ui/src/app/erml-schema.ts). No dependencies.
 *
 *   node tools/check-data.mjs [data directory]
 *
 * - every member is a property the class allows, in the right shape, with ERML cardinality
 * - ids are valid gml:ids and unique across the dataset
 * - every link resolves to a feature of the right type, with its name as the title
 * - links that ERML records in both directions agree (parent/child, mine/activity, plant/mine, ...)
 * - references by gml:id (commodityOfInterest) point at a commodity in the dataset
 * - every vocabulary term is in vocabularies.json, with its label as the title
 * - every geologic unit in the lexicon that a feature points at is titled with its lexicon name
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLASSES, DATA_FILES, FEATURE_TYPES, IDENTIFIER_BASE, LEXICON_FILE, VOCABULARY_FILE, classOf } from '../ui/src/app/erml-schema.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = process.argv[2] ?? join(ROOT, 'ui', 'public', 'data');

const errors = [];
const fail = (where, message) => errors.push(`${where}: ${message}`);

const NCNAME = /^[A-Za-z_][\w.-]*$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const URI = /^https?:\/\/\S+$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const validDate = (s) => typeof s === 'string' && DATE.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

// ---------------------------------------------------------------- load

const features = [];
for (const featureType of FEATURE_TYPES) {
  const file = DATA_FILES[featureType];
  let collection;
  try {
    collection = JSON.parse(readFileSync(join(DATA, file), 'utf8'));
  } catch (e) {
    fail(file, `cannot read: ${e.message}`);
    continue;
  }
  if (collection.type !== 'FeatureCollection') fail(file, 'not a FeatureCollection');
  if (collection.featureType !== featureType) fail(file, `featureType should be ${featureType}`);
  if (!Array.isArray(collection.sources) || !collection.sources.length || collection.sources.some((s) => !s?.id || !s.title || !s.licence)) {
    fail(file, '"sources" must list each source with id, title and licence');
  }
  if (!Array.isArray(collection.features)) {
    fail(file, 'no features array');
    continue;
  }
  const ids = collection.features.map((f) => f.id);
  if (ids.some((id, i) => i > 0 && String(ids[i - 1]).localeCompare(String(id)) > 0)) fail(file, 'features are not sorted by id');
  for (const f of collection.features) features.push({ file, feature: f });
}

let vocab = { concepts: {} };
try {
  vocab = JSON.parse(readFileSync(join(DATA, VOCABULARY_FILE), 'utf8'));
} catch (e) {
  fail(VOCABULARY_FILE, `cannot read: ${e.message}`);
}
let lexicon = { units: {} };
try {
  lexicon = JSON.parse(readFileSync(join(DATA, LEXICON_FILE), 'utf8'));
} catch (e) {
  fail(LEXICON_FILE, `cannot read: ${e.message}`);
}

// ---------------------------------------------------------------- structure

const allIds = new Map();
const byIdentifier = new Map();

function claimId(id, where) {
  if (typeof id !== 'string' || !NCNAME.test(id)) return fail(where, `"${id}" is not a valid gml:id`);
  if (allIds.has(id)) return fail(where, `id ${id} is also used at ${allIds.get(id)}`);
  allIds.set(id, where);
}

function checkRef(v, where, { local = false, needHref = true } = {}) {
  if (!isObject(v)) return fail(where, 'expected { href, title }');
  for (const key of Object.keys(v)) if (key !== 'href' && key !== 'title') fail(where, `unexpected member "${key}"`);
  if (v.title !== undefined && (typeof v.title !== 'string' || !v.title)) fail(where, 'title must be a non-empty string');
  if (v.href === undefined) {
    if (needHref) fail(where, 'missing href');
    else if (v.title === undefined) fail(where, 'needs href or title');
    return;
  }
  if (local ? !/^(https?:\/\/\S+)?#[A-Za-z_][\w.-]*$/.test(v.href) : !URI.test(v.href)) fail(where, `bad href "${v.href}"`);
}

function checkValue(prop, v, where, nested) {
  switch (prop.kind) {
    case 'string': if (typeof v !== 'string' || !v.trim()) fail(where, 'expected a non-empty string'); break;
    case 'boolean': if (typeof v !== 'boolean') fail(where, 'expected true or false'); break;
    case 'integer': if (!Number.isInteger(v)) fail(where, 'expected an integer'); break;
    case 'term': case 'link': case 'external': checkRef(v, where); break;
    case 'local': checkRef(v, where, { local: true }); break;
    case 'category': checkRef(v, where, { needHref: false }); break;
    case 'quantity':
      if (!isObject(v) || !Number.isFinite(v.value) || typeof v.uom !== 'string' || !v.uom) fail(where, 'expected { value: number, uom }');
      else if (Object.keys(v).some((k) => k !== 'value' && k !== 'uom')) fail(where, 'quantity takes only value and uom');
      break;
    case 'range':
    case 'gsmlRange':
      if (!isObject(v) || !Number.isFinite(v.min) || !Number.isFinite(v.max) || typeof v.uom !== 'string') fail(where, 'expected { min, max, uom }');
      else if (v.min > v.max) fail(where, 'min is greater than max');
      break;
    case 'instant':
      if (v === null) { if (!prop.nillable) fail(where, 'null is not allowed here'); }
      else if (!validDate(v)) fail(where, `"${v}" is not a YYYY-MM-DD date`);
      break;
    case 'period':
      if (!isObject(v)) { fail(where, 'expected { begin, end }'); break; }
      if (v.begin !== null && !validDate(v.begin)) fail(where, `begin "${v.begin}" is not a date or null`);
      if (v.end !== null && v.end !== 'now' && !validDate(v.end)) fail(where, `end "${v.end}" is not a date, null or "now"`);
      if (validDate(v.begin) && validDate(v.end) && v.begin > v.end) fail(where, 'begin is after end');
      break;
    case 'citation':
      if (!isObject(v) || typeof v.title !== 'string' || !v.title) { fail(where, 'expected { title }'); break; }
      for (const key of Object.keys(v)) if (!['title', 'otherCitationDetails', 'onlineResource'].includes(key)) fail(where, `citation has no member "${key}"`);
      if (v.otherCitationDetails !== undefined && (typeof v.otherCitationDetails !== 'string' || !v.otherCitationDetails.trim())) fail(where, 'otherCitationDetails must be a non-empty string');
      if (v.onlineResource !== undefined && !URI.test(v.onlineResource)) fail(where, `onlineResource "${v.onlineResource}" is not a URL`);
      break;
    case 'object': {
      if (!isObject(v)) { fail(where, 'expected an object'); break; }
      const classes = prop.classes ?? [];
      const name = classes.length > 1 ? v.class : classes[0];
      if (classes.length > 1 && !classes.includes(name)) { fail(where, `"class" must be one of ${classes.join(', ')}`); break; }
      checkObject(CLASSES[name], v, where, nested, classes.length > 1);
      break;
    }
  }
}

function checkObject(def, value, where, nested, hasClass = false) {
  const allowed = new Set(def.props.map((p) => p.key));
  if (def.feature) ['id', 'identifier', 'name'].forEach((k) => allowed.add(k));
  if (def.feature || def.generatedId) allowed.add('description');
  if (hasClass) allowed.add('class');
  if (value.description !== undefined && (typeof value.description !== 'string' || !value.description.trim())) fail(where, 'description must be a non-empty string');
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) fail(where, `${def.name} has no member "${key}"`);
  }
  if (def.feature && nested) claimId(value.id, where);
  for (const prop of def.props) {
    const v = value[prop.key];
    const at = `${where}.${prop.key}`;
    if (v === undefined) {
      if (prop.min > 0) fail(where, `${def.name} needs "${prop.key}"`);
      continue;
    }
    if (v === null && prop.kind !== 'instant') {
      if (!prop.nillable) fail(at, 'null is not allowed here');
      continue;
    }
    if (prop.max > 1) {
      if (!Array.isArray(v)) { fail(at, 'expected an array'); continue; }
      if (v.length === 0) fail(at, 'empty array: omit the member instead');
      if (v.length < prop.min) fail(at, `needs at least ${prop.min}`);
      v.forEach((item, i) => checkValue(prop, item, `${at}[${i}]`, true));
    } else {
      if (Array.isArray(v)) { fail(at, 'expected a single value, not an array'); continue; }
      checkValue(prop, v, at, true);
    }
  }
}

for (const { file, feature: f } of features) {
  const where = `${file} ${f?.id ?? '(no id)'}`;
  if (!isObject(f) || f.type !== 'Feature') { fail(where, 'not a GeoJSON Feature'); continue; }
  for (const key of Object.keys(f)) {
    if (!['type', 'id', 'featureType', 'geometry', 'properties'].includes(key)) fail(where, `unexpected member "${key}"`);
  }
  claimId(f.id, where);
  const located = classOf(String(f.featureType)).props.some((prop) => prop.key === 'occurrence');
  if (!located) {
    if (f.geometry !== null) fail(where, `${f.featureType} has no location: geometry must be null`);
  } else {
    const [lon, lat] = f.geometry?.coordinates ?? [];
    if (f.geometry?.type !== 'Point' || !Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lon) > 180 || Math.abs(lat) > 90) {
      fail(where, 'geometry must be a Point with [lon, lat]');
    }
  }
  const p = f.properties;
  if (!isObject(p)) { fail(where, 'no properties'); continue; }
  if (typeof p.identifier !== 'string' || !p.identifier.startsWith(IDENTIFIER_BASE)) fail(where, `identifier must start with ${IDENTIFIER_BASE}`);
  else if (byIdentifier.has(p.identifier)) fail(where, `identifier ${p.identifier} is used twice`);
  else byIdentifier.set(p.identifier, f);
  if (typeof p.name !== 'string' || !p.name.trim()) fail(where, 'needs a name');
  checkObject(classOf(f.featureType), p, where, false);
}

// ---------------------------------------------------------------- references

const list = (v) => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const hrefs = (v) => list(v).map((r) => r?.href);
const VOCAB_HOSTS = /^(http:\/\/(resource\.geosciml\.org\/classifier\/|example\.org\/erml3-test\/vocab\/)|https:\/\/pid\.geoscience\.gov\.au\/def\/voc\/)/;

/** Calls visit(def, prop, value, where) for every property value in a feature, nested objects included. */
function walk(def, value, where, visit) {
  for (const prop of def.props) {
    list(value[prop.key]).forEach((item, i) => {
      const at = prop.max > 1 ? `${where}.${prop.key}[${i}]` : `${where}.${prop.key}`;
      visit(def, prop, item, at);
      if (prop.kind === 'object' && isObject(item)) {
        const name = (prop.classes ?? []).length > 1 ? item.class : prop.classes[0];
        if (CLASSES[name]) walk(CLASSES[name], item, at, visit);
      }
    });
  }
}

// gml:ids of nested objects, by the identifier of the feature that holds them: "#id" references resolve here
const nested = new Map();
for (const { feature: f } of features) {
  const ids = new Map();
  walk(classOf(String(f.featureType)), f.properties ?? {}, '', (def, prop, item) => {
    if (prop.kind === 'object' && isObject(item) && typeof item.id === 'string') {
      ids.set(item.id, (prop.classes ?? []).length > 1 ? item.class : prop.classes[0]);
    }
  });
  nested.set(f.properties?.identifier, ids);
}

const LOCAL_TARGETS = { commodityOfInterest: 'Commodity' };

for (const { file, feature: f } of features) {
  const p = f.properties ?? {};
  walk(classOf(String(f.featureType)), p, `${file} ${f.id}`, (def, prop, ref, at) => {
    if (!isObject(ref)) return;
    if (prop.kind === 'link') {
      const target = byIdentifier.get(ref.href);
      if (!target) return fail(at, `${ref.href} does not resolve`);
      if (!prop.targets.includes(target.featureType)) return fail(at, `${ref.href} is a ${target.featureType}, expected ${prop.targets.join(' or ')}`);
      if (ref.title !== undefined && ref.title !== target.properties.name) fail(at, `title "${ref.title}" is not the target's name "${target.properties.name}"`);
      if (prop.reverse && !hrefs(target.properties[prop.reverse]).includes(p.identifier)) {
        fail(at, `${target.id} does not link back with "${prop.reverse}"`);
      }
    } else if (prop.kind === 'local' && typeof ref.href === 'string') {
      const [owner, id] = ref.href.startsWith('#') ? [p.identifier, ref.href.slice(1)] : ref.href.split('#');
      const found = nested.get(owner)?.get(id);
      if (!found) fail(at, `${ref.href} does not resolve to an object in the dataset`);
      else if (LOCAL_TARGETS[prop.key] && found !== LOCAL_TARGETS[prop.key]) fail(at, `${ref.href} is a ${found}, expected ${LOCAL_TARGETS[prop.key]}`);
    } else if (prop.kind === 'external' && typeof ref.href === 'string') {
      const unit = lexicon.units?.[ref.href];
      if (unit && ref.title !== unit.name) fail(at, `title "${ref.title}" is not the lexicon name "${unit.name}"`);
    } else if ((prop.kind === 'term' || prop.kind === 'category') && typeof ref.href === 'string' && VOCAB_HOSTS.test(ref.href)) {
      const concept = vocab.concepts[ref.href];
      if (!concept) fail(at, `${ref.href} is not in ${VOCABULARY_FILE}`);
      else if (ref.title !== undefined && ref.title !== concept.label) fail(at, `title "${ref.title}" is not the vocabulary label "${concept.label}"`);
    }
  });
  if (f.featureType === 'er:MineralOccurrence') {
    const ranks = list(p.commodityDescription).map((c) => c.commodityRank).filter((r) => r !== undefined);
    if (new Set(ranks).size !== ranks.length) fail(`${file} ${f.id}.commodityDescription`, 'commodity ranks repeat');
  }
}

// ---------------------------------------------------------------- report

if (errors.length) {
  console.error(errors.slice(0, 50).join('\n'));
  if (errors.length > 50) console.error(`... and ${errors.length - 50} more`);
  console.error(`\n${errors.length} problem${errors.length === 1 ? '' : 's'} in ${DATA}`);
  process.exit(1);
}
const counts = FEATURE_TYPES.map((t) => `${features.filter((x) => x.feature.featureType === t).length} ${t}`).join(', ');
console.log(`${DATA} is valid: ${counts}, ${allIds.size} gml:ids`);
