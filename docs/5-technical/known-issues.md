# Known Issues

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> Gaps in the model and vocabularies the test bed works around, and limits of the implementation.

---

## Model and vocabularies

| Issue | Workaround |
|-------|------------|
| No CGI vocabulary for `er:commodityImportance`, `er:associationType`, `er:wasteType`, `er:product`, or for the relationship and roles of `gsmle:GeologicFeatureRelation` | Test bed schemes under `example.org`, drawn with dashed chips ([vocabularies.md](../2-specification/vocabularies.md)) |
| No published vocabulary for `er:mineralDepositType` | GA's deposit classification (eCat 149917, Appendix C), with URIs minted under `example.org`; a GA-published scheme would replace them |
| ERML 3.0 has no property for a mineral occurrence's host unit or province | `gsmlb:relatedFeature` with `gsmle:GeologicFeatureRelation` from the GeoSciML 4.1 Extension; GML validation imports the Extension schema |
| `er:commodityOfInterest` on a waste measure must point at an `er:Commodity` by `gml:id`, which lives in another feature (the deposit) | A `local` reference `"<identifier>#<gml:id>"`; the GML writes it as `xlink:href` |
| The ICS chart's plain Turtle (`chart.ttl`) lacks labels for some units (for example Lower Jurassic) | Read `chart.vocpub.ttl`, with `altLabel` as a fallback |
| Both directions of ERML associations are separate properties | The data records both; `check-data.mjs` checks they agree |

## Mapping GA data

| Issue | Workaround |
|-------|------------|
| `er:composition` is required, but some deposits list no host rock | `xsi:nil`, `nilReason="missing"` (8 features) |
| GA ERML 2.0 mining activities start on 1900-01-01 when the start is unknown | Read as unknown: `begin` is `null`, and the name says "to <year>" |
| `ama:ReservesAndResources` reports some statements under S-K 1300 (US SEC), which CGI's classification methods lack | Mapped to CGI `sec-guide`, the closest term |
| GA plant status "planned" has no CGI mine status | Mapped to `feasibility` |
| `er:MiningWasteMeasure` requires `er:measureDetails`, which names a commodity, but GA gives a volume and not always a commodity | The commodity the waste record names, if the deposit has it, else the deposit's first commodity; waste with no volume gets no amount. Classified `non-compliant-resource-estimate` |
| A deposit missing from GA's ERML 2.0 service has no `er:type` | Typed `deposit`: the compilation lists major deposits only |
| Xenotime (in 25 estimate lines) has no CGI commodity term but a gemstone; one record uses the symbol `H` | Those estimate lines are left out; the generator reports them |
| GA zones (lodes, mineralised zones) are folded into their deposit, so their statements sit on the deposit with the zone in the name; upstream keeps zones as occurrences | The resource totals treat a deposit's statements as one occurrence's: in a year with statements on several dates only the latest date counts (110 of 4,352 zone-years, 2.5%) |
| Some GA estimates use units the resource totals do not convert (`c/t`, `Mct`, `bcm`, `Kton`, `Mton`, `oz/ton`) | Left out of totals, as upstream does; shown in *Each estimate* |
| `vocabs.ga.gov.au` is not reachable from the build environment | GA location method labels come from the ERML 2.0 service's `xlink:title`s; the concepts have no definitions |
| 51 compilation deposits have no commodity, 21 GA mining activities point at a deposit or mine outside the dataset, 4 plants are fed by no mine in it | Left out; the generator prints them on every run |

## Implementation

| Issue | Effect |
|-------|--------|
| Map label glyphs cover Latin ranges only (0–511, 8192–8447) | Feature names are Latin; ICS labels in other scripts appear in SVG and HTML, not on the map |
| `resource.geosciml.org` and `stratigraphy.org` may be unreachable from CI | Vocabularies come from pinned GitHub copies; term links in the UI still point at the canonical URIs |
| Node type stripping needs Node 22.18+ | Older Node fails to import `erml-schema.ts` |
| The schema crawl in `validate-gml.mjs` fetches 78 files on first run, including the GeoSciML Extension | Cached in `.cache/schemas` (and by `actions/cache` in CI) |
| `mineral-occurrences.geojson` is 18.8 MB (1.4 MB gzipped), because the GA records carry full descriptions, citations and every resource statement | Served gzipped by most hosts; see [deployment.md](deployment.md) |
| Prettier has not been run over `ui/src` | Many files differ from `ui/.prettierrc`; reformat in a commit of its own |
