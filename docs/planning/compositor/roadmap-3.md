---
title: 'Compositor — Progression Roadmap (Now → Holistic Plan)'
eleventyNavigation:
  parent: Planning
  key: compositor-roadmap-3
  title: 'Compositor: Roadmap 3 (Progression)'
  order: 13
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-12-04
---

# {{title}}

*An incremental, commit-sized progression from today's codebase to [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — where every stage delivers concrete standalone value and zero-routing preserves 100% parity.*

> **Status:** Authoritative execution roadmap (November 2026). **Supersedes the
> stage ordering of [Compositor: Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/)**
> by **unifying `MotionStage` (`Animanion`) onto `scope-resolution` first**
> before retiring PPS or introducing overlay/slot routing, so all downstream
> cleanup and new capabilities happen once against a single typed engine.
> *(Keep `roadmap-2.md` for background rationale and Stage 6 deferred Rust/WASM
> wire-contract notes.)*

## Guiding Rules

1. **Unify before extending:** Port `Animanion` (`MotionStage` / `Videoproof`)
   onto `scope-resolution` *before* retiring PPS or adding `slotPurposes` /
   overlays — never maintain or migrate two engines in parallel.
2. **Zero-routing = identical behavior (machine-verified):** With no
   `ScopeBoundaryModel` routing or extra `overlays` specified, every stage must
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
   - *Starting point:* no test exercises `Animanion` values today
     (`videoproof-cell-keymoments.test.mjs` covers keyMoment ownership and
     round-trips only); `TypeStage` has unit coverage but no golden maps; no
     test uses snapshots or digests. Hence four commits:
   - **1a Harness:** drive the real layout controllers in jsdom and capture
     the values published on the protocol registries (`animationProperties@`,
     `typeSpecProperties@`, `nodeProperties@`, `cellContent@`;
     `SimpleProtocolHandler` is iterable), so capture needs no second actor
     hierarchy and survives Stage 1 (Temporal KeyMoments Spike §5 keeps these
     interfaces). Canonical JSON (sorted keys, rounded numbers, culori colors
     as OKLCH, symbols such as `LAST_T` / `'[local t]'` as tags) compared as
     file snapshots; SHA-256 digests only for the large Wikipedia maps. The
     comparator applies a **key mapping** (legacy flat key → `PropertyKey.id`
     › entry) that Stage 2 extends per family, so goldens keep today's keys
     and are never regenerated.
   - **1b `MotionStage` & `Videoproof`:** the `states-library` demos and
     lessons sampled across `t ∈ {0, 0.25, 0.5, 0.75, 1.0}`, `LAST_T`, nested
     `numericProperties/t` remapping, and
     `getPropertyValuesMapForKeyMoment`, with a font stub providing
     `axisRanges` (as in `videoproof-cell-keymoments.test.mjs`).
   - **1c `TypeStage` & `Ramp`:** Wikipedia article scopes, manual & runion
     horizontal layout, leading, block margins, inline style links,
     `TOMBSTONE`.
   - **1d `TypeToolsGrid`:** root dimension sequences and per-cell resolved
     maps, including `fontSize` → `autoOPSZ` and axis range bounds.
   - Acts as the **zero-routing regression gate** for Stages 1–3.
2. **Quick bugfixes:**
   - **Commit H (PPS Second Analysis):** Fix nested-key lookup in
     `getFromRegistry` / `isInheritingPropertyFn` (eliminates silent
     `{ inherit: true }` misses).
   - **Commit I (PPS Second Analysis):** Delete dead `_PPS_ENTRY_MARKER`,
     dead `parentPPSRecord` stubs, and stray debug noise.
   - **Commit J (verify first):** `StylePatchSourceLiveProperties` passes
     `hasParentProperty: () => false`, so every `SimpleStylePatch` yields
     `language/language|script|region: null`. In `PatchedScopeProperties`
     this null overrides a local `languageTag` of the origin scope
     (suspected: `bold` inside a `la` scope loses `lang`). Fix: patches
     yield only the subtags they set, plus a regression test. The change
     lands as a reviewed golden diff.
3. **Land `DEMARCATION_FALLBACK` in `scope-resolution.mjs`:**
   - Implement producer-side, scope-local, non-inheritable fallbacks per
     [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/compositor/DEMARCATION_FALLBACK/)
     (surviving optional-synthetic pruning, never leaking to children, never
     faking configured style inputs).
   - Remove the consumer-side `getDefault` hacks for `inlineMargins/*` and
     `blockMargins/*` in `prosemirror/type-spec.typeroof.jsx`.
4. **Shared Runion contract tests (baseline):**
   - Parameterized behavioral suite running identically over
     `ManualHorizontalLayoutModel` vs. `HorizontalLayoutRunionModel` and
     `ManualLeadingModel` vs. `AutoLinearLeadingModel`
     ([Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/)).
5. **Schema drift detection & frozen `v0` fixtures:**
   - Add a **Metamodel schema-snapshot CI test** walking `AppModel` (`fields`,
     `foreignKeys`, `Enum` variants, dynamic-struct type keys) to classify
     changes automatically as *additive* (safe) vs. *breaking*. Stages 1–2
     change no serialized schema (`propertyModes` is additive), so until
     Stage 3 step 0 a breaking change simply fails the test. The test sees
     shape only: a semantic change with unchanged shape (e.g. the
     `CompositeStylePatch` order reversal) needs a manual `schemaVersion` bump.
   - Check in **frozen `v0` fixtures** (`v0-typestage.json`,
     `v0-motionstage.json`, `v0-grid.json`, …), also used as parity inputs.
     `v0-typestage.json` includes a composite whose members both set the same
     property with different values (e.g. two `textColor`s), so later-wins
     order decides the result independent of Commit J.
     Fixtures assert no unknown-property-id diagnostics once `propertyRules` /
     `exportRules` / `propertyModes` exist (they load leniently, see
     `purpose-slot-routing.md` §4).
   - The versioned envelope, migrators, and strict deserialization follow in
     Stage 3 step 0, right before the first breaking change.

**Positive change shipped at Stage 0:** Real bugs fixed, consumer fallback
hacks deleted, Runion contracts pinned by tests, an automated schema-drift
alarm with frozen `v0` fixtures, and a hard parity gate covering all layouts
that stays valid through Stage 2's key renames.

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
   - Host the new scopes through a thin `_BaseComponent` adapter over a
     widget-free bridge in `lib/js/components/compositor/`
     (`purpose-slot-routing.md` §5.1). The bridge never touches `widgetBus`,
     so Stage 5 step 1 can move it out of the widget tree mechanically.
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
     [Compositor: Roadmap]({{rootPath}}docs/archive/planning/compositor/roadmap/)'s
     unified `ValueSpace` (discrete grid sampling vs. continuous `t` animation).
7. **Delete `Animanion` (`LocalScopeAnimanion`, `HierarchicalScopeAnimanion`, `DependentValue`):**
   - *(Optional adjacent cleanup)* Split monolithic `motion-stage.mjs` into a
     folder mirroring `type-stage/`
     ([Large File Investigation]({{rootPath}}docs/archive/planning/large-file-investigation-260723/)).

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
exist now, and retiring PPS *before* building `slotPurposes` / overlays avoids
baking fragile `/`-split string conventions into routing.

**Commit-sized steps:**
1. **Introduce `PropertyKey<T>`, `SubScope<T>`, typed `SyntheticValue` & `NO_VALUE`:**
   - `defineProperty<T>(id, { defaultValue, defaultPropagation, defaultMerge?, discrete, uiHints? })` as
     the single source of truth for property identity, typing, baseline
     outbound propagation (`"inherit" | "eigen"`, overridable per scope policy
     or author rule), optional `SubScope` merge override, and optional default value.
     `id`s are flat (`font`, `textColor`, `axesLocations`) and must pass
     `_AbstractOrderedMapModel.validateKey` (no `/`), because they key
     Metamodel maps (`propertyRules`, `exportRules`, `propertyModes`).
   - `SubScope<T>` immutable typed composites (`ColorValue`,
     `AxisLocationsValue`, `LanguageTag`, `Margins`): `get(key)` returns one
     merged value. They merge **per entry** by default (today's per-channel /
     per-axis / per-subtag behavior; `Margins` sides keep `value` + `unit`
     together); `unit` merging is configurable at three levels (first set
     wins): scope rule `boundary.propertyRules[k].mergeMode` →
     `PropertyKey.defaultMerge` → `ValueType.defaultMerge`.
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
     `getDefaults` branches, verified against Stage 0 parity tests; the
     same commit extends the parity key mapping (Stage 0 step 1a) for the
     family's renamed keys.
     *(Note for **`Color`** and **`AxesLocations`**: today `colorsGen`
     decomposes colors into flat `oklch` component tracks and axes are
     per-tag keys, so numeric interpolation handles sparse component/axis
     keyframes (e.g. `four-panels` KeyMoments setting only `L` or `alpha`).
     Per-entry `SubScope` merging keeps these per-entry tracks, with OKLCH
     as the fixed merge space for `ColorValue`. Only `mergeMode: "unit"` or
     a later configurable color space / polar hue direction requires a
     composite `ValueType<ColorValue>.interpolate`; a layer in a different
     color space must then act as `unit`.)*
4. **Retire legacy PPS & `defaults.mjs` synthetic primal-draft hacks:**
   - Remove `ProcessedPropertiesSystemRecord`, `ProcessedPropertiesSystemMap`,
     the remaining `get*PPSMap` factory loops (including `TypeToolsGrid`'s
     `getPPSMapForModel`), and all duplicated `getDefaults` / synthetic-primal
     implementations (`type-stage/defaults.mjs`, `Ramp`'s `getTypeSpecDefaultsMap`
     usage, and `TypeToolsGrid`'s `typeToolsGridGetDefaults` /
     `_getGridPropertiesDefaultsMap`).
5. **Lazy-ready `Scope` API & always-on structural validation (evaluation stays eager):**
   - Remove implicit `[Symbol.iterator]` / `entries()` / `values()` / `forEach()`
     / `size` from the hot `Scope` interface and expose `get(key)`, `has(key)`,
     zero-eval `declaredKeys()` / `peek(key)`, opt-in read tracking
     (`compositor.setReadTracking(bool)` + `scope.getReadKeys()`, zero cost when
     disabled), and an explicit `materializeAll()` escape hatch for tests,
     snapshots, and debug tools.
   - Move the whole-scope scan consumers onto point lookups, `SubScope<T>`, or
     `declaredKeys()`: `setTypographicPropertiesToSample` (OpenType features +
     axes) and `getAxesLocations` (`actors/properties-util.mjs`), `getStyleLinks`
     (`registered-properties-definitions.mjs`, 4 callers), the property listings
     in `processed-properties.mjs`, `animation-animanion.mjs`, and
     `motion-stage.mjs`, plus `axes-parameters.mjs` and
     `dev-layouts/example-key-moments.mjs`. (`actorApplyCssProperties` already
     uses point lookups over fixed property descriptions.)
   - One `resolveKey` algorithm (see `purpose-slot-routing.md` §5.5) backs every
     read, while each scope still **settles its own synthetics eagerly at
     construction** — identical results (Stage 0 parity), so the later switch
     to demand-driven evaluation (Stage 3 step 6) stays internal to `Scope`.
   - **Always-on structural validation at construction (zero evaluation):**
     missing required dependencies (key presence, `TOMBSTONE`/withheld-aware —
     today's `UnresolvableDependenciesError` pre-pass) and dependency cycles
     (Kahn over the *declared* dependency names) fail loudly in every build,
     keeping `type-specnion.test.mjs`'s required-dependency tests green.
   - Retire `scope-resolution.mjs`'s `localDependencies === 0` drop rule so
     parent/overlay-only Runions (needed in Stage 3 for Font Harmonization and
     Dark-Mode `GRAD`) evaluate cleanly instead of being silently dropped.
   - Mark declining synthetics explicitly (`SyntheticValue<T | typeof NO_VALUE>`
     / `{ mayDecline: true }`); `optional: true` implies `mayDecline` (a dropped
     optional synthetic lets lower layers show through).
   - Keep generator-time `inputCascade.get()` strictly limited to plain
     config/algorithm selectors (never derived Runion outputs — refactor
     `availableSizesGen` in `node-properties-generators.mjs:58` off
     `inputCascade.get()` onto a `SyntheticValue` dependency).
   - **Snapshot model (unchanged):** scopes remain immutable snapshots replaced
     on change (as `TypeSpecLiveProperties.update` does today), with memo caches
     living and dying with the instance; there is no per-key change
     notification — hot per-frame values go through Stage 1's hot/cold
     partition instead.
   - Add an **evaluation-count probe** (vitest on the wikipedia fixture counting
     executed `SyntheticValue`s; deterministic, no timing) and record its
     baseline for Stage 3 step 6.
6. **`SyntheticValue` evaluation scope (`evaluationScope: "defining" | "consuming"`):**
   - Add an option on the `SyntheticValue` definition (next to `optional`):
     - `"defining"` (default, today's behavior): evaluates in the scope that
       yields it; descendants inherit the settled value.
     - `"consuming"`: descendants inherit the formula, which evaluates against
       each consuming scope's own inputs (until a scope overrides the key) —
       e.g. `autoOPSZ` following a child's own `fontSize` instead of
       re-yielding `axisLocationsGen` in every `TypeSpec` scope.
   - Independent of evaluation timing: works with Stage 2's eager settlement
     (each consuming scope evaluates the inherited formula at construction).
   - `exportPurposes` synthetics and compounding rules (`em`
     `relativeFontSize`, margin subtraction) stay `"defining"`. For `sealed`
     boundary crossings and `MotionStage` hot-key promotion of inherited
     `"consuming"` synthetics, see `purpose-slot-routing.md` §6.5.
   - Candidates: `autoOPSZ`, `AxesMath` in pure `SimplePatch`es,
     `AutoLinearLeading`, Dark-Mode `GRAD`. Today's "transport raw inputs,
     re-derive at the consumer" workarounds (`CONTAINING_FONT_SIZE` in
     `fontSizePatchGen`, `axisMathLocationsGen`, consuming-node em/en
     conversion in `node-properties-generators.mjs`) may migrate one at a
     time, each verified against Stage 0 parity.
7. **Momentary KeyMoment properties (`sustained` | `momentary`) ([Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) §8):**
   - Add `propertyModes` on KeyMoments and `defaultPropertyModes` on actors
     (keyed by `PropertyKey.id`, with optional per-entry modes, e.g.
     `axesLocations` → `BLDA`); `momentary` values apply at their KeyMoment only, and
     adjacent KeyMoments read the baseline (`sustained` values, else the
     cascade → `DEMARCATION_FALLBACK` → default).
   - Requires steps 1–2 (typed keys, 4-step default chain for the baseline);
     `getPropertyValue` stays verbatim, a thin wrapper combines momentary
     values.
   - Default `sustained` = today's behavior (no migration, no parity drift);
     pilot: `decovar-specimen.json`'s `Styles` Layer with only its 33
     non-zero axis values renders frame-identical to the original 285.

**Positive change shipped at Stage 2:** End-to-end compile-time typing across
`CascadingMap` and `SyntheticValue` Runions, single-source-of-truth defaults
(including non-inheriting properties), a lazy-ready `Scope` API with no
accidental full-scope scans, always-on structural dependency validation,
opt-in consuming-scope `SyntheticValue`s, explicit `NO_VALUE` absence
semantics, momentary KeyMoment properties (no more pinning every property on
every KeyMoment), and removal of the highest-friction glue layer in the
codebase.

---

## Stage 3 — Author-Ordered Overlays, Purpose/Slot Routing & Language Patches

*(Full implementation specification: [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/).)*

**Goal:** Introduce **scope Patches** (`SimplePatch` / `CompositePatch`,
implemented with the same mechanism as the existing `StylePatch`es) in a new
`scopePatchesSource` registry, add `overlays: OverlayStackModel`
(`PatchBindingModel` with `defaultApplyMode` + `exportRules`) and `boundary:
ScopeBoundaryModel` (`mode: 'open' | 'sealed'`, typed `PurposeKey<T>` /
`slotPurposes`, `propagation: 'eigen' | 'inherit'`, `exportPurposes`,
`withholdPurposes`, lazy `WeakMap` `purposePorts`), and ship the first real
domain payoffs — starting with multilingual **Language Patches** (`de` / `en` /
`ar`).

**Commit-sized steps:**
0. **Schema versioning & forward-porting (before the first breaking change):**
   - Wrap external serialized payloads — state files, `#from-url:` /
     `#from-hash:` URLs (`lib/js/utils/state-file.mjs`), and future standalone
     Patches / portable Actors — in a versioned envelope `{ format, schemaVersion, data }`
     using canonical dict-keyed JSON (`structStoreKeys: true, structAsDict:
     true`, keeping in-code `DEFAULT_STATE` presets raw). Treat unversioned
     legacy payloads as `v0`, run sequential pure JSON → JSON migrators
     `v0 → v1 → … → CURRENT` *before* `Model.createPrimalStateGen()`, and fail
     fast with a clear message when `schemaVersion > CURRENT`.
   - From here on, a *breaking* change in the Stage 0 schema-snapshot test
     requires a `schemaVersion` bump + migrator.
   - Deserialize the frozen `v0` fixtures (and per-version successors) with
     strict validation: promote `strict?: boolean` onto
     `SerializationOptions` (`struct-model.ts` checks unknown struct keys) and
     assert no silent `ForeignKey.SET_NULL` drops on dynamic-struct
     `typeKey`s so renamed/moved fields or types can never silently vanish.
   - First migrator: the `CompositeStylePatch` order reversal (step 2), a
     manual `schemaVersion` bump (same shape, new meaning). A parity test
     asserts every composite in the `v0` fixtures and presets resolves to an
     identical map (incl. `null` entries) under legacy later-wins on `v0` and
     the new resolver on `v1`. The raw in-code presets are rewritten to the
     new order in the same commit, as they bypass the migrators.
1. **Typed `PurposeKey<T>`, overlay stack & `slotPurposes` / `propagation: 'eigen' | 'inherit'` / `exportPurposes` / `withholdPurposes` in `lib/js/compositor/`:**
   - Extend scope construction with typed `ValueType<T>` / interned
     `PurposeKey<T>` keys inside one unified `CascadingMap` (no string-separator
     parsing) and author-ordered `PatchBinding` overlay layers (supporting both
     `defaultApplyMode: 'direct'` and `'ignore'` opt-in cherry-picking),
     injecting overlays **only where attached** so normal ancestor inheritance
     carries them downward without clobbering intermediate `TypeSpec` overrides.
   - Implement `boundary.mode: 'open' | 'sealed'` (Wall B strictly between
     `S`'s own layers/overlays and `parent`, with Wall A per-property
     `inputMode` between `ownLayer` and `overlays`) + universal local-first
     resolution + first-hit `slotPurposes` lookup across `[S.overlays,
     parentOutbound]` + `DEMARCATION_INHERITANCE` compilation for
     `propagation: 'eigen' | 'inherit'`, `exportPurposes`, and
     `withholdPurposes` (`TOMBSTONE`), plus `scopePatchesSource`-keyed two-level
     `WeakMap`-cached auto-port discovery (`portLayer`) for nested `'sealed'`
     subtrees.
   - Implement the lazy `scope.explain(propKey)` provenance API (winner,
     purpose-chain trace, and shadowed layers — zero allocation on normal
     `get()`).
   - Verify **zero-config parity**: empty `overlays` + default `boundary` passes
     the full Stage 0 parity suite unchanged.
2. **Scope Patches (`SimplePatch` / `CompositePatch`), `OverlayStackModel`, `PatchBindingModel`, & `ScopeBoundaryModel` Metamodel structs:**
   - Add `ScopePatchesMapModel` (`scopePatchesSource`) /
     `availableScopePatchTypes` via `createDynamicModel` with sparse (`OrEmpty`)
     Domain Patches, following the `StylePatchesMapModel` /
     `AvailableStylePatchTypesModel` pattern — starting by extracting
     `TypographyPatch` from `TypeSpecModel`'s flat property mixins (excluding
     `children`, `noStyler`, `excludeFromFallback`) so `TypeSpecModel` and
     overlay `TypographyPatch`es share one property surface,
     `CoherenceFunction`s, and editors (preserving existing `TypeSpecModel`
     serialized paths during Stage 3). StylePatches keep their registry and
     inline field set.
   - Reuse the single `PatchBindingModel` (`OverlaySourceModel` = `PatchRef |
     InlinePatch`, `defaultApplyMode: 'direct' | 'ignore'`, plus `exportRules`
     with per-property `PatchApplyModeModel` =
     `'direct' | 'export-only' | 'both'` and `asPurposes`) identically for
     both scope `overlays` (`OverlayStackModel`) and `CompositePatch` items
     (following `CompositeStylePatchModel`'s cycle-safe composition), and
     reverse legacy `CompositeStylePatch`'s base → override order via a schema
     migration (step 0 versioned envelope) so StylePatches and scope Patches
     share one precedence order. Missing composite members emit a diagnostic
     instead of silently resolving to `[]`.
   - Add `ScopeBoundaryModel` (`mode`, `propertyRules`, `purposePorts`,
     `withholdPurposes`) separate from `overlays: OverlayStackModel` (via
     shared `scopeCompositorMixin`) with non-destructive toggling,
     deduplicating `CoherenceFunction`s, strict key validation, and strictly
     declarative routing (no serialized JS closures).
   - Ship the Metamodel-driven editing UI for `overlays` and `boundary`
     together with the models, on every scope model that gains
     `scopeCompositorMixin`, grouped by settings tier
     (`purpose-slot-routing.md` §4).
3. **Language Patch attachment (`LanguageTagModel` + `PatchRef`) & Provenance Inspector UI:**
   - Attach Language Patches explicitly via `PatchRef` on document root / block
     `TypeSpec`s (inline spans keep using StylePatch links), keeping
     `LanguageTagModel` as the
     styler-owned source of truth for HTML `lang` (no content-side `lang`
     auto-selector), working seamlessly alongside existing relative
     `nodeSpecToTypeSpec` structural links in the single `TypeSpec` tree.
     - Preserve `PatchedScopeProperties` (`createPatched` +
       `CONTAINING_FONT_SIZE`) for inline StylePatches and the `typeSpecnion`
       → `DocumentNodesMeta` two-channel cascade boundary where `TypeSpec`
       overlays meet per-node geometry (`available-width`, `host-reference`).
     - Extend `requireHyphenationPatternsCoherenceFn`
       (`hyphenation-pattern-languages.mjs`) to walk `scopePatchesSource` / attached
       `PatchBinding`s (in addition to `stylePatchesSource`, already covered by
       `walkStylePatchLanguages`) so Language Patches trigger hyphenation pattern
       `ResourceRequirement`s before Property Derivation runs.
   - Ship the **Provenance Inspector UI** backed by `scope.explain(propKey)`
     (showing which labeled `CascadingMap` layer / Patch / ancestor supplied
     each resolved property and which lower layers were shadowed) as a required
     deliverable of Stage 3 — not an afterthought.
4. **Pilot 1 — Multilingual Language Patches (`de` over `Latn`, `ar` over `Arab`):**
   - Author `Latn`, `de` (`CompositePatch [de-deltas, Latn]`), `en`, and
     `Arab`/`ar` (`CompositePatch [ar-deltas, Arab]`) patches using
     `SimplePatch` / `CompositePatch` + `overlays` / `ScopeBoundaryModel`
     (direct inheritance for `languageTag`, `direction`, `horizontalLayout`,
     `leading`, `markStyleLinks`; purpose exports strictly for `font` roles
     `"body"` / `"heading"`).
   - Add a **Font Harmonization Runion** consuming `font:"body"` +
     `exportPurposes` `metrics:"host-reference"` for side-by-side multilingual
     blocks/spans.
5. **Pilot 2 — Non-language overlay proof (Dark-Mode `GRAD` Theme or Typeface Patch):**
   - Validate author-controlled layer reordering (dragging Theme / Typeface /
     Language Patch / Proofing Patch order in the overlay stack) and confirm no
     language-specific special cases leaked into the engine.
6. **Switch `Scope` to deep demand-driven `SyntheticValue` evaluation:**
   - Replace Stage 2's eager per-scope settlement with demand-driven, memoized
     evaluation behind the same `resolveKey` (per-scope `_synthCache`): only
     the winning `SyntheticValue` and its transitive dependencies execute, in
     the scope that owns the evaluation (`"defining"` or `"consuming"`).
     Results stay identical; only *when* entries evaluate changes.
   - Rewrite `getInheritableProperties()` from copying `new Map(ownProperties)`
     into a **lazy, memoized outbound projection facade** over
     `[tombstones, outboundControls, ownLayer]` (zero copy, zero iteration,
     preserving object identity for `StateComparison`) so a `SyntheticValue`
     three scopes up stays unevaluated until a descendant reads it.
   - Keep Stage 2's always-on structural validation; add a runtime throw on
     `get()` for required dependencies that decline at runtime (`mayDecline` /
     `optional`) and an in-progress set for cycles through inherited
     `"consuming"` synthetics.
   - **Why:** forward-looking, not driven by today's consumers (the TypeStage
     styler reads nearly every key anyway): Patch/overlay Runions (Font
     Harmonization, Dark-Mode `GRAD`, Proofing Lenses) and inherited
     `"consuming"` formulas pay only where read, plugin/portable actors don't
     pay for unread ports, and the Provenance Inspector gains a truthful
     `unevaluated` status.
   - Scheduled after Pilots 1–2 so the switch is verified against real
     overlay-heavy documents: Stage 0 parity, Pilot tests, and the
     evaluation-count probe compared against its Stage 2 baseline.

**Positive change shipped at Stage 3:** Language Patches without duplicated `TypeSpec` subtrees, scope
Patches sharing one mechanism and one precedence order with StylePatches,
multilingual side-by-side documents with optical harmonization, inspectable
property provenance, author-controlled overlays for themes, typeface
comparisons, and proofing lenses, and demand-driven evaluation (unread or
shadowed Runions never execute).

---

## Stage 4 — Slim `Layer`, `Shell + ownProperties` Plugin Actors & Portable Actors

**Goal:** Eliminate `LayerActorModel` bloat, enable plugin-extensible actors
and Domain Patches, and prove reusable, shareable `Actor`s (both leaf actors
and container `Layer` actors) with `boundary.mode: 'sealed'` + slot/port
boundaries across host configurations.

**Commit-sized steps:**
1. **Actor boundary encapsulation (`boundary.mode: 'sealed'` + slots & auto-ports):**
   - Small vertical slice: 1 composite actor / `Layer` with ~5 core purpose slots
     (`time:"playback-time"`, `font:"body"`, `length:"body"` for `fontSize`,
     `color:"foreground"`, `color:"background"`)
     and nested child slots surfaced via `WeakMap` auto-ports + explicit
     `purposePorts` overrides/blocks.
   - Metamodel-driven **Slot / Routing Inspector UI** for viewing active
     bindings and rebinding any slot or port per instance, extending the
     existing `overlays` / `boundary` editors with effective, auto-discovered
     ports.
2. **Slim `Layer` & `Shell + ownProperties` plugin-actor architecture:**
   - Refactor `LayerActorModel` off the monolithic `TypeSettingKeyMomentModel`
     superset onto `Shell + LayerContainerPatch (ownProperties) + overlays`
     (reusing the exact same Domain Patch `SimplePatch` structs for
     `ownProperties` and `overlays`, either statically or per `KeyMoment`, with
     UI suggestions derived from child actors' Patches/slots).
   - Provide a generic `Shell + ownProperties` actor factory so new core and
     plugin actors wrap a single fixed `SimplePatch` + renderer without
     boilerplate, backed by a sequential schema migration (Stage 3 step 0, `vN → vN+1`
     rewriting legacy flat `LayerActorModel` / actor `KeyMoment` fields into
     `ownProperties` + `overlays`, verified against frozen `v0` fixtures).
   - Move `font` inheritance from Metamodel `InternalizedDependency('parentFont')`
     to Compositor `slot(["body"])` on `font` and replace `_AbstractDynamicStructModel`'s
     hardcoded dependency lists (`actors-base.mjs`, `main-model.mjs`) with a
     uniform host-registry dependency so plugin actors and plugin Patches never
     require global root edits.
3. **Portable `Actor` serialization (leaf actors & composite `Layer`s):**
   - Load/save standalone `Actor`s (including container `Layer` subtrees, since
     `LayerActorModel` is itself an `Actor`) using the Stage 3 step 0 versioned
     envelope (`format: "typeroof-actor"`, `schemaVersion`, `ownProperties` +
     `overlays` + `boundary` + `keyMoments` + child actors) so older shared
     actors forward-port cleanly into newer hosts and adapt across at least two
     host contexts / distributions.
   - Missing plugins never lose data: unknown property ids are kept and
     ignored with a diagnostic (`purpose-slot-routing.md` §4), and a dynamic
     struct whose plugin type is unregistered keeps its raw serialized data as
     a placeholder instead of `ForeignKey.SET_NULL`, so load → save
     round-trips it unchanged.

**Positive change shipped at Stage 4:** Shareable actor libraries and
plugin-extensible actors/layers that adapt cleanly to host typography,
palettes, and timelines without `Layer` bloat or global root edits.

---

## Stage 5 — Cross-Stage Host Embedding & Super-Proof Composition *(Output Surfaces + Scope Compositor)*

**Goal:** Combine previously separate layouts (`TypeStage`, `MotionStage`,
`TypeToolsGrid`, `Ramp`) inside one document or Super-Proof — explicitly
acknowledged as a **host/renderer/scheduling** effort built on top of
the finished Stage 3–4 Compositor boundary (not pure Scope Compositor work).

**Commit-sized steps:**
1. **Split derivation from the widget tree & add a hot frame lane:**
   - *Why:* each frame today is `changeState(t)` (`animation-t-generator.mjs`)
     → `StateComparison` → full `_ui.update()`. That is acceptable inside
     `MotionStage`, but an actor embedded in a `TypeStage` document (step 3)
     must not push every frame through a tree that also hosts
     `DocumentNodesMeta` and `CompositionController`.
   - **Two-phase cold pass:** `ShellController` updates the derivation hosts
     (`TypeSpecMeta`, `StylePatchSourcesMeta`, `DocumentNodesMeta`,
     `CompositionController`, the Stage 1 scope bridge) as an explicit ordered
     list before the UI tree; widgets and renderers then read settled
     `@`-protocols. Inputs such as `EnvironmentProvider` stay as they are. The
     pass resets protocol logs once, deleting the layouts' manual
     `resetUpdatedLog()` calls.
   - **Order is declared, not just positional:** each host states
     `dependsOn: [ids]` (e.g. the viewer bridge on `documentNodesMetaId`); the
     list runner checks locally that every dependency already ran in this
     pass and throws otherwise, so a reorder cannot silently reintroduce the
     one-cycle lag (today guarded only by the `ORDERING` comment in
     `type-stage/index.typeroof.jsx`). A topological sort can be added on top
     if the list grows complex.
   - **Hot lane:** a frame clock outside the Metamodel drives `t`. Hot
     consumers read the current scope snapshot's hot values
     ([Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) §3):
     no `changeState`, no `StateComparison`, no widget walk. Cold edits swap
     the snapshot.
   - **Composition:** hot frames never wait for `CompositionController`; they
     render the last published composition (hold, like discrete properties).
     Edge case: hot keys that are composition inputs (e.g. an animated `wght`
     changing line widths) take an unoptimized route — such frames run the
     cold pass including composition; optimizing it is out of scope.
   - **Open:** when `t` is committed to state (per frame as today, or on
     pause/seek/save, with time controls subscribing to the clock).
   - **Verification (counters, no timing):** N frames played with an embedded
     actor cause 0 `StateComparison`s, 0 `DocumentNodesMeta` walks and 0
     compositions; Stage 0 parity unchanged.
2. **Expose `TypeToolsGrid` and `Ramp` as slot-bound Actors:**
   - Bind `font`, `colors`, `sampleText`, and `lang` via `slot`s, deleting the
     `_styleBackgroundElsewhereFN` hack and unlocking **Super-Proof** specimen
     combinations and 3rd-axis animated grids inside `MotionStage`.
3. **Embed animated actors inside `TypeStage` documents:**
   - Host an animated actor inside a ProseMirror / `TypeStage` block (slots
     inherit document typography/palette; hot `t` frames run on the hot lane
     (step 1) without re-running cold text composition or ProseMirror layout).
4. **Embed `TypeStage` composed text inside `MotionStage` scenes:**
   - Host HarfBuzz-composed `TypeStage` blocks inside `MotionStage` (continuous
     properties lerp; discrete properties hold-and-step; the hot lane (step 1)
     renders the last published HarfBuzz composition during frame playback).

**Positive change shipped at Stage 5:** True cross-stage composition — live
animated specimens inside editorial documents, Super-Proof dashboards, and
composed typography inside motion scenes.

---

## Risks & Open Questions

- **Commit J is unverified** (Stage 0 step 2): reproduce the
  `language/*: null` leak before fixing it.
- **Accepted:** JSON already in the new `CompositeStylePatch` order but
  without an envelope (e.g. a copied preset) loads as `v0` and is reversed
  again (Stage 3 step 0). Every new save writes an envelope.
- **Open:** when `t` is committed to state (Stage 5 step 1).
- **Accepted:** hot keys that are composition inputs take the unoptimized
  cold route (Stage 5 step 1).
- **Not yet planned:** animated routing (`purpose-slot-routing.md` §7.1).

---

## Summary Table

| Stage | Primary Deliverable | Key Deletions / Fixes | Risk Gate |
| :--- | :--- | :--- | :--- |
| **0. Safety Net & Hygiene** | Golden parity suite in four commits (jsdom harness on protocol registries + key mapping; `MotionStage`/`Videoproof`; `TypeStage`/`Ramp`; `TypeToolsGrid`), `DEMARCATION_FALLBACK`, Runion contract tests, schema-snapshot drift CI + frozen `v0` fixtures | PPS bugs H & I, StylePatch `language/*: null` leak (J), styler `getDefault` hacks | Baseline + schema drift alarm established |
| **1. Unify Engine & Port `Animanion`** | Strict-TS `lib/js/compositor/`, temporal hot/cold eval *(spike first)*, `Videoproof` + `MotionStage` + aux callers ported, per-cell Grid scope eval | `LocalScopeAnimanion`, `HierarchicalScopeAnimanion`, `DependentValue`, manual `dependencyDepth`, `_applyDimensions` `autoOPSZ` hack | 100% Stage 0 parity (all layouts) |
| **2. Retire PPS & Fix Defaults** | Typed `PropertyKey<T>`, `SubScope<T>`, typed `SyntheticValue` + `NO_VALUE`, 4-step default lookup, lazy-ready `Scope` API (`declaredKeys()` / `peek()` / `materializeAll()`) with eager settlement + always-on structural validation, `evaluationScope: "defining" \| "consuming"`, momentary KeyMoment properties (`propertyModes`) | ~9 `get*PPSMap` factories (incl. `TypeToolsGrid`), `ProcessedPropertiesSystemRecord`, duplicated `getDefaults` & primal-draft hacks, `return null` drop-semantics, implicit whole-scope iteration | 100% Stage 0 parity + `tsc --strict` |
| **3. Overlays, Language Patches & Provenance** | Schema versioning (envelope, `v0 → CURRENT` migrators, strict fixture loading), typed `PurposeKey<T>`, `overlays: OverlayStackModel` (`PatchBindingModel` w/ `defaultApplyMode` + `exportRules`), `boundary: ScopeBoundaryModel` (`mode`, `slotPurposes`, `propagation: 'eigen' \| 'inherit'`, `exportPurposes`, `withholdPurposes`, lazy `WeakMap` auto-ports), scope Patches `SimplePatch`/`CompositePatch` (`scopePatchesSource`), `de`/`en`/`ar` Language Patches, **Provenance Inspector UI** (`scope.explain()`), demand-driven `Scope` evaluation | Eager per-scope settlement, copying `getInheritableProperties()` | Zero-config = 100% Stage 0 parity + multilingual, provenance & overlay tests + evaluation-count probe vs. Stage 2 baseline |
| **4. Slim `Layer`, Plugin Actors & Portable Actors** | `Shell + ownProperties` plugin actors, slim `Layer` (`LayerContainerPatch + overlays`), `'sealed'` portable `Actor`s (incl. `Layer`s) & Slot Inspector UI | `TypeSettingKeyMomentModel` superset bloat on `Layer`, Metamodel `parentFont` wiring, hardcoded `_AbstractDynamicStructModel` root deps | Same serialized actor works in 2+ host contexts; plugin actor needs zero `Layer`/root edits |
| **5. Cross-Stage Embedding & Super-Proof** | Derivation hosts split from the widget tree (two-phase cold pass, `dependsOn` checks) + hot frame lane, `TypeToolsGrid` / `Ramp` as Actors, `TypeStage` ↔ `MotionStage` host-renderer/scheduler embedding | `_styleBackgroundElsewhereFN` hack, manual `resetUpdatedLog()` calls, comment-guarded widget ordering, per-frame `changeState(t)` | 60fps hot actor in `TypeStage` without cold relayout (0 diffs / 0 compositions per hot frame); Super-Proof composition |

## Related Documents

- [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — Target conceptual design for overlays, Language Patches, and shared actors.
- [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) — Stage 1 Step 3 specification for `getPropertyValue`, cold/hot classification, and `LAST_T`.
- [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/) — Stage 3 implementation specification for typed `PurposeKey<T>`, scope Patches, `OverlayStackModel` / `PatchBindingModel`, `ScopeBoundaryModel` (`mode`, `purposePorts`, `propertyRules`, `withholdPurposes`), runtime resolution architecture, `DEMARCATION_INHERITANCE`, and `scope.explain()`.
- [Compositor: Roadmap 2]({{rootPath}}docs/archive/planning/compositor/roadmap-2/) & [Compositor: Roadmap]({{rootPath}}docs/archive/planning/compositor/roadmap/) — Earlier Compositor roadmaps and Stage 6 deferred horizon items.
- [Subsystem Maturity Map]({{rootPath}}docs/planning/overview/maturity-map/) — Overall subsystem maturity across TypeRoof.
- [PPS: Second Analysis]({{rootPath}}docs/planning/pps-system/2026-09-19-second-analysis_Fable-5.1/) — PPS fixes H, I, and G.
- [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/compositor/DEMARCATION_FALLBACK/) — Producer-side fallback specification.
- [Runions: Conceptual Model]({{rootPath}}docs/planning/runions/conceptual-model/) — Runion contracts and contract testing.
