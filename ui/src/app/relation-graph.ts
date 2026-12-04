import { Component, computed, inject, input } from '@angular/core';

import { TYPE_LABELS } from './config';
import { DataService } from './data.service';
import { valueChain } from './dataset';
import { StateService } from './state.service';

const W = 400;
const NODE_W = 188;
const NODE_H = 34;
const ROW_GAP = 30;
const PER_LINE = 2;

const ROW_COLOURS = ['#c9b27c', '#5b1eb3', '#8d6e63', '#2E9E44', '#2563eb', '#0e7490'];

/**
 * The feature's neighbourhood along the value chain, one row per ERML feature type, with the
 * association properties that join them. Every edge is a link recorded in the data (by
 * gml:identifier), in both directions where ERML has an inverse property.
 */
@Component({
  selector: 'app-relation-graph',
  template: `
    <svg class="graph" [attr.viewBox]="'0 0 ' + W + ' ' + layout().height" role="img" aria-label="Linked features">
      @for (e of layout().edges; track $index) {
        <path [attr.d]="e.d" class="graph-edge"><title>{{ e.label }}</title></path>
      }
      @for (r of layout().rows; track r.label) {
        <text x="2" [attr.y]="r.y - 6" class="graph-row">{{ r.label }}</text>
      }
      @for (n of layout().nodes; track n.identifier) {
        <g class="graph-node" [class.start]="n.start" (click)="state.open(n.identifier, { zoom: true, tab: 'links' })">
          <title>{{ n.name }}</title>
          <rect [attr.x]="n.x" [attr.y]="n.y" [attr.width]="NODE_W" [attr.height]="NODE_H" rx="5" [attr.stroke]="n.colour" />
          <rect [attr.x]="n.x" [attr.y]="n.y" width="5" [attr.height]="NODE_H" rx="2" [attr.fill]="n.colour" />
          <text [attr.x]="n.x + 11" [attr.y]="n.y + 21">{{ n.short }}</text>
        </g>
      }
    </svg>
    <table class="links-table">
      <thead><tr><th>From</th><th>Property</th><th>To</th></tr></thead>
      <tbody>
        @for (e of layout().edges; track $index) {
          <tr>
            <td><button type="button" class="linkish" (click)="state.open(e.from)">{{ e.fromName }}</button></td>
            <td class="mono">{{ e.label }}</td>
            <td><button type="button" class="linkish" (click)="state.open(e.to)">{{ e.toName }}</button></td>
          </tr>
        }
      </tbody>
    </table>
  `,
})
export class RelationGraph {
  readonly identifier = input.required<string>();
  protected readonly state = inject(StateService);
  private readonly data = inject(DataService);
  protected readonly W = W;
  protected readonly NODE_W = NODE_W;
  protected readonly NODE_H = NODE_H;

  protected readonly layout = computed(() => {
    const data = this.data.data();
    if (!data) return { nodes: [], edges: [], rows: [], height: 0 };
    const { nodes, edges } = valueChain(data, this.identifier());
    const columns = [...new Set(nodes.map((n) => n.column))].sort();
    let y = 22;
    const placed = new Map<string, { x: number; y: number }>();
    const rows: { label: string; y: number }[] = [];
    const out: (ReturnType<typeof valueChain>["nodes"][number] & { x: number; y: number; colour: string; short: string })[] = [];
    for (const col of columns) {
      const inRow = nodes.filter((n) => n.column === col).sort((a, b) => Number(b.start) - Number(a.start) || a.name.localeCompare(b.name));
      rows.push({ label: TYPE_LABELS[inRow[0].type], y });
      inRow.forEach((n, i) => {
        const x = (i % PER_LINE) * (NODE_W + (W - PER_LINE * NODE_W)) + 0;
        const ny = y + Math.floor(i / PER_LINE) * (NODE_H + 8);
        placed.set(n.identifier, { x, y: ny });
        out.push({
          ...n, x, y: ny, colour: ROW_COLOURS[col],
          short: n.name.length > 30 ? n.name.slice(0, 29) + '…' : n.name,
        });
      });
      y += Math.ceil(inRow.length / PER_LINE) * (NODE_H + 8) + ROW_GAP;
    }
    const name = (id: string) => data.summary(id)?.name ?? id;
    const paths = edges.map((e) => {
      const a = placed.get(e.from)!;
      const b = placed.get(e.to)!;
      const [top, bottom] = a.y <= b.y ? [a, b] : [b, a];
      const x1 = top.x + NODE_W / 2;
      const y1 = top.y + NODE_H;
      const x2 = bottom.x + NODE_W / 2;
      const y2 = bottom.y;
      const same = top.y === bottom.y;
      const d = same
        ? `M ${top.x + NODE_W} ${top.y + NODE_H / 2} L ${bottom.x} ${bottom.y + NODE_H / 2}`
        : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`;
      return { ...e, d, fromName: name(e.from), toName: name(e.to) };
    });
    return { nodes: out, edges: paths, rows, height: y - ROW_GAP + 10 };
  });
}
