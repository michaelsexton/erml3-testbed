# ERML 3.0 Test Bed Project Guide

> EarthResourceML 3.0 in practice: real Geoscience Australia data plus a synthetic set that fills the
> rest of the model, joined to the CGI vocabularies, the ICS chart and GA's stratigraphic units,
> presented by a static MapLibre site with no server.

## Project Overview

A test bed and showcase for the EarthResourceML (ERML) 3.0 release candidate. Every feature type in
the ERML value chain (mineral system → occurrence → mine → mining activity → processing activity →
processing plant) is populated. Most features are Geoscience Australia data (the eCat 149917 deposit
compilation and GA's ERML 2.0 and `ama:` WFS layers) mapped to ERML 3.0 with real values only; a
separate synthetic set fills the properties GA has no source for. Every coded value is a vocabulary
URI: CGI and ERML SKOS terms, units of the International Chronostratigraphic Chart, GA's deposit
classification, or a small set of test bed schemes where no community vocabulary exists. The site
reads the data straight from the repository, writes valid ERML 3.0 GML on demand, and shows how
much a reader can do with the standard.

- **Encoding:** ERML JSON, GeoJSON whose properties use ERML element names (`ui/public/data/*.geojson`)
- **Model:** one class table, `ui/src/app/erml-schema.ts`, drives the checks, the GML writer, the record view and the model explorer
- **Vocabularies:** `ui/public/data/vocabularies.json`, built from pinned CGI and ICS sources and `tools/ga/`
- **Presenter:** Angular 22 + MapLibre GL JS 6 on GitHub Pages
- **Data:** 1186 mineral occurrences (978 GA), 488 mines (437 GA), 338 mining activities (295 GA),
  64 processing plants (33 GA), 61 processing activities (30 GA), 205 mineral systems (184 GA);
  36 classes and 159 of 172 properties filled; a 734-unit lexicon (`geologic-units.json`)

## Repository Structure

```
erml3-testbed/
├── tools/
│   ├── harvest_ga.py               # GA compilation + WFS layers → tools/ga/ (by hand, needs network)
│   ├── ga/                         # the harvested GA sources (committed; the generator's GA input)
│   ├── ga-features.mjs             # GA records → ERML 3.0 features, with the string→term tables
│   ├── generate-data.mjs           # GA features + seeded synthetic set → ui/public/data/
│   ├── check-data.mjs              # dataset rules against the class table and vocabularies
│   ├── validate-gml.mjs            # every feature → GML (UI writer) → xmllint against the XSDs
│   ├── build_vocabularies.py       # CGI SKOS + ICS chart + GA classification + test bed schemes → vocabularies.json
│   ├── synthetic-vocabularies.json # the test bed schemes
│   └── ts-resolve.mjs              # lets Node import the UI's .ts modules
├── ui/
│   ├── src/app/
│   │   ├── erml-schema.ts          # class table, feature types, file names, shared types
│   │   ├── erml-gml.ts             # ERML JSON → ERML 3.0 GML (no DOM; also runs in Node)
│   │   ├── vocab.ts                # labels by language, SKOS hierarchy, ICS units and chart rows
│   │   ├── dataset.ts              # indexes: links both ways, term usage, coverage, summaries
│   │   ├── erml-view.ts            # readers and formatters for values
│   │   ├── data.service.ts         # loads the data with resource(); builds the Dataset
│   │   ├── state.service.ts        # signals: panes, selection, filters, colour by, language
│   │   ├── config.ts               # paths, layers, colour classes, languages
│   │   ├── map-data.ts / map-style.ts / map-view.ts   # map GeoJSON, style and icons, component
│   │   ├── overviews.ts, charts.ts # curated feature overviews, SVG charts
│   │   ├── resource-totals.ts      # resource totals by year (port of upstream's WPS; also runs in Node)
│   │   ├── resource-analysis.ts    # the Analyse resources dialog and its chart (lazy)
│   │   ├── record-view.ts          # full record driven by the class table
│   │   ├── relation-graph.ts       # value-chain graph
│   │   ├── code-view.ts            # GML and JSON views
│   │   ├── time-chart.ts           # ICS chart strip
│   │   └── *-panel.ts, term-chip.ts
│   ├── src/styles.scss             # shared styles (component style budget is 4 kB)
│   └── public/
│       ├── data/                   # THE DATASET (generated; committed)
│       ├── schemas/erml-3.0/       # ERML 3.0 RC XSD
│       └── fonts/                  # Noto Sans Medium glyph PBFs for map labels
├── docs/                           # numbered documentation folders (see below)
├── .claude/skills/                 # agent skills (see below)
└── .github/workflows/pages.yml     # check, validate, build, deploy to GitHub Pages
```

## Important: Generated Files

| File | Made by | Rule |
|------|---------|------|
| `ui/public/data/*.geojson`, `geologic-units.json` | `tools/generate-data.mjs` | Never hand-edit; CI fails if it differs from a fresh run |
| `tools/ga/*.json` | `tools/harvest_ga.py` | Never hand-edit; re-harvest and review the diff |
| `ui/public/data/vocabularies.json` | `tools/build_vocabularies.py` | Never hand-edit; CI rebuilds it from the pinned sources |
| `docs/2-specification/erml-3.0-coverage.md` tables | counted from the dataset | Update when the data changes |

1. Change the class table or the generator, then regenerate and commit the data with the change.
2. Every term the generator uses must be in `vocabularies.json`; the generator stops otherwise.
3. Never invent a CGI or ICS URI. If no scheme exists, add a test bed scheme under `example.org`.
4. Never put an invented value on a GA feature (identifier under `.../id/ga/`). Leave it out, or
   `null` where the class table marks the property `nillable`.

## Documentation Structure

| Folder | Purpose |
|--------|---------|
| `docs/1-vision/` | Why the test bed exists, who it is for, principles |
| `docs/2-specification/` | ERML 3.0 coverage, the JSON encoding, vocabularies, data sources |
| `docs/3-features/` | What the UI does, one file per feature, with status |
| `docs/4-roadmap/` | Current focus and backlog |
| `docs/5-technical/` | Architecture, local development, data tools, deployment, known issues |

## Documentation Maintenance

### When completing a feature

1. Update the feature file in `docs/3-features/` (status, updated date, behaviour).
2. Update the status table in `docs/3-features/README.md`.
3. Move the item out of `docs/4-roadmap/backlog.md` or tick it in `current.md`.

### When changing the model or the data

1. Update `docs/2-specification/erml-3.0-coverage.md` if a class or property is added, removed,
   filled or emptied.
2. Update `docs/2-specification/erml-json.md` if a value kind or the file layout changes.
3. Update `docs/2-specification/vocabularies.md` if a scheme or source is added.
4. Note workarounds for gaps in the model in `docs/5-technical/known-issues.md`.

### When planning new work

1. Add it to `docs/4-roadmap/backlog.md` with a status indicator.
2. Larger designs go in a new file under `docs/4-roadmap/` and are linked from the backlog.

## Status Indicators

| Symbol | Meaning |
|--------|---------|
| ✅ | Complete |
| 🔄 | In progress |
| ⚠️ | Needs update or has a known problem |
| ❌ | Not started |
| 📋 | Planned |
| 💡 | Idea |

## Key Files to Update

| When... | Update... |
|---------|-----------|
| Adding or changing an ERML property | `erml-schema.ts` (XSD order), `tools/generate-data.mjs`, regenerate, `erml-3.0-coverage.md` |
| Adding a vocabulary scheme | `tools/build_vocabularies.py` or `tools/synthetic-vocabularies.json`, rebuild, `vocabularies.md` |
| Mapping another GA value or layer | `tools/harvest_ga.py` (if new fields), `tools/ga-features.mjs`, regenerate, `data-sources.md`, `known-issues.md` |
| Showing a property in a curated overview | `erml-view.ts` (reader), `overviews.ts`, `docs/3-features/feature-information.md` |
| Changing the resource totals | `resource-totals.ts` (keep upstream's rules), `docs/3-features/resource-analysis.md` |
| Changing colours or map classes | `config.ts`, `map-data.ts` (legend), `map-style.ts` |
| Adding a map layer | `config.ts` (`OVERLAYS`), `map-data.ts`, `map-style.ts` (`SOURCES`, `OVERLAY_LAYERS`) |
| Adding a filter or shared UI state | `state.service.ts` (`Filters`, `visible`), `explore-panel.ts` |
| Changing deployment | `.github/workflows/pages.yml`, `docs/5-technical/deployment.md` |
| Bug fix or small change | Commit message only |

## Code Conventions

### Angular UI (`ui/`)

- Standalone components with inline templates; no NgModules, no router.
- Zoneless change detection: state lives in signals (`StateService`); use `computed`, `effect`, `resource`.
- Control flow blocks (`@if`, `@for`, `@switch`, `@let`), `inject()` rather than constructor parameters.
- Shared CSS goes in `src/styles.scss`; component styles have a 4 kB budget.
- Build every URL from the page `<base href>` (`DataService.url()`, `new URL(path, document.baseURI)`);
  the site is served from `/erml3-testbed/` on Pages.
- Read the dataset through `Dataset` (`get`, `linked`, `summary`, `using`) rather than scanning files.
- Show terms with `<app-term>`: it labels in the chosen language and draws test bed terms dashed.
- Tell GA and synthetic features apart with `provenanceOf(identifier)` (or `Summary.provenance`);
  read units with `Dataset.unit(href)` and external links with `Dataset.external`.
- Generic views (record, model, GML) must stay driven by `CLASSES`; don't special-case properties there.
- `erml-schema.ts` and `erml-gml.ts` must stay free of Angular and DOM imports (Node runs them).
- Prettier settings are in `ui/.prettierrc` (100 columns, single quotes).

### MapLibre

- The style is code (`map-style.ts`), built from `config.ts`; no external style JSON, no API keys.
- Colour is data-driven: `map-data.ts` writes a `colour` property per feature for the current
  colour-by mode, so the style needs no per-mode expressions.
- Query clicks with `queryRenderedFeatures`, then resolve the `id` property (the identifier) with
  `Dataset.get`; rendered properties are flattened and not a reliable source.
- Labels need glyphs: add PBF ranges to `ui/public/fonts/noto-sans-medium/` if a script is missing.

### Data tools (`tools/`)

- Node 22.18+ with no dependencies (type stripping imports the UI's `.ts` modules); Python 3.10+
  standard library only.
- The generator is seeded and deterministic: the same code gives byte-identical files.
- One feature (or concept) per line in the output, so diffs stay readable.

## Current Focus

The site is live on GitHub Pages. The current milestone adds real GA data: harvested, mapped and
shown with its provenance. Open items: check Pages compresses the larger dataset, and review the
mapping with GA (`docs/4-roadmap/current.md`); then the backlog.

## Commands

```bash
# UI
cd ui && npm ci                          # install
cd ui && npm start                       # dev server on :4200
cd ui && npx ng build                    # production build
cd ui && npx ng build --base-href /erml3-testbed/   # as GitHub Pages serves it

# Data
python3 tools/harvest_ga.py --cache .ga-cache   # refresh tools/ga/ from GA (network)
node tools/generate-data.mjs             # regenerate ui/public/data/
node tools/generate-data.mjs --check     # committed data equals a fresh run
node tools/check-data.mjs                # dataset rules
node tools/validate-gml.mjs              # XSD-validate every feature (needs xmllint, curl)
python3 tools/build_vocabularies.py --cache .vocab-cache   # rebuild vocabularies.json
python3 tools/build_vocabularies.py --check                # vocabularies equal a fresh build

# GeoServer + PostgreSQL services (see db/README.md)
.venv/bin/python tools/harvest_ga_wfs.py --refresh --postgres "postgresql://postgres@localhost/erml"
tools/run_geoserver.sh                   # GeoServer on :8088, reads Postgres (password from ~/.pgpass)
```

### GeoServer + PostgreSQL

A separate server side publishes GA's full EarthResource WFS content as ERML 3.0 WFS / WMS / WPS:
`tools/harvest_ga_wfs.py` (with `pg_load.py`, `common.py`, `cgi_vocab.py`, `synthesize.py`,
`erml_lite.py`, `geologic_setting.py`, `ga_plants_waste.py`, `ics_chart.py`) harvests into PostgreSQL / PostGIS (schemas `erml`, `erl`; tables in `db/schema.sql`);
`geoserver_data/` maps them with App-Schema; `geoserver/` builds the WAR with the
`erml:ResourceTotals` WPS process. Keep it: the static site does not depend on it, and it must not
depend on the static site. No passwords in the repository: GeoServer and the tools read `~/.pgpass`.
`tools/harvest_ga.py` (compilation → `tools/ga/`) and `tools/harvest_ga_wfs.py` (WFS → Postgres) are
different harvesters.

## Skills

| Skill | Use when |
|-------|----------|
| `erml-3` | Reasoning about ERML 3.0 classes, properties, vocabularies and GML encoding |
| `erml-data` | Changing the class table, the generator, the checks, GML validation or the vocabularies |
| `maplibre-map` | Adding layers, colour modes, icons, labels, click behaviour |
| `angular-ui` | Changing panels, overviews, charts, state or the dataset indexes |
| `document-writer` | Writing or updating anything in `docs/` |

## Important Principles

1. **The standard is the interface.** The data uses ERML element names and structure, and every
   feature writes to schema-valid ERML 3.0 GML. No convenience fields in the dataset.
2. **Vocabularies, not strings.** Every coded value is a resolvable concept URI, and the UI gets
   labels, hierarchy, ages and colours from the vocabulary, not from the data.
3. **Honest data.** A feature is GA data or synthetic, never both, and the UI tags it. GA features
   carry only GA values, cite the GA record and credit GA (CC BY 4.0); identifiers stay under
   `example.org`; test bed vocabularies are marked.
4. **No server for the site.** Anything the UI needs is a static file in the repository. (The
   GeoServer + PostgreSQL services are a separate, optional part.)
5. **Reproducible output.** Generator and vocabulary build are deterministic and checked in CI.

## Commit Conventions

Follow the existing history: imperative, sentence case, no prefix (for example "Add UI to ERML app").
Keep the subject under about 72 characters and explain the why in the body.

## Change Checklists

### Adding or filling an ERML property

1. Add it to its class in `CLASSES` (`erml-schema.ts`) in XSD order, with kind and cardinality.
2. Produce it in `tools/generate-data.mjs`; terms through the vocabulary helpers.
3. `node tools/generate-data.mjs && node tools/check-data.mjs && node tools/validate-gml.mjs`.
4. Check it in the UI: Full record, GML and the ERML model panel show it with no UI change.
5. Add it to a curated overview if it tells a story; update the coverage doc.

### Mapping a GA value

1. Add the mapping to the table in `tools/ga-features.mjs`; the target term must be in `vocabularies.json`.
2. `node tools/generate-data.mjs`: read the "GA values with no mapping" report it prints.
3. Run the checks; record the mapping in `data-sources.md` and any workaround in `known-issues.md`.

### Adding a vocabulary scheme

1. CGI scheme: add its file to `build_vocabularies.py`. No community scheme: add it to
   `tools/synthetic-vocabularies.json` and mark the property `synthetic` in the class table.
2. `python3 tools/build_vocabularies.py --cache .vocab-cache`, then regenerate the data.
3. Update `docs/2-specification/vocabularies.md`.

## Don't Forget

- Regenerate and commit `ui/public/data` with the change that caused it.
- Run the three checks (`check-data`, `generate-data --check`, `validate-gml`) before pushing.
- Update the `updated` date in any doc you change.
