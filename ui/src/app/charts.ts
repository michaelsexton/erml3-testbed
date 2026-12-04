/**
 * Small charts for the information pane, drawn as SVG or plain HTML from ERML values:
 * geologic history on the ICS chart, ore estimates, timelines and orientation.
 */
import { Component, computed, inject, input } from '@angular/core';

import { ESTIMATE_COLOURS } from './config';
import { DataService } from './data.service';
import { type Json, type Range, arr, eventAges, measureKey, mid, num, qty, slug } from './erml-view';
import { StateService } from './state.service';

const NOW = 2026;

/** sqrt time scale, so the Cenozoic is not a sliver next to the Archean */
function timeScale(maxMa: number, width: number, pad = 6): (ma: number) => number {
  const k = (width - 2 * pad) / Math.sqrt(maxMa);
  return (ma: number) => width - pad - Math.sqrt(Math.max(0, Math.min(ma, maxMa))) * k;
}

const TICKS = [0, 10, 66, 252, 539, 1000, 1600, 2500, 3200, 4000];

/** Rough rendered width of a label: CJK and Hangul glyphs are about twice as wide as Latin ones. */
export function textWidth(text: string, size: number): number {
  let w = 0;
  for (const ch of text) w += ch.charCodeAt(0) > 0x2e80 ? size : size * 0.58;
  return w;
}

// ---------------------------------------------------------------- geologic history

@Component({
  selector: 'app-age-chart',
  template: `
    <svg class="chart" [attr.viewBox]="'0 0 ' + W + ' ' + height()" role="img" aria-label="Geologic history on the ICS chart">
      @for (b of bars(); track b.label) {
        <g>
          <title>{{ b.label }}: {{ b.ages }}</title>
          <rect [attr.x]="b.x" [attr.y]="b.y" [attr.width]="b.w" height="10" rx="2" [attr.fill]="b.colour" stroke="#2a2340" stroke-width="0.6" />
          <text [attr.x]="b.tx" [attr.y]="b.y - 3" class="chart-label" [attr.text-anchor]="b.anchor">{{ b.label }} · {{ b.ages }}</text>
        </g>
      }
      @for (u of bands(); track u.key) {
        <g class="band" (click)="state.showConcept(u.href)">
          <title>{{ u.title }} ({{ u.begin }}–{{ u.end }} Ma)</title>
          <rect [attr.x]="u.x" [attr.y]="u.y" [attr.width]="u.w" height="14" [attr.fill]="u.colour" stroke="#fff" stroke-width="0.5" />
          @if (u.w > u.fit) {
            <text [attr.x]="u.x + u.w / 2" [attr.y]="u.y + 10" class="chart-band" text-anchor="middle">{{ u.title }}</text>
          }
        </g>
      }
      @for (t of ticks(); track t.ma) {
        <text [attr.x]="t.x" [attr.y]="height() - 2" class="chart-tick" text-anchor="middle">{{ t.ma }}</text>
      }
    </svg>
  `,
})
export class AgeChart {
  readonly events = input.required<Json[]>();
  protected readonly state = inject(StateService);
  private readonly data = inject(DataService);
  protected readonly W = 380;

  private readonly maxMa = computed(() => {
    const oldest = Math.max(...this.events().map((e) => eventAges(e)?.older ?? 0), 1);
    return TICKS.find((t) => t >= oldest * 1.08) ?? 4600;
  });
  private readonly x = computed(() => timeScale(this.maxMa(), this.W));
  protected readonly height = computed(() => this.events().length * 26 + 2 * 16 + 14);

  protected readonly bars = computed(() => {
    const x = this.x();
    const vocab = this.data.data()?.vocab;
    return this.events().map((e, i) => {
      const ages = eventAges(e) ?? { older: 0, younger: 0 };
      const x0 = x(ages.older);
      const x1 = x(ages.younger);
      const w = Math.max(3, x1 - x0);
      const colour = vocab?.get(e['olderNamedAge']?.href)?.color ?? '#bbb';
      const right = x0 > this.W / 2;
      return {
        label: e['name'] ?? `Event ${i + 1}`,
        ages: ages.older === ages.younger ? `${num(ages.older)} Ma` : `${num(ages.older)}–${num(ages.younger)} Ma`,
        x: x0, w, y: 16 + i * 26, colour,
        tx: right ? x0 + w : x0, anchor: right ? 'end' : 'start',
      };
    });
  });

  /** Era and Period rows of the ICS chart across the chart's time span. */
  protected readonly bands = computed(() => {
    const vocab = this.data.data()?.vocab;
    if (!vocab) return [];
    const x = this.x();
    const max = this.maxMa();
    const top = this.events().length * 26 + 8;
    const lang = this.state.lang();
    return (['Era', 'Period'] as const).flatMap((rank, row) =>
      vocab.chartRow(rank)
        .filter((u) => u.end < max)
        .map((u) => ({
          key: `${rank} ${u.href}`, href: u.href, title: vocab.label(u.href, lang), begin: u.begin, end: u.end,
          x: x(Math.min(u.begin, max)), w: x(u.end) - x(Math.min(u.begin, max)), y: top + row * 16, colour: u.concept.color ?? '#ddd',
          fit: textWidth(vocab.label(u.href, lang), 8) + 2,
        })),
    );
  });

  protected readonly ticks = computed(() => {
    const x = this.x();
    return TICKS.filter((t) => t <= this.maxMa()).map((ma) => ({ ma, x: Math.min(this.W - 8, Math.max(8, x(ma))) }));
  });
}

// ---------------------------------------------------------------- ore estimates

@Component({
  selector: 'app-estimate-chart',
  template: `
    <div class="est">
      @for (r of rows(); track $index) {
        <div class="est-row">
          <span class="est-label" [title]="r.cls">{{ r.label }}</span>
          <span class="est-track"><i [style.width.%]="r.pct" [style.background]="r.colour"></i></span>
          <span class="est-value">{{ r.ore }}@if (r.grade) { <small> @ {{ r.grade }}</small> }@if (r.metal) { <small> → {{ r.metal }}</small> }</span>
        </div>
      }
    </div>
  `,
})
export class EstimateChart {
  readonly observation = input.required<Json>();
  private readonly data = inject(DataService);

  protected readonly rows = computed(() => {
    const amounts = arr<Json>(this.observation()['oreAmount']);
    const max = Math.max(...amounts.map((a) => a['ore']?.value ?? 0), 1e-9);
    const vocab = this.data.data()?.vocab;
    return amounts.map((a) => {
      const key = measureKey(a);
      const first = arr<Json>(a['measureDetails'])[0];
      return {
        cls: `er:${a['class']}`,
        label: a['category'] ? (vocab?.label(a['category'].href) ?? a['category'].title) : a['class'] === 'TotalProduction' ? 'total production' : String(a['class']).toLowerCase(),
        pct: (100 * (a['ore']?.value ?? 0)) / max,
        colour: ESTIMATE_COLOURS[key] ?? '#5f66a9',
        ore: qty(a['ore']),
        grade: first?.['grade'] ? `${qty(first['grade'])} ${first['commodityOfInterest']?.title ?? ''}` : '',
        metal: first?.['commodityAmount'] ? qty(first['commodityAmount']) : '',
      };
    });
  });
}

// ---------------------------------------------------------------- timelines

export interface TimelineRow {
  label: string;
  begin?: string | null;
  end?: string | null;
  colour?: string;
  note?: string;
}

function fractionalYear(date: string | null | undefined, fallback: number): number {
  if (!date || date === 'now') return fallback;
  const [y, m = '1', d = '1'] = date.split('-');
  return Number(y) + (Number(m) - 1) / 12 + (Number(d) - 1) / 365;
}

@Component({
  selector: 'app-timeline',
  template: `
    <div class="tl">
      @for (r of rows(); track $index) {
        <div class="tl-row" [title]="r.title">
          <span class="tl-label">{{ r.label }}</span>
          <span class="tl-track">
            <i [style.left.%]="r.left" [style.width.%]="r.width" [style.background]="r.colour" [class.tl-open]="r.open"></i>
          </span>
        </div>
      }
      <div class="tl-axis"><span>{{ span().from }}</span><span>{{ span().to }}</span></div>
    </div>
  `,
})
export class Timeline {
  readonly items = input.required<TimelineRow[]>();

  protected readonly span = computed(() => {
    const starts = this.items().map((r) => fractionalYear(r.begin, NOW));
    const from = Math.floor(Math.min(...starts, NOW - 1) / 5) * 5;
    return { from, to: NOW };
  });

  protected readonly rows = computed(() => {
    const { from, to } = this.span();
    const total = to - from;
    return this.items().map((r) => {
      const b = fractionalYear(r.begin, from);
      const e = fractionalYear(r.end, NOW);
      return {
        label: r.label,
        left: (100 * (b - from)) / total,
        width: Math.max(0.8, (100 * (e - b)) / total),
        colour: r.colour ?? 'var(--cgi-purple)',
        open: !r.end || r.end === 'now',
        title: `${r.label}: ${r.begin ?? 'unknown'} → ${r.end === 'now' || !r.end ? 'ongoing' : r.end}${r.note ? `\n${r.note}` : ''}`,
      };
    });
  });
}

// ---------------------------------------------------------------- orientation

@Component({
  selector: 'app-compass',
  template: `
    <svg class="compass" viewBox="-60 -60 120 120" role="img" [attr.aria-label]="summary()">
      <circle r="50" fill="#fff" stroke="#c9bfe0" />
      <circle r="25" fill="none" stroke="#ece6f6" />
      <text y="-52" text-anchor="middle" class="chart-tick">N</text>
      @if (wedge(); as w) {
        <path [attr.d]="w" fill="rgba(91,30,179,0.18)" />
        <path [attr.d]="w2()" fill="rgba(91,30,179,0.18)" />
      }
      @if (strike() !== undefined) {
        <g [attr.transform]="'rotate(' + strike() + ')'">
          <line y1="46" y2="-46" stroke="#111" stroke-width="2.4" />
          <line x1="0" x2="14" stroke="#111" stroke-width="2.4" />
          <text x="18" y="4" class="chart-label" [attr.transform]="'rotate(' + -strike()! + ' 18 0)'">{{ dip() }}°</text>
        </g>
      }
      @if (trend() !== undefined) {
        <g [attr.transform]="'rotate(' + trend() + ')'">
          <line y1="0" y2="-44" stroke="#e8731a" stroke-width="2.4" />
          <path d="M -5 -36 L 0 -46 L 5 -36 Z" fill="#e8731a" />
        </g>
      }
    </svg>
  `,
})
export class Compass {
  readonly planar = input<Json | undefined>();
  readonly linear = input<Json | undefined>();

  protected readonly strike = computed(() => mid(this.planar()?.['azimuth']));
  protected readonly dip = computed(() => Math.round(mid(this.planar()?.['dip']) ?? 0));
  protected readonly trend = computed(() => mid(this.linear()?.['trend']));
  private readonly az = computed(() => this.planar()?.['azimuth'] as Range | undefined);
  protected readonly wedge = computed(() => (this.az() ? arc(this.az()!.min, this.az()!.max) : null));
  protected readonly w2 = computed(() => (this.az() ? arc(this.az()!.min + 180, this.az()!.max + 180) : ''));
  protected readonly summary = computed(() => {
    const parts = [];
    if (this.strike() !== undefined) parts.push(`strike ${Math.round(this.strike()!)}°, dip ${this.dip()}°`);
    if (this.trend() !== undefined) parts.push(`plunge trend ${Math.round(this.trend()!)}°`);
    return parts.join('; ');
  });
}

function arc(from: number, to: number, r = 48): string {
  const p = (deg: number) => {
    const a = ((deg - 90) * Math.PI) / 180;
    return `${(Math.cos(a) * r).toFixed(1)} ${(Math.sin(a) * r).toFixed(1)}`;
  };
  return `M 0 0 L ${p(from)} A ${r} ${r} 0 0 1 ${p(to)} Z`;
}

/** Name of a vocabulary slug for compact labels ("care-and-maintenance" → "care and maintenance"). */
export function words(href: string | undefined): string {
  return slug(href).replace(/[-_]/g, ' ');
}
