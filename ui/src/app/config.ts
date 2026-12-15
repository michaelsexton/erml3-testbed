/**
 * App configuration: where the dataset is, the map layers, and their symbology.
 *
 * Symbol classes match vocabulary slugs (the last segment of a CGI term URI), which DataService
 * derives from the ERML JSON for the map (see map-style.ts).
 */
import type { FeatureTypeName } from './erml-schema';

/** The dataset and vocabularies, relative to the page's <base href>. */
export const DATA_PATH = 'data/';
/** GeoServer WFS, relative to <base href> (proxied to http://127.0.0.1:8088 by ng serve), and the layer of each feature type. */
export const GEOSERVER_WFS = 'geoserver/wfs';
export const GEOSERVER_LAYERS: Record<FeatureTypeName, string> = {
  'er:MineralOccurrence': 'ermljson:MineralOccurrence',
  'er:Mine': 'ermljson:Mine',
  'er:MiningActivity': 'ermljson:MiningActivity',
  'er:ProcessingPlant': 'ermljson:ProcessingPlant',
  'er:ProcessingActivity': 'ermljson:ProcessingActivity',
  'er:MineralSystem': 'ermljson:MineralSystem',
};
/** The ERML 3.0 XSDs, relative to <base href>; written to xsi:schemaLocation of the GML view. */
export const SCHEMA_PATH = 'schemas/erml-3.0/earthresourceml.xsd';
/** Self-hosted glyphs for MapLibre labels (ui/public/fonts), relative to <base href>. */
export const GLYPHS_PATH = 'fonts/{fontstack}/{range}.pbf';
export const LABEL_FONT = 'noto-sans-medium';
/** MapLibre's web worker, copied from node_modules into the build (angular.json assets). */
export const MAPLIBRE_WORKER_PATH = 'maplibre/maplibre-gl-worker.mjs';

export const TYPE_LABELS: Record<FeatureTypeName, string> = {
  'er:MineralOccurrence': 'Mineral occurrence',
  'er:Mine': 'Mine',
  'er:MiningActivity': 'Mining activity',
  'er:ProcessingPlant': 'Processing plant',
  'er:ProcessingActivity': 'Processing activity',
  'er:MineralSystem': 'Mineral system',
};

/** One symbol class in a legend, matched on vocabulary slugs. */
export interface SymbolClass {
  key: string;
  title: string;
  /** slugs matched; empty for the fallback class */
  values: string[];
  fill: string;
  stroke: string;
}

/** er:MineralOccurrence by its first-ranked commodity (CGI commodity-code). */
export const COMMODITY_CLASSES: SymbolClass[] = [
  { key: 'gold', title: 'Gold', values: ['gold'], fill: '#E6B800', stroke: '#5C4A00' },
  { key: 'copper', title: 'Copper', values: ['copper'], fill: '#E8731A', stroke: '#5A2A05' },
  { key: 'iron', title: 'Iron ore', values: ['iron-ore'], fill: '#C62828', stroke: '#4A0E0E' },
  { key: 'nickel', title: 'Nickel / cobalt', values: ['nickel', 'cobalt'], fill: '#2E8B57', stroke: '#0F3320' },
  { key: 'lead-zinc', title: 'Lead / zinc / silver', values: ['lead', 'zinc', 'silver'], fill: '#5B8DB8', stroke: '#1C3348' },
  { key: 'uranium', title: 'Uranium', values: ['uranium'], fill: '#9ACD32', stroke: '#34460F' },
  { key: 'manganese', title: 'Manganese ore', values: ['manganese-ore'], fill: '#7E57C2', stroke: '#2B1A4A' },
  { key: 'lithium', title: 'Lithium / tantalum', values: ['lithium', 'tantalum'], fill: '#EC407A', stroke: '#5C0F2A' },
  { key: 'bauxite', title: 'Bauxite', values: ['bauxite'], fill: '#BF6B4A', stroke: '#4A2414' },
  { key: 'sands', title: 'Mineral sands', values: ['ilmenite', 'zircon', 'rutile'], fill: '#26C6DA', stroke: '#0B4A52' },
  { key: 'coal', title: 'Coal', values: ['black-coal'], fill: '#3A3A3A', stroke: '#000000' },
  { key: 'other', title: 'Other commodity', values: [], fill: '#9E9E9E', stroke: '#2A2A2A' },
];

/** er:Mine and er:ProcessingPlant by most recent status (CGI mine-status). */
export const STATUS_CLASSES: SymbolClass[] = [
  { key: 'operating', title: 'Operating', values: ['operating', 'operating-continuously', 'operating-intermittently'], fill: '#2E9E44', stroke: '#0E3A17' },
  { key: 'development', title: 'Under development / construction', values: ['under-development', 'construction'], fill: '#9CCC65', stroke: '#33461F' },
  { key: 'feasibility', title: 'Feasibility / pending approval', values: ['feasibility', 'pending-approval'], fill: '#3B82F6', stroke: '#102A55' },
  { key: 'care', title: 'Care and maintenance / not operating', values: ['care-and-maintenance', 'not-operating', 'retention'], fill: '#F59E0B', stroke: '#5A3A04' },
  { key: 'closed', title: 'Closed / abandoned', values: ['closed', 'abandoned'], fill: '#D7263D', stroke: '#4D0A13' },
  { key: 'historic', title: 'Historic', values: ['historic'], fill: '#8D6E63', stroke: '#2E211C' },
  { key: 'other', title: 'Other / unknown', values: [], fill: '#9E9E9E', stroke: '#2A2A2A' },
];

/** er:MineralOccurrence by er:type (CGI mineral-occurrence-type); also sets the symbol size. */
export const OCCURRENCE_TYPE_CLASSES: (SymbolClass & { radius: number })[] = [
  { key: 'project', title: 'Project', values: ['project'], fill: '#2c0875', stroke: '#ffffff', radius: 7.5 },
  { key: 'deposit', title: 'Deposit', values: ['deposit'], fill: '#5b1eb3', stroke: '#ffffff', radius: 6 },
  { key: 'mineralized-zone', title: 'Mineralised zone', values: ['mineralized-zone'], fill: '#8a63d2', stroke: '#ffffff', radius: 5 },
  { key: 'prospect', title: 'Prospect', values: ['prospect'], fill: '#af94e6', stroke: '#35115f', radius: 4.5 },
  { key: 'occurrence', title: 'Occurrence', values: ['occurrence'], fill: '#efdec2', stroke: '#35115f', radius: 3.5 },
];

/**
 * Deposit environments, the top level of the GA deposit classification (eCat 149917, Appendix C),
 * by concept slug, in the compilation's order. Deposit types colour by the environment above them.
 */
export const ENVIRONMENT_COLOURS: Record<string, string> = {
  '1-erosional-and-supergene': '#BF6B4A',
  '2-basin-evaporative': '#E9C46A',
  '3-basin-chemical': '#7E57C2',
  '4-basin-clastic': '#26C6DA',
  '5-basin-hydrothermal': '#5B8DB8',
  '6-metamorphic-hydrothermal': '#E6B800',
  '7-metamorphic': '#8D6E63',
  '8-regional-metasomatic': '#8E24AA',
  '9-volcanic-basin-hydrothermal': '#00897B',
  '10-magmatic-related-hydrothermal': '#E8731A',
  '11-magmatic-hydrothermal': '#C62828',
  '12-orthomagmatic': '#2E8B57',
};

/** Where a feature's values come from (see provenanceOf in erml-schema.ts). */
export const SOURCE_LABELS = {
  ga: { title: 'Geoscience Australia', tag: 'GA data', note: 'Real values from GA, mapped to ERML 3.0' },
  synthetic: { title: 'Synthetic', tag: 'synthetic', note: 'Invented for the test bed, not real data' },
} as const;

/** Credit for the GA values, shown on the map and in the About pane. */
export const GA_ATTRIBUTION =
  '© Commonwealth of Australia (<a href="https://www.ga.gov.au" target="_blank" rel="noopener">Geoscience Australia</a>), ' +
  '<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>';

/** How mineral occurrences are coloured. */
export type ColourBy = 'commodity' | 'age' | 'model' | 'type';
export const COLOUR_BY: { key: ColourBy; title: string; note: string }[] = [
  { key: 'commodity', title: 'First commodity', note: 'er:commodityDescription → CGI commodity code' },
  { key: 'age', title: 'Age of mineralisation', note: 'gsmlb:geologicHistory → ICS chart colours' },
  { key: 'model', title: 'Deposit environment', note: 'er:classification → GA deposit classification' },
  { key: 'type', title: 'Occurrence type', note: 'er:type → CGI mineral occurrence type' },
];

export interface LayerDef {
  key: string;
  title: string;
  note: string;
  visible: boolean;
}

/** Map overlays, bottom to top. */
export const OVERLAYS: LayerDef[] = [
  { key: 'systems', title: 'Mineral systems', note: 'er:MineralSystem footprints, from er:resultantResource', visible: true },
  { key: 'chain', title: 'Value chain links', note: 'deposit → mine → plant, from er:resourceExtraction and er:relatedPlant', visible: false },
  { key: 'occurrences', title: 'Mineral occurrences', note: 'er:MineralOccurrence', visible: true },
  { key: 'orientation', title: 'Orebody strike and dip', note: 'er:planarOrientation (zoom in)', visible: true },
  { key: 'plants', title: 'Processing plants', note: 'er:ProcessingPlant by er:status', visible: true },
  { key: 'mines', title: 'Mines', note: 'er:Mine by most recent er:MineStatus', visible: true },
];

export const BASEMAP = {
  tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
  maxzoom: 19,
  attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
};

/** Initial view: Australia, lon/lat [west, south, east, north]. */
export const INITIAL_BOUNDS: [number, number, number, number] = [112, -44, 154, -9];

/** Click tolerance in screen pixels when identifying features. */
export const CLICK_TOLERANCE_PX = 6;

/** Brand colours used on the map (match --cgi-* in styles.scss). */
export const CGI_PURPLE = '#5b1eb3';
export const CGI_DEEP = '#35115f';

/** Languages the ICS chart labels are offered in (vocabularies.json carries these). */
export const LANGUAGES: { code: string; name: string }[] = [
  { code: 'en', name: 'English' }, { code: 'de', name: 'Deutsch' }, { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' }, { code: 'it', name: 'Italiano' }, { code: 'nl', name: 'Nederlands' },
  { code: 'pl', name: 'Polski' }, { code: 'pt-br', name: 'Português' }, { code: 'ru', name: 'Русский' },
  { code: 'ja', name: '日本語' }, { code: 'ko', name: '한국어' }, { code: 'zh', name: '中文' },
];

/** Colours of ore estimate categories in the charts (slug of the CGI or UNFC term). */
export const ESTIMATE_COLOURS: Record<string, string> = {
  'measured-mineral-resource': '#2c0875',
  'indicated-mineral-resource': '#6a3fc7',
  'inferred-mineral-resource': '#b9a3ea',
  'proved-ore-reserves': '#14703a',
  'probable-ore-reserves': '#6cc08a',
  production: '#8d6e63',
  endowment: '#c9b27c',
};
