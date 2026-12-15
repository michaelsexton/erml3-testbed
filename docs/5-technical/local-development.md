# Local Development

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> Clone, install, run. The dataset is committed, so the UI works straight away.

---

## Prerequisites

| Tool | Version | For |
|------|---------|-----|
| Node.js | 22.18 or later (type stripping on by default) | UI, data tools |
| npm | 11 | UI |
| Python | 3.10+ | `tools/build_vocabularies.py`, `tools/harvest_ga.py` |
| xmllint (libxml2-utils) and curl | any | `tools/validate-gml.mjs` only |

## Run the UI

```bash
cd ui && npm ci
cd ui && npm start                        # http://localhost:4200
```

As GitHub Pages serves it:

```bash
cd ui && npx ng build --base-href /erml3-testbed/
```

Serve `ui/dist/erml-testbed/browser` under `/erml3-testbed/` with any static server.

## Check the data

```bash
node tools/check-data.mjs
node tools/generate-data.mjs --check
node tools/validate-gml.mjs               # first run fetches 78 schemas into .cache/schemas
```

## Layout

| Path | Content |
|------|---------|
| `ui/public/data/` | The dataset and vocabularies (generated; don't edit by hand) |
| `ui/public/schemas/erml-3.0/` | ERML 3.0 RC XSDs |
| `ui/public/fonts/` | Noto Sans Medium glyph PBFs for map labels |
| `ui/src/app/` | The app; see [architecture.md](architecture.md) |
| `tools/` | Data tools; see [data-tools.md](data-tools.md) |

## Debugging tips

| Want | Do |
|------|----|
| Inspect the dataset in the console (dev build) | `ng.getComponent(document.querySelector('app-root')).data.data()` |
| Open a feature by identifier | `...state.open('http://example.org/erml3-test/id/mine/200001', { zoom: true })` |
| See one feature's GML without the UI | `node tools/validate-gml.mjs --limit 1 --out /tmp/gml` |
