import { Component, computed, inject, input, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

import { SCHEMA_PATH } from './config';
import { DataService } from './data.service';
import type { ErmlFeature } from './erml-schema';
import { download } from './erml-view';

/**
 * The feature as ERML 3.0 GML (written in the browser by erml-gml.ts from the JSON) or as the JSON
 * record itself. Both carry the same identifiers and vocabulary URIs.
 */
@Component({
  selector: 'app-code-view',
  template: `
    <div class="code-bar">
      @if (format() === 'gml') {
        <span class="muted">{{ lines() }} lines · validates against <a [href]="schema" target="_blank" rel="noopener">earthresourceml.xsd</a> (checked in CI)</span>
      } @else {
        <span class="muted">{{ lines() }} lines · GeoJSON Feature with ERML property names</span>
      }
      <span class="spacer"></span>
      <button type="button" class="btn" (click)="copy()">{{ copied() ? 'Copied' : 'Copy' }}</button>
      <button type="button" class="btn" (click)="save()">Download</button>
    </div>
    <pre class="code" [innerHTML]="html()"></pre>
  `,
})
export class CodeView {
  readonly feature = input.required<ErmlFeature>();
  readonly format = input<'gml' | 'json'>('gml');
  private readonly data = inject(DataService);
  private readonly sanitizer = inject(DomSanitizer);
  protected readonly schema = this.data.url(SCHEMA_PATH);
  protected readonly copied = signal(false);

  private readonly text = computed(() =>
    this.format() === 'gml' ? this.data.gml(this.feature()) : JSON.stringify(this.feature(), null, 2),
  );
  protected readonly lines = computed(() => this.text().split('\n').length);
  // the text is escaped before highlighting, so the markup is ours: spans, and links for http(s) values
  protected readonly html = computed(() =>
    this.sanitizer.bypassSecurityTrustHtml(this.format() === 'gml' ? highlightXml(this.text()) : highlightJson(this.text())),
  );

  protected async copy(): Promise<void> {
    await navigator.clipboard?.writeText(this.text());
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  protected save(): void {
    const gml = this.format() === 'gml';
    download(`${this.feature().id}.${gml ? 'gml.xml' : 'json'}`, this.text(), gml ? 'application/gml+xml' : 'application/json');
  }
}

function escape(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Tags, attribute names and values, with the namespace prefix picked out. */
export function highlightXml(xml: string): string {
  return escape(xml).replace(/&lt;(\/?)([\w.-]+:)?([\w.-]+)((?:\s+[\w.:-]+="[^"]*")*)\s*(\/?)&gt;/g, (_m, close, prefix, local, attrs, self) => {
    const a = (attrs as string).replace(/([\w.:-]+)="([^"]*)"/g, (_x, name, value) => {
      const v = /^https?:/.test(value) ? `<a class="x-val" href="${value}" target="_blank" rel="noopener">${value}</a>` : `<span class="x-val">${value}</span>`;
      return `<span class="x-attr">${name}</span>="${v}"`;
    });
    return `&lt;${close}<span class="x-ns">${prefix ?? ''}</span><span class="x-tag">${local}</span>${a}${self}&gt;`;
  });
}

function highlightJson(json: string): string {
  return escape(json).replace(/("(?:[^"\\]|\\.)*")(\s*:)?/g, (_m, str: string, colon: string | undefined) =>
    colon ? `<span class="x-tag">${str}</span>${colon}` : /^"https?:/.test(str) ? `<span class="x-val">${str}</span>` : `<span class="x-str">${str}</span>`,
  );
}
