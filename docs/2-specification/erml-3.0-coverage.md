# ERML 3.0 Coverage

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> Which ERML 3.0 classes and properties the dataset fills, and how often, for the whole dataset and
> for the Geoscience Australia features alone. Counted from the class table
> (`ui/src/app/erml-schema.ts`) and the data; the whole-dataset numbers also appear in the UI's
> *ERML model* pane.

---

## Summary

| | All features | GA features |
|---|---|---|
| Features | 2342 | 1957 |
| Classes in the class table | 36, all populated | 29 populated |
| Properties in the class table | 172, of which 159 are filled at least once | 106 filled |
| Identified objects (`gml:id`) | 20661 | |
| Vocabulary terms used | 672, from 37 schemes | |

The class table lists the properties of each class in XSD sequence order, inherited ones first. It
covers the ERML 3.0 RC classes the dataset needs, plus the GeoSciML Basic (`gsmlb:MappedFeature`,
`gsmlb:GeologicEvent`, `gsmlb:RockMaterial`, orientations), GeoSciML Extension
(`gsmle:GeologicFeatureRelation`) and SWE Common types they use.

| Area | Classes |
|------|---------|
| Earth resources | MineralOccurrence, Commodity, EarthResourceMaterial, EarthResourceDimension, ExplorationActivity, MineralDepositModel, SupergeneProcess, MineralSystem |
| Resource estimates | OreMeasureObservation, Reserve, Resource, Endowment, TotalProduction, UNFCClassification, CommodityMeasure |
| Mining features | Mine, MineName, MineStatus, MiningActivity, MiningFeatureOccurrence, ProcessingPlant, ProcessingPlantName, ProcessingActivity, MinedMaterial, MiningWaste, MiningWasteMeasure, WasteDimension, Product, ProductCommodityMeasure |
| GeoSciML Basic | MappedFeature, GeologicEvent, NumericAgeRange, RockMaterial, GSML_LinearOrientation, GSML_PlanarOrientation |
| GeoSciML Extension | GeologicFeatureRelation (host units, associated igneous units, provinces) |

## Who fills what

The GA features carry only values GA publishes ([data-sources.md](data-sources.md)). The synthetic
features fill the rest of the model, so every class has instances. A dash in the GA column means GA
has no source for that property.

| | Properties |
|---|---|
| Only GA fills | `gsmlb:relatedFeature` (units and provinces), `er:sourceReference` on mining activities, processing activities and waste |
| Only the synthetic set fills | `er:dimension`, `er:shape`, both orientations, `er:explorationHistory`, `gsmlb:eventEnvironment`, `er:endUsePotential`, `er:cutOffGrade`, `er:includesReserves` / `er:includesResources`, supergene depth and material, `er:MineStatus/er:endDate`, `er:miningType`, `er:rawMaterial`, material proportions, `er:recovery`, waste material, impact and dimensions, `er:oreProcessed` and waste of processing activities |
| Only the synthetic set has instances of | ExplorationActivity, EarthResourceDimension, both orientations, TotalProduction, UNFCClassification, WasteDimension |

## Left empty

| Property | Why |
|----------|-----|
| `gsmle:sourceRole` | The target role says what the unit is; the occurrence's own role adds nothing |
| `gsmlb:descriptiveOrientation` | Numeric azimuth and dip are given instead |
| `er:dimension` on ore measures | Dimensions are given once on the occurrence |
| `er:proposedExtractionMethod` on resources, endowment, production and UNFC | Given on reserves only |
| `er:occurrence` on MiningWaste | The owning activity carries the location |
| `er:sourceReference` on Product | The activity that makes the product cites the source |

⚠️ marks properties whose values come from a test bed vocabulary ([vocabularies.md](vocabularies.md)).
"Filled" counts instances of the class that have the property; "nil" counts `er:composition`
written as `xsi:nil` because GA gives no host rock.

## Classes
### er:MineralOccurrence (1186; GA 978)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:observationMethod | category | 0..* | 1186 of 1186 | 978 of 978 |
| gsmlb:occurrence | MappedFeature | 0..* | 1186 of 1186 | 978 of 978 |
| gsmlb:purpose | string | 0..1 | 1186 of 1186 | 978 of 978 |
| gsmlb:relatedFeature | GeologicFeatureRelation | 0..* | 955 of 1186 | 955 of 978 |
| gsmlb:geologicHistory | GeologicEvent | 0..* | 1186 of 1186 | 978 of 978 |
| er:composition | EarthResourceMaterial | 1..* | 1186 of 1186 (8 nil) | 978 of 978 |
| er:dimension | EarthResourceDimension | 0..1 | 87 of 1186 | — |
| er:expression | category | 0..* | 1081 of 1186 | 895 of 978 |
| er:form | category | 0..* | 484 of 1186 | 362 of 978 |
| er:linearOrientation | GSML_LinearOrientation | 0..* | 20 of 1186 | — |
| er:planarOrientation | GSML_PlanarOrientation | 0..* | 66 of 1186 | — |
| er:shape | category | 0..* | 87 of 1186 | — |
| er:sourceReference | citation | 0..* | 1186 of 1186 | 978 of 978 |
| er:explorationHistory | ExplorationActivity | 0..* | 208 of 1186 | — |
| er:parent | link → er:MineralOccurrence | 0..1 | 93 of 1186 | 16 of 978 |
| er:child | link → er:MineralOccurrence | 0..* | 38 of 1186 | 16 of 978 |
| er:commodityDescription | Commodity | 1..* | 1186 of 1186 | 978 of 978 |
| er:type | term | 1..1 | 1186 of 1186 | 978 of 978 |
| er:geneticDescription | link → er:MineralSystem | 0..1 | 930 of 1186 | 794 of 978 |
| er:oreEstimate | OreMeasureObservation | 0..* | 921 of 1186 | 836 of 978 |
| er:resourceExtraction | link → er:MiningActivity | 0..* | 196 of 1186 | 153 of 978 |
| er:classification | MineralDepositModel | 0..1 | 1141 of 1186 | 973 of 978 |
| er:supergeneModification | SupergeneProcess | 0..* | 519 of 1186 | 487 of 978 |

### gsmlb:MappedFeature (1186; GA 978)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:observationMethod | category | 0..* | 752 of 1186 | 544 of 978 |
| gsmlb:positionalAccuracy | quantity | 0..1 | 996 of 1186 | 788 of 978 |
| gsmlb:mappingFrame | term | 0..1 | 1103 of 1186 | 895 of 978 |

### gsmle:GeologicFeatureRelation (3640; GA 3640)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:relatedFeature | external | 1..1 | 3640 of 3640 | 3640 of 3640 |
| gsmle:relationship ⚠️ | term | 0..1 | 3640 of 3640 | 3640 of 3640 |
| gsmle:sourceRole | term | 0..1 | — | — |
| gsmle:targetRole ⚠️ | term | 0..1 | 3373 of 3640 | 3373 of 3640 |

### gsmlb:GeologicEvent (2905; GA 2457)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:eventProcess | term | 0..* | 2038 of 2905 | 1590 of 2457 |
| gsmlb:numericAge | NumericAgeRange | 0..1 | 2757 of 2905 | 2309 of 2457 |
| gsmlb:olderNamedAge | term | 0..1 | 2757 of 2905 | 2309 of 2457 |
| gsmlb:youngerNamedAge | term | 0..1 | 2757 of 2905 | 2309 of 2457 |
| gsmlb:eventEnvironment | category | 0..* | 448 of 2905 | — |

### gsmlb:NumericAgeRange (2757; GA 2309)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:olderBoundDate | quantity | 0..1 | 2757 of 2757 | 2309 of 2309 |
| gsmlb:youngerBoundDate | quantity | 0..1 | 2757 of 2757 | 2309 of 2309 |

### er:EarthResourceMaterial (2429; GA 1946)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:earthResourceMaterialRole | term | 1..1 | 2429 of 2429 | 1946 of 1946 |
| er:material | RockMaterial | 1..1 | 2429 of 2429 | 1946 of 1946 |
| er:proportion | range | 0..1 | 231 of 2429 | — |

### gsmlb:RockMaterial (2667; GA 1961)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:lithology | term | 0..1 | 2313 of 2667 | 1607 of 1961 |

### er:Commodity (6195; GA 5861)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:commodity | term | 1..1 | 6195 of 6195 | 5861 of 5861 |
| er:commodityImportance ⚠️ | term | 0..1 | 5184 of 6195 | 4850 of 5861 |
| er:commodityRank | integer | 0..1 | 6195 of 6195 | 5861 of 5861 |
| er:endUsePotential | term | 0..* | 334 of 6195 | — |

### er:OreMeasureObservation (5517; GA 5330)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:classificationMethod | term | 1..1 | 5517 of 5517 | 5330 of 5330 |
| er:date | instant | 0..1 | 4780 of 5517 | 4593 of 5330 |
| er:oreAmount | Reserve / Resource / Endowment / TotalProduction / UNFCClassification | 1..* | 5517 of 5517 | 5330 of 5330 |
| er:sourceReference | citation | 0..* | 5517 of 5517 | 5330 of 5330 |

### er:Endowment (747; GA 737)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:ore | quantity | 1..1 | 747 of 747 | 737 of 737 |
| er:dimension | EarthResourceDimension | 0..1 | — | — |
| er:proposedExtractionMethod | category | 0..1 | — | — |
| er:measureDetails | CommodityMeasure | 1..* | 747 of 747 | 737 of 737 |
| er:includesReserves | boolean | 0..1 | 10 of 747 | — |
| er:includesResources | boolean | 0..1 | 10 of 747 | — |

### er:CommodityMeasure (26047; GA 24734)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:commodityAmount | quantity | 0..1 | 2901 of 26047 | 1768 of 24734 |
| er:cutOffGrade | quantity | 0..1 | 234 of 26047 | — |
| er:grade | quantity | 0..1 | 25636 of 26047 | 24373 of 24734 |
| er:commodityOfInterest | local | 1..1 | 26047 of 26047 | 24734 of 24734 |

### er:Resource (9672; GA 9242)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:ore | quantity | 1..1 | 9672 of 9672 | 9242 of 9242 |
| er:dimension | EarthResourceDimension | 0..1 | — | — |
| er:proposedExtractionMethod | category | 0..1 | — | — |
| er:measureDetails | CommodityMeasure | 1..* | 9672 of 9672 | 9242 of 9242 |
| er:category | term | 1..1 | 9672 of 9672 | 9242 of 9242 |
| er:includesReserves | boolean | 0..1 | 9672 of 9672 | 9242 of 9242 |

### er:MineralDepositModel (1141; GA 973)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:mineralDepositType ⚠️ | term | 0..* | 1141 of 1141 | 973 of 973 |

### er:Reserve (3166; GA 2918)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:ore | quantity | 1..1 | 3166 of 3166 | 2918 of 2918 |
| er:dimension | EarthResourceDimension | 0..1 | — | — |
| er:proposedExtractionMethod | category | 0..1 | 248 of 3166 | — |
| er:measureDetails | CommodityMeasure | 1..* | 3166 of 3166 | 2918 of 2918 |
| er:category | term | 1..1 | 3166 of 3166 | 2918 of 2918 |

### er:SupergeneProcess (531; GA 499)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:type | term | 1..1 | 531 of 531 | 499 of 499 |
| er:material | RockMaterial | 0..* | 32 of 531 | — |
| er:depth | range | 0..1 | 32 of 531 | — |

### er:ExplorationActivity (728; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:activityType | term | 1..1 | 728 of 728 |  |
| er:activityDuration | period | 1..1 | 728 of 728 |  |
| er:explorationResult | term | 0..* | 728 of 728 |  |
| er:sourceReference | citation | 0..* | 227 of 728 |  |

### er:EarthResourceDimension (87; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:area | gsmlRange | 0..1 | 87 of 87 |  |
| er:depth | gsmlRange | 0..1 | 87 of 87 |  |
| er:depthOfCover | gsmlRange | 0..1 | 33 of 87 |  |
| er:length | gsmlRange | 0..1 | 87 of 87 |  |
| er:width | gsmlRange | 0..1 | 87 of 87 |  |

### gsmlb:GSML_PlanarOrientation (66; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:determinationMethod | term | 0..1 | 66 of 66 |  |
| gsmlb:descriptiveOrientation | string | 0..1 | — |  |
| gsmlb:convention | term | 0..1 | 66 of 66 |  |
| gsmlb:azimuth | range | 0..1 | 66 of 66 |  |
| gsmlb:dip | range | 0..1 | 66 of 66 |  |
| gsmlb:polarity | term | 0..1 | 66 of 66 |  |

### er:TotalProduction (43; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:ore | quantity | 1..1 | 43 of 43 |  |
| er:dimension | EarthResourceDimension | 0..1 | — |  |
| er:proposedExtractionMethod | category | 0..1 | — |  |
| er:measureDetails | CommodityMeasure | 1..* | 43 of 43 |  |

### gsmlb:GSML_LinearOrientation (20; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| gsmlb:determinationMethod | term | 0..1 | 20 of 20 |  |
| gsmlb:descriptiveOrientation | string | 0..1 | 20 of 20 |  |
| gsmlb:plunge | range | 0..1 | 20 of 20 |  |
| gsmlb:trend | range | 0..1 | 20 of 20 |  |

### er:UNFCClassification (28; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:ore | quantity | 1..1 | 28 of 28 |  |
| er:dimension | EarthResourceDimension | 0..1 | — |  |
| er:proposedExtractionMethod | category | 0..1 | — |  |
| er:measureDetails | CommodityMeasure | 1..* | 28 of 28 |  |
| er:category | term | 1..1 | 28 of 28 |  |

### er:Mine (488; GA 437)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:occurrence | MiningFeatureOccurrence | 0..* | 488 of 488 | 437 of 437 |
| er:sourceReference | citation | 0..* | 488 of 488 | 437 of 437 |
| er:mineName | MineName | 1..* | 488 of 488 | 437 of 437 |
| er:status | MineStatus | 1..* | 488 of 488 | 437 of 437 |
| er:relatedMine | link → er:Mine | 0..* | 133 of 488 | 113 of 437 |
| er:relatedActivity | link → er:MiningActivity | 0..* | 195 of 488 | 153 of 437 |
| er:relatedPlant | link → er:ProcessingPlant | 0..* | 65 of 488 | 29 of 437 |

### er:MiningFeatureOccurrence (951; GA 795)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:observationMethod | category | 0..* | 575 of 951 | 419 of 795 |
| er:positionalAccuracy | quantity | 0..1 | 885 of 951 | 729 of 795 |

### er:MineName (542; GA 456)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:isPreferred | boolean | 1..1 | 542 of 542 | 456 of 456 |
| er:mineName | string | 1..1 | 542 of 542 | 456 of 456 |

### er:MineStatus (546; GA 437)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:startDate | instant | 1..1 | 546 of 546 (440 nil) | 437 of 437 |
| er:endDate | instant | 0..1 | 58 of 546 | — |
| er:status | term | 1..1 | 546 of 546 | 437 of 437 |

### er:MiningActivity (338; GA 295)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:occurrence | MiningFeatureOccurrence | 0..* | 338 of 338 | 295 of 295 |
| er:sourceReference | citation | 0..* | 295 of 338 | 295 of 295 |
| er:activityDuration | period | 1..1 | 338 of 338 | 295 of 295 |
| er:oreProcessed | quantity | 0..1 | 338 of 338 | 295 of 295 |
| er:producedWaste | MiningWaste | 0..* | 132 of 338 | 95 of 295 |
| er:producedMaterial | Product | 0..* | 338 of 338 | 295 of 295 |
| er:miningType | term | 0..* | 43 of 338 | — |
| er:rawMaterial | MinedMaterial | 0..* | 43 of 338 | — |
| er:associatedMine | link → er:Mine | 1..1 | 338 of 338 | 295 of 295 |
| er:deposit | link → er:MineralOccurrence | 1..1 | 338 of 338 | 295 of 295 |

### er:Product (428; GA 337)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:product ⚠️ | term | 1..1 | 428 of 428 | 337 of 337 |
| er:sourceReference | citation | 0..* | — | — |
| er:productMeasure | ProductCommodityMeasure | 0..* | 383 of 428 | 295 of 337 |
| er:production | quantity | 0..1 | 377 of 428 | 286 of 337 |
| er:recovery | quantity | 0..1 | 54 of 428 | — |

### er:ProductCommodityMeasure (383; GA 295)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:grade | quantity | 1..1 | 383 of 383 | 295 of 295 |
| er:sourceCommodity | term | 1..1 | 383 of 383 | 295 of 295 |

### er:MiningWaste (409; GA 341)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:occurrence | MiningFeatureOccurrence | 0..* | — | — |
| er:sourceReference | citation | 0..* | 341 of 409 | 341 of 341 |
| er:wasteType ⚠️ | term | 1..1 | 409 of 409 | 341 of 341 |
| er:material | RockMaterial | 0..* | 68 of 409 | — |
| er:environmentalImpact | term | 0..* | 68 of 409 | — |
| er:storageType | term | 0..* | 409 of 409 | 341 of 341 |
| er:miningWasteAmount | MiningWasteMeasure | 0..1 | 90 of 409 | 53 of 341 |

### er:MiningWasteMeasure (90; GA 53)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:miningWasteClassificationMethod | term | 1..1 | 90 of 90 | 53 of 53 |
| er:date | instant | 0..1 | 37 of 90 | — |
| er:sourceReference | citation | 0..* | 37 of 90 | — |
| er:waste | quantity | 1..1 | 90 of 90 | 53 of 53 |
| er:dimension | WasteDimension | 0..1 | 37 of 90 | — |
| er:measureDetails | CommodityMeasure | 1..* | 90 of 90 | 53 of 53 |
| er:proposedExtractionMethod | category | 0..1 | 5 of 90 | — |

### er:WasteDimension (37; GA 0)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:area | gsmlRange | 0..1 | 37 of 37 |  |
| er:volume | gsmlRange | 0..1 | 37 of 37 |  |
| er:density | gsmlRange | 0..1 | 37 of 37 |  |

### er:MinedMaterial (138; GA 15)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:material | RockMaterial | 1..1 | 138 of 138 | 15 of 15 |
| er:minedMaterialRole | term | 1..1 | 138 of 138 | 15 of 15 |
| er:proportion | range | 0..1 | 98 of 138 | — |

### er:ProcessingPlant (64; GA 33)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:occurrence | MiningFeatureOccurrence | 0..* | 64 of 64 | 33 of 33 |
| er:sourceReference | citation | 0..* | 64 of 64 | 33 of 33 |
| er:processingPlantName | ProcessingPlantName | 1..* | 64 of 64 | 33 of 33 |
| er:status | term | 1..* | 64 of 64 | 33 of 33 |
| er:relatedActivity | link → er:ProcessingActivity | 0..* | 61 of 64 | 30 of 33 |
| er:relatedMine | link → er:Mine | 1..* | 64 of 64 | 33 of 33 |

### er:ProcessingPlantName (81; GA 33)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:isPreferred | boolean | 1..1 | 81 of 81 | 33 of 33 |
| er:processingPlantName | string | 1..1 | 81 of 81 | 33 of 33 |

### er:ProcessingActivity (61; GA 30)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:occurrence | MiningFeatureOccurrence | 0..* | 61 of 61 | 30 of 30 |
| er:sourceReference | citation | 0..* | 30 of 61 | 30 of 30 |
| er:activityDuration | period | 1..1 | 61 of 61 | 30 of 30 |
| er:oreProcessed | quantity | 0..1 | 31 of 61 | — |
| er:producedWaste | MiningWaste | 0..* | 31 of 61 | — |
| er:producedMaterial | Product | 0..* | 61 of 61 | 30 of 30 |
| er:processingType | term | 0..* | 55 of 61 | 24 of 30 |
| er:associatedPlant | link → er:ProcessingPlant | 1..1 | 61 of 61 | 30 of 30 |
| er:feedMaterial | MinedMaterial | 0..* | 46 of 61 | 15 of 30 |

### er:MineralSystem (205; GA 184)
| Property | Kind | Card. | Filled | GA |
|---|---|---|---|---|
| er:associationType ⚠️ | category | 1..1 | 205 of 205 | 184 of 184 |
| er:resultantResource | link → er:MineralOccurrence | 0..* | 205 of 205 | 184 of 184 |
