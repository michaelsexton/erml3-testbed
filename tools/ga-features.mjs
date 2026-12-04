/**
 * The Geoscience Australia part of the dataset, built from the sources that tools/harvest_ga.py keeps
 * in tools/ga/. Used by tools/generate-data.mjs.
 *
 * Every value comes from a GA source:
 *   - the deposit compilation "Geological setting, age and endowment of major Australian mineral
 *     deposits" (eCat 149917): names, locations, events and ages, host and igneous units, alteration,
 *     commodity classes, endowment, deposit classification, comments
 *   - GA's ERML 2.0 service: occurrence locations, expression, form, type and commodities; mines,
 *     their names, statuses and links; mining activities and their production
 *   - ama:ReservesAndResources (every statement), ama:MineralDepositTemporalControls
 *     (metallogenic events, provinces, citations), ama:ProcessingPlants, ama:MineWaste
 *   - the Australian Stratigraphic Units Database (via GA's stratunits WFS): the unit lexicon
 *
 * Where a GA string becomes a vocabulary term, the mapping is in a table below (and in
 * docs/2-specification/data-sources.md). Nothing is invented: a property with no GA value is left
 * out, or nil where ERML requires it. Identifiers stay under example.org (these are the test bed's
 * records); each feature cites the GA record or dataset it comes from.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CGI = 'http://resource.geosciml.org/classifier/cgi/';
const SYN = 'http://example.org/erml3-test/vocab/';
const DEPOSIT_CLASSIFICATION = `${SYN}deposit-classification`;
const SU = 'http://pid.geoscience.gov.au/geologicFeature/au/SU';
const ASUD_PROVINCE = 'https://asud.ga.gov.au/search-stratigraphic-units/geological-province/';
const NIL = 'http://www.opengis.net/def/nil/';

/** Commodity symbols and names in the GA sources → CGI commodity-code slugs. */
const COMMODITY = {
  Ag: 'silver', Al: 'aluminium', Al2O3: 'alumina', HPA: 'alumina', As: 'arsenic', Asbr: 'crocidolite', Au: 'gold', BaSO4: 'baryte', Brt: 'baryte', Be: 'beryllium',
  Bi: 'bismuth', Bx: 'bauxite', CaF2: 'fluorite', Cd: 'cadmium', Ce2O3: 'cerium', CeO2: 'cerium', Co: 'cobalt', Cr: 'chromium', Cr2O3: 'chromium',
  Cr2O5: 'chromium', Cs: 'cesium', Cs2O: 'cesium', Cu: 'copper', Diamond: 'diamond', Diamonds: 'diamond', Dmd: 'diamond', Dmdg: 'diamond-gemstone',
  Dy2O3: 'dysprosium', Er2O3: 'erbium', Eu2O3: 'europium', F: 'fluorine', Fe: 'iron-ore', FeOre: 'iron-ore', Feox: 'iron-oxide',
  Fl: 'fluorite', Ga: 'gallium', Gd2O3: 'gadolinium', Ge: 'germanium', Graphite: 'graphite', Grfl: 'graphite', Hem: 'hematite',
  Hf: 'hafnium', HfO2: 'hafnium', Ho2O3: 'holmium', Ilm: 'ilmenite', In: 'indium', Ir: 'iridium', K: 'potassium', K2SO4: 'potash',
  'Sulfate of potash': 'potash', La2O3: 'lanthanum', Leu: 'leucoxene', Li: 'lithium', Li2O: 'lithium-oxide', Lu2O3: 'lutetium',
  Mag: 'magnetite', Mg: 'magnesium', MgO: 'magnesia', Mgs: 'magnesite', Mn: 'manganese', MnOre: 'manganese-ore', Mnz: 'monazite',
  Monazite: 'monazite', Mo: 'molybdenum', MoO3: 'molybdenum', NaCl: 'salt', Nb: 'niobium', Nb2O5: 'niobium-pentoxide', Nd2O3: 'neodymium', Ni: 'nickel',
  Os: 'osmium', P: 'phosphorous', P2O5: 'phosphorous-pentoxide', Pb: 'lead', Pd: 'palladium', PGE: 'platinum-group',
  Phos: 'phosphate-rock', Pr2O3: 'praseodymium', Pr6O11: 'praseodymium', Pt: 'platinum', Rb: 'rubidium', Rb2O: 'rubidium', Re: 'rhenium',
  REE: 'rare-earth-element', REO: 'rare-earth-oxide', Rh: 'rhodium', Rt: 'rutile', S: 'sulphur', Sb: 'antimony', Sc: 'scandium',
  Se: 'selenium', Sm2O3: 'samarium', Sn: 'tin', SnO2: 'tin', Ta: 'tantalum', Ta2O5: 'tantalum-pentoxide', Tb2O3: 'terbium', Tb4O7: 'terbium',
  Te: 'tellurium', Th: 'thorium', ThO2: 'thorium', Ti: 'titanium', TiO2: 'titanium', Tm2O3: 'thulium', U: 'uranium',
  U3O8: 'uranium-oxide', V: 'vanadium', V2O5: 'vanadium-pentoxide', W: 'tungsten', WO3: 'tungsten', Y: 'yttrium',
  Y2O3: 'yttrium-oxide', Yb2O3: 'ytterbium', Zn: 'zinc', Zr: 'zirconium', ZrO2: 'zirconia', Zrn: 'zircon',
};

/** The commodity classes of the compilation → test bed commodity-importance terms. */
const IMPORTANCE = [
  ['Major/co-products', 'major-or-co-product'],
  ['Known by-products (10-20%)', 'by-product'],
  ['Known by-products (<10%)', 'minor-by-product'],
  ['Potential by-products', 'potential-by-product'],
];

/** Compilation deposit environments (and groups) → CGI event processes of the mineralising event. */
const ENVIRONMENT_PROCESS = {
  'Erosional and supergene': ['chemical_weathering'],
  'Basin - evaporative': ['chemical_precipitation'],
  'Basin - evaporite': ['chemical_precipitation'],
  'Basin - chemical': ['chemical_precipitation'],
  'Basin - clastic': ['mechanical_deposition'],
  'Basin - hydrothermal': ['alteration', 'chemical_precipitation'],
  'Metamorphic - hydrothermal': ['metamorphic_process', 'alteration'],
  Metamorphic: ['metamorphic_process'],
  'Regional metasomatic': ['alteration'],
  'Volcanic basin - hydrothermal': ['chemical_precipitation', 'alteration'],
  'Magmatic-related - hydrothermal': ['alteration'],
  'Magmatic-hydrothermal': ['intrusion', 'alteration'],
  Orthomagmatic: ['magmatic_crystallisation'],
};
const GROUP_PROCESS = {
  Placer: ['erosion', 'mechanical_deposition'],
  'Calcrete-hosted': ['chemical_precipitation'],
  Paleochannel: ['chemical_precipitation'],
  'Lacustrine sediment-hosted': ['chemical_precipitation'],
};
/** Groups of the erosional and supergene environment whose later events are supergene modification. */
const SUPERGENE_GROUPS = new Set(['Supergene', 'Laterite', 'Clay']);

/** Timing of an associated igneous rock relative to mineralisation → test bed relation roles. */
function igneousRole(timing) {
  const t = String(timing ?? '').toLowerCase();
  if (/^pre-? ?to syn/.test(t)) return 'pre-to-syn-ore-igneous-unit';
  if (t.startsWith('pre-ore')) return 'pre-ore-igneous-unit';
  if (t.startsWith('syn-ore')) return 'syn-ore-igneous-unit';
  if (t.startsWith('post-ore')) return 'post-ore-igneous-unit';
  return 'associated-igneous-unit';
}

/** Statement classification codes of ama:ReservesAndResources → CGI classification methods. */
const CLASSIFICATION_METHOD = {
  'JORC code': 'jorc-code', 'JORC code 2012': 'jorc-code', 'NI 43-101': 'ni-43-101', SAMREC: 'samrec-code', 'S-K 1300 (US SEC)': 'sec-guide',
};
/** Estimate categories of ama:ReservesAndResources: [tonnage field, grade field, ERML class, CGI scheme, category]. */
const CATEGORIES = [
  ['PROVEN_RESERVES', 'PROVEN_GRADE', 'Reserve', 'reserve-assessment-category', 'proved-ore-reserves'],
  ['PROBABLE_RESERVES', 'PROBABLE_GRADE', 'Reserve', 'reserve-assessment-category', 'probable-ore-reserves'],
  ['PROVEN_PROBABLE_RESERVES', 'PROVEN_PROBABLE_GRADE', 'Reserve', 'reserve-assessment-category', 'proved-and-probable-ore-reserves'],
  ['MEASURED_RESOURCES', 'MEASURED_GRADE', 'Resource', 'resource-assessment-category', 'measured-mineral-resource'],
  ['INDICATED_RESOURCES', 'INDICATED_GRADE', 'Resource', 'resource-assessment-category', 'indicated-mineral-resource'],
  ['MEASURED_INDICATED_RESOURCES', 'MEASURED_INDICATED_GRADE', 'Resource', 'resource-assessment-category', 'measured-and-indicated-mineral-resource'],
  ['INFERRED_RESOURCES', 'INFERRED_GRADE', 'Resource', 'resource-assessment-category', 'inferred-mineral-resource'],
];
const UNIT = { Kt: 'kt', 'Kg/t': 'kg/t', 'Kg/m3': 'kg/m3', 'Kg/bcm': 'kg/bcm' };

/** GA mine waste types and storage → test bed waste types and CGI waste storage. */
const WASTE_TYPE = {
  tailings: 'tailings', 'wastes from mineral excavation': 'wastes-from-mineral-excavation', 'general mine waste': 'general-mine-waste',
  'leach residues': 'leach-residues', slag: 'slag', milling: 'milling-waste', 'wash tailings': 'wash-tailings',
};
const WASTE_STORAGE = { surface: 'surface', covered: 'covered', underwater: 'underwater', 'water cover': 'underwater' };

/** GA processing plants: status → CGI mine status; processing types → CGI processing activities. */
const PLANT_STATUS = {
  operating: 'operating', 'care and maintenance': 'care-and-maintenance', planned: 'feasibility', 'under construction': 'construction',
  closed: 'closed', 'refurbishment / redevelopment': 'under-development',
};
const PLANT_HAS_OPERATED = new Set(['operating', 'care and maintenance', 'closed', 'refurbishment / redevelopment']);
const PROCESSING = {
  'bayer process': ['leaching', 'precipitation', 'calcining'], 'hall-heroult': ['electrolysis'], 'high pressure acid leaching': ['leaching'],
  'submerged arc furnace': ['smelting'], 'flash furnace': ['smelting'], isasmelt: ['smelting'], 'blast furnace': ['smelting'],
  sintering: ['agglomeration'], smelting: ['smelting'], 'direct reduction': ['pyrometallurgy'], pelletising: ['agglomeration'],
  comminution: ['comminution'], flotation: ['flotation'], 'carbon-in-leach': ['leaching', 'adsorption'], electrolysis: ['electrolysis'],
  leaching: ['leaching'], 'gravimetric sorting': ['gravimetric-sorting'], 'chemical treatment': ['chemical-treatment'],
  precipitation: ['precipitation'], 'solvent extraction': ['solvent-extraction'], 'becher process': ['chemical-treatment'],
  'chloride process': ['chemical-treatment'], 'ammonia releaching': ['leaching'], 'electric arc furnace': ['smelting'],
  'sulfuric acid roast': ['roasting'], beneficiation: ['physical-treatment'], hydrometallurgy: ['hydrometallurgy'],
  'sulfuric acid process': ['chemical-treatment'], unknown: [],
};
const PRODUCT = {
  alumina: 'alumina', aluminium: 'aluminium', 'ore concentrates': 'ore-concentrates', cobalt: 'cobalt', nickel: 'nickel',
  'lithium hydroxide': 'lithium-hydroxide', manganese: 'manganese', 'nickel-cobalt matte': 'nickel-cobalt-matte', 'nickel sulfate': 'nickel-sulfate',
  copper: 'copper', zinc: 'zinc', 'triuranium octoxide': 'triuranium-octoxide', 'copper cathode': 'copper-cathode', gold: 'gold', silver: 'silver',
  'green iron': 'green-iron', 'iron pellets': 'iron-pellets', 'phosphorous pentoxide': 'phosphorus-pentoxide',
  'rare earth concentrates': 'rare-earth-concentrates', 'ammonium sulfate': 'ammonium-sulfate', ilmenite: 'ilmenite', rutile: 'rutile',
  zircon: 'zircon', 'magnesium oxide': 'magnesium-oxide', 'cobalt sulfate': 'cobalt-sulfate', zirconia: 'zirconia', tin: 'tin',
  'ndpr equivalent': 'ndpr-equivalent', 'rare earth oxides': 'rare-earth-oxides', 'phosphoric acid': 'phosphoric-acid',
  'purified spherical graphite': 'purified-spherical-graphite',
};
/** Plant feed that is ore or a mineral concentrate (the rest are intermediate products, not mined material). */
const FEED_ORE = new Set(['bauxite', 'spodumene', 'iron ore', 'manganese ore', 'heavy mineral sands', 'magnesite', 'ilmenite', 'zircon',
  'tin oxide/cassiterite', 'monazite', 'apatite', 'graphite', 'phosphate']);

// ---------------------------------------------------------------- helpers

const tidy = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : s == null ? undefined : String(s));
const round = (x, n = 6) => Number(Number(x).toPrecision(n));
const lowerFirst = (s) => (s && !/^[A-Z]{2}/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const sentence = (s) => (s ? `${s.charAt(0).toUpperCase()}${s.slice(1)}${/[.!?]$/.test(s) ? '' : '.'}` : '');
const isoDate = (s) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);
const tokens = (v) => (v == null || v === 'N/A' ? [] : String(v).split(/[-,;/ ]+/).filter(Boolean));

export function buildGaFeatures({ root, concepts, term, unitAt, feature, identifierBase }) {
  const dir = join(root, 'tools', 'ga');
  const load = (name) => JSON.parse(readFileSync(join(dir, name), 'utf8')).records;
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
  const GID = `${identifierBase}ga/`;
  const cgi = (scheme, slug) => term(`${CGI}${scheme}/${slug}`);
  const syn = (scheme, slug) => term(`${SYN}${scheme}/${slug}`);
  const has = (href) => Boolean(concepts[href]);
  const commodity = (slug) => cgi('commodity-code', slug);
  for (const slug of new Set(Object.values(COMMODITY))) commodity(slug); // every mapping names a real term
  const unmapped = new Map();
  const note = (what, value) => unmapped.set(`${what}: ${value}`, (unmapped.get(`${what}: ${value}`) ?? 0) + 1);
  /** A GA reference as a vocabulary term, when it is one the vocabulary file knows (not a nil reason). */
  const known = (ref) => (ref?.href && !ref.href.startsWith(NIL) && has(ref.href) ? term(ref.href) : undefined);
  const link = (f) => ({ href: f.properties.identifier, title: f.properties.name });

  const deposits = load('deposits.json');
  const occurrenceRecords = new Map(load('mineral-occurrences.json').map((r) => [r.eno, r]));
  const temporal = new Map(load('temporal-controls.json').map((r) => [r.DEPOSIT_ENO, r]));
  const units = new Map(load('stratigraphic-units.json').map((u) => [u.STRATNO, u]));

  const COMPILATION = {
    title: manifest.compilation.title,
    onlineResource: manifest.compilation.pid,
  };
  const gaRecord = (kind, eno, name, pid) => ({ title: `Geoscience Australia ${kind} ${eno}: ${name}`, onlineResource: pid.replace(/^http:/, 'https:') });

  // Deposit classification terms, found by group and type label
  const classification = new Map();
  for (const [href, c] of Object.entries(concepts)) {
    if (!href.startsWith(`${DEPOSIT_CLASSIFICATION}/`) || !c.broader) continue;
    const parent = concepts[c.broader[0]];
    (classification.get(c.label) ?? classification.set(c.label, []).get(c.label)).push({ href, parent: parent?.label });
  }
  function depositType(group, type) {
    const found = classification.get(tidy(type)) ?? [];
    const hit = found.find((c) => c.parent === tidy(group)) ?? (found.length === 1 ? found[0] : undefined);
    if (!hit && type && tidy(type) !== 'Unknown') note('deposit type', `${group} / ${type}`);
    return hit ? term(hit.href) : undefined;
  }

  /** The lexicon entry title for a unit: its ASUD name, else the compilation's. */
  const unitTitle = (stratno, fallback) => tidy(units.get(stratno)?.NAME) ?? tidy(fallback) ?? `Stratigraphic unit ${stratno}`;
  const referencedUnits = new Set();

  // ---------------------------------------------------------------- mineral occurrences

  const occurrences = [];
  const occurrenceByEno = new Map();
  const memberOf = new Map(); // zone ENO → deposit ENO
  const commodityIds = new Map(); // deposit ENO → slug → Commodity id

  for (const row of deposits) {
    const eno = row.ENO;
    if (!Number.isInteger(eno) || occurrenceByEno.has(eno)) continue;
    const rec = occurrenceRecords.get(eno);
    const coordinates = rec?.coordinates ?? (Number.isFinite(row.Longitude) && Number.isFinite(row.Latitude) ? [row.Longitude, row.Latitude] : null);
    if (!coordinates) continue;
    const id = `ga.mineraloccurrence.${eno}`;
    const name = tidy(row.Deposit);
    const t = temporal.get(eno) ?? {};

    // location
    const location = { id: `${id}.location` };
    if (rec) {
      const method = known(rec.locationMethod);
      if (method) location.observationMethod = [method];
      if (rec.positionalAccuracy) location.positionalAccuracy = rec.positionalAccuracy;
      if (known(rec.mappingFrame)) location.mappingFrame = known(rec.mappingFrame);
    } else {
      location.observationMethod = [cgi('mappedfeatureobservationmethod', 'compilation')];
    }

    // related features: host units, associated igneous units, provinces
    const related = [];
    const relate = (href, title, relationship, role) => {
      if (related.some((r) => r.relatedFeature.href === href && r.relationship.href.endsWith(`/${relationship}`))) return;
      if (href.startsWith(SU)) referencedUnits.add(href);
      related.push({ relatedFeature: { href, title }, relationship: syn('geologic-relationship', relationship), ...(role ? { targetRole: syn('relation-role', role) } : {}) });
    };
    const hosts = [];
    for (let n = 1; n <= 6; n++) {
      const host = { name: tidy(row[`Host rock ${n} - unit name`]), stratno: row[`Host rock ${n} - STRATNO`], lithology: tidy(row[`Host rock ${n} - lithology`]), age: tidy(row[`Host rock ${n} - age`]) };
      if (!host.name && !host.lithology) continue;
      hosts.push(host);
      if (Number.isInteger(host.stratno)) relate(`${SU}${host.stratno}`, unitTitle(host.stratno, host.name), 'hosted-by', 'host-unit');
    }
    for (let n = 1; n <= 9; n++) {
      const stratno = row[`Associated igneous rock ${n} - STRATNO`];
      if (!Number.isInteger(stratno)) continue;
      relate(`${SU}${stratno}`, unitTitle(stratno, row[`Associated igneous rock ${n} - unit name`]), 'associated-with', igneousRole(row[`Associated igneous rock ${n} - timing relative to mineralisation`]));
    }
    for (const ref of rec?.relatedFeature ?? []) {
      const province = ref.href.match(/\/geological-province\/(\d+)$/);
      const unit = ref.href.match(/\/results\/(\d+)$/);
      if (province) relate(`${ASUD_PROVINCE}${province[1]}`, tidy(ref.title) ?? `Province ${province[1]}`, 'located-in', 'geological-province');
      // GA's ERML 2.0 service links units without a role: keep only those the compilation does not
      else if (unit && !related.some((r) => r.relatedFeature.href === `${SU}${unit[1]}`)) relate(`${SU}${unit[1]}`, unitTitle(Number(unit[1]), ref.title), 'associated-with');
    }
    for (const level of ['PROVINCE', 'SUBPROVINCE']) {
      if (t[`${level}_ENO`]) relate(`${ASUD_PROVINCE}${t[`${level}_ENO`]}`, tidy(t[`${level}_NAME`]), 'located-in', 'geological-province');
    }

    // geologic history: the host unit's age (ASUD), then the compilation's events
    const history = [];
    const hostUnit = hosts.map((h) => units.get(h.stratno)).find((u) => u && u.NUMERICOLDERAGE != null && u.NUMERICYOUNGERAGE != null);
    if (hostUnit) {
      const older = Number(hostUnit.NUMERICOLDERAGE);
      const younger = Number(hostUnit.NUMERICYOUNGERAGE);
      const named = (uri, ma) => (uri && has(uri) ? term(uri) : unitAt(ma, 'Epoch'));
      history.push({
        id: `ga.geologicevent.${eno}.host`,
        description: 'Age range of the host unit in the Australian Stratigraphic Units Database.',
        name: `Formation of the ${tidy(hostUnit.NAME)}`,
        numericAge: { olderBoundDate: { value: round(older), uom: 'Ma' }, youngerBoundDate: { value: round(younger), uom: 'Ma' } },
        olderNamedAge: named(hostUnit.REPRESENTATIVEOLDERAGE_URI, older),
        youngerNamedAge: named(hostUnit.REPRESENTATIVEYOUNGERAGE_URI, younger),
      });
    }
    const events = [];
    const slots = [
      { n: 0, prefix: 'Precursor', type: row.Precursor, timing: row.Precursor ? 'Precursor' : null, contribution: row['Precursor contribution'], age: row['Precursor age (Ma)'], error: row['Precursorerror (Ma)'],
        ageType: row['Precursor age type'], basis: row['Precursor age basis'], mineral: row['Precursor mineral dated'], system: row['Precursor age system'],
        radiometric: row['Precursor radiometric age type'], instrument: row['Precursor age instrumentation'], confidence: row['Precursor age confidence'] },
      ...[1, 2, 3].map((n) => ({
        n, environment: row[`Deposit environment ${n}`], group: row[`Deposit group ${n}`], type: row[`Deposit type ${n}`], timing: row[`Timing ${n}`],
        contribution: row[`Contribution ${n}`], age: row[`Age ${n} (Ma)`], error: row[`Error ${n} (Ma)`], ageType: row[`Age type ${n}`], basis: row[`Age basis ${n}`],
        mineral: row[`Mineral dated ${n}`], system: row[`Age system ${n}`], radiometric: row[`Radiometric age type ${n}`], instrument: row[`Age instrumentation ${n}`],
        confidence: row[`Age confidence ${n}`],
      })),
    ].filter((s) => s.type || s.timing || Number.isFinite(s.age));
    const gaEvents = ['FIRST', 'SECOND', 'THIRD'].map((k, i) => ({ index: i + 1, no: t[`${k}_EVENTNO`], name: tidy(t[`${k}_EVENT_NAME`]), age: t[`${k}_AGE_MA`] })).filter((e) => e.no);
    for (const s of slots) {
      const gaEvent = gaEvents.find((e) => Number.isFinite(s.age) && e.age === s.age) ?? gaEvents.find((e) => e.index === s.n);
      if (gaEvent) gaEvents.splice(gaEvents.indexOf(gaEvent), 1);
      const processes = s.n === 0 ? [] : GROUP_PROCESS[tidy(s.group)] ?? ENVIRONMENT_PROCESS[tidy(s.environment)] ?? [];
      if (s.n > 0 && s.environment && !ENVIRONMENT_PROCESS[tidy(s.environment)] && tidy(s.environment) !== 'Unknown') note('environment', s.environment);
      const dating = [s.ageType && `${lowerFirst(tidy(s.ageType))} age`, s.basis && `from ${lowerFirst(tidy(s.basis))}`].filter(Boolean).join(' ');
      const method = [s.system && `${tidy(s.system)}${s.mineral ? ` on ${lowerFirst(tidy(s.mineral))}` : ''}`, s.radiometric && lowerFirst(tidy(s.radiometric)), tidy(s.instrument)].filter(Boolean).join(', ');
      const description = [
        sentence([s.timing && `${lowerFirst(tidy(s.timing))} event`, s.contribution && `${lowerFirst(tidy(s.contribution))} contribution`].filter(Boolean).join(', ')),
        s.type ? `Deposit type: ${tidy(s.type)}.` : '',
        sentence([dating, method].filter(Boolean).join(': ')),
        Number.isFinite(s.confidence) ? `Age confidence ${s.confidence} (compilation scale).` : '',
      ].filter(Boolean).join(' ');
      const event = {
        id: `ga.geologicevent.${eno}.${s.n}`,
        ...(description ? { description } : {}),
        name: gaEvent?.name ?? (s.type ? `${tidy(s.type)} (${lowerFirst(tidy(s.timing ?? 'event'))})` : `${tidy(s.timing)} mineralisation`),
        ...(processes.length ? { eventProcess: processes.map((p) => cgi('eventprocess', p)) } : {}),
      };
      if (Number.isFinite(s.age)) {
        const err = Number.isFinite(s.error) ? s.error : 0;
        const older = round(s.age + err);
        const younger = round(Math.max(0, s.age - err));
        event.numericAge = { olderBoundDate: { value: older, uom: 'Ma' }, youngerBoundDate: { value: younger, uom: 'Ma' } };
        event.olderNamedAge = unitAt(older, 'Age');
        event.youngerNamedAge = unitAt(younger, 'Age');
      }
      history.push(event);
      events.push({ ...s, gaEvent, event });
    }

    // composition: host rocks and alteration, as GA describes them
    const composition = hosts.map((h) => {
      const unit = units.get(h.stratno);
      const material = {};
      const label = [h.name && h.name !== 'Unnamed' ? h.name : null, h.age ? `(${h.age})` : null].filter(Boolean).join(' ');
      const text = [label, h.lithology].filter(Boolean).join(': ');
      if (text) material.description = text;
      if (unit?.REPRESENTATIVELITHOLOGY_URI && has(unit.REPRESENTATIVELITHOLOGY_URI)) material.lithology = term(unit.REPRESENTATIVELITHOLOGY_URI);
      return { earthResourceMaterialRole: cgi('earth-resource-material-role', 'host-rock'), material };
    });
    for (const [column, label] of [['Proximal alteration assemblages', 'Proximal alteration'], ['Regional alteration assemblages', 'Regional alteration']]) {
      if (!row[column]) continue;
      const group = row['Alteration assemblage group'] ? ` (alteration group: ${tidy(row['Alteration assemblage group'])})` : '';
      composition.push({
        earthResourceMaterialRole: cgi('earth-resource-material-role', 'alteration-product'),
        material: { description: `${label}${group}: ${tidy(row[column])}`, lithology: cgi('lithology', 'metasomatic_rock') },
      });
    }

    // commodities: the compilation's classes first, then GA's ERML 2.0 list
    const slugs = [];
    const importance = new Map();
    const add = (slug, imp) => {
      if (!slug) return;
      if (!slugs.includes(slug)) slugs.push(slug);
      if (imp && !importance.has(slug)) importance.set(slug, imp);
    };
    for (const [column, imp] of IMPORTANCE) {
      for (const symbol of tokens(row[column])) {
        if (COMMODITY[symbol]) add(COMMODITY[symbol], imp);
        else note('commodity symbol', symbol);
      }
    }
    for (const c of [...(rec?.commodities ?? [])].sort((a, b) => Number(a.rank) - Number(b.rank))) {
      if (c.commodity.href.startsWith(`${CGI}commodity-code/`) && has(c.commodity.href)) add(c.commodity.href.split('/').pop());
    }

    // endowment (compilation)
    const measures = new Map();
    for (const [key, value] of Object.entries(row)) {
      const m = key.match(/^(.+) \((%|g\/t|ppm|mg\/l|ct\/t|Mt|kt|t|Mct)\)$/);
      if (!m || key === 'Tonnage (Mt)' || typeof value !== 'number') continue;
      const slug = COMMODITY[m[1]];
      if (!slug) { if (!['Heavy minerals', 'Xenotime', 'Osmiridium', 'Ln2O3', 'Brine volume'].includes(m[1])) note('endowment column', m[1]); continue; }
      const grade = ['%', 'g/t', 'ppm', 'mg/l', 'ct/t'].includes(m[2]);
      const symbol = m[1].replace('Cr2O5', 'Cr2O3');
      const entry = measures.get(symbol) ?? measures.set(symbol, { slug }).get(symbol);
      entry[grade ? 'grade' : 'commodityAmount'] = { value: round(value), uom: m[2] };
    }
    for (const entry of measures.values()) add(entry.slug);

    // statements of resources and reserves (ama:ReservesAndResources), added after the deposit list is complete
    const ids = new Map();
    const commodityDescription = slugs.map((slug, i) => {
      const cid = `ga.commodity.${eno}.${slug}`;
      ids.set(slug, cid);
      return { id: cid, commodity: commodity(slug), ...(importance.has(slug) ? { commodityImportance: syn('commodity-importance', importance.get(slug)) } : {}), commodityRank: i + 1 };
    });
    commodityIds.set(eno, ids);
    const ref = (slug) => ({ href: `#${ids.get(slug)}`, title: commodity(slug).title });

    const oreEstimate = [];
    if (Number.isFinite(row['Tonnage (Mt)']) && measures.size) {
      const crirsco = String(row['CRIRSCO-compliant'] ?? '').toUpperCase();
      const sources = [['location', 'Source(s) of data - location'], ['geology', 'Source(s) of data - geology'], ['age', 'Source(s) of data - age'], ['resources and endowment', 'Source(s) of data - resources/endowment']]
        .filter(([, c]) => row[c]).map(([what, c]) => `${what}: ${tidy(row[c])}`).join('; ');
      oreEstimate.push({
        id: `ga.oremeasureobservation.${eno}.endowment`,
        description: `Endowment as compiled by Geoscience Australia. CRIRSCO-compliant: ${{ Y: 'yes', N: 'no', P: 'partly', 'N/A': 'not applicable' }[crirsco] ?? 'not stated'}.`,
        name: 'Endowment (GA compilation)',
        classificationMethod: cgi('classification-method-used', crirsco === 'Y' ? 'crirsco-code' : 'non-compliant-resource-estimate'),
        oreAmount: [{
          class: 'Endowment',
          ore: { value: round(row['Tonnage (Mt)']), uom: 'Mt' },
          measureDetails: [...measures.values()].map((m) => ({ ...(m.commodityAmount ? { commodityAmount: m.commodityAmount } : {}), ...(m.grade ? { grade: m.grade } : {}), commodityOfInterest: ref(m.slug) })),
        }],
        sourceReference: [{ ...COMPILATION, otherCitationDetails: `Appendix A${sources ? `. Sources of ${sources}` : ''}` }],
      });
    }

    // sources
    const sourceReference = [{ ...COMPILATION, otherCitationDetails: 'Appendix A: location, geology, events and ages, commodities and endowment' }];
    if (rec) sourceReference.push(gaRecord('mineral occurrence', eno, rec.name ?? name, rec.identifier));
    for (const r of rec?.sourceReference ?? []) {
      if (!r.title) continue;
      sourceReference.push({ title: tidy(r.title), ...(r.href && !r.href.startsWith(NIL) && /^https?:\/\//.test(r.href) ? { onlineResource: r.href } : {}) });
    }
    const dois = [...new Set(String(t.DOIS ?? '').split(/,\s*/).filter((d) => /^10\.\S+$/.test(d)))];
    const citations = String(t.CITATIONS ?? '').split(/(?<=\d{4}[a-z]?)\s*,\s+/).filter(Boolean);
    dois.forEach((doi, i) => sourceReference.push({ title: citations.length === dois.length ? tidy(citations[i]) : `doi:${doi}`, onlineResource: `https://doi.org/${doi}` }));

    const types = [];
    const principal = depositType(row['Principal deposit group'], row['Principal deposit type']);
    if (principal) types.push(principal);
    for (const s of events) {
      const extra = s.n > 0 ? depositType(s.group, s.type) : undefined;
      if (extra && !types.some((x) => x.href === extra.href)) types.push(extra);
    }

    const properties = {
      identifier: `${GID}mineraloccurrence/${eno}`,
      name,
      ...(row.Comments ? { description: tidy(row.Comments) } : {}),
      observationMethod: [cgi('featureobservationmethod', 'synthesis_of_multiple_published_descriptions')],
      occurrence: [location],
      purpose: 'instance',
      ...(related.length ? { relatedFeature: related } : {}),
      ...(history.length ? { geologicHistory: history } : {}),
      composition: composition.length ? composition : null,
      ...(known(rec?.expression) ? { expression: [known(rec.expression)] } : {}),
      ...((rec?.form ?? []).map(known).filter(Boolean).length ? { form: rec.form.map(known).filter(Boolean) } : {}),
      ...((rec?.shape ?? []).map(known).filter(Boolean).length ? { shape: rec.shape.map(known).filter(Boolean) } : {}),
      sourceReference,
      commodityDescription,
      type: known(rec?.type) ?? cgi('mineral-occurrence-type', 'deposit'),
      ...(oreEstimate.length ? { oreEstimate } : {}),
      ...(types.length ? { classification: { mineralDepositType: types } } : {}),
    };
    if (!commodityDescription.length) {
      note('deposits with no commodity (left out)', 'count');
      continue;
    }
    const supergene = events.filter((s) => s.n > 1 && tidy(s.environment) === 'Erosional and supergene' && SUPERGENE_GROUPS.has(tidy(s.group)));
    if (supergene.length) properties.supergeneModification = supergene.map(() => ({ type: cgi('eventprocess', 'chemical_weathering') }));

    const f = feature('er:MineralOccurrence', id, coordinates, properties);
    f.internal = { eno, row, rec, events, temporal: t, ref };
    occurrences.push(f);
    occurrenceByEno.set(eno, f);
    for (const m of rec?.members ?? []) if (!memberOf.has(m)) memberOf.set(m, eno);
  }
  const depositOf = (n) => occurrenceByEno.get(n) ?? occurrenceByEno.get(memberOf.get(n));

  // parent and child, where both are compilation deposits
  for (const f of occurrences) {
    const parent = occurrenceByEno.get(f.internal.rec?.parent);
    if (!parent || parent === f) continue;
    f.properties.parent = link(parent);
    (parent.properties.child ??= []).push(link(f));
  }

  // statements of resources and reserves
  const statements = new Map();
  for (const r of load('reserves-resources.json')) {
    const deposit = depositOf(r.ENO) ?? depositOf(r.ZONE_ENO);
    if (!deposit) continue;
    const key = `${deposit.internal.eno}|${r.RESOURCE_NO}`;
    (statements.get(key) ?? statements.set(key, { deposit, rows: [] }).get(key)).rows.push(r);
  }
  // every statement, so the resource totals (resource-totals.ts) have each deposit's history
  for (const { deposit, rows } of statements.values()) {
    const head = rows[0];
    const method = CLASSIFICATION_METHOD[head.CLASSIFICATION_METHOD];
    if (!method) { note('classification method', head.CLASSIFICATION_METHOD); continue; }
    const eno = deposit.internal.eno;
    const ids = commodityIds.get(eno);
    const amounts = [];
    for (const [tonnageKey, gradeKey, cls, scheme, category] of CATEGORIES) {
      const groups = new Map();
      for (const r of rows) {
        if (!Number.isFinite(r[tonnageKey]) || r[tonnageKey] <= 0) continue;
        const symbol = r.COMMODITY_CODE;
        let slug = COMMODITY[symbol];
        if (!slug) {
          const byName = String(r.COMMODITY_NAME ?? '').toLowerCase().replace(/\s+/g, '-');
          slug = has(`${CGI}commodity-code/${byName}`) ? byName : undefined;
        }
        if (!slug) { note('estimate commodity', `${symbol} (${r.COMMODITY_NAME})`); continue; }
        if (!ids.has(slug)) {
          const cid = `ga.commodity.${eno}.${slug}`;
          ids.set(slug, cid);
          deposit.properties.commodityDescription.push({ id: cid, commodity: commodity(slug), commodityRank: deposit.properties.commodityDescription.length + 1 });
        }
        const tonnage = `${r[tonnageKey]} ${UNIT[r.TONNAGE_UNIT] ?? r.TONNAGE_UNIT}`;
        const group = groups.get(tonnage) ?? groups.set(tonnage, { ore: { value: round(r[tonnageKey]), uom: UNIT[r.TONNAGE_UNIT] ?? r.TONNAGE_UNIT }, details: [] }).get(tonnage);
        if (group.details.some((d) => d.commodityOfInterest.href === `#${ids.get(slug)}`)) continue;
        group.details.push({
          ...(Number.isFinite(r[gradeKey]) && r.GRADE_UNIT ? { grade: { value: round(r[gradeKey]), uom: UNIT[r.GRADE_UNIT] ?? r.GRADE_UNIT } } : {}),
          commodityOfInterest: { href: `#${ids.get(slug)}`, title: commodity(slug).title },
        });
      }
      for (const g of groups.values()) {
        amounts.push({
          class: cls, ore: g.ore, measureDetails: g.details, category: cgi(scheme, category),
          ...(cls === 'Resource' && ['Y', 'N'].includes(head.INCLUSIVE) ? { includesReserves: head.INCLUSIVE === 'Y' } : {}),
        });
      }
    }
    if (!amounts.length) continue;
    const zone = head.ZONE_ENO && head.ZONE_ENO !== eno && head.ZONE_NAME ? `, ${tidy(head.ZONE_NAME)}` : '';
    (deposit.properties.oreEstimate ??= []).push({
      id: `ga.oremeasureobservation.${eno}.${head.RESOURCE_NO}`,
      name: `${head.CLASSIFICATION_METHOD} statement${zone}`,
      classificationMethod: cgi('classification-method-used', method),
      ...(isoDate(head.RECORD_DATE) ? { date: isoDate(head.RECORD_DATE) } : {}),
      oreAmount: amounts,
      sourceReference: [
        ...(head.RESOURCE_REF ? [{ title: tidy(head.RESOURCE_REF) }] : []),
        { title: 'Geoscience Australia, ama:ReservesAndResources', otherCitationDetails: `Resource statement ${head.RESOURCE_NO}`, onlineResource: manifest.services.earthresource.replace(/\?.*$/, '') },
      ],
    });
  }
  for (const f of occurrences) {
    f.properties.oreEstimate?.sort((a, b) => String(b.date ?? '9999').localeCompare(String(a.date ?? '9999')));
  }

  // ---------------------------------------------------------------- mineral systems (GA metallogenic events)

  const systems = new Map();
  for (const f of occurrences) {
    const principal = f.internal.events.find((s) => s.gaEvent && s.timing === 'Primary') ?? f.internal.events.find((s) => s.gaEvent);
    if (!principal) continue;
    const { no, name } = principal.gaEvent;
    if (!systems.has(no)) {
      systems.set(no, feature('er:MineralSystem', `ga.mineralsystem.${no}`, null, {
        identifier: `${GID}mineralsystem/${no}`,
        name: name ?? `Metallogenic event ${no}`,
        description: `Metallogenic event ${no} of Geoscience Australia's mineral deposit temporal controls (ama:MineralDepositTemporalControls).`,
        associationType: syn('mineral-system-association', 'genetic'),
        resultantResource: [],
      }));
    }
    const system = systems.get(no);
    system.properties.resultantResource.push(link(f));
    f.properties.geneticDescription = link(system);
  }

  // ---------------------------------------------------------------- mines

  const mines = [];
  const mineByEno = new Map();
  for (const r of load('mines.json')) {
    const statuses = (r.status ?? []).map((s) => ({ startDate: isoDate(s.startDate), ...(isoDate(s.endDate) ? { endDate: isoDate(s.endDate) } : {}), status: known(s.status) })).filter((s) => s.status);
    if (!statuses.length || !r.coordinates) { note('mine without status or location', r.eno); continue; }
    const names = (r.mineName ?? []).map((n) => ({ isPreferred: Boolean(n.isPreferred), mineName: tidy(n.mineName) }));
    if (!names.some((n) => n.isPreferred) && names.length) names[0].isPreferred = true;
    const name = names.find((n) => n.isPreferred)?.mineName ?? `Mine ${r.eno}`;
    const location = { id: `ga.mine.${r.eno}.location` };
    if (known(r.locationMethod)) location.observationMethod = [known(r.locationMethod)];
    if (r.positionalAccuracy) location.positionalAccuracy = r.positionalAccuracy;
    const f = feature('er:Mine', `ga.mine.${r.eno}`, r.coordinates, {
      identifier: `${GID}mine/${r.eno}`,
      name,
      occurrence: [location],
      sourceReference: [gaRecord('mine', r.eno, name, r.identifier)],
      mineName: names,
      status: statuses,
    });
    f.internal = { eno: r.eno, rec: r, activities: [], names: names.map((n) => n.mineName.toLowerCase()) };
    mines.push(f);
    mineByEno.set(r.eno, f);
  }
  for (const m of mines) {
    const related = [...new Set(m.internal.rec.relatedMine ?? [])].map((n) => mineByEno.get(typeof n === 'number' ? n : Number(String(n.href ?? n).split('/').pop()))).filter((x) => x && x !== m);
    if (related.length) m.properties.relatedMine = related.map(link);
  }

  // ---------------------------------------------------------------- mining activities

  const activities = [];
  for (const r of load('mining-activities.json')) {
    const deposit = depositOf(r.deposit);
    const mine = mineByEno.get(r.associatedMine);
    if (!deposit || !mine) { note('mining activities whose deposit or mine is not in the dataset (left out)', 'count'); continue; }
    const begin = isoDate(r.begin) === '1900-01-01' ? null : isoDate(r.begin);
    const end = isoDate(r.end);
    const location = { id: `ga.miningactivity.${r.eno}.location` };
    if (known(r.locationMethod)) location.observationMethod = [known(r.locationMethod)];
    if (r.positionalAccuracy) location.positionalAccuracy = r.positionalAccuracy;
    const where = deposit.properties.name === mine.properties.name ? mine.properties.name : `${deposit.properties.name} at ${mine.properties.name}`;
    const years = [begin?.slice(0, 4), end?.slice(0, 4)];
    const properties = {
      identifier: `${GID}miningactivity/${r.eno}`,
      name: `Mining of ${where}${span(years[0], years[1])}`,
      occurrence: [location],
      sourceReference: [gaRecord('mining activity', r.eno, `${where}`, r.identifier)],
      activityDuration: { begin, end },
      ...(r.oreProcessed ? { oreProcessed: r.oreProcessed } : {}),
    };
    const products = (r.producedMaterial ?? []).map((p, i) => {
      const slug = String(p.sourceCommodity?.title ?? '').toLowerCase().replace(/\s+/g, '-');
      const source = has(`${CGI}commodity-code/${slug}`) ? commodity(slug) : undefined;
      return {
        id: `ga.product.${r.eno}.${i + 1}`,
        product: syn('product', 'mine-production'),
        ...(p.grade && source ? { productMeasure: [{ grade: p.grade, sourceCommodity: source }] } : {}),
        ...(p.production ? { production: p.production } : {}),
      };
    });
    if (products.length) properties.producedMaterial = products;
    properties.associatedMine = link(mine);
    properties.deposit = link(deposit);
    const f = feature('er:MiningActivity', `ga.miningactivity.${r.eno}`, r.coordinates ?? mine.geometry.coordinates, properties);
    f.internal = { mine, deposit };
    activities.push(f);
    mine.internal.activities.push(f);
    (mine.properties.relatedActivity ??= []).push(link(f));
    (deposit.properties.resourceExtraction ??= []).push(link(f));
  }

  // mine waste, on the latest mining activity of its mine (ERML records waste as produced by an activity)
  const mineByName = new Map();
  for (const m of mines) for (const n of m.internal.names) if (!mineByName.has(n)) mineByName.set(n, m);
  let wasteKept = 0;
  for (const w of load('mine-waste.json')) {
    const mine = String(w.ASSOCIATED_MINES_AND_DEPOSITS ?? '').split(/[,;]/).map((n) => mineByName.get(n.trim().toLowerCase())).find(Boolean);
    const activity = mine?.internal.activities.slice().sort((a, b) => String(b.properties.activityDuration.end ?? '').localeCompare(String(a.properties.activityDuration.end ?? '')))[0];
    if (!activity) continue;
    const type = WASTE_TYPE[w.WASTE_TYPE];
    if (!type) { note('waste type', w.WASTE_TYPE); continue; }
    const facts = [
      w.WASTE_STRUCTURE && w.WASTE_STRUCTURE !== 'unknown' ? sentence(w.WASTE_STRUCTURE) : '',
      w.WASTE_STATUS ? sentence(w.WASTE_STATUS) : '',
      w.REHABILITATED ? `Rehabilitated: ${w.REHABILITATED}.` : '',
      Number.isFinite(w.MINE_WASTE_HEIGHT) ? `Height ${w.MINE_WASTE_HEIGHT} ${w.HEIGHT_UNITS ?? 'm'}.` : '',
      Number.isFinite(w.PLANNED_VOLUME) ? `Planned volume ${w.PLANNED_VOLUME} ${w.VOLUME_UNITS ?? ''}.`.replace(' .', '.') : '',
      w.MINING_PROCESSING_PERIOD ? `Mining and processing period: ${tidy(w.MINING_PROCESSING_PERIOD)}.` : '',
    ].filter(Boolean).join(' ');
    const waste = {
      id: `ga.miningwaste.${w.ENO}`,
      ...(facts ? { description: facts } : {}),
      identifier: `${GID}miningwaste/${w.ENO}`,
      name: tidy(w.MINE_WASTE_NAME),
      sourceReference: [
        ...(w.REFERENCES ? [{ title: tidy(w.REFERENCES) }] : []),
        { title: `Geoscience Australia mine waste ${w.ENO}, ama:MineWaste`, onlineResource: manifest.services.earthresource.replace(/\?.*$/, '') },
      ],
      wasteType: syn('waste-type', type),
      ...(WASTE_STORAGE[w.STORAGE_TYPE] ? { storageType: [cgi('waste-storage', WASTE_STORAGE[w.STORAGE_TYPE])] } : {}),
    };
    if (Number.isFinite(w.CURRENT_VOLUME) && w.VOLUME_UNITS) {
      const deposit = activity.internal.deposit;
      const ids = commodityIds.get(deposit.internal.eno);
      const named = tokens(w.WASTE_COMMODITIES).map((s) => COMMODITY[s] ?? String(s).toLowerCase()).find((s) => ids.has(s));
      const slug = named ?? deposit.properties.commodityDescription[0].commodity.href.split('/').pop();
      waste.miningWasteAmount = {
        miningWasteClassificationMethod: cgi('classification-method-used', 'non-compliant-resource-estimate'),
        waste: { value: round(w.CURRENT_VOLUME), uom: w.VOLUME_UNITS },
        measureDetails: [{ commodityOfInterest: { href: `${deposit.properties.identifier}#${ids.get(slug)}`, title: commodity(slug).title } }],
      };
    }
    (activity.properties.producedWaste ??= []).push(waste);
    wasteKept++;
  }

  // ---------------------------------------------------------------- processing plants and activities

  const plants = [];
  const processing = [];
  for (const r of load('processing-plants.json')) {
    const fed = new Set();
    for (const [, n] of String(r.FEEDSTOCK_SOURCE ?? '').matchAll(/ENO=(\d+)/g)) {
      const eno = Number(n);
      if (mineByEno.has(eno)) fed.add(mineByEno.get(eno));
      const deposit = depositOf(eno);
      for (const a of activities) if (deposit && a.internal.deposit === deposit) fed.add(a.internal.mine);
    }
    const status = PLANT_STATUS[r.PLANT_STATUS];
    if (!fed.size || !status || !Number.isFinite(r.LONG_GDA94)) { note('processing plants fed by no mine in the dataset (left out)', r.PLANT_NAME); continue; }
    const served = [...fed].sort((a, b) => a.id.localeCompare(b.id));
    const name = tidy(r.PLANT_NAME);
    const id = `ga.processingplant.${r.ENO}`;
    const facts = [r.PLANT_TYPE && r.PLANT_TYPE !== 'unknown' ? `Plant type: ${r.PLANT_TYPE}.` : '', r.OWNERS ? `Owners: ${tidy(r.OWNERS)}.` : '', r.FEEDSTOCK_SOURCE ? `Feedstock: ${tidy(r.FEEDSTOCK_SOURCE)}.` : ''].filter(Boolean).join(' ');
    const plant = feature('er:ProcessingPlant', id, [r.LONG_GDA94, r.LAT_GDA94].map((x) => Number(x.toFixed(5))), {
      identifier: `${GID}processingplant/${r.ENO}`,
      name,
      ...(facts ? { description: facts } : {}),
      occurrence: [{ id: `${id}.location` }],
      sourceReference: [{ title: `Geoscience Australia processing plant ${r.ENO}, ama:ProcessingPlants`, onlineResource: manifest.services.earthresource.replace(/\?.*$/, '') }],
      processingPlantName: [{ isPreferred: true, processingPlantName: name }],
      status: [cgi('mine-status', status)],
      relatedMine: served.map(link),
    });
    for (const m of served) (m.properties.relatedPlant ??= []).push(link(plant));
    plants.push(plant);
    if (!PLANT_HAS_OPERATED.has(r.PLANT_STATUS)) continue;

    const types = [];
    for (const part of String(r.PROCESSING_TYPE ?? 'unknown').toLowerCase().split(/,\s*/)) {
      if (!PROCESSING[part]) { note('processing type', part); continue; }
      for (const slug of PROCESSING[part]) if (!types.includes(slug)) types.push(slug);
    }
    const products = String(r.PROCESSING_PRODUCTS ?? '').split(/,\s*/).filter(Boolean).map((p) => {
      const slug = PRODUCT[p.toLowerCase()];
      if (!slug) note('plant product', p);
      return slug;
    }).filter(Boolean);
    const feed = String(r.COMMODITIES_PROCESSED ?? '').split(/,\s*/).filter((c) => FEED_ORE.has(c.toLowerCase()));
    const pid = `ga.processingactivity.${r.ENO}`;
    const what = r.PROCESSING_TYPE && r.PROCESSING_TYPE !== 'unknown' ? tidy(r.PROCESSING_TYPE) : 'Processing';
    const activity = feature('er:ProcessingActivity', pid, plant.geometry.coordinates, {
      identifier: `${GID}processingactivity/${r.ENO}`,
      name: `${what.charAt(0).toUpperCase()}${what.slice(1)} at ${name}`,
      occurrence: [{ id: `${pid}.location` }],
      sourceReference: [{ title: `Geoscience Australia processing plant ${r.ENO}, ama:ProcessingPlants`, onlineResource: manifest.services.earthresource.replace(/\?.*$/, '') }],
      activityDuration: { begin: null, end: r.PLANT_STATUS === 'operating' ? 'now' : null },
      ...(products.length ? { producedMaterial: products.map((slug, i) => ({ id: `${pid}.product${i + 1}`, product: syn('product', slug) })) } : {}),
      ...(types.length ? { processingType: types.map((slug) => cgi('mining-processing-activity', slug)) } : {}),
      associatedPlant: link(plant),
      ...(feed.length ? { feedMaterial: feed.map((c) => ({ material: { description: tidy(c) }, minedMaterialRole: cgi('raw-material-role', 'ore') })) } : {}),
    });
    plant.properties.relatedActivity = [link(activity)];
    processing.push(activity);
  }

  // ---------------------------------------------------------------- the geologic unit lexicon

  const lexicon = {};
  for (const href of [...referencedUnits].sort()) {
    const u = units.get(Number(href.slice(SU.length)));
    if (!u) continue;
    const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? undefined : round(Number(v)));
    const uri = (v) => (v && has(v) ? v : undefined);
    const entry = {
      name: tidy(u.NAME),
      stratno: u.STRATNO,
      rank: tidy(u.RANK),
      unitType: tidy(u.GEOLOGICUNITTYPE),
      description: tidy(u.DESCRIPTION),
      lithology: tidy(u.LITHOLOGY),
      representativeLithology: uri(u.REPRESENTATIVELITHOLOGY_URI),
      olderAge: uri(u.REPRESENTATIVEOLDERAGE_URI),
      youngerAge: uri(u.REPRESENTATIVEYOUNGERAGE_URI),
      olderMa: num(u.NUMERICOLDERAGE),
      youngerMa: num(u.NUMERICYOUNGERAGE),
      history: tidy(u.GEOLOGICHISTORY),
      parents: [u.SUPERGROUP, u.GROUPNAME, u.SUBGROUP, u.FORMATION, u.MEMBER].map(tidy).filter((p) => p && p !== tidy(u.NAME)),
      state: tidy(u.STATE),
    };
    if (!entry.parents.length) delete entry.parents;
    lexicon[href] = Object.fromEntries(Object.entries(entry).filter(([, v]) => v !== undefined));
  }

  const report = [...unmapped].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} (${n})`);
  return {
    occurrences, mines, activities, plants, processing, systems: [...systems.values()], lexicon,
    stats: { waste: wasteKept, unmapped: report },
    source: {
      id: 'ga', title: `${manifest.attribution}: ${manifest.compilation.title} (eCat ${manifest.compilation.ecat}) and the GA earth resource and stratigraphic unit services`,
      url: manifest.compilation.pid, licence: manifest.licence, attribution: manifest.attribution,
    },
  };
}

/** ", 2009–2011", ", 2013", ", to 2011" or ", from 2009" for a name; empty when neither year is known. */
function span(begin, end) {
  if (begin && end) return begin === end ? `, ${begin}` : `, ${begin}–${end}`;
  if (end) return `, to ${end}`;
  return begin ? `, from ${begin}` : '';
}
