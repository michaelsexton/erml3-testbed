#!/usr/bin/env python3
"""
Harvests the Geoscience Australia sources the test bed dataset is built from, into tools/ga/.

    python3 tools/harvest_ga.py --cache .ga-cache      fetch (or reuse cached) sources, write tools/ga/
    python3 tools/harvest_ga.py --cache .ga-cache --raw-only   download only

Sources (all © Commonwealth of Australia (Geoscience Australia), CC BY 4.0):

- "Geological setting, age and endowment of major Australian mineral deposits - a compilation
  (2024 update)", eCat 149917: Appendix A (deposits), B (provinces), C (deposit classification),
  D (mineral abbreviations). It supersedes eCat 145716.
- The EarthResource WFS (services.ga.gov.au/gis/earthresource): er:MineralOccurrence, er:Mine and
  er:MiningActivity (ERML 2.0), and ama:MineralDepositTemporalControls, ama:ReservesAndResources,
  ama:ProcessingPlants and ama:MineWaste.
- The Stratigraphic Units WFS (services.ga.gov.au/gis/stratunits): stratunit:StratigraphicUnit for
  the units that host or accompany the deposits.

The compilation's deposits (by ENO, GA's entity number) are the core. Every other source is kept
only where it joins to them, so tools/ga/ stays small enough to commit and the generator
(tools/generate-data.mjs) runs offline. Output is sorted and written one record per line, so a
re-harvest diffs cleanly.

Standard library only. Downloads are untrusted input: XML is parsed with ElementTree (no entity
expansion of external resources) and spreadsheets are read as plain XML from the zip container.
"""
import argparse
import hashlib
import json
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'tools' / 'ga'

ER_WFS = 'https://services.ga.gov.au/gis/earthresource/ows'
STRAT_WFS = 'https://services.ga.gov.au/gis/stratunits/ows'
DOWNLOADS = 'https://d28rz98at9flks.cloudfront.net/'
COMPILATION = {
    'ecat': '149917',
    'pid': 'https://pid.geoscience.gov.au/dataset/ga/149917',
    'title': 'Geological setting, age and endowment of major Australian mineral deposits - a compilation (2024 update)',
    'files': {'deposits': '149917/149917_01_1.xlsx', 'provinces': '149917/149917_02_0.xlsx',
              'classification': '149917/149917_03_0.xlsx', 'minerals': '149917/149917_04_0.xlsx'},
}
SUPERSEDED = {'ecat': '145716', 'pid': 'https://pid.geoscience.gov.au/dataset/ga/145716',
              'title': 'Geological setting, age and endowment of major Australian mineral deposits - a compilation'}
SORT_KEYS = {
    'stratunit:StratigraphicUnit': 'STRATNO',
    'ama:MineralDepositTemporalControls': 'DEPOSIT_ENO',
    'ama:MineralOccurrencesDiscoveryAndExploration': 'OCCURRENCE_ENO',
    'ama:ReservesAndResources': 'GRADE_NO',
}
LICENCE = 'CC BY 4.0'
ATTRIBUTION = '© Commonwealth of Australia (Geoscience Australia)'

XLSX = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
XLSX_REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
XLINK = '{http://www.w3.org/1999/xlink}'
XSI_NIL = '{http://www.w3.org/2001/XMLSchema-instance}nil'


# ---------------------------------------------------------------- fetching

def fetch(url: str, cache: Path | None) -> bytes:
    """GET with retries; cached by URL hash when a cache directory is given."""
    path = cache / hashlib.sha1(url.encode()).hexdigest() if cache else None
    if path and path.exists():
        return path.read_bytes()
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'erml3-testbed-harvest'}), timeout=180) as r:
                data = r.read()
            break
        except Exception as e:  # network errors, HTTP 5xx
            if attempt == 4:
                raise SystemExit(f'{url}: {e}')
            time.sleep(2 ** attempt)
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


def wfs_url(base: str, **params: str) -> str:
    return base + '?' + urllib.parse.urlencode({'service': 'WFS', **params})


def wfs_json(base: str, type_name: str, cache: Path | None, cql: str | None = None, page: int = 5000) -> list[dict]:
    """All features of a simple-feature layer as GeoJSON features (WFS 2.0 paging)."""
    out, start = [], 0
    while True:
        # paging needs a stable order
        params = {'version': '2.0.0', 'request': 'GetFeature', 'typeNames': type_name,
                  'outputFormat': 'application/json', 'count': str(page), 'startIndex': str(start),
                  'sortBy': SORT_KEYS.get(type_name, 'ENO')}
        if cql:
            params['CQL_FILTER'] = cql
        doc = json.loads(fetch(wfs_url(base, **params), cache))
        out += doc['features']
        if len(doc['features']) < page:
            return out
        start += page


def wfs_gml(base: str, type_name: str, cache: Path | None, ids: list[str] | None = None, max_features: int = 5000) -> list[ET.Element]:
    """Features of an app-schema (complex) layer as ElementTree elements (WFS 1.1.0 GML)."""
    if ids is None:
        batches = [None]
    else:
        batches = [ids[i:i + 80] for i in range(0, len(ids), 80)]
    out = []
    for batch in batches:
        params = {'version': '1.1.0', 'request': 'GetFeature', 'typeName': type_name}
        if batch:
            params['featureID'] = ','.join(batch)
        else:
            params['maxFeatures'] = str(max_features)
        root = ET.fromstring(fetch(wfs_url(base, **params), cache))
        for members in root:
            if local(members.tag) in ('featureMembers', 'featureMember'):
                out += list(members)
    return out


# ---------------------------------------------------------------- spreadsheets

def xlsx_sheets(data: bytes) -> dict[str, list[list[str]]]:
    """Sheet name → rows of cell strings, from an .xlsx file's XML parts."""
    import io
    z = zipfile.ZipFile(io.BytesIO(data))
    shared = []
    if 'xl/sharedStrings.xml' in z.namelist():
        for si in ET.fromstring(z.read('xl/sharedStrings.xml')).iter(XLSX + 'si'):
            shared.append(''.join(t.text or '' for t in si.iter(XLSX + 't')))
    rels = {r.get('Id'): r.get('Target') for r in ET.fromstring(z.read('xl/_rels/workbook.xml.rels'))}
    sheets = {}
    for sheet in ET.fromstring(z.read('xl/workbook.xml')).iter(XLSX + 'sheet'):
        target = rels[sheet.get(XLSX_REL + 'id')].lstrip('/')
        target = target if target.startswith('xl/') else 'xl/' + target
        rows = []
        for row in ET.fromstring(z.read(target)).iter(XLSX + 'row'):
            cells = {}
            for c in row.iter(XLSX + 'c'):
                v, t = c.find(XLSX + 'v'), c.get('t')
                if t == 'inlineStr':
                    value = ''.join(x.text or '' for x in c.iter(XLSX + 't'))
                elif v is None:
                    continue
                elif t == 's':
                    value = shared[int(v.text)]
                else:
                    value = v.text or ''
                cells[column(c.get('r'))] = value.strip()
            if cells:
                rows.append([cells.get(i, '') for i in range(max(cells) + 1)])
        sheets[sheet.get('name')] = rows
    return sheets


def column(ref: str) -> int:
    n = 0
    for ch in re.match(r'[A-Z]+', ref).group(0):
        n = n * 26 + ord(ch) - 64
    return n - 1


def number(text: str):
    """Spreadsheet numbers come as text such as 4.0000000000000001E-3; keep 6 significant figures."""
    try:
        x = float(text)
    except ValueError:
        return text
    if x == int(x) and abs(x) < 1e12:
        return int(x)
    return float(f'{x:.6g}')


def records(rows: list[list[str]]) -> list[dict]:
    header = rows[0]
    out = []
    for row in rows[1:]:
        rec = {}
        for i, name in enumerate(header):
            if name and i < len(row) and row[i] not in ('', None):
                rec[name.strip()] = number(row[i])
        if rec:
            out.append(rec)
    return out


# ---------------------------------------------------------------- ERML 2.0 GML

def local(tag: str) -> str:
    return tag.rsplit('}', 1)[-1]


def children(e: ET.Element, name: str) -> list[ET.Element]:
    return [c for c in e if local(c.tag) == name and c.get(XSI_NIL) != 'true']


def child(e: ET.Element | None, *path: str) -> ET.Element | None:
    for name in path:
        if e is None:
            return None
        found = children(e, name)
        e = found[0] if found else None
    return e


def text(e: ET.Element | None, *path: str):
    e = child(e, *path) if path else e
    if e is None or e.text is None or not e.text.strip():
        return None
    return number(e.text.strip()) if re.fullmatch(r'-?\d+(\.\d+)?([eE]-?\d+)?', e.text.strip()) else e.text.strip()


def ref(e: ET.Element | None) -> dict | None:
    if e is None or e.get(XLINK + 'href') is None:
        return None
    out = {'href': e.get(XLINK + 'href')}
    if e.get(XLINK + 'title'):
        out['title'] = e.get(XLINK + 'title')
    return out


def refs(e: ET.Element, name: str) -> list[dict]:
    return [r for r in (ref(c) for c in children(e, name)) if r]


def category(e: ET.Element | None) -> dict | None:
    """swe:Category inside a property, or an xlink on the property."""
    if e is None:
        return None
    cat = child(e, 'Category')
    if cat is not None:
        href = text(cat, 'identifier')
        return {'href': href, 'title': text(cat, 'label')} if href else None
    return ref(e)


def quantity(e: ET.Element | None) -> dict | None:
    q = child(e, 'Quantity') if e is not None else None
    if q is None or text(q, 'value') is None:
        return None
    uom = child(q, 'uom')
    return {'value': text(q, 'value'), 'uom': uom.get('code') if uom is not None else None}


def point(e: ET.Element | None) -> list[float] | None:
    """GA writes gsml:shape as WKT 'POINT (lat lon)' (EPSG:4283 axis order)."""
    t = text(e)
    m = re.match(r'POINT\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)\s*\)', t or '')
    return [round(float(m.group(2)), 5), round(float(m.group(1)), 5)] if m else None


def eno(href: str | None) -> int | None:
    m = re.search(r'/(\d+)$', href or '')
    return int(m.group(1)) if m else None


def location(occ: ET.Element | None) -> dict:
    mf = child(occ, 'MappedFeature') if occ is not None else None
    if mf is None:
        mf = child(occ, 'MiningFeatureOccurrence') if occ is not None else None
    if mf is None:
        return {}
    return {k: v for k, v in {
        'coordinates': point(child(mf, 'shape')),
        'locationMethod': category(child(mf, 'observationMethod')),
        'positionalAccuracy': quantity(child(mf, 'positionalAccuracy')),
        'mappingFrame': ref(child(mf, 'samplingFrame')),
    }.items() if v}


def mineral_occurrence(e: ET.Element, parent: int | None = None) -> list[dict]:
    """One ERML 2.0 er:MineralOccurrence (and its inline children) as compact records."""
    rec = {
        'eno': eno(text(e, 'identifier')),
        'identifier': text(e, 'identifier'),
        'name': text(e, 'name'),
        'observationMethod': category(child(e, 'observationMethod')),
        **location(child(e, 'occurrence')),
        'relatedFeature': refs(e, 'relatedFeature'),
        'expression': category(child(e, 'expression')),
        'form': [category(c) for c in children(e, 'form') if category(c)],
        'shape': [category(c) for c in children(e, 'shape') if category(c)],
        'sourceReference': refs(e, 'sourceReference'),
        'beginLifespanVersion': text(e, 'beginLifespanVersion'),
        'parent': parent or eno((ref(child(e, 'parent')) or {}).get('href')),
        'commodities': [],
        'type': ref(child(e, 'type')),
        'resourceExtraction': [eno(r['href']) for r in refs(e, 'resourceExtraction')],
    }
    for cd in children(e, 'commodityDescription'):
        c = child(cd, 'Commodity')
        if c is not None and ref(child(c, 'commodity')):
            rec['commodities'].append({'commodity': ref(child(c, 'commodity')), 'rank': text(c, 'commodityRank'),
                                       'importance': ref(child(c, 'commodityImportance'))})
    out = [rec]
    rec['children'] = []
    for ch in children(e, 'child'):
        mo = child(ch, 'MineralOccurrence')
        if mo is not None:
            kids = mineral_occurrence(mo, rec['eno'])
            rec['children'].append(kids[0]['eno'])
            out += kids
        elif ref(ch):
            rec['children'].append(eno(ref(ch)['href']))
    return [{k: v for k, v in r.items() if v not in (None, [], {})} for r in out]


def mine(e: ET.Element) -> dict:
    names = []
    for mn in children(e, 'mineName'):
        n = child(mn, 'MineName')
        if n is not None and text(n, 'mineName'):
            names.append({'mineName': text(n, 'mineName'), 'isPreferred': text(n, 'isPreferred') == 'true'})
    statuses = []
    for s in children(e, 'status'):
        st = child(s, 'MineStatus')
        if st is not None:
            statuses.append({k: v for k, v in {'status': ref(child(st, 'status')), 'startDate': text(st, 'startDate', 'TimeInstant', 'timePosition'),
                             'endDate': text(st, 'endDate', 'TimeInstant', 'timePosition')}.items() if v})
        elif ref(s):
            statuses.append({'status': ref(s)})
    rec = {
        'eno': eno(text(e, 'identifier')),
        'identifier': text(e, 'identifier'),
        **location(child(e, 'occurrence')),
        'mineName': names,
        'status': statuses,
        'sourceReference': refs(e, 'sourceReference'),
        'relatedMine': [eno(r['href']) for r in refs(e, 'relatedMine')],
        'relatedActivity': [eno(r['href']) for r in refs(e, 'relatedActivity')],
        'beginLifespanVersion': text(e, 'beginLifespanVersion'),
    }
    return {k: v for k, v in rec.items() if v not in (None, [], {})}


def mining_activity(e: ET.Element) -> dict:
    period = child(e, 'activityDuration', 'TimePeriod')
    products = []
    for pm in children(e, 'producedMaterial'):
        p = child(pm, 'Product')
        if p is None:
            continue
        products.append({k: v for k, v in {
            'product': ref(child(p, 'productName')) or ref(child(p, 'product')),
            'grade': quantity(child(p, 'grade')),
            'production': quantity(child(p, 'production')),
            'sourceCommodity': ref(child(p, 'sourceCommodity')),
        }.items() if v})
    rec = {
        'eno': eno(text(e, 'identifier')),
        'identifier': text(e, 'identifier'),
        **location(child(e, 'occurrence')),
        'begin': text(period, 'begin', 'TimeInstant', 'timePosition') if period is not None else None,
        'end': text(period, 'end', 'TimeInstant', 'timePosition') if period is not None else None,
        'activityType': ref(child(e, 'activityType')),
        'oreProcessed': quantity(child(e, 'oreProcessed')),
        'producedMaterial': products,
        'deposit': eno((ref(child(e, 'deposit')) or {}).get('href')),
        'associatedMine': eno((ref(child(e, 'associatedMine')) or {}).get('href')),
        'sourceReference': refs(e, 'sourceReference'),
    }
    return {k: v for k, v in rec.items() if v not in (None, [], {})}


# ---------------------------------------------------------------- harvest

def props(features: list[dict]) -> list[dict]:
    """GeoJSON features → their non-empty properties (coordinates are in the properties already)."""
    out = []
    for f in features:
        out.append({k: (v.strip() if isinstance(v, str) else v) for k, v in f['properties'].items()
                    if v not in (None, '') and not (isinstance(v, str) and not v.strip())})
    return out


# Temporal-controls fields the generator uses; the geology itself comes from the newer compilation.
TEMPORAL_KEYS = re.compile(r'^(DEPOSIT_ENO|DEPOSIT_PID|DEPOSIT_NAME|SYNONYMS|MINING_DISTRICT|OPERATING_STATUS|CITATIONS|DOIS'
                           r'|(SUPER|SUB)?PROVINCE_(ENO|NAME)|[A-Z]+_EVENT(NO|_NAME|_TIMING)|[A-Z]+_AGE_MA|[A-Z]+_(HOST|IGNEOUS)_ROCK_(PID|STRATNO|NAME))$')


WASTE_KEYS = {'ENO', 'MINE_WASTE_NAME', 'LONGITUDE_GDA94', 'LATITUDE_GDA94', 'WASTE_TYPE', 'WASTE_STRUCTURE', 'STORAGE_TYPE',
              'WASTE_STATUS', 'REHABILITATED', 'ASSOCIATED_MINES_AND_DEPOSITS', 'ASSOCIATED_PROCESSING_PLANTS', 'WASTE_COMMODITIES',
              'CURRENT_VOLUME', 'PLANNED_VOLUME', 'VOLUME_UNITS', 'MINE_WASTE_HEIGHT', 'HEIGHT_UNITS', 'MINING_PROCESSING_PERIOD', 'REFERENCES'}


def enos_in(text_value) -> list[int]:
    return [int(x) for x in re.findall(r'ENO\s*=\s*(\d+)', str(text_value or ''))]


def harvest(cache: Path | None, raw_only: bool) -> None:
    files = {k: fetch(DOWNLOADS + v, cache) for k, v in COMPILATION['files'].items()}
    deposits_book = xlsx_sheets(files['deposits'])
    deposits = records(deposits_book['Australia'])
    references = sorted({r[0] for r in deposits_book['References'] if r and r[0]})
    provinces_rows = xlsx_sheets(files['provinces'])['Sheet1']
    classification = records(xlsx_sheets(files['classification'])['Deposit Classification'])
    minerals_book = xlsx_sheets(files['minerals'])
    minerals = [{'abbreviation': r[0], 'mineral': r[1]} for r in minerals_book['Minerals'][1:] if len(r) > 1 and r[0]]
    alteration = [{'abbreviation': r[0], 'group': r[1]} for r in minerals_book['Alteration groups'] if len(r) > 1 and r[0]]

    core = sorted({d['ENO'] for d in deposits if isinstance(d.get('ENO'), int)})
    print(f'compilation: {len(deposits)} deposits, {len(core)} with an ENO', file=sys.stderr)

    # ERML 2.0 occurrences for the core deposits (with their inline children)
    mo_elements = wfs_gml(ER_WFS, 'er:MineralOccurrence', cache, [f'ga.er.mineraloccurrence.{n}' for n in core])
    occurrences = {}
    for e in mo_elements:
        for rec in mineral_occurrence(e):
            occurrences.setdefault(rec['eno'], rec)
    print(f'er:MineralOccurrence: {len(occurrences)} (core found: {sum(1 for n in core if n in occurrences)})', file=sys.stderr)

    activities_all = [mining_activity(e) for e in wfs_gml(ER_WFS, 'er:MiningActivity', cache)]
    mines_all = [mine(e) for e in wfs_gml(ER_WFS, 'er:Mine', cache)]
    temporal = props(wfs_json(ER_WFS, 'ama:MineralDepositTemporalControls', cache))
    plants_all = props(wfs_json(ER_WFS, 'ama:ProcessingPlants', cache))
    waste_all = props(wfs_json(ER_WFS, 'ama:MineWaste', cache))
    estimates_all = props(wfs_json(ER_WFS, 'ama:ReservesAndResources', cache))

    # Children (mineralised zones, lodes) are folded into their compilation deposit: `members` lists
    # every descendant, so activities and resource statements on a zone resolve to the deposit.
    core_set = set(core)
    def descendants(n, seen):
        for c in occurrences.get(n, {}).get('children', []):
            if c is not None and c not in seen and c not in core_set:
                seen.add(c)
                descendants(c, seen)
        return seen
    for n in core:
        if n in occurrences:
            members = sorted(descendants(n, set()))
            if members:
                occurrences[n]['members'] = members
            occurrences[n].pop('children', None)
            if occurrences[n].get('parent') not in core_set:
                occurrences[n].pop('parent', None)
    deposit_set = core_set | {m for n in core for m in occurrences.get(n, {}).get('members', [])}
    occurrences = {n: occurrences[n] for n in core if n in occurrences}
    activities = [a for a in activities_all if a.get('deposit') in deposit_set or a.get('associatedMine') in deposit_set]
    mine_enos = {a['associatedMine'] for a in activities if a.get('associatedMine')} | (deposit_set & {m['eno'] for m in mines_all})
    mines = [m for m in mines_all if m['eno'] in mine_enos]
    plants = [p for p in plants_all if set(enos_in(p.get('FEEDSTOCK_SOURCE'))) & (deposit_set | mine_enos)]
    mine_names = {}
    for m in mines:
        for n in m.get('mineName', []):
            mine_names.setdefault(n['mineName'].lower(), m['eno'])
    waste = [{k: v for k, v in w.items() if k in WASTE_KEYS} for w in waste_all if any(part.strip().lower() in mine_names for part in re.split(r'[,;]', str(w.get('ASSOCIATED_MINES_AND_DEPOSITS', ''))))]
    # every statement, not only the latest: the resource totals need each deposit's history
    estimates = [r for r in estimates_all if r.get('ENO') in deposit_set]
    temporal = [{k: v for k, v in t.items() if TEMPORAL_KEYS.match(k)} for t in temporal if t.get('DEPOSIT_ENO') in deposit_set]

    stratnos = set()
    for d in deposits:
        for key, value in d.items():
            if key.endswith('STRATNO'):
                stratnos |= {int(x) for x in re.findall(r'\d+', str(value))}
    for t in temporal:
        for key, value in t.items():
            if key.endswith('STRATNO') and value:
                stratnos.add(int(value))
    stratnos = sorted(stratnos)
    units = []
    for i in range(0, len(stratnos), 150):
        batch = stratnos[i:i + 150]
        units += [{k: v for k, v in u.items() if k != 'GMLID'}
                  for u in props(wfs_json(STRAT_WFS, 'stratunit:StratigraphicUnit', cache, cql=f'STRATNO IN ({",".join(map(str, batch))})'))]
    print(f'mines {len(mines)}, activities {len(activities)}, plants {len(plants)}, waste {len(waste)}, '
          f'estimates {len(estimates)}, temporal {len(temporal)}, units {len(units)}/{len(stratnos)}', file=sys.stderr)
    if raw_only:
        return

    OUT.mkdir(parents=True, exist_ok=True)
    write('deposits.json', 'Appendix A of eCat 149917: one record per deposit, non-empty columns only.',
          sorted(deposits, key=lambda d: (str(d.get('ENO', '')), d['Deposit'])))
    write('references.json', 'References sheet of Appendix A, eCat 149917.', references)
    write('provinces.json', 'Appendix B of eCat 149917: geological element, province, subprovince and zone.', provinces_rows)
    write('classification.json', 'Appendix C of eCat 149917: deposit environment, group and type with codes.', classification)
    write('minerals.json', 'Appendix D of eCat 149917: mineral and alteration-group abbreviations.', {'minerals': minerals, 'alteration': alteration})
    write('mineral-occurrences.json', 'er:MineralOccurrence (ERML 2.0) for the compilation deposits; members are the zones folded into each.',
          [occurrences[k] for k in sorted(occurrences)])
    write('mines.json', 'er:Mine (ERML 2.0) linked to the deposits.', sorted(mines, key=lambda m: m['eno']))
    write('mining-activities.json', 'er:MiningActivity (ERML 2.0) linked to the deposits.', sorted(activities, key=lambda a: a['eno']))
    write('temporal-controls.json', 'ama:MineralDepositTemporalControls for the deposits: events, provinces, unit PIDs and citations.', sorted(temporal, key=lambda t: t['DEPOSIT_ENO']))
    write('reserves-resources.json', 'ama:ReservesAndResources for the deposits: every statement.',
          sorted(estimates, key=lambda r: (r['ENO'], r.get('RECORD_DATE', ''), r.get('RESOURCE_NO', 0), r.get('GRADE_NO', 0))))
    write('processing-plants.json', 'ama:ProcessingPlants fed by the deposits or their mines.', sorted(plants, key=lambda p: p['ENO']))
    write('mine-waste.json', 'ama:MineWaste whose associated mine is one of the mines.', sorted(waste, key=lambda w: w['ENO']))
    write('stratigraphic-units.json', 'stratunit:StratigraphicUnit (Australian Stratigraphic Units Database) for the units the deposits reference.',
          sorted(units, key=lambda u: u['STRATNO']))
    manifest = {
        'description': 'Geoscience Australia sources of the ERML 3.0 test bed dataset, harvested by tools/harvest_ga.py.',
        'attribution': ATTRIBUTION, 'licence': LICENCE, 'harvested': date.today().isoformat(),
        'compilation': {k: v for k, v in COMPILATION.items() if k != 'files'} | {'files': {k: DOWNLOADS + v for k, v in COMPILATION['files'].items()}},
        'supersedes': SUPERSEDED,
        'services': {'earthresource': ER_WFS, 'stratunits': STRAT_WFS},
    }
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')


def write(name: str, description: str, data) -> None:
    """One JSON document per file, one record per line."""
    if isinstance(data, list):
        body = ',\n'.join(json.dumps(r, ensure_ascii=False, separators=(',', ':')) for r in data)
        text_out = f'{{"description":{json.dumps(description)},"source":"{ATTRIBUTION}, {LICENCE}","records":[\n{body}\n]}}\n'
    else:
        text_out = json.dumps({'description': description, 'source': f'{ATTRIBUTION}, {LICENCE}', 'records': data}, ensure_ascii=False, indent=1) + '\n'
    (OUT / name).write_text(text_out)
    print(f'  {name}: {len(text_out) // 1024} KB', file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--cache', type=Path, help='directory for downloaded sources (reused on later runs)')
    parser.add_argument('--raw-only', action='store_true', help='download and report counts only')
    args = parser.parse_args()
    harvest(args.cache, args.raw_only)
    return 0


if __name__ == '__main__':
    sys.exit(main())
