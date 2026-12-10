---
title: Developer Kit
eleventyNavigation:
  key: Developer Kit
  title: Developer Kit
  order: 2
---

# {{title}}

Documentation for contributors, layout authors, tool/editor integrators, and maintainers building custom [Distributions]({{rootPath}}docs/community/community-protocol/#distribution) on the TypeRoof stack.

## Start Here

- **[System Architecture]({{rootPath}}docs/development/architecture/):** High-level map of TypeRoof's unidirectional data-flow cycle — the DOM/Browser-free Property Delivery Engine (Metamodel + Property Derivation / Scope Compositor), asynchronous Text Composition, Widget System & Output Surfaces, and the host Shell.
- **[The TypeRoof Metamodel]({{rootPath}}docs/development/metamodel/):** Deep dive into TypeRoof's reactive, immutable state engine (`ForeignKey`, `CoherenceFunction`, Sans-I/O `metamorphoseGen`, `StateComparison`). Documented independently as a standalone architectural proposition.

## Integrations & How-Tos

- **[Live Font Updates]({{rootPath}}docs/development/live/):** Public `window.postMessage` API for pushing live font updates from external font editors into TypeRoof.
- **[How To: Extend Glyph-Groups]({{rootPath}}docs/development/glyph-groups/):** Curating character groupings in `glyph-groups.yaml` / `glyph-groups.json` for glyph-selection widgets.
- **[Module Granularity]({{rootPath}}docs/development/module-granularity/):** Coupling-based guidelines for deciding when (and when not) to split source files.

## Roadmaps, RFCs & Design Analyses

- **[Planning]({{rootPath}}docs/development/planning/):** Unimplemented proposals, architectural analyses, and roadmaps (including the [Compositor]({{rootPath}}docs/planning/compositor/roadmap-3/), [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/), [Text Composition]({{rootPath}}docs/planning/text-composition/ROADMAP/), and [Processed Properties]({{rootPath}}docs/planning/pps-system/2026-09-19-initial-analysis/)). Keeping planning documents separate from the Developer Kit pages above draws a clear line between what runs in production today and where the system is heading.
- **[Archive]({{rootPath}}docs/archive/):** Completed, superseded, and historical planning documents and agentic artefacts.

## Contributing & Community

- **[Community Protocol]({{rootPath}}docs/community/community-protocol/):** How proposals ([Inception]({{rootPath}}docs/community/community-protocol/#inception)), mentored implementation ([Incubation]({{rootPath}}docs/community/community-protocol/#incubation)), and independent [Distributions]({{rootPath}}docs/community/community-protocol/#distribution) work.
