---
name: maplibre-map
description: >-
  Change the MapLibre GL JS map in the Angular UI: layers and sources, colour-by modes and legends,
  canvas icons, labels and glyphs, click identify, hover, selection links and fitting. Use when
  adding a map layer, changing colours or classes, adding a colour-by mode, adding labels in a new
  script, or debugging clicks, the worker or the style.
---

# MapLibre Map

MapLibre GL JS 6 draws the ERML dataset. The style is code (`map-style.ts`); the GeoJSON it shows
is derived from the `Dataset` by `map-data.ts` each time the filters, colour mode or selection change.

## When to Use

- Adding a layer or source
- Changing colours, classes or the legend; adding a colour-by mode
- Icons (mine squares, plant diamonds, strike/dip), labels and glyphs
- Click, hover, multi-hit list, selection links, zoom requests

## Quick Reference

| File | Role |
|------|------|
| `config.ts` | `OVERLAYS` (layer toggles), `COMMODITY_CLASSES`, `STATUS_CLASSES`, `OCCURRENCE_TYPE_CLASSES`, `ENVIRONMENT_COLOURS`, `SOURCE_LABELS`, `GA_ATTRIBUTION`, `COLOUR_BY`, `BASEMAP`, `INITIAL_BOUNDS`, `CLICK_TOLERANCE_PX`, paths |
| `map-data.ts` | `occurrences()`, `miningFeatures()`, `orientations()`, `systems()` (footprints), `chain()`, `selectionLinks()`; `occurrenceColour()` and `legend()` for the colour modes |
| `map-style.ts` | `SOURCES`, `OVERLAY_LAYERS` (overlay key → layer ids), `CLICKABLE`, `buildStyle(siteBase)`, `icons()` |
| `map-view.ts` | Map creation, worker URL, `sourceData` computed → `setData` only for changed sources, visibility effects, hover tooltip, `query()`/`identify()` |
| `explore-panel.ts` | Colour-by buttons, the HTML legend (from `legend()`), layer toggles |

Colour is data-driven: `map-data.ts` writes a `colour` property on each point for the current mode,
and the style reads `['get', 'colour']`. Switching mode replaces source data, not the style.

```ts
// map-data.ts: every map feature carries the identifier as `id`
point(s.coordinates, { id: s.identifier, name: s.name, kind, colour, radius, rank, major });
```

Colour modes (`ColourBy`):

| Mode | Colour from |
|------|-------------|
| `commodity` | first-ranked commodity slug → `COMMODITY_CLASSES` |
| `age` | the ICS unit of the mineralisation event → its official chart colour (`vocabularies.json`) |
| `model` | deposit type → its top `skos:broader` ancestor, the GA deposit environment (`environmentOf()`) → `ENVIRONMENT_COLOURS` |
| `type` | occurrence type → `OCCURRENCE_TYPE_CLASSES` (also sets the radius) |

## Rules

1. No external style JSON, no API keys, no glyph or sprite servers. Basemap is OSM raster tiles.
   The occurrences source carries `GA_ATTRIBUTION`, so the map credits GA; keep it when changing sources.
2. A new layer: add the overlay to `OVERLAYS`, its layers to `OVERLAY_LAYERS` and `buildStyle()`,
   a source to `SOURCES` if needed, and a builder in `map-data.ts` wired into `sourceData`.
3. Icons are canvas images from `icons()`, added with `addImage(..., { pixelRatio: 2 })`.
4. Labels need glyph PBFs in `ui/public/fonts/noto-sans-medium/` for every Unicode range shown
   (present: 0-255, 256-511, 8192-8447). ICS labels in other scripts are SVG/HTML, not map labels.
5. Clicks: `queryRenderedFeatures` with a 6 px box on `CLICKABLE` layers, then `Dataset.get(id)`.
   Mineral-system footprints count only when nothing else is under the pointer.
6. Filters live in `StateService.visible`; map builders take that set, they don't filter themselves.
7. The worker: `angular.json` copies `maplibre-gl-worker.mjs` to `maplibre/`; `map-view.ts` calls
   `setWorkerUrl(new URL(MAPLIBRE_WORKER_PATH, siteBase).href)`. Keep both when upgrading.
8. Build URLs from `document.baseURI`; the site lives under `/erml3-testbed/`.

## Loading Files

| File | When to read |
|------|--------------|
| `docs/3-features/map-and-layers.md` | Current layers, colour modes and filters |
| `docs/3-features/linked-data.md` | Selection links and value-chain lines |
| `ui/src/app/map-style.ts` | Before adding layers |
| `ui/src/app/dataset.ts` | `Summary` (what a map feature can show), `footprint()`, `valueChain()` |
