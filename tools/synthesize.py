"""Synthetic fill for the parts of ERML 3.0 that GA's WFS cannot supply.

Everything written here is invented test data, marked data_origin='synthetic' (or
listed in a row's synthetic_fields). Values are plausible rather than random noise:
lithology follows the deposit model, processing follows the commodity, waste and
plants sit a few hundred metres from their mine. All vocabulary values are verified
CGI concepts, except for code lists that have no CGI scheme yet, which use the local
placeholder list under LOCAL_DEF.

Deterministic for a given seed.
"""
from __future__ import annotations

import math
import random
import sqlite3

from common import ID_BASE, LOCAL_DEF, gpkg_point, insert, point_xy, slug

# (keyword in deposit model / commodity, ore lithology, host-rock lithology) - first match wins
LITHOLOGY_RULES = [
    ("komatiite", "ultramafic igneous rock", "basalt"),
    ("skarn", "skarn", "limestone"),
    ("vms", "rhyolite", "andesite"),
    ("mvt", "dolomite", "limestone"),
    ("carbonate zinc", "dolomite", "shale"),
    ("sediment hosted copper", "shale", "sandstone"),
    ("epithermal", "andesite", "rhyolite"),
    ("intrusion related", "granodiorite", "schist"),
    ("iocg", "granite", "schist"),
    ("iron oxide", "granite", "schist"),
    ("unconformity", "sandstone", "gneiss"),
    ("manganese", "mudstone", "shale"),
    ("orogenic", "quartzite", "basalt"),
    ("nickel", "ultramafic igneous rock", "basalt"),
    ("gold", "quartzite", "basalt"),
    ("copper", "schist", "granodiorite"),
    ("zinc", "shale", "siltstone"),
    ("lead", "shale", "siltstone"),
    ("uranium", "sandstone", "conglomerate"),
]
DEFAULT_LITHOLOGY = ("rock", "rock")

PROCESSING_RULES = [  # commodity keyword -> mining-processing-activity concept
    ("gold", "carbon-in-leach"),
    ("silver", "carbon-in-leach"),
    ("copper", "flotation"),
    ("zinc", "flotation"),
    ("lead", "flotation"),
    ("nickel", "flotation"),
    ("cobalt", "hydrometallurgy"),
    ("uranium", "leaching"),
    ("manganese", "heavy-medium-separation"),
    ("iron", "magnetic-separation"),
    ("tungsten", "gravimetric-sorting"),
]

PRODUCT_RULES = [  # commodity keyword -> local ProductValue placeholder
    ("gold", "gold dore"), ("silver", "silver dore"), ("copper", "copper concentrate"),
    ("zinc", "zinc concentrate"), ("lead", "lead concentrate"), ("nickel", "nickel concentrate"),
    ("uranium", "uranium oxide concentrate"), ("manganese", "manganese lump ore"),
    ("cobalt", "cobalt hydroxide"), ("iron", "iron ore fines"),
]

WASTE_TYPES = [("waste rock", 5), ("tailings", 4), ("overburden", 2)]  # local MiningWasteTypeValue
WASTE_STORAGE = {"waste rock": "surface", "tailings": "surface", "overburden": "surface"}
ENV_IMPACTS = ["dust", "acid-mine-drainage", "erosion", "visual-disturbance", "runoff-water", "habitat-modification"]

EXPLORATION_SEQUENCE = [
    ("regional-geochemistry", "geochemical-anomaly"),
    ("detailed-geology", "mineralized-zone-identified"),
    ("percussion-drilling", "mineralized-zone-identified"),
    ("core-drilling", "mineral-resource-indicated"),
    ("resource-assessment", "mineral-resource-defined"),
]


def _offset(blob: bytes, rng: random.Random, min_m=250, max_m=900) -> bytes:
    lon, lat = point_xy(blob)
    d, bearing = rng.uniform(min_m, max_m), rng.uniform(0, 2 * math.pi)
    dlat = d * math.cos(bearing) / 111_320
    dlon = d * math.sin(bearing) / (111_320 * math.cos(math.radians(lat)))
    return gpkg_point(round(lon + dlon, 5), round(lat + dlat, 5))


def _first(rules, text, default=None):
    t = (text or "").lower().replace("-", " ")
    for kw, *vals in rules:
        if kw in t:
            return vals if len(vals) > 1 else vals[0]
    return default


def _local(code_list: str, label: str) -> str:
    return f"{LOCAL_DEF}/{code_list}/{slug(label)}"


def run(db: sqlite3.Connection, vocab, seed: int = 3) -> None:
    rng = random.Random(seed)
    counts: dict[str, int] = {}

    def bump(k, n=1):
        counts[k] = counts.get(k, 0) + n

    # primary commodity label per occurrence
    primary = dict(db.execute(
        "SELECT mineral_occurrence_id, commodity_label FROM commodity c WHERE commodity_rank = "
        "(SELECT min(commodity_rank) FROM commodity WHERE mineral_occurrence_id = c.mineral_occurrence_id)"))
    has_estimate = {r[0] for r in db.execute("SELECT DISTINCT mineral_occurrence_id FROM ore_measure_observation")}

    # ---- MineralOccurrence: composition + exploration history ----------------
    mos = db.execute("SELECT id, identifier, deposit_model_label FROM mineral_occurrence ORDER BY id").fetchall()
    for mo_id, ident, model in mos:
        key = mo_id.split(".", 1)[1]
        ore_lith, host_lith = _first(LITHOLOGY_RULES, model) or _first(LITHOLOGY_RULES, primary.get(mo_id)) \
            or DEFAULT_LITHOLOGY
        ore_pct = rng.choice([5, 10, 15, 20, 30])
        for role, lith, lo, hi in (("ore", ore_lith, ore_pct / 2, ore_pct),
                                   ("host-rock", host_lith, 100 - ore_pct, 100 - ore_pct / 2)):
            role_uri = vocab.concept(f"earth-resource-material-role/{role}")
            lith_uri = vocab.lookup("lithology", lith)
            if lith_uri is None:
                raise KeyError(f"lithology {lith!r} not in CGI vocab")
            insert(db, "earth_resource_material", id=f"erm.{key}.{role}", mineral_occurrence_id=mo_id,
                   role_uri=role_uri, role_label=vocab.label(role_uri), material_id=f"rockmaterial.{key}.{role}",
                   lithology_uri=lith_uri, lithology_label=vocab.label(lith_uri),
                   proportion_min=lo, proportion_max=hi, data_origin="synthetic")
            bump("earth_resource_material")

        # exploration: a prefix of the sequence; deposits with estimates go to resource-assessment
        steps = len(EXPLORATION_SEQUENCE) if mo_id in has_estimate else rng.randint(1, 3)
        year = rng.randint(1965, 2005)
        for n, (atype, result) in enumerate(EXPLORATION_SEQUENCE[:steps], start=1):
            end = year + rng.randint(1, 3)
            t_uri = vocab.concept(f"exploration-activity-type/{atype}")
            r_uri = vocab.concept(f"exploration-result/{result}")
            insert(db, "exploration_activity", id=f"explorationactivity.{key}.{n}",
                   identifier=f"{ID_BASE}/explorationactivity/{key}/{n}", mineral_occurrence_id=mo_id,
                   activity_type_uri=t_uri, activity_type_label=vocab.label(t_uri),
                   begin_date=f"{year}-01-01", end_date=f"{end}-12-31",
                   result_uri=r_uri, result_label=vocab.label(r_uri), data_origin="synthetic")
            bump("exploration_activity")
            year = end + rng.randint(0, 4)

    # ---- MiningActivity: mining type, products, waste ------------------------
    acts = db.execute("""SELECT a.id, a.mine_id, a.mineral_occurrence_id, o.shape
                         FROM mining_activity a JOIN mining_feature_occurrence o ON o.specification_id = a.id
                         ORDER BY a.id""").fetchall()
    # GA's own waste and plants (tools/ga_plants_waste.py, run first) take the place of invented ones
    ga_waste = {r[0] for r in db.execute("SELECT DISTINCT mining_activity_id FROM mining_waste "
                                         "WHERE mining_activity_id IS NOT NULL")}
    ga_plant_mines = {r[0] for r in db.execute("SELECT DISTINCT mine_id FROM processing_plant_mine")}
    for ma_id, mine_id, mo_id, mine_shape in acts:
        akey = ma_id.split(".", 1)[1]
        mtype = rng.choices(["open-pit-mining", "underground-mining"], weights=[3, 2])[0]
        m_uri = vocab.concept(f"mining-activity/{mtype}")
        db.execute("UPDATE mining_activity SET mining_type_uri=?, mining_type_label=?, synthetic_fields=? "
                   "WHERE id=?", (m_uri, vocab.label(m_uri), "mining_type_uri,mining_type_label", ma_id))
        bump("mining_activity.mining_type")

        if rng.random() < 0.6 and ma_id not in ga_waste:
            wtype = rng.choices([w for w, _ in WASTE_TYPES], weights=[n for _, n in WASTE_TYPES])[0]
            s_uri = vocab.concept(f"waste-storage/{WASTE_STORAGE[wtype]}")
            e_uri = vocab.concept(f"environmental-impact/{rng.choice(ENV_IMPACTS)}")
            wid = f"miningwaste.{akey}"
            insert(db, "mining_waste", id=wid, identifier=f"{ID_BASE}/miningwaste/{akey}",
                   mining_activity_id=ma_id, waste_type_uri=_local("mining-waste-type", wtype),
                   waste_type_label=wtype, storage_type_uri=s_uri, storage_type_label=vocab.label(s_uri),
                   environmental_impact_uri=e_uri, environmental_impact_label=vocab.label(e_uri),
                   data_origin="synthetic")
            insert(db, "mining_feature_occurrence", id=f"mfo.{wid}", specification_id=wid,
                   specification_type="MiningWaste", positional_accuracy_m=100.0,
                   shape=_offset(mine_shape, rng), data_origin="synthetic")
            bump("mining_waste")

    for prod_id, label in db.execute("""SELECT p.id, c.commodity_label FROM product p
                                        JOIN product_commodity_measure m ON m.product_id = p.id
                                        JOIN commodity c ON c.id = m.source_commodity_id
                                        WHERE p.product_uri IS NULL""").fetchall():
        plabel = _first(PRODUCT_RULES, label, f"{(label or 'mineral').lower()} concentrate")
        db.execute("UPDATE product SET product_uri=?, product_label=?, synthetic_fields=? WHERE id=?",
                   (_local("product", plabel), plabel, "product_uri,product_label", prod_id))
        bump("product.type")

    # ---- ProcessingPlant + ProcessingActivity ---------------------------------
    mines = db.execute("""SELECT m.id, n.mine_name, s.status_uri, s.start_date, o.shape
                          FROM mine m JOIN mine_name n ON n.mine_id = m.id AND n.is_preferred = 1
                          JOIN mine_status s ON s.mine_id = m.id
                          JOIN mining_feature_occurrence o ON o.specification_id = m.id
                          ORDER BY m.id""").fetchall()
    for mine_id, name, status_uri, start, shape in mines:
        if rng.random() > 0.35 or not vocab.known(status_uri):  # no plant for mines without a CGI status
            continue
        if mine_id in ga_plant_mines:  # GA names the plant this mine feeds
            continue
        key = mine_id.split(".", 1)[1]
        pid = f"processingplant.{key}"
        insert(db, "processing_plant", id=pid, identifier=f"{ID_BASE}/processingplant/{key}",
               plant_name=f"{name} Processing Plant", status_uri=status_uri,
               status_label=vocab.label(status_uri), status_start_date=start, data_origin="synthetic")
        insert(db, "processing_plant_mine", plant_id=pid, mine_id=mine_id)
        insert(db, "mining_feature_occurrence", id=f"mfo.{pid}", specification_id=pid,
               specification_type="ProcessingPlant", positional_accuracy_m=100.0,
               shape=_offset(shape, rng), data_origin="synthetic")
        bump("processing_plant")

        commodity = primary.get(f"mineraloccurrence.{key}")
        ptype = _first(PROCESSING_RULES, commodity, "comminution")
        steps = ["comminution", ptype] if ptype != "comminution" else ["comminution"]
        ore = db.execute("SELECT sum(ore_processed_value), max(ore_processed_uom) FROM mining_activity "
                         "WHERE mine_id=?", (mine_id,)).fetchone()
        for n, step in enumerate(steps, start=1):
            t_uri = vocab.concept(f"mining-processing-activity/{step}")
            begin_year = rng.randint(1985, 2015)
            pa_id = f"processingactivity.{key}.{n}"
            insert(db, "processing_activity", id=pa_id,
                   identifier=f"{ID_BASE}/processingactivity/{key}/{n}", plant_id=pid,
                   name=f"{vocab.label(t_uri).capitalize()} at {name} Processing Plant",
                   begin_date=f"{begin_year}-01-01", end_date=None,
                   ore_processed_value=round(ore[0] * rng.uniform(0.85, 1.0), 1) if ore[0] else None,
                   ore_processed_uom=ore[1], data_origin="synthetic")
            insert(db, "processing_type", id=f"{pa_id}.type", processing_activity_id=pa_id, uri=t_uri,
                   label=vocab.label(t_uri), data_origin="synthetic")
            bump("processing_activity")

    print("  synthetic fill: " + ", ".join(f"{k}={v}" for k, v in counts.items()))
