---
title: 'Compositor — Holistic Plan (Overlays, Language Packs & Shared Actors)'
eleventyNavigation:
  parent: Planning
  key: compositor-holistic-plan
  title: 'Compositor: Holistic Plan'
  order: 12
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-11-27
---

# {{title}}

*One composable scope-overlay primitive unifying Language Packs, Typeface Packs, Dark-Mode Themes, Print/Screen Media, Proofing Lenses, and Reusable Shared Actors.*

> **Status:** Target architectural design (November 2026). Builds on
> [Compositor: Roadmap]({{rootPath}}docs/planning/compositor/roadmap/) and
> [Compositor: Roadmap 2]({{rootPath}}docs/planning/compositor/roadmap-2/).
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
  or switch language packs cleanly mid-document without duplicating editorial
  `TypeSpec` subtrees per language.

### 2.2 Author-Ordered Scope Overlays & Purpose/Slot Routing (ScopeCompositor)

The ScopeCompositor complements structural `TypeSpec` paths with **composable,
purpose-providing scope overlays** layered in `CascadingMap` (full Stage 3
specification in [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/)):

- **Author-defined layer order (no CSS specificity):** Every scope's
  `CompositorConfig` carries an **ordered list of `PackBinding`s stored in the
  Metamodel** (reorderable in the UI, serialized with the document, diffed via
  `StateComparison`). Each `PackBinding` resolves a `PackRef` or `InlinePack`
  (plus optional per-property `exportRules` specifying
  `applyMode: 'direct' | 'export-only' | 'both'` and `exportAs`) into
  labeled `CascadingMap` layer(s), so inspectors can explain *exactly* which
  layer supplied every resolved property.
- **Explicit attachment & normal inheritance (no automatic child re-injection):**
  An overlay injects a `CascadingMap` layer *only at the scope where it is
  attached* (for example, `PackRef('de')` on the document root, and
  `PackRef('ar')` on an Arabic blockquote or inline `StylePatch` — where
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
  containers (`ColorValue`, `AxisLocationsValue`, `Margins`) inherit as units.
- **`boundaryMode` (`'open' | 'sealed'`) + local-first `purposeChain` / `propagateAs` / `withholdPurposes`:**
  - Ordinary properties (`languageTag`, `direction`, `horizontalLayout`,
    `leading`, `textCompositionAlgorithm`, `markStyleLinks`) inherit directly
    through `CascadingMap` by `PropertyKey<T>` — do **not** wrap them in
    redundant purpose aliases.
  - **`boundaryMode`** controls the inbound inheritance wall: `'open'`
    (default) allows normal `CascadingMap` inheritance *plus* explicit slots;
    `'sealed'` (reusable actors) blocks automatic inheritance so only explicit
    property slots and effective `purposeInlets` (auto-discovered lazily via
    `WeakMap` from unbound child slots and merged with explicit inlet overrides
    or blocks) cross the wall.
  - Every property resolves **local-first**: local value → `purposeChain` lookup
    across the composed `CascadingMap` (or normal inheritance for unlisted
    properties in `'open'` scopes) → `DEMARCATION_FALLBACK` →
    `PropertyKey.defaultValue`.
  - Use **`purposeChain`**, **`propagateAs`** (emitting into
    `DEMARCATION_INHERITANCE` so a scope never clobbers itself), and
    **`withholdPurposes`** (emitting `TOMBSTONE` into `DEMARCATION_INHERITANCE`)
    strictly for:
    1. **Multi-role disambiguation** when multiple semantic roles share the
       same `ValueType<T>` (`font:"heading"` vs. `font:"body"`,
       `color:"foreground"` vs. `color:"accent"`, or propagating settled
       metrics as `metrics:"host-reference"` / `length:"available-width"`).
    2. **Encapsulation boundaries** on reusable `'sealed'` actors (local values
       stay encapsulated and travel with the bundle; slots pull from
       ancestor/overlay scopes via deterministic first-match `purposeChain`).
- **Zero-config identity guarantee:** When no `CompositorConfig` routing or
  extra overlays are declared, a scope resolves as a single-parent
  `CascadingMap` with `'open'` default inheritance — preserving 100% of current
  `TypeStage` and `MotionStage` behavior.

```
Example author-ordered overlay stack at an attachment boundary
(highest precedence first; unchanged overlays are NOT re-injected on children):
  1. Local TypeSpec / StylePatch     (document author's explicit overrides)
  2. Attached Proofing / QA Pack     (optional top-of-stack overlay)
  3. Language Pack (e.g. PackRef('de') at root, PackRef('ar') on Arabic block)
  4. Typeface Pack                   (font binary, axis defaults, potentials)
  5. Theme / Polarity Pack           (palette, light/dark polarity)
  6. Output Medium Pack              (screen / print / projection)
  7. Enclosing Document Node scope   (parent overrides, available-width, host-reference)
  8. Schema Defaults                 (PropertyKey.defaultValue)
```

Because the author controls the order, they decide how overlaps resolve:
- For a Latin font-comparison specimen, place **Typeface Pack** above **Language Pack**.
- For a bilingual German/Arabic publication, place **Language Pack** above the
  default **Typeface Pack** so Arabic blocks switch cleanly to an Arabic font.
- For a QA pass, attach a **Proofing Lens** Pack at the top of the root overlay
  stack (or toggle it off non-destructively) without editing a single `TypeSpec`.

*(In `TypeStage`, note the two-channel boundary: `PackBinding` overlays attach
to `TypeSpec` scopes or inline `StylePatch` scopes — preserving
`PatchedScopeProperties` (`createPatched`) and its `CONTAINING_FONT_SIZE`
merge basis on inline patches — and meet per-node geometry such as
`length:"available-width"` and enclosing `metrics:"host-reference"` in the
`DocumentNodesMeta` node-channel cascade.)*

### 2.3 Domain Packs (`SimplePack` + `CompositePack`) & Actors as `Shell + ownPack`

Packs do **not** reuse `TypeSpecModel`'s recursive `children` tree, nor do
containers try to manage an unbounded per-property polymorphic map (which
would break `CoherenceFunction`s and `ForeignKey`/`ValueLink` pairs). Instead,
the unit of reuse and extensibility is a **coarse-grained, sparse Domain Pack**
built with the Metamodel's existing `createDynamicModel` / `availablePackTypes`
pattern:

- **Structure stays in one tree:** The document's `TypeSpecModel` tree +
  relative `nodeSpecToTypeSpec` paths own structural roles (`heading`,
  `blockquote`, `paragraph`).
- **Sparse Domain Packs preserve Metamodel invariants:** Every domain ships a
  flat, sparse (`OrEmpty` / unset-transparent) Pack struct — e.g.,
  `TypographyPack` (extracted from `TypeSpecModel`'s flat property mixins,
  without `children`, `noStyler`, or `excludeFromFallback`), `SVGStylePack`,
  `LayerContainerPack`, or a plugin's `ParticlePhysicsPack` — keeping its own
  `CoherenceFunction`s (`sanitizeAxes`), `ForeignKey`/`ValueLink`s, generator,
  and UI panel intact. Packs can also carry flat `markStyleLinks` /
  `intentStyleLinks` maps (so `em` binds to italic in Latin and overline/weight
  in Arabic) and optional named purpose exports (e.g., `font:"body"`,
  `font:"heading"`, `font:"mono"`).
- **Composition mirrors `StylePatchModel` (`Simple` + `Composite`):** Just as
  `StylePatchModel` pairs `SimpleStylePatchModel` with `CompositeStylePatchModel`
  (cycle-safe recursive resolution, missing-key tolerant, raw entries merged
  before `SyntheticValue` settlement), a Pack is either:
  - **`SimplePack`:** A dynamic struct instance from `availablePackTypes`
    (pure domain properties — typography, SVG, plugin domain, etc. — keeping
    purpose-routing metadata on the `PackBinding` that attaches it).
  - **`CompositePack`:** An ordered list of `PackBinding` items (reusing the
    exact same `PackBindingModel` as `CompositorConfigModel.overlays`:
    `PackRef | InlinePack` + per-property `exportRules`), ordered
    **highest-precedence first** (matching `CompositorConfigModel.overlays` and
    `CascadingMap`), composed as raw layers (`de = [de-deltas, Latn]`,
    `de-AT = [de-AT-deltas, de]`, `ar = [ar-deltas, Arab]`, or preset stacks
    like `[dark-grad, AmstelvarA2, de, Latn]`), so deltas feed directly into
    base Runions before a single `resolveSyntheticProperties` pass.
  *(Note: keep layer-order direction explicit in the UI and docs, since legacy
  `CompositeStylePatch` ordered base → override whereas both
  `CompositorConfigModel.overlays` and `CompositePack` order highest-precedence
  first. Long term, `SimpleStylePatch` / `CompositeStylePatch` can converge
  with `SimplePack` / `CompositePack` — reversing legacy `CompositeStylePatch`
  lists via a Stage 0 schema migration, since an inline StylePatch is simply a
  sparse inline-typography Pack bound via `markStyleLinks` / `intentStyleLinks`
  — avoiding two parallel "patch vs. pack" concepts in the UI.)*
- **Actor = Structural Shell + `ownPack` (+ optional `contextPacks`):**
  Instead of flattening every child property mixin onto container structs (the
  root cause of `LayerActorModel` / `TypeSettingKeyMomentModel` bloat today):
  - Most leaf actors become thin generic wrappers around a single **`ownPack`**
    (whose sparse fields still inherit when unset — distinct from
    `CompositorConfig`'s `boundaryMode: 'sealed'` boundary wall) plus a renderer.
  - Containers like `Layer` hold only a small fixed **`ownPack`**
    (`LayerContainerPack`: geometry, transform, 3D/perspective, `backgroundColor`)
    plus an open **`contextPacks`** / overlay list where authors attach any
    core or plugin Pack (guided by the Packs/slots consumed by the Layer's
    children), either statically or per `KeyMoment`. Adding a new plugin actor
    never bloats `Layer`'s struct or UI.

## 3. Six Capabilities Unlocked by the Same Primitive

The strongest signal that author-ordered scope overlays + `purposeChain` is
the right abstraction is that six distinct TypeRoof goals collapse into the
exact same mechanism:

### 3.1 Multilingual Language Packs & Optical Harmonization

- A **Language Pack** is authored as a flat `SimplePack` or `CompositePack`
  (reusing `TypeSpecModel`'s flat property mixins + `CompositorConfig`, no
  parallel property schema). Ordinary properties (`languageTag`, `direction`,
  `horizontalLayout`, `leading`, `textCompositionAlgorithm`, `markStyleLinks`)
  inherit directly via `CascadingMap`; named purpose exports are kept strictly
  to multi-role disambiguation (e.g., `font` purposes `"body"`, `"heading"`,
  `"mono"`).
- `de` is a `CompositePack` `[de-deltas, Latn]` overriding only its deltas
  (`lang: "de"`, German column Runion tuning); `en` composes `[en-deltas, Latn]`;
  `ar` composes `[ar-deltas, Arab]` with RTL direction, Arabic font, Arabic `em`
  `StylePatch` links, and Arabic justification Runions.
- **Side-by-side multilingual documents & harmonization:** When an Arabic
  blockquote (or inline styled span) sits inside a German article, the German
  block `propagateAs`-exports its settled metrics as `metrics:"host-reference"`.
  The Arabic node's `TypeSpec` or `StylePatch` attaches `PackRef('ar')` (whose
  `LanguageTagModel` emits HTML `lang="ar"` as the styler-owned source of
  truth) while still reading `metrics:"host-reference"` and
  `length:"available-width"` from its German parent; a **Font Harmonization
  Runion** (`SyntheticValue`) consumes both and computes a harmonized
  `fontSize` / `leading`.

### 3.2 Typeface Packs & Side-by-Side "Super-Proof"

- A Typeface Pack bundles a font with its optical defaults, `avar2` axis
  ranges, and justification potentials.
- Two panes sharing the exact same live document, editorial `TypeSpec`s, and
  Language Pack can attach different Typeface Packs (`AmstelvarA2` vs.
  `RobotoDelta`, or font `v1` vs. `v2`) for live side-by-side comparison.
- Specimen layouts like `TypeToolsGrid` and `Ramp` participate in the exact
  same model: each grid cell evaluates as a lightweight child scope over the
  root (so derived axes like `autoOPSZ`, `GRAD`, and Runions resolve per cell
  rather than via ad-hoc map cloning), and the whole Grid or Ramp can be
  dropped as a slot-bound Actor into a Super-Proof, `TypeStage`, or
  `MotionStage` (e.g., animating a 3rd axis across a 2D specimen matrix).

### 3.3 Theme / Polarity Packs (with Dark-Mode Optical `GRAD`)

- A Theme Pack exports `"foreground"`, `"background"`, `"accent"`, and
  `"polarity"` (`light` / `dark`).
- A Runion reads `polarity:"polarity"` + `font:"body"` and applies variable-font `GRAD`
  (or weight) optical compensation automatically across all headings, body
  text, and embedded actors — without duplicating `TypeSpec`s for dark mode.

### 3.4 Output Medium Packs (Screen, Print / PDF, Projection)

- Swapping the Medium Pack overlay changes color space / ink-safe palettes,
  page-margin geometry, leading/grade tightness, and link treatment without
  duplicating document structure or language setups.

### 3.5 Reusable Shared Actors & Plugin-Extensible Layers (Cross-Stage & Cross-Distribution)

- Because an actor splits into **Structural Shell + `ownPack`**, most leaf
  actors are thin generic wrappers over a sparse Domain Pack + renderer, and
  generic containers like `Layer` stay slim (`LayerContainerPack` + attached
  `contextPacks`) instead of accumulating every child actor's properties.
- At its boundary, a reusable actor sets `boundaryMode: 'sealed'` so its
  internal choreography and ratios stay encapsulated, while declaring explicit
  property slots (`font:"display"`, `color:"accent"`, `time:"playback-time"`) and letting
  unbound child slots surface automatically via lazy `WeakMap`-cached
  `purposeInlets` (overridable or blockable per instance).
- Dropping the same serialized actor bundle into a German dark-mode `TypeStage`
  article or an English light-mode `MotionStage` scene binds its slots
  automatically to the active overlays at that insertion point, while users
  can still inspect and rebind any slot per instance — and 3rd-party plugin
  actors can ship their own Pack type without modifying `Layer` or `MotionStage`.

### 3.6 Proofing Lenses & Accessibility Overlays

- Non-destructive top-of-stack overlays for type-designer QA (narrow-column
  justification stress lens, missing-glyph highlight) or reader needs
  (`large-print`, `high-contrast`, `reduced-motion` freezing `"playback-time"`).

## 4. Unified Default, Fallback & Demand-Driven Resolution

Retiring PPS and `defaults.mjs`'s synthetic primal-draft hack gives one clear,
non-ambiguous lookup order that works for both inheriting and non-inheriting
properties (`x`, `y`, `backgroundColor`, `relativeFontSize`):

```
1. Local value (explicitly set or demand-evaluated local SyntheticValue)
2. Purpose / inheritance lookup (for a declared slot: first hit along
   purposeChain across the composed CascadingMap; for an unlisted property
   in an 'open' scope: normal CascadingMap inheritance when
   PropertyKey.inherit === true, respecting TOMBSTONE / withholdPurposes and
   author-defined overlay order; skipped for unlisted properties in 'sealed')
3. Producer-side fallback (DEMARCATION_FALLBACK — scope-local, non-inheritable,
   survives optional-synthetic pruning)
4. Schema default (PropertyKey.defaultValue — single source of truth)
```

Non-inheriting properties skip Step 2 cleanly and land on Step 3 or Step 4,
eliminating consumer-side `getDefault` hacks and duplicated `getDefaults`
implementations.

### 4.1 Deep Demand-Driven Evaluation, Inspection API & Explicit Absence (`NO_VALUE`)

To let Domain Packs bundle rich derived Runions (optical harmonization,
dark-mode `GRAD`, print margins) without paying a performance tax on scopes
that shadow or never read them — **even across arbitrary ancestor depth** (for
example, a `SyntheticValue` three scopes up re-exported via `propagateAs` /
`DEMARCATION_INHERITANCE`):

- **Direct layer walk on `CascadingMap.get/has`:** Point lookups walk layers
  directly ($O(\text{layers})$, zero allocation) rather than eagerly building
  an `_indexCache` across all keys of all layers on the first `get()`.
- **Deep lazy, memoized `SyntheticValue` evaluation:** Each scope stores its
  plain entries, unevaluated `SyntheticValue`s, and a per-scope `_synthCache`
  (`RESOLVED(value) | ABSENT`). Calling `scope.get(key)` walks overlays and
  ancestors on demand and evaluates + memoizes **only** the winning
  `SyntheticValue` and its transitive dependencies in the scope that owns it.
  Shadowed or unread Runions anywhere in the ancestor chain never execute;
  multi-output Runions (`_geometry`, `_runion`) still compute once per scope;
  sibling reads hit the ancestor's cache in $O(1)$. Runtime in-progress cycle
  tracking catches dependency cycles on read, and a cheap structural
  key-presence check (zero synthetic evaluation) validates missing required
  dependencies (`UnresolvableDependenciesError`) in dev/test builds while
  `get()` throws on missing required deps at runtime.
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
    `purposeChain` hits/misses, shadowed layers, blocks) for the Inspector UI.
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
   consumer (`getAxesLocations`, `actorApplyCssProperties`, prefix-based
   `inheritancePolicyGen`) forces every key in the scope. Stage 2 eliminates
   these via `SubScope<T>`, `PropertyKey.inherit` metadata, and removing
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
   layers are labeled, ship a Provenance Inspector ("which layer / Pack /
   ancestor supplied this resolved value, and which lower layers were shadowed?")
   at the same time overlays land so precedence never becomes as opaque as CSS.
3. **Keep `boundaryMode: 'sealed'` at encapsulation boundaries:** Normal
   `TypeSpec` children stay `'open'` and use ordinary `CascadingMap`
   inheritance (with optional explicit slots); `'sealed'` acts as the inbound
   encapsulation wall of reusable actors.
4. **Pure declarative routing in `CompositorConfig`:** Routing, overlay order
   (`PackBindingModel`), `boundaryMode`, `propertyRules` (`purposeChain`,
   `propagateAs`), `purposeInlets`, and `withholdPurposes` are serializable
   Metamodel data. Never serialize arbitrary JS transform closures — keep math
   in Runions (`SyntheticValue`) or existing `AxesMath` models.
5. **Script-aware font resolution:** When a Language Pack changes script (e.g.
   `Latn` → `Arab`), either the author places the Language Pack above the
   Typeface Pack, or Typeface Packs export script-qualified purposes
   (e.g., `font:"body:Latn"`, `font:"body:Arab"`).
6. **Validate with vertical slices before generalizing:** Prove each new layer
   capability on one real use case (first `MotionStage` parity, then one
   Language Pack pair `de`/`ar`, then one shared actor across two hosts).
7. **Schema versioning, forward-porting & automated drift detection:** Every
   serialized payload (full states, `#from-hash:` URLs, standalone Packs, and
   portable Actor bundles) uses a versioned envelope (`{ format, schemaVersion,
   data }`), treating legacy unversioned payloads as `v0`. Pure sequential
   JSON → JSON migrators (`v0 → v1 → … → CURRENT`) run *before* Metamodel
   instantiation (never keeping historical Metamodel classes alive), failing
   fast when `schemaVersion > CURRENT`. A CI **Metamodel schema-snapshot
   test** diffs static struct metadata to classify additive vs. breaking schema
   changes automatically, backed by frozen per-version fixtures deserialized
   with strict unknown-key rejection.

## Related Documents

- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) — Staged progression from today's codebase to this plan.
- [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) — Stage 1 Step 3 specification for `getPropertyValue`, cold/hot classification, and `LAST_T`.
- [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/) — Stage 3 implementation specification for typed `PurposeKey<T>`, `boundaryMode`, `PackBindingModel`, `CompositorConfigModel`, `DEMARCATION_INHERITANCE`, and `scope.explain()`.
- [Compositor: Roadmap 2]({{rootPath}}docs/planning/compositor/roadmap-2/) & [Compositor: Roadmap]({{rootPath}}docs/planning/compositor/roadmap/) — Prior Compositor roadmaps (`hot/cold` partitioning, `SubScope<T>`, `ValueSpace`).
- [Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/) — Runion contracts and shared contract tests.
- [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/DEMARCATION_FALLBACK/) — Producer-side scope-local fallbacks.
- [PPS: Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/) — PPS diagnosis and retirement directions.
- [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/) — Subsystem maturity across TypeRoof.
