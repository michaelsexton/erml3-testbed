import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, signal } from '@angular/core';

import { LANGUAGES } from './config';
import { DataService } from './data.service';
import { eventAges, props } from './erml-view';
import type { Json } from './erml-view';
import { StateService } from './state.service';
import type { IcsUnit } from './vocab';
import { textWidth } from './charts';

const MAX_MA = 4567;
const PAD = 8;
const HIST_H = 38;
const ROW_H = 17;
const ROWS = ['Eon', 'Era', 'Period'] as const;
const TICKS = [0, 23, 66, 252, 539, 1000, 1600, 2500, 3200, 4000];

/**
 * The ICS chronostratigraphic chart as a strip under the map, with a histogram of mineralisation
 * ages (gsmlb:geologicHistory). Units come from vocabularies.json with their official colours and
 * labels in 12 languages; clicking one filters the map to occurrences mineralised in it.
 */
@Component({
  selector: 'app-time-chart',
  template: `
    <div class="strip-head">
      <strong>International Chronostratigraphic Chart</strong>
      <span class="muted">· mineralisation ages · square-root scale</span>
      <span class="strip-hover">{{ hoverText() }}</span>
      <span class="spacer"></span>
      @if (state.filters().age; as age) {
        <button type="button" class="btn small" (click)="state.setFilter('age', null)">{{ label(age) }} ×</button>
      }
      <select class="lang" [value]="state.lang()" (change)="state.lang.set($any($event.target).value)" aria-label="Chart language">
        @for (l of languages; track l.code) { <option [value]="l.code">{{ l.name }}</option> }
      </select>
      <button type="button" class="btn small" (click)="state.timeline.set(false)" aria-label="Hide chart">▾</button>
    </div>
    <svg [attr.width]="width()" [attr.height]="height" class="strip">
      @for (b of bins(); track b.x) {
        <rect [attr.x]="b.x" [attr.y]="HIST_H - b.hAll" [attr.width]="b.w" [attr.height]="b.hAll" class="hist-all" />
        <rect [attr.x]="b.x" [attr.y]="HIST_H - b.h" [attr.width]="b.w" [attr.height]="b.h" class="hist" />
      }
      @for (m of markers(); track $index) {
        <rect [attr.x]="m.x" y="0" [attr.width]="m.w" [attr.height]="height - 12" class="marker"><title>{{ m.title }}</title></rect>
      }
      @for (u of units(); track u.key) {
        <g class="band" [attr.data-href]="u.href" [class.active]="u.href === state.filters().age" (click)="toggle(u.href)" (mouseenter)="hover.set(u.unit)" (mouseleave)="hover.set(null)">
          <rect [attr.x]="u.x" [attr.y]="u.y" [attr.width]="u.w" [attr.height]="ROW_H" [attr.fill]="u.colour" />
          @if (u.w > u.fit) {
            <text [attr.x]="u.x + u.w / 2" [attr.y]="u.y + 12" text-anchor="middle">{{ u.text }}</text>
          }
        </g>
      }
      @for (t of ticks(); track t.ma) {
        <text [attr.x]="t.x" [attr.y]="height - 2" class="chart-tick" text-anchor="middle">{{ t.ma }}</text>
      }
    </svg>
  `,
  styles: `:host { display: block; }`,
})
export class TimeChart {
  protected readonly state = inject(StateService);
  private readonly dataService = inject(DataService);
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly languages = LANGUAGES;
  protected readonly HIST_H = HIST_H;
  protected readonly ROW_H = ROW_H;
  protected readonly height = HIST_H + 3 + ROWS.length * ROW_H + 14;
  protected readonly width = signal(800);
  protected readonly hover = signal<IcsUnit | null>(null);

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const ro = new ResizeObserver(() => this.width.set(Math.max(300, this.host.nativeElement.clientWidth)));
      ro.observe(this.host.nativeElement);
      destroyRef.onDestroy(() => ro.disconnect());
    });
  }

  private readonly x = computed(() => {
    const k = (this.width() - 2 * PAD) / Math.sqrt(MAX_MA);
    const w = this.width();
    return (ma: number) => w - PAD - Math.sqrt(Math.max(0, ma)) * k;
  });

  protected label(href: string): string {
    return this.dataService.data()?.vocab.label(href, this.state.lang()) ?? href;
  }

  protected readonly hoverText = computed(() => {
    const u = this.hover();
    if (!u) return '';
    const err = u.concept.beginError ? ` ±${u.concept.beginError}` : '';
    return `${this.label(u.href)} — ${u.rank}, ${u.begin}${err}–${u.end} Ma`;
  });

  protected readonly units = computed(() => {
    const vocab = this.dataService.data()?.vocab;
    if (!vocab) return [];
    const x = this.x();
    const lang = this.state.lang();
    const out = [];
    for (const [row, rank] of ROWS.entries()) {
      for (const u of vocab.chartRow(rank)) {
        const x0 = x(u.begin);
        out.push({
          key: `${rank} ${u.href}`, href: u.href, unit: u, x: x0, w: Math.max(0.5, x(u.end) - x0), y: HIST_H + 3 + row * ROW_H,
          colour: u.concept.color ?? '#ddd', text: vocab.label(u.href, lang), fit: textWidth(vocab.label(u.href, lang), 9.5) + 4,
        });
      }
    }
    return out;
  });

  /** Histogram of mineralisation ages: all occurrences (light) and those passing the filters (dark). */
  protected readonly bins = computed(() => {
    const data = this.dataService.data();
    if (!data) return [];
    const x = this.x();
    const n = Math.max(40, Math.round(this.width() / 9));
    const visible = this.state.visible();
    const all = new Array(n).fill(0);
    const shown = new Array(n).fill(0);
    const s0 = Math.sqrt(MAX_MA);
    for (const s of data.summaries.values()) {
      if (s.type !== 'er:MineralOccurrence' || s.older === undefined) continue;
      const age = (s.older + (s.younger ?? s.older)) / 2;
      const i = Math.min(n - 1, Math.floor((Math.sqrt(age) / s0) * n));
      all[i]++;
      if (visible.has(s.identifier)) shown[i]++;
    }
    const max = Math.max(...all, 1);
    return all.map((count, i) => {
      const older = ((i + 1) / n) ** 2 * MAX_MA;
      const younger = (i / n) ** 2 * MAX_MA;
      const x0 = x(older);
      return { x: x0, w: Math.max(1, x(younger) - x0 - 1), hAll: (HIST_H * count) / max, h: (HIST_H * shown[i]) / max };
    });
  });

  /** The selected occurrence's geologic events. */
  protected readonly markers = computed(() => {
    const f = this.state.selectedFeature();
    if (!f || f.featureType !== 'er:MineralOccurrence') return [];
    const x = this.x();
    return ((props(f)['geologicHistory'] ?? []) as Json[]).flatMap((e) => {
      const a = eventAges(e);
      if (!a) return [];
      const x0 = x(a.older);
      return [{ x: x0, w: Math.max(2, x(a.younger) - x0), title: `${e['name']}: ${a.older}–${a.younger} Ma` }];
    });
  });

  protected readonly ticks = computed(() => {
    const x = this.x();
    return TICKS.map((ma) => ({ ma, x: Math.min(this.width() - 10, Math.max(10, x(ma))) }));
  });

  protected toggle(href: string): void {
    this.state.setFilter('age', this.state.filters().age === href ? null : href);
  }
}
