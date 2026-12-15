# Harvest into PostgreSQL / PostGIS

`tools/harvest_ga_wfs.py` harvests the Geoscience Australia EarthResource WFS (er:MineralOccurrence,
er:Mine, er:MiningActivity, ama:ReservesAndResources) and maps it to EarthResourceML 3.0 tables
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
| `erml` | The ERML 3.0 tables of `db/schema.sql` with primary and foreign keys, column comments, `geometry(Point, 4283)` (GDA94) with GiST indexes, `date` / `timestamptz` dates and `boolean` flags. `ore_reserve`, `ore_resource`, `mo_child` and `q_*` are views (in the GeoPackage they are copies App-Schema needs). `harvest_metadata` has the source, harvest time and licence. |
| `erl` | ERML-Lite portrayal tables `mineral_occurrence_view` and `mine_view` (camelCase columns, quote them). |

Each load replaces both schemas in one transaction. The loader refuses to drop a schema it did not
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
* the `erml:ResourceTotals` WPS process reads the estimates through that store's connections, from
  schema `erml` (`-Derml.schema=...` to change it). It still works with a GeoPackage store.

No password is stored in the data directory: the PostgreSQL JDBC driver reads it from `~/.pgpass` of
the user running GeoServer. Mapping files are read at start-up, so restart GeoServer after changing
them; a new harvest is picked up without a restart.
