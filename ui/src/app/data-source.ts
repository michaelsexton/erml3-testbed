/**
 * Where the app reads its features (the vocabularies and the unit lexicon are always static files).
 * - 'geoserver': the ermljson:* WFS layers of the local GeoServer, built from the PostgreSQL harvest
 *   (db/erml_json.sql); `ng serve` proxies /geoserver to it (proxy.conf.json).
 * - 'static': the GeoJSON files in ui/public/data, as GitHub Pages serves them.
 * The production build swaps this file for data-source.static.ts (angular.json fileReplacements).
 */
export const DATA_SOURCE: 'geoserver' | 'static' = 'geoserver';
