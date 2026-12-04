---
title: The TypeRoof Metamodel
author: Lasse Fister
eleventyNavigation:
  parent: Developer Kit
  key: Metamodel
  title: TypeRoof Metamodel
  order: 0.1
agent-created: true
agent-model: google/gemini-4-neon
---

# {{title}}

**A [reactive](#reactive), [immutable state](#immutable-state) library
with [declarative coherence](#declarative-coherence),
[relational integrity](#relational-integrity), [precise paths](#precise-paths),
and [strong types](#strong-types).**

Any Layout, App, or Actor in the TypeRoof system begins with the definition
of its state data structure — everything in the development cycle follows
from it. The TypeRoof Metamodel is the starting point.

With a tightly defined data model, looking at the schema alone tells you
what the UI needs to be capable of. Letting the UI organically grow its
own state leads to the opposite: chaos becomes the norm, and mitigation
the daily chore.

## Genesis

The history of the TypeRoof Metamodel began when its original author,
Lasse Fister, worked on [Metapolator](http://metapolator.com/) and
[ATEM – Atem Tooling Expressive Models](https://atem.graphicore.de/), where
he implemented an abstract model layer — OMA (Object Model API) with CPS
(Cascading Properties Sheets) — that pushed dynamic pub-sub dependency
tracking to its limits. Subsequent work on FontBakery and the FontBakery
Dashboard established the value of explicit dependency DAGs, topological
ordering, declarative state schemas, and path-based addressing. When the
legacy *Variable Type Tools* and *Video Proof* applications Fister was
maintaining reached the limits of their original architecture, which stored
application state directly in UI widgets, a new foundation was needed. The
hard-earned lessons from these projects did not map well onto existing state
management libraries, leading to the design of the Metamodel.

## The Mantra

Parametric typography in TypeRoof follows an idea we call the Mantra:
typesetting is not a bag of independent settings, but an ordered chain of
decisions where each step constrains the next.

```
Language → Script → Portal → Distance → Size → Typeface → Columns → Justification → …
```

To a typographer, this order of decisions is natural, and it is repeated
over and over for each composition.

The same principle applies to the Metamodel: application state is modeled
as a directed acyclic dependency graph, where dependencies establish
evaluation order and changes propagate downstream.

Two rules govern that chain:

1. **Order is not optional.** You cannot pick optical size before knowing
   the portal and reading distance, nor justify lines (or set leading)
   before typeface and columns fix the line length.
2. **Change flows forward, never backward.** Changing an earlier decision
   re-evaluates everything downstream while leaving upstream choices intact;
   cycles are modeling errors, not something to paper over with guards.

## Features

### Reactive

Reactivity in the Metamodel is driven by **structural diffing**, not ad-hoc
pub-sub event buses. After a state transition produces a new immutable root,
`StateComparison` compares the previous and next trees (`compare` /
`rawCompare`) and yields the exact set of changed paths with explicit status
markers (`COMPARE_STATUSES`: `CHANGED`, `NEW`, `DELETED`, `LIST_NEW_ORDER`).
Unchanged branches are skipped in constant time via object-identity checks,
and UI components are notified only when paths they actually depend on have
changed.

### Immutable State

Committed state objects are frozen and cannot be mutated in place. Changes
happen inside a controlled draft lifecycle (`getDraft` → mutations →
`metamorphose`), producing a new immutable state tree with **structural
sharing** — untouched subtrees keep their exact object identity across
generations. If a transition fails validation or throws midway, the previous
state remains untouched, giving atomic state transitions without manual
rollback logic and preventing shared-mutability bugs such as accidental
writebacks.

### Declarative Coherence

Fields, links, `ForeignKey` constraints, and `CoherenceFunction`s declare
their dependencies directly on the schema. At class definition time, each
struct computes its own static evaluation order using Kahn's topological
sort (`topologicalSortKahn`) and rejects dependency cycles immediately.

Whenever a draft finalizes (`metamorphose`), each struct evaluates its
entries and coherence functions in a single topological pass, with
unchanged structs short-circuiting and no fixpoint re-evaluation loops.
Coherence functions receive only their declared dependencies, cannot
mutate frozen upstream dependencies, and can depend on other coherence
functions by name when execution order between them matters.

Finalization proceeds recursively down the state tree: each struct
progressively locks and freezes entries as downstream links and child
models consume them, passing only immutable dependencies to child
subtrees, which finalize in their own topological order. While field,
link, and `ForeignKey` edges are statically ordered, `CoherenceFunction`
declarations do not yet distinguish reads from writes at schema time;
instead, progressive locking enforces write ordering at runtime — any
out-of-order write to an already-locked entry fails loudly
(`IMMUTABLE WRITE ATTEMPT`) rather than leaving stale derived state. All
remaining fields, types, and `ForeignKey` constraints are validated
before the new snapshot commits.

### Relational Integrity

Cross-references between parts of the state tree are first-class schema
constructs, not loose strings managed by cleanup listeners. `ForeignKey`
binds a key field to a target collection with explicit nullability
(`ALLOW_NULL`, `NOT_NULL`) and resolution policies (`SET_NULL`,
`SET_DEFAULT_FIRST`, `SET_DEFAULT_LAST`, `SET_DEFAULT_VALUE`, `CUSTOM`,
`NO_ACTION`, and `*_OR_NULL` variants), while `ValueLink` and `FallBackValue`
resolve linked entries directly into dependent models. When a referenced
item is removed or replaced, dependent keys automatically resolve according
to their declared policy — or fail finalization if the constraint cannot
be satisfied — keeping unresolved references out of committed state.

### Precise Paths

Every entry in a state tree has a canonical `Path` (relative or absolute,
with `/` separators and `..` traversal) used uniformly for reading
(`getEntry`), drafting (`getDraftEntry`), and change reporting. This is
familiar to work with — similar to a file system — and lets consumers apply
surgical updates without requiring a virtual-DOM reconciler. In TypeRoof,
component lifecycles and path subscriptions are managed by the component
layer, while a virtual DOM remains an option: the Metamodel integrates
with React (`useMetamodel`) and can be bridged to other frameworks through
the same path-subscription model.

### Strong Types

Every node in the state tree is an instance of a concrete model class with
runtime-enforced semantics — not plain untyped JSON. Built-in primitives
(`NumberModel`, `IntegerModel`, `StringModel`, `BooleanModel`,
`_AbstractEnumModel`, `_AbstractSimpleOrEmptyModel`, `PathModel`) validate
and normalize values on write, while containers (`_AbstractStructModel`,
`_AbstractListModel`, `_AbstractOrderedMapModel`, and polymorphic
`_AbstractDynamicStructModel` via `createDynamicType`) enforce exact
structure. Because schemas are first-class objects retained at runtime
rather than erased at compile time, they double as metadata for
serialization, validation, and type-driven UI generation.

## Lifecycle — Metamorphosis

Every state change in the Metamodel follows the same explicit cycle:

```
createClass
      │
      ▼
createPrimalState
      │
      │ [entering the application cycle]
      │
      ▼
   old state ──→ getDraft ──→ mutate ──→ metamorphose
         ▲                                    │
         │                                new state
         │                                    │
         └────────────────────────────────────┤
                                              ▼
                          compare(old state, new state) → update UI
```

1. **Define (`createClass`):** Declare the schema once as model
   classes (fields, `ForeignKey` constraints, links, `CoherenceFunction`s).
   Static dependency ordering is computed at definition time.
2. **Bootstrap (`createPrimalState` / `createPrimalStateGen`):** A chicken-and-egg
   problem applies to immutable state: `getDraft()` requires an existing
   immutable instance. `createPrimalState` produces the initial valid, frozen
   root (either from defaults or from serialized input via `deserializeGen`),
   running the full dependency and coherence pipeline from scratch.
3. **Draft (`getDraft`):** Calling `getDraft()` on a committed state opens a
   mutable working copy. During the draft phase, the state is intentionally
   allowed to be temporarily inconsistent — `ForeignKey` resolution,
   `CoherenceFunction`s, and cross-field validations do not run until
   finalization. This makes multi-step and batch transformations natural
   without triggering intermediate errors or partial UI updates.
4. **Metamorphose (`metamorphose` / `metamorphoseGen`):** Finalizing a draft
   freezes it in place into the new immutable state in topological dependency
   order, reusing unchanged subtrees by identity (structural sharing) — or
   returning the previous state unchanged if nothing actually changed. Once
   metamorphosed, it is immutable and can no longer be mutated.

   Resource loading uses a **Sans-I/O generator protocol**
   (`metamorphoseGen` / `createPrimalStateGen`): the model itself performs
   no I/O and keeps the common path synchronous (avoiding async function
   coloring across synchronous callers). When a required external resource
   (such as a font or hyphenation pattern) is not yet loaded, the generator
   yields a declarative `ResourceRequirement` and suspends. The host (such
   as TypeRoof `Shell`, via `driveResolveGenAsync` and its serialized
   `withChangeState` queue) performs the async fetch, resumes the generator,
   and commits a single coherent snapshot — or leaves the previous immutable
   state intact if resolution fails.
5. **Compare & Update (`StateComparison`):** Comparing the previous and new
   immutable roots yields the exact set of changed `Path`s and statuses, which
   the host delivers only to the UI components and consumers whose declared
   dependencies were affected.

```js
const TypefacesModel = _AbstractOrderedMapModel.createClass(
    "TypefacesModel",
    StringModel,
);
const DurationModel = _AbstractNumberModel.createClass("DurationModel", {
    min: 0,
    defaultValue: 0,
});

const SpecimenModel = _AbstractStructModel.createClass(
    "SpecimenModel",
    ["typefaces", TypefacesModel],
    [
        "activeTypefaceKey",
        new ForeignKey(
            "typefaces",
            ForeignKey.ALLOW_NULL,
            ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
        ),
    ],
    ["activeTypeface", new ValueLink("activeTypefaceKey")],
    ["duration", DurationModel],
    ["playing", BooleanModel],
    CoherenceFunction.create(
        ["playing", "duration"],
        function protectPlaying({ playing, duration }) {
            if (duration.value === 0) playing.value = false;
        },
    ),
);

// Bootstrap → Draft → Metamorphose
const s0 = SpecimenModel.createPrimalState({});

const d1 = s0.getDraft();
const typefaces = d1.get("typefaces");
typefaces.setSimpleValue("amstelvar", "Amstelvar");
typefaces.setSimpleValue("roboto-flex", "Roboto Flex");

// duration is 0 → coerced back to false on metamorphose
d1.get("playing").value = true;

const s1 = d1.metamorphose();
// s1.get("activeTypeface").value === "Amstelvar"
// s1.get("playing").value === false

// Delete the active typeface → ForeignKey automatically heals to "roboto-flex"
const d2 = s1.getDraft();
d2.get("typefaces").delete("amstelvar");
const s2 = d2.metamorphose();
// s2.get("activeTypeface").value === "Roboto Flex"
// s1.get("duration") === s2.get("duration")  (structural sharing)

const changed = new StateComparison(s1, s2).getChangedMap();
// [...changed.keys()] === ["", "/typefaces", "/activeTypefaceKey", "/activeTypeface"]
```

## Capabilities in Production

- **Serialization & Portability:** Every model serializes and deserializes
  from the ground up (JSON and plain objects) while omitting derived data,
  enabling saved documents, shareable URLs, presets, and portable
  reproductions.
- **Type-Driven UI & Rapid Prototyping:** Schemas retain full runtime type
  information, allowing editors and inspector controls (such as
  `UITypeDrivenContainer`) to be derived directly from the model definition.
- **Headless Testing & Interoperability:** Immutable snapshots with
  structural sharing and path-based diffs make headless unit testing
  straightforward and bridge cleanly to external systems such as
  ProseMirror and React.

## Future Directions

The following are not yet implemented, but are directly supported by the
current architecture:

- **History (Undo/Redo):** Immutable snapshots with structural sharing make
  undo/redo straightforward without hand-written inverse operations.
- **Structured Agent & Tooling Contracts:** A closed, runtime-validated
  schema gives coding agents and potential in-app AI tools an exact contract
  where invalid mutations are rejected by type, `ForeignKey`, and
  `CoherenceFunction` checks rather than silently corrupting state.
- **External Runtimes:** Path-based structural diffs and plain-object
  serialization provide a clean boundary for Worker or WASM offloading.

## Trade-offs & Risks

The Metamodel is established in production and represents a foundational
architectural investment. Its combination of immutable state, relational
integrity, declarative coherence, dependency ordering, and reactive change
propagation reflects lessons learned across several generations of
software — and comes with concrete trade-offs:

- **No compile-time schema inference yet:** Although the metamodel
  implementation itself is strictly typed in TypeScript, the consumer API
  (`draft.get("playing")`, `CoherenceFunction` dependency arrays) is
  string-keyed. Bad `ForeignKey` targets, link names, and cycles fail
  eagerly at class-definition time, but field renames are not yet caught by
  the TypeScript compiler or IDE refactoring.
- **Coherence read/write direction is runtime-checked:** `CoherenceFunction`
  declares touched keys without distinguishing reads from writes statically.
  Ordering between coherence functions must be declared explicitly by name,
  and out-of-order writes to already-locked entries fail at runtime.
- **Head-of-line blocking on async resource loads:** Serializing mutations
  in the host (`Shell`'s `_changeStateQueue`) prevents draft races, but a
  slow network resource fetch currently blocks subsequent queued edits
  until cancellation or preemption is added at the host layer.
- **Schema evolution and migrations:** Serialization produces plain JSON
  and objects with field names, so migrations can be written as
  pre-deserialization transforms, but there is no built-in schema
  versioning or migration framework yet.
- **Bespoke paradigm, maintenance, and bus factor:** Owning a custom state
  engine means carrying its onboarding curve, maintenance, and third-party
  adapter layers (such as React and ProseMirror) ourselves, alongside bus
  factor risk. This documentation is the starting point for addressing
  knowledge transfer, alongside our
  [Community Protocol]({{rootPath}}docs/community/community-protocol/),
  which builds architectural competence through mentoring in the
  [Incubation]({{rootPath}}docs/community/community-protocol/#incubation)
  phase.

