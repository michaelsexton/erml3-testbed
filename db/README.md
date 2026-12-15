# Harvest into PostgreSQL / PostGIS

`tools/harvest_ga_wfs.py` harvests the Geoscience Australia EarthResource WFS (er:MineralOccurrence,
er:Mine, er:MiningActivity, ama:ReservesAndResources, ama:MineralDepositTemporalControls,
ama:ProcessingPlants, ama:MineWaste, ama:MineWasteGeochem) and maps it to EarthResourceML 3.0 tables
(`db/schema.sql`). With `--postgres` it loads them into a PostgreSQL database, which GeoServer reads;
the GeoPackage is then only a temporary staging file (keep it with `--out data/erml3.gpkg`).

## One-off setup

```bash
uv venv .venv && uv pip install --python .venv/bin/python -r tools/requirements.txt
```

```bash
/Library/PostgreSQL/18/bin/createdb -h localhost -U postgres erml
```

The loader runs `CREATE EXTENSION IF NOT EXISTS postgis`, so the user needs that right (or create
the extension once as a superuser). Put the password in `~/.pgpass` (`chmod 600`), one line:
`localhost:5432:erml:postgres:<password>`.

## Harvest

```bash
.venv/bin/python tools/harvest_ga_wfs.py --refresh --postgres "postgresql://postgres@localhost/erml"
```

`--refresh` downloads everything from GA again (otherwise cached responses in `data/raw/` are
reused); `--no-synthetic` leaves out the invented ERML 3.0 test values (rows with
`data_origin = 'synthetic'`). An existing GeoPackage can be loaded on its own:

```bash
.venv/bin/python tools/pg_load.py data/erml3.gpkg --postgres "postgresql://postgres@localhost/erml"
```

## What is in the database

| Schema | Contents |
|---|---|
| `erml` | The ERML 3.0 tables of `db/schema.sql` with primary and foreign keys, column comments, `geometry(Point, 4283)` (GDA94) with GiST indexes, `date` / `timestamptz` dates and `boolean` flags. `ore_reserve`, `ore_resource`, `mo_child` and `q_*` are views (in the GeoPackage they are copies App-Schema needs). `harvest_metadata` has the source, harvest time and licence. Geological setting and temporal controls (GA `ama:MineralDepositTemporalControls`, 920 deposits): `geologic_event` with `event_process` (host-unit age, GA's dated mineralising events, metamorphism; ICS named ages), `geologic_feature_relation` (host and igneous units, provinces), `mineral_system` with `mineral_system_resource` (GA metallogenic events), GA host rocks and alteration in `earth_resource_material`, and `stratigraphic_unit` (the ASUD units they name). Processing plants and mine waste (GA `ama:ProcessingPlants`, 293, and `ama:MineWaste`, 1,509): `processing_plant` (CGI mine status, description, `processing_plant_mine` from the feedstock ENOs, `r_plant_related_mine` with an OGC nil where GA names no harvested mine), one `processing_activity` per plant that has operated with CGI `processing_type`s, `mining_waste` as features of their own (produced by the mine's latest activity or the plant's activity GA names, else standalone) with `waste_material` (mineralogy) and `waste_commodity_measure` (`er:miningWasteAmount`), and `mine_waste_sample` (GA `ama:MineWasteGeochem`, 1,022 samples with their analyses as JSON; not ERML). Synthetic plants and waste fill only the mines and activities GA has none for. |
| `erl` | ERML-Lite portrayal tables `mineral_occurrence_view` and `mine_view` (camelCase columns, quote them). |
| `erml_json` | The web app's ERML 3.0 JSON (`db/erml_json.sql`): one materialized view per feature type with `gml_id`, `feature_type`, `properties` (`jsonb`, the encoding of `docs/2-specification/erml-json.md`) and `shape` (EPSG:4326). GA values only: rows and columns the harvest fills with synthetic values are left out. Processing plants (and their activities) are those with a CGI status and a GA mine, as the app needs `er:relatedMine`; waste is inline in the activity that produced it. |

Each load replaces the three schemas in one transaction. The loader refuses to drop a schema it did not
create (`--schema` / `--lite-schema` choose other names).

Example: latest gold estimate per deposit

```sql
SELECT DISTINCT ON (mo.id) mo.name, o.observation_date, m.measure_type, m.category_label,
       cm.commodity_amount_value, cm.commodity_amount_uom
FROM erml.mineral_occurrence mo
JOIN erml.ore_measure_observation o ON o.mineral_occurrence_id = mo.id
JOIN erml.ore_measure m ON m.observation_id = o.id
JOIN erml.commodity_measure cm ON cm.ore_measure_id = m.id
JOIN erml.commodity c ON c.id = cm.commodity_id AND c.commodity_label = 'gold'
ORDER BY mo.id, o.observation_date DESC;
```

## GeoServer

GeoServer reads this database:

* the App-Schema mappings (`geoserver_data/app-schema-mappings/*.xml`) use a PostGIS source store on
  schema `erml`, configured by `erml.pg.*` in `geoserver_data/app-schema.properties`; the views' keys
  come from `erml.gt_pk_metadata`;
* the `erl:ErmlLite` store (`geoserver_data/workspaces/erl/ErmlLite/datastore.xml`) uses schema `erl`;
* the `ermljson:ErmlJson` store (`geoserver_data/workspaces/ermljson/`) publishes schema `erml_json`
  as plain layers (`ermljson:MineralOccurrence`, `ermljson:Mine`, ...) for the web app;
* the `er` workspace publishes the ERML 3.0 GML feature types `er:MineralOccurrence`, `er:Commodity`,
  `er:Mine`, `er:MiningActivity`, `er:ProcessingPlant`, `er:ProcessingActivity`, `er:MiningWaste` and
  `er:MineralSystem` (App-Schema mappings in `geoserver_data/app-schema-mappings/`);
* the `erml:ResourceTotals` WPS process reads the estimates through that store's connections, from
  schema `erml` (`-Derml.schema=...` to change it). It still works with a GeoPackage store.

No password is stored in the data directory: the PostgreSQL JDBC driver reads it from `~/.pgpass` of
the user running GeoServer. Mapping files are read at start-up, so restart GeoServer after changing
them; a new harvest is picked up without a restart.

## The web app

`ng serve` (`ui/`) reads its features from the `ermljson:*` layers with WFS GetFeature
`outputFormat=application/json`, through the dev proxy `/geoserver` → `http://127.0.0.1:8088`
(`ui/proxy.conf.json`). The vocabularies and the unit lexicon stay static files. The production build
(GitHub Pages) swaps `ui/src/app/data-source.ts` for `data-source.static.ts` and reads the committed
GeoJSON files, so the site still needs no server. Set `DATA_SOURCE = 'static'` in `data-source.ts`
to develop against the files.

Known gaps between the harvest and the app's vocabularies (`ui/public/data/vocabularies.json`): some
CGI mineral deposit model and commodity code terms and three GA location methods the harvest uses are
not in the app's pinned vocabulary file, so the app labels them with the end of their URI, and
`tools/check-data.mjs` reports them. GA feature links (`pid.geoscience.gov.au/.../mine/N`) to features
outside the harvest do not resolve in the app.
