# Deployment

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> GitHub Actions checks the dataset, builds the Angular app and publishes it with the data to
> GitHub Pages. No server, no secrets.

---

## One-Time Setup

1. Repository **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Push to `main` (or run the workflow from the Actions tab).

The site appears at `https://<owner>.github.io/erml3-testbed/`. Pages is enabled for this
repository; the first deploy from `main` ran on 2026-12-03.

## Workflow

`.github/workflows/pages.yml`:

| Step | Runs on | Purpose |
|------|---------|---------|
| `node tools/check-data.mjs` | push, PR | Dataset rules |
| `node tools/generate-data.mjs --check` | push, PR | Committed data equals a fresh run, from the committed GA harvest in `tools/ga/` (no GA access needed) |
| `python3 tools/build_vocabularies.py --check` | push, PR | Vocabularies equal a fresh build from the pinned sources and `tools/ga/` (needs raw.githubusercontent.com) |
| `node tools/validate-gml.mjs` | push, PR | Every feature valid ERML 3.0 GML with the GeoSciML Extension; schemas cached with `actions/cache`, keyed on the XSDs and the validator |
| `npm ci` | push, PR | Node 22, npm cache |
| `actions/configure-pages` | push | Base path (`/erml3-testbed`, or empty for a custom domain) |
| `npx ng build --base-href "${BASE_PATH}/"` | push, PR | PRs build with `/` |
| `upload-pages-artifact` + `deploy-pages` | push to `main`, manual | Publishes `ui/dist/erml-testbed/browser` |

Pull requests check and build but don't deploy. New pushes to `main` queue rather than cancel a
deploy in progress.

## Paths

Pages serves a project site under `/<repo>/`. The app builds every URL from `document.baseURI`, so
data, schemas, fonts and the MapLibre worker resolve under that prefix. Don't use root-relative paths.

## Size

| Content | Raw | Gzipped |
|---------|-----|---------|
| App bundle (JS + CSS) | 1.50 MB | 0.42 MB |
| Resource analysis (loaded on first use) | 0.02 MB | 0.01 MB |
| Dataset (six GeoJSON files) | 20.5 MB | 1.57 MB |
| `vocabularies.json` | 0.81 MB | 0.13 MB |
| `geologic-units.json` | 0.53 MB | 0.07 MB |

Most of the dataset is `mineral-occurrences.geojson` (18.8 MB), because GA records carry full
descriptions, events, citations and every resource statement. Pages compresses common text types on the fly; whether it
compresses `.geojson` (served as `application/geo+json`) is not yet checked. If it doesn't, the
first load moves about 22 MB instead of 1.8 MB, and renaming the files to `.json` is the fix.
