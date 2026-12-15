# Data Tools

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> The tools that harvest, make and check the dataset. All but the harvester run in CI; none has
> dependencies beyond Node 22.18+, Python 3.10+, curl and xmllint.

---

## Summary

| Tool | Does | CI step |
|------|------|---------|
| `tools/harvest_ga.py` | Downloads the GA compilation (eCat 149917) and WFS layers into `tools/ga/` (committed) | by hand |
| `tools/build_vocabularies.py` | Builds `vocabularies.json` from pinned CGI and ICS sources, `synthetic-vocabularies.json` and the GA classification in `tools/ga/` | `--check` |
| `tools/generate-data.mjs` | Writes the six GeoJSON files and `geologic-units.json`: GA features (built by `tools/ga-features.mjs` from `tools/ga/`) then the seeded synthetic set; deterministic | `--check` |
| `tools/check-data.mjs` | Checks the data against the class table and the vocabularies | always |
| `tools/validate-gml.mjs` | Writes every feature as GML with the UI's writer and validates it against the ERML 3.0 XSDs | always |

## Order

```bash
python3 tools/harvest_ga.py --cache .ga-cache              # only to refresh the GA sources
python3 tools/build_vocabularies.py --cache .vocab-cache   # only when sources or schemes change
node tools/generate-data.mjs                               # after changing the generator or the class table
node tools/check-data.mjs
node tools/validate-gml.mjs
```

## Changing the GA mapping

1. Edit `tools/ga-features.mjs`. String-to-term mappings are tables at the top (`COMMODITY`,
   `PLANT_STATUS`, `WASTE_TYPE`, ...); every target must be in `vocabularies.json`.
2. Run the generator. It prints every GA value with no mapping and every feature it leaves out;
   read that list after any change.
3. Never fill a GA feature with an invented value: leave the property out, or use `null` where the
   class table marks it `nillable`.
4. Record new workarounds in [known-issues.md](known-issues.md) and the mapping in
   [data-sources.md](../2-specification/data-sources.md).

## Changing the model

1. Add or change the property in `CLASSES` in `ui/src/app/erml-schema.ts`, in its XSD position.
2. Produce it in `tools/generate-data.mjs` (terms through `term()`, `cgi()` or `syn()`).
3. If it needs a new CGI scheme, add the file to `build_vocabularies.py` and rebuild; if no scheme
   exists, add one to `synthetic-vocabularies.json` and mark the property `synthetic: true`.
4. Run the four tools. The record view, model explorer and GML view pick it up without UI changes;
   curated sections need `overviews.ts`.
5. Update [erml-3.0-coverage.md](../2-specification/erml-3.0-coverage.md) and, if the encoding
   changed, [erml-json.md](../2-specification/erml-json.md).

## validate-gml.mjs

| Option | Default | |
|--------|---------|---|
| `--cache DIR` | `.cache/schemas` | Imported OGC and ISO schemas and the GeoSciML Extension (78 files), fetched once |
| `--out DIR` | temporary | Keep the GML documents |
| `--limit N` | all | First N features per type |

Schemas come from `schemas.opengis.net`, `schemas.isotc211.org` and `www.w3.org`, or GitHub mirrors
when those hosts are unreachable; an XML catalog then lets `xmllint --nonet` run offline. A wrapper
schema (`erml-gsmle.xsd` in the cache) imports ERML 3.0 and the GeoSciML Extension, so documents
with `gsmle:GeologicFeatureRelation` validate.

## generate-data.mjs

| Option | |
|--------|---|
| (none) | Write `ui/public/data/*.geojson` and `geologic-units.json` |
| `--check` | Exit 1 if a fresh run differs from the committed files |

The generator reads `vocabularies.json`, so a term that is not published stops the run. It writes
one feature per line.

## harvest_ga.py

| Option | |
|--------|---|
| `--cache DIR` | Keep downloads in DIR and reuse them |
| `--raw-only` | Download and report counts only |

It keeps only records that join to the compilation's deposits, trims each to the fields the
generator reads, and writes `tools/ga/*.json` sorted, one record per line, with
`tools/ga/manifest.json` naming the sources, licence and harvest date. It needs
`services.ga.gov.au`, `pid.geoscience.gov.au`, `ecat.ga.gov.au` and `d28rz98at9flks.cloudfront.net`.
