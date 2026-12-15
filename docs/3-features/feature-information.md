# Feature Information

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-04 |

> The selected feature in five tabs: a curated overview, the full record, its links, and its GML and
> JSON encodings. Every heading names the ERML property it shows.

---

## Header

Type badge, provenance tag (*GA data* or *synthetic*, read from the identifier), name,
`gml:identifier`, `gml:id`, feature type, and a count of the vocabulary terms, schemes and links in
the record. GA features add the credit "© Commonwealth of Australia, CC BY 4.0" and a link to the GA
record when the source references name one. Back returns along the trail of opened features; ⌖
moves the map to the feature (a mineral system fits its footprint).

## Overview

Every overview starts with the feature's `gml:description`, when it has one, and ends with its
sources (`er:sourceReference`): title, details and a link to the GA record, dataset or DOI.

| Type | Sections |
|------|----------|
| Mineral occurrence | Type, deposit type, mineral system, parent, purpose · commodities with rank, importance and end use · geologic setting: each `gsmle:GeologicFeatureRelation` with its relationship and role, and for stratigraphic units the ASUD lexicon entry (rank, state, parent units, ICS ages and Ma, lithology, description) and a button that shows every feature related to the unit · geologic history on an ICS chart with event processes, environments, named ages and descriptions · resources over time, with a button that opens the [resource analysis](resource-analysis.md) · ore estimates per statement (JORC, NI 43-101, UNFC, non-compliant) as bars with grade, contained metal and linked sources: the three newest and any undated (endowment), then *Show all* · composition with material descriptions (nil when GA gives no host rock), form, shape, expression · size and attitude with a strike/dip compass · exploration timeline with results · supergene modification · linked activities and children |
| Mine | Other names · status history timeline · linked activities, plants and mines · each mining activity inline (as the GML writes it) with products and waste · location accuracy |
| Mining activity | Duration, ore processed, deposit, mine, mining type · mined material with proportions · products · waste with amount, dimensions, impacts, storage and contained metal |
| Processing plant | Other names, status, linked activities and mines |
| Processing activity | Duration, ore processed, plant · process flow (`er:processingType` in order) · feed material · products with grade and recovery · tailings |
| Mineral system | Association type, resource count, mineralisation age span · occurrences by type · resultant resources |

Term chips show the vocabulary label (ICS units in the chosen language, with their chart colour);
hovering shows the scheme, URI and definition; clicking opens the term in the vocabulary browser.
Test bed terms have a dashed border.

## Full record

Generated from the class table: every property of the class in XSD order with its namespace prefix,
`gml:description` first, nested objects as expandable blocks, links as buttons, external features
(units, provinces) and citations as links that leave the site, and nil values as
`xsi:nil, nilReason missing`. *Show unused properties* adds the properties the record leaves empty,
with their kind and cardinality.

## Linked data

See [linked-data.md](linked-data.md).

## GML and JSON

The GML is written in the browser by `erml-gml.ts` from the JSON, with linked mineral systems and
activities inline where the class table says so. Both views highlight syntax, link URIs, and offer
copy and download. CI validates the same writer's output for every feature against the ERML 3.0 XSDs.

## Files

| File | Role |
|------|------|
| `info-panel.ts` | Header and tabs |
| `overviews.ts` | Occurrence, mining and mineral system overviews; products and waste; unit relations; sources |
| `charts.ts` | Age chart, estimate bars, timelines, compass |
| `record-view.ts` | Schema-driven record |
| `code-view.ts` | GML and JSON |
| `term-chip.ts` | Vocabulary term chip |
