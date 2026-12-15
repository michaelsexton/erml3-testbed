import { Component, computed, inject, input } from '@angular/core';

import { DataService } from './data.service';
import type { Ref } from './erml-view';
import { StateService } from './state.service';

/**
 * A vocabulary term as a chip: its label from the vocabulary (in the chosen language for ICS
 * units), its scheme and definition on hover, and a click that opens it in the vocabulary pane.
 */
@Component({
  selector: 'app-term',
  template: `
    @if (ref(); as r) {
      <button type="button" class="term" [class.term-syn]="synthetic()" [title]="tip()" (click)="open($event, r.href)">
        @if (colour(); as c) {
          <i class="swatch" [style.background]="c"></i>
        }
        {{ label() }}
      </button>
    }
  `,
  styles: `:host { display: inline; }`,
})
export class TermChip {
  readonly ref = input<Ref | undefined | null>();
  private readonly data = inject(DataService);
  private readonly state = inject(StateService);

  private readonly concept = computed(() => this.data.data()?.vocab.get(this.ref()?.href));
  protected readonly label = computed(() => {
    const r = this.ref();
    if (!r) return '';
    return this.data.data()?.vocab.label(r.href, this.state.lang(), r.title) ?? r.title ?? r.href;
  });
  protected readonly colour = computed(() => this.concept()?.color);
  protected readonly synthetic = computed(() => {
    const href = this.ref()?.href ?? '';
    return href.startsWith('http://example.org/');
  });
  protected readonly tip = computed(() => {
    const r = this.ref();
    const vocab = this.data.data()?.vocab;
    if (!r || !vocab) return '';
    const scheme = vocab.scheme(r.href)?.title ?? 'Unknown scheme';
    const c = this.concept();
    const ages = c?.begin !== undefined ? `\n${c.begin}–${c.end} Ma` : '';
    return `${scheme}${ages}\n${r.href}${c?.definition ? `\n\n${c.definition}` : ''}`;
  });

  protected open(event: Event, href: string): void {
    event.stopPropagation();
    this.state.showConcept(href);
  }
}
