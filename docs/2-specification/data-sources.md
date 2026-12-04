# Data Sources

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |
| **code** | `tools/harvest_ga.py`, `tools/ga-features.mjs`, `tools/generate-data.mjs` |

> Most features are real Geoscience Australia data mapped to ERML 3.0; a smaller synthetic set,
> invented by the generator, fills the properties GA has no source for. The two are never mixed in
> one feature. This page says where each value comes from and how to tell them apart.

---

## Summary

| Content | Source | Licence |
|---------|--------|---------|
| GA features: 978 occurrences, 437 mines, 295 mining activities, 33 plants, 30 processing activities, 184 mineral systems | Geoscience Australia, harvested into `tools/ga/` | CC BY 4.0, © Commonwealth of Australia (Geoscience Australia) |
| Geologic unit lexicon: 734 units | Australian Stratigraphic Units Database, via GA's stratunits WFS | CC BY 4.0, © Commonwealth of Australia (Geoscience Australia) |
| Synthetic features: 208 occurrences, 51 mines, 43 mining activities, 31 plants, 31 processing activities, 21 mineral systems | `tools/generate-data.mjs` (seed 20261203) | CC0 1.0, invented for the test bed |
| Vocabulary terms | CGI, EarthResourceML, ICS, GA ([vocabularies.md](vocabularies.md)) | CC BY 4.0 |
| Gap-filling terms | `tools/synthetic-vocabularies.json` | CC0 1.0 |
| Basemap | OpenStreetMap tiles | ODbL, © OpenStreetMap contributors |

## Telling them apart

| | GA features | Synthetic features |
|---|---|---|
| Identifier | `http://example.org/erml3-test/id/ga/<type>/<GA number>` | `http://example.org/erml3-test/id/<type>/<number>` |
| `gml:id` | `ga.mine.333287` | `mine.200001` |
| UI tag | GA data | synthetic |
| Citation | the GA record (`https://pid.geoscience.gov.au/id/feature/ga/er/...`) or dataset | none |
| Values | only what GA publishes; left out when GA has none, `xsi:nil` where ERML requires a value | every property the class table offers, at plausible rates |

The GA number is GA's ENO (entity number), so a GA feature can be traced to its GA record.
Identifiers stay under `example.org` because these are the test bed's records of GA features, not
GA's own.

## GA sources

`tools/harvest_ga.py` downloads these once into `tools/ga/` (committed, 13.1 MB) and writes
`tools/ga/manifest.json`. The generator reads only `tools/ga/`, so builds and CI need no network.

| Source | What it gives |
|--------|---------------|
| *Geological setting, age and endowment of major Australian mineral deposits - a compilation (2024 update)*, [eCat 149917](https://pid.geoscience.gov.au/dataset/ga/149917), Appendices A to D (xlsx) | 1094 deposits: location, host and associated igneous units with ASUD numbers, mineralising events with ages and confidence, alteration, commodity classes, endowment, deposit classification, comments and references; provinces; the classification; minerals |
| [eCat 145716](https://pid.geoscience.gov.au/dataset/ga/145716) | The first edition of the compilation, superseded by 149917; not used |
| GA earth resource WFS, ERML 2.0 (`er:MineralOccurrence`, `er:Mine`, `er:MiningActivity`, `er:Commodity`) | Occurrence type, expression, form, location method and accuracy; mines, names, statuses and related mines; mining activities with dates, ore processed and production |
| `ama:ReservesAndResources` | Statements of reserves and resources: every statement on the deposits and their zones (4,659), so the [resource analysis](../3-features/resource-analysis.md) has each deposit's history |
| `ama:MineralDepositTemporalControls` | Metallogenic events (the mineral systems), provinces, unit links and citations per deposit |
| `ama:ProcessingPlants` | Plants with status, owners, processing types, feed and products |
| `ama:MineWaste` | Waste sites with type, storage, amount and contained commodity |
| GA stratunits WFS (`stratunit:StratigraphicUnit`) | The unit lexicon: name, rank, description, lithology, ages, parents |

A deposit enters the dataset when the compilation gives it an ENO (1029 of 1094) and at least one
commodity (51 have none); 895 of them are also in GA's ERML 2.0 service, which adds type, expression
and form. Every other source is kept only where it joins to these deposits.

## How GA values map to ERML 3.0

| ERML 3.0 | GA source |
|----------|-----------|
| `er:MineralOccurrence` name, location | compilation; location method and accuracy from the ERML 2.0 service |
| `gml:description` | compilation comments |
| `er:type`, `er:expression`, `er:form` | ERML 2.0 service (CGI terms already); `er:type` is deposit when the service has no record |
| `er:classification/er:mineralDepositType` | compilation deposit environment › group › type ([vocabularies.md](vocabularies.md)) |
| `er:commodityDescription` | compilation commodity classes → `er:commodityImportance`, ranked in that order; then GA's ERML 2.0 commodity list |
| `gsmlb:geologicHistory` | the host unit's ASUD age, then each compilation event: numeric age, ICS units, timing and contribution in the description, event process from the deposit environment |
| `er:composition` | host rocks (unit, age, lithology text; CGI lithology from ASUD) and proximal and regional alteration; `xsi:nil` when GA lists none |
| `gsmlb:relatedFeature` | host units and associated igneous units (by ASUD number), provinces from the temporal controls |
| `er:oreEstimate` | endowment from the compilation; statements from `ama:ReservesAndResources` with their code, categories, tonnage and grades |
| `er:supergeneModification` | later events in the supergene, laterite and clay groups |
| `er:geneticDescription` ⇄ `er:MineralSystem` | the principal metallogenic event of `ama:MineralDepositTemporalControls` |
| `er:parent` / `er:child` | ERML 2.0 occurrence hierarchy, where both are in the dataset |
| `er:sourceReference` | the compilation (with its appendix), the GA record, and the deposit's references with DOIs |
| `er:Mine` | ERML 2.0 mine: names, statuses, related mines |
| `er:MiningActivity` | ERML 2.0 mining activity: dates, ore processed, production; waste from `ama:MineWaste` on the mine's latest activity |
| `er:ProcessingPlant`, `er:ProcessingActivity` | `ama:ProcessingPlants`: status, processing types, feed, products |

Where a GA string becomes a vocabulary term, the table is in `tools/ga-features.mjs`:

| Table | From | To |
|-------|------|----|
| `COMMODITY` | element symbols, oxides and names | CGI commodity code |
| `IMPORTANCE` | the compilation's four commodity classes | test bed commodity importance |
| `ENVIRONMENT_PROCESS`, `GROUP_PROCESS` | deposit environments and groups | CGI event process |
| `igneousRole` | timing of an associated igneous rock | test bed relation role |
| `CLASSIFICATION_METHOD`, `CATEGORIES` | reporting code and estimate fields | CGI classification method, reserve and resource categories |
| `WASTE_TYPE`, `WASTE_STORAGE` | GA waste type and storage | test bed waste type, CGI waste storage |
| `PLANT_STATUS`, `PROCESSING`, `PRODUCT` | plant status, processing types, products | CGI mine status and processing activity, test bed product |

The generator prints any GA value with no mapping. Today that is the commodities xenotime (no CGI
term other than a gemstone) and `H`, and the features left out because what they point at is not in the dataset (21 mining
activities, 4 plants). Workarounds are listed in [known-issues.md](../5-technical/known-issues.md).

## How the synthetic set is made

| Step | What it does |
|------|--------------|
| Profiles | 14 deposit profiles (orogenic gold, komatiite nickel, BIF iron, LCT pegmatite, porphyry Cu-Au, IOCG, CD Zn-Pb, Broken Hill type, VHMS, unconformity U, sedimentary Mn, lateritic bauxite, heavy mineral sands, coal measures), each with commodities, host and ore lithologies, alteration, mining and processing methods, form and shape; each maps to a type of the GA classification, except coal measures, which it lacks |
| Provinces | 21 boxes across Australia, each with a profile, structural strike, and host, ore and supergene ages, processes and environments |
| Occurrences | Projects with child deposits, then standalone deposits, prospects and occurrences; ages are drawn inside the province's window and named with the finest ICS unit |
| Estimates | JORC or NI 43-101 statements over several years, UNFC classifications for some, endowment and total production for mined deposits |
| Mineral systems | One per province, linked both ways to its resources |
| Mines and activities | Status histories, mining activities with mined material, products and waste with contained metal pointing back at the deposit's commodity |
| Plants | For operating, care-and-maintenance and closed mines, sometimes shared with a nearby mine; processing activities with process flows, feed, products, recovery and tailings |

Every term goes through `term(href)`, which throws if the URI is not in `vocabularies.json`.
Synthetic identifiers start at 100001 (occurrences), 200001 (mines), 300001 (mining activities),
400001 (plants), 500001 (processing activities) and 600001 (mineral systems); nested objects extend
their owner's `gml:id` (`commodity.100005.1.gold`, `oremeasureobservation.100005.2025`).

## Harvesting and regenerating

```bash
python3 tools/harvest_ga.py --cache .ga-cache   # refresh tools/ga/ from GA (network; review the diff)
node tools/generate-data.mjs           # writes ui/public/data/*.geojson and geologic-units.json
node tools/check-data.mjs              # must pass
node tools/generate-data.mjs --check   # CI: fails if the committed files differ
```

Harvesting needs `services.ga.gov.au`, `pid.geoscience.gov.au`, `ecat.ga.gov.au` and
`d28rz98at9flks.cloudfront.net` (the eCat file store).
