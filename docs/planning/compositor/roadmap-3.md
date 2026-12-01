---
title: 'Compositor — Progression Roadmap (Now → Holistic Plan)'
eleventyNavigation:
  parent: Planning
  key: compositor-roadmap-3
  title: 'Compositor: Roadmap 3 (Progression)'
  order: 13
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-11-27
---

# {{title}}

*An incremental, commit-sized progression from today's codebase to [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — where every stage delivers concrete standalone value and zero-routing preserves 100% parity.*

> **Status:** Authoritative execution roadmap (November 2026). **Supersedes the
> stage ordering of [Compositor: Roadmap 2]({{rootPath}}docs/planning/compositor/roadmap-2/)**
> by **unifying `MotionStage` (`Animanion`) onto `scope-resolution` first**
> before retiring PPS or introducing overlay/slot routing, so all downstream
> cleanup and new capabilities happen once against a single typed engine.
> *(Keep `roadmap-2.md` for background rationale and Stage 6 deferred Rust/WASM
> wire-contract notes.)*

## Guiding Rules

1. **Unify before extending:** Port `Animanion` (`MotionStage` / `Videoproof`)
   onto `scope-resolution` *before* retiring PPS or adding `purposeChain` /
   overlays — never maintain or migrate two engines in parallel.
2. **Zero-routing = identical behavior (machine-verified):** With no
   `CompositorConfig` routing or extra overlays specified, every stage must
   produce bit-identical / numerically identical resolved property maps against
   a checked-in golden parity suite.
3. **Every stage leaves the codebase measurably better:** No multi-month
   "dark" rewrite branches; if work pauses after any stage, the shipped result
   is cleaner, faster, or more capable on its own.
4. **Human-reviewable commits:** Each bullet under a stage corresponds to 1–2
   small, focused commits with behavioral tests (`npm run typecheck`,
   `npm run lint`, vitest suite green).

---

## Stage 0 — Safety Net & Immediate Hygiene

**Goal:** Lock in behavioral parity across both existing derivation engines and
eliminate the lowest-hanging bugs and hacks before touching architecture.

**Commit-sized steps:**
1. **Golden parity test suite (`TypeStage` + `MotionStage` + `Videoproof` + `TypeToolsGrid` + `Ramp`):**
   - Pure-Node / headless behavioral harness capturing resolved property maps
     (and SHA-256 digests where practical) for:
     - `TypeStage` & `Ramp` fixtures (Wikipedia article scopes, manual & runion
       horizontal layout, leading, block margins, inline style links, `TOMBSTONE`).
     - `MotionStage` & `Videoproof` timelines sampled across
       `t ∈ {0, 0.25, 0.5, 0.75, 1.0}`, `LAST_T`, nested `numericProperties/t`
       remapping, and `getPropertyValuesMapForKeyMoment`.
     - `TypeToolsGrid` fixtures (root dimension sequences and per-cell resolved
       maps, including `fontSize` → `autoOPSZ` and axis range bounds).
   - Acts as the **zero-routing regression gate** for Stages 1–3.
2. **PPS quick bugfixes (from PPS Second Analysis):**
   - **Commit H:** Fix nested-key lookup in `getFromRegistry` /
     `isInheritingPropertyFn` (eliminates silent `{ inherit: true }` misses).
   - **Commit I:** Delete dead `_PPS_ENTRY_MARKER`, dead `parentPPSRecord`
     stubs, and stray debug noise.
3. **Land `DEMARCATION_FALLBACK` in `scope-resolution.mjs`:**
   - Implement producer-side, scope-local, non-inheritable fallbacks per
     [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/DEMARCATION_FALLBACK/)
     (surviving optional-synthetic pruning, never leaking to children, never
     faking configured style inputs).
   - Remove the consumer-side `getDefault` hacks for `inlineMargins/*` and
     `blockMargins/*` in `prosemirror/type-spec.typeroof.jsx`.
4. **Shared Runion contract tests (baseline):**
   - Parameterized behavioral suite running identically over
     `ManualHorizontalLayoutModel` vs. `HorizontalLayoutRunionModel` and
     `ManualLeadingModel` vs. `AutoLinearLeadingModel`
     ([Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/)).
5. **Schema versioning, forward-porting & drift detection:**
   - Wrap external serialized payloads — state files, `#from-url:` /
     `#from-hash:` URLs (`lib/js/utils/state-file.mjs`), and future Pack /
     Actor bundles — in a versioned envelope `{ format, schemaVersion, data }`
     using canonical dict-keyed JSON (`structStoreKeys: true, structAsDict:
     true`, keeping in-code `DEFAULT_STATE` presets raw). Treat unversioned
     legacy payloads as `v0`, run sequential pure JSON → JSON migrators
     `v0 → v1 → … → CURRENT` *before* `Model.createPrimalStateGen()`, and fail
     fast with a clear message when `schemaVersion > CURRENT`.
   - Add a **Metamodel schema-snapshot CI test** walking `AppModel` (`fields`,
     `foreignKeys`, `Enum` variants, dynamic-struct type keys) to classify
     changes automatically as *additive* (safe) vs. *breaking* (requires a
     `schemaVersion` bump + migrator).
   - Check in **frozen per-version historical fixtures** (`v0-typestage.json`,
     `v0-motionstage.json`, `v0-grid.json`, …) deserialized with strict
     validation: promote `strict?: boolean` onto `SerializationOptions`
     (`struct-model.ts` checks unknown struct keys) and assert no silent
     `ForeignKey.SET_NULL` drops on dynamic-struct `typeKey`s so renamed/moved
     fields or types can never silently vanish.

**Positive change shipped at Stage 0:** Real bugs fixed, consumer fallback
hacks deleted, Runion contracts pinned by tests, automated schema-drift &
forward-porting safety net in place, and a hard parity gate covering all
layouts.

---

## Stage 1 — Typed Engine Core & Port `MotionStage` (`Animanion` → `lib/js/compositor/`)

**Goal:** Convert the scope-resolution core to strict TypeScript and unify
`MotionStage` / `Videoproof` onto it — deleting `Animanion` (`DependentValue`
and manual `dependencyDepth`).

**Why first (before PPS retirement or routing):** Temporal evaluation
(`keyMoments`, `LAST_T`, nested `t` remapping, per-component `oklch` color
tracks, `getPropertyValuesMapForKeyMoment`) is the trickiest runtime mechanic. Solving
it early collapses two engines into one so Stages 2–4 only touch a single core.

**Commit-sized steps:**
1. **Lift & strictly type `CascadingMap` (`lib/js/compositor/cascading-map.ts`):**
   - Convert `cascading-map.mjs` to strict TypeScript (`strict: true`,
     `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`), keeping a thin
     re-export at the old path until imports migrate.
   - Support overloaded `get<T>(key: PropertyKey<T>): T | undefined` alongside
     legacy `get(key: string): unknown` so Stage 2 can migrate incrementally.
   - Change `get(key)` and `has(key)` to walk `_layers` directly ($O(\text{layers})$,
     zero allocation) instead of forcing `_indexCache` across all keys on the
     first point lookup (defer `_indexCache` strictly to full-map enumeration,
     cutting per-frame hot-scope and `TypeToolsGrid` per-cell overhead).
2. **Lift & strictly type `SyntheticValue` & `scope-resolution` (`lib/js/compositor/`):**
   - Convert `synthetic-values.mjs` and `scope-resolution.mjs` (plus
     demarcation symbols) to strict TypeScript under `lib/js/compositor/`.
   - Zero behavioral change; all `TypeStage` / `Ramp` / `TypeToolsGrid` tests
     and Stage 0 parity suite stay green.
3. **Temporal `keyMoments` evaluation & hot/cold partition in `lib/js/compositor/` ([Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/)):**
   - Preserve `getPropertyValue(fullDuration, isLoop, propertyData, absoluteT, propertyName)`
     verbatim in `lib/js/compositor/timeline.ts` along with `binarySearch`,
     `getKeyMomentsAnalysis`, `LAST_T` / `getLocalTs`, and
     `getPropertyValuesMapForKeyMoment`.
   - Separate KeyMoment-baked `SyntheticValue`s (resolved cold at `momentT` via
     `topologicalSortKahn`, replacing `DependentValue` + `dependencyDepth` while
     keeping exact `autoOPSZ → manual` interpolation parity) from scope-level
     Runions evaluated at `globalT`.
   - Classify each track Cold vs. Hot once per Metamodel commit (checking value
     equality across all entries, including single-`momentT` loop steps) so
     per-frame evaluation samples only Hot tracks and `t`-reachable synthetics.
   - Unit-test temporal evaluation headlessly against `Animanion` edge cases.
4. **Port `Videoproof` onto the unified compositor:**
   - Smaller consumer surface than `MotionStage`; proves `AnimationLiveProperties`
     replacement end-to-end against Stage 0 parity tests.
5. **Port `MotionStage` & remaining `Animanion` callers onto the unified compositor:**
   - Replace `LocalScopeAnimanion` / `HierarchicalScopeAnimanion` in
     `MotionStage`; verify frame-by-frame numerical parity across the Stage 0
     timeline suite.
   - Port or retire the remaining direct `Animanion` callers and re-exports:
     `actors/actors-meta.mjs`, `axes-math.mjs`,
     `ui-time-control-circle.typeroof.jsx`, `task-automations/inchworm.mjs`,
     `language-tags.typeroof.jsx`, `animation-fundamentals.mjs` (relocating
     `EasingFunctionModel` and `keyMomentBaseModelMixin` before deleting
     `animation-animanion.mjs`), and `dev-layouts/` (`example-key-moments.mjs`,
     `example-react.mjs`, `videoproof-array.mjs`).
6. **Replace `TypeToolsGrid`'s ad-hoc `_applyDimensions` with per-cell hot evaluation:**
   - Today `TypeSpecLiveProperties` only runs at the Grid root, and
     `UIGridScaffold`'s `_applyDimensions` clones the map per cell while
     hardcoding an `autoOPSZ` special case (`FIXME` in `type-tools-grid.mjs`),
     leaving other derived properties and Runions stale per cell.
   - Note that a naive `[cellDimensionValues, rootGridScope]` child overlay
     over the root's already-settled scalars would **not** re-run root-level
     `SyntheticValue`s like `autoOPSZ` (`axesLocations/opsz ← SyntheticValue(identity, [generic/fontSize])`).
     Instead, treat the Grid's active X/Y dimension target keys as **Hot
     inputs** on the root grid scope in Stage 1's hot/cold partition: all root
     `SyntheticValue`s and Runions that transitively depend on a dimension key
     (including `autoOPSZ`) automatically enter `hotDependencyOrder` and
     re-evaluate per cell against `[cellDimensionValues, coldRootMap]` (no
     per-cell Metamodel nodes or widgets), deleting the hardcoded `autoOPSZ`
     workaround and establishing a concrete bridge toward
     [Compositor: Roadmap]({{rootPath}}docs/planning/compositor/roadmap/)'s
     unified `ValueSpace` (discrete grid sampling vs. continuous `t` animation).
7. **Delete `Animanion` (`LocalScopeAnimanion`, `HierarchicalScopeAnimanion`, `DependentValue`):**
   - *(Optional adjacent cleanup)* Split monolithic `motion-stage.mjs` into a
     folder mirroring `type-stage/`
     ([Large File Investigation]({{rootPath}}docs/planning/large-file-investigation-260723/)).

**Positive change shipped at Stage 1:** One strict-TypeScript derivation engine
across the entire app; `Animanion` and manual `dependencyDepth` gone;
`MotionStage` gains `CascadingMap`, `topologicalSortKahn`, `SyntheticValue`,
and `TOMBSTONE` support; `TypeToolsGrid` cells resolve derived properties and
Runions cleanly; hot/cold partitioning cuts per-frame animation work.

---

## Stage 2 — Retire PPS, Type Property Keys & Unify Defaults

**Goal:** Eliminate untyped `Map<string, unknown>` property strings, the ~9
duplicated `get*PPSMap` factories, and the fragmented `defaults.mjs` /
`getDefaults` machinery — one property family per commit.

**Why here (after Stage 1, before Stage 3):** Only one engine's generators
exist now, and retiring PPS *before* building `purposeChain` / overlays avoids
baking fragile `/`-split string conventions into routing.

**Commit-sized steps:**
1. **Introduce `PropertyKey<T>`, `SubScope<T>`, typed `SyntheticValue` & `NO_VALUE`:**
   - `defineProperty<T>(id, { defaultValue, inherit, discrete, uiHints? })` as
     the single source of truth for property identity, typing, inheritance, and
     default value.
   - `SubScope<T>` immutable unit-inherited containers (`ColorValue`,
     `AxisLocationsValue`, `Margins`) with explicit opt-in partial override.
   - Type `SyntheticValue` so callback parameters infer directly from the
     `PropertyKey<T>` dependency tuple, and retire the overloaded `return null`
     drop-semantics (`scope-resolution.mjs`) in favor of an explicit
     **`NO_VALUE`** symbol (distinct from yield-time `DEMARCATION_*` routing
     channels and outbound `TOMBSTONE` withholding, so `null` is a normal value
     when permitted by `ValueType<T>`).
   - Because `CascadingMap` resolves both `PropertyKey<T>` (via `.id`) and
     legacy `string` keys during migration, existing callers keep working.
2. **Implement unified 4-step default & fallback resolution:**
   - `local → (if inherit: ancestor/overlay chain) → DEMARCATION_FALLBACK → PropertyKey.defaultValue`.
   - Fixes non-inheriting defaults (`x`, `y`, `backgroundColor`,
     `relativeFontSize`) cleanly without relying on a synthetic bottom-of-chain
     primal draft.
3. **Co-located key-layout + incremental migration (1 commit per property group):**
   - Pilot with **`Leading`** (already has `PATH_SPEC_AUTO_LINEAR_LEADING`),
     then migrate **`HorizontalLayout`**, **`BlockMargins`**, **`Color`**,
     **`AxesLocations`**, **`OpenTypeFeatures` / `Language`**, and
     **`Generic` / `Numeric` / `3D`**.
   - Each commit moves one family's generator + UI consumers + defaults onto
     typed `PropertyKey<T>` / `SubScope<T>` and deletes its old `PPS_MAP` /
     `getDefaults` branches, verified against Stage 0 parity tests.
     *(Note for **`Color`**: today `colorsGen` decomposes colors into flat
     `oklch` component tracks so numeric interpolation handles sparse
     component keyframes. Moving `Color` to unit-inherited `SubScope<ColorValue>`
     requires defining `ValueType<ColorValue>.interpolate` — target color space,
     polar hue direction, and partial-component keyframe semantics in
     `MotionStage`.)*
4. **Retire legacy PPS & `defaults.mjs` synthetic primal-draft hacks:**
   - Remove `ProcessedPropertiesSystemRecord`, `ProcessedPropertiesSystemMap`,
     the remaining `get*PPSMap` factory loops (including `TypeToolsGrid`'s
     `getPPSMapForModel`), and all duplicated `getDefaults` / synthetic-primal
     implementations (`type-stage/defaults.mjs`, `Ramp`'s `getTypeSpecDefaultsMap`
     usage, and `TypeToolsGrid`'s `typeToolsGridGetDefaults` /
     `_getGridPropertiesDefaultsMap`).
5. **Switch `Scope` to deep demand-driven `SyntheticValue` evaluation & remove implicit whole-scope iteration:**
   - Once prefix-scanning `for..of` loops (`getAxesLocations`, `actorApplyCssProperties`,
     prefix-based `inheritancePolicyGen`) and `hasParentProperty()` null-patching
     hacks (`languageTagGen`, `blockMarginsGen`, `inlineMarginsGen`) are gone,
     replace eager per-scope `topologicalSortKahn` evaluation with deep
     demand-driven, memoized `SyntheticValue` resolution on read:
     - Preserve cycle detection via an in-progress set and keep
       `UnresolvableDependenciesError` fail-fast via a cheap zero-eval
       structural key-presence check in dev/test builds plus runtime throw on
       `get()` (keeping `type-specnion.test.mjs`'s required-dependency tests
       green).
     - Retire `scope-resolution.mjs`'s `localDependencies === 0` drop rule so
       parent/overlay-only Runions (needed in Stage 3 for Font Harmonization
       and Dark-Mode `GRAD`) evaluate cleanly instead of being silently dropped.
   - **Avoid the outbound-copy & generator-read traps:** Rewrite
     `getInheritableProperties()` from copying `new Map(ownProperties)` into a
     **lazy, memoized outbound projection facade** over
     `[tombstones, outboundControls, ownLayer]` (zero copy, zero iteration,
     preserving object identity for `StateComparison`) so a `SyntheticValue`
     three scopes up stays unevaluated until a descendant reads it. Keep
     generator-time `inputCascade.get()` strictly limited to plain
     config/algorithm selectors (never derived Runion outputs — refactor
     `availableSizesGen` in `node-properties-generators.mjs:58` off
     `inputCascade.get()` onto a `SyntheticValue` dependency).
   - Mark declining synthetics explicitly (`SyntheticValue<T | typeof NO_VALUE>`
     / `{ mayDecline: true }`) so `has(key)` never forces non-declining
     synthetics.
   - **Opt-in reading-scope (`late`) `SyntheticValue`:** Default evaluation
     remains **defining-scope** (required for parent snapshots like
     `propagateAs` / `metrics:host-reference` and compounding rules like `em`
     `relativeFontSize` or margin subtraction). With demand-driven
     `_synthCache`, `SyntheticValue` can optionally support `evaluationScope: "reading"`
     (`late: true`) so an inherited reactive formula (`autoOPSZ`, `AxesMath`
     in pure `SimplePack`s, `AutoLinearLeading`, Dark-Mode `GRAD`) evaluates
     against the reading scope's own inputs and memoizes in `readingScope._synthCache`
     instead of re-emitting generators on every child. *(Stage 3 must account
     for `late` synthetics in child hot-key classification and `sealed`
     boundary crossings — see `purpose-slot-routing.md` Section 5.)*
   - Remove implicit `[Symbol.iterator]` / `entries()` / `values()` / `forEach()`
     / `size` from the hot `Scope` interface so consumers cannot accidentally
     defeat laziness: expose `get(key)`, `has(key)`, zero-eval
     `declaredKeys()` / `peek(key)` (deep non-forcing inspection), opt-in
     read tracking (`compositor.setReadTracking(bool)` + `scope.getReadKeys()`
     to flag hungry consumers with zero cost when disabled), and an explicit
     `materializeAll()` escape hatch for tests, snapshots, and debug tools.

**Positive change shipped at Stage 2:** End-to-end compile-time typing across
`CascadingMap` and `SyntheticValue` Runions, single-source-of-truth defaults
(including non-inheriting properties), demand-driven memoized evaluation
(unused/shadowed Runions never execute, no accidental full-scope scans),
explicit `NO_VALUE` absence semantics, and removal of the highest-friction
glue layer in the codebase.

---

## Stage 3 — Author-Ordered Overlays, Purpose/Slot Routing & Language Packs

*(Full implementation specification: [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/).)*

**Goal:** Add `CompositorConfigModel` (`PackBindingModel` overlays,
`boundaryMode: 'open' | 'sealed'`, typed `PurposeKey<T>` / `purposeChain`,
`propagateAs`, `withholdPurposes`, lazy `WeakMap` `purposeInlets`) and ship
the first real domain payoffs — starting with multilingual **Language Packs**
(`de` / `en` / `ar`).

**Commit-sized steps:**
1. **Typed `PurposeKey<T>`, overlay stack & `purposeChain` / `propagateAs` / `withholdPurposes` in `lib/js/compositor/`:**
   - Extend scope construction with typed `ValueType<T>` / interned
     `PurposeKey<T>` keys inside one unified `CascadingMap` (no string-separator
     parsing) and author-ordered `PackBinding` overlay layers, injecting
     overlays **only where attached** so normal ancestor inheritance carries
     them downward without clobbering intermediate `TypeSpec` overrides.
   - Implement `boundaryMode: 'open' | 'sealed'` + universal local-first
     resolution + first-hit `purposeChain` lookup across the composed
     `CascadingMap` + `DEMARCATION_INHERITANCE` compilation for `propagateAs`
     and `withholdPurposes` (`TOMBSTONE`), plus `packsSource`-keyed two-level
     `WeakMap`-cached auto-inlet discovery for nested `'sealed'` subtrees.
   - Implement the lazy `scope.explain(propKey)` provenance API (winner,
     purpose-chain trace, and shadowed layers — zero allocation on normal
     `get()`).
   - Verify **zero-config parity**: empty `CompositorConfig` passes the full
     Stage 0 parity suite unchanged.
2. **`CompositorConfigModel`, `PackBindingModel` & Domain Pack (`SimplePack` / `CompositePack`) Metamodel structs:**
   - Define `availablePackTypes` via `createDynamicModel` with sparse (`OrEmpty`)
     Domain Packs, starting by extracting `TypographyPack` from `TypeSpecModel`'s
     flat property mixins (excluding `children`, `noStyler`,
     `excludeFromFallback`) so `TypeSpecModel` and `TypographyPack` share the
     same property surface, `CoherenceFunction`s, and editors (preserving
     existing `TypeSpecModel` serialized paths during Stage 3).
   - Reuse the single `PackBindingModel` (`OverlaySourceModel` = `PackRef |
     InlinePack`, plus `exportRules` with per-property `PackApplyModeModel` =
     `'direct' | 'export-only' | 'both'` and `exportAs`) identically for both
     `CompositorConfigModel.overlays` and
     `CompositePack` items (mirroring `CompositeStylePatchModel`'s cycle-safe
     raw-layer composition; evaluate converging `StylePatch` into inline Pack
     usage to avoid two parallel "patch vs. pack" concepts in the UI).
   - Add `CompositorConfigModel` (`boundaryMode`, `overlays`, `propertyRules`,
     `purposeInlets`, `withholdPurposes`) with non-destructive toggling,
     deduplicating `CoherenceFunction`s, strict key validation, and strictly
     declarative routing (no serialized JS closures).
3. **Language Pack attachment (`LanguageTagModel` + `PackRef`) & Provenance Inspector UI:**
   - Attach Language Packs explicitly via `PackRef` on document root / block
     `TypeSpec`s and inline `StylePatch`es, keeping `LanguageTagModel` as the
     styler-owned source of truth for HTML `lang` (no content-side `lang`
     auto-selector), working seamlessly alongside existing relative
     `nodeSpecToTypeSpec` structural links in the single `TypeSpec` tree.
     - Preserve `PatchedScopeProperties` (`createPatched` +
       `CONTAINING_FONT_SIZE`) on inline `StylePatch`es and the `typeSpecnion`
       → `DocumentNodesMeta` two-channel cascade boundary where `TypeSpec`
       overlays meet per-node geometry (`available-width`, `host-reference`).
     - Extend `requireHyphenationPatternsCoherenceFn`
       (`hyphenation-pattern-languages.mjs`) to walk `packsSource` / attached
       `PackBinding`s so Language Packs trigger hyphenation pattern
       `ResourceRequirement`s before Layer 3 runs.
   - Ship the **Provenance Inspector UI** backed by `scope.explain(propKey)`
     (showing which labeled `CascadingMap` layer / Pack / ancestor supplied
     each resolved property and which lower layers were shadowed) as a required
     deliverable of Stage 3 — not an afterthought.
4. **Pilot 1 — Multilingual Language Packs (`de` over `Latn`, `ar` over `Arab`):**
   - Author `Latn`, `de` (`CompositePack [de-deltas, Latn]`), `en`, and
     `Arab`/`ar` (`CompositePack [ar-deltas, Arab]`) packs using `SimplePack` /
     `CompositePack` + `CompositorConfig` (direct inheritance for
     `languageTag`, `direction`, `horizontalLayout`, `leading`,
     `markStyleLinks`; purpose exports strictly for `font` roles `"body"` /
     `"heading"`).
   - Add a **Font Harmonization Runion** consuming `font:"body"` +
     `propagateAs` `metrics:"host-reference"` for side-by-side multilingual
     blocks/spans.
5. **Pilot 2 — Non-language overlay proof (Dark-Mode `GRAD` Theme or Typeface Pack):**
   - Validate author-controlled layer reordering (dragging Theme / Typeface /
     Language Pack / Proofing Pack order in the overlay stack) and confirm no
     language-specific special cases leaked into the engine.

**Positive change shipped at Stage 3:** Zero-duplication Language Packs,
multilingual side-by-side documents with optical harmonization, inspectable
property provenance, and author-controlled overlays for themes, typeface
comparisons, and proofing lenses.

---

## Stage 4 — Slim `Layer`, `Shell + ownPack` Plugin Actors & Portable Actor Bundles

**Goal:** Eliminate `LayerActorModel` bloat, enable plugin-extensible actors
and Domain Packs, and prove reusable, shareable actor bundles with
`boundaryMode: 'sealed'` + slot/inlet boundaries across host configurations.

**Commit-sized steps:**
1. **Actor boundary encapsulation (`boundaryMode: 'sealed'` + slots & auto-inlets):**
   - Small vertical slice: 1 composite actor with ~5 core purpose slots
     (`time:"playback-time"`, `font:"body"`, `length:"body"` for `fontSize`,
     `color:"foreground"`, `color:"background"`)
     and nested child slots surfaced via `WeakMap` auto-inlets + explicit
     `purposeInlets` overrides/blocks.
   - Metamodel-driven **Slot / Routing Inspector UI** for viewing active
     bindings and rebinding any slot or inlet per instance.
2. **Slim `Layer` & `Shell + ownPack` plugin-actor architecture:**
   - Refactor `LayerActorModel` off the monolithic `TypeSettingKeyMomentModel`
     superset onto `Shell + LayerContainerPack (ownPack) + contextPacks`
     (sparse inline or referenced Packs per Layer / `KeyMoment`, with UI
     suggestions derived from child actors' Packs/slots).
   - Provide a generic `Shell + ownPack` actor factory so new core and plugin
     actors wrap a Domain Pack + renderer without boilerplate, backed by a
     Stage 0 sequential schema migration (`vN → vN+1` rewriting legacy flat
     `LayerActorModel` / actor `KeyMoment` fields into `ownPack` +
     `contextPacks`, verified against frozen `v0` fixtures).
   - Move `font` inheritance from Metamodel `InternalizedDependency('parentFont')`
     to Compositor `slot(["body"])` on `font` and replace `_AbstractDynamicStructModel`'s
     hardcoded dependency lists (`actors-base.mjs`, `main-model.mjs`) with a
     uniform host-registry dependency so plugin actors and plugin Packs never
     require global root edits.
3. **Portable actor bundle serialization:**
   - Load/save standalone actor bundles using the Stage 0 versioned envelope
     (`format: "typeroof-actor"`, `schemaVersion`, `ownPack` / `contextPacks` +
     `CompositorConfig` + `keyMoments`) so older shared actors forward-port
     cleanly into newer hosts and adapt across at least two host contexts /
     distributions.

**Positive change shipped at Stage 4:** Shareable actor libraries and
plugin-extensible actors/layers that adapt cleanly to host typography,
palettes, and timelines without `Layer` bloat or global root edits.

---

## Stage 5 — Cross-Stage Host Embedding & Super-Proof Composition *(Layer 4 + Layer 3)*

**Goal:** Combine previously separate layouts (`TypeStage`, `MotionStage`,
`TypeToolsGrid`, `Ramp`) inside one document or Super-Proof — explicitly
acknowledged as a **Layer 4 host/renderer/scheduling** effort built on top of
the finished Stage 3–4 Compositor boundary (not pure Layer 3 work).

**Commit-sized steps:**
1. **Expose `TypeToolsGrid` and `Ramp` as slot-bound Actors:**
   - Bind `font`, `colors`, `sampleText`, and `lang` via `slot`s, deleting the
     `_styleBackgroundElsewhereFN` hack and unlocking **Super-Proof** specimen
     combinations and 3rd-axis animated grids inside `MotionStage`.
2. **Embed animated actors inside `TypeStage` documents:**
   - Host an animated actor inside a ProseMirror / `TypeStage` block (slots
     inherit document typography/palette; Layer 4 schedules hot `t` frames
     without re-running cold text composition or ProseMirror layout).
3. **Embed `TypeStage` composed text inside `MotionStage` scenes:**
   - Host HarfBuzz-composed `TypeStage` blocks inside `MotionStage` (continuous
     properties lerp; discrete properties hold-and-step; Layer 4 coordinates
     async HarfBuzz composition against frame playback).

**Positive change shipped at Stage 5:** True cross-stage composition — live
animated specimens inside editorial documents, Super-Proof dashboards, and
composed typography inside motion scenes.

---

## Summary Table

| Stage | Primary Deliverable | Key Deletions / Fixes | Risk Gate |
| :--- | :--- | :--- | :--- |
| **0. Safety Net & Hygiene** | Golden parity suite (`TypeStage`, `MotionStage`, `Videoproof`, `TypeToolsGrid`, `Ramp`), `DEMARCATION_FALLBACK`, Runion contract tests, schema versioning + drift-detection CI | PPS bugs H & I, styler `getDefault` hacks | Baseline + schema drift guard established |
| **1. Unify Engine & Port `Animanion`** | Strict-TS `lib/js/compositor/`, temporal hot/cold eval *(spike first)*, `Videoproof` + `MotionStage` + aux callers ported, per-cell Grid scope eval | `LocalScopeAnimanion`, `HierarchicalScopeAnimanion`, `DependentValue`, manual `dependencyDepth`, `_applyDimensions` `autoOPSZ` hack | 100% Stage 0 parity (all layouts) |
| **2. Retire PPS & Fix Defaults** | Typed `PropertyKey<T>`, `SubScope<T>`, typed `SyntheticValue` + `NO_VALUE`, 4-step default lookup, demand-driven memoized `Scope` (`declaredKeys()` / `materializeAll()`) | ~9 `get*PPSMap` factories (incl. `TypeToolsGrid`), `ProcessedPropertiesSystemRecord`, duplicated `getDefaults` & primal-draft hacks, `return null` drop-semantics, implicit whole-scope iteration | 100% Stage 0 parity + `tsc --strict` |
| **3. Overlays, Language Packs & Provenance** | Typed `PurposeKey<T>`, `PackBindingModel` overlays, `CompositorConfigModel` (`boundaryMode`, `purposeChain`, `propagateAs`, `withholdPurposes`, lazy `WeakMap` auto-inlets), `SimplePack`/`CompositePack`, `de`/`en`/`ar` Language Packs, **Provenance Inspector UI** (`scope.explain()`) | — | Zero-config = 100% Stage 0 parity + multilingual, provenance & overlay tests |
| **4. Slim `Layer`, Plugin Actors & Bundles** | `Shell + ownPack` plugin actors, slim `Layer` (`LayerContainerPack + contextPacks`), `'sealed'` actor bundles & Slot Inspector UI | `TypeSettingKeyMomentModel` superset bloat on `Layer`, Metamodel `parentFont` wiring, hardcoded `_AbstractDynamicStructModel` root deps | Same serialized actor works in 2+ host contexts; plugin actor needs zero `Layer`/root edits |
| **5. Cross-Stage Embedding & Super-Proof** | `TypeToolsGrid` / `Ramp` as Actors, `TypeStage` ↔ `MotionStage` Layer-4 host/scheduler embedding | `_styleBackgroundElsewhereFN` hack | 60fps hot actor in `TypeStage` without cold relayout; Super-Proof composition |

## Related Documents

- [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — Target conceptual design for overlays, Language Packs, and shared actors.
- [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) — Stage 1 Step 3 specification for `getPropertyValue`, cold/hot classification, and `LAST_T`.
- [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/) — Stage 3 implementation specification for typed `PurposeKey<T>`, `boundaryMode`, `PackBindingModel`, `CompositorConfigModel`, `DEMARCATION_INHERITANCE`, and `scope.explain()`.
- [Compositor: Roadmap 2]({{rootPath}}docs/planning/compositor/roadmap-2/) & [Compositor: Roadmap]({{rootPath}}docs/planning/compositor/roadmap/) — Earlier Compositor roadmaps and Stage 6 deferred horizon items.
- [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/) — Overall subsystem maturity across TypeRoof.
- [PPS: Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/) — PPS fixes H, I, and G.
- [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/DEMARCATION_FALLBACK/) — Producer-side fallback specification.
- [Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/) — Runion contracts and contract testing.
