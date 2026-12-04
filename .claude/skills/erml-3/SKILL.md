---
name: erml-3
description: >-
  EarthResourceML 3.0 (RC) classes, properties, vocabularies and encodings as used by this test bed.
  Use when reasoning about what an ERML 3.0 feature can contain, choosing where a new value belongs,
  reading or writing the ERML JSON or er:/gsmlb:/swe: GML, interpreting ore estimates (Reserve,
  Resource, CommodityMeasure), linking features along the value chain, or picking a vocabulary.
---

# ERML 3.0

EarthResourceML 3.0 describes the mineral value chain: mineral systems, occurrences and their
geology, commodities and ore estimates, mines, mining and processing activities, plants, products
and waste. This test bed populates every feature type in an ERML JSON encoding, mostly with
Geoscience Australia data mapped to ERML 3.0 and partly with a synthetic set, and writes ERML 3.0
GML from it.

## When to Use

- Deciding which ERML class or property a value belongs to
- Reading or writing a feature in `ui/public/data/*.geojson`, or its GML
- Adding a property to the class table, the generator or a UI overview
- Explaining ore estimates (observation → ore amount → commodity measures)
- Choosing a vocabulary scheme for a coded property

## Quick Reference

| Prefix | Namespace |
|--------|-----------|
| `er` | `http://xmlns.earthresourceml.org/EarthResource/3.0` |
| `gsmlb` | `http://www.opengis.net/gsml/4.1/GeoSciML-Basic` |
| `gsmle` | `http://www.opengis.net/gsml/4.1/GeoSciML-Extension` (host units: `gsmle:GeologicFeatureRelation`) |
| `gml` | `http://www.opengis.net/gml/3.2` |
| `swe` | `http://www.opengis.net/swe/2.0` |
| `cit` / `gco` | `http://standards.iso.org/iso/19115/-3/cit/1.0` / `.../gco/1.0` |
| `xlink` | `http://www.w3.org/1999/xlink` |

Feature types and the links of the value chain (both directions recorded):

| From | Property | To | Inverse |
|------|----------|----|---------|
| `er:MineralSystem` | `resultantResource` | `er:MineralOccurrence` | `geneticDescription` |
| `er:MineralOccurrence` | `parent` / `child` | `er:MineralOccurrence` | each other |
| `er:MineralOccurrence` | `resourceExtraction` | `er:MiningActivity` | `deposit` |
| `er:Mine` | `relatedActivity` | `er:MiningActivity` | `associatedMine` |
| `er:Mine` | `relatedPlant` | `er:ProcessingPlant` | `relatedMine` |
| `er:ProcessingPlant` | `relatedActivity` | `er:ProcessingActivity` | `associatedPlant` |

Core shape of an occurrence:

```
er:MineralOccurrence
├── gml:identifier, gml:name, gsmlb:occurrence/gsmlb:MappedFeature (location)
├── gsmlb:geologicHistory/gsmlb:GeologicEvent         ages as Ma + ICS named ages
├── er:composition/er:EarthResourceMaterial [1..*]    host rock, ore, alteration product
├── er:dimension, er:planarOrientation, er:linearOrientation
├── er:explorationHistory/er:ExplorationActivity
├── er:commodityDescription/er:Commodity [1..*]       commodity, rank, importance, end use
├── er:type                                           project, deposit, prospect, occurrence
├── er:oreEstimate/er:OreMeasureObservation
│   └── er:oreAmount/(Reserve | Resource | Endowment | TotalProduction | UNFCClassification)
│       ├── er:ore, er:category
│       └── er:measureDetails/er:CommodityMeasure     grade, commodityAmount, commodityOfInterest → #Commodity
├── er:classification/er:MineralDepositModel          deposit type, mineral system type
└── er:supergeneModification/er:SupergeneProcess
```

Rules of thumb:

1. Coded values are vocabulary URIs: `term` → `xlink:href` + `xlink:title`; `category` →
   `swe:Category`. Never invent a CGI or ICS URI; check `ui/public/data/vocabularies.json`.
2. Quantities are `swe:Quantity` (`{ value, uom }`); ranges `swe:QuantityRange` or
   `gsmlb:GSML_QuantityRange`.
3. Features link by `gml:identifier`, both directions recorded.
4. `er:commodityOfInterest` points at an `er:Commodity` by `gml:id` (`#id`, or `<identifier>#id`
   across features).
5. Geologic ages: numeric bounds in Ma plus the ICS units that contain them.
6. Mandatory but unknown: `null` in JSON → `xsi:nil="true" nilReason="unknown"`.

## Loading Files

| File | When to read |
|------|--------------|
| `references/encoding.md` | One feature in JSON and GML side by side; terms, ages, estimates, links, nils |
| `references/schema.md` | How the 35 classes nest; abstract classes; using the class table in code |
| `ui/src/app/erml-schema.ts` | The class table: every property in XSD order with kind and cardinality (authoritative for this repo) |
| `docs/2-specification/erml-3.0-coverage.md` | How often the dataset fills each property; what is left empty |
| `docs/2-specification/erml-json.md` | The JSON encoding rules and checks |
| `docs/2-specification/vocabularies.md` | Schemes, sources and the test bed vocabularies |
| `ui/public/schemas/erml-3.0/earthresourceml.xsd` | The ERML 3.0 RC schema (definitions and annotations) |
