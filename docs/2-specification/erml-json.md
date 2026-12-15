# ERML 3.0 JSON Encoding

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> How the dataset in `ui/public/data/` encodes ERML 3.0: one GeoJSON file per feature type,
> ERML element names as property names, typed values, and links by `gml:identifier`. The class
> table in `ui/src/app/erml-schema.ts` is the machine-readable form of this document.

---

## Files

| File | Feature type | Features (GA + synthetic) | Geometry |
|------|--------------|----------|----------|
| `mineral-occurrences.geojson` | `er:MineralOccurrence` | 1186 (978 + 208) | Point |
| `mines.geojson` | `er:Mine` | 488 (437 + 51) | Point |
| `mining-activities.geojson` | `er:MiningActivity` | 338 (295 + 43) | Point |
| `processing-plants.geojson` | `er:ProcessingPlant` | 64 (33 + 31) | Point |
| `processing-activities.geojson` | `er:ProcessingActivity` | 61 (30 + 31) | Point |
| `mineral-systems.geojson` | `er:MineralSystem` | 205 (184 + 21) | `null` |
| `geologic-units.json` | — | 734 units | the lexicon, below |
| `vocabularies.json` | — | 1575 concepts | see [vocabularies.md](vocabularies.md) |

Each file is a GeoJSON `FeatureCollection` with foreign members `featureType`, `name`,
`description` and `sources`. Coordinates are lon/lat (CRS84), written to GML as
`srsName="http://www.opengis.net/def/crs/OGC/1.3/CRS84"`. The generator writes one feature per
line, so a diff shows which features changed.

`sources` names where the collection's values come from, with licence and credit:

| `id` | Features | Identifiers | Licence |
|------|----------|-------------|---------|
| `ga` | Mapped from Geoscience Australia data ([data-sources.md](data-sources.md)) | `http://example.org/erml3-test/id/ga/<type>/<GA number>`, `gml:id` `ga.<type>.<GA number>` | CC BY 4.0, © Commonwealth of Australia (Geoscience Australia) |
| `synthetic` | Invented by the generator | `http://example.org/erml3-test/id/<type>/<number>` | CC0 1.0 |

A feature's provenance is read from its identifier (`provenanceOf` in `erml-schema.ts`); the two
are never mixed in one feature.

## Features

```json
{
  "type": "Feature",
  "id": "mine.200001",
  "featureType": "er:Mine",
  "geometry": { "type": "Point", "coordinates": [118.56347, -27.03733] },
  "properties": {
    "identifier": "http://example.org/erml3-test/id/mine/200001",
    "name": "Saltpan Valley Mine",
    "status": [{ "startDate": "2009-04-15", "status": { "href": "http://resource.geosciml.org/classifier/cgi/mine-status/care-and-maintenance", "title": "care and maintenance" } }],
    "relatedPlant": [{ "href": "http://example.org/erml3-test/id/processingplant/400001", "title": "Saltpan Valley CIL Plant" }]
  }
}
```

| Member | GML |
|--------|-----|
| `id` | `@gml:id` |
| `properties.identifier` | `gml:identifier` (codeSpace `http://www.ietf.org/rfc/rfc2616`) |
| `properties.name` | `gml:name` |
| `geometry` | the shape of the feature's `occurrence` (`gsmlb:MappedFeature` or `er:MiningFeatureOccurrence`) |
| other properties | ERML properties, by local name, in any order (the writer orders them by the XSD sequence) |

Properties with a maximum above 1 are always arrays. Nested objects follow the same rules; a nested
GML feature (Commodity, ExplorationActivity, GeologicEvent, OreMeasureObservation, MiningWaste,
Product, MappedFeature) has an `id`, and the writer generates `gml:id`s for the rest.

Any feature or object with a `gml:id` may have `description`, written as `gml:description` before
`gml:identifier`. GA features use it for the compilation's comments.

## Value kinds

| Kind | JSON | GML |
|------|------|-----|
| `term` | `{ "href", "title" }` | `xlink:href` + `xlink:title` on the property |
| `category` | `{ "href", "title" }` | `swe:Category` with `swe:identifier` and `swe:label` |
| `link` | `{ "href", "title" }` | association by `gml:identifier`; written inline where the class table says `inline` |
| `local` | `{ "href": "#id" }` or `"<identifier>#id"` | reference to an object by `gml:id`, in this or another feature |
| `quantity` | `{ "value", "uom" }` | `swe:Quantity` |
| `range` | `{ "min", "max", "uom" }` | `swe:QuantityRange` |
| `gsmlRange` | `{ "min", "max", "uom" }` | `gsmlb:GSML_QuantityRange` (adds `lowerValue`, `upperValue`) |
| `instant` | `"YYYY-MM-DD"` or `null` | `gml:TimeInstant`; `null` → `xsi:nil`, `nilReason="unknown"` |
| `period` | `{ "begin", "end" }` | `gml:TimePeriod`; `null` unknown, `"now"` ongoing |
| `citation` | `{ "title", "otherCitationDetails"?, "onlineResource"? }` | `cit:CI_Citation` with `cit:otherCitationDetails` and `cit:onlineResource/cit:CI_OnlineResource/cit:linkage` |
| `external` | `{ "href", "title" }` | `xlink:href` + `xlink:title`: a feature outside the dataset, such as a GA stratigraphic unit or an ASUD province |
| `object` | `{ ... }` | a nested object; where several classes are allowed, `"class"` names it |
| `null` on a `nillable` property | `null` | `xsi:nil="true"`, `nilReason="missing"` (`er:composition` when GA gives no host rock) |
| `string`, `boolean`, `integer` | JSON scalars | element text |

## Links

| Property | On | Points at | Inverse |
|----------|----|-----------|---------|
| `parent` / `child` | MineralOccurrence | MineralOccurrence | each other |
| `geneticDescription` | MineralOccurrence | MineralSystem | `resultantResource` |
| `resourceExtraction` | MineralOccurrence | MiningActivity | `deposit` |
| `relatedActivity` | Mine | MiningActivity | `associatedMine` |
| `relatedActivity` | ProcessingPlant | ProcessingActivity | `associatedPlant` |
| `relatedPlant` | Mine | ProcessingPlant | `relatedMine` |
| `relatedMine` | Mine | Mine | — |
| `commodityOfInterest` | CommodityMeasure | a `Commodity` by `gml:id` (`local`) | — |

Both directions are recorded, and `tools/check-data.mjs` checks they agree. Waste measures on
mining and processing activities point at the deposit's `er:Commodity` with
`"<identifier>#<gml:id>"`.

## Geologic units

ERML 3.0 gives a mineral occurrence no property for its host unit, so GA occurrences use
`gsmlb:relatedFeature` with the GeoSciML Extension's `gsmle:GeologicFeatureRelation`:

```json
"relatedFeature": [{
  "relatedFeature": { "href": "http://pid.geoscience.gov.au/geologicFeature/au/SU25744", "title": "Pillara Limestone" },
  "relationship": { "href": "http://example.org/erml3-test/vocab/geologic-relationship/hosted-by", "title": "hosted by" },
  "targetRole": { "href": "http://example.org/erml3-test/vocab/relation-role/host-unit", "title": "host unit" }
}]
```

| Target | URI |
|--------|-----|
| Stratigraphic unit | `http://pid.geoscience.gov.au/geologicFeature/au/SU<STRATNO>` (GA PID) |
| Geological province | `https://asud.ga.gov.au/search-stratigraphic-units/geological-province/<ENO>` (ASUD page) |

`geologic-units.json` describes every unit the data points at, keyed by its PID: name, ASUD
stratigraphic number, rank, description, lithology (with a CGI lithology URI), ICS ages and numeric
ages in Ma, parent units and state. The UI reads it for unit cards; it is not part of the GML.

## Checks

`node tools/check-data.mjs` enforces, for every feature:

| Rule | |
|------|---|
| Keys | every property is in the class table; required properties are present |
| Cardinality | arrays where the maximum is above 1, within min..max |
| Shapes | each value matches its kind |
| Identifiers | `gml:id` unique across the dataset (16888); identifiers under `IDENTIFIER_BASE` |
| Links | targets exist, have an allowed type, and record the inverse |
| Local references | resolve to an object of the right class (`commodityOfInterest` → Commodity) |
| Vocabularies | every CGI, ICS, GA and test bed URI is in `vocabularies.json`, and `title` equals its label |
| Units | every lexicon unit a feature points at is titled with its lexicon name |
| Sources | every collection names its sources with a licence; citations have a title |
| Nil | `null` only on `nillable` properties |
| Geometry | `null` exactly when the class has no `occurrence` property |

`node tools/validate-gml.mjs` then writes every feature as GML and validates it with `xmllint`
against ERML 3.0 plus the GeoSciML Extension schema.
