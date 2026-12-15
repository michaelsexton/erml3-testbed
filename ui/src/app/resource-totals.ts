/**
 * Resource and reserve totals by year, for one commodity, over a set of mineral occurrences and all
 * their descendants (er:child). A port of ResourceTotalsProcess, the erml:ResourceTotals WPS process,
 * and of the "Analyse Resources" totals in michaelsexton/erml3-testbed (commit f9f5e62). Instead of
 * querying a GeoPackage, it reads er:oreEstimate from the ERML JSON, so it runs in the browser with no
 * server. The rules are the same:
 *
 * - contained commodity is ore × grade where an estimate gives those but no amount;
 * - an occurrence's own estimates are ignored when a descendant reports, to avoid double counting;
 * - each occurrence contributes the last estimate of each kind it reported in a year, whatever the
 *   classification method (JORC, NI 43-101, SAMREC, ...);
 * - occurrences are grouped by their parent (normally the deposit or project); a group's report for a
 *   year replaces its previous one, and carries forward in years the group does not report;
 * - series are per kind with categories combined, or per kind and category; methods are summed.
 *
 * Amounts and ore are in tonnes; a grade total keeps the amount and ore it is the ratio of.
 * No Angular or DOM imports: Node runs this module too.
 */
import type { Dataset } from './dataset';
import type { ErmlFeature } from './erml-schema';
import { type Json, type Qty, arr } from './erml-view';

/** Mass units in tonnes (as upstream). */
export const TONNES: Record<string, number> = {
  t: 1, kt: 1e3, Mt: 1e6, kg: 1e-3, g: 1e-6, oz: 31.1034768e-6, koz: 31.1034768e-3, Moz: 31.1034768,
};
/** Grade units as a mass fraction (as upstream). */
export const FRACTION: Record<string, number> = { '%': 1e-2, 'kg/t': 1e-3, 'g/t': 1e-6, ppm: 1e-6, ppb: 1e-9 };

/** Labels of combined totals, by er:OreMeasure class. */
const KIND_TOTALS: Record<string, string> = {
  Resource: 'Total mineral resource', Reserve: 'Total ore reserve', Endowment: 'Total endowment',
  TotalProduction: 'Total production', UNFCClassification: 'Total UNFC classification',
};

/** Labels of measures that have no category concept, by class. */
const CLASS_LABELS: Record<string, string> = {
  Endowment: 'endowment', TotalProduction: 'total production', Resource: 'resource', Reserve: 'reserve',
  UNFCClassification: 'UNFC classification',
};

/** Label of a concept (category, method, commodity), or of a measure class standing in for a category. */
export function measureLabel(data: Dataset, href: string, lang = 'en'): string {
  return CLASS_LABELS[href] ?? data.vocab.label(href, lang, href.slice(href.lastIndexOf('/') + 1));
}

export type Metric = 'amount' | 'grade' | 'ore';

/** One commodity in one er:OreMeasure of one dated er:OreMeasureObservation. */
export interface EstimatePoint {
  /** gml:identifier of the mineral occurrence */
  occurrence: string;
  /** gml:id of the er:OreMeasureObservation */
  observation: string;
  /** the er:OreMeasure class: Resource, Reserve, Endowment, TotalProduction, UNFCClassification */
  kind: string;
  /** er:category concept, or the class where the measure has none */
  category: string;
  /** er:classificationMethod concept */
  method: string;
  /** er:commodity concept of the er:Commodity the measure is of */
  commodity: string;
  date: string;
  /** epoch milliseconds (UTC) of the date */
  time: number;
  amount?: Qty;
  grade?: Qty;
  ore?: Qty;
}

/** One occurrence's estimate in a yearly total. */
export interface TotalPart {
  occurrence: string;
  /** the occurrence it is grouped under: its parent, or itself */
  group: string;
  category: string;
  method: string;
  date: string;
  year: number;
  amountTonnes: number | null;
  oreTonnes: number | null;
  /** the amount was calculated as ore × grade */
  derived: boolean;
}

export interface ResourceTotal {
  year: number;
  time: number;
  date: string;
  /** kind, or kind and category */
  series: string;
  label: string;
  kind: string;
  /** set when categories are kept apart */
  category: string | null;
  /** classification methods summed into the total, most parts first */
  methods: { method: string; parts: number }[];
  amount: { tonnes: number | null; parts: number };
  ore: { tonnes: number | null; parts: number };
  grade: { amountTonnes: number | null; oreTonnes: number | null; parts: number };
  /** parts whose amount is ore × grade */
  derived: number;
  /** parts carried forward from an earlier year */
  carried: number;
  /** every part, largest first */
  parts: TotalPart[];
}

export interface ResourceTotals {
  /** occurrences asked for */
  selected: number;
  /** with their descendants */
  occurrences: number;
  /** occurrences whose estimates count toward the totals */
  reporting: number;
  commodity: string | null;
  combine: boolean;
  /** commodities with a value, and how many occurrences report each */
  commodities: { commodity: string; occurrences: number }[];
  /** units the commodity is reported in, most used first */
  units: Record<Metric, string[]>;
  /** newest first */
  totals: ResourceTotal[];
}

const finite = (q: Qty | undefined): q is Qty => !!q && Number.isFinite(q.value);

/** A quantity in tonnes, where its unit is a mass upstream understands. */
export function inTonnes(q: Qty | undefined): number | null {
  const factor = q ? TONNES[q.uom] : undefined;
  return finite(q) && factor !== undefined ? q.value * factor : null;
}

/** Factor from `unit` to tonnes (amount, ore) or to a mass fraction (grade). */
export function unitFactor(metric: Metric, unit: string | undefined): number | undefined {
  return (metric === 'grade' ? FRACTION : TONNES)[unit ?? ''];
}

/** Epoch milliseconds (UTC) of an xsd:date or dateTime; years and months start on the 1st. */
export function timeOf(date: string | undefined): number | null {
  if (!date) return null;
  const d = date.length === 4 ? `${date}-01-01` : date.length === 7 ? `${date}-01` : date;
  const t = Date.parse(d);
  return Number.isFinite(t) ? t : null;
}

export const yearOf = (time: number): number => new Date(time).getUTCFullYear();

const parentOf = (data: Dataset, id: string): string | undefined =>
  (data.get(id)?.properties['parent'] as Json)?.href ?? undefined;

/** The occurrences and all their descendants (er:child), each once. */
export function withDescendants(data: Dataset, roots: Iterable<string>): string[] {
  const out = new Set<string>();
  const queue = [...roots];
  while (queue.length) {
    const id = queue.shift()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const child of arr<Json>(data.get(id)?.properties['child'])) queue.push(child.href);
  }
  return [...out];
}

/** er:commodity of the er:Commodity an er:commodityOfInterest points at (`#gml:id`, in the same feature). */
function commodityOf(f: ErmlFeature, byId: Map<string, string>, ref: Json): string | undefined {
  const href = String(ref?.href ?? '');
  const id = href.slice(href.indexOf('#') + 1);
  if (!byId.size) for (const c of arr<Json>(f.properties['commodityDescription'])) if (c.id) byId.set(c.id, c.commodity?.href);
  return byId.get(id);
}

/** Every dated commodity estimate of the occurrences. Undated estimates (such as endowment) are left out. */
export function estimatePoints(data: Dataset, occurrences: Iterable<string>): EstimatePoint[] {
  const points: EstimatePoint[] = [];
  for (const id of occurrences) {
    const f = data.get(id);
    if (!f) continue;
    const commodities = new Map<string, string>();
    for (const e of arr<Json>(f.properties['oreEstimate'])) {
      const time = timeOf(e.date);
      if (time === null) continue;
      for (const a of arr<Json>(e.oreAmount)) {
        for (const d of arr<Json>(a.measureDetails)) {
          const commodity = commodityOf(f, commodities, d.commodityOfInterest);
          if (!commodity) continue;
          points.push({
            occurrence: id, observation: e.id, kind: a.class, category: a.category?.href ?? a.class,
            method: e.classificationMethod?.href ?? '', commodity, date: e.date, time,
            amount: d.commodityAmount, grade: d.grade, ore: a.ore,
          });
        }
      }
    }
  }
  return points;
}

/** Contained commodity in tonnes: the amount, else ore × grade where both units are understood. */
export function containedTonnes(p: EstimatePoint): { tonnes: number | null; derived: boolean } {
  if (finite(p.amount)) return { tonnes: inTonnes(p.amount), derived: false };
  const ore = inTonnes(p.ore);
  const fraction = p.grade ? FRACTION[p.grade.uom] : undefined;
  return ore !== null && fraction !== undefined && finite(p.grade)
    ? { tonnes: ore * p.grade.value * fraction, derived: true }
    : { tonnes: null, derived: false };
}

/** Units by how often they are reported, most frequent first; `fallback` when none are. */
function rankUnits(reported: string[], fallback?: string): string[] {
  const counts = new Map<string, number>();
  for (const u of reported) counts.set(u ?? '', (counts.get(u ?? '') ?? 0) + 1);
  const units = [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([u]) => u);
  return units.length || !fallback ? units : [fallback];
}

export interface TotalsRequest {
  /** gml:identifiers of the occurrences to total; their descendants are added */
  roots: Iterable<string>;
  /** commodity concept; default: the commodity most occurrences report */
  commodity?: string | null;
  /** combine the categories of a kind into one total (default true) */
  combine?: boolean;
}

/** Yearly totals for one commodity over the occurrences and their descendants. */
export function resourceTotals(data: Dataset, request: TotalsRequest): ResourceTotals {
  const combine = request.combine ?? true;
  const roots = [...new Set(request.roots)];
  const occurrenceIds = withDescendants(data, roots);
  const inSelection = new Set(occurrenceIds);
  const points = estimatePoints(data, occurrenceIds);
  const label = (href: string) => measureLabel(data, href);

  // commodities with any value, by the occurrences that report them
  const reporters = new Map<string, Set<string>>();
  for (const p of points) {
    if (finite(p.amount) || finite(p.grade) || finite(p.ore)) {
      (reporters.get(p.commodity) ?? reporters.set(p.commodity, new Set()).get(p.commodity)!).add(p.occurrence);
    }
  }
  const commodities = [...reporters]
    .map(([commodity, ids]) => ({ commodity, occurrences: ids.size, label: label(commodity) }))
    .sort((a, b) => b.occurrences - a.occurrences || a.label.localeCompare(b.label));
  const commodity = request.commodity && reporters.has(request.commodity) ? request.commodity : (commodities[0]?.commodity ?? null);

  const rows = points
    .filter((p) => p.commodity === commodity)
    .map((p) => {
      const { tonnes, derived } = containedTonnes(p);
      return { p, amountT: tonnes, oreT: inTonnes(p.ore), derived };
    });
  type Row = (typeof rows)[number];
  const usable = rows.filter((r) => r.amountT !== null || r.oreT !== null);

  // occurrences with a reporting descendant
  const covered = new Set<string>();
  for (const id of new Set(usable.map((r) => r.p.occurrence))) {
    const visited = new Set<string>();
    for (let parent = parentOf(data, id); parent && !visited.has(parent); parent = inSelection.has(parent) ? parentOf(data, parent) : undefined) {
      visited.add(parent);
      covered.add(parent);
    }
  }
  const leaf = usable.filter((r) => !covered.has(r.p.occurrence));

  // the last estimate of each kind an occurrence reported in a year, grouped under its parent
  const latestInYear = new Map<string, number>();
  for (const r of leaf) {
    const key = `${r.p.occurrence}|${r.p.kind}|${yearOf(r.p.time)}`;
    latestInYear.set(key, Math.max(latestInYear.get(key) ?? -Infinity, r.p.time));
  }
  const reports = new Map<string, Map<number, Row[]>>();
  for (const r of leaf) {
    const year = yearOf(r.p.time);
    if (latestInYear.get(`${r.p.occurrence}|${r.p.kind}|${year}`) !== r.p.time) continue;
    const group = parentOf(data, r.p.occurrence) ?? r.p.occurrence;
    const years = reports.get(group) ?? reports.set(group, new Map()).get(group)!;
    (years.get(year) ?? years.set(year, []).get(year)!).push(r);
  }

  const years = [...new Set(leaf.map((r) => yearOf(r.p.time)))].sort((a, b) => a - b);
  const totals: ResourceTotal[] = [];
  for (const year of years) {
    const current: { row: Row; group: string }[] = [];
    let time = -Infinity;
    for (const [group, groupYears] of reports) {
      let latest = -Infinity;
      for (const y of groupYears.keys()) if (y <= year && y > latest) latest = y;
      if (!Number.isFinite(latest)) continue;
      for (const row of groupYears.get(latest)!) current.push({ row, group });
      if (latest === year) for (const row of groupYears.get(latest)!) time = Math.max(time, row.p.time);
    }
    const bySeries = new Map<string, { kind: string; category: string; parts: { row: Row; group: string }[] }>();
    for (const part of current) {
      const series = combine ? part.row.p.kind : `${part.row.p.kind}\u001f${part.row.p.category}`;
      (bySeries.get(series) ?? bySeries.set(series, { kind: part.row.p.kind, category: part.row.p.category, parts: [] }).get(series)!).parts.push(part);
    }
    for (const [series, { kind, category, parts }] of bySeries) {
      totals.push(total(year, time, series, kind, combine ? null : category, combine ? (KIND_TOTALS[kind] ?? `Total ${kind}`) : label(category), parts));
    }
  }
  totals.sort((a, b) => b.time - a.time || a.label.localeCompare(b.label));

  return {
    selected: roots.length,
    occurrences: occurrenceIds.length,
    reporting: new Set(leaf.map((r) => r.p.occurrence)).size,
    commodity,
    combine,
    commodities: commodities.map(({ commodity, occurrences }) => ({ commodity, occurrences })),
    units: {
      amount: rankUnits(rows.filter((r) => !r.derived && finite(r.p.amount)).map((r) => r.p.amount!.uom), rows.some((r) => r.derived) ? 't' : undefined),
      ore: rankUnits(rows.filter((r) => finite(r.p.ore)).map((r) => r.p.ore!.uom)),
      grade: rankUnits(rows.filter((r) => finite(r.p.grade)).map((r) => r.p.grade!.uom)),
    },
    totals,
  };
}

function total(
  year: number, time: number, series: string, kind: string, category: string | null, label: string,
  members: { row: { p: EstimatePoint; amountT: number | null; oreT: number | null; derived: boolean }; group: string }[],
): ResourceTotal {
  let amount = 0, ore = 0, gradeAmount = 0, gradeOre = 0;
  let nAmount = 0, nOre = 0, nGrade = 0, derived = 0, carried = 0;
  const methods = new Map<string, number>();
  const parts: TotalPart[] = [];
  for (const { row: r, group } of members) {
    if (r.amountT !== null) { amount += r.amountT; nAmount++; }
    if (r.oreT !== null) { ore += r.oreT; nOre++; }
    if (r.amountT !== null && r.oreT) { gradeAmount += r.amountT; gradeOre += r.oreT; nGrade++; }
    if (r.derived) derived++;
    const partYear = yearOf(r.p.time);
    if (partYear !== year) carried++;
    methods.set(r.p.method, (methods.get(r.p.method) ?? 0) + 1);
    parts.push({
      occurrence: r.p.occurrence, group, category: r.p.category, method: r.p.method, date: r.p.date, year: partYear,
      amountTonnes: r.amountT, oreTonnes: r.oreT, derived: r.derived,
    });
  }
  const desc = (a: number | null, b: number | null) => (a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a);
  parts.sort((a, b) => desc(a.amountTonnes, b.amountTonnes) || desc(a.oreTonnes, b.oreTonnes));
  return {
    year, time, date: new Date(time).toISOString().slice(0, 10), series, label, kind, category,
    methods: [...methods].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map(([method, n]) => ({ method, parts: n })),
    amount: { tonnes: nAmount ? amount : null, parts: nAmount },
    ore: { tonnes: nOre ? ore : null, parts: nOre },
    grade: { amountTonnes: nGrade ? gradeAmount : null, oreTonnes: nGrade ? gradeOre : null, parts: nGrade },
    derived, carried, parts,
  };
}

/** A total's value for a metric, in tonnes (amount, ore) or as a mass fraction (grade); null if it has none. */
export function totalValue(metric: Metric, t: ResourceTotal): number | null {
  if (metric === 'amount') return t.amount.tonnes;
  if (metric === 'ore') return t.ore.tonnes;
  return t.grade.amountTonnes !== null && t.grade.oreTonnes ? t.grade.amountTonnes / t.grade.oreTonnes : null;
}

/** A part's value for a metric, as `totalValue`. */
export function partValue(metric: Metric, p: TotalPart): number | null {
  if (metric === 'amount') return p.amountTonnes;
  if (metric === 'ore') return p.oreTonnes;
  return p.amountTonnes !== null && p.oreTonnes ? p.amountTonnes / p.oreTonnes : null;
}

/**
 * Each estimate's value for a metric, as reported (for the "each estimate" view). A missing amount is
 * ore × grade, given in the mass unit the commodity is most often reported in (as upstream).
 */
export interface ReportedValue {
  point: EstimatePoint;
  value: number;
  uom: string;
  derived: boolean;
}

export function reportedValues(points: EstimatePoint[], metric: Metric): ReportedValue[] {
  const amountUnits = new Map<string, Map<string, number>>();
  for (const p of points) {
    if (!finite(p.amount) || inTonnes(p.amount) === null) continue;
    const counts = amountUnits.get(p.commodity) ?? amountUnits.set(p.commodity, new Map()).get(p.commodity)!;
    counts.set(p.amount.uom, (counts.get(p.amount.uom) ?? 0) + 1);
  }
  return points.flatMap((point): ReportedValue[] => {
    const q = point[metric];
    if (finite(q)) return [{ point, value: q.value, uom: q.uom ?? '', derived: false }];
    if (metric !== 'amount') return [];
    const { tonnes, derived } = containedTonnes(point);
    if (tonnes === null || !derived) return [];
    const uom = [...(amountUnits.get(point.commodity) ?? [])].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 't';
    return [{ point, value: tonnes / TONNES[uom], uom, derived: true }];
  });
}
