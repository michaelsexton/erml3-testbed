# ERML 3.0 Test Bed

> EarthResourceML 3.0 in practice: real Geoscience Australia data and a synthetic set that fills the
> rest of the model, joined to the CGI vocabularies, the ICS chart and the Australian Stratigraphic
> Units Database, presented by a static MapLibre site with no server.

The test bed shows what a reader can do with data that follows the EarthResourceML 3.0 release
candidate. Most features are Geoscience Australia's: 978 deposits from its national compilation
(eCat 149917) with their mines, mining activities, processing plants, waste and metallogenic
events, mapped to ERML 3.0, and their host units linked to GA's stratigraphic unit PIDs. A smaller
synthetic set fills every property GA has no source for, so the whole value chain and the whole
model can be seen. Every coded value is a vocabulary URI. The site reads it straight from this repository, labels it in twelve languages from
the vocabularies, places it on the ICS chart, and writes schema-valid ERML 3.0 GML for any feature.

**Live site:** <https://koalageo.github.io/erml3-testbed/> (deployed from `main`; see
[deployment](docs/5-technical/deployment.md)).

## Quick Start

```bash
cd ui && npm ci && npm start          # http://localhost:4200
```

No server, database or API key is needed: the data is in `ui/public/data`. (The optional GeoServer +
PostgreSQL services are described [below](#geoserver--postgresql-services).)

## What It Shows

| | |
|---|---|
| **Map** | Occurrences, mines, processing plants, mineral-system footprints, value-chain links and strike/dip symbols; colour by commodity, ICS age, GA deposit environment or occurrence type |
| **Provenance** | Every feature tagged GA data or synthetic, with a source filter, "Real data only", the GA credit and a link to the GA record |
| **SKOS filters** | Pick "precious metal" and get gold, silver and the platinum group; pick "Archean" and get every Neoarchean deposit; mines and plants follow their deposits |
| **ICS chart strip** | Eons, eras and periods in the official colours, a histogram of mineralisation ages, labels in 12 languages; click a unit to filter |
| **Feature overview** | GA descriptions, host and associated units with their ASUD entry, geologic history on the time scale, resource and reserve estimates by category, mine status timeline, orientation compass, process flow, products, waste and linked sources |
| **Full record** | Every ERML property of the feature in schema order, and the ones it leaves empty |
| **Resource analysis** | Resource and reserve totals by year for a deposit and its descendants, or for everything on the map, computed in the browser from `er:oreEstimate` (ported from upstream's WPS process) |
| **Linked data** | The value chain around a feature as a graph, with the ERML association properties |
| **GML and JSON** | The ERML 3.0 GML document for any feature (validated against the XSDs in CI), and its JSON |
| **ERML model** | All 36 classes and their properties, with how often the dataset fills each and which vocabularies they use |
| **Vocabularies** | 672 terms from 37 schemes: definitions, hierarchy, ICS ages, links to the source, and where each term is used |

## Project Structure

```
erml3-testbed/
├── tools/                  # GA harvest, generator, checks, GML validation, vocabulary build (Node, Python stdlib)
│   └── ga/                 # the harvested GA sources (committed)
├── ui/                     # Angular 22 + MapLibre GL JS site
│   ├── src/app/            # class table, GML writer, dataset indexes, components
│   └── public/
│       ├── data/           # the dataset and vocabularies (generated; committed)
│       └── schemas/        # ERML 3.0 RC XSD
├── docs/                   # project documentation
├── db/                     # PostgreSQL tables for the GeoServer services
├── geoserver/               # GeoServer WAR build with the erml:ResourceTotals WPS process
├── geoserver_data/          # GeoServer data directory (App-Schema on PostGIS)
└── .claude/skills/         # agent skills for working on this repo
```

## How It Works

```
 CGI SKOS vocabularies ─┐
 ICS chart (Turtle) ────┼─▶ build_vocabularies.py ─▶ vocabularies.json ─┐
 test bed schemes ──────┤                                              │
 GA compilation, WFS, ──┴─▶ harvest_ga.py ─▶ tools/ga/ ─┐               ├─▶ Angular + MapLibre ─▶ GitHub Pages
 ASUD                                                   ▼               │     (GML written in the browser)
 erml-schema.ts (class table) ─▶ generate-data.mjs ─▶ *.geojson ────────┘
                                  check-data.mjs, validate-gml.mjs (CI)
```

1. **Vocabularies.** CGI and ERML SKOS schemes and the ICS chart are read from pinned commits of
   their source repositories; GA's deposit classification and small test bed schemes fill the gaps.
2. **Data.** GA's compilation and services are harvested once into `tools/ga/`. The generator maps
   them to ERML 3.0, adds a seeded synthetic set, and writes the six feature types as GeoJSON whose
   properties use ERML element names, guided by the class table in `ui/src/app/erml-schema.ts`.
3. **Checks.** CI checks every property against the class table and vocabularies, confirms the data
   matches a fresh run, and validates every feature as ERML 3.0 GML with xmllint.
4. **Present.** The UI loads the files, indexes links and term usage, and draws everything in the
   browser. GitHub Pages hosts it.

## Commands

```bash
# UI
cd ui && npm start                       # dev server on :4200
cd ui && npx ng build                    # production build → ui/dist/erml-testbed/browser

# Data
python3 tools/harvest_ga.py --cache .ga-cache   # refresh the GA sources (network)
node tools/generate-data.mjs             # regenerate the dataset
node tools/check-data.mjs                # dataset rules
node tools/validate-gml.mjs              # validate every feature as ERML 3.0 GML (xmllint)
python3 tools/build_vocabularies.py --cache .vocab-cache   # rebuild the vocabularies
```

## GeoServer + PostgreSQL Services

Alongside the static site, the repository keeps a server side that publishes the full GA
EarthResource WFS content (about 13,400 occurrences, 2,000 mines and 12,000 dated estimates) as
ERML 3.0 web services:

```
 GA EarthResource WFS ─▶ harvest_ga_wfs.py ─▶ PostgreSQL / PostGIS ─▶ GeoServer App-Schema ─▶ WFS / WMS (ERML 3.0 GML)
                          (pg_load.py)         schemas erml, erl          + erml:ResourceTotals WPS
```

| Path | What |
|------|------|
| `tools/harvest_ga_wfs.py`, `tools/pg_load.py` (+ `common.py`, `cgi_vocab.py`, `synthesize.py`, `erml_lite.py`, `geologic_setting.py`, `ga_plants_waste.py`, `ics_chart.py`) | Harvest GA's WFS (features, reserves, geological setting and temporal controls, processing plants, mine waste and its geochemistry) and the stratigraphic units it names, map them to the tables of `db/schema.sql`, load them into PostgreSQL |
| `db/` | Table definitions and [how to harvest and connect](db/README.md) |
| `geoserver_data/` | GeoServer data directory: App-Schema mappings on PostGIS, ERML-Lite layers, styles |
| `geoserver/` | Maven WAR build with the `erml:ResourceTotals` WPS process |

```bash
uv venv .venv && uv pip install --python .venv/bin/python -r tools/requirements.txt
.venv/bin/python tools/harvest_ga_wfs.py --refresh --postgres "postgresql://postgres@localhost/erml"
tools/run_geoserver.sh                   # http://localhost:8088/geoserver (password from ~/.pgpass)
```

The static site does not use these services; they are the live ERML 3.0 endpoints of the same
model over the larger WFS dataset.

## Documentation

Start at [docs/README.md](docs/README.md). The encoding is
[docs/2-specification/erml-json.md](docs/2-specification/erml-json.md), and which parts of ERML 3.0
are populated is [docs/2-specification/erml-3.0-coverage.md](docs/2-specification/erml-3.0-coverage.md).

## Data

| Content | Source and licence |
|---------|--------------------|
| GA features and the unit lexicon | © Commonwealth of Australia (Geoscience Australia), CC BY 4.0: *Geological setting, age and endowment of major Australian mineral deposits - a compilation (2024 update)* ([eCat 149917](https://pid.geoscience.gov.au/dataset/ga/149917)), GA's earth resource and stratigraphic unit web services |
| Synthetic features | Invented by `tools/generate-data.mjs`; names, places and figures describe no real deposit or mine |
| Vocabularies | CGI and EarthResourceML vocabularies (CGI, CC BY 4.0), the International Chronostratigraphic Chart (ICS, CC BY 4.0), GA's deposit classification and location method (CC BY 4.0) |

GA features carry only values GA publishes and cite the GA record they come from. All identifiers
are minted under `http://example.org/erml3-test/id/` (GA features under `.../id/ga/`), because they
are the test bed's records, not GA's. See [data sources](docs/2-specification/data-sources.md).
