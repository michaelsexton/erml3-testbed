---
name: erml-data
description: >-
  Change the ERML 3.0 dataset and the tools that make and check it: the class table
  (erml-schema.ts), the GA harvest and mapping (harvest_ga.py, ga-features.mjs), the seeded
  synthetic generator, check-data, XSD validation of the written GML, and the vocabulary build from
  pinned CGI, ICS and GA sources. Use when adding or filling an ERML property, mapping a GA value
  or layer, changing the synthetic set, adding a vocabulary scheme, or fixing a failing data check
  in CI.
---

# ERML Data

The dataset in `ui/public/data/` is generated and checked by the tools below, all driven by the
class table in `ui/src/app/erml-schema.ts`. It holds two kinds of feature, never mixed: Geoscience
Australia features (identifiers under `.../id/ga/`, real values only) and synthetic features
(invented, filling what GA lacks). Nothing in `ui/public/data/` or `tools/ga/` is hand-edited.

## When to Use

- Adding a property to the class table or filling an empty one
- Mapping another GA value, field or layer to ERML 3.0
- Changing how many synthetic features there are, where they are, or what they contain
- Adding a CGI scheme, a GA scheme or a test bed scheme
- A CI step fails: `check-data`, `generate-data --check`, `build_vocabularies --check`, `validate-gml`

## Quick Reference

| Tool | Reads | Writes |
|------|-------|--------|
| `tools/harvest_ga.py` (by hand, network) | GA eCat 149917 xlsx, GA earth resource and stratunits WFS | `tools/ga/*.json`, `tools/ga/manifest.json` (committed) |
| `tools/build_vocabularies.py` | CGI SKOS RDF/XML (`ERML_FILES`, `CGI_FILES` at `GA_COMMIT`), ICS `chart.vocpub.ttl` at `ICS_COMMIT`, `tools/synthetic-vocabularies.json`, `tools/ga/` (deposit classification, location method) | `ui/public/data/vocabularies.json` |
| `tools/generate-data.mjs` | `vocabularies.json`, the class table, `tools/ga/` through `tools/ga-features.mjs` | the six `*.geojson` files and `geologic-units.json` |
| `tools/check-data.mjs` | dataset, vocabularies, lexicon, class table | report; exit 1 on any error |
| `tools/validate-gml.mjs` | dataset, `erml-gml.ts`, `ui/public/schemas/erml-3.0/`, GeoSciML Extension, schema cache | report; exit 1 on any invalid document |

`tools/ga-features.mjs` (`buildGaFeatures()`):

| Section | Holds |
|---------|-------|
| tables at the top | `COMMODITY`, `IMPORTANCE`, `ENVIRONMENT_PROCESS`, `CLASSIFICATION_METHOD`, `CATEGORIES`, `WASTE_TYPE`, `PLANT_STATUS`, `PROCESSING`, `PRODUCT`: GA strings → vocabulary terms |
| mineral occurrences | compilation rows → location, related units and provinces, geologic history, composition, commodities, endowment, statements, sources |
| mineral systems | GA metallogenic events (`ama:MineralDepositTemporalControls`) |
| mines, mining activities, waste | GA ERML 2.0 records; `ama:MineWaste` on the mine's latest activity |
| processing plants and activities | `ama:ProcessingPlants` |
| lexicon | the ASUD units the features point at |

Synthetic generator (`tools/generate-data.mjs`, sections marked `// ----`):

| Section | Holds |
|---------|-------|
| deterministic randomness | `mulberry32(SEED)`, `between`, `pick`, `chance`, `weighted` |
| vocabularies | `term(href)` (throws if not in `vocabularies.json`), `cgi(scheme, slug)`, `syn(scheme, slug)`, `unitAt(ma, rank)` for ICS units |
| commodities and deposit styles | `COMMODITIES`, `PROFILES` (per deposit model), `GA_TYPE` (model → GA deposit type), `PROVINCES` |
| mineral occurrences, systems, mines, plants | `makeOccurrence()`, `makeMine()`, plants and activities |
| output | GA features then synthetic, one feature per line, sorted, written or compared (`--check`) |

## Rules

1. Never hand-edit `ui/public/data/` or `tools/ga/`. Change a tool and regenerate (or re-harvest).
2. Never invent a CGI or ICS URI; `term()` refuses anything not in `vocabularies.json`. If no
   community scheme exists, add one to `synthetic-vocabularies.json` and mark the property
   `synthetic: true` in the class table.
3. Never put an invented value on a GA feature. No GA value: leave the property out, or `null`
   where the class table marks it `nillable` (written `xsi:nil`, `nilReason="missing"`).
4. Properties go into `CLASSES` in XSD order; the GML writer follows the table, and `xmllint`
   rejects out-of-order elements.
5. Record both directions of every link (`reverse` in the class table); `check-data` enforces it.
6. Keep the run deterministic: all randomness through `rand()`, no `Date.now()`, no unordered
   iteration over `Set`s built from random input. `tools/ga/` is sorted by the harvester.
7. Ages: numeric bounds in Ma plus the ICS units that contain them (`unitAt`). Keep older ≥ younger.
8. Identifiers: synthetic `IDENTIFIER_BASE + <type>/<number>`; GA `GA_IDENTIFIER_BASE + <type>/<ENO>`
   with `gml:id` `ga.<type>.<ENO>`. `gml:id` unique across the dataset.
9. `erml-schema.ts` and `erml-gml.ts` stay free of Angular and DOM (Node imports them).

## Workflow

```bash
# after changing the class table, the GA mapping or the synthetic generator
node tools/generate-data.mjs                      # read the "GA values with no mapping" report
node tools/check-data.mjs
node tools/validate-gml.mjs                       # --limit 5 for a quick pass; --out DIR keeps the XML

# after changing vocabulary sources, test bed schemes or the GA classification
python3 tools/build_vocabularies.py --cache .vocab-cache
node tools/generate-data.mjs                      # titles come from the vocabularies

# to refresh the GA sources (review the tools/ga diff before committing)
python3 tools/harvest_ga.py --cache .ga-cache
```

Then open the UI (`cd ui && npm start`): the Full record tab and the ERML model panel show new
properties with no UI change. Update `docs/2-specification/erml-3.0-coverage.md`, and for GA
mappings `data-sources.md` and `docs/5-technical/known-issues.md`.

## Failing checks

| Step | Usual cause |
|------|-------------|
| `check-data`: unknown key | Property missing from `CLASSES`, or misspelt in a builder |
| `check-data`: title differs | Label changed upstream, or a unit's title differs from the lexicon; rebuild vocabularies, then regenerate |
| `check-data`: no inverse | A link added on one side only |
| `check-data`: null | `null` on a property that is not `nillable` |
| `generate-data --check` | A builder changed without regenerating, or non-determinism |
| `build_vocabularies --check` | Script, pins, `synthetic-vocabularies.json` or `tools/ga/` changed without a rebuild; rebuild and commit `vocabularies.json` |
| `validate-gml` | Element order (class table out of XSD order), missing mandatory property, wrong kind, Extension schema not fetched |

## Loading Files

| File | When to read |
|------|--------------|
| `docs/5-technical/data-tools.md` | Tool options, the model-change and GA-mapping procedures |
| `docs/2-specification/erml-json.md` | Value kinds, links, sources, the lexicon and the rules `check-data` enforces |
| `docs/2-specification/vocabularies.md` | Sources, pins, GA and test bed schemes |
| `docs/2-specification/data-sources.md` | GA sources and how they map; how the synthetic set is made |
| `docs/5-technical/known-issues.md` | Workarounds in the GA mapping |
| `.claude/skills/erml-3/SKILL.md` | Where a value belongs in ERML 3.0 |
