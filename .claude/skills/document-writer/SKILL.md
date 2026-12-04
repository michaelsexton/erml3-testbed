---
name: document-writer
description: >-
  Write or update documentation in docs/, README.md or CLAUDE.md in this repository's style: numbered
  folders, a metadata table, a one-paragraph summary, tables over prose, status indicators. Use when
  adding a feature doc, updating status after a change, adding backlog items, recording a known issue,
  or keeping the coverage, encoding and vocabulary specs in step with the code and data.
---

# Document Writer

## When to Use

- A feature changed or was completed
- The model, encoding, vocabularies or dataset changed
- New work is planned
- A gap in ERML 3.0 or its vocabularies was worked around

## Quick Reference

| Folder | Holds |
|--------|-------|
| `docs/1-vision/` | Purpose, principles |
| `docs/2-specification/` | ERML 3.0 coverage, the JSON encoding, vocabularies, data sources and identifiers |
| `docs/3-features/` | One file per UI feature + status table in `README.md` |
| `docs/4-roadmap/` | `current.md` (milestone), `backlog.md`, larger designs as new files |
| `docs/5-technical/` | Architecture, local development, data tools, deployment, known issues |

Page template:

```markdown
# Title

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | YYYY-MM-DD |
| **code** | `ui/src/app/...` |

> One or two sentences: what this is and why it matters.

---

## Section

Tables for structured facts; short paragraphs for reasons.
```

Status indicators: ✅ complete · 🔄 in progress · ⚠️ needs update · ❌ not started · 📋 planned · 💡 idea

## What to Update

| Change | Docs |
|--------|------|
| Feature completed or changed | its file in `3-features/`, the table in `3-features/README.md`, `4-roadmap/` |
| Property added, filled or emptied | `2-specification/erml-3.0-coverage.md` (counts come from the dataset) |
| Value kind, file or link rule | `2-specification/erml-json.md` |
| Vocabulary source or scheme | `2-specification/vocabularies.md` |
| Generator behaviour (provinces, value chain, counts) | `2-specification/data-sources.md` |
| Property shown in a curated overview | `3-features/feature-information.md` |
| Data tool option or CI step | `5-technical/data-tools.md`, `5-technical/deployment.md` |
| Gap in the model or vocabularies, implementation limit | `5-technical/known-issues.md` |
| New work | `4-roadmap/backlog.md` with a status; designs in a new `4-roadmap/` file |

## Style

1. Plain, direct sentences. Say what is true now; history only where it explains a choice.
2. Tables for anything with more than two facts of the same shape.
3. Name files and symbols in backticks; link docs relatively.
4. Say which values are Geoscience Australia data and which are synthetic; credit GA (© Commonwealth
   of Australia, CC BY 4.0) and never present synthetic values, or the test bed's mapping, as GA's.
5. Don't put personal names, emails or machine paths in docs.
6. Change the `updated` date on every page you edit.
7. Take counts from the data (`node` one-liners over `ui/public/data`), not from memory.
8. Check links resolve (relative paths from the doc's folder).

## Loading Files

| File | When to read |
|------|--------------|
| `CLAUDE.md` | Documentation maintenance rules and key-files table |
| `docs/README.md` | Index and status overview to keep in step |
| `docs/3-features/feature-information.md` | Example feature doc |
