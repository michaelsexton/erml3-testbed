import { Component, computed, inject } from '@angular/core';

import { CodeView } from './code-view';
import { SOURCE_LABELS, TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { provenanceOf } from './erml-schema';
import { type Json, arr, terms } from './erml-view';
import { MiningOverview, OccurrenceOverview, Sources, SystemOverview } from './overviews';
import { RecordView } from './record-view';
import { RelationGraph } from './relation-graph';
import { InfoTab, StateService } from './state.service';

const TABS: { key: InfoTab; title: string }[] = [
  { key: 'overview', title: 'Overview' },
  { key: 'record', title: 'Full record' },
  { key: 'links', title: 'Linked data' },
  { key: 'gml', title: 'GML' },
  { key: 'json', title: 'JSON' },
];

/** The selected feature: a curated overview, the full record, its links, and its encodings. */
@Component({
  selector: 'app-info-panel',
  imports: [OccurrenceOverview, MiningOverview, SystemOverview, Sources, RecordView, RelationGraph, CodeView],
  template: `
    @if (feature(); as f) {
      <header class="info-head">
        <div class="info-nav">
          <button type="button" class="btn" (click)="state.back()" [disabled]="!state.history().length" title="Back">←</button>
          <span class="badge" [attr.data-type]="f.featureType">{{ typeLabel() }}</span>
          <span class="tag" [class.ga]="provenance() === 'ga'" [class.syn]="provenance() === 'synthetic'" [title]="source().note">{{ source().tag }}</span>
          <span class="spacer"></span>
          <button type="button" class="btn" (click)="state.zoomTo(f.properties.identifier)" title="Show on map">⌖</button>
          <button type="button" class="btn" (click)="state.close()" aria-label="Close">×</button>
        </div>
        <h2>{{ f.properties.name }}</h2>
        <p class="ident">
          <span class="el">gml:identifier</span> <span class="mono">{{ f.properties.identifier }}</span>
          <br /><span class="el">gml:id</span> <span class="mono">{{ f.id }}</span>
          · <span class="el">{{ f.featureType }}</span>
        </p>
        @if (provenance() === 'ga') {
          <p class="sub">Values from Geoscience Australia, © Commonwealth of Australia,
            <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>
            @if (gaRecord(); as url) { · <a class="ext" [href]="url" target="_blank" rel="noopener">GA record</a> }
          </p>
        }
        <p class="stats">{{ stats().terms }} vocabulary terms from {{ stats().schemes }} schemes · {{ stats().links }} links to other features</p>
      </header>
      <nav class="tabs" role="tablist">
        @for (t of tabs; track t.key) {
          <button type="button" role="tab" [class.active]="state.infoTab() === t.key" [attr.aria-selected]="state.infoTab() === t.key"
                  (click)="state.infoTab.set(t.key)">{{ t.title }}</button>
        }
      </nav>
      <div class="info-body">
        @switch (state.infoTab()) {
          @case ('overview') {
            @if (description(); as d) { <p class="desc">{{ d }} <span class="el">gml:description</span></p> }
            @switch (f.featureType) {
              @case ('er:MineralOccurrence') { <app-occurrence-overview [feature]="f" /> }
              @case ('er:MineralSystem') { <app-system-overview [feature]="f" /> }
              @default { <app-mining-overview [feature]="f" /> }
            }
            <app-sources [feature]="f" />
          }
          @case ('record') { <app-record-view [feature]="f" /> }
          @case ('links') {
            <p class="sub">Features joined by ERML association properties (by <span class="el">gml:identifier</span>). Click a node to follow it.</p>
            <app-relation-graph [identifier]="f.properties.identifier" />
          }
          @case ('gml') { <app-code-view [feature]="f" format="gml" /> }
          @case ('json') { <app-code-view [feature]="f" format="json" /> }
        }
      </div>
    } @else {
      <p class="muted">Click a feature on the map, or search, to see its ERML 3.0 record.</p>
    }
  `,
  styles: `:host { display: flex; flex-direction: column; min-height: 100%; }`,
})
export class InfoPanel {
  protected readonly state = inject(StateService);
  private readonly data = inject(DataService);
  protected readonly tabs = TABS;
  protected readonly feature = this.state.selectedFeature;
  protected readonly typeLabel = computed(() => {
    const f = this.feature();
    return f ? TYPE_LABELS[f.featureType] : '';
  });
  protected readonly provenance = computed(() => provenanceOf(this.feature()?.properties.identifier ?? ''));
  protected readonly source = computed(() => SOURCE_LABELS[this.provenance()]);
  protected readonly description = computed(() => {
    const d = this.feature()?.properties['description'];
    return typeof d === 'string' ? d : '';
  });
  /** The feature's own page at GA, when its source references name one. */
  protected readonly gaRecord = computed(() =>
    arr<Json>(this.feature()?.properties['sourceReference'] as Json)
      .map((r) => r['onlineResource'] as string | undefined)
      .find((u) => u?.startsWith('https://pid.geoscience.gov.au/id/feature/')),
  );
  protected readonly stats = computed(() => {
    const f = this.feature();
    const data = this.data.data();
    if (!f || !data) return { terms: 0, schemes: 0, links: 0 };
    const hrefs = new Set(terms(f.properties, '').map((t) => t.href));
    const schemes = new Set([...hrefs].map((h) => data.vocab.get(h)?.scheme).filter(Boolean));
    return { terms: hrefs.size, schemes: schemes.size, links: arr(data.links.get(f.properties.identifier)).length };
  });
}
