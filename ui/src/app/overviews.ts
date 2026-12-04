/**
 * Curated views of each feature type for the information pane. Every section is headed with the
 * ERML property it shows, so the page doubles as a guide to the model.
 */
import { Component, computed, inject, input, linkedSignal } from '@angular/core';

import { AgeChart, Compass, EstimateChart, Timeline, type TimelineRow } from './charts';
import { STATUS_CLASSES, TYPE_LABELS } from './config';
import { DataService } from './data.service';
import type { Summary } from './dataset';
import type { ErmlFeature } from './erml-schema';
import {
  type Json, type Ref, arr, commodities, depositTypes, estimates, num, period, props, qty, range, slug, statuses,
} from './erml-view';
import { classify } from './map-data';
import { StateService } from './state.service';
import { TermChip } from './term-chip';

const EXPLORATION_COLOURS = ['#af94e6', '#8a63d2', '#5b1eb3', '#3b0f8a', '#2c0875'];
/** dated ore estimates the overview shows before "Show all" */
const NEWEST_ESTIMATES = 3;

// ---------------------------------------------------------------- shared pieces

@Component({
  selector: 'app-feature-link',
  template: `
    @if (ref(); as r) {
      <button type="button" class="linkish" (click)="state.open(r.href, { zoom: true })" [title]="r.href">{{ name() }}</button>
      @if (type()) { <small class="muted"> {{ type() }}</small> }
    }
  `,
  styles: `:host { display: inline; }`,
})
export class FeatureLink {
  readonly ref = input<Ref | undefined>();
  readonly showType = input(false);
  protected readonly state = inject(StateService);
  private readonly data = inject(DataService);
  protected readonly name = computed(() => this.data.data()?.summary(this.ref()?.href ?? '')?.name ?? this.ref()?.title ?? '');
  protected readonly type = computed(() => {
    const s = this.data.data()?.summary(this.ref()?.href ?? '');
    return this.showType() && s ? TYPE_LABELS[s.type] : '';
  });
}

/**
 * A gsmle:GeologicFeatureRelation: how the occurrence relates to a geologic unit or province, with
 * the unit's lexicon entry (Australian Stratigraphic Units Database) when the page has one.
 */
@Component({
  selector: 'app-unit-relation',
  imports: [TermChip],
  template: `
    @let r = relation();
    <div class="unit">
      <div class="unit-head">
        <app-term [ref]="r.relationship" />
        <a class="ext" [href]="r.relatedFeature?.href" target="_blank" rel="noopener" [title]="r.relatedFeature?.href"><strong>{{ name() }}</strong></a>
        @if (r.targetRole) { <app-term [ref]="r.targetRole" /> }
        @if (others() > 1) {
          <button type="button" class="btn small" (click)="showAll()" [title]="'Show the features related to ' + name()">{{ others() }} features</button>
        }
      </div>
      @if (details() && unit(); as u) {
        <p>
          {{ u.rank }}@if (u.state) { · {{ u.state }} }@if (u.parents?.length) { · part of {{ u.parents!.join(', ') }} }
          @if (u.olderAge) {
            · <app-term [ref]="{ href: u.olderAge }" />@if (u.youngerAge && u.youngerAge !== u.olderAge) { → <app-term [ref]="{ href: u.youngerAge }" /> }
          }
          @if (u.olderMa !== undefined) { <span class="mono">{{ u.olderMa }}–{{ u.youngerMa }} Ma</span> }
          @if (u.history) { <small title="Age as written in the Australian Stratigraphic Units Database">({{ u.history }})</small> }
          @if (u.representativeLithology) { · <app-term [ref]="{ href: u.representativeLithology }" /> }
        </p>
        @if (u.description) { <p>{{ u.description }}</p> }
      }
    </div>
  `,
})
export class UnitRelation {
  readonly relation = input.required<Json>();
  /** false when the same unit is already described above */
  readonly details = input(true);
  private readonly data = inject(DataService);
  private readonly state = inject(StateService);
  private readonly href = computed(() => this.relation()['relatedFeature']?.href as string);
  protected readonly unit = computed(() => this.data.data()?.unit(this.href()));
  protected readonly name = computed(() => this.unit()?.name ?? this.relation()['relatedFeature']?.title ?? this.href());
  protected readonly others = computed(() => this.data.data()?.external.get(this.href())?.size ?? 0);

  protected showAll(): void {
    this.state.clearFilters();
    this.state.setFilter('term', this.href());
    this.state.leftPane.set('explore');
  }
}

/** er:sourceReference (ISO 19115 CI_Citation): title, details and link. */
@Component({
  selector: 'app-sources',
  template: `
    @if (refs().length) {
      <section class="sec">
        <h3>Sources <span class="el">er:sourceReference → cit:CI_Citation</span></h3>
        <ul class="plain">
          @for (r of refs(); track $index) {
            <li>
              @if (r.onlineResource) { <a class="ext" [href]="r.onlineResource" target="_blank" rel="noopener"><cite>{{ r.title }}</cite></a> } @else { <cite>{{ r.title }}</cite> }
              @if (r.otherCitationDetails) { <small class="muted"> {{ r.otherCitationDetails }}</small> }
            </li>
          }
        </ul>
      </section>
    }
  `,
})
export class Sources {
  readonly feature = input.required<ErmlFeature>();
  protected readonly refs = computed(() => arr<Json>(this.feature().properties['sourceReference'] as Json));
}

/** Products and waste of an er:ProductionActivity. */
@Component({
  selector: 'app-production',
  imports: [TermChip],
  template: `
    @if (products().length) {
      <section class="sec">
        <h3>Products <span class="el">er:producedMaterial → er:Product</span></h3>
        <table class="grid">
          <thead><tr><th>Product</th><th>Production</th><th>Grade</th><th>Recovery</th></tr></thead>
          <tbody>
            @for (p of products(); track p.id) {
              <tr>
                <td><app-term [ref]="p.product" /></td>
                <td class="mono">{{ qty(p.production) }}</td>
                <td>
                  @for (m of arr(p.productMeasure); track $index) {
                    <span class="mono">{{ qty(m.grade) }}</span> <app-term [ref]="m.sourceCommodity" />
                  }
                </td>
                <td class="mono">{{ qty(p.recovery) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </section>
    }
    @for (w of waste(); track w.id) {
      <section class="sec">
        <h3>Waste <span class="el">er:producedWaste → er:MiningWaste</span></h3>
        <div class="facts">
          <span>Type</span><span><app-term [ref]="w.wasteType" /></span>
          @if (w.material?.length) {
            <span>Material</span><span>@for (m of w.material; track $index) { <app-term [ref]="m.lithology" /> }</span>
          }
          @if (w.storageType?.length) {
            <span>Storage</span><span>@for (t of w.storageType; track $index) { <app-term [ref]="t" /> }</span>
          }
          @if (w.environmentalImpact?.length) {
            <span>Impact</span><span>@for (t of w.environmentalImpact; track $index) { <app-term [ref]="t" /> }</span>
          }
          @if (w.miningWasteAmount; as a) {
            <span>Amount</span>
            <span><span class="mono">{{ qty(a.waste) }}</span> · <app-term [ref]="a.miningWasteClassificationMethod" /> · {{ a.date }}</span>
            @if (a.dimension; as d) {
              <span>Dimension</span>
              <span class="mono">
                @if (d.area) { area {{ range(d.area) }} } @if (d.volume) { · volume {{ range(d.volume) }} } @if (d.density) { · density {{ range(d.density) }} }
              </span>
            }
            @for (m of arr(a.measureDetails); track $index) {
              <span>Contained</span>
              <span>
                <span class="mono">{{ qty(m.commodityAmount) }} @ {{ qty(m.grade) }}</span>
                {{ m.commodityOfInterest?.title }}
                <small class="muted" title="er:commodityOfInterest points at an er:Commodity in another feature by gml:id">
                  (er:commodityOfInterest → {{ m.commodityOfInterest?.href?.split('/').pop() }})
                </small>
              </span>
            }
          }
        </div>
      </section>
    }
  `,
})
export class Production {
  readonly activity = input.required<Json>();
  protected readonly products = computed(() => arr<Json>(this.activity()['producedMaterial']));
  protected readonly waste = computed(() => arr<Json>(this.activity()['producedWaste']));
  protected readonly qty = qty;
  protected readonly range = range;
  protected readonly arr = arr;
}

// ---------------------------------------------------------------- mineral occurrence

@Component({
  selector: 'app-occurrence-overview',
  imports: [TermChip, FeatureLink, AgeChart, EstimateChart, Timeline, Compass, UnitRelation],
  template: `
    @let p = props();
    <div class="facts">
      <span>Type <span class="el">er:type</span></span><span><app-term [ref]="p.type" /></span>
      @if (models().length) {
        <span>Deposit type <span class="el">er:classification</span></span>
        <span>@for (m of models(); track m.href) { <app-term [ref]="m" /> }</span>
      }
      @if (p.geneticDescription) {
        <span>Mineral system <span class="el">er:geneticDescription</span></span><span><app-feature-link [ref]="p.geneticDescription" /></span>
      }
      @if (p.parent) {
        <span>Part of <span class="el">er:parent</span></span><span><app-feature-link [ref]="p.parent" /></span>
      }
      <span>Purpose <span class="el">gsmlb:purpose</span></span><span>{{ p.purpose }}</span>
    </div>

    <section class="sec">
      <h3>Commodities <span class="el">er:commodityDescription → er:Commodity</span></h3>
      <table class="grid">
        <thead><tr><th>#</th><th>Commodity</th><th>Importance</th><th>End use</th></tr></thead>
        <tbody>
          @for (c of commodities(); track c.id) {
            <tr>
              <td class="mono">{{ c.commodityRank }}</td>
              <td><app-term [ref]="c.commodity" /></td>
              <td><app-term [ref]="c.commodityImportance" /></td>
              <td>@for (u of arr(c.endUsePotential); track $index) { <app-term [ref]="u" /> }</td>
            </tr>
          }
        </tbody>
      </table>
    </section>

    @if (relations().length) {
      <section class="sec">
        <h3>Geologic setting <span class="el">gsmlb:relatedFeature → gsmle:GeologicFeatureRelation</span></h3>
        @for (r of relations(); track $index) { <app-unit-relation [relation]="r" [details]="firstOf(r, $index)" /> }
      </section>
    }

    <section class="sec">
      <h3>Geologic history <span class="el">gsmlb:geologicHistory → gsmlb:GeologicEvent</span></h3>
      <app-age-chart [events]="events()" />
      @for (e of events(); track e.id) {
        <div class="event">
          <strong>{{ e.name }}</strong>
          <app-term [ref]="e.olderNamedAge" />@if (e.youngerNamedAge?.href !== e.olderNamedAge?.href) { → <app-term [ref]="e.youngerNamedAge" /> }
          <div>@for (t of arr(e.eventProcess); track $index) { <app-term [ref]="t" /> } @for (t of arr(e.eventEnvironment); track $index) { <app-term [ref]="t" /> }</div>
          @if (e.description) { <small class="muted">{{ e.description }}</small> }
        </div>
      }
    </section>

    @if (analysable()) {
      <section class="sec">
        <h3>Resources over time <span class="el">er:oreEstimate</span></h3>
        <p class="sub">{{ analysable() }} dated estimates on this occurrence@if (p.child) { and its descendants }.
          <button type="button" class="btn" (click)="state.analysis.set({ occurrence: feature().properties.identifier })">Analyse resources</button></p>
      </section>
    }

    @for (o of shownEstimates(); track o.id) {
      <section class="sec">
        <h3>Ore estimate {{ o.date ?? '' }} <span class="el">er:oreEstimate → er:OreMeasureObservation</span></h3>
        <p class="sub"><app-term [ref]="o.classificationMethod" />
          @for (s of arr(o.sourceReference); track $index) {
            @if (s.onlineResource) { <a class="ext" [href]="s.onlineResource" target="_blank" rel="noopener"><cite>{{ s.title }}</cite></a> } @else { <cite>{{ s.title }}</cite> }
          }
        </p>
        <app-estimate-chart [observation]="o" />
      </section>
    }
    @if (hiddenEstimates()) {
      <p class="sub">{{ hiddenEstimates() }} earlier estimates
        <button type="button" class="btn small" (click)="allEstimates.set(true)">Show all</button></p>
    }

    <section class="sec">
      <h3>Composition and form <span class="el">er:composition · er:form · er:shape · er:expression</span></h3>
      <div class="facts">
        @if (p.composition === null) { <span>Composition</span><span class="muted mono" title="er:composition is required; the source gives no host rock">nil (missing)</span> }
        @for (c of arr(p.composition); track $index) {
          <span><app-term [ref]="c.earthResourceMaterialRole" /></span>
          <span>
            <app-term [ref]="c.material?.lithology" /> @if (c.proportion) { <span class="mono">{{ range(c.proportion) }}</span> }
            @if (c.material?.description) { <small class="muted">{{ c.material.description }}</small> }
          </span>
        }
        @if (arr(p.form).length) { <span>Form</span><span>@for (t of arr(p.form); track $index) { <app-term [ref]="t" /> }</span> }
        @if (arr(p.shape).length) { <span>Shape</span><span>@for (t of arr(p.shape); track $index) { <app-term [ref]="t" /> }</span> }
        @if (arr(p.expression).length) { <span>Expression</span><span>@for (t of arr(p.expression); track $index) { <app-term [ref]="t" /> }</span> }
      </div>
    </section>

    @if (p.dimension || plane() || line()) {
      <section class="sec">
        <h3>Size and attitude <span class="el">er:dimension · er:planarOrientation · er:linearOrientation</span></h3>
        <div class="split">
          @if (plane() || line()) {
            <app-compass [planar]="plane()" [linear]="line()" />
          }
          <div class="facts">
            @for (d of dimensions(); track d.key) {
              <span>{{ d.key }}</span><span class="mono">{{ d.value }}</span>
            }
            @if (plane(); as o) {
              <span>Strike</span><span class="mono">{{ range(o.azimuth) }} <app-term [ref]="o.convention" /></span>
              <span>Dip</span><span class="mono">{{ range(o.dip) }} <app-term [ref]="o.polarity" /></span>
              <span>Method</span><span><app-term [ref]="o.determinationMethod" /></span>
            }
            @if (line(); as o) {
              <span>Plunge</span><span class="mono">{{ range(o.plunge) }} towards {{ range(o.trend) }}</span>
            }
          </div>
        </div>
      </section>
    }

    @if (exploration().length) {
      <section class="sec">
        <h3>Exploration history <span class="el">er:explorationHistory → er:ExplorationActivity</span></h3>
        <app-timeline [items]="exploration()" />
        <ul class="plain">
          @for (a of arr(p.explorationHistory); track a.id) {
            <li><app-term [ref]="a.activityType" /> <span class="muted">{{ period(a.activityDuration) }}</span> → @for (r of arr(a.explorationResult); track $index) { <app-term [ref]="r" /> }</li>
          }
        </ul>
      </section>
    }

    @if (arr(p.supergeneModification).length) {
      <section class="sec">
        <h3>Supergene modification <span class="el">er:supergeneModification → er:SupergeneProcess</span></h3>
        @for (s of arr(p.supergeneModification); track $index) {
          <p><app-term [ref]="s.type" /> to <span class="mono">{{ range(s.depth) }}</span> @for (m of arr(s.material); track $index) { <app-term [ref]="m.lithology" /> }</p>
        }
      </section>
    }

    @if (arr(p.resourceExtraction).length || arr(p.child).length) {
      <section class="sec">
        <h3>Linked features <span class="el">er:resourceExtraction · er:child</span></h3>
        <ul class="plain">
          @for (r of arr(p.resourceExtraction); track r.href) { <li><app-feature-link [ref]="r" [showType]="true" /></li> }
          @for (r of arr(p.child); track r.href) { <li><app-feature-link [ref]="r" [showType]="true" /></li> }
        </ul>
      </section>
    }
  `,
})
export class OccurrenceOverview {
  readonly feature = input.required<ErmlFeature>();
  protected readonly props = computed(() => props(this.feature()));
  protected readonly models = computed(() => depositTypes(this.feature()));
  protected readonly commodities = computed(() => commodities(this.feature()));
  protected readonly events = computed(() => arr<Json>(this.props()['geologicHistory']));
  protected readonly relations = computed(() => arr<Json>(this.props()['relatedFeature']));
  protected firstOf(r: Json, index: number): boolean {
    return this.relations().findIndex((o) => o['relatedFeature']?.href === r['relatedFeature']?.href) === index;
  }
  protected readonly state = inject(StateService);
  private readonly data = inject(DataService);
  protected readonly estimates = computed(() => estimates(this.feature()));
  /** the newest estimates and any undated ones (such as endowment); the rest on request */
  protected readonly allEstimates = linkedSignal({ source: this.feature, computation: () => false });
  private readonly dated = computed(() => this.estimates().filter((o) => o['date']));
  protected readonly shownEstimates = computed(() =>
    this.allEstimates() ? this.estimates() : [...this.dated().slice(0, NEWEST_ESTIMATES), ...this.estimates().filter((o) => !o['date'])],
  );
  protected readonly hiddenEstimates = computed(() => (this.allEstimates() ? 0 : Math.max(0, this.dated().length - NEWEST_ESTIMATES)));
  /** dated estimates on the occurrence and its descendants, which the resource analysis totals */
  protected readonly analysable = computed(() => {
    const data = this.data.data();
    let count = 0;
    const seen = new Set<string>();
    const queue = [this.feature().properties.identifier];
    while (queue.length) {
      const id = queue.shift()!;
      if (seen.has(id)) continue;
      seen.add(id);
      const f = data?.get(id);
      count += arr<Json>(f?.properties['oreEstimate'] as Json).filter((o) => o['date']).length;
      queue.push(...arr<Json>(f?.properties['child']).map((c) => String(c.href)));
    }
    return count;
  });
  protected readonly plane = computed(() => arr<Json>(this.props()['planarOrientation'])[0]);
  protected readonly line = computed(() => arr<Json>(this.props()['linearOrientation'])[0]);
  protected readonly dimensions = computed(() => {
    const d = this.props()['dimension'] ?? {};
    return ['length', 'width', 'depth', 'depthOfCover', 'area'].filter((k) => d[k]).map((key) => ({ key, value: range(d[key]) }));
  });
  protected readonly exploration = computed<TimelineRow[]>(() =>
    arr<Json>(this.props()['explorationHistory']).map((a, i) => ({
      label: a['activityType']?.title ?? '',
      begin: a['activityDuration']?.begin,
      end: a['activityDuration']?.end,
      colour: EXPLORATION_COLOURS[Math.min(i, EXPLORATION_COLOURS.length - 1)],
      note: arr<Ref>(a['explorationResult']).map((r) => r.title).join(', '),
    })),
  );
  protected readonly arr = arr;
  protected readonly range = range;
  protected readonly period = period;
}

// ---------------------------------------------------------------- mines, plants and activities

@Component({
  selector: 'app-mining-overview',
  imports: [TermChip, FeatureLink, Timeline, Production],
  template: `
    @let p = props();
    @let type = feature().featureType;
    @if (names().length > 1) {
      <p class="sub">Also known as @for (n of names().slice(1); track $index) { <em>{{ n }}</em>{{ $last ? '' : ', ' }} }
        <span class="el">{{ type === 'er:Mine' ? 'er:mineName' : 'er:processingPlantName' }}</span></p>
    }

    @if (type === 'er:Mine') {
      <section class="sec">
        <h3>Status history <span class="el">er:status → er:MineStatus</span></h3>
        <app-timeline [items]="statusRows()" />
        <ul class="plain">
          @for (s of statuses(); track $index) {
            <li><app-term [ref]="s.status" /> <span class="muted">{{ s.startDate ?? 'unknown' }} → {{ s.endDate ?? 'current' }}</span></li>
          }
        </ul>
      </section>
    }
    @if (type === 'er:ProcessingPlant') {
      <div class="facts"><span>Status <span class="el">er:status</span></span><span>@for (s of arr(p.status); track $index) { <app-term [ref]="s" /> }</span></div>
    }

    @if (isActivity()) {
      <div class="facts">
        <span>Duration <span class="el">er:activityDuration</span></span><span class="mono">{{ period(p.activityDuration) }}</span>
        @if (p.oreProcessed) { <span>Ore processed <span class="el">er:oreProcessed</span></span><span class="mono">{{ qty(p.oreProcessed) }}</span> }
        @if (p.deposit) { <span>Deposit <span class="el">er:deposit</span></span><span><app-feature-link [ref]="p.deposit" /></span> }
        @if (p.associatedMine) { <span>Mine <span class="el">er:associatedMine</span></span><span><app-feature-link [ref]="p.associatedMine" /></span> }
        @if (p.associatedPlant) { <span>Plant <span class="el">er:associatedPlant</span></span><span><app-feature-link [ref]="p.associatedPlant" /></span> }
        @if (arr(p.miningType).length) { <span>Mining <span class="el">er:miningType</span></span><span>@for (t of arr(p.miningType); track $index) { <app-term [ref]="t" /> }</span> }
      </div>
      @if (arr(p.processingType).length) {
        <section class="sec">
          <h3>Process flow <span class="el">er:processingType</span></h3>
          <div class="flow">@for (t of arr(p.processingType); track $index) { <app-term [ref]="t" />@if (!$last) { <span class="arrow">→</span> } }</div>
        </section>
      }
      @if (materials().length) {
        <section class="sec">
          <h3>{{ type === 'er:MiningActivity' ? 'Mined material' : 'Feed material' }} <span class="el">{{ type === 'er:MiningActivity' ? 'er:rawMaterial' : 'er:feedMaterial' }} → er:MinedMaterial</span></h3>
          @for (m of materials(); track $index) {
            <div class="est-row">
              <span class="est-label"><app-term [ref]="m.minedMaterialRole" /></span>
              <span class="est-track"><i [style.width.%]="m.proportion?.max ?? 100" [style.background]="m.minedMaterialRole?.href?.endsWith('ore') ? '#5b1eb3' : '#bdb5cc'"></i></span>
              <span class="est-value"><app-term [ref]="m.material?.lithology" /> <small class="mono">{{ range(m.proportion) }}</small></span>
            </div>
          }
        </section>
      }
      <app-production [activity]="p" />
    }

    @if (related().length) {
      <section class="sec">
        <h3>Linked features <span class="el">{{ relatedProps() }}</span></h3>
        <ul class="plain">
          @for (r of related(); track r.href) { <li><app-feature-link [ref]="r" [showType]="true" /></li> }
        </ul>
      </section>
    }

    @if (type === 'er:Mine') {
      @for (a of activities(); track a.id) {
        <section class="sec inline">
          <h3>{{ a.properties.name }} <span class="el">er:relatedActivity (inline in the GML)</span></h3>
          <app-production [activity]="a.properties" />
        </section>
      }
    }

    <div class="facts">
      @for (o of arr(p.occurrence); track o.id) {
        <span>Location <span class="el">er:occurrence</span></span>
        <span>
          @for (m of arr(o.observationMethod); track $index) { <app-term [ref]="m" /> }
          <span class="mono">±{{ qty(o.positionalAccuracy) }}</span>
        </span>
      }
    </div>
  `,
})
export class MiningOverview {
  readonly feature = input.required<ErmlFeature>();
  private readonly data = inject(DataService);
  protected readonly props = computed(() => props(this.feature()));
  protected readonly isActivity = computed(() => /Activity$/.test(this.feature().featureType));
  protected readonly names = computed(() =>
    arr<Json>(this.props()['mineName'] ?? this.props()['processingPlantName'])
      .slice()
      .sort((a, b) => Number(b['isPreferred']) - Number(a['isPreferred']))
      .map((n) => n['mineName'] ?? n['processingPlantName']),
  );
  protected readonly statuses = computed(() => statuses(this.feature()));
  protected readonly statusRows = computed<TimelineRow[]>(() =>
    this.statuses().slice().reverse().map((s) => ({
      label: s['status']?.title ?? '',
      begin: s['startDate'],
      end: s['endDate'] ?? 'now',
      colour: classify(STATUS_CLASSES, slug(s['status']?.href)).fill,
    })),
  );
  protected readonly materials = computed(() => arr<Json>(this.props()['rawMaterial'] ?? this.props()['feedMaterial']));
  protected readonly related = computed(() => {
    const p = this.props();
    return ['relatedActivity', 'relatedPlant', 'relatedMine'].flatMap((k) => arr<Ref>(p[k]));
  });
  protected readonly relatedProps = computed(() =>
    ['relatedActivity', 'relatedPlant', 'relatedMine'].filter((k) => arr(this.props()[k]).length).map((k) => `er:${k}`).join(' · '),
  );
  protected readonly activities = computed(() =>
    arr<Ref>(this.props()['relatedActivity']).map((r) => this.data.data()?.get(r.href)).filter((f): f is ErmlFeature => !!f),
  );
  protected readonly arr = arr;
  protected readonly qty = qty;
  protected readonly range = range;
  protected readonly period = period;
}

// ---------------------------------------------------------------- mineral system

@Component({
  selector: 'app-system-overview',
  imports: [TermChip, FeatureLink],
  template: `
    <div class="facts">
      <span>Association <span class="el">er:associationType</span></span><span><app-term [ref]="props()['associationType']" /></span>
      <span>Resources <span class="el">er:resultantResource</span></span><span>{{ resources().length }} mineral occurrences</span>
      @if (ages(); as a) { <span>Mineralisation</span><span class="mono">{{ a }}</span> }
    </div>
    <section class="sec">
      <h3>By occurrence type <span class="el">er:type</span></h3>
      <div class="bars">
        @for (k of kinds(); track k.key) {
          <div class="est-row"><span class="est-label">{{ k.key }}</span><span class="est-track"><i [style.width.%]="k.pct"></i></span><span class="est-value">{{ k.count }}</span></div>
        }
      </div>
    </section>
    <section class="sec">
      <h3>Resultant resources <span class="el">er:resultantResource ⇄ er:geneticDescription</span></h3>
      <ul class="plain cols">
        @for (r of resources(); track r.identifier) {
          <li><app-feature-link [ref]="{ href: r.identifier, title: r.name }" /> <small class="muted">{{ r.kind }}</small></li>
        }
      </ul>
    </section>
  `,
})
export class SystemOverview {
  readonly feature = input.required<ErmlFeature>();
  private readonly data = inject(DataService);
  protected readonly props = computed(() => props(this.feature()));
  protected readonly resources = computed(() => {
    const data = this.data.data();
    return arr<Ref>(this.props()['resultantResource'])
      .map((r) => data?.summary(r.href))
      .filter((s): s is Summary => !!s)
      .sort((a, b) => (a.kind ?? '').localeCompare(b.kind ?? '') || a.name.localeCompare(b.name));
  });
  protected readonly kinds = computed(() => {
    const counts = new Map<string, number>();
    for (const r of this.resources()) counts.set(r.kind ?? '', (counts.get(r.kind ?? '') ?? 0) + 1);
    const max = Math.max(...counts.values(), 1);
    return [...counts.entries()].map(([key, count]) => ({ key, count, pct: (100 * count) / max }));
  });
  protected readonly ages = computed(() => {
    const older = this.resources().map((r) => r.older).filter((v): v is number => v !== undefined);
    const younger = this.resources().map((r) => r.younger).filter((v): v is number => v !== undefined);
    return older.length ? `${num(Math.max(...older))}–${num(Math.min(...younger))} Ma` : '';
  });
}
