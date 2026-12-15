/**
 * The MapLibre style, as code: sources are filled by MapView from map-data.ts; colours are data
 * driven (the `colour` property) so switching "colour by" only replaces source data.
 */
import type { ExpressionSpecification, StyleSpecification } from 'maplibre-gl';

import { BASEMAP, CGI_DEEP, CGI_PURPLE, GA_ATTRIBUTION, GLYPHS_PATH, LABEL_FONT, STATUS_CLASSES, SymbolClass } from './config';

export const SOURCES = ['systems', 'chain', 'occurrences', 'orientation', 'mines', 'plants', 'links', 'link-points'] as const;
export type SourceId = (typeof SOURCES)[number];

/** Layers per overlay key in config.ts OVERLAYS (visibility toggles). */
export const OVERLAY_LAYERS: Record<string, string[]> = {
  systems: ['systems-fill', 'systems-line', 'systems-label'],
  chain: ['chain-line'],
  occurrences: ['occurrences', 'occurrences-label'],
  orientation: ['orientation'],
  plants: ['plants'],
  mines: ['mines', 'mines-label'],
};

/** Layers that open a feature when clicked, topmost first. */
export const CLICKABLE = ['link-points', 'mines', 'plants', 'occurrences', 'systems-fill'];

export const IMAGE_PIXEL_RATIO = 2;
const empty = { type: 'geojson' as const, data: { type: 'FeatureCollection' as const, features: [] } };

const zoomed = (base: ExpressionSpecification | number): ExpressionSpecification =>
  ['interpolate', ['linear'], ['zoom'], 3, ['*', base, 0.7], 6, base, 10, ['*', base, 1.5]];

export function buildStyle(siteBase: string): StyleSpecification {
  const font = [LABEL_FONT];
  const halo = { 'text-halo-color': '#ffffff', 'text-halo-width': 1.4 };
  return {
    version: 8,
    glyphs: siteBase + GLYPHS_PATH,
    sources: {
      basemap: { type: 'raster', tiles: BASEMAP.tiles, tileSize: 256, maxzoom: BASEMAP.maxzoom, attribution: BASEMAP.attribution },
      // the GA credit rides on the occurrences source, which is always present
      ...Object.fromEntries(SOURCES.map((id) => [id, id === 'occurrences' ? { ...empty, attribution: GA_ATTRIBUTION } : { ...empty }])),
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f4f1ea' } },
      { id: 'basemap', type: 'raster', source: 'basemap', paint: { 'raster-saturation': -0.75, 'raster-opacity': 0.85 } },
      {
        id: 'systems-fill', type: 'fill', source: 'systems',
        paint: { 'fill-color': ['get', 'colour'], 'fill-opacity': 0.12 },
      },
      {
        id: 'systems-line', type: 'line', source: 'systems',
        paint: { 'line-color': ['get', 'colour'], 'line-width': 1.6, 'line-dasharray': [3, 2], 'line-opacity': 0.9 },
      },
      {
        id: 'systems-label', type: 'symbol', source: 'systems', minzoom: 4.5,
        layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'text-offset': [0, -0.7] },
        paint: { 'text-color': CGI_DEEP, ...halo },
      },
      {
        id: 'chain-line', type: 'line', source: 'chain', layout: { visibility: 'none' },
        paint: {
          'line-color': ['match', ['get', 'kind'], 'extraction', '#8d6e63', '#2E9E44'],
          'line-width': 1.4, 'line-dasharray': [2, 1.5],
        },
      },
      {
        id: 'links', type: 'line', source: 'links',
        paint: { 'line-color': CGI_PURPLE, 'line-width': 2.4, 'line-opacity': 0.85 },
      },
      {
        id: 'occurrences', type: 'circle', source: 'occurrences',
        layout: { 'circle-sort-key': ['get', 'rank'] },
        paint: {
          'circle-color': ['get', 'colour'],
          'circle-radius': zoomed(['get', 'radius']),
          'circle-stroke-color': ['case', ['get', 'major'], '#ffffff', CGI_DEEP],
          'circle-stroke-width': ['case', ['get', 'major'], 1.4, 0.7],
        },
      },
      {
        id: 'orientation', type: 'symbol', source: 'orientation', minzoom: 6.5,
        layout: {
          'icon-image': 'strike-dip', 'icon-rotate': ['get', 'strike'], 'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 6.5, 0.7, 10, 1.1],
          'text-field': ['to-string', ['get', 'dip']], 'text-font': font, 'text-size': 10,
          'text-offset': [1.2, 1.0], 'text-optional': true,
        },
        paint: { 'text-color': '#111', ...halo },
      },
      {
        id: 'plants', type: 'symbol', source: 'plants',
        layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.75, 9, 1.2] },
      },
      {
        id: 'mines', type: 'symbol', source: 'mines',
        layout: { 'icon-image': ['get', 'icon'], 'icon-allow-overlap': true, 'icon-size': ['interpolate', ['linear'], ['zoom'], 3, 0.75, 9, 1.25] },
      },
      {
        id: 'occurrences-label', type: 'symbol', source: 'occurrences', minzoom: 6,
        filter: ['get', 'major'],
        layout: {
          'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'text-anchor': 'left', 'text-offset': [0.9, 0],
          'symbol-sort-key': ['-', 10, ['get', 'rank']],
        },
        paint: { 'text-color': '#2a2340', ...halo },
      },
      {
        id: 'mines-label', type: 'symbol', source: 'mines', minzoom: 7,
        layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 11, 'text-anchor': 'top', 'text-offset': [0, 0.9] },
        paint: { 'text-color': '#123d1c', ...halo },
      },
      {
        id: 'link-points', type: 'circle', source: 'link-points',
        paint: {
          'circle-radius': ['case', ['has', 'selected'], 13, 9],
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': ['case', ['has', 'selected'], '#ff2d75', CGI_PURPLE],
          'circle-stroke-width': ['case', ['has', 'selected'], 3, 2],
        },
      },
    ],
  };
}

/** Icons drawn on a canvas: squares for mines, diamonds for plants, and the strike/dip symbol. */
export function icons(): { id: string; image: ImageData }[] {
  const out: { id: string; image: ImageData }[] = [];
  for (const cls of STATUS_CLASSES) {
    out.push({ id: `mine-${cls.key}`, image: shape(cls, 'square', 11) });
    out.push({ id: `plant-${cls.key}`, image: shape(cls, 'diamond', 13) });
  }
  out.push({ id: 'strike-dip', image: strikeDip() });
  return out;
}

function canvas(size: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = c.height = Math.ceil(size * IMAGE_PIXEL_RATIO);
  const ctx = c.getContext('2d')!;
  ctx.scale(IMAGE_PIXEL_RATIO, IMAGE_PIXEL_RATIO);
  return ctx;
}

function shape(cls: SymbolClass, kind: 'square' | 'diamond', size: number): ImageData {
  const box = size + 2;
  const ctx = canvas(box);
  ctx.fillStyle = cls.fill;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  if (kind === 'square') {
    ctx.rect(1, 1, size, size);
  } else {
    const c = box / 2;
    ctx.moveTo(c, 1);
    ctx.lineTo(box - 1, c);
    ctx.lineTo(c, box - 1);
    ctx.lineTo(1, c);
    ctx.closePath();
  }
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = cls.stroke;
  ctx.lineWidth = 0.8;
  ctx.stroke();
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}

/** Strike line pointing north, dip tick to the east: rotate by the right-hand-rule strike. */
function strikeDip(): ImageData {
  const size = 26;
  const c = size / 2;
  const ctx = canvas(size);
  ctx.lineCap = 'round';
  for (const [colour, width] of [['#ffffff', 4.5], ['#111111', 2]] as const) {
    ctx.strokeStyle = colour;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(c, 2);
    ctx.lineTo(c, size - 2);
    ctx.moveTo(c, c);
    ctx.lineTo(c + 7, c);
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}
