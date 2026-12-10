---
title: TypeRoof System Architecture
author: Lasse Fister
eleventyNavigation:
  parent: Developer Kit
  key: SystemArchitecture
  title: System Architecture
  order: 0
agent-created: true
agent-model: google/gemini-4-neon
---

# {{title}}

**A high-level map of TypeRoof's architecture for contributors, layout authors, tool/editor integrators, and distribution maintainers.**

TypeRoof separates external events, canonical state, cascading/animated property derivation, asynchronous typesetting, and UI/output surfaces into an event-gated unidirectional cycle around an acyclic, DOM/Browser-free core. These boundaries are designed to prevent state sprawl, feedback loops, and UI-framework coupling (see [Why These Boundaries Matter](#why-these-boundaries-matter)). This page describes what runs in production today; unimplemented proposals and active roadmaps live in [Planning]({{rootPath}}docs/development/planning/).

## The Data-Flow Cycle

Data flows in one direction through the **Property Delivery Engine** and **Text Composition** out to the **Widget System & Output Surfaces**. The cycle closes only through external events (user gestures, live font pushes, viewport/DPR changes) serialized by `ShellController`; downstream components never mutate upstream state synchronously during an update pass.

```
┌─ External Events ───────────────────────────────────┐
│ User Gestures · Live Fonts · Viewport / DPR         │◄┐
└──────┬─────────────────────────────────────────┬────┘ │
       │ changeState(fn)            environment@ │      │
       │ [ShellController]       (no model edit) │      │
       ▼                                         │      │
┌─ Property Delivery Engine (DOM/Browser-free) ──┼────┐ │
│ ┌───────────────────────────────────┐          │    │ │
│ │ Metamodel                         │          │    │ │
│ │ Canonical state · Sans-I/O        │          │    │ │
│ └───────────────────────────────────┘          │    │ │
│         │ Immutable snapshot + diff            │    │ │
│         ▼                                      ▼    │ │
│ ┌─────────────────────────────────────────────────┐ │ │
│ │ Scope Compositor[TODO] (Property Derivation)    │ │ │
│ │ Scopes, Runions, DocumentNodesMeta, Animanion   │ │ │
│ └─────────────────────────────────────────────────┘ │ │
└─────────────────────────────────────────────────────┘ │
          │                              │              │
          │ settled maps (@-protocol)    │ snapshots &  │
          ▼                              │ settled maps │
┌─────────────────────────────────────┐  │              │
│ Text Composition (DOM/Browser-free) │  │              │
│ HarfBuzz + Knuth-Plass (async)      │  │              │
└─────────────────────────────────────┘  │              │
          │  composition@                │              │
          ▼                              ▼              │
┌─ Widget System & Output Surfaces ───────────────────┐ │
│ Controls (R/W) · Editors (R/W) · Viewers (R)        │─┘
│ DOM/CSS today; open to Canvas / SVG / PDF           │
└─────────────────────────────────────────────────────┘
```

The **Property Delivery Engine** — the [Metamodel]({{rootPath}}docs/development/metamodel/) plus Property Derivation (evolving toward the **[Scope Compositor]({{rootPath}}docs/planning/compositor/holistic-plan/)**) — is a headless, DOM/Browser-free core (plain JavaScript, runnable in Node, Web Workers, or a browser) that turns canonical authored state and `environment@` readings into settled, immutable property maps alongside the document and actor structure. Downstream, **Text Composition** runs asynchronous, DOM/Browser-free shaping and line breaking against those settled maps, while the **Widget System & Output Surfaces** consume any combination of snapshots, settled property maps, and `composition@` payloads and dispatch user intents back through `changeState(fn)`.

Wrapping the core is the **Shell**: `ShellController` owns the mutation queue, Sans-I/O resource loading, and diff dispatch, while the `ComponentWrapper` tree and `@`-protocol handlers connect derivation scopes, composition services, controls, editors, and renderers.

## The Subsystems at a Glance

### Property Delivery Engine

#### Metamodel (Canonical Authored State)

The Metamodel is the single source of truth for authored application and document state (`ApplicationModel`, with the active Layout mounted dynamically). It enforces a strict forward DAG (`topologicalSortKahn`), runtime-validated types, `ForeignKey` relational integrity, single-pass `CoherenceFunction` invariants, structural sharing, and plain-object/JSON serialization. Its core is Sans-I/O: synchronous on the common path, yielding declarative `ResourceRequirement`s when external assets (such as fonts or hyphenation patterns) must be loaded.

See: [The TypeRoof Metamodel]({{rootPath}}docs/development/metamodel/) (also usable as a standalone state architecture).

#### Scope Compositor[TODO] (Property Derivation)

Sitting between immutable Metamodel snapshots and downstream consumers, Property Derivation resolves hierarchical inheritance, context-dependent computations ([Runions]({{rootPath}}docs/planning/runions/conceptual-model/)), and derived layout or animation values — incorporating non-model browser facts (`environment@`) without mutating canonical state or measuring the DOM. Two generations currently coexist in production and are being unified into the **[Scope Compositor]({{rootPath}}docs/planning/compositor/holistic-plan/)**:

- **Scope Resolution & `SyntheticValue`** (`TypeStage`, `Ramp`, `TypeToolsGrid`): resolves context-dependent `SyntheticValue` graphs per scope via `topologicalSortKahn` over `CascadingMap` inheritance, with explicit `TOMBSTONE` withholding. Properties are delivered through a shared style channel (`typeSpecProperties@`) and a DOM-free document-node geometry channel (`DocumentNodesMeta` / `nodeProperties@`). Coupled Runion equations — such as column width and gutter — are solved atomically inside a single `SyntheticValue`, with their outputs exposed as properties to downstream computations.
- **`Animanion`** (`MotionStage`, `Videoproof`): the older generation, evaluating time-based `keyMoments` interpolation at `t` (`animationProperties@`) using manual `dependencyDepth` lookups and an inheritance predicate. Unifying it onto the scope-resolution foundation — and extending it with author-ordered overlays and slot routing — is tracked in [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) and [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/).

<!-- Planned sub-page: Property Derivation / Scope Compositor -->

### Text Composition

Expensive, iterative, or global algorithms — HarfBuzz text shaping (for line length measurement) and Knuth-Plass line breaking — run downstream of settled immutable state in `CompositionController`. Logical paragraphs are composed asynchronously per dirty paragraph against predicted geometry from `DocumentNodesMeta` (never DOM measurement), discarding stale in-flight work via immutable object identity (`===`) and publishing results on `composition@`. Because composition is strictly DOM/Browser-free and independent per logical paragraph, pure algorithms can move to Web Workers and feed multiple renderers simultaneously.

<!-- Planned sub-page: Text Composition -->

### Widget System & Output Surfaces

Controls, interactive editors, and read-only viewers are all read/write combinations on the outer surface of the cycle, hosted in the same `_BaseComponent` / `ComponentWrapper` tree:

- **Controls (Read/Write):** Bespoke controls, schema-driven inspectors (`UITypeDrivenContainer`), and React bridges (`ReactRoot` / `useMetamodel`) read Metamodel snapshots and derived property channels (to display effective/inherited values) and write user intent back via `widgetBus.changeState(fn)`. Bidirectional UI constraints (such as editing width versus aspect ratio) are resolved upfront by writing all affected canonical fields together inside a single queued transaction — keeping the Metamodel acyclic.
- **Editors (Read/Write):** ProseMirror (`TypeStageProseMirrorContext`) reads snapshots, derived properties, and `composition@` line-break decorations while writing document edits back through `changeState(fn)`.
- **Viewers & Output Surfaces (Read-Only):** In production today, applicators target DOM/CSS — the `TypeStage` Viewer attaches to `DocumentNodesMeta` with line spans and CSS custom properties, and `MotionStage` renders actors via `StageHTML`. Because the Property Delivery Engine and Text Composition are strictly DOM/Browser-free, adding or swapping in alternative output targets (**Canvas, SVG, or PDF**) is confined to this surface without disrupting upstream state, derivation, or shaping.

<!-- Planned sub-page: UI, Components & Shell -->

## The Shell: Host, Component Bus & Distributions

`ShellController` coordinates the lifecycle around the Sans-I/O core: serializing edits in `_changeStateQueue`, running sync-first metamorphosis with async `ResourceRequirement` resolution (`FontManager`, vendored hyphenation patterns), computing `StateComparison` diffs, and dispatching updates to the `ComponentWrapper` tree under a re-entrancy lock (`_lockChangeState`). Non-model browser facts (`screen`, `viewport`, `layout`, `dpr`) enter through `EnvironmentProvider` on `environment@`, triggering an update pass via a no-op `changeState` without polluting canonical state.

In today's implementation, `TypeSpecMeta`, `DocumentNodesMeta`, `CompositionController`, and `EnvironmentProvider` are wired as DOM-less `_BaseComponent` nodes inside the same `ComponentWrapper` tree and `@`-protocol bus as the UI widgets (running in registration order during `this._ui.update()`, with `CompositionController` scheduling async work outside the synchronous pass). While the underlying core modules (Metamodel, `scope-resolution`, Runions, and composition algorithms) already run headlessly in Node without browser APIs, this `ShellController` / `_BaseComponent` glue still couples full-app orchestration to the browser host.

The same core hosts both the full authoring shell (`main-ui.mjs`) and slimmer spin-offs such as the embeddable [Stand Alone Player]({{rootPath}}docs/#stand-alone-player) (`main-player.mjs`) — a pattern intended to support custom [Distributions]({{rootPath}}docs/community/community-protocol/#distribution) built on the shared TypeRoof stack.

<!-- Planned sub-page: Distributions & Spin-Offs -->

## Why These Boundaries Matter

- **No feedback loops:** The outer cycle closes strictly on external events (`_lockChangeState` forbids synchronous state writes during an update pass). Bidirectional UX stays upstream in draft transactions, iterative typesetting stays downstream and read-only, and layout never measures the DOM to write back into state.
- **Clean serialization:** Only the Metamodel is serialized — derived cascades, `environment@` metrics, shaped glyphs, and line breaks never leak into saved documents or URLs.
- **Swappable surfaces & hosts:** DOM/Browser-free derivation and composition keep alternative renderers (Canvas, SVG, PDF) and alternative host shells (e.g. Player, custom distributions, headless Node/Worker runners) isolated from the core.
- **Independent testability:** Metamodel transitions, property derivation, and pure composition algorithms all unit-test headlessly against frozen snapshots.

## Known Architectural Debt & Active Evolution

TypeRoof is a work in progress. The main areas of architectural friction are tracked as analyses, roadmaps, and RFCs in [Planning]({{rootPath}}docs/development/planning/) to keep current documentation distinct from unimplemented work:

- **Unifying `Animanion` and `scope-resolution` into the Scope Compositor:** Merging `MotionStage`'s temporal interpolation onto `TypeStage`'s `scope-resolution` / `SyntheticValue` foundation and adding author-ordered overlays and slot routing — [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) and [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/).
- **Processed Properties System (PPS) & string-keyed bridges:** Tightening the shared contract across model fields, `REGISTERED_PROPERTIES`, runtime scope keys, and UI `PPS_MAP` factories — [PPS: Initial Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-initial-analysis/) and [Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/).
- **Implicit ordering in the Component / Protocol bus:** Replacing widget-array registration order and manual protocol-log bookkeeping with explicit, composable interfaces — [Widgets RFC 3: Composable]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/) and [Perf: Viewer Update Propagation]({{rootPath}}docs/archive/planning/performance/performance-investigation-viewer-update-propagation-260820/).
- **Single-lane `ShellController` queue & static Layout dependencies:** `_changeStateQueue` currently serializes interactive edits, animation ticks, protocol flushes, and async resource fetches on one queue, and `ApplicationModel` declares Layout session dependencies statically rather than per Layout.
- **Onboarding surface across bespoke subsystems:** Documenting and simplifying the stack so new contributors and agents can navigate it reliably — [Architecture Analysis: Agent-Friendliness]({{rootPath}}docs/archive/planning/architecture-analysis-agent-friendliness/) and the [Community Protocol]({{rootPath}}docs/community/community-protocol/).

## Further Reading

- [The TypeRoof Metamodel]({{rootPath}}docs/development/metamodel/) — Standalone deep dive into canonical authored state.
- [Runions — Conceptual Model & Contracts]({{rootPath}}docs/planning/runions/conceptual-model/) — Contract-based pluggable decisions in Property Derivation / Scope Compositor (production pattern + proposed contract testing).
- [Architectural Overview — Vision to Software]({{rootPath}}docs/planning/overview/architectural-overview/) — The Mantra & Runions conceptual framing behind this architecture.
- [Text Composition: Roadmap]({{rootPath}}docs/planning/text-composition/ROADMAP/) — Host/Algorithm contract and milestones for HarfBuzz + Knuth-Plass typesetting.
- [Live Font Changes]({{rootPath}}docs/development/live/) — Pushing live font updates from external editors into the host.
- [Community Protocol]({{rootPath}}docs/community/community-protocol/) — Onboarding, Incubation mentoring, and Distributions.
