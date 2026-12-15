#!/usr/bin/env python3
"""Build the EarthResourceML-Lite 2.0 portrayal tables (erl:MineralOccurrenceView, erl:MineView)
in the GeoPackage from the ERML 3.0 source tables.

ERML-Lite views are flat, one row per feature, so clients can filter and style on them
(e.g. operating gold mines: status = 'operating' AND commodity LIKE '%gold%'). Field names and order
follow GA's erl: service, plus mineStatus / mineStatus_uri on MineralOccurrenceView (the status of the
mine that works it) so occurrences can be filtered by operating status. They are materialised as typed
tables rather than SQL views because SQLite reports no type for computed columns, which GeoServer then
treats as numbers.

Called at the end of harvest_ga_wfs.py; run on its own to refresh an existing GeoPackage:

    python3 tools/erml_lite.py [--gpkg data/erml3.gpkg]
"""
from __future__ import annotations

import argparse
import sqlite3
from pathlib import Path

from common import SRS_ID, point_xy

ROOT = Path(__file__).resolve().parent.parent

# Mine <-> deposit links. GA publishes er:MiningActivity (associatedMine + deposit) for only ~290
# mines, but gives each mine the GA number of the deposit it works (mine.335647 <->
# mineraloccurrence.335647: same location and name for all 2,015 pairs, and every published
# MiningActivity follows it). GA's own erl:MineralOccurrenceView.mine_uri uses the same rule.
MINE_DEPOSIT = """
mine_deposit AS (
  SELECT mine_id, mineral_occurrence_id AS mo_id FROM mining_activity
  WHERE mine_id IS NOT NULL AND mineral_occurrence_id IS NOT NULL
  UNION
  SELECT m.id, o.id FROM mine m JOIN mineral_occurrence o ON o.id = 'mineraloccurrence.' || substr(m.id, 6)
),
src AS (SELECT feature_id, group_concat(title, '; ') AS source FROM source_citation GROUP BY feature_id)
"""

MINERAL_OCCURRENCE_VIEW = {
    "table": "erl_mineral_occurrence_view",
    "columns": [
        "identifier", "name", "mineralOccurrenceType", "mineralOccurrenceType_uri", "commodity",
        "representativeCommodity_uri", "mineralDepositModel", "geologicHistory", "representativeAge_uri",
        "representativeOlderAge_uri", "representativeYoungerAge_uri", "hostGeologicUnit",
        "hostGeologicUnit_uri", "mineName", "mine_uri", "observationMethod", "positionalAccuracy", "source",
        "specification_uri",
        # not in GA's view: the status of the mine in mine_uri, so occurrences can be filtered on it
        "mineStatus", "mineStatus_uri",
    ],
    # Commodities in GA rank order; the representative commodity is the top-ranked one.
    "select": f"""
WITH {MINE_DEPOSIT.strip()},
mo_mine AS (SELECT mo_id, MIN(mine_id) AS mine_id FROM mine_deposit GROUP BY mo_id),
ranked AS (
  SELECT mineral_occurrence_id AS mo_id, commodity_label, commodity_uri,
         ROW_NUMBER() OVER (PARTITION BY mineral_occurrence_id
                            ORDER BY COALESCE(commodity_rank, 999), commodity_label) AS rn
  FROM commodity
),
comm AS (
  SELECT mo_id, group_concat(commodity_label, ', ') AS commodity,
         MAX(CASE WHEN rn = 1 THEN commodity_uri END) AS rep_uri
  FROM (SELECT * FROM ranked ORDER BY mo_id, rn) GROUP BY mo_id
)
SELECT o.fid,
       replace(o.identifier, '/id/mineraloccurrence/', '/id/mineraloccurrenceview/'),
       o.name, o.type_label, o.type_uri, comm.commodity, comm.rep_uri, o.deposit_model_label,
       NULL, NULL, NULL, NULL, NULL, NULL,
       m.preferred_name, m.identifier,
       mf.observation_method_label,
       CASE WHEN mf.positional_accuracy_m IS NOT NULL THEN CAST(mf.positional_accuracy_m AS INTEGER) || ' metres' END,
       src.source,
       o.identifier,
       ms.status_label, ms.status_uri,
       o.shape
FROM mineral_occurrence o
LEFT JOIN comm ON comm.mo_id = o.id
LEFT JOIN mo_mine ON mo_mine.mo_id = o.id
LEFT JOIN mine m ON m.id = mo_mine.mine_id
LEFT JOIN mine_status ms ON ms.mine_id = m.id
LEFT JOIN mapped_feature mf ON mf.mineral_occurrence_id = o.id
LEFT JOIN src ON src.feature_id = o.id
""",
}

MINE_VIEW = {
    "table": "erl_mine_view",
    "columns": [
        "identifier", "name", "status", "status_uri", "commodity", "representativeCommodity_uri", "owner",
        "startDate", "endDate", "observationMethod", "positionalAccuracy", "source", "specification_uri",
    ],
    # Status is er:MineStatus (startDate/endDate are that status period); commodities are those of
    # the deposit the mine works, in GA rank order.
    "select": f"""
WITH {MINE_DEPOSIT.strip()},
mine_commodity AS (
  SELECT md.mine_id, c.commodity_uri, MIN(c.commodity_label) AS commodity_label,
         MIN(COALESCE(c.commodity_rank, 999)) AS best
  FROM mine_deposit md JOIN commodity c ON c.mineral_occurrence_id = md.mo_id
  GROUP BY md.mine_id, c.commodity_uri
),
ranked AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY mine_id ORDER BY best, commodity_label) AS rn FROM mine_commodity),
comm AS (
  SELECT mine_id, group_concat(commodity_label, ', ') AS commodity,
         MAX(CASE WHEN rn = 1 THEN commodity_uri END) AS rep_uri
  FROM (SELECT * FROM ranked ORDER BY mine_id, rn) GROUP BY mine_id
)
SELECT m.fid,
       replace(m.identifier, '/id/mine/', '/id/mineview/'),
       m.preferred_name, s.status_label, s.status_uri, comm.commodity, comm.rep_uri,
       NULL, s.start_date, s.end_date,
       mfo.observation_method_label,
       CASE WHEN mfo.positional_accuracy_m IS NOT NULL THEN CAST(mfo.positional_accuracy_m AS INTEGER) || ' metres' END,
       src.source,
       m.identifier,
       m.shape
FROM mine m
LEFT JOIN mine_status s ON s.mine_id = m.id
LEFT JOIN comm ON comm.mine_id = m.id
LEFT JOIN mining_feature_occurrence mfo ON mfo.specification_id = m.id AND mfo.specification_type = 'Mine'
LEFT JOIN src ON src.feature_id = m.id
""",
}

VIEWS = [MINERAL_OCCURRENCE_VIEW, MINE_VIEW]


def _drop(db: sqlite3.Connection, table: str):
    rtree = f"rtree_{table}_shape"
    db.execute(f"DROP TABLE IF EXISTS {rtree}")
    db.execute(f"DROP TABLE IF EXISTS {table}")
    for meta in ("gpkg_extensions", "gpkg_geometry_columns", "gpkg_contents"):
        db.execute(f"DELETE FROM {meta} WHERE table_name = ?", (table,))


def build(db: sqlite3.Connection) -> dict[str, int]:
    """(Re)create the ERML-Lite tables and register them as GeoPackage feature tables."""
    counts = {}
    for view in VIEWS:
        table, columns = view["table"], view["columns"]
        _drop(db, table)
        cols = ",\n  ".join(f'"{c}" TEXT' for c in columns)
        db.execute(f"CREATE TABLE {table} (\n  fid INTEGER PRIMARY KEY,\n  {cols},\n  shape POINT\n)")
        names = ", ".join(["fid", *(f'"{c}"' for c in columns), "shape"])
        db.execute(f"INSERT INTO {table} ({names}) {view['select']}")
        for c in ("identifier", "specification_uri"):
            db.execute(f'CREATE UNIQUE INDEX {table}_{c.lower()}_idx ON {table}("{c}")')

        pts = [(fid, *point_xy(b)) for fid, b in db.execute(f"SELECT fid, shape FROM {table} WHERE shape IS NOT NULL")]
        _, xs, ys = zip(*pts)
        rtree = f"rtree_{table}_shape"
        db.execute(f"CREATE VIRTUAL TABLE {rtree} USING rtree(id, minx, maxx, miny, maxy)")
        db.executemany(f"INSERT INTO {rtree} VALUES (?,?,?,?,?)", [(f, x, x, y, y) for f, x, y in pts])
        db.execute("INSERT INTO gpkg_extensions VALUES (?,?,?,?,?)",
                   (table, "shape", "gpkg_rtree_index", "http://www.geopackage.org/spec120/#extension_rtree",
                    "write-only"))
        db.execute("INSERT INTO gpkg_contents (table_name,data_type,identifier,min_x,min_y,max_x,max_y,srs_id) "
                   "VALUES (?,?,?,?,?,?,?,?)", (table, "features", table, min(xs), min(ys), max(xs), max(ys), SRS_ID))
        db.execute("INSERT INTO gpkg_geometry_columns VALUES (?,?,?,?,0,0)", (table, "shape", "POINT", SRS_ID))
        counts[table] = db.execute(f"SELECT count(*) FROM {table}").fetchone()[0]
    return counts


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--gpkg", type=Path, default=ROOT / "data" / "erml3.gpkg")
    args = ap.parse_args()
    db = sqlite3.connect(args.gpkg)
    with db:
        for table, n in build(db).items():
            print(f"  {table:30} {n:>6}")
    db.close()


if __name__ == "__main__":
    main()
