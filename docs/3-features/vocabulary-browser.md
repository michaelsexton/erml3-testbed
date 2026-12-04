# Vocabulary Browser

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-04 |

> Every scheme and term behind the data's coded values, with where each term is used. Opens from
> the menu or from any term chip.

---

## Schemes

Grouped by source (CGI and ERML, ICS, test bed) with publisher and licence. Each scheme shows how
many of its concepts the data uses out of how many it has (`18 / 293` for commodity codes) and
expands to the used terms with their usage counts. A search box finds terms by label, including ICS
labels in any language.

## A term

| Section | Content |
|---------|---------|
| Title | Label in the chosen language, ICS colour swatch |
| URI | The term's URI, linked |
| Scheme | Title, a tag for test bed schemes ("test bed vocabulary", or "GA classes, test bed URIs" for the deposit classification), publisher and licence |
| Definition | `skos:definition` |
| ICS | Rank, begin and end in Ma with uncertainty, colour |
| `skos:exactMatch` | stratigraphy.org URI for ICS units |
| `skos:broader` / `skos:narrower` | Clickable chain and children |
| Labels | ICS labels in 12 languages; click one to switch the chart language |
| Used in this dataset | Number of features and the ERML properties it appears under; the features, clickable |

*Show these on the map* filters the map to the features that use the term (for an ICS unit, to
occurrences mineralised in it).

## Files

| File | Role |
|------|------|
| `ui/src/app/vocab-panel.ts` | The pane |
| `ui/src/app/vocab.ts` | Lookups, hierarchy, ICS helpers |
| `ui/src/app/dataset.ts` | `usage`, `usedAs`, `using()` |
