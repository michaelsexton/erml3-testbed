-- EarthResourceML 3.0 (RC) source schema for GeoServer App-Schema.
--
-- Stored as a GeoPackage (SQLite) so GeoServer's `geopkg` DataStore can read the
-- geometry columns directly; App-Schema mapping files point at this file.
--
-- Conventions
--   * one table per ERML/GeoSciML feature or data type that App-Schema will
--     feature-chain; multi-valued properties live in child tables with an FK.
--   * `id` is the gml:id; `identifier` is the gml:identifier URI.
--   * vocabulary-valued properties are *_uri + *_label pairs (xlink:href + xlink:title,
--     or swe:Category identifier + label). NULL *_uri -> the mapping emits an OGC nil.
--     URIs are CGI concepts (checked by tools/cgi_vocab.py --check), OGC nil URIs,
--     GA vocabulary URIs, or placeholders under http://example.org/erml3-test/def/
--     for 3.0 code lists that have no published CGI scheme yet.
--   * provenance:
--       data_origin       row-level: 'ga-harvest' | 'ga-derived' | 'synthetic'
--       synthetic_fields  comma-separated columns that were synthesised in an otherwise
--                         harvested row (NULL when none)
--       ga_source_uri     the GA persistent identifier the row came from
--   * geometry: POINT, EPSG:4283 (GDA94), lon/lat axis order in storage.

PRAGMA foreign_keys = ON;

-- ===========================================================================
-- er:MineralOccurrence  (substitutes for gsmlb:GeologicFeature)
-- ===========================================================================
CREATE TABLE mineral_occurrence (
    fid                      INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature table key
    id                       TEXT NOT NULL UNIQUE,
    identifier               TEXT NOT NULL UNIQUE,
    name                     TEXT NOT NULL,              -- gml:name
    observation_method_uri   TEXT,                       -- gsmlb:observationMethod (GeologicFeature level)
    observation_method_label TEXT,
    parent_href              TEXT,                       -- er:parent (our identifier if harvested, else GA PID)
    parent_title             TEXT,
    type_uri                 TEXT,                       -- er:type  (MineralOccurrenceTypeValue), nillable
    type_label               TEXT,
    deposit_model_uri        TEXT,                       -- er:classification/er:MineralDepositModel/er:mineralDepositType
    deposit_model_label      TEXT,
    description              TEXT,                       -- gml:description: GA's mining district, Fe-S-O and sulfate minerals, comments (ama:MineralDepositTemporalControls)
    genetic_description_href TEXT,                       -- er:geneticDescription: the er:MineralSystem of GA's principal metallogenic event
    genetic_description_title TEXT,
    begin_lifespan_version   TEXT,
    end_lifespan_version     TEXT,
    ga_source_uri            TEXT,
    data_origin              TEXT NOT NULL DEFAULT 'ga-harvest',
    synthetic_fields         TEXT,
    shape                    POINT     -- copy of the MappedFeature point; gives the App-Schema type its CRS
);

-- er:child [0..*] by reference: harvested occurrences whose er:parent is this one. Has the parent's
-- point because it backs a second er:MineralOccurrence mapping (see related_mine for why).
CREATE TABLE mo_child (
    fid                       INTEGER PRIMARY KEY AUTOINCREMENT,
    id                        TEXT NOT NULL UNIQUE,
    parent_id                 TEXT NOT NULL REFERENCES mineral_occurrence(id),
    child_identifier          TEXT NOT NULL,
    child_title               TEXT,
    shape                     POINT
);
CREATE INDEX mo_child_parent_idx ON mo_child(parent_id);

-- er:sourceReference (cit:CI_Citation, title only) of a MineralOccurrence or Mine [0..*]
CREATE TABLE source_citation (
    id                        TEXT PRIMARY KEY,
    feature_id                TEXT NOT NULL,              -- gml:id of the owning feature
    title                     TEXT NOT NULL,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX source_citation_feature_idx ON source_citation(feature_id);

-- er:expression / er:form / er:shape: swe:Category [0..*] each. One table per property so each can
-- be chained separately (App-Schema joining needs keyed tables, not filtered views).
CREATE TABLE er_expression (
    id TEXT PRIMARY KEY, mineral_occurrence_id TEXT NOT NULL REFERENCES mineral_occurrence(id),
    uri TEXT, label TEXT, data_origin TEXT NOT NULL DEFAULT 'ga-harvest');
CREATE TABLE er_form (
    id TEXT PRIMARY KEY, mineral_occurrence_id TEXT NOT NULL REFERENCES mineral_occurrence(id),
    uri TEXT, label TEXT, data_origin TEXT NOT NULL DEFAULT 'ga-harvest');
CREATE TABLE er_shape (
    id TEXT PRIMARY KEY, mineral_occurrence_id TEXT NOT NULL REFERENCES mineral_occurrence(id),
    uri TEXT, label TEXT, data_origin TEXT NOT NULL DEFAULT 'ga-harvest');
CREATE INDEX er_expression_mo_idx ON er_expression(mineral_occurrence_id);
CREATE INDEX er_form_mo_idx ON er_form(mineral_occurrence_id);
CREATE INDEX er_shape_mo_idx ON er_shape(mineral_occurrence_id);

-- gsmlb:MappedFeature carrying the MineralOccurrence geometry (gsmlb:occurrence)
CREATE TABLE mapped_feature (
    fid                       INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature tables need an integer key
    id                        TEXT NOT NULL UNIQUE,
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    observation_method_uri    TEXT,
    observation_method_label  TEXT,
    positional_accuracy_m     REAL,
    shape                     POINT NOT NULL
);
CREATE INDEX mapped_feature_mo_idx ON mapped_feature(mineral_occurrence_id);

-- er:EarthResourceMaterial (er:composition [1..*], nillable) with a gsmlb:RockMaterial
CREATE TABLE earth_resource_material (
    id                        TEXT PRIMARY KEY,
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    role_uri                  TEXT NOT NULL,              -- EarthResourceMaterialRoleValue
    role_label                TEXT,
    material_id               TEXT NOT NULL,              -- gml:id of the gsmlb:RockMaterial
    lithology_uri             TEXT,                       -- gsmlb:lithology (simple lithology)
    lithology_label           TEXT,
    proportion_min            REAL,                       -- er:proportion swe:QuantityRange (%)
    proportion_max            REAL,
    material_description      TEXT,                       -- gml:description of the RockMaterial (GA host rock or alteration)
    stratno                   INTEGER,                    -- ASUD unit of a GA host rock
    data_origin               TEXT NOT NULL DEFAULT 'synthetic'
);
CREATE INDEX erm_mo_idx ON earth_resource_material(mineral_occurrence_id);

-- er:Commodity (feature; er:commodityDescription [1..*])
CREATE TABLE commodity (
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    commodity_uri             TEXT NOT NULL,              -- CommodityCodeValue
    commodity_label           TEXT,
    importance_uri            TEXT,                       -- ImportanceValue (deposit size class); no CGI scheme -> nil
    importance_label          TEXT,
    commodity_rank            INTEGER,                    -- er:commodityRank (1 = most important), as published by GA
    ga_source_uri             TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX commodity_mo_idx ON commodity(mineral_occurrence_id);

-- er:ExplorationActivity (er:explorationHistory)
CREATE TABLE exploration_activity (
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    activity_type_uri         TEXT NOT NULL,              -- ExplorationActivityTypeValue
    activity_type_label       TEXT,
    begin_date                TEXT NOT NULL,              -- er:activityDuration
    end_date                  TEXT,
    result_uri                TEXT,                       -- ExplorationResultValue
    result_label              TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic'
);
CREATE INDEX ea_mo_idx ON exploration_activity(mineral_occurrence_id);

-- ---------------------------------------------------------------------------
-- er:oreEstimate -> er:OreMeasureObservation -> er:oreAmount -> er:Reserve|Resource|...
-- ---------------------------------------------------------------------------
CREATE TABLE ore_measure_observation (
    id                         TEXT PRIMARY KEY,
    identifier                 TEXT NOT NULL UNIQUE,
    mineral_occurrence_id      TEXT NOT NULL REFERENCES mineral_occurrence(id),
    classification_method_uri  TEXT NOT NULL,             -- ClassificationMethodValue
    classification_method_label TEXT,
    observation_date           TEXT,                      -- er:date
    source_reference           TEXT,
    ga_source_uri              TEXT,
    data_origin                TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX omo_mo_idx ON ore_measure_observation(mineral_occurrence_id);

CREATE TABLE ore_measure (
    id                        TEXT PRIMARY KEY,
    observation_id            TEXT NOT NULL REFERENCES ore_measure_observation(id),
    measure_type              TEXT NOT NULL CHECK (measure_type IN ('Reserve','Resource','Endowment','TotalProduction')),
    category_uri              TEXT,                       -- OreMeasureCategoryValue (Reserve / Resource)
    category_label            TEXT,
    ore_value                 REAL NOT NULL,              -- er:ore swe:Quantity
    ore_uom                   TEXT NOT NULL,
    includes_reserves         INTEGER CHECK (includes_reserves IN (0,1)),   -- Resource / Endowment
    includes_resources        INTEGER CHECK (includes_resources IN (0,1)),  -- Endowment
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX om_obs_idx ON ore_measure(observation_id);

-- One table per concrete er:OreMeasure subtype so App-Schema can chain each into er:oreAmount.
-- Filled from ore_measure at the end of the build. They are tables, not views: App-Schema's
-- SQL joining needs a primary key to sort on, and views without one lose nested rows.
CREATE TABLE ore_reserve (
    id                        TEXT PRIMARY KEY,
    observation_id            TEXT NOT NULL REFERENCES ore_measure_observation(id),
    measure_type              TEXT NOT NULL,
    category_uri              TEXT,
    category_label            TEXT,
    ore_value                 REAL NOT NULL,
    ore_uom                   TEXT NOT NULL,
    includes_reserves         INTEGER,
    includes_resources        INTEGER,
    data_origin               TEXT NOT NULL
);
CREATE INDEX ore_reserve_obs_idx ON ore_reserve(observation_id);
CREATE TABLE ore_resource (
    id                        TEXT PRIMARY KEY,
    observation_id            TEXT NOT NULL REFERENCES ore_measure_observation(id),
    measure_type              TEXT NOT NULL,
    category_uri              TEXT,
    category_label            TEXT,
    ore_value                 REAL NOT NULL,
    ore_uom                   TEXT NOT NULL,
    includes_reserves         INTEGER,
    includes_resources        INTEGER,
    data_origin               TEXT NOT NULL
);
CREATE INDEX ore_resource_obs_idx ON ore_resource(observation_id);

-- er:CommodityMeasure (er:measureDetails)
CREATE TABLE commodity_measure (
    id                        TEXT PRIMARY KEY,
    ore_measure_id            TEXT NOT NULL REFERENCES ore_measure(id),
    commodity_id              TEXT NOT NULL REFERENCES commodity(id),   -- er:commodityOfInterest
    grade_value               REAL,
    grade_uom                 TEXT,
    commodity_amount_value    REAL,
    commodity_amount_uom      TEXT,
    cut_off_grade_value       REAL,
    cut_off_grade_uom         TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX cm_om_idx ON commodity_measure(ore_measure_id);

-- ===========================================================================
-- er:Mine
-- ===========================================================================
CREATE TABLE mine (
    fid                      INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature table key
    id                       TEXT NOT NULL UNIQUE,
    identifier               TEXT NOT NULL UNIQUE,
    preferred_name           TEXT NOT NULL,              -- gml:name (copy of the preferred er:MineName)
    begin_lifespan_version   TEXT,
    end_lifespan_version     TEXT,
    ga_source_uri            TEXT,
    data_origin              TEXT NOT NULL DEFAULT 'ga-harvest',
    shape                    POINT     -- copy of the mine's MiningFeatureOccurrence point (CRS for App-Schema)
);

-- er:relatedMine [0..*], by reference (our identifier if harvested, else GA PID)
CREATE TABLE related_mine (
    fid           INTEGER PRIMARY KEY AUTOINCREMENT,
    id            TEXT NOT NULL UNIQUE,
    mine_id       TEXT NOT NULL REFERENCES mine(id),
    href          TEXT NOT NULL,
    title         TEXT,
    shape         POINT     -- owning mine's point: this table backs a second er:Mine mapping
                            -- (Mine_related), and App-Schema caches one er:Mine type per name whose
                            -- CRS comes from whichever mapping's source loads first
);
CREATE INDEX related_mine_mine_idx ON related_mine(mine_id);

CREATE TABLE mine_name (
    id            TEXT PRIMARY KEY,
    mine_id       TEXT NOT NULL REFERENCES mine(id),
    mine_name     TEXT NOT NULL,
    is_preferred  INTEGER NOT NULL CHECK (is_preferred IN (0,1))
);
CREATE INDEX mine_name_mine_idx ON mine_name(mine_id);

CREATE TABLE mine_status (
    id            TEXT PRIMARY KEY,
    mine_id       TEXT NOT NULL REFERENCES mine(id),
    status_uri    TEXT NOT NULL,                          -- MineStatusValue
    status_label  TEXT,
    start_date    TEXT,                                   -- nillable
    end_date      TEXT,
    data_origin   TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX mine_status_mine_idx ON mine_status(mine_id);

-- er:MiningFeatureOccurrence: geometry of any er:MiningFeature
CREATE TABLE mining_feature_occurrence (
    fid                       INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature tables need an integer key
    id                        TEXT NOT NULL UNIQUE,
    specification_id          TEXT NOT NULL,
    specification_href        TEXT,                       -- er:specification: the feature's gml:identifier (filled after the load)
    specification_type        TEXT NOT NULL CHECK (specification_type IN
                                ('Mine','MiningActivity','ProcessingPlant','ProcessingActivity','MiningWaste')),
    observation_method_uri    TEXT,
    observation_method_label  TEXT,
    positional_accuracy_m     REAL,
    shape                     POINT NOT NULL,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX mfo_spec_idx ON mining_feature_occurrence(specification_id);

-- ---------------------------------------------------------------------------
-- er:MiningActivity (associatedMine -> Mine, deposit -> MineralOccurrence)
-- ---------------------------------------------------------------------------
CREATE TABLE mining_activity (
    fid                      INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature table key
    id                       TEXT NOT NULL UNIQUE,
    identifier                TEXT NOT NULL UNIQUE,
    mine_id                   TEXT REFERENCES mine(id),               -- NULL if GA has no er:Mine for it
    mineral_occurrence_id     TEXT REFERENCES mineral_occurrence(id), -- NULL if the deposit is not harvested
    associated_mine_href      TEXT NOT NULL,              -- er:associatedMine (our identifier, else GA PID)
    associated_mine_title     TEXT,
    deposit_href              TEXT NOT NULL,              -- er:deposit (our identifier, else GA PID)
    deposit_title             TEXT,
    begin_date                TEXT,
    end_date                  TEXT,
    ore_processed_value       REAL,
    ore_processed_uom         TEXT,
    mining_type_uri           TEXT,                       -- MiningActivityTypeValue
    mining_type_label         TEXT,
    ga_source_uri             TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest',
    synthetic_fields          TEXT,
    shape                     POINT    -- copy of the activity's occurrence point (CRS for App-Schema)
);
CREATE INDEX ma_mine_idx ON mining_activity(mine_id);
CREATE INDEX ma_mo_idx ON mining_activity(mineral_occurrence_id);

-- er:Product (er:producedMaterial of a MiningActivity or ProcessingActivity)
CREATE TABLE product (
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    mining_activity_id        TEXT REFERENCES mining_activity(id),
    processing_activity_id    TEXT REFERENCES processing_activity(id),
    product_uri               TEXT,                       -- ProductValue (no CGI scheme)
    product_label             TEXT,
    production_value          REAL,
    production_uom            TEXT,
    recovery_value            REAL,
    recovery_uom              TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest',
    synthetic_fields          TEXT,
    CHECK (mining_activity_id IS NOT NULL OR processing_activity_id IS NOT NULL)
);
CREATE INDEX product_ma_idx ON product(mining_activity_id);
CREATE INDEX product_pa_idx ON product(processing_activity_id);

CREATE TABLE product_commodity_measure (
    id                        TEXT PRIMARY KEY,
    product_id                TEXT NOT NULL REFERENCES product(id),
    grade_value               REAL,
    grade_uom                 TEXT,
    source_commodity_id       TEXT REFERENCES commodity(id),
    source_commodity_identifier TEXT,                       -- that commodity's gml:identifier (xlink:href)
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX pcm_product_idx ON product_commodity_measure(product_id);

-- ---------------------------------------------------------------------------
-- er:ProcessingPlant / er:ProcessingActivity  (synthetic)
-- ---------------------------------------------------------------------------
CREATE TABLE processing_plant (
    fid                       INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature table key
    id                        TEXT NOT NULL UNIQUE,
    identifier                TEXT NOT NULL UNIQUE,
    plant_name                TEXT NOT NULL,              -- er:processingPlantName/er:ProcessingPlantName
    status_uri                TEXT NOT NULL,              -- er:status (see README: RC schema issue)
    status_label              TEXT,
    status_start_date         TEXT,
    description               TEXT,                       -- gml:description (GA: plant type, owners, feedstock, products)
    plant_type                TEXT,                       -- GA plant type (smelter, refinery, ...)
    owners                    TEXT,
    ga_source_uri             TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic',
    shape                     POINT    -- copy of the plant's MiningFeatureOccurrence point (CRS for App-Schema)
);

-- er:relatedMine [1..*] / er:relatedPlant
CREATE TABLE processing_plant_mine (
    plant_id                  TEXT NOT NULL REFERENCES processing_plant(id),
    mine_id                   TEXT NOT NULL REFERENCES mine(id),
    plant_href                TEXT,                       -- er:relatedPlant of the mine (the plant's gml:identifier)
    plant_title               TEXT,
    PRIMARY KEY (plant_id, mine_id)
);
CREATE INDEX ppm_mine_idx ON processing_plant_mine(mine_id);

CREATE TABLE processing_activity (
    fid                       INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature table key
    id                        TEXT NOT NULL UNIQUE,
    identifier                TEXT NOT NULL UNIQUE,
    plant_id                  TEXT NOT NULL REFERENCES processing_plant(id),
    plant_href                TEXT,                       -- er:associatedPlant (the plant's gml:identifier)
    plant_title               TEXT,
    name                      TEXT,                       -- gml:name
    description               TEXT,                       -- gml:description
    begin_date                TEXT,
    end_date                  TEXT,
    ore_processed_value       REAL,
    ore_processed_uom         TEXT,
    ga_source_uri             TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic',
    shape                     POINT    -- its occurrence point, else its plant's (CRS for App-Schema)
);
CREATE INDEX pa_plant_idx ON processing_activity(plant_id);

-- er:processingType [0..*] of a ProcessingActivity (CGI mining processing activity)
CREATE TABLE processing_type (
    id                        TEXT PRIMARY KEY,
    processing_activity_id    TEXT NOT NULL REFERENCES processing_activity(id),
    uri                       TEXT NOT NULL,
    label                     TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic'
);
CREATE INDEX pt_pa_idx ON processing_type(processing_activity_id);

-- ---------------------------------------------------------------------------
-- er:MiningWaste (feature; er:producedWaste of a MiningActivity or ProcessingActivity when GA
-- names the mine or plant). GA's ama:MineWaste, and a synthetic set for activities GA has none for.
-- ---------------------------------------------------------------------------
CREATE TABLE mining_waste (
    fid                       INTEGER PRIMARY KEY AUTOINCREMENT,  -- GeoPackage feature table key
    id                        TEXT NOT NULL UNIQUE,
    identifier                TEXT NOT NULL UNIQUE,
    name                      TEXT,                       -- gml:name
    description               TEXT,                       -- gml:description (GA: structure, status, rehabilitation, ...)
    mining_activity_id        TEXT REFERENCES mining_activity(id),
    processing_activity_id    TEXT REFERENCES processing_activity(id),
    waste_type_uri            TEXT NOT NULL,              -- MiningWasteTypeValue (no CGI scheme)
    waste_type_label          TEXT,
    storage_type_uri          TEXT,                       -- WasteStorageTypeValue
    storage_type_label        TEXT,
    environmental_impact_uri  TEXT,                       -- EnvironmentalImpactValue
    environmental_impact_label TEXT,
    waste_amount_value        REAL,                       -- er:miningWasteAmount/er:MiningWasteMeasure/er:waste
    waste_amount_uom          TEXT,
    waste_classification_method_uri TEXT,                 -- er:miningWasteClassificationMethod
    waste_classification_method_label TEXT,
    ga_source_uri             TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic',
    shape                     POINT    -- copy of the waste's MiningFeatureOccurrence point (CRS for App-Schema)
);
CREATE INDEX mw_ma_idx ON mining_waste(mining_activity_id);
CREATE INDEX mw_pa_idx ON mining_waste(processing_activity_id);

-- er:material [0..*] of a MiningWaste: gsmlb:RockMaterial with GA's mineralogy as its description
CREATE TABLE waste_material (
    id                        TEXT PRIMARY KEY,           -- gml:id of the RockMaterial
    mining_waste_id           TEXT NOT NULL REFERENCES mining_waste(id),
    description               TEXT NOT NULL,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX wm_mw_idx ON waste_material(mining_waste_id);

-- er:measureDetails [1..*] of a MiningWasteMeasure: the deposit commodity the waste is assayed or
-- known for (er:CommodityMeasure/er:commodityOfInterest)
CREATE TABLE waste_commodity_measure (
    id                        TEXT PRIMARY KEY,
    mining_waste_id           TEXT NOT NULL REFERENCES mining_waste(id),
    commodity_id              TEXT NOT NULL REFERENCES commodity(id),
    commodity_href            TEXT NOT NULL,              -- the commodity's gml:identifier
    commodity_title           TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-derived'
);
CREATE INDEX wcm_mw_idx ON waste_commodity_measure(mining_waste_id);

-- GA mine waste geochemistry samples (ama:MineWasteGeochem); ERML has no geochemistry, so these are
-- kept for queries and counted in the waste's description, not mapped
CREATE TABLE mine_waste_sample (
    id                        TEXT PRIMARY KEY,
    mining_waste_id           TEXT NOT NULL REFERENCES mining_waste(id),
    sample_no                 INTEGER NOT NULL,           -- GA SAMPLENO
    sample_id                 TEXT,
    subsample_id              TEXT,
    sample_pid                TEXT,
    originator                TEXT,
    project                   TEXT,
    sample_reference          TEXT,
    longitude                 REAL,                       -- GDA94
    latitude                  REAL,
    location_accuracy_m       REAL,
    sampling_method           TEXT,
    sample_type               TEXT,
    material_class            TEXT,
    earth_material            TEXT,
    minerals                  TEXT,
    description               TEXT,
    top_depth_m               REAL,
    base_depth_m              REAL,
    analysis_date             TEXT,
    analyses                  TEXT,                       -- JSON: analyte -> {value, uom, method}
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX mws_mw_idx ON mine_waste_sample(mining_waste_id);

-- ===========================================================================
-- Geological setting and temporal controls (GA ama:MineralDepositTemporalControls, with the
-- Australian Stratigraphic Units Database and the International Chronostratigraphic Chart)
-- ===========================================================================

-- er:MineralSystem (feature): a GA metallogenic event; its deposits link to it by er:geneticDescription
CREATE TABLE mineral_system (
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    name                      TEXT NOT NULL,              -- GA event name
    description               TEXT,                       -- gml:description: deposits and their age range
    association_type_uri      TEXT NOT NULL,              -- er:associationType (no CGI scheme: test bed term)
    association_type_label    TEXT,
    ga_event_no               INTEGER NOT NULL UNIQUE,    -- GA EVENTNO
    oldest_age_ma             REAL,                       -- oldest and youngest event age of its deposits
    youngest_age_ma           REAL,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);

-- er:resultantResource [0..*] of a MineralSystem, by reference
CREATE TABLE mineral_system_resource (
    id                        TEXT PRIMARY KEY,
    mineral_system_id         TEXT NOT NULL REFERENCES mineral_system(id),
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    resource_href             TEXT NOT NULL,
    resource_title            TEXT
);
CREATE INDEX msr_ms_idx ON mineral_system_resource(mineral_system_id);

-- gsmlb:GeologicEvent (gsmlb:geologicHistory [0..*] of a MineralOccurrence): the age of the host
-- unit, GA's mineralising events (first, second, third) and metamorphism
CREATE TABLE geologic_event (
    id                        TEXT PRIMARY KEY,           -- gml:id
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    event_order               INTEGER NOT NULL,           -- 0 host unit, 1-3 GA events, 4 metamorphism
    event_kind                TEXT NOT NULL,              -- host-unit | mineralisation | metamorphism
    name                      TEXT NOT NULL,              -- gml:name
    description               TEXT,                       -- gml:description, from the columns below
    mineral_system_id         TEXT REFERENCES mineral_system(id),
    ga_event_no               INTEGER,                    -- GA EVENTNO
    timing                    TEXT,                       -- GA: Primary | Secondary | Precursor | pre-ore | post-ore
    contribution              TEXT,                       -- GA: all | present | absent
    deposit_environment       TEXT,                       -- GA deposit classification of the event
    deposit_group             TEXT,
    deposit_type              TEXT,
    age_ma                    REAL,                       -- GA age and its error (Ma)
    age_error_ma              REAL,
    age_type                  TEXT,                       -- direct | inferred
    age_basis                 TEXT,
    mineral_dated             TEXT,
    age_system                TEXT,
    radiometric_age_type      TEXT,
    age_instrumentation       TEXT,
    age_confidence            TEXT,
    older_bound_ma            REAL,                       -- gsmlb:numericAge/gsmlb:NumericAgeRange (Ma)
    younger_bound_ma          REAL,
    older_named_age_uri       TEXT,                       -- gsmlb:olderNamedAge (ICS chart unit)
    older_named_age_label     TEXT,
    younger_named_age_uri     TEXT,                       -- gsmlb:youngerNamedAge
    younger_named_age_label   TEXT,
    ga_source_uri             TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX ge_mo_idx ON geologic_event(mineral_occurrence_id);

-- gsmlb:eventProcess [0..*] of a GeologicEvent (CGI event process, from GA's deposit environment)
CREATE TABLE event_process (
    id                        TEXT PRIMARY KEY,
    geologic_event_id         TEXT NOT NULL REFERENCES geologic_event(id),
    uri                       TEXT NOT NULL,
    label                     TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-derived'
);
CREATE INDEX ep_ge_idx ON event_process(geologic_event_id);

-- gsmlb:relatedFeature [0..*] -> gsmle:GeologicFeatureRelation: host and igneous units (ASUD) and
-- geological provinces
CREATE TABLE geologic_feature_relation (
    id                        TEXT PRIMARY KEY,           -- gml:id
    mineral_occurrence_id     TEXT NOT NULL REFERENCES mineral_occurrence(id),
    relation_order            INTEGER NOT NULL,
    related_feature_href      TEXT NOT NULL,              -- gsmlb:relatedFeature (ASUD unit or province)
    related_feature_title     TEXT,
    relationship_uri          TEXT NOT NULL,              -- gsmle:relationship (test bed term)
    relationship_label        TEXT,
    target_role_uri           TEXT,                       -- gsmle:targetRole (test bed term)
    target_role_label         TEXT,
    stratno                   INTEGER,                    -- ASUD unit number
    province_eno              INTEGER,                    -- GA province entity number
    unit_age                  TEXT,                       -- age GA gives for the unit
    relative_timing           TEXT,                       -- igneous unit relative to ore (GA)
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);
CREATE INDEX gfr_mo_idx ON geologic_feature_relation(mineral_occurrence_id);

-- Stratigraphic units the deposits reference (ASUD, stratunit:StratigraphicUnit); not mapped to ERML
-- features, kept for their ages and lithologies
CREATE TABLE stratigraphic_unit (
    stratno                   INTEGER PRIMARY KEY,
    identifier                TEXT NOT NULL,
    name                      TEXT NOT NULL,
    description               TEXT,
    unit_type                 TEXT,
    unit_rank                 TEXT,
    lithology_uri             TEXT,                       -- CGI simple lithology
    lithology_label           TEXT,
    geologic_history          TEXT,
    older_age_ma              REAL,
    younger_age_ma            REAL,
    older_named_age_uri       TEXT,                       -- ICS chart unit
    older_named_age_label     TEXT,
    younger_named_age_uri     TEXT,
    younger_named_age_label   TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'ga-harvest'
);

-- ===========================================================================
-- housekeeping
-- ===========================================================================
CREATE TABLE harvest_metadata (
    key    TEXT PRIMARY KEY,
    value  TEXT
);
