# ERML 3.0 Encoding in This Test Bed

The same feature in both encodings: the ERML JSON in `ui/public/data/`, and the GML that
`ui/src/app/erml-gml.ts` writes from it. Excerpts are from `mineraloccurrence.100448` (Stockyard
Spring). Full rules: `docs/2-specification/erml-json.md`.

## Feature skeleton

```json
{
  "type": "Feature", "id": "mineraloccurrence.100448", "featureType": "er:MineralOccurrence",
  "geometry": { "type": "Point", "coordinates": [150.73972, -32.61785] },
  "properties": {
    "identifier": "http://example.org/erml3-test/id/mineraloccurrence/100448",
    "name": "Stockyard Spring",
    "observationMethod": [{ "href": ".../featureobservationmethod/outcrop_observation", "title": "outcrop observation" }],
    "occurrence": [{ "observationMethod": [...], "positionalAccuracy": { "value": 5, "uom": "m" }, "mappingFrame": {...} }],
    "type": { "href": "http://resource.geosciml.org/classifier/cgi/mineral-occurrence-type/occurrence", "title": "occurrence" }
  }
}
```

```xml
<er:MineralOccurrence gml:id="mineraloccurrence.100448">
  <gml:identifier codeSpace="http://www.ietf.org/rfc/rfc2616">http://example.org/erml3-test/id/mineraloccurrence/100448</gml:identifier>
  <gml:name>Stockyard Spring</gml:name>
  <gsmlb:observationMethod><swe:Category><swe:identifier>…/outcrop_observation</swe:identifier><swe:label>outcrop observation</swe:label></swe:Category></gsmlb:observationMethod>
  <gsmlb:occurrence>
    <gsmlb:MappedFeature gml:id="mappedfeature.100448">
      …
      <gsmlb:specification xlink:href="http://example.org/erml3-test/id/mineraloccurrence/100448" xlink:title="Stockyard Spring"/>
      <gsmlb:shape>
        <gml:Point gml:id="mappedfeature.100448.shape" srsName="http://www.opengis.net/def/crs/OGC/1.3/CRS84" srsDimension="2">
          <gml:pos>150.73972 -32.61785</gml:pos>
        </gml:Point>
      </gsmlb:shape>
    </gsmlb:MappedFeature>
  </gsmlb:occurrence>
  <gsmlb:purpose>instance</gsmlb:purpose>
  …
</er:MineralOccurrence>
```

- `gml:id` is `<type>.<number>`; nested ids extend it (`commodity.100448.1.black-coal`). Objects the
  JSON gives no `id` get one from the writer.
- `gml:identifier` is `http://example.org/erml3-test/id/<type>/<number>`.
- The writer adds what the JSON doesn't repeat: `gsmlb:specification` (the owning feature) and
  `gsmlb:shape` (from the GeoJSON geometry, CRS84 lon/lat), and `gsmlb:purpose` where required.
- Properties are written in class-table order, which is XSD order, whatever the JSON order.

## Terms and categories

| JSON | Kind | GML |
|------|------|-----|
| `"type": { "href", "title" }` | `term` | `<er:type xlink:href="…" xlink:title="occurrence"/>` |
| `"expression": [{ "href", "title" }]` | `category` | `<er:expression><swe:Category><swe:identifier>…</swe:identifier><swe:label>…</swe:label></swe:Category></er:expression>` |

The `title` is the vocabulary's English label (`check-data.mjs` enforces it). The UI ignores it and
labels from `vocabularies.json` in the chosen language.

| Property | Scheme |
|----------|--------|
| `er:MineralOccurrence/er:type` | `cgi/mineral-occurrence-type` |
| `er:Commodity/er:commodity` | `cgi/commodity-code` |
| `er:Commodity/er:commodityImportance` | test bed `commodity-importance` |
| `er:MineStatus/er:status` | `cgi/mine-status` |
| `er:Reserve/er:category`, `er:Resource/er:category` | `cgi/reserve-assessment-category`, `cgi/resource-assessment-category` |
| `er:OreMeasureObservation/er:classificationMethod` | `cgi/classification-method-used` |
| `gsmlb:GeologicEvent/gsmlb:olderNamedAge`, `youngerNamedAge` | `ics/ischart` |
| `gsmlb:GeologicEvent/gsmlb:eventProcess`, `eventEnvironment` | `cgi/eventprocess`, `cgi/eventenvironment` |
| `gsmlb:RockMaterial/gsmlb:lithology` | `cgi/lithology` |
| `er:MineralDepositModel/er:mineralDepositType` | GA `deposit-classification` (environment › group › type; URIs under `example.org`) |
| `gsmle:GeologicFeatureRelation/gsmle:relationship`, `targetRole` | test bed `geologic-relationship`, `relation-role` |
| `gsmlb:MappedFeature/gsmlb:observationMethod` (GA locations) | GA `LocationMethod` |

The model panel in the UI lists the schemes used by every property (`Dataset.propTerms`).

## Geologic history on the ICS chart

```json
{ "id": "geologicevent.100448.2", "name": "Mineralisation",
  "eventProcess": [{ "href": ".../eventprocess/organic_accumulation", "title": "organic accumulation" }],
  "numericAge": { "olderBoundDate": { "value": 254, "uom": "Ma" }, "youngerBoundDate": { "value": 253, "uom": "Ma" } },
  "olderNamedAge": { "href": "http://resource.geosciml.org/classifier/ics/ischart/Changhsingian", "title": "Changhsingian" },
  "youngerNamedAge": { "href": "http://resource.geosciml.org/classifier/ics/ischart/Changhsingian", "title": "Changhsingian" } }
```

Named ages are the ICS units that contain the numeric bounds; the generator picks them with
`unitAt(ma, rank)`. The UI dates a deposit by its mineralising event (`mineralisation()` in
`erml-view.ts`): GA's primary event (description starting "Primary event"), else the synthetic
event named "Mineralisation".

## Host units and provinces (GA features)

ERML 3.0 has no host-unit property, so GA occurrences use `gsmlb:relatedFeature` →
`gsmle:GeologicFeatureRelation` (GeoSciML 4.1 Extension). The target is an `external` value: a GA
stratigraphic unit PID (`http://pid.geoscience.gov.au/geologicFeature/au/SU<STRATNO>`) or an ASUD
province page. `ui/public/data/geologic-units.json` describes each unit for the UI; it is not GML.

```json
{ "relatedFeature": { "href": "http://pid.geoscience.gov.au/geologicFeature/au/SU25744", "title": "Pillara Limestone" },
  "relationship": { "href": ".../geologic-relationship/hosted-by", "title": "hosted by" },
  "targetRole": { "href": ".../relation-role/host-unit", "title": "host unit" } }
```

Written as `<gsmlb:relatedFeature><gsmle:GeologicFeatureRelation gml:id="…">` with
`gsmlb:relatedFeature xlink:href` (by reference), `gsmle:relationship` and `gsmle:targetRole`.

## Commodities and ore estimates

```json
"commodityDescription": [{ "id": "commodity.100448.1.black-coal", "commodity": {...}, "commodityRank": 1, ... }],
"oreEstimate": [{
  "id": "oremeasureobservation.100448.production1",
  "classificationMethod": { "href": ".../classification-method-used/non-compliant-resource-estimate", "title": "..." },
  "date": "1920-12-31",
  "oreAmount": [{
    "class": "TotalProduction",
    "ore": { "value": 0.805, "uom": "Mt" },
    "measureDetails": [{ "commodityAmount": { "value": 0.805, "uom": "Mt" },
                         "commodityOfInterest": { "href": "#commodity.100448.1.black-coal", "title": "black coal" } }]
  }]
}]
```

```xml
<er:oreAmount>
  <er:TotalProduction>
    <er:ore><swe:Quantity><swe:uom code="Mt"/><swe:value>0.805</swe:value></swe:Quantity></er:ore>
    <er:measureDetails>
      <er:CommodityMeasure>
        <er:commodityAmount><swe:Quantity><swe:uom code="Mt"/><swe:value>0.805</swe:value></swe:Quantity></er:commodityAmount>
        <er:commodityOfInterest xlink:href="#commodity.100448.1.black-coal" xlink:title="black coal"/>
      </er:CommodityMeasure>
    </er:measureDetails>
  </er:TotalProduction>
</er:oreAmount>
```

- `oreAmount` allows several classes (Reserve, Resource, Endowment, TotalProduction,
  UNFCClassification), so each value names its `class`.
- `commodityOfInterest` is a `local` reference to an `er:Commodity` by `gml:id`. Waste measures on
  activities point at the deposit's commodity across features: `"<identifier>#<gml:id>"`.
- "First commodity" is the `er:Commodity` with the lowest `er:commodityRank`.

## Links between features

```json
"resourceExtraction": [{ "href": "http://example.org/erml3-test/id/miningactivity/300096", "title": "Underground mining of …" }]
```

```xml
<er:resourceExtraction xlink:href="http://example.org/erml3-test/id/miningactivity/300096" xlink:title="Underground mining of …"/>
```

Links point at `gml:identifier`. Both directions are recorded (`resourceExtraction` ↔ `deposit`,
`relatedActivity` ↔ `associatedMine`, …); `check-data.mjs` checks they agree. A property marked
`inline` in the class table is written as the nested feature when the dataset can resolve it.

## Nil and unknown values

| Case | JSON | GML |
|------|------|-----|
| Optional value absent | key omitted | element omitted |
| Mandatory date unknown | `null` (`instant`) | `xsi:nil="true" nilReason="unknown"` |
| Period still running | `"end": "now"` | `gml:endPosition indeterminatePosition="now"` |
| Period end unknown | `"end": null` | `gml:endPosition indeterminatePosition="unknown"` |
