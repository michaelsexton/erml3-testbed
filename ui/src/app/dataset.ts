/**
 * The loaded dataset and the indexes the UI navigates by: features by identifier, links in both
 * directions, which features use which vocabulary term or point at which external feature (a
 * geologic unit or province), property coverage per ERML class, and the per-feature summaries the
 * map and filters work from.
 *
 * Everything here is derived from the ERML JSON and the vocabularies, so it has no Angular
 * dependency and could run under Node.
 */
import { CLASSES, FEATURE_TYPES, classOf, provenanceOf } from './erml-schema';
import type {
  ClassDef, DataSource, ErmlCollection, ErmlFeature, FeatureTypeName, Lexicon, LexiconUnit, Provenance, Vocabularies,
} from './erml-schema';
import {
  type Json, type Ref, arr, commodities, currentStatus, depositTypes, eventAges, mid, mineralisation, props, slug,
} from './erml-view';
import { Vocab } from './vocab';

export interface Link {
  /** identifier of the other feature */
  other: string;
  /** property on `from` that makes the link */
  prop: string;
  /** true when the link is recorded on the other feature (an incoming link) */
  incoming: boolean;
}

/** Per-feature summary for the map, filters and lists. */
export interface Summary {
  identifier: string;
  id: string;
  type: FeatureTypeName;
  name: string;
  /** where the values come from: Geoscience Australia or invented */
  provenance: Provenance;
  coordinates?: [number, number];
  /** er:type slug of mineral occurrences */
  kind?: string;
  /** commodity hrefs, ranked (of the feature or of the deposits it works) */
  commodities: string[];
  /** mineralisation age in Ma (mineral occurrences) */
  older?: number;
  younger?: number;
  /** mineral deposit type hrefs */
  models: string[];
  /** current status slug (mines and plants) */
  status?: string;
  /** mineral system identifier (mineral occurrences) */
  system?: string;
  /** strike (right-hand rule azimuth) and dip of the first planar orientation */
  strike?: number;
  dip?: number;
  /** mineral occurrences this feature is about or works: itself, its deposit, its mines' deposits */
  deposits: string[];
}

export interface Coverage {
  instances: number;
  props: Map<string, number>;
}

export class Dataset {
  readonly vocab: Vocab;
  readonly collections: Record<FeatureTypeName, ErmlCollection>;
  readonly features: ErmlFeature[] = [];
  readonly byIdentifier = new Map<string, ErmlFeature>();
  readonly byId = new Map<string, ErmlFeature>();
  readonly summaries = new Map<string, Summary>();
  /** links by identifier, both directions, de-duplicated */
  readonly links = new Map<string, Link[]>();
  /** vocabulary href → identifiers of the features that use it */
  readonly usage = new Map<string, Set<string>>();
  /** vocabulary href → ERML property names it is used under */
  readonly usedAs = new Map<string, Set<string>>();
  /** external feature href (gsmlb:relatedFeature: a geologic unit or province) → identifiers pointing at it */
  readonly external = new Map<string, Set<string>>();
  /** external feature href → its title as written in the data */
  readonly externalTitles = new Map<string, string>();
  /** "Class.property" → vocabulary hrefs used there */
  readonly propTerms = new Map<string, Set<string>>();
  /** class name → instance and property counts across the dataset */
  readonly coverage = new Map<string, Coverage>();
  /** number of gml:id-bearing objects (features, nested features) */
  objects = 0;

  /** the sources named by the collections, de-duplicated */
  readonly sources: DataSource[] = [];
  /** geologic units the data points at, by PID (geologic-units.json) */
  readonly lexicon: Lexicon;

  constructor(collections: Record<FeatureTypeName, ErmlCollection>, vocabularies: Vocabularies, lexicon: Lexicon) {
    this.vocab = new Vocab(vocabularies);
    this.lexicon = lexicon;
    this.collections = collections;
    for (const type of FEATURE_TYPES) {
      for (const source of collections[type].sources ?? []) {
        if (!this.sources.some((s) => s.id === source.id)) this.sources.push(source);
      }
    }
    for (const type of FEATURE_TYPES) {
      for (const f of collections[type].features) {
        this.features.push(f);
        this.byIdentifier.set(f.properties.identifier, f);
        this.byId.set(f.id, f);
      }
    }
    for (const f of this.features) this.index(f);
    for (const f of this.features) this.summaries.set(f.properties.identifier, this.summarise(f));
    // deposits worked by mines and plants, through their activities
    for (const s of this.summaries.values()) s.deposits = this.depositsOf(s.identifier, new Set());
    for (const s of this.summaries.values()) {
      if (s.type === 'er:MineralOccurrence' || s.type === 'er:MineralSystem') continue;
      const deposits = s.deposits.map((d) => this.summaries.get(d)!).filter(Boolean);
      s.commodities = [...new Set(deposits.flatMap((d) => d.commodities))];
      s.models = [...new Set(deposits.flatMap((d) => d.models))];
    }
  }

  get(identifier: string | undefined): ErmlFeature | undefined {
    return identifier ? this.byIdentifier.get(identifier) : undefined;
  }

  summary(identifier: string): Summary | undefined {
    return this.summaries.get(identifier);
  }

  ofType(type: FeatureTypeName): ErmlFeature[] {
    return this.collections[type].features;
  }

  /** Linked features of one property (outgoing or incoming), resolved. */
  linked(identifier: string, prop?: string): ErmlFeature[] {
    return (this.links.get(identifier) ?? [])
      .filter((l) => !prop || l.prop === prop)
      .map((l) => this.byIdentifier.get(l.other))
      .filter((f): f is ErmlFeature => !!f);
  }

  /** A unit of the geologic unit lexicon, by its PID. */
  unit(href: string | undefined): LexiconUnit | undefined {
    return href ? this.lexicon.units[href] : undefined;
  }

  /** Name of a vocabulary term, lexicon unit or external feature, for filter chips and lists. */
  title(href: string): string {
    return this.vocab.get(href) ? this.vocab.label(href) : (this.unit(href)?.name ?? this.externalTitles.get(href) ?? href);
  }

  /** Features that use a vocabulary term or anything narrower, or that point at an external feature. */
  using(href: string, narrower = true): Set<string> {
    if (this.external.has(href)) return new Set(this.external.get(href));
    const out = new Set<string>();
    for (const h of narrower ? this.vocab.descendants(href) : [href]) {
      for (const id of this.usage.get(h) ?? []) out.add(id);
    }
    return out;
  }

  // ---------------------------------------------------------------- indexing

  private index(f: ErmlFeature): void {
    const identifier = f.properties.identifier;
    const addLink = (from: string, other: string, prop: string, incoming: boolean) => {
      const list = this.links.get(from) ?? [];
      if (!list.some((l) => l.other === other && l.prop === prop)) list.push({ other, prop, incoming });
      this.links.set(from, list);
    };
    this.walk(classOf(f.featureType), { id: f.id, ...f.properties }, (def, key, value) => {
      const prop = def.props.find((p) => p.key === key);
      if (!prop) return;
      for (const v of arr<Json>(value as Json)) {
        if (prop.kind === 'term' || (prop.kind === 'category' && v?.['href'])) {
          this.addUsage(v['href'], identifier, key);
          const at = `${def.name}.${key}`;
          this.propTerms.set(at, (this.propTerms.get(at) ?? new Set<string>()).add(v['href']));
        } else if (prop.kind === 'link') {
          addLink(identifier, v['href'], key, false);
          // record the reverse direction on the target unless it records the link itself
          if (!prop.reverse) addLink(v['href'], identifier, key, true);
        } else if (prop.kind === 'external' && v?.['href']) {
          this.external.set(v['href'], (this.external.get(v['href']) ?? new Set<string>()).add(identifier));
          if (v['title'] && !this.externalTitles.has(v['href'])) this.externalTitles.set(v['href'], v['title']);
        } else if (prop.kind === 'local' && /^https?:/.test(v['href'])) {
          const other = v['href'].split('#')[0];
          if (other !== identifier) {
            addLink(identifier, other, key, false);
            addLink(other, identifier, key, true);
          }
        }
      }
    });
  }

  private addUsage(href: string | undefined, identifier: string, key: string): void {
    if (!href) return;
    const set = this.usage.get(href) ?? new Set<string>();
    set.add(identifier);
    this.usage.set(href, set);
    const as = this.usedAs.get(href) ?? new Set<string>();
    as.add(key);
    this.usedAs.set(href, as);
  }

  /** Visits every property of an object tree typed by the class table, counting coverage. */
  private walk(def: ClassDef, value: Json, visit: (def: ClassDef, key: string, value: unknown) => void): void {
    const cov = this.coverage.get(def.name) ?? { instances: 0, props: new Map<string, number>() };
    this.coverage.set(def.name, cov);
    cov.instances++;
    if (def.feature) this.objects++;
    for (const prop of def.props) {
      const v = value[prop.key];
      if (v === undefined || (Array.isArray(v) && !v.length)) continue;
      cov.props.set(prop.key, (cov.props.get(prop.key) ?? 0) + 1);
      visit(def, prop.key, v);
      if (prop.kind !== 'object') continue;
      for (const child of arr<Json>(v as Json)) {
        const cls = CLASSES[child['class'] ?? prop.classes![0]];
        if (cls) this.walk(cls, child, visit);
      }
    }
  }

  private summarise(f: ErmlFeature): Summary {
    const p = props(f);
    const s: Summary = {
      identifier: p['identifier'],
      id: f.id,
      type: f.featureType,
      name: p['name'],
      provenance: provenanceOf(p['identifier']),
      coordinates: f.geometry?.coordinates,
      commodities: [],
      models: [],
      deposits: [],
    };
    if (f.featureType === 'er:MineralOccurrence') {
      s.kind = slug(p['type']?.href);
      s.commodities = commodities(f).map((c) => c['commodity'].href);
      s.models = depositTypes(f).map((r) => r.href);
      const ages = eventAges(mineralisation(f));
      s.older = ages?.older;
      s.younger = ages?.younger;
      s.system = (p['geneticDescription'] as Ref | undefined)?.href;
      const plane = arr<Json>(p['planarOrientation'])[0];
      s.strike = mid(plane?.['azimuth']);
      s.dip = mid(plane?.['dip']);
    } else if (f.featureType === 'er:MineralSystem') {
      const resources = arr<Ref>(p['resultantResource']).map((r) => r.href);
      s.deposits = resources;
    } else {
      s.status = slug(currentStatus(f)?.href);
    }
    return s;
  }

  private depositsOf(identifier: string, seen: Set<string>): string[] {
    if (seen.has(identifier)) return [];
    seen.add(identifier);
    const f = this.byIdentifier.get(identifier);
    if (!f) return [];
    const p = props(f);
    switch (f.featureType) {
      case 'er:MineralOccurrence':
        return [identifier];
      case 'er:MineralSystem':
        return arr<Ref>(p['resultantResource']).map((r) => r.href);
      case 'er:MiningActivity':
        return [p['deposit'].href];
      case 'er:Mine':
        return unique(arr<Ref>(p['relatedActivity']).flatMap((r) => this.depositsOf(r.href, seen)));
      case 'er:ProcessingPlant':
        return unique(arr<Ref>(p['relatedMine']).flatMap((r) => this.depositsOf(r.href, seen)));
      case 'er:ProcessingActivity':
        return this.depositsOf(p['associatedPlant'].href, seen);
    }
  }
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}

// ---------------------------------------------------------------- value chain

export interface ChainNode {
  identifier: string;
  type: FeatureTypeName;
  name: string;
  column: number;
  start: boolean;
}
export interface ChainEdge {
  from: string;
  to: string;
  label: string;
}

const COLUMN: Record<FeatureTypeName, number> = {
  'er:MineralSystem': 0,
  'er:MineralOccurrence': 1,
  'er:MiningActivity': 2,
  'er:Mine': 3,
  'er:ProcessingPlant': 4,
  'er:ProcessingActivity': 5,
};

/** Reverse property pairs, written once on the graph's edges. */
const PAIRS: Record<string, string> = {
  geneticDescription: 'resultantResource',
  resourceExtraction: 'deposit',
  relatedActivity: 'associatedMine / associatedPlant',
  relatedPlant: 'relatedMine',
  parent: 'child',
};

/**
 * The neighbourhood of a feature along the resource value chain: mineral system → occurrence →
 * mining activity → mine → processing plant → processing activity. Mineral systems and parents are
 * shown but not expanded (they would pull in whole provinces), so the graph stays readable.
 */
export function valueChain(data: Dataset, start: string, maxNodes = 36): { nodes: ChainNode[]; edges: ChainEdge[] } {
  const nodes = new Map<string, ChainNode>();
  const edges = new Map<string, ChainEdge>();
  const queue: [string, number][] = [[start, 0]];
  while (queue.length && nodes.size < maxNodes) {
    const [identifier, depth] = queue.shift()!;
    if (nodes.has(identifier)) continue;
    const f = data.get(identifier);
    if (!f) continue;
    nodes.set(identifier, { identifier, type: f.featureType, name: f.properties.name, column: COLUMN[f.featureType], start: identifier === start });
    const isStart = identifier === start;
    if (!isStart && (f.featureType === 'er:MineralSystem' || depth > 4)) continue;
    for (const link of data.links.get(identifier) ?? []) {
      if (link.prop === 'commodityOfInterest' || (link.prop === 'relatedMine' && !isStart)) continue;
      if (!isStart && (link.prop === 'child' || link.prop === 'resultantResource')) continue;
      const key = [identifier, link.other].sort().join(' ');
      const label = PAIRS[link.prop] ? `${link.prop} ⇄ ${PAIRS[link.prop]}` : link.prop;
      if (!edges.has(key)) edges.set(key, { from: identifier, to: link.other, label });
      queue.push([link.other, depth + 1]);
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()].filter((e) => nodes.has(e.from) && nodes.has(e.to)) };
}

// ---------------------------------------------------------------- footprints

/** Convex hull of points buffered by `radius` degrees: a mineral system footprint. */
export function footprint(points: [number, number][], radius = 0.12): [number, number][] {
  const samples: [number, number][] = [];
  for (const [x, y] of points) {
    const k = 1 / Math.max(0.2, Math.cos((y * Math.PI) / 180));
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 2 * Math.PI;
      samples.push([x + Math.cos(a) * radius * k, y + Math.sin(a) * radius]);
    }
  }
  const hull = convexHull(samples);
  return [...hull, hull[0]];
}

function convexHull(points: [number, number][]): [number, number][] {
  const pts = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}
