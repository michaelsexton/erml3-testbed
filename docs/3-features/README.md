# Features Overview

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> What the MapLibre UI does with the ERML 3.0 dataset (Geoscience Australia features and a synthetic
> set) and its vocabularies. Everything runs in the browser from `ui/public/`; nothing needs a server.

---

## Feature Map

```
┌─ Explore · ERML model · Vocabularies · About ──── Feature · Analyse resources · Search ─┐
├──────────────┬────────────────────────────────────────────────────┬─────────────────────┤
│ Explore      │                    Map                             │ Feature             │
│  colour by   │  mineral systems (footprints)                      │  GA / synthetic tag │
│  legend      │  occurrences · mines · plants · strike/dip         │  Overview, units    │
│  SKOS filters│  value-chain links · selection links               │  Full record, graph │
│  layers      │  [Analyse resources: totals by year, over the map] │  GML · JSON         │
│ ERML model   ├────────────────────────────────────────────────────┤ Search              │
│ Vocabularies │  ICS chart strip: Eon/Era/Period, age              │  features, terms    │
│ About        │  histogram, 12 languages, click to filter          │                     │
└──────────────┴────────────────────────────────────────────────────┴─────────────────────┘
```

---

## Feature Categories

| Feature | Description |
|---------|-------------|
| [Map and layers](map-and-layers.md) | Six ERML feature types on one map, colour by commodity, ICS age, deposit environment or occurrence type |
| [Filters](map-and-layers.md#filters) | Source (GA or synthetic), commodity, deposit type and age filters that follow SKOS hierarchy and the value chain; filter by geologic unit |
| [ICS chart strip](ics-chart.md) | The chronostratigraphic chart with a mineralisation-age histogram; click a unit to filter |
| [Feature information](feature-information.md) | Provenance and GA credit, curated overview per type with geologic units and sources, the full schema-driven record, and the GML and JSON encodings |
| [Resource analysis](resource-analysis.md) | Resource and reserve totals by year for an occurrence and its descendants, or for the occurrences on the map; ported from upstream's WPS process |
| [Linked data](linked-data.md) | The value chain around a feature as a graph, and links drawn on the map |
| [Vocabulary browser](vocabulary-browser.md) | Every scheme and term the data uses, with definitions, hierarchy, ICS details and usage |
| [Model explorer](model-explorer.md) | The ERML classes and properties with how often the dataset fills each |
| [Search](search.md) | Features by name or identifier, terms by label in any ICS language |

---

## Feature Status

| Feature | Status | Notes |
|---------|--------|-------|
| Map and layers | ✅ | Occurrences, mines, plants, mineral-system footprints, value-chain lines, strike/dip symbols |
| Colour by commodity / ICS age / deposit environment / occurrence type | ✅ | Legend with counts; age and environment items filter |
| SKOS-aware filters | ✅ | Groups take their narrower terms; mines and plants follow their deposits |
| Source filter and provenance | ✅ | GA data or synthetic tag on every feature; "Real data only"; GA credit on the map |
| Geologic units | ✅ | Host and associated units with their ASUD lexicon entry; filter by unit |
| ICS chart strip | ✅ | 12 languages; selected feature's events marked |
| Feature overview | ✅ | Description, geologic setting, history, estimates (newest three, then all), timelines, compass, process flow, products, waste, sources |
| Full record | ✅ | Every property in XSD order; "show unused" lists the rest of the model |
| Resource analysis | ✅ | Totals by year, chart and parts table; checked against upstream's own totals |
| Linked data graph | ✅ | Value chain neighbourhood with association properties |
| GML and JSON views | ✅ | Copy and download; GML validated in CI |
| Vocabulary browser | ✅ | Usage counts, "show on map" |
| Model explorer | ✅ | Coverage bars, schemes per property |
| Search | ✅ | |
| Deep links (URL per feature) | 📋 | See backlog |

---

## Pages Summary

The UI is a single page with no router.

| Pane | Purpose | Status |
|------|---------|--------|
| Explore (left) | Tour buttons, colour by and legend, filters, layers | ✅ |
| ERML model (left) | Classes and properties with coverage | ✅ |
| Vocabularies (left) | Schemes, terms, a concept's card and usage | ✅ |
| About (left) | What the test bed is, dataset by source, data and vocabulary sources, licences, downloads | ✅ |
| Feature (right) | The selected feature, in five tabs | ✅ |
| Search (right) | Features and terms | ✅ |
| Analyse resources (dialog over the map) | Resource totals by year | ✅ |
| ICS chart (bottom) | Time scale, histogram, language | ✅ |
