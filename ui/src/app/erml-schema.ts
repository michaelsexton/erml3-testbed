/**
 * The ERML 3.0 JSON encoding used by this test bed, as data.
 *
 * Each class lists the properties the dataset may use, in the order of the XSD sequence (inherited
 * properties first), so writing them in this order gives schema-valid GML. The same table drives:
 *   - erml-gml.ts          JSON → ERML 3.0 GML (in the browser, and in tools/validate-gml.mjs)
 *   - tools/check-data.mjs the dataset checks (keys, cardinality, value shapes, references)
 *
 * The encoding is described in docs/2-specification/erml-json.md. This module must stay runnable by
 * Node's type stripping: type-only imports, no enums, no runtime dependencies.
 */

export type Prefix = 'er' | 'gsmlb' | 'gsmle' | 'gml' | 'swe' | 'cit' | 'gco' | 'xlink' | 'xsi';

export const NS: Record<Prefix, string> = {
  er: 'http://xmlns.earthresourceml.org/EarthResource/3.0',
  gsmlb: 'http://www.opengis.net/gsml/4.1/GeoSciML-Basic',
  gsmle: 'http://www.opengis.net/gsml/4.1/GeoSciML-Extension',
  gml: 'http://www.opengis.net/gml/3.2',
  swe: 'http://www.opengis.net/swe/2.0',
  cit: 'http://standards.iso.org/iso/19115/-3/cit/1.0',
  gco: 'http://standards.iso.org/iso/19115/-3/gco/1.0',
  xlink: 'http://www.w3.org/1999/xlink',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
};

/**
 * How a JSON value is written:
 * - term       { href, title }        gml:ReferenceType (vocabulary term)
 * - link       { href, title }        association to another feature by its gml:identifier
 * - external   { href, title }        a feature outside the dataset by its URI (a stratigraphic unit,
 *                                     a geological province), written by reference
 * - local      { href, title }        reference to an object by gml:id: "#id" in the same feature,
 *                                     "<identifier>#id" in another feature of the dataset
 * - category   { href?, title? }      swe:Category (swe:identifier, swe:label)
 * - quantity   { value, uom }         swe:Quantity
 * - range      { min, max, uom }      swe:QuantityRange
 * - gsmlRange  { min, max, uom }      gsmlb:GSML_QuantityRange (adds lowerValue and upperValue)
 * - instant    "YYYY-MM-DD" | null    gml:TimeInstant; null: xsi:nil, nilReason "unknown"
 * - period     { begin, end }         gml:TimePeriod; null: unknown, "now": ongoing
 * - citation   { title, otherCitationDetails?, onlineResource? }   cit:CI_Citation (onlineResource: a URL)
 * - object     { ... }                a nested object of one of `classes` (choice by its "class" member)
 *
 * Features and objects with a gml:id (`feature`, `generatedId`) may also have "description", written
 * as gml:description. A property marked `nillable` may be null: xsi:nil with nilReason "missing"
 * (an instant: "unknown").
 */
export type ValueKind =
  | 'string' | 'boolean' | 'integer'
  | 'term' | 'link' | 'external' | 'local' | 'category' | 'quantity' | 'range' | 'gsmlRange' | 'instant' | 'period' | 'citation'
  | 'object';

export interface PropertyDef {
  /** JSON member name and XML local name */
  key: string;
  /** namespace of the property element */
  ns: Prefix;
  kind: ValueKind;
  /** kind "object": allowed classes; more than one means the value names its class in "class" */
  classes?: string[];
  min: number;
  /** maximum occurrences; above 1 the JSON value is always an array */
  max: number;
  /** kind "link": the feature types it may point at */
  targets?: FeatureTypeName[];
  /** kind "link": the property on the target that links back (ERML records both directions) */
  reverse?: string;
  /** kind "link": write the linked feature inline when the dataset can resolve it */
  inline?: boolean;
  /** the XSD allows xsi:nil here */
  nillable?: boolean;
  /** the value comes from a test bed vocabulary (no community vocabulary exists) */
  synthetic?: boolean;
}

export interface ClassDef {
  name: string;
  ns: Prefix;
  /** a GML feature: has "id" (gml:id) and may have "identifier" and "name" */
  feature?: boolean;
  /** a GML object whose gml:id the writer generates (no "id" in the JSON) */
  generatedId?: boolean;
  /** a location feature: the writer adds specification (the owning feature) and shape (its geometry) */
  location?: Prefix;
  props: PropertyDef[];
}

const MANY = Infinity;

function p(key: string, ns: Prefix, kind: ValueKind, min: number, max: number, extra: Partial<PropertyDef> = {}): PropertyDef {
  return { key, ns, kind, min, max, ...extra };
}

function obj(key: string, ns: Prefix, classes: string[], min: number, max: number): PropertyDef {
  return { key, ns, kind: 'object', classes, min, max };
}

function link(key: string, min: number, max: number, targets: FeatureTypeName[], extra: Partial<PropertyDef> = {}): PropertyDef {
  return { key, ns: 'er', kind: 'link', min, max, targets, ...extra };
}

/** er:MiningFeature: every mine, plant, activity and waste starts with these. */
const MINING_FEATURE = [
  obj('occurrence', 'er', ['MiningFeatureOccurrence'], 0, MANY),
  p('sourceReference', 'er', 'citation', 0, MANY),
];

/** er:ProductionActivity, after er:MiningFeature. */
const PRODUCTION_ACTIVITY = [
  ...MINING_FEATURE,
  p('activityDuration', 'er', 'period', 1, 1),
  p('oreProcessed', 'er', 'quantity', 0, 1),
  obj('producedWaste', 'er', ['MiningWaste'], 0, MANY),
  obj('producedMaterial', 'er', ['Product'], 0, MANY),
];

/** er:OreMeasure: the common part of reserves, resources, endowment, production and UNFC estimates. */
const ORE_MEASURE = [
  p('ore', 'er', 'quantity', 1, 1),
  obj('dimension', 'er', ['EarthResourceDimension'], 0, 1),
  p('proposedExtractionMethod', 'er', 'category', 0, 1),
  obj('measureDetails', 'er', ['CommodityMeasure'], 1, MANY),
];

/** gsmlb:GSML_GeometricDescriptionValue: how an orientation was determined. */
const GEOMETRIC_DESCRIPTION = [
  p('determinationMethod', 'gsmlb', 'term', 0, 1),
  p('descriptiveOrientation', 'gsmlb', 'string', 0, 1),
];

export const CLASSES: Record<string, ClassDef> = {
  // ---------------------------------------------------------------- mineral occurrences
  MineralOccurrence: {
    name: 'MineralOccurrence', ns: 'er', feature: true, props: [
      // gsmlb:GeologicFeature
      p('observationMethod', 'gsmlb', 'category', 0, MANY),
      obj('occurrence', 'gsmlb', ['MappedFeature'], 0, MANY),
      p('purpose', 'gsmlb', 'string', 0, 1),
      obj('relatedFeature', 'gsmlb', ['GeologicFeatureRelation'], 0, MANY),
      obj('geologicHistory', 'gsmlb', ['GeologicEvent'], 0, MANY),
      // er:EarthResource
      { ...obj('composition', 'er', ['EarthResourceMaterial'], 1, MANY), nillable: true },
      obj('dimension', 'er', ['EarthResourceDimension'], 0, 1),
      p('expression', 'er', 'category', 0, MANY),
      p('form', 'er', 'category', 0, MANY),
      obj('linearOrientation', 'er', ['GSML_LinearOrientation'], 0, MANY),
      obj('planarOrientation', 'er', ['GSML_PlanarOrientation'], 0, MANY),
      p('shape', 'er', 'category', 0, MANY),
      p('sourceReference', 'er', 'citation', 0, MANY),
      obj('explorationHistory', 'er', ['ExplorationActivity'], 0, MANY),
      link('parent', 0, 1, ['er:MineralOccurrence'], { reverse: 'child' }),
      link('child', 0, MANY, ['er:MineralOccurrence'], { reverse: 'parent' }),
      obj('commodityDescription', 'er', ['Commodity'], 1, MANY),
      // er:MineralOccurrence
      p('type', 'er', 'term', 1, 1),
      link('geneticDescription', 0, 1, ['er:MineralSystem'], { reverse: 'resultantResource', inline: true }),
      obj('oreEstimate', 'er', ['OreMeasureObservation'], 0, MANY),
      link('resourceExtraction', 0, MANY, ['er:MiningActivity'], { reverse: 'deposit' }),
      obj('classification', 'er', ['MineralDepositModel'], 0, 1),
      obj('supergeneModification', 'er', ['SupergeneProcess'], 0, MANY),
    ],
  },
  MappedFeature: {
    name: 'MappedFeature', ns: 'gsmlb', feature: true, location: 'gsmlb', props: [
      p('observationMethod', 'gsmlb', 'category', 0, MANY),
      p('positionalAccuracy', 'gsmlb', 'quantity', 0, 1),
      p('mappingFrame', 'gsmlb', 'term', 0, 1),
    ],
  },
  GeologicFeatureRelation: {
    name: 'GeologicFeatureRelation', ns: 'gsmle', generatedId: true, props: [
      // gsmlb:AbstractFeatureRelation: the target
      p('relatedFeature', 'gsmlb', 'external', 1, 1),
      p('relationship', 'gsmle', 'term', 0, 1, { synthetic: true }),
      p('sourceRole', 'gsmle', 'term', 0, 1),
      p('targetRole', 'gsmle', 'term', 0, 1, { synthetic: true }),
    ],
  },
  GeologicEvent: {
    name: 'GeologicEvent', ns: 'gsmlb', feature: true, props: [
      p('eventProcess', 'gsmlb', 'term', 0, MANY),
      obj('numericAge', 'gsmlb', ['NumericAgeRange'], 0, 1),
      p('olderNamedAge', 'gsmlb', 'term', 0, 1),
      p('youngerNamedAge', 'gsmlb', 'term', 0, 1),
      p('eventEnvironment', 'gsmlb', 'category', 0, MANY),
    ],
  },
  NumericAgeRange: {
    name: 'NumericAgeRange', ns: 'gsmlb', props: [
      p('olderBoundDate', 'gsmlb', 'quantity', 0, 1),
      p('youngerBoundDate', 'gsmlb', 'quantity', 0, 1),
    ],
  },
  EarthResourceMaterial: {
    name: 'EarthResourceMaterial', ns: 'er', props: [
      p('earthResourceMaterialRole', 'er', 'term', 1, 1),
      obj('material', 'er', ['RockMaterial'], 1, 1),
      p('proportion', 'er', 'range', 0, 1),
    ],
  },
  RockMaterial: {
    name: 'RockMaterial', ns: 'gsmlb', generatedId: true, props: [
      p('lithology', 'gsmlb', 'term', 0, 1),
    ],
  },
  EarthResourceDimension: {
    name: 'EarthResourceDimension', ns: 'er', props: [
      p('area', 'er', 'gsmlRange', 0, 1),
      p('depth', 'er', 'gsmlRange', 0, 1),
      p('depthOfCover', 'er', 'gsmlRange', 0, 1),
      p('length', 'er', 'gsmlRange', 0, 1),
      p('width', 'er', 'gsmlRange', 0, 1),
    ],
  },
  GSML_LinearOrientation: {
    name: 'GSML_LinearOrientation', ns: 'gsmlb', props: [
      ...GEOMETRIC_DESCRIPTION,
      p('plunge', 'gsmlb', 'range', 0, 1),
      p('trend', 'gsmlb', 'range', 0, 1),
    ],
  },
  GSML_PlanarOrientation: {
    name: 'GSML_PlanarOrientation', ns: 'gsmlb', props: [
      ...GEOMETRIC_DESCRIPTION,
      p('convention', 'gsmlb', 'term', 0, 1),
      p('azimuth', 'gsmlb', 'range', 0, 1),
      p('dip', 'gsmlb', 'range', 0, 1),
      p('polarity', 'gsmlb', 'term', 0, 1),
    ],
  },
  ExplorationActivity: {
    name: 'ExplorationActivity', ns: 'er', feature: true, props: [
      p('activityType', 'er', 'term', 1, 1),
      p('activityDuration', 'er', 'period', 1, 1),
      p('explorationResult', 'er', 'term', 0, MANY),
      p('sourceReference', 'er', 'citation', 0, MANY),
    ],
  },
  Commodity: {
    name: 'Commodity', ns: 'er', feature: true, props: [
      p('commodity', 'er', 'term', 1, 1),
      p('commodityImportance', 'er', 'term', 0, 1, { synthetic: true }),
      p('commodityRank', 'er', 'integer', 0, 1),
      p('endUsePotential', 'er', 'term', 0, MANY),
    ],
  },
  OreMeasureObservation: {
    name: 'OreMeasureObservation', ns: 'er', feature: true, props: [
      p('classificationMethod', 'er', 'term', 1, 1),
      p('date', 'er', 'instant', 0, 1),
      obj('oreAmount', 'er', ['Reserve', 'Resource', 'Endowment', 'TotalProduction', 'UNFCClassification'], 1, MANY),
      p('sourceReference', 'er', 'citation', 0, MANY),
    ],
  },
  Reserve: { name: 'Reserve', ns: 'er', props: [...ORE_MEASURE, p('category', 'er', 'term', 1, 1)] },
  Resource: {
    name: 'Resource', ns: 'er', props: [...ORE_MEASURE, p('category', 'er', 'term', 1, 1), p('includesReserves', 'er', 'boolean', 0, 1)],
  },
  Endowment: {
    name: 'Endowment', ns: 'er', props: [...ORE_MEASURE, p('includesReserves', 'er', 'boolean', 0, 1), p('includesResources', 'er', 'boolean', 0, 1)],
  },
  TotalProduction: { name: 'TotalProduction', ns: 'er', props: [...ORE_MEASURE] },
  UNFCClassification: { name: 'UNFCClassification', ns: 'er', props: [...ORE_MEASURE, p('category', 'er', 'term', 1, 1)] },
  CommodityMeasure: {
    name: 'CommodityMeasure', ns: 'er', props: [
      p('commodityAmount', 'er', 'quantity', 0, 1),
      p('cutOffGrade', 'er', 'quantity', 0, 1),
      p('grade', 'er', 'quantity', 0, 1),
      p('commodityOfInterest', 'er', 'local', 1, 1),
    ],
  },
  MineralDepositModel: {
    name: 'MineralDepositModel', ns: 'er', props: [
      p('mineralDepositType', 'er', 'term', 0, MANY, { synthetic: true }),
    ],
  },
  SupergeneProcess: {
    name: 'SupergeneProcess', ns: 'er', props: [
      p('type', 'er', 'term', 1, 1),
      obj('material', 'er', ['RockMaterial'], 0, MANY),
      p('depth', 'er', 'range', 0, 1),
    ],
  },
  MineralSystem: {
    name: 'MineralSystem', ns: 'er', feature: true, props: [
      p('associationType', 'er', 'category', 1, 1, { synthetic: true }),
      link('resultantResource', 0, MANY, ['er:MineralOccurrence'], { reverse: 'geneticDescription' }),
    ],
  },

  // ---------------------------------------------------------------- mines, plants and activities
  Mine: {
    name: 'Mine', ns: 'er', feature: true, props: [
      ...MINING_FEATURE,
      obj('mineName', 'er', ['MineName'], 1, MANY),
      obj('status', 'er', ['MineStatus'], 1, MANY),
      link('relatedMine', 0, MANY, ['er:Mine']),
      link('relatedActivity', 0, MANY, ['er:MiningActivity'], { reverse: 'associatedMine', inline: true }),
      link('relatedPlant', 0, MANY, ['er:ProcessingPlant'], { reverse: 'relatedMine' }),
    ],
  },
  MiningFeatureOccurrence: {
    name: 'MiningFeatureOccurrence', ns: 'er', feature: true, location: 'er', props: [
      p('observationMethod', 'er', 'category', 0, MANY),
      p('positionalAccuracy', 'er', 'quantity', 0, 1),
    ],
  },
  MineName: {
    name: 'MineName', ns: 'er', props: [
      p('isPreferred', 'er', 'boolean', 1, 1),
      p('mineName', 'er', 'string', 1, 1),
    ],
  },
  MineStatus: {
    name: 'MineStatus', ns: 'er', props: [
      p('startDate', 'er', 'instant', 1, 1, { nillable: true }),
      p('endDate', 'er', 'instant', 0, 1),
      p('status', 'er', 'term', 1, 1),
    ],
  },
  MiningActivity: {
    name: 'MiningActivity', ns: 'er', feature: true, props: [
      ...PRODUCTION_ACTIVITY,
      p('miningType', 'er', 'term', 0, MANY),
      obj('rawMaterial', 'er', ['MinedMaterial'], 0, MANY),
      link('associatedMine', 1, 1, ['er:Mine'], { reverse: 'relatedActivity' }),
      link('deposit', 1, 1, ['er:MineralOccurrence'], { reverse: 'resourceExtraction' }),
    ],
  },
  ProcessingPlant: {
    name: 'ProcessingPlant', ns: 'er', feature: true, props: [
      ...MINING_FEATURE,
      obj('processingPlantName', 'er', ['ProcessingPlantName'], 1, MANY),
      p('status', 'er', 'term', 1, MANY),
      link('relatedActivity', 0, MANY, ['er:ProcessingActivity'], { reverse: 'associatedPlant', inline: true }),
      link('relatedMine', 1, MANY, ['er:Mine'], { reverse: 'relatedPlant' }),
    ],
  },
  ProcessingPlantName: {
    name: 'ProcessingPlantName', ns: 'er', props: [
      p('isPreferred', 'er', 'boolean', 1, 1),
      p('processingPlantName', 'er', 'string', 1, 1),
    ],
  },
  ProcessingActivity: {
    name: 'ProcessingActivity', ns: 'er', feature: true, props: [
      ...PRODUCTION_ACTIVITY,
      p('processingType', 'er', 'term', 0, MANY),
      link('associatedPlant', 1, 1, ['er:ProcessingPlant'], { reverse: 'relatedActivity' }),
      obj('feedMaterial', 'er', ['MinedMaterial'], 0, MANY),
    ],
  },
  MinedMaterial: {
    name: 'MinedMaterial', ns: 'er', props: [
      obj('material', 'er', ['RockMaterial'], 1, 1),
      p('minedMaterialRole', 'er', 'term', 1, 1),
      p('proportion', 'er', 'range', 0, 1),
    ],
  },
  MiningWaste: {
    name: 'MiningWaste', ns: 'er', feature: true, props: [
      ...MINING_FEATURE,
      p('wasteType', 'er', 'term', 1, 1, { synthetic: true }),
      obj('material', 'er', ['RockMaterial'], 0, MANY),
      p('environmentalImpact', 'er', 'term', 0, MANY),
      p('storageType', 'er', 'term', 0, MANY),
      obj('miningWasteAmount', 'er', ['MiningWasteMeasure'], 0, 1),
    ],
  },
  MiningWasteMeasure: {
    name: 'MiningWasteMeasure', ns: 'er', props: [
      p('miningWasteClassificationMethod', 'er', 'term', 1, 1),
      p('date', 'er', 'instant', 0, 1),
      p('sourceReference', 'er', 'citation', 0, MANY),
      p('waste', 'er', 'quantity', 1, 1),
      obj('dimension', 'er', ['WasteDimension'], 0, 1),
      obj('measureDetails', 'er', ['CommodityMeasure'], 1, MANY),
      p('proposedExtractionMethod', 'er', 'category', 0, 1),
    ],
  },
  WasteDimension: {
    name: 'WasteDimension', ns: 'er', props: [
      p('area', 'er', 'gsmlRange', 0, 1),
      p('volume', 'er', 'gsmlRange', 0, 1),
      p('density', 'er', 'gsmlRange', 0, 1),
    ],
  },
  Product: {
    name: 'Product', ns: 'er', feature: true, props: [
      p('product', 'er', 'term', 1, 1, { synthetic: true }),
      p('sourceReference', 'er', 'citation', 0, MANY),
      obj('productMeasure', 'er', ['ProductCommodityMeasure'], 0, MANY),
      p('production', 'er', 'quantity', 0, 1),
      p('recovery', 'er', 'quantity', 0, 1),
    ],
  },
  ProductCommodityMeasure: {
    name: 'ProductCommodityMeasure', ns: 'er', props: [
      p('grade', 'er', 'quantity', 1, 1),
      p('sourceCommodity', 'er', 'term', 1, 1),
    ],
  },
};

/** Top-level feature types: one GeoJSON file each. */
export const FEATURE_TYPES = [
  'er:MineralOccurrence', 'er:Mine', 'er:MiningActivity', 'er:ProcessingPlant', 'er:ProcessingActivity', 'er:MineralSystem',
] as const;
export type FeatureTypeName = (typeof FEATURE_TYPES)[number];

/** The dataset: one file per feature type in ui/public/data/. */
export const DATA_FILES: Record<FeatureTypeName, string> = {
  'er:MineralOccurrence': 'mineral-occurrences.geojson',
  'er:Mine': 'mines.geojson',
  'er:MiningActivity': 'mining-activities.geojson',
  'er:ProcessingPlant': 'processing-plants.geojson',
  'er:ProcessingActivity': 'processing-activities.geojson',
  'er:MineralSystem': 'mineral-systems.geojson',
};

/** The vocabulary file: labels, definitions, hierarchy and ICS ages for every term the data uses. */
export const VOCABULARY_FILE = 'vocabularies.json';

/** The geologic unit lexicon: the stratigraphic units that relatedFeature points at, by URI. */
export const LEXICON_FILE = 'geologic-units.json';

/** Every gml:identifier in the dataset starts with this. */
export const IDENTIFIER_BASE = 'http://example.org/erml3-test/id/';

/** Features built from Geoscience Australia data have identifiers under this; the rest are synthetic. */
export const GA_IDENTIFIER_BASE = `${IDENTIFIER_BASE}ga/`;

/** Where a feature's values come from, read from its identifier. */
export type Provenance = 'ga' | 'synthetic';
export function provenanceOf(identifier: string): Provenance {
  return identifier.startsWith(GA_IDENTIFIER_BASE) ? 'ga' : 'synthetic';
}

/** Coordinate reference system of the GeoJSON geometry, as written to gml:Point/@srsName. */
export const SRS_NAME = 'http://www.opengis.net/def/crs/OGC/1.3/CRS84';

/** gml:identifier/@codeSpace: the identifiers are HTTP URIs. */
export const IDENTIFIER_CODESPACE = 'http://www.ietf.org/rfc/rfc2616';

/** A feature in one of the dataset's GeoJSON files. */
export interface ErmlFeature {
  type: 'Feature';
  id: string;
  featureType: FeatureTypeName;
  /** the location of the feature's occurrence; null for classes without one (er:MineralSystem) */
  geometry: { type: 'Point'; coordinates: [number, number] } | null;
  properties: { identifier: string; name: string; [key: string]: unknown };
}

/** A source of the dataset's values, with its licence (named in every collection). */
export interface DataSource {
  id: Provenance;
  title: string;
  url?: string;
  licence: string;
  attribution?: string;
}

/** One dataset file: a GeoJSON FeatureCollection of a single ERML feature type. */
export interface ErmlCollection {
  type: 'FeatureCollection';
  featureType: FeatureTypeName;
  name: string;
  description: string;
  sources: DataSource[];
  features: ErmlFeature[];
}

/** A unit of the geologic unit lexicon (Australian Stratigraphic Units Database, via GA's WFS). */
export interface LexiconUnit {
  name: string;
  /** ASUD stratigraphic number */
  stratno: number;
  rank?: string;
  unitType?: string;
  description?: string;
  lithology?: string;
  /** CGI lithology URI */
  representativeLithology?: string;
  /** ICS unit URIs */
  olderAge?: string;
  youngerAge?: string;
  /** numeric ages in Ma */
  olderMa?: number;
  youngerMa?: number;
  history?: string;
  parents?: string[];
  state?: string;
}

export interface Lexicon {
  description: string;
  source: string;
  units: Record<string, LexiconUnit>;
}

/** A concept in vocabularies.json. ICS units add ages (Ma), rank, colour, chart order and labels. */
export interface VocabConcept {
  label: string;
  definition?: string;
  scheme: string;
  broader?: string[];
  exactMatch?: string;
  rank?: string;
  begin?: number;
  end?: number;
  beginError?: number;
  endError?: number;
  color?: string;
  order?: number;
  labels?: Record<string, string>;
}

export interface VocabScheme {
  title: string;
  description?: string;
  source: string;
  synthetic?: boolean;
  concepts: number;
}

export interface VocabSource {
  id: string;
  title: string;
  publisher: string;
  url: string;
  retrieved: string;
  licence: string;
}

export interface Vocabularies {
  description: string;
  sources: VocabSource[];
  schemes: Record<string, VocabScheme>;
  concepts: Record<string, VocabConcept>;
}

/** The class definition for a top-level feature type, e.g. "er:Mine" → CLASSES.Mine. */
export function classOf(featureType: string): ClassDef {
  const def = CLASSES[featureType.replace(/^er:/, '')];
  if (!def) throw new Error(`Unknown feature type ${featureType}`);
  return def;
}
