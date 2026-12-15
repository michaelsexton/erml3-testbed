# Linked Data

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-03 |

> ERML features refer to each other by `gml:identifier`. The UI follows those links: as a graph
> along the resource value chain, as lines on the map, and as navigation.

---

## Linked data tab

A graph with one row per feature type, in value-chain order:

```
Mineral system → Mineral occurrence → Mining activity → Mine → Processing plant → Processing activity
```

Starting from the selected feature, the graph follows every association (see
[erml-json.md](../2-specification/erml-json.md#links)). Mineral systems, parents and related mines
are shown but not expanded, so a deposit does not pull in its whole province. Edges carry the
property pair (`resourceExtraction ⇄ deposit`); a table under the graph lists every edge. Clicking a
node opens that feature on the same tab, so the chain can be walked end to end.

## On the map

| Element | Meaning |
|---------|---------|
| Purple lines and rings | Every feature the selected one links to, in either direction |
| Value chain links layer | All deposit → mine and mine → plant links |
| Mineral system footprints | The occurrences that name the system in `er:geneticDescription` |

## Cross-feature references

Waste measures on mining and processing activities say which commodity their contained metal is,
with `er:commodityOfInterest` pointing at the deposit's `er:Commodity` by `gml:id`
(`<identifier>#commodity.100004.1.gold`). The overview shows the target; the dataset index counts it
as a link.

## Files

| File | Role |
|------|------|
| `ui/src/app/dataset.ts` | `links` index, `valueChain()`, `footprint()` |
| `ui/src/app/relation-graph.ts` | The graph and edge table |
| `ui/src/app/map-data.ts` | `chain()`, `selectionLinks()`, `systems()` |
