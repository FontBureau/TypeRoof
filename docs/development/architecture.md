---
title: TypeRoof System Architecture
author: Lasse Fister
eleventyNavigation:
  parent: Developer Kit
  key: SystemArchitecture
  title: System Architecture
  order: 0
---

# {{title}}

**How TypeRoof separates user intent, canonical state, cascading/animated property derivation, and asynchronous typesetting into a one-way pipeline.**

This overview is a high-level map for new contributors, layout authors, tool/editor integrators, and distribution maintainers. It describes what runs in production today; unimplemented proposals and active roadmaps live in [Planning]({{rootPath}}docs/development/planning/).

## The End-to-End Pipeline

Data flows strictly forward from interaction to rendered output. Downstream layers read immutable snapshots and settled property maps and never write back into upstream state.

```
User Gesture / Event
      │
      ▼
┌─ Property Delivery Engine ────────────────────────┐
│ ┌───────────────────────────────────────────────┐ │
│ │ 1. UI Controls & Interaction Controllers      │ │
│ └───────────────────────────────────────────────┘ │
│       │  changeState(fn)  [ShellController]       │
│       ▼                                           │
│ ┌───────────────────────────────────────────────┐ │
│ │ 2. Metamodel (Canonical Authored State)       │ │
│ └───────────────────────────────────────────────┘ │
│       │  Immutable snapshot + StateComparison     │
│       ▼                                           │
│ ┌───────────────────────────────────────────────┐ │
│ │ 3. Processed Properties & Derivation          │ │
│ │    (TypeStage scopes / MotionStage Animanion) │ │
│ └───────────────────────────────────────────────┘ │
└───────────────────────────────────────────────────┘
      │  Settled maps (@-protocol channels)
      ▼
┌───────────────────────────────────────────────────┐
│ 4. Composition Controller & Renderers             │
│    (HarfBuzz + Knuth-Plass → DOM/CSS today;       │
│     open to Canvas / SVG / PDF)                   │
└───────────────────────────────────────────────────┘
```

Think of Layers 1–3 as a **property delivery engine** for Layer 4: they turn user gestures and authored state into settled, immutable property maps (alongside the document and actor structure), so compositors and renderers only have to consume the result.

Spanning all four layers is the **Runtime Spine**: `ShellController` owns the mutation queue, Sans-I/O resource loading, and diff dispatch, while the `ComponentWrapper` tree and `@`-protocol handlers connect controls, derivation scopes, and renderers.

## The Layers at a Glance

### 1. UI Controls & Interaction Controllers

Bidirectional UI constraints (such as editing width versus aspect ratio) are questions of user intent, not cycles in the data model. Controls resolve that intent upfront by writing all affected canonical fields together inside a single queued `widgetBus.changeState(fn)` transaction. The same `_BaseComponent` tree hosts bespoke controls, schema-driven inspectors (`UITypeDrivenContainer`), ProseMirror's editing input, and React bridges (`ReactRoot` / `useMetamodel`).

<!-- Planned sub-page: UI, Components & Host Spine -->

### 2. The Metamodel (Canonical Authored State)

The Metamodel is the single source of truth for authored application and document state (`ApplicationModel`, with the active Layout mounted dynamically). It enforces a strict forward DAG (`topologicalSortKahn`), runtime-validated types, `ForeignKey` relational integrity, single-pass `CoherenceFunction` invariants, structural sharing, and plain-object/JSON serialization. Its core is Sans-I/O: synchronous on the common path, yielding declarative `ResourceRequirement`s when external assets (such as fonts or hyphenation patterns) must be loaded.

See: [The TypeRoof Metamodel]({{rootPath}}docs/development/metamodel/) (also usable as a standalone state architecture).

### 3. Processed Properties & Derivation

Sitting between immutable Metamodel snapshots and the renderers, this layer delivers resolved properties by evaluating hierarchical inheritance, context-dependent computations ([Runions]({{rootPath}}docs/planning/runions/conceptual-model/)), and derived layout or animation values. It does so without mutating canonical state or measuring the DOM. Two generations currently coexist in production:

- **Scope Resolution & `SyntheticValue`** (`TypeStage`, `Ramp`, `TypeToolsGrid`): resolves context-dependent `SyntheticValue` graphs per scope via `topologicalSortKahn` over `CascadingMap` inheritance, with explicit `TOMBSTONE` withholding. Properties are delivered through a shared style channel (`typeSpecProperties@`) and a DOM-free document-node geometry channel (`DocumentNodesMeta` / `nodeProperties@`). Coupled Runion equations — such as column width and gutter — are solved atomically inside a single `SyntheticValue`, with their outputs exposed as properties to downstream computations.
- **`Animanion`** (`MotionStage`, `Videoproof`): the older generation, evaluating time-based `keyMoments` interpolation at `t` (`animationProperties@`) using manual `dependencyDepth` lookups and an inheritance predicate. Unifying it onto the newer scope-resolution engine is planned (see [Compositor: Roadmap 2]({{rootPath}}docs/planning/compositor/roadmap-2/)).

<!-- Planned sub-page: Processed Properties & Derivation -->

### 4. Composition Controller & Renderers

Expensive, iterative, or global algorithms — HarfBuzz text shaping and Knuth-Plass line breaking — run downstream of settled immutable state in `CompositionController`. Logical paragraphs are composed asynchronously per dirty paragraph against predicted geometry (never DOM measurement), discarding stale in-flight work via immutable object identity (`===`) and publishing results on `composition@`.

In production today, applicators target DOM/CSS: the `TypeStage` Viewer attaches to `DocumentNodesMeta` with line spans and CSS custom properties, ProseMirror applies the same `composition@` payloads as decorations, and `MotionStage` renders actors via `StageHTML`. Because the meta and composition layers are strictly DOM-free, adding or swapping in alternative output targets (**Canvas, SVG, or PDF**) — or moving pure composition algorithms to Web Workers — is confined to Layer 4 without disrupting Layers 1–3.

<!-- Planned sub-page: Text Composition & Renderers -->

## Runtime Spine: Host, Component Bus & Distributions

`ShellController` coordinates the lifecycle around the Sans-I/O core: serializing edits in `_changeStateQueue`, running sync-first metamorphosis with async `ResourceRequirement` resolution (`FontManager`, vendored hyphenation patterns), computing `StateComparison` diffs, and dispatching updates to the `ComponentWrapper` tree under a re-entrancy lock. Non-model browser facts (`screen`, `viewport`, `layout`, `dpr`) enter through `EnvironmentProvider` on `environment@` without polluting canonical state.

The same core hosts both the full authoring shell (`main-ui.mjs`) and slimmer spin-offs such as the embeddable [Stand Alone Player]({{rootPath}}docs/#stand-alone-player) (`main-player.mjs`) — a pattern intended to support custom [Distributions]({{rootPath}}docs/community/community-protocol/#distribution) built on the shared TypeRoof stack.

<!-- Planned sub-page: Distributions & Spin-Offs -->

## Why These Boundaries Matter

- **No feedback loops:** Bidirectional UX stays upstream in draft transactions, iterative typesetting stays downstream and read-only, and layout never measures the DOM to write back into state.
- **Clean serialization:** Only Layer 2 (the Metamodel) is serialized — derived cascades, environment metrics, shaped glyphs, and line breaks never leak into saved documents or URLs.
- **Swappable surfaces & hosts:** DOM-free meta/composition layers keep alternative renderers (Canvas, SVG, PDF) and alternative host shells (e.g. Player, custom distributions) isolated from the core.
- **Independent testability:** Metamodel transitions, property derivation, and pure composition algorithms all unit-test headlessly against frozen snapshots.

## Known Architectural Debt & Active Evolution

TypeRoof is a work in progress. The main areas of architectural friction are tracked as analyses, roadmaps, and RFCs in [Planning]({{rootPath}}docs/development/planning/) to keep current documentation distinct from unimplemented work:

- **Unifying `Animanion` and `scope-resolution` (the Compositor):** Merging `MotionStage`'s temporal interpolation onto `TypeStage`'s `scope-resolution` / `SyntheticValue` foundation — [Compositor: Roadmap 2]({{rootPath}}docs/planning/compositor/roadmap-2/).
- **Processed Properties System (PPS) & string-keyed bridges:** Tightening the shared contract across model fields, `REGISTERED_PROPERTIES`, runtime scope keys, and UI `PPS_MAP` factories — [PPS: Initial Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-initial-analysis/) and [Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/).
- **Implicit ordering in the Component / Protocol bus:** Replacing widget-array registration order and manual protocol-log bookkeeping with explicit, composable interfaces — [Widgets RFC 3: Composable]({{rootPath}}docs/planning/design-analysis-composable-widget-system/) and [Perf: Viewer Update Propagation]({{rootPath}}docs/planning/performance-investigation-viewer-update-propagation-260820/).
- **Single-lane `ShellController` queue & static Layout dependencies:** `_changeStateQueue` currently serializes interactive edits, animation ticks, protocol flushes, and async resource fetches on one queue, and `ApplicationModel` declares Layout session dependencies statically rather than per Layout.
- **Onboarding surface across bespoke subsystems:** Documenting and simplifying the stack so new contributors and agents can navigate it reliably — [Architecture Analysis: Agent-Friendliness]({{rootPath}}docs/planning/architecture-analysis-agent-friendliness/) and the [Community Protocol]({{rootPath}}docs/community/community-protocol/).

## Further Reading

- [The TypeRoof Metamodel]({{rootPath}}docs/development/metamodel/) — Standalone deep dive into Layer 2.
- [Runions — Conceptual Model & Contracts]({{rootPath}}docs/planning/runions/conceptual-model/) — Contract-based pluggable decisions in Layer 3 (production pattern + proposed contract testing).
- [Architectural Overview — Vision to Software]({{rootPath}}docs/planning/overview/architectural-overview/) — The Mantra & Runions conceptual framing behind this pipeline.
- [Text Composition: Roadmap]({{rootPath}}docs/planning/text-composition/ROADMAP/) — Host/Algorithm contract and milestones for HarfBuzz + Knuth-Plass typesetting.
- [Live Font Changes]({{rootPath}}docs/development/live/) — Pushing live font updates from external editors into the host.
- [Community Protocol]({{rootPath}}docs/community/community-protocol/) — Onboarding, Incubation mentoring, and Distributions.
