import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject } from '@angular/core';

import { TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { CLASSES, FEATURE_TYPES, classOf } from './erml-schema';
import type { ClassDef, PropertyDef } from './erml-schema';

/**
 * The ERML 3.0 model as this dataset uses it: each feature type, its properties in XSD order,
 * nested classes, how many instances fill each property, and the vocabularies behind coded values.
 */
@Component({
  selector: 'app-model-panel',
  imports: [NgTemplateOutlet],
  template: `
    <h2>The ERML 3.0 model</h2>
    <p class="sub">{{ stats().classes }} classes and {{ stats().props }} properties of EarthResourceML 3.0, GeoSciML Basic 4.1,
      GML 3.2 and SWE Common 2.0 are filled in this dataset ({{ stats().objects }} identified objects).
      Bars show how many instances of a class have each property.</p>

    @for (t of types(); track t.type) {
      <details class="model" [open]="$first">
        <summary><span class="rec-ns">er:</span>{{ t.def.name }} <span class="count">{{ t.count }}</span></summary>
        <ng-container *ngTemplateOutlet="cls; context: { def: t.def, depth: 0 }" />
      </details>
    }

    <ng-template #cls let-def="def" let-depth="depth">
      @let cov = coverage(def.name);
      <ul class="props">
        @for (p of def.props; track p.key) {
          @let n = cov?.props.get(p.key) ?? 0;
          <li [class.rec-unused]="!n">
            <div class="prop-row" [title]="title(p)">
              <span class="prop-name"><span class="rec-ns">{{ p.ns }}:</span>{{ p.key }}</span>
              <span class="kind" [attr.data-kind]="p.kind">{{ kind(p) }}</span>
              <span class="card mono">{{ p.min }}..{{ p.max === Infinity ? '*' : p.max }}</span>
              <span class="cov"><i [style.width.%]="cov?.instances ? (100 * n) / cov!.instances : 0"></i></span>
            </div>
            @if (schemes().get(def.name + '.' + p.key); as s) {
              <div class="prop-schemes">{{ s }}</div>
            }
            @if (p.kind === 'object' && depth < 4) {
              @for (c of p.classes; track c) {
                <details class="nested">
                  <summary><span class="rec-ns">{{ classDef(c).ns }}:</span>{{ c }} <span class="count">{{ coverage(c)?.instances ?? 0 }}</span></summary>
                  <ng-container *ngTemplateOutlet="cls; context: { def: classDef(c), depth: depth + 1 }" />
                </details>
              }
            }
          </li>
        }
      </ul>
    </ng-template>
  `,
})
export class ModelPanel {
  private readonly dataService = inject(DataService);
  protected readonly Infinity = Infinity;

  protected readonly types = computed(() =>
    FEATURE_TYPES.map((type) => ({ type, label: TYPE_LABELS[type], def: classOf(type), count: this.dataService.data()?.ofType(type).length ?? 0 })),
  );

  protected readonly stats = computed(() => {
    const data = this.dataService.data();
    if (!data) return { classes: 0, props: 0, objects: 0 };
    let props = 0;
    for (const cov of data.coverage.values()) props += cov.props.size;
    return { classes: data.coverage.size, props, objects: data.objects };
  });

  /** Vocabulary schemes used under each "Class.property". */
  protected readonly schemes = computed(() => {
    const data = this.dataService.data();
    const out = new Map<string, string>();
    if (!data) return out;
    for (const [at, hrefs] of data.propTerms) {
      const schemes = new Set([...hrefs].map((h) => data.vocab.scheme(h)?.title ?? 'unresolved'));
      out.set(at, [...schemes].sort().join(' · '));
    }
    return out;
  });

  protected coverage(name: string) {
    return this.dataService.data()?.coverage.get(name);
  }

  protected classDef(name: string): ClassDef {
    return CLASSES[name];
  }

  protected kind(p: PropertyDef): string {
    if (p.kind === 'link') return 'link';
    if (p.kind === 'object') return p.classes!.length > 1 ? 'choice' : 'object';
    return p.kind;
  }

  protected title(p: PropertyDef): string {
    const notes = [];
    if (p.targets) notes.push(`links to ${p.targets.join(', ')}`);
    if (p.reverse) notes.push(`inverse of er:${p.reverse}`);
    if (p.inline) notes.push('written inline in the GML');
    if (p.nillable) notes.push('nillable');
    if (p.synthetic) notes.push('values from a test bed vocabulary');
    return `${p.ns}:${p.key} (${p.kind})${notes.length ? '\n' + notes.join('\n') : ''}`;
  }
}
