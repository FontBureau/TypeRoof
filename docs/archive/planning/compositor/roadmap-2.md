---
title: 'Compositor — Staged Execution Roadmap (2026-11)'
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-11-19
---

# {{title}}

> **Superseded for execution order:** [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/)
> is the authoritative staged plan (unifying `MotionStage`/`Animanion` onto
> `scope-resolution` in Stage 1 *before* retiring PPS in Stage 2). This document
> remains useful for background rationale and Stage 6 deferred Rust/WASM
> wire-contract notes.

## Context & Evolution Since `roadmap.md` (2026-07)

This document builds on [`roadmap.md`]({{rootPath}}docs/archive/planning/compositor/roadmap/) (written 2026-07, with its
2026-07-20 addendum on runions, discrete steps, and hot/cold partitioning) and
incorporates four major developments between July and November 2026:

1. **Significant `type-stage` evolution.** `type-stage` has already
   battle-tested much of the static ("cold") half of the Compositor in
   production: `scope-resolution.mjs` (`CascadingMap([local, inherited,
   defaults])`, `TOMBSTONE`, `DEMARCATION_PROPERTY`, `DEMARCATION_INHERITANCE`),
   runion-style generators (`leadingGen`, `manualHorizontalLayoutRunion`),
   `nodeProperties` channels, and text-composition potentials. Meanwhile,
   `motion-stage` (`animation-animanion.mjs`, `DependentValue`) still runs on
   the older parallel ancestor.
2. **Diagnosis of the Processed Properties System (PPS).** Two independent
   analyses in [`pps-system/`]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/)
   identified why PPS is painful to extend:
   - Generators flatten nested structs into ad-hoc path strings in one module,
     while UI `get*PPSMap` factories guess and reconstruct those strings in
     another — with no shared contract between them.
   - `getFromRegistry` / `isInheritingPropertyFn` split keys on the first `/`,
     causing registry misses and silent `{ inherit: true }` fallbacks for
     re-rooted nested keys.
   - `prefix` is overloaded across three concerns: registry namespace, runtime
     path base, and read-strategy flag.
3. **Metamodel hardened and 8× faster (`optimize/metamodel`, 2026-11).**
   TypeRoof's Metamodel (`lib/js/metamodel`) now has a 30-test behavioral suite,
   a pure-Node SHA-256 verification/benchmark harness (`scripts/bench-metamodel.mjs`),
   V8 fast properties across all model classes (`%HasFastProperties === true`),
   8.00× faster overall performance (50×–160× on deep edits and no-op proxy
   drafts, 8×–12.5× on `StateComparison`, 66%–99.7% less heap), and a flat V8
   CPU profile (GC at 3.7%). Cold invalidation via `StateComparison` is fast
   enough to drive the Compositor comfortably in pure JS/TS.
4. **Community Protocol & Ecosystem Framing (`docs/community/`).**
   TypeRoof's Metamodel is intended to serve as the shared state and
   serialization contract across autonomous distributions — and the Compositor
   sits directly on top of it so reusable animated actors and stage documents
   can travel cleanly across distributions.

---

## Product Goal: Why Unify `type-stage` and `motion-stage`

The primary driver is **not** architectural elegance for its own sake — it is
making TypeRoof genuinely useful for typographers and motion designers:

1. **Reusable libraries of animated actors.**
   An actor carries two kinds of properties (from [`roadmap.md`]({{rootPath}}docs/archive/planning/compositor/roadmap/)):
   - **Eigen-properties:** intrinsic to the actor itself (its timing curve,
     choreography, relative weight swing, internal proportions) — fixed to the
     actor regardless of where it is placed.
   - **Slots (with `purposeChain`):** open channels bound from the host
     environment (e.g., `font ← ["display-font", "heading-font", "body-font"]`,
     `color ← ["accent", "foreground"]`, `t ← ["playback-time"]`).

   Dropping a reusable actor into any document or distribution adapts it to the
   host's typography, palette, and timeline while preserving its own craft.
   Because routing is data, users can inspect and rewire slots per instance.

2. **Bidirectional `type-stage` ↔ `motion-stage` composition.**
   - **Animation inside `type-stage`:** embed animated actors (kinetic variable
     specimens, animated pull-quotes, interactive proofs) inside long-form
     documents; their slots inherit surrounding TypeSpec properties while their
     hot `t`-subgraph animates without disturbing cold layout.
   - **`type-stage` documents inside `motion-stage`:** place rich multi-column,
     hyphenated, justified `type-stage` text blocks onto a timeline as actors;
     continuous properties lerp per frame while discrete properties (e.g.
     `columnCount`, algorithm choices) hold-and-step cleanly.

3. **Distributable actor packages.**
   Reusable actors become pure serialized Metamodel bundles (eigen values +
   `CompositorConfig` slot declarations + keyMoments) that any distribution
   sharing the Metamodel + Compositor core can load, edit, and run.

---

## Key Architectural Decisions

### 1. `CompositorConfig` lives in TypeRoof's Metamodel — split cleanly from static schema

Keep two layers distinct so simple actors stay zero-boilerplate while custom
routing gets full Metamodel power:

- **Static property schema (code-level definition):** property value type
  (`number`, `ColorValue`, `AxisLocationsValue`), default value,
  discrete-vs-continuous output policy, and runion function. Fixed at type
  definition time, providing compile-time TypeScript safety.
- **Instance routing & inheritance config (`CompositorConfig` Metamodel struct):**
  per-actor / per-node / per-layout overrides (`eigen` vs. `slot`,
  `purposeChain`, `propagate` / re-export purpose name, `inheritAsUnit` /
  partial override, frame-sync bindings). Because it is normal Metamodel state:
  - Routing is user-editable via generic Metamodel-driven UI widgets.
  - Routing serializes and round-trips inside documents and actor packages.
  - `ForeignKey` and `CoherenceFunction` enforce invariants (e.g. an `eigen`
    property cannot declare a non-empty `purposeChain`).
  - `StateComparison` automatically tells the Compositor which subtrees need
    re-resolution when a routing binding changes.

### 2. Typed `CascadingMap` + extensible `PropertyKey<T>` tokens (replacing untyped string maps)

`type-stage` already replaced copy-merged Maps with `CascadingMap`
(`lib/js/components/cascading-map.mjs` — read-only labeled layers like
`["local", ...]`, `["parent", ...]`, `["defaults", ...]`), but keys are still
untyped strings (`Map<string, unknown>`).

Rather than a single closed TypeScript `interface` (which breaks down across
autonomous distributions), the Compositor upgrades `CascadingMap` with
**typed `PropertyKey<T>` tokens** plus `SubScope<T>` containers:

```ts
export interface PropertyKey<T> {
    readonly id: string;            // canonical namespaced id, e.g. "typeroof/fontSize"
    readonly defaultValue?: T;
    readonly inherit: boolean;
    readonly discrete: boolean;
    readonly __type?: T;            // phantom TS type only
}

const FONT_SIZE = defineProperty<number>("typeroof/fontSize", { inherit: true, discrete: false });
const COLOR     = defineProperty<SubScope<ColorValue>>("typeroof/color", { inherit: true, discrete: false });

const size = scope.get(FONT_SIZE);  // inferred: number | undefined
const col  = scope.get(COLOR);      // inferred: SubScope<ColorValue> | undefined
```

Why this pattern fits TypeRoof:
- **Open & distribution-friendly:** any distribution or actor library can
  declare its own `PropertyKey<MyType>` tokens and store/read them in the same
  `CascadingMap` with full compile-time typing — no central interface to edit.
- **Kills PPS string-splitting:** the token *is* both the lookup key and the
  static metadata handle (default, inherit, discrete, UI hints), eliminating
  `getFromRegistry`'s fragile split on `/`.
- **Clean serialization bridge to Metamodel:** `PropertyKey<T>` tokens are
  *runtime* descriptors registered under their stable string `id` (e.g.
  `"typeroof/fontSize"`). They never get serialized directly as JS objects:
  - **Source values** live in normal Metamodel fields (`NumberModel`,
    `ColorModel`, `OrderedMapModel`, `DynamicStructModel`) and serialize via
    Metamodel's existing JSON serialization as always.
  - **Routing config (`CompositorConfig`)** references properties and purposes
    by their stable string `id` (validated via `ForeignKey` / registry against
    the registered `PropertyKey` table), so `CompositorConfig` serializes as
    plain Metamodel strings/enums/lists and round-trips cleanly across sessions
    and distributions.
  - **Resolved `CascadingMap` / `SubScope<T>` values** are *derived runtime
    output* of the Compositor — recomputed from Metamodel state, never
    serialized into the document.

### 3. Stay in TypeScript/JavaScript; keep Rust/WASM as a future wire-contract path

- Build the unified Compositor in strict TypeScript first (per `roadmap.md`'s
  hot/cold partition: only the small `t`-reachable subgraph runs per frame;
  everything else is change-driven via `StateComparison`).
- Keep declarative metadata declarative (`min`/`max`, `defaultValue`,
  `ForeignKey`, `Fallback`, `CompositorConfig`) and `CoherenceFunction`s pure
  and named, so a future mid-term JS ↔ Rust bridge can extract a canonical
  **Schema IR** from Metamodel definitions plus a compact `StateComparison`
  patch protocol without a big-bang rewrite.

### 4. Keep Metamodel naming aligned with the codebase

Keep **`TypeRoof's Metamodel` (TRM)**, `draft`, and `metamorphose` /
`metamorphoseGen` rather than introducing phantom renames (`Typecaster` /
`cast`) in docs while code uses `metamodel` / `metamorphose`. Focus effort on
shipping useful tooling and clear Developer Kit documentation.

---

## Staged Execution Roadmap

Each stage ships concrete value behind behavioral and SHA-256 parity tests,
avoiding big-bang rewrites.

### Stage 0 — Land Completed Foundations *(Now, small)*

- Review and merge/port **`optimize/metamodel`** (8 isolated optimization
  commits + 30 behavioral tests + `scripts/bench-metamodel.mjs`; see
  [`2026-11-19-optimize-metamodel.md`]({{rootPath}}docs/archive/agentic-artefacts/thoughts/plan/2026-11-19-optimize-metamodel/)).
- Publish the **Developer Kit overview for TypeRoof's Metamodel** using actual
  codebase terminology (`metamodel`, `draft`, `metamorphose`) to eliminate the
  bus-factor risk.
- *(Optional quick fixes from PPS Second Analysis)* Apply the two small,
  low-risk bug fixes while `type-stage` still uses PPS:
  - **H:** fix nested-key lookup in `getFromRegistry` /
    `isInheritingPropertyFn` (eliminates silent `{ inherit: true }` bugs).
  - **I:** remove dead stubs (`_PPS_ENTRY_MARKER`, unused `parentPPSRecord`
    branches, debug noise).

### Stage 1 — Audit Current Reality vs. `roadmap.md` *(1 short research pass)*

Because `type-stage` evolved extensively after `roadmap.md` was written in July:

- Inventory what already works in `type-stage` (`scope-resolution.mjs`,
  `CascadingMap`, `nodeProperties`, `properties-generators.mjs`, runions,
  `TOMBSTONE` / `DEMARCATION_*`).
- Inventory what still lives in `motion-stage` (`animation-animanion.mjs`,
  `DependentValue`, keyMoments, local `t` transforms) and `type-tools-grid`.
- Produce a crisp delta spec: which primitives can be lifted directly from
  `type-stage`, which gaps remain for `motion-stage` and routing, and what the
  exact minimal public surface of `lib/js/compositor` should be.

### Stage 2 — Build the Minimal Unified Compositor Core (`lib/js/compositor`)

Build `lib/js/compositor` as a **zero-DOM, strict-TypeScript, unit-tested leaf
module** (depending only on `lib/js/metamodel`), paired with a pure-Node
benchmark and SHA-256 parity harness:

1. **Typed `CascadingMap`, `PropertyKey<T>` tokens & `SubScope<T>` containers:**
   upgrade `lib/js/components/cascading-map.mjs` to accept typed
   `PropertyKey<T>` tokens (backed by canonical string `id`s) and
   inherit-as-unit `SubScope<T>` containers (`ColorValue`,
   `AxisLocationsValue`, `Leading`, `Margins`) with explicit opt-in partial
   override.
2. **Unified runion graph:** single dependency graph unifying `SyntheticValue`,
   `DependentValue`, and arity-0 manual overrides via `topologicalSortKahn`.
3. **Cold / Hot partition & discrete-step policy:**
   - Cold subgraph: invalidated only by `StateComparison`, fully cached.
   - Hot subgraph: reachable from `t`, recomputed per frame against cold-cached
     inputs.
   - Per-output `discrete` (hold-then-step) vs. `continuous` (lerp) declaration.
4. **Routing & inheritance engine:** `eigen` vs. `slot`, deterministic
   `purposeChain` resolution, `propagate` / purpose re-export, and unified
   3-layer defaults (`local → routed/inherited → schema default`).
5. **`CompositorConfig` Metamodel model:** serializable, validated per-scope
   routing configuration with sensible zero-config defaults.

### Stage 3 — Migrate `type-stage` Onto the Unified Compositor (Retire PPS Gradually)

- Run `type-stage`'s `scope-resolution` on the Compositor's cold path, verifying
  1:1 behavioral and SHA-256 output parity against existing `type-stage`
  fixtures and tests.
- Co-locate property key-layout definitions with their runions (eliminating the
  split between `properties-generators.mjs` and `get*PPSMap` factories),
  retiring `ProcessedPropertiesSystemRecord` and the duplicated `getDefaults`
  implementations subsystem by subsystem.
- **Outcome:** `type-stage` loses PPS fragility and gains native support for
  `eigen`/`slot` routing and embedded hot `t` subgraphs.

### Stage 4 — Migrate `motion-stage` Onto the Unified Compositor (Delete `Animanion`)

- Express keyMoment interpolation and `t` transforms as regular hot runion nodes
  in the same Compositor graph.
- Replace `LocalScopeAnimanion` and `HierarchicalScopeAnimanion` with the
  Compositor + hot/cold partition, verifying frame-by-frame numerical parity on
  existing `motion-stage` timelines.
- **Outcome:** `TypeSpecnion` and `Animanion` are unified into one scope engine.

### Stage 5 — Cross-Stage Composition & Reusable Actor Libraries *(Product Payoff)*

With both stages on the same Compositor:

1. **Reusable actor library pilot:** build 2–3 concrete reusable animated actors
   with explicit `eigen` properties and `slot` `purposeChain` bindings, plus a
   Metamodel-driven **Slot / Routing Inspector UI**.
2. **Embed across stages in both directions:**
   - Drop an animated actor inside a `type-stage` document (slots inherit the
     document's typography/palette; hot `t` animates independently of cold
     layout).
   - Drop a `type-stage` text block inside a `motion-stage` scene (continuous
     properties animate smoothly; discrete properties hold-and-step).
3. **Portable actor package format:** serialize and load reusable actors as
   standalone Metamodel bundles for sharing across projects and distributions.

### Stage 6 — Deferred (Only When Earned by Real Demand)

- **Optional node-graph UI (sub-modules, actor rigging, app prototyping):**
  `type-stage` and `motion-stage` intentionally keep their fixed, domain-focused
  UIs — users should not be forced into wires for everyday editing. However,
  because the Compositor's core model is already a typed DAG (runions/scopes as
  nodes, typed `PropertyKey<T>` slots as input sockets, propagated purposes as
  output sockets, `eigen` fields as node parameters, `CompositorConfig` as
  edges, and cold/hot partitioning for live preview), a node-based editor
  (similar in spirit to Blender Geometry/Shader Nodes) can layer on top later as
  an optional view or distribution — especially useful for rigging reusable
  actors, wiring sub-modules, or visually prototyping cross-stage (`type-stage`
  ↔ `motion-stage`) apps without changing the core engine.
- **`ValueSpace` unification** (grid ↔ animation continuous/discrete design
  space exploration, video frame-rate sync — see `roadmap.md`).
- **Rust / WASM interop** (extract canonical Schema IR from Metamodel + compact
  `StateComparison` patch wire format for native/CLI/export/layout consumers,
  before ever considering porting the full runtime).
- **Standalone package extraction** (`@typeroof/metamodel`,
  `@typeroof/compositor`) once multiple real distributions actively share them.

---

## Related Documents

- [`roadmap.md`]({{rootPath}}docs/archive/planning/compositor/roadmap/) — Original Compositor concepts, routing design,
  `ValueSpace`, and 2026-07-20 runion/hot-cold addendum.
- [`pps-system/2026-09-19-initial-analysis.md`]({{rootPath}}docs/planning/pps-system/2026-09-19-initial-analysis/)
  & [`pps-system/2026-09-19-second-analysis_Fable-5.1.md`]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/)
  — Analysis of PPS pain points, generator↔ppsMap contract, and registry lookup
  bugs.
- [`2026-11-19-optimize-metamodel.md`]({{rootPath}}docs/archive/agentic-artefacts/thoughts/plan/2026-11-19-optimize-metamodel/)
  — Metamodel 8× optimization stack, benchmark harness, and V8 profile.
- [`community/community-protocol.md`]({{rootPath}}docs/community/community-protocol/)
  — Distributions, Inception/Incubation flow, and cross-distribution ecosystem.

## Signature

    model: google/gemini-4-neon
    provider: openrouter
    agent: goose v1.60.1
