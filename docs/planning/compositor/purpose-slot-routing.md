---
title: 'Compositor — Purpose, Slot & Overlay Routing Specification (Stage 3)'
eleventyNavigation:
  parent: Planning
  key: compositor-purpose-slot-routing
  title: 'Compositor: Purpose & Slot Routing'
  order: 15
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-11-30
---

# {{title}}

*Implementation specification for Stage 3 of [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/): typed `PropertyKey<T>` / `PurposeKey<T>` identity, `CascadingMap`-based `purposeChain` lookup, `boundaryMode` (`open` / `sealed`), `PackBindingModel` / `CompositorConfigModel` Metamodel schema, `DEMARCATION_INHERITANCE` integration, and lazy provenance inspection.*

> **Status:** Implementation specification (November 2026). Companion to
> [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/),
> [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/), and
> [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/).

---

## 1. Typed Scope Keys: `ValueType<T>`, `PropertyKey<T>`, and `PurposeKey<T>`

To avoid PPS-style string-splitting and forbidden separator characters,
`CascadingMap` keys are **frozen object references** matched by `===` identity.

```ts
export interface ValueType<T> {
    readonly id: string;                           // e.g. "font", "color", "length", "time", "metrics", "number"
    readonly interpolate?: (t: number, a: T, b: T) => T;
    readonly equals?: (a: T, b: T) => boolean;
    readonly __phantom?: T;                        // compile-time only
}

export interface ScopeKeyBase<T> {
    readonly valueType: ValueType<T>;
    readonly inherit: boolean;                     // PropertyKey: per-property; PurposeKey: always true
    readonly __phantom?: T;                        // compile-time only
}

export interface PropertyKey<T, HasDefault extends boolean = boolean>
    extends ScopeKeyBase<T> {
    readonly kind: "property";
    readonly id: string;                           // canonical serialized id, e.g. "typeroof/font"
    readonly discrete: boolean;
    readonly hasDefault: HasDefault;               // true when defineProperty supplied defaultValue
    readonly defaultValue?: T;
}

export interface PurposeKey<T> extends ScopeKeyBase<T> {
    readonly kind: "purpose";
    readonly name: string;                         // ANY string: "heading", "ar:heading", "my/accent"
    readonly inherit: true;                        // purposes always inherit unless tombstoned/sealed
}

export type ScopeKey<T = unknown> = PropertyKey<T> | PurposeKey<T>;

// Interned per (valueType, name) pair: identical inputs return the exact same object reference.
export function purposeKey<T>(valueType: ValueType<T>, name: string): PurposeKey<T>;
```

### Key Properties of This Design

1. **Zero untyped values & zero separator collisions:** Purpose names are
   arbitrary strings — nothing is split on `:` or `/`. Because `PurposeKey<T>`
   is interned by `(valueType, name)`:
   - `purposeKey(VALUE_FONT, "heading")` and `purposeKey(VALUE_COLOR, "heading")`
     are **distinct keys** and coexist cleanly in the same `CascadingMap`.
   - `FONT` (`PropertyKey`) and `purposeKey(VALUE_FONT, "typeroof/font")`
     (`PurposeKey`) are also distinct keys.
   - Multiple properties share a `ValueType<T>` (`textColor`, `backgroundColor`,
     `strokeColor`, `fillColor` all share `VALUE_COLOR`), so any color property
     can bind to `purposeKey(VALUE_COLOR, "accent")`, while a `font` slot can
     **never** hit a color purpose.
2. **Why `PropertyKey<T>` and `PurposeKey<T>` stay distinct in `kind` while unified as `ScopeKey<T>`:**
   - **Distinct `kind`:** `PropertyKey<T>` is a closed, schema-defined
     rendering/model slot with its own `inherit` policy and `defaultValue`
     (e.g., `BACKGROUND_COLOR` has `inherit: false` so child boxes don't paint
     opaque backgrounds). `PurposeKey<T>` is an open, user-defined routing bus
     with `inherit: true` and **no `defaultValue`** (so a miss advances
     `purposeChain`, and `applyMode: "export-only"` never clobbers real
     properties).
   - **Unified `ScopeKey<T>` engine:** Below routing, `CascadingMap`, lazy
     `_synthCache`, `SyntheticValue.dependencies`, `DEMARCATION_INHERITANCE`,
     `TOMBSTONE` withholding, and `Scope` read/inspection methods (`get`,
     `has`, `declaredKeys`, `peek`, `explain`) all accept `ScopeKey<T>`
     uniformly — so Runions (e.g., Dark-Mode `GRAD`, Font Harmonization) can
     depend directly on `purposeKey(VALUE_POLARITY, "polarity")` or
     `purposeKey(VALUE_METRICS, "host-reference")` without inventing dummy
     `PropertyKey`s.
3. **Core purposes as a starter list, open to users & plugins:** Core purpose
   names (`"body"`, `"heading"`, `"mono"`, `"foreground"`, `"background"`,
   `"accent"`, `"polarity"`, `"playback-time"`, `"available-width"`,
   `"host-reference"`) form a default starter vocabulary; users and plugins can
   introduce any purpose name freely (optionally tracked in a central registry
   for UI autocomplete).
4. **Clean serialization boundary:** Metamodel state (`CompositorConfigModel`,
   `PackBindingModel`) stores only plain strings (`propertyId`, `valueTypeId`,
   `purposeName`). Runtime resolves `propertyId → PropertyKey` and interns
   `purposeKey(prop.valueType, name)`.

---

## 2. Lookup Semantics: Composed `CascadingMap` + `purposeChain` First-Hit

All active overlay layers attached to a scope and its inherited ancestor layers
compose into **one `CascadingMap`** (author-defined overlay order = layer
precedence; higher layer wins per `ScopeKey<T>`).

- **Ordinary inheritable properties** (`languageTag`, `direction`,
  `horizontalLayout`, `leading`, `textCompositionAlgorithm`, `markStyleLinks`)
  inherit directly by `PropertyKey<T>` — no purpose aliases needed.
- **`slot` resolution (`purposeChain`):** For a `PropertyKey<T>` (or
  `PurposeInlet`) with `purposeChain: readonly string[]`, walk `purposeChain`
  in order against the composed `CascadingMap`, looking up
  `purposeKey(prop.valueType, name)`. **First hit wins.**
- **Multi-purpose packs work in two ways:**
  1. One property on a `SimplePack` exports to multiple purposes (e.g., `ar`'s
     `font` sets `exportAs: ["body", "heading"]`), or
  2. A `CompositePack` composes separate `SimplePack`s exporting different
     properties to different purposes (e.g., `[NaskhPack (→ body),
     KufiPack (→ heading)]`).
- **Overlays inject only where attached:** Overlays are **not** re-stacked on
  unchanged descendants (no `wholeSubtree` / CSS `!important` mechanism).
  Normal `CascadingMap` inheritance carries them downward without clobbering
  intermediate `TypeSpec` overrides.
  - Because `LanguageTagModel` is styler-owned (flowing *out* to DOM via
    `languageTagGen`, not read back from content), switching language on a
    document section or mark works simply by attaching `PackRef("ar")` (which
    sets `LanguageTagModel = ar`, `direction = rtl`, Arabic fonts, and
    `markStyleLinks`).

---

## 3. Boundaries (`open` / `sealed`) & Universal `local-first` Resolution

`CompositorConfigModel.boundaryMode` controls **only the inbound wall**
(parent/host → this scope):

- **`"open"`** *(default for `TypeSpec` trees and regular `MotionStage` layers
  — guarantees zero-config parity)*: unlisted `PropertyKey.inherit === true`
  properties inherit normally from parent/overlays, **and** explicit `slot`s /
  `eigen` rules work alongside them.
- **`"sealed"`** *(default for reusable/packaged Actor boundaries)*: **no**
  automatic inheritance crosses from the host; **only** explicit `slot` rules
  and effective `purposeInlets` cross the inbound wall. Outbound flow to the
  actor's own `open` children is unaffected and controlled uniformly by
  `DEMARCATION_INHERITANCE`.

### Universal `local-first` Precedence

Consistent with TypeRoof's `OrEmpty` fields and CSS intuition, a local value
always wins over inherited/slotted values; clearing the field (`OrEmpty` →
empty) frees it back up to its slot or inheritance:

| Effective Input Mode | Resolution Order |
| :--- | :--- |
| **`slot`** (explicit in `open` or `sealed`) | `1. local value` → `2. purposeChain match on composed CascadingMap` → `3. DEMARCATION_FALLBACK` → `4. PropertyKey.defaultValue` |
| **`eigen`** (explicit in `open`, or unlisted in `sealed`) | `1. local value` → `2. DEMARCATION_FALLBACK` → `3. PropertyKey.defaultValue` |
| **Unlisted in `open`** | `1. local value` → `2. normal CascadingMap inheritance (only if PropertyKey.inherit)` → `3. DEMARCATION_FALLBACK` → `4. PropertyKey.defaultValue` |

*(Standalone actor previews supply host context via the library/preview host
scope so authors test live slot binding directly.)*

---

## 4. Metamodel Implementation Proposal

### Design Rules

- **Non-destructive toggling:** Toggling `inputMode`, `applyMode`, `blocked`,
  or `boundaryMode` **never clears** `purposeChain`, `exportAs`,
  `hostPurposeChain`, or `purposeInlets`. Inactive lists are preserved in state
  (dimmed in UI, ignored at runtime) so authors can A/B toggle without losing
  configuration.
- **`SimplePack` stays pure domain properties:** Export routing lives in **one
  place only** — on `PackBindingModel` (reused identically for both
  `CompositorConfigModel.overlays` and `CompositePack` items).
- **Key validation & lax `PackRef` links:** Keys in `propertyRules` and
  `exportRules` validate strictly against registered `PropertyKey`s via
  `validateKeyFn` so typos or missing plugins fail early *(relaxable later if
  missing-plugin tolerance is desired)*. By contrast, `PackRef.packKey` uses a
  plain `StringModel` resolved against `packsSource` at runtime (matching
  `stylePatchLinkModelMixin` and `CompositeStylePatchModel` in
  `lib/js/components/type-spec/models.mjs`):
  1. `PacksMapModel` **is** `packsSource` and cannot take itself as an
     `InternalizedDependency("packsSource")` during `metamorphose`, so
     `CompositePack → PackRef` already requires plain string keys; using one
     shared `PackRef` model keeps `OverlaySourceModel` and `PackBindingModel`
     identical everywhere.
  2. Avoiding an `InternalizedDependency("packsSource")` on actors preserves
     full structural sharing on the Actor/TypeSpec tree when a Pack is edited
     (instead of forcing `metamorphose` to rebuild the whole tree on every pack
     tweak), and lets authors rename/restructure Packs or paste Actors across
     documents without crashing deserialization.
  3. Missing targets are surfaced explicitly at read time (Provenance Inspector
     / UI diagnostic badge) and checked by Stage 0 preset validation tests.
- **Auto-discovered `purposeInlets` internalized via two-level `WeakMap`:**
  Nested composite actors do **not** require intermediate `open` layers to
  re-declare slots, and `compositorConfig.purposeInlets` stores **only explicit
  author overrides/blocks**. Because `PackRef` resolves against `packsSource` by
  string key (so editing a referenced Pack leaves referencing `Actor` and
  `CompositePack` identities structurally shared), effective inlets and pack
  exports are cached with `packsSource` as the outer key:
  - `WeakMap<ImmutableSimplePackState, ReadonlySet<PropertyKey>>` (pure, never
    stale across `packsSource` edits),
  - `WeakMap<ImmutablePacksMapState, WeakMap<ImmutablePackState, ExportedPurposes>>`,
  - `WeakMap<ImmutablePacksMapState, WeakMap<ImmutableActorState, EffectiveInlets>>`
    (bottom-up on immutable states: subtracts local `propagateAs` and
    overlay/pack exports at each node, merges explicit overrides/blocks, and
    keeps O(edited spine) reuse while `packsSource` is unchanged; old
    `packsSource` snapshots GC automatically).

### Metamodel Definitions

```js
/**
 * Controls whether a bound Pack writes to PropertyKey<T>, publishes typed
 * PurposeKey(s), or both.
 *   'direct'      — apply to PropertyKey<T> only (exportAs preserved, inactive)
 *   'export-only' — publish PurposeKey(s) in exportAs; do not touch PropertyKey<T>
 *   'both'        — apply to PropertyKey<T> AND publish exportAs PurposeKey(s)
 */
export const PackApplyModeModel = _AbstractEnumModel.createClass(
        "PackApplyModeModel",
        ["direct", "export-only", "both"],
        "direct",
    ),
    PurposeNameListModel = _AbstractListModel.createClass(
        "PurposeNameListModel",
        StringModel,
    ),
    PackExportRuleModel = _AbstractStructModel.createClass(
        "PackExportRuleModel",
        // How this property from the bound Pack enters the overlay layer.
        ["applyMode", PackApplyModeModel],
        // Purpose names published under (prop.valueType, name) when applyMode !== 'direct'.
        ["exportAs", PurposeNameListModel],
    ),
    // Keyed strictly by registered PropertyKey.id.
    // (NOTE: relaxing validateKeyFn could be an option later if lax missing-plugin tolerance is desired.)
    // Properties absent from exportRules default to { applyMode: 'direct', exportAs: [] }.
    PackExportRulesMapModel = _AbstractOrderedMapModel.createClass(
        "PackExportRulesMapModel",
        PackExportRuleModel,
        { validateKeyFn: validateRegisteredPropertyId },
    );

/**
 * PackModel uses createDynamicModel with staticTypes = null (availablePackTypes
 * injected via InternalizedDependency — same pattern as AxesMathItemModel in
 * lib/js/components/axes-math-models.mjs and dynamic-types-pattern.mjs).
 * Defining PackModel and PacksMapModel first avoids module-load circularity when
 * CompositePackModel contains OverlayStackModel → InlinePack → PackModel, and lets
 * Stage 4 register plugin Pack types into availablePackTypes dynamically.
 * (Stage 4 replaces the static moreDependencies list with the host-registry dependency.)
 */
export const { PackModel, createPack, deserializePackModel } = createDynamicModel(
        "Pack",
        null,
        [],
        ["font", "installedFonts"],
    ),
    PacksMapModel = _AbstractOrderedMapModel.createClass(
        "PacksMapModel",
        PackModel,
    );

/**
 * Overlay / CompositePack source variants (only two kinds):
 *   1. PackRef:    reference to a named Pack in packsSource via plain StringModel
 *                  (no InternalizedDependency("packsSource"): PacksMapModel cannot
 *                  depend on itself, and avoiding packsSource on actors preserves
 *                  structural sharing when Packs are edited — matching
 *                  stylePatchLinkModelMixin & CompositeStylePatchModel in
 *                  lib/js/components/type-spec/models.mjs). Resolved at runtime
 *                  against packsSource with a visited-keys Set to skip A → B → A
 *                  cycles (matching CompositeStylePatch in
 *                  lib/js/components/layouts/type-stage/live-properties.typeroof.jsx);
 *                  missing targets are tolerated at runtime and flagged in the
 *                  Provenance Inspector / UI.
 *   2. InlinePack: anonymous inline Domain Pack (e.g. on a Layer or KeyMoment)
 */
const PackRefOverlaySourceModel = _AbstractStructModel.createClass(
        "PackRefOverlaySourceModel",
        ["packKey", StringModel],
    ),
    InlinePackOverlaySourceModel = _AbstractStructModel.createClass(
        "InlinePackOverlaySourceModel",
        ["pack", PackModel], // Dynamic struct from availablePackTypes (SimplePack | CompositePack)
    );

export const { OverlaySourceModel } = createDynamicModel(
        "OverlaySource",
        [
            ["PackRef", "Pack Reference", PackRefOverlaySourceModel],
            ["InlinePack", "Inline Pack", InlinePackOverlaySourceModel],
        ],
        [],
        // Forward dependencies needed by InlinePack through DynamicOverlaySourceModel
        // until Stage 4 replaces manual dynamic-struct dependency lists with a host registry.
        ["availablePackTypes", "font", "installedFonts"],
    );

/**
 * Shared binding struct reused by BOTH CompositorConfigModel.overlays
 * and CompositePack.items — both ordered highest-precedence first
 * (matching CascadingMap).
 */
export const PackBindingModel = _AbstractStructModel.createClass(
        "PackBindingModel",
        // Human-readable label shown in overlay stack UI & Provenance Inspector.
        ["label", StringOrEmptyModel],
        // Non-destructive toggle for A/B comparison & QA passes.
        ["enabled", BooleanDefaultTrueModel],
        // Concrete pack source (PackRef | InlinePack).
        ["source", OverlaySourceModel],
        // Single home for pack export routing; SimplePack stays pure domain properties.
        // (NOTE: binding-level default applyMode is intentionally omitted for now —
        // properties absent from exportRules default to 'direct'. Revisit if binding
        // an entire Pack purely as 'export-only' without listing properties is needed.)
        ["exportRules", PackExportRulesMapModel],
    ),
    OverlayStackModel = _AbstractListModel.createClass(
        "OverlayStackModel",
        PackBindingModel,
    ),
    // CompositePackModel is registered into availablePackTypes alongside SimplePack
    // models (TypographyPackModel, etc.) after OverlayStackModel is defined.
    CompositePackModel = _AbstractStructModel.createClass(
        "CompositePackModel",
        ["items", OverlayStackModel],
    );

/**
 * Per-property input & outbound propagation rule on a scope.
 */
export const PropertyInputModeModel = _AbstractEnumModel.createClass(
        "PropertyInputModeModel",
        ["eigen", "slot"],
        "eigen",
    ),
    PropertyInputModeOrEmptyModel =
        _AbstractSimpleOrEmptyModel.createClass(PropertyInputModeModel),
    PropertyRoutingRuleModel = _AbstractStructModel.createClass(
        "PropertyRoutingRuleModel",
        // empty   → follow scope's boundaryMode ('open' → inherit, 'sealed' → eigen)
        // 'eigen' → block inheritance & overlays; local → fallback → default
        // 'slot'  → local-first, then walk purposeChain on (prop.valueType, name)
        ["inputMode", PropertyInputModeOrEmptyModel],
        // Consulted when inputMode === 'slot'; preserved (not cleared) when toggled off.
        ["purposeChain", PurposeNameListModel],
        // Re-exports this scope's settled value to descendants via DEMARCATION_INHERITANCE.
        ["propagateAs", PurposeNameListModel],
        // Opt-in partial merge for SubScope<T>; empty / false = inherit as a unit.
        ["partialOverride", BooleanOrEmptyModel],
    ),
    // Keyed strictly by registered PropertyKey.id.
    // (NOTE: relaxing validateKeyFn could be an option later if lax missing-plugin tolerance is desired.)
    PropertyRoutingRulesMapModel = _AbstractOrderedMapModel.createClass(
        "PropertyRoutingRulesMapModel",
        PropertyRoutingRuleModel,
        { validateKeyFn: validateRegisteredPropertyId },
    );

/**
 * Typed purpose identifier pair (no separator string parsing).
 */
export const TypedPurposeRefModel = _AbstractStructModel.createClass(
        "TypedPurposeRefModel",
        // Registered ValueType.id ("font", "color", "length", "time", "metrics", ...).
        ["valueTypeId", StringModel],
        // Arbitrary purpose name string.
        ["purposeName", StringModel],
    ),
    // Explicit purposes withheld from descendants via TOMBSTONE in DEMARCATION_INHERITANCE.
    // Deduplicated on (valueTypeId, purposeName) via CoherenceFunction.
    WithholdPurposesListModel = _AbstractListModel.createClass(
        "WithholdPurposesListModel",
        TypedPurposeRefModel,
    );

/**
 * Explicit author override or block for a typed purpose crossing a 'sealed' wall.
 * Auto-discovered unbound child slots are NOT stored here — they are computed
 * lazily on read via WeakMap<ImmutablePacksMapState, WeakMap<ImmutableActorState, EffectiveInlets>>
 * (with pack exports cached in WeakMap<ImmutablePacksMapState, WeakMap<ImmutablePackState, ExportedPurposes>>
 * and pure SimplePack keys in WeakMap<ImmutableSimplePackState, ReadonlySet<PropertyKey>>)
 * and merged with these explicit entries.
 */
export const PurposeInletModel = _AbstractStructModel.createClass(
        "PurposeInletModel",
        ["valueTypeId", StringModel],
        ["localPurposeName", StringModel],
        // Explicitly seals off an auto-discovered child slot; hostPurposeChain preserved.
        ["blocked", BooleanModel],
        // Host purposes consulted when blocked === false (e.g. ["display", "heading", "body"]).
        ["hostPurposeChain", PurposeNameListModel],
    ),
    PurposeInletsListModel = _AbstractListModel.createClass(
        "PurposeInletsListModel",
        PurposeInletModel,
    );

export const BoundaryModeModel = _AbstractEnumModel.createClass(
        "BoundaryModeModel",
        // 'open':   normal inheritance + slots (default; zero-config parity)
        // 'sealed': no automatic inheritance; explicit slots & effective purposeInlets only
        ["open", "sealed"],
        "open",
    ),
    /**
     * Serializable routing & overlay configuration on a scope.
     * Empty default state = zero-config parity.
     */
    CompositorConfigModel = _AbstractStructModel.createClass(
        "CompositorConfigModel",
        ["boundaryMode", BoundaryModeModel],
        ["overlays", OverlayStackModel],
        ["propertyRules", PropertyRoutingRulesMapModel],
        ["purposeInlets", PurposeInletsListModel],
        ["withholdPurposes", WithholdPurposesListModel],
        // Deduplicate purposeInlets on (valueTypeId, localPurposeName) and
        // withholdPurposes on (valueTypeId, purposeName).
        CoherenceFunction.create(
            ["purposeInlets", "withholdPurposes"],
            function dedupeTypedPurposeLists({ purposeInlets, withholdPurposes }) {
                dedupeListByKey(purposeInlets, (item) =>
                    `${item.get("valueTypeId").value}\0${item.get("localPurposeName").value}`);
                dedupeListByKey(withholdPurposes, (item) =>
                    `${item.get("valueTypeId").value}\0${item.get("purposeName").value}`);
            },
        ),
    );
```

### Nested Sealed Actor Example (`WeakMap` Auto-Inlets)

```
Host Stage (exports: font:body = Garamond, font:heading = DisplaySans, color:accent = Red)
  └─ Composite Actor Root [boundaryMode: "sealed"]
       propertyRules: typeroof/font ← slot(["body"])           // inherited by all open children
       auto-inlets (WeakMap):
         font:heading ← ["heading"]                            // auto-discovered from Title
         color:accent ← ["accent"]                             // auto-discovered from Badge
       (author can override hostPurposeChain or set blocked: true in purposeInlets)
       └─ Intermediate Layer [boundaryMode: "open"]            // zero routing config needed
            ├─ BodyText [open]                                 // zero config; inherits Garamond
            ├─ Title [open]: typeroof/font ← slot(["heading"]) // → DisplaySans
            └─ Badge [open]: typeroof/bgColor ← slot(["accent"]) // → Red
```

---

## 5. `DEMARCATION_INHERITANCE` & `TOMBSTONE` Unification

Outbound projection (`getInheritableProperties()`) handles both built-in Runion
policies and author `CompositorConfig` through the exact same
`DEMARCATION_INHERITANCE` channel:

1. **`propagateAs`:** For each rule with non-empty `propagateAs`, emit
   `[purposeKey(prop.valueType, name), new SyntheticValue(identity, [prop]), DEMARCATION_INHERITANCE]`.
   - Re-exports the scope's settled own value to children **without
     self-clobbering** (e.g., a German block reads its parent's
     `metrics:host-reference` while publishing its own settled metrics as
     `metrics:host-reference` for an embedded Arabic blockquote).
   - Explicit `CompositorConfig` controls override built-in policy generators
     on the same key (matching existing `scope-resolution.mjs` semantics).
2. **`withholdPurposes` (`TOMBSTONE`):** Each entry emits
   `[purposeKey(valueType, purposeName), TOMBSTONE, DEMARCATION_INHERITANCE]`,
   removing that purpose from `getInheritableProperties()` so descendants fall
   through to the next entry in their `purposeChain` (e.g., withholding an
   ancestor's `color:accent` or a lower Latin `font:heading`).
3. **Clean inbound / outbound separation:** `boundaryMode: "sealed"` governs
   inbound inheritance only; `DEMARCATION_INHERITANCE` (`propagateAs` +
   `withholdPurposes` + Runion policies) governs outbound projection only.
4. **Defining-scope vs. opt-in reading-scope (`late`) `SyntheticValue`s:**
   - `propagateAs` synthetics are **always defining-scope** (never `late`): a
     parent exporting `metrics:host-reference` must publish its own settled
     metrics, not re-evaluate against the child.
   - If an opt-in `late` (`evaluationScope: "reading"`) `SyntheticValue` is
     routed via a purpose or inherited across a **`sealed`** boundary, either
     settle it at the `sealed` inlet boundary or restrict purpose-routed `late`
     synthetics to dependencies available in the reading scope (otherwise
     bottom-up auto-inlet discovery cannot predict host-dependent formulas).
     In `MotionStage`, any `late` synthetic inherited from a Cold ancestor
     whose dependency is Hot in a child must also be promoted into the child's
     `hotDependencyOrder`.

---

## 6. Cold Routing vs. Hot Temporal Values & Lazy Provenance

### 6.1 Cold Routing Fast Path *(Cautionary Remark: Requires Further Review)*

- **Fast path (static routing):** When `CompositorConfig` and overlay Pack
  types do not change across `keyMoments`, slot and inlet wiring resolves
  **once in Cold build**:
  - If the bound upstream key is in `upstreamHotKeys` (e.g., a parent `Layer`
    animates `textColor` with `propagateAs: ["accent"]`, or an animated
    `InlinePack` on a `KeyMoment` exports an interpolated purpose track), the
    local property is automatically marked **Hot** and reads live values at `t`
    without re-walking `purposeChain` per frame.
  - If the bound upstream key is **Cold**, the slot settles directly into
    `coldLocalMap` with zero per-frame cost.
- **Cautionary remark (*requires further review before Stage 3 implementation*):**
  If a `KeyMoment` swaps a **dynamic struct** during animation (for example,
  switching an attached Pack type, `PackRef`, or Runion algorithm between
  KeyMoment 0 and KeyMoment 1 via discrete hold-and-step), the set of produced
  keys or exported purposes can vary with `t`. Stage 3 implementation must
  review this case explicitly — likely detecting `routingVariesWithT` during
  Cold analysis and falling back to per-`t` slot resolution only on scopes
  where `keyMoments` actually swap routing or Pack types.

### 6.2 Scope Inspection API (`peek`, `declaredKeys`, `explain`, Read Tracking)

Because Stage 2 makes `Scope` evaluation **deeply demand-driven** across
overlays and ancestors (via lazy outbound `DEMARCATION_INHERITANCE` facades and
direct `CascadingMap` walks) and removes implicit whole-scope iteration
(`[Symbol.iterator]`, `entries()`, `values()`, `forEach()`, `size`), the hot
and inspection surface of `Scope` is explicitly separated:

```ts
export type PeekStatus =
    | "plain"        // literal value (no SyntheticValue computation)
    | "resolved"     // SyntheticValue already evaluated and cached
    | "absent"       // SyntheticValue already evaluated and returned NO_VALUE
    | "unevaluated"  // SyntheticValue declared, never yet executed
    | "unset";       // no local/overlay/inherited/fallback entry (only defaultValue)

export interface PeekResult<T> {
    readonly key: ScopeKey<T>;
    readonly status: PeekStatus;
    readonly value?: T;               // present only when status is 'plain' | 'resolved'
    readonly mayDecline?: boolean;    // true when status === 'unevaluated' and synth may return NO_VALUE
    readonly sourceKind:
        | "local"
        | "synthetic"
        | "overlay"
        | "slot"
        | "inherited"
        | "fallback"
        | "default"
        | "unset";
    readonly sourceLayer?: string;    // e.g. "overlay:Arabic Pack", "ancestor:article"
    readonly matchedPurpose?: string; // for 'slot': first matching purposeChain entry (without forcing)
    readonly blockedBy?: "eigen" | "sealed" | "tombstone";
}

export interface PropertyProvenance<T> {
    readonly key: ScopeKey<T>;
    readonly value: T | undefined;
    readonly sourceKind:
        | "local"
        | "synthetic"
        | "overlay"
        | "slot"
        | "inherited"
        | "fallback"          // DEMARCATION_FALLBACK
        | "default"           // PropertyKey.defaultValue (PropertyKey only)
        | "unset";
    readonly sourceLayer?: string;        // e.g. "overlay:Arabic Pack", "parent:blockquote"
    readonly matchedPurpose?: string;     // for 'slot': winning purposeChain entry
    readonly triedPurposes?: string[];    // earlier purposeChain entries that missed
    readonly shadowedByHigher?: Array<{   // lower layers that also supplied this key/purpose
        readonly layer: string;
        readonly value: unknown;
    }>;
    readonly blockedBy?: "eigen" | "sealed" | "tombstone";
}

export interface Scope {
    // Demand-driven reads (evaluate & memoize only the requested key + its dep chain)
    // PropertyKey<T, true> always settles to T (via fallback/defaultValue);
    // PropertyKey<T, false> and PurposeKey<T> return undefined on miss.
    get<T>(key: PropertyKey<T, true>): T;
    get<T>(key: PropertyKey<T, false>): T | undefined;
    get<T>(key: PurposeKey<T>): T | undefined;
    get<T>(key: ScopeKey<T>): T | undefined;
    has<T>(key: ScopeKey<T>): boolean;

    // Non-forcing inspection (never executes any SyntheticValue at any ancestor depth)
    declaredKeys(): ReadonlySet<ScopeKey>;
    peek<T>(key: ScopeKey<T>): PeekResult<T>;

    // Opt-in consumer read tracking (returns null when compositor.setReadTracking(false))
    getReadKeys(): ReadonlySet<ScopeKey> | null;

    // On-demand provenance (evaluates ONLY the inspected key; zero cost on hot frames)
    explain<T>(key: ScopeKey<T>): PropertyProvenance<T>;

    // Explicit, intentionally loud escape hatch for tests, snapshots & Inspector "Evaluate all"
    materializeAll(): ReadonlyMap<ScopeKey, unknown>;
}
```

#### Inspector Modes Enabled Without Perturbing Runtime Performance

| Inspector mode | Underlying API | Perf / laziness impact |
| :--- | :--- | :--- |
| **Passive (default)** | `declaredKeys()` + `peek(key)` | **Zero** — walks overlays & ancestors non-forcingly; badges unevaluated Runions as `unevaluated` (even 3+ scopes up) so you see original runtime behavior untouched |
| **Track reads (debug toggle)** | `compositor.setReadTracking(true)` + `getReadKeys()` | **Zero when off** (no `Set` allocated); when toggled on, shows only keys actually touched by consumers on that scope — immediately exposing "hungry" consumers |
| **Evaluate on demand** | Per-row `explain(key)` or explicit *"Evaluate all"* → `materializeAll()` | Paid only for what the developer explicitly clicks |

*(Note: when `peek(key)` encounters an unevaluated `mayDecline: true`
synthetic, it stops there and flags `mayDecline: true` rather than forcing it;
if a higher layer shadows a lower ancestor's `SyntheticValue`, `peek` confirms
the ancestor's synthetic remained `unevaluated`.)*

---

## 7. Zero-Config Fast Path & Verification Criteria

1. **Zero-config parity:** When `CompositorConfigModel` is at its default state
   (`boundaryMode: "open"`, empty `overlays`, `propertyRules`, `purposeInlets`,
   `withholdPurposes`), scope resolution bypasses routing lookups completely
   and passes 100% of the Stage 0 golden parity suite unchanged.
2. **Core routing unit tests:**
   - Coexistence of `purposeKey(VALUE_FONT, "heading")` and
     `purposeKey(VALUE_COLOR, "heading")` with zero collision and arbitrary
     purpose strings (`"ar:heading"`, `"custom/accent"`).
   - Composed `CascadingMap` + `purposeChain` first-hit precedence (including
     multi-purpose `exportAs` and `CompositePack` multi-role composition).
   - Universal `local-first` behavior across `open` / `sealed` / `eigen` / `slot`.
   - `PackApplyModeModel`: `'direct'` vs. `'export-only'` vs. `'both'`, plus
     non-destructive toggling.
   - Nested sealed actors with `WeakMap` auto-inlets, custom `hostPurposeChain`
     override, and `blocked: true`.
   - `propagateAs` non-self-clobbering & `withholdPurposes` `TOMBSTONE` fallback.
   - `scope.explain(propKey)` accuracy across local, overlay, slot, inherited,
     fallback, default, and blocked cases.
   - Deep lazy evaluation & non-forcing inspection: a `SyntheticValue` 3+ scopes
     up re-exported via `propagateAs` stays `status: "unevaluated"` under
     `declaredKeys()` and `peek()` until a descendant calls `get()`, memoizes
     once across siblings, and stays unevaluated when shadowed; opt-in
     `setReadTracking(true)` records touched keys with zero allocation when off.

## Related Documents

- [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — Target conceptual design and the six capabilities unlocked.
- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) — Staged execution plan (Stage 3 Steps 1–5).
- [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) — Stage 1 Step 3 hot/cold temporal engine specification.
- [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/DEMARCATION_FALLBACK/) — Producer-side scope-local fallbacks.
