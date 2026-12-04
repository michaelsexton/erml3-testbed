# Current Focus

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> The test bed is live on GitHub Pages. The current milestone puts real Geoscience Australia data
> into it: GA's deposit compilation and ERML 2.0 services mapped to ERML 3.0, with host units linked
> to the Australian Stratigraphic Units Database, next to the synthetic set.

---

## Milestone: No-Server Showcase

| Task | Status | Notes |
|------|--------|-------|
| ERML 3.0 JSON encoding and class table | ✅ | [erml-json.md](../2-specification/erml-json.md) |
| Vocabularies from pinned CGI and ICS sources | ✅ | [vocabularies.md](../2-specification/vocabularies.md) |
| Synthetic dataset covering 35 classes, 152 properties | ✅ | [data-sources.md](../2-specification/data-sources.md) |
| GML writer and XSD validation of every feature in CI | ✅ | Now 2342 documents |
| Showcase UI: colour by, SKOS filters, ICS strip, overviews, record, linked data, model, vocabularies | ✅ | [features](../3-features/README.md) |
| Remove GeoServer, export and mock WFS | ✅ | In history at `ef92991` |
| Docs, `CLAUDE.md` and skills | ✅ | |
| Enable Pages (Settings → Pages → Source: GitHub Actions) | ✅ | |
| Merge to `main` and deploy | ✅ | Deployed 2026-12-03 |

## Milestone: Real Data from Geoscience Australia

| Task | Status | Notes |
|------|--------|-------|
| Harvest the compilation (eCat 149917) and the GA WFS layers into `tools/ga/` | ✅ | `tools/harvest_ga.py` |
| Map GA values to ERML 3.0 with no invented values | ✅ | `tools/ga-features.mjs`, [data-sources.md](../2-specification/data-sources.md) |
| GA deposit classification and location method as vocabularies | ✅ | [vocabularies.md](../2-specification/vocabularies.md) |
| Host and associated units as `gsmle:GeologicFeatureRelation`, with an ASUD lexicon | ✅ | 734 units |
| Provenance in the UI: tags, source filter, GA credit, unit cards, linked sources | ✅ | [features](../3-features/README.md) |
| Port upstream's *Analyse Resources* (`ResourceTotalsProcess`) to the browser | ✅ | [resource-analysis.md](../3-features/resource-analysis.md); same totals as upstream on 12,719 checks |
| Keep every GA resource statement, so totals have a history | ✅ | 4,659 statements |
| Merge upstream `main` (michaelsexton/erml3-testbed) | ✅ | GeoServer and WFS changes from `f9f5e62` not taken; this branch replaces them |
| Check that Pages serves the larger dataset compressed | ❌ | [deployment.md](../5-technical/deployment.md#size) |
| Review the mapping with GA | ❌ | Especially the deposit classification URIs and the workarounds in [known-issues.md](../5-technical/known-issues.md) |

## Open Questions

| Question | Options |
|----------|---------|
| Licence for the code and the generated data | None yet; vocabularies keep their CC BY 4.0 |
| Test bed vocabularies | Propose commodity importance, waste type, product and geologic relationship schemes to CGI, or point at existing ones |
| Deposit classification URIs | Ask GA to publish its classification as a vocabulary, so the minted `example.org` URIs can go |
| A WFS view of the same data | Optional: a static WFS-like `GetFeature` per feature, or a separate GeoServer; the test bed itself stays static |

## Next

See the [backlog](backlog.md).
