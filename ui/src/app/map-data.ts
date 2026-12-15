/**
 * GeoJSON for the map, derived from the dataset summaries, and the legend that explains it.
 * Colours come from config.ts (commodity, deposit environment, status) or the ICS chart itself (age).
 */
import type { Feature, FeatureCollection, Geometry } from 'geojson';

import {
  COMMODITY_CLASSES, ColourBy, ENVIRONMENT_COLOURS, OCCURRENCE_TYPE_CLASSES, STATUS_CLASSES, SymbolClass,
} from './config';
import { Dataset, Summary, footprint } from './dataset';
import { arr, props, slug } from './erml-view';

type Props = Record<string, string | number | boolean | null>;
export type Collection = FeatureCollection<Geometry, Props>;

const FALLBACK = '#9E9E9E';

export function classify<T extends SymbolClass>(classes: T[], value: string | undefined): T {
  return classes.find((c) => value !== undefined && c.values.includes(value)) ?? classes.find((c) => !c.values.length) ?? classes[0];
}

export interface LegendItem {
  key: string;
  title: string;
  colour: string;
  count: number;
  /** a vocabulary term the item stands for (click to filter) */
  href?: string;
}

/** The deposit environment of a deposit type: its topmost broader concept (SKOS). */
export function environmentOf(data: Dataset, href: string): string {
  return [href, ...data.vocab.ancestors(href)].find((h) => !data.vocab.get(h)?.broader?.length) ?? href;
}

/** The ICS unit used for age colours: the Period (or the Era, before periods are defined). */
function ageUnit(data: Dataset, s: Summary) {
  if (s.older === undefined) return undefined;
  return data.vocab.unitAt((s.older + (s.younger ?? s.older)) / 2, 'Period');
}

export function occurrenceColour(data: Dataset, s: Summary, by: ColourBy): { key: string; colour: string; title: string; href?: string } {
  switch (by) {
    case 'commodity': {
      const cls = classify(COMMODITY_CLASSES, slug(s.commodities[0]));
      return { key: cls.key, colour: cls.fill, title: cls.title };
    }
    case 'age': {
      const unit = ageUnit(data, s);
      return unit
        ? { key: unit.href, colour: unit.concept.color ?? FALLBACK, title: unit.concept.label, href: unit.href }
        : { key: 'unknown', colour: FALLBACK, title: 'Unknown' };
    }
    case 'model': {
      const href = s.models[0] && environmentOf(data, s.models[0]);
      return href
        ? { key: href, colour: ENVIRONMENT_COLOURS[slug(href)] ?? FALLBACK, title: data.vocab.label(href), href }
        : { key: 'none', colour: FALLBACK, title: 'Not classified' };
    }
    case 'type': {
      const cls = classify(OCCURRENCE_TYPE_CLASSES, s.kind);
      return { key: cls.key, colour: cls.fill, title: cls.title };
    }
  }
}

/** Legend for the occurrence colours, in a stable order, with counts of the visible features. */
export function legend(data: Dataset, visible: Set<string>, by: ColourBy): LegendItem[] {
  const items = new Map<string, LegendItem>();
  for (const f of data.ofType('er:MineralOccurrence')) {
    const s = data.summary(f.properties.identifier)!;
    const c = occurrenceColour(data, s, by);
    const item = items.get(c.key) ?? { key: c.key, title: c.title, colour: c.colour, count: 0, href: c.href };
    if (visible.has(s.identifier)) item.count++;
    items.set(c.key, item);
  }
  const order = (key: string): number => {
    if (by === 'commodity') return COMMODITY_CLASSES.findIndex((c) => c.key === key);
    if (by === 'type') return OCCURRENCE_TYPE_CLASSES.findIndex((c) => c.key === key);
    if (by === 'age') return -(data.vocab.icsUnit(key)?.begin ?? -1e9);
    const i = Object.keys(ENVIRONMENT_COLOURS).indexOf(slug(key));
    return i < 0 ? 99 : i;
  };
  return [...items.values()].sort((a, b) => order(a.key) - order(b.key));
}

function point(coordinates: [number, number], properties: Props): Feature<Geometry, Props> {
  return { type: 'Feature', geometry: { type: 'Point', coordinates }, properties };
}

function collection(features: Feature<Geometry, Props>[]): Collection {
  return { type: 'FeatureCollection', features };
}

export const EMPTY: Collection = collection([]);

const KIND_ORDER: Record<string, number> = { project: 3, deposit: 2, prospect: 1, occurrence: 0 };

export function occurrences(data: Dataset, visible: Set<string>, by: ColourBy): Collection {
  const out: Feature<Geometry, Props>[] = [];
  for (const f of data.ofType('er:MineralOccurrence')) {
    const s = data.summary(f.properties.identifier)!;
    if (!visible.has(s.identifier) || !s.coordinates) continue;
    const cls = classify(OCCURRENCE_TYPE_CLASSES, s.kind);
    out.push(point(s.coordinates, {
      id: s.identifier,
      name: s.name,
      kind: s.kind ?? '',
      colour: occurrenceColour(data, s, by).colour,
      radius: cls.radius,
      rank: KIND_ORDER[s.kind ?? ''] ?? 0,
      major: s.kind === 'project' || s.kind === 'deposit',
    }));
  }
  return collection(out);
}

export function orientations(data: Dataset, visible: Set<string>): Collection {
  const out: Feature<Geometry, Props>[] = [];
  for (const s of data.summaries.values()) {
    if (s.strike === undefined || !s.coordinates || !visible.has(s.identifier)) continue;
    out.push(point(s.coordinates, { id: s.identifier, strike: Math.round(s.strike), dip: Math.round(s.dip ?? 0) }));
  }
  return collection(out);
}

/** Mines or processing plants as points with an icon per status class. */
export function miningFeatures(data: Dataset, visible: Set<string>, type: 'er:Mine' | 'er:ProcessingPlant'): Collection {
  const prefix = type === 'er:Mine' ? 'mine' : 'plant';
  const out: Feature<Geometry, Props>[] = [];
  for (const f of data.ofType(type)) {
    const s = data.summary(f.properties.identifier)!;
    if (!visible.has(s.identifier) || !s.coordinates) continue;
    out.push(point(s.coordinates, { id: s.identifier, name: s.name, icon: `${prefix}-${classify(STATUS_CLASSES, s.status).key}` }));
  }
  return collection(out);
}

/** Mineral system footprints: the buffered hull of the resources that are visible. */
export function systems(data: Dataset, visible: Set<string>): Collection {
  const out: Feature<Geometry, Props>[] = [];
  for (const f of data.ofType('er:MineralSystem')) {
    const s = data.summary(f.properties.identifier)!;
    if (!visible.has(s.identifier)) continue;
    const resources = s.deposits.filter((d) => visible.has(d)).map((d) => data.summary(d)).filter((r): r is Summary => !!r?.coordinates);
    if (!resources.length) continue;
    const model = mode(resources.flatMap((r) => r.models.slice(0, 1).map((m) => environmentOf(data, m))));
    out.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [footprint(resources.map((r) => r.coordinates!))] },
      properties: { id: s.identifier, name: s.name, colour: ENVIRONMENT_COLOURS[slug(model)] ?? FALLBACK },
    });
  }
  return collection(out);
}

/** Lines along the value chain: deposit → mine (er:MiningActivity), mine → plant (er:relatedPlant). */
export function chain(data: Dataset, visible: Set<string>): Collection {
  const out: Feature<Geometry, Props>[] = [];
  const line = (a: string, b: string, kind: string) => {
    const pa = data.summary(a)?.coordinates;
    const pb = data.summary(b)?.coordinates;
    if (pa && pb && visible.has(a) && visible.has(b) && (pa[0] !== pb[0] || pa[1] !== pb[1])) {
      out.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [pa, pb] }, properties: { kind } });
    }
  };
  for (const f of data.ofType('er:MiningActivity')) {
    const p = props(f);
    line(p['deposit'].href, p['associatedMine'].href, 'extraction');
  }
  for (const f of data.ofType('er:Mine')) {
    for (const plant of arr<{ href: string }>(props(f)['relatedPlant'])) line(f.properties.identifier, plant.href, 'processing');
  }
  return collection(out);
}

/** Lines from the selected feature to everything it links to (both directions). */
export function selectionLinks(data: Dataset, identifier: string | null): { lines: Collection; points: Collection } {
  const s = identifier ? data.summary(identifier) : undefined;
  if (!s) return { lines: EMPTY, points: EMPTY };
  const lines: Feature<Geometry, Props>[] = [];
  const points: Feature<Geometry, Props>[] = [];
  const origins = s.coordinates ? [s.coordinates] : [];
  for (const link of data.links.get(s.identifier) ?? []) {
    const other = data.summary(link.other);
    if (!other?.coordinates) continue;
    points.push(point(other.coordinates, { id: other.identifier, prop: link.prop }));
    for (const o of origins) {
      lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [o, other.coordinates] }, properties: { prop: link.prop } });
    }
  }
  if (s.coordinates) points.push(point(s.coordinates, { id: s.identifier, selected: true }));
  return { lines: collection(lines), points: collection(points) };
}

function mode(values: string[]): string {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}
