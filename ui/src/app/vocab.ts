/**
 * The vocabularies the dataset points at (vocabularies.json): CGI and EarthResourceML terms, the
 * ICS chronostratigraphic chart, and the test bed's own terms for gaps.
 */
import type { VocabConcept, VocabScheme, VocabSource, Vocabularies } from './erml-schema';

export const ICS_BASE = 'http://resource.geosciml.org/classifier/ics/ischart/';
const RANKS = ['Super-Eon', 'Eon', 'Era', 'Period', 'Sub-Period', 'Epoch', 'Age'];

export interface IcsUnit {
  href: string;
  concept: VocabConcept;
  rank: string;
  depth: number;
  begin: number;
  end: number;
}

export class Vocab {
  readonly concepts: Record<string, VocabConcept>;
  readonly schemes: Record<string, VocabScheme>;
  readonly sources: VocabSource[];
  /** narrower concepts by broader concept */
  private readonly narrower = new Map<string, string[]>();
  /** ICS units with ages, oldest first */
  readonly ics: IcsUnit[];

  constructor(data: Vocabularies) {
    this.concepts = data.concepts;
    this.schemes = data.schemes;
    this.sources = data.sources;
    for (const [href, c] of Object.entries(this.concepts)) {
      for (const b of c.broader ?? []) {
        const list = this.narrower.get(b) ?? [];
        list.push(href);
        this.narrower.set(b, list);
      }
    }
    this.ics = Object.entries(this.concepts)
      .filter(([href, c]) => href.startsWith(ICS_BASE) && c.begin !== undefined && c.end !== undefined && c.rank)
      .map(([href, c]) => ({ href, concept: c, rank: c.rank!, depth: RANKS.indexOf(c.rank!), begin: c.begin!, end: c.end! }))
      .sort((a, b) => b.begin - a.begin || a.depth - b.depth);
  }

  get(href: string | undefined): VocabConcept | undefined {
    return href ? this.concepts[href] : undefined;
  }

  /** The concept's label: in `lang` where the vocabulary has it (ICS), else the preferred label. */
  label(href: string, lang = 'en', fallback?: string): string {
    const c = this.concepts[href];
    return c?.labels?.[lang] ?? c?.label ?? fallback ?? href.split('/').pop() ?? href;
  }

  scheme(href: string): VocabScheme | undefined {
    const c = this.concepts[href];
    return c ? this.schemes[c.scheme] : undefined;
  }

  source(href: string): VocabSource | undefined {
    const scheme = this.scheme(href);
    return scheme ? this.sources.find((s) => s.id === scheme.source) : undefined;
  }

  /** Broader concepts up to the top, nearest first. */
  ancestors(href: string): string[] {
    const out: string[] = [];
    const queue = [...(this.concepts[href]?.broader ?? [])];
    while (queue.length) {
      const next = queue.shift()!;
      if (out.includes(next)) continue;
      out.push(next);
      queue.push(...(this.concepts[next]?.broader ?? []));
    }
    return out;
  }

  children(href: string): string[] {
    return this.narrower.get(href) ?? [];
  }

  /** The concept and everything narrower. */
  descendants(href: string): Set<string> {
    const out = new Set<string>([href]);
    const queue = [href];
    while (queue.length) {
      for (const child of this.children(queue.shift()!)) {
        if (!out.has(child)) {
          out.add(child);
          queue.push(child);
        }
      }
    }
    return out;
  }

  isIcs(href: string): boolean {
    return href.startsWith(ICS_BASE);
  }

  /** ICS units of one rank, oldest first. */
  unitsOfRank(rank: string): IcsUnit[] {
    return this.ics.filter((u) => u.rank === rank);
  }

  /** The unit of `rank` (or the nearest coarser one) that contains `ma`. */
  unitAt(ma: number, rank = 'Period'): IcsUnit | undefined {
    const depth = RANKS.indexOf(rank);
    return this.ics
      .filter((u) => u.depth <= depth && u.rank !== 'Sub-Period' && u.begin >= ma && ma >= u.end)
      .sort((a, b) => b.depth - a.depth)[0];
  }

  /**
   * Units for one row of a chart at `rank`. Where the rank has no units (Archean periods, Hadean
   * eras), the coarser unit fills the gap, as on the printed chart.
   */
  chartRow(rank: string): IcsUnit[] {
    const own = this.unitsOfRank(rank);
    const depth = RANKS.indexOf(rank);
    const overlaps = (a: IcsUnit, b: IcsUnit) => a.begin > b.end && a.end < b.begin;
    const gaps = this.ics.filter((u) => u.depth < depth && u.rank !== 'Super-Eon' && u.rank !== 'Sub-Period' && !own.some((o) => overlaps(o, u)));
    // the finest unit that fills each gap (the Archean eras, not the Archean eon)
    return [...own, ...gaps.filter((u) => !gaps.some((g) => g.depth > u.depth && overlaps(g, u)))];
  }

  icsUnit(href: string): IcsUnit | undefined {
    return this.ics.find((u) => u.href === href);
  }
}
