# ICS Chart Strip

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-03 |

> The International Chronostratigraphic Chart under the map, drawn from the ICS vocabulary with its
> official colours and labels, with a histogram of when the dataset's deposits formed.

---

## What it shows

| Row | Content |
|-----|---------|
| Histogram | Mineralisation ages (`gsmlb:geologicHistory`, the "Mineralisation" event): light for all occurrences, dark for those passing the filters |
| Markers | The selected occurrence's geologic events (host rocks, mineralisation, supergene) |
| Eon, Era, Period | ICS units from `vocabularies.json`; where a rank has no units (Archean periods, Hadean eras) the finest coarser unit fills the row |
| Axis | Ma on a square-root scale, so the Phanerozoic is readable next to the Archean |

Hovering a unit shows its label, rank and boundary ages with uncertainty. Clicking filters the map
to occurrences mineralised in it (click again to clear); the filter chip and the Explore pane's age
filter show the same unit.

## Languages

The language selector relabels every ICS unit, in the strip, the age charts and term chips, in any
of the 12 languages the ICS publishes. The vocabulary browser's label table sets it too.

## Files

| File | Role |
|------|------|
| `ui/src/app/time-chart.ts` | The strip |
| `ui/src/app/vocab.ts` | ICS units, `chartRow()`, `unitAt()`, labels by language |
