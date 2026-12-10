---
title: 'Compositor — Purpose, Slot & Overlay Routing Specification (Stage 3)'
eleventyNavigation:
  parent: Planning
  key: compositor-purpose-slot-routing
  title: 'Compositor: Purpose & Slot Routing'
  order: 15
agent-created: true
agent-model: google/gemini-4-neon
date: 2026-12-04
---

# {{title}}

*Implementation specification for Stage 3 of [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/): typed `PropertyKey<T>` / `PurposeKey<T>` identity, `CascadingMap`-based `slotPurposes` lookup, inbound (`boundary.mode`, `inputMode`) vs. outbound (`propagation: "eigen" | "inherit"`, `exportPurposes`, `withholdPurposes`) separation, scope Patches (`SimplePatch` / `CompositePatch`, sharing the `StylePatch` mechanism), `PatchBindingModel` / `OverlayStackModel` + `ScopeBoundaryModel` Metamodel schema, runtime resolution architecture, `DEMARCATION_INHERITANCE` integration, and lazy provenance inspection.*

> **Status:** Implementation specification (December 2026). Companion to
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
    // SubScope<T> composites only (ColorValue, AxisLocationsValue, LanguageTag, Margins):
    // baseline merge granularity, overridable per key and per scope rule (see §5.5).
    readonly defaultMerge?: SubScopeMerge;
    readonly __phantom?: T;                        // compile-time only
}

// "entries": merge per named entry (OKLCH channel, axis tag, language subtag, margin side)
// "unit":    the highest layer holding any entry wins the whole value
export type SubScopeMerge = "entries" | "unit";

export interface ScopeKeyBase<T> {
    readonly valueType: ValueType<T>;
    readonly __phantom?: T;                        // compile-time only
}

export type PropertyPropagation = "inherit" | "eigen";

export interface PropertyKey<T, HasDefault extends boolean = boolean>
    extends ScopeKeyBase<T> {
    readonly kind: "property";
    readonly id: string;                           // canonical serialized id, e.g. "font"; no "/" (keys Metamodel maps)
    readonly discrete: boolean;
    // Baseline outbound convention — overridable per scope/actor policy
    // (inheritancePolicyGen) or per author PropertyRoutingRule.propagation:
    //   "inherit": passes down to children by default (e.g. font, textColor)
    //   "eigen":   consumed locally by default — emits TOMBSTONE on
    //              DEMARCATION_INHERITANCE (e.g. backgroundColor, x, y, rotation)
    readonly defaultPropagation: PropertyPropagation;
    // SubScope<T> keys only: overrides valueType.defaultMerge; overridden by
    // PropertyRoutingRule.mergeMode on a scope.
    readonly defaultMerge?: SubScopeMerge;
    readonly hasDefault: HasDefault;               // true when defineProperty supplied defaultValue
    readonly defaultValue?: T;
}

export interface PurposeKey<T> extends ScopeKeyBase<T> {
    readonly kind: "purpose";
    readonly name: string;                         // ANY string: "heading", "ar:heading", "my/accent"
    // Purposes always propagate downward unless withheld via withholdPurposes / TOMBSTONE
    // or stopped at a descendant's "sealed" inbound wall.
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
   - `FONT` (`PropertyKey`) and `purposeKey(VALUE_FONT, "font")`
     (`PurposeKey`) are also distinct keys.
   - Multiple properties share a `ValueType<T>` (`textColor`, `backgroundColor`,
     `strokeColor`, `fillColor` all share `VALUE_COLOR`), so any color property
     can bind to `purposeKey(VALUE_COLOR, "accent")` or `purposeKey(VALUE_COLOR, "surface")`,
     while a `font` slot can **never** hit a color purpose.
2. **Why `PropertyKey<T>` carries `defaultPropagation` as a baseline, not a hard law:**
   - In legacy `REGISTERED_PROPERTIES`, hardcoding `inherit: false` and a single
     global `default` onto each property name forced awkward split names
     (`stageBackgroundColor` vs. `backgroundColor`) and prevented contexts from
     treating the same property name differently (`width`/`height`, `backgroundColor`).
   - Here, `PropertyKey<T>` defines **identity + `ValueType<T>`** plus a
     zero-config baseline (`defaultPropagation`, optional `defaultValue`).
     Context-dependent defaults live on the scope producer via
     `DEMARCATION_FALLBACK` (e.g. `Stage` provides white as a scope-local
     fallback for `BACKGROUND_COLOR` without inventing `stageBackgroundColor`),
     and propagation (`"eigen"` vs. `"inherit"`) can be overridden per
     scope/actor type (`inheritancePolicyGen`) or per author
     (`PropertyRoutingRuleModel.propagation`).
3. **Why `PropertyKey<T>` and `PurposeKey<T>` stay distinct in `kind` while unified as `ScopeKey<T>`:**
   - **Distinct `kind`:** `PropertyKey<T>` is a closed, schema-defined
     rendering/model property with a baseline `defaultPropagation` and optional
     `defaultValue`. `PurposeKey<T>` is an open, user-defined routing bus that
     always propagates (unless tombstoned/sealed) and has **no `defaultValue`**
     (so a miss advances `slotPurposes`, and `applyMode: "export-only"` never
     clobbers real properties).
   - **Unified `ScopeKey<T>` engine:** Below routing, `CascadingMap`, per-scope
     `_synthCache`, `SyntheticValue.dependencies`, `DEMARCATION_INHERITANCE`,
     `TOMBSTONE` withholding, and `Scope` read/inspection methods (`get`,
     `has`, `declaredKeys`, `peek`, `explain`) all accept `ScopeKey<T>`
     uniformly — so Runions (e.g., Dark-Mode `GRAD`, Font Harmonization) can
     depend directly on `purposeKey(VALUE_POLARITY, "polarity")` or
     `purposeKey(VALUE_METRICS, "host-reference")` without inventing dummy
     `PropertyKey`s.
4. **Core purposes as a starter list, open to users & plugins:** Core purpose
   names (`"body"`, `"heading"`, `"mono"`, `"foreground"`, `"background"`,
   `"surface"`, `"accent"`, `"polarity"`, `"playback-time"`,
   `"available-width"`, `"host-reference"`) form a default starter vocabulary;
   users and plugins can introduce any purpose name freely (optionally tracked
   in a central registry for UI autocomplete).
5. **Clean serialization boundary:** Metamodel state (`ScopeBoundaryModel`,
   `PatchBindingModel`) stores only plain strings (`propertyId`, `valueTypeId`,
   `purposeName`). Runtime resolves `propertyId → PropertyKey` and interns
   `purposeKey(prop.valueType, name)`.

---

## 2. Lookup Semantics: Composed `CascadingMap` + `slotPurposes` First-Hit

All active overlay layers attached to a scope and its inherited ancestor layers
compose into **one `CascadingMap`** (author-defined overlay order = layer
precedence; higher layer wins per `ScopeKey<T>`).

- **Ordinary inheritable properties** (`languageTag`, `direction`,
  `horizontalLayout`, `leading`, `textCompositionAlgorithm`, `markStyleLinks`)
  inherit directly by `PropertyKey<T>` — no purpose aliases needed.
- **`slot` resolution (`slotPurposes`):** For a `PropertyKey<T>` with
  `inputMode: "slot"` and `slotPurposes: readonly string[]` (or a
  `PurposePort` with `importPurposes`), walk the purpose list in order
  against the scope's overlay + inbound layers, looking up
  `purposeKey(prop.valueType, name)`. **First resolved hit wins.** Per purpose
  name, the layer walk distinguishes the two absence markers: a declining
  `SyntheticValue` (`NO_VALUE`) is skipped and the walk continues to lower
  layers for the *same* purpose; a `TOMBSTONE` (e.g. from `withholdPurposes`)
  stops the walk for that purpose — lower layers cannot supply it — and the
  lookup advances to the *next* name in `slotPurposes` (see §5.5, Key Runtime
  Invariants).
- **Multi-purpose patches work in two ways:**
  1. One Patch property is published under multiple purposes by its binding's
     `exportRules` (e.g., `ar`'s `font` with `asPurposes: ["body", "heading"]`), or
  2. A `CompositePatch` composes separate `SimplePatch`es exporting different
     properties to different purposes (e.g., `[NaskhPatch (→ body),
     KufiPatch (→ heading)]`).
- **Distributing `"eigen"` properties (e.g. `backgroundColor`):**
  Because `BACKGROUND_COLOR` defaults to `defaultPropagation: "eigen"` (spent
  when painting a box), a `CalloutPatch` attached directly to a box paints that
  box without leaking to its children, while a `DarkModePatch` can distribute a
  surface color downward without painting intermediate containers by setting
  `applyMode: "export-only", asPurposes: ["surface"]`. Any card/box that
  wants it binds `BACKGROUND_COLOR ← slot(["surface"])` and still spends
  `BACKGROUND_COLOR` locally (`propagation: "eigen"`).
- **Overlays inject only where attached:** Overlays are **not** re-stacked on
  unchanged descendants (no `wholeSubtree` / CSS `!important` mechanism).
  Normal `CascadingMap` inheritance carries them downward without clobbering
  intermediate `TypeSpec` overrides.
  - Because `LanguageTagModel` is styler-owned (flowing *out* to DOM via
    `languageTagGen`, not read back from content), switching language on a
    document section works simply by attaching `PatchRef("ar")` (which sets
    `LanguageTagModel = ar`, `direction = rtl`, Arabic fonts, and
    `markStyleLinks`); inline marks use an inline `StylePatch` instead.

---

## 3. Orthogonal Axes: Inbound (`boundary.mode`, `inputMode`) vs. Outbound (`propagation: "eigen" | "inherit"`, `exportPurposes`, `withholdPurposes`)

Routing splits cleanly into **two orthogonal axes** on `ScopeBoundaryModel`
(`scope.boundary`) so inbound and outbound behaviors compose instead of
competing (for instance, a card can pull `backgroundColor` via
`inputMode: "slot"` **and** treat `backgroundColor` as `propagation: "eigen"`
so children do not inherit it):

| Axis | Control | Values | Role |
| :--- | :--- | :--- | :--- |
| **Whole-scope inbound wall** | `boundary.mode` | `"open"` \| `"sealed"` | Sits strictly **between this scope (`ownLayer` from `ownProperties` + own `overlays`) and `parent`**. `"open"` (default) lets parent inheritance cross; `"sealed"` (reusable actors / layers) blocks parent inheritance except explicit `slot`s and effective `purposePorts`. |
| **Per-property inbound** | `boundary.propertyRules[k].inputMode` | `empty` \| `"slot"` \| `"local-only"` | Sits **between `ownLayer` and `overlays`**. `empty`: follow `boundary.mode` · `"slot"`: local-first, then walk `slotPurposes` across `[overlays, parentOutbound]` · `"local-only"`: ignore both overlays and parent (`local → fallback → default`, like CSS `initial`). |
| **Per-property outbound** | `boundary.propertyRules[k].propagation` | `empty` \| `"eigen"` \| `"inherit"` | `empty`: follow scope policy (`inheritancePolicyGen`) / `PropertyKey.defaultPropagation` · **`"eigen"`**: **consume here, do not pass `PropertyKey` to children** (emits `TOMBSTONE` on `DEMARCATION_INHERITANCE`) · `"inherit"`: pass settled `PropertyKey` down (can override a default `"eigen"` key). |
| **Purpose outbound** | `boundary.propertyRules[k].exportPurposes` & `boundary.withholdPurposes` | `string[]` / `TypedPurposeRef[]` | `exportPurposes` publishes this scope's settled value under `PurposeKey`(s) via `DEMARCATION_INHERITANCE` (works even when `propagation === "eigen"`). `withholdPurposes` emits `TOMBSTONE` on `PurposeKey`(s). |

### Universal `local-first` Precedence

Consistent with TypeRoof's `OrEmpty` fields and CSS intuition, a local value
always wins over overlays, slots, and inherited values; clearing the field
(`OrEmpty` → empty) frees it back up to its overlay, slot, or inheritance:

| Effective Inbound Mode | Resolution Order on Scope `S` |
| :--- | :--- |
| **`slot`** (explicit in `open` or `sealed`) | `1. local value` → `2. slotPurposes match on [S.overlays, parentOutbound]` → `3. DEMARCATION_FALLBACK` → `4. PropertyKey.defaultValue` |
| **`local-only`** (explicit in `open` or `sealed`) | `1. local value` → `2. DEMARCATION_FALLBACK` → `3. PropertyKey.defaultValue` *(blocks both `S.overlays` and `parentOutbound`)* |
| **Unlisted in `open`** | `1. local value` → `2. [S.overlays, parentOutbound]` *(parent `"eigen"` keys are already tombstoned in `parentOutbound`)* → `3. DEMARCATION_FALLBACK` → `4. PropertyKey.defaultValue` |
| **Unlisted in `sealed`** | `1. local value` → `2. S.overlays` *(stops at the `sealed` wall — never reads `parentOutbound`)* → `3. DEMARCATION_FALLBACK` → `4. PropertyKey.defaultValue` |

*(Standalone actor previews supply host context via the library/preview host
scope so authors test live slot binding directly. Because both `ownLayer`
(from `ownProperties`) and `S.overlays` sit inside the `sealed` wall, a
reusable actor's `ownProperties` and attached overlays apply cleanly to the
actor itself while remaining insulated from the host stage.)*

### Two Ways to Publish a Purpose (`asPurposes` vs. `exportPurposes`)

| | `PatchBinding.exportRules[k].asPurposes` | `boundary.propertyRules[k].exportPurposes` |
| :--- | :--- | :--- |
| **Publishes** | the bound Patch's raw entry for `k` (synthetics evaluate against `S`, §5.3) | `S`'s settled value of `k` (`"defining"`, §6) |
| **Emitted into** | `S.overlayLayers` (cascade level 2, inbound) | `S`'s outbound facade (Wall C) |
| **Visible to `S`** | yes (feeds `S`'s own slots) | no (never clobbers `S`) |
| **Visible to children** | yes, via pass-through | yes |
| **Active when** | `applyMode` is `"export-only"` or `"both"` | list non-empty |
| **Typical use** | `DarkModePatch` → `color:"surface"`; badge `strokeColor ← slot(["accent"])` | `metrics:"host-reference"` for an embedded blockquote |

If both publish the same purpose on `S`, `S` reads the `asPurposes` value and
its children read the `exportPurposes` value, because outbound controls sit
above pass-through in the facade (§5.5).

---

## 4. Metamodel Implementation Proposal

### Design Rules

- **Scope Patches share the `StylePatch` mechanism, and `Actor` is the portable unit:**
  Scope Patches (`SimplePatch` / `CompositePatch`) follow the existing
  `SimpleStylePatchModel` / `CompositeStylePatchModel` pattern in
  `lib/js/components/type-spec/models.mjs` and live in a new
  `ScopePatchesMapModel` / `scopePatchesSource`. Inline `StylePatch`es keep
  their existing `StylePatchesMapModel` / `stylePatchesSource`. Patches carry
  properties and styling only; the portable visual/structural unit is already the
  **`Actor`** (which includes container **`Layer`**s — `LayerActorModel` is
  itself an `_BaseActorModel`).
- **Split value sources (`ownProperties` + `overlays`) from scope routing (`boundary: ScopeBoundaryModel`):**
  Every scope-bearing model (`TypeSpec`, `Layer`, `Actor`) carries
  `overlays: OverlayStackModel` alongside its `ownProperties` (or flat property
  mixins) as **value sources**, plus a dedicated `boundary: ScopeBoundaryModel`
  (`mode`, `purposePorts`, `propertyRules`, `withholdPurposes`) owning **what
  crosses in and out of the scope**. Separating them matches the temporal
  lifecycle too: `KeyMoment`s on a `Layer` or `Actor` can carry `ownProperties`
  (and optional per-KeyMoment `overlays`), while `boundary` stays strictly on
  the Scope itself (backing Section 7.1's Cold Routing Fast Path).
- **Non-destructive toggling:** Toggling `inputMode`, `propagation`,
  `applyMode`, `defaultApplyMode`, `blocked`, or `boundary.mode` **never
  clears** `slotPurposes`, `asPurposes`, `importPurposes`, or
  `purposePorts`. Inactive lists are preserved in state (dimmed in UI, ignored
  at runtime) so authors can A/B toggle without losing configuration.
- **Two attachment positions, two Patch kinds (same mechanism, different semantics):**
  - **Scope Patches (`S.ownProperties`, `S.overlays`, *before* `S` settles):**
    A scope's `ownProperties` is strictly a single fixed **`SimplePatch`**
    (never a `CompositePatch` — patch composition belongs in `overlays` so
    `ownLayer` stays a single layer and Wall A has one unambiguous position),
    and it is the **exact same Domain Patch Metamodel struct** as the
    `SimplePatch` inside any overlay `PatchBinding` (same fields,
    `CoherenceFunction`s, `ForeignKey`/`ValueLink`s, property generators, and
    UI panels — e.g. `TypographyPatch`, `LayerContainerPatch`,
    `SVGPresentationPatch`, or a plugin Patch). `ownProperties` compiles to
    cascade level 1 (`ownLayer`, always local-first) and `PatchBinding`s
    compile to cascade level 2 (`overlayLayers[]`, below `ownLayer` and above
    the `sealed` wall — see §5.2), supplying context/defaults under `S`'s
    explicit overrides. Scope Patches use the TypeSpec vocabulary (paragraph
    fields, `baseFontSize`, units without `em`) and the TypeSpec property
    generators (`TYPE_SPEC_PROPERTIES_GENERATORS`).
  - **StylePatches (`markStyleLinks` / `intentStyleLinks` /
    `inlineNodesStyleLinks`, *after* `S` settles):** The StyleLink model stays
    a lightweight link and evaluates as a derived view over `S`
    (`PatchedScopeProperties` / `createPatched`), so the `StylePatch`
    overrides `S`'s settled values while leaving `S` untouched. StylePatches
    keep the inline vocabulary (no paragraph fields, no `baseFontSize`; `em`
    resolves against `S`'s settled `fontSize` via `CONTAINING_FONT_SIZE`) and
    their own generator set (`STYLE_PATCH_PROPERTIES_GENERATORS`).
  - Each attachment point accepts only Patches of its own kind (see §8).
  (`TypeSpecModel` shares the same flat property mixins as `TypographyPatch`
  while keeping its existing serialized field paths during Stage 3.)
- **`SimplePatch` stays pure domain properties & generic Patches adapt at the binding:**
  Export routing lives in **one place only** — on `PatchBindingModel` (reused
  identically for both scope `overlays` and `CompositePatch.items`). With
  `PatchBindingModel.defaultApplyMode` (`"direct"` | `"ignore"`), a consumer
  can either apply a linked central Patch directly (`"direct"`, the default for
  Language/Typography Patches) or cherry-pick specific properties via
  `defaultApplyMode: "ignore"` + `exportRules` (e.g. borrowing only `textColor`
  from a central theme Patch as `color:"accent"` for a badge's `strokeColor`
  without letting 11 unrelated theme properties bleed in).
- **Lax property-id keys & `PatchRef` links:** Keys in `propertyRules` and
  `exportRules` are `PropertyKey.id`s, validated for syntax only, so a
  portable Actor loads in a host that lacks one of its plugins. Unknown ids
  are preserved in state and round-trip unchanged; the runtime ignores their
  rules and records an unknown-id diagnostic (shown dimmed in the UI, like
  inactive lists). Typos are prevented at edit time: the editor offers only
  registered ids. Stage 0 preset validation tests fail on any unknown-id
  diagnostic. Likewise, `PatchRef.patchKey` uses
  a plain `StringModel` resolved against `scopePatchesSource` at runtime (matching
  `stylePatchLinkModelMixin` and `CompositeStylePatchModel` in
  `lib/js/components/type-spec/models.mjs`):
  1. `ScopePatchesMapModel` **is** `scopePatchesSource` and cannot take itself as an
     `InternalizedDependency("scopePatchesSource")` during `metamorphose`, so
     `CompositePatch → PatchRef` already requires plain string keys; using one
     shared `PatchRef` model keeps `OverlaySourceModel` and `PatchBindingModel`
     identical everywhere.
  2. Avoiding an `InternalizedDependency("scopePatchesSource")` on actors preserves
     full structural sharing on the Actor/TypeSpec tree when a Patch is edited
     (instead of forcing `metamorphose` to rebuild the whole tree on every
     patch tweak), and lets authors rename/restructure Patches or paste Actors
     across documents without crashing deserialization.
  3. Missing targets are surfaced explicitly at read time (Provenance Inspector
     / UI diagnostic badge) and checked by Stage 0 preset validation tests.
- **Auto-discovered `purposePorts` internalized via two-level `WeakMap`:**
  Nested composite actors do **not** require intermediate `open` layers to
  re-declare slots, and `boundary.purposePorts` stores **only explicit
  author overrides/blocks**. Because `PatchRef` resolves against
  `scopePatchesSource` by string key (so editing a referenced Patch leaves
  referencing `Actor` and `CompositePatch` identities structurally shared),
  effective ports and patch exports are cached with `scopePatchesSource` as the
  outer key:
  - `WeakMap<ImmutableSimplePatchState, ReadonlySet<PropertyKey>>` (pure, never
    stale across `scopePatchesSource` edits),
  - `WeakMap<ImmutableScopePatchesMapState, WeakMap<ImmutableScopePatchState, ExportedPurposes>>`,
  - `WeakMap<ImmutableScopePatchesMapState, WeakMap<ImmutableActorState, EffectivePorts>>`
    (bottom-up on immutable states: subtracts local `exportPurposes` and
    overlay/patch exports at each node, merges explicit overrides/blocks, and
    keeps O(edited spine) reuse while `scopePatchesSource` is unchanged; old
    `scopePatchesSource` snapshots GC automatically).

### Author-Facing Settings & UI Tiers

| Tier | Settings | Typical use |
| :--- | :--- | :--- |
| **1. Overlay stack** | `source`, `enabled`, `label`, order | Attach and reorder Language, Typeface, and Theme Patches |
| **2. Routing** | `inputMode: "slot"` + `slotPurposes`, `propagation`, `exportPurposes`, `withholdPurposes` | Multi-role fonts and colors, `color:"surface"`, `metrics:"host-reference"` |
| **3. Advanced** | `defaultApplyMode: "ignore"` + `exportRules` (`applyMode`, `asPurposes`), `inputMode: "local-only"`, `mergeMode` | Cherry-picking from central Patches, CSS-`initial`-like resets, `unit` merges |
| **4. Sealed actors** | `mode: "sealed"`, `purposePorts` (`blocked`, `importPurposes`) | Portable `Actor`s and `Layer`s |

Tiers order disclosure in the UI, not scheduling: the Metamodel-driven editing
UI for `overlays` and `boundary` ships in the same step that instantiates these
models on a scope. Tier 1 is shown by default; higher tiers are disclosed
progressively and flagged when set.

### Metamodel Definitions

```js
// NEW helpers proposed for Stage 3 (not yet in lib/):
//   validatePropertyIdSyntax(key) -> [boolean, string | null]
//       validateKeyFn for _AbstractOrderedMapModel (signature per
//       lib/js/metamodel/ordered-map-model.ts); accepts any non-empty string
//       (validateKey already rejects "/"). Registration is checked at runtime
//       (unknown id → diagnostic), never on load.
//   dedupeListByKey(list, keyFn)
//       CoherenceFunction helper removing later duplicates (first occurrence wins),
//       generalizing the inline seen-Set dedupe in
//       lib/js/components/type-spec/text-composition-models.mjs.

/**
 * Controls whether a bound Patch writes to PropertyKey<T>, publishes typed
 * PurposeKey(s), or both.
 *   'direct'      — apply to PropertyKey<T> only (asPurposes preserved, inactive)
 *   'export-only' — publish PurposeKey(s) in asPurposes; do not touch PropertyKey<T>
 *   'both'        — apply to PropertyKey<T> AND publish asPurposes PurposeKey(s)
 */
export const PatchApplyModeModel = _AbstractEnumModel.createClass(
        "PatchApplyModeModel",
        ["direct", "export-only", "both"],
        "direct",
    ),
    /**
     * Fallback mode for Patch properties absent from PatchBindingModel.exportRules:
     *   'direct' — apply unlisted properties directly to PropertyKey<T> (default)
     *   'ignore' — drop unlisted properties; only explicit exportRules enter the layer
     *              (opt-in cherry-picking from a generic central Patch)
     */
    PatchDefaultApplyModeModel = _AbstractEnumModel.createClass(
        "PatchDefaultApplyModeModel",
        ["direct", "ignore"],
        "direct",
    ),
    PurposeNameListModel = _AbstractListModel.createClass(
        "PurposeNameListModel",
        StringModel,
    ),
    PatchExportRuleModel = _AbstractStructModel.createClass(
        "PatchExportRuleModel",
        // How this property from the bound Patch enters the overlay layer.
        ["applyMode", PatchApplyModeModel],
        // Purpose names this Patch property is published as, under (prop.valueType, name),
        // into S's overlay layer when applyMode !== 'direct' (visible to S and its children;
        // contrast PropertyRoutingRuleModel.exportPurposes, §3).
        ["asPurposes", PurposeNameListModel],
    ),
    // Keyed by PropertyKey.id; unknown ids are preserved and ignored with a diagnostic (§4 Design Rules).
    // Properties absent from exportRules follow PatchBindingModel.defaultApplyMode ('direct' | 'ignore').
    PatchExportRulesMapModel = _AbstractOrderedMapModel.createClass(
        "PatchExportRulesMapModel",
        PatchExportRuleModel,
        { validateKeyFn: validatePropertyIdSyntax },
    );

/**
 * ScopePatchModel uses createDynamicModel with staticTypes = null (availableScopePatchTypes
 * injected via InternalizedDependency — same pattern as AxesMathItemModel in
 * lib/js/components/axes-math-models.mjs and dynamic-types-pattern.mjs).
 * Follows the StylePatchModel / StylePatchesMapModel pattern; StylePatches keep their own registry.
 * Defining ScopePatchModel and ScopePatchesMapModel first avoids module-load circularity
 * when CompositePatchModel contains OverlayStackModel → InlinePatch → ScopePatchModel,
 * and lets Stage 4 register plugin Patch types into availableScopePatchTypes dynamically.
 * (Stage 4 replaces the static moreDependencies list with the host-registry dependency.)
 */
export const { ScopePatchModel, createScopePatch, deserializeScopePatchModel } = createDynamicModel(
        "ScopePatch",
        null,
        [],
        ["font", "installedFonts"],
    ),
    ScopePatchesMapModel = _AbstractOrderedMapModel.createClass(
        "ScopePatchesMapModel",
        ScopePatchModel,
    );

/**
 * Overlay / CompositePatch source variants (only two kinds):
 *   1. PatchRef:    reference to a named Patch in scopePatchesSource via plain StringModel
 *                   (no InternalizedDependency("scopePatchesSource"): ScopePatchesMapModel cannot
 *                   depend on itself, and avoiding scopePatchesSource on actors preserves
 *                   structural sharing when Patches are edited — matching
 *                   stylePatchLinkModelMixin & CompositeStylePatchModel in
 *                   lib/js/components/type-spec/models.mjs). Resolved at runtime
 *                   against scopePatchesSource with a visited-keys Set to skip A → B → A
 *                   cycles (matching CompositeStylePatch in
 *                   lib/js/components/layouts/type-stage/live-properties.typeroof.jsx);
 *                   missing targets are tolerated at runtime and flagged in the
 *                   Provenance Inspector / UI.
 *   2. InlinePatch: anonymous inline Domain Patch (e.g. on a Layer or KeyMoment)
 */
const PatchRefOverlaySourceModel = _AbstractStructModel.createClass(
        "PatchRefOverlaySourceModel",
        ["patchKey", StringModel],
    ),
    InlinePatchOverlaySourceModel = _AbstractStructModel.createClass(
        "InlinePatchOverlaySourceModel",
        ["patch", ScopePatchModel], // Dynamic struct from availableScopePatchTypes (SimplePatch | CompositePatch)
    );

export const { OverlaySourceModel } = createDynamicModel(
        "OverlaySource",
        [
            ["PatchRef", "Patch Reference", PatchRefOverlaySourceModel],
            ["InlinePatch", "Inline Patch", InlinePatchOverlaySourceModel],
        ],
        [],
        // Forward dependencies needed by InlinePatch through DynamicOverlaySourceModel
        // until Stage 4 replaces manual dynamic-struct dependency lists with a host registry.
        ["availableScopePatchTypes", "font", "installedFonts"],
    );

/**
 * Shared binding struct reused by BOTH scope `overlays` (OverlayStackModel)
 * and CompositePatch.items — both ordered highest-precedence first
 * (matching CascadingMap).
 */
export const PatchBindingModel = _AbstractStructModel.createClass(
        "PatchBindingModel",
        // Human-readable label shown in overlay stack UI & Provenance Inspector.
        ["label", StringOrEmptyModel],
        // Non-destructive toggle for A/B comparison & QA passes.
        ["enabled", BooleanDefaultTrueModel],
        // Concrete patch source (PatchRef | InlinePatch).
        ["source", OverlaySourceModel],
        // How properties NOT listed in exportRules behave:
        //   'direct' (default) — pass through directly (zero-config for Language/Typography Patches)
        //   'ignore'           — cherry-pick only properties listed in exportRules
        ["defaultApplyMode", PatchDefaultApplyModeModel],
        // Single home for patch export routing; SimplePatch stays pure domain properties.
        ["exportRules", PatchExportRulesMapModel],
    ),
    OverlayStackModel = _AbstractListModel.createClass(
        "OverlayStackModel",
        PatchBindingModel,
    ),
    // CompositePatchModel is registered into availableScopePatchTypes alongside SimplePatch
    // models (TypographyPatchModel, etc.) after OverlayStackModel is defined.
    CompositePatchModel = _AbstractStructModel.createClass(
        "CompositePatchModel",
        ["items", OverlayStackModel],
    );

/**
 * Per-property inbound & outbound routing rule on a scope.
 */
export const PropertyInputModeModel = _AbstractEnumModel.createClass(
        "PropertyInputModeModel",
        ["slot", "local-only"],
        "slot",
    ),
    PropertyInputModeOrEmptyModel =
        _AbstractSimpleOrEmptyModel.createClass(PropertyInputModeModel),
    PropertyPropagationModel = _AbstractEnumModel.createClass(
        "PropertyPropagationModel",
        // 'eigen':   consume on this scope; do not pass PropertyKey to children (TOMBSTONE)
        // 'inherit': pass settled PropertyKey to children (can override defaultPropagation: 'eigen')
        ["eigen", "inherit"],
        "eigen",
    ),
    PropertyPropagationOrEmptyModel =
        _AbstractSimpleOrEmptyModel.createClass(PropertyPropagationModel),
    PropertyMergeModeModel = _AbstractEnumModel.createClass(
        "PropertyMergeModeModel",
        // 'entries': merge SubScope<T> per named entry (default for all current SubScope types)
        // 'unit':    highest layer holding any entry wins the whole value
        ["entries", "unit"],
        "entries",
    ),
    PropertyMergeModeOrEmptyModel =
        _AbstractSimpleOrEmptyModel.createClass(PropertyMergeModeModel),
    PropertyRoutingRuleModel = _AbstractStructModel.createClass(
        "PropertyRoutingRuleModel",
        // empty        → follow scope's boundary.mode ('open' → overlays + parent, 'sealed' → overlays only)
        // 'slot'       → local-first, then walk slotPurposes on (prop.valueType, name)
        // 'local-only' → ignore overlays & parent; local → fallback → default
        ["inputMode", PropertyInputModeOrEmptyModel],
        // Consulted when inputMode === 'slot'; preserved (not cleared) when toggled off.
        ["slotPurposes", PurposeNameListModel],
        // empty     → follow scope policy (inheritancePolicyGen) / PropertyKey.defaultPropagation
        // 'eigen'   → consume here; do not propagate PropertyKey to children
        // 'inherit' → propagate settled PropertyKey to children
        ["propagation", PropertyPropagationOrEmptyModel],
        // Re-exports this scope's settled value to descendants as PurposeKey(s)
        // via DEMARCATION_INHERITANCE (works even when propagation === 'eigen';
        // not visible to S itself; contrast PatchExportRuleModel.asPurposes, §3).
        ["exportPurposes", PurposeNameListModel],
        // SubScope<T> keys only. empty → PropertyKey.defaultMerge ?? valueType.defaultMerge;
        // 'unit' on S masks inherited entries for S and its children (see §5.5).
        ["mergeMode", PropertyMergeModeOrEmptyModel],
    ),
    // Keyed by PropertyKey.id; unknown ids are preserved and ignored with a diagnostic (§4 Design Rules).
    PropertyRoutingRulesMapModel = _AbstractOrderedMapModel.createClass(
        "PropertyRoutingRulesMapModel",
        PropertyRoutingRuleModel,
        { validateKeyFn: validatePropertyIdSyntax },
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
 * Explicit author override or block for a typed purpose port crossing a 'sealed' wall.
 * Auto-discovered unbound child slots are NOT stored here — they are computed
 * lazily on read via WeakMap<ImmutableScopePatchesMapState, WeakMap<ImmutableActorState, EffectivePorts>>
 * (with patch exports cached in WeakMap<ImmutableScopePatchesMapState, WeakMap<ImmutableScopePatchState, ExportedPurposes>>
 * and pure SimplePatch keys in WeakMap<ImmutableSimplePatchState, ReadonlySet<PropertyKey>>)
 * and merged with these explicit entries.
 */
export const PurposePortModel = _AbstractStructModel.createClass(
        "PurposePortModel",
        ["valueTypeId", StringModel],
        ["localPurposeName", StringModel],
        // Explicitly seals off an auto-discovered child slot; importPurposes preserved.
        ["blocked", BooleanModel],
        // Outer/parent purposes consulted when blocked === false (e.g. ["display", "heading", "body"]).
        ["importPurposes", PurposeNameListModel],
    ),
    PurposePortsListModel = _AbstractListModel.createClass(
        "PurposePortsListModel",
        PurposePortModel,
    );

export const BoundaryModeModel = _AbstractEnumModel.createClass(
        "BoundaryModeModel",
        // 'open':   normal inheritance + slots (default; zero-config parity)
        // 'sealed': blocks parent inheritance; own overlays, explicit slots & effective purposePorts apply
        ["open", "sealed"],
        "open",
    ),
    /**
     * Serializable inbound & outbound routing boundary on a scope (`scope.boundary`).
     * Kept separate from `overlays: OverlayStackModel` (value sources, which may also
     * appear on KeyMoments) so boundary routing stays strictly on the Scope itself.
     * Empty default state = zero-config parity.
     */
    ScopeBoundaryModel = _AbstractStructModel.createClass(
        "ScopeBoundaryModel",
        ["mode", BoundaryModeModel],
        ["propertyRules", PropertyRoutingRulesMapModel],
        ["purposePorts", PurposePortsListModel],
        ["withholdPurposes", WithholdPurposesListModel],
        // Deduplicate purposePorts on (valueTypeId, localPurposeName) and
        // withholdPurposes on (valueTypeId, purposeName).
        CoherenceFunction.create(
            ["purposePorts", "withholdPurposes"],
            function dedupeTypedPurposeLists({ purposePorts, withholdPurposes }) {
                dedupeListByKey(purposePorts, (item) =>
                    `${item.get("valueTypeId").value}\0${item.get("localPurposeName").value}`);
                dedupeListByKey(withholdPurposes, (item) =>
                    `${item.get("valueTypeId").value}\0${item.get("purposeName").value}`);
            },
        ),
    );

// Reusable mixin attaching both value overlays and routing boundary to any scope model
// (TypeSpecModel, Layer, Actor). KeyMoments only attach `ownProperties` (+ optional `overlays`).
export const scopeCompositorMixin = [
    ["overlays", OverlayStackModel],
    ["boundary", ScopeBoundaryModel],
];
```

### Nested Sealed Actor Example (`WeakMap` Auto-Ports)

```
Host Stage (exports: font:body = Garamond, font:heading = DisplaySans, color:accent = Red)
  └─ Composite Actor / Layer Root [boundary.mode: "sealed"]
       ownProperties (ownLayer): lineHeight = 1.2              // local-first, inside the sealed wall
       boundary.propertyRules:   font ← slot(["body"])         // inherited by all open children
       auto-ports (WeakMap):
         font:heading ← ["heading"]                            // auto-discovered from Title
         color:accent ← ["accent"]                             // auto-discovered from Badge
       (author can override importPurposes or set blocked: true in boundary.purposePorts)
       └─ Intermediate Layer [boundary.mode: "open"]           // zero routing config needed
            ├─ BodyText [open]                                 // zero config; inherits Garamond
            ├─ Title [open]: font ← slot(["heading"])          // → DisplaySans
            └─ Badge [open]: backgroundColor
                   inputMode: "slot", slotPurposes: ["accent"] // → Red
                   propagation: "eigen"                        // spent on Badge (children transparent)
```

---

## 5. Runtime Resolution Architecture

This section specifies **where** purpose/slot routing lives and **how** a
`Scope` constructs its layers, resolves `get()` / `peek()` / `explain()`, and
projects outbound values to children.

### 5.1 Module Boundaries (`lib/js/compositor/` vs. Metamodel Bridge)

To keep the Compositor headless and standalone-capable (matching
`lib/js/metamodel/`), the runtime engine consumes plain immutable TypeScript
descriptors rather than Metamodel model classes:

| Module | Responsibility |
| :--- | :--- |
| `lib/js/compositor/keys.ts` | `ValueType<T>`, `PropertyKey<T>`, `PurposeKey<T>`, `ScopeKey<T>`, `defineProperty`, `purposeKey` interning, `NO_VALUE`, `TOMBSTONE`, demarcations. |
| `lib/js/compositor/cascading-map.ts` | Typed, labeled `CascadingMap<K, V>` with direct $O(\text{layers})$ walk on `get`/`has` (no eager `_indexCache`) and layer provenance metadata (`label`, `kind`). |
| `lib/js/compositor/routing.ts` | Plain runtime interfaces (`RuntimeScopeBoundary`, `CompiledOverlayLayer`, `EffectivePort`), `compilePatchBinding` (flattening `SimplePatch` / `CompositePatch` with `defaultApplyMode`, `exportRules`, and cycle guard), and lazy `portLayer` construction for `sealed` scopes. |
| `lib/js/compositor/scope.ts` | `Scope` implementation: unified `resolveKey` engine backing `get`/`has`/`peek`/`explain`/`declaredKeys`/`materializeAll`, per-scope `_synthCache` + cycle-detection `inProgress` set, lazy `getInheritableProperties()` outbound facade, opt-in read tracking. |
| `lib/js/compositor/timeline.ts` | Temporal kernel (`getPropertyValue`, hot/cold classification — see [Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/)). |
| `lib/js/components/compositor/` *(Metamodel bridge)* | Metamodel structs (`OverlayStackModel`, `PatchBindingModel`, `ScopeBoundaryModel`, `ScopePatchesMapModel`), the three `WeakMap` auto-port/export caches keyed by `scopePatchesSource`, and the adapter turning immutable Metamodel state into runtime overlays + `RuntimeScopeBoundary`. |

### 5.2 Layer Stack & Two-Wall Construction inside a `Scope`

When a `Scope` `S` is instantiated with `(ownEntries, fallbacks, overlays, boundary, parentScope?, effectivePorts?)`, it assembles its lookup layers once — **with zero special-casing inside `CascadingMap`**. Notice that **two** inbound boundaries frame `overlayLayers[]`:

```
  1. ownLayer           — local explicit values & SyntheticValues from S's ownProperties (SimplePatch) or TypeSpec fields
  ──────────────────────── [ Wall A: per-property boundary.propertyRules[k].inputMode ("slot" | "local-only") ]
  2. overlayLayers[]    — compiled PatchBindings from S.overlays (same Domain Patch structs), highest-precedence first
  ──────────────────────── [ Wall B: whole-scope boundary.mode === "sealed" wall ]
  3. parentOutbound     — parentScope?.getInheritableProperties()
     • In "open" scopes:   attached directly below overlayLayers[] in S's cascade.
     • In "sealed" scopes: NOT attached to S's general cascade!
                           Instead, S builds a lazy `portLayer` (PurposeKey -> lazy parent lookup)
                           from `effectivePorts` for S's children, and S's own explicit
                           `inputMode: "slot"` rules read `[...overlayLayers, parentOutbound]`.
  ════════════════════════ [ Wall C: outbound boundary (propagation: "eigen" | "inherit", exportPurposes, withholdPurposes) ]
  4. child scopes

Scope-local fallbacks (never inherited):
  • fallbacks           — DEMARCATION_FALLBACK entries produced by S's own generators
  • schema default      — PropertyKey.defaultValue (PropertyKey only; never PurposeKey)
```

Notice what this buys:
- **Zero-config fast path:** When `overlays` is empty and `boundary` is absent or default (`mode: "open"`, no rules), `S` skips routing tables completely and resolves against `[ownLayer, parentOutbound] → fallbacks → defaultValue`.
- **Generic central Patches adapt to specific consumers without modifying the Patch:** Because Wall A (`inputMode: "slot"`) sits *between* `ownLayer` and `overlayLayers[]`, a consumer can link a generic central Patch (`PatchRef`) with `defaultApplyMode: "ignore"` + `exportRules` (publishing e.g. `textColor` as `export-only` `color:"accent"`) and bind its own `strokeColor` via `boundary.propertyRules` (`slotPurposes: ["accent"]`) — adapting across property-name discrepancies cleanly at the binding site.
- **Direct overlays on `"eigen"` properties work naturally:** Because `"eigen"` is enforced outbound at Wall C (`getInheritableProperties()` via `TOMBSTONE`), a `CalloutPatch` attached directly to `S` can set `BACKGROUND_COLOR` on `S`, while `S`'s children never see it.
- **`ownProperties` and attached `overlays` inside `"sealed"` actors work naturally:** `ownProperties` sits in `ownLayer` (always winning local-first, even under `inputMode: "local-only"`), and `overlayLayers[]` sits directly beneath it inside Wall B (`sealed`) — both apply to the actor and propagate to its `open` children without leaking host properties in.

### 5.3 Compiling `PatchBinding`s into Labeled `CascadingMap` Layers

`compilePatchBinding(binding, resolvePatchByKey, visitedPatchKeys)` produces `CompiledOverlayLayer[]`:

1. If `!binding.enabled`, return `[]`.
2. Resolve `binding.source`:
   - **`PatchRef`:** Check `visitedPatchKeys.has(patchKey)` (if cyclic, record diagnostic and return `[]`); look up `patch = resolvePatchByKey(patchKey)` (if missing, record missing-patch diagnostic for `explain()` and return `[]`); add `patchKey` to a copied `visitedPatchKeys` set.
   - **`InlinePatch`:** Use `binding.source.patch` directly.
3. Compile the resolved `patch`:
   - **`SimplePatch`:** Run its property generators to obtain raw entries `Map<PropertyKey, value | SyntheticValue>`, then project each `[propKey, entry]` through `binding.exportRules` + `binding.defaultApplyMode`:
     - rule absent & `defaultApplyMode === "direct"` → emit `[propKey, entry]`
     - rule absent & `defaultApplyMode === "ignore"` → omit `propKey` (opt-in cherry-picking)
     - rule present with `applyMode === "direct"` → emit `[propKey, entry]`
     - rule present with `applyMode === "export-only"` → emit `[purposeKey(propKey.valueType, name), entry]` for each `name` in `rule.asPurposes` (omit `propKey`)
     - rule present with `applyMode === "both"` → emit both `[propKey, entry]` and `[purposeKey(propKey.valueType, name), entry]` for each `name` in `rule.asPurposes`
     Return `[labeledLayer(binding.label || patch.name, projectedMap)]`.
   - **`CompositePatch`:** Recursively compile `patch.items` in order (highest-precedence first) into a flat list of labeled sub-layers. If the outer `PatchBinding` declares `defaultApplyMode === "ignore"` or non-empty `exportRules`, re-project `PropertyKey` entries across those sub-layers accordingly (while passing already-exported `PurposeKey`s through unless withheld downstream).
4. **Evaluation scope of `SyntheticValue`s inside a `SimplePatch`:**
   A `SimplePatch` does **not** create an isolated mini-scope. Its entries become
   an overlay layer of the attaching scope `S`, so a `SyntheticValue` inside a
   Patch evaluates against `S` (or against each consuming descendant when
   defined with `evaluationScope: "consuming"`).
5. **Generators & `hasParentProperty()` for overlay `SimplePatch`es:**
   Overlay `SimplePatch`es run the same TypeSpec property generators
   (`TYPE_SPEC_PROPERTIES_GENERATORS`) as `S.ownProperties`. Their entries merge
   by key (`ownLayer` ▸ `overlayLayers[]`, higher layer wins) and
   `SyntheticValue`s settle once per scope, so a `baseFontSize` +
   `relativeFontSize` pair split across `ownProperties` and an overlay stays
   resolvable. Until Stage 2 retires `hasParentProperty()` null-patching
   (`languageTagGen`, `blockMarginsGen`, `_inlineLengthGen`), "parent" means
   `[overlayLayers…, parentOutbound]` for the generators of `ownProperties`,
   and only the layers below it for an overlay layer's generators.

### 5.4 `sealed` `portLayer` Wiring (Consuming `EffectivePorts`)

When `boundary.mode === "sealed"` and `parentScope` exists:

1. The Metamodel bridge retrieves `effectivePorts` from the two-level `WeakMap`
   (`WeakMap<ImmutableScopePatchesMapState, WeakMap<ImmutableActorState, EffectivePorts>>`)
   and passes the non-blocked entries (`Map<PurposeKey, readonly string[]>`) to
   `Scope`.
2. `S` constructs a tiny lazy `portLayer` where each entry maps
   `localPurposeKey = purposeKey(valueType, localPurposeName)` to a
   **port thunk** `{ kind: "port", importPurposes, parentScope }`.
3. Nothing evaluates eagerly at scope construction. Only when a descendant (or
   `S`) requests `localPurposeKey` does `portLayer` walk `importPurposes`
   against `parentScope` (`purposeKey(valueType, hostName)`), caching the
   resolved value (or `ABSENT`) in `S._synthCache`.
4. `S.getInheritableProperties()` includes `portLayer` below `S`'s own
   `overlayLayers` (and below `S`'s own `exportPurposes`), so `open` children
   inside the `sealed` actor inherit bridged host purposes transparently — while
   `S`'s own `overlayLayers` / `exportPurposes` still win if `S` provides the
   same purpose locally.

### 5.5 Unified `resolveKey(scope, key, trace?)` Algorithm

`get()`, `has()`, `peek()`, and `explain()` share **one** internal resolution
walk so semantics can never drift (`get` returns on first hit with `trace = null`;
`explain` collects `triedPurposes`, `shadowedByHigher`, and `blockedBy`;
`peek` inspects the exact same layers without executing any `SyntheticValue`):

*(Evaluation timing: `resolveKey` serves both strategies. Until Roadmap 3
Stage 3 step 6, each scope settles its own synthetics eagerly at construction
through this same walk; afterwards `evalEntry` evaluates on first read and
memoizes. The switch changes **when** entries evaluate, never the resolution
rules or results. Evaluation **scope** — `"defining"` vs. `"consuming"` — is a
separate, per-`SyntheticValue` option; see §6.5.)*

```ts
// Conceptual single-source resolution order for Scope S and key K:
function resolveKey<T>(S: Scope, K: ScopeKey<T>, trace?: ProvenanceTrace): Resolved<T> {
    // 0. Memoized fast path (get/has only; explain bypasses cache to collect shadowed layers)
    if (!trace && S._resolvedCache.has(K)) return S._resolvedCache.get(K);
    if (S._readTracking) S._readKeys!.add(K);

    // ── Branch A: PurposeKey<T> ──────────────────────────────────────────────
    if (K.kind === "purpose") {
        // Walk [S.overlayLayers..., S.inboundLayer] where:
        //   open   → inboundLayer = parentOutbound
        //   sealed → inboundLayer = portLayer
        // Stop on TOMBSTONE (record blockedBy: "tombstone").
        // Evaluate SyntheticValue / port thunk lazily; if NO_VALUE, continue to lower layers.
        return walkLayers(S, [ ...S.overlayLayers, S.inboundLayer ], K, trace);
    }

    // ── Branch B: PropertyKey<T> ─────────────────────────────────────────────
    const rule = S.boundary.propertyRules.get(K);

    // Step 1: Local value (universal local-first)
    const localHit = evalEntry(S, S.ownLayer, K, trace); // NO_VALUE -> miss
    if (localHit.found) return cacheAndReturn(S, K, localHit, trace);

    // Step 2: Inbound / overlay lookup
    const inputMode = rule?.inputMode ?? null;
    if (inputMode === "local-only") {
        trace?.markBlocked("local-only");
    } else if (inputMode === "slot") {
        // Walk slotPurposes in order against [S.overlayLayers..., parentOutbound]
        // (even on a "sealed" root, an explicit slot on S crosses Wall B to parentOutbound).
        const slotLayers = [ ...S.overlayLayers, S.parentOutbound ];
        for (const purposeName of rule!.slotPurposes) {
            const pKey = purposeKey(K.valueType, purposeName);
            const hit = walkLayers(S, slotLayers, pKey, trace);
            if (hit.found) {
                trace?.markSlotMatch(purposeName);
                return cacheAndReturn(S, K, hit, trace);
            }
            trace?.recordMissedPurpose(purposeName);
        }
    } else if (S.boundary.mode === "open") {
        // Unlisted in "open": own overlays, then parentOutbound
        // (parent "eigen" keys are already TOMBSTONE'd in parentOutbound).
        const hit = walkLayers(S, [ ...S.overlayLayers, S.parentOutbound ], K, trace);
        if (hit.found) return cacheAndReturn(S, K, hit, trace);
    } else {
        // Unlisted in "sealed": own overlays only; stop at Wall B (sealed wall).
        const hit = walkLayers(S, S.overlayLayers, K, trace);
        if (hit.found) return cacheAndReturn(S, K, hit, trace);
        trace?.markBlocked("sealed");
    }

    // Step 3: Producer-side scope-local fallback (DEMARCATION_FALLBACK)
    const fbHit = evalEntry(S, S.fallbacks, K, trace);
    if (fbHit.found) return cacheAndReturn(S, K, fbHit, trace);

    // Step 4: Schema default (PropertyKey only)
    if (K.hasDefault) return cacheAndReturn(S, K, resolvedDefault(K.defaultValue), trace);
    return cacheAndReturn(S, K, UNSET, trace);
}
```

#### Key Runtime Invariants

- **`SyntheticValue` re-entry:** When `evalEntry` executes a `SyntheticValue`
  in scope `ownerScope` (either `S` for local/overlay synthetics and inherited
  `evaluationScope: "consuming"` synthetics, or an ancestor `A` for inherited
  `"defining"` synthetics), every dependency
  `depKey` is resolved by calling `ownerScope.get(depKey)` with an `inProgress`
  cycle-detection set. A Runion depending on `[FONT]` therefore sees `FONT`
  after `slotPurposes` resolution automatically — without knowing anything
  about slots or overlays.
- **Always-on structural validation:** At scope construction — with zero
  `SyntheticValue` evaluation, in every build, under both timing strategies —
  a required synthetic whose declared dependency is absent from every
  reachable layer (including keys withheld via `TOMBSTONE`) throws
  `UnresolvableDependenciesError`, and cycles over declared dependency names
  throw. `optional: true` implies `mayDecline` (a dropped optional synthetic
  lets lower layers show through).
- **Declining synthetics (`NO_VALUE`) along `slotPurposes`:** If a `PurposeKey`
  is backed by a `mayDecline: true` `SyntheticValue` that returns `NO_VALUE`,
  `walkLayers` treats that layer as absent and continues down the remaining
  layers for that purpose, and if all layers miss, the `slotPurposes` loop
  advances to the next purpose name.
- **Tombstone vs. decline:** A `TOMBSTONE` on `PurposeKey` `p` stops the layer
  walk for `p` (blocking lower layers from supplying `p`), and then lets
  `slotPurposes` advance to the *next* purpose name in the list.
- **`SubScope<T>` merge (`mergeMode`):** For a `SubScope` key `K`, the
  effective merge is `rule?.mergeMode ?? K.defaultMerge ??
  K.valueType.defaultMerge`. With `"entries"` (the default for all current
  SubScope types), `resolveKey` walks the same layer sequence once per named
  entry and assembles one immutable value (e.g. OKLCH `L` from `ownLayer`,
  `H` from `parentOutbound`). With `"unit"`, the highest layer in `S`'s
  cascade holding *any* entry of `K` supplies the whole value, and its
  missing entries act as per-entry `TOMBSTONE`s — for `S` and, through
  `S.getInheritableProperties()`, for `S`'s children (they never reach past
  `S`). Missing entries then fall back to the type's own semantics (OKLCH
  missing channel, font default axis location, margin default). Interpolation
  follows the merge: `"entries"` interpolates per entry (today's per-channel /
  per-axis tracks); only `"unit"` uses a composite `valueType.interpolate`.
- **Outbound `"eigen"` propagation & `DEMARCATION_INHERITANCE` facade:**
  `S.getInheritableProperties()` returns a lazy, zero-copy outbound facade
  layered as:
  1. **Explicit outbound controls on `S`:**
     - `withholdPurposes` → `TOMBSTONE` per `(valueType, purposeName)`
     - `propertyRules[K].exportPurposes` → defining-scope `SyntheticValue(() => S.get(K))` per exported `PurposeKey`
     - `propertyRules[K].propagation === "eigen"` → `TOMBSTONE` on `K`
     - `propertyRules[K].propagation === "inherit"` → explicit pass-through of `S.get(K)` (overrides default `"eigen"` and `inheritancePolicyGen`)
  2. **Scope/actor policy (`inheritancePolicyGen`):** yields `TOMBSTONE` (or re-routes) for scope-specific `"eigen"` keys (e.g. `layoutRootSeedsPolicyGen`).
  3. **Key baseline (`PropertyKey.defaultPropagation === "eigen"`):** treated as `TOMBSTONE` outbound unless overridden by (1) or (2).
  4. **Underlying pass-through:** `S.ownLayer` → `S.overlayLayers` → `S.inboundLayer` (`parentOutbound` for `"open"`, `portLayer` for `"sealed"`), omitting `S.fallbacks` (never inherited).

  Because this facade is lazy and never copies `ownLayer`, a `SyntheticValue`
  three scopes up stays `unevaluated` until a descendant actually calls `get()`
  (with demand-driven timing, Roadmap 3 Stage 3 step 6; under Stage 2's eager
  settlement the facade still avoids the copy but its entries are already
  settled).

---

## 6. `DEMARCATION_INHERITANCE` & `TOMBSTONE` Unification

Outbound projection (`getInheritableProperties()`) handles built-in Runion
policies, `PropertyKey.defaultPropagation: "eigen"`, and author
`ScopeBoundaryModel` (`scope.boundary`) rules through the exact same
`DEMARCATION_INHERITANCE` channel:

1. **`propagation: "eigen" | "inherit"`:**
   - `"eigen"` (explicit rule, scope `inheritancePolicyGen`, or
     `PropertyKey.defaultPropagation === "eigen"`) emits `[prop, TOMBSTONE,
     DEMARCATION_INHERITANCE]` so `prop` is consumed locally on `S` and never
     leaks to descendants.
   - `"inherit"` on a `PropertyRoutingRule` overrides a baseline `"eigen"`
     policy and exposes `S`'s settled value of `prop` to descendants.
2. **`exportPurposes`:** For each rule with non-empty `exportPurposes`, emit
   `[purposeKey(prop.valueType, name), new SyntheticValue(identity, [prop]), DEMARCATION_INHERITANCE]`.
   - Re-exports the scope's settled own value to children **without
     self-clobbering** (e.g., a German block reads its parent's
     `metrics:host-reference` while publishing its own settled metrics as
     `metrics:host-reference` for an embedded Arabic blockquote).
   - Works even when `propagation === "eigen"` on the same property (e.g.,
     consuming `backgroundColor` locally while exporting it as `color:"surface"`).
   - Explicit `ScopeBoundaryModel` controls override built-in policy generators
     on the same key (matching existing `scope-resolution.mjs` semantics).
3. **`withholdPurposes` (`TOMBSTONE`):** Each entry emits
   `[purposeKey(valueType, purposeName), TOMBSTONE, DEMARCATION_INHERITANCE]`,
   removing that purpose from `getInheritableProperties()` so descendants fall
   through to the next entry in their `slotPurposes` (e.g., withholding an
   ancestor's `color:accent` or a lower Latin `font:heading`).
4. **Clean inbound / outbound separation:** `boundary.mode: "sealed"` and
   `inputMode` (`"slot"` / `"local-only"`) govern inbound reads only;
   `DEMARCATION_INHERITANCE` (`propagation: "eigen" | "inherit"` +
   `exportPurposes` + `withholdPurposes` + Runion policies) governs outbound
   projection only.
5. **Defining-scope vs. opt-in consuming-scope `SyntheticValue`s (`evaluationScope`):**
   - `exportPurposes` synthetics are **always `"defining"`** (never
     `"consuming"`): a parent exporting `metrics:host-reference` must publish
     its own settled metrics, not re-evaluate against the child.
   - If an opt-in `evaluationScope: "consuming"` `SyntheticValue` is
     routed via a purpose or inherited across a **`sealed`** boundary, either
     settle it at the `sealed` port boundary or restrict purpose-routed
     `"consuming"` synthetics to dependencies available in the consuming scope
     (otherwise bottom-up auto-port discovery cannot predict host-dependent
     formulas). In `MotionStage`, any `"consuming"` synthetic inherited from a Cold ancestor
     whose dependency is Hot in a child must also be promoted into the child's
     `hotDependencyOrder`.

---

## 7. Cold Routing vs. Hot Temporal Values & Lazy Provenance

### 7.1 KeyMoment Scopes & Cold Routing Fast Path

- **Two scope levels (matching today's `Animanion`):**
  1. **KeyMoment scope `K_i` at `momentT_i`:** `K_i.ownProperties` ▸
     `K_i.overlays` yield `K_i`'s **own contribution only** (never inherited
     values, so tracks stay sparse). Today
     `LocalScopeAnimanion._propertiesGenerator` (`animation-animanion.mjs:475`)
     yields these per KeyMoment; KeyMoment-baked synthetics (`DependentValue`,
     e.g. `autoOPSZ`) resolve at `momentT` against the same actor's tracks only
     (`_resolveLocalPropertyDependency`, l.513; reading parent scopes / overlays
     is the TODO at l.521, planned in
     [Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) §2.1).
  2. **Actor scope `S` at `t`:** `getKeyMomentsAnalysis` (l.69) turns the
     contributions into per-key tracks; their values sampled at `t` form
     `S.ownLayer` ▸ `S.overlays` ▸ `parentOutbound` (today
     `HierarchicalScopeAnimanion.getPropertiesFromGlobalT`, l.794). KeyMoment
     overlays therefore sit above `S`'s static overlays.
- **Routing is constant in `t`:** A track exists at every `t` once any
  KeyMoment sets its key (clamping outside its range, wrapping in loops), so
  the key set — including `PurposeKey`s published by KeyMoment overlays via
  `asPurposes` — is the union over all KeyMoments. Routing is not (yet)
  animated (a possible future goal):
  `S.overlays` and `S.boundary` belong to `S` (KeyMoments carry no
  `boundary`), and `S` passes its scope at `t` to its children. Slot and port
  wiring therefore resolves **once in Cold build**:
  - If the bound upstream key is in `upstreamHotKeys` (e.g., a parent `Layer`
    animates `textColor` with `exportPurposes: ["accent"]`, or a KeyMoment
    overlay publishes an animated purpose via `asPurposes`), the local
    property is automatically marked **Hot** and reads live values at `t`
    without re-walking `slotPurposes` per frame.
  - If the bound upstream key is **Cold**, the slot settles directly into
    `coldLocalMap` with zero per-frame cost.
- **Different Patches on different KeyMoments mix rather than swap:** With
  `PatchRef('de')` on `K_0` and `PatchRef('ar')` on `K_1`, `ar`-only keys
  apply from `t = 0` (clamping), `de`-only keys persist after `K_1`, and
  shared keys interpolate (or hold, if discrete). This is ordinary sparse-track
  behaviour, the same as for plain KeyMoment fields today (cf. the `Styles`
  Layer in `decovar-specimen.json`, which pins all 15 axes on every
  KeyMoment), not a routing problem; momentary KeyMoment properties
  (`propertyModes`, Temporal KeyMoments Spike §8) address it. A held dynamic-struct value (a Runion algorithm choice,
  `template`) is likewise just a discrete value track.

### 7.2 Scope Inspection API (`peek`, `declaredKeys`, `explain`, Read Tracking)

Because Stage 2 removes implicit whole-scope iteration (`[Symbol.iterator]`,
`entries()`, `values()`, `forEach()`, `size`) and Stage 3 step 6 makes `Scope`
evaluation **deeply demand-driven** across overlays and ancestors (via lazy
outbound `DEMARCATION_INHERITANCE` facades and direct `CascadingMap` walks),
the hot and inspection surface of `Scope` is explicitly separated. (Until the
switch, eagerly settled entries report `resolved` / `absent`, never
`unevaluated`.)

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
    readonly sourceLayer?: string;    // e.g. "overlay:Arabic Patch", "ancestor:article"
    readonly matchedPurpose?: string; // for 'slot': first matching slotPurposes entry (without forcing)
    readonly blockedBy?: "local-only" | "sealed" | "eigen" | "tombstone";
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
    readonly sourceLayer?: string;        // e.g. "overlay:Arabic Patch", "parent:blockquote"
    readonly matchedPurpose?: string;     // for 'slot': winning slotPurposes entry
    readonly triedPurposes?: string[];    // earlier slotPurposes entries that missed
    readonly shadowedByHigher?: Array<{   // lower layers that also supplied this key/purpose
        readonly layer: string;
        readonly value: unknown;
    }>;
    readonly blockedBy?: "local-only" | "sealed" | "eigen" | "tombstone";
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

## 8. Zero-Config Fast Path & Verification Criteria

1. **Zero-config parity:** When `overlays` is empty and `ScopeBoundaryModel`
   (`scope.boundary`) is at its default state (`mode: "open"`, empty
   `propertyRules`, `purposePorts`, `withholdPurposes`), scope resolution
   bypasses routing lookups completely and passes 100% of the Stage 0 golden
   parity suite unchanged.
2. **Core routing unit tests:**
   - Coexistence of `purposeKey(VALUE_FONT, "heading")` and
     `purposeKey(VALUE_COLOR, "heading")` with zero collision and arbitrary
     purpose strings (`"ar:heading"`, `"custom/accent"`).
   - Composed `CascadingMap` + `slotPurposes` first-hit precedence (including
     multi-purpose `asPurposes`, `CompositePatch` multi-role composition,
     and `mayDecline` / `NO_VALUE` continuation along `slotPurposes`).
   - Universal `local-first` behavior across `open` / `sealed` / `local-only` /
     `slot`, including `ownProperties` (`ownLayer`) winning over attached
     `overlays` and both applying inside a `sealed` wall.
   - Generic central Patch adaptation: `PatchBindingModel` with
     `defaultApplyMode: "ignore"` + `exportRules` cherry-picking one property
     as `export-only` to feed a consumer's differently-named `slot` without
     leaking unlisted Patch properties.
   - Orthogonal inbound + outbound composition: `backgroundColor` with
     `inputMode: "slot"` (`slotPurposes: ["surface"]`) + `propagation: "eigen"`
     (paints local box, spent locally, children stay transparent); direct overlay
     setting an `"eigen"` property on `S`; overriding `defaultPropagation: "eigen"`
     to `propagation: "inherit"` on a container.
   - `PatchApplyModeModel`: `'direct'` vs. `'export-only'` vs. `'both'`, plus
     non-destructive toggling.
   - Nested sealed actors with `WeakMap` auto-ports (`portLayer`), custom
     `importPurposes` override, and `blocked: true`.
   - `exportPurposes` non-self-clobbering & `withholdPurposes` `TOMBSTONE`
     fallback.
   - `asPurposes` vs. `exportPurposes` on the same purpose: a binding
     publishing `color:"accent"` via `asPurposes` plus a rule exporting `S`'s
     settled `textColor` as `color:"accent"`; `S`'s slots read the
     `asPurposes` value, its children read the `exportPurposes` value.
   - `SyntheticValue` re-entry reading a `slot`-resolved `PropertyKey`.
   - `scope.explain(propKey)` accuracy across local, overlay, slot, inherited,
     fallback, default, and blocked cases.
   - Structural validation: a required synthetic with a missing or
     `TOMBSTONE`-withheld dependency, and a declared dependency cycle, throw at
     scope construction without executing any `SyntheticValue`.
   - Evaluation scope: an `autoOPSZ`-style `evaluationScope: "consuming"`
     synthetic follows each child's own `fontSize`, while `"defining"` keeps
     the parent's settled value; both give identical results under eager and
     demand-driven timing.
   - Evaluation-count probe (wikipedia fixture, executed-`SyntheticValue`
     counts): Stage 2 records the eager baseline; Stage 3 step 6 reports the
     reduction.
   - *(Stage 3 step 6)* Deep lazy evaluation & non-forcing inspection: a `SyntheticValue` 3+ scopes
     up re-exported via `exportPurposes` stays `status: "unevaluated"` under
     `declaredKeys()` and `peek()` until a descendant calls `get()`, memoizes
     once across siblings, and stays unevaluated when shadowed; opt-in
     `setReadTracking(true)` records touched keys with zero allocation when off.
   - `SubScope<T>` merge: "bold italic" (`CompositeStylePatch` bold `{wght}` +
     italic `{slnt}`) keeps both axes; an `opsz` StylePatch over a heading
     keeps the heading's `wght`; a child setting only OKLCH `L` inherits the
     parent's `C`/`H`; `mergeMode: "unit"` on `S` masks inherited `H` for `S`
     and its children; sparse color/axis KeyMoments interpolate per entry.
   - Patch kinds & migration: StyleLinks reject scope Patches and
     `PatchRef` / `ownProperties` reject `StylePatch`es; a `CompositeStylePatch`
     migrated from v0 (legacy base → override order reversed to
     highest-precedence first, see Roadmap 3 Stage 3) resolves identically,
     incl. an order-sensitive composite (members setting the same property).

## Related Documents

- [Compositor: Holistic Plan]({{rootPath}}docs/planning/compositor/holistic-plan/) — Target conceptual design and the six capabilities unlocked.
- [Compositor: Roadmap 3]({{rootPath}}docs/planning/compositor/roadmap-3/) — Staged execution plan (Stage 3 Steps 1–6).
- [Compositor: Temporal KeyMoments Spike]({{rootPath}}docs/planning/compositor/temporal-keymoments-spike/) — Stage 1 Step 3 hot/cold temporal engine specification.
- [DEMARCATION_FALLBACK]({{rootPath}}docs/planning/compositor/DEMARCATION_FALLBACK/) — Producer-side scope-local fallbacks.
