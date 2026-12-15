# ERML 3.0 Test Bed UI

Angular 22 + MapLibre GL JS 6. A static single-page app that reads the ERML 3.0 JSON dataset and
vocabularies in `public/data/` (written by `tools/generate-data.mjs` and
`tools/build_vocabularies.py`) and writes ERML 3.0 GML in the browser.

```bash
npm ci
npm start                                   # http://localhost:4200
npx ng build --base-href /erml3-testbed/    # as GitHub Pages serves it → dist/erml-testbed/browser
```

| File | Role |
|------|------|
| `src/app/erml-schema.ts` | The ERML 3.0 class table, shared with the data tools |
| `src/app/erml-gml.ts` | ERML JSON → ERML 3.0 GML |
| `src/app/vocab.ts`, `dataset.ts` | Vocabulary lookups (SKOS, ICS) and dataset indexes |
| `src/app/data.service.ts`, `state.service.ts` | Loading, and signals shared by panels and map |
| `src/app/config.ts`, `map-data.ts`, `map-style.ts`, `map-view.ts` | Map configuration, data, style and component |
| `src/app/*-panel.ts`, `overviews.ts`, `charts.ts`, `record-view.ts`, `relation-graph.ts`, `time-chart.ts` | Panes and views |
| `src/styles.scss` | Shared styles |
| `public/fonts/` | Noto Sans Medium glyph PBFs for map labels |

See the repository [README](../README.md), [CLAUDE.md](../CLAUDE.md) and
[docs/5-technical/architecture.md](../docs/5-technical/architecture.md).
