#!/usr/bin/env node
/**
 * Generates the ERML 3.0 dataset in ui/public/data/ (no dependencies).
 *
 *   node tools/generate-data.mjs            write the GeoJSON files and the geologic unit lexicon
 *   node tools/generate-data.mjs --check    fail if the committed files differ from a fresh run
 *
 * The dataset has two parts that never mix within a feature:
 *
 * - Geoscience Australia features (tools/ga-features.mjs), built from the GA sources harvested into
 *   tools/ga/ by tools/harvest_ga.py: real deposits, mines, mining activities, processing plants and
 *   metallogenic events, with only the values GA publishes. Identifiers under .../id/ga/.
 * - Synthetic features (this file): invented names, places, tonnages, grades and dates in plausible
 *   provinces, filling every ERML property that GA has no values for, so the whole standard is shown.
 *   No synthetic feature describes a real deposit or mine. Identifiers under .../id/ (not ga/).
 *
 * Every vocabulary term is real where a community vocabulary exists: CGI and EarthResourceML terms,
 * and ICS chart units for geological ages. The terms are read from vocabularies.json (built by
 * tools/build_vocabularies.py), so a term that isn't published stops the run.
 *
 * The output follows docs/2-specification/erml-json.md and passes tools/check-data.mjs. The run is
 * deterministic (seeded), so a re-run diffs cleanly.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CLASSES, DATA_FILES, IDENTIFIER_BASE, LEXICON_FILE, VOCABULARY_FILE, classOf } from '../ui/src/app/erml-schema.ts';
import { buildGaFeatures } from './ga-features.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'ui', 'public', 'data');
const SEED = 20261203;
const NOW = 2026;

// ---------------------------------------------------------------- deterministic randomness

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(SEED);
const between = (a, b) => a + (b - a) * rand();
const logBetween = (a, b) => Math.exp(between(Math.log(a), Math.log(b)));
const int = (a, b) => Math.floor(between(a, b + 1));
const pick = (list) => list[Math.floor(rand() * list.length)];
const chance = (p) => rand() < p;
const sig = (x, n = 3) => Number(x.toPrecision(n));
const dp = (x, n) => Number(x.toFixed(n));
const shuffle = (list) => list.map((v) => [rand(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
function weighted(pairs) {
  const total = pairs.reduce((sum, [, w]) => sum + w, 0);
  let r = rand() * total;
  for (const [value, w] of pairs) if ((r -= w) < 0) return value;
  return pairs[pairs.length - 1][0];
}
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- vocabularies

const VOCAB = JSON.parse(readFileSync(join(OUT, VOCABULARY_FILE), 'utf8'));
const CGI = 'http://resource.geosciml.org/classifier/cgi/';
const ICS = 'http://resource.geosciml.org/classifier/ics/ischart/';
const SYN = 'http://example.org/erml3-test/vocab/';
const ID = IDENTIFIER_BASE;

/** A vocabulary term as { href, title }; the title is the published label. Unknown terms stop the run. */
function term(href) {
  const concept = VOCAB.concepts[href];
  if (!concept) throw new Error(`${href} is not in ${VOCABULARY_FILE}`);
  return { href, title: concept.label };
}
const cgi = (vocab, slug) => term(`${CGI}${vocab}/${slug}`);
const syn = (vocab, slug) => term(`${SYN}${vocab}/${slug}`);
const lith = (slug) => cgi('lithology', slug);

/** ICS units with ages, deepest rank first, for finding the unit that contains an age. */
const RANK_DEPTH = { 'Super-Eon': 0, Eon: 1, Era: 2, Period: 3, Epoch: 5, Age: 6 };
const ICS_UNITS = Object.entries(VOCAB.concepts)
  .filter(([href, c]) => href.startsWith(ICS) && c.begin !== undefined && c.rank in RANK_DEPTH)
  .sort((a, b) => RANK_DEPTH[b[1].rank] - RANK_DEPTH[a[1].rank] || a[0].localeCompare(b[0]));
/** The finest ICS unit (no finer than `rank`) that contains `ma` million years ago. */
function unitAt(ma, rank = 'Age') {
  const found = ICS_UNITS.find(([, c]) => RANK_DEPTH[c.rank] <= RANK_DEPTH[rank] && c.begin >= ma && ma >= c.end);
  if (!found) throw new Error(`no ICS unit contains ${ma} Ma`);
  return term(found[0]);
}

// ---------------------------------------------------------------- commodities and deposit styles

/**
 * grade [uom, lo, hi] for the major commodity, co [lo, hi] as a by-product, amount [uom, factor]
 * converts Mt × grade to contained metal, product [slug, grade uom, lo, hi] is the saleable product,
 * use: CGI end-use potential.
 */
const COMMODITIES = {
  gold: { grade: ['g/t', 0.8, 6], co: [0.1, 0.9], amount: ['koz', 32.1507], product: ['gold-dore', '%', 80, 92], use: ['metal-ore'] },
  silver: { grade: ['g/t', 30, 250], co: [3, 60], amount: ['Moz', 0.0321507], use: ['metal-ore'] },
  copper: { grade: ['%', 0.4, 3], co: [0.05, 0.6], amount: ['kt', 10], product: ['copper-concentrate', '%', 22, 32], use: ['metal-ore', 'metal-industry'] },
  'iron-ore': { grade: ['%', 56, 64], product: ['iron-ore-fines', '%', 58, 63], use: ['metal-ore', 'metal-industry'] },
  nickel: { grade: ['%', 0.8, 3.5], co: [0.1, 0.6], amount: ['kt', 10], product: ['nickel-concentrate', '%', 11, 16], use: ['metal-ore', 'metal-industry'] },
  cobalt: { grade: ['%', 0.05, 0.2], co: [0.02, 0.12], amount: ['kt', 10], use: ['metal-ore', 'chemicals'] },
  zinc: { grade: ['%', 4, 14], co: [1, 6], amount: ['kt', 10], product: ['zinc-concentrate', '%', 48, 55], use: ['metal-ore', 'metal-industry'] },
  lead: { grade: ['%', 2, 9], co: [0.5, 5], amount: ['kt', 10], product: ['lead-concentrate', '%', 55, 70], use: ['metal-ore'] },
  uranium: { grade: ['%', 0.04, 0.4], co: [0.01, 0.05], amount: ['kt', 10], product: ['uranium-oxide-concentrate', '%', 80, 90], use: ['nuclear-energy-source', 'energy-minerals'] },
  'manganese-ore': { grade: ['%', 36, 48], product: ['manganese-lump', '%', 40, 46], use: ['metal-ore', 'metal-industry'] },
  lithium: { grade: ['%', 0.9, 1.6], product: ['spodumene-concentrate', '%', 5.5, 6.2], use: ['metal-ore', 'chemicals'] },
  tantalum: { grade: ['ppm', 100, 400], co: [60, 250], product: ['tantalum-concentrate', '%', 25, 35], use: ['metal-ore'] },
  bauxite: { grade: ['%', 40, 52], product: ['bauxite', '%', 45, 52], use: ['metal-ore', 'chemicals'] },
  ilmenite: { grade: ['%', 2, 8], product: ['ilmenite-concentrate', '%', 50, 60], use: ['industrial-minerals', 'metal-ore'] },
  rutile: { grade: ['%', 0.2, 1], co: [0.1, 0.6], use: ['industrial-minerals'] },
  zircon: { grade: ['%', 0.3, 1.5], co: [0.2, 1.2], product: ['zircon-concentrate', '%', 60, 66], use: ['ceramic-and-refractory', 'foundry-minerals'] },
  'black-coal': { product: ['thermal-coal'], use: ['energy-minerals', 'fossil-fuel-use'] },
  molybdenum: { grade: ['ppm', 60, 300], co: [30, 200], product: ['molybdenite-concentrate', '%', 45, 55], use: ['metal-ore'] },
};
const BULK = new Set(['iron-ore', 'manganese-ore', 'bauxite', 'black-coal']);

/** Deposit models → [group, type] of the GA deposit classification (test bed URIs; coal is not in it). */
const GA_TYPE = {
  'orogenic-gold': ['Orogenic', 'Orogenic gold'],
  'komatiite-hosted-nickel-sulfide': ['Related to mafic-ultramafic magmatism', 'Komatiite nickel-copper-PGE'],
  'bif-hosted-iron': ['Chemical sediment', 'Superior-type banded iron formation'],
  'lct-pegmatite': ['Pegmatite', 'LCT pegmatite'],
  'porphyry-copper-gold': ['Porphyry', 'Calc-alkalic porphyry copper'],
  iocg: ['Iron oxide copper-gold', 'Ernest Henry-type copper-gold'],
  'clastic-dominated-zinc-lead': ['Shale-hosted', 'Siliciclastic-carbonate shale-hosted zinc-lead'],
  'broken-hill-type': ['Shale-hosted', 'Siliciclastic-mafic shale-hosted zinc-lead'],
  vhms: ['Volcanic-hosted massive sulfide', 'Bimodal-felsic volcanic-hosted massive sulfide'],
  'unconformity-uranium': ['Unconformity-related', 'Unconformity-related uranium'],
  'sedimentary-manganese': ['Chemical sediment', 'Sedimentary manganese'],
  'lateritic-bauxite': ['Laterite', 'Bauxite'],
  'heavy-mineral-sands': ['Placer', 'Heavy mineral sands'],
};
/** The deposit classification term for a deposit model, or undefined. */
function depositType(model) {
  const [group, type] = GA_TYPE[model] ?? [];
  const found = Object.entries(VOCAB.concepts).find(([href, c]) => href.startsWith(`${SYN}deposit-classification/`) && c.label === type
    && VOCAB.concepts[c.broader?.[0]]?.label === group);
  return found ? term(found[0]) : undefined;
}
const IMPORTANCE = ['major-or-co-product', 'by-product', 'by-product', 'minor-by-product'];

/**
 * Deposit styles. model: test bed deposit type; commodities [slug, probability]; ore tonnage (Mt);
 * hosts, oreRock and alteration: CGI lithology; mining: CGI mining activity; processing: CGI
 * processing activity; form, shape: ERML vocabularies; plant: what the processing plant is called.
 */
const PROFILES = {
  'orogenic-gold': { model: 'orogenic-gold', commodities: [['gold', 1], ['silver', 0.25], ['copper', 0.08]], ore: [0.3, 25], hosts: ['basalt', 'granodiorite', 'generic_sandstone', 'schist'], oreRock: 'quartzite', alteration: 'metasomatic_rock', mining: ['open-pit-mining', 'underground-mining'], processing: ['comminution', 'centrifugal-gravity-separation', 'leaching', 'adsorption', 'electrolysis', 'smelting'], form: ['fault-hosted', 'discordant', 'structurally-transposed'], shape: ['tabular', 'lensoidal'], plant: 'CIL Plant', sulphide: true, shoots: true },
  'komatiite-nickel': { model: 'komatiite-hosted-nickel-sulfide', commodities: [['nickel', 1], ['cobalt', 0.7], ['copper', 0.5]], ore: [0.5, 30], hosts: ['komatiitic_rock', 'basalt'], oreRock: 'ultramafic_igneous_rock', alteration: 'serpentinite', mining: ['underground-mining', 'open-pit-mining'], processing: ['comminution', 'flotation'], form: ['concordant', 'stratabound'], shape: ['lensoidal', 'podiform'], plant: 'Concentrator', sulphide: true, shoots: true },
  'bif-iron': { model: 'bif-hosted-iron', commodities: [['iron-ore', 1]], ore: [40, 1500], hosts: ['iron_rich_sedimentary_rock', 'shale'], oreRock: 'iron_rich_sedimentary_rock', mining: ['open-pit-mining'], processing: ['comminution', 'particle-sizing'], form: ['stratabound', 'concordant'], shape: ['tabular'], plant: 'Crushing and Screening Plant', lump: true },
  'lithium-pegmatite': { model: 'lct-pegmatite', commodities: [['lithium', 1], ['tantalum', 0.5]], ore: [10, 250], hosts: ['basalt', 'granite'], oreRock: 'pegmatite', mining: ['open-pit-mining'], processing: ['comminution', 'heavy-medium-separation', 'flotation'], form: ['discordant', 'intrusive-contact-related'], shape: ['tabular'], plant: 'Concentrator' },
  'copper-gold': { model: 'porphyry-copper-gold', commodities: [['copper', 1], ['gold', 0.85], ['molybdenum', 0.2], ['silver', 0.3]], ore: [20, 900], hosts: ['monzonite', 'andesite'], oreRock: 'porphyry', alteration: 'metasomatic_rock', mining: ['open-pit-mining', 'underground-mining'], processing: ['comminution', 'flotation'], form: ['intrusive-contact-related', 'discordant'], shape: ['cylindrical', 'irregular'], plant: 'Concentrator', sulphide: true },
  iocg: { model: 'iocg', commodities: [['copper', 1], ['gold', 0.8], ['uranium', 0.3], ['silver', 0.3]], ore: [10, 700], hosts: ['granite', 'breccia'], oreRock: 'breccia', alteration: 'metasomatic_rock', mining: ['underground-mining', 'open-pit-mining'], processing: ['comminution', 'flotation', 'leaching', 'solvent-extraction', 'electrolysis'], form: ['discordant', 'fault-hosted'], shape: ['cylindrical', 'irregular'], plant: 'Processing Plant', sulphide: true },
  'sediment-zinc': { model: 'clastic-dominated-zinc-lead', commodities: [['zinc', 1], ['lead', 0.9], ['silver', 0.8]], ore: [5, 150], hosts: ['shale', 'siltstone'], oreRock: 'shale', mining: ['underground-mining', 'open-pit-mining'], processing: ['comminution', 'flotation'], form: ['stratiform', 'stratabound'], shape: ['tabular', 'lensoidal'], plant: 'Concentrator', sulphide: true },
  'broken-hill': { model: 'broken-hill-type', commodities: [['lead', 1], ['zinc', 0.95], ['silver', 0.9]], ore: [2, 80], hosts: ['gneiss', 'schist'], oreRock: 'gneiss', mining: ['underground-mining'], processing: ['comminution', 'flotation'], form: ['stratabound', 'structurally-transposed'], shape: ['lensoidal', 'saddle-shaped'], plant: 'Concentrator', sulphide: true, shoots: true },
  vhms: { model: 'vhms', commodities: [['zinc', 1], ['copper', 0.7], ['lead', 0.7], ['silver', 0.8], ['gold', 0.6]], ore: [1, 40], hosts: ['rhyolite', 'shale'], oreRock: 'rhyolite', alteration: 'metasomatic_rock', mining: ['underground-mining'], processing: ['comminution', 'flotation'], form: ['stratabound', 'concordant'], shape: ['lensoidal', 'podiform'], plant: 'Concentrator', sulphide: true, shoots: true },
  'unconformity-uranium': { model: 'unconformity-uranium', commodities: [['uranium', 1], ['gold', 0.15]], ore: [1, 80], hosts: ['generic_sandstone', 'schist'], oreRock: 'schist', alteration: 'metasomatic_rock', mining: ['open-pit-mining', 'underground-mining'], processing: ['comminution', 'leaching', 'solvent-extraction', 'precipitation', 'calcining'], form: ['unconformity-related', 'discordant'], shape: ['podiform', 'irregular'], plant: 'Processing Plant', radioactive: true },
  manganese: { model: 'sedimentary-manganese', commodities: [['manganese-ore', 1]], ore: [10, 200], hosts: ['generic_sandstone', 'clastic_mudstone'], oreRock: 'chemical_sedimentary_material', mining: ['surface-mining'], processing: ['particle-sizing', 'heavy-medium-separation'], form: ['stratiform', 'surficial'], shape: ['tabular', 'nodular'], plant: 'Beneficiation Plant' },
  bauxite: { model: 'lateritic-bauxite', commodities: [['bauxite', 1]], ore: [50, 800], hosts: ['granite', 'generic_sandstone'], oreRock: 'bauxite', mining: ['surface-mining'], processing: ['particle-sizing', 'physical-treatment'], form: ['surficial'], shape: ['tabular', 'nodular'], plant: 'Beneficiation Plant' },
  'mineral-sands': { model: 'heavy-mineral-sands', commodities: [['ilmenite', 1], ['zircon', 0.9], ['rutile', 0.8]], ore: [20, 400], hosts: ['sand'], oreRock: 'sand', mining: ['dredge-mining', 'surface-mining'], processing: ['gravity-separation-table', 'magnetic-separation', 'electrostatic-separation'], form: ['surficial', 'stratabound'], shape: ['tabular', 'lensoidal'], plant: 'Mineral Separation Plant' },
  coal: { model: 'coal-measures', commodities: [['black-coal', 1]], ore: [50, 1200], hosts: ['generic_sandstone', 'siltstone'], oreRock: 'bituminous_coal', mining: ['open-pit-mining', 'underground-mining'], processing: ['particle-sizing', 'heavy-medium-separation', 'flotation'], form: ['stratiform', 'concordant'], shape: ['tabular'], plant: 'Coal Handling and Preparation Plant', coal: true },
};

/**
 * Provinces: [west, south, east, north] boxes on land, a share of features, the structural grain
 * (strike of orebodies, degrees) and the geological history: when the host rocks formed and when
 * the deposits did ([older Ma, younger Ma, CGI event processes, CGI event environments]), and the
 * chance of supergene enrichment with its age range.
 */
const PROVINCES = [
  { bbox: [117.5, -32.4, 122.8, -26.6], profile: 'orogenic-gold', weight: 10, strike: 340,
    host: [2720, 2680, ['eruption'], ['back_arc_setting']], ore: [2660, 2625, ['deformation', 'alteration'], ['collisional_setting']], supergene: [0.25, 60, 10] },
  { bbox: [120.6, -31.8, 122.2, -27.6], profile: 'komatiite-nickel', weight: 3, strike: 345,
    host: [2712, 2700, ['eruption'], ['continental_rift_setting']], ore: [2708, 2698, ['magmatic_crystallisation'], ['continental_rift_setting']], supergene: [0.35, 50, 5] },
  { bbox: [116.6, -23.4, 120.4, -21.9], profile: 'bif-iron', weight: 5, strike: 290,
    host: [2480, 2450, ['chemical_precipitation'], ['continental_shelf_setting']], ore: [2050, 1800, ['oxidation', 'dissolution'], ['earth_surface_setting']], supergene: [1, 45, 5] },
  { bbox: [118.4, -21.4, 119.6, -20.8], profile: 'lithium-pegmatite', weight: 1.5, strike: 20,
    host: [3350, 3240, ['eruption'], ['oceanic_plateau_setting']], ore: [2885, 2850, ['intrusion', 'magmatic_crystallisation'], ['collisional_setting']] },
  { bbox: [121.1, -21.9, 122.9, -20.7], profile: 'copper-gold', weight: 1.5, strike: 315,
    host: [850, 800, ['deposition'], ['marine_setting']], ore: [660, 630, ['intrusion', 'alteration'], ['collisional_setting']] },
  { bbox: [129.2, -20.8, 131.0, -19.5], profile: 'orogenic-gold', weight: 2, strike: 70,
    host: [1865, 1840, ['turbidity_current_deposition'], ['submarine_fan_setting']], ore: [1812, 1795, ['deformation', 'alteration'], ['collisional_setting']] },
  { bbox: [131.2, -14.1, 132.5, -12.9], profile: 'unconformity-uranium', weight: 2, strike: 30,
    host: [2020, 1860, ['deposition'], ['continental_shelf_setting']], ore: [1720, 1680, ['alteration', 'chemical_precipitation'], ['intraplate_tectonic_setting']] },
  { bbox: [131.0, -14.3, 132.0, -13.3], profile: 'orogenic-gold', weight: 1, strike: 330,
    host: [1890, 1860, ['deposition'], ['marine_setting']], ore: [1830, 1800, ['deformation', 'alteration'], ['collisional_setting']] },
  { bbox: [139.0, -21.9, 140.0, -19.7], profile: 'sediment-zinc', weight: 3, strike: 0,
    host: [1660, 1640, ['deposition'], ['continental_rift_setting']], ore: [1655, 1635, ['diagenetic_process', 'chemical_precipitation'], ['continental_rift_setting', 'anoxic_setting']] },
  { bbox: [140.0, -21.5, 141.0, -20.2], profile: 'iocg', weight: 2.5, strike: 350,
    host: [1760, 1740, ['deposition'], ['back_arc_setting']], ore: [1540, 1500, ['alteration', 'intrusion'], ['intraplate_tectonic_setting']] },
  { bbox: [134.2, -31.4, 137.2, -29.6], profile: 'iocg', weight: 2.5, strike: 310,
    host: [1600, 1586, ['intrusion'], ['intraplate_tectonic_setting']], ore: [1594, 1585, ['alteration', 'fracturing'], ['intraplate_tectonic_setting']] },
  { bbox: [140.6, -32.4, 141.9, -31.0], profile: 'broken-hill', weight: 2, strike: 40,
    host: [1700, 1685, ['deposition'], ['continental_rift_setting']], ore: [1690, 1680, ['chemical_precipitation', 'metamorphic_process'], ['continental_rift_setting', 'regional_metamorphic_origin']] },
  { bbox: [146.0, -34.5, 149.0, -32.3], profile: 'copper-gold', weight: 2.5, strike: 0,
    host: [465, 445, ['eruption'], ['volcanic_arc_setting']], ore: [452, 438, ['intrusion', 'alteration'], ['volcanic_arc_setting']] },
  { bbox: [143.0, -37.5, 144.8, -36.2], profile: 'orogenic-gold', weight: 2.5, strike: 350,
    host: [485, 455, ['turbidity_current_deposition'], ['submarine_fan_setting']], ore: [445, 372, ['deformation', 'alteration'], ['collisional_setting']] },
  { bbox: [145.45, -42.05, 145.85, -41.55], profile: 'vhms', weight: 1.5, strike: 345,
    host: [505, 495, ['eruption'], ['volcanic_arc_setting']], ore: [502, 494, ['chemical_precipitation', 'alteration'], ['volcanic_arc_setting', 'marine_setting']] },
  { bbox: [136.45, -14.15, 136.75, -13.85], profile: 'manganese', weight: 1, strike: 10,
    host: [112, 100, ['deposition'], ['epicontinental_marine_setting']], ore: [108, 96, ['chemical_precipitation'], ['epicontinental_marine_setting']], supergene: [1, 40, 5] },
  { bbox: [116.0, -33.2, 116.5, -32.1], profile: 'bauxite', weight: 1, strike: 0,
    host: [2650, 2600, ['intrusion'], ['continental_crust']], ore: [60, 15, ['chemical_weathering'], ['humid_tropical_climatic_setting']] },
  { bbox: [141.95, -13.0, 142.35, -12.45], profile: 'bauxite', weight: 0.8, strike: 0,
    host: [105, 95, ['deposition'], ['coastal_plain_setting']], ore: [40, 3, ['chemical_weathering'], ['humid_tropical_climatic_setting']] },
  { bbox: [141.5, -35.5, 143.6, -33.8], profile: 'mineral-sands', weight: 1.5, strike: 320,
    host: [8, 3, ['deposition'], ['strandplain_setting']], ore: [7, 3, ['mechanical_deposition'], ['beach', 'strandplain_setting']] },
  { bbox: [147.8, -24.0, 149.0, -21.6], profile: 'coal', weight: 2, strike: 340,
    host: [266, 252, ['deposition'], ['deltaic_system_setting']], ore: [264, 252, ['organic_accumulation'], ['swamp_or_marsh_setting']] },
  { bbox: [150.4, -32.7, 151.4, -32.15], profile: 'coal', weight: 1, strike: 30,
    host: [259, 252, ['deposition'], ['deltaic_system_setting']], ore: [258, 252, ['organic_accumulation'], ['swamp_or_marsh_setting']] },
];

// ---------------------------------------------------------------- names

const NAME_A = ['Saltbush', 'Ironbark', 'Spinifex', 'Bluebush', 'Quartz', 'Ochre', 'Redgum', 'Mallee', 'Granite', 'Magpie',
  'Kestrel', 'Wattle', 'Banksia', 'Corella', 'Galah', 'Brolga', 'Curlew', 'Pelican', 'Falcon', 'Osprey', 'Heron', 'Kite',
  'Plover', 'Robin', 'Wren', 'Finch', 'Ironstone', 'Breakaway', 'Lone Pine', 'Windmill', 'Stockyard', 'Boundary',
  'Homestead', 'Drover', 'Teamster', 'Lantern', 'Compass', 'Anvil', 'Bellows', 'Sextant', 'Lyrebird', 'Bowerbird',
  'Gannet', 'Shearwater', 'Bittern', 'Dotterel', 'Sandpiper', 'Silvereye', 'Pardalote', 'Whistler', 'Saltpan', 'Claypan',
  'Gibber', 'Mulga', 'Quandong', 'Bloodwood', 'Desert Oak', 'Tea Tree', 'Paperbark', 'Sheoak', 'Cypress', 'Emu Bush'];
const NAME_B = ['Hill', 'Ridge', 'Creek', 'Well', 'Flat', 'Range', 'Bore', 'Gully', 'Downs', 'Rocks', 'Knoll', 'Peak',
  'Plains', 'Gap', 'Spring', 'Valley', 'Bluff', 'Soak', 'Tank', 'Rise'];
const usedNames = new Set();
function newName() {
  for (;;) {
    const name = `${pick(NAME_A)} ${pick(NAME_B)}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
}

// ---------------------------------------------------------------- geometry

function inBox([w, s, e, n]) {
  return [dp(between(w, e), 5), dp(between(s, n), 5)];
}
function offset([lon, lat], minKm, maxKm) {
  const km = between(minKm, maxKm);
  const bearing = between(0, 2 * Math.PI);
  const dLat = (km * Math.cos(bearing)) / 111.2;
  const dLon = (km * Math.sin(bearing)) / (111.2 * Math.cos((lat * Math.PI) / 180));
  return [dp(lon + dLon, 5), dp(lat + dLat, 5)];
}
function distanceKm([lon1, lat1], [lon2, lat2]) {
  const x = (lon2 - lon1) * Math.cos((((lat1 + lat2) / 2) * Math.PI) / 180);
  return Math.hypot(x, lat2 - lat1) * 111.2;
}

// ---------------------------------------------------------------- shared pieces

const DATASET_CITATION = { title: 'ERML 3.0 test bed synthetic dataset (not real data)' };
const date = (year, month = int(1, 12), day = int(1, 28)) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
const range = (value, spread, n = 3) => ({ min: sig(value * (1 - spread), n), max: sig(value * (1 + spread), n) });

const MAPPED_METHODS = [[['surveyed', [1, 10]], 2], [['observed_outcrop_gps_location', [5, 30]], 5], [['published_map', [100, 500]], 2], [['compilation', [50, 250]], 1]];

/** gsmlb:MappedFeature or er:MiningFeatureOccurrence: how the point was located. */
function location(id, { frame } = {}) {
  const [method, accuracy] = weighted(MAPPED_METHODS);
  const occurrence = { id, observationMethod: [cgi('mappedfeatureobservationmethod', method)], positionalAccuracy: { value: Math.round(between(...accuracy)), uom: 'm' } };
  if (frame) occurrence.mappingFrame = cgi('mappingframe', frame);
  return [occurrence];
}

function feature(featureType, id, coordinates, properties) {
  return { type: 'Feature', id, featureType, geometry: coordinates ? { type: 'Point', coordinates } : null, properties };
}

function link(f) {
  return { href: f.properties.identifier, title: f.properties.name };
}

function rock(slug) {
  return { lithology: lith(slug) };
}

const slugOf = (ref) => ref.href.split('/').pop();

// ---------------------------------------------------------------- mineral occurrences

const occurrences = [];
let moSeq = 100000;

function commoditiesFor(profile, max) {
  return PROFILES[profile].commodities.filter(([, p], i) => i === 0 || chance(p)).map(([slug]) => slug).slice(0, max);
}

function commodityDescription(seq, slugs) {
  return slugs.map((slug, i) => ({
    id: `commodity.${seq}.${i + 1}.${slug}`,
    commodity: cgi('commodity-code', slug),
    commodityImportance: syn('commodity-importance', IMPORTANCE[Math.min(i, 3)]),
    commodityRank: i + 1,
    endUsePotential: COMMODITIES[slug].use.map((u) => cgi('end-use-potential', u)),
  }));
}

function composition(profile, type) {
  const def = PROFILES[profile];
  const hosts = shuffle(def.hosts).slice(0, chance(0.5) ? 2 : 1);
  const parts = hosts.map((slug, i) => {
    const part = { earthResourceMaterialRole: cgi('earth-resource-material-role', 'host-rock'), material: rock(slug) };
    if (hosts.length > 1) {
      const low = i === 0 ? int(50, 70) : int(10, 30);
      part.proportion = { min: low, max: low + int(10, 25), uom: '%' };
    }
    return part;
  });
  if (type === 'deposit' || type === 'prospect') {
    parts.push({ earthResourceMaterialRole: cgi('earth-resource-material-role', 'ore'), material: rock(def.oreRock) });
    if (def.alteration && chance(0.6)) {
      parts.push({ earthResourceMaterialRole: cgi('earth-resource-material-role', 'alteration-product'), material: rock(def.alteration), proportion: { min: int(5, 15), max: int(20, 40), uom: '%' } });
    }
  }
  return parts;
}

/** The geological history: host rocks, then mineralisation, then (sometimes) supergene enrichment. */
function geologicHistory(seq, province, supergene) {
  const event = (n, name, [older, younger, processes, environments], rank, minSpan) => {
    const o = between(younger + (older - younger) * 0.3, older);
    const y = Math.max(younger, o - between(minSpan, Math.max(minSpan, (o - younger) * 0.6)));
    const precise = (x) => (x < 10 ? dp(x, 1) : Math.round(x));
    const [po, py] = [precise(o), precise(y)];
    return {
      id: `geologicevent.${seq}.${n}`,
      name,
      eventProcess: processes.map((slug) => cgi('eventprocess', slug)),
      numericAge: { olderBoundDate: { value: po, uom: 'Ma' }, youngerBoundDate: { value: py, uom: 'Ma' } },
      olderNamedAge: unitAt(po, rank),
      youngerNamedAge: unitAt(py, rank),
      eventEnvironment: environments.map((slug) => cgi('eventenvironment', slug)),
    };
  };
  const events = [
    event(1, 'Formation of host rocks', province.host, 'Epoch', 1),
    event(2, 'Mineralisation', province.ore, 'Age', 0.5),
  ];
  if (supergene) {
    const [, older, younger] = province.supergene;
    events.push(event(3, 'Supergene enrichment', [older, younger, ['chemical_weathering', 'oxidation'], ['humid_tropical_climatic_setting']], 'Epoch', 2));
  }
  return events;
}

const EXPLORATION_STEPS = [
  ['regional-geochemistry', ['geochemical-anomaly', 'identification-anomalous-area']],
  ['regional-geophysics', ['geophysical-anomaly', 'favorable-geological-environment']],
  ['detailed-geology', ['key-geological-features', 'mineral-occurrences']],
  ['detailed-geochemistry', ['geochemical-anomaly']],
  ['percussion-drilling', ['mineralized-zone-identified']],
  ['core-drilling', ['mineralized-zone-identified', 'mineral-resource-indicated']],
  ['resource-assessment', ['mineral-resource-defined']],
  ['feasibility-study', ['positive-feasibility-study', 'mineral-reserve-defined']],
];

/** Exploration from regional work to (for advanced deposits) a feasibility study. */
function explorationHistory(seq, type, stage) {
  const last = type === 'occurrence' ? int(0, 2) : type === 'prospect' ? int(2, 4) : type === 'project' ? int(1, 3)
    : stage === 'early' ? 6 : stage === 'none' ? int(3, 5) : 7;
  const steps = EXPLORATION_STEPS.slice(0, last + 1).filter((s, i) => i >= last - 2 || chance(0.4));
  let year = int(1966, 2004);
  return steps.map(([activity, results], i) => {
    const end = Math.min(NOW - 1, year + int(0, 4));
    const result = i < steps.length - 1 ? pick(results) : results[results.length - 1];
    const a = {
      id: `explorationactivity.${seq}.${i + 1}`,
      activityType: cgi('exploration-activity-type', activity),
      activityDuration: { begin: `${year}-${pick(['03', '05', '07'])}-01`, end: `${end}-${pick(['10', '11', '12'])}-30` },
      explorationResult: [cgi('exploration-result', result)],
    };
    if (chance(0.35)) a.sourceReference = [{ title: `Synthetic annual exploration report, ${end}` }];
    year = Math.min(NOW - 1, end + int(1, 6));
    return a;
  });
}

/** Plausible orebody dimensions for a tonnage (Mt) and shape. Ranges carry the estimate's spread. */
function dimension(profile, shape, tonnes) {
  const volume = (tonnes * 1e6) / 2.8; // m³
  let length; let width; let depth;
  if (shape === 'cylindrical') {
    width = Math.cbrt(volume / 2.5);
    length = width * between(1, 1.6);
    depth = volume / (length * width);
  } else if (PROFILES[profile].form.includes('surficial') || profile === 'coal' || profile === 'bif-iron') {
    depth = profile === 'coal' ? between(60, 400) : between(8, 60);
    width = Math.sqrt(volume / depth / between(2, 6));
    length = volume / depth / width;
  } else {
    width = between(3, 40);
    depth = Math.sqrt(volume / width / between(0.5, 2));
    length = volume / width / depth;
  }
  const spread = between(0.08, 0.2);
  const dim = {
    area: { ...range((length * width) / 1e6, spread), uom: 'km2' },
    depth: { ...range(depth, spread), uom: 'm' },
    length: { ...range(length, spread), uom: 'm' },
    width: { ...range(width, spread), uom: 'm' },
  };
  if (chance(0.4)) dim.depthOfCover = { ...range(between(2, 120), 0.3, 2), uom: 'm' };
  return dim;
}

const wrap = (deg) => (deg + 360) % 360;
/** A bearing range that doesn't cross north (a swe:QuantityRange can't wrap round). */
const bearing = (deg, err) => {
  const centre = Math.min(359 - err, Math.max(err, wrap(deg)));
  return { min: centre - err, max: centre + err, uom: 'deg' };
};

function planarOrientation(province, shape) {
  const azimuth = wrap(province.strike + int(-25, 25));
  const flat = ['surficial', 'stratiform'].some((f) => PROFILES[province.profile].form.includes(f)) && shape !== 'saddle-shaped';
  const dip = flat ? int(2, 12) : int(35, 88);
  const err = int(3, 8);
  return [{
    determinationMethod: cgi('determinationmethodorientation', pick(['calculated_average_orientation', 'three_point_determination', 'measure_on_outcrop'])),
    convention: cgi('conventioncode', 'strike_dip_rhr'),
    azimuth: bearing(azimuth, err),
    dip: { min: Math.max(0, dip - err), max: Math.min(90, dip + err), uom: 'deg' },
    polarity: cgi('planarpolaritycode', dip > 85 ? 'vertical' : chance(0.08) ? 'overturned' : 'upright'),
  }];
}

function linearOrientation(province) {
  const trend = wrap(province.strike + pick([0, 180]) + int(-30, 30));
  const plunge = int(20, 70);
  return [{
    determinationMethod: cgi('determinationmethodorientation', 'calculated_average_orientation'),
    descriptiveOrientation: 'plunge of the main ore shoot',
    plunge: { min: plunge - 5, max: plunge + 5, uom: 'deg' },
    trend: bearing(trend, 10),
  }];
}

const RESOURCE_CATEGORIES = [['measured-mineral-resource', 0.25], ['indicated-mineral-resource', 0.4], ['inferred-mineral-resource', 0.35]];
const RESERVE_CATEGORIES = [['proved-ore-reserves', 0.35], ['probable-ore-reserves', 0.65]];
const UNFC_BY_STAGE = { mining: 'on-production', feasibility: 'justified-for-development', early: 'development-pending' };

/** Ore estimates over the years, newest first: resources grow with drilling, reserves deplete with mining. */
function oreEstimates(seq, profile, slugs, stage) {
  const years = stage === 'early' ? [NOW - 1] : pick([[NOW - 3, NOW - 1], [NOW - 5, NOW - 3, NOW - 1]]);
  let tonnes = logBetween(...PROFILES[profile].ore);
  const grades = Object.fromEntries(slugs.map((slug, i) => {
    const c = COMMODITIES[slug];
    if (!c.grade) return [slug, null];
    const [, lo, hi] = c.grade;
    return [slug, i === 0 ? between(lo, hi) : between(...(c.co ?? [lo, hi]))];
  }));
  const reserves = stage === 'mining' || stage === 'feasibility';
  const inclusive = chance(0.7);
  const cutOff = grades[slugs[0]] != null ? grades[slugs[0]] * between(0.15, 0.35) : null;
  const method = chance(0.15) ? 'ni-43-101' : 'jorc-code';
  const extraction = PROFILES[profile].mining[0];

  const measure = (ore, kind, factor) => slugs.map((slug) => {
    const c = COMMODITIES[slug];
    const details = {};
    const g = grades[slug] == null ? null : grades[slug] * factor * between(0.92, 1.08);
    if (g != null && c.amount) details.commodityAmount = { value: sig(ore * g * c.amount[1]), uom: c.amount[0] };
    else if (BULK.has(slug)) details.commodityAmount = { value: sig(ore), uom: 'Mt' };
    if (kind === 'reserve' && slug === slugs[0] && cutOff != null) details.cutOffGrade = { value: sig(cutOff, 2), uom: c.grade[0] };
    if (g != null) details.grade = { value: sig(g), uom: c.grade[0] };
    details.commodityOfInterest = { href: `#commodity.${seq}.${slugs.indexOf(slug) + 1}.${slug}`, title: cgi('commodity-code', slug).title };
    return details;
  });

  const observations = years.map((year, step) => {
    if (step > 0) tonnes *= stage === 'mining' ? between(0.85, 1.05) : between(1.0, 1.25);
    const oreAmount = [];
    if (chance(0.06)) {
      const total = tonnes * between(1.2, 1.6);
      oreAmount.push({ class: 'Endowment', ore: { value: sig(total), uom: 'Mt' }, measureDetails: measure(total, 'endowment', 0.95), includesReserves: true, includesResources: true });
    }
    for (const [slug, share] of RESOURCE_CATEGORIES) {
      if (stage === 'early' && slug === 'measured-mineral-resource') continue;
      const ore = tonnes * share * between(0.7, 1.3);
      const factor = slug === 'inferred-mineral-resource' ? 0.9 : 1.05;
      oreAmount.push({ class: 'Resource', ore: { value: sig(ore), uom: 'Mt' }, measureDetails: measure(ore, 'resource', factor), category: cgi('resource-assessment-category', slug), includesReserves: inclusive });
    }
    if (reserves) {
      for (const [slug, share] of RESERVE_CATEGORIES) {
        const ore = tonnes * 0.45 * share * between(0.7, 1.3);
        oreAmount.push({ class: 'Reserve', ore: { value: sig(ore), uom: 'Mt' }, proposedExtractionMethod: cgi('mining-activity', extraction), measureDetails: measure(ore, 'reserve', 0.95), category: cgi('reserve-assessment-category', slug) });
      }
    }
    return {
      id: `oremeasureobservation.${seq}.${year}`,
      classificationMethod: cgi('classification-method-used', method),
      date: `${year}-06-30`,
      oreAmount,
      sourceReference: [{ title: `Synthetic ${method === 'jorc-code' ? 'JORC' : 'NI 43-101'} statement of resources and reserves, 30 June ${year}` }],
    };
  });
  // The same deposit classified under the United Nations Framework Classification as well
  if (chance(0.3)) {
    const total = tonnes * between(0.8, 1.1);
    observations.push({
      id: `oremeasureobservation.${seq}.unfc`,
      classificationMethod: cgi('classification-method-used', 'unfc-code'),
      date: `${NOW - 1}-12-31`,
      oreAmount: [{ class: 'UNFCClassification', ore: { value: sig(total), uom: 'Mt' }, measureDetails: measure(total, 'unfc', 1), category: cgi('unfc', UNFC_BY_STAGE[stage]) }],
      sourceReference: [{ title: `Synthetic UNFC classification, ${NOW - 1}` }],
    });
  }
  observations.reverse();
  return { observations, tonnes };
}

const EXPRESSIONS = { deposit: ['exposed', 'gossan', 'alteration-halo'], prospect: ['geochemical-anomaly', 'geophysical-anomaly', 'gossan', 'alteration-halo', 'botanical-anomaly'], occurrence: ['exposed', 'gossan', 'geochemical-anomaly'] };

/** One er:MineralOccurrence. `stage` sets how much is known: none, early, feasibility or mining. */
function makeOccurrence({ type, province, coordinates, name, slugs, stage = 'none' }) {
  const seq = ++moSeq;
  const def = PROFILES[province.profile];
  const deposit = type === 'deposit';
  const concealed = deposit && chance(0.3);
  const supergene = Boolean(province.supergene) && type !== 'project' && chance(province.supergene[0]);
  const observation = deposit ? pick(['drill_core_observation', 'synthesis_from_multiple_sources'])
    : type === 'project' ? 'synthesis_of_multiple_published_descriptions'
      : pick(['outcrop_observation', 'data_from_single_published_description', 'remotely_sensed_data']);
  const properties = {
    identifier: `${ID}mineraloccurrence/${seq}`,
    name,
    observationMethod: [cgi('featureobservationmethod', observation)],
    occurrence: location(`mappedfeature.${seq}`, { frame: concealed ? 'top_of_bedrock' : 'surface_geology' }),
    purpose: 'instance',
    geologicHistory: geologicHistory(seq, province, supergene),
    composition: composition(province.profile, type),
  };
  const shape = pick(def.shape);
  let tonnes = null;
  if (type !== 'project') {
    properties.expression = [cgi('earth-resource-expression', concealed ? 'concealed' : pick(EXPRESSIONS[type]))];
    if (deposit || chance(0.4)) properties.form = [cgi('earth-resource-form', pick(def.form))];
    if (deposit) properties.shape = [cgi('earth-resource-shape', shape)];
  }
  properties.sourceReference = [DATASET_CITATION];
  const exploration = explorationHistory(seq, type, stage);
  if (exploration.length) properties.explorationHistory = exploration;
  properties.commodityDescription = commodityDescription(seq, slugs);
  properties.type = cgi('mineral-occurrence-type', type);
  if (deposit && stage !== 'none') {
    const estimates = oreEstimates(seq, province.profile, slugs, stage);
    properties.oreEstimate = estimates.observations;
    tonnes = estimates.tonnes;
  }
  if (deposit) {
    properties.dimension = dimension(province.profile, shape, tonnes ?? logBetween(...def.ore) * 0.3);
    if (!['cylindrical', 'irregular', 'nodular'].includes(shape)) properties.planarOrientation = planarOrientation(province, shape);
    if (def.shoots && chance(0.6)) properties.linearOrientation = linearOrientation(province);
  }
  const model = depositType(def.model);
  if (model && (type !== 'occurrence' || chance(0.5))) properties.classification = { mineralDepositType: [model] };
  if (supergene) {
    properties.supergeneModification = [{
      type: cgi('eventprocess', pick(['chemical_weathering', 'oxidation'])),
      material: [rock(pick(['duricrust', 'residual_material']))],
      depth: { min: 0, max: int(20, 110), uom: 'm' },
    }];
  }
  const f = feature('er:MineralOccurrence', `mineraloccurrence.${seq}`, coordinates, properties);
  f.internal = { province, stage, tonnes, slugs };
  occurrences.push(f);
  return f;
}

function provinceCounts(total) {
  const weight = PROVINCES.reduce((sum, p) => sum + p.weight, 0);
  return PROVINCES.map((p) => Math.max(1, Math.round((total * p.weight) / weight)));
}

function depositStage() {
  return weighted([['early', 3], ['feasibility', 2], ['mining', 4], ['none', 1]]);
}

// Projects with child deposits
const projectCounts = provinceCounts(12);
PROVINCES.forEach((province, pi) => {
  for (let n = 0; n < projectCounts[pi]; n++) {
    const centre = inBox(province.bbox);
    const base = newName();
    const childCount = int(2, 5);
    const children = [];
    for (let c = 0; c < childCount; c++) {
      const type = weighted([['deposit', 6], ['prospect', 2], ['occurrence', 1]]);
      const slugs = commoditiesFor(province.profile, type === 'deposit' ? 4 : 2);
      children.push({ type, slugs, name: newName(), coordinates: offset(centre, 2, 12) });
    }
    const slugs = [...new Set(children.flatMap((c) => c.slugs))]
      .sort((a, b) => children.filter((c) => c.slugs[0] === b).length - children.filter((c) => c.slugs[0] === a).length);
    const project = makeOccurrence({ type: 'project', province, coordinates: centre, name: `${base} Project`, slugs: slugs.slice(0, 4) });
    project.properties.child = [];
    for (const child of children) {
      const f = makeOccurrence({ ...child, province, stage: child.type === 'deposit' ? depositStage() : 'none' });
      f.properties.parent = link(project);
      project.properties.child.push(link(f));
    }
  }
});

// Standalone deposits, prospects and occurrences
for (const [type, total] of [['deposit', 30], ['prospect', 30], ['occurrence', 40]]) {
  const counts = provinceCounts(total);
  PROVINCES.forEach((province, pi) => {
    for (let n = 0; n < counts[pi]; n++) {
      makeOccurrence({
        type,
        province,
        coordinates: inBox(province.bbox),
        name: type === 'prospect' ? `${newName()} Prospect` : newName(),
        slugs: commoditiesFor(province.profile, type === 'deposit' ? 4 : 2),
        stage: type === 'deposit' ? depositStage() : 'none',
      });
    }
  });
}

// ---------------------------------------------------------------- mineral systems

const systems = [];
let systemSeq = 600000;
for (const province of PROVINCES) {
  const members = occurrences.filter((f) => f.internal.province === province && ['deposit', 'prospect'].includes(slugOf(f.properties.type)));
  if (!members.length) continue;
  const seq = ++systemSeq;
  const model = depositType(PROFILES[province.profile].model)?.title ?? 'coal';
  const system = feature('er:MineralSystem', `mineralsystem.${seq}`, null, {
    identifier: `${ID}mineralsystem/${seq}`,
    name: `${pick(NAME_A)} ${model.charAt(0).toLowerCase()}${model.slice(1)} mineral system`,
    associationType: syn('mineral-system-association', chance(0.75) ? 'genetic' : 'spatial'),
    resultantResource: members.map(link),
  });
  for (const m of members) m.properties.geneticDescription = link(system);
  systems.push(system);
}

// ---------------------------------------------------------------- mines and mining activities

const mines = [];
const activities = [];
let mineSeq = 200000;
let activitySeq = 300000;

/** Status history, newest first, and the period of production (if any). */
function statusHistory(scenario) {
  const status = (slug, start, end) => ({ startDate: start, ...(end ? { endDate: end } : {}), status: cgi('mine-status', slug) });
  const y0 = int(1985, 2016);
  switch (scenario) {
    case 'operating': {
      const built = y0 + int(2, 4);
      const producing = built + int(1, 2);
      return {
        statuses: [status(pick(['operating', 'operating-continuously']), date(producing), null), status('under-development', date(built), date(producing)), status('feasibility', date(y0), date(built))],
        production: [producing, 'now'],
      };
    }
    case 'care-and-maintenance':
    case 'closed': {
      const producing = y0 + int(1, 3);
      const stopped = Math.min(NOW - 2, producing + int(4, 20));
      const end = scenario === 'closed' ? pick(['closed', 'abandoned']) : pick(['care-and-maintenance', 'not-operating']);
      return {
        statuses: [status(end, date(stopped), null), status('operating', date(producing), date(stopped))],
        production: [producing, stopped],
      };
    }
    case 'feasibility':
      return { statuses: [status(pick(['feasibility', 'pending-approval']), date(int(2018, NOW - 1)), null)], production: null };
    case 'development': {
      const started = date(int(2022, NOW - 1));
      return {
        statuses: [status(pick(['under-development', 'construction']), started, null), status('feasibility', date(int(2016, 2021)), started)],
        production: null,
      };
    }
    case 'historic': {
      const start = int(1872, 1925);
      return {
        statuses: [status('historic', chance(0.6) ? null : date(start, 1, 1), null)],
        production: [start, start + int(3, 30)],
      };
    }
  }
}

/** The grade of each commodity of a deposit, from its latest estimate or the commodity table. */
function depositGrades(deposit) {
  if (deposit.internal.grades) return deposit.internal.grades;
  const grades = {};
  const latest = deposit.properties.oreEstimate?.find((o) => o.oreAmount.some((a) => a.class === 'Resource'));
  for (const amount of latest?.oreAmount ?? []) {
    for (const m of amount.measureDetails) {
      const slug = m.commodityOfInterest.href.split('.').pop();
      if (m.grade && grades[slug] === undefined) grades[slug] = m.grade;
    }
  }
  deposit.internal.slugs.forEach((slug, i) => {
    const c = COMMODITIES[slug];
    if (grades[slug] === undefined && c.grade) grades[slug] = { value: sig(i === 0 ? between(c.grade[1], c.grade[2]) : between(...(c.co ?? c.grade.slice(1)))), uom: c.grade[0] };
  });
  deposit.internal.grades = grades;
  return grades;
}

/** Contained commodity in `oreMt` of ore at `grade`, in the commodity's reporting unit. */
function contained(slug, oreMt, grade) {
  const c = COMMODITIES[slug];
  return c.amount && grade ? { value: sig(oreMt * grade.value * c.amount[1]), uom: c.amount[0] } : { value: sig(oreMt), uom: 'Mt' };
}

/** A reference to one of a deposit's er:Commodity features, from another feature ("<identifier>#gml:id"). */
function commodityRef(deposit, slug) {
  const c = deposit.properties.commodityDescription.find((x) => slugOf(x.commodity) === slug);
  return { href: `${deposit.properties.identifier}#${c.id}`, title: c.commodity.title };
}

/** Saleable products made from `oreMt` of ore from `deposit` (by a processing plant, or a historic mine). */
function products(idBase, deposit, oreMt) {
  const grades = depositGrades(deposit);
  const def = PROFILES[deposit.internal.province.profile];
  const list = [];
  const make = (slug, productSlug, share = 1) => {
    const c = COMMODITIES[slug];
    const [, gradeUom, gLo, gHi] = c.product;
    const product = { id: `${idBase}.${list.length + 1}`, product: syn('product', productSlug) };
    const recovery = slug === 'black-coal' ? between(62, 82) : c.amount ? between(78, 95) : between(88, 98);
    if (gradeUom) product.productMeasure = [{ grade: { value: sig(between(gLo, gHi)), uom: gradeUom }, sourceCommodity: cgi('commodity-code', slug) }];
    const ore = grades[slug];
    const conc = product.productMeasure?.[0].grade.value;
    if (slug === 'gold') {
      // Doré is reported as the gold it contains
      product.production = { value: sig(contained(slug, oreMt, ore).value * (recovery / 100)), uom: 'koz' };
    } else if (ore && conc && ore.uom === '%') {
      const mt = oreMt * (ore.value / conc) * (recovery / 100) * share;
      product.production = mt < 1 ? { value: sig(mt * 1000), uom: 'kt' } : { value: sig(mt), uom: 'Mt' };
    } else if (ore && conc && ore.uom === 'ppm') {
      product.production = { value: sig((oreMt * ore.value) / (conc / 100) * (recovery / 100)), uom: 't' }; // 1 Mt at 1 ppm is 1 t
    } else {
      product.production = { value: sig(oreMt * (recovery / 100) * share), uom: 'Mt' };
    }
    product.recovery = { value: dp(recovery, 1), uom: '%' };
    list.push(product);
  };
  deposit.internal.slugs.forEach((slug, i) => {
    const c = COMMODITIES[slug];
    if (!c.product || (i > 0 && !chance(0.7))) return;
    if (slug === 'black-coal') make(slug, chance(0.5) ? 'metallurgical-coal' : 'thermal-coal');
    else if (def.lump) {
      make(slug, c.product[0], 0.65);
      make(slug, 'iron-ore-lump', 0.35);
    } else make(slug, c.product[0]);
  });
  return list;
}

const IMPACTS = {
  sulphide: ['acid-mine-drainage', 'dust', 'habitat-modification', 'visual-disturbance'],
  radioactive: ['radioactive-emission', 'radiation', 'dust', 'habitat-modification'],
  coal: ['dust', 'subsidence', 'noise', 'runoff-water'],
  other: ['dust', 'noise', 'visual-disturbance', 'erosion', 'habitat-modification'],
};
const impactsFor = (def, n) => shuffle(IMPACTS[def.radioactive ? 'radioactive' : def.coal ? 'coal' : def.sulphide ? 'sulphide' : 'other']).slice(0, n).map((s) => cgi('environmental-impact', s));

/** How much waste there is and what commodity is left in it, measured against the deposit's commodity. */
function wasteMeasure(deposit, wasteMt, kind, year) {
  const grades = depositGrades(deposit);
  const slug = deposit.internal.slugs[0];
  const factor = kind === 'tailings' ? between(0.06, 0.18) : between(0.1, 0.3);
  const grade = grades[slug] ? { value: sig(grades[slug].value * factor, 2), uom: grades[slug].uom } : null;
  const details = { ...(grade && COMMODITIES[slug].amount ? { commodityAmount: contained(slug, wasteMt, grade) } : {}), ...(grade ? { grade } : {}), commodityOfInterest: commodityRef(deposit, slug) };
  const density = kind === 'tailings' ? between(1.3, 1.7) : between(1.8, 2.2);
  const volume = wasteMt / density; // Mm³
  const measure = {
    miningWasteClassificationMethod: cgi('classification-method-used', kind === 'tailings' && grade && chance(0.5) ? 'jorc-code' : 'non-compliant-resource-estimate'),
    date: `${year}-06-30`,
    sourceReference: [{ title: `Synthetic ${kind === 'tailings' ? 'tailings storage facility' : 'waste dump'} survey, ${year}` }],
    waste: { value: sig(wasteMt), uom: 'Mt' },
    dimension: {
      area: { ...range(volume / between(15, 40), 0.1), uom: 'km2' },
      volume: { ...range(volume, 0.08), uom: 'Mm3' },
      density: { ...range(density, 0.05), uom: 't/m3' },
    },
    measureDetails: [details],
  };
  if (kind === 'tailings' && grade && ['gold', 'copper', 'uranium', 'tantalum'].includes(slug) && chance(0.4)) {
    measure.proposedExtractionMethod = cgi('mining-processing-activity', pick(['leaching', 'flotation', 'bioleaching']));
  }
  return measure;
}

/** Records what has been mined as er:TotalProduction: in the latest statement, or as a historic record. */
function addProduction(deposit, oreMt, year, historic) {
  const grades = depositGrades(deposit);
  const measureDetails = deposit.internal.slugs.filter((s) => grades[s] || BULK.has(s)).map((slug) => ({
    commodityAmount: contained(slug, oreMt, grades[slug]),
    ...(grades[slug] ? { grade: grades[slug] } : {}),
    commodityOfInterest: { href: `#${commodityRef(deposit, slug).href.split('#')[1]}`, title: cgi('commodity-code', slug).title },
  }));
  if (!measureDetails.length) return;
  const amount = { class: 'TotalProduction', ore: { value: sig(oreMt), uom: 'Mt' }, measureDetails };
  const observations = (deposit.properties.oreEstimate ??= []);
  const latest = observations.find((o) => /jorc-code|ni-43-101/.test(o.classificationMethod.href));
  if (!historic && latest) {
    latest.oreAmount.push(amount);
    return;
  }
  observations.push({
    id: `oremeasureobservation.${deposit.id.split('.').pop()}.production${observations.length + 1}`,
    classificationMethod: cgi('classification-method-used', 'non-compliant-resource-estimate'),
    date: `${year}-12-31`,
    oreAmount: [amount],
    sourceReference: [{ title: historic ? `Synthetic historical production record, ${year}` : `Synthetic production report, ${year}` }],
  });
}

function makeMine(deposits, scenario) {
  const seq = ++mineSeq;
  const anchor = deposits[0];
  const coordinates = offset(anchor.geometry.coordinates, 0.3, 2);
  const baseName = anchor.properties.name.replace(/ Prospect$/, '');
  const { statuses, production } = statusHistory(scenario);
  const historic = scenario === 'historic';
  const name = historic ? `${baseName} Mine` : pick([`${baseName} Mine`, `${baseName} Operations`]);
  const mineName = [{ isPreferred: true, mineName: name }];
  if (historic) {
    if (chance(0.5)) mineName.push({ isPreferred: false, mineName: `${baseName} Workings` });
  } else {
    if (chance(0.5)) mineName.push({ isPreferred: false, mineName: `${baseName} ${pick(['Open Pit', 'Underground', 'North', 'Main Pit'])}` });
    if (chance(0.25)) mineName.push({ isPreferred: false, mineName: `${newName()} Mine` });
  }
  const mine = feature('er:Mine', `mine.${seq}`, coordinates, {
    identifier: `${ID}mine/${seq}`,
    name,
    occurrence: location(`miningfeatureoccurrence.${seq}`),
    sourceReference: [DATASET_CITATION],
    mineName,
    status: statuses,
  });
  mine.internal = { scenario, baseName, deposits, activities: [] };
  mines.push(mine);
  if (!production) return mine;

  mine.properties.relatedActivity = [];
  for (const deposit of deposits) {
    const aseq = ++activitySeq;
    const def = PROFILES[deposit.internal.province.profile];
    const [begin, end] = production;
    const lastYear = end === 'now' ? NOW - 1 : end;
    const tonnes = deposit.internal.tonnes ?? logBetween(...def.ore);
    const rate = historic ? between(0.002, 0.05) : tonnes / between(15, 40);
    const oreMt = rate * (lastYear - begin + 1);
    const miningType = historic ? 'underground-mining' : pick(def.mining);
    const stripRatio = miningType === 'underground-mining' ? between(0.1, 0.5) : between(2, 9);
    const activity = feature('er:MiningActivity', `miningactivity.${aseq}`, coordinates, {
      identifier: `${ID}miningactivity/${aseq}`,
      name: `${capital(cgi('mining-activity', miningType).title)} of ${deposit.properties.name} at ${name}`,
      occurrence: location(`miningfeatureoccurrence.${aseq}`),
      activityDuration: { begin: historic ? `${begin}-01-01` : date(begin), end: end === 'now' ? 'now' : historic ? `${end}-12-31` : date(end) },
      oreProcessed: { value: sig(oreMt), uom: 'Mt' },
    });
    if (!historic) {
      const waste = {
        id: `miningwaste.${aseq}.1`,
        wasteType: syn('waste-type', def.form.includes('surficial') ? 'overburden' : 'waste-rock'),
        material: [rock(pick(def.hosts))],
        environmentalImpact: impactsFor(def, int(1, 3)),
        storageType: [cgi('waste-storage', miningType === 'underground-mining' ? pick(['underground', 'surface']) : pick(['surface', 'surface', 'covered']))],
      };
      if (chance(0.45)) waste.miningWasteAmount = wasteMeasure(deposit, oreMt * stripRatio, 'waste', lastYear);
      activity.properties.producedWaste = [waste];
    }
    const slugs = deposit.internal.slugs;
    if (historic) {
      const made = products(`product.${aseq}`, deposit, oreMt);
      if (made.length) activity.properties.producedMaterial = made;
    } else {
      const grade = depositGrades(deposit)[slugs[0]];
      activity.properties.producedMaterial = [{
        id: `product.${aseq}.1`,
        product: syn('product', 'run-of-mine-ore'),
        ...(grade ? { productMeasure: [{ grade, sourceCommodity: cgi('commodity-code', slugs[0]) }] } : {}),
        production: { value: sig(oreMt), uom: 'Mt' },
      }];
    }
    activity.properties.miningType = [cgi('mining-activity', miningType)];
    activity.properties.rawMaterial = [
      { material: rock(def.oreRock), minedMaterialRole: cgi('raw-material-role', 'ore'), proportion: { ...range(100 / (1 + stripRatio), 0.1, 2), uom: '%' } },
      { material: rock(pick(def.hosts)), minedMaterialRole: cgi('raw-material-role', 'waste'), proportion: { ...range((100 * stripRatio) / (1 + stripRatio), 0.05, 2), uom: '%' } },
    ];
    activity.properties.associatedMine = link(mine);
    activity.properties.deposit = link(deposit);
    activity.internal = { deposit, oreMt };
    activities.push(activity);
    mine.internal.activities.push(activity);
    mine.properties.relatedActivity.push(link(activity));
    (deposit.properties.resourceExtraction ??= []).push(link(activity));
    addProduction(deposit, oreMt, lastYear, historic);
  }
  return mine;
}

// Modern mines on deposits at the mining stage (siblings in a project may share a mine)
const mined = new Set();
for (const deposit of occurrences.filter((f) => f.internal.stage === 'mining')) {
  if (mined.has(deposit)) continue;
  const siblings = deposit.properties.parent
    ? occurrences.filter((f) => f !== deposit && f.internal.stage === 'mining' && !mined.has(f) && f.properties.parent?.href === deposit.properties.parent.href)
    : [];
  const group = [deposit, ...(siblings.length && chance(0.4) ? [siblings[0]] : [])];
  group.forEach((f) => mined.add(f));
  makeMine(group, weighted([['operating', 6], ['care-and-maintenance', 2], ['closed', 2]]));
}
// Mines not yet producing, on feasibility-stage deposits
for (const deposit of occurrences.filter((f) => f.internal.stage === 'feasibility')) {
  if (chance(0.45)) makeMine([deposit], weighted([['feasibility', 3], ['development', 2]]));
}
// Historic workings on prospects, occurrences and deposits that were never developed
for (const f of occurrences.filter((o) => ['prospect', 'occurrence'].includes(slugOf(o.properties.type)) || (o.internal.stage === 'none' && slugOf(o.properties.type) === 'deposit'))) {
  if (chance(0.08)) makeMine([f], 'historic');
}

// Related mines: other mines within 25 km
for (const mine of mines) {
  const near = mines
    .filter((m) => m !== mine && distanceKm(m.geometry.coordinates, mine.geometry.coordinates) < 25)
    .sort((a, b) => a.id.localeCompare(b.id))
    .slice(0, 3);
  if (near.length) mine.properties.relatedMine = near.map(link);
}

// ---------------------------------------------------------------- processing plants and activities

const plants = [];
const processing = [];
let plantSeq = 400000;
let processingSeq = 500000;
const PLANT_STATUS = { operating: 'operating', 'care-and-maintenance': 'care-and-maintenance', closed: 'closed' };

for (const mine of mines.filter((m) => PLANT_STATUS[m.internal.scenario])) {
  if (mine.internal.plant) continue;
  // A mine nearby with the same kind of ore and no plant of its own may send its ore here too.
  const profile = mine.internal.deposits[0].internal.province.profile;
  const partner = mines.find((m) => m !== mine && !m.internal.plant && PLANT_STATUS[m.internal.scenario]
    && m.internal.deposits[0].internal.province.profile === profile && distanceKm(m.geometry.coordinates, mine.geometry.coordinates) < 20);
  const served = partner && chance(0.6) ? [mine, partner] : [mine];
  const seq = ++plantSeq;
  const def = PROFILES[profile];
  const name = `${mine.internal.baseName} ${def.plant}`;
  const plant = feature('er:ProcessingPlant', `processingplant.${seq}`, offset(mine.geometry.coordinates, 0.8, 3), {
    identifier: `${ID}processingplant/${seq}`,
    name,
    occurrence: location(`miningfeatureoccurrence.${seq}`),
    sourceReference: [DATASET_CITATION],
    processingPlantName: [{ isPreferred: true, processingPlantName: name }, ...(chance(0.4) ? [{ isPreferred: false, processingPlantName: `${mine.internal.baseName} Mill` }] : [])],
    status: [cgi('mine-status', PLANT_STATUS[mine.internal.scenario])],
    relatedMine: served.map(link),
  });
  for (const m of served) {
    m.internal.plant = plant;
    (m.properties.relatedPlant ??= []).push(link(plant));
  }
  plants.push(plant);

  // One processing activity treating the ore from every mining activity at the mines it serves
  const feeds = served.flatMap((m) => m.internal.activities);
  const pseq = ++processingSeq;
  const oreMt = feeds.reduce((sum, a) => sum + a.internal.oreMt, 0);
  const begins = feeds.map((a) => a.properties.activityDuration.begin).sort();
  const ends = feeds.map((a) => a.properties.activityDuration.end);
  const end = ends.includes('now') ? 'now' : ends.sort().pop();
  const lead = feeds[0].internal.deposit;
  const activity = feature('er:ProcessingActivity', `processingactivity.${pseq}`, plant.geometry.coordinates, {
    identifier: `${ID}processingactivity/${pseq}`,
    name: `Ore treatment at ${name}`,
    occurrence: location(`miningfeatureoccurrence.${pseq}`),
    activityDuration: { begin: begins[0], end },
    oreProcessed: { value: sig(oreMt), uom: 'Mt' },
  });
  const tailings = {
    id: `miningwaste.${pseq}.1`,
    wasteType: syn('waste-type', def.coal || def.lump ? 'coarse-reject' : 'tailings'),
    material: [rock(def.oreRock)],
    environmentalImpact: impactsFor(def, int(1, 3)),
    storageType: [cgi('waste-storage', pick(['surface', 'surface', 'covered', 'underwater']))],
  };
  if (chance(0.7)) tailings.miningWasteAmount = wasteMeasure(lead, oreMt * between(0.85, 0.97), 'tailings', end === 'now' ? NOW - 1 : Number(end.slice(0, 4)));
  activity.properties.producedWaste = [tailings];
  const made = products(`product.${pseq}`, lead, oreMt);
  if (made.length) activity.properties.producedMaterial = made;
  activity.properties.processingType = def.processing.map((s) => cgi('mining-processing-activity', s));
  activity.properties.associatedPlant = link(plant);
  activity.properties.feedMaterial = feeds.map((a) => ({
    material: rock(def.oreRock),
    minedMaterialRole: cgi('raw-material-role', 'ore'),
    ...(feeds.length > 1 ? { proportion: { ...range((100 * a.internal.oreMt) / oreMt, 0.05, 2), uom: '%' } } : {}),
  }));
  plant.properties.relatedActivity = [link(activity)];
  processing.push(activity);
}

// ---------------------------------------------------------------- output

/** Re-creates every object's members in class-table order (members added late move into place). */
function ordered(def, value) {
  const out = {};
  if (def.feature || def.generatedId) for (const key of ['id', 'description', 'identifier', 'name']) if (value[key] !== undefined) out[key] = value[key];
  if (value.class !== undefined) out.class = value.class;
  for (const prop of def.props) {
    const v = value[prop.key];
    if (v === undefined) continue;
    if (v === null) {
      out[prop.key] = null;
      continue;
    }
    const one = (item) => (prop.kind === 'object' ? ordered(CLASSES[prop.classes.length > 1 ? item.class : prop.classes[0]], item) : item);
    out[prop.key] = Array.isArray(v) ? v.map(one) : one(v);
  }
  const extra = Object.keys(value).filter((k) => !(k in out));
  if (extra.length) throw new Error(`${def.name} ${value.id ?? ''}: members not in the schema table: ${extra.join(', ')}`);
  return out;
}

function clean(f) {
  const { id, ...properties } = ordered(classOf(f.featureType), { id: f.id, ...f.properties });
  return { type: f.type, id, featureType: f.featureType, geometry: f.geometry, properties };
}

// ---------------------------------------------------------------- Geoscience Australia features

const ga = buildGaFeatures({ root: ROOT, concepts: VOCAB.concepts, term, unitAt, feature, identifierBase: ID });
if (ga.stats.unmapped.length) console.error(`GA values with no mapping (left out):\n  ${ga.stats.unmapped.join('\n  ')}`);

const NOTE = 'ERML 3.0 test bed data, generated by tools/generate-data.mjs. Features with identifiers under '
  + `${ID}ga/ are built from Geoscience Australia data and carry only GA values; the others are synthetic: `
  + 'names, places and figures invented, vocabulary terms real.';
const SYNTHETIC_SOURCE = { id: 'synthetic', title: 'ERML 3.0 test bed synthetic features (invented, not real data)', licence: 'CC0 1.0' };
function collection(featureType, name, features) {
  const sources = [...(features.some((f) => f.id.startsWith('ga.')) ? [ga.source] : []), SYNTHETIC_SOURCE];
  return {
    type: 'FeatureCollection',
    featureType,
    name,
    description: NOTE,
    sources,
    features: features.map(clean).sort((a, b) => a.id.localeCompare(b.id)),
  };
}

const sets = {
  'er:MineralOccurrence': ['Mineral occurrences', [...ga.occurrences, ...occurrences]],
  'er:Mine': ['Mines', [...ga.mines, ...mines]],
  'er:MiningActivity': ['Mining activities', [...ga.activities, ...activities]],
  'er:ProcessingPlant': ['Processing plants', [...ga.plants, ...plants]],
  'er:ProcessingActivity': ['Processing activities', [...ga.processing, ...processing]],
  'er:MineralSystem': ['Mineral systems', [...ga.systems, ...systems]],
};
const files = Object.fromEntries(Object.entries(sets).map(([type, [name, list]]) => [DATA_FILES[type], collection(type, name, list)]));
const lexicon = {
  description: 'Stratigraphic units that the dataset\'s gsmle:GeologicFeatureRelation values point at, keyed by their Geoscience Australia PID. '
    + 'From the Australian Stratigraphic Units Database via GA\'s stratunits WFS (stratunit:StratigraphicUnit). Generated by tools/generate-data.mjs.',
  source: `${ga.source.attribution}, ${ga.source.licence}`,
  units: ga.lexicon,
};

/** A collection with one feature per line, so a diff shows which features changed. */
function format(data) {
  const { features, ...head } = data;
  const lines = Object.entries(head).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`);
  return `{\n${lines.join('\n')}\n  "features": [\n${features.map((f) => `    ${JSON.stringify(f)}`).join(',\n')}\n  ]\n}`;
}

/** The lexicon: one unit per line. */
function formatLexicon(data) {
  const units = Object.entries(data.units).map(([href, unit]) => `    ${JSON.stringify(href)}: ${JSON.stringify(unit)}`);
  return `{\n  "description": ${JSON.stringify(data.description)},\n  "source": ${JSON.stringify(data.source)},\n  "units": {\n${units.join(',\n')}\n  }\n}`;
}

const check = process.argv.includes('--check');
let stale = false;
mkdirSync(OUT, { recursive: true });
for (const [file, data] of [...Object.entries(files), [LEXICON_FILE, lexicon]]) {
  const text = file === LEXICON_FILE ? `${formatLexicon(data)}\n` : `${format(data)}\n`;
  const path = join(OUT, file);
  if (check) {
    let current = '';
    try { current = readFileSync(path, 'utf8'); } catch { /* missing */ }
    if (current !== text) {
      console.error(`${file} differs from a fresh run of tools/generate-data.mjs`);
      stale = true;
    }
  } else {
    writeFileSync(path, text);
    const count = data.features ? `${data.features.length} features (${data.features.filter((f) => f.id.startsWith('ga.')).length} from GA)` : `${Object.keys(data.units).length} units`;
    console.log(`${file}: ${count}, ${(text.length / 1024).toFixed(0)} KiB`);
  }
}
if (stale) process.exit(1);
