# Architecture

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> Static files in, a single-page app out. One class table describes ERML 3.0 for the generator's
> checks, the GML writer and the record view.

---

## Overview

```
 tools/ (Node, Python; run by hand and in CI)                 ui/ (Angular, in the browser)
┌─────────────────────────────────────────┐                ┌────────────────────────────────────┐
│ harvest_ga.py ─▶ tools/ga/ (GA, committed)│                │                                    │
│ build_vocabularies.py ─▶ vocabularies.json ───────────────▶ Vocab (labels, SKOS, ICS)          │
│   CGI SKOS @ pinned commit                │                │   │                                │
│   ICS chart @ pinned commit               │                │   ▼                                │
│   synthetic-vocabularies.json, tools/ga/  │                │ Dataset (indexes: links, usage,    │
│                                           │  ui/public/    │   units, coverage, summaries)      │
│ generate-data.mjs ─▶ *.geojson (6 types) ─┼──── data/ ─────▶   │                                │
│   ga-features.mjs (GA) + synthetic set    │                │   │                                │
│   ─▶ geologic-units.json (lexicon)        │                │   │                                │
│ check-data.mjs   (rules)                  │                │   ├─▶ map-data ─▶ MapLibre         │
│ validate-gml.mjs (XSD via xmllint) ◀──┐   │                │   ├─▶ panels (explore, model, ...) │
└───────────────────────────────────────┼───┘                │   └─▶ erml-gml ─▶ GML view          │
                                        │                    └────────────────────────────────────┘
          ui/src/app/erml-schema.ts ────┴── class table, shared by tools and UI ──┘
```

## Modules

| Module | Responsibility |
|--------|----------------|
| `erml-schema.ts` | Class table (properties in XSD order, kinds, cardinality, links), feature types, file names, shared types. Type-only imports, so Node runs it directly |
| `erml-gml.ts` | JSON → ERML 3.0 GML, generic over the class table. No DOM, so Node runs it in CI |
| `vocab.ts` | Concept lookup, labels by language, broader/narrower, ICS units and chart rows |
| `dataset.ts` | Indexes: by identifier, links both ways, term usage, external features (units, provinces), coverage, per-feature summaries with provenance; the unit lexicon and data sources; `valueChain()`, `footprint()` |
| `erml-view.ts` | Small readers and formatters (quantities, ranges, periods, statuses) |
| `data.service.ts` | Loads the eight files with `resource()`, builds the `Dataset`, writes GML |
| `state.service.ts` | Signals: panes, selection and history, filters, colour by, language, layers; `visible` set |
| `map-data.ts`, `map-style.ts`, `map-view.ts` | GeoJSON and legend, style and icons, the map component |
| `resource-totals.ts` | Resource totals by year over occurrences and their descendants (port of upstream's `ResourceTotalsProcess`; no Angular or DOM) |
| `*-panel.ts`, `overviews.ts`, `charts.ts`, `record-view.ts`, `relation-graph.ts`, `code-view.ts`, `time-chart.ts`, `term-chip.ts`, `resource-analysis.ts` | UI components (the resource analysis dialog is loaded on first use) |

## Data flow in the browser

1. `DataService` fetches the six GeoJSON files, `vocabularies.json` and `geologic-units.json` (about
   22 MB, 1.8 MB gzipped).
2. `Dataset` walks every feature once with the class table (about 100 ms) and builds the indexes.
3. `StateService.visible` computes which features pass the filters; `map-data.ts` turns that into
   GeoJSON per source, and `MapView` replaces only the sources whose data changed.
4. Panels read the `Dataset` and the selection; the GML view calls `erml-gml.ts` on demand.

## Conventions

| Topic | Rule |
|-------|------|
| URLs | Built from `document.baseURI`; never root-relative (Pages serves under `/erml3-testbed/`) |
| State | Signals in `StateService`; `computed` and `effect`; zoneless |
| Styles | Shared CSS in `src/styles.scss` (component styles have a 4 kB budget) |
| Node tools | No dependencies; Node 22.18+ runs `.ts` modules by type stripping (`ui/package.json` has `"type": "module"`); `tools/ts-resolve.mjs` resolves extensionless imports |
| Python tools | Standard library only |
