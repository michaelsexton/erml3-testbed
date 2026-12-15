import { Component, computed, inject } from '@angular/core';

import { GA_ATTRIBUTION, GEOSERVER_LAYERS, SCHEMA_PATH, TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { DATA_FILES, FEATURE_TYPES, LEXICON_FILE, VOCABULARY_FILE } from './erml-schema';

/** What the test bed is, how the standard is used, where the vocabularies come from, and downloads. */
@Component({
  selector: 'app-about-panel',
  template: `
    <h2>About the test bed</h2>
    <p>A working example of the <a href="https://earthresourceml.org/" target="_blank" rel="noopener">EarthResourceML</a> 3.0
      release candidate: mineral occurrences, mines, processing plants, their activities and mineral systems, published as
      static files and read by this page. No server, database or API key is involved.</p>
    <p>Most features are <strong>real Geoscience Australia data</strong>: the national deposit compilation (eCat 149917) and
      GA's earth resource and stratigraphic unit services, mapped to ERML 3.0 and linked to the Australian Stratigraphic Units
      Database. A smaller <strong>synthetic</strong> set fills every property the GA data leaves empty, so the whole model can
      be seen. The two are never mixed in one feature; each is tagged <span class="tag ga">GA data</span> or
      <span class="tag syn">synthetic</span>.</p>

    <h3>How the standard is used</h3>
    <ol class="steps">
      <li><strong>ERML JSON.</strong> One GeoJSON file per feature type; property names are the ERML element names, values are
        typed (terms, quantities, ranges, periods, nested objects).</li>
      <li><strong>ERML 3.0 GML.</strong> The page writes each feature as GML in the browser (open a feature, then <em>GML</em>).
        Every feature validates against the ERML 3.0 XSDs in CI.</li>
      <li><strong>Vocabularies.</strong> Every coded value is a URI: CGI and ERML vocabularies, the ICS chart (ages, colours,
        12 languages, <span class="el">skos:exactMatch</span> to stratigraphy.org), and test bed vocabularies only where no
        community one exists (their terms have a dashed outline).</li>
      <li><strong>Linked features.</strong> Deposits, mining activities, mines, plants and mineral systems refer to each other by
        <span class="el">gml:identifier</span>, in both directions where ERML has an inverse property.</li>
      <li><strong>Geologic units.</strong> Host and associated units are GA stratigraphic unit PIDs, linked with the GeoSciML
        Extension's <span class="el">gsmle:GeologicFeatureRelation</span>; the page reads their names, ranks and ages from a
        lexicon file harvested from the Australian Stratigraphic Units Database.</li>
    </ol>

    @if (stats(); as s) {
      <h3>The dataset</h3>
      <table class="grid">
        <tr><th></th><th>GA</th><th>Synthetic</th><th>File</th></tr>
        @for (t of s.types; track t.type) {
          <tr><td>{{ t.label }}</td><td class="mono">{{ t.ga }}</td><td class="mono">{{ t.synthetic }}</td><td><a [href]="t.url" download>{{ t.file }}</a></td></tr>
        }
        <tr><td>Geologic units (lexicon)</td><td class="mono">{{ s.units }}</td><td></td><td><a [href]="lexiconUrl" download>{{ lexiconFile }}</a></td></tr>
        <tr><td>Identified objects (gml:id)</td><td class="mono" colspan="2">{{ s.objects }}</td><td></td></tr>
        <tr><td>Distinct vocabulary terms used</td><td class="mono" colspan="2">{{ s.terms }}</td><td><a [href]="vocabUrl" download>{{ vocabFile }}</a></td></tr>
        <tr><td>ERML 3.0 schema</td><td colspan="2"></td><td><a [href]="schemaUrl" target="_blank" rel="noopener">earthresourceml.xsd</a></td></tr>
      </table>

      <h3>Data sources</h3>
      <table class="grid">
        @for (src of s.data; track src.id) {
          <tr>
            <td>@if (src.url) { <a [href]="src.url" target="_blank" rel="noopener">{{ src.title }}</a> } @else { {{ src.title }} }</td>
            <td>{{ src.licence }}</td>
          </tr>
        }
      </table>

      <h3>Vocabulary sources</h3>
      <table class="grid">
        @for (src of s.sources; track src.id) {
          <tr>
            <td><a [href]="src.url" target="_blank" rel="noopener">{{ src.title }}</a><br /><small class="muted">{{ src.publisher }}</small></td>
            <td>{{ src.licence }}</td>
            <td>@if (src.retrieved.startsWith('http')) { <a [href]="src.retrieved" target="_blank" rel="noopener">source</a> } @else { <code>{{ src.retrieved }}</code> }</td>
          </tr>
        }
      </table>
    }

    <h3>Honest data</h3>
    <p class="note">GA features carry only values GA publishes, with mapping tables in <code>tools/ga-features.mjs</code>;
      their identifiers sit under <code>example.org/erml3-test/id/ga/</code> and cite the GA record. Synthetic features are
      invented by <code>tools/generate-data.mjs</code>. Vocabulary terms are real, apart from the test bed schemes.</p>
    <p class="note">GA data <span [innerHTML]="gaCredit"></span>. Map tiles © OpenStreetMap contributors.</p>
  `,
})
export class AboutPanel {
  private readonly dataService = inject(DataService);
  protected readonly vocabFile = VOCABULARY_FILE;
  protected readonly lexiconFile = LEXICON_FILE;
  protected readonly lexiconUrl = this.dataService.dataUrl(LEXICON_FILE);
  protected readonly gaCredit = GA_ATTRIBUTION;
  protected readonly vocabUrl = this.dataService.dataUrl(VOCABULARY_FILE);
  protected readonly schemaUrl = this.dataService.url(SCHEMA_PATH);

  protected readonly stats = computed(() => {
    const data = this.dataService.data();
    if (!data) return null;
    return {
      types: FEATURE_TYPES.map((type) => {
        const ga = data.ofType(type).filter((f) => data.summary(f.properties.identifier)?.provenance === 'ga').length;
        return { type, label: TYPE_LABELS[type], ga, synthetic: data.ofType(type).length - ga, file: this.dataService.source === 'geoserver' ? GEOSERVER_LAYERS[type] : DATA_FILES[type], url: this.dataService.collectionUrl(type) };
      }),
      units: Object.keys(data.lexicon.units).length,
      data: data.sources,
      objects: data.objects,
      terms: data.usage.size,
      sources: data.vocab.sources,
    };
  });
}
