---
title: 'Compositor — Holistic Plan (Overlays, Language Patches & Shared Actors)'
eleventyNavigation:
  parent: Planning
  key: compositor-holistic-plan
  title: 'Compositor: Holistic Plan'
  order: 12
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-12-04
---

# {{title}}

*One composable scope-overlay primitive unifying Language Patches, Typeface Patches, Dark-Mode Themes, Print/Screen Media, Proofing Lenses, and Reusable Shared Actors.*

> **Status:** Target architectural design (November 2026). Builds on
> [Compositor: Roadmap]({{rootPath}}docs/archive/planning/compositor/roadmap/) and
> [Compositor: Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/).
> For the step-by-step migration sequence and Stage-level implementation specs,
> see [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/),
> [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/),
> and [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/).

## 1. The Core Problem: Orthogonal Contexts vs. a Single Tree

A single document node — for example, an emphasized Arabic phrase inside a
German article rendered in dark mode for print proofing — sits at the
intersection of **multiple orthogonal contexts**:

1. **Document / editorial role:** `article → blockquote → paragraph → em`
   (structural hierarchy, margins, relative scales).
2. **Language & script culture:** `de → Latn` vs. `ar → Arab` (fonts,
   direction, hyphenation vs. kashida justification, column Runion tuning,
   cultural `em` style-linking).
3. **Typeface, theme, and output medium:** variable-font potentials, dark-mode
   optical `GRAD` compensation, screen vs. print geometry.
4. **Enclosing optical & geometric context:** parent `layout/availableWidth`
   and surrounding font metrics (for multiscript optical harmonization).

A single-parent `TypeSpec` tree cannot represent orthogonal dimensions cleanly:
trying to nest `de → latin/{h1,p}` works only for a single language unless you
duplicate roles per language (`de/h1`, `en/h1`, `ar/h1`) or bolt on symlink
edges that collide on diamond precedence.

Meanwhile, **reusable animated actors** face the exact same boundary problem:
an actor needs to keep its internal craft encapsulated while binding open
channels (font, palette, playback time `t`) from whatever host stage or
document it is dropped into.

## 2. Two Primitives Working Together

TypeRoof does **not** need a CSS-like selector/specificity engine. Two simpler,
deterministic primitives compose cleanly:

### 2.1 Relative Paths for Structural Roles (Already in Production)

`nodeSpecToTypeSpec` already supports parent-anchored relative paths
(`paragraph`, `./paragraph`, `../hr`) alongside `noStyler` shims and
`excludeFromFallback` (`lib/js/components/type-spec/paths.mjs`).

- A single `paragraph`, `blockquote`, or `heading` `nodeSpec` works across
  every branch — no need to invent `de-paragraph` vs. `ar-paragraph`.
- Relative paths excel at **structural navigation** (`container → quote → paragraph`)
  and cultural specializations when a script genuinely wants distinct role
  structure (e.g. `/ar/blockquote/paragraph`).
- What relative paths **cannot** do on their own is compose a shared
  `/latin/heading` *under* `/de` without losing `/de`'s inherited properties,
  or switch language patches cleanly mid-document without duplicating editorial
  `TypeSpec` subtrees per language.

### 2.2 Author-Ordered Scope Overlays & Purpose/Slot Routing (ScopeCompositor)

The ScopeCompositor complements structural `TypeSpec` paths with **composable,
purpose-providing scope overlays** layered in `CascadingMap` (full Stage 3
specification in [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/)):

- **Author-defined layer order (no CSS specificity):** Every scope carries
  `overlays: OverlayStackModel` — an **ordered list of `PatchBinding`s stored in
  the Metamodel** alongside its `ownProperties` (reorderable in the UI,
  serialized with the document, diffed via `StateComparison`). Each
  `PatchBinding` resolves a `PatchRef` or `InlinePatch` (plus
  `defaultApplyMode: 'direct' | 'ignore'` and optional per-property
  `exportRules` specifying `applyMode: 'direct' | 'export-only' | 'both'` and
  `asPurposes`) into labeled `CascadingMap` layer(s), so inspectors can
  explain *exactly* which layer supplied every resolved property — and generic
  central Patches can be cherry-picked/adapted at the binding site without
  modifying the Patch.
- **Explicit attachment & normal inheritance (no automatic child re-injection):**
  An overlay injects a `CascadingMap` layer *only at the scope where it is
  attached* (for example, `PatchRef('de')` on the document root, and
  `PatchRef('ar')` on an Arabic blockquote `TypeSpec` — where
  `LanguageTagModel` is the styler-owned source of truth for HTML `lang`, never
  a content-driven auto-selector). Unchanged overlays are carried downward by
  normal ancestor inheritance and are **never** re-stacked on every descendant,
  so intermediate `TypeSpec` overrides (such as a `blockquote`'s own quote font)
  are never clobbered.
- **Typed `ValueType<T>`, `PropertyKey<T>`, interned `PurposeKey<T>` & `SubScope<T>`:**
  Replace untyped string-split PPS keys with typed descriptors stored directly
  as object-identity keys in one unified `CascadingMap`. Because
  `purposeKey(VALUE_FONT, 'heading')` and `purposeKey(VALUE_COLOR, 'heading')`
  are distinct typed keys, untyped or cross-type collisions are impossible
  without string-separator parsing or forbidden characters. `SubScope<T>`
  containers (`ColorValue`, `AxisLocationsValue`, `LanguageTag`, `Margins`)
  are typed composites with named entries: `get(key)` returns one merged,
  immutable value (retiring prefix scans and `hasParentProperty()`
  null-patching). They merge **per entry** by default, matching today's
  per-channel/per-axis/per-subtag keys (a child setting only OKLCH `L`
  inherits the parent's `C`/`H`; "bold italic" keeps `wght` + `slnt`); `unit`
  merging is configurable per scope (`boundary.propertyRules[k].mergeMode`),
  per key (`PropertyKey.defaultMerge`), and per type (`ValueType.defaultMerge`).
- **`boundary: ScopeBoundaryModel` (`mode: 'open' | 'sealed'`) + local-first `slotPurposes` / `exportPurposes` / `propagation: 'eigen' | 'inherit'` / `withholdPurposes`:**
  - Ordinary properties (`languageTag`, `direction`, `horizontalLayout`,
    `leading`, `textCompositionAlgorithm`, `markStyleLinks`) inherit directly
    through `CascadingMap` by `PropertyKey<T>` — do **not** wrap them in
    redundant purpose aliases.
  - **`boundary.mode`** controls the inbound inheritance wall strictly between
    this scope (`ownLayer` from `ownProperties` + own `overlays`) and its
    parent: `'open'` (default) allows normal `CascadingMap` inheritance *plus*
    explicit slots; `'sealed'` (reusable actors / layers) blocks parent
    inheritance so only the actor's `ownProperties`, attached `overlays`,
    explicit property slots, and effective `purposePorts` (auto-discovered
    lazily via `WeakMap` from unbound child slots and merged with explicit port
    overrides or blocks) apply. Keeping `boundary: ScopeBoundaryModel` separate
    from `overlays: OverlayStackModel` lets `KeyMoment`s carry `ownProperties`
    (+ optional `overlays`) while boundary routing stays static on the Scope
    itself.
  - Every property resolves **local-first**: local value → `slotPurposes` lookup
    across the composed `CascadingMap` (or `[ownOverlays, parentOutbound]` in
    `'open'` scopes / `ownOverlays` only in `'sealed'` scopes) →
    `DEMARCATION_FALLBACK` → `PropertyKey.defaultValue`.
  - Outbound propagation is orthogonal to inbound reading: `propagation: 'eigen'`
    (and `PropertyKey.defaultPropagation: 'eigen'` for properties like
    `backgroundColor`, `x`, `y`) consumes a property locally (`TOMBSTONE` on
    `DEMARCATION_INHERITANCE`), while `propagation: 'inherit'` overrides it to
    pass down.
  - Use **`slotPurposes`**, **`exportPurposes`** (emitting into
    `DEMARCATION_INHERITANCE` so a scope never clobbers itself — and works even
    when `propagation: 'eigen'`), and **`withholdPurposes`** (emitting
    `TOMBSTONE` into `DEMARCATION_INHERITANCE`) strictly for:
    1. **Multi-role disambiguation** when multiple semantic roles share the
       same `ValueType<T>` (`font:"heading"` vs. `font:"body"`,
       `color:"foreground"` vs. `color:"accent"` / `color:"surface"`, or
       propagating settled metrics as `metrics:"host-reference"` /
       `length:"available-width"`).
    2. **Encapsulation boundaries** on reusable `'sealed'` actors (local values
       stay encapsulated and travel with the actor; slots pull from
       ancestor/overlay scopes via deterministic first-match `slotPurposes`).
- **Zero-config identity guarantee:** When `overlays` is empty and
  `scope.boundary` is at its default state (`mode: 'open'`, no rules), a scope
  resolves as a single-parent `CascadingMap` with `'open'` default inheritance
  — preserving 100% of current `TypeStage` and `MotionStage` behavior.

```
Example author-ordered overlay stack at an attachment boundary
(highest precedence first; unchanged overlays are NOT re-injected on children):
  1. Local TypeSpec / ownProperties   (document author's explicit overrides)
  2. Attached Proofing / QA Patch     (optional top-of-stack overlay)
  3. Language Patch (e.g. PatchRef('de') at root, PatchRef('ar') on Arabic block)
  4. Typeface Patch                   (font reference, axis defaults, potentials)
  5. Theme / Polarity Patch           (palette, light/dark polarity)
  6. Output Medium Patch              (screen / print / projection)
  7. Enclosing Document Node scope    (parent overrides, available-width, host-reference)
  8. Schema Defaults                  (PropertyKey.defaultValue)
```

Because the author controls the order, they decide how overlaps resolve:
- For a Latin font-comparison specimen, place **Typeface Patch** above **Language Patch**.
- For a bilingual German/Arabic publication, place **Language Patch** above the
  default **Typeface Patch** so Arabic blocks switch cleanly to an Arabic font.
- For a QA pass, attach a **Proofing Lens** Patch at the top of the root overlay
  stack (or toggle it off non-destructively) without editing a single `TypeSpec`.

*(In `TypeStage`, note the two-channel boundary: `PatchBinding` overlays attach
to `TypeSpec` scopes, while inline StyleLink patches stay in their own channel —
preserving `PatchedScopeProperties` (`createPatched`) and its
`CONTAINING_FONT_SIZE` merge basis — and meet per-node geometry such as
`length:"available-width"` and enclosing `metrics:"host-reference"` in the
`DocumentNodesMeta` node-channel cascade.)*

### 2.3 Domain Patches (`SimplePatch` + `CompositePatch`) & Actors as `Shell + ownProperties`

Patches do **not** reuse `TypeSpecModel`'s recursive `children` tree, nor do
containers try to manage an unbounded per-property polymorphic map (which
would break `CoherenceFunction`s and `ForeignKey`/`ValueLink` pairs). Instead,
TypeRoof implements **scope Patches** (`ownProperties`, `overlays`) and the
existing inline **`StylePatch`es** with the same mechanism — sparse-property
structs built with the Metamodel's `createDynamicModel` pattern, named Patches
resolved by `PatchRef` against a registry, `CompositePatch` composition, and
labeled layers for provenance — while their semantics follow from where they
attach (see the attachment-positions bullet below). Meanwhile **`Actor`** (which
includes container **`Layer`**s, since `LayerActorModel` extends
`_BaseActorModel`) is already the portable structural/visual unit (leaving the
word *Pack* free for broader ecosystem distributions bundling fonts, plugins,
actors, dictionaries, and patches):

- **Structure stays in one tree:** The document's `TypeSpecModel` tree +
  relative `nodeSpecToTypeSpec` paths own structural roles (`heading`,
  `blockquote`, `paragraph`).
- **Sparse Domain Patches preserve Metamodel invariants:** Every domain ships a
  flat, sparse (`OrEmpty` / unset-transparent) Patch struct — e.g.,
  `TypographyPatch` (extracted from `TypeSpecModel`'s flat property mixins,
  without `children`, `noStyler`, or `excludeFromFallback`),
  `SVGPresentationPatch`, `LayerContainerPatch`, or a plugin's
  `ParticlePhysicsPatch` — keeping its own `CoherenceFunction`s
  (`sanitizeAxes`), `ForeignKey`/`ValueLink`s, generator, and UI panel intact.
  Patches can also carry flat `markStyleLinks` / `intentStyleLinks` maps (so
  `em` binds to italic in Latin and overline/weight in Arabic) and optional
  named purpose exports (e.g., `font:"body"`, `font:"heading"`, `font:"mono"`).
- **`SimplePatch` + `CompositePatch` (mechanism shared with `StylePatchModel`):**
  Following `SimpleStylePatchModel` / `CompositeStylePatchModel`
  (`lib/js/components/type-spec/models.mjs`: cycle-safe recursive resolution,
  missing-key tolerant, raw entries merged before `SyntheticValue` settlement),
  a new registry (`ScopePatchesMapModel` / `scopePatchesSource`, with
  `availableScopePatchTypes`) holds named scope Patches; inline StylePatches stay
  in their existing home (`StylePatchesMapModel` / `stylePatchesSource`):
  - **`SimplePatch`:** A dynamic struct instance from `availableScopePatchTypes`
    (pure domain properties — typography, SVG, plugin domain, etc. — keeping
    purpose-routing metadata on the `PatchBinding` that attaches it).
  - **`CompositePatch`:** An ordered list of `PatchBinding` items (reusing the
    exact same `PatchBindingModel` as scope `overlays`:
    `PatchRef | InlinePatch` + `defaultApplyMode` + per-property `exportRules`),
    ordered **highest-precedence first** (matching scope `overlays` and
    `CascadingMap` — reversing legacy `CompositeStylePatch`'s base → override
    order via a schema migration (Roadmap 3 Stage 3 step 0 versioned
    envelope) so StylePatches and scope Patches share one ordering rule),
    composed as raw layers (`de = [de-deltas, Latn]`,
    `de-AT = [de-AT-deltas, de]`, `ar = [ar-deltas, Arab]`, or preset stacks
    like `[dark-grad, AmstelvarA2, de, Latn]`), so deltas feed directly into
    base Runions before a single `resolveSyntheticProperties` pass.
- **Two attachment positions, two Patch kinds (same mechanism, different semantics):**
  - **Scope Patches (`S.ownProperties`, `S.overlays`, *before* `S` settles):**
    `ownProperties` is strictly a single fixed **`SimplePatch`** (never a
    `CompositePatch` — patch composition belongs in `overlays` so `ownLayer`
    stays a single layer and Wall A has one unambiguous position), and it is
    the **exact same Domain Patch Metamodel struct** as the `SimplePatch` inside
    any overlay `PatchBinding`. `ownProperties` compiles to cascade level 1
    (`ownLayer`, local-first); `PatchBinding`s compile to cascade level 2
    (`overlayLayers[]`, below `ownLayer` and above the `sealed` wall). Scope
    Patches use the TypeSpec vocabulary (paragraph fields, `baseFontSize`, units
    without `em`) and the TypeSpec property generators.
  - **StylePatches (`markStyleLinks` / `intentStyleLinks` /
    `inlineNodesStyleLinks`, *after* `S` settles):** evaluate as a derived view
    over `S` (`PatchedScopeProperties` / `createPatched`) that overrides `S`'s
    settled properties without mutating `S`. They keep the inline vocabulary (no
    paragraph fields, no `baseFontSize`; `em` composes against `S`'s settled
    `fontSize` via `CONTAINING_FONT_SIZE`) and their own generator set
    (`STYLE_PATCH_PROPERTIES_GENERATORS`).
  - Each attachment point accepts only Patches of its own kind.
- **Actor (including `Layer`) = Structural Shell + `ownProperties` (+ `overlays` + `boundary`):**
  Instead of flattening every child property mixin onto container structs (the
  root cause of `LayerActorModel` / `TypeSettingKeyMomentModel` bloat today):
  - Most leaf actors become thin generic wrappers around a single fixed
    **`ownProperties`** (`SimplePatch`, whose sparse fields still inherit when
    unset — distinct from `scope.boundary.mode: 'sealed'`) plus a renderer.
  - Containers like `Layer` (`LayerActorModel` is itself an `Actor`) hold only
    a small fixed **`ownProperties`** (`LayerContainerPatch`: geometry,
    transform, 3D/perspective, `backgroundColor`) plus the standard
    **`overlays`** (`OverlayStackModel`) where authors attach any core or
    plugin Patch (guided by the Patches/slots consumed by the Layer's
    children), either statically or per `KeyMoment`. Adding a new plugin actor
    never bloats `Layer`'s struct or UI.

## 3. Six Capabilities Unlocked by the Same Primitive

Author-ordered scope overlays + `slotPurposes` are intended to serve six
distinct TypeRoof goals with one mechanism (to be validated by the vertical
slices in §5, Feasibility Guardrails, rule 6):

### 3.1 Multilingual Language Patches & Optical Harmonization

- A **Language Patch** is authored as a flat `SimplePatch` or `CompositePatch`
  (reusing `TypeSpecModel`'s flat property mixins + `PatchBindingModel` /
  `ScopeBoundaryModel`, no parallel property schema). Ordinary properties
  (`languageTag`, `direction`,
  `horizontalLayout`, `leading`, `textCompositionAlgorithm`, `markStyleLinks`)
  inherit directly via `CascadingMap`; named purpose exports are kept strictly
  to multi-role disambiguation (e.g., `font` purposes `"body"`, `"heading"`,
  `"mono"`).
- `de` is a `CompositePatch` `[de-deltas, Latn]` overriding only its deltas
  (`lang: "de"`, German column Runion tuning); `en` composes `[en-deltas, Latn]`;
  `ar` composes `[ar-deltas, Arab]` with RTL direction, Arabic font, Arabic
  `markStyleLinks` (e.g. `em` → an Arabic emphasis StylePatch), and Arabic
  justification Runions.
- **Side-by-side multilingual documents & harmonization:** When an Arabic
  blockquote (or inline styled span) sits inside a German article, the German
  block `exportPurposes`-exports its settled metrics as `metrics:"host-reference"`.
  The Arabic node's `TypeSpec` attaches `PatchRef('ar')`
  (whose `LanguageTagModel` emits HTML `lang="ar"` as the styler-owned source
  of truth) while still reading `metrics:"host-reference"` and
  `length:"available-width"` from its German parent; a **Font Harmonization
  Runion** (`SyntheticValue`) consumes both and computes a harmonized
  `fontSize` / `leading`. (An inline Arabic span instead links an inline Arabic
  StylePatch carrying `lang`, font, and marks.)

### 3.2 Typeface Patches & Side-by-Side "Super-Proof"

- A Typeface Patch carries a font reference with its optical defaults, `avar2`
  axis ranges, and justification potentials.
- Two panes sharing the exact same live document, editorial `TypeSpec`s, and
  Language Patch can attach different Typeface Patches (`AmstelvarA2` vs.
  `RobotoDelta`, or font `v1` vs. `v2`) for live side-by-side comparison.
- Specimen layouts like `TypeToolsGrid` and `Ramp` participate in the exact
  same model: each grid cell evaluates as a lightweight child scope over the
  root (so derived axes like `autoOPSZ`, `GRAD`, and Runions resolve per cell
  rather than via ad-hoc map cloning), and the whole Grid or Ramp can be
  dropped as a slot-bound Actor into a Super-Proof, `TypeStage`, or
  `MotionStage` (e.g., animating a 3rd axis across a 2D specimen matrix).

### 3.3 Theme / Polarity Patches (with Dark-Mode Optical `GRAD`)

- A Theme Patch exports `"foreground"`, `"background"`, `"accent"`, and
  `"polarity"` (`light` / `dark`).
- A Runion reads `polarity:"polarity"` + `font:"body"` and applies variable-font `GRAD`
  (or weight) optical compensation automatically across all headings, body
  text, and embedded actors — without duplicating `TypeSpec`s for dark mode.

### 3.4 Output Medium Patches (Screen, Print / PDF, Projection)

- Swapping the Medium Patch overlay changes color space / ink-safe palettes,
  page-margin geometry, leading/grade tightness, and link treatment without
  duplicating document structure or language setups.

### 3.5 Reusable Shared Actors & Plugin-Extensible Layers (Cross-Stage & Cross-Distribution)

- Because an actor (leaf or container `Layer`) splits into **Structural Shell +
  `ownProperties`**, most leaf actors are thin generic wrappers over a sparse
  Domain Patch (`SimplePatch`) + renderer, and generic containers like `Layer`
  stay slim (`LayerContainerPatch` + attached `overlays`) instead of
  accumulating every child actor's properties.
- At its boundary, a reusable actor (or `Layer` subtree) sets
  `boundary.mode: 'sealed'` so its internal choreography and ratios stay
  encapsulated, while declaring explicit property slots (`font:"display"`,
  `color:"accent"`, `time:"playback-time"`) and letting unbound child slots
  surface automatically via lazy `WeakMap`-cached `purposePorts` (overridable
  or blockable per instance).
- Dropping the same serialized `Actor` (leaf or composite `Layer`) into a
  German dark-mode `TypeStage` article or an English light-mode `MotionStage`
  scene binds its slots automatically to the active overlays at that insertion
  point, while users can still inspect and rebind any slot per instance — and
  3rd-party plugin actors can ship their own Patch type without modifying
  `Layer` or `MotionStage`.

### 3.6 Proofing Lenses & Accessibility Overlays

- Non-destructive top-of-stack overlays for type-designer QA (narrow-column
  justification stress lens, missing-glyph highlight) or reader needs
  (`large-print`, `high-contrast`, `reduced-motion` freezing `"playback-time"`).

## 4. Unified Default, Fallback & Demand-Driven Resolution

Retiring PPS and `defaults.mjs`'s synthetic primal-draft hack gives one clear,
non-ambiguous lookup order that works for both inheriting and non-inheriting
properties (`x`, `y`, `backgroundColor`, `relativeFontSize`):

```
1. Local value (explicitly set or evaluated local SyntheticValue)
2. Purpose / inheritance lookup (for a declared slot: first hit along
   slotPurposes across [ownOverlays, parentOutbound]; for an unlisted property
   in an 'open' scope: [ownOverlays, parentOutbound] where parent 'eigen'
   properties are already tombstoned outbound; for an unlisted property in a
   'sealed' scope: ownOverlays only; skipped for 'local-only')
3. Producer-side fallback (DEMARCATION_FALLBACK — scope-local, non-inheritable,
   survives optional-synthetic pruning)
4. Schema default (PropertyKey.defaultValue — single source of truth)
```

`"eigen"` properties (such as `backgroundColor`, `x`, `y` via
`defaultPropagation: 'eigen'`, scope policies, or author `propagation: 'eigen'`)
are tombstoned outbound in `getInheritableProperties()` — so direct overlays on
the scope still apply while children never inherit them — eliminating
consumer-side `getDefault` hacks and duplicated `getDefaults` implementations.

### 4.1 Deep Demand-Driven Evaluation, Inspection API & Explicit Absence (`NO_VALUE`)

To let Domain Patches carry rich derived Runions (optical harmonization,
dark-mode `GRAD`, print margins) without paying a performance tax on scopes
that shadow or never read them — **even across arbitrary ancestor depth** (for
example, a `SyntheticValue` three scopes up re-exported via `exportPurposes` /
`DEMARCATION_INHERITANCE`):

- **Two independent dimensions — do not conflate them:**
  - **Evaluation scope (where; per `SyntheticValue` definition):**
    `evaluationScope: "defining"` (default, today's behavior — evaluates in the
    scope that yields it; descendants inherit the settled value) or
    `"consuming"` (descendants inherit the formula, which evaluates against
    each consuming scope's own inputs, e.g. `autoOPSZ` following a child's own
    `fontSize`). This changes results by design; it is an option next to
    `optional` and works with eager evaluation (Roadmap 3, Stage 2 step 6).
  - **Evaluation timing (when; engine-wide strategy):** eager settlement at
    scope construction (today, kept through Stage 2) or demand-driven on first
    read (Roadmap 3, Stage 3 step 6). Timing never changes results — Stage 0
    parity holds across the switch — only cost and which unread Runions
    execute. It is never an option on a `SyntheticValue`.
  - Scopes stay immutable snapshots replaced on change; memo caches live and
    die with the instance (no per-key change notification — hot per-frame
    values go through the hot/cold partition).
- **Direct layer walk on `CascadingMap.get/has`:** Point lookups walk layers
  directly ($O(\text{layers})$, zero allocation) rather than eagerly building
  an `_indexCache` across all keys of all layers on the first `get()`.
- **Deep lazy, memoized `SyntheticValue` evaluation (target strategy, Roadmap 3 Stage 3 step 6):** Each scope stores its
  plain entries, unevaluated `SyntheticValue`s, and a per-scope `_synthCache`
  (`RESOLVED(value) | ABSENT`). Calling `scope.get(key)` walks overlays and
  ancestors on demand and evaluates + memoizes **only** the winning
  `SyntheticValue` and its transitive dependencies in the scope that owns it.
  Shadowed or unread Runions anywhere in the ancestor chain never execute;
  multi-output Runions (`_geometry`, `_runion`) still compute once per scope;
  sibling reads hit the ancestor's cache in $O(1)$. A structural check at
  scope construction (zero synthetic evaluation, **always on** in every build,
  from Stage 2 onward) validates missing required dependencies
  (`UnresolvableDependenciesError`, `TOMBSTONE`-aware) and cycles over the
  declared dependency names; `get()` additionally throws on required
  dependencies that decline at runtime, and an in-progress set catches cycles
  through inherited `"consuming"` synthetics.
  - **Retire `localDependencies === 0` silent drop:** Legacy
    `LocalScopeProperties.resolveSyntheticProperties` (`scope-resolution.mjs`)
    dropped synthetics whose dependencies lived solely in the parent unless
    `allowParentOnlyResolution` was set. With lazy evaluation, explicit
    `NO_VALUE`, and overlay/purpose-reading Runions (such as Font Harmonization
    consuming parent `metrics:"host-reference"` + overlay `font:"body"`, or
    Dark-Mode `GRAD` consuming `polarity:"polarity"` + `font:"body"`), local
    synthetics with only ancestor/overlay dependencies **must** be allowed to
    evaluate.
- **Explicit `Scope` API — no accidental whole-scope reads:** Hot `Scope`
  instances omit implicit full-map iteration (`[Symbol.iterator]`, `entries()`,
  `values()`, `forEach()`, `size`) so consumers cannot silently defeat laziness:
  - `scope.get(key)` / `scope.has(key)` — demand-driven read of a single key.
  - `scope.declaredKeys()` — cheap, zero-evaluation structural superset of keys
    present in this scope / its overlays / its ancestors.
  - `scope.peek(key)` — **non-forcing** deep walk returning the winning layer's
    evaluation status (`'plain' | 'resolved' | 'absent' | 'unevaluated' | 'unset'`)
    and cached value if already settled, without triggering any `SyntheticValue`.
  - `scope.explain(key)` — on-demand provenance trace (layer winner,
    `slotPurposes` hits/misses, shadowed layers, blocks) for the Inspector UI.
  - `scope.materializeAll()` — intentionally loud escape hatch for tests,
    snapshots, and an Inspector *"Evaluate all"* action.
  - **Opt-in read tracking (`compositor.setReadTracking(boolean)` +
    `scope.getReadKeys()`):** Zero-cost when off (no `Set` allocation); when
    toggled on in the Inspector or profiler, records every key touched via
    `get()` / `has()` on that scope so developers can display only
    consumer-touched properties and immediately spot "hungry" consumers.
- **Retire `return null` drop semantics in favor of `NO_VALUE`:** Demarcations
  (`DEMARCATION_PROPERTY`, `DEMARCATION_INHERITANCE`, `DEMARCATION_FALLBACK`)
  remain yield-time routing channels, while runtime outcomes use explicit
  sentinels: `null` is a legitimate value when a property's `ValueType<T>`
  allows it; `TOMBSTONE` (valid only in `DEMARCATION_INHERITANCE`) withholds a
  key from descendants; and a dedicated **`NO_VALUE`** symbol returned by a
  `SyntheticValue` explicitly signals *"produced nothing — treat as absent in
  this layer and fall through to parent / `DEMARCATION_FALLBACK` / default."*

#### Eager Traps to Avoid (Required Invariants for Deep Laziness)

Deep lazy evaluation breaks silently if any of these four traps slip back in:

1. **Copying `ownProperties` in `getInheritableProperties()`:** Today
   `_resolveInheritableProperties()` (`scope-resolution.mjs`) builds
   `new Map(ownProperties)` and iterates `Array.from(ownProperties.keys())`.
   Copying a parent map when building a child scope forces *every* synthetic in
   the parent immediately. Instead, `getInheritableProperties()` must return a
   **lazy, memoized outbound projection facade** over
   `[tombstones, outboundControls, ownLayer]` (zero copy, zero iteration,
   stable object identity preserved for `StateComparison`).
2. **Generator-time `inputCascade.get()` / `hasParentProperty()` on derived keys:**
   - The legacy `hasParentProperty()` null-patching sites in
     `properties-generators.mjs` (`languageTagGen`, `blockMarginsGen`,
     `inlineMarginsGen`) exist only because `SubScope<T>` did not exist yet —
     Stage 2 `SubScope<T>` eliminates all three.
   - Generators in `node-properties-generators.mjs` may call
     `inputCascade.get()` **only** for plain configuration/algorithm selectors
     (e.g., `horizontalLayout/algorithm`, `leading/algorithm`), never for
     derived Runion outputs — any Runion depending on another derived value
     must declare it in `SyntheticValue.dependencies`. Specifically,
     `availableSizesGen` (`node-properties-generators.mjs:58`) currently calls
     `inputCascade.get()` on parent-derived `layout/width` / `layout/height`
     and must be refactored to emit a `SyntheticValue` dependency instead.
3. **Implicit whole-scope scans & prefix loops:** Any `for (const [k, v] of map)`
   consumer (`setTypographicPropertiesToSample`, `getAxesLocations`,
   `getStyleLinks`, the property listings in `processed-properties.mjs` /
   `animation-animanion.mjs` / `motion-stage.mjs`, `axes-parameters.mjs`,
   prefix-based `inheritancePolicyGen`) forces every key in the scope
   (`actorApplyCssProperties` already uses point lookups). Stage 2 eliminates
   these via `SubScope<T>`, `PropertyKey.defaultPropagation` metadata, and removing
   `[Symbol.iterator]` from `Scope`.
4. **Unmarked declining synthetics forcing `has(key)`:** If any `SyntheticValue`
   can return `NO_VALUE`, `scope.has(key)` must evaluate it to know whether to
   fall through. Type/mark declining synthetics explicitly
   (`SyntheticValue<T | typeof NO_VALUE>` / `{ mayDecline: true }`) so
   non-declining synthetics answer `has(key)` without executing, and `peek(key)`
   can accurately flag unevaluated `mayDecline` entries that might fall through.

## 5. Feasibility Guardrails

To keep this powerful without becoming an unreadable tangle:

1. **Small core purpose vocabulary + instance rebinding UI:** Standardize a
   compact core vocabulary strictly for multi-role disambiguation and actor
   slots (`"body"`, `"heading"`, `"mono"`, `"foreground"`, `"background"`,
   `"accent"`, `"polarity"`, `"playback-time"`, `"available-width"`,
   `"host-reference"` — each scoped by its `ValueType<T>`), and let authors rebind any slot explicitly per
   instance so naming drift never traps users.
2. **Mandatory Provenance Inspector alongside overlays:** Because `CascadingMap`
   layers are labeled, ship a Provenance Inspector ("which layer / Patch /
   ancestor supplied this resolved value, and which lower layers were shadowed?")
   at the same time overlays land so precedence never becomes as opaque as CSS.
3. **Keep `boundary.mode: 'sealed'` at encapsulation boundaries:** Normal
   `TypeSpec` children stay `'open'` and use ordinary `CascadingMap`
   inheritance (with optional explicit slots); `'sealed'` acts as the inbound
   encapsulation wall of reusable actors.
4. **Pure declarative routing in `overlays` + `ScopeBoundaryModel`:** Overlay
   order (`PatchBindingModel` with `defaultApplyMode` + `exportRules`),
   `boundary.mode`, `propertyRules` (`inputMode`,
   `slotPurposes`, `propagation`, `exportPurposes`), `purposePorts`, and
   `withholdPurposes` are serializable
   Metamodel data. Never serialize arbitrary JS transform closures — keep math
   in Runions (`SyntheticValue`) or existing `AxesMath` models.
5. **Script-aware font resolution:** When a Language Patch changes script (e.g.
   `Latn` → `Arab`), either the author places the Language Patch above the
   Typeface Patch, or Typeface Patches export script-qualified purposes
   (e.g., `font:"body:Latn"`, `font:"body:Arab"`).
6. **Validate with vertical slices before generalizing:** Prove each new layer
   capability on one real use case (first `MotionStage` parity, then one
   Language Patch pair `de`/`ar`, then one shared actor across two hosts).
7. **Schema versioning, forward-porting & automated drift detection:** Every
   serialized payload (full states, `#from-hash:` URLs, standalone Patches, and
   portable Actors) uses a versioned envelope (`{ format, schemaVersion,
   data }`), treating legacy unversioned payloads as `v0`. Pure sequential
   JSON → JSON migrators (`v0 → v1 → … → CURRENT`) run *before* Metamodel
   instantiation (never keeping historical Metamodel classes alive), failing
   fast when `schemaVersion > CURRENT`. A CI **Metamodel schema-snapshot
   test** diffs static struct metadata to classify additive vs. breaking schema
   changes automatically, backed by frozen per-version fixtures deserialized
   with strict unknown-key rejection. Property-id keys (routing rules,
   `propertyModes`) are the exception: unknown ids load, round-trip, and
   surface as diagnostics, so portable Actors survive missing plugins.

## Related Documents

- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) — Staged progression from today's codebase to this plan.
- [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) — Stage 1 Step 3 specification for `getPropertyValue`, cold/hot classification, and `LAST_T`.
- [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/) — Stage 3 implementation specification for typed `PurposeKey<T>`, `OverlayStackModel` / `PatchBindingModel`, `ScopeBoundaryModel` (`mode`, `purposePorts`, `propertyRules`, `withholdPurposes`), runtime resolution architecture, `DEMARCATION_INHERITANCE`, and `scope.explain()`.
- [Compositor: Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/) & [Compositor: Roadmap]({{rootPath}}docs/archive/planning/compositor/roadmap/) — Prior Compositor roadmaps (`hot/cold` partitioning, `SubScope<T>`, `ValueSpace`).
- [Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/) — Runion contracts and shared contract tests.
- [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/compositor/DEMARCATION_FALLBACK/) — Producer-side scope-local fallbacks.
- [PPS: Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/) — PPS diagnosis and retirement directions.
- [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/) — Subsystem maturity across TypeRoof.
