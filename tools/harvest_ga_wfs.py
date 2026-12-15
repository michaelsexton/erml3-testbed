#!/usr/bin/env python3
"""Build an EarthResourceML 3.0 shaped GeoPackage for GeoServer App-Schema from the complete
Geoscience Australia EarthResource WFS (full ERML 2.0 feature types), then add a clearly flagged
synthetic layer for the parts of ERML 3.0 that GA cannot supply.

Sources (every feature of each type, fetched in pages and cached in data/raw/full/)
  er:Commodity           requested first, every run that talks to GA: GA's App-Schema chains
                         er:Commodity into er:MineralOccurrence and fails with "Feature type
                         ...Commodity not found" until er:Commodity is loaded (known GeoServer issue).
  er:MineralOccurrence   all occurrences, including deposit zones (GA publishes zones both as
                         top-level features and inline under their deposit's er:child; only the
                         top-level copies are used, deposit -> zone links are rebuilt from er:parent).
                         Resource estimates come from each occurrence's own er:oreAmount.
  er:Mine                all mines
  er:MiningActivity      all activities; links to mines / occurrences GA does not publish keep GA PIDs
  ama:ReservesAndResources   reserves and resource gaps, attached to the zone
                         (ZONE_ENO) when it is harvested, else to the deposit (ENO)
  ama:MineralDepositTemporalControls   geological setting and temporal controls of the deposits:
                         mineralising events and their ages, host and igneous units, provinces,
                         alteration, metamorphism (tools/geologic_setting.py)
  ama:ProcessingPlants, ama:MineWaste, ama:MineWasteGeochem   GA's processing plants, mine waste
                         sites and their geochemistry (tools/ga_plants_waste.py); they replace the
                         synthetic plants and waste of the mines and activities they cover
  stratunit:StratigraphicUnit   (services.ga.gov.au/gis/stratunits) the units those deposits name,
                         for their ages and lithologies
  ICS chart              pinned SKOS Turtle of the International Chronostratigraphic Chart, to name
                         numeric ages (tools/ics_chart.py)

Usage
    .venv/bin/python tools/harvest_ga_wfs.py                  # cached responses if present
    .venv/bin/python tools/harvest_ga_wfs.py --refresh        # re-download from GA
    .venv/bin/python tools/harvest_ga_wfs.py --limit 500      # first N occurrences and mines (development)
    .venv/bin/python tools/harvest_ga_wfs.py --no-synthetic   # GA-derived content only
    .venv/bin/python tools/harvest_ga_wfs.py --refresh --postgres "postgresql://user@localhost/erml"
                    # load into PostgreSQL / PostGIS (schemas erml + erl, see tools/pg_load.py); the
                    # GeoPackage is then only a temporary staging file unless --out is given
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sqlite3
import sys
import tempfile
import time
from collections import Counter, defaultdict
from copy import deepcopy
from pathlib import Path

import requests
from lxml import etree

sys.path.insert(0, str(Path(__file__).resolve().parent))
import cgi_vocab  # noqa: E402
import erml_lite  # noqa: E402
import ga_plants_waste  # noqa: E402
import geologic_setting  # noqa: E402
import ics_chart  # noqa: E402
import synthesize  # noqa: E402
from common import (CGI, GA_ID_BASE, ID_BASE, OGC_NIL, QUANTITY_PROPS, SRS_ID, gpkg_point,  # noqa: E402
                    insert, point_xy, slug)

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
SCHEMA = ROOT / "db" / "schema.sql"
DEFAULT_OUT = ROOT / "data" / "erml3.gpkg"

WFS = "https://services.ga.gov.au/gis/earthresource/wfs"
STRAT_WFS = "https://services.ga.gov.au/gis/stratunits/wfs"
GA_PID = "http://pid.geoscience.gov.au/id/feature/ga/er"
ERML_XSD_COMMIT = "029e97f9e679dd30094c11cb4bd9f71ed957342a"  # develop: ProcessingPlant status fix

NS = {
    "er": "http://xmlns.earthresourceml.org/EarthResource/2.0",
    "gsml": "http://xmlns.geosciml.org/GeoSciML-Core/3.2",
    "gsmlu": "http://xmlns.geosciml.org/Utilities/3.2",
    "gml": "http://www.opengis.net/gml/3.2",
    "swe": "http://www.opengis.net/swe/2.0",
    "xlink": "http://www.w3.org/1999/xlink",
    "xsi": "http://www.w3.org/2001/XMLSchema-instance",
}
XLINK_HREF = f"{{{NS['xlink']}}}href"
XLINK_TITLE = f"{{{NS['xlink']}}}title"
XSI_NIL = f"{{{NS['xsi']}}}nil"
GML_ID = f"{{{NS['gml']}}}id"

SRS_WKT = (
    'GEOGCS["GDA94",DATUM["Geocentric_Datum_of_Australia_1994",'
    'SPHEROID["GRS 1980",6378137,298.257222101,AUTHORITY["EPSG","7019"]],'
    'TOWGS84[0,0,0,0,0,0,0],AUTHORITY["EPSG","6283"]],'
    'PRIMEM["Greenwich",0,AUTHORITY["EPSG","8901"]],'
    'UNIT["degree",0.0174532925199433,AUTHORITY["EPSG","9122"]],'
    'AUTHORITY["EPSG","4283"]]'
)

UOM_FIX = {"Kt": "kt", "Kg/t": "kg/t", "Mton": "Mt"}
# GA uom vocabulary tails (http://pid.geoscience.gov.au/def/voc/ga/uom/<tail>) -> unit code
UOM_TAIL = {"t": "t", "kt": "kt", "Kt": "kt", "Mt": "Mt", "g_t": "g/t", "kg_t": "kg/t", "percent": "%",
            "ppm": "ppm", "ppb": "ppb", "m": "m", "metre": "m", "kg": "kg", "g": "g", "oz": "oz", "Moz": "Moz"}

# GA er:shape labels (no identifier) -> CGI earth-resource-shape concept; None = nil
SHAPE_FIX = {"irregular": "irregular", "tabular": "tabular", "lenticular": "lensoidal",
             "pipe-like/cylindrical": "cylindrical", "unknown": None}

# ama:ReservesAndResources classification method labels -> CGI concept
CLASSIFICATION_METHOD = {
    "JORC code": "jorc-code",
    "JORC code 2012": "jorc-code",
    "SAMREC": "samrec-code",
    "S-K 1300 (US SEC)": "sec-guide",  # S-K 1300 superseded SEC Industry Guide 7; nearest concept
    "NI 43-101": "ni-43-101",
    "Pre-JORC": "non-compliant-resource-estimate",  # estimate predating the JORC code; nearest concept
}

# ama:ReservesAndResources columns with unambiguous CGI categories.
RESERVE_CATEGORIES = [
    ("PROVEN_RESERVES", "PROVEN_GRADE", "reserve-assessment-category/proved-ore-reserves"),
    ("PROBABLE_RESERVES", "PROBABLE_GRADE", "reserve-assessment-category/probable-ore-reserves"),
    ("PROVEN_PROBABLE_RESERVES", "PROVEN_PROBABLE_GRADE",
     "reserve-assessment-category/proved-and-probable-ore-reserves"),
]
RESOURCE_CATEGORIES = [
    ("MEASURED_RESOURCES", "MEASURED_GRADE", "resource-assessment-category/measured-mineral-resource"),
    ("INDICATED_RESOURCES", "INDICATED_GRADE", "resource-assessment-category/indicated-mineral-resource"),
    ("MEASURED_INDICATED_RESOURCES", "MEASURED_INDICATED_GRADE",
     "resource-assessment-category/measured-and-indicated-mineral-resource"),
    ("INFERRED_RESOURCES", "INFERRED_GRADE", "resource-assessment-category/inferred-mineral-resource"),
]



# ---------------------------------------------------------------------------
# HTTP with on-disk cache
# ---------------------------------------------------------------------------
class Fetcher:
    def __init__(self, refresh: bool):
        self.refresh = refresh
        self.primed = False
        self.session = requests.Session()
        self.session.headers["User-Agent"] = "erml3-test-harvester/0.3"
        RAW.mkdir(parents=True, exist_ok=True)

    def _get(self, params: dict, json_out: bool, url: str = WFS) -> requests.Response:
        base = {"service": "WFS", "version": "2.0.0", "request": "GetFeature"}
        if json_out:
            base["outputFormat"] = "application/json"
        return self.session.get(url, params={**base, **params}, timeout=300)

    def prime_commodity(self):
        """Load GA's er:Commodity type so er:MineralOccurrence's chained commodities resolve."""
        if not self.primed:
            r = self._get({"typeNames": "er:Commodity", "count": 1}, json_out=False)
            if b"ExceptionReport" in r.content[:500]:
                raise RuntimeError(f"er:Commodity request failed: {r.text[:300]}")
            self.primed = True

    def get_json(self, cache_name: str, params: dict, url: str = WFS) -> dict:
        path = RAW / f"{cache_name}.json"
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and not self.refresh:
            return json.loads(path.read_text())
        r = None
        for attempt in range(4):
            r = self._get(params, json_out=True, url=url)
            if r.ok and r.text.lstrip().startswith("{"):
                path.write_text(r.text)
                return r.json()
            time.sleep(2 ** attempt)
        raise RuntimeError(f"WFS request failed for {cache_name}: {r.status_code} {r.text[:300]}")

    def get_xml(self, cache_name: str, params: dict) -> etree._Element:
        path = RAW / f"{cache_name}.xml"
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.exists() and not self.refresh:
            return etree.parse(str(path)).getroot()
        self.prime_commodity()
        r = None
        for attempt in range(4):
            r = self._get(params, json_out=False)
            if r.ok and b"FeatureCollection" in r.content[:600]:
                path.write_bytes(r.content)
                return etree.fromstring(r.content)
            if b"Commodity not found" in r.content:
                self.primed = False
                self.prime_commodity()
            time.sleep(2 ** attempt)
        raise RuntimeError(f"WFS request failed for {cache_name}: {r.status_code} {r.text[:300]}")


def chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def tail_id(uri: str | None) -> str | None:
    return uri.strip().rstrip("/").split("/")[-1] if uri else None


def clean(uri: str | None) -> str | None:
    return uri.strip() if uri and uri.strip() else None


def norm_label(s: str) -> str:
    return re.sub(r"[\s\-]+", " ", s.lower()).strip()


def uom(code: str | None) -> str | None:
    return UOM_FIX.get(code, code) if code else None


def date_or_none(value: str | None) -> str | None:
    # GA uses 1900-01-01 as a "no start date" placeholder in MiningActivity.
    if not value or value.startswith("1900-01-01"):
        return None
    return value[:10]


def is_nil(el) -> bool:
    return el is None or el.get(XSI_NIL) == "true"


def text(el, path: str) -> str | None:
    v = el.findtext(path, namespaces=NS)
    return v.strip() if v and v.strip() else None


def category(el) -> tuple[str | None, str | None]:
    """(identifier, label) of a swe:Category inside el, or of el's xlink:href/title."""
    if is_nil(el):
        return None, None
    cat = el.find(".//swe:Category", NS)
    if cat is not None:
        return clean(cat.findtext("swe:identifier", namespaces=NS)), text(cat, "swe:label")
    return clean(el.get(XLINK_HREF)), clean(el.get(XLINK_TITLE))


def href(el, path: str) -> str | None:
    """xlink:href of the child at path (None if missing or nil). Note: lxml elements without
    children are falsy, so never write `el.find(...) or default`."""
    child = el.find(path, NS)
    return None if is_nil(child) else clean(child.get(XLINK_HREF))


def uom_code(el) -> str | None:
    u = el.find("swe:uom", NS) if el is not None else None
    if u is None:
        return None
    if u.get("code"):
        return uom(u.get("code"))
    tail = tail_id(u.get(XLINK_HREF))
    return UOM_TAIL.get(tail, tail.replace("_", "/") if tail else None)


def quantity(el, stats: Counter) -> tuple[float | None, str | None]:
    """Value + unit of a gsmlu:GSML_QuantityRange or swe:Quantity under el (ranges collapse to lower)."""
    if is_nil(el):
        return None, None
    rng = el.find("gsmlu:GSML_QuantityRange", NS)
    if rng is not None:
        lo, hi = text(rng, "gsmlu:lowerValue"), text(rng, "gsmlu:upperValue")
        if lo is None:
            return None, None
        if hi is not None and hi != lo:
            stats["quantity ranges with lower != upper (lower kept)"] += 1
        return float(lo), uom_code(rng)
    q = el.find("swe:Quantity", NS)
    if q is not None and text(q, "swe:value") is not None:
        return float(text(q, "swe:value")), uom_code(q)
    return None, None


def point(el) -> tuple[float, float] | None:
    """(lon, lat) from a gml:Point in EPSG:4283 URN axis order (lat lon)."""
    pos = el.findtext(".//gml:Point/gml:pos", namespaces=NS) if el is not None else None
    if not pos:
        return None
    lat, lon = map(float, pos.split()[:2])
    return lon, lat


def members(root, local: str) -> list:
    return [m[0] for m in root.findall("wfs:member", {"wfs": "http://www.opengis.net/wfs/2.0"})
            if len(m) and m[0].tag == f"{{{NS['er']}}}{local}"]


class Vocab:
    """Look-ups against the CGI concept index."""

    def __init__(self, index: dict):
        self.index = index
        self.by_scheme_label: dict[tuple[str, str], str] = {}
        for uri, v in index.items():
            scheme = uri.split("/cgi/")[-1].split("/")[0]
            self.by_scheme_label[(scheme, norm_label(v["label"]))] = uri

    def concept(self, path: str) -> str:
        uri = f"{CGI}/{path}"
        if uri not in self.index:
            raise KeyError(f"not a CGI concept: {uri}")
        return uri

    def known(self, uri: str | None) -> bool:
        return bool(uri) and uri in self.index

    def lookup(self, scheme: str, label: str | None) -> str | None:
        return self.by_scheme_label.get((scheme, norm_label(label))) if label else None

    def label(self, uri: str) -> str:
        return self.index[uri]["label"]


# ---------------------------------------------------------------------------
# harvest
# ---------------------------------------------------------------------------
def fetch_all_xml(f: Fetcher, type_name: str, local: str, page: int, limit: int | None) -> dict[int, object]:
    """Every feature of a GA ERML type, paged with count/startIndex (cached per page). Keyed by GA id.

    GA's GeoServer writes each feature once per response: a zone already inlined under its deposit's
    er:child comes back as an empty <er:MineralOccurrence/> placeholder at top level, and inline children
    can reach features on other pages (and nest a level deeper). So every element of the type that
    carries a gml:id is collected, wherever it appears; each kept copy has its nested er:child content
    removed (deposit -> zone links are rebuilt from the zones' er:parent)."""
    tag = f"{{{NS['er']}}}{local}"
    out: dict[int, object] = {}
    matched = None
    start = 0
    name = type_name.split(":")[1].lower()
    while True:
        root = f.get_xml(f"full/{name}_{start:06d}_{page}", {"typeNames": type_name, "count": page,
                                                              "startIndex": start})
        if matched is None:
            matched = int(root.get("numberMatched") or 0)
        returned = int(root.get("numberReturned") or 0)
        for el in root.iter(tag):
            gid = el.get(GML_ID)
            if not gid:
                continue  # placeholder for a feature written elsewhere in the response
            key = int(gid.rsplit(".", 1)[1])
            if key in out:
                continue
            copy = deepcopy(el)
            for child in copy.findall("er:child", NS):
                for sub in list(child):
                    child.remove(sub)
            out[key] = copy
        start += page
        print(f"\r  {type_name}: {len(out)} distinct / {matched}", end="", flush=True)
        if returned == 0 or start >= matched or (limit and len(out) >= limit):
            break
        del root
    print()
    if not limit and len(out) != matched:
        raise RuntimeError(f"{type_name}: harvested {len(out)} distinct features, GA reports {matched}")
    if limit:
        out = dict(sorted(out.items())[:limit])
    return out


def harvest(f: Fetcher, limit: int | None):
    mos = fetch_all_xml(f, "er:MineralOccurrence", "MineralOccurrence", 500, limit)
    mines = fetch_all_xml(f, "er:Mine", "Mine", 500, limit)
    acts = f.get_json("mining_activity_all", {"typeNames": "er:MiningActivity", "count": 5000})["features"]
    print(f"  er:MiningActivity: {len(acts)}")


    reserves, start = [], 0
    while True:
        page = f.get_json(f"full/reserves_{start:06d}", {"typeNames": "ama:ReservesAndResources", "count": 5000,
                                                        "startIndex": start, "sortBy": "GRADE_NO"})
        reserves += page["features"]
        start += 5000
        if not page["features"] or start >= page.get("numberMatched", 0):
            break
    print(f"  ama:ReservesAndResources rows: {len(reserves)}")
    return mos, mines, acts, reserves


def harvest_plants_waste(f: Fetcher) -> tuple[list[dict], list[dict], list[dict]]:
    """GA's processing plants, mine waste sites and mine waste geochemistry."""
    out = []
    for type_name, sort in (("ama:ProcessingPlants", "ENO"), ("ama:MineWaste", "ENO"),
                            ("ama:MineWasteGeochem", "SAMPLENO")):
        records = [x["properties"] for x in f.get_json(
            f"full/{type_name.split(':')[1].lower()}", {"typeNames": type_name, "count": 10000, "sortBy": sort})["features"]]
        print(f"  {type_name}: {len(records)}")
        out.append(records)
    return tuple(out)


def harvest_setting(f: Fetcher) -> tuple[list[dict], dict[int, dict]]:
    """GA's temporal controls of the deposits, and the stratigraphic units they name."""
    records = [x["properties"] for x in f.get_json(
        "full/temporal_controls", {"typeNames": "ama:MineralDepositTemporalControls", "count": 5000,
                                   "sortBy": "DEPOSIT_ENO"})["features"]]
    print(f"  ama:MineralDepositTemporalControls: {len(records)}")
    stratnos = sorted({int(float(r[k])) for r in records for k in r if k.endswith("_ROCK_STRATNO") and r[k]})
    units: dict[int, dict] = {}
    for i, batch in enumerate(chunks(stratnos, 100)):
        page = f.get_json(f"full/stratunits_{i:03d}", {
            "typeNames": "stratunit:StratigraphicUnit", "count": 1000,
            "CQL_FILTER": f"STRATNO IN ({','.join(map(str, batch))})"}, url=STRAT_WFS)
        for x in page["features"]:
            units[int(float(x["properties"]["STRATNO"]))] = x["properties"]
    print(f"  stratunit:StratigraphicUnit: {len(units)} of {len(stratnos)} referenced units")
    return records, units


# ---------------------------------------------------------------------------
# remap to ERML 3.0 tables
# ---------------------------------------------------------------------------
class Builder:
    def __init__(self, db: sqlite3.Connection, vocab: Vocab, mo_keys, mine_keys):
        self.db = db
        self.v = vocab
        self.harvested = {"mineraloccurrence": set(mo_keys), "mine": set(mine_keys)}
        self.commodities: dict[str, dict[str, str]] = defaultdict(dict)  # mo_id -> key -> commodity id
        self.next_rank_index: Counter = Counter()  # mo_id -> commodities added (orders gml:ids)
        self.stats: Counter = Counter()
        self.estimates: dict[tuple, dict] = {}  # observation key -> {"meta": ..., "measures": [...]}

    def ref(self, kind: str, href: str | None) -> str | None:
        """Our identifier if the referenced GA feature is in the harvest, else the GA PID."""
        href = clean(href)
        if not href:
            return None
        key = tail_id(href)
        if key and key.isdigit() and int(key) in self.harvested[kind] and f"/{kind}/" in href:
            return f"{GA_ID_BASE}/{kind}/{key}"
        return href

    # ----- commodities -------------------------------------------------
    def add_commodity(self, mo_id, key, uri, label, rank, ga_uri, origin):
        uri = clean(uri)
        code = tail_id(uri)
        if code in self.commodities[mo_id]:
            return self.commodities[mo_id][code]
        # gml:id carries a zero-padded position in rank order, so App-Schema's chained order (by id)
        # is rank order and the WMS style can use er:commodityDescription[1]. gml:identifier is rank-free.
        self.next_rank_index[mo_id] += 1
        cid = f"commodity.{key}.{self.next_rank_index[mo_id]:02d}.{code}"
        insert(self.db, "commodity", id=cid, identifier=f"{GA_ID_BASE}/commodity/{key}/{code}",
               mineral_occurrence_id=mo_id, commodity_uri=uri,
               commodity_label=self.v.label(uri) if self.v.known(uri) else label, commodity_rank=rank,
               ga_source_uri=ga_uri, data_origin=origin)
        for k in (code, norm_label(label or ""), norm_label(self.v.label(uri)) if self.v.known(uri) else None):
            if k:
                self.commodities[mo_id][k] = cid
        return cid

    def commodity_for(self, mo_id, key, label, ga_uri=None) -> str | None:
        """Find a commodity of this occurrence by label, or add one (ga-derived)."""
        found = self.commodities[mo_id].get(norm_label(label or ""))
        if found:
            return found
        uri = self.v.lookup("commodity-code", label)
        if not uri:
            self.stats[f"commodity with no CGI commodity-code skipped: {label!r}"] += 1
            return None
        found = self.commodities[mo_id].get(tail_id(uri))
        if found:
            return found
        rank = max([r for (r,) in self.db.execute(
            "SELECT commodity_rank FROM commodity WHERE mineral_occurrence_id=? AND commodity_rank IS NOT NULL",
            (mo_id,))] or [0]) + 1
        return self.add_commodity(mo_id, key, uri, label, rank, ga_uri, "ga-derived")

    # ----- mineral occurrence -------------------------------------------
    def mineral_occurrence(self, key: int, mo):
        mo_id = f"mineraloccurrence.{key}"
        om_uri, om_label = category(mo.find("gsml:observationMethod", NS))
        type_el = mo.find("er:type", NS)
        type_uri = clean(type_el.get(XLINK_HREF)) if not is_nil(type_el) else None
        if type_uri and not self.v.known(type_uri):
            self.stats[f"non-CGI er:type dropped: {type_uri}"] += 1
            type_uri = None
        dm_title = None
        dm_el = mo.find("er:classification/er:MineralDepositModel/er:mineralDepositType", NS)
        if dm_el is not None and not is_nil(dm_el):
            dm_title = clean(dm_el.get(XLINK_TITLE))
        dm_uri = self.v.lookup("mineral-deposit-model", dm_title)
        if dm_title and not dm_uri:
            self.stats[f"deposit model with no CGI match: {dm_title}"] += 1
        parent = mo.find("er:parent", NS)
        insert(self.db, "mineral_occurrence", id=mo_id, identifier=f"{GA_ID_BASE}/mineraloccurrence/{key}",
               name=text(mo, "gml:name"),
               observation_method_uri=om_uri, observation_method_label=om_label,
               parent_href=None if is_nil(parent) else self.ref("mineraloccurrence", parent.get(XLINK_HREF)),
               parent_title=None if is_nil(parent) else clean(parent.get(XLINK_TITLE)),
               type_uri=type_uri, type_label=self.v.label(type_uri) if type_uri else None,
               deposit_model_uri=dm_uri, deposit_model_label=dm_title if dm_uri else None,
               begin_lifespan_version=text(mo, "er:beginLifespanVersion"),
               end_lifespan_version=None if is_nil(mo.find("er:endLifespanVersion", NS))
               else text(mo, "er:endLifespanVersion"),
               ga_source_uri=text(mo, "gml:identifier"), data_origin="ga-harvest")

        # gsml:occurrence -> gsmlb:MappedFeature
        mf = mo.find("gsml:occurrence/gsml:MappedFeature", NS)
        lonlat = point(mf)
        if lonlat is None:
            raise ValueError(f"{mo_id}: no MappedFeature point")
        mf_uri, mf_label = category(mf.find("gsml:observationMethod", NS))
        acc, _ = quantity(mf.find("gsml:positionalAccuracy", NS), self.stats)
        insert(self.db, "mapped_feature", id=f"mappedfeature.{key}", mineral_occurrence_id=mo_id,
               observation_method_uri=mf_uri, observation_method_label=mf_label,
               positional_accuracy_m=acc, shape=gpkg_point(*lonlat))

        # er:expression / er:form / er:shape
        for prop, table in (("expression", "er_expression"), ("form", "er_form"), ("shape", "er_shape")):
            n = 0
            for el in mo.findall(f"er:{prop}", NS):
                uri, label = category(el)
                origin = "ga-harvest"
                if prop == "shape" and not uri and label:
                    if label not in SHAPE_FIX:
                        self.stats[f"unmapped er:shape label: {label}"] += 1
                        continue
                    if SHAPE_FIX[label] is None:
                        continue
                    uri, origin = self.v.concept(f"earth-resource-shape/{SHAPE_FIX[label]}"), "ga-derived"
                if not uri:
                    continue
                if not self.v.known(uri):
                    self.stats[f"non-CGI er:{prop} dropped: {uri}"] += 1
                    continue
                n += 1
                insert(self.db, table, id=f"{prop}.{key}.{n}", mineral_occurrence_id=mo_id, uri=uri,
                       label=self.v.label(uri), data_origin=origin)

        # er:sourceReference (titles; GA gives xlink:href=nil + xlink:title)
        for n, el in enumerate([e for e in mo.findall("er:sourceReference", NS) if clean(e.get(XLINK_TITLE))], 1):
            insert(self.db, "source_citation", id=f"citation.{mo_id}.{n}", feature_id=mo_id,
                   title=clean(el.get(XLINK_TITLE)))

        # er:commodityDescription, in GA rank order
        comms = []
        for c in mo.findall("er:commodityDescription/er:Commodity", NS):
            c_uri = href(c, "er:commodity")
            rank = text(c, "er:commodityRank")
            comms.append((int(rank) if rank and rank.isdigit() else 999, c_uri, c))
        nil_commodity = None
        for rank, c_uri, c in sorted(comms, key=lambda t: (t[0], t[1] or "")):
            if c_uri and c_uri.lower().startswith(OGC_NIL.lower()):
                nil_commodity = nil_commodity or (rank, c)
                continue
            if not self.v.known(c_uri):
                self.stats[f"non-CGI commodity dropped: {c_uri}"] += 1
                continue
            self.add_commodity(mo_id, key, c_uri, clean(c.find("er:commodity", NS).get(XLINK_TITLE)),
                               None if rank == 999 else rank, text(c, "gml:identifier"), "ga-harvest")
        if not self.commodities[mo_id]:
            # er:commodityDescription is [1..*]: keep GA's "unknown" commodity (an OGC nil reference)
            rank, c = nil_commodity or (999, None)
            self.add_commodity(mo_id, key, f"{OGC_NIL}/unknown", "unknown", None if rank == 999 else rank,
                               text(c, "gml:identifier") if c is not None else None, "ga-derived")
            self.stats["occurrences whose only commodity is GA's 'unknown' (OGC nil)"] += 1

        # ore estimates GA attaches to this occurrence (zones are harvested as occurrences themselves)
        self.collect_erml_estimates(key, mo)
        return mo_id

    def collect_erml_estimates(self, key: int, mo):
        for amount in mo.findall("er:oreAmount", NS):
            for m in amount:
                mtype = etree.QName(m).localname
                if mtype not in ("Resource", "Reserve"):
                    self.stats[f"er:oreAmount/{mtype} not harvested"] += 1
                    continue
                method = href(m, "er:classificationMethodUsed")
                date = text(m, "er:date/gml:TimeInstant/gml:timePosition")
                src = m.find("er:sourceReference", NS)
                source = clean(src.get(XLINK_TITLE)) if src is not None else None
                cat = href(m, "er:category")
                ore_value, ore_uom = quantity(m.find("er:ore", NS), self.stats)
                if not (method and self.v.known(method) and cat and self.v.known(cat) and ore_value is not None):
                    self.stats["ERML ore measure skipped (missing/non-CGI method, category or tonnage)"] += 1
                    continue
                details = []
                for cm in m.findall("er:measureDetails/er:CommodityMeasure", NS):
                    coi = cm.find("er:commodityOfInterest", NS)
                    details.append({
                        "label": clean(coi.get(XLINK_TITLE)) if coi is not None else None,
                        "ga_uri": clean(coi.get(XLINK_HREF)) if coi is not None else None,
                        "grade": quantity(cm.find("er:grade", NS), self.stats),
                        "amount": quantity(cm.find("er:commodityAmount", NS), self.stats),
                        "cutoff": quantity(cm.find("er:cutOffGrade", NS), self.stats),
                    })
                if not details:  # er:measureDetails is [1..*] in 3.0 (GA has zeroed estimates without any)
                    self.stats["ERML ore measure skipped (no er:measureDetails)"] += 1
                    continue
                inc = text(m, "er:includesReserves")
                self.add_estimate(key, date, method, source, "ga-harvest", {
                    "type": mtype, "category": cat, "ore": (ore_value, ore_uom),
                    "includes_reserves": None if inc is None else int(inc == "true"),
                    "details": details, "source": "erml"})

    def add_estimate(self, key, date, method, source, origin, measure):
        # Same report = same occurrence, date and method. Source titles are not compared: ERML
        # gives "Title (Author)", ama gives "Title, Author (Year)" for the same report.
        okey = (key, date or "", method)
        est = self.estimates.setdefault(okey, {"key": key, "date": date, "method": method, "source": source,
                                               "origin": origin, "measures": []})
        if measure["source"] == "erml":  # prefer ERML's citation title
            est["source"] = source or est["source"]
        est["measures"].append(measure)

    def collect_ama_estimates(self, rows):
        """Fill reserves and resource gaps from ama:ReservesAndResources."""
        by_res = defaultdict(list)
        for r in rows:
            by_res[r["properties"]["RESOURCE_NO"]].append(r["properties"])
        for res_no, grades in by_res.items():
            p0 = grades[0]
            # Estimates belong to the zone when published as an occurrence, else to the deposit.
            target = next((k for k in (p0.get("ZONE_ENO"), p0.get("ENO"))
                           if k in self.harvested["mineraloccurrence"]), None)
            if target is None:
                self.stats["ama reports for occurrences not harvested"] += 1
                continue
            method = CLASSIFICATION_METHOD.get(p0["CLASSIFICATION_METHOD"])
            if not method:
                self.stats[f"unmapped classification method: {p0['CLASSIFICATION_METHOD']}"] += 1
                continue
            if p0.get("OTHER_RESOURCES") is not None:
                self.stats["AMA other resources skipped (no unambiguous CGI category)"] += 1
            date = p0.get("RECORD_DATE")
            method_uri = self.v.concept(f"classification-method-used/{method}")
            for measure_type, categories in (("Reserve", RESERVE_CATEGORIES), ("Resource", RESOURCE_CATEGORIES)):
                for tonnage_col, grade_col, category_path in categories:
                    tonnage = p0.get(tonnage_col)
                    if tonnage is None:
                        continue
                    inclusive = p0.get("INCLUSIVE")
                    self.add_estimate(target, date, method_uri, p0.get("RESOURCE_REF"),
                                      "ga-harvest" if method == slug(p0["CLASSIFICATION_METHOD"]) else "ga-derived", {
                                          "type": measure_type, "category": self.v.concept(category_path),
                                          "ore": (tonnage, uom(p0.get("TONNAGE_UNIT"))),
                                          "includes_reserves": int(inclusive == "Y") if inclusive in ("Y", "N") else None,
                                          "details": [{"label": g["COMMODITY_NAME"], "ga_uri": None,
                                                       "grade": (g.get(grade_col), uom(g.get("GRADE_UNIT"))),
                                                       "amount": (None, None), "cutoff": (None, None)}
                                                      for g in grades],
                                          "source": f"ama:ReservesAndResources RESOURCE_NO={res_no}"})

    def write_estimates(self):
        """Keep all dates, merging ERML and AMA measures by occurrence, date and method."""
        # A stable newest-first order keeps the newest observations at the start of each occurrence.
        kept = sorted(self.estimates, key=lambda k: (k[0], k[2] or ""))
        kept.sort(key=lambda k: k[1], reverse=True)
        kept.sort(key=lambda k: k[0])
        n_by_mo: Counter = Counter()
        n_om = n_cm = merged = 0
        for okey in kept:
            e = self.estimates[okey]
            key, mo_id = e["key"], f"mineraloccurrence.{e['key']}"
            n_by_mo[key] += 1
            obs_id = f"oremeasureobservation.{key}.{n_by_mo[key]}"
            # ERML is authoritative for an overlapping measure category when it can be published.
            erml_categories = {
                (m["type"], m["category"]) for m in e["measures"]
                if m["source"] == "erml" and m["ore"][1] and any(
                    norm_label(d["label"] or "") in self.commodities[mo_id]
                    or self.v.lookup("commodity-code", d["label"]) for d in m["details"])
            }
            measures = [
                m for m in e["measures"]
                if m["source"] == "erml" or (m["type"], m["category"]) not in erml_categories
            ]
            self.stats["AMA measures covered by ERML"] += len(e["measures"]) - len(measures)
            sources = {m["source"] for m in measures}
            merged += len(sources) > 1
            insert(self.db, "ore_measure_observation", id=obs_id,
                   identifier=f"{GA_ID_BASE}/oremeasureobservation/{key}/{n_by_mo[key]}", mineral_occurrence_id=mo_id,
                   classification_method_uri=e["method"], classification_method_label=self.v.label(e["method"]),
                   observation_date=e["date"], source_reference=e["source"],
                   ga_source_uri="; ".join(sorted(s if s != "erml" else f"{GA_PID}/mineraloccurrence/{key}"
                                                  for s in sources)),
                   data_origin=e["origin"])
            used: Counter = Counter()
            for m in measures:
                if not m["ore"][1]:  # no unit for the tonnage: not publishable as swe:Quantity, and not guessed
                    self.stats[f"ore measure skipped: tonnage without unit ({m['source'].split(' ')[0]})"] += 1
                    continue
                cslug = tail_id(m["category"])
                used[cslug] += 1
                om_id = f"{obs_id}.{cslug}" + (f".{used[cslug]}" if used[cslug] > 1 else "")
                insert(self.db, "ore_measure", id=om_id, observation_id=obs_id, measure_type=m["type"],
                       category_uri=m["category"], category_label=self.v.label(m["category"]),
                       ore_value=m["ore"][0], ore_uom=m["ore"][1],
                       includes_reserves=m["includes_reserves"] if m["type"] == "Resource" else None,
                       data_origin="ga-harvest")
                n_om += 1
                cused: Counter = Counter()
                for d in m["details"]:
                    cid = self.commodity_for(mo_id, key, d["label"], d["ga_uri"])
                    if cid is None:
                        continue
                    code = cid.split(".")[-1]
                    cused[code] += 1
                    insert(self.db, "commodity_measure",
                           id=f"{om_id}.{code}" + (f".{cused[code]}" if cused[code] > 1 else ""),
                           ore_measure_id=om_id, commodity_id=cid,
                           grade_value=d["grade"][0], grade_uom=d["grade"][1],
                           commodity_amount_value=d["amount"][0], commodity_amount_uom=d["amount"][1],
                           cut_off_grade_value=d["cutoff"][0], cut_off_grade_uom=d["cutoff"][1])
                    n_cm += 1
        # er:measureDetails [1..*] and er:oreAmount [1..*]: drop measures whose commodities could not be
        # mapped, then observations left without measures
        gone = self.db.execute("DELETE FROM ore_measure WHERE id NOT IN "
                               "(SELECT DISTINCT ore_measure_id FROM commodity_measure)").rowcount
        empty = self.db.execute("DELETE FROM ore_measure_observation WHERE id NOT IN "
                                "(SELECT DISTINCT observation_id FROM ore_measure)").rowcount
        if gone or empty:
            self.stats[f"ore measures / observations dropped with nothing left to publish: {gone} / {empty}"] += 1
        for table, mtype in (("ore_reserve", "Reserve"), ("ore_resource", "Resource")):
            self.db.execute(f"INSERT INTO {table} SELECT id, observation_id, measure_type, category_uri, "
                            "category_label, ore_value, ore_uom, includes_reserves, includes_resources, data_origin "
                            "FROM ore_measure WHERE measure_type = ?", (mtype,))
        print(f"  ore estimates: {len(kept) - empty} observations ({merged} combine ERML and AMA), "
              f"{n_om - gone} ore measures, {n_cm} commodity measures (all available dates)")

    # ----- mine -----------------------------------------------------------
    def mine(self, key: int, m):
        mine_id = f"mine.{key}"
        names = [(text(n, "er:isPreferred") == "true", text(n, "er:mineName"))
                 for n in m.findall("er:mineName/er:MineName", NS) if text(n, "er:mineName")]
        names.sort(key=lambda t: not t[0])
        if not names:
            raise ValueError(f"{mine_id}: no er:mineName")
        insert(self.db, "mine", id=mine_id, identifier=f"{GA_ID_BASE}/mine/{key}", preferred_name=names[0][1],
               begin_lifespan_version=text(m, "er:beginLifespanVersion"),
               end_lifespan_version=None if is_nil(m.find("er:endLifespanVersion", NS))
               else text(m, "er:endLifespanVersion"),
               ga_source_uri=text(m, "gml:identifier"), data_origin="ga-harvest")
        for n, (pref, name) in enumerate(names, 1):
            insert(self.db, "mine_name", id=f"minename.{key}.{n}", mine_id=mine_id, mine_name=name,
                   is_preferred=int(pref or (n == 1 and not any(p for p, _ in names))))

        st = m.find("er:status", NS)
        status_uri = clean(st.get(XLINK_HREF)) if not is_nil(st) else None
        origin = "ga-harvest"
        if not self.v.known(status_uri):
            self.stats[f"mine status not a CGI concept -> nil: {status_uri}"] += 1
            status_uri, origin = f"{OGC_NIL}/missing", "ga-derived"
        start = text(m, "er:startDate/gml:TimeInstant/gml:timePosition")
        end = text(m, "er:endDate/gml:TimeInstant/gml:timePosition")
        # one status per mine from GA; numbered newest first (the WMS style uses er:status[1])
        insert(self.db, "mine_status", id=f"minestatus.{key}.1", mine_id=mine_id, status_uri=status_uri,
               status_label=self.v.label(status_uri) if self.v.known(status_uri) else None,
               start_date=start, end_date=end, data_origin=origin)

        for n, rm in enumerate([r for r in m.findall("er:relatedMine", NS) if clean(r.get(XLINK_HREF))], 1):
            insert(self.db, "related_mine", id=f"relatedmine.{key}.{n}", mine_id=mine_id,
                   href=self.ref("mine", rm.get(XLINK_HREF)), title=clean(rm.get(XLINK_TITLE)))

        occ = m.find("er:occurrence/er:MiningFeatureOccurrence", NS)
        lonlat = point(occ)
        if lonlat is None:
            raise ValueError(f"{mine_id}: no MiningFeatureOccurrence point")
        om_uri, om_label = category(occ.find("er:observationMethod", NS))
        acc, _ = quantity(occ.find("er:positionalAccuracy", NS), self.stats)
        insert(self.db, "mining_feature_occurrence", id=f"mfo.{mine_id}", specification_id=mine_id,
               specification_type="Mine", observation_method_uri=om_uri, observation_method_label=om_label,
               positional_accuracy_m=acc, shape=gpkg_point(*lonlat))

    # ----- mining activity ------------------------------------------------
    def mining_activity(self, a):
        ap = a["properties"]
        akey = tail_id(ap["identifier"]["value"])
        mkey, dkey = tail_id(ap["associatedMine"]["@href"]), tail_id(ap["deposit"]["@href"])
        ma_id = f"miningactivity.{akey}"
        has_mine = int(mkey) in self.harvested["mine"]
        has_mo = int(dkey) in self.harvested["mineraloccurrence"]
        mo_id = f"mineraloccurrence.{dkey}" if has_mo else None
        if not has_mine:
            self.stats["mining activities whose mine GA does not publish as er:Mine (linked by GA PID)"] += 1
        if not has_mo:
            self.stats["mining activities whose deposit is not an er:MineralOccurrence (linked by GA PID)"] += 1
        dur, ore = ap.get("activityDuration") or {}, ap.get("oreProcessed") or {}
        insert(self.db, "mining_activity", id=ma_id, identifier=f"{GA_ID_BASE}/miningactivity/{akey}",
               mine_id=f"mine.{mkey}" if has_mine else None, mineral_occurrence_id=mo_id,
               associated_mine_href=self.ref("mine", ap["associatedMine"]["@href"]),
               associated_mine_title=ap["associatedMine"].get("@title"),
               deposit_href=self.ref("mineraloccurrence", ap["deposit"]["@href"]),
               deposit_title=ap["deposit"].get("@title"),
               begin_date=date_or_none((dur.get("begin") or {}).get("timePosition")),
               end_date=date_or_none((dur.get("end") or {}).get("timePosition")),
               ore_processed_value=ore.get("value"), ore_processed_uom=uom((ore.get("uom") or {}).get("@code")),
               ga_source_uri=ap["identifier"]["value"], data_origin="ga-harvest")

        occ = (ap.get("occurrence") or [{}])[0]
        if occ.get("geometry"):
            lat, lon = occ["geometry"]["coordinates"]  # nested occurrence is lat/lon (EPSG:4283 axis order)
            op = occ["properties"]
            cat = (op.get("observationMethod") or {}).get("Category") or {}
            insert(self.db, "mining_feature_occurrence", id=f"mfo.{ma_id}", specification_id=ma_id,
                   specification_type="MiningActivity", observation_method_uri=cat.get("identifier"),
                   observation_method_label=cat.get("label"),
                   positional_accuracy_m=(op.get("positionalAccuracy") or {}).get("value"),
                   shape=gpkg_point(lon, lat))

        for n, pm in enumerate(ap.get("producedMaterial") or [], start=1):
            prod_id = f"product.{akey}.{n}"
            production, recovery = pm.get("production") or {}, pm.get("recovery") or {}
            insert(self.db, "product", id=prod_id, identifier=f"{GA_ID_BASE}/product/{akey}/{n}",
                   mining_activity_id=ma_id, production_value=production.get("value"),
                   production_uom=uom((production.get("uom") or {}).get("@code")),
                   recovery_value=recovery.get("value"), recovery_uom=uom((recovery.get("uom") or {}).get("@code")),
                   data_origin="ga-harvest")
            grade = pm.get("grade") or {}
            for k, sc in enumerate(pm.get("sourceCommodity") or [{}], start=1):
                cid = self.commodity_for(mo_id, int(dkey), sc.get("@title") or "", sc.get("@href")) if mo_id else None
                ident = self.db.execute("SELECT identifier FROM commodity WHERE id=?", (cid,)).fetchone() \
                    if cid else (clean(sc.get("@href")),)
                insert(self.db, "product_commodity_measure", id=f"pcm.{akey}.{n}.{k}", product_id=prod_id,
                       grade_value=grade.get("value"), grade_uom=uom((grade.get("uom") or {}).get("@code")),
                       source_commodity_id=cid, source_commodity_identifier=ident[0] if ident else None,
                       data_origin="ga-harvest")


# ---------------------------------------------------------------------------
# GeoPackage plumbing
# ---------------------------------------------------------------------------
SPATIAL = {"mapped_feature": "shape", "mining_feature_occurrence": "shape",
           "mineral_occurrence": "shape", "mine": "shape", "mining_activity": "shape", "related_mine": "shape",
           "mo_child": "shape", "processing_plant": "shape", "processing_activity": "shape", "mining_waste": "shape"}


def root_locations(db: sqlite3.Connection):
    """Copy each feature's own point onto its root table. App-Schema takes the CRS of a whole
    target type from its root source table; without a geometry column there, nested geometries
    have no CRS and WMS cannot render the layer."""
    db.execute("UPDATE mineral_occurrence SET shape = (SELECT shape FROM mapped_feature m "
               "WHERE m.mineral_occurrence_id = mineral_occurrence.id)")
    db.execute("UPDATE mine SET shape = (SELECT shape FROM mining_feature_occurrence o "
               "WHERE o.specification_id = mine.id)")
    db.execute("UPDATE related_mine SET shape = (SELECT shape FROM mine WHERE mine.id = related_mine.mine_id)")
    db.execute("UPDATE mining_activity SET shape = COALESCE("
               "(SELECT shape FROM mining_feature_occurrence o WHERE o.specification_id = mining_activity.id), "
               "(SELECT shape FROM mine WHERE mine.id = mining_activity.mine_id))")
    for table in ("processing_plant", "mining_waste"):
        db.execute(f"UPDATE {table} SET shape = (SELECT shape FROM mining_feature_occurrence o "
                   f"WHERE o.specification_id = {table}.id)")
    db.execute("UPDATE processing_activity SET shape = COALESCE("
               "(SELECT shape FROM mining_feature_occurrence o WHERE o.specification_id = processing_activity.id), "
               "(SELECT shape FROM processing_plant p WHERE p.id = processing_activity.plant_id))")


def quantity_tables(db: sqlite3.Connection):
    """One keyed table per optional swe:Quantity property, non-NULL values only (see common.QUANTITY_PROPS)."""
    for table, col, uom_sql, name in QUANTITY_PROPS:
        db.execute(f"CREATE TABLE q_{name} (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, "
                   "value REAL NOT NULL, uom TEXT NOT NULL)")
        db.execute(f"INSERT INTO q_{name} SELECT id || '.{name}', id, {col}, {uom_sql} FROM {table} "
                   f"WHERE {col} IS NOT NULL AND ({uom_sql}) IS NOT NULL")
        unitless = db.execute(f"SELECT count(*) FROM {table} WHERE {col} IS NOT NULL AND ({uom_sql}) IS NULL").fetchone()[0]
        if unitless:  # a value without a unit is not published (swe:uom is mandatory) and not guessed
            print(f"  {table}.{col}: {unitless} values without a unit not published")
        db.execute(f"CREATE INDEX q_{name}_owner_idx ON q_{name}(owner_id)")
    # er:proportion (swe:QuantityRange) of an EarthResourceMaterial, only where there is one
    db.execute("CREATE TABLE r_erm_proportion (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL, "
               "value TEXT NOT NULL, uom TEXT NOT NULL)")
    db.execute("INSERT INTO r_erm_proportion SELECT id || '.proportion', id, "
               "proportion_min || ' ' || proportion_max, '%' FROM earth_resource_material "
               "WHERE proportion_min IS NOT NULL AND proportion_max IS NOT NULL")
    db.execute("CREATE INDEX r_erm_proportion_owner_idx ON r_erm_proportion(owner_id)")


def child_links(db: sqlite3.Connection):
    """er:child of a deposit, by reference: every harvested occurrence whose er:parent is it."""
    db.execute(f"INSERT INTO mo_child (id, parent_id, child_identifier, child_title, shape) "
               f"SELECT 'child.' || c.id, p.id, c.identifier, c.name, p.shape FROM mineral_occurrence c "
               f"JOIN mineral_occurrence p ON c.parent_href = p.identifier")


def init_gpkg(path: Path) -> sqlite3.Connection:
    if path.exists():
        path.unlink()
    path.parent.mkdir(parents=True, exist_ok=True)
    db = sqlite3.connect(path)
    db.execute("PRAGMA application_id = 1196444487")  # 'GPKG'
    db.execute("PRAGMA user_version = 10300")
    db.executescript("""
    CREATE TABLE gpkg_spatial_ref_sys (srs_name TEXT NOT NULL, srs_id INTEGER PRIMARY KEY,
        organization TEXT NOT NULL, organization_coordsys_id INTEGER NOT NULL,
        definition TEXT NOT NULL, description TEXT);
    CREATE TABLE gpkg_contents (table_name TEXT NOT NULL PRIMARY KEY, data_type TEXT NOT NULL,
        identifier TEXT UNIQUE, description TEXT DEFAULT '',
        last_change DATETIME NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
        min_x DOUBLE, min_y DOUBLE, max_x DOUBLE, max_y DOUBLE,
        srs_id INTEGER REFERENCES gpkg_spatial_ref_sys(srs_id));
    CREATE TABLE gpkg_geometry_columns (table_name TEXT NOT NULL, column_name TEXT NOT NULL,
        geometry_type_name TEXT NOT NULL, srs_id INTEGER NOT NULL, z TINYINT NOT NULL, m TINYINT NOT NULL,
        CONSTRAINT pk_geom_cols PRIMARY KEY (table_name, column_name),
        CONSTRAINT fk_gc_tn FOREIGN KEY (table_name) REFERENCES gpkg_contents(table_name),
        CONSTRAINT fk_gc_srs FOREIGN KEY (srs_id) REFERENCES gpkg_spatial_ref_sys(srs_id));
    -- optional in the spec, but GeoTools queries it and cannot create it on a read-only store
    CREATE TABLE gpkg_extensions (table_name TEXT, column_name TEXT, extension_name TEXT NOT NULL,
        definition TEXT NOT NULL, scope TEXT NOT NULL,
        CONSTRAINT ge_tce UNIQUE (table_name, column_name, extension_name));
    """)
    db.executemany("INSERT INTO gpkg_spatial_ref_sys VALUES (?,?,?,?,?,?)", [
        ("Undefined cartesian SRS", -1, "NONE", -1, "undefined", None),
        ("Undefined geographic SRS", 0, "NONE", 0, "undefined", None),
        ("GDA94", SRS_ID, "EPSG", SRS_ID, SRS_WKT, "Geocentric Datum of Australia 1994"),
    ])
    db.executescript(SCHEMA.read_text())
    return db


def register_contents(db: sqlite3.Connection):
    tables = [r[0] for r in db.execute(
        "SELECT name FROM sqlite_master WHERE type IN ('table','view') AND name NOT LIKE 'gpkg_%' "
        "AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'rtree_%'")]
    for t in tables:
        if t in SPATIAL:
            col = SPATIAL[t]
            pts = [(rowid, *point_xy(b)) for rowid, b in db.execute(f"SELECT rowid, {col} FROM {t}")]
            _, xs, ys = zip(*pts)
            # gpkg_rtree_index extension: lets GeoTools answer BBOX filters from the index
            rtree = f"rtree_{t}_{col}"
            db.execute(f"CREATE VIRTUAL TABLE {rtree} USING rtree(id, minx, maxx, miny, maxy)")
            db.executemany(f"INSERT INTO {rtree} VALUES (?,?,?,?,?)", [(r, x, x, y, y) for r, x, y in pts])
            db.execute("INSERT INTO gpkg_extensions VALUES (?,?,?,?,?)",
                       (t, col, "gpkg_rtree_index", "http://www.geopackage.org/spec120/#extension_rtree", "write-only"))
            db.execute("INSERT INTO gpkg_contents (table_name,data_type,identifier,min_x,min_y,max_x,max_y,srs_id) "
                       "VALUES (?,?,?,?,?,?,?,?)", (t, "features", t, min(xs), min(ys), max(xs), max(ys), SRS_ID))
            db.execute("INSERT INTO gpkg_geometry_columns VALUES (?,?,?,?,0,0)", (t, col, "POINT", SRS_ID))
        else:
            db.execute("INSERT INTO gpkg_contents (table_name,data_type,identifier) VALUES (?,?,?)",
                       (t, "attributes", t))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=None,
                    help="harvest only the first N occurrences and N mines (default: everything)")
    ap.add_argument("--refresh", action="store_true", help="ignore cached responses and re-download")
    ap.add_argument("--no-synthetic", action="store_true", help="skip the synthetic fill pass")
    ap.add_argument("--seed", type=int, default=3, help="random seed for the synthetic pass")
    ap.add_argument("--out", type=Path, default=None,
                    help=f"GeoPackage to write (default {DEFAULT_OUT.relative_to(ROOT)}, or a temporary file with --postgres)")
    ap.add_argument("--postgres", metavar="DSN", default=None,
                    help='also load into PostgreSQL / PostGIS: libpq connection string or URI, e.g. '
                         '"postgresql://user@localhost/erml" ("" = PG* environment); password from ~/.pgpass')
    ap.add_argument("--schema", default="erml", help="Postgres schema for the ERML tables (default erml)")
    ap.add_argument("--lite-schema", default="erl", help="Postgres schema for the ERML-Lite tables (default erl)")
    args = ap.parse_args()
    staging = None
    if args.out is None:
        if args.postgres is None:
            args.out = DEFAULT_OUT
        else:
            staging = tempfile.TemporaryDirectory(prefix="erml3-")
            args.out = Path(staging.name) / "erml3.gpkg"
    if args.postgres is not None:
        import pg_load  # needs psycopg; only imported when loading into Postgres

    print("Harvesting from GA WFS ...")
    fetcher = Fetcher(args.refresh)
    mos, mines, acts, reserves = harvest(fetcher, args.limit)
    setting, units = harvest_setting(fetcher)
    plants, wastes, waste_samples = harvest_plants_waste(fetcher)
    chart = ics_chart.load(refresh=args.refresh)
    vocab = Vocab(cgi_vocab.load())

    print(f"Writing {args.out} ...")
    db = init_gpkg(args.out)
    db.execute("PRAGMA foreign_keys = ON")
    with db:
        b = Builder(db, vocab, mos.keys(), mines.keys())
        for key in sorted(mos):
            b.mineral_occurrence(key, mos[key])
        for key in sorted(mines):
            b.mine(key, mines[key])
        for a in acts:
            b.mining_activity(a)
        b.collect_ama_estimates(reserves)
        b.write_estimates()
        b.stats.update(ga_plants_waste.build(db, vocab, plants, wastes, waste_samples))
        if not args.no_synthetic:
            synthesize.run(db, vocab, seed=args.seed)
        # after the synthetic pass: GA's host rocks and alteration replace the invented composition
        b.stats.update(geologic_setting.build(db, vocab, chart, setting, units))
        ga_plants_waste.finish(db)
        meta = {
            "source_wfs": WFS,
            "source_types": "er:Commodity (primed), er:MineralOccurrence, er:Mine, er:MiningActivity "
                            "(all features), ama:ReservesAndResources (reserves and resource gaps), "
                            "ama:MineralDepositTemporalControls (setting and temporal controls), "
                            "ama:ProcessingPlants, ama:MineWaste, ama:MineWasteGeochem, "
                            "stratunit:StratigraphicUnit (units the deposits name)",
            "stratunits_wfs": STRAT_WFS,
            "ics_chart": ics_chart.ICS_URL,
            "harvested_at": dt.datetime.now(dt.timezone.utc).replace(microsecond=0).isoformat(),
            "id_base": ID_BASE,
            "srs": f"EPSG:{SRS_ID}",
            "erml_version": "3.0.0 (release candidate)",
            "erml_xsd": f"https://github.com/CGI-IUGS/earthresourceml-3.0/blob/{ERML_XSD_COMMIT}/xsd/INPUT/"
                        "earthresourceml.xsd",
            "synthetic_seed": None if args.no_synthetic else str(args.seed),
            "licence_note": "Source data (c) Geoscience Australia, CC BY 4.0. Remapped for testing; "
                            "rows with data_origin='synthetic' are invented test values.",
        }
        db.executemany("INSERT INTO harvest_metadata VALUES (?,?)", meta.items())
        root_locations(db)
        child_links(db)
        quantity_tables(db)
        register_contents(db)
        erml_lite.build(db)  # erl:MineralOccurrenceView / erl:MineView portrayal tables

    if b.stats:
        print("  notes:")
        for k, n in sorted(b.stats.items()):
            print(f"    {n:5} x {k}")
    ok = True
    fk = db.execute("PRAGMA foreign_key_check").fetchall()
    if fk:
        print("Foreign key problems:", fk[:10], file=sys.stderr)
        ok = False
    for (t,) in db.execute("SELECT table_name FROM gpkg_contents ORDER BY table_name"):
        origins = dict(db.execute(f"SELECT data_origin, count(*) FROM {t} GROUP BY 1").fetchall()) \
            if any(r[1] == "data_origin" for r in db.execute(f"PRAGMA table_info({t})")) else {}
        total = db.execute(f"SELECT count(*) FROM {t}").fetchone()[0]
        print(f"  {t:28} {total:>5}   {', '.join(f'{k}={v}' for k, v in sorted(origins.items()))}")
    db.close()

    bad = cgi_vocab.check(args.out)
    for row in bad:
        print("  NOT IN CGI VOCAB:", *row, file=sys.stderr)
    if bad or not ok:
        sys.exit(1)
    print("All vocabulary URIs verified; no foreign key problems.")
    if args.postgres is not None:
        print(f"Loading into PostgreSQL (schemas {args.schema}, {args.lite_schema}) ...")
        for name, n in pg_load.load(args.out, args.postgres, args.schema, args.lite_schema).items():
            print(f"  {name:40} {n:>6}")
    if staging:
        staging.cleanup()


if __name__ == "__main__":
    main()
