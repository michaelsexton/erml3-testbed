# ERML 3.0 Class Map

How the 35 classes in the class table (`ui/src/app/erml-schema.ts`) nest, generated from it. `→`
is a nested object (by value), `⇢` a link to another feature by `gml:identifier`. `[min..max]` is the
XSD cardinality. Scalar, term and quantity properties are left out; the per-class tables with fill
counts are in `docs/2-specification/erml-3.0-coverage.md`.

The `er:OreMeasure` subclasses under `er:oreAmount` share `er:dimension` and `er:measureDetails`.

```
er:MineralOccurrence
    gsmlb:occurrence [0..*] → gsmlb:MappedFeature
    gsmlb:geologicHistory [0..*] → gsmlb:GeologicEvent
        gsmlb:numericAge [0..1] → gsmlb:NumericAgeRange
    er:composition [1..*] → er:EarthResourceMaterial
        er:material [1..1] → gsmlb:RockMaterial
    er:dimension [0..1] → er:EarthResourceDimension
    er:linearOrientation [0..*] → gsmlb:GSML_LinearOrientation
    er:planarOrientation [0..*] → gsmlb:GSML_PlanarOrientation
    er:explorationHistory [0..*] → er:ExplorationActivity
    er:parent [0..1] ⇢ er:MineralOccurrence
    er:child [0..*] ⇢ er:MineralOccurrence
    er:commodityDescription [1..*] → er:Commodity
    er:geneticDescription [0..1] ⇢ er:MineralSystem
    er:oreEstimate [0..*] → er:OreMeasureObservation
        er:oreAmount [1..*] → er:Reserve | er:Resource | er:Endowment | er:TotalProduction | er:UNFCClassification
            er:dimension [0..1] → er:EarthResourceDimension
            er:measureDetails [1..*] → er:CommodityMeasure
    er:resourceExtraction [0..*] ⇢ er:MiningActivity
    er:classification [0..1] → er:MineralDepositModel
    er:supergeneModification [0..*] → er:SupergeneProcess
        er:material [0..*] → gsmlb:RockMaterial

er:Mine
    er:occurrence [0..*] → er:MiningFeatureOccurrence
    er:mineName [1..*] → er:MineName
    er:status [1..*] → er:MineStatus
    er:relatedMine [0..*] ⇢ er:Mine
    er:relatedActivity [0..*] ⇢ er:MiningActivity
    er:relatedPlant [0..*] ⇢ er:ProcessingPlant

er:MiningActivity
    er:occurrence [0..*] → er:MiningFeatureOccurrence
    er:producedWaste [0..*] → er:MiningWaste
        er:occurrence [0..*] → er:MiningFeatureOccurrence
        er:material [0..*] → gsmlb:RockMaterial
        er:miningWasteAmount [0..1] → er:MiningWasteMeasure
            er:dimension [0..1] → er:WasteDimension
            er:measureDetails [1..*] → er:CommodityMeasure
    er:producedMaterial [0..*] → er:Product
        er:productMeasure [0..*] → er:ProductCommodityMeasure
    er:rawMaterial [0..*] → er:MinedMaterial
        er:material [1..1] → gsmlb:RockMaterial
    er:associatedMine [1..1] ⇢ er:Mine
    er:deposit [1..1] ⇢ er:MineralOccurrence

er:ProcessingPlant
    er:occurrence [0..*] → er:MiningFeatureOccurrence
    er:processingPlantName [1..*] → er:ProcessingPlantName
    er:relatedActivity [0..*] ⇢ er:ProcessingActivity
    er:relatedMine [1..*] ⇢ er:Mine

er:ProcessingActivity
    er:occurrence [0..*] → er:MiningFeatureOccurrence
    er:producedWaste [0..*] → er:MiningWaste
        er:occurrence [0..*] → er:MiningFeatureOccurrence
        er:material [0..*] → gsmlb:RockMaterial
        er:miningWasteAmount [0..1] → er:MiningWasteMeasure
            er:dimension [0..1] → er:WasteDimension
            er:measureDetails [1..*] → er:CommodityMeasure
    er:producedMaterial [0..*] → er:Product
        er:productMeasure [0..*] → er:ProductCommodityMeasure
    er:associatedPlant [1..1] ⇢ er:ProcessingPlant
    er:feedMaterial [0..*] → er:MinedMaterial
        er:material [1..1] → gsmlb:RockMaterial

er:MineralSystem
    er:resultantResource [0..*] ⇢ er:MineralOccurrence
```

## Abstract classes folded into the table

| Abstract class | Properties | Concrete classes |
|----------------|------------|------------------|
| `gsmlb:GeologicFeature` | `observationMethod`, `purpose`, `occurrence`, `geologicHistory` | MineralOccurrence (through `er:EarthResource`) |
| `er:EarthResource` | `composition`, `dimension`, `expression`, `form`, orientations, `shape`, `sourceReference`, `explorationHistory`, `parent`, `child`, `commodityDescription` | MineralOccurrence |
| `er:MiningFeature` | `occurrence`, `sourceReference` | Mine, MiningActivity, ProcessingPlant, ProcessingActivity, MiningWaste |
| `er:ProductionActivity` | `activityDuration`, `oreProcessed`, `producedWaste`, `producedMaterial` | MiningActivity, ProcessingActivity |
| `er:OreMeasure` | `ore`, `dimension`, `proposedExtractionMethod`, `measureDetails` | Reserve, Resource, Endowment, TotalProduction, UNFCClassification |

## Using the class table in code

```ts
import { CLASSES, classOf } from './erml-schema';

const def = classOf('er:Mine');                    // ClassDef
for (const p of def.props) console.log(p.ns, p.key, p.kind, p.min, p.max, p.classes ?? p.targets ?? '');
```

Node 22.18+ imports it directly (`tools/check-data.mjs`). Modules that import other UI modules
without an extension, such as `erml-gml.ts` or `dataset.ts`, need the resolve hook in
`tools/ts-resolve.mjs` registered first (`tools/validate-gml.mjs`).
