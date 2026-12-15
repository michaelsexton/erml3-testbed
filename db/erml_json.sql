-- ERML 3.0 JSON (docs/2-specification/erml-json.md) built from the harvest tables, for the web app.
--
-- One materialized view per feature type in schema erml_json, published by GeoServer as the
-- ermljson:* layers and read by the app with WFS GetFeature outputFormat=application/json.
-- Each row is one feature: gml_id (key), feature_type, properties (the ERML JSON properties as
-- jsonb) and shape (EPSG:4326).
--
-- Only values from Geoscience Australia are used: rows and columns the harvest filled with
-- synthetic values (data_origin = 'synthetic', synthetic_fields) are left out, because the app
-- never mixes GA and synthetic values in one feature. ProcessingPlant and ProcessingActivity
-- have no GA source in the WFS harvest, so their views are empty.
--
-- Run by tools/pg_load.py after each load, with search_path set to the harvest schema. Functions
-- name it (erml.), because materialized views run them with a safe search_path; pg_load.py
-- substitutes another --schema.

DROP SCHEMA IF EXISTS erml_json CASCADE;
CREATE SCHEMA erml_json;

-- {href, title} of a vocabulary term or a link; NULL when there is no URI (an OGC nil in GML)
CREATE FUNCTION erml_json.term(uri text, label text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS
$$ SELECT CASE WHEN uri IS NULL THEN NULL ELSE jsonb_strip_nulls(jsonb_build_object('href', uri, 'title', label)) END $$;

-- {value, uom} of a swe:Quantity; NULL without a value or a unit
CREATE FUNCTION erml_json.qty(v double precision, uom text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS
$$ SELECT CASE WHEN v IS NULL OR uom IS NULL THEN NULL ELSE jsonb_build_object('value', v, 'uom', uom) END $$;

-- citations of a feature: its er:sourceReference rows, then the GA record it was harvested from
CREATE FUNCTION erml_json.citations(feature text, ga_uri text, ga_title text) RETURNS jsonb LANGUAGE sql STABLE AS
$$ SELECT jsonb_agg(c) FROM (
     SELECT jsonb_build_object('title', s.title) AS c FROM erml.source_citation s
      WHERE s.feature_id = feature AND s.data_origin <> 'synthetic'
     UNION ALL
     SELECT jsonb_build_object('title', ga_title, 'onlineResource', ga_uri) WHERE ga_uri IS NOT NULL
   ) x $$;

-- ---------------------------------------------------------------------------- er:MineralOccurrence
CREATE MATERIALIZED VIEW erml_json.mineral_occurrence AS
SELECT mo.id AS gml_id, 'er:MineralOccurrence' AS feature_type, ST_Transform(mo.shape, 4326) AS shape,
  jsonb_strip_nulls(jsonb_build_object(
    'identifier', mo.identifier,
    'name', mo.name,
    'observationMethod', CASE WHEN mo.observation_method_uri IS NULL THEN NULL
                         ELSE jsonb_build_array(erml_json.term(mo.observation_method_uri, mo.observation_method_label)) END,
    'occurrence', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                     'id', mf.id,
                     'observationMethod', CASE WHEN mf.observation_method_uri IS NULL THEN NULL
                       ELSE jsonb_build_array(erml_json.term(mf.observation_method_uri, mf.observation_method_label)) END,
                     'positionalAccuracy', erml_json.qty(mf.positional_accuracy_m, 'm'))))
                   FROM mapped_feature mf WHERE mf.mineral_occurrence_id = mo.id),
    'description', mo.description,
    'purpose', 'instance',
    'relatedFeature', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                         'relatedFeature', erml_json.term(r.related_feature_href, r.related_feature_title),
                         'relationship', erml_json.term(r.relationship_uri, r.relationship_label),
                         'targetRole', erml_json.term(r.target_role_uri, r.target_role_label))) ORDER BY r.relation_order)
                       FROM erml.geologic_feature_relation r WHERE r.mineral_occurrence_id = mo.id),
    'geologicHistory', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                          'id', e.id,
                          'description', e.description,
                          'name', e.name,
                          'eventProcess', (SELECT jsonb_agg(erml_json.term(p.uri, p.label) ORDER BY p.id)
                                           FROM erml.event_process p WHERE p.geologic_event_id = e.id),
                          'numericAge', CASE WHEN e.older_bound_ma IS NULL AND e.younger_bound_ma IS NULL THEN NULL
                                        ELSE jsonb_strip_nulls(jsonb_build_object(
                                          'olderBoundDate', erml_json.qty(e.older_bound_ma, 'Ma'),
                                          'youngerBoundDate', erml_json.qty(e.younger_bound_ma, 'Ma'))) END,
                          'olderNamedAge', erml_json.term(e.older_named_age_uri, e.older_named_age_label),
                          'youngerNamedAge', erml_json.term(e.younger_named_age_uri, e.younger_named_age_label)))
                          ORDER BY e.event_order)
                        FROM erml.geologic_event e WHERE e.mineral_occurrence_id = mo.id),
    'expression', (SELECT jsonb_agg(erml_json.term(e.uri, e.label)) FROM er_expression e
                   WHERE e.mineral_occurrence_id = mo.id AND e.uri IS NOT NULL AND e.data_origin <> 'synthetic'),
    'form', (SELECT jsonb_agg(erml_json.term(e.uri, e.label)) FROM er_form e
             WHERE e.mineral_occurrence_id = mo.id AND e.uri IS NOT NULL AND e.data_origin <> 'synthetic'),
    'shape', (SELECT jsonb_agg(erml_json.term(e.uri, e.label)) FROM er_shape e
              WHERE e.mineral_occurrence_id = mo.id AND e.uri IS NOT NULL AND e.data_origin <> 'synthetic'),
    'sourceReference', erml_json.citations(mo.id, mo.ga_source_uri,
                         'Geoscience Australia mineral occurrence ' || regexp_replace(mo.ga_source_uri, '.*/', '') || ': ' || mo.name),
    'parent', erml_json.term(mo.parent_href, mo.parent_title),
    'child', (SELECT jsonb_agg(erml_json.term(c.identifier, c.name) ORDER BY c.name)
              FROM mineral_occurrence c WHERE c.parent_href = mo.identifier),
    'commodityDescription', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                               'id', c.id,
                               'commodity', erml_json.term(c.commodity_uri, c.commodity_label),
                               'commodityImportance', erml_json.term(c.importance_uri, c.importance_label),
                               'commodityRank', c.commodity_rank)) ORDER BY c.commodity_rank NULLS LAST, c.id)
                             FROM commodity c WHERE c.mineral_occurrence_id = mo.id AND c.data_origin <> 'synthetic'),
    'type', erml_json.term(mo.type_uri, mo.type_label),
    'geneticDescription', erml_json.term(mo.genetic_description_href, mo.genetic_description_title),
    'oreEstimate', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                      'id', o.id,
                      'classificationMethod', erml_json.term(o.classification_method_uri, o.classification_method_label),
                      'date', o.observation_date::text,
                      'oreAmount', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                                      'class', m.measure_type,
                                      'category', erml_json.term(m.category_uri, m.category_label),
                                      'ore', erml_json.qty(m.ore_value, m.ore_uom),
                                      'includesReserves', CASE WHEN m.measure_type IN ('Resource', 'Endowment') THEN m.includes_reserves END,
                                      'includesResources', CASE WHEN m.measure_type = 'Endowment' THEN m.includes_resources END,
                                      'measureDetails', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                                                           'commodityAmount', erml_json.qty(cm.commodity_amount_value, cm.commodity_amount_uom),
                                                           'cutOffGrade', erml_json.qty(cm.cut_off_grade_value, cm.cut_off_grade_uom),
                                                           'grade', erml_json.qty(cm.grade_value, cm.grade_uom),
                                                           'commodityOfInterest', jsonb_build_object('href', '#' || cm.commodity_id,
                                                                                                     'title', c.commodity_label))) ORDER BY cm.id)
                                                         FROM commodity_measure cm JOIN commodity c ON c.id = cm.commodity_id
                                                         WHERE cm.ore_measure_id = m.id))) ORDER BY m.measure_type, m.id)
                                    FROM ore_measure m WHERE m.observation_id = o.id),
                      'sourceReference', CASE WHEN o.source_reference IS NULL THEN NULL
                                         ELSE jsonb_build_array(jsonb_build_object('title', o.source_reference)) END))
                      ORDER BY o.observation_date NULLS FIRST, o.id)
                    FROM ore_measure_observation o WHERE o.mineral_occurrence_id = mo.id AND o.data_origin <> 'synthetic'),
    'resourceExtraction', (SELECT jsonb_agg(erml_json.term(a.identifier,
                             'Mining of ' || mo.name || COALESCE(' at ' || a.associated_mine_title, '')
                             || COALESCE(', to ' || left(a.end_date::text, 4), '')) ORDER BY a.id)
                           FROM mining_activity a WHERE a.mineral_occurrence_id = mo.id),
    'classification', CASE WHEN mo.deposit_model_uri IS NULL THEN NULL
                      ELSE jsonb_build_object('mineralDepositType',
                             jsonb_build_array(erml_json.term(mo.deposit_model_uri, mo.deposit_model_label))) END
  ))
  -- er:composition [1..*] is nillable: GA's host rocks and alteration where GA describes them, else
  -- nil (the strip above would drop a null; the harvest's synthetic composition is left out)
  || jsonb_build_object('composition', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                          'earthResourceMaterialRole', erml_json.term(m.role_uri, m.role_label),
                          'material', jsonb_strip_nulls(jsonb_build_object(
                            'description', m.material_description,
                            'lithology', erml_json.term(m.lithology_uri, m.lithology_label)))) ORDER BY m.id)
                        FROM erml.earth_resource_material m
                        WHERE m.mineral_occurrence_id = mo.id AND m.data_origin <> 'synthetic'), 'null'::jsonb)) AS properties
FROM mineral_occurrence mo
WHERE mo.data_origin <> 'synthetic';

-- ---------------------------------------------------------------------------- er:Mine
CREATE MATERIALIZED VIEW erml_json.mine AS
SELECT mi.id AS gml_id, 'er:Mine' AS feature_type, ST_Transform(mi.shape, 4326) AS shape,
  jsonb_strip_nulls(jsonb_build_object(
    'identifier', mi.identifier,
    'name', mi.preferred_name,
    'occurrence', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                     'id', f.id,
                     'observationMethod', CASE WHEN f.observation_method_uri IS NULL THEN NULL
                       ELSE jsonb_build_array(erml_json.term(f.observation_method_uri, f.observation_method_label)) END,
                     'positionalAccuracy', erml_json.qty(f.positional_accuracy_m, 'm'))))
                   FROM mining_feature_occurrence f WHERE f.specification_id = mi.id AND f.data_origin <> 'synthetic'),
    'sourceReference', erml_json.citations(mi.id, mi.ga_source_uri,
                         'Geoscience Australia mine ' || regexp_replace(mi.ga_source_uri, '.*/', '') || ': ' || mi.preferred_name),
    'mineName', (SELECT jsonb_agg(jsonb_build_object('isPreferred', n.is_preferred, 'mineName', n.mine_name)
                                  ORDER BY n.is_preferred DESC, n.mine_name)
                 FROM mine_name n WHERE n.mine_id = mi.id),
    'relatedMine', (SELECT jsonb_agg(erml_json.term(r.href, r.title) ORDER BY r.title) FROM related_mine r WHERE r.mine_id = mi.id),
    'relatedActivity', (SELECT jsonb_agg(erml_json.term(a.identifier,
                          'Mining of ' || COALESCE(a.deposit_title, mi.preferred_name) || ' at ' || mi.preferred_name
                          || COALESCE(', to ' || left(a.end_date::text, 4), '')) ORDER BY a.id)
                        FROM mining_activity a WHERE a.mine_id = mi.id)
  ))
  -- er:startDate is nillable: an unknown start is kept as null (outside the strip)
  || jsonb_build_object('status', (SELECT jsonb_agg(jsonb_build_object(
                 'startDate', s.start_date::text,
                 'status', erml_json.term(s.status_uri, s.status_label))
                 || CASE WHEN s.end_date IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('endDate', s.end_date::text) END
                 ORDER BY s.start_date NULLS FIRST)
               FROM mine_status s WHERE s.mine_id = mi.id AND s.data_origin <> 'synthetic')) AS properties
FROM mine mi
WHERE mi.data_origin <> 'synthetic';

-- ---------------------------------------------------------------------------- er:MiningActivity
CREATE MATERIALIZED VIEW erml_json.mining_activity AS
SELECT a.id AS gml_id, 'er:MiningActivity' AS feature_type, ST_Transform(a.shape, 4326) AS shape,
  jsonb_strip_nulls(jsonb_build_object(
    'identifier', a.identifier,
    'name', 'Mining of ' || COALESCE(a.deposit_title, a.associated_mine_title, a.id)
            || COALESCE(' at ' || a.associated_mine_title, '') || COALESCE(', to ' || left(a.end_date::text, 4), ''),
    'occurrence', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                     'id', f.id,
                     'observationMethod', CASE WHEN f.observation_method_uri IS NULL THEN NULL
                       ELSE jsonb_build_array(erml_json.term(f.observation_method_uri, f.observation_method_label)) END,
                     'positionalAccuracy', erml_json.qty(f.positional_accuracy_m, 'm'))))
                   FROM mining_feature_occurrence f WHERE f.specification_id = a.id AND f.data_origin <> 'synthetic'),
    'sourceReference', erml_json.citations(a.id, a.ga_source_uri,
                         'Geoscience Australia mining activity ' || regexp_replace(a.ga_source_uri, '.*/', '')),
    'oreProcessed', erml_json.qty(a.ore_processed_value, a.ore_processed_uom),
    'producedMaterial', (SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                           'id', p.id,
                           -- the harvest's product type is synthetic; GA's figures are mine production,
                           -- the term the static site uses for GA products
                           'product', CASE WHEN COALESCE(p.synthetic_fields, '') LIKE '%product_uri%'
                                      THEN erml_json.term('http://example.org/erml3-test/vocab/product/mine-production', 'mine production')
                                      ELSE erml_json.term(p.product_uri, p.product_label) END,
                           'productMeasure', (SELECT jsonb_agg(jsonb_build_object(
                                                'grade', erml_json.qty(pcm.grade_value, pcm.grade_uom),
                                                'sourceCommodity', erml_json.term(c.commodity_uri, c.commodity_label)))
                                              FROM product_commodity_measure pcm JOIN commodity c ON c.id = pcm.source_commodity_id
                                              WHERE pcm.product_id = p.id AND pcm.grade_value IS NOT NULL AND pcm.grade_uom IS NOT NULL),
                           'production', erml_json.qty(p.production_value, p.production_uom),
                           'recovery', erml_json.qty(p.recovery_value, p.recovery_uom))) ORDER BY p.id)
                         FROM product p WHERE p.mining_activity_id = a.id AND p.data_origin <> 'synthetic'),
    'miningType', CASE WHEN COALESCE(a.synthetic_fields, '') LIKE '%mining_type_uri%' OR a.mining_type_uri IS NULL THEN NULL
                  ELSE jsonb_build_array(erml_json.term(a.mining_type_uri, a.mining_type_label)) END,
    'associatedMine', erml_json.term(a.associated_mine_href, a.associated_mine_title),
    'deposit', erml_json.term(a.deposit_href, a.deposit_title)
  ))
  -- an unknown begin or end is null, not missing (outside the strip)
  || jsonb_build_object('activityDuration', jsonb_build_object('begin', a.begin_date::text, 'end', a.end_date::text)) AS properties
FROM mining_activity a
WHERE a.data_origin <> 'synthetic';

-- ---------------------------------------------------------------------------- no GA source in the harvest
CREATE MATERIALIZED VIEW erml_json.processing_plant AS
SELECT NULL::text AS gml_id, 'er:ProcessingPlant'::text AS feature_type, NULL::geometry(Point, 4326) AS shape,
       NULL::jsonb AS properties WHERE false;
CREATE MATERIALIZED VIEW erml_json.processing_activity AS
SELECT NULL::text AS gml_id, 'er:ProcessingActivity'::text AS feature_type, NULL::geometry(Point, 4326) AS shape,
       NULL::jsonb AS properties WHERE false;
-- ---------------------------------------------------------------------------- er:MineralSystem (GA metallogenic events)
CREATE MATERIALIZED VIEW erml_json.mineral_system AS
SELECT ms.id AS gml_id, 'er:MineralSystem'::text AS feature_type, NULL::geometry(Point, 4326) AS shape,
  jsonb_strip_nulls(jsonb_build_object(
    'description', ms.description,
    'identifier', ms.identifier,
    'name', ms.name,
    'associationType', erml_json.term(ms.association_type_uri, ms.association_type_label),
    'resultantResource', (SELECT jsonb_agg(erml_json.term(r.resource_href, r.resource_title) ORDER BY r.resource_title)
                          FROM erml.mineral_system_resource r WHERE r.mineral_system_id = ms.id)
  )) AS properties
FROM erml.mineral_system ms
WHERE ms.data_origin <> 'synthetic';

CREATE UNIQUE INDEX ON erml_json.mineral_occurrence (gml_id);
CREATE UNIQUE INDEX ON erml_json.mine (gml_id);
CREATE UNIQUE INDEX ON erml_json.mining_activity (gml_id);
CREATE UNIQUE INDEX ON erml_json.mineral_system (gml_id);
CREATE INDEX ON erml_json.mineral_occurrence USING gist (shape);
CREATE INDEX ON erml_json.mine USING gist (shape);
CREATE INDEX ON erml_json.mining_activity USING gist (shape);

-- keys of the views for GeoServer (PostGIS store "Primary key metadata table")
CREATE TABLE erml_json.gt_pk_metadata (table_schema text NOT NULL, table_name text NOT NULL, pk_column text NOT NULL,
  pk_column_idx integer, pk_policy text, pk_sequence text, UNIQUE (table_schema, table_name, pk_column));
INSERT INTO erml_json.gt_pk_metadata
SELECT 'erml_json', t, 'gml_id', 1, 'assigned', NULL
FROM unnest(ARRAY['mineral_occurrence', 'mine', 'mining_activity', 'processing_plant', 'processing_activity', 'mineral_system']) t;
