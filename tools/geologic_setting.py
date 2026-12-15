"""Geological setting and temporal controls of the deposits, from Geoscience Australia's
ama:MineralDepositTemporalControls (the WFS form of "Geological setting, age and endowment of
major Australian mineral deposits", eCat 149917), the Australian Stratigraphic Units Database
(stratunit:StratigraphicUnit) and the International Chronostratigraphic Chart (ics_chart.py).

For each deposit GA describes, written to the ERML 3.0 tables of db/schema.sql:

  gsmlb:geologicHistory   geologic_event: the age of the first dated host unit (ASUD), GA's first,
                          second and third mineralising events with their ages (numeric range =
                          age +/- error, named by the narrowest ICS unit) and dating method, and
                          metamorphism; event_process: CGI event processes from GA's deposit
                          environment and group
  gsmlb:relatedFeature    geologic_feature_relation: host units, associated igneous units (by their
                          timing relative to ore) and the superprovince, province and subprovince
  er:composition          earth_resource_material: the host rocks (ASUD lithology) and regional and
                          proximal alteration; these replace the synthetic composition
  er:geneticDescription   mineral_system: one er:MineralSystem per GA metallogenic event, linked from
                          the deposits whose principal (primary) event it is
  gml:description         mining district, Fe-S-O and sulfate minerals, GA comments

Every value is GA's. Terms GA gives as text are mapped to CGI concepts where one fits (event
processes, lithology of alteration); relationships and roles use the test bed schemes the web app
uses (http://example.org/erml3-test/vocab/...), because GeoSciML names no vocabulary for them.
"""
from __future__ import annotations

import re
import sqlite3
from collections import Counter, defaultdict

from common import CGI, GA_ID_BASE, insert

TEST_VOCAB = "http://example.org/erml3-test/vocab"
SU = "http://pid.geoscience.gov.au/geologicFeature/au/SU"
ASUD_PROVINCE = "https://asud.ga.gov.au/search-stratigraphic-units/geological-province/"
TC_LAYER = "ama:MineralDepositTemporalControls"
ORDINALS = ["FIRST", "SECOND", "THIRD", "FOURTH", "FIFTH", "SIXTH"]

RELATIONSHIP = {"hosted-by": "hosted by", "associated-with": "associated with", "located-in": "located in"}
ROLE = {
    "host-unit": "host unit", "geological-province": "geological province",
    "associated-igneous-unit": "associated igneous unit", "pre-ore-igneous-unit": "pre-ore igneous unit",
    "pre-to-syn-ore-igneous-unit": "pre- to syn-ore igneous unit", "syn-ore-igneous-unit": "syn-ore igneous unit",
    "post-ore-igneous-unit": "post-ore igneous unit",
}
ASSOCIATION = ("genetic", "genetic")

# GA deposit environment (as the WFS spells it) -> CGI event processes
ENVIRONMENT_PROCESS = {
    "supergene": ["chemical_weathering"],
    "erosional": ["erosion", "mechanical_deposition"],
    "basin chemical": ["chemical_precipitation"],
    "basin evaporative": ["chemical_precipitation"],
    "basin hydrothermal": ["alteration", "chemical_precipitation"],
    "volcanic basin hydrothermal": ["chemical_precipitation", "alteration"],
    "magmatic hydrothermal": ["intrusion", "alteration"],
    "magmatic": ["magmatic_crystallisation"],
    "metamorphic hydrothermal": ["metamorphic_process", "alteration"],
    "metamorphic": ["metamorphic_process"],
    "regional metasomatic": ["alteration"],
    "infiltrational": ["chemical_precipitation"],
}
# deposit groups whose process differs from their environment's
GROUP_PROCESS = {
    "placer": ["erosion", "mechanical_deposition"],
    "calcrete-hosted": ["chemical_precipitation"],
    "paleochannel": ["chemical_precipitation"],
    "laterite": ["chemical_weathering"],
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


def integer(v) -> int | None:
    n = num(v)
    return int(n) if n is not None else None


def lower_first(s: str) -> str:
    return s[:1].lower() + s[1:] if s and not s[:2].isupper() else s


def igneous_role(timing: str | None) -> str:
    t = (timing or "").lower()
    if re.match(r"^pre-? ?to syn", t):
        return "pre-to-syn-ore-igneous-unit"
    if t.startswith("pre-ore"):
        return "pre-ore-igneous-unit"
    if t.startswith("syn-ore"):
        return "syn-ore-igneous-unit"
    if t.startswith("post-ore"):
        return "post-ore-igneous-unit"
    return "associated-igneous-unit"


def unit_row(props: dict, chart, vocab) -> dict:
    """A stratigraphic_unit row from a stratunit:StratigraphicUnit record."""
    def named(uri):
        return (uri, chart.label(uri)) if chart.known(uri) else (None, None)
    lith = props.get("REPRESENTATIVELITHOLOGY_URI")
    older_uri, older_label = named(props.get("REPRESENTATIVEOLDERAGE_URI"))
    younger_uri, younger_label = named(props.get("REPRESENTATIVEYOUNGERAGE_URI"))
    return dict(
        stratno=integer(props["STRATNO"]), identifier=props.get("IDENTIFIER") or f"{SU}{integer(props['STRATNO'])}",
        name=tidy(props.get("NAME")) or f"Unit {props['STRATNO']}", description=tidy(props.get("DESCRIPTION")),
        unit_type=tidy(props.get("GEOLOGICUNITTYPE")), unit_rank=tidy(props.get("RANK")),
        lithology_uri=lith if vocab.known(lith) else None, lithology_label=vocab.label(lith) if vocab.known(lith) else None,
        geologic_history=tidy(props.get("GEOLOGICHISTORY")),
        older_age_ma=num(props.get("NUMERICOLDERAGE")), younger_age_ma=num(props.get("NUMERICYOUNGERAGE")),
        older_named_age_uri=older_uri, older_named_age_label=older_label,
        younger_named_age_uri=younger_uri, younger_named_age_label=younger_label)


def build(db: sqlite3.Connection, vocab, chart, records: list[dict], units: dict[int, dict]) -> Counter:
    """Write the setting and history of every harvested deposit GA describes. Returns counts."""
    stats: Counter = Counter()
    mos = dict(db.execute("SELECT id, name FROM mineral_occurrence"))
    identifiers = dict(db.execute("SELECT id, identifier FROM mineral_occurrence"))

    for stratno, props in sorted(units.items()):
        insert(db, "stratigraphic_unit", **unit_row(props, chart, vocab))
    unit_rows = {r[0]: r for r in db.execute(
        "SELECT stratno, name, lithology_uri, lithology_label, older_age_ma, younger_age_ma, older_named_age_uri, "
        "older_named_age_label, younger_named_age_uri, younger_named_age_label, description FROM stratigraphic_unit")}

    def process(uri_tail: str) -> tuple[str, str]:
        uri = vocab.concept(f"eventprocess/{uri_tail}")
        return uri, vocab.label(uri)

    def named(ma: float | None) -> tuple[str | None, str | None]:
        u = chart.unit_at(ma)
        return (u.uri, u.label) if u else (None, None)

    systems: dict[int, dict] = {}
    event_systems: list[tuple[str, int]] = []  # (event id, GA event no), linked once the systems exist
    for t in sorted(records, key=lambda r: integer(r["DEPOSIT_ENO"])):
        eno = integer(t["DEPOSIT_ENO"])
        mo_id = f"mineraloccurrence.{eno}"
        if mo_id not in mos:
            stats["temporal-control records for deposits not in the harvest"] += 1
            continue
        stats["deposits with a geological setting"] += 1
        ga_uri = tidy(t.get("DEPOSIT_PID"))

        # ---- related features: host units, igneous units, provinces
        relations: list[dict] = []

        def relate(href, title, relationship, role, **extra):
            if any(r["related_feature_href"] == href and r["relationship_uri"].endswith("/" + relationship) for r in relations):
                return
            relations.append(dict(
                related_feature_href=href, related_feature_title=title,
                relationship_uri=f"{TEST_VOCAB}/geologic-relationship/{relationship}", relationship_label=RELATIONSHIP[relationship],
                target_role_uri=f"{TEST_VOCAB}/relation-role/{role}", target_role_label=ROLE[role], **extra))

        hosts = []
        for o in ORDINALS:
            name, stratno = tidy(t.get(f"{o}_HOST_ROCK_NAME")), integer(t.get(f"{o}_HOST_ROCK_STRATNO"))
            desc, age = tidy(t.get(f"{o}_HOST_ROCK_DESCRIPTION")), tidy(t.get(f"{o}_HOST_ROCK_AGE"))
            if not (name or desc):
                continue
            hosts.append(dict(name=name, stratno=stratno, description=desc, age=age))
            if stratno:
                unit = unit_rows.get(stratno)
                relate(tidy(t.get(f"{o}_HOST_ROCK_PID")) or f"{SU}{stratno}", unit[1] if unit else name,
                       "hosted-by", "host-unit", stratno=stratno, unit_age=age)
        for o in ORDINALS:
            stratno = integer(t.get(f"{o}_IGNEOUS_ROCK_STRATNO"))
            if not stratno:
                continue
            timing = tidy(t.get(f"{o}_IGNEOUS_ROCK_RELATIVE_TIMING"))
            unit = unit_rows.get(stratno)
            relate(tidy(t.get(f"{o}_IGNEOUS_ROCK_PID")) or f"{SU}{stratno}",
                   unit[1] if unit else tidy(t.get(f"{o}_IGNEOUS_ROCK_NAME")), "associated-with", igneous_role(timing),
                   stratno=stratno, unit_age=tidy(t.get(f"{o}_IGNEOUS_ROCK_AGE")), relative_timing=timing)
        for level in ("SUPERPROVINCE", "PROVINCE", "SUBPROVINCE"):
            p_eno = integer(t.get(f"{level}_ENO"))
            if p_eno:
                relate(f"{ASUD_PROVINCE}{p_eno}", tidy(t.get(f"{level}_NAME")) or f"Province {p_eno}",
                       "located-in", "geological-province", province_eno=p_eno)
        for n, r in enumerate(relations, 1):
            insert(db, "geologic_feature_relation", id=f"geologicfeaturerelation.{eno}.{n}", mineral_occurrence_id=mo_id,
                   relation_order=n, data_origin="ga-harvest", **r)
            stats["gsmle:GeologicFeatureRelation"] += 1

        # ---- geologic history
        def event(order, kind, name, description, **cols):
            eid = f"geologicevent.{eno}.{order}"
            insert(db, "geologic_event", id=eid, mineral_occurrence_id=mo_id, event_order=order, event_kind=kind,
                   name=name, description=description, ga_source_uri=ga_uri, **cols)
            stats[f"gsmlb:GeologicEvent ({kind})"] += 1
            return eid

        host_unit = next((unit_rows[h["stratno"]] for h in hosts if h["stratno"] in unit_rows
                          and unit_rows[h["stratno"]][4] is not None and unit_rows[h["stratno"]][5] is not None), None)
        if host_unit:
            _, uname, _, _, older, younger, o_uri, o_label, y_uri, y_label, _ = host_unit
            if not o_uri:
                o_uri, o_label = named(older)
            if not y_uri:
                y_uri, y_label = named(younger)
            event(0, "host-unit", f"Formation of the {uname}",
                  "Age range of the host unit in the Australian Stratigraphic Units Database.",
                  older_bound_ma=older, younger_bound_ma=younger,
                  older_named_age_uri=o_uri, older_named_age_label=o_label,
                  younger_named_age_uri=y_uri, younger_named_age_label=y_label, data_origin="ga-derived")

        principal = None
        for i, o in enumerate(ORDINALS[:3], 1):
            no = integer(t.get(f"{o}_EVENTNO"))
            ev = {k: tidy(t.get(f"{o}_{c}")) for k, c in (
                ("name", "EVENT_NAME"), ("timing", "EVENT_TIMING"), ("contribution", "CONTRIBUTION"),
                ("deposit_environment", "EVENT_DEPOSIT_ENVIRONMENT"), ("deposit_group", "EVENT_DEPOSIT_GROUP"),
                ("deposit_type", "EVENT_DEPOSIT_TYPE"), ("age_type", "AGE_TYPE"), ("age_basis", "AGE_BASIS"),
                ("mineral_dated", "MINERAL_DATED"), ("age_system", "AGE_SYSTEM"),
                ("radiometric_age_type", "RADIOMETRIC_AGE_TYPE"), ("age_instrumentation", "AGE_INSTRUMENTATION"),
                ("age_confidence", "AGE_CONFIDENCE"))}
            age, err = num(t.get(f"{o}_AGE_MA")), num(t.get(f"{o}_AGE_ERROR"))
            if not (no or ev["name"] or age is not None):
                continue
            older = younger = None
            if age is not None:
                older, younger = round(age + (err or 0), 4), round(max(0.0, age - (err or 0)), 4)
            o_uri, o_label = named(older)
            y_uri, y_label = named(younger)
            dating = " ".join(x for x in (ev["age_type"] and f"{ev['age_type']} age",
                                          ev["age_basis"] and f"from {lower_first(ev['age_basis'])}") if x)
            method = ", ".join(x for x in (
                ev["age_system"] and (ev["age_system"] + (f" on {lower_first(ev['mineral_dated'])}" if ev["mineral_dated"] else "")),
                ev["radiometric_age_type"], ev["age_instrumentation"]) if x)
            parts = [
                ", ".join(x for x in (ev["timing"] and f"{ev['timing']} event",
                                      ev["contribution"] and f"{lower_first(ev['contribution'])} contribution") if x),
                ev["deposit_type"] and "Deposit type: " + " / ".join(
                    x for x in (ev["deposit_environment"], ev["deposit_group"], ev["deposit_type"]) if x),
                age is not None and f"Age {age:g} Ma" + (f" ± {err:g}" if err else "")
                + (f" ({ev['age_confidence']})" if ev["age_confidence"] else ""),
                (dating + (": " if dating and method else "") + method) if (dating or method) else None,
            ]
            description = ". ".join(p[:1].upper() + p[1:] for p in parts if p) + "." if any(parts) else None
            system_id = None
            if no:
                system_id = no
                s = systems.setdefault(no, dict(name=ev["name"] or f"Metallogenic event {no}", ages=[], deposits=[]))
                if age is not None:
                    s["ages"].append(age)
            eid = event(i, "mineralisation", ev["name"] or (f"{ev['deposit_type']} ({(ev['timing'] or 'event').lower()})"
                                                             if ev["deposit_type"] else f"Mineralising event {i}"),
                        description, ga_event_no=no,
                        age_ma=age, age_error_ma=err, older_bound_ma=older, younger_bound_ma=younger,
                        older_named_age_uri=o_uri, older_named_age_label=o_label,
                        younger_named_age_uri=y_uri, younger_named_age_label=y_label,
                        data_origin="ga-harvest", **{k: v for k, v in ev.items() if k != "name"})
            if system_id:
                event_systems.append((eid, no))
            group, env = (ev["deposit_group"] or "").lower(), (ev["deposit_environment"] or "").lower()
            procs = GROUP_PROCESS.get(group) or ENVIRONMENT_PROCESS.get(env) or []
            if env and env != "unknown" and not procs:
                stats[f"deposit environment with no event process: {env}"] += 1
            for n, p in enumerate(procs, 1):
                uri, label = process(p)
                insert(db, "event_process", id=f"eventprocess.{eno}.{i}.{n}", geologic_event_id=eid, uri=uri, label=label)
            if no and (principal is None or (ev["timing"] == "Primary" and principal[1] != "Primary")):
                principal = (no, ev["timing"])

        grade_lo, grade_hi = tidy(t.get("PEAK_META_MORPHIC_GRADE_LOWER_LIMIT")), tidy(t.get("PEAK_META_MORPHIC_GRADE_UPPER_LIMIT"))
        meta_timing = tidy(t.get("METAMORPHIC_TIMING"))
        if grade_lo or grade_hi or meta_timing:
            grade = grade_lo if not grade_hi or grade_hi == grade_lo else f"{grade_lo or '?'} to {grade_hi}"
            desc = ". ".join(x for x in (grade and f"Peak metamorphic grade {grade}",
                                         meta_timing and f"Peak metamorphism {meta_timing} relative to mineralisation") if x) + "."
            eid = event(4, "metamorphism", "Peak metamorphism", desc, timing=meta_timing, data_origin="ga-harvest")
            uri, label = process("metamorphic_process")
            insert(db, "event_process", id=f"eventprocess.{eno}.4.1", geologic_event_id=eid, uri=uri, label=label)

        if principal:
            systems[principal[0]]["deposits"].append(mo_id)

        # ---- composition: GA host rocks and alteration replace the synthetic composition
        materials = []
        for h in hosts:
            unit = unit_rows.get(h["stratno"])
            label = " ".join(x for x in ((h["name"] if h["name"] and h["name"] != "Unnamed" else None),
                                          h["age"] and f"({h['age']})") if x)
            materials.append(dict(role="host-rock", lithology_uri=unit[2] if unit else None,
                                  lithology_label=unit[3] if unit else None, stratno=h["stratno"],
                                  material_description=": ".join(x for x in (label, h["description"]) if x) or None))
        alteration_group = tidy(t.get("ALTERATION_GROUP"))
        for column, label in (("REGIONAL_ALTERATION_ASSEMBLAGE", "Regional alteration"),
                              ("PROXIMAL_ALTERATION_ASSEMBLAGE", "Proximal alteration")):
            v = tidy(t.get(column))
            if v:
                lith = vocab.concept("lithology/metasomatic_rock")
                materials.append(dict(role="alteration-product", lithology_uri=lith, lithology_label=vocab.label(lith),
                                      stratno=None, material_description=f"{label}"
                                      + (f" (alteration group: {alteration_group})" if alteration_group else "") + f": {v}"))
        if materials:
            db.execute("DELETE FROM earth_resource_material WHERE mineral_occurrence_id = ?", (mo_id,))
            for n, m in enumerate(materials, 1):
                role_uri = vocab.concept(f"earth-resource-material-role/{m.pop('role')}")
                insert(db, "earth_resource_material", id=f"erm.{eno}.ga{n}", mineral_occurrence_id=mo_id,
                       role_uri=role_uri, role_label=vocab.label(role_uri), material_id=f"rockmaterial.{eno}.ga{n}",
                       data_origin="ga-harvest", **m)
                stats["er:EarthResourceMaterial (GA)"] += 1

        # ---- description: district, Fe-S-O and sulfate minerals, comments
        fes = []
        for i, o in enumerate(ORDINALS[:4]):
            m = tidy(t.get(f"{o}_FE_S_O_MINERAL"))
            if not m:
                break
            if fes:
                rel = tidy(t.get(f"FE_S_O_RELATIONSHIP_{ORDINALS[i - 1]}_TO_{o}")) or ","
                fes.append("," if rel == "," else f" {rel}")
            fes.append(("" if not fes else " ") + m.lower())
        sulfates = [f"{m.lower()}" + (f" ({a})" if a else "") for o in ORDINALS[:3]
                    if (m := tidy(t.get(f"{o}_SULFATE_MINERAL"))) for a in [tidy(t.get(f"{o}_SULFATE_MINERAL_ABUNDANCE"))]]
        description = " ".join(x for x in (
            tidy(t.get("MINING_DISTRICT")) and f"Mining district: {tidy(t.get('MINING_DISTRICT'))}.",
            fes and f"Fe-S-O minerals (most to least abundant): {''.join(fes)}.",
            sulfates and f"Sulfate minerals: {', '.join(sulfates)}.",
            tidy(t.get("COMMENTS")),
        ) if x) or None
        if description:
            db.execute("UPDATE mineral_occurrence SET description = ? WHERE id = ?", (description, mo_id))

    # ---- mineral systems: one per GA metallogenic event that is some deposit's principal event
    for no, s in sorted(systems.items()):
        if not s["deposits"]:
            continue
        ms_id = f"mineralsystem.{no}"
        ages = s["ages"]
        span = (f" Event ages of its deposits: {min(ages):g} to {max(ages):g} Ma." if len(set(ages)) > 1
                else f" Event age: {ages[0]:g} Ma." if ages else "")
        insert(db, "mineral_system", id=ms_id, identifier=f"{GA_ID_BASE}/mineralsystem/{no}", name=s["name"],
               description=f"Metallogenic event {no} of Geoscience Australia's mineral deposit temporal controls "
                           f"({TC_LAYER}), the principal event of {len(s['deposits'])} deposit(s).{span}",
               association_type_uri=f"{TEST_VOCAB}/mineral-system-association/{ASSOCIATION[0]}",
               association_type_label=ASSOCIATION[1], ga_event_no=no,
               oldest_age_ma=max(ages) if ages else None, youngest_age_ma=min(ages) if ages else None,
               data_origin="ga-harvest")
        stats["er:MineralSystem"] += 1
        for n, mo_id in enumerate(sorted(s["deposits"]), 1):
            insert(db, "mineral_system_resource", id=f"{ms_id}.{n}", mineral_system_id=ms_id,
                   mineral_occurrence_id=mo_id, resource_href=identifiers[mo_id], resource_title=mos[mo_id])
            db.execute("UPDATE mineral_occurrence SET genetic_description_href = ?, genetic_description_title = ? "
                       "WHERE id = ?", (f"{GA_ID_BASE}/mineralsystem/{no}", s["name"], mo_id))
    # each event links to its system when the system exists (it is some deposit's principal event)
    for eid, no in event_systems:
        if systems[no]["deposits"]:
            db.execute("UPDATE geologic_event SET mineral_system_id = ? WHERE id = ?", (f"mineralsystem.{no}", eid))
    return stats
