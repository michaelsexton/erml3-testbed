---
name: angular-ui
description: >-
  Change the Angular 22 UI: panels, feature overviews, charts, the full record, the linked-data
  graph, the ICS strip, shared signal state, filters and the dataset indexes. Use when showing an
  ERML property in a curated overview, adding a panel, chart or control, changing search, selection
  or filters, or fixing anything in ui/src/app that isn't map styling.
---

# Angular UI

Standalone, zoneless Angular 22 with signals. One page, no router. Reads only static files in
`ui/public/data/`.

## When to Use

- Showing an ERML property in a curated overview, or a new chart
- Adding or changing a panel, tab or control
- Search, selection, history, filters, language
- Indexes over the dataset (links, term usage, coverage, summaries)

## Quick Reference

| File | Role |
|------|------|
| `data.service.ts` | `dataset` resource (six collections, vocabularies, unit lexicon) → `data()` (a `Dataset`); `gml(feature)`; `url()`, `dataUrl()` |
| `dataset.ts` | `get(identifier)`, `summary()` (with `provenance`), `ofType()`, `linked()`, `using(href, narrower)` (terms, or a unit or province), `unit(href)`, `title(href)`; maps `links`, `usage`, `usedAs`, `external`, `propTerms`, `coverage`; `lexicon`, `sources`; `valueChain()`, `footprint()` |
| `vocab.ts` | `label(href, lang)`, `ancestors`, `children`, `descendants`, `isIcs`, `icsUnit`, `unitAt(ma, rank)`, `chartRow(rank)` |
| `erml-view.ts` | Readers (`commodities`, `mineralisation`, `eventAges`, `estimates`, `statuses`, `currentStatus`, `preferredName`, `terms`) and formatters (`qty`, `range`, `period`, `num`) |
| `state.service.ts` | Signals: `leftPane`, `rightPane`, `infoTab`, `colourBy`, `lang`, `layers`, `filters` (incl. `source`: GA or synthetic), `selected`, `history`, `concept`, `clickHits`, `searchText`, `zoomRequest`, `viewBounds`, `analysis`; computed `visible`; `open()`, `back()`, `zoomTo()`, `showConcept()`, `setFilter()` |
| `info-panel.ts` | Feature header (provenance tag, GA credit and record link) and tabs: Overview, Full record, Linked data, GML, JSON |
| `overviews.ts` | `OccurrenceOverview`, `MiningOverview`, `SystemOverview`, `Production`, `FeatureLink`, `UnitRelation` (a unit with its lexicon entry), `Sources` |
| `charts.ts` | SVG: `AgeChart`, `EstimateChart`, `Timeline`, `Compass`; `textWidth()` for label fitting |
| `resource-totals.ts` | `resourceTotals(data, { roots, commodity, combine })`, `estimatePoints`, `withDescendants`, `reportedValues`, unit tables; no Angular (Node runs it) |
| `resource-analysis.ts` | `<app-resource-analysis [request]>`: dialog over the map (`state.analysis`), with its line chart; deferred in `app.html` |
| `record-view.ts` | Recursive full record over `CLASSES`, "show unused properties" |
| `relation-graph.ts` | Value-chain graph and edge table |
| `code-view.ts` | Highlighted GML/JSON, copy and download |
| `time-chart.ts` | ICS chart strip with age histogram |
| `term-chip.ts` | `<app-term [ref]>`: label in the chosen language, ICS swatch, dashed for test bed terms, opens the concept |
| `explore-panel.ts`, `model-panel.ts`, `vocab-panel.ts`, `search-panel.ts`, `about-panel.ts` | Panes |
| `app.ts` / `app.html` / `app.scss`, `src/styles.scss` | Shell and shared styles |

Reading a feature:

```ts
const data = this.data.data();                       // Dataset | undefined
const mo = data?.get(identifier);                    // ErmlFeature
const s = data?.summary(identifier);                 // commodities, ages, models, status, system, deposits
for (const l of data?.linked(identifier) ?? []) l.other, l.prop, l.incoming;
```

## Showing an ERML Property

1. Confirm the data has it (Full record tab, or the ERML model panel). If not, add it to the class
   table and generator (`erml-data` skill). The record, GML and JSON tabs then show it already.
2. For a curated overview, add a reader to `erml-view.ts` if it needs logic, and render it in
   `overviews.ts`. Show terms with `<app-term>`, never raw labels.
3. Update `docs/3-features/feature-information.md`.

## Rules

1. Standalone components, inline templates, `inject()`, `@if`/`@for`/`@switch`/`@let`.
2. State in signals; derive with `computed`, react with `effect`, load with `resource`. No zone.js.
3. Shared CSS goes in `src/styles.scss`: component styles have a 4 kB warning and 8 kB error budget.
4. `@for` track keys must be unique (ICS units repeat across ranks: track by `rank + href`).
5. URLs from `document.baseURI` (`DataService.url()`); never root-relative.
6. Generic views (`record-view`, `model-panel`, GML) stay driven by `CLASSES`; no special cases.
7. Filters: add to `Filters` and `visible` in `StateService`; mines and plants follow their deposits.
8. `Json` is `any` because templates read nested ERML values and the TS config forbids index access.
9. Prettier: 100 columns, single quotes (`ui/.prettierrc`).
10. Check with `cd ui && npx ng build` and by clicking through (`npm start`), console clear.
11. Say where values come from: GA features show the GA credit; never style synthetic values as GA
    data or the reverse. Use `provenanceOf()` / `Summary.provenance`.
12. `dataset.ts` must stay runnable under Node type stripping: no constructor parameter
    properties, enums or namespaces.

## Loading Files

| File | When to read |
|------|--------------|
| `docs/3-features/*.md` | Behaviour of each feature |
| `docs/5-technical/architecture.md` | Modules and data flow |
| `.claude/skills/erml-3/references/encoding.md` | Shapes of ERML JSON values |
| `.claude/skills/maplibre-map/SKILL.md` | Map changes |
