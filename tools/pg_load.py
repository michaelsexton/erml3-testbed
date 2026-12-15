#!/usr/bin/env python3
"""Load the harvested ERML 3.0 database into PostgreSQL / PostGIS as typed, keyed tables.

tools/harvest_ga_wfs.py --postgres DSN calls this after the harvest; it can also load an existing
GeoPackage written by harvest_ga_wfs.py.

Layout (schema names are options)
  erml   the ERML 3.0 tables of db/schema.sql, with their primary and foreign keys, column comments,
         PostGIS points (geometry(Point, 4283)), dates as date / timestamptz and 0/1 flags as boolean.
         The tables App-Schema needs only because GeoPackage cannot do it otherwise are views here:
         ore_reserve / ore_resource (ore_measure by type), mo_child (er:child links) and
         q_<name> (optional swe:Quantity properties, see common.QUANTITY_PROPS).
         harvest_metadata records the source, harvest time and licence; gt_pk_metadata gives GeoServer
         (GeoTools) the views' keys.
  erl    the ERML-Lite portrayal tables: mineral_occurrence_view, mine_view.
  erml_json  the web app's ERML 3.0 JSON, one materialized view per feature type (db/erml_json.sql).

The schemas are replaced on every load, in one transaction: an existing schema is dropped only if
this loader created it (its comment says so) or it is empty.

Usage
    .venv/bin/python tools/pg_load.py data/erml3.gpkg --postgres "postgresql://user@localhost/erml"
    PGDATABASE=erml .venv/bin/python tools/pg_load.py data/erml3.gpkg --postgres ""   # libpq environment

The password comes from ~/.pgpass or PGPASSWORD (libpq), never the command line.
"""
from __future__ import annotations

import argparse
import re
import sqlite3
import struct
import sys
from pathlib import Path

import psycopg
from psycopg import sql

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import QUANTITY_PROPS, SRS_ID, point_xy  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_SQL = ROOT / "db" / "schema.sql"
ERML_JSON_SQL = ROOT / "db" / "erml_json.sql"
# schema of the web app's ERML JSON views (db/erml_json.sql; GeoServer store ermljson:ErmlJson)
JSON_SCHEMA = "erml_json"
MARKER = "ERML 3.0 test bed harvest (tools/pg_load.py)"

# GeoPackage tables that are views of other tables in Postgres
DERIVED = {"ore_reserve", "ore_resource", "mo_child"} | {f"q_{name}" for *_, name in QUANTITY_PROPS}
# ERML-Lite tables -> (schema option, table name)
LITE = {"erl_mineral_occurrence_view": "mineral_occurrence_view", "erl_mine_view": "mine_view"}
DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
TIMESTAMP = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})?$")


def schema_comments(path: Path = SCHEMA_SQL) -> tuple[dict[str, str], dict[tuple[str, str], str]]:
    """Table and column comments from db/schema.sql: the '--' lines just above a CREATE TABLE, and
    a column definition's trailing '-- ...'."""
    tables: dict[str, str] = {}
    columns: dict[tuple[str, str], str] = {}
    above: list[str] = []
    table = None
    for line in path.read_text().splitlines():
        s = line.strip()
        m = re.match(r"CREATE TABLE (\w+)", s)
        if m:
            table = m.group(1)
            text = " ".join(c for c in above if c and not set(c) <= set("=-"))
            if text:
                tables[table] = text
            above = []
            continue
        if s.startswith("--"):
            above.append(s.lstrip("-").strip())
            continue
        above = []
        if table and s.startswith(")"):
            table = None
        elif table:
            m = re.match(r"(\w+)\s+\w+.*?--\s*(.+)$", s)
            if m and m.group(1).upper() not in ("PRIMARY", "CHECK", "UNIQUE", "FOREIGN"):
                columns[(table, m.group(1))] = m.group(2).strip()
    return tables, columns


def ewkb_point(blob: bytes | None) -> str | None:
    """GeoPackage point blob -> hex EWKB with the SRID, as COPY accepts for geometry."""
    if blob is None:
        return None
    x, y = point_xy(blob)
    return (struct.pack("<BIi", 1, 1 | 0x20000000, SRS_ID) + struct.pack("<dd", x, y)).hex()


class Table:
    """A GeoPackage table and the Postgres definition worked out from its declared types and data."""

    def __init__(self, src: sqlite3.Connection, name: str, schema: str, target: str):
        self.name, self.schema, self.target = name, schema, target
        ddl = src.execute("SELECT sql FROM sqlite_master WHERE name = ?", (name,)).fetchone()[0]
        info = src.execute(f'PRAGMA table_info("{name}")').fetchall()
        self.columns = [c[1] for c in info]
        self.pk = [c[1] for c in sorted(info, key=lambda c: c[5]) if c[5]]
        self.not_null = {c[1] for c in info if c[3]}
        self.types = {}
        for _, col, declared, *_ in info:
            self.types[col] = self._type(src, col, (declared or "").upper(), ddl)
        self.uniques = []
        for _, index, unique, origin, _ in src.execute(f'PRAGMA index_list("{name}")'):
            cols = [r[2] for r in src.execute(f'PRAGMA index_info("{index}")')]
            if unique and cols != self.pk:
                self.uniques.append(cols)
        self.indexes = [[r[2] for r in src.execute(f'PRAGMA index_info("{index}")')]
                        for _, index, unique, origin, _ in src.execute(f'PRAGMA index_list("{name}")')
                        if not unique]
        self.fks = [(r[2], r[3], r[4]) for r in src.execute(f'PRAGMA foreign_key_list("{name}")')]

    def _type(self, src, col, declared, ddl) -> str:
        if declared == "POINT":
            return f"geometry(Point, {SRS_ID})"
        if declared == "REAL":
            return "double precision"
        if declared == "INTEGER":
            if re.search(rf"\b{col}\b[^,]*CHECK \({col} IN \(0,\s*1\)\)", ddl):
                return "boolean"
            return "bigint"
        # dates are stored as ISO text in the GeoPackage: use a date type when every value is one
        # (by name when the column is empty in this harvest)
        if re.search(r"_date$|lifespan", col, re.I):
            values = [v for (v,) in src.execute(f'SELECT DISTINCT "{col}" FROM "{self.name}" WHERE "{col}" IS NOT NULL')]
            if not values:
                return "timestamptz" if "lifespan" in col else "date"
            if all(isinstance(v, str) and DATE.match(v) for v in values):
                return "date"
            if all(isinstance(v, str) and TIMESTAMP.match(v) for v in values):
                return "timestamptz"
        return "text"

    @property
    def qname(self):
        return sql.Identifier(self.schema, self.target)

    def create(self) -> sql.Composed:
        cols = [sql.SQL("{} {}{}").format(sql.Identifier(c), sql.SQL(self.types[c]),
                                          sql.SQL(" NOT NULL") if c in self.not_null or c in self.pk else sql.SQL(""))
                for c in self.columns]
        if self.pk:
            cols.append(sql.SQL("PRIMARY KEY ({})").format(sql.SQL(", ").join(map(sql.Identifier, self.pk))))
        for u in self.uniques:
            cols.append(sql.SQL("UNIQUE ({})").format(sql.SQL(", ").join(map(sql.Identifier, u))))
        return sql.SQL("CREATE TABLE {} (\n  {}\n)").format(self.qname, sql.SQL(",\n  ").join(cols))

    def rows(self, src: sqlite3.Connection):
        geoms = [i for i, c in enumerate(self.columns) if self.types[c].startswith("geometry")]
        bools = [i for i, c in enumerate(self.columns) if self.types[c] == "boolean"]
        cols = ", ".join(f'"{c}"' for c in self.columns)
        for row in src.execute(f'SELECT {cols} FROM "{self.name}"'):
            row = list(row)
            for i in geoms:
                row[i] = ewkb_point(row[i])
            for i in bools:
                row[i] = None if row[i] is None else bool(row[i])
            yield row


def views(schema: str) -> list[sql.Composed]:
    s = sql.Identifier(schema)
    out = []
    for table, mtype in (("ore_reserve", "Reserve"), ("ore_resource", "Resource")):
        out.append(sql.SQL("CREATE VIEW {}.{} AS SELECT id, observation_id, measure_type, category_uri, category_label, "
                           "ore_value, ore_uom, includes_reserves, includes_resources, data_origin "
                           "FROM {}.ore_measure WHERE measure_type = {}")
                   .format(s, sql.Identifier(table), s, sql.Literal(mtype)))
    out.append(sql.SQL("CREATE VIEW {}.mo_child AS SELECT 'child.' || c.id AS id, p.id AS parent_id, "
                       "c.identifier AS child_identifier, c.name AS child_title, p.shape "
                       "FROM {}.mineral_occurrence c JOIN {}.mineral_occurrence p ON c.parent_href = p.identifier")
               .format(s, s, s))
    for table, col, uom_sql, name in QUANTITY_PROPS:
        out.append(sql.SQL("CREATE VIEW {}.{} AS SELECT id || {} AS id, id AS owner_id, {} AS value, {} AS uom "
                           "FROM {}.{} WHERE {} IS NOT NULL AND ({}) IS NOT NULL")
                   .format(s, sql.Identifier(f"q_{name}"), sql.Literal(f".{name}"), sql.Identifier(col),
                           sql.SQL(uom_sql), s, sql.Identifier(table), sql.Identifier(col), sql.SQL(uom_sql)))
    return out


def prepare_schema(cur, schema: str):
    """Drop the schema if this loader made it (or it is empty), then create it afresh."""
    row = cur.execute("SELECT obj_description(oid, 'pg_namespace'), "
                      "(SELECT count(*) FROM pg_class WHERE relnamespace = n.oid) "
                      "FROM pg_namespace n WHERE nspname = %s", (schema,)).fetchone()
    if row:
        comment, objects = row
        if not (comment or "").startswith(MARKER) and objects:
            raise SystemExit(f"Schema {schema!r} exists and was not created by this loader; "
                             "choose another name (--schema / --lite-schema) or drop it yourself.")
        cur.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(schema)))
    cur.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(schema)))


def load(gpkg: Path, dsn: str, schema: str = "erml", lite_schema: str = "erl") -> dict[str, int]:
    src = sqlite3.connect(f"file:{gpkg}?mode=ro", uri=True)
    names = [n for (n,) in src.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'gpkg_%' "
        "AND name NOT LIKE 'rtree_%' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
    tables = [Table(src, n, lite_schema if n in LITE else schema, LITE.get(n, n))
              for n in names if n not in DERIVED]
    table_comments, column_comments = schema_comments()
    counts = {}
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.execute("CREATE EXTENSION IF NOT EXISTS postgis")
        for s in dict.fromkeys((schema, lite_schema)):
            prepare_schema(cur, s)
        for t in tables:
            cur.execute(t.create())
            with cur.copy(sql.SQL("COPY {} ({}) FROM STDIN").format(
                    t.qname, sql.SQL(", ").join(map(sql.Identifier, t.columns)))) as copy:
                n = 0
                for row in t.rows(src):
                    copy.write_row(row)
                    n += 1
            counts[f"{t.schema}.{t.target}"] = n
        by_name = {t.name: t for t in tables}
        for t in tables:
            for ref_table, col, ref_col in t.fks:
                ref = by_name[ref_table]
                cur.execute(sql.SQL("ALTER TABLE {} ADD FOREIGN KEY ({}) REFERENCES {} ({})").format(
                    t.qname, sql.Identifier(col), ref.qname, sql.Identifier(ref_col)))
            indexed = {tuple(i) for i in t.indexes} | {(fk[1],) for fk in t.fks}
            for cols in sorted(indexed):
                cur.execute(sql.SQL("CREATE INDEX ON {} ({})").format(
                    t.qname, sql.SQL(", ").join(map(sql.Identifier, cols))))
            for c, typ in t.types.items():
                if typ.startswith("geometry"):
                    cur.execute(sql.SQL("CREATE INDEX ON {} USING gist ({})").format(t.qname, sql.Identifier(c)))
            if t.name in table_comments:
                cur.execute(sql.SQL("COMMENT ON TABLE {} IS {}").format(t.qname, sql.Literal(table_comments[t.name])))
            for c in t.columns:
                if (t.name, c) in column_comments:
                    cur.execute(sql.SQL("COMMENT ON COLUMN {}.{} IS {}").format(
                        t.qname, sql.Identifier(c), sql.Literal(column_comments[(t.name, c)])))
        for v in views(schema):
            cur.execute(v)
        # GeoTools reads view keys from this table (PostGIS store "Primary key metadata table"):
        # App-Schema joining sorts on the key and loses nested rows without one
        cur.execute(sql.SQL("CREATE TABLE {}.gt_pk_metadata (table_schema text NOT NULL, table_name text NOT NULL, "
                            "pk_column text NOT NULL, pk_column_idx integer, pk_policy text, pk_sequence text, "
                            "UNIQUE (table_schema, table_name, pk_column))").format(sql.Identifier(schema)))
        with cur.copy(sql.SQL("COPY {}.gt_pk_metadata (table_schema, table_name, pk_column, pk_column_idx, pk_policy) "
                              "FROM STDIN").format(sql.Identifier(schema))) as copy:
            for view in sorted(DERIVED):
                copy.write_row((schema, view, "id", 1, "assigned"))
        # the web app's ERML 3.0 JSON (db/erml_json.sql), published by GeoServer as ermljson:*
        prepare_schema(cur, JSON_SCHEMA)
        cur.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(schema)))
        cur.execute(ERML_JSON_SQL.read_text().replace("erml.", f'"{schema}".'))
        cur.execute("RESET search_path")
        for s in dict.fromkeys((schema, lite_schema, JSON_SCHEMA)):
            cur.execute(sql.SQL("COMMENT ON SCHEMA {} IS {}").format(
                sql.Identifier(s), sql.Literal(f"{MARKER}: replaced on every load")))
        cur.execute("ANALYZE")
    return counts


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("gpkg", type=Path, help="GeoPackage written by tools/harvest_ga_wfs.py")
    ap.add_argument("--postgres", required=True, metavar="DSN",
                    help='libpq connection string or URI, e.g. "postgresql://user@localhost/erml" ("" = PG* env)')
    ap.add_argument("--schema", default="erml", help="schema for the ERML tables (default erml)")
    ap.add_argument("--lite-schema", default="erl", help="schema for the ERML-Lite tables (default erl)")
    args = ap.parse_args()
    for name, n in load(args.gpkg, args.postgres, args.schema, args.lite_schema).items():
        print(f"  {name:40} {n:>6}")


if __name__ == "__main__":
    main()
