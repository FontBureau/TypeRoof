---
title: 'Compositor — Temporal KeyMoments & Hot/Cold Evaluation (Stage 1 Spike)'
eleventyNavigation:
  parent: Planning
  key: compositor-temporal-keymoments-spike
  title: 'Compositor: Temporal KeyMoments Spike'
  order: 14
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-11-28
---

# {{title}}

*Design specification for Stage 1 Step 3 of [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/): porting `Animanion` (`LocalScopeAnimanion` / `HierarchicalScopeAnimanion`) onto the unified strict-TypeScript scope engine in `lib/js/compositor/` while preserving `getPropertyValue` as the central timeline kernel.*

> **Status:** Design spike (November 2026). Companion to
> [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/)
> and [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/).

---

## 1. Core Decision: Preserve `getPropertyValue` Verbatim

The timeline sampling math in `lib/js/components/animation-animanion.mjs` is
battle-tested and encodes subtle animation invariants that must **not** be
rewritten from scratch. Lift the pure kernel directly into strict TypeScript
(`lib/js/compositor/timeline.ts`):

- `binarySearch(values, target)`
- `getKeyMomentsAnalysis(keyMoments, isLoop, keyMomentPropertyGenerator)`
- `getEasingFunction(keyMoment, propertyName)`
- `interpolate(t, a, b)` (numeric linear interpolation — including the
  `oklch` color component tracks `colorPropertyGen` already flattens today,
  hue linear without shortest arc; deleting the dead `DEPRECATED`
  `interpolateCuloriColors` branch in `animation-animanion.mjs`; discrete
  hold-until-endpoint `t < 1 ? a : b`; extensible per `ValueType<T>.interpolate`
  in Stage 2, e.g. typed `SubScope<ColorValue>` interpolation)
- **`getPropertyValue(fullDuration, isLoop, propertyData, absoluteT, propertyName)`**

### Invariants Preserved by `getPropertyValue`

1. **Zero-duration step transitions:** Multiple keyMoments at the same `momentT`
   are stored as a list in `propertyData.get(momentT)`. Outgoing segments read
   `.at(-1)` and incoming segments read `.at(0)` — enabling crisp step
   changes without transition.
2. **Exact hit (`left === right`):** Returns `.at(-1).propertyValue` without
   dividing by zero.
3. **Loop wrap-around on both ends:**
   - Right of last (`left === null`, `isLoop === true`): wraps `toMomentT = fullDuration + momentTs[0]`.
   - Left of first (`right === null`, `isLoop === true`): wraps `fromMomentT = momentTs[last] - fullDuration`
     (negative offset so duration spans the actual interval between changes).
   - Single-moment zero-duration loop guard (`toMomentT === fromMomentT`):
     returns `fromMomentData.propertyValue` without `0 / 0`.
4. **Non-loop clamping:** Clamps to `.at(-1)` of the first or last defined
   keyMoment when `absoluteT` lies outside the property's sparse range.
5. **Easing ownership:** Easing (like `duration`) is always sourced from
   `toMomentData.keyMoment`.

---

## 2. KeyMoment-Baked vs. Scope-Level `SyntheticValue`s

A KeyMoment defines the **endpoint value at `momentT`**. How that endpoint was
produced (for instance, `autoOPSZ: true` computing `opsz` from `fontSize` at
KeyMoment 0 vs. a manual `opsz: 40` at KeyMoment 1) is **not relevant during
the transition between keyMoments** — `getPropertyValue` simply interpolates
between the resolved value at KM 0 and the resolved value at KM 1.

This produces a clean two-level split replacing `DependentValue` and manual
numeric `dependencyDepth`:

### 2.1 KeyMoment-Baked `SyntheticValue`s (Resolved Cold at `momentT`)

Used when a property generator on a KeyMoment derives an endpoint value from
other properties at that KeyMoment (today's sole production caller:
`axisLocationsGen` in `lib/js/components/layouts/motion-stage.mjs` for
`autoOPSZ` reading `generic/fontSize`).

- Instead of yielding `new DependentValue(dependencyDepth, ...)`, the generator
  yields a standard `SyntheticValue` (e.g., `new SyntheticValue(identity, ['generic/fontSize'])`).
- During cold analysis (`_resolveKeyMomentSynthetics`), tracks containing
  KeyMoment `SyntheticValue`s are topologically ordered with
  `topologicalSortKahn` (deleting manual `dependencyDepth` and
  `DependentValue`).
- Each `SyntheticValue` at `momentT` resolves its inputs against:
  1. Already-resolved local tracks sampled at `momentT` via `getPropertyValue`,
  2. Cold (constant) inherited values from parent scopes / overlays (fixing the
     long-standing `TODO` in `animation-animanion.mjs:521` so `autoOPSZ` can
     inherit a static `fontSize` from a parent `Layer`, `Stage`, or overlay Patch).
- If an optional dependency cannot be resolved (matching `Animanion`'s
  `newPropertyValue === null` skip), that keyMoment entry is omitted from the
  track cleanly.
- **Cache invalidation on cold parent edits:** Because KeyMoment-baked
  `SyntheticValue`s can now read cold inherited values from parent scopes or
  overlays, reusing the local timeline unconditionally when `!hasLocalChanges`
  (as legacy `AnimationLiveProperties` did at `animation-animanion.mjs:997`) is
  no longer safe. Track which cold parent/overlay keys were read during baking
  and re-bake whenever `parentChanged` modifies any of them.
- **Why KeyMoment-baked values cannot read an *animated* parent track:**
  `getLocalTs(globalT)` maps `globalT → childLocalT` forward and can be
  many-to-one (loops, oscillating `numericProperties/t` remapping), so
  `childMomentT → parentT` has no unique inverse.

### 2.2 Scope-Level `SyntheticValue`s / Runions (Evaluated at `globalT`)

Used for cross-property and parent-reactive derivations that are **not**
transitioning between manual keyframe values — e.g. `HorizontalLayoutRunion`,
`AutoLinearLeading`, `Font Harmonization`, dark-mode `GRAD` compensation, or a
scope-level `autoOPSZ` Runion tracking an animated parent `fontSize`.

- Declared at scope level (as in `TypeStage` today), sorted once in cold build
  via `topologicalSortKahn`.
- Evaluated either once in cold build (if all dependencies are cold) or per
  frame at `globalT` against the live `CascadingMap([hotLocal, coldLocal, ...overlays, parentAtParentT])`.

---

## 3. Cold vs. Hot Classification Algorithm

Classification runs **once per Metamodel commit** (top-down from root scope to
leaf scope) and caches immutable metadata on the scope instance:

### Step A — Per-Track Classification (Local `propertyToKeyMoments`)

After KeyMoment-baked `SyntheticValue`s settle into concrete endpoint values:

1. A track is **locally Cold** *if and only if* every entry across all
   `momentT`s in `propertyData` holds the exact same value (`Object.is` /
   immutable identity).
   - **Important loop edge case:** Checking `momentTs.length === 1` is **not**
     sufficient. In a loop with `fullDuration > 0`, a single `momentT` holding
     two zero-duration step entries `[A, B]` where `A !== B` still interpolates
     from `B` (outgoing `.at(-1)`) to `A` (incoming `.at(0)`) across the loop!
     Checking value equality across *all* entries catches this automatically.
2. Cold tracks collapse into a plain `coldLocalMap` (`Map<Key, Value>`) and are
   **never** passed to `getPropertyValue` on animation frames.
3. Tracks with 2+ distinct values stay in `hotTracks` (`Map<Key, PropertyData>`),
   and their keys are added to `localHotKeys`.

### Step B — Dependency Propagation (`topologicalSortKahn`)

Given `upstreamHotKeys` (union of `parent.hotKeys` for inheritable keys and any
active overlay `hotKeys`):

1. Walk scope-level `SyntheticValue`s in pre-sorted Kahn order:
   - If **none** of its dependencies are in `localHotKeys ∪ upstreamHotKeys`:
     evaluate it **once** during cold build and store the result in `coldLocalMap`.
   - If **any** dependency is hot (or if an optional dependency could flip
     availability at `t`): add its output key(s) to `hotSynthetics` (preserving
     Kahn order) and to `this.hotKeys`.
2. `this.hotKeys = localHotKeys ∪ hotSyntheticOutputs ∪ inheritable(upstreamHotKeys)`.
   Note that `TOMBSTONE` on a key in `DEMARCATION_INHERITANCE` blocks that key
   from propagating into children's `upstreamHotKeys`.

### Unified Fast Paths Across All Layouts

| Layout | `hotTracks` | `hotSynthetics` | Per-Frame / Per-Cell Work |
| :--- | :--- | :--- | :--- |
| **`TypeStage` / `Ramp`** | Empty | Empty | Zero-cost return of memoized `coldMap` (preserves `===` identity for `DocumentNodesMeta`) |
| **`MotionStage` / `Videoproof`** | Only animating properties | Only `t`-reachable Runions | `getLocalTs(globalT)` → `getPropertyValue` on `hotTracks` only → run `hotSynthetics` over `CascadingMap([hotLocal, coldMap, parentAtParentT])` |
| **`TypeToolsGrid` cells** | Root is 100% Cold | Only Runions reachable from cell's 1–2 dimension keys | Stack `[cellDimensionValues, rootScope.coldMap]` and evaluate only reachable synthetics (deletes `_applyDimensions` `autoOPSZ` hack; bridges to `ValueSpace`) |

---

## 4. Hierarchical Time Remapping (`LAST_T`) & Inheritance

`HierarchicalScopeAnimanion`'s time remapping and inheritance map directly onto
the unified scope chain:

### 4.1 `getLocalTs(globalT)` & `LAST_T`

Preserved with identical semantics in `lib/js/compositor/timeline.ts`:

- `LAST_T` (`Symbol('LAST_T')`) distinguishes exact end-of-timeline (`t = 1`,
  selecting the final keyMoment) from wrap-around `t % 1 === 0` (`t = 0`).
- Walking root → leaf across the ancestor chain (`scopes[0..n-1]`), starting
  with `ts = [globalT]` (so `ts.length === scopes.length + 1`):
  - **Indexing contract (preserve verbatim):** `scopes[i]` evaluates **its own
    properties** (including `numericProperties/t`) at `ts[i]` (its parent's
    remapped `t`), and appends its outgoing child time as `ts[i + 1]`. Thus
    `getLocalT(globalT)` returns `ts[scopes.length - 1]` (the scope's own
    input `t`, *not* `ts.at(-1)` which is its children's remapped `t`).
  - Each scope samples its own `numericProperties/t` track at `parentT` (if
    present; otherwise passes `defaultParentT` through unchanged).
  - If `rawT === 1 || rawT === LAST_T`, propagate `LAST_T`; otherwise normalize
    `modT = rawT % 1; t = modT < 0 ? 1 + modT : modT`.
  - Final array maps `LAST_T → 1`.
- Because `numericProperties/t` is itself classified Cold/Hot like any other
  track, an ancestor without `numericProperties/t` (or with constant `t`) incurs
  no `getPropertyValue` work.

### 4.2 Inheritance via `CascadingMap` (Replacing `isInheritingPropertyFn`)

Today `HierarchicalScopeAnimanion.getPropertiesFromGlobalT` builds a fresh
`Map` by walking `animanions` backwards and filtering with
`this._isInheritingProperty(property)`.

In the unified engine:

- During Stage 1 (pre-`PropertyKey<T>`), the ancestor projection filters by
  the existing inheritance predicate (identical behavior, zero Stage 0 drift)
  while also honoring `DEMARCATION_INHERITANCE` and `TOMBSTONE`.
- In Stage 2, `PropertyKey.inherit` replaces `isInheritingPropertyFn` entirely,
  and non-inheriting properties skip ancestor layers cleanly via the 4-step
  default lookup.

---

## 5. Preserved Inspector & Consumer APIs

To keep Stage 1 porting mechanical and avoid touching unrelated UI widgets,
the unified temporal scope keeps compatibility facades for:

- `getPropertiesFromGlobalT(globalT)` (including `'[local t]'` metadata until
  UI info panels migrate to an explicit getter)
- `getLocalT(globalT)` and `getLocalTs(globalT)` (with `LAST_T` symbol)
- `getPropertyValuesMapForLocalT(localRelativeT)`
- `getPropertyValuesMapForKeyMoment(keyMomentsKey)` — samples at `momentT =
  keyMomentsKeyToT.get(keyMomentsKey)`, returning the `.at(-1)` outgoing state
  for the KeyMoment Inspector UI
- `tToKeyMoments`, `fullDuration`, `isLoop`, `keyMomentsKeyToT`
  *(Note: legacy `animation-animanion.mjs` attaches `isLoop` and `fullDuration`
  as expando properties directly on the `tToKeyMoments` `Map` — read by
  `axes-math.mjs:551` and `dev-layouts/videoproof-array.mjs:404`. Under strict
  TypeScript, either expose `isLoop` on the scope and update those two callers,
  or carry a typed compatibility wrapper until they migrate.)*

---

## 6. Complete Caller Porting Checklist (Before Deleting `animation-animanion.mjs`)

All direct `Animanion` consumers and re-exports across the repository must be
ported or retired in Stage 1 Steps 4–5 before deleting `animation-animanion.mjs`:

1. **`Videoproof`** — `lib/js/components/layouts/videoproof.typeroof.jsx`
   (smallest full-layout consumer; first end-to-end validation target).
2. **`MotionStage` & Actors** — `lib/js/components/layouts/motion-stage.mjs`,
   `lib/js/components/actors/actors-meta.mjs` (hosts `AnimationLiveProperties`),
   and all actor renderers under `lib/js/components/actors/` (`layer.mjs`,
   `line-of-text.mjs`, `simple-svg.mjs`, `stage.mjs`, `videoproof-array.mjs`,
   `videoproof-contextual/index.typeroof.jsx`, `videoproof-input.typeroof.jsx`).
3. **Timeline & Axes-Math UI** — `lib/js/components/axes-math.mjs` (reads
   `liveProperties.animanion.localAnimanion.keyMomentsKeyToT`, `.fullDuration`,
   and `liveProperties.tToKeyMoments` including `tToKeyMoments.isLoop`) and
   `lib/js/components/ui-time-control-circle.typeroof.jsx` (reads
   `liveProperties.tToKeyMoments` and `liveProperties.fullDuration`).
4. **Task automations** — `lib/js/components/task-automations/inchworm.mjs`
   (reads `getPropertiesFromGlobalT(0)`, `LAST_T`, and `mainAxisDefaultT`; note
   `compare-line.mjs` has analogous calls currently commented out).
5. **Shared UI helpers & re-exports** —
   `lib/js/components/language-tags.typeroof.jsx` (reads
   `properties.animanion.getPropertiesFromGlobalT(0)`) and
   `lib/js/components/animation-fundamentals.mjs` (re-exports
   `./animation-animanion.mjs`; relocate `EasingFunctionModel` and
   `keyMomentBaseModelMixin` out of `animation-animanion.mjs` before deletion).
6. **Dev layouts** — `lib/js/components/dev-layouts/example-key-moments.mjs`,
   `lib/js/components/dev-layouts/example-react.mjs` (imports
   `LocalScopeAnimanion` and `AnimationLiveProperties`), and
   `lib/js/components/dev-layouts/videoproof-array.mjs` (port or retire if
   obsolete).

---

## 7. Verification Criteria (Stage 1 Gate)

1. **Pure unit tests (`timeline.test.ts`):** zero-duration step pairs, loop
   wrap-around left & right, single-moment loop with zero duration and with
   two distinct step values, non-loop clamping, `LAST_T` propagation,
   `getLocalTs` `ts[i]` vs. `ts[i + 1]` indexing (and `getLocalT` returning
   `ts[n - 1]`), negative `rawT` modulo, `KeyMoment`-baked `autoOPSZ`
   transitioning into manual `opsz`, and re-baking invalidation when a cold
   parent `fontSize` changes.
2. **Stage 0 golden parity suite:** 100% frame-by-frame numerical parity across
   `MotionStage`, `Videoproof`, `TypeStage`, `TypeToolsGrid`, and `Ramp` for
   `t ∈ {0, 0.25, 0.5, 0.75, 1.0}`, `LAST_T`, and `getPropertyValuesMapForKeyMoment`.
3. **Cold/hot efficiency assertion:** confirm `getPropertyValue` is never
   invoked for Cold tracks during `getPropertiesFromGlobalT`, and static
   `TypeStage` scopes return identical `===` map references across ticks.

---

## 8. Momentary KeyMoment Properties (Stage 2 Extension)

*Roadmap 3, Stage 2 step 7. Builds on typed property keys and the 4-step
default chain (Stage 2 steps 1–2); Stage 1 keeps `getPropertyValue` verbatim.*

### 8.1 Problem

A KeyMoment property is sparse: `getPropertyValue` interpolates between the
nearest KeyMoments that set it and clamps (non-loop) or wraps (loop) beyond
them. A value meant for one KeyMoment therefore leaks: set only on KM 1, it
holds for the whole timeline; with a pinned value on KM 0, it fades back
across every later KeyMoment of a loop. The `Styles` Layer in
`docs/states-library/demos/decovar-specimen.json` (19 KeyMoments, one Decovar
style each) therefore sets all 15 axes on every KeyMoment: 285 axis values,
33 of them non-zero.

### 8.2 Modes & Configuration

| Mode | Meaning |
| :--- | :--- |
| `sustained` (default, today) | The value belongs to the property's `propertyData`: interpolate to the adjacent KeyMoments that set the property, clamp or wrap beyond them. |
| `momentary` | The value applies at its KeyMoment only; adjacent KeyMoments read the **baseline** unless they set the property themselves. |

```js
export const PropertyModeModel = _AbstractEnumModel.createClass(
        "PropertyModeModel",
        ["sustained", "momentary"],
        "sustained",
    ),
    PropertyModeOrEmptyModel = _AbstractSimpleOrEmptyModel.createClass(PropertyModeModel),
    // Keyed by SubScope entry key (axis tag "BLDA", OKLCH channel "L").
    EntryModesModel = _AbstractOrderedMapModel.createClass(
        "EntryModesModel",
        PropertyModeModel,
    ),
    PropertyModeRuleModel = _AbstractStructModel.createClass(
        "PropertyModeRuleModel",
        ["mode", PropertyModeOrEmptyModel], // empty: defer to the next level
        ["entries", EntryModesModel],       // SubScope<T> properties only
    ),
    // Keyed by PropertyKey.id ("axesLocations", "textColor"; no "/").
    PropertyModesModel = _AbstractOrderedMapModel.createClass(
        "PropertyModesModel",
        PropertyModeRuleModel,
    );
// KeyMoment: ["propertyModes", PropertyModesModel]
// Actor:     ["defaultPropertyModes", PropertyModesModel] // default for all of its KeyMoments
```

- **Resolution per property (and entry):** KeyMoment entry → KeyMoment
  property → actor entry → actor property → `sustained`.
- Today's flat names map onto the two levels (`axesLocations/BLDA` →
  `axesLocations` › `BLDA`, `colors/textColor/L` → `textColor` › `L`), so map
  keys never contain `/`. Unknown ids and entry keys are kept, ignored and
  flagged in the UI, not rejected (axis tags depend on the font; see
  [Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/) §4).
- Modes apply to a KeyMoment scope's whole contribution, including properties
  from its `overlays`
  ([Compositor: Purpose & Slot Routing]({{rootPath}}docs/planning/compositor/purpose-slot-routing/) §7.1).

### 8.3 Baseline

The baseline of property `p` at `t` is what the actor scope resolves for `p`
without its momentary values:

1. `p`'s `sustained` values on other KeyMoments, sampled at `t` by
   `getPropertyValue` (unchanged);
2. otherwise the rest of the cascade at `t` (overlays, parent) →
   `DEMARCATION_FALLBACK` → `PropertyKey.defaultValue`; for axes, the font's
   default location (`axisRanges[tag].default`).

Because step 2 ends at a default, every registered property has a baseline.
The baseline is sampled at the current `t`, not baked at `momentT`, so an
animated parent value works as a baseline (no conflict with §2.1).

### 8.4 Evaluation

Between adjacent KeyMoments `KM j` and `KM j+1`, each side contributes its
momentary value for `p` if it has one, otherwise `baseline(t)`; the two are
combined with today's `interpolate` and `KM j+1`'s easing. If neither side is
momentary, `p` is `baseline(t)`.

- Edges are continuous; consecutive momentary values interpolate directly
  (decovar "Flared" → "Flared Open", both `TRMB = 1000`).
- Discrete values (`textRun`, enums) keep today's hold: the momentary value
  shows from its KeyMoment until the next one.
- Adjacency follows KeyMoment order, wrapping in loops; zero-duration
  KeyMoments keep today's `.at(0)` / `.at(-1)` step semantics.
- Entries stay independent: a momentary `BLDA` entry of `axesLocations` leaves the
  other axes on their own values (`SubScope` merge `"entries"`).

### 8.5 Implementation & Verification

- `getPropertyValue` stays verbatim and samples only `sustained` values;
  momentary values are collected per property (`momentT` → value, like
  `propertyData`) and combined by a thin wrapper.
- A property with any momentary value is Hot (§3).
- Default `sustained` is today's behavior: no schema migration, no Stage 0
  drift.
- Unit tests (`timeline.test.ts`): rise and fall against a constant and an
  animated baseline, consecutive momentary values, discrete hold, loop wrap,
  zero-duration KeyMoments, and precedence of entry vs. property modes between
  KeyMoment and actor.
- Pilot fixture: a copy of `decovar-specimen.json` whose `Styles` Layer sets
  `defaultPropertyModes: { axesLocations: { mode: "momentary" } }` and keeps
  only the axis values that differ from the font's default locations (the
  §8.3 baseline) renders frame-identical to the original.

## Related Documents

- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) — Full staged execution plan (Stage 1 Steps 1–7; Stage 2 step 7 for §8).
- [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — Target overlay, Domain Patch, and shared-actor architecture.
- [Compositor: Roadmap]({{rootPath}}docs/archive/planning/compositor/roadmap/) — Original hot/cold and `ValueSpace` design notes.
