# Model Explorer

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-03 |

> The ERML 3.0 model as the dataset uses it: each feature type, its properties in XSD order, nested
> classes, and how many instances fill each property.

---

## What it shows

| Element | Content |
|---------|---------|
| Summary | Classes and properties filled, identified objects |
| Feature type | One expandable block per feature type with its instance count |
| Property row | Namespace and name, kind (term, category, link, object, choice, quantity, ...), cardinality, coverage bar |
| Schemes | Under coded properties, the vocabulary schemes their values come from |
| Nested classes | Expandable, with their own instance counts and properties |
| Tooltip | Link targets, inverse property, inline writing, nillable, test bed vocabulary |

Unfilled properties are dimmed. The numbers match [erml-3.0-coverage.md](../2-specification/erml-3.0-coverage.md).

## Files

| File | Role |
|------|------|
| `ui/src/app/model-panel.ts` | The pane |
| `ui/src/app/erml-schema.ts` | The class table |
| `ui/src/app/dataset.ts` | `coverage`, `propTerms` |
