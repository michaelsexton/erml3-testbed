import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';

import { DataService } from './data.service';
import { CLASSES, classOf } from './erml-schema';
import type { ClassDef, ErmlFeature, PropertyDef } from './erml-schema';
import { type Json, arr, period, qty, range } from './erml-view';
import { StateService } from './state.service';
import { TermChip } from './term-chip';

/**
 * The whole record, driven by the class table in erml-schema.ts: every ERML property in XSD order
 * with its namespace, cardinality and value. "Show unused" lists the properties the model offers
 * that this feature leaves empty, which is a quick way to see the breadth of ERML 3.0.
 */
@Component({
  selector: 'app-record-view',
  imports: [NgTemplateOutlet, TermChip],
  template: `
    <label class="check rec-toggle"><input type="checkbox" [checked]="showUnused()" (change)="showUnused.set(!showUnused())" /> Show unused properties</label>
    <ng-container *ngTemplateOutlet="object; context: { def: def(), value: value(), depth: 0 }" />

    <ng-template #object let-def="def" let-value="value" let-depth="depth">
      <dl class="rec">
        @if (isText(value.description)) {
          <dt title="gml:description, allowed on any object with a gml:id"><span class="rec-ns">gml:</span>description</dt>
          <dd>{{ value.description }}</dd>
        }
        @for (p of def.props; track p.key) {
          @let v = value[p.key];
          @if (has(v) || showUnused()) {
            <dt [class.rec-unused]="!has(v)" [title]="card(p)">
              <span class="rec-ns">{{ p.ns }}:</span>{{ p.key }}
              @if (p.synthetic) { <span class="tag syn" title="No community vocabulary yet: a test bed vocabulary">test bed</span> }
            </dt>
            <dd [class.rec-unused]="!has(v)">
              @if (!has(v)) {
                <span class="muted">{{ card(p) }}</span>
              } @else if (v === null) {
                <span class="mono muted" title="The property is required, but the source has no value">xsi:nil, nilReason missing</span>
              } @else {
                @for (item of list(v); track $index) {
                  @switch (p.kind) {
                    @case ('term') { <app-term [ref]="item" /> }
                    @case ('category') {
                      @if (item.href) { <app-term [ref]="item" /> } @else { {{ item.title }} }
                    }
                    @case ('link') {
                      <button type="button" class="linkish" (click)="state.open(item.href, { zoom: true })" [title]="item.href">{{ item.title }}</button>
                    }
                    @case ('local') { <span class="mono" [title]="item.href">→ {{ item.title }} <small class="muted">{{ item.href }}</small></span> }
                    @case ('quantity') { <span class="mono">{{ qty(item) }}</span> }
                    @case ('range') { <span class="mono">{{ range(item) }}</span> }
                    @case ('gsmlRange') { <span class="mono">{{ range(item) }}</span> }
                    @case ('instant') { <span class="mono">{{ item ?? 'unknown' }}</span> }
                    @case ('period') { <span class="mono">{{ period(item) }}</span> }
                    @case ('citation') {
                      <span class="rec-cite">
                        @if (item.onlineResource) {
                          <a class="ext" [href]="item.onlineResource" target="_blank" rel="noopener"><cite>{{ item.title }}</cite></a>
                        } @else { <cite>{{ item.title }}</cite> }
                        @if (item.otherCitationDetails) { <small class="muted"> {{ item.otherCitationDetails }}</small> }
                      </span>
                    }
                    @case ('external') {
                      <a class="ext" [href]="item.href" target="_blank" rel="noopener" [title]="item.href">{{ data.data()?.title(item.href) ?? item.title }}</a>
                      @if (data.data()?.unit(item.href); as u) { <small class="muted"> {{ u.rank }}</small> }
                    }
                    @case ('object') {
                      @let cls = classFor(p, item);
                      <details class="rec-obj" [open]="depth < 1">
                        <summary><span class="rec-ns">{{ cls.ns }}:</span>{{ cls.name }}@if (item.id) { <small class="muted"> gml:id {{ item.id }}</small> }@if (item.name) { — {{ item.name }} }</summary>
                        <ng-container *ngTemplateOutlet="object; context: { def: cls, value: item, depth: depth + 1 }" />
                      </details>
                    }
                    @default { <span>{{ item }}</span> }
                  }
                }
              }
            </dd>
          }
        }
      </dl>
    </ng-template>
  `,
})
export class RecordView {
  readonly feature = input.required<ErmlFeature>();
  protected readonly state = inject(StateService);
  protected readonly data = inject(DataService);
  protected readonly showUnused = signal(false);

  protected readonly def = computed(() => classOf(this.feature().featureType));
  protected readonly value = computed(() => this.feature().properties as Json);

  protected readonly qty = qty;
  protected readonly range = range;
  protected readonly period = period;

  protected isText(v: unknown): v is string {
    return typeof v === 'string';
  }

  protected has(v: unknown): boolean {
    return v !== undefined && !(Array.isArray(v) && v.length === 0);
  }

  protected list(v: unknown): Json[] {
    return arr(v as Json);
  }

  protected classFor(p: PropertyDef, item: Json): ClassDef {
    return CLASSES[item['class'] ?? p.classes![0]];
  }

  protected card(p: PropertyDef): string {
    return `${p.kind}, ${p.min}..${p.max === Infinity ? '*' : p.max}`;
  }
}
