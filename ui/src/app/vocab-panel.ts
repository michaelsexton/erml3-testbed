import { Component, computed, inject, signal } from '@angular/core';

import { LANGUAGES, TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { CLASSES } from './erml-schema';
import { StateService } from './state.service';
import { TermChip } from './term-chip';

/**
 * The vocabularies the data points at: CGI/ERML schemes, the ICS chart and the test bed's own.
 * A concept shows its definition, hierarchy, mappings, ICS ages and labels, and the features that
 * use it, which can be shown on the map.
 */
@Component({
  selector: 'app-vocab-panel',
  imports: [TermChip],
  template: `
    @if (concept(); as c) {
      <div class="info-nav">
        <button type="button" class="btn" (click)="state.concept.set(null)">← All vocabularies</button>
      </div>
      <h2 class="concept-title">
        @if (c.concept.color) { <i class="swatch big" [style.background]="c.concept.color"></i> }
        {{ c.label }}
      </h2>
      <p class="ident"><a [href]="c.href" target="_blank" rel="noopener" class="mono">{{ c.href }}</a></p>
      <p class="sub">
        {{ c.scheme?.title }}
        @if (c.synthetic) { <span class="tag syn">{{ c.source?.id === 'ga' ? 'GA classes, test bed URIs' : 'test bed vocabulary' }}</span> }
        <br /><span class="muted">{{ c.source?.publisher }} · {{ c.source?.licence }}</span>
      </p>
      @if (c.concept.definition) { <p class="definition">{{ c.concept.definition }}</p> }

      @if (c.concept.begin !== undefined) {
        <div class="facts">
          <span>Rank</span><span>{{ c.concept.rank }}</span>
          <span>Begins</span><span class="mono">{{ c.concept.begin }} Ma@if (c.concept.beginError) { ± {{ c.concept.beginError }} }</span>
          <span>Ends</span><span class="mono">{{ c.concept.end }} Ma@if (c.concept.endError) { ± {{ c.concept.endError }} }</span>
          <span>Colour</span><span class="mono">{{ c.concept.color }}</span>
        </div>
      }
      @if (c.concept.exactMatch) {
        <p><span class="el">skos:exactMatch</span> <a [href]="c.concept.exactMatch" target="_blank" rel="noopener" class="mono">{{ c.concept.exactMatch }}</a></p>
      }
      @if (c.ancestors.length) {
        <p><span class="el">skos:broader</span> @for (a of c.ancestors; track a) { <app-term [ref]="{ href: a }" />@if (!$last) { <span class="arrow">›</span> } }</p>
      }
      @if (c.children.length) {
        <p><span class="el">skos:narrower</span> @for (n of c.children; track n) { <app-term [ref]="{ href: n }" /> }</p>
      }
      @if (c.concept.labels; as labels) {
        <h3>Labels <span class="el">skos:prefLabel</span></h3>
        <table class="grid labels">
          @for (l of languages; track l.code) {
            @if (labels[l.code]) {
              <tr [class.active]="state.lang() === l.code" (click)="state.lang.set(l.code)"><td>{{ l.name }}</td><td>{{ labels[l.code] }}</td></tr>
            }
          }
        </table>
        <p class="note">Click a language to label the ICS chart in it.</p>
      }

      <h3>Used in this dataset</h3>
      @if (c.users.length) {
        <p>
          {{ c.users.length }} features@if (c.narrowerUsers > c.users.length) { ({{ c.narrowerUsers }} with narrower terms) }
          as @for (p of c.usedAs; track p) { <span class="el">{{ p }}</span> }
        </p>
        <button type="button" class="btn" (click)="showOnMap(c.href)">Show these on the map</button>
        <ul class="plain users">
          @for (u of c.users.slice(0, limit()); track u.identifier) {
            <li><button type="button" class="linkish" (click)="state.open(u.identifier, { zoom: true })">{{ u.name }}</button> <small class="muted">{{ u.type }}</small></li>
          }
        </ul>
        @if (c.users.length > limit()) { <button type="button" class="btn small" (click)="limit.set(limit() + 50)">More…</button> }
      } @else {
        <p class="muted">Not used directly.@if (c.narrowerUsers) { {{ c.narrowerUsers }} features use narrower terms. }</p>
        @if (c.narrowerUsers) { <button type="button" class="btn" (click)="showOnMap(c.href)">Show these on the map</button> }
      }
    } @else {
      <h2>Vocabularies</h2>
      <p class="sub">Every coded value in the data is a URI from a published vocabulary. Labels, definitions, hierarchy and the
        ICS ages and colours come from <code>vocabularies.json</code>, built from the CGI and ICS sources.</p>
      <input class="search" type="search" placeholder="Find a term…" [value]="query()" (input)="query.set($any($event.target).value)" />
      @if (query().length > 1) {
        <ul class="plain">
          @for (m of matches(); track m.href) {
            <li><app-term [ref]="{ href: m.href }" /> <small class="muted">{{ m.scheme }} · {{ m.used }} uses</small></li>
          }
        </ul>
      } @else {
        @for (src of sources(); track src.id) {
          <h3>{{ src.title }}</h3>
          <p class="note">{{ src.publisher }} · {{ src.licence }}</p>
          @for (s of src.schemes; track s.href) {
            <details class="scheme">
              <summary>{{ s.title }} <span class="count">{{ s.used.length }} / {{ s.total }}</span></summary>
              <div class="chips">
                @for (h of s.used; track h.href) { <span class="used"><app-term [ref]="{ href: h.href }" /><small>{{ h.count }}</small></span> }
              </div>
            </details>
          }
        }
      }
    }
  `,
})
export class VocabPanel {
  protected readonly state = inject(StateService);
  private readonly dataService = inject(DataService);
  protected readonly languages = LANGUAGES;
  protected readonly query = signal('');
  protected readonly limit = signal(50);

  protected readonly concept = computed(() => {
    const href = this.state.concept();
    const data = this.dataService.data();
    const concept = href ? data?.vocab.get(href) : undefined;
    if (!href || !data || !concept) return null;
    const vocab = data.vocab;
    const users = [...(data.usage.get(href) ?? [])]
      .map((id) => data.summary(id)!)
      .filter(Boolean)
      .map((s) => ({ identifier: s.identifier, name: s.name, type: TYPE_LABELS[s.type] }))
      .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
    const scheme = vocab.scheme(href);
    return {
      href,
      concept,
      label: vocab.label(href, this.state.lang()),
      scheme,
      source: vocab.source(href),
      synthetic: !!scheme?.synthetic,
      ancestors: vocab.ancestors(href).reverse(),
      children: vocab.children(href).sort((a, b) => (vocab.get(b)?.begin ?? 0) - (vocab.get(a)?.begin ?? 0) || vocab.label(a).localeCompare(vocab.label(b))),
      users,
      narrowerUsers: data.using(href).size,
      usedAs: [...(data.usedAs.get(href) ?? [])].map(qualified),
    };
  });

  protected readonly sources = computed(() => {
    const data = this.dataService.data();
    if (!data) return [];
    const vocab = data.vocab;
    return vocab.sources.map((src) => ({
      ...src,
      schemes: Object.entries(vocab.schemes)
        .filter(([, s]) => s.source === src.id)
        .map(([href, s]) => ({
          href,
          title: s.title,
          total: s.concepts,
          used: Object.keys(vocab.concepts)
            .filter((h) => vocab.concepts[h].scheme === href && (data.usage.has(h) || vocab.isIcs(h)))
            .map((h) => ({ href: h, count: data.usage.get(h)?.size ?? 0 }))
            .sort((a, b) => b.count - a.count),
        }))
        .sort((a, b) => a.title.localeCompare(b.title)),
    }));
  });

  protected readonly matches = computed(() => {
    const data = this.dataService.data();
    const q = this.query().toLowerCase();
    if (!data || q.length < 2) return [];
    const vocab = data.vocab;
    return Object.entries(vocab.concepts)
      .filter(([, c]) => c.label.toLowerCase().includes(q) || Object.values(c.labels ?? {}).some((l) => l.toLowerCase().includes(q)))
      .map(([href, c]) => ({ href, scheme: vocab.schemes[c.scheme]?.title ?? '', used: data.usage.get(href)?.size ?? 0 }))
      .sort((a, b) => b.used - a.used)
      .slice(0, 60);
  });

  protected showOnMap(href: string): void {
    const vocab = this.dataService.data()?.vocab;
    this.state.clearFilters();
    if (vocab?.isIcs(href)) this.state.setFilter('age', href);
    else this.state.setFilter('term', href);
  }
}

/** A property name with its namespace prefix, from the class table ("eventProcess" → "gsmlb:eventProcess"). */
function qualified(key: string): string {
  for (const def of Object.values(CLASSES)) {
    const prop = def.props.find((p) => p.key === key);
    if (prop) return `${prop.ns}:${key}`;
  }
  return key;
}
