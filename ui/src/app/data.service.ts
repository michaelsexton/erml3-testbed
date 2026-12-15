import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, resource } from '@angular/core';

import { DATA_PATH, GEOSERVER_LAYERS, GEOSERVER_WFS, SCHEMA_PATH, TYPE_LABELS } from './config';
import { DATA_SOURCE } from './data-source';
import { Dataset } from './dataset';
import { featureToGml } from './erml-gml';
import { DATA_FILES, FEATURE_TYPES, LEXICON_FILE, VOCABULARY_FILE } from './erml-schema';
import type { DataSource, ErmlCollection, ErmlFeature, FeatureTypeName, Lexicon, Vocabularies } from './erml-schema';

/** Where the features served by GeoServer come from (the PostgreSQL harvest of GA's WFS). */
const GEOSERVER_SOURCES: DataSource[] = [{
  id: 'ga',
  title: '© Commonwealth of Australia (Geoscience Australia): EarthResource web services (er:MineralOccurrence, er:Mine, '
    + 'er:MiningActivity, ama:ReservesAndResources), harvested into PostgreSQL and served by the test bed GeoServer',
  url: 'https://services.ga.gov.au/gis/earthresource/wfs',
  licence: 'CC BY 4.0',
  attribution: '© Commonwealth of Australia (Geoscience Australia)',
}];

/** A feature of an ermljson:* layer as GeoServer's GeoJSON output writes it. */
interface WfsFeature {
  geometry: ErmlFeature['geometry'];
  properties: { gml_id: string; feature_type: FeatureTypeName; properties: string | Record<string, unknown> | null };
}

/**
 * Loads the ERML 3.0 JSON dataset (one collection per feature type), the vocabularies and the
 * geologic unit lexicon, and indexes them (dataset.ts). The features come from GeoServer's
 * ermljson:* layers or from the GeoJSON files in ui/public/data (data-source.ts); the vocabularies
 * and lexicon are always the static files. Every URL is built from the page's <base href>.
 */
@Injectable({ providedIn: 'root' })
export class DataService {
  private readonly base = new URL('.', inject(DOCUMENT).baseURI).href;
  readonly source = DATA_SOURCE;

  readonly dataset = resource({
    loader: async () => {
      const [vocabularies, lexicon, ...collections] = await Promise.all<unknown>([
        this.json<Vocabularies>(VOCABULARY_FILE),
        this.json<Lexicon>(LEXICON_FILE),
        ...FEATURE_TYPES.map((t) => (DATA_SOURCE === 'geoserver' ? this.wfs(t) : this.json<ErmlCollection>(DATA_FILES[t]))),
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

  /** Where a feature type's collection is read from: its GeoServer WFS request or its file. */
  collectionUrl(type: FeatureTypeName): string {
    if (DATA_SOURCE === 'static') return this.dataUrl(DATA_FILES[type]);
    const params = new URLSearchParams({
      service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: GEOSERVER_LAYERS[type],
      outputFormat: 'application/json', srsName: 'EPSG:4326',
    });
    return `${this.url(GEOSERVER_WFS)}?${params}`;
  }

  /** A feature type's collection from GeoServer, as the ERML JSON the files hold. */
  private async wfs(type: FeatureTypeName): Promise<ErmlCollection> {
    const response = await fetch(this.collectionUrl(type));
    if (!response.ok) throw new Error(`GeoServer ${GEOSERVER_LAYERS[type]}: HTTP ${response.status}`);
    const body = (await response.json()) as { features?: WfsFeature[] };
    const features = (body.features ?? []).map((f): ErmlFeature => {
      const p = f.properties.properties;
      return {
        type: 'Feature',
        id: f.properties.gml_id,
        featureType: f.properties.feature_type,
        geometry: f.geometry,
        properties: (typeof p === 'string' ? JSON.parse(p) : p ?? {}) as ErmlFeature['properties'],
      } as ErmlFeature;
    });
    return {
      type: 'FeatureCollection', featureType: type, name: TYPE_LABELS[type],
      description: `ERML 3.0 JSON served by GeoServer (${GEOSERVER_LAYERS[type]}) from the PostgreSQL harvest of GA's web services.`,
      sources: GEOSERVER_SOURCES, features,
    };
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
