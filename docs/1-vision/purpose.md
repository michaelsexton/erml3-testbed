# Purpose

| | |
|---|---|
| **status** | current |
| **updated** | 2026-12-04 |

> Show what EarthResourceML 3.0 can carry, and how it joins up with community vocabularies, using
> real Geoscience Australia data plus a synthetic set that fills the rest of the model, in a site
> anyone can open in a browser with nothing installed.

---

## Why a test bed

A data standard is easy to read and hard to judge. ERML 3.0 is a release candidate; the useful
questions about it are practical ones:

- What does a fully populated mineral occurrence, mine or processing plant look like?
- How do deposits, mining activities, mines, plants and mineral systems link to each other?
- Do the CGI vocabularies and the ICS chart cover the coded values, and where are the gaps?
- Does the model support the views people want: a resource statement by JORC category, a deposit's
  geologic history on the time scale, a mine's status history, a plant's process flow?
- What does a client need to do to consume it?
- Can a survey's existing data (here GA's national deposit compilation and ERML 2.0 services) be
  carried into ERML 3.0, and what is lost or has to be worked around?

The test bed answers these with working software. Each answer is visible in the UI and inspectable
in the GML behind it.

## Audience

| Audience | What they get |
|----------|---------------|
| CGI ERML working group | Every 3.0 class populated; gaps in the model and the vocabularies made visible |
| Data providers (geological surveys) | A target: what a complete ERML 3.0 record looks like, in GML and JSON |
| Client developers | A small, readable consumer and a GML writer driven by one class table |
| Decision makers | A map they can click to see what the standard carries and how it links to other standards |

## What "in practice" means here

1. **Real data.** 1957 GA features (978 deposits with their mines, activities, plants and
   metallogenic events) mapped to ERML 3.0, with host units linked to the Australian Stratigraphic
   Units Database ([data-sources.md](../2-specification/data-sources.md)).
2. **The whole model.** 36 ERML 3.0, GeoSciML and SWE classes, 159 of 172 modelled properties
   filled; the synthetic set covers what GA has no source for
   ([coverage](../2-specification/erml-3.0-coverage.md)).
3. **Real vocabularies.** Every coded value is a CGI, ERML, ICS or GA URI with its published label,
   definition and hierarchy; test bed vocabularies only fill gaps and are marked as such.
4. **Valid documents.** Every feature is written as ERML 3.0 GML and validated against the XSDs in CI.
5. **No infrastructure.** The data is committed to the repository; the site is static.

## Non-goals

- An authoritative copy of GA data. The GA features are a snapshot mapped by the test bed; GA's own
  services and the compilation remain the source ([data-sources.md](../2-specification/data-sources.md)).
- A production portal. There is no authentication, editing or live service.
- A WFS. The test bed shows the information model and its encodings, not a service interface.

---

See [principles.md](principles.md) for the rules the project follows.
