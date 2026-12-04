import { Component, computed, inject } from '@angular/core';

import { TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { StateService } from './state.service';
import { TermChip } from './term-chip';

/** Finds features by name, gml:identifier or gml:id, and vocabulary terms by label. */
@Component({
  selector: 'app-search-panel',
  imports: [TermChip],
  template: `
    <h2>Search</h2>
    <input class="search" type="search" placeholder="Name, identifier or term…" autofocus
           [value]="state.searchText()" (input)="state.searchText.set($any($event.target).value)" />
    @if (q().length > 1) {
      <h3>Features <span class="count">{{ features().length }}</span></h3>
      <ul class="plain results">
        @for (r of features().slice(0, 60); track r.identifier) {
          <li><button type="button" class="linkish" (click)="state.open(r.identifier, { zoom: true })">{{ r.name }}</button>
            <small class="muted">{{ r.type }}</small></li>
        }
      </ul>
      @if (concepts().length) {
        <h3>Vocabulary terms</h3>
        <ul class="plain">
          @for (c of concepts(); track c.href) {
            <li><app-term [ref]="{ href: c.href }" /> <small class="muted">{{ c.scheme }} · used by {{ c.used }}</small></li>
          }
        </ul>
      }
    } @else {
      <p class="note">Try “gold”, “Ironstone”, “mine/2000”, “Neoarchean” or “tailings”.</p>
    }
  `,
})
export class SearchPanel {
  protected readonly state = inject(StateService);
  private readonly dataService = inject(DataService);
  protected readonly q = computed(() => this.state.searchText().trim().toLowerCase());

  protected readonly features = computed(() => {
    const data = this.dataService.data();
    const q = this.q();
    if (!data || q.length < 2) return [];
    return [...data.summaries.values()]
      .filter((s) => s.name.toLowerCase().includes(q) || s.identifier.toLowerCase().includes(q) || s.id.includes(q))
      .map((s) => ({ identifier: s.identifier, name: s.name, type: TYPE_LABELS[s.type], starts: s.name.toLowerCase().startsWith(q) }))
      .sort((a, b) => Number(b.starts) - Number(a.starts) || a.name.localeCompare(b.name));
  });

  protected readonly concepts = computed(() => {
    const data = this.dataService.data();
    const q = this.q();
    if (!data || q.length < 2) return [];
    const vocab = data.vocab;
    return Object.entries(vocab.concepts)
      .filter(([href, c]) => (data.usage.has(href) || vocab.isIcs(href)) && (c.label.toLowerCase().includes(q) || Object.values(c.labels ?? {}).some((l) => l.toLowerCase().includes(q))))
      .map(([href, c]) => ({ href, scheme: vocab.schemes[c.scheme]?.title ?? '', used: data.using(href).size }))
      .sort((a, b) => b.used - a.used)
      .slice(0, 20);
  });
}
