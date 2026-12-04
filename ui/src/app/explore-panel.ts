import { Component, computed, inject } from '@angular/core';

import { COLOUR_BY, OCCURRENCE_TYPE_CLASSES, OVERLAYS, SOURCE_LABELS, STATUS_CLASSES, TYPE_LABELS } from './config';
import type { ColourBy } from './config';
import { DataService } from './data.service';
import { FEATURE_TYPES } from './erml-schema';
import type { Provenance } from './erml-schema';
import { legend } from './map-data';
import { Filters, StateService } from './state.service';
import { TermChip } from './term-chip';

const COMMODITY_SCHEME = 'http://resource.geosciml.org/classifierscheme/cgi/2016.01/commodity-code';
const MODEL_SCHEME = 'http://example.org/erml3-test/vocab/deposit-classification';
const PRECIOUS = 'http://resource.geosciml.org/classifier/cgi/commodity-code/precious-metal';

interface Option {
  href: string;
  label: string;
  depth: number;
  count: number;
}

/** Map controls: what the colours mean, filters driven by the vocabularies, and the overlays. */
@Component({
  selector: 'app-explore-panel',
  imports: [TermChip],
  template: `
    <section class="intro">
      <p>Every symbol is an <strong>EarthResourceML 3.0</strong> feature read straight from this site's repository, with
        terms from the <strong>CGI vocabularies</strong> and the <strong>ICS chronostratigraphic chart</strong>.
        Most are <strong>real Geoscience Australia data</strong> mapped to ERML 3.0; a smaller synthetic set fills every
        property the GA data leaves empty.</p>
      <div class="try">
        <button type="button" class="btn" (click)="tryGa()">Open a GA deposit</button>
        <button type="button" class="btn" (click)="tryDeposit()">Open a fully attributed synthetic deposit</button>
        <button type="button" class="btn" (click)="setSource('ga')">Real data only</button>
        <button type="button" class="btn" (click)="tryAge()">Colour by ICS age</button>
        <button type="button" class="btn" (click)="tryPrecious()">All precious metals</button>
        <button type="button" class="btn" (click)="tryChain()">Follow a mine's value chain</button>
      </div>
    </section>

    <section>
      <h2>Colour occurrences by</h2>
      @for (c of colourBy; track c.key) {
        <label class="radio">
          <input type="radio" name="colour-by" [checked]="state.colourBy() === c.key" (change)="setColour(c.key)" />
          <span>{{ c.title }}<small class="note">{{ c.note }}</small></span>
        </label>
      }
      <ul class="legend">
        @for (item of legendItems(); track item.key) {
          <li [class.dim]="!item.count">
            <i class="swatch round" [style.background]="item.colour"></i>
            @if (item.href) {
              <button type="button" class="linkish" (click)="filterTo(item.href)" [title]="'Filter to ' + item.title">{{ label(item.href, item.title) }}</button>
            } @else {
              <span>{{ item.title }}</span>
            }
            <span class="count">{{ item.count }}</span>
          </li>
        }
      </ul>
    </section>

    <section>
      <h2>Filter
        @if (state.filtered()) { <button type="button" class="btn small" (click)="state.clearFilters()">Clear all</button> }
      </h2>
      <div class="field">Source
        <span class="seg" role="radiogroup">
          @for (o of sourceOptions(); track o.key) {
            <label class="radio inline" [title]="o.note">
              <input type="radio" name="source" [checked]="f().source === o.value" (change)="setSource(o.value)" />{{ o.title }} <small class="count">{{ o.count }}</small>
            </label>
          }
        </span>
      </div>
      <p class="note">Vocabulary filters include narrower terms: choose a group to take all its members.</p>
      <label class="field">Commodity <small class="note">CGI commodity code</small>
        <select [value]="f().commodity ?? ''" (change)="set('commodity', $any($event.target).value)">
          <option value="">Any</option>
          @for (o of commodityOptions(); track o.href) {
            <option [value]="o.href">{{ indent(o.depth) }}{{ o.label }} ({{ o.count }})</option>
          }
        </select>
      </label>
      <label class="field">Deposit type <small class="note">GA deposit classification</small>
        <select [value]="f().model ?? ''" (change)="set('model', $any($event.target).value)">
          <option value="">Any</option>
          @for (o of modelOptions(); track o.href) {
            <option [value]="o.href">{{ indent(o.depth) }}{{ o.label }} ({{ o.count }})</option>
          }
        </select>
      </label>
      <label class="field">Age of mineralisation <small class="note">ICS chart</small>
        <select [value]="f().age ?? ''" (change)="set('age', $any($event.target).value)">
          <option value="">Any</option>
          @for (o of ageOptions(); track o.href) {
            <option [value]="o.href">{{ indent(o.depth) }}{{ o.label }} ({{ o.count }})</option>
          }
        </select>
      </label>
      @if (f().term; as term) {
        <div class="field">{{ isTerm(term) ? 'Uses term' : 'Related to' }}
          <span>
            @if (isTerm(term)) { <app-term [ref]="{ href: term }" /> } @else { <a [href]="term" target="_blank" rel="noopener">{{ title(term) }}</a> }
            <button type="button" class="btn small" (click)="set('term', '')">×</button>
          </span>
        </div>
      }
      <div class="kinds">
        @for (k of kinds; track k.key) {
          <label class="check"><input type="checkbox" [checked]="f().kinds.includes(k.key)" (change)="toggleKind(k.key)" />
            <i class="swatch round" [style.background]="k.fill"></i>{{ k.title }}</label>
        }
      </div>
      <table class="counts">
        @for (c of counts(); track c.type) {
          <tr><td>{{ c.label }}</td><td class="mono">{{ c.shown }} / {{ c.total }}</td></tr>
        }
      </table>
    </section>

    <section>
      <h2>Layers</h2>
      @for (l of overlays; track l.key) {
        <label class="check layer">
          <input type="checkbox" [checked]="state.layers()[l.key]" (change)="state.toggleLayer(l.key)" />
          <span>{{ l.title }}<small class="note">{{ l.note }}</small></span>
        </label>
      }
      <label class="check layer"><input type="checkbox" [checked]="state.basemap()" (change)="state.basemap.set(!state.basemap())" /><span>OpenStreetMap basemap</span></label>
      <ul class="legend status">
        @for (s of statuses; track s.key) {
          <li><i class="swatch sq" [style.background]="s.fill"></i><i class="swatch dia" [style.background]="s.fill"></i><span>{{ s.title }}</span></li>
        }
      </ul>
      <p class="note">Squares are mines, diamonds processing plants, coloured by <span class="el">er:status</span>.</p>
    </section>
  `,
})
export class ExplorePanel {
  protected readonly state = inject(StateService);
  private readonly dataService = inject(DataService);
  protected readonly colourBy = COLOUR_BY;
  protected readonly kinds = OCCURRENCE_TYPE_CLASSES;
  protected readonly overlays = OVERLAYS;
  protected readonly statuses = STATUS_CLASSES;
  protected readonly f = this.state.filters;

  protected readonly sourceOptions = computed(() => {
    const data = this.dataService.data();
    const count = (p: Provenance | null) => (data ? [...data.summaries.values()].filter((s) => !p || s.provenance === p).length : 0);
    return [
      { key: 'all', value: null, title: 'Both', note: 'Geoscience Australia and synthetic features', count: count(null) },
      ...(['ga', 'synthetic'] as const).map((p) => ({ key: p, value: p, title: SOURCE_LABELS[p].title, note: SOURCE_LABELS[p].note, count: count(p) })),
    ];
  });

  protected readonly legendItems = computed(() => {
    const data = this.dataService.data();
    return data ? legend(data, this.state.visible(), this.state.colourBy()) : [];
  });

  private occurrenceSummaries = computed(() => {
    const data = this.dataService.data();
    return data ? [...data.summaries.values()].filter((s) => s.type === 'er:MineralOccurrence') : [];
  });

  /** Concepts of a scheme that the occurrences use, with their broader groups, as an indented tree. */
  private tree(scheme: string, used: (href: string) => string[]): Option[] {
    const data = this.dataService.data();
    if (!data) return [];
    const vocab = data.vocab;
    const hrefs = new Set<string>();
    for (const s of this.occurrenceSummaries()) {
      for (const h of used(s.identifier)) {
        hrefs.add(h);
        for (const a of vocab.ancestors(h)) if (vocab.get(a)?.scheme === scheme) hrefs.add(a);
      }
    }
    const out: Option[] = [];
    const visit = (href: string, depth: number) => {
      const members = vocab.descendants(href);
      const count = this.occurrenceSummaries().filter((s) => used(s.identifier).some((h) => members.has(h))).length;
      out.push({ href, label: vocab.label(href), depth, count });
      for (const child of vocab.children(href).filter((c) => hrefs.has(c)).sort((a, b) => vocab.label(a).localeCompare(vocab.label(b)))) visit(child, depth + 1);
    };
    const roots = [...hrefs].filter((h) => !(vocab.get(h)?.broader ?? []).some((b) => hrefs.has(b)));
    for (const r of roots.sort((a, b) => vocab.label(a).localeCompare(vocab.label(b)))) visit(r, 0);
    return out;
  }

  protected readonly commodityOptions = computed(() =>
    this.tree(COMMODITY_SCHEME, (id) => this.dataService.data()?.summary(id)?.commodities ?? []),
  );
  protected readonly modelOptions = computed(() => this.tree(MODEL_SCHEME, (id) => this.dataService.data()?.summary(id)?.models ?? []));

  protected readonly ageOptions = computed(() => {
    const data = this.dataService.data();
    if (!data) return [];
    const lang = this.state.lang();
    const occ = this.occurrenceSummaries();
    return data.vocab.ics
      .filter((u) => u.rank === 'Eon' || u.rank === 'Era' || u.rank === 'Period')
      .map((u) => ({
        href: u.href,
        label: `${data.vocab.label(u.href, lang)} · ${u.begin}–${u.end} Ma`,
        depth: u.depth - 1,
        count: occ.filter((s) => s.older !== undefined && s.older >= u.end && (s.younger ?? s.older) <= u.begin).length,
      }))
      .filter((o) => o.count > 0);
  });

  protected readonly counts = computed(() => {
    const data = this.dataService.data();
    if (!data) return [];
    const visible = this.state.visible();
    return FEATURE_TYPES.map((type) => ({
      type,
      label: TYPE_LABELS[type],
      total: data.ofType(type).length,
      shown: data.ofType(type).filter((f) => visible.has(f.properties.identifier)).length,
    }));
  });

  protected indent(depth: number): string {
    return '   '.repeat(depth);
  }

  protected label(href: string, fallback: string): string {
    return this.dataService.data()?.vocab.label(href, this.state.lang(), fallback) ?? fallback;
  }

  protected set(key: 'commodity' | 'model' | 'age' | 'term', value: string): void {
    this.state.setFilter(key, (value || null) as Filters[typeof key]);
  }

  protected setSource(source: Provenance | null): void {
    this.state.setFilter('source', source);
  }

  protected isTerm(href: string): boolean {
    return !!this.dataService.data()?.vocab.get(href);
  }

  protected title(href: string): string {
    return this.dataService.data()?.title(href) ?? href;
  }

  protected setColour(key: ColourBy): void {
    this.state.colourBy.set(key);
  }

  protected filterTo(href: string): void {
    const vocab = this.dataService.data()?.vocab;
    if (vocab?.isIcs(href)) this.set('age', href);
    else this.set('model', href);
  }

  protected toggleKind(key: string): void {
    const kinds = this.f().kinds;
    this.state.setFilter('kinds', kinds.includes(key) ? kinds.filter((k) => k !== key) : [...kinds, key]);
  }

  /** The most fully attributed synthetic deposit: most properties filled, then most ore estimates. */
  protected tryDeposit(): void {
    this.openBest('synthetic', (p) => Object.keys(p).length * 10 + count(p['oreEstimate']));
  }

  /** The richest GA deposit: most related units and provinces, events and ore estimates. */
  protected tryGa(): void {
    this.openBest('ga', (p) => count(p['relatedFeature']) * 3 + count(p['geologicHistory']) * 2 + count(p['oreEstimate']) + count(p['resourceExtraction']) * 4);
  }

  private openBest(source: Provenance, score: (p: Record<string, unknown>) => number): void {
    const data = this.dataService.data();
    const best = data
      ?.ofType('er:MineralOccurrence')
      .filter((f) => data.summary(f.properties.identifier)?.provenance === source)
      .reduce((a, b) => (score(b.properties) > score(a.properties) ? b : a));
    if (best) this.state.open(best.properties.identifier, { zoom: true, tab: 'overview' });
  }

  protected tryAge(): void {
    this.state.colourBy.set('age');
    this.state.timeline.set(true);
  }

  protected tryPrecious(): void {
    this.state.clearFilters();
    this.set('commodity', PRECIOUS);
  }

  protected tryChain(): void {
    const data = this.dataService.data();
    const mines = data?.ofType('er:Mine').filter((m) => count(m.properties['relatedPlant']) && count(m.properties['relatedActivity'])) ?? [];
    const mine = mines.find((m) => data?.summary(m.properties.identifier)?.provenance === 'ga') ?? mines[0];
    if (mine) {
      this.state.layers.update((l) => ({ ...l, chain: true }));
      this.state.open(mine.properties.identifier, { zoom: true, tab: 'links' });
    }
  }
}

function count(value: unknown): number {
  return Array.isArray(value) ? value.length : value ? 1 : 0;
}
