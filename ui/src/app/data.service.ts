import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, resource } from '@angular/core';

import { DATA_PATH, SCHEMA_PATH } from './config';
import { Dataset } from './dataset';
import { featureToGml } from './erml-gml';
import { DATA_FILES, FEATURE_TYPES, LEXICON_FILE, VOCABULARY_FILE } from './erml-schema';
import type { ErmlCollection, ErmlFeature, FeatureTypeName, Lexicon, Vocabularies } from './erml-schema';

/**
 * Loads the ERML 3.0 JSON dataset (one GeoJSON file per feature type), the vocabularies and the
 * geologic unit lexicon from ui/public/data, and indexes them (dataset.ts). Every URL is built
 * from the page's <base href>.
 */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly base = new URL('.', inject(DOCUMENT).baseURI).href;

  readonly dataset = resource({
    loader: async () => {
      const [vocabularies, lexicon, ...collections] = await Promise.all<unknown>([
        this.json<Vocabularies>(VOCABULARY_FILE),
        this.json<Lexicon>(LEXICON_FILE),
        ...FEATURE_TYPES.map((t) => this.json<ErmlCollection>(DATA_FILES[t])),
      ]);
      const byType = Object.fromEntries(FEATURE_TYPES.map((t, i) => [t, collections[i]])) as Record<FeatureTypeName, ErmlCollection>;
      return new Dataset(byType, vocabularies as Vocabularies, lexicon as Lexicon);
    },
  });

  readonly data = computed(() => (this.dataset.hasValue() ? this.dataset.value() : undefined));

  /** URL of a file in the published site, from <base href>. */
  url(path: string): string {
    return new URL(path, this.base).href;
  }

  dataUrl(file: string): string {
    return this.url(DATA_PATH + file);
  }

  /** The feature as an ERML 3.0 GML document, written in the browser (erml-gml.ts). */
  gml(feature: ErmlFeature): string {
    const data = this.data();
    return featureToGml(feature, {
      schemaLocation: this.url(SCHEMA_PATH),
      resolve: (identifier) => data?.get(identifier),
    });
  }

  private async json<T>(file: string): Promise<T> {
    const response = await fetch(this.dataUrl(file));
    if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
    return (await response.json()) as T;
  }
}
