"""Constants and helpers shared by the build tools."""
from __future__ import annotations

import re
import sqlite3
import struct

CGI = "http://resource.geosciml.org/classifier/cgi"
OGC_NIL = "http://www.opengis.net/def/nil/OGC/0"

# Identifiers minted for this test service, kept distinct from GA's PIDs.
ID_BASE = "http://example.org/erml3-test/id"
# Features built from GA data, as the static site encodes them (erml-schema.ts GA_IDENTIFIER_BASE);
# synthetic ones stay directly under ID_BASE.
GA_ID_BASE = f"{ID_BASE}/ga"
# Placeholder code lists for ERML 3.0 code lists with no published CGI scheme.
LOCAL_DEF = "http://example.org/erml3-test/def"

SRS_ID = 4283

# Optional swe:Quantity properties. Each is published by chaining from its own table q_<name>
# (id, owner_id, value, uom) holding only non-NULL values, so a missing value omits the property.
# Inline mapping cannot do this: swe:uom has attributes only and needs encodeIfEmpty, which writes
# an empty <swe:Quantity><swe:uom/> for NULLs, and App-Schema writes children even under xsi:nil.
# (source table, value column, SQL unit expression, name)
QUANTITY_PROPS = [
    ("mapped_feature", "positional_accuracy_m", "'m'", "mf_positional_accuracy"),
    ("mining_feature_occurrence", "positional_accuracy_m", "'m'", "mfo_positional_accuracy"),
    ("commodity_measure", "commodity_amount_value", "commodity_amount_uom", "cm_commodity_amount"),
    ("commodity_measure", "cut_off_grade_value", "cut_off_grade_uom", "cm_cut_off_grade"),
    ("commodity_measure", "grade_value", "grade_uom", "cm_grade"),
    ("product", "production_value", "production_uom", "product_production"),
    ("product", "recovery_value", "recovery_uom", "product_recovery"),
    ("mining_activity", "ore_processed_value", "ore_processed_uom", "ma_ore_processed"),
    ("processing_activity", "ore_processed_value", "ore_processed_uom", "pa_ore_processed"),
    ("mining_waste", "waste_amount_value", "waste_amount_uom", "mw_waste_amount"),
    ("geologic_event", "older_bound_ma", "'Ma'", "ge_older_bound"),
    ("geologic_event", "younger_bound_ma", "'Ma'", "ge_younger_bound"),
]


def slug(label: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-")


def gpkg_point(lon: float, lat: float, srs_id: int = SRS_ID) -> bytes:
    """GeoPackage binary geometry: 'GP', version 0, flags (little endian, envelope [minx,maxx,miny,maxy]),
    srs_id, envelope, WKB point. The envelope lets readers (GeoTools ST_MinX etc.) filter without parsing WKB."""
    flags = 0b00000011  # bit 0: little endian; bits 1-3: envelope type 1
    return (b"GP" + bytes([0, flags]) + struct.pack("<i", srs_id)
            + struct.pack("<dddd", lon, lon, lat, lat)
            + struct.pack("<BIdd", 1, 1, lon, lat))


def point_xy(blob: bytes) -> tuple[float, float]:
    """(x, y) of a GeoPackage point blob written with or without an envelope."""
    env_type = (blob[3] >> 1) & 0b111
    offset = 8 + {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[env_type]
    return struct.unpack_from("<dd", blob, offset + 5)


def insert(db: sqlite3.Connection, table: str, **cols) -> None:
    names = ",".join(cols)
    marks = ",".join("?" * len(cols))
    db.execute(f"INSERT INTO {table} ({names}) VALUES ({marks})", tuple(cols.values()))
