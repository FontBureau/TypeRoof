import { describe, it, expect } from "vitest";
import { isKeyConstraintError } from "./base-model.ts";
import {
    _AbstractStructModel,
    _AbstractDynamicStructModel,
    _AbstractListModel,
    _AbstractOrderedMapModel,
    _AbstractEnumModel,
    _AbstractNumberModel,
    _AbstractGenericModel,
    _AbstractSimpleOrEmptyModel,
    _PotentialWriteProxy,
    StringModel,
    BooleanModel,
    BooleanDefaultTrueModel,
    IntegerModel,
    CoherenceFunction,
    ForeignKey,
    ValueLink,
    FallBackValue,
    InternalizedDependency,
    StaticDependency,
    createAvailableTypes,
    Path,
    serialize,
    deserializeSync,
    SERIALIZE_FORMAT_OBJECT,
    SERIALIZE_OPTIONS,
    unwrapPotentialWriteProxy,
    objectEntriesAreEqual,
    collectDependencies,
    getEntry,
    getDraftEntry,
    getValue,
    getAllPathsAndValues,
} from "./metamodel.ts";

// Shared test models
const ModeEnumModel = _AbstractEnumModel.createClass(
        "ModeEnumModel",
        ["alpha", "beta", "gamma"],
        "alpha",
    ),
    ClampedNumberModel = _AbstractNumberModel.createClass(
        "ClampedNumberModel",
        {
            min: 0,
            max: 100,
            toFixedDigits: 2,
            defaultValue: 50,
        },
    ),
    OptionalNumberModel = _AbstractSimpleOrEmptyModel.createClass(
        ClampedNumberModel,
        "OptionalClampedNumberModel",
    ),
    TagListModel = _AbstractListModel.createClass("TagListModel", StringModel),
    ItemStructModel = _AbstractStructModel.createClass(
        "ItemStructModel",
        ["label", StringModel],
        ["weight", ClampedNumberModel],
        ["enabled", BooleanDefaultTrueModel],
    ),
    ItemsOrderedMapModel = _AbstractOrderedMapModel.createClass(
        "ItemsOrderedMapModel",
        ItemStructModel,
    ),
    AlphaItemsMapModel = _AbstractOrderedMapModel.createClass(
        "AlphaItemsMapModel",
        ItemStructModel,
        { ordering: _AbstractOrderedMapModel.ORDER.KEYS_ALPHA },
    ),
    DependentChildModel = _AbstractStructModel.createClass(
        "DependentChildModel",
        ["parentMode", new InternalizedDependency("mode", ModeEnumModel)],
        ["note", StringModel],
        CoherenceFunction.create(
            ["parentMode", "note"],
            function syncNote({ parentMode, note }) {
                if (parentMode.value === "gamma" && note.value === "")
                    note.value = "auto-gamma";
            },
        ),
    ),
    FallbackConsumerModel = _AbstractStructModel.createClass(
        "FallbackConsumerModel",
        [
            "fallbackItem",
            new InternalizedDependency("fallbackItem", ItemStructModel),
        ],
        ["items", new InternalizedDependency("items", ItemsOrderedMapModel)],
        [
            "selectedKey",
            new ForeignKey(
                "items",
                ForeignKey.ALLOW_NULL,
                ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
            ),
        ],
        ["selectedItem", new ValueLink("selectedKey")],
        [
            "effectiveItem",
            new FallBackValue("selectedItem", "fallbackItem", ItemStructModel),
        ],
    ),
    RootWithLinksModel = _AbstractStructModel.createClass(
        "RootWithLinksModel",
        ["mode", ModeEnumModel],
        ["items", ItemsOrderedMapModel],
        [
            "activeItemKey",
            new ForeignKey(
                "items",
                ForeignKey.ALLOW_NULL,
                ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
            ),
        ],
        ["activeItem", new ValueLink("activeItemKey")],
        ["fallbackItem", ItemStructModel],
        ["consumer", FallbackConsumerModel],
        ["dependent", DependentChildModel],
        ["tags", TagListModel],
        ["optWeight", OptionalNumberModel],
    );

describe("simple models lifecycle and immutability", () => {
    it("supports primal creation, draft mutation, no-op OLD_STATE reuse, and locking", () => {
        const s0 = StringModel.createPrimalState(null);
        expect(s0.isDraft).toBe(false);
        expect(s0.value).toBe("");
        expect(() => s0.oldState).toThrow(/LIFECYCLE ERROR/);
        expect(() => {
            s0.value = "boom";
        }).toThrow();

        // No-op draft returns identical OLD_STATE
        const noopDraft = s0.getDraft();
        expect(noopDraft.isDraft).toBe(true);
        expect(noopDraft.oldState).toBe(s0);
        expect(noopDraft.metamorphose()).toBe(s0);

        // Mutate then revert to original value also returns OLD_STATE
        const revertDraft = s0.getDraft();
        revertDraft.value = "temporary";
        revertDraft.value = "";
        expect(revertDraft.metamorphose()).toBe(s0);

        // Actual change yields new immutable instance
        const changeDraft = s0.getDraft();
        changeDraft.value = "hello";
        const s1 = changeDraft.metamorphose();
        expect(s1).not.toBe(s0);
        expect(s1.isDraft).toBe(false);
        expect(s1.value).toBe("hello");
        expect(s0.value).toBe("");
        expect(() => s1.oldState).toThrow(/LIFECYCLE ERROR/);
        expect(() => s1.metamorphose()).toThrow(/LIFECYCLE ERROR/);
    });

    it("enforces enum, number clamping/rounding, boolean, and simple-or-empty semantics", () => {
        const e0 = ModeEnumModel.createPrimalState(null);
        expect(e0.value).toBe("alpha");
        const eDraft = e0.getDraft();
        expect(() => {
            eDraft.value = "invalid";
        }).toThrow();
        eDraft.value = "beta";
        const e1 = eDraft.metamorphose();
        expect(e1.value).toBe("beta");
        expect(e1.getDraft().metamorphose()).toBe(e1);

        const n0 = ClampedNumberModel.createPrimalState(null);
        expect(n0.value).toBe(50);
        const nDraft = n0.getDraft();
        nDraft.value = 150.129;
        const n1 = nDraft.metamorphose();
        expect(n1.value).toBe(100);

        const nDraft2 = n1.getDraft();
        nDraft2.value = 12.3456;
        const n2 = nDraft2.metamorphose();
        expect(n2.value).toBe(12.35);

        const b0 = BooleanModel.createPrimalState(null);
        expect(b0.value).toBe(false);
        const bt0 = BooleanDefaultTrueModel.createPrimalState(null);
        expect(bt0.value).toBe(true);

        const opt0 = OptionalNumberModel.createPrimalState(null);
        expect(opt0.isEmpty).toBe(true);
        expect(opt0.getDraft().metamorphose()).toBe(opt0);

        const optDraft = opt0.getDraft();
        optDraft.value = 25;
        const opt1 = optDraft.metamorphose();
        expect(opt1.isEmpty).toBe(false);
        expect(opt1.value).toBe(25);

        const optDraft2 = opt1.getDraft();
        optDraft2.clear();
        const opt2 = optDraft2.metamorphose();
        expect(opt2.isEmpty).toBe(true);
    });
});

describe("struct model, dependencies, links, foreign keys, and coherence", () => {
    it("resolves foreign keys, value links, fallback values, and coherence functions", () => {
        const r0 = RootWithLinksModel.createPrimalState({});
        expect(r0.isDraft).toBe(false);
        expect(r0.get("activeItemKey").value).toBe(ForeignKey.NULL);
        expect(r0.get("activeItem")).toBe(ForeignKey.NULL);
        // FallBackValue resolves to fallbackItem when selectedItem is NULL
        expect(r0.get("consumer").get("effectiveItem")).toBe(
            r0.get("fallbackItem"),
        );

        // No-op draft returns exact same root instance
        expect(r0.getDraft().metamorphose()).toBe(r0);

        // Add an item and change mode to gamma to trigger dependent coherence
        const draft = r0.getDraft();
        const itemDraft = ItemStructModel.createPrimalDraft({});
        itemDraft.get("label").value = "First";
        itemDraft.get("weight").value = 75;
        draft.get("items").set("k1", itemDraft);
        draft.get("mode").value = "gamma";

        const r1 = draft.metamorphose();
        expect(r1).not.toBe(r0);
        // ForeignKey SET_DEFAULT_FIRST_OR_NULL picks "k1"
        expect(r1.get("activeItemKey").value).toBe("k1");
        expect(r1.get("activeItem")).toBe(r1.get("items").get("k1"));
        expect(r1.get("consumer").get("effectiveItem")).toBe(
            r1.get("items").get("k1"),
        );
        // Coherence on dependent child ran when parentMode changed to gamma
        expect(r1.get("dependent").get("note").value).toBe("auto-gamma");
        // Unchanged sibling fields preserve object identity
        expect(r1.get("tags")).toBe(r0.get("tags"));
        expect(r1.get("fallbackItem")).toBe(r0.get("fallbackItem"));

        // Deleting the referenced item triggers foreign key fallback to NULL
        const draft2 = r1.getDraft();
        draft2.get("items").delete("k1");
        const r2 = draft2.metamorphose();
        expect(r2.get("activeItemKey").value).toBe(ForeignKey.NULL);
        expect(r2.get("consumer").get("effectiveItem")).toBe(
            r2.get("fallbackItem"),
        );
    });

    it("enforces ForeignKey NOT_NULL and target membership invariants on commit even without a ValueLink", () => {
        const expectKeyConstraintError = (fn) => {
            let caught = null;
            try {
                fn();
            } catch (err) {
                caught = err;
            }
            expect(caught).toBeInstanceOf(Error);
            expect(isKeyConstraintError(caught)).toBe(true);
        };

        // 1. Bare NOT_NULL + NO_ACTION (no ValueLink)
        const StrictNoActionModel = _AbstractStructModel.createClass(
            "StrictNoActionModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.NOT_NULL,
                    ForeignKey.NO_ACTION,
                ),
            ],
        );

        // Primal state without a valid initial key must fail
        expectKeyConstraintError(() =>
            StrictNoActionModel.createPrimalState({}),
        );

        // Serialized primal state with a valid key succeeds
        const s0 = StrictNoActionModel.createPrimalState(
            {},
            {
                items: [["k1", { label: "One", weight: 10 }]],
                selectedKey: "k1",
            },
        );
        expect(s0.get("selectedKey").value).toBe("k1");

        // Deleting the referenced target fails on metamorphose
        const deleteDraft = s0.getDraft();
        deleteDraft.get("items").delete("k1");
        expectKeyConstraintError(() => deleteDraft.metamorphose());

        // Setting a non-existent key fails on metamorphose
        const bogusDraft = s0.getDraft();
        bogusDraft.get("selectedKey").value = "missing";
        expectKeyConstraintError(() => bogusDraft.metamorphose());

        // Setting ForeignKey.NULL on NOT_NULL fails on metamorphose
        const nullDraft = s0.getDraft();
        nullDraft.get("selectedKey").value = ForeignKey.NULL;
        expectKeyConstraintError(() => nullDraft.metamorphose());

        // 2. Bare NOT_NULL + SET_NULL rejects when target entry is deleted
        const NotNullSetNullModel = _AbstractStructModel.createClass(
            "NotNullSetNullModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.NOT_NULL,
                    ForeignKey.SET_NULL,
                ),
            ],
        );
        expectKeyConstraintError(() =>
            NotNullSetNullModel.createPrimalState({}),
        );
        const sn0 = NotNullSetNullModel.createPrimalState(
            {},
            {
                items: [["k1", { label: "One", weight: 10 }]],
                selectedKey: "k1",
            },
        );
        const snDraft = sn0.getDraft();
        snDraft.get("items").delete("k1");
        expectKeyConstraintError(() => snDraft.metamorphose());

        // 3. Bare NOT_NULL + SET_DEFAULT_FIRST_OR_NULL rejects when target becomes empty
        const NotNullFirstOrNullModel = _AbstractStructModel.createClass(
            "NotNullFirstOrNullModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.NOT_NULL,
                    ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
                ),
            ],
        );
        expectKeyConstraintError(() =>
            NotNullFirstOrNullModel.createPrimalState({}),
        );
        const nf0 = NotNullFirstOrNullModel.createPrimalState(
            {},
            {
                items: [
                    ["k1", { label: "One", weight: 10 }],
                    ["k2", { label: "Two", weight: 20 }],
                ],
                selectedKey: "k1",
            },
        );
        const nfDraft1 = nf0.getDraft();
        nfDraft1.get("items").delete("k1");
        const nf1 = nfDraft1.metamorphose();
        expect(nf1.get("selectedKey").value).toBe("k2");

        const nfDraft2 = nf1.getDraft();
        nfDraft2.get("items").delete("k2");
        expectKeyConstraintError(() => nfDraft2.metamorphose());

        // 4. Bare ALLOW_NULL + NO_ACTION allows NULL and existing keys, rejects dangling keys
        const AllowNullNoActionModel = _AbstractStructModel.createClass(
            "AllowNullNoActionModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.ALLOW_NULL,
                    ForeignKey.NO_ACTION,
                ),
            ],
        );
        // Uninitialized (undefined) still fails; explicit NULL via coherence succeeds
        expectKeyConstraintError(() =>
            AllowNullNoActionModel.createPrimalState({}),
        );
        const AllowNullNoActionBootstrapped = _AbstractStructModel.createClass(
            "AllowNullNoActionBootstrapped",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.ALLOW_NULL,
                    ForeignKey.NO_ACTION,
                ),
            ],
            CoherenceFunction.create(
                ["selectedKey"],
                function initNull({ selectedKey }, { isNew }) {
                    if (isNew && selectedKey.value === undefined)
                        selectedKey.value = ForeignKey.NULL;
                },
            ),
        );
        const an0 = AllowNullNoActionBootstrapped.createPrimalState({});
        expect(an0.get("selectedKey").value).toBe(ForeignKey.NULL);

        const anDraft1 = an0.getDraft();
        anDraft1.get("items").set("k1", ItemStructModel.createPrimalDraft({}));
        anDraft1.get("selectedKey").value = "k1";
        const an1 = anDraft1.metamorphose();
        expect(an1.get("selectedKey").value).toBe("k1");

        // Deleting k1 with NO_ACTION rejects rather than leaving a dangling key
        const anDraft2 = an1.getDraft();
        anDraft2.get("items").delete("k1");
        expectKeyConstraintError(() => anDraft2.metamorphose());

        // Explicitly setting NULL while deleting k1 succeeds
        const anDraft3 = an1.getDraft();
        anDraft3.get("items").delete("k1");
        anDraft3.get("selectedKey").value = ForeignKey.NULL;
        const an3 = anDraft3.metamorphose();
        expect(an3.get("selectedKey").value).toBe(ForeignKey.NULL);

        // 5. Bare CUSTOM constraint returning invalid key or disallowed NULL fails
        const CustomBadKeyModel = _AbstractStructModel.createClass(
            "CustomBadKeyModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.ALLOW_NULL,
                    ForeignKey.CUSTOM,
                    () => "non-existent",
                ),
            ],
        );
        expectKeyConstraintError(() => CustomBadKeyModel.createPrimalState({}));

        const CustomNullOnNotNullModel = _AbstractStructModel.createClass(
            "CustomNullOnNotNullModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.NOT_NULL,
                    ForeignKey.CUSTOM,
                    () => ForeignKey.NULL,
                ),
            ],
        );
        expectKeyConstraintError(() =>
            CustomNullOnNotNullModel.createPrimalState({}),
        );

        // 6. NOT_NULL + NO_ACTION + ValueLink also rejects uninitialized primal state
        const LinkedStrictModel = _AbstractStructModel.createClass(
            "LinkedStrictModel",
            ["items", ItemsOrderedMapModel],
            [
                "selectedKey",
                new ForeignKey(
                    "items",
                    ForeignKey.NOT_NULL,
                    ForeignKey.NO_ACTION,
                ),
            ],
            ["selectedItem", new ValueLink("selectedKey")],
        );
        expectKeyConstraintError(() => LinkedStrictModel.createPrimalState({}));
        const ls0 = LinkedStrictModel.createPrimalState(
            {},
            {
                items: [["k1", { label: "Linked", weight: 5 }]],
                selectedKey: "k1",
            },
        );
        expect(ls0.get("selectedItem")).toBe(ls0.get("items").get("k1"));
    });

    it("supports StaticDependency and coherence execution order", () => {
        const staticTag = StringModel.createPrimalState(null).getDraft();
        staticTag.value = "static-val";
        const frozenStatic = staticTag.metamorphose();
        const trace = [];

        const OrderedCoherenceModel = _AbstractStructModel.createClass(
            "OrderedCoherenceModel",
            ...StaticDependency.createWithInternalizedDependency(
                "tag",
                StringModel,
                frozenStatic,
            ),
            ["a", IntegerModel],
            ["b", IntegerModel],
            CoherenceFunction.create(["a", "tag"], function stepOne({ a }) {
                trace.push("one");
                return a.value + 1;
            }),
            CoherenceFunction.create(
                ["stepOne", "b"],
                function stepTwo({ stepOne, b }) {
                    trace.push("two");
                    b.value = stepOne * 10;
                },
            ),
        );

        const s0 = OrderedCoherenceModel.createPrimalState({});
        expect(trace).toEqual(["one", "two"]);
        expect(s0.get("b").value).toBe(10);

        trace.length = 0;
        const d1 = s0.getDraft();
        d1.get("a").value = 4;
        const s1 = d1.metamorphose();
        expect(trace).toEqual(["one", "two"]);
        expect(s1.get("b").value).toBe(50);
    });

    it("enforces immutable reads/writes and proxy escalation", () => {
        const r0 = RootWithLinksModel.createPrimalState({});
        const draft = r0.getDraft();

        // Reading through a draft returns a PotentialWriteProxy for immutable children
        const fallbackProxy = draft.get("fallbackItem");
        expect(_PotentialWriteProxy.isProxy(fallbackProxy)).toBe(true);
        expect(unwrapPotentialWriteProxy(fallbackProxy, "immutable")).toBe(
            r0.get("fallbackItem"),
        );

        // Read-only traversal without writes still returns OLD_STATE on metamorphose
        expect(fallbackProxy.get("label").value).toBe("");
        expect(draft.metamorphose()).toBe(r0);

        // Writing through nested proxy escalates drafts all the way up
        const draft2 = r0.getDraft();
        draft2.get("fallbackItem").get("label").value = "escalated";
        const r1 = draft2.metamorphose();
        expect(r1).not.toBe(r0);
        expect(r1.get("fallbackItem").get("label").value).toBe("escalated");
        expect(r0.get("fallbackItem").get("label").value).toBe("");

        // Frozen immutable rejects writes
        expect(() => r1.set("mode", r0.get("mode"))).toThrow();
    });

    it("keeps deeply nested proxy chains synchronized when drafts escalate via sibling references or direct writes", () => {
        const L0 = _AbstractStructModel.createClass("DeepProxyL0", [
                "val",
                StringModel,
            ]),
            L1 = _AbstractStructModel.createClass("DeepProxyL1", ["child", L0]),
            L2 = _AbstractStructModel.createClass("DeepProxyL2", ["child", L1]),
            L3 = _AbstractStructModel.createClass("DeepProxyL3", ["child", L2]),
            L4 = _AbstractStructModel.createClass("DeepProxyL4", ["child", L3]);

        const root = L4.createPrimalState({});
        const d = root.getDraft();

        // Obtain two independent deep proxy chains before any draft exists
        const chainA = d.get("child").get("child").get("child").get("child");
        const chainB = d.get("child").get("child").get("child").get("child");
        expect(chainA.get("val").value).toBe("");
        expect(chainB.get("val").value).toBe("");

        // Mutate through chainA -> escalates drafts all the way up
        chainA.get("val").value = "updated-deep";
        // chainB (whose parents were still uncached proxies) must observe the escalated draft!
        expect(chainB.get("val").value).toBe("updated-deep");

        // Mutate through chainB -> writes into the same escalated draft
        chainB.get("val").value = "updated-again";
        expect(chainA.get("val").value).toBe("updated-again");

        const next = d.metamorphose();
        expect(
            next.get("child").get("child").get("child").get("child").get("val")
                .value,
        ).toBe("updated-again");
    });

    it("handles deep proxy disconnection when an ancestor slot is replaced via set()", () => {
        const Leaf = _AbstractStructModel.createClass("DisconnLeaf", [
                "text",
                StringModel,
            ]),
            Mid = _AbstractStructModel.createClass("DisconnMid", [
                "leaf",
                Leaf,
            ]),
            Top = _AbstractStructModel.createClass("DisconnTop", ["mid", Mid]);

        const s0 = Top.createPrimalState({});
        const d = s0.getDraft();
        const oldMidProxy = d.get("mid");
        const oldLeafProxy = oldMidProxy.get("leaf");

        // Replace 'mid' with an unrelated instance
        const replacement = Mid.createPrimalDraft({});
        replacement.get("leaf").get("text").value = "replacement";
        d.set("mid", replacement);

        // Old leaf proxy still reads its original immutable, not the replacement
        expect(oldLeafProxy.get("text").value).toBe("");
        // Writing to disconnected proxy creates a detached draft without corrupting d
        oldLeafProxy.get("text").value = "detached";
        expect(oldLeafProxy.get("text").value).toBe("detached");

        const s1 = d.metamorphose();
        expect(s1.get("mid").get("leaf").get("text").value).toBe("replacement");
    });
});

describe("list model and ordered map model", () => {
    it("handles list push, splice, set, no-op reuse, and identity preservation", () => {
        const l0 = TagListModel.createPrimalState({});
        expect(l0.length).toBe(0);
        expect(l0.getDraft().metamorphose()).toBe(l0);

        const d1 = l0.getDraft();
        for (const text of ["one", "two", "three"]) {
            const s = StringModel.createPrimalDraft(null);
            s.value = text;
            d1.push(s);
        }
        const l1 = d1.metamorphose();
        expect(l1.length).toBe(3);
        expect([...l1].map(([, v]) => v.value)).toEqual([
            "one",
            "two",
            "three",
        ]);

        // Mutate middle item via proxy, siblings keep identity
        const d2 = l1.getDraft();
        d2.get("1").value = "TWO";
        const l2 = d2.metamorphose();
        expect(l2.get("0")).toBe(l1.get("0"));
        expect(l2.get("1").value).toBe("TWO");
        expect(l2.get("2")).toBe(l1.get("2"));

        // Splice delete & insert
        const d3 = l2.getDraft();
        const extra = StringModel.createPrimalDraft(null);
        extra.value = "inserted";
        d3.splice(1, 1, extra);
        const l3 = d3.metamorphose();
        expect([...l3].map(([, v]) => v.value)).toEqual([
            "one",
            "inserted",
            "three",
        ]);
        expect(l3.get("0")).toBe(l2.get("0"));
        expect(l3.get("2")).toBe(l2.get("2"));
    });

    it("iterating a proxied container yields proxied children that escalate writes", () => {
        const l0 = TagListModel.createPrimalState({});
        const d0 = l0.getDraft();
        const s = StringModel.createPrimalDraft(null);
        s.value = "orig";
        d0.push(s);
        const l1 = d0.metamorphose();

        const WrapModel = _AbstractStructModel.createClass("IterProxyWrap", [
            "tags",
            TagListModel,
        ]);
        const wDraft = WrapModel.createPrimalDraft({});
        wDraft.set("tags", l1);
        const w0 = wDraft.metamorphose();

        // Iterate `tags` through a PotentialWriteProxy (w1Draft.get("tags"))
        const w1Draft = w0.getDraft();
        for (const [, child] of w1Draft.get("tags")) {
            child.value = "mutated-via-iter";
        }
        const w1 = w1Draft.metamorphose();
        expect(w1.get("tags").get("0").value).toBe("mutated-via-iter");
        expect(w0.get("tags").get("0").value).toBe("orig");

        // Also verify iterating a proxied Struct yields proxied children that escalate writes
        const InnerStruct = _AbstractStructModel.createClass(
            "IterInnerStruct",
            ["a", StringModel],
        );
        const OuterStruct = _AbstractStructModel.createClass(
            "IterOuterStruct",
            ["inner", InnerStruct],
        );
        const o0 = OuterStruct.createPrimalState({});
        const oDraft = o0.getDraft();
        for (const [, child] of oDraft.get("inner")) {
            child.value = "struct-iter-write";
        }
        const o1 = oDraft.metamorphose();
        expect(o1.get("inner").get("a").value).toBe("struct-iter-write");
        expect(o0.get("inner").get("a").value).toBe("");
    });

    it("keeps list and ordered-map proxies connected after splice reorder and disconnected after removal", () => {
        // List: grab proxies, splice-shift indices, then write through shifted proxy
        const lDraft0 = TagListModel.createPrimalDraft({});
        for (const v of ["a", "b", "c"]) {
            const s = StringModel.createPrimalDraft(null);
            s.value = v;
            lDraft0.push(s);
        }
        const l0 = lDraft0.metamorphose();

        const lDraft1 = l0.getDraft();
        const proxyA = lDraft1.get("0");
        const proxyC = lDraft1.get("2");
        // Remove index 0 ("a"), shifting "c" from index 2 to index 1
        lDraft1.splice(0, 1);
        // Writing to shifted proxyC must still escalate into index 1
        proxyC.value = "C-edited";
        // Removed proxyA is disconnected: writing creates a detached draft that does NOT mutate lDraft1
        proxyA.value = "A-disconnected";
        expect(proxyA.value).toBe("A-disconnected");
        const l1 = lDraft1.metamorphose();
        expect([...l1].map(([, v]) => v.value)).toEqual(["b", "C-edited"]);

        // OrderedMap: grab proxies, shift via unshift + delete, verify escalation and disconnection
        const mDraft0 = ItemsOrderedMapModel.createPrimalDraft({});
        for (const k of ["k1", "k2", "k3"]) {
            const item = ItemStructModel.createPrimalDraft({});
            item.get("label").value = k;
            mDraft0.set(k, item);
        }
        const m0 = mDraft0.metamorphose();

        const mDraft1 = m0.getDraft();
        const proxyK1 = mDraft1.get("k1");
        const proxyK3 = mDraft1.get("k3");
        const extra = ItemStructModel.createPrimalDraft({});
        extra.get("label").value = "k0";
        mDraft1.unshift(["k0", extra]);
        mDraft1.delete("k1");
        // k3 shifted index from 2 -> 3 -> 2; proxy must still escalate
        proxyK3.get("label").value = "k3-edited";
        // k1 was deleted; writing to proxyK1 detaches without mutating mDraft1
        proxyK1.get("label").value = "k1-disconnected";
        expect(proxyK1.get("label").value).toBe("k1-disconnected");
        const m1 = mDraft1.metamorphose();
        expect([...m1.keys()]).toEqual(["k0", "k2", "k3"]);
        expect(m1.get("k3").get("label").value).toBe("k3-edited");
        expect(m0.get("k3").get("label").value).toBe("k3");
        expect(m0.get("k1").get("label").value).toBe("k1");
    });

    it("handles ordered map insertion, deletion, proxy edits, and KEYS_ALPHA ordering", () => {
        const m0 = AlphaItemsMapModel.createPrimalState({});
        expect(m0.size).toBe(0);
        expect(m0.getDraft().metamorphose()).toBe(m0);

        const d1 = m0.getDraft();
        for (const key of ["zebra", "apple", "mango"]) {
            const item = ItemStructModel.createPrimalDraft({});
            item.get("label").value = key.toUpperCase();
            d1.set(key, item);
        }
        const m1 = d1.metamorphose();
        expect([...m1.keys()]).toEqual(["apple", "mango", "zebra"]);

        // Edit one entry via proxy; other entries keep identity
        const d2 = m1.getDraft();
        d2.get("mango").get("weight").value = 88;
        const m2 = d2.metamorphose();
        expect([...m2.keys()]).toEqual(["apple", "mango", "zebra"]);
        expect(m2.get("apple")).toBe(m1.get("apple"));
        expect(m2.get("zebra")).toBe(m1.get("zebra"));
        expect(m2.get("mango").get("weight").value).toBe(88);

        // Insert a new key out of order + delete an existing key: must re-sort
        const d3 = m2.getDraft();
        const banana = ItemStructModel.createPrimalDraft({});
        banana.get("label").value = "BANANA";
        d3.set("Banana", banana); // case-insensitive sensitivity: "base"
        d3.delete("zebra");
        const m3 = d3.metamorphose();
        expect([...m3.keys()]).toEqual(["apple", "Banana", "mango"]);

        // Re-inserting via splice at different position still re-sorts on metamorphose
        const d4 = m3.getDraft();
        const cherry = ItemStructModel.createPrimalDraft({});
        cherry.get("label").value = "CHERRY";
        d4.unshift(["cherry", cherry]);
        d4.delete("mango");
        const m4 = d4.metamorphose();
        expect([...m4.keys()]).toEqual(["apple", "Banana", "cherry"]);

        // No-op draft returns identical OLD_STATE
        expect(m4.getDraft().metamorphose()).toBe(m4);
    });

    it("handles KEYS_ALPHA_REVERSE and CUSTOM ordered maps (including value-only edits)", () => {
        const ReverseAlphaMap = _AbstractOrderedMapModel.createClass(
            "TestReverseAlphaMap",
            ItemStructModel,
            { ordering: _AbstractOrderedMapModel.ORDER.KEYS_ALPHA_REVERSE },
        );
        const rDraft = ReverseAlphaMap.createPrimalDraft({});
        for (const key of ["banana", "apple", "cherry"]) {
            const it = ItemStructModel.createPrimalDraft({});
            it.get("label").value = key;
            rDraft.set(key, it);
        }
        const r1 = rDraft.metamorphose();
        expect([...r1.keys()]).toEqual(["cherry", "banana", "apple"]);

        // Value-only edit preserves reverse order
        const rDraft2 = r1.getDraft();
        rDraft2.get("banana").get("weight").value = 42;
        const r2 = rDraft2.metamorphose();
        expect([...r2.keys()]).toEqual(["cherry", "banana", "apple"]);
        expect(r2.get("banana").get("weight").value).toBe(42);

        // Inserting a new key re-sorts in reverse alpha order
        const rDraft3 = r2.getDraft();
        const dateItem = ItemStructModel.createPrimalDraft({});
        dateItem.get("label").value = "date";
        rDraft3.set("date", dateItem);
        const r3 = rDraft3.metamorphose();
        expect([...r3.keys()]).toEqual(["date", "cherry", "banana", "apple"]);

        // CUSTOM ordering that depends on entry values MUST still run on value-only edits
        const WeightOrderedMap = _AbstractOrderedMapModel.createClass(
            "TestWeightOrderedMap",
            ItemStructModel,
            {
                ordering: _AbstractOrderedMapModel.ORDER.CUSTOM,
                customOrderingFn: (entries) =>
                    [...entries].sort(
                        (a, b) =>
                            a[1].get("weight").value - b[1].get("weight").value,
                    ),
            },
        );
        const wDraft = WeightOrderedMap.createPrimalDraft({});
        for (const [key, w] of [
            ["heavy", 100],
            ["light", 10],
            ["mid", 50],
        ]) {
            const it = ItemStructModel.createPrimalDraft({});
            it.get("weight").value = w;
            wDraft.set(key, it);
        }
        const w1 = wDraft.metamorphose();
        expect([...w1.keys()]).toEqual(["light", "mid", "heavy"]);

        // Mutate value without changing keys -> custom ordering must re-order!
        const wDraft2 = w1.getDraft();
        wDraft2.get("heavy").get("weight").value = 1;
        const w2 = wDraft2.metamorphose();
        expect([...w2.keys()]).toEqual(["heavy", "light", "mid"]);
    });
});

describe("dynamic struct model", () => {
    const GenericTypeModel = _AbstractGenericModel.createClass(
            "DynGenericTypeModel",
        ),
        AvailableTypeModel = _AbstractStructModel.createClass(
            "DynAvailableTypeModel",
            ["label", StringModel],
            ["typeClass", GenericTypeModel],
        ),
        AvailableTypesModel = _AbstractOrderedMapModel.createClass(
            "DynAvailableTypesModel",
            AvailableTypeModel,
        ),
        TypeAModel = _AbstractStructModel.createClass("DynTypeAModel", [
            "text",
            StringModel,
        ]),
        TypeBModel = _AbstractStructModel.createClass("DynTypeBModel", [
            "count",
            IntegerModel,
        ]),
        [availableTypes] = createAvailableTypes(AvailableTypesModel, [
            ["A", "Type A", TypeAModel],
            ["B", "Type B", TypeBModel],
        ]),
        WrapperModel = _AbstractStructModel.createClass(
            "DynWrapperModel",
            ...StaticDependency.createWithInternalizedDependency(
                "availableTypes",
                AvailableTypesModel,
                availableTypes,
            ),
            [
                "typeKey",
                new ForeignKey(
                    "availableTypes",
                    ForeignKey.ALLOW_NULL,
                    ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
                ),
            ],
            ["typeModel", new ValueLink("typeKey")],
            [
                "instance",
                _AbstractDynamicStructModel.createClass(
                    "HostDynamicModel",
                    "availableTypes",
                    "typeModel",
                    ["availableTypes"],
                ),
            ],
        );

    it("wraps dynamic types, switches WrappedType, and preserves unchanged state", () => {
        const s0 = WrapperModel.createPrimalState({});
        expect(s0.get("instance").WrappedType).toBe(TypeAModel);
        expect(s0.get("instance").wrapped.get("text").value).toBe("");
        expect(s0.getDraft().metamorphose()).toBe(s0);

        // Mutate inner wrapped field via proxy (instance proxies wrapped fields directly)
        const d1 = s0.getDraft();
        d1.get("instance").get("text").value = "hello-A";
        const s1 = d1.metamorphose();
        expect(s1.get("instance").wrapped.get("text").value).toBe("hello-A");

        // Switch wrapped type from A to B
        const d2 = s1.getDraft();
        d2.get("typeKey").value = "B";
        const s2 = d2.metamorphose();
        expect(s2.get("instance").WrappedType).toBe(TypeBModel);
        expect(s2.get("instance").wrapped.get("count").value).toBe(0);
    });
});

describe("serialization round-trip, accessors, and util helpers", () => {
    it("round-trips a populated root model through serialize / deserializeSync", () => {
        const r0 = RootWithLinksModel.createPrimalState({});
        const d = r0.getDraft();
        d.get("mode").value = "beta";
        const item = ItemStructModel.createPrimalDraft({});
        item.get("label").value = "Item One";
        item.get("weight").value = 33.5;
        d.get("items").set("first", item);
        const tag = StringModel.createPrimalDraft(null);
        tag.value = "typographic";
        d.get("tags").push(tag);
        d.get("optWeight").value = 42;
        const r1 = d.metamorphose();

        const objOpts = {
            ...SERIALIZE_OPTIONS,
            format: SERIALIZE_FORMAT_OBJECT,
        };
        const [errors, serialized] = serialize(r1, objOpts);
        expect(errors).toEqual([]);

        const restored = deserializeSync(
            RootWithLinksModel,
            {},
            serialized,
            objOpts,
        );
        const [errors2, serialized2] = serialize(restored, objOpts);
        expect(errors2).toEqual([]);
        expect(serialized2).toEqual(serialized);
        expect(getValue(restored, "/items/first/label")).toBe("Item One");
        expect(getValue(restored, "/tags/0")).toBe("typographic");
        expect(getValue(restored, "/optWeight")).toBe(42);
    });

    it("resolves getEntry, getDraftEntry, getValue, and getAllPathsAndValues", () => {
        const r0 = RootWithLinksModel.createPrimalState({});
        const d = r0.getDraft();
        getDraftEntry(d, "/fallbackItem/label").value = "via-path";
        const r1 = d.metamorphose();
        expect(getEntry(r1, "/fallbackItem/label").value).toBe("via-path");
        expect(getEntry(r1, Path.fromString("/fallbackItem/label")).value).toBe(
            "via-path",
        );
        expect(getEntry(r1, "/nonexistent/path", null)).toBeNull();

        const allPaths = [...getAllPathsAndValues(r1)].map(
            ([, ...parts]) => `/${parts.join("/")}`,
        );
        expect(allPaths).toContain("/fallbackItem/label");
        expect(allPaths).toContain("/mode");
    });

    it("handles Path sanitization, anchoring, toString, append, slice, parent, startsWith, equals, and toRelative", () => {
        // Basic anchoring and sanitization
        const abs = Path.fromParts("/", "a", "b");
        expect(abs.explicitAnchoring).toBe("/");
        expect(abs.isExplicitlyAbsolute).toBe(true);
        expect(abs.isExplicitlyRelative).toBe(false);
        expect(abs.parts).toEqual(["a", "b"]);
        expect(abs.toString()).toBe("/a/b");

        const rel = Path.fromParts(".", "a", "b");
        expect(rel.explicitAnchoring).toBe(".");
        expect(rel.isExplicitlyRelative).toBe(true);
        expect(rel.isExplicitlyAbsolute).toBe(false);
        expect(rel.toString()).toBe("./a/b");

        const bare = Path.fromParts("a", "b");
        expect(bare.explicitAnchoring).toBeNull();
        expect(bare.toString()).toBe("a/b");
        expect(bare.toString(Path.ROOT)).toBe("/a/b");
        expect(bare.toString(Path.RELATIVE)).toBe("./a/b");

        // Root / empty paths
        const rootOnly = Path.fromParts("/");
        expect(rootOnly.parts).toEqual([]);
        expect(rootOnly.isBase).toBe(true);
        expect(rootOnly.toString()).toBe("");
        expect(() => rootOnly.parent).toThrow();

        const dotOnly = Path.fromParts(".");
        expect(dotOnly.parts).toEqual([]);
        expect(dotOnly.toString()).toBe(".");

        // Consecutive slashes, single dots, parent segments (..), and numeric parts
        expect(Path.fromString("/a//./b/../c").toString()).toBe("/a/c");
        expect(Path.fromString("a/.././to").toString()).toBe("to");
        expect(Path.fromString(".././path/to").toString()).toBe("../path/to");
        expect(Path.fromString("./../x").toString()).toBe("../x");
        expect(Path.fromParts("/", "items", 0, "label").toString()).toBe(
            "/items/0/label",
        );

        // append, slice, parent, startsWith, equals, toRelative
        expect(abs.append("c", "..", "d").toString()).toBe("/a/b/d");
        expect(abs.parent.toString()).toBe("/a");
        expect(abs.slice(0, 1).toString()).toBe("/a");
        expect(abs.startsWith(Path.fromParts("/", "a"))).toBe(true);
        expect(abs.startsWith(Path.fromParts("/", "x"))).toBe(false);
        expect(abs.equals("/a/b")).toBe(true);
        expect(abs.equals("/a/c")).toBe(false);
        expect(abs.toRelative(Path.fromParts("/", "a")).toString()).toBe("./b");
    });

    it("handles objectEntriesAreEqual and collectDependencies edge cases", () => {
        expect(objectEntriesAreEqual({}, {})).toBe(true);
        expect(objectEntriesAreEqual({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(
            true,
        );
        expect(objectEntriesAreEqual({ a: 1 }, { a: 2 })).toBe(false);
        expect(objectEntriesAreEqual({ a: 1 }, { a: 1, b: 2 })).toBe(false);
        expect(objectEntriesAreEqual({ a: 1 }, { b: 1 })).toBe(false);
        // Same reference shortcut + undefined value distinction (own key vs missing key)
        const sameRef = { a: 1 };
        expect(objectEntriesAreEqual(sameRef, sameRef)).toBe(true);
        expect(objectEntriesAreEqual({ a: undefined }, {})).toBe(false);
        expect(objectEntriesAreEqual({ a: undefined }, { b: undefined })).toBe(
            false,
        );
        expect(objectEntriesAreEqual({ a: undefined }, { a: undefined })).toBe(
            true,
        );

        const deps = collectDependencies(
            new Set(["a", "b"]),
            { b: 20, extra: 99 },
            { a: 1, b: 2, stale: 3 },
        );
        expect(deps).toEqual({ a: 1, b: 20 });
        expect(Object.isFrozen(deps)).toBe(true);

        // Empty dependencies returns frozen empty object
        const emptyDeps = collectDependencies(new Set(), { extra: 1 }, null);
        expect(emptyDeps).toEqual({});
        expect(Object.isFrozen(emptyDeps)).toBe(true);

        // Static dependencies override / populate cleanly
        const withStatic = collectDependencies(
            new Set(["a"]),
            { a: 10 },
            null,
            new Map([["s", { state: "static-val" }]]),
        );
        expect(withStatic).toEqual({ a: 10, s: "static-val" });
        expect(Object.isFrozen(withStatic)).toBe(true);

        // Updated dependency with value undefined shadows oldState (own key wins)
        const shadowed = collectDependencies(
            new Set(["a"]),
            { a: undefined },
            { a: 1 },
        );
        expect("a" in shadowed).toBe(true);
        expect(shadowed.a).toBeUndefined();

        expect(() =>
            collectDependencies(new Set(["a", "missing"]), { a: 1 }, {}),
        ).toThrow(/missing dependencies: missing/);
    });

    it("enforces immutability, clears OLD_STATE after freeze, and resets draft dependencies after no-op or failed metamorphose", () => {
        const DepConsumerModel = _AbstractStructModel.createClass(
            "LifecycleDepConsumerModel",
            ["ext", new InternalizedDependency("ext", StringModel)],
            ["local", StringModel],
        );
        const ext0 = StringModel.createPrimalState("v0");
        const ext1 = StringModel.createPrimalState("v1");
        const c0 = DepConsumerModel.createPrimalState({ ext: ext0 });

        // Immutable models are frozen and do not leak oldState
        expect(Object.isFrozen(c0)).toBe(true);
        expect(Object.isFrozen(c0.get("local"))).toBe(true);
        expect(Object.isFrozen(c0.dependencies)).toBe(true);
        expect(() => {
            c0.get("local")._value = "mutated";
        }).toThrow(TypeError);
        expect(() => {
            c0.dependencies = {};
        }).toThrow(TypeError);
        expect(() => c0.oldState).toThrow(/LIFECYCLE ERROR/);

        // Draft delegates dependencies to OLD_STATE until metamorphosed
        const d1 = c0.getDraft();
        expect(d1.dependencies.ext).toBe(ext0);

        // No-op metamorphose returns OLD_STATE and cleans up draft dependencies
        expect(d1.metamorphose()).toBe(c0);
        expect(d1.isDraft).toBe(true);
        expect(d1.dependencies.ext).toBe(ext0);

        // Same draft can be metamorphosed again with updated dependencies
        const c1 = d1.metamorphose({ ext: ext1 });
        expect(c1).not.toBe(c0);
        expect(c1.isDraft).toBe(false);
        expect(c1.dependencies.ext).toBe(ext1);
        expect(Object.isFrozen(c1)).toBe(true);
        expect(() => c1.oldState).toThrow(/LIFECYCLE ERROR/);

        // Container models (List, OrderedMap) also preserve draft cleanup on no-op
        const list0 = TagListModel.createPrimalState({});
        const ld = list0.getDraft();
        expect(ld.metamorphose()).toBe(list0);
        expect(ld.isDraft).toBe(true);
        const tag = StringModel.createPrimalDraft({});
        tag.value = "after-noop";
        ld.push(tag);
        const list1 = ld.metamorphose();
        expect(list1.length).toBe(1);
        expect(Object.isFrozen(list1)).toBe(true);
        expect(Object.isFrozen(list1.value)).toBe(true);

        const map0 = AlphaItemsMapModel.createPrimalState({});
        const md = map0.getDraft();
        expect(md.metamorphose()).toBe(map0);
        expect(md.isDraft).toBe(true);
        md.set("k", ItemStructModel.createPrimalState({}));
        const map1 = md.metamorphose();
        expect(map1.size).toBe(1);
        expect(Object.isFrozen(map1)).toBe(true);
        expect(Object.isFrozen(map1.value)).toBe(true);

        // Plain field-only struct: no-op child draft edit returns OLD_STATE
        // and leaves the struct draft reusable for a real edit afterwards
        const item0 = ItemStructModel.createPrimalState({});
        const itemDraft = item0.getDraft();
        // Mutate child to same value (creates a child draft that returns OLD_STATE)
        itemDraft.get("label").value = item0.get("label").value;
        expect(itemDraft.metamorphose()).toBe(item0);
        expect(itemDraft.isDraft).toBe(true);
        // Subsequent real edit on the same draft must succeed
        itemDraft.get("label").value = "updated";
        const item1 = itemDraft.metamorphose();
        expect(item1).not.toBe(item0);
        expect(item1.get("label").value).toBe("updated");
        expect(item1.get("weight")).toBe(item0.get("weight"));
        expect(Object.isFrozen(item1)).toBe(true);

        // Simple model direct metamorphose() and metamorphoseGen() produce identical results
        const s0 = StringModel.createPrimalState(null, "init");
        const sd1 = s0.getDraft();
        sd1.value = "via-gen";
        const gen = sd1.metamorphoseGen();
        const step = gen.next();
        expect(step.done).toBe(true);
        expect(step.value.value).toBe("via-gen");
        expect(Object.isFrozen(step.value)).toBe(true);
    });
});
