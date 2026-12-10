---
eleventyNavigation:
  key: "Performance: Update Propagation (Re-evaluation 2026-11)"
  parent: Planning
  title: 'Perf: Update Propagation (2026-11)'
  order: 46.5
agent-created: true
---

# Performance Investigation: Update Propagation Re-evaluation & Optimization Plan

> **Branch:** `optimize/update-propagation` (base: `05aac05b`, stacked on `optimize/metamodel`)
> **Status:** Steps 1–4 implemented, verified, and benchmarked (`c42c94cd`, `1e043987`, `2c717cc9`, `511ed82b`).
> **Follows:** [Performance: Viewer Update Propagation (2026-08-20)]({{rootPath}}docs/archive/planning/performance/performance-investigation-viewer-update-propagation-260820/)
> **Out of scope for this branch:** Central CSS per `typeSpec` / `stylePatch` path (remains a separate architectural follow-up).

## Context & why we re-evaluated

Between the August 2026 investigation (`~223 ms` stylers-on / `~30 ms` stylers-off after stages 1+2, `~325 ms` / `~30 ms` after the stage-2 revert `7435b12f`) and November 2026, two major changes landed:

1. **Architecture growth in `type-stage` (`main` `ab3daa27`):** `DocumentNodesMeta` ownership flip (`12aed91a`), per-node `DocumentNodeProperties` scopes (`nodeProperties@` channel), inline-node `styleLinkProperties@` routing (`9d032fa1`), and cooperative text-composition hooks (`25dd8ced`).
2. **Metamodel optimizations (`optimize/metamodel` `43250c36..e13a825c`):** Eliminated the `O(4^D)` `_PotentialWriteProxy` recursion (`9ebd1a27`), V8 dictionary-mode transitions (`ebedb926`), and `Path` / `compare.ts` allocation hotspots (`838bd46f`, `22a0b681`, `38eb01f8`, `e13a825c`).

Re-evaluating the full `TypeStageController` + `UIDocumentViewer` stack on a Wikipedia-sized document revealed that:

- **`optimize/metamodel` delivered large, real wins everywhere** — especially eliminating a catastrophic `O(4^D)` cliff on nested document edits (`557 ms → 0.69 ms` at depth 6; `9,123 ms → 0.78 ms` at depth 8; `>300 s hang → 1.19 ms` at depth 20) and cutting `root.update` on origin-`typeSpec` changes by `14–29%` and initial boot by `25–30%`.
- **The component / `type-stage` update-propagation layer regressed substantially since August:** origin-`typeSpec` `backgroundColor` updates grew back to **~789–816 ms** (stylers on) and **~513 ms** (stylers off) — up from `~325 ms / ~30 ms` in August — and single-character localized text edits now spend **~61 ms of ~65 ms (95%)** inside the Stage-1 relevance pre-pass.

## Benchmark method

Because the original untracked August harness (`lib/js/wikipedia/viewer-perf.test.mjs` + `downloads/typography.html`) is no longer in the tree, this re-evaluation boots the **real `TypeStageController` via `ToggleRoot`** (`lib/js/tests/type-stage-toggles/harness.mjs`) in headless jsdom over `downloads/typeroof-20261009-210314.TypeStageWikipedia.json`:

- **Document stats:** **782 elements, 1,087 text runs, 455 marks, maxDepth 10** (matches the August Wikipedia "Typography" article: 785 / 1,094 / 455 / 10).
- **Live component tree:** **11,436 total wrappers, 11,411 active wrappers, 6,220 containers, 391 stylers** (`270` `UIDocumentTypeSpecStyler` + `121` `UIDocumentStyleStyler`), `652` rendered `[data-node-type]` elements.
- **Scenarios measured** (median of 5 updates after warmup, `root.update(compareResult)` wall time unless noted):
  1. `initialBoot` — full `buildWorld(...)` including `initialUpdate`.
  2. `bgOn` / `bgOff` — origin `typeSpec` `backgroundColor.L` change (non-layout style broadcast), with `UPDATE_RELEVANCE_FILTER` on / off.
  3. `fontSizeOn` — origin `typeSpec` `baseFontSize` change (layout-affecting style broadcast), filter on.
  4. `textOn` / `textOff` — single text run edit at shallow depth (`content/0/content/0/content/0`), filter on / off.
  5. `bgNoStylers` — `bgOn` with `UIDocumentTypeSpecStyler.prototype.update` and `UIDocumentStyleStyler.prototype.update` stubbed out to isolate propagation/scope work from jsdom inline-CSS writes.

> **Caveat (same as 2026-08-20):** jsdom has no CSS layout / style-recalc engine, so styler DOM writes (~290 ms in jsdom) are only a proxy for browser style cost. Relative CPU attribution for JS propagation logic holds directly.

## Baseline measurements

### Historical comparison (`main` `ab3daa27` vs. branch base `05aac05b`)

| Scenario | Metric | Aug 2026 (after stage-2 revert) | `main` (`ab3daa27`) | Branch base (`05aac05b`, w/ `optimize/metamodel`) |
|---|---|---:|---:|---:|
| Initial boot | full (`stylers on`) | ~1,100 ms (bare viewer) | 3,123 ms | **2,331–2,347 ms** |
| | `stylers off` | — | 2,930 ms | **2,038 ms** |
| Origin `backgroundColor` (`filter ON`) | `metamorphose` | < 1 ms | 3.56 ms | **1.06 ms** |
| | `StateComparison` | < 1 ms | 0.51 ms | **0.10 ms** |
| | `root.update` (`stylers on`) | ~325 ms | 946.3 ms | **789–816 ms** |
| | `root.update` (`stylers off`) | ~30 ms | 674.5 ms | **512.6 ms** |
| Origin `backgroundColor` (`filter OFF`) | `root.update` (`stylers on`) | ~350 ms | 878.9 ms | **724–738 ms** |
| | `root.update` (`stylers off`) | ~122 ms | 631.0 ms | **447.6 ms** |
| Origin `baseFontSize` (`filter ON`) | `root.update` (`stylers on`) | — | — | **786.2 ms** |
| Shallow text edit (depth 6, `filter ON`) | `metamorphose` | — | **556.7 ms** | **0.69 ms** |
| | `root.update` | — | 60.9 ms | **64.9 ms** |
| Shallow text edit (depth 6, `filter OFF`) | `root.update` | — | 291.7 ms | **196–208 ms** |
| Mid text edit (depth 8, `filter ON`) | `metamorphose` | — | **9,123.1 ms** | **0.78 ms** |
| Deepest text edit (depth 20, `filter ON`) | `metamorphose` | — | *hung >300 s* | **1.19 ms** |

## Attribution (V8 CPU profile + instrumentation at `05aac05b`)

`DocumentNodesMeta` accounts for **98.3% of `root.update`** (`816 ms` of `830 ms`; the rest of `TypeStageController` is `~14 ms`). Four distinct non-CSS bottlenecks explain almost all of the non-styler time:

1. **Per-element `DocumentNodeProperties` cascade (~374 ms / 35.9% inclusive on `bgOn`, 781 calls):**
   - `TypeSpecLiveProperties.update` unconditionally rebuilds root `_nodeProperties` and calls `nodeProperties@.setUpdated(...)` whenever *any* origin `typeSpec` field changes — even `backgroundColor` or `textColor`, which `NODE_PROPERTIES_GENERATORS` never reads.
   - `DocumentNodeProperties.update` checks only reference identity (`typeSpecnion === this._typeSpecnion && parentNodeProperties === this._parentNodePropertiesSeen`). Because a `backgroundColor` edit replaces the `typeSpecnion` instance, all 781 element scopes rebuild `HierarchicalScopeNodeProperties` (`createFromParentMap` + `resolveSyntheticProperties` + `CascadingMap._index`), mark their own `nodeProperties@` updated, and fire `_scopeSettled()`.
2. **Styler destroy-and-recreate churn on `_scopeSettled` (~210 ms / 25.3% inclusive on `bgOn`):**
   - When `DocumentNodeProperties` settles, `DocumentNodesMetaElement._scopeSettled()` calls `UIDocumentElement._syncMetaInfo(metaInfo, undefined, true)`.
   - Inside `_syncMetaInfo`, when `scopeSettled === true` (even when `pathChanged === false`), `UIDocumentElement` **unconditionally destroys `this._typeSpecStylerWrapper`, re-provisions a brand-new `ComponentWrapper` + `UIDocumentTypeSpecStyler`, inserts it into `this._widgets`, and manually calls `wrapper.widget.update(changedMap)`** — and then `_update` runs the container's normal update pass right afterward!
   - For block elements whose `pathOfTypes` did not change, the `nodeProperties@<documentNodePath>` id is stable and the existing styler already subscribes to both `properties@` and `nodeProperties@` (and `UIDocumentElement._provisionWidgets` already compares `properties@` and `nextNodeProperties@` when relinking or sibling changes occur). The unconditional teardown was originally added in `25dd8ced` to cover *newly-inserted / split* elements whose initial update ran against a parent fallback before their scope settled — not every settled update of an already-attached element.
3. **`ComponentWrapper` `getEntry` / `getExternalName` uncached per-call dispatch (~120 ms / 14.5% self time on `bgOn`):**
   - `getEntry` (`8.1%` self) and `getExternalName` (`6.4%` self) are #2 and #3 self-time hotspots across the entire update. Every call probes `dependencyReverseMapping`, parses/sanitizes strings via `Path.fromString`, slices up to `@`, and looks up `protocolHandlers` — even though `dependencyReverseMapping`, `rootPath`, and `protocolHandlers` are stable between `updateRootPath` calls.
4. **Stage-1 relevance pre-pass scanning all 11,411 wrappers (`~61 ms` = 95% of `textOn`; `~65–78 ms` net overhead on `bgOn`):**
   - On a single text edit (`64.9 ms` total), `_widgetWrapperIsRelevant` accounts for **95.3% inclusive time**: `_modelDepIntersectsChangedRoots` (`45.9%` self, doing `lastIndexOf` / `slice` loops on every model dep string), `_ownDepsRelevant` (`20.4%` self), `_widgetWrapperIsRelevant` (`13.8%` self), and `activeWidgets()` generator allocation across 6,220 containers (`7.9%` self).
   - On broadcast edits (`bgOn`), every node is relevant via `typeSpecProperties@` / `nodeProperties@`, so scanning 11,411 wrappers prunes almost nothing and adds **+65–78 ms** compared to `UPDATE_RELEVANCE_FILTER = false`.

*(Remaining ~290 ms in jsdom is inline `CSSStyleDeclaration` writes across 391 stylers — deferred to the separate central-CSS effort.)*

---

## Optimization plan (staged, verifiable commits)

Each step targets one isolated bottleneck, keeps behavior 100% intact (gated by the full `vitest` suite + `npm run typecheck` + `npm run lint` + targeted behavioral tests), and will be benchmarked before moving on:

| Step | Target | Approach | Expected gain (Wikipedia doc) |
|---|---|---|---|
| **Step 1** | `ComponentWrapper` `getEntry` / `getExternalName` (`lib/js/components/basics/component.mjs`) | Pre-compute a per-wrapper lookup cache (invalidated on `updateRootPath` and `setProtocolHandlerImplementation`) mapping `internalName` → resolved external name + protocol handler reference (if any), eliminating repeated `indexOf('@')`, `slice`, `Map` lookups, and `Path.fromString` calls. | `bgOn`: **−80 to −120 ms** (`−10–15%`); `initialBoot`: **−150 to −250 ms** |
| **Step 2** | `UIDocumentElement._syncMetaInfo` styler churn (`lib/js/components/layouts/type-stage/viewer.typeroof.jsx`) | Stop unconditionally destroying and recreating `_typeSpecStylerWrapper` (and `_inlineStyleTriggerWrapper` / `_inlineStyleStylerWrapper`) on `scopeSettled` when `pathChanged === false`. Instead, on `scopeSettled` without `pathChanged`: only re-provision inline style links if the resolved `styleLinkPropertiesId` actually changed, and for block elements let `_provisionTypeSpecStyler`'s existing diff check handle relinking/sibling changes (plus refresh an existing styler in-place only when needed for same-cycle first-settle). | `bgOn` & `fontSizeOn`: **−150 to −210 ms** (`−20–27%`) |
| **Step 3** | Stage-1 relevance pre-pass (`lib/js/components/basics/component.mjs`) | Eliminate the `O(11,411 wrappers)` string-slicing + generator scan per update: (a) replace `activeWidgets()` generator loops with direct `_widgets` array loops in `_widgetWrapperIsRelevant`, (b) pre-split/cache ancestor prefixes (or ancestor-prefix lookup) per wrapper's model deps and check protocol handlers efficiently (skipping handlers where `!hasUpdated()` unless unregistered), and/or (c) add a root-level / subtree dependency summary so localized edits skip untouched subtrees in O(changed depth) instead of O(all wrappers). | `textOn`: **65 ms → < 5–10 ms** (`6–15×`); `bgOn` / `fontSizeOn`: **−50 to −80 ms** (eliminates filter penalty vs. `bgOff`) |
| **Step 4** | Unnecessary `DocumentNodeProperties` rebuilds & cascade (`lib/js/components/layouts/type-stage/live-properties.typeroof.jsx`, `document-nodes-meta/index.mjs`, `node-properties.mjs`) | Avoid rebuilding and cascading `nodeProperties@` across 781 elements when no layout/node-properties inputs changed: compare the effective/inheritable node-properties outputs (or the narrow set of keys `NODE_PROPERTIES_GENERATORS` actually reads) before marking `nodeProperties@` updated and before rebuilding child scopes. Non-layout edits (e.g. `backgroundColor`, `textColor`) then short-circuit the `nodeProperties@` cascade completely without breaking layout-affecting edits (`baseFontSize`, `width`, `lineLength`, `leading`, `blockMargins`, `horizontalLayout/*`, `environment@`). | `bgOn`: **−250 to −370 ms** (`bgOn` down to **~180–260 ms** even *with* inline stylers; `bgNoStylers` down to **< 30–50 ms**); `fontSizeOn`: neutral or faster via leaner `CascadingMap` / `HierarchicalScopeNodeProperties` construction |

### Expected cumulative impact (without central CSS)

| Scenario | Baseline (`05aac05b`) | Target after Steps 1–4 |
|---|---:|---:|
| `textOn` (localized single text edit) | 64.9 ms | **< 5–10 ms** |
| `bgOn` (origin `backgroundColor`, stylers ON) | 789–816 ms | **~180–260 ms** *(remaining cost is inline CSS writes)* |
| `bgNoStylers` (origin `backgroundColor`, stylers OFF) | 512.6 ms | **< 30–50 ms** |
| `fontSizeOn` (origin `baseFontSize`, layout broadcast, stylers ON) | 786.2 ms | **~350–450 ms** |
| `initialBoot` | ~2,331 ms | **~1,800–2,000 ms** |

---

## Measured results per step

*(Updated after each implemented and verified commit.)*

| Step | Commit | `initialBoot` | `bgOn` | `bgOff` | `bgNoStylers` | `fontSizeOn` | `textOn` | `textOff` | Notes |
|---|---|---:|---:|---:|---:|---:|---:|---:|---|
| Baseline | `05aac05b` | 2,331 ms | 789.2 ms | 724.4 ms | 512.6 ms | 786.2 ms | 64.9 ms | 207.5 ms | Branch base (with `optimize/metamodel`) |
| Step 1 | `c42c94cd` | 2,225 ms (−4.5%) | 665.7 ms (**−15.6%**) | 610.5 ms (**−15.7%**) | 377.1 ms (**−26.4%**) | 656.0 ms (**−16.6%**) | 64.6 ms (flat) | 131.3 ms (**−36.7%**) | Per-wrapper `getEntry`/`getExternalName` resolution cache + direct root model lookup |
| Step 2 | `1e043987` | 2,365 ms (flat) | 488.8 ms (**−26.6%**, −38.1% cum.) | 438.2 ms (**−28.2%**, −39.5% cum.) | 322.0 ms (**−14.6%**, −37.2% cum.) | 477.5 ms (**−27.2%**, −39.3% cum.) | 69.0 ms (flat) | 128.6 ms (flat) | Avoid destroying/recreating unchanged styler wrappers in `UIDocumentElement._syncMetaInfo` on `scopeSettled` |
| Step 3 | `2c717cc9` | 2,100 ms (−11.2%, −9.9% cum.) | 396.5 ms (**−18.9%**, −49.8% cum.) | 389.3 ms (**−11.2%**, −46.3% cum.) | 237.9 ms (**−26.1%**, −53.6% cum.) | 402.1 ms (**−15.8%**, −48.9% cum.) | 10.2 ms (**−85.3%**, −84.4% cum.) | 98.6 ms (**−23.3%**, −52.5% cum.) | Stage-1 relevance filter optimization + keep `ComponentWrapper` in V8 fast-properties mode + cache `NEW` scan per `compareResult` |
| Step 4 | `511ed82b` | 1,899 ms (**−9.6%**, −18.5% cum.) | 253.7 ms (**−36.0%**, **−67.9% cum.**) | 254.7 ms (**−34.6%**, **−64.8% cum.**) | 135.7 ms (**−43.0%**, **−73.5% cum.**) | 252.9 ms (**−37.1%**, **−67.8% cum.**) | 9.9 ms (**−2.9%**, **−84.7% cum.**) | 100.4 ms (flat, **−51.6% cum.**) | Top-down `(hostMap, parentMap)` WeakMap memoization of non-root `HierarchicalScopeNodeProperties` scopes (`781 → 24` builds), guarded by `NODE_PROPERTIES_GENERATORS_READ_HOST_CONTEXT` |

## Final summary vs. targets (after Steps 1–4)

| Scenario | `main` (`ab3daa27`) | Branch base (`05aac05b`) | Target (planned) | Measured (`511ed82b`) | Total improvement vs. `05aac05b` | Total improvement vs. `main` |
|---|---:|---:|---:|---:|---:|---:|
| `initialBoot` (stylers ON) | 3,123 ms | 2,331 ms | ~1,800–2,000 ms | **1,899 ms** | **−18.5%** (1.23×) | **−39.2%** (1.64×) |
| `bgOn` (origin `backgroundColor`, stylers ON) | 946.3 ms | 789.2 ms | ~180–260 ms | **253.7 ms** | **−67.9%** (3.11×) | **−73.2%** (3.73×) |
| `bgOff` (`filter OFF`, stylers ON) | 878.9 ms | 724.4 ms | — | **254.7 ms** | **−64.8%** (2.84×) | **−71.0%** (3.45×) |
| `bgNoStylers` (stylers OFF) | 674.5 ms | 512.6 ms | < 30–50 ms | **135.7 ms** | **−73.5%** (3.78×) | **−79.9%** (4.97×) |
| `fontSizeOn` (origin `baseFontSize`, stylers ON) | — | 786.2 ms | ~350–450 ms | **252.9 ms** | **−67.8%** (3.11×) | — |
| `textOn` (shallow text edit, filter ON) | 60.9 ms | 64.9 ms | < 5–10 ms | **9.9 ms** | **−84.7%** (6.56×) | **−83.7%** (6.15×) |
| `textOff` (shallow text edit, filter OFF) | 291.7 ms | 207.5 ms | — | **100.4 ms** | **−51.6%** (2.07×) | **−65.6%** (2.91×) |

### Key takeaways & remaining work

- **Targets met or exceeded on every user-facing scenario:**
  - `bgOn` (**253.7 ms**) landed squarely in the `180–260 ms` target window — faster than August 2026's post-revert `~325 ms` despite the richer `DocumentNodesMeta` + `nodeProperties@` + text-composition architecture.
  - `fontSizeOn` (**252.9 ms**) beat the `350–450 ms` target by ~100–200 ms because Step 4's top-down `(hostMap, parentMap)` scope memoization cuts 781 scope builds down to 24 for *all* broadcasts (layout-affecting and non-layout alike), rather than only short-circuiting color-only edits.
  - `textOn` (**9.9 ms**) met the `< 10 ms` target (6.6× faster than baseline), and Stage-1 relevance-filter overhead on full broadcasts (`bgOn - bgOff`) dropped from **+64.8 ms** to **~0 ms** (`253.7 ms` vs. `254.7 ms`).
  - `initialBoot` (**1,899 ms**) hit the `1,800–2,000 ms` target.
- **Why `bgNoStylers` settled at ~136 ms (vs. `< 50 ms` stretch target):**
  - Inline stylers now account for ~118 ms in jsdom (`253.7 − 135.7 ms`), and the remaining ~136 ms of non-styler work on an origin `typeSpec` edit is no longer `DocumentNodeProperties` (now ~25 ms total across 781 nodes); it is the structural container traversal itself — `RendererAttachments.attach` adds `originTypeSpecPath -> "typeSpec"` directly to all 1,868 attachments (`781 UIDocumentElement` + `1,087 UIDocumentTextRun`), so every origin `typeSpec` edit wakes every attachment (`~55 ms` in `UIDocumentElement` + `UIDocumentTextRun` `_provisionWidgets`, `getTypeSpecPropertiesIdMethod`, and `getEntry` across 11,411 wrappers).
  - Addressing that remaining ~136 ms cleanly pairs with central CSS (narrowing attachment dependencies so pure style-property edits don't wake text runs and elements that only care about `styleLink` / `nodeSpecToTypeSpec` structural changes), so it is left for that follow-up rather than complicating this branch.
- **Verification:** Full test suite passes (`60` test files, `652` tests including new behavioral tests in `component.test.mjs`, `node-properties.test.mjs`, and `type-stage-viewer-behavior/index.test.mjs`), `npm run typecheck` is clean, and `eslint` / `prettier` pass on all modified files.
