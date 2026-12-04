# Vocabularies

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> Every coded value in the dataset is a vocabulary URI. `ui/public/data/vocabularies.json` carries
> the labels, definitions, hierarchy and ICS ages and colours of every concept in the schemes the data
> uses, built from pinned upstream sources by `tools/build_vocabularies.py`.

---

## Sources

| Source | URIs | Pinned at | Licence |
|--------|------|-----------|---------|
| CGI and EarthResourceML vocabularies (SKOS RDF/XML) | `http://resource.geosciml.org/classifier/cgi/<scheme>/<slug>` | GeoscienceAustralia/geosciml.org `a023e01` | CC BY 4.0 |
| International Chronostratigraphic Chart (SKOS Turtle, VocPub profile) | `http://resource.geosciml.org/classifier/ics/ischart/<Unit>` | i-c-stratigraphy/chart `6c565a0` | CC BY 4.0 |
| GA deposit classification (eCat 149917, Appendices A and C) | `http://example.org/erml3-test/vocab/deposit-classification/<n>-<slug>` | `tools/ga/classification.json`, `tools/ga/deposits.json` | CC BY 4.0, © Commonwealth of Australia (Geoscience Australia) |
| GA location method | `https://pid.geoscience.gov.au/def/voc/ga/LocationMethod/<term>` | labels from the GA ERML 2.0 service, in `tools/ga/` | CC BY 4.0, © Commonwealth of Australia (Geoscience Australia) |
| Test bed vocabularies | `http://example.org/erml3-test/vocab/<scheme>/<slug>` | `tools/synthetic-vocabularies.json` | CC0 1.0 |

The CGI files come from the repository behind `resource.geosciml.org`; the ICS chart from the
Commission's own repository, whose URIs are mapped to the CGI ones (ICS concepts keep a
`skos:exactMatch` to `https://data.stratigraphy.org/data/gts/<Unit>`).

## What is used

| | |
|---|---|
| Schemes | 37 (28 CGI/ERML, the ICS chart, 2 GA, 6 test bed) |
| Concepts | 1575 (178 ICS units, 217 deposit classes) |
| Terms used by the data | 672 |
| ICS label languages | en, de, es, fr, it, ja, ko, nl, pl, pt-br, ru, zh |

Test bed schemes exist only where ERML 3.0 has a property and no community vocabulary:

| Scheme | Used by |
|--------|---------|
| commodity-importance (the compilation's four commodity classes) | `er:commodityImportance` |
| geologic-relationship (hosted by, associated with, located in) | `gsmle:GeologicFeatureRelation/gsmle:relationship` |
| relation-role (host unit, province, igneous units by timing) | `gsmle:GeologicFeatureRelation/gsmle:targetRole` |
| mineral-system-association | `er:associationType` |
| waste-type (includes GA's waste types) | `er:wasteType` |
| product (includes GA's plant products) | `er:Product/er:product` |

## GA schemes

| Scheme | Used by | Notes |
|--------|---------|-------|
| deposit-classification | `er:MineralDepositModel/er:mineralDepositType` | GA's 12 deposit environments, their groups and types (`skos:broader` environment › group › type). The classes are GA's; the URIs are minted by the test bed, because GA does not publish the classification as a vocabulary. Types that appear in Appendix A but not in Appendix C are added under their group. |
| LocationMethod | `gsmlb:observationMethod` on GA locations | GA's own URIs. `vocabs.ga.gov.au` was not reachable when building, so labels come from the `xlink:title`s of GA's ERML 2.0 service and the concepts have no definitions. |

The UI draws the chips of every `example.org` term with a dashed border; the vocabulary pane names
the scheme as a test bed vocabulary, or, for the deposit classification, as GA classes with test bed
URIs.

## File format

One JSON object, one source, scheme or concept per line so diffs stay readable.

```json
{
  "description": "...",
  "sources": [{ "id": "ics", "title": "...", "publisher": "...", "url": "...", "retrieved": "...", "licence": "CC BY 4.0" }],
  "schemes": { "<scheme URI>": { "title": "...", "source": "ics", "concepts": 178 } },
  "concepts": {
    "http://resource.geosciml.org/classifier/ics/ischart/Neoarchean": {
      "label": "Neoarchean", "scheme": "...", "definition": "...", "broader": ["...Archean"],
      "exactMatch": "https://data.stratigraphy.org/data/gts/Neoarchean",
      "rank": "Era", "begin": 2800, "end": 2500, "color": "#F99BC1", "order": 172,
      "labels": { "en": "Neoarchean", "de": "Neoarchaikum", "ja": "新太古界／代 （新始生界／代）" }
    }
  }
}
```

| Member | Meaning |
|--------|---------|
| `label` | `skos:prefLabel` (English); the data's `title` must equal it |
| `broader` | `skos:broader` within the scheme; the UI's filters include narrower concepts |
| `begin`, `end`, `beginError`, `endError` | ICS boundary ages in Ma |
| `rank`, `color`, `order` | ICS rank, official chart colour, chart order |
| `labels` | ICS labels by language (prefLabel, else altLabel) |

## Rebuilding

```bash
python3 tools/build_vocabularies.py --cache .vocab-cache    # writes ui/public/data/vocabularies.json
python3 tools/build_vocabularies.py --check                 # CI: fails if the file is stale
```

To use a new CGI scheme, add its file name to `ERML_FILES` or `CGI_FILES`; to move to a newer
upstream, change `GA_COMMIT` or `ICS_COMMIT`. The GA schemes are rebuilt from `tools/ga/`, so a
re-harvest (`tools/harvest_ga.py`) can change them. Then run `node tools/check-data.mjs`: labels that
changed upstream show up as title mismatches.
