import { DOCUMENT } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, effect, inject, signal, viewChild } from '@angular/core';
import { GeoJSONSource, Map as MapLibreMap, NavigationControl, PointLike, ScaleControl, setWorkerUrl } from 'maplibre-gl';

import { CLICK_TOLERANCE_PX, INITIAL_BOUNDS, MAPLIBRE_WORKER_PATH, TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { chain, miningFeatures, occurrences, orientations, selectionLinks, systems } from './map-data';
import type { Collection } from './map-data';
import { CLICKABLE, IMAGE_PIXEL_RATIO, OVERLAY_LAYERS, SourceId, buildStyle, icons } from './map-style';
import { StateService } from './state.service';

@Component({
  selector: 'app-map-view',
  template: `
    <div #mapEl class="map"></div>
    @if (data.dataset.isLoading()) {
      <div class="map-busy" role="status">Loading the ERML 3.0 dataset…</div>
    }
    @if (data.dataset.error(); as error) {
      <div class="map-problem" role="alert"><strong>Could not load the dataset</strong><p>{{ error.message }}</p></div>
    }
    @if (hover(); as h) {
      <div class="map-hover" [style.left.px]="h.x + 14" [style.top.px]="h.y + 10">
        <strong>{{ h.name }}</strong><span>{{ h.type }}</span>
      </div>
    }
    @if (state.clickHits().length > 1) {
      <div class="map-hits" role="dialog" aria-label="Features here">
        <header>{{ state.clickHits().length }} features here <button type="button" (click)="state.clickHits.set([])" aria-label="Close">×</button></header>
        @for (id of state.clickHits(); track id) {
          <button type="button" class="map-hit" (click)="state.open(id)">
            <span>{{ name(id) }}</span><small>{{ typeOf(id) }}</small>
          </button>
        }
      </div>
    }
  `,
  styles: `
    :host { position: absolute; inset: 0; display: block; }
    .map { position: absolute; inset: 0; }
  `,
})
export class MapView {
  protected readonly state = inject(StateService);
  protected readonly data = inject(DataService);
  private readonly host = inject(ElementRef<HTMLElement>);
  private readonly mapEl = viewChild.required<ElementRef<HTMLDivElement>>('mapEl');
  private readonly siteBase = new URL('.', inject(DOCUMENT).baseURI).href;

  private map?: MapLibreMap;
  private readonly ready = signal(false);
  protected readonly hover = signal<{ x: number; y: number; name: string; type: string } | null>(null);

  private readonly sourceData = computed(() => {
    const data = this.data.data();
    if (!data) return null;
    const visible = this.state.visible();
    const by = this.state.colourBy();
    const links = selectionLinks(data, this.state.selected());
    const out: Record<SourceId, Collection> = {
      systems: systems(data, visible),
      chain: chain(data, visible),
      occurrences: occurrences(data, visible, by),
      orientation: orientations(data, visible),
      mines: miningFeatures(data, visible, 'er:Mine'),
      plants: miningFeatures(data, visible, 'er:ProcessingPlant'),
      links: links.lines,
      'link-points': links.points,
    };
    return out;
  });

  constructor() {
    const destroyRef = inject(DestroyRef);
    setWorkerUrl(new URL(MAPLIBRE_WORKER_PATH, this.siteBase).href);

    afterNextRender(() => {
      this.createMap();
      let fitted = false;
      // panes open and close around the map: keep the canvas sized to its container
      const ro = new ResizeObserver(() => {
        const map = this.map;
        if (!map) return;
        map.resize();
        const { clientWidth, clientHeight } = this.mapEl().nativeElement;
        if (!fitted && clientWidth > 0 && clientHeight > 0) {
          map.fitBounds(INITIAL_BOUNDS, { animate: false });
          fitted = true;
        }
      });
      ro.observe(this.host.nativeElement);
      destroyRef.onDestroy(() => {
        ro.disconnect();
        this.map?.remove();
      });
    });

    // each source is replaced only when its data changed
    const last = new Map<string, Collection>();
    effect(() => {
      const all = this.sourceData();
      if (!this.ready() || !all) return;
      for (const [id, fc] of Object.entries(all)) {
        if (last.get(id) === fc) continue;
        this.map!.getSource<GeoJSONSource>(id)?.setData(fc);
        last.set(id, fc);
      }
    });

    effect(() => {
      const layers = this.state.layers();
      if (!this.ready()) return;
      for (const [key, ids] of Object.entries(OVERLAY_LAYERS)) {
        for (const id of ids) this.map!.setLayoutProperty(id, 'visibility', layers[key] ? 'visible' : 'none');
      }
    });

    effect(() => {
      const on = this.state.basemap();
      if (this.ready()) this.map!.setLayoutProperty('basemap', 'visibility', on ? 'visible' : 'none');
    });

    effect(() => {
      const req = this.state.zoomRequest();
      if (!req || !this.map) return;
      if (req.bounds) this.map.fitBounds(req.bounds, { padding: 40, maxZoom: 10, duration: 600 });
      else if (req.center) this.map.easeTo({ center: req.center, zoom: Math.max(this.map.getZoom(), 8), duration: 600 });
    });
  }

  protected name(identifier: string): string {
    return this.data.data()?.summary(identifier)?.name ?? identifier;
  }

  protected typeOf(identifier: string): string {
    const s = this.data.data()?.summary(identifier);
    return s ? TYPE_LABELS[s.type] : '';
  }

  private createMap(): void {
    const map = new MapLibreMap({
      container: this.mapEl().nativeElement,
      style: buildStyle(this.siteBase),
      bounds: INITIAL_BOUNDS,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
    });
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    map.addControl(new NavigationControl({ showCompass: false }), 'top-left');
    map.addControl(new ScaleControl({ unit: 'metric' }), 'bottom-left');
    const keepBounds = () => {
      const b = map.getBounds();
      this.state.viewBounds.set([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
    };
    map.on('load', () => {
      for (const { id, image } of icons()) map.addImage(id, image, { pixelRatio: IMAGE_PIXEL_RATIO });
      this.ready.set(true);
      keepBounds();
    });
    map.on('moveend', keepBounds);
    map.on('click', (e) => this.identify([e.point.x, e.point.y]));
    map.on('mousemove', (e) => {
      const hit = this.query([e.point.x, e.point.y])[0];
      map.getCanvas().style.cursor = hit ? 'pointer' : '';
      this.hover.set(hit ? { x: e.point.x, y: e.point.y, name: this.name(hit), type: this.typeOf(hit) } : null);
    });
    map.on('mouseout', () => this.hover.set(null));
    this.map = map;
  }

  /** Identifiers of the features drawn within the click tolerance, topmost first. */
  private query(pixel: [number, number]): string[] {
    if (!this.ready()) return [];
    const t = CLICK_TOLERANCE_PX;
    const box: [PointLike, PointLike] = [[pixel[0] - t, pixel[1] - t], [pixel[0] + t, pixel[1] + t]];
    const layers = CLICKABLE.filter((id) => this.map!.getLayer(id) && this.map!.getLayoutProperty(id, 'visibility') !== 'none');
    const points = this.map!.queryRenderedFeatures(box, { layers: layers.filter((l) => l !== 'systems-fill') });
    // footprints only count when nothing else is under the pointer
    const hits = points.length ? points : this.map!.queryRenderedFeatures(pixel, { layers: layers.filter((l) => l === 'systems-fill') });
    return [...new Set(hits.map((f) => String(f.properties['id'])))].filter((id) => !!this.data.data()?.get(id));
  }

  private identify(pixel: [number, number]): void {
    const hits = this.query(pixel);
    if (hits.length === 1) this.state.open(hits[0]);
    else this.state.clickHits.set(hits.slice(0, 30));
  }
}
