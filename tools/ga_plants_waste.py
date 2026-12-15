"""Processing plants and mine waste from Geoscience Australia's EarthResource WFS:
ama:ProcessingPlants, ama:MineWaste and ama:MineWasteGeochem, written to the ERML 3.0 tables of
db/schema.sql.

  er:ProcessingPlant      every GA plant: name, status (CGI mine status), location, description
                          (type, owners, feedstock, commodities, products); er:relatedMine from the
                          ENOs GA gives in FEEDSTOCK_SOURCE (a mine, or the mines working a deposit),
                          nil where GA names none
  er:ProcessingActivity   one per plant that has operated: CGI processing types from GA's
                          processing type; duration unknown
  er:MiningWaste          every GA waste site: type, storage, location, description (structure,
                          status, rehabilitation, period, environment), mineralogy as er:material,
                          references; produced by the latest mining activity of the mine GA names,
                          else by the processing activity of the plant it names, else standalone;
                          er:miningWasteAmount from the current volume when a deposit commodity
                          can be named
  mine_waste_sample       GA's geochemistry of the waste (not ERML; kept for queries)

Plants and waste replace the synthetic ones for the mines and activities they cover (synthesize.py
runs after this). Every value is GA's; terms GA gives as text are mapped to CGI concepts where one
fits, else to the test bed schemes the web app uses.
"""
from __future__ import annotations

import json
import re
import sqlite3
from collections import Counter, defaultdict

from common import GA_ID_BASE, OGC_NIL, gpkg_point, insert

WFS_NOTE = "services.ga.gov.au/gis/earthresource"
TEST_VOCAB = "http://example.org/erml3-test/vocab"
LOCAL_DEF = "http://example.org/erml3-test/def"

PLANT_STATUS = {
    "operating": "operating", "care and maintenance": "care-and-maintenance", "planned": "feasibility",
    "under construction": "construction", "decommissioned": "closed", "removed": "closed",
    "refurbishment / redevelopment": "under-development",
}
PLANT_HAS_OPERATED = {"operating", "care and maintenance", "decommissioned", "removed", "refurbishment / redevelopment"}
# GA processing type -> CGI mining processing activities
PROCESSING = {
    "carbon-in-leach": ["carbon-in-leach"], "carbon-in-pulp": ["carbon-in-pulp"],
    "physical treatment": ["physical-treatment"], "beneficiation": ["physical-treatment"],
    "gravimetric sorting": ["gravimetric-sorting"], "heavy medium separation": ["heavy-medium-separation"],
    "comminution": ["comminution"], "flotation": ["flotation"], "calcining": ["calcining"],
    "distillation": ["distillation"], "solvent extraction": ["solvent-extraction"], "ion exchange": ["adsorption"],
    "precipitation": ["precipitation"], "electrolysis": ["electrolysis"], "hall-heroult": ["electrolysis"],
    "bayer process": ["Bayer-process"], "leaching": ["leaching"], "high pressure acid leaching": ["leaching"],
    "pressure oxidation leaching": ["leaching"], "ammonia releaching": ["leaching"], "dni process": ["leaching"],
    "hydrometallurgy": ["hydrometallurgy"], "roasting": ["roasting"], "sulfuric acid roast": ["roasting"],
    "caron process": ["roasting", "leaching"],
    "smelting": ["smelting"], "electric arc furnace": ["smelting"], "blast furnace": ["smelting"],
    "submerged arc furnace": ["smelting"], "flash furnace": ["smelting"], "isasmelt": ["smelting"],
    "bath smelting": ["smelting"], "top submerged lance": ["smelting"], "hismelt": ["smelting"],
    "direct reduction": ["pyrometallurgy"], "carbothermic process": ["pyrometallurgy"],
    "sintering": ["agglomeration"], "pelletising": ["agglomeration"],
    "chemical treatment": ["chemical-treatment"], "chloride process": ["chemical-treatment"],
    "becher process": ["chemical-treatment"], "sulfuric acid process": ["chemical-treatment"],
    "tiro process": ["chemical-treatment"], "hipura": ["chemical-treatment"], "hazer process": ["chemical-treatment"],
    "unknown": [],
}
# GA waste type -> test bed waste type (the web app's scheme); others get a local placeholder
WASTE_TYPE = {
    "tailings": "tailings", "wastes from mineral excavation": "wastes-from-mineral-excavation",
    "general mine waste": "general-mine-waste", "leach residues": "leach-residues", "slag": "slag",
    "milling": "milling-waste", "wash tailings": "wash-tailings",
}
# labels of those terms in the test bed scheme (tools/synthetic-vocabularies.json)
WASTE_TYPE_LABEL = {"milling": "milling"}
WASTE_STORAGE = {"surface": "surface", "covered": "covered", "underwater": "underwater", "water cover": "underwater"}
UOM = {"Mton": "Mt", "Kt": "kt"}
# element symbols in GA's WASTE_COMMODITIES -> CGI commodity labels
SYMBOL = {
    "Ag": "silver", "Al": "aluminium", "As": "arsenic", "Au": "gold", "Ba": "barium", "Be": "beryllium",
    "Bi": "bismuth", "Cd": "cadmium", "Ce": "cerium", "Co": "cobalt", "Cr": "chromium", "Cu": "copper",
    "Dy": "dysprosium", "Er": "erbium", "Eu": "europium", "F": "fluorine", "Fe": "iron", "Ga": "gallium",
    "Gd": "gadolinium", "Ge": "germanium", "Hf": "hafnium", "Ho": "holmium", "In": "indium", "La": "lanthanum",
    "Li": "lithium", "Lu": "lutetium", "Mg": "magnesium", "Mn": "manganese", "Mo": "molybdenum", "Nb": "niobium",
    "Nd": "neodymium", "Ni": "nickel", "Pb": "lead", "Pd": "palladium", "Pr": "praseodymium", "Pt": "platinum",
    "Re": "rhenium", "Sb": "antimony", "Sc": "scandium", "Se": "selenium", "Sm": "samarium", "Sn": "tin",
    "Ta": "tantalum", "Tb": "terbium", "Te": "tellurium", "Th": "thorium", "Ti": "titanium", "Tl": "thallium",
    "Tm": "thulium", "U": "uranium", "V": "vanadium", "W": "tungsten", "Y": "yttrium", "Yb": "ytterbium",
    "Zn": "zinc", "Zr": "zirconium", "REE": "rare earth elements",
}


def tidy(v) -> str | None:
    if v is None:
        return None
    s = re.sub(r"\s+", " ", str(v)).strip()
    return s or None


def num(v) -> float | None:
    try:
        return None if v is None or v == "" else float(v)
    except (TypeError, ValueError):
        return None


def sentence(s: str | None) -> str | None:
    s = tidy(s)
    if not s:
        return None
    s = s[:1].upper() + s[1:]
    return s if s.endswith(".") else s + "."


def names(field: str | None) -> list[str]:
    return [n.strip().lower() for n in re.split(r"[,;]", field or "") if n.strip()]


def build(db: sqlite3.Connection, vocab, plants: list[dict], wastes: list[dict], samples: list[dict]) -> Counter:
    stats: Counter = Counter()
    nil_unknown = f"{OGC_NIL}/unknown"

    # look-ups into the harvest
    mines = {r[0] for r in db.execute("SELECT id FROM mine")}
    mos = {r[0] for r in db.execute("SELECT id FROM mineral_occurrence")}
    acts_by_mine: dict[str, list] = defaultdict(list)
    acts_by_mo: dict[str, list] = defaultdict(list)
    for a_id, mine_id, mo_id, end in db.execute("SELECT id, mine_id, mineral_occurrence_id, end_date FROM mining_activity"):
        if mine_id:
            acts_by_mine[mine_id].append((end or "", a_id, mo_id))
        if mo_id:
            acts_by_mo[mo_id].append((end or "", a_id, mo_id))
    mine_by_name: dict[str, str] = {}
    for mine_id, n in db.execute("SELECT mine_id, mine_name FROM mine_name ORDER BY is_preferred DESC, mine_id"):
        mine_by_name.setdefault(n.strip().lower(), mine_id)
    mo_by_name: dict[str, str] = {}
    for mo_id, n in db.execute("SELECT id, name FROM mineral_occurrence ORDER BY id"):
        mo_by_name.setdefault(n.strip().lower(), mo_id)

    def latest(acts):
        return sorted(acts, reverse=True)[0] if acts else None

    # ---- processing plants and their activities
    plant_activity_by_name: dict[str, str] = {}
    for r in sorted(plants, key=lambda r: int(num(r["ENO"]))):
        eno = int(num(r["ENO"]))
        pid, name = f"processingplant.{eno}", tidy(r.get("PLANT_NAME")) or f"Processing plant {eno}"
        status = (tidy(r.get("PLANT_STATUS")) or "unknown").lower()
        s_uri = vocab.concept(f"mine-status/{PLANT_STATUS[status]}") if status in PLANT_STATUS else nil_unknown
        if status not in PLANT_STATUS and status != "unknown":
            stats[f"plant status with no CGI mine status: {status}"] += 1
        fed = []
        for e in re.findall(r"ENO=(\d+)", r.get("FEEDSTOCK_SOURCE") or ""):
            if f"mine.{e}" in mines:
                fed.append(f"mine.{e}")
            for _, a_id, _ in acts_by_mo.get(f"mineraloccurrence.{e}", []):
                fed.append(db.execute("SELECT mine_id FROM mining_activity WHERE id = ?", (a_id,)).fetchone()[0])
        fed = sorted({m for m in fed if m in mines})
        facts = [
            tidy(r.get("PLANT_TYPE")) not in (None, "unknown") and f"Plant type: {tidy(r['PLANT_TYPE'])}.",
            tidy(r.get("OWNERS")) and f"Owners: {tidy(r['OWNERS'])}.",
            tidy(r.get("FEEDSTOCK_SOURCE")) and f"Feedstock: {tidy(r['FEEDSTOCK_SOURCE'])}.",
            tidy(r.get("COMMODITIES_PROCESSED")) and f"Commodities processed: {tidy(r['COMMODITIES_PROCESSED'])}.",
            tidy(r.get("PROCESSING_PRODUCTS")) and f"Products: {tidy(r['PROCESSING_PRODUCTS'])}.",
            tidy(r.get("PLANT_STATUS")) == "unknown" and "Status unknown.",
            sentence(r.get("REMARK")),
        ]
        insert(db, "processing_plant", id=pid, identifier=f"{GA_ID_BASE}/processingplant/{eno}", plant_name=name,
               status_uri=s_uri, status_label=vocab.label(s_uri) if vocab.known(s_uri) else "unknown",
               description=" ".join(f for f in facts if f) or None, plant_type=tidy(r.get("PLANT_TYPE")),
               owners=tidy(r.get("OWNERS")), data_origin="ga-harvest")
        insert(db, "mining_feature_occurrence", id=f"mfo.{pid}", specification_id=pid,
               specification_type="ProcessingPlant", shape=gpkg_point(float(r["LONG_GDA94"]), float(r["LAT_GDA94"])),
               data_origin="ga-harvest")
        insert(db, "source_citation", id=f"citation.{pid}.1", feature_id=pid,
               title=f"Geoscience Australia processing plant {eno}, ama:ProcessingPlants ({WFS_NOTE})")
        for m in fed:
            insert(db, "processing_plant_mine", plant_id=pid, mine_id=m)
        stats["er:ProcessingPlant (GA)"] += 1
        stats["er:ProcessingPlant (GA) linked to a harvested mine" if fed else
              "er:ProcessingPlant (GA) with no harvested mine (er:relatedMine nil)"] += 1

        if status not in PLANT_HAS_OPERATED:
            continue
        pa_id = f"processingactivity.{eno}"
        what = tidy(r.get("PROCESSING_TYPE"))
        what = what if what and what.lower() != "unknown" else "Processing"
        insert(db, "processing_activity", id=pa_id, identifier=f"{GA_ID_BASE}/processingactivity/{eno}", plant_id=pid,
               name=f"{what[:1].upper()}{what[1:]} at {name}",
               description=" ".join(f for f in (
                   tidy(r.get("COMMODITIES_PROCESSED")) and f"Feed: {tidy(r['COMMODITIES_PROCESSED'])}.",
                   tidy(r.get("PROCESSING_PRODUCTS")) and f"Products: {tidy(r['PROCESSING_PRODUCTS'])}.") if f) or None,
               data_origin="ga-harvest")
        insert(db, "source_citation", id=f"citation.{pa_id}.1", feature_id=pa_id,
               title=f"Geoscience Australia processing plant {eno}, ama:ProcessingPlants ({WFS_NOTE})")
        insert(db, "mining_feature_occurrence", id=f"mfo.{pa_id}", specification_id=pa_id,
               specification_type="ProcessingActivity",
               shape=gpkg_point(float(r["LONG_GDA94"]), float(r["LAT_GDA94"])), data_origin="ga-harvest")
        n = 0
        for part in (tidy(r.get("PROCESSING_TYPE")) or "unknown").lower().split(","):
            part = part.strip()
            if part not in PROCESSING:
                stats[f"processing type with no CGI term: {part}"] += 1
                continue
            for slug in PROCESSING[part]:
                uri = vocab.concept(f"mining-processing-activity/{slug}")
                if db.execute("SELECT 1 FROM processing_type WHERE processing_activity_id = ? AND uri = ?",
                              (pa_id, uri)).fetchone():
                    continue
                n += 1
                insert(db, "processing_type", id=f"{pa_id}.type{n}", processing_activity_id=pa_id, uri=uri,
                       label=vocab.label(uri), data_origin="ga-derived")
        plant_activity_by_name[name.lower()] = pa_id
        stats["er:ProcessingActivity (GA)"] += 1

    # ---- mine waste
    commodities: dict[str, list] = defaultdict(list)
    # er:commodityOfInterest points into the deposit's feature: <deposit identifier>#<commodity gml:id>
    for c_id, mo_id, ident, label, rank in db.execute(
            "SELECT c.id, c.mineral_occurrence_id, o.identifier || '#' || c.id, c.commodity_label, c.commodity_rank "
            "FROM commodity c JOIN mineral_occurrence o ON o.id = c.mineral_occurrence_id "
            "WHERE c.commodity_uri NOT LIKE 'http://www.opengis.net/def/nil/%' ORDER BY c.commodity_rank NULLS LAST, c.id"):
        commodities[mo_id].append((c_id, ident, label))
    samples_by_waste: dict[int, list] = defaultdict(list)
    for s in samples:
        samples_by_waste[int(num(s["MINE_WASTE_ENO"]))].append(s)

    for w in sorted(wastes, key=lambda r: int(num(r["ENO"]))):
        eno = int(num(w["ENO"]))
        wid = f"miningwaste.{eno}"
        gtype = (tidy(w.get("WASTE_TYPE")) or "unknown").lower()
        if gtype in WASTE_TYPE:
            t_uri, t_label = f"{TEST_VOCAB}/waste-type/{WASTE_TYPE[gtype]}", WASTE_TYPE_LABEL.get(gtype, gtype)
        else:
            slug = re.sub(r"[^a-z0-9]+", "-", gtype).strip("-")
            t_uri, t_label = f"{LOCAL_DEF}/mining-waste-type/{slug}", gtype
            stats[f"waste type with no test bed term (local placeholder): {gtype}"] += 1
        storage = WASTE_STORAGE.get((tidy(w.get("STORAGE_TYPE")) or "").lower())
        s_uri = vocab.concept(f"waste-storage/{storage}") if storage else None

        # producer: the latest activity of the mine (or deposit) GA names, else the plant's activity
        act = None
        for n in names(w.get("ASSOCIATED_MINES_AND_DEPOSITS")):
            mine_id, mo_id = mine_by_name.get(n), mo_by_name.get(n)
            act = (latest(acts_by_mine[mine_id]) if mine_id in acts_by_mine else None) or \
                  (latest(acts_by_mo[mo_id]) if mo_id in acts_by_mo else None)
            if act:
                break
        pa_id = None
        if not act:
            pa_id = next((plant_activity_by_name[n] for n in names(w.get("ASSOCIATED_PROCESSING_PLANTS"))
                          if n in plant_activity_by_name), None)
        stats["er:MiningWaste (GA) of a mining activity" if act else "er:MiningWaste (GA) of a processing activity"
              if pa_id else "er:MiningWaste (GA) with no harvested producer (standalone)"] += 1

        n_samples = len(samples_by_waste.get(eno, []))
        height = num(w.get("MINE_WASTE_HEIGHT"))
        planned = num(w.get("PLANNED_VOLUME"))
        vol, vol_uom = num(w.get("CURRENT_VOLUME")), tidy(w.get("VOLUME_UNITS"))
        vol_uom = UOM.get(vol_uom, vol_uom)
        facts = [
            tidy(w.get("WASTE_STRUCTURE")) not in (None, "unknown") and sentence(w["WASTE_STRUCTURE"]),
            sentence(w.get("WASTE_STATUS")),
            tidy(w.get("REHABILITATED")) and f"Rehabilitated: {tidy(w['REHABILITATED'])}.",
            tidy(w.get("BACKFILL")) in ("Y", "N") and f"Backfill: {'yes' if w['BACKFILL'] == 'Y' else 'no'}.",
            height is not None and f"Height {height:g} {tidy(w.get('HEIGHT_UNITS')) or 'm'}.",
            vol is not None and f"Current volume {vol:g} {vol_uom or ''}.".replace(" .", "."),
            planned is not None and f"Planned volume {planned:g} {vol_uom or ''}.".replace(" .", "."),
            tidy(w.get("MINING_PROCESSING_PERIOD")) and f"Mining and processing period: {tidy(w['MINING_PROCESSING_PERIOD']).rstrip('.')}.",
            tidy(w.get("ASSOCIATED_MINES_AND_DEPOSITS")) and f"Mines and deposits: {tidy(w['ASSOCIATED_MINES_AND_DEPOSITS'])}.",
            tidy(w.get("ASSOCIATED_PROCESSING_PLANTS")) and f"Processing plants: {tidy(w['ASSOCIATED_PROCESSING_PLANTS'])}.",
            tidy(w.get("WASTE_COMMODITIES")) and f"Commodities: {tidy(w['WASTE_COMMODITIES'])}.",
            tidy(w.get("LOCATION_DESCRIPTION")) and f"Location: {tidy(w['LOCATION_DESCRIPTION']).rstrip('.')}.",
            tidy(w.get("REHABILITATION_DESCRIPTION")) and f"Rehabilitation: {tidy(w['REHABILITATION_DESCRIPTION']).rstrip('.')}.",
            tidy(w.get("ENVIRONMENTAL_DESCRIPTION")) and f"Environment: {tidy(w['ENVIRONMENTAL_DESCRIPTION']).rstrip('.')}.",
            tidy(w.get("MINERAL_LIBERATION")) not in (None, "Unknown") and f"Mineral liberation: {tidy(w['MINERAL_LIBERATION']).rstrip('.')}.",
            sentence(w.get("COMMENTS")),
            n_samples and f"{n_samples} geochemistry sample{'s' if n_samples > 1 else ''} (ama:MineWasteGeochem).",
        ]
        # er:miningWasteAmount needs a commodity of interest: one the waste is assayed or known for,
        # else the first commodity of the deposit
        cm = None
        deposit = act[2] if act else None
        if vol is not None and vol_uom and deposit and commodities.get(deposit):
            wanted = [SYMBOL.get(t, t).lower() for t in re.findall(r"[A-Za-z]+", (tidy(w.get("WASTE_COMMODITIES")) or "").split(":", 1)[-1])]
            cm = next((c for c in commodities[deposit] if (c[2] or "").lower() in wanted), commodities[deposit][0])
        method = vocab.concept("classification-method-used/non-compliant-resource-estimate") if cm else None
        insert(db, "mining_waste", id=wid, identifier=f"{GA_ID_BASE}/miningwaste/{eno}",
               name=tidy(w.get("MINE_WASTE_NAME")), description=" ".join(f for f in facts if f) or None,
               mining_activity_id=act[1] if act else None, processing_activity_id=pa_id,
               waste_type_uri=t_uri, waste_type_label=t_label,
               storage_type_uri=s_uri, storage_type_label=vocab.label(s_uri) if s_uri else None,
               waste_amount_value=vol if cm else None, waste_amount_uom=vol_uom if cm else None,
               waste_classification_method_uri=method, waste_classification_method_label=vocab.label(method) if method else None,
               data_origin="ga-harvest")
        if cm:
            insert(db, "waste_commodity_measure", id=f"{wid}.cm", mining_waste_id=wid, commodity_id=cm[0],
                   commodity_href=cm[1], commodity_title=cm[2])
            stats["er:MiningWaste (GA) with er:miningWasteAmount"] += 1
        insert(db, "mining_feature_occurrence", id=f"mfo.{wid}", specification_id=wid, specification_type="MiningWaste",
               shape=gpkg_point(float(w["LONGITUDE_GDA94"]), float(w["LATITUDE_GDA94"])), data_origin="ga-harvest")
        if tidy(w.get("WASTE_MINERALOGY")):
            insert(db, "waste_material", id=f"rockmaterial.{wid}", mining_waste_id=wid,
                   description=f"Mineralogy: {tidy(w['WASTE_MINERALOGY'])}")
        refs = [tidy(x) for x in re.split(r";\s+(?=[A-Z])", w.get("REFERENCES") or "") if tidy(x)]
        for k, title in enumerate(refs + [f"Geoscience Australia mine waste {eno}, ama:MineWaste ({WFS_NOTE})"], 1):
            insert(db, "source_citation", id=f"citation.{wid}.{k}", feature_id=wid, title=title)

        for k, s in enumerate(sorted(samples_by_waste.get(eno, []),
                                     key=lambda s: (int(num(s["SAMPLENO"])), tidy(s.get("SUBSAMPLEID")) or "")), 1):
            analyses = {}
            for col, v in s.items():
                m = re.match(r"^(.+)_(WEIGHT_PERCENT|PPM|PPB)$", col)
                if m and num(v) is not None:
                    analyses[m.group(1)] = {"value": num(v), "uom": {"WEIGHT_PERCENT": "%"}.get(m.group(2), m.group(2).lower()),
                                            "method": tidy(s.get(f"{m.group(1)}_METHOD"))}
            insert(db, "mine_waste_sample", id=f"wastesample.{eno}.{k}", mining_waste_id=wid,
                   sample_no=int(num(s["SAMPLENO"])), sample_id=tidy(s.get("SAMPLEID")),
                   subsample_id=tidy(s.get("SUBSAMPLEID")), sample_pid=tidy(s.get("SAMPLE_PID")),
                   originator=tidy(s.get("ORIGINATOR")), project=tidy(s.get("PROJECT")),
                   sample_reference=tidy(s.get("SAMPLE_REFERENCE")),
                   longitude=num(s.get("SAMPLE_LONGITUDE_GDA94")), latitude=num(s.get("SAMPLE_LATITUDE_GDA94")),
                   location_accuracy_m=num(s.get("SAMPLE_LOCATION_ACCURACY")), sampling_method=tidy(s.get("SAMPLING_METHOD")),
                   sample_type=tidy(s.get("SAMPLE_TYPE")), material_class=tidy(s.get("MATERIAL_CLASS")),
                   earth_material=tidy(s.get("EARTH_MATERIAL")), minerals=tidy(s.get("MINERALS")),
                   description=tidy(s.get("SAMPLE_DESCRIPTION")), top_depth_m=num(s.get("TOP_DEPTH_M")),
                   base_depth_m=num(s.get("BASE_DEPTH_M")), analysis_date=(s.get("ANALYSIS_DATETIME") or "")[:10] or None,
                   analyses=json.dumps(analyses, sort_keys=True) if analyses else None)
            stats["mine waste geochemistry samples"] += 1
        stats["er:MiningWaste (GA)"] += 1
    return stats


def finish(db: sqlite3.Connection) -> None:
    """After every plant, activity and waste (GA and synthetic) exists: the hrefs App-Schema writes."""
    for table in ("mine", "mining_activity", "processing_plant", "processing_activity", "mining_waste"):
        db.execute(f"UPDATE mining_feature_occurrence SET specification_href = "
                   f"(SELECT identifier FROM {table} WHERE {table}.id = specification_id) "
                   f"WHERE specification_href IS NULL AND specification_id IN (SELECT id FROM {table})")
    db.execute("UPDATE processing_plant_mine SET plant_href = (SELECT identifier FROM processing_plant p WHERE p.id = plant_id), "
               "plant_title = (SELECT plant_name FROM processing_plant p WHERE p.id = plant_id)")
    db.execute("UPDATE processing_activity SET plant_href = (SELECT identifier FROM processing_plant p WHERE p.id = plant_id), "
               "plant_title = (SELECT plant_name FROM processing_plant p WHERE p.id = plant_id)")
    # er:relatedMine [1..*] (nillable): the mines a plant serves, or an OGC nil reference when GA names none
    db.execute("CREATE TABLE r_plant_related_mine (id TEXT PRIMARY KEY, plant_id TEXT NOT NULL, "
               "href TEXT NOT NULL, title TEXT)")
    db.execute("""INSERT INTO r_plant_related_mine
                  SELECT ppm.plant_id || '.' || ppm.mine_id, ppm.plant_id, m.identifier, n.mine_name
                  FROM processing_plant_mine ppm JOIN mine m ON m.id = ppm.mine_id
                  LEFT JOIN mine_name n ON n.mine_id = m.id AND n.is_preferred = 1""")
    db.execute(f"""INSERT INTO r_plant_related_mine
                   SELECT p.id || '.nil', p.id, '{OGC_NIL}/unknown', 'unknown' FROM processing_plant p
                   WHERE p.id NOT IN (SELECT plant_id FROM processing_plant_mine)""")
    db.execute("CREATE INDEX r_plant_related_mine_idx ON r_plant_related_mine(plant_id)")
