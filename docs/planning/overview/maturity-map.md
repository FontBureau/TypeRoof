---
title: 'Subsystem Maturity & Consolidation Map'
eleventyNavigation:
  parent: Planning
  key: maturity-map
  title: 'Subsystem Maturity Map'
  order: 45.2
agent-created: true
---

# {{title}}

*Distinguishing settled architectural form from exploratory scaffolding across TypeRoof.*

> **Status:** Living snapshot (November 2026). TypeRoof's complexity is largely
> an artifact of iteratively searching for the right form across a hard domain,
> not speculative overengineering. This map separates what has reached mature
> form from what is still consolidating — so contributors and coding agents
> build on stable foundations instead of proliferating transitional patterns.

## Tier 1 — Mature / Settled Form

### Metamodel (`lib/js/metamodel/`)

- **Why it is mature:** All 22 modules pass strict TypeScript (`strict: true`,
  `noUncheckedIndexedAccess`, 0 errors — see
  [Metamodel: Post-Typing]({{rootPath}}docs/archive/planning/metamodel/assessment-post-typing/)),
  backed by a behavioral test suite, an 8× optimization pass with V8 fast
  properties and a SHA-256 verification harness (`scripts/bench-metamodel.mjs`),
  and a clean Sans-I/O `metamorphoseGen` / `ResourceRequirement` protocol.
- **Remaining gaps (incremental, not structural):** compile-time schema
  inference for string-keyed consumers, static read/write distinction on
  `CoherenceFunction`, schema migration/versioning tooling (now scheduled in
  [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/):
  drift test in Stage 0, envelope + migrators in Stage 3 step 0), dynamic
  dependency collection on `_AbstractDynamicStructModel`
  (currently listed statically in `ApplicationModel`; addressed via
  host-registry dependencies in Roadmap 3, Stage 4), and optional standalone
  packaging
  ([Metamodel: Standalone Lib]({{rootPath}}docs/planning/metamodel/path-to-standalone/)).

## Tier 2 — Proven Core Shape, Actively Refining

### Text Composition Engine (`layouts/type-stage/text-composition/`)

- **Why the shape is proven:** All five roadmap milestones shipped (`dummy` →
  `greedy-ragged` → hyphenation via `ResourceRequirement` → `greedy-fit` →
  `knuth-plass++`), with a clean Host / Algorithm contract
  (`composition-types.ts`), HarfBuzz advance caching in font units, `avar2`
  potentials anchoring
  ([avar2 Potentials Anchoring]({{rootPath}}docs/planning/text-composition/avar2-potentials-anchoring/)),
  shared `line-attrs.ts` across Viewer and ProseMirror (`composition-plugin.ts`),
  and zero-cost OFF mode (`composition@`).
- **Still refining:** missing-glyph (`.notdef`) diagnostics and per-character
  font-fallback measurement (CJK `.notdef` width mismatch), cross-paragraph
  consistency, and Web Worker execution of pure algorithms — tracked in
  [Text Composition: Roadmap]({{rootPath}}docs/planning/text-composition/ROADMAP/).

### Scope Resolution, Runions & `DocumentNodesMeta` (`layouts/type-stage/`)

- **Why the shape is proven:** `CascadingMap([local, inherited, defaults])`,
  per-scope `topologicalSortKahn`, `SyntheticValue` (including atomic coupled
  Runions like `horizontal-layout-runion.mjs`), `DEMARCATION_PROPERTY` /
  `DEMARCATION_INHERITANCE` / `TOMBSTONE` consumption policies, and the
  DOM-free `DocumentNodesMeta` + `attachRenderer` boundary are battle-tested
  at Wikipedia-article scale.
- **Still settling:**
  - Producer-side fallbacks
    ([DEMARCATION_FALLBACK]({{rootPath}}docs/planning/compositor/DEMARCATION_FALLBACK/))
    to remove consumer-side `getDefault` hacks in the document styler.
  - Explicit Runion output contracts and shared parameterized contract tests
    ([Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/)).
  - Upgrading untyped string keys in `CascadingMap` to typed `PropertyKey<T>`
    tokens ([Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/),
    Stage 2; see also [Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/)).
  - Remaining inline-node and fresh-attach wake-up seams
    ([Inline Node Refinements: ROADMAP]({{rootPath}}docs/planning/inline-node-refinements/ROADMAP/)
    and [TypeSpec Resolution]({{rootPath}}docs/archive/planning/type-spec-resolution/2026-08-24-implementation-plan_Fable-5/)).

## Tier 3 — Transitional / Form Still Being Searched

### Processed Properties System — PPS (`registered-properties*.mjs`, `layouts/type-stage/pps-maps.mjs`, `type-driven-ui*.mjs`)

- **Current friction:** Joins three namespaces (`modelFieldName`,
  `[prefix, registryKey]`, runtime `fullKey`) across ~9 near-identical
  `get*PPSMap` factories with overloaded `prefix` semantics, swapped
  dispatcher argument orders, dead stubs (`_PPS_ENTRY_MARKER`,
  `parentPPSRecord`), and registry lookup mismatches.
  `_BaseTypeDrivenContainerComponent` handles flat 1:1 field→widget generation
  well but breaks down on 1:N / N:1 / grouped UIs.
- **Tracked in:**
  [PPS: Initial Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-initial-analysis/),
  [PPS: Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/),
  and [Widgets RFC 3: Composable]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/).

### Component System, `@`-Protocol Bus & Framework Bridges (`basics/component.mjs`, `react-integration.jsx`, `prosemirror/`)

- **Progress made:** `basics/component.mjs` has been cleanly separated from
  the legacy widget monolith
  ([Large File Investigation]({{rootPath}}docs/archive/planning/large-file-investigation-260723/)),
  and recent propagation fixes addressed major bottlenecks
  ([Perf: Update Propagation (2026-11)]({{rootPath}}docs/planning/performance/performance-investigation-viewer-update-propagation-261126/)).
- **Still transitional:**
  - Inter-component ordering across `@`-protocol producers and consumers
    relies on implicit widget-array order and per-layout `resetUpdatedLog()`
    bookkeeping.
  - Dynamic collection/map containers and `ReactRoot` (`react-integration.jsx`)
    still carry exploratory `FIXME`/`TODO` seams (protocol handler support,
    wrapper-derived dependency props, embedding TypeRoof components inside
    React).
  - ProseMirror integration retains manual sync seams (e.g. `EditorState.create`
    re-init trap handled in `composition-plugin.ts`).

### Host / `ShellController` & `FontManager` (`lib/js/shell.mjs`)

- **Current state:** Drives both the full authoring shell (`main-ui.mjs`) and
  the embeddable player (`main-player.mjs`), but still carries open structural
  seams noted in code comments:
  - Single-lane `_changeStateQueue` mixing interactive edits, animation ticks,
    rAF `environment@` protocol flushes, and slow async `ResourceRequirement`
    fetches.
  - Loose `ShellController` ↔ `_ui` contract, destructive dependency-collection
    lifecycle, hardcoded `requiredStateDependecyDrafts` across all Layouts, and
    `FontFace` cleanup / top-level error handling `TODO`s.

## Tier 4 — Predecessor / Superseded Form (Retire via Unification)

### `Animanion` & Monolithic `motion-stage.mjs` (`animation-animanion.mjs`, `layouts/motion-stage.mjs`)

- **Why it is superseded:** `Animanion` is the older parallel ancestor of
  `scope-resolution.mjs` — using manual numeric `dependencyDepth` lookups
  instead of per-scope `topologicalSortKahn`, and `isInheritingPropertyFn`
  instead of `CascadingMap` + `TOMBSTONE`. `motion-stage.mjs` (~2.9k lines)
  remains a monolithic layout file
  ([Large File Investigation]({{rootPath}}docs/archive/planning/large-file-investigation-260723/)).
- **Exit path:** Unify onto the Compositor
  ([Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/),
  Stage 1) and split `motion-stage.mjs` into a folder mirroring `type-stage/`.

## Tier 5 — Designed, Proposed, or Horizon (Not Yet Built)

### 5a. Near-Term Proposals & Active Roadmaps

- **Unified Compositor, Domain Patches & Portable Actors**
  ([Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/),
  [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/),
  [Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/),
  [Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/),
  [Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/),
  [Roadmap]({{rootPath}}docs/archive/planning/compositor/roadmap/)):
  - Unifies static cascading, `TypeToolsGrid` per-cell evaluation, and
    temporal `keyMoments` interpolation (preserving `getPropertyValue` as the
    central timeline kernel) with hot/cold partitioning, typed
    `ValueType<T>` / `PropertyKey<T>` / interned `PurposeKey<T>` tokens,
    typed `SubScope<T>` containers (merged per entry by default), and author-ordered Domain Patches
    (scope Patches `SimplePatch` / `CompositePatch` sharing the `StylePatch`
    mechanism; one reusable `PatchBindingModel` attaches Language Patches, Typeface Patches,
    Dark-Mode `GRAD` Themes, and Proofing Lenses).
  - Separates actors (leaf actors and container `Layer`s, since `Layer` is
    itself an `Actor`) into `Shell + ownProperties` (a single fixed
    `SimplePatch`, reusing the exact same Domain Patch structs as `overlays`)
    with `boundary: ScopeBoundaryModel` (`mode: 'open' | 'sealed'`,
    local-first `slotPurposes` / `propagation: 'eigen' | 'inherit'` /
    `exportPurposes` / `withholdPurposes`, two-level `WeakMap` auto-ports keyed
    by `scopePatchesSource`) for plugin actors and portable `Actor`s.
  - Ships a mandatory **Provenance Inspector UI** (`scope.explain()`) alongside
    overlays and a **schema versioning / forward-porting & CI drift-detection**
    pipeline across state files, `#from-hash:` links, standalone Patches, and
    portable Actors.
  - *Feasibility guardrails:* inject overlays only where attached (never
    re-stacking unchanged overlays on descendants), keep `slotPurposes`
    strictly for multi-role disambiguation and actor encapsulation (direct
    `PropertyKey<T>` inheritance for everything else), keep
    `overlays` + `ScopeBoundaryModel` purely declarative (no serialized JS
    closures), and validate with vertical slices (`MotionStage` parity →
    `de`/`ar` Language Patches → one shared actor across two host contexts).
- **Composable Widget System**
  ([Widgets RFC 3: Composable]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/)):
  widget-centric recipes supporting 1:1, 1:N, and N:1 field cardinalities.
- **`DEMARCATION_FALLBACK`**
  ([DEMARCATION_FALLBACK]({{rootPath}}docs/planning/compositor/DEMARCATION_FALLBACK/)):
  producer-side, scope-local, non-inheritable fallbacks.
- **Formalized Runion Contracts & Shared Contract Tests**
  ([Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/)).
- **Central CSS per `typeSpec` / `stylePatch` path**
  ([Perf: Update Propagation (2026-11)]({{rootPath}}docs/planning/performance/performance-investigation-viewer-update-propagation-261126/)).
- **Text Composition Next Capabilities**
  ([Text Composition: Roadmap]({{rootPath}}docs/planning/text-composition/ROADMAP/)):
  missing-glyph diagnostics, per-character font-fallback measurement,
  cross-paragraph consistency, inter-line harmonization, Web Worker execution.
- **Virtual Scroll for Videoproof Array v2:** bringing the pure virtual-scroll
  architecture proven in `actors/videoproof-contextual/layout.mjs` to
  `actors/videoproof-array.mjs` to support large CJK fonts without DOM bloat.
- **Built-in Contextual Templates as Serialized Data**
  ([VP-Contextual: Rewrite Plan]({{rootPath}}docs/archive/planning/videoproof-contextual/rewrite-plan/),
  Phase 10).

### 5b. Deferred / Horizon (Build When Earned)

- **Multi-Tree / Process-Decoupled Host (`ShellController`):** attaching
  independent component trees to the same immutable state stream so a reactive
  UI tree (tolerating deferred/missing fonts) never blocks on a
  correctness-first document/rendering tree (requiring hydrated fonts and full
  composition).
- **Alternative Output Targets:** Canvas, SVG, and PDF applicators on
  top of DOM-free `DocumentNodesMeta` and `CompositionController`.
- **Paging, Page Layout & Print Support:** pagination, page geometry, and
  print-ready output pipelines.
- **Grid Typography:** baseline and modular grids integrated with layout
  Runions.
- **"Super-Proof" & Cross-Stage Composition:** combining multiple proofing
  layouts (`Videoproof`, `Ramp`, `TypeToolsGrid`, `TypeStage`, `MotionStage`)
  into a single unified proof — scheduled as host/renderer + Scope Compositor work in
  [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/),
  Stage 5.
- **Justification Potentials Editor:** editable document-scoped and
  font-authoring potentials UI and storage model
  ([Text Composition: Roadmap]({{rootPath}}docs/planning/text-composition/ROADMAP/)).
- **Arabic Text Composition:** script-specific Runions and justification
  mechanisms (e.g. kashida alongside parametric axes —
  [Architectural Overview]({{rootPath}}docs/planning/overview/architectural-overview/));
  Language Patch / RTL / optical-harmonization plumbing is staged in
  [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/),
  Stage 3.
- **Ecosystem & Interop Horizon:** standalone packages
  (`@typeroof/metamodel`, `@typeroof/compositor`), Metamodel Undo/Redo
  (schema migrations pulled forward to Roadmap 3, Stage 3 step 0), optional
  node-graph editor for actor rigging, full `ValueSpace` unification, and a
  Rust/WASM Schema IR + `StateComparison` patch wire contract
  ([Compositor: Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/),
  Stage 6).

## Practical Rules for Contributors & Agents

- **Build freely on:** `lib/js/metamodel/`, `CascadingMap` / `scope-resolution`
  / `SyntheticValue`, DOM-free `DocumentNodesMeta`, and `CompositionController`'s
  Host / Algorithm contract.
- **Do not proliferate:** new `Animanion`-style `dependencyDepth` machinery,
  new copy-pasted `get*PPSMap` factories, consumer-side `getDefault` hacks,
  DOM-measurement feedback loops, or new implicit sibling-order dependencies
  between `@`-protocol components.
- **Keep new features model-first:** authoring configuration enters through the
  Metamodel; derived properties flow forward through Property Derivation (Scope
  Compositor); rendering stays isolated in Output Surfaces.
