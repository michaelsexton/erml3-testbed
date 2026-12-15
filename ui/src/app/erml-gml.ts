/**
 * Writes a feature from the ERML 3.0 JSON dataset as an ERML 3.0 GML document.
 *
 * Generic over the class table in erml-schema.ts: properties are written in table order, which is
 * the XSD sequence order, so the output validates against the ERML 3.0 schema
 * (tools/validate-gml.mjs checks every feature in CI).
 *
 * Runs in the browser ("View ERML 3.0 GML") and under Node's type stripping (the validator), so it
 * has no dependencies and uses no DOM APIs.
 */
import { CLASSES, IDENTIFIER_CODESPACE, NS, SRS_NAME, classOf } from './erml-schema';
import type { ClassDef, ErmlFeature, Prefix, PropertyDef } from './erml-schema';

export interface GmlOptions {
  /** URL of earthresourceml.xsd, written to xsi:schemaLocation */
  schemaLocation?: string;
  /** URL of the GeoSciML 4.1 Extension schema (gsmle:GeologicFeatureRelation), written to xsi:schemaLocation */
  extensionLocation?: string;
  /** Finds a feature by gml:identifier; links marked `inline` are written by value when it resolves. */
  resolve?: (identifier: string) => ErmlFeature | undefined;
}

type Json = Record<string, unknown>;
type Attr = [string, string | number | undefined];

interface Context {
  /** gml:id of the nearest ancestor that has one: the base for generated ids */
  idBase: string;
  /** the top-level (or inline) feature that location properties describe */
  identifier: string;
  name: string;
  coordinates?: [number, number];
}

const ROOT_PREFIXES: Prefix[] = ['er', 'gsmlb', 'gsmle', 'gml', 'swe', 'cit', 'gco', 'xlink', 'xsi'];
const EXTENSION_LOCATION = 'http://schemas.opengis.net/gsml/4.1/geoSciMLExtension.xsd';

/** The feature as a standalone GML document. */
export function featureToGml(feature: ErmlFeature, options: GmlOptions = {}): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new GmlWriter(options).feature(feature, 0, true)}\n`;
}

class GmlWriter {
  private readonly ids = new Set<string>();
  private readonly options: GmlOptions;

  // No parameter properties: Node's type stripping can't run them.
  constructor(options: GmlOptions) {
    this.options = options;
  }

  feature(feature: ErmlFeature, depth: number, root = false): string {
    const context: Context = {
      idBase: feature.id,
      identifier: feature.properties.identifier,
      name: feature.properties.name,
      coordinates: feature.geometry?.coordinates,
    };
    return this.object(classOf(feature.featureType), { id: feature.id, ...feature.properties }, depth, context, root);
  }

  private object(def: ClassDef, value: Json, depth: number, context: Context, root = false): string {
    const attrs: Attr[] = [];
    if (root) {
      for (const prefix of ROOT_PREFIXES) attrs.push([`xmlns:${prefix}`, NS[prefix]]);
      if (this.options.schemaLocation) {
        const extension = this.options.extensionLocation ?? EXTENSION_LOCATION;
        attrs.push(['xsi:schemaLocation', `${NS.er} ${this.options.schemaLocation} ${NS.gsmle} ${extension}`]);
      }
    }
    const id = def.feature ? String(value['id']) : def.generatedId ? this.newId(context.idBase, def.name.toLowerCase()) : undefined;
    if (id) {
      this.ids.add(id);
      attrs.push(['gml:id', id]);
    }

    const inner = { ...context, idBase: id ?? context.idBase };
    const children: string[] = [];
    if (id && typeof value['description'] === 'string') children.push(el(depth + 1, 'gml:description', [], value['description']));
    if (def.feature) {
      if (typeof value['identifier'] === 'string') {
        children.push(el(depth + 1, 'gml:identifier', [['codeSpace', IDENTIFIER_CODESPACE]], value['identifier']));
      }
      if (typeof value['name'] === 'string') children.push(el(depth + 1, 'gml:name', [], value['name']));
    }
    for (const prop of def.props) {
      const v = value[prop.key];
      if (v === undefined) continue;
      if (v === null && prop.nillable && prop.kind !== 'instant') {
        children.push(el(depth + 1, `${prop.ns}:${prop.key}`, [['xsi:nil', 'true'], ['nilReason', 'missing']]));
        continue;
      }
      for (const item of prop.max > 1 ? (v as unknown[]) : [v]) {
        children.push(this.property(prop, item, depth + 1, inner));
      }
    }
    if (def.location) {
      children.push(el(depth + 1, `${def.location}:specification`, [['xlink:href', context.identifier], ['xlink:title', context.name]]));
      children.push(el(depth + 1, `${def.location}:shape`, [], [this.point(depth + 2, inner)]));
    }
    return el(depth, `${def.ns}:${def.name}`, attrs, children);
  }

  private property(prop: PropertyDef, value: unknown, depth: number, context: Context): string {
    const name = `${prop.ns}:${prop.key}`;
    const d = depth + 1;
    switch (prop.kind) {
      case 'string':
      case 'integer':
        return el(depth, name, [], String(value));
      case 'boolean':
        return el(depth, name, [], value ? 'true' : 'false');
      case 'term':
      case 'local':
      case 'external':
        return el(depth, name, refAttrs(value));
      case 'link': {
        const href = (value as Json)['href'];
        const target = prop.inline && typeof href === 'string' ? this.options.resolve?.(href) : undefined;
        if (target && !this.ids.has(target.id)) return el(depth, name, [], [this.feature(target, d)]);
        return el(depth, name, refAttrs(value));
      }
      case 'category': {
        const v = value as Json;
        const parts: string[] = [];
        if (v['href']) parts.push(el(d + 1, 'swe:identifier', [], String(v['href'])));
        if (v['title']) parts.push(el(d + 1, 'swe:label', [], String(v['title'])));
        return el(depth, name, [], [el(d, 'swe:Category', [], parts)]);
      }
      case 'quantity': {
        const v = value as Json;
        return el(depth, name, [], [el(d, 'swe:Quantity', [], [
          el(d + 1, 'swe:uom', [['code', String(v['uom'] ?? '1')]]),
          el(d + 1, 'swe:value', [], num(v['value'])),
        ])]);
      }
      case 'range':
      case 'gsmlRange': {
        const v = value as Json;
        const parts = [
          el(d + 1, 'swe:uom', [['code', String(v['uom'] ?? '1')]]),
          el(d + 1, 'swe:value', [], `${num(v['min'])} ${num(v['max'])}`),
        ];
        if (prop.kind === 'range') return el(depth, name, [], [el(d, 'swe:QuantityRange', [], parts)]);
        parts.push(el(d + 1, 'gsmlb:lowerValue', [], num(v['min'])), el(d + 1, 'gsmlb:upperValue', [], num(v['max'])));
        return el(depth, name, [], [el(d, 'gsmlb:GSML_QuantityRange', [], parts)]);
      }
      case 'instant':
        if (value === null) return el(depth, name, [['xsi:nil', 'true'], ['nilReason', 'unknown']]);
        return el(depth, name, [], [el(d, 'gml:TimeInstant', [['gml:id', this.newId(context.idBase, prop.key)]], [
          el(d + 1, 'gml:timePosition', [], String(value)),
        ])]);
      case 'period': {
        const v = value as Json;
        return el(depth, name, [], [el(d, 'gml:TimePeriod', [['gml:id', this.newId(context.idBase, prop.key)]], [
          position(d + 1, 'gml:beginPosition', v['begin']),
          position(d + 1, 'gml:endPosition', v['end']),
        ])]);
      }
      case 'citation': {
        const v = value as Json;
        const text = (key: string) => el(d + 1, `cit:${key}`, [], [el(d + 2, 'gco:CharacterString', [], String(v[key]))]);
        const parts = [text('title')];
        if (v['otherCitationDetails']) parts.push(text('otherCitationDetails'));
        if (v['onlineResource']) {
          parts.push(el(d + 1, 'cit:onlineResource', [], [el(d + 2, 'cit:CI_OnlineResource', [], [
            el(d + 3, 'cit:linkage', [], [el(d + 4, 'gco:CharacterString', [], String(v['onlineResource']))]),
          ])]));
        }
        return el(depth, name, [], [el(d, 'cit:CI_Citation', [], parts)]);
      }
      case 'object': {
        const v = value as Json;
        const classes = prop.classes ?? [];
        const className = classes.length > 1 ? String(v['class']) : classes[0];
        const def = CLASSES[className];
        if (!def) throw new Error(`${prop.key}: unknown class ${className}`);
        return el(depth, name, [], [this.object(def, v, d, context)]);
      }
    }
  }

  private point(depth: number, context: Context): string {
    if (!context.coordinates) throw new Error(`${context.identifier}: a location needs the feature's geometry`);
    const [lon, lat] = context.coordinates;
    return el(depth, 'gml:Point', [['gml:id', this.newId(context.idBase, 'shape')], ['srsName', SRS_NAME], ['srsDimension', 2]], [
      el(depth + 1, 'gml:pos', [], `${num(lon)} ${num(lat)}`),
    ]);
  }

  /** A document-unique gml:id derived from an ancestor's id. */
  private newId(base: string, key: string): string {
    let id = `${base}.${key}`;
    for (let n = 2; this.ids.has(id); n++) id = `${base}.${key}${n}`;
    this.ids.add(id);
    return id;
  }
}

function refAttrs(value: unknown): Attr[] {
  const v = value as Json;
  return [['xlink:href', v['href'] as string | undefined], ['xlink:title', v['title'] as string | undefined]];
}

/** gml:TimePosition: a date, or an indeterminate position (null → unknown, "now" → now). */
function position(depth: number, name: string, value: unknown): string {
  if (value === null || value === undefined) return el(depth, name, [['indeterminatePosition', 'unknown']]);
  if (value === 'now') return el(depth, name, [['indeterminatePosition', 'now']]);
  return el(depth, name, [], String(value));
}

function num(value: unknown): string {
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

function el(depth: number, name: string, attrs: Attr[], content?: string | string[]): string {
  const pad = '  '.repeat(depth);
  const a = attrs
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => ` ${k}="${escape(String(v))}"`)
    .join('');
  if (content === undefined || (Array.isArray(content) && content.length === 0)) return `${pad}<${name}${a}/>`;
  if (typeof content === 'string') return `${pad}<${name}${a}>${escape(content)}</${name}>`;
  return `${pad}<${name}${a}>\n${content.join('\n')}\n${pad}</${name}>`;
}

function escape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
