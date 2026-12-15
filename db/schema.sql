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
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    plant_name                TEXT NOT NULL,              -- er:processingPlantName/er:ProcessingPlantName
    status_uri                TEXT NOT NULL,              -- er:status (see README: RC schema issue)
    status_label              TEXT,
    status_start_date         TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic'
);

-- er:relatedMine [1..*] / er:relatedPlant
CREATE TABLE processing_plant_mine (
    plant_id                  TEXT NOT NULL REFERENCES processing_plant(id),
    mine_id                   TEXT NOT NULL REFERENCES mine(id),
    PRIMARY KEY (plant_id, mine_id)
);
CREATE INDEX ppm_mine_idx ON processing_plant_mine(mine_id);

CREATE TABLE processing_activity (
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    plant_id                  TEXT NOT NULL REFERENCES processing_plant(id),
    processing_type_uri       TEXT NOT NULL,              -- ProcessingActivityTypeValue
    processing_type_label     TEXT,
    begin_date                TEXT,
    end_date                  TEXT,
    ore_processed_value       REAL,
    ore_processed_uom         TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic'
);
CREATE INDEX pa_plant_idx ON processing_activity(plant_id);

-- ---------------------------------------------------------------------------
-- er:MiningWaste (er:producedWaste of a MiningActivity)  (synthetic)
-- ---------------------------------------------------------------------------
CREATE TABLE mining_waste (
    id                        TEXT PRIMARY KEY,
    identifier                TEXT NOT NULL UNIQUE,
    mining_activity_id        TEXT NOT NULL REFERENCES mining_activity(id),
    waste_type_uri            TEXT NOT NULL,              -- MiningWasteTypeValue (no CGI scheme)
    waste_type_label          TEXT,
    storage_type_uri          TEXT,                       -- WasteStorageTypeValue
    storage_type_label        TEXT,
    environmental_impact_uri  TEXT,                       -- EnvironmentalImpactValue
    environmental_impact_label TEXT,
    data_origin               TEXT NOT NULL DEFAULT 'synthetic'
);
CREATE INDEX mw_ma_idx ON mining_waste(mining_activity_id);

-- ===========================================================================
-- housekeeping
-- ===========================================================================
CREATE TABLE harvest_metadata (
    key    TEXT PRIMARY KEY,
    value  TEXT
);
