/**
 * Small readers and formatters over the ERML 3.0 JSON (see docs/2-specification/erml-json.md).
 * The JSON keeps the ERML property names, so these are thin: they pick values and format them.
 */
import type { ErmlFeature } from './erml-schema';

// The JSON is open-ended (the class table describes it), so readers take loose objects.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Json = any;
export interface Ref {
  href: string;
  title?: string;
}
export interface Qty {
  value: number;
  uom: string;
}
export interface Range {
  min: number;
  max: number;
  uom: string;
}

export function arr<T>(value: T | T[] | null | undefined): T[] {
  if (value === null || value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/** Last segment of a URI: the slug the map classes and colours are keyed on. */
export function slug(href: string | undefined): string {
  if (!href) return '';
  return href.slice(href.lastIndexOf('/') + 1);
}

const UOM: Record<string, string> = { km2: 'km²', Mm3: 'Mm³', 't/m3': 't/m³', deg: '°', m3: 'm³' };
export function uom(u: string): string {
  return UOM[u] ?? u;
}

export function num(v: number, digits = 3): string {
  if (!Number.isFinite(v)) return String(v);
  const abs = Math.abs(v);
  const max = abs >= 1000 ? 0 : abs >= 100 ? 1 : abs >= 1 ? 2 : digits;
  return v.toLocaleString('en', { maximumFractionDigits: max });
}

function join(value: string, unit: string): string {
  const u = uom(unit);
  return u === '%' || u === '°' ? `${value}${u}` : `${value} ${u}`;
}

export function qty(q: Qty | undefined | null): string {
  return q ? join(num(q.value), q.uom) : '';
}

export function range(r: Range | undefined | null): string {
  if (!r) return '';
  return r.min === r.max ? join(num(r.min), r.uom) : join(`${num(r.min)}–${num(r.max)}`, r.uom);
}

export function mid(r: Range | undefined | null): number | undefined {
  return r ? (r.min + r.max) / 2 : undefined;
}

export function year(date: string | null | undefined): number | undefined {
  return date && /^\d{4}/.test(date) ? Number(date.slice(0, 4)) : undefined;
}

export function period(p: { begin?: string | null; end?: string | null } | undefined): string {
  if (!p) return '';
  const b = p.begin ?? 'unknown';
  const e = p.end === 'now' ? 'ongoing' : (p.end ?? 'unknown');
  return `${b} → ${e}`;
}

/** Converts a mass to tonnes where the unit allows (t, kt, Mt, oz, koz, Moz). */
export function tonnes(q: Qty | undefined): number | undefined {
  if (!q) return undefined;
  const f: Record<string, number> = { t: 1, kt: 1e3, Mt: 1e6, oz: 3.11035e-5, koz: 3.11035e-2, Moz: 31.1035 };
  return f[q.uom] !== undefined ? q.value * f[q.uom] : undefined;
}

export function props(f: ErmlFeature): Json {
  return f.properties as Json;
}

// ---------------------------------------------------------------- mineral occurrences

/** Commodities, ranked first to last. */
export function commodities(mo: ErmlFeature): Json[] {
  return arr<Json>(props(mo)['commodityDescription']).slice().sort((a, b) => (a['commodityRank'] ?? 99) - (b['commodityRank'] ?? 99));
}

/**
 * The mineralising event: GA's primary event (its description says so), else the event the
 * generator names "Mineralisation", else the youngest event that is neither supergene nor the age
 * of the host unit.
 */
export function mineralisation(mo: ErmlFeature): Json | undefined {
  const events = arr<Json>(props(mo)['geologicHistory']);
  return (
    events.find((e) => /^Primary event/.test(e['description'] ?? '')) ??
    events.find((e) => /mineralisation/i.test(e['name'] ?? '')) ??
    events.filter((e) => !/supergene/i.test(e['name'] ?? '') && !String(e['id'] ?? '').endsWith('.host')).at(-1)
  );
}

/** Older and younger bounds of an event in Ma. */
export function eventAges(event: Json | undefined): { older: number; younger: number } | undefined {
  const n = event?.['numericAge'];
  const older = n?.['olderBoundDate']?.value;
  const younger = n?.['youngerBoundDate']?.value ?? older;
  return older === undefined ? undefined : { older, younger };
}

export function depositTypes(mo: ErmlFeature): Ref[] {
  return arr<Ref>(props(mo)['classification']?.['mineralDepositType']);
}

/** Ore estimate observations, newest first. */
export function estimates(mo: ErmlFeature): Json[] {
  return arr<Json>(props(mo)['oreEstimate']).slice().sort((a, b) => String(b['date'] ?? '').localeCompare(String(a['date'] ?? '')));
}

/** The category slug of an er:OreMeasure (Resource and Reserve categories, UNFC classes, or the class). */
export function measureKey(amount: Json): string {
  if (amount['category']) return slug(amount['category'].href);
  return amount['class'] === 'TotalProduction' ? 'production' : String(amount['class'] ?? '').toLowerCase();
}

// ---------------------------------------------------------------- mines and plants

/** Status records, newest first. */
export function statuses(mine: ErmlFeature): Json[] {
  return arr<Json>(props(mine)['status']).slice().sort((a, b) => String(b['startDate'] ?? '').localeCompare(String(a['startDate'] ?? '')));
}

/** The current status term of a mine (newest er:MineStatus) or a plant (first er:status). */
export function currentStatus(f: ErmlFeature): Ref | undefined {
  if (f.featureType === 'er:Mine') return statuses(f)[0]?.['status'];
  if (f.featureType === 'er:ProcessingPlant') return arr<Ref>(props(f)['status'])[0];
  return undefined;
}

export function preferredName(f: ErmlFeature): string {
  const p = props(f);
  const names = arr<Json>(p['mineName'] ?? p['processingPlantName']);
  const preferred = names.find((n) => n['isPreferred']) ?? names[0];
  return preferred?.['mineName'] ?? preferred?.['processingPlantName'] ?? p['name'];
}

// ---------------------------------------------------------------- generic

/** Every vocabulary href in a JSON value, with the property path it sits under. */
export function terms(value: unknown, path: string, out: { href: string; path: string }[] = []): { href: string; path: string }[] {
  if (Array.isArray(value)) {
    for (const v of value) terms(v, path, out);
  } else if (value && typeof value === 'object') {
    const o = value as Json;
    if (typeof o['href'] === 'string' && !o['href'].includes('/id/') && !o['href'].startsWith('#')) out.push({ href: o['href'], path });
    for (const [k, v] of Object.entries(o)) {
      if (k !== 'href' && k !== 'title' && v && typeof v === 'object') terms(v, path ? `${path}/${k}` : k, out);
    }
  }
  return out;
}

export function download(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
