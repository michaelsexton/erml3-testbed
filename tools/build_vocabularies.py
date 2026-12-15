#!/usr/bin/env python3
"""Builds ui/public/data/vocabularies.json from the published vocabularies the dataset uses.

    python3 tools/build_vocabularies.py                 download the pinned sources and write the file
    python3 tools/build_vocabularies.py --cache DIR     keep downloads in DIR and reuse them
    python3 tools/build_vocabularies.py --check         fail if the committed file differs

Sources (pinned to a commit so the output is reproducible):

- CGI and EarthResourceML vocabularies as SKOS RDF/XML, from Geoscience Australia's
  geosciml.org repository (the content behind http://resource.geosciml.org/classifier/cgi/).
- The International Chronostratigraphic Chart as SKOS Turtle (VocPub profile), from the International Commission
  on Stratigraphy's chart repository: labels in many languages, boundary ages, ranks and the
  official colours.
- tools/synthetic-vocabularies.json: terms the test bed invents where no vocabulary exists.
- tools/ga/ (harvested by tools/harvest_ga.py): the deposit classification of GA's deposit
  compilation (eCat 149917, Appendices A and C; URIs minted under example.org because GA does not
  publish it as a vocabulary) and GA's location method terms with the labels its ERML 2.0 service
  gives them.

Standard library only. The Turtle reader handles the subset the ICS chart uses.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import unicodedata
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'ui' / 'public' / 'data' / 'vocabularies.json'
SYNTHETIC = ROOT / 'tools' / 'synthetic-vocabularies.json'
GA = ROOT / 'tools' / 'ga'

GA_COMMIT = 'a023e01ee64076f9db768ee32e4c20321c783d55'
GA_BASE = f'https://raw.githubusercontent.com/GeoscienceAustralia/geosciml.org/{GA_COMMIT}/resource/static/vocabulary/'
ICS_COMMIT = '6c565a046be6b2e8e9a9a7c59251e8c4991bd1af'
ICS_URL = f'https://raw.githubusercontent.com/i-c-stratigraphy/chart/{ICS_COMMIT}/chart.vocpub.ttl'

ERML_FILES = [
    'ClassificationMethodUsed', 'CommodityCode', 'EarthResourceExpression', 'EarthResourceForm',
    'EarthResourceMaterialRole', 'EarthResourceShape', 'EndUsePotential', 'EnvironmentalImpact',
    'ExplorationActivityType', 'ExplorationResult', 'MineStatus', 'MineralOccurrenceType', 'MiningActivity',
    'ProcessingActivity', 'RawMaterialRole', 'ReserveCategory', 'ResourceCategory', 'UNFCValue', 'WasteStorage',
]
CGI_FILES = [
    'simplelithology', 'eventprocess', 'eventenvironment', 'featureobservationmethod',
    'mappedfeatureobservationmethod', 'mappingframe', 'conventioncode', 'planarpolaritycode',
    'determinationmethodorientation',
]

# Concepts of the ICS chart are published under data.stratigraphy.org; GeoSciML and ERML data use
# the CGI IRIs for the same units, which share the local name.
ICS_DATA = 'https://data.stratigraphy.org/data/gts/'
ICS_CGI = 'http://resource.geosciml.org/classifier/ics/ischart/'
ICS_SCHEME = 'http://resource.geosciml.org/classifierscheme/ics/ischart'
ICS_LANGUAGES = ['en', 'de', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt-br', 'ru', 'zh']

RDF = '{http://www.w3.org/1999/02/22-rdf-syntax-ns#}'
SKOS = '{http://www.w3.org/2004/02/skos/core#}'
DCT = '{http://purl.org/dc/terms/}'
XML_LANG = '{http://www.w3.org/XML/1998/namespace}lang'

SOURCES = [
    {
        'id': 'cgi',
        'title': 'CGI and EarthResourceML vocabularies',
        'publisher': 'IUGS Commission for the Management and Application of Geoscience Information (CGI)',
        'url': 'http://resource.geosciml.org/',
        'retrieved': f'https://github.com/GeoscienceAustralia/geosciml.org/tree/{GA_COMMIT}/resource/static/vocabulary',
        'licence': 'CC BY 4.0',
    },
    {
        'id': 'ics',
        'title': 'International Chronostratigraphic Chart',
        'publisher': 'International Commission on Stratigraphy',
        'url': 'https://stratigraphy.org/chart',
        'retrieved': f'https://github.com/i-c-stratigraphy/chart/tree/{ICS_COMMIT}',
        'licence': 'CC BY 4.0',
    },
    {
        'id': 'ga',
        'title': 'Geoscience Australia deposit compilation and ERML 2.0 services',
        'publisher': 'Geoscience Australia',
        'url': 'https://pid.geoscience.gov.au/dataset/ga/149917',
        'retrieved': 'tools/ga/ (harvested by tools/harvest_ga.py)',
        'licence': 'CC BY 4.0',
    },
    {
        'id': 'synthetic',
        'title': 'ERML 3.0 test bed vocabularies (synthetic)',
        'publisher': 'ERML 3.0 test bed',
        'url': 'http://example.org/erml3-test/vocab/',
        'retrieved': 'tools/synthetic-vocabularies.json',
        'licence': 'CC0 1.0',
    },
]


# ---------------------------------------------------------------- download

def fetch(url: str, cache: Path | None) -> bytes:
    if cache:
        path = cache / re.sub(r'[^A-Za-z0-9._-]+', '_', url.split('://', 1)[1])
        if path.exists():
            return path.read_bytes()
    with urllib.request.urlopen(url, timeout=60) as response:  # honours https_proxy and SSL_CERT_FILE
        data = response.read()
    if cache:
        cache.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


# ---------------------------------------------------------------- SKOS RDF/XML

def text(element: ET.Element, tag: str, lang: str = 'en') -> str | None:
    for child in element.findall(tag):
        if child.get(XML_LANG, lang) == lang and child.text and child.text.strip():
            return ' '.join(child.text.split())
    return None


def read_skos(data: bytes, schemes: dict, concepts: dict) -> None:
    root = ET.fromstring(data)
    for scheme in root.iter(SKOS + 'ConceptScheme'):
        uri = scheme.get(RDF + 'about')
        title = text(scheme, DCT + 'title')
        if uri and title:
            schemes[uri] = {'title': title, 'description': text(scheme, DCT + 'description'), 'source': 'cgi'}
    for concept in root.iter(SKOS + 'Concept'):
        uri = concept.get(RDF + 'about')
        label = text(concept, SKOS + 'prefLabel')
        if not uri or not label:
            continue  # bare references to concepts described elsewhere in the file
        entry = concepts.setdefault(uri, {})
        entry['label'] = label
        definition = text(concept, SKOS + 'definition')
        if definition:
            entry['definition'] = definition
        in_scheme = concept.find(SKOS + 'inScheme')
        if in_scheme is not None:
            entry['scheme'] = in_scheme.get(RDF + 'resource')
        broader = sorted({b.get(RDF + 'resource') for b in concept.findall(SKOS + 'broader') if b.get(RDF + 'resource')})
        if broader:
            entry['broader'] = broader


# ---------------------------------------------------------------- Turtle (the ICS chart's subset)

TOKEN = re.compile(r'''
    (?P<ws>\s+|\#[^\n]*)
  | (?P<iri><[^>]*>)
  | (?P<string>"""(?:.|\n)*?"""|"(?:[^"\\\n]|\\.)*")(?:@(?P<lang>[A-Za-z]+(?:-[A-Za-z0-9]+)*)|\^\^(?P<dtype><[^>]*>|[A-Za-z][\w-]*:[\w.-]*))?
  | (?P<number>[+-]?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)
  | (?P<keyword>@prefix|@base|PREFIX|BASE)\b
  | (?P<pname>(?:[A-Za-z][\w-]*)?:(?:[\w-]+(?:\.[\w-]+)*)?)
  | (?P<a>a)(?=[\s<\[])
  | (?P<bool>true|false)\b
  | (?P<punct>[;,.\[\]()])
''', re.VERBOSE)


KINDS = ['ws', 'iri', 'string', 'number', 'keyword', 'pname', 'a', 'bool', 'punct']


class Token:
    # lastgroup would name the language or datatype group of a literal, so the kind is kept here.
    def __init__(self, kind: str, match: re.Match):
        self.lastgroup = kind
        self.match = match

    def group(self, name=0):
        return self.match.group(name)


def tokenize(source: str):
    pos = 0
    while pos < len(source):
        m = TOKEN.match(source, pos)
        if not m:
            raise ValueError(f'Turtle: cannot read at {source[pos:pos + 40]!r}')
        pos = m.end()
        kind = next(k for k in KINDS if m.group(k) is not None)
        if kind != 'ws':
            yield Token(kind, m)


def unescape(s: str) -> str:
    s = s[3:-3] if s.startswith('"""') else s[1:-1]
    return re.sub(r'\\(.)', lambda m: {'n': '\n', 't': '\t'}.get(m.group(1), m.group(1)), s)


def read_turtle(source: str) -> dict[str, list[tuple[str, object]]]:
    """Subject IRI (or blank node id) → [(predicate IRI, object)]. Literals are (value, lang) tuples."""
    tokens = list(tokenize(source))
    prefixes: dict[str, str] = {}
    triples: dict[str, list[tuple[str, object]]] = {}
    blank = [0]
    i = 0

    def iri(tok) -> str:
        if tok.lastgroup == 'iri':
            return tok.group('iri')[1:-1]
        if tok.lastgroup == 'pname':
            prefix, _, local = tok.group('pname').partition(':')
            return prefixes[prefix] + local
        if tok.lastgroup == 'a':
            return RDF[1:-1] + 'type'
        raise ValueError(f'Turtle: expected an IRI, got {tok.group(0)!r}')

    def term():
        nonlocal i
        tok = tokens[i]
        i += 1
        if tok.lastgroup == 'string':
            return (unescape(tok.group('string')), tok.group('lang'))
        if tok.lastgroup == 'number':
            n = tok.group('number')
            return (float(n) if any(c in n for c in '.eE') else int(n), None)
        if tok.lastgroup == 'bool':
            return (tok.group('bool') == 'true', None)
        if tok.group(0) == '[':
            blank[0] += 1
            node = f'_:b{blank[0]}'
            if tokens[i].group(0) != ']':
                predicate_objects(node)
            expect(']')
            return node
        return iri(tok)

    def expect(p):
        nonlocal i
        if tokens[i].group(0) != p:
            raise ValueError(f'Turtle: expected {p!r}, got {tokens[i].group(0)!r}')
        i += 1

    def predicate_objects(subject):
        nonlocal i
        while True:
            predicate = iri(tokens[i])
            i += 1
            while True:
                triples.setdefault(subject, []).append((predicate, term()))
                if tokens[i].group(0) != ',':
                    break
                i += 1
            if tokens[i].group(0) != ';':
                return
            while i < len(tokens) and tokens[i].group(0) == ';':
                i += 1
            if tokens[i].group(0) in '.]':
                return

    while i < len(tokens):
        tok = tokens[i]
        if tok.lastgroup == 'keyword':
            prefix = tokens[i + 1].group(0).rstrip(':')
            prefixes[prefix] = tokens[i + 2].group('iri')[1:-1]
            i += 3
            if i < len(tokens) and tokens[i].group(0) == '.':
                i += 1
            continue
        subject = term()
        if isinstance(subject, tuple):
            raise ValueError('Turtle: literal as subject')
        if tokens[i].group(0) != '.':
            predicate_objects(subject)
        expect('.')
    return triples


def read_ics(data: bytes, schemes: dict, concepts: dict) -> int:
    triples = read_turtle(data.decode('utf-8'))
    p = {
        'type': RDF[1:-1] + 'type',
        'concept': SKOS[1:-1] + 'Concept',
        'pref': SKOS[1:-1] + 'prefLabel',
        'alt': SKOS[1:-1] + 'altLabel',
        'definition': SKOS[1:-1] + 'definition',
        'broader': SKOS[1:-1] + 'broader',
        'notation': SKOS[1:-1] + 'notation',
        'rank': 'http://resource.geosciml.org/ontology/timescale/gts#rank',
        'begin': 'http://www.w3.org/2006/time#hasBeginning',
        'end': 'http://www.w3.org/2006/time#hasEnd',
        'mya': ICS_DATA + 'inMYA',
        'error': 'https://schema.org/marginOfError',
        'color': 'https://schema.org/color',
        'order': 'http://www.w3.org/ns/shacl#order',
        'version': 'http://www.w3.org/2002/07/owl#versionInfo',
        'scheme_label': SKOS[1:-1] + 'prefLabel',
    }

    def values(subject, predicate):
        return [o for pr, o in triples.get(subject, []) if pr == predicate]

    def first(subject, predicate):
        found = values(subject, predicate)
        return found[0] if found else None

    def age(subject, predicate):
        node = first(subject, predicate)
        if not isinstance(node, str):
            return None, None
        mya = first(node, p['mya'])
        error = first(node, p['error'])
        return (mya[0] if mya else 0), (error[0] if error else None)

    version = None
    for subject in triples:
        if subject == 'https://data.stratigraphy.org/def/chart':
            v = first(subject, p['version'])
            version = v[0] if v else None
    schemes[ICS_SCHEME] = {
        'title': 'International Chronostratigraphic Chart' + (f' ({version})' if version else ''),
        'description': 'Time units of the International Chronostratigraphic Chart with their boundary ages in millions of years ago, ranks and the colours used on the chart.',
        'source': 'ics',
    }

    count = 0
    for subject, pairs in triples.items():
        if not subject.startswith(ICS_DATA) or p['concept'] not in [o for pr, o in pairs if pr == p['type']]:
            continue
        local = subject[len(ICS_DATA):]
        # Some units (e.g. Lower Jurassic) carry an English prefLabel and other languages as altLabels.
        labels = {lang: value for value, lang in values(subject, p['alt']) if lang in ICS_LANGUAGES}
        labels.update({lang: value for value, lang in values(subject, p['pref']) if lang in ICS_LANGUAGES})
        if 'en' not in labels:
            continue
        begin, begin_error = age(subject, p['begin'])
        end, end_error = age(subject, p['end'])
        entry = {
            'label': labels['en'],
            'scheme': ICS_SCHEME,
            'exactMatch': subject,
        }
        definition = next((v for v, lang in values(subject, p['definition']) if lang == 'en'), None)
        if definition:
            entry['definition'] = definition
        broader = sorted(ICS_CGI + b[len(ICS_DATA):] for b in values(subject, p['broader']) if isinstance(b, str) and b.startswith(ICS_DATA))
        if broader:
            entry['broader'] = broader
        rank = first(subject, p['rank'])
        if isinstance(rank, str):
            entry['rank'] = rank.rsplit('/', 1)[-1]
        if begin is not None:
            entry['begin'] = begin
            if begin_error is not None:
                entry['beginError'] = begin_error
        if end is not None:
            entry['end'] = end
            if end_error is not None:
                entry['endError'] = end_error
        color = first(subject, p['color'])
        if color:
            entry['color'] = color[0].upper()
        order = first(subject, p['order'])
        if order:
            entry['order'] = order[0]
        entry['labels'] = {lang: labels[lang] for lang in ICS_LANGUAGES if lang in labels}
        concepts[ICS_CGI + local] = entry
        count += 1
    return count


# ---------------------------------------------------------------- synthetic

def read_synthetic(schemes: dict, concepts: dict) -> None:
    spec = json.loads(SYNTHETIC.read_text('utf-8'))
    base = spec['base']
    for scheme in spec['schemes']:
        scheme_uri = f"{base}{scheme['id']}"
        schemes[scheme_uri] = {'title': scheme['title'], 'description': scheme['description'], 'source': 'synthetic', 'synthetic': True}
        for c in scheme['concepts']:
            entry = {'label': c['label'], 'definition': c['definition'], 'scheme': scheme_uri}
            if c.get('broader'):
                entry['broader'] = [f"{base}{scheme['id']}/{c['broader']}"]
            concepts[f"{base}{scheme['id']}/{c['slug']}"] = entry


# ---------------------------------------------------------------- Geoscience Australia

GA_CLASSIFICATION = 'http://example.org/erml3-test/vocab/deposit-classification'
GA_LOCATION_METHOD = 'https://pid.geoscience.gov.au/def/voc/ga/LocationMethod'


def slug(code, label: str) -> str:
    """'10102', 'Fluvial placer tin ± niobium' → '10102-fluvial-placer-tin-niobium' (codes alone repeat in the source)."""
    plain = unicodedata.normalize('NFKD', label).encode('ascii', 'ignore').decode().lower()
    return f"{code}-{re.sub(r'[^a-z0-9]+', '-', plain).strip('-')}"


def read_ga(schemes: dict, concepts: dict) -> None:
    """Schemes from the harvested GA sources in tools/ga: the deposit classification of the compilation
    (Appendix C, given test bed URIs because it has none) and GA's location methods (GA URIs, with the
    labels the ERML 2.0 services publish)."""
    records = json.loads((GA / 'classification.json').read_text('utf-8'))['records']
    schemes[GA_CLASSIFICATION] = {
        'title': 'Deposit classification (Geoscience Australia compilation)',
        'description': 'Deposit environments, groups and types of Appendix C of "Geological setting, age and endowment of major '
                       'Australian mineral deposits - a compilation (2024 update)" (eCat 149917). The classes are GA\'s; the URIs are '
                       'minted by the test bed because the classification is not published as a vocabulary. Used by er:mineralDepositType.',
        'source': 'ga', 'synthetic': True,
    }
    for r in records:
        env = f"{GA_CLASSIFICATION}/{slug(r['DE_Code'], r['Deposit_Environment'])}"
        group = f"{GA_CLASSIFICATION}/{slug(r['DG_Code'], r['Deposit_Group'])}"
        concepts.setdefault(env, {'label': r['Deposit_Environment'], 'scheme': GA_CLASSIFICATION,
                                  'definition': f"Deposit environment {r['DE_Code']} of the GA deposit classification."})
        concepts.setdefault(group, {'label': r['Deposit_Group'], 'scheme': GA_CLASSIFICATION, 'broader': [env],
                                    'definition': f"Deposit group {r['DG_Code']} of the GA deposit classification, in the environment {r['Deposit_Environment']}."})
        concepts[f"{GA_CLASSIFICATION}/{slug(r['DT_Code'], r['Deposit_Type'])}"] = {
            'label': r['Deposit_Type'], 'scheme': GA_CLASSIFICATION, 'broader': [group],
            'definition': f"Deposit type {r['DT_Code']} of the GA deposit classification, in the group {r['Deposit_Group']} "
                          f"({r['Deposit_Environment']}).",
        }

    # Appendix A also uses some types (and groups) that Appendix C words differently or leaves out: add
    # them under their group, so every deposit's classification is a term.
    labels = {(concepts[u]['label'], concepts[concepts[u]['broader'][0]]['label']): u
              for u in concepts if u.startswith(GA_CLASSIFICATION + '/') and concepts[u].get('broader')}
    environments = {c['label']: u for u, c in concepts.items() if u.startswith(GA_CLASSIFICATION + '/') and 'broader' not in c}
    code = lambda uri: uri.rsplit('/', 1)[1].split('-', 1)[0]
    for row in json.loads((GA / 'deposits.json').read_text('utf-8'))['records']:
        slots = [('Principal deposit environment', 'Principal deposit group', 'Principal deposit type')]
        slots += [(f'Deposit environment {n}', f'Deposit group {n}', f'Deposit type {n}') for n in (1, 2, 3)]
        for e_key, g_key, t_key in slots:
            env, group, kind = (' '.join(str(row.get(k) or '').split()) for k in (e_key, g_key, t_key))
            if not kind or 'Unknown' in (env, group, kind) or (kind, group) in labels:
                continue
            group_uri = labels.get((group, env)) or next((u for (g, _), u in labels.items() if g == group and concepts[u]['broader'][0] in environments.values()), None)
            if not group_uri:
                env_uri = environments.get(env)
                if not env_uri or not group:
                    continue
                group_uri = f"{GA_CLASSIFICATION}/{slug(code(env_uri), group)}"
                concepts[group_uri] = {'label': group, 'scheme': GA_CLASSIFICATION, 'broader': [env_uri],
                                       'definition': f'Deposit group used in Appendix A of the compilation (not listed in Appendix C), in the environment {env}.'}
                labels[(group, env)] = group_uri
            uri = f"{GA_CLASSIFICATION}/{slug(code(group_uri), kind)}"
            concepts[uri] = {'label': kind, 'scheme': GA_CLASSIFICATION, 'broader': [group_uri],
                             'definition': f"Deposit type used in Appendix A of the compilation (not listed in Appendix C), in the group {group}."}
            labels[(kind, group)] = uri

    schemes[GA_LOCATION_METHOD] = {
        'title': 'Location method (Geoscience Australia)',
        'description': 'How GA located a mine or mineral occurrence. GA URIs, with the labels published in the GA ERML 2.0 services '
                       '(the vocabulary itself is at vocabs.ga.gov.au).',
        'source': 'ga',
    }
    for name in ['mineral-occurrences.json', 'mines.json', 'mining-activities.json']:
        for r in json.loads((GA / name).read_text('utf-8'))['records']:
            method = r.get('locationMethod') or {}
            if method.get('href', '').startswith(GA_LOCATION_METHOD + '/') and method.get('title'):
                concepts[method['href']] = {'label': method['title'], 'scheme': GA_LOCATION_METHOD}


# ---------------------------------------------------------------- main

def build(cache: Path | None) -> dict:
    schemes: dict = {}
    concepts: dict = {}
    for name in ERML_FILES:
        read_skos(fetch(f'{GA_BASE}earthresourceml/current/{name}.rdf', cache), schemes, concepts)
    for name in CGI_FILES:
        read_skos(fetch(f'{GA_BASE}cgi/current/{name}.rdf', cache), schemes, concepts)
    if read_ics(fetch(ICS_URL, cache), schemes, concepts) < 100:
        raise SystemExit('ICS chart: too few units read; has the Turtle layout changed?')
    read_synthetic(schemes, concepts)
    read_ga(schemes, concepts)

    # Drop concepts whose scheme is unknown or that never got a label, and dangling broader links.
    concepts = {u: c for u, c in concepts.items() if c.get('label') and c.get('scheme') in schemes}
    for c in concepts.values():
        if 'broader' in c:
            c['broader'] = [b for b in c['broader'] if b in concepts] or None
            if not c['broader']:
                del c['broader']
    used = {c['scheme'] for c in concepts.values()}
    schemes = {u: s for u, s in schemes.items() if u in used}
    for uri, scheme in schemes.items():
        scheme['concepts'] = sum(1 for c in concepts.values() if c['scheme'] == uri)
        if scheme.get('description') is None:
            del scheme['description']

    return {
        'description': 'Vocabulary terms referenced by the ERML 3.0 test bed dataset: labels, definitions, hierarchy, '
                       'and for the chronostratigraphic chart the ages and colours. Generated by tools/build_vocabularies.py.',
        'sources': SOURCES,
        'schemes': dict(sorted(schemes.items())),
        'concepts': dict(sorted(concepts.items())),
    }


def dumps(result: dict) -> str:
    """Compact JSON with one source, scheme or concept per line, so a rebuild diffs by term."""
    one = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    lines = ['{']
    keys = list(result)
    for n, key in enumerate(keys):
        value = result[key]
        end = ',' if n < len(keys) - 1 else ''
        if isinstance(value, list):
            items = [f' {one(v)}' for v in value]
            lines.append(f'{one(key)}:[\n' + ',\n'.join(items) + f'\n]{end}')
        elif isinstance(value, dict):
            items = [f'{one(k)}:{one(v)}' for k, v in value.items()]
            lines.append(f'{one(key)}:{{\n' + ',\n'.join(items) + f'\n}}{end}')
        else:
            lines.append(f'{one(key)}:{one(value)}{end}')
    lines.append('}')
    return '\n'.join(lines) + '\n'


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--cache', type=Path, help='directory for downloaded sources')
    parser.add_argument('--check', action='store_true', help='fail if the committed file differs from a fresh build')
    args = parser.parse_args()
    result = build(args.cache)
    text = dumps(result)
    if args.check:
        current = OUT.read_text('utf-8') if OUT.exists() else ''
        if current != text:
            print(f'{OUT.relative_to(ROOT)} differs from a fresh build', file=sys.stderr)
            return 1
        print(f'{OUT.relative_to(ROOT)} is up to date')
        return 0
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(text, 'utf-8')
    print(f'{OUT.relative_to(ROOT)}: {len(result["schemes"])} schemes, {len(result["concepts"])} concepts, {len(text) // 1024} KiB')
    return 0


if __name__ == '__main__':
    sys.exit(main())
