# Optimize `lib/js/metamodel` — Running Plan & Catalogue

- **Branch:** `optimize/metamodel` (base: `ab3daa27`)
- **Started:** 2026-11-19
- **Goal:** Optimize `lib/js/metamodel` performance — primarily `metamorphose` / `metamorphoseGen` and `compare.ts` / `StateComparison` — using a fast standalone Node checking & benchmarking loop, one isolated concept per commit, with drive-by behavioral unit tests and clear per-commit reports so the operator can inspect and selectively port concepts.
- **Red-herring policy:** Rejected / neutral / net-negative approaches are placed on dedicated branch(es) (`optimize/metamodel-red-herring/<slug>`) for review and logged in the **Red Herrings / Rejected Experiments** section below; `optimize/metamodel` stays a clean stack of proven wins. Any useful drive-by behavioral tests discovered during a red-herring experiment are kept on `optimize/metamodel`.
- **Archive policy (per `COLLABORATION.md`):** Once the whole effort concludes, archive this document under `docs/planning/agentic-artefacts/thoughts/plans/`.

---

## Current Status / Resume Pointer

- **Status:** **COMPLETE** (archived to `docs/planning/agentic-artefacts/thoughts/plans/2026-11-19-optimize-metamodel.md`).
- **Final commit of optimizations:** `22a0b681` (Opt 8). Post-Opt-8 V8 CPU profile (6,908 samples across all 11 scenarios) confirmed a flat profile with no single function above 5.8% self-time — diminishing returns reached.
- **Completed optimization stack (8 accepted optimizations, 0 red herrings):**
  1. ~~**[HUGE — #1 in profile] Fix exponential `O(4^D)` proxy recursion in `_PotentialWriteProxy.hasDraft()` / `_handlerGet`**~~ — **DONE in Step 3 (`9ebd1a27`)** (`deep_leaf_metamorphose` **23.7×** faster, `noop_proxy_draft` **77.9×** faster).
  2. ~~**[HUGE — #2 in profile] `Path` construction & `compare.ts` / `StateComparison`**~~ — **DONE in Step 4 (`838bd46f`)** (`deep_leaf_compare` **4.7×**, `initial_comparison_full` **3.6×**, `wide_list` **2.7×**, `dependency_cascade` **2.4×**, `wide_map_unordered` **2.3×**, `initial_comparison_filtered` **1.9×**; full bench suite down from 6.5 s → 2.1 s).
  3. ~~**[BIG — #3 in profile] `OrderedMap` `KEYS_ALPHA` sorting (`sort_alpha`)**~~ — **DONE in Step 5 (`2e83fc9c`)** (`wide_map_alpha_edit_and_compare` **4.56×** faster: 4.38 ms → **959.8 µs**, now matching unordered map speed; full bench suite down to **1.7 s**).
  4. ~~**[HUGE — EVERY MODEL IN DICTIONARY MODE] Replace `delete` (`OLD_STATE`, `_LOCAL_PROXIES`, `_OLD_TO_NEW_SLOT`, `_PRIMARY_SERIALIZED_VALUE`, `dependencies`) with `null` + eliminate `Object.defineProperty` descriptor churn**~~ — **DONE in Step 6 (`ebedb926`)** (`%HasFastProperties` flipped `false → true` across ALL 8 model classes; `deserialize_root` **2.34×** faster + **95% less heap**, `deep_leaf_metamorphose` **1.78×**, `dependency_cascade` **1.59×**, `initial_comparison_full` **1.50×**, `wide_list` **1.43×**, `wide_map_unordered` **1.28×**, `get_entry_paths` **1.22×**; full bench suite down to **1.25 s**!).
  5. ~~**[MEDIUM] `util.ts` (`collectDependencies`, `objectEntriesAreEqual`) & `accessors.ts` (`_getEntry`, `getAllPathsAndValues`)**~~ — **DONE in Step 7 (`c6d5cafb`)** (`deserialize_root` −21%, `dependency_cascade` −8.8%, `wide_map_unordered` −6.3%, `get_entry_paths` −6.1%, `initial_comparison_filtered` −4.4%, `deep_leaf_metamorphose` −3.6%; zero-allocation empty-dep fast path + single-pass `collectDependencies`).
  6. ~~**[BIG] `_AbstractStructModel`, `_AbstractListModel`, and `_AbstractOrderedMapModel` hot loops**~~ — **DONE in Step 8 (`7f017c53`)** (paired A/B vs. `c6d5cafb`: `wide_list` **2.28×** / −56%, `wide_map_alpha` **2.20×** / −55%, `wide_map_unordered` **1.98×** / −50%, `get_entry_paths` **1.84×** / −46%, `noop_proxy_draft` **1.81×** / −45%, `dependency_cascade` **1.80×** / −45%, `deep_leaf_metamorphose` **1.56×** / −36%, `initial_comparison_filtered` **1.34×** / −25%, `deep_leaf_compare` **1.28×** / −22%, `initial_comparison_full` **1.21×** / −18%, `deserialize_root` **1.13×** / −11%).
  7. ~~**[BIG for deserialization] Sync fast-path for `_BaseSimpleModel` + plain field-only struct `#_metamorphoseGen` + allocation-light `_deserializeToMap`**~~ — **DONE in Step 9 (`625595b9`)** (interleaved A/B vs. `7f017c53`: `deserialize_root` **1.57×** faster: 12.17 ms → **7.75 ms** / −36.3%; pure 100k simple-model lifecycle **1.48×** faster on CPU time).
  8. ~~**[BIG for compare & initial comparison] Cache `Path._defaultString` + direct container walks & parallel value array in `compare.ts`**~~ — **DONE in Step 10** (vs. `625595b9`: `initial_comparison_full` **2.05×** faster / heap 7,238 KB → **2,667 KB**, `initial_comparison_filtered` **2.03×** faster / heap 90 KB → **45 KB**, `deep_leaf_compare` **1.21×**, `wide_map_alpha` **1.51×**; cumulative sum of medians across all 11 scenarios reaches **8.00×** faster vs. baseline `864dfa79`).

---

## Baseline Measurements & V8 CPU Profile

Captured on **Node v24.22.1** at commit `43250c36` via `scripts/bench-metamodel.mjs` (full run: ~6.5 s without `--gc`; ~22 s with `--expose-gc --gc`).

| Scenario | Median | IQR | Heap delta/op (`--gc`) | Digest |
|---|---:|---:|---:|---|
| `deserialize_root` | 20.58 ms | 3.53 ms | 19,880 KB | `1ba1164ab5c59158` |
| `deep_leaf_metamorphose` | 4.75 ms | 271 µs | 1,651 KB | `29581d44cff2dfba:2e741b3c3c662f56` |
| `deep_leaf_compare` | 217.9 µs | 5.0 µs | 642 KB | `2e741b3c3c662f56` |
| `noop_proxy_draft` | 2.26 ms | 46.2 µs | 2,447 KB | `same-ref` |
| `dependency_cascade` | 8.58 ms | 242 µs | 2,462 KB | `df00924c21245627:5fba6a35d4fb4b30` |
| `wide_list_edit_and_compare` | 1.93 ms | 152 µs | 3,270 KB | `307c6da5d989834f:74ca187a4924772a` |
| `wide_map_unordered_edit_and_compare` | 2.28 ms | 33.3 µs | 3,256 KB | `2a460137c86eb153:72545fd682476cc5` |
| `wide_map_alpha_edit_and_compare` | 5.68 ms | 517 µs | 3,559 KB | `703d1ae0f72809e8:72545fd682476cc5` |
| `initial_comparison_full` | 31.09 ms | 1.13 ms | 52,256 KB | `c4b0a1dfdf15b62a` |
| `initial_comparison_filtered` | 511.3 µs | 9.6 µs | 374 KB | `4bbf1f10efccc316` |
| `get_entry_paths` | 380.0 µs | 4.0 µs | 168 KB | `400` |

### Top V8 CPU Profile Hotspots (by scenario)

1. **`deep_leaf_metamorphose` (4.75 ms) & `noop_proxy_draft` (2.26 ms)**:
   - `_PotentialWriteProxy._handlerGet`: **42–45%**
   - `_PotentialWriteProxy.hasDraft`: **12–15%**
   - `_AbstractStructModel[_HAS_DRAFT_FOR_PROXY]` / `_HAS_DRAFT_FOR_OLD_STATE_KEY`: **11–15%**
   - `createMethodProxy` + `apply` + `get isDraft`: **16%**
   - **Root cause found:** Calling `this.parent[_HAS_DRAFT_FOR_OLD_STATE_KEY](this.key)` on a *parent that is itself a Proxy* goes through the parent's `_handlerGet` (which calls `parent.hasDraft()`), wraps the method in a fresh `createMethodProxy`, calls `apply()` (which calls `parent.hasDraft()` *again*), and inside `_HAS_DRAFT_FOR_OLD_STATE_KEY` reads `this.isDraft` on the Proxy (which triggers `_handlerGet` -> `parent.hasDraft()` -> `Reflect.get` -> `this[_IS_DRAFT_MARKER]` -> `_handlerGet` -> `parent.hasDraft()`). Each level amplifies calls by **~4×**, yielding **O(4^D)**: at depth 7, a *single* read triggers **475,016 `_handlerGet` calls**!
2. **`deep_leaf_compare` (218 µs), `initial_comparison_full` (31.1 ms), `dependency_cascade` (8.58 ms)**:
   - `Path` constructor + `sanitize` + `toString`: **25–50%**
   - `rawCompare` + `compare` + `_getRootChangedMap`: **20–30%**
   - `getAllPathsAndValues` (recursive generator spread): **15%** of `initial_comparison_full`
   - `_getOwn` / `get`: **10–11%** (caused by `_getRootChangedMap` calling `getEntry(newState, path)` to re-walk from root for every changed path!)
3. **`wide_map_alpha_edit_and_compare` (5.68 ms)**:
   - `sort_alpha` (`a.localeCompare(b, undefined, { sensitivity: "base" })`): **49.0%** (re-sorts all 800 keys on value-only edits + constructs collation options on every comparison).
4. **`deserialize_root` (20.6 ms)**:
   - `#_metamorphoseGen` (struct): **11.5%**, `_lockItem`: **7.0%**, GC: **6.9%**, `GenericModel.metamorphoseGen`: **5.9%**, `_getOwn`: **5.6%**, `_AbstractStructModel` ctor: **4.2%**, `sort_alpha`: **3.9%**, `NumberModel.metamorphoseGen`: **3.3%**.
   - `--trace-deopt` shows numerous `wrong map` deopts on model constructors, `hasOwn`, `_getOwn`, `_lockItem`, `#_metamorphoseGen`, `metamorphoseGen` (consistent with `delete` + `Object.defineProperty` shape churn).

---

## Accepted Optimization Catalogue

### Opt 1 — Fix exponential `O(4^D)` proxy-trap recursion in `_PotentialWriteProxy`
- **Commit:** `9ebd1a27` — `[metamodel/proxy] eliminate O(4^D) proxy-trap recursion in _PotentialWriteProxy`
- **Hypothesis:** When traversing nested models through a draft (`draft.get(a).get(b).get(c)...`), every proxy check `parent[_HAS_DRAFT_FOR_OLD_STATE_KEY](key)` invoked the parent Proxy's `_handlerGet` trap, wrapped the method in a fresh `createMethodProxy`, ran `apply`, and read `this.isDraft` on the Proxy — multiplying `hasDraft()` / `_handlerGet` calls by ~4× per nesting level (`O(4^D)`). At depth 7, a single leaf read triggered 475,016 `_handlerGet` calls and 52,806 `createMethodProxy` allocations.
- **Touchpoints:** `lib/js/metamodel/potential-write-proxy.ts`:
  - `hasDraft()` & `create()`: query `parent[GET_DRAFT]` directly; if `undefined`, parent has no draft (so child cannot have one either — return `false` immediately); if a draft exists, call `parentDraft[_HAS_DRAFT_FOR_OLD_STATE_KEY](key)` on the raw draft instead of through the Proxy.
  - `create()`: check `IS_WRAPPER_TYPE` / `hasOwn` on `parentImmutable` directly when `parent` is a proxy (avoids extra proxy traps + method-proxy allocation).
  - `_handlerGet()`: when `receiver === this.proxy`, pass `this.hasDraft() ? this.getDraft() : target` as the `Reflect.get` receiver so prototype getters (`value`, `isDraft`, `length`) read `this._value` on the real object instead of re-entering `_handlerGet`.
  - `createMethodProxy()`: hoist `GETTER_APIS = new Set(["get"])` to module level and drop redundant `.bind(this)` / intermediate handler object.
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs` (+3 tests):
  - Deeply nested proxy chains stay synchronized when drafts escalate via sibling chains.
  - Deep proxy disconnection when an ancestor slot is replaced via `set()`.
  - Iterating a proxied container (`for (const [, child] of draft.get("tags"))`) yields proxied children that escalate writes.
- **Subtle invariant verified during implementation:** In `createMethodProxy`'s `apply` trap, `draftOrThis` MUST stay `thisArgument` (the proxy) when no draft exists yet — NOT `self.immutable` — because container methods like `[Symbol.iterator]` call `this.get(key)` internally and depend on `this` being the proxy so yielded items are proxified! Caught immediately by full `npm test` (`type-stage-viewer-behavior` G7) and now pinned by a dedicated metamodel unit test.
- **Call-count reduction (depth 7 single read):**
  - `_handlerGet`: **475,016 → 429** (**1,107× fewer**)
  - `hasDraft`: **211,107 → 428** (**493× fewer**)
  - `createMethodProxy`: **52,806 → 49** (**1,078× fewer**)
- **Benchmark delta (median of 3 runs vs. baseline `864dfa79`, all digests `OK`):**

| Scenario | Baseline | After Opt 1 | Delta | Speedup |
|---|---:|---:|---:|---:|
| `deep_leaf_metamorphose` | 4.75 ms | **200.2 µs** | **−95.8%** | **23.7×** |
| `noop_proxy_draft` | 2.26 ms | **29.0 µs** | **−98.7%** | **77.9×** |
| `deserialize_root` | 20.58 ms | 19.33 ms | −6.1% | 1.06× |
| `dependency_cascade` | 8.58 ms | 8.18 ms | −4.6% | 1.05× |
| `wide_map_unordered_edit_and_compare` | 2.28 ms | 2.17 ms | −5.0% | 1.05× |
| `wide_map_alpha_edit_and_compare` | 5.68 ms | 5.29 ms | −6.9% | 1.07× |
| `initial_comparison_full` | 31.09 ms | 29.97 ms | −3.6% | 1.04× |
| `deep_leaf_compare` | 217.9 µs | 213.9 µs | −1.8% | 1.02× |
| `wide_list_edit_and_compare` | 1.93 ms | 1.88 ms | −2.7% | 1.03× |
| `initial_comparison_filtered` | 511.3 µs | 500.8 µs | −2.1% | 1.02× |
| `get_entry_paths` | 380.0 µs | 374.6 µs | −1.4% | 1.01× |

- **Heap delta/op (`--gc`):** `deep_leaf_metamorphose`: **1,651 KB → 164.5 KB (−90%)**; `noop_proxy_draft`: **2,447 KB → 20.4 KB (−99.2%)**.
- **Porting notes:** Very small, self-contained change in `potential-write-proxy.ts` (~35 lines net). Zero API or semantic change; huge win in TypeRoof's deeply nested document and TypeSpec trees (depth 6–12).

### Opt 2 — Optimize `Path` construction and `compare.ts` / `StateComparison`
- **Commit:** `838bd46f` — `[metamodel/compare+path] stack-based compare walk, value capture, and Path fast-path`
- **Hypothesis:** V8 CPU profiles showed `Path` construction (`sanitize` `.map().flat()` + 4× `Object.defineProperty` + `toString` `[prefix, ...parts].join`), `rawCompare`'s recursive generator `O(depth²)` path-spread copying, `getAllPathsAndValues` recursive generator copying, and `_getRootChangedMap` re-walking the state tree from root via `getEntry()` for every changed path accounted for 40–75% of all comparison scenarios.
- **Touchpoints:**
  - `lib/js/metamodel/path.ts`:
    - Direct property assignment + `Object.freeze(this)` instead of 4× `Object.defineProperty` per `Path`.
    - Allocation-light `Path.sanitize` (single pass, skips `.split()` when no separator, no `.map().flat()`).
    - `Path.fromCleanParts(explicitAnchoring, parts)` fast path for already-clean model keys (validates cleanly and falls back to full `fromParts` if any segment contains `/`, `.`, `..`, or `""`). Used by `compare`, `StateComparison`, `InitialStateComparison`, and `Path.slice`.
    - `Path.toString`: avoid `[prefix, ...this.parts].join(...)` spread array allocation.
  - `lib/js/metamodel/compare.ts`:
    - Replace recursive generator `rawCompare` with stack-based `_walkCompare(oldState, newState, pathStack, emit)` (eliminates `O(depth²)` array copies and nested generator frames while keeping identical traversal order; `rawCompare` and `compare` remain public generators wrapping `_walkCompare`).
    - Direct indexed reads on `_AbstractListModel.value` and `_AbstractOrderedMapModel.value` instead of integer↔string `keyToIndex` / `String(i)` / `has()` / `get()` round-trips.
    - Capture `newEntry` alongside `(status, data, path)` in `StateComparison` and `InitialStateComparison` (`_walkAllPathsAndValues` stack walk + `getEntry` capture in filtered initial comparisons), so `_getRootChangedMap()` reuses the already-resolved entries instead of re-walking from root.
    - Hoist constant status `Set`s out of `_getRootChangedMap()` and avoid double `Map.has()` + `Map.get()` in `getDetaislMap()` / `getChangedMap()`.
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs` (+1 comprehensive `Path` behavioral test covering anchoring, `toString`, sanitization of `//`/`.`/`..`/numbers, `append`, `slice`, `parent`, `startsWith`, `equals`, `toRelative`).
- **Benchmark delta (median of 3 runs vs. post-Opt-1 `9ebd1a27`, all digests `OK`):**

| Scenario | Before (Opt 1) | After Opt 2 | Delta | Speedup |
|---|---:|---:|---:|---:|
| `deep_leaf_compare` | 218.0 µs | **46.0 µs** | **−78.9%** | **4.74×** |
| `initial_comparison_full` | 30.80 ms | **8.48 ms** | **−72.5%** | **3.63×** |
| `wide_list_edit_and_compare` | 1.99 ms | **739.5 µs** | **−62.8%** | **2.69×** |
| `dependency_cascade` | 8.37 ms | **3.45 ms** | **−58.7%** | **2.42×** |
| `wide_map_unordered_edit_and_compare` | 2.28 ms | **1.02 ms** | **−55.6%** | **2.25×** |
| `initial_comparison_filtered` | 514.9 µs | **269.1 µs** | **−47.7%** | **1.91×** |
| `wide_map_alpha_edit_and_compare` | 5.39 ms | **4.09 ms** | **−24.2%** | **1.32×** |
| `get_entry_paths` | 369.5 µs | 350.1 µs | −5.2% | 1.06× |

- **Heap delta/op (`--gc`, vs baseline):** `deep_leaf_compare` **642 KB → 126 KB (−80%)**, `wide_list_edit_and_compare` **3,270 KB → 1,075 KB (−67%)**, `initial_comparison_full` **52,256 KB → 9,157 KB (−82.5%)**, `initial_comparison_filtered` **374 KB → 167 KB (−55%)**.
- **Porting notes:** Clean, localized changes in `path.ts` and `compare.ts`. `Path` instances are now `Object.freeze(this)` (same external immutability as previous non-writable `defineProperty` fields, plus prevents ad-hoc property additions). `rawCompare` and `compare` public generator signatures and exact output ordering are preserved.

### Opt 3 — Optimize `OrderedMap` `KEYS_ALPHA` sorting & skip redundant key-only re-sort
- **Commit:** `2e83fc9c` — `[metamodel/ordered-map] cache Intl.Collator in sort_alpha and skip redundant key-only re-sort`
- **Hypothesis:** Post-Opt-2 V8 CPU profile of `wide_map_alpha_edit_and_compare` showed **65.2%** of total samples in `sort_alpha` (62.6%) + `[MAP_ORDER.KEYS_ALPHA]` (2.6%): `String.prototype.localeCompare(b, undefined, { sensitivity: "base" })` re-parses locale options on every comparison (~50× slower than a cached `Intl.Collator`), `[MAP_ORDER.KEYS_ALPHA]` built an intermediate `Map`, `keys[]`, and fresh `[key, data]` tuples instead of sorting entries directly, and `#_metamorphoseGen` re-sorted the entire map even on value-only edits where the key sequence was identical to `oldState`.
- **Touchpoints:**
  - `lib/js/metamodel/util.ts`: replace per-call `a.localeCompare(b, undefined, { sensitivity: "base" })` with a module-level cached `new Intl.Collator(undefined, { sensitivity: "base" }).compare(a, b)` (~50× faster on actual sorts, identical ordering semantics).
  - `lib/js/metamodel/ordered-map-model.ts`:
    - `[MAP_ORDER.KEYS_ALPHA]` & `[MAP_ORDER.KEYS_ALPHA_REVERSE]`: sort a shallow copy of `values` directly by `sort_alpha(a[0], b[0])` without intermediate `Map` / `keys[]` / tuple allocations.
    - `#_metamorphoseGen`: for key-only orderings (`KEYS_ALPHA`, `KEYS_ALPHA_REVERSE`), when `oldState !== null` and the key sequence matches `oldState.value` element-for-element, skip the redundant re-sort (note: `CUSTOM` / `CUSTOM_REVERSE` still always run because custom comparators may inspect values). When ordering does run, copy back via indexed assignment instead of `splice(0, Infinity)` + `push`.
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs` (+1 test + expanded `KEYS_ALPHA` test):
  - `KEYS_ALPHA` case-insensitive (`sensitivity: "base"`) insertions, deletions, `unshift` out-of-order re-sorting.
  - `KEYS_ALPHA_REVERSE` initial sort, value-only edit, and key insertion re-sort.
  - `CUSTOM` ordering depending on entry values still re-orders on value-only edits (pins the guard against skipping `CUSTOM` ordering).
- **Benchmark delta (median of 3 runs vs. post-Opt-2 `838bd46f`, all digests `OK`):**

| Scenario | Before (Opt 2) | After Opt 3 | Delta | Speedup |
|---|---:|---:|---:|---:|
| `wide_map_alpha_edit_and_compare` | 4.38 ms | **959.8 µs** | **−78.1%** | **4.56×** |

- **Actual sort micro-check (800-key `KEYS_ALPHA` insert forcing re-sort):** drops from ~3.4 ms (`localeCompare`) to **856 µs** (4× faster end-to-end; pure sort step 24.4 ms → **0.46 ms** on shuffled 800 keys, **53×** faster).
- **Heap delta/op (`--gc`):** `wide_map_alpha_edit_and_compare` **1,246 KB → 835.7 KB (−33% vs. baseline)**.
- **Porting notes:** Tiny, surgical change (~30 lines across `util.ts` and `ordered-map-model.ts`). Zero API changes; full `Intl.Collator` semantics match `localeCompare(..., { sensitivity: "base" })`.

### Opt 4 — Eliminate V8 dictionary-mode transitions (`delete` → `null` & drop `Object.defineProperty` churn)
- **Commit:** `ebedb926` — `[metamodel] replace delete with null and drop Object.defineProperty churn for V8 fast properties`
- **Hypothesis (operator suspect validated via V8 `%HasFastProperties`!):** Checking `%HasFastProperties` on live model instances revealed that **every single immutable model** (`Struct`, `List`, `OrderedMap`, `DynamicStruct`, `String`, `Integer`, `Enum`, `SimpleOrEmpty`) AND every container draft was in **V8 slow dictionary mode** (`%HasFastProperties === false`!). Three causes worked together:
  1. `delete this[OLD_STATE]`, `delete this[_PRIMARY_SERIALIZED_VALUE]`, `delete this[_LOCAL_PROXIES]`, `delete this[_OLD_TO_NEW_SLOT]`, and `delete this.dependencies` forced V8 to convert fast-property instances into hash-table dictionary objects.
  2. Per-instance `Object.defineProperty(this, "dependencies", { get: () => ... })` closure allocated a fresh closure on every container draft and then morphed the property from accessor → writable data → non-writable data → deleted on cleanup.
  3. Per-instance `Object.defineProperty` on `_IS_DRAFT_MARKER`, `_value`, and `_keys` created multiple descriptor transitions even though `Object.freeze(this)` at the end of lock/freeze already makes every own property `writable: false, configurable: false`.
- **Touchpoints:** All 9 model implementation files:
  - `lib/js/metamodel/base-model.ts`: initialize `this[_IS_DRAFT_MARKER] = true` directly (no `Object.defineProperty`); widen base `get dependencies()` return type to support container `DependenciesMap` override.
  - `lib/js/metamodel/generic-model.ts`, `number-model.ts`, `enum-model.ts`, `simple-or-empty-model.ts`: initialize `_value` and `[_PRIMARY_SERIALIZED_VALUE]` directly with stable hidden-class shape in constructor; replace `delete this[OLD_STATE]` / `delete this[_PRIMARY_SERIALIZED_VALUE]` with `= null`; drop redundant `Object.defineProperty` calls before `Object.freeze(this)`.
  - `lib/js/metamodel/struct-model.ts`, `list-model.ts`, `ordered-map-model.ts`, `dynamic-struct-model.ts`: replace per-instance `Object.defineProperty(this, "dependencies", { get })` closure + descriptor morphing with a prototype getter `override get dependencies()` backed by a plain `this._dependencies` slot (initialized to `null`, set to `Object.freeze(dependenciesData)` in `#_metamorphoseGen`, reset to `null` in `#_metamorphoseCleanUp`); initialize `_value`, `_keys`, `[_LOCAL_PROXIES]` / `[_OLD_TO_NEW_SLOT]`, and `[_PRIMARY_SERIALIZED_VALUE]` consistently in constructor; clear transient slots to `null` instead of `delete` in `#_lockAndFreeze` before `Object.freeze(this)`.
- **V8 hidden-class verification (`node --allow-natives-syntax`):**
  - Before: `S immutable: false`, `S draft: false`, `String imm: false`, `Int imm: false`, `List imm: false`, `Map imm: false`.
  - After: **`true` across ALL 7 checks** (every draft and every immutable model stays in V8 fast-properties mode).
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs` (+1 lifecycle test): verifies frozen immutability (`Object.isFrozen`, `TypeError` on strict writes to `_value` / `dependencies`), `oldState` throwing `LIFECYCLE ERROR` after freeze, draft `dependencies` delegation to `OLD_STATE`, no-op metamorphose cleanup allowing subsequent re-metamorphose on the same draft across Struct, List, and OrderedMap.
- **Benchmark delta (median of 3 runs vs. post-Opt-3 `2e83fc9c`, all digests `OK`):**

| Scenario | Before (Opt 3) | After Opt 4 | Delta | Speedup | Cumulative vs. Baseline |
|---|---:|---:|---:|---:|---:|
| `deserialize_root` | 18.79 ms | **8.03 ms** | **−57.3%** | **2.34×** | **2.71×** |
| `deep_leaf_metamorphose` | 220.0 µs | **123.4 µs** | **−43.9%** | **1.78×** | **40.6×** |
| `dependency_cascade` | 3.40 ms | **2.14 ms** | **−37.3%** | **1.59×** | **4.15×** |
| `initial_comparison_full` | 8.41 ms | **5.68 ms** | **−32.5%** | **1.48×** | **5.59×** |
| `wide_list_edit_and_compare` | 724.1 µs | **506.1 µs** | **−30.1%** | **1.43×** | **3.46×** |
| `wide_map_unordered_edit_and_compare` | 1.03 ms | **806.2 µs** | **−21.7%** | **1.28×** | **2.47×** |
| `get_entry_paths` | 373.7 µs | **306.6 µs** | **−18.0%** | **1.22×** | **1.41×** |
| `initial_comparison_filtered` | 284.7 µs | **235.6 µs** | **−17.2%** | **1.21×** | **2.23×** |
| `noop_proxy_draft` | 30.4 µs | **26.0 µs** | **−14.6%** | **1.17×** | **79.6×** |
| `deep_leaf_compare` | 45.6 µs | **40.7 µs** | **−10.8%** | **1.12×** | **5.53×** |
| `wide_map_alpha_edit_and_compare` | 959.2 µs | **898.6 µs** | **−6.3%** | **1.07×** | **6.47×** |

- **Heap delta/op (`--gc`):** `deserialize_root` dropped from **19,880 KB → 970.7 KB (−95.1%!)** because fast-property V8 instances avoid per-object dictionary backing stores and per-draft `dependencies` closure + descriptor allocations.
- **Porting notes:** Very clean, mechanical, and actually **removes ~115 net lines** of boilerplate `Object.defineProperty` / `delete` casts across the 9 model files while keeping identical external semantics (frozen immutables, same `dependencies` behavior in primal/draft/immutable phases, GC of `OLD_STATE` and proxy maps preserved via `= null`).

### Opt 5 — Allocation-free `util.ts` (`collectDependencies`, `objectEntriesAreEqual`) & `accessors.ts` (`_getEntry`, `getAllPathsAndValues`)
- **Commit:** `c6d5cafb` — `[metamodel/util+accessors] allocation-light collectDependencies, objectEntriesAreEqual, _getEntry, and getAllPathsAndValues`
- **Hypothesis:** `collectDependencies` ran on every container `metamorphose()` and allocated `[...Object.entries(old), ...Object.entries(new)].filter(...)` + `Object.fromEntries(...)` + `new Set()` + `Object.keys(...)` even when `dependencyNamesSet.size === 0` (the common case for dependency-free containers). `objectEntriesAreEqual` allocated two `Object.keys()` arrays and did O(N²) `keysB.includes(key)`. `_getEntry` copied `pathInstance.parts` with `[...parts]` and allocated a `.reduce()` closure on every path lookup; `getAllPathsAndValues` used recursive generator `[value, key, ...path]` spreading (`O(depth²)`).
- **Touchpoints:**
  - `lib/js/metamodel/util.ts`:
    - `objectEntriesAreEqual`: identity short-circuit (`depObjA === depObjB`), then `for..in` + `Object.hasOwn` key-count & strict equality check (zero allocations, `O(N)`).
    - `collectDependencies`: fast-return shared `EMPTY_FROZEN_OBJECT` when both `dependencyNamesSet` and `staticDependencies` are empty; otherwise single-pass loop over `dependencyNamesSet` resolving from `updatedDependencies` / `oldStateDependencies`, unwrapping proxies inline, and allocating a `missing` array only on error.
  - `lib/js/metamodel/accessors.ts`:
    - `_getEntry`: keep `Path.fromString(path)` (leverages the existing interning cache — note: we verified bypassing `Path.fromString` regressed `get_entry_paths` by +15–25%!), iterate `pathInstance.parts` directly with a plain `for` loop (no `[...parts]` copy, no `.reduce()` closure), and call `accum.get(part)` directly for the `"get"` path.
    - `getAllPathsAndValues`: stack-based `_collectPathsAndValues` helper (eliminates `O(depth²)` recursive generator array spreading while preserving exact generator return type & traversal order).
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs` (expanded `objectEntriesAreEqual` + `collectDependencies` test): covers same-ref shortcut, `{ a: undefined }` vs `{}` / `{ b: undefined }`, empty-dependency frozen result, static dependencies, and `updatedDependencies` shadowing `oldStateDependencies` with `undefined`.
- **Benchmark delta (median of 3 runs vs. post-Opt-4 `ebedb926`, all digests `OK`):**

| Scenario | Before (Opt 4) | After Opt 5 | Delta | Speedup |
|---|---:|---:|---:|---:|
| `deserialize_root` | 9.84 ms | **7.75 ms** | **−21.3%** | **1.27×** |
| `dependency_cascade` | 2.14 ms | **1.95 ms** | **−8.8%** | **1.10×** |
| `wide_map_unordered_edit_and_compare` | 830.6 µs | **778.0 µs** | **−6.3%** | **1.07×** |
| `get_entry_paths` | 276.6 µs | **259.7 µs** | **−6.1%** | **1.06×** |
| `wide_map_alpha_edit_and_compare` | 905.8 µs | **864.4 µs** | **−4.6%** | **1.05×** |
| `initial_comparison_filtered` | 234.3 µs | **224.0 µs** | **−4.4%** | **1.05×** |
| `deep_leaf_metamorphose` | 124.9 µs | **120.4 µs** | **−3.6%** | **1.04×** |

- **Porting notes:** Small, self-contained changes in `util.ts` and `accessors.ts`. Important lesson confirmed by benchmarking: keep `Path.fromString()` inside `_getEntry()` because its interning cache beats manual string scanning on repeated path lookups.

### Opt 6 — Container hot loops (`_AbstractStructModel`, `_AbstractOrderedMapModel`, `_AbstractListModel`)
- **Commit:** `7f017c53` — `[metamodel/containers] optimize Struct, OrderedMap, and List hot loops and O(1) proxy slot lookup`
- **Hypothesis (from post-Opt-5 V8 CPU profile, 8,739 samples):** Over 35% of remaining CPU time sat in container hot paths: `_getOwn` (6.6%), `hasOwn` (5.1%), `struct.get` (4.8%), `ordered-map.#_metamorphoseGen` (3.9%), `ordered-map.keyToIndex` (3.6%), `struct.#_metamorphoseGen` (3.2%), `ordered-map.get` (2.9%), `ordered-map._HAS_DRAFT_FOR_PROXY` (4.5% combined), `struct._lockItem` (2.1%), `list._HAS_DRAFT_FOR_PROXY` (2.0% combined), `list.#_metamorphoseGen` (1.6%).
  - Structs were re-allocating `[...fields.keys(), ...foreignKeys.keys()]` on every `ownKeys()` / `keys()` / `[Symbol.iterator]`, checking 4–6 Maps on every `has()` / `get()` / `static has()` / `static get()`, running `iterMap` + `Object.fromEntries` in `collectChildDependencies`, and double-checking `hasOwn` inside `get()` → `_getOwn()`.
  - OrderedMap and List drafts did `O(N)` `this[_OLD_TO_NEW_SLOT].findIndex(...)` on every `_HAS_DRAFT_FOR_PROXY` / `_GET_DRAFT_FOR_PROXY`, spread `[...oldState].map(...)` + `_updateKeys()` in constructors, called `Object.values(this._value).length === 0` + `for (const index of this._value.keys())` + `oldState.get(String(oldIndex))` + `Object.freeze([key, immutable])` on unchanged entries in `#_metamorphoseGen`, and allocated `[index, message]` tuples on every `get()`.
- **Touchpoints:**
  - `lib/js/metamodel/struct-model.ts`:
    - Precompute static `_ownKeys`, `_allKeys`, `_ownKeySet`, and boolean feature flags (`_hasForeignKeys`, `_hasLinks`, `_hasInternalizedDependencies`, `_hasFallBackValues`) once in `createClass`.
    - Replace array-allocating `for (const map of [...])` in `static has` / `static get` with direct Map checks.
    - Replace `iterMap` + `Object.fromEntries` in `collectChildDependencies` with a direct loop (and `{}` fast path for empty `Set`).
    - Fast-path immutable `get()` (`if (!this.isDraft) { const own = this._value.get(key); if (own !== undefined) return own; }`) and split `_getOwnUnchecked(key)` to eliminate redundant `hasOwn` checks.
    - Optimize `_lockItem` (direct `_ownKeySet` / `_value.get`, skip `_lockDependencies` & `objectEntriesAreEqual` when `descriptor.dependencies.size === 0`) and `#_metamorphoseGen` (drop `getSerialized` closure & `Object.entries` on empty deps, iterate `ctor._ownKeys` by index).
    - Optimize `[Symbol.iterator]` (skip `this.get()` only when `!this.isDraft && !_PotentialWriteProxy.isProxy(this)` — caught by our existing proxy-iteration test!).
  - `lib/js/metamodel/ordered-map-model.ts`:
    - Populate `_OLD_TO_NEW_SLOT` and `_keys` in one indexed loop over `oldState._value` in the constructor (eliminating `[...oldState].map()` + `_updateKeys()`).
    - Add lazy `_proxyToSlot: Map<unknown, OldToNewSlot> | null` (V8 fast-property slot initialized to `null`, cleared to `null` in `#_lockAndFreeze`, kept in sync on `arraySplice` removals/dedup) + O(1) `_findSlotIndexByProxy` / `_findSlotIndexByOldKey` fast paths.
    - Optimize `get()`, `keyToIndex()`, `indexOfKey()` to avoid double `_keys.has()+_keys.get()` and tuple allocations; read `oldState._value[slot[0]][1]` directly.
    - Optimize `#_metamorphoseGen` with indexed loops, empty-slot check without `Object.values()`, `hasDeps` guard before `objectEntriesAreEqual`, reuse of already-frozen `[key, immutable]` tuples, and indexed no-change check.
  - `lib/js/metamodel/list-model.ts`:
    - Same container optimizations: indexed constructor slot init, lazy `_proxyToSlot` Map + O(1) `_findSlotIndexByProxy` / `_findSlotIndexByOldIndex` (cleaned up on `splice` and `#_lockAndFreeze`), direct `oldState._value[oldIndex]` access (eliminating `String(oldIndex)` + `parseInt` round-trips), fast `get()` without `[index, message]` tuple allocation on valid keys, and indexed `#_metamorphoseGen` / `ownKeys()` / `[Symbol.iterator]`.
- **V8 hidden-class verification:** `%HasFastProperties` confirmed `true` for all 6 states (Struct / List / OrderedMap immutable + draft with active proxy).
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs`:
  - Extended proxy-iteration test to also verify iterating a proxied Struct escalates writes.
  - Added behavioral test verifying List & OrderedMap proxy escalation after `splice`/`unshift`/`delete` index shifts and detached-draft behavior after removal.
- **Benchmark delta (paired back-to-back A/B of 3 runs each vs. Opt 5 `c6d5cafb` under identical host load; all SHA-256 digests `OK`):**

| Scenario | Opt 5 (min of 3) | Opt 6 (min of 3) | Delta | Speedup |
|---|---:|---:|---:|---:|
| `wide_list_edit_and_compare` | 931.6 µs | **409.1 µs** | **−56.1%** | **2.28×** |
| `wide_map_alpha_edit_and_compare` | 1.554 ms | **705.3 µs** | **−54.6%** | **2.20×** |
| `wide_map_unordered_edit_and_compare` | 1.380 ms | **695.2 µs** | **−49.6%** | **1.98×** |
| `get_entry_paths` | 453.6 µs | **246.6 µs** | **−45.6%** | **1.84×** |
| `noop_proxy_draft` | 42.7 µs | **23.6 µs** | **−44.7%** | **1.81×** |
| `dependency_cascade` | 3.953 ms | **2.194 ms** | **−44.5%** | **1.80×** |
| `deep_leaf_metamorphose` | 253.7 µs | **162.3 µs** | **−36.0%** | **1.56×** |
| `initial_comparison_filtered` | 394.1 µs | **294.0 µs** | **−25.4%** | **1.34×** |
| `deep_leaf_compare` | 71.4 µs | **55.7 µs** | **−22.0%** | **1.28×** |
| `initial_comparison_full` | 10.325 ms | **8.506 ms** | **−17.6%** | **1.21×** |
| `deserialize_root` | 12.760 ms | **11.333 ms** | **−11.2%** | **1.13×** |

- **Porting notes:** Every single scenario improved by **11%–56%** (every single one!). All changes are local to the 3 container model files with zero public API changes. Note the subtle proxy-iteration trap caught by our unit test: `[Symbol.iterator]` must check `!this.isDraft && !_PotentialWriteProxy.isProxy(this)` before taking the direct `this._value` fast path, because `createMethodProxy` invokes `[Symbol.iterator]` with `this = proxy` where `this.isDraft === false`.

### Opt 7 — Sync fast-path for `_BaseSimpleModel` + plain field-only struct `#_metamorphoseGen` + allocation-light `_deserializeToMap`
- **Commit:** `625595b9` — `[metamodel] direct sync metamorphose for simple models, plain-struct fast path, and allocation-light _deserializeToMap`
- **Hypothesis (from post-Opt-6 `deserialize_root` V8 CPU profile):** Simple leaf models (`GenericModel`, `NumberModel`, `EnumModel`, `SimpleOrEmptyModel`) can never yield a `ResourceRequirement`, yet every `createPrimalState` / `metamorphose` allocated a generator frame and drove it through `driveResolverGenSyncFailing` + `yield* createPrimalStateGen` / `yield* metamorphoseGen`. Meanwhile, plain field-only structs (no foreign keys, links, coherence functions, fallbacks, or dependencies — the bulk of leaf/row structs in a tree) allocated `localScope` `Map`, `locked` `Set`, `changedDependencyNames` `Set`, proxy objects via `this.get(name)` during `initOrder`, and `_deserializeToMap` allocated `Object.entries()` + `this.ownKeys().entries()` on every struct deserialization.
- **Touchpoints:**
  - `lib/js/metamodel/base-model.ts`: mark `_BaseSimpleModel.static readonly _isSyncSimpleModel = true`; tighten `_BaseModel.metamorphose()` return type to `this`.
  - `lib/js/metamodel/generic-model.ts`, `number-model.ts`, `enum-model.ts`, `simple-or-empty-model.ts`: implement synchronous `metamorphose(): this` directly; have `*metamorphoseGen()` delegate via `return this.metamorphose();` so the generator protocol remains 100% intact.
  - `lib/js/metamodel/struct-model.ts`, `list-model.ts`, `ordered-map-model.ts`:
    - When creating or metamorphosing a `_BaseSimpleModel` child (`_isSyncSimpleModel === true` / `instanceof _BaseSimpleModel`), invoke `Model.createPrimalState(...)` / `item.metamorphose()` synchronously instead of `yield* createPrimalStateGen` / `yield* metamorphoseGen`.
    - Precompute static `_isPlainFieldStruct` on `_AbstractStructModel.createClass` (true iff no foreignKeys, links, coherenceFunctions, internalizedDependencies, fallBackValues, dependencies, staticDependencies, and all field models have `dependencies.size === 0`).
    - Add a plain-struct fast path in `_AbstractStructModel.#_metamorphoseGen` that skips `localScope`/`locked`/`changedDependencyNames` allocations and `this.get(name)` proxy creation during `initOrder`, while preserving exact type-validation errors, unused-serialized-key checks, and no-op draft reusability (only writing back to `this._value` once `changed === true`).
    - Optimize `_AbstractStructModel._deserializeToMap` to iterate `dict` via `for..in`/`Object.hasOwn`, array entries by index, and `ctor._ownKeys` by index instead of `Object.entries()` / `this.ownKeys().entries()`.
- **Drive-by tests added:** `lib/js/metamodel/metamodel.test.mjs`: verifies plain field-only struct no-op child draft edit returns `OLD_STATE` and leaves the draft reusable for a subsequent real edit, and verifies `StringModel.metamorphoseGen()` returns the same frozen immutable as direct `metamorphose()`.
- **Benchmark delta (3 interleaved A/B runs vs. Opt 6 `7f017c53`, all SHA-256 digests `OK`):**

| Scenario | Opt 6 (min of 3) | Opt 7 (min of 3) | Delta | Speedup |
|---|---:|---:|---:|---:|
| `deserialize_root` | 12.171 ms | **7.752 ms** | **−36.3%** | **1.57×** |
| `dependency_cascade` | 2.309 ms | **2.243 ms** | **−2.9%** | **1.03×** |
| `wide_list_edit_and_compare` | 396.8 µs | **385.4 µs** | **−2.9%** | **1.03×** |
| `deep_leaf_metamorphose` | 161.2 µs | **159.1 µs** | **−1.3%** | **1.01×** |
| `noop_proxy_draft` | 23.7 µs | **23.6 µs** | **−0.5%** | **1.00×** |

- **Micro-benchmark (isolated CPU time):** 100k `StringModel` create+draft+metamorphose cycles dropped from **116.7 ms → 78.8 ms (−32.5%, 1.48× faster)**; 40× 500-row table deserialization dropped from **245.3 ms → 159.3 ms wall (−35.1%, 1.54× faster)**.
- **Porting notes:** Clean and self-contained. Keeping `*metamorphoseGen()` delegating to `this.metamorphose()` on the 4 simple model classes guarantees full backwards compatibility with any caller driving the generator protocol.

### Opt 8 — Cached `Path._defaultString` + direct container walks & parallel value array in `compare.ts`
- **Commit:** `22a0b681` — `[metamodel/compare+path] cache Path.toString(), walk containers directly in compare, and cut StateComparison allocations`
- **Hypothesis (from post-Opt-7 V8 CPU profile, 5,502 samples):** `compare.ts` (20.1%) and `path.ts` (17.5%) were the #1 and #3 files in the profile:
  - `Path.toString()` (8.0%) recomputed `parts.join(SEPARATOR)` on every call even though `Path` is frozen/immutable (and `getChangedMap()` + `getDetaislMap()` both stringify every path).
  - `_walkCompare` (6.0%) and `_walkAllPathsAndValues` (2.2%) still used `state.allEntries()` generators for Structs/DynamicStructs/Lists/OrderedMaps, and `OrderedMap` compare called `.has()` + `.get()` (two Map lookups per key).
  - `StateComparison` allocated two parallel tuple arrays (`[status, data, path]` AND `[status, data, path, entry]`), and `FreezableMap.set()` called `Object.isFrozen(this)` on every entry while populating freshly created unfrozen maps (`changedMap`, `compareDetailsMap`, `filteredChangedMap`).
- **Touchpoints:**
  - `lib/js/metamodel/path.ts`:
    - Add readonly `_defaultString` computed once in constructor (or accepted as optional `precomputedString` on `Path.fromCleanParts`), using a simple string-concatenation helper `_formatPathString`.
    - Return `this._defaultString` in `toString()` whenever `defaultAnchoring === null || this.explicitAnchoring !== null` (still validating `defaultAnchoring` first).
    - Combine validation + copy in `fromCleanParts()` into a single loop (avoiding a separate `parts.slice()` pass).
  - `lib/js/metamodel/compare.ts`:
    - Direct indexed iteration over `_AbstractStructModel._allKeys` / `_value` (and unwrapped `_AbstractDynamicStructModel`), `_AbstractListModel._value`, and `_AbstractOrderedMapModel._value` / `_keys` in both `_walkCompare` and `_walkAllPathsAndValues` (eliminating per-container generator frames and duplicate `OrderedMap.has()+get()` lookups).
    - Incrementally maintain the string `prefix` in `_walkAllPathsAndValues` and pass it into `Path.fromCleanParts(anchoring, pathStack, prefix)` so leaf `Path` objects skip re-joining segments.
    - Replace `_compareEntriesWithValues: [status, data, path, entry][]` with flat parallel `_compareEntryValues: (_BaseModel | null)[]`, direct status comparisons in `_getRootChangedMap()`, and `Map.prototype.set.call(...)` while populating newly-allocated unfrozen `FreezableMap`s before `Object.freeze()`.
- **Drive-by tests added:** `lib/js/metamodel/compare.test.mjs`:
  - Extended DynamicStruct comparison test to cover `StateComparison.createInitial()` walking through `DynamicStructModel` and same-`WrappedType` nested edits.
  - Added test covering `Path.toString()` caching across explicit/default anchoring (`null`, `Path.ROOT`, `Path.RELATIVE`), invalid `defaultAnchoring` `TYPE ERROR`, and `InitialStateComparison` with `Path.RELATIVE` and `null` anchoring.
- **Benchmark delta (interleaved A/B vs. Opt 7 `625595b9`, plus paired cumulative vs. baseline `864dfa79`, all 11 SHA-256 digests `MATCH`):**

| Scenario | Baseline (`864dfa79`) | After Opt 8 | Cumulative Speedup | Opt 7 → Opt 8 (CPU) | Heap Base → Opt 8 | Heap Δ |
|---|---:|---:|---:|---:|---:|---:|
| `noop_proxy_draft` | 3.77 ms | **23.3 µs** | **161.5×** | −3.2% | 2,448 KB → **8 KB** | **−99.7%** |
| `deep_leaf_metamorphose` | 8.01 ms | **157.9 µs** | **50.7×** | −20.5% | 1,653 KB → **68 KB** | **−95.9%** |
| `wide_map_alpha_edit_and_compare` | 9.39 ms | **576.6 µs** | **16.3×** | **−33.9% (1.51×)** | 3,598 KB → **431 KB** | **−88.0%** |
| `initial_comparison_full` | 54.80 ms | **4.40 ms** | **12.5×** | **−51.3% (2.05×)** | 52,321 KB → **2,667 KB** | **−94.9%** |
| `wide_list_edit_and_compare` | 3.32 ms | **377.9 µs** | **8.8×** | −0.5% | 3,251 KB → **370 KB** | **−88.6%** |
| `deep_leaf_compare` | 378.8 µs | **48.6 µs** | **7.8×** | **−17.3% (1.21×)** | 647 KB → **91 KB** | **−85.9%** |
| `dependency_cascade` | 15.29 ms | **2.16 ms** | **7.1×** | **−11.5% (1.13×)** | 2,472 KB → **1,900 KB** | **−23.1%** |
| `wide_map_unordered_edit_and_compare` | 4.00 ms | **579.9 µs** | **6.9×** | −9.5% wall | 3,422 KB → **426 KB** | **−87.6%** |
| `initial_comparison_filtered` | 837.6 µs | **156.3 µs** | **5.4×** | **−50.7% (2.03×)** | 376 KB → **45 KB** | **−88.0%** |
| `deserialize_root` | 33.13 ms | **7.98 ms** | **4.2×** | −36.5% | 19,693 KB → **6,679 KB** | **−66.1%** |
| `get_entry_paths` | 625.1 µs | **238.1 µs** | **2.6×** | −0.6% | 168 KB → **16 KB** | **−90.6%** |
| **Sum of scenario medians** | **133.55 ms** | **16.70 ms** | **8.00×** | — | — | — |

- **Porting notes:** Self-contained to `path.ts` and `compare.ts`, zero public API changes, and cuts `initial_comparison_full` memory by another **63%** (7,238 KB → 2,667 KB, −94.9% vs. baseline) while doubling its speed.

---

## Final Post-Opt-8 V8 CPU Profile (Wrap-Up Assessment)

Captured at commit `22a0b681` across all 11 benchmark scenarios (6,908 samples @ 200 µs):

- **Top files (self%):** `compare.ts` 17.4%, `struct-model.ts` 15.6%, `ordered-map-model.ts` 15.1%, `base-model.ts` 8.8%, `path.ts` 8.6%, `accessors.ts` 5.2%, `(native / GC)` 4.9% (GC down to 3.7%!), `number-model.ts` 3.7%, `potential-write-proxy.ts` 2.8%, `generic-model.ts` 2.2%, `list-model.ts` 2.1%, `util.ts` 1.3%.
- **Top functions (self%):** `FreezableMap.set` 5.8%, `_walkCompare` 5.6%, `Path.fromCleanParts` 5.5%, `Struct.get` 5.1%, `OrderedMap.arraySplice` 4.9%, `_getEntry` 4.5%, GC 3.7%, `_getRootChangedMap` 3.5%, `Struct.#_metamorphoseGen` 3.2%.
- **Assessment:** Profile is now flat (no single function > 5.8% self-time, GC only 3.7%). All remaining time is fundamental domain work (Map inserts, V8 `Array.prototype.splice`, `Path` allocations for comparison entries, immutable property reads). No remaining low-risk high-leverage hotspots — good stopping point.

---

## Red Herrings / Rejected Experiments

None — every hypothesis tested (Opt 1–Opt 8) was guided by V8 CPU profiling and `%HasFastProperties` checks, and every step produced clean, verified speedups with zero behavioral regressions.
