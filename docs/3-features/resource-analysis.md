# Resource Analysis

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-04 |

> Resource and reserve totals by year, for one commodity, over one occurrence and its descendants or
> over the occurrences on the map, as a chart and a table of what each total is made of. A port of
> upstream's *Analyse Resources* (`ResourceTotalsProcess`, a GeoServer WPS process, in
> michaelsexton/erml3-testbed at `f9f5e62`). Here the browser computes the totals from
> `er:oreEstimate` in the ERML JSON, so no server is needed.

---

## Opening it

| From | Totals over |
|------|-------------|
| **Analyse resources** in the menu bar | The occurrences that pass the map's filters: in the map view, or on the whole map |
| **Analyse resources** in an occurrence's overview (*Resources over time*) | That occurrence and all its descendants (`er:child`) |

The dialog opens over the map; on a narrow screen it fills the window. Clicking an occurrence in a
total closes the dialog and opens that occurrence.

## Controls

| Control | Choices |
|---------|---------|
| Area (map) | Map view, or the whole map. Both keep the map's filters as they were when the dialog opened |
| View (occurrence) | *Total by year*, or *Each estimate* as reported, with nothing added up |
| Categories | Combined (one total per kind: resources, reserves, endowment, production, UNFC), or each category apart |
| Commodity | Commodities with a value; on the map, with the number of occurrences that report each |
| Measure | Contained commodity, average grade (ore-weighted) or ore tonnage, where the data has values |
| Unit | Units the commodity is reported in that totals can convert to, most used first |

## Rules

The same as upstream's process (`ui/src/app/resource-totals.ts`):

| Rule | Why |
|------|-----|
| Contained commodity is ore × grade where an estimate gives those but no amount | GA's statements give tonnage and grade; few give metal |
| An occurrence's own estimates are ignored when a descendant reports | A project and its deposits are not counted twice |
| Each occurrence contributes the last estimate of each kind it reported in a year, whatever its classification method | JORC, NI 43-101, SAMREC and the rest are summed together |
| Occurrences are grouped by their parent; a group's report for a year replaces its previous one and carries forward until it reports again | A deposit counts once per year, with its latest figures |
| Grade totals are the sum of contained commodity ÷ the sum of ore, over estimates that give both | An ore-weighted average, not a mean of grades |
| Undated estimates are left out | GA's endowment from the compilation has no date |

Amounts and ore convert from t, kt, Mt, kg, g, oz, koz and Moz; grades from %, kg/t, g/t, ppm and
ppb, as upstream does. Values in other units (`c/t`, `Mct`, `bcm`, `Kton`, `Mton`, `oz/ton`) are not converted, so they
stay out of the totals; *Each estimate* still shows them.

## Checked against upstream

Upstream's own totals function (`sumByYear` in its `resource-analysis.ts`) was run on the same
estimates as the port: 748 combinations of selection, commodity and categories, 12,719 yearly totals,
no differences in total, ore, number of parts or date. Totalling every occurrence takes about 30 ms.

## Data it relies on

| Data | Note |
|------|------|
| Every GA statement from `ama:ReservesAndResources` | 4,659 statements; the harvest keeps a deposit's whole history, not only its latest |
| GA zones folded into their deposit | Their statements sit on the deposit, so in a year with statements on several dates only the latest date counts: 110 of 4,352 zone-years (2.5%). Upstream keeps zones as occurrences ([known-issues.md](../5-technical/known-issues.md)) |
| Synthetic projects and their deposits | Exercise the parent and descendant rules |

## Not ported

From the same upstream commit: the GeoServer WPS itself (no server here), the "main or any
commodity" layer filter, the mine link and stale-status warning in the information panel, and the
`MineView` and `MineralOccurrenceView` layers and styles.

## Files

| File | Role |
|------|------|
| `ui/src/app/resource-totals.ts` | The totals (no Angular or DOM; Node runs it): estimate points, descendants, rules, units |
| `ui/src/app/resource-analysis.ts` | The dialog, its line chart and tables (loaded on first use) |
| `ui/src/app/overviews.ts` | *Resources over time* in the occurrence overview; the three newest estimates, then *Show all* |
| `ui/src/app/state.service.ts` | `analysis` (what to total) and `viewBounds` (the map extent) |
