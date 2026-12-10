---
title: 'Runions — Conceptual Model & Contracts'
eleventyNavigation:
  parent: Planning
  key: runions-conceptual-model
  title: 'Runions: Conceptual Model'
  order: 45.5
agent-created: true
---

# {{title}}

*A contract-based, pluggable mechanism for context-dependent typographic decisions.*

> **Status:** Conceptual & planning document grounded in the current `TypeStage`
> implementation (November 2026). The runtime pattern described below already
> runs in production (`HorizontalLayoutAlgorithmModel`, `LeadingAlgorithmModel`,
> `ColumnGutterAlgorithmModel`, `scope-resolution.mjs`); the formalized
> contracts and shared contract test suites in Sections 4–5 are the proposed
> next steps.

## 1. Core Thesis: Contract Over Algorithm

A **Runion** (*Run of Text* + *Onion*) is a pluggable decision boundary in
TypeRoof's Property Derivation stage (evolving toward the Scope Compositor). It defines **what resolved
properties must be delivered** for a typographic decision, while leaving
**how they are obtained** interchangeable.

Crucially, **manual configuration is not a bypass or fallback around an
automatic system — it is a first-class implementation of the same Runion
contract**:

- `ManualHorizontalLayoutModel` and `HorizontalLayoutRunionModel` both
  implement the horizontal-layout contract (`layout/width`,
  `layout/columnWidth`, `layout/paddingInlineStart`,
  `layout/paddingInlineEnd`, `layout/columnGap`, plus the child handoff
  `layout/availableWidth ← layout/columnWidth`).
- `ManualLeadingModel` and `AutoLinearLeadingModel` both implement the
  leading contract (`layout/leading/line-height-em`).
- `ConstantColumnGutterModel` and `LinearColumnGutterModel` implement a
  nested gutter contract inside the horizontal-layout Runion.

Downstream consumers — other Runions, `CompositionController`, and output
renderers — consume only the delivered properties. They never need to know
whether a value came from manual input, inheritance, a closed-form solver, or
a future optimization algorithm.

## 2. Conceptual Model & The Mantra

The onion metaphor captures how a run of text acquires its effective
properties from layered context. Conceptually this follows the TypeRoof
Mantra:

> Language → Script → Portal → Distance → Size → Typeface → Columns → Justification → …

In software, this is not a hardcoded global pipeline of fixed property
categories. It emerges from:

1. A **hierarchical `TypeSpec` tree** (plus style patches) where any node can
   configure properties or select Runion implementations.
2. A **document-node tree** (`DocumentNodesMeta`) where geometric budgets
   (`layout/availableWidth`) flow from parent container to child container.
3. **Context-dependent computations** resolved per scope in topological order.

## 3. How Runions Work in Production Today

### 3.1 Configuration vs. Execution (Two-Channel Split)

In `TypeStage`, configuration and execution intentionally live in two
separate channels:

- **Configuration (Metamodel → style channel `typeSpecProperties@`):**
  Runion parameters are authored in Metamodel structs selected via
  `createDynamicModel` (`_AbstractDynamicStructModel`), e.g.
  `HorizontalLayoutAlgorithmModel` or `LeadingAlgorithmModel`. Style
  generators (`properties-generators.mjs`) project those configuration values
  into the `TypeSpec` scope so they participate in `CascadingMap` inheritance.
- **Execution (document-node channel `nodeProperties@`):**
  Geometry-dependent Runions execute per document node in
  `node-properties-generators.mjs` (`horizontalLayoutNodePropertiesGen`,
  `leadingNodePropertiesGen`), because `layout/availableWidth` belongs to a
  specific document node, not to a shared `TypeSpec`.

Both manual and calculated implementations execute via `SyntheticValue` —
even `manualHorizontalLayoutGen` yields a `SyntheticValue` (`layout/_geometry`)
because manual values may use font-relative units (`em`, `en`, `baseEm`,
`baseEn`) or remain unset (degrading to fill `availableWidth`).

### 3.2 Per-Scope Dynamic Dependency Resolution

Unlike the Metamodel's static, per-class dependency graph (`createClass`),
Property Derivation builds a dependency graph **per scope** from the raw values and
`SyntheticValue`s yielded by that scope's active generators, and evaluates it
with `topologicalSortKahn` (`LocalScopeProperties.resolveSyntheticProperties`
in `scope-resolution.mjs`):

- Dependencies resolve against both local properties and ancestor scopes via
  `CascadingMap`.
- **Optional dependencies (`{ optional: true }`):** allow synthetics to drop
  cleanly when a contextual input is absent (e.g. an axis unsupported by the
  active font, or a layout without a seeded `availableWidth`) instead of
  crashing the scope build.
- **Consumption policies (`TOMBSTONE` + `DEMARCATION_INHERITANCE`):** when a
  node executes a horizontal layout, `horizontalLayoutConsumptionPolicyGen`
  tombstones the raw inputs and internal markers (`layout/_runion`,
  `layout/_geometry`) so descendants do not re-run the parent's column spec;
  instead, the parent re-routes its settled `layout/columnWidth` into
  `layout/availableWidth` for children.
- **Runion chaining:** outputs of one Runion feed directly into downstream
  Runions in the same scope — e.g. `horizontalLayoutNodePropertiesGen` →
  `layout/columnWidth` → `leadingNodePropertiesGen` →
  `layout/leading/line-height-em` → `blockMargins` (`lineHeight` unit).

### 3.3 Coupled Decisions

When typographic parameters are mutually dependent — such as column width and
column gutter in `calculateHorizontalRunion`
(`horizontal-layout-runion.mjs`), where `n * line + (n - 1) * gap(line) = W`
— splitting them into separate graph nodes would create a cycle.

The rule is simple:

> **Encapsulate coupled decisions inside a single `SyntheticValue`, solve
> them atomically, and fan out the resulting properties as ordinary outputs.**

From the surrounding scope graph's perspective, `layout/_runion` (and
`layout/_geometry`) is a single acyclic node producing a coherent bundle of
outputs (`pullFrom(...)`).

## 4. Explicit Runion Contracts

Today these contracts are upheld by convention and inline comments
(`// SHAPE CONTRACT: ...`). Making them explicit per Runion slot gives us
reliable interchangeability as more implementations and cultures are added:

1. **Configuration & Degradation Contract:**
   - Authored via a Metamodel struct under `createDynamicModel`.
   - Defines exact semantics for omitted, defaulted, and incomplete
     configurations (e.g. an incomplete Runion config degrades cleanly to
     fill rather than collapsing downstream leading/margins).
2. **Output Contract (the interoperability boundary):**
   - Fixes exact output property keys, types, units (e.g. `pt` for `layout/*`
     geometry, unitless ratio for `layout/leading/line-height-em`), and
     mandatory vs. optional availability.
   - All implementations of the same Runion slot must match these semantics
     identically so downstream consumers stay implementation-agnostic.
3. **Dependency & Inheritance Contract:**
   - Declares required vs. optional upstream inputs and which inputs are
     consumed (`TOMBSTONE`) vs. transformed (`DEMARCATION_INHERITANCE`) for
     descendants.
   - Must never rely on incidental generator order outside declared
     `SyntheticValue` dependencies.
4. **Atomicity & Determinism:**
   - Coupled outputs are produced together from one calculation; partial
     updates mixing old and new results are forbidden.
   - Pure and deterministic for a given `(config, scope, environment)` tuple —
     no hidden mutable state, no DOM measurement, no Metamodel write-backs.
5. **Target Independence (Non-Goal: Target Branching):**
   - Runions deliver **physical/typographic facts**, not renderer-specific
     output. Translating `pt` geometry or `adjustmentStep` into CSS, Canvas,
     SVG, or PDF belongs strictly to renderer applicators. Physical medium
     differences (e.g. portal size, DPI) enter as `environment@` inputs, not
     as renderer-target switches inside Runions.

## 5. Actionable Next Steps (and What Is Not Needed)

### Worth Implementing

- **Shared Contract Test Suites:** Parameterize behavioral tests across all
  implementations of each Runion slot (e.g. running the same contract suite
  over both `ManualHorizontalLayoutModel` and `HorizontalLayoutRunionModel`,
  and over `ManualLeadingModel` and `AutoLinearLeadingModel`) to verify:
  - identical output keys, types, and unit semantics;
  - graceful degradation when optional context (such as `availableWidth`) or
    config fields are missing;
  - `TOMBSTONE` consumption and `DEMARCATION_INHERITANCE` child handoffs;
  - downstream chaining (columns → leading → block margins) and cycle
    rejection.
- **Consistent Naming:** Treat the *slot* (e.g. Horizontal Layout, Leading)
  as the Runion and Manual / Calculated / Auto-Linear as interchangeable
  implementations, rather than reserving the word "Runion" only for the
  automatic variant.
- **PPS Alignment:** Coordinate explicit Runion output contracts with the
  Processed Properties System cleanup tracked in
  [PPS: Initial Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-initial-analysis/)
  and [Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/).

### Not Needed

- **No new runtime `RunionContract` framework:** `createDynamicModel`,
  `SyntheticValue`, `CascadingMap`, and `topologicalSortKahn` already
  express the mechanism cleanly. Contract enforcement belongs in shared
  behavioral tests and clean PPS definitions, not in another runtime layer.
- **No nondeterministic Runions:** Even future generative/stochastic layouts
  should accept an explicit seed in config so recomputation, caching, and
  `StateComparison` remain reproducible.

## Related Documents

- [TypeRoof System Architecture]({{rootPath}}docs/development/architecture/) — Where Property Derivation (Scope Compositor) sits in the Property Delivery Engine.
- [Architectural Overview — Vision to Software]({{rootPath}}docs/planning/overview/architectural-overview/) — Original Mantra & Runions framing.
- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) — Planned unification of `TypeStage` scope resolution with `MotionStage` `Animanion`.
- [Column Layout Report]({{rootPath}}docs/archive/planning/columns/REPORT/) — Derivation and proofs for `horizontal-layout-runion.mjs`.
