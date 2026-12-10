---
title: 'Widget System — Assessment & Polish Starting Points'
eleventyNavigation:
  parent: Planning
  key: widgets-polish-discussion
  title: 'Widgets: Polish Discussion'
  order: 32.5
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-12-03
---

# {{title}}

*Starting-point notes on what already works well in TypeRoof's bespoke widget system, where demand-driven growth introduced structural friction, and the three highest-leverage cuts for polishing it without a rewrite.*

> **Status:** Discussion note / starting point (December 2026). Companion to
> [Widgets RFC 3: Composable]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/),
> [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/), and
> [Perf: Update Propagation (2026-11)]({{rootPath}}docs/planning/performance/performance-investigation-viewer-update-propagation-261126/).

---

## Executive Take

For a framework-free widget system built demand-driven from scratch, TypeRoof's
core primitives (`ComponentWrapper`, `widgetBus`, relative `rootPath`,
`zones`, `activationTest`, unidirectional `StateComparison` dispatch) are
coherent. Most of the current friction is not a flaw
in the core model — it comes from stretching the UI widget tree into roles it
was not originally designed for (service orchestration, per-text-run DOM
reconciliation, and untyped positional configuration).

---

## The Good

1. **`ComponentWrapper` / `widgetBus` isolation boundary:**
   Widgets do not know their absolute position in the model tree or the DOM.
   Relative `rootPath`, `external -> internal` dependency remapping,
   `insertElement` with automatic teardown on `destroy()`, and `zones` keep
   individual controls reusable and free of global state.
2. **Strict unidirectional data flow under `_lockChangeState`:**
   Updates propagate top-down from immutable `StateComparison` diffs; writes
   queue strictly through `widgetBus.changeState(fn)`. No two-way binding loops
   or DOM-measurement feedback loops.
3. **Declarative `activationTest` + lazy `_provisionWidgets` lifecycle:**
   Panes, editors, viewers, and stylers mount and unmount cleanly on model
   state (e.g. `documentRendererMode`) without imperative visibility juggling.
4. **Type-driven UI generation (`UITypeDrivenContainer`):**
   Delivers real DRY for flat Metamodel structs — adding a typed model field
   yields a working control without manual wiring.
5. **Genuine framework-agnosticism:**
   Plain DOM controls, ProseMirror (`TypeStageProseMirrorContext`), React
   islands (`ReactRoot`), and DOM-less controllers coexist on the same bus.
   The November 2026 update-propagation optimization pass also demonstrated
   that the core runtime is fast once hot-path leaks are closed.

---

## The Bad (Structural Friction)

1. **The widget tree does two fundamentally different jobs:**
   DOM-less derivation and service controllers (`TypeSpecMeta`,
   `StylePatchSourcesMeta`, `DocumentNodesMeta`, `CompositionController`,
   `EnvironmentProvider`) sit inside the same `ComponentWrapper` tree and
   `update()` pass as checkboxes and panels.
   - Creates **implicit widget-array ordering** hazards (e.g.
     `DocumentNodesMeta` must precede `UIDocumentViewer` and
     `TypeStageProseMirrorContext` in `TypeStageController` to avoid one-cycle
     lag).
   - Forces layout controllers to call `.resetUpdatedLog()` manually on every
     `@`-protocol handler in both `update()` and `initialUpdate()`.
   - Keeps `ShellController` orchestration coupled to the browser host despite
     DOM-free core engines.
2. **Positional tuple definitions (`[settings, deps, WidgetClass, ...args]`) do not scale:**
   Large layouts (such as `TypeStageController`) accumulate hundreds of lines
   of anonymous nested arrays whose arguments are identified solely by index
   comments (`true, // dragEntries`, `undefined, // baseClass`). This gives
   zero static checkability and makes constructor refactors brittle.
3. **No middle ground between full-auto and full-manual:**
   `_defineGenericWidgets` assumes a flat 1:1 `field -> widget` list. Needing
   sections, separators, conditional visibility, or N:1 / 1:N controls drops
   straight back to full manual tuples (diagnosed in
   [Widgets RFC 3: Composable]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/)).
4. **Stringly-typed bindings and split update semantics:**
   Dependency mappings are unchecked string pairs, and
   `UPDATE_STRATEGY_COMPARE` containers ignore wrapper `dependencyMapping` for
   dispatch while still relying on it for `activationTest` and Stage-1
   relevance filtering.
5. **PPS / `type-driven-ui` conflation:**
   `type-driven-ui-basics.mjs` couples widget instantiation (`getArgumentConfig`,
   `require(...)`, `baseResolvers`) tightly to `ProcessedPropertiesSystemRecord`
   and `REGISTERED_PROPERTIES` string prefixes.

---

## The Ugly (Sharp Edges & Unfinished Seams)

1. **`HANDLE_CHANGED_AS_NEW` and dynamic path mutation:**
   Moving nested items in dynamic collections breaks widgets that captured
   paths at construction time or hold `@`-protocol registrations.
   `HANDLE_CHANGED_AS_NEW` papers over this via destroy+rebuild, which breaks
   input focus in forms and defeats internal renderer caches.
2. **`basics/component.mjs` size and untyped JS (~2,080 LOC):**
   Protocol handlers, wrapper path resolution, caches, Stage-1 relevance
   filtering, static containers, and dynamic list/map containers all live in
   one untyped file with several open `FIXME`s — in contrast to the strict-TS
   modular layout achieved in `lib/js/metamodel/`.
3. **Zone-map cloning boilerplate & mixed generations:**
   Repeated `new Map([...zones, ["main", container]])` overrides and side-by-side
   use of older `Collapsible` (taking a pre-created DOM element) with newer
   `CollapsibleContainer` (taking nested widget definitions).
4. **Half-finished `ReactRoot` bridge (`react-integration.jsx`):**
   Duplicates `absPathDependencies` outside `ComponentWrapper`, breaks on
   `updateRootPath`, and leaves protocol handler reads and embedding TypeRoof
   components inside React as `TODO`s.
5. **Per-node wrapper proliferation in large documents:**
   A Wikipedia-sized article creates ~11,400 `ComponentWrapper`s (~6,200
   containers, ~1,868 document attachments). Even after November 2026's
   optimizations, waking all attachments on an origin `typeSpec` edit costs
   ~136 ms before CSS writes.

---

## Three High-Leverage Polish Cuts (Starting Points)

Rather than a ground-up rewrite, three focused cuts address the root causes
above and align directly with [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/):

### 1. Separate the Data/Derivation Pipeline from the UI Widget Tree
Pull DOM-less derivation and service nodes (`TypeSpecMeta`,
`DocumentNodesMeta`, `CompositionController`, `EnvironmentProvider`, and the
upcoming Scope Compositor) out of the UI `widgets` array into an explicit
two-phase / DAG pipeline: **Data Pipeline / Compositor** settles first, **UI &
Renderers** update second.
- Eliminates sibling-order lag bugs and per-layout `resetUpdatedLog()`
  boilerplate.
- Unblocks the headless / multi-tree `ShellController` boundary described in
  [System Architecture]({{rootPath}}docs/development/architecture/).
- Scheduled as [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/)
  Stage 5 step 1 (explicit ordered list with `dependsOn` checks, plus a hot
  frame lane); until then the explicit widget order stays.

### 2. Tighten the Widget Contract Before Building a Recipe DSL
- Replace variadic positional `...widgetArgs` with an explicit options/config
  convention and migrate `basics/component.mjs` to strict TypeScript (split
  into focused modules, following `lib/js/metamodel/`).
- Adopt a lightweight typed-binding declaration (`static INTERFACE` from
  [Widgets RFC 3]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/))
  so bindings are checkable and discoverable.
- Decouple `type-driven-ui` from PPS string prefixes once typed
  `PropertyKey<T>` lands in Compositor Stage 2.

### 3. Define What the Widget System Is *Not* For
The widget system shines for panels, inspectors, editors, and coarse stage
controllers. Using `ComponentWrapper` per text-run / inline span inside
`UIDocumentViewer` fights the abstraction at high node counts. Pairing central
CSS per `typeSpec` / `stylePatch` with thinner renderer-owned DOM
reconciliation for high-cardinality document nodes lets the widget system stay
clean at its natural granularity.

---

## Related Documents

- [System Architecture]({{rootPath}}docs/development/architecture/)
- [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/)
- [Widgets RFC 3: Composable]({{rootPath}}docs/planning/widgets/design-analysis-composable-widget-system/)
- [PPS: Second Analysis (Fable-5.1)]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/)
- [Perf: Update Propagation (2026-11)]({{rootPath}}docs/planning/performance/performance-investigation-viewer-update-propagation-261126/)
- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/)
