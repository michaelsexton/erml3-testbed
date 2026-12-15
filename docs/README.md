# ERML 3.0 Test Bed Documentation

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> How real Geoscience Australia data and a synthetic set, mapped to EarthResourceML 3.0 and joined to
> the CGI vocabularies and the ICS chart, are encoded, checked and presented by a static MapLibre site.

---

## Quick Links

| I want to... | Go to |
|--------------|-------|
| Understand why this exists | [1-vision/purpose.md](1-vision/purpose.md) |
| See which parts of ERML 3.0 are populated | [2-specification/erml-3.0-coverage.md](2-specification/erml-3.0-coverage.md) |
| Read or write the JSON encoding | [2-specification/erml-json.md](2-specification/erml-json.md) |
| Know which vocabularies are used and where they come from | [2-specification/vocabularies.md](2-specification/vocabularies.md) |
| Know where the GA data comes from and how the synthetic set is made | [2-specification/data-sources.md](2-specification/data-sources.md) |
| See what the UI does | [3-features/README.md](3-features/README.md) |
| Run the UI locally | [5-technical/local-development.md](5-technical/local-development.md) |
| Change the model or the data | [5-technical/data-tools.md](5-technical/data-tools.md) |
| Deploy to GitHub Pages | [5-technical/deployment.md](5-technical/deployment.md) |
| Check a known gap or limit | [5-technical/known-issues.md](5-technical/known-issues.md) |
| See what is next | [4-roadmap/current.md](4-roadmap/current.md) |

---

## Project Status

```
ERML 3.0 JSON encoding + class table   ████████████████████  36 classes, 172 properties
GA data (compilation, ERML 2.0, ASUD)  ████████████████░░░░  1957 features, 106 properties filled
Synthetic set                          ███████████████████░  fills the rest: 159 of 172 properties
Vocabularies (CGI, ICS, GA, test bed)  ████████████████████  672 terms used from 37 schemes
GML writer + XSD validation in CI      ████████████████████  2342 documents valid
Showcase UI                            ████████████████████  map, ICS strip, record, graph, units, provenance
GitHub Pages deployment                ████████████████████  live from main
```

---

## Feature Map

```
┌──────────────────────────────────── ERML 3.0 Test Bed ────────────────────────────────────┐
│                                                                                           │
│  SOURCES (pinned)            BUILD (tools/, CI)              PRESENT (GitHub Pages)       │
│  ┌──────────────────┐       ┌────────────────────────┐      ┌──────────────────────────┐  │
│  │ GA compilation,  │──────▶│ tools/ga/ (harvested)  │      │ GA / synthetic tags,     │  │
│  │ WFS, ASUD        │       │ ga-features.mjs        │      │   units, GA credit       │  │
│  │ CGI SKOS vocabs  │──────▶│ build_vocabularies.py  │      │ Map: 6 types, colour by, │  │
│  │ ICS chart (TTL)  │──────▶│   vocabularies.json    │─────▶│   SKOS filters, links    │  │
│  │ Test bed schemes │──────▶│                        │      │ ICS strip, 12 languages  │  │
│  └──────────────────┘       │ generate-data.mjs      │      │ Overview, full record,   │  │
│  ┌──────────────────┐       │   6 × GeoJSON (ERML)   │─────▶│   linked data, GML, JSON │  │
│  │ erml-schema.ts   │──────▶│ check-data.mjs         │      │ ERML model explorer      │  │
│  │  (class table)   │       │ validate-gml.mjs (XSD) │      │ Vocabulary browser       │  │
│  └──────────────────┘       └────────────────────────┘      └──────────────────────────┘  │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## Documentation Structure

| Section | Purpose | Key documents |
|---------|---------|---------------|
| [1-vision](1-vision/) | Why, for whom, principles | `purpose.md`, `principles.md` |
| [2-specification](2-specification/) | The model, the encoding, the vocabularies, the data | `erml-3.0-coverage.md`, `erml-json.md`, `vocabularies.md`, `data-sources.md` |
| [3-features](3-features/) | What the UI does | `README.md`, one file per feature |
| [4-roadmap](4-roadmap/) | What is next | `current.md`, `backlog.md` |
| [5-technical](5-technical/) | How it is built and run | `architecture.md`, `local-development.md`, `data-tools.md`, `deployment.md`, `known-issues.md` |

---

## Key Concepts

| Concept | Meaning here |
|---------|--------------|
| **ERML 3.0** | EarthResourceML 3.0 release candidate, the CGI-IUGS standard for mineral occurrences, mines, mining and processing (namespace `http://xmlns.earthresourceml.org/EarthResource/3.0`, prefix `er`) |
| **Class table** | `CLASSES` in `ui/src/app/erml-schema.ts`: every class and property in XSD order with its value kind. The checks, the GML writer, the record view and the model explorer all read it |
| **ERML JSON** | GeoJSON features whose `properties` use ERML element names; one file per feature type in `ui/public/data/` |
| **Term** | A reference to a SKOS concept by URI, with a label for readers (`{ "href", "title" }`) |
| **ICS chart** | The International Chronostratigraphic Chart as SKOS, giving ages, colours and labels in 12 languages to every geologic event |
| **Value chain** | Mineral system → occurrence → mine → mining activity → processing activity → plant, linked both ways by ERML association properties |
| **GA data** | Features mapped from Geoscience Australia sources, identifiers under `.../id/ga/`, carrying only values GA publishes; CC BY 4.0 |
| **Synthetic** | Features invented by the generator to fill what GA leaves empty; tagged in the UI and never mixed with GA values in one feature |
| **Lexicon** | `geologic-units.json`: the ASUD stratigraphic units the GA features point at, for unit cards in the UI |

---

## Technology Stack

| Layer | Technology |
|-------|------------|
| Standard | ERML 3.0 RC, GeoSciML Basic and Extension 4.1, SWE Common 2.0, GML 3.2, ISO 19115-3 citations |
| Data | Geoscience Australia: eCat 149917 compilation, earth resource and stratigraphic unit WFS |
| Vocabularies | CGI and ERML SKOS (geosciml.org), ICS chart (i-c-stratigraphy/chart, pinned commit), GA classification and location method, test bed schemes |
| Data tools | Node 22.18+ (no dependencies), Python 3 standard library, xmllint |
| UI | Angular 22 (standalone, zoneless, signals), TypeScript 6 |
| Map | MapLibre GL JS 6, OpenStreetMap raster tiles, self-hosted Noto Sans glyphs |
| Hosting | GitHub Pages via GitHub Actions |

---

## Getting Started

```bash
cd ui && npm ci && npm start             # UI on :4200 with the committed dataset
node tools/check-data.mjs                # dataset checks
```

Then read [5-technical/local-development.md](5-technical/local-development.md).
