"""Units of the International Chronostratigraphic Chart with their boundary ages, for naming the
ages of geologic events (gsmlb:olderNamedAge / gsmlb:youngerNamedAge).

The chart is the ICS's SKOS Turtle (VocPub profile), pinned to a commit so the harvest is
reproducible, and cached in data/raw/. Units are written with their CGI IRIs
(http://resource.geosciml.org/classifier/ics/ischart/<Unit>), which GeoSciML and ERML data use and
which share the chart's local names.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "raw" / "ics_chart.ttl"
ICS_COMMIT = "6c565a046be6b2e8e9a9a7c59251e8c4991bd1af"
ICS_URL = f"https://raw.githubusercontent.com/i-c-stratigraphy/chart/{ICS_COMMIT}/chart.vocpub.ttl"
ICS_DATA = "https://data.stratigraphy.org/data/gts/"
ICS_CGI = "http://resource.geosciml.org/classifier/ics/ischart/"
GTS = "http://resource.geosciml.org/ontology/timescale/gts#"
TIME = "http://www.w3.org/2006/time#"
# smallest first: a numeric age is named by the narrowest unit that contains it
RANKS = ["Age", "Epoch", "Period", "Era", "Eon", "Super-Eon"]


@dataclass(frozen=True)
class Unit:
    uri: str
    label: str
    rank: str
    older_ma: float
    younger_ma: float


class Chart:
    def __init__(self, units: list[Unit]):
        self.units = units
        self.by_uri = {u.uri: u for u in units}

    def known(self, uri: str | None) -> bool:
        return bool(uri) and uri in self.by_uri

    def label(self, uri: str) -> str:
        return self.by_uri[uri].label

    def unit_at(self, ma: float | None, coarsest: str = "Super-Eon") -> Unit | None:
        """The narrowest unit containing `ma` (younger <= ma <= older), no finer than needed and no
        coarser than `coarsest`."""
        if ma is None:
            return None
        allowed = RANKS[:RANKS.index(coarsest) + 1]
        found = [u for u in self.units if u.rank in allowed and u.younger_ma <= ma <= u.older_ma]
        if not found:
            return None
        # at a boundary two units of a rank match: prefer the one whose younger boundary it is not
        found.sort(key=lambda u: (allowed.index(u.rank), u.younger_ma == ma and ma != 0, u.older_ma - u.younger_ma))
        return found[0]


def load(refresh: bool = False) -> Chart:
    from rdflib import Graph, Namespace, URIRef
    from rdflib.namespace import RDF, SKOS

    if refresh or not CACHE.exists():
        r = requests.get(ICS_URL, timeout=120, headers={"User-Agent": "erml3-test-harvester/0.3"})
        r.raise_for_status()
        CACHE.parent.mkdir(parents=True, exist_ok=True)
        CACHE.write_bytes(r.content)
    g = Graph().parse(CACHE, format="turtle")
    gts, time = Namespace(GTS), Namespace(TIME)
    in_mya = URIRef(ICS_DATA + "inMYA")

    def boundary(node, predicate) -> float | None:
        b = g.value(node, predicate)
        if b is None:
            return None
        v = g.value(b, in_mya)
        return float(v) if v is not None else 0.0

    units = []
    for c in g.subjects(RDF.type, SKOS.Concept):
        s = str(c)
        if not s.startswith(ICS_DATA):
            continue
        rank = g.value(c, gts.rank)
        older, younger = boundary(c, time.hasBeginning), boundary(c, time.hasEnd)
        if rank is None or older is None:
            continue
        label = next((str(l) for l in g.objects(c, SKOS.prefLabel) if l.language == "en"), s.rsplit("/", 1)[-1])
        units.append(Unit(ICS_CGI + s[len(ICS_DATA):], label, str(rank).rsplit("/", 1)[-1],
                          older, younger if younger is not None else 0.0))
    if not units:
        raise RuntimeError(f"no ICS chart units read from {CACHE}")
    return Chart(units)


if __name__ == "__main__":
    chart = load()
    print(len(chart.units), "units")
    for ma in (0, 6.7, 357, 1590, 2700, 4000):
        u = chart.unit_at(ma)
        print(ma, u and (u.label, u.rank, u.older_ma, u.younger_ma))
