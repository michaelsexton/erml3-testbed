"""Index of CGI vocabulary concepts, built from a local clone of
https://github.com/CGI-IUGS/cgi-vocabs (reference/cgi-vocabs).

    python tools/cgi_vocab.py            # (re)build data/cgi_vocab_index.json
    python tools/cgi_vocab.py --check    # verify every *_uri value in data/erml3.gpkg

The harvester imports `load()` to validate vocabulary URIs it writes.
"""
from __future__ import annotations

import json
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VOCAB_DIR = ROOT / "reference" / "cgi-vocabs" / "vocabularies"
INDEX = ROOT / "data" / "cgi_vocab_index.json"
GPKG = ROOT / "data" / "erml3.gpkg"

# URIs that are valid but are not CGI concepts
# *_uri columns that link to features (GA PIDs, this service's identifiers), not vocabulary concepts
LINK_COLUMNS = {"ga_source_uri", "specification_uri", "mine_uri"}

NON_CGI_OK = (
    "http://www.opengis.net/def/nil/",            # OGC nil reasons
    "https://pid.geoscience.gov.au/def/voc/ga/",  # GA location-method vocabulary (as served by GA)
    "http://example.org/erml3-test/def/",         # local placeholders for code lists with no CGI scheme
    "http://example.org/erml3-test/vocab/",       # test bed schemes the web app shares (relationships, roles)
    "http://resource.geosciml.org/classifier/ics/ischart/",  # ICS chart units (checked by tools/ics_chart.py)
)


def build() -> dict[str, dict]:
    import rdflib
    from rdflib.namespace import RDF, SKOS

    index: dict[str, dict] = {}
    for ttl in sorted(VOCAB_DIR.rglob("*.ttl")):
        g = rdflib.Graph().parse(ttl)
        for c in g.subjects(RDF.type, SKOS.Concept):
            labels = {l.language: str(l) for l in g.objects(c, SKOS.prefLabel)}
            index[str(c)] = {
                "label": labels.get("en") or labels.get(None) or next(iter(labels.values()), ""),
                "scheme": ttl.stem,
            }
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    INDEX.write_text(json.dumps(index, indent=1, sort_keys=True))
    return index


def load() -> dict[str, dict]:
    if not INDEX.exists():
        return build()
    return json.loads(INDEX.read_text())


def check(gpkg: Path = GPKG) -> list[tuple]:
    """Return (table, column, uri, count) for every URI not found in the CGI index."""
    index = load()
    db = sqlite3.connect(gpkg)
    bad = []
    tables = [r[0] for r in db.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'gpkg_%' AND name NOT LIKE 'sqlite_%'")]
    for t in tables:
        for col in [r[1] for r in db.execute(f"PRAGMA table_info({t})") if r[1].endswith("_uri")]:
            if col in LINK_COLUMNS:
                continue
            for uri, n in db.execute(f"SELECT {col}, count(*) FROM {t} WHERE {col} IS NOT NULL GROUP BY 1"):
                if uri not in index and not uri.startswith(NON_CGI_OK):
                    bad.append((t, col, uri, n))
    return bad


if __name__ == "__main__":
    if "--check" in sys.argv:
        problems = check()
        for p in problems:
            print("  NOT IN CGI VOCAB:", *p)
        print(f"{len(problems)} unknown vocabulary URI(s)")
        sys.exit(1 if problems else 0)
    idx = build()
    print(f"indexed {len(idx)} concepts -> {INDEX}")
