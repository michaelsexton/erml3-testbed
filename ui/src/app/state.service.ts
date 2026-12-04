import { Injectable, computed, inject, signal } from '@angular/core';

import { ColourBy, OCCURRENCE_TYPE_CLASSES, OVERLAYS } from './config';
import { DataService } from './data.service';
import type { Summary } from './dataset';
import type { Provenance } from './erml-schema';
import { footprint } from './dataset';

export type LeftPane = 'explore' | 'model' | 'vocab' | 'about' | null;
export type RightPane = 'info' | 'search' | null;
export type InfoTab = 'overview' | 'record' | 'links' | 'gml' | 'json';

/** Map and list filters. Vocabulary filters include narrower concepts (SKOS broader/narrower). */
export interface Filters {
  /** commodity term (CGI commodity-code); a group such as "precious metal" takes its members */
  commodity: string | null;
  /** ICS unit: mineralisation age overlaps it */
  age: string | null;
  /** deposit type, group or environment (GA deposit classification) */
  model: string | null;
  /** any vocabulary term, or a geologic unit or province: features that use or point at it */
  term: string | null;
  /** where the values come from: Geoscience Australia or synthetic; null for both */
  source: Provenance | null;
  /** er:type slugs of mineral occurrences shown */
  kinds: string[];
}

/** Scope of the resource analysis dialog. */
export type AnalysisRequest = { occurrence: string } | { area: true };

const NO_FILTERS: Filters = {
  commodity: null, age: null, model: null, term: null, source: null,
  kinds: OCCURRENCE_TYPE_CLASSES.map((c) => c.key),
};

/** Application state shared by the menu, panels and map (signals, so the zoneless app re-renders). */
@Injectable({ providedIn: 'root' })
export class StateService {
  private readonly dataService = inject(DataService);
  private readonly data = this.dataService.data;

  readonly leftPane = signal<LeftPane>('explore');
  readonly rightPane = signal<RightPane>(null);
  readonly infoTab = signal<InfoTab>('overview');
  readonly timeline = signal(true);

  readonly colourBy = signal<ColourBy>('commodity');
  /** language of ICS chart labels */
  readonly lang = signal('en');
  readonly layers = signal<Record<string, boolean>>(Object.fromEntries(OVERLAYS.map((l) => [l.key, l.visible])));
  readonly basemap = signal(true);

  readonly filters = signal<Filters>(NO_FILTERS);
  readonly filtered = computed(() => {
    const f = this.filters();
    return !!(f.commodity || f.age || f.model || f.term || f.source || f.kinds.length < NO_FILTERS.kinds.length);
  });

  /** gml:identifier of the feature in the information pane, and the trail that led to it */
  readonly selected = signal<string | null>(null);
  readonly history = signal<string[]>([]);
  readonly selectedFeature = computed(() => this.data()?.get(this.selected() ?? undefined));

  /** vocabulary concept shown in the vocabulary pane */
  readonly concept = signal<string | null>(null);

  /** features at the last map click, when several overlap */
  readonly clickHits = signal<string[]>([]);
  readonly searchText = signal('');

  /** one-shot request for the map to show a place or an extent */
  readonly zoomRequest = signal<{ center?: [number, number]; bounds?: [number, number, number, number]; at: number } | null>(null);
  /** the map's extent [west, south, east, north], kept up to date by the map */
  readonly viewBounds = signal<[number, number, number, number] | null>(null);

  /** what the resource analysis totals: one occurrence and its descendants, or the occurrences on the map */
  readonly analysis = signal<AnalysisRequest | null>(null);

  /** Identifiers of the features that pass the filters (every type). */
  readonly visible = computed(() => {
    const data = this.data();
    const out = new Set<string>();
    if (!data) return out;
    const f = this.filters();
    const vocab = data.vocab;
    const commodities = f.commodity ? vocab.descendants(f.commodity) : null;
    const models = f.model ? vocab.descendants(f.model) : null;
    const unit = f.age ? vocab.icsUnit(f.age) : undefined;
    const using = f.term ? data.using(f.term) : null;
    const kinds = new Set(f.kinds);
    const ageOk = (s: Summary): boolean =>
      !unit || (s.older !== undefined && s.older >= unit.end && (s.younger ?? s.older) <= unit.begin);

    for (const s of data.summaries.values()) {
      if (s.type === 'er:MineralSystem') continue;
      if (f.source && s.provenance !== f.source) continue;
      if (s.type === 'er:MineralOccurrence' && !kinds.has(s.kind ?? '')) continue;
      if (commodities && !s.commodities.some((c) => commodities.has(c))) continue;
      if (models && !s.models.some((m) => models.has(m))) continue;
      if (unit) {
        const deposits = s.type === 'er:MineralOccurrence' ? [s] : s.deposits.map((d) => data.summary(d)!).filter(Boolean);
        if (!deposits.some(ageOk)) continue;
      }
      if (using && !using.has(s.identifier)) continue;
      out.add(s.identifier);
    }
    // a mineral system shows while any of its resources does (or when it uses the term itself)
    for (const s of data.summaries.values()) {
      if (s.type !== 'er:MineralSystem') continue;
      if (f.source && s.provenance !== f.source) continue;
      if (using?.has(s.identifier) || s.deposits.some((d) => out.has(d))) out.add(s.identifier);
    }
    return out;
  });

  toggleLeft(pane: Exclude<LeftPane, null>): void {
    this.leftPane.update((cur) => (cur === pane ? null : pane));
  }

  toggleRight(pane: Exclude<RightPane, null>): void {
    this.rightPane.update((cur) => (cur === pane ? null : pane));
  }

  setFilter<K extends keyof Filters>(key: K, value: Filters[K]): void {
    this.filters.update((f) => ({ ...f, [key]: value }));
  }

  clearFilters(): void {
    this.filters.set(NO_FILTERS);
  }

  toggleLayer(key: string): void {
    this.layers.update((l) => ({ ...l, [key]: !l[key] }));
  }

  /** Shows a feature in the information pane; optionally moves the map to it. */
  open(identifier: string, options: { zoom?: boolean; tab?: InfoTab } = {}): void {
    const current = this.selected();
    if (current && current !== identifier) this.history.update((h) => [...h.slice(-30), current]);
    this.selected.set(identifier);
    this.clickHits.set([]);
    this.rightPane.set('info');
    if (options.tab) this.infoTab.set(options.tab);
    if (options.zoom) this.zoomTo(identifier);
  }

  back(): void {
    const trail = this.history();
    if (!trail.length) return;
    this.history.set(trail.slice(0, -1));
    this.selected.set(trail.at(-1)!);
    this.zoomTo(trail.at(-1)!);
  }

  close(): void {
    this.selected.set(null);
    this.history.set([]);
    this.rightPane.set(null);
  }

  zoomTo(identifier: string): void {
    const data = this.data();
    const s = data?.summary(identifier);
    if (!data || !s) return;
    if (s.coordinates) {
      this.zoomRequest.set({ center: s.coordinates, at: Date.now() });
      return;
    }
    const points = s.deposits.map((d) => data.summary(d)?.coordinates).filter((c): c is [number, number] => !!c);
    if (!points.length) return;
    const ring = footprint(points);
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    this.zoomRequest.set({ bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], at: Date.now() });
  }

  /** Shows a vocabulary concept in the vocabulary pane. */
  showConcept(href: string): void {
    this.concept.set(href);
    this.leftPane.set('vocab');
  }
}
