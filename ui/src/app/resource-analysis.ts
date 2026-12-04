/**
 * "Analyse resources": resource and reserve totals by year for one occurrence and its descendants,
 * or for the occurrences on the map, with a chart and a table of what each total is made of. The
 * totals come from resource-totals.ts, a port of upstream's ResourceTotalsProcess (a WPS process),
 * so the browser computes them from the ERML JSON. After the dialogs of michaelsexton/erml3-testbed.
 */
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';

import { DataService } from './data.service';
import { num } from './erml-view';
import {
  type Metric, estimatePoints, measureLabel, partValue, reportedValues, resourceTotals, totalValue, unitFactor, withDescendants,
} from './resource-totals';
import { type AnalysisRequest, StateService } from './state.service';

const METRICS: { key: Metric; label: string; total: string }[] = [
  { key: 'amount', label: 'Contained commodity', total: 'Contained commodity' },
  { key: 'grade', label: 'Commodity grade', total: 'Average grade (ore-weighted)' },
  { key: 'ore', label: 'Ore tonnage', total: 'Ore tonnage' },
];
type View = 'total' | 'each';
type Area = 'view' | 'all';
const PARTS_SHOWN = 6;

// ---------------------------------------------------------------- values over time

interface TrendSeries {
  key: string;
  label: string;
  points: { time: number; date: string; value: number }[];
}

const TREND_COLOURS = [
  '#5b1eb3', '#14703a', '#b45309', '#2c62a7', '#a13270', '#4b7115', '#5e5872', '#0f8b8d', '#c9a227', '#7b3f00', '#d6609a', '#1f1838',
];
const PLOT = { left: 64, right: 600, top: 12, bottom: 212 };

/** Line chart of values over time, one line per series, with a legend (after upstream's AnalysisChart). */
@Component({
  selector: 'app-trend-chart',
  template: `
    @if (chart(); as g) {
      <svg class="trend" viewBox="0 0 620 236" role="img" [attr.aria-label]="label()">
        @for (t of g.yTicks; track $index) {
          <line [attr.x1]="plot.left" [attr.x2]="plot.right" [attr.y1]="t.pos" [attr.y2]="t.pos" class="grid" />
          <text [attr.x]="plot.left - 6" [attr.y]="t.pos + 3" text-anchor="end" class="chart-tick">{{ t.label }}</text>
        }
        <line [attr.x1]="plot.left" [attr.x2]="plot.right" [attr.y1]="plot.bottom" [attr.y2]="plot.bottom" class="axis" />
        @for (t of g.xTicks; track $index) {
          <text [attr.x]="t.pos" [attr.y]="plot.bottom + 16" text-anchor="middle" class="chart-tick">{{ t.label }}</text>
        }
        @for (s of g.series; track s.key) {
          <polyline [attr.points]="s.line" [attr.stroke]="s.colour" fill="none" stroke-width="1.6" />
          @for (p of s.points; track $index) {
            <circle [attr.cx]="p.x" [attr.cy]="p.y" r="2.6" [attr.fill]="s.colour"><title>{{ s.label }} · {{ p.date }} · {{ p.text }} {{ unit() }}</title></circle>
          }
        }
      </svg>
      <ul class="trend-legend" aria-label="Chart series">
        @for (s of g.series; track s.key) { <li><span class="swatch" [style.background]="s.colour"></span>{{ s.label }}</li> }
      </ul>
    }
  `,
})
class TrendChart {
  readonly series = input.required<TrendSeries[]>();
  readonly unit = input('');
  readonly label = input('');
  protected readonly plot = PLOT;

  protected readonly chart = computed(() => {
    const series = this.series();
    const all = series.flatMap((s) => s.points);
    if (!all.length) return null;
    let first = Math.min(...all.map((p) => p.time));
    let last = Math.max(...all.map((p) => p.time));
    if (first === last) {
      first -= 86400000 * 180;
      last += 86400000 * 180;
    }
    const min = Math.min(0, ...all.map((p) => p.value));
    let max = Math.max(0, ...all.map((p) => p.value));
    if (min === max) max = min + 1;
    const x = (t: number) => PLOT.left + ((t - first) / (last - first)) * (PLOT.right - PLOT.left);
    const y = (v: number) => PLOT.bottom - ((v - min) / (max - min)) * (PLOT.bottom - PLOT.top);
    const plotted = series.map(({ key, label, points: raw }, i) => {
      const points = raw.slice().sort((a, b) => a.time - b.time).map((p) => ({ ...p, x: x(p.time), y: y(p.value), text: num(p.value) }));
      return { key, label, colour: TREND_COLOURS[i % TREND_COLOURS.length], points, line: points.map((p) => `${p.x},${p.y}`).join(' ') };
    });
    const span = (last - first) / (365.25 * 86400000);
    const yTicks = [0, 1, 2, 3, 4].map((i) => min + ((max - min) * i) / 4).map((v) => ({ pos: y(v), label: num(v) }));
    const xTicks = [0, 1, 2, 3, 4].map((i) => first + ((last - first) * i) / 4).map((t) => {
      const iso = new Date(t).toISOString();
      return { pos: x(t), label: span > 3 ? iso.slice(0, 4) : iso.slice(0, 7) };
    });
    return { series: plotted, xTicks, yTicks };
  });
}

@Component({
  selector: 'app-resource-analysis',
  imports: [TrendChart],
  template: `
    <dialog #dialog class="analysis" aria-labelledby="analysis-title" (close)="closed.emit()">
      <header>
        <div><h2 id="analysis-title">Analyse resources</h2><p>{{ title() }}</p></div>
        <button type="button" class="btn" autofocus (click)="dialog.close()">Close</button>
      </header>
      <div class="analysis-body">
        <div class="analysis-controls">
          @if (isArea()) {
            <label>Area
              <select [value]="area()" (change)="area.set($any($event.target).value)">
                <option value="view" [disabled]="!bounds">Map view</option>
                <option value="all">Whole map</option>
              </select>
            </label>
          } @else {
            <label>View
              <select [value]="view()" (change)="view.set($any($event.target).value); unitChoice.set(null)">
                <option value="total">Total by year</option>
                <option value="each">Each estimate</option>
              </select>
            </label>
          }
          @if (view() === 'total') {
            <label>Categories
              <select [value]="combine() ? 'combined' : 'separate'" (change)="combine.set($any($event.target).value === 'combined')">
                <option value="combined">Combined</option>
                <option value="separate">Separate</option>
              </select>
            </label>
          }
          @if (result().commodities.length) {
            <label>Commodity
              <select (change)="commodityChoice.set($any($event.target).value); unitChoice.set(null)">
                @for (c of result().commodities; track c.commodity) {
                  <option [value]="c.commodity" [selected]="c.commodity === result().commodity">{{ label(c.commodity) }}@if (result().occurrences > 1) { ({{ c.occurrences }}) }</option>
                }
              </select>
            </label>
            <label>Measure
              <select (change)="metricChoice.set($any($event.target).value); unitChoice.set(null)">
                @for (m of metrics(); track m.key) { <option [value]="m.key" [selected]="m.key === metric()">{{ view() === 'total' ? m.total : m.label }}</option> }
              </select>
            </label>
            <label>Unit
              <select (change)="unitChoice.set($any($event.target).value)">
                @for (u of units(); track u) { <option [value]="u" [selected]="u === unit()">{{ u || 'none' }}</option> }
              </select>
            </label>
          }
        </div>

        @let r = result();
        <p class="note">
          @if (isArea()) { {{ filterText }} }
          {{ r.selected }} {{ r.selected === 1 ? 'occurrence' : 'occurrences' }} selected, {{ r.occurrences }} with their descendants;
          @if (r.commodity) { {{ r.reporting }} report {{ label(r.commodity) }}. } @else { none has a dated estimate. }
          Estimates without a date, such as GA's endowment, are left out.
        </p>
        @if (r.commodity) {
          @if (view() === 'total') {
            <p class="note">Totals add each occurrence's last estimate of a kind in a year, whatever its classification method
              (JORC, NI 43-101, …); a deposit's latest report carries forward until it reports again, and replaces the one before.
              @if (combine()) { Combined totals add the categories of a kind (measured + indicated + inferred); resources and reserves stay apart, as resources often include reserves. }
              @if (metric() === 'grade') { Average grade is contained commodity ÷ ore, over the estimates that give both. }
              @if (metric() === 'amount' && hasDerived()) { Where an estimate gives ore and grade but no amount, the amount is ore × grade. }
            </p>
          } @else {
            <p class="note">Each line is one occurrence, category and classification method, as reported, so nothing is added up.</p>
          }

          @if (series().length) {
            <h3>{{ label(r.commodity) }} · {{ metricLabel() }} @if (unit()) { ({{ unit() }}) }</h3>
            <app-trend-chart [series]="series()" [unit]="unit()" [label]="label(r.commodity) + ' ' + metricLabel() + ' over time'" />
            @if (view() === 'total') {
              <details>
                <summary>Yearly totals ({{ rows().length }})</summary>
                <div class="table-scroll">
                  <table class="plain analysis-table">
                    <thead><tr><th>Year</th><th>Series</th><th>{{ metric() === 'grade' ? 'Average' : 'Total' }}</th><th>Made up of</th></tr></thead>
                    <tbody>
                      @for (row of rows(); track $index) {
                        <tr>
                          <td>{{ row.total.year }}</td>
                          <td>{{ row.total.label }}<small class="muted">{{ row.count }} estimates
                            @if (row.total.carried) { · {{ row.total.carried }} carried forward }
                            @if (row.total.derived && metric() === 'amount') { · {{ row.total.derived }} as ore × grade }
                            @if (row.methods) { · {{ row.methods }} }</small></td>
                          <td class="num">{{ fmt(row.value) }} {{ unit() }}</td>
                          <td><ul class="parts">
                            @for (part of row.parts; track $index) {
                              <li><button type="button" class="linkish" (click)="openFeature(part.occurrence)">{{ name(part.occurrence) }}</button>
                                @if (part.group !== part.occurrence) { <span class="muted"> ({{ name(part.group) }})</span> }
                                @if (combine()) { <span class="muted"> {{ label(part.category) }}</span> }:
                                {{ fmt(part.value) }}
                                @if (part.year !== row.total.year) { <span class="muted"> (from {{ part.date }})</span> }</li>
                            }
                            @if (row.more) { <li class="muted">and {{ row.more }} more</li> }
                          </ul></td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            } @else {
              <details>
                <summary>Estimates ({{ estimates().length }})</summary>
                <div class="table-scroll">
                  <table class="plain analysis-table">
                    <thead><tr><th>Date</th><th>Occurrence</th><th>Category</th><th>Method</th><th>Value</th></tr></thead>
                    <tbody>
                      @for (e of estimates(); track $index) {
                        <tr><td>{{ e.point.date }}</td><td>{{ name(e.point.occurrence) }}</td><td>{{ label(e.point.category) }}</td>
                          <td>{{ label(e.point.method) }}</td>
                          <td class="num">{{ fmt(e.value) }} {{ unit() }}@if (e.derived) { <small class="muted"> ore × grade</small> }</td></tr>
                      }
                    </tbody>
                  </table>
                </div>
              </details>
            }
          } @else {
            <p>No values for this measure.</p>
          }
        }
      </div>
    </dialog>
  `,
})
export class ResourceAnalysis {
  readonly request = input.required<AnalysisRequest>();
  readonly closed = output();
  private readonly state = inject(StateService);
  private readonly dataService = inject(DataService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** the map's extent and filters when the dialog opened (the map is behind it) */
  protected readonly bounds = this.state.viewBounds();
  private readonly visible = this.state.visible();
  protected readonly filterText = this.state.filtered() ? "Occurrences that pass the map's filters." : '';

  protected readonly isArea = computed(() => 'area' in this.request());
  protected readonly area = signal<Area>(this.bounds ? 'view' : 'all');
  protected readonly view = signal<View>('total');
  protected readonly combine = signal(true);
  protected readonly commodityChoice = signal<string | null>(null);
  protected readonly metricChoice = signal<Metric>('amount');
  protected readonly unitChoice = signal<string | null>(null);

  private readonly data = computed(() => this.dataService.data()!);
  protected readonly title = computed(() => {
    const r = this.request();
    if ('occurrence' in r) return this.name(r.occurrence);
    return this.area() === 'view' ? 'Occurrences in the map view' : 'Occurrences on the whole map';
  });
  private readonly roots = computed(() => {
    const r = this.request();
    if ('occurrence' in r) return [r.occurrence];
    const b = this.area() === 'view' ? this.bounds : null;
    return this.data()
      .ofType('er:MineralOccurrence')
      .filter((f) => {
        if (!this.visible.has(f.properties.identifier)) return false;
        const c = f.geometry?.coordinates;
        return !b || (!!c && c[0] >= b[0] && c[0] <= b[2] && c[1] >= b[1] && c[1] <= b[3]);
      })
      .map((f) => f.properties.identifier);
  });
  protected readonly result = computed(() =>
    resourceTotals(this.data(), { roots: this.roots(), commodity: this.commodityChoice(), combine: this.combine() }),
  );

  /** each estimate as reported, for the "each estimate" view */
  private readonly points = computed(() => {
    const commodity = this.result().commodity;
    if (this.view() !== 'each' || !commodity) return [];
    return estimatePoints(this.data(), withDescendants(this.data(), this.roots())).filter((p) => p.commodity === commodity);
  });

  protected readonly metrics = computed(() =>
    METRICS.filter(({ key }) =>
      this.view() === 'total'
        ? this.result().totals.some((t) => totalValue(key, t) !== null)
        : reportedValues(this.points(), key).length > 0,
    ),
  );
  protected readonly metric = computed<Metric>(() => {
    const ms = this.metrics();
    return ms.some((m) => m.key === this.metricChoice()) ? this.metricChoice() : (ms[0]?.key ?? 'amount');
  });
  protected readonly metricLabel = computed(() => {
    const m = METRICS.find((x) => x.key === this.metric());
    return this.view() === 'total' ? m?.total : m?.label;
  });
  /** Totals are converted, so they offer the units they can convert to; single estimates offer what was reported. */
  protected readonly units = computed(() => {
    const metric = this.metric();
    if (this.view() === 'total') return this.result().units[metric].filter((u) => unitFactor(metric, u));
    const counts = new Map<string, number>();
    for (const v of reportedValues(this.points(), metric)) counts.set(v.uom, (counts.get(v.uom) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([u]) => u);
  });
  protected readonly unit = computed(() => {
    const choice = this.unitChoice();
    return choice !== null && this.units().includes(choice) ? choice : (this.units()[0] ?? '');
  });

  protected readonly rows = computed(() => {
    const metric = this.metric();
    const factor = unitFactor(metric, this.unit());
    if (this.view() !== 'total' || !factor) return [];
    return this.result().totals.flatMap((total) => {
      const value = totalValue(metric, total);
      if (value === null) return [];
      const parts = total.parts.flatMap((p) => {
        const v = partValue(metric, p);
        return v === null ? [] : [{ ...p, value: v / factor }];
      });
      const count = metric === 'amount' ? total.amount.parts : metric === 'ore' ? total.ore.parts : total.grade.parts;
      // name the classification methods only when a total mixes them
      const methods = total.methods.length > 1 ? total.methods.map((m) => `${m.parts} ${this.label(m.method)}`).join(', ') : '';
      return [{ total, value: value / factor, parts: parts.slice(0, PARTS_SHOWN), more: Math.max(0, parts.length - PARTS_SHOWN), count, methods }];
    });
  });
  protected readonly estimates = computed(() =>
    reportedValues(this.points(), this.metric())
      .filter((v) => v.uom === this.unit())
      .sort((a, b) => b.point.time - a.point.time),
  );
  protected readonly hasDerived = computed(() => this.result().totals.some((t) => t.derived > 0));

  protected readonly series = computed((): TrendSeries[] => {
    const groups = new Map<string, TrendSeries>();
    const add = (key: string, label: string, time: number, date: string, value: number) => {
      const s = groups.get(key) ?? groups.set(key, { key, label, points: [] }).get(key)!;
      s.points.push({ time, date, value });
    };
    if (this.view() === 'total') {
      for (const { total, value } of this.rows()) add(total.series, total.label, total.time, total.date, value);
    } else {
      const several = new Set(this.estimates().map((e) => e.point.occurrence)).size > 1;
      for (const { point: p, value } of this.estimates()) {
        const label = `${several ? `${this.name(p.occurrence)} · ` : ''}${this.label(p.category)} · ${this.label(p.method)}`;
        add(`${p.occurrence}|${p.kind}|${p.category}|${p.method}`, label, p.time, p.date, value);
      }
    }
    return [...groups.values()];
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => showOverMap(this.dialog().nativeElement, destroyRef));
  }

  protected label(href: string): string {
    return measureLabel(this.data(), href, this.state.lang());
  }

  protected name(identifier: string): string {
    return this.data().summary(identifier)?.name ?? identifier;
  }

  protected fmt(v: number): string {
    return num(v, 4);
  }

  protected openFeature(identifier: string): void {
    this.dialog().nativeElement.close();
    this.state.open(identifier, { zoom: true });
  }
}

/** Keeps a dialog over the map pane (.map-area) as it resizes, and opens it modally (as upstream). */
function showOverMap(dialog: HTMLDialogElement, destroyRef: DestroyRef): void {
  const area = document.querySelector<HTMLElement>('.map-area');
  if (area) {
    const place = () => {
      const rect = area.getBoundingClientRect();
      // on a narrow screen the map pane can be mostly off-screen: use the whole window instead
      const shown = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
      const r = shown < 480 ? { top: 0, left: 0, width: window.innerWidth, height: window.innerHeight } : rect;
      dialog.style.setProperty('--area-top', `${r.top}px`);
      dialog.style.setProperty('--area-left', `${r.left}px`);
      dialog.style.setProperty('--area-width', `${r.width}px`);
      dialog.style.setProperty('--area-height', `${r.height}px`);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(area);
    window.addEventListener('resize', place);
    destroyRef.onDestroy(() => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    });
  }
  dialog.showModal();
}
