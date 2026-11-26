import { describe, it, expect, vi } from "vitest";
import {
    _AbstractStructModel,
    _AbstractDynamicStructModel,
    _AbstractListModel,
    _AbstractOrderedMapModel,
    _AbstractGenericModel,
    StringModel,
    IntegerModel,
    ForeignKey,
    ValueLink,
    StaticDependency,
    createAvailableTypes,
    COMPARE_STATUSES,
    Path,
    rawCompare,
    StateComparison,
} from "./metamodel.ts";

const KeyMomentLikeModel = _AbstractStructModel.createClass(
        "KeyMomentLikeModel",
        ["label", StringModel],
    ),
    KeyMomentsLikeModel = _AbstractListModel.createClass(
        "KeyMomentsLikeModel",
        KeyMomentLikeModel,
    ),
    RootModel = _AbstractStructModel.createClass("RootModel", [
        "keyMoments",
        KeyMomentsLikeModel,
    ]);

function createStateWithKeyMoment(label) {
    const draft = RootModel.createPrimalDraft({}),
        keyMomentsDraft = draft.getDraftFor("keyMoments"),
        keyMomentDraft = keyMomentsDraft.constructor.Model.createPrimalDraft(
            keyMomentsDraft.dependencies,
        );
    keyMomentDraft.getDraftFor("label").value = label;
    keyMomentsDraft.push(keyMomentDraft);
    return draft.metamorphose({});
}

describe("StateComparison.createInitial with a dependencyMapping", () => {
    it("skips dependency paths that can't be resolved in newState", () => {
        // E.g. a widget depends on a list item that is not present in
        // the new state (keyMoments is empty here). This must not break
        // getChangedMap.
        const state = RootModel.createPrimalState({}),
            dependencies = new Map([["/keyMoments/0/label", "label"]]),
            warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        let comparison = null,
            changedMap = null,
            warnCallCount = 0;
        try {
            comparison = StateComparison.createInitial(state, dependencies);
            changedMap = comparison.getChangedMap();
        } finally {
            // mockRestore wipes the recorded calls, so capture the count.
            warnCallCount = warn.mock.calls.length;
            warn.mockRestore();
        }
        expect(warnCallCount).toBe(1);
        expect(changedMap.size).toBe(0);
    });

    it("keeps dependency paths that can be resolved in newState", () => {
        const state = createStateWithKeyMoment("hello"),
            dependencies = new Map([["/keyMoments/0/label", "label"]]),
            comparison = StateComparison.createInitial(state, dependencies),
            changedMap = comparison.getChangedMap();
        expect(changedMap.size).toBe(1);
        expect(changedMap.get("/keyMoments/0/label").value).toBe("hello");
    });

    it("enumerates all paths when dependencyMapping is omitted", () => {
        const state = createStateWithKeyMoment("initial"),
            comparison = StateComparison.createInitial(state),
            changedMap = comparison.getChangedMap();
        expect(comparison.isInitial).toBe(true);
        expect(changedMap.get("/keyMoments/0/label").value).toBe("initial");
    });
});

describe("rawCompare and StateComparison across model types", () => {
    const { EQUALS, CHANGED, NEW, DELETED, LIST_NEW_ORDER } = COMPARE_STATUSES;

    const ItemMapModel = _AbstractOrderedMapModel.createClass(
            "CompareItemMapModel",
            KeyMomentLikeModel,
        ),
        MapRootModel = _AbstractStructModel.createClass(
            "CompareMapRootModel",
            ["items", ItemMapModel],
            [
                "activeKey",
                new ForeignKey(
                    "items",
                    ForeignKey.ALLOW_NULL,
                    ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
                ),
            ],
            ["activeItem", new ValueLink("activeKey")],
            ["title", StringModel],
        );

    it("yields EQUALS for identical states", () => {
        const state = createStateWithKeyMoment("same");
        const entries = [...rawCompare(state, state)];
        expect(entries).toEqual([[EQUALS, null]]);

        const cmp = new StateComparison(state, state);
        expect(cmp.isInitial).toBe(false);
        expect(cmp.getChangedMap().size).toBe(0);
    });

    it("diffs struct + list edits, additions, deletions, and builds changedMap / detailsMap", () => {
        const s0 = createStateWithKeyMoment("first");

        // Edit label in place
        const d1 = s0.getDraft();
        d1.get("keyMoments").get("0").get("label").value = "first-edited";
        const s1 = d1.metamorphose();

        const cmpEdit = new StateComparison(s0, s1);
        const editChanged = cmpEdit.getChangedMap();
        // Path.fromParts("/").toString() serializes the root path as ""
        expect(editChanged.has("")).toBe(true);
        expect(editChanged.has("/keyMoments")).toBe(true);
        expect(editChanged.has("/keyMoments/0")).toBe(true);
        expect(editChanged.get("/keyMoments/0/label").value).toBe(
            "first-edited",
        );

        // Filtered dependency map with toLocal=true and toLocal=false
        const depMap = new Map([
            ["/keyMoments/0/label", "localLabel"],
            ["/unmatched", "unused"],
        ]);
        const localFiltered = cmpEdit.getChangedMap(depMap, true);
        expect([...localFiltered.keys()]).toEqual(["localLabel"]);
        expect(localFiltered.get("localLabel").value).toBe("first-edited");

        const rootFiltered = cmpEdit.getChangedMap(depMap, false);
        expect([...rootFiltered.keys()]).toEqual(["/keyMoments/0/label"]);

        const details = cmpEdit.getDetaislMap();
        expect(details.get("/keyMoments").has(LIST_NEW_ORDER)).toBe(true);
        expect(details.get("/keyMoments").has(CHANGED)).toBe(true);
        expect(details.get("/keyMoments/0/label").has(CHANGED)).toBe(true);

        // Append a second item: index 0 is EQUALS, index 1 is NEW
        const d2 = s1.getDraft();
        const km2 = KeyMomentLikeModel.createPrimalDraft({});
        km2.get("label").value = "second";
        d2.get("keyMoments").push(km2);
        const s2 = d2.metamorphose();

        const cmpPush = new StateComparison(s1, s2);
        const pushDetails = cmpPush.getDetaislMap();
        expect(pushDetails.get("/keyMoments/0").has(EQUALS)).toBe(true);
        expect(pushDetails.get("/keyMoments/1").has(NEW)).toBe(true);
        expect(cmpPush.getChangedMap().has("/keyMoments/0")).toBe(false);
        expect(
            cmpPush.getChangedMap().get("/keyMoments/1").get("label").value,
        ).toBe("second");
    });

    it("diffs ordered maps (NEW, EQUALS, CHANGED, DELETED) and ForeignKey.NULL ValueLinks", () => {
        const s0 = MapRootModel.createPrimalState({});

        // Add two items: activeItem transitions NULL -> non-NULL (NEW)
        const d1 = s0.getDraft();
        for (const [k, label] of [
            ["a", "Alpha"],
            ["b", "Beta"],
        ]) {
            const item = KeyMomentLikeModel.createPrimalDraft({});
            item.get("label").value = label;
            d1.get("items").set(k, item);
        }
        const s1 = d1.metamorphose();

        const cmpAdd = new StateComparison(s0, s1);
        const addDetails = cmpAdd.getDetaislMap();
        expect(addDetails.get("/items/a").has(NEW)).toBe(true);
        expect(addDetails.get("/items/b").has(NEW)).toBe(true);
        expect(addDetails.get("/activeItem").has(NEW)).toBe(true);
        expect(addDetails.get("/title").has(EQUALS)).toBe(true);

        // Edit "b" and delete "a"
        const d2 = s1.getDraft();
        d2.get("items").delete("a");
        d2.get("items").get("b").get("label").value = "Beta-2";
        const s2 = d2.metamorphose();

        const cmpMut = new StateComparison(s1, s2);
        const mutDetails = cmpMut.getDetaislMap();
        expect(mutDetails.get("/items/a").has(DELETED)).toBe(true);
        expect(mutDetails.get("/items/b/label").has(CHANGED)).toBe(true);
        expect(cmpMut.getChangedMap().has("/items/a")).toBe(false);
        expect(cmpMut.getChangedMap().get("/items/b/label").value).toBe(
            "Beta-2",
        );

        // Delete remaining item: activeItem transitions non-NULL -> NULL (DELETED)
        const d3 = s2.getDraft();
        d3.get("items").delete("b");
        const s3 = d3.metamorphose();
        const cmpEmpty = new StateComparison(s2, s3);
        expect(cmpEmpty.getDetaislMap().get("/activeItem").has(DELETED)).toBe(
            true,
        );
    });

    it("reports NEW when a dynamic struct switches WrappedType", () => {
        const GenericTypeModel = _AbstractGenericModel.createClass(
                "CmpGenericTypeModel",
            ),
            AvailableTypeModel = _AbstractStructModel.createClass(
                "CmpAvailableTypeModel",
                ["label", StringModel],
                ["typeClass", GenericTypeModel],
            ),
            AvailableTypesModel = _AbstractOrderedMapModel.createClass(
                "CmpAvailableTypesModel",
                AvailableTypeModel,
            ),
            TypeA = _AbstractStructModel.createClass("CmpTypeA", [
                "text",
                StringModel,
            ]),
            TypeB = _AbstractStructModel.createClass("CmpTypeB", [
                "count",
                IntegerModel,
            ]),
            [availableTypes] = createAvailableTypes(AvailableTypesModel, [
                ["A", "A", TypeA],
                ["B", "B", TypeB],
            ]),
            DynRoot = _AbstractStructModel.createClass(
                "CmpDynRoot",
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
                        "CmpDynamicModel",
                        "availableTypes",
                        "typeModel",
                        ["availableTypes"],
                    ),
                ],
            );

        const s0 = DynRoot.createPrimalState({});
        const d1 = s0.getDraft();
        d1.get("typeKey").value = "B";
        const s1 = d1.metamorphose();

        const cmp = new StateComparison(s0, s1);
        expect(cmp.getDetaislMap().get("/instance").has(NEW)).toBe(true);

        // InitialStateComparison walks through DynamicStructModel into wrapped fields
        const initA = StateComparison.createInitial(s0);
        const initAChanged = initA.getChangedMap();
        expect(initAChanged.get("/instance/text")).toBe(
            s0.get("instance").get("text"),
        );
        expect(initAChanged.has("/instance/count")).toBe(false);

        const initB = StateComparison.createInitial(s1);
        const initBChanged = initB.getChangedMap();
        expect(initBChanged.get("/instance/count")).toBe(
            s1.get("instance").get("count"),
        );
        expect(initBChanged.has("/instance/text")).toBe(false);

        // Same-WrappedType edit inside DynamicStructModel emits CHANGED at nested leaf
        const d2 = s1.getDraft();
        d2.get("instance").get("count").value = 42;
        const s2 = d2.metamorphose();
        const cmpSameType = new StateComparison(s1, s2);
        expect(cmpSameType.getChangedMap().get("/instance/count")).toBe(
            s2.get("instance").get("count"),
        );
        expect(
            cmpSameType.getDetaislMap().get("/instance/count").has(CHANGED),
        ).toBe(true);
    });

    it("supports explicit anchoring and defaultAnchoring validation on cached Path.toString", () => {
        const pRel = Path.fromCleanParts(null, ["a", "b"]);
        expect(pRel.toString()).toBe("a/b");
        expect(pRel.toString(Path.ROOT)).toBe("/a/b");
        expect(pRel.toString(Path.RELATIVE)).toBe("./a/b");
        expect(() => pRel.toString("invalid")).toThrow(/TYPE ERROR/);

        const pAbs = Path.fromCleanParts(Path.ROOT, ["a", "b"]);
        expect(pAbs.toString()).toBe("/a/b");
        expect(pAbs.toString(Path.RELATIVE)).toBe("/a/b");
        expect(() => pAbs.toString("invalid")).toThrow(/TYPE ERROR/);

        // InitialStateComparison with RELATIVE and null anchoring produces matching strings
        const Leaf = _AbstractStructModel.createClass("AnchorLeaf", [
            "v",
            StringModel,
        ]);
        const s = Leaf.createPrimalState({});
        const initRel = StateComparison.createInitial(s, null, Path.RELATIVE);
        expect(initRel.getChangedMap().get("./v")).toBe(s.get("v"));
        const initNone = StateComparison.createInitial(s, null, null);
        expect(initNone.getChangedMap().get("v")).toBe(s.get("v"));
    });

    it("reuses cached Path instances via baseForAnchoring and child()", () => {
        const rootA = Path.baseForAnchoring(Path.ROOT);
        const rootB = Path.baseForAnchoring(Path.ROOT);
        expect(rootA).toBe(rootB);
        expect(rootA.toString()).toBe("");
        expect(rootA.isExplicitlyAbsolute).toBe(true);

        const rel = Path.baseForAnchoring(Path.RELATIVE);
        expect(rel.toString()).toBe(".");
        expect(rel.isExplicitlyRelative).toBe(true);

        const unanchored = Path.baseForAnchoring(null);
        expect(unanchored.toString()).toBe("");
        expect(unanchored.explicitAnchoring).toBe(null);

        expect(() => Path.baseForAnchoring("bad")).toThrow(/TYPE ERROR/);

        const c1 = rootA.child("groups").child("g0");
        const c2 = rootA.child("groups").child("g0");
        expect(c1).toBe(c2);
        expect(c1.toString()).toBe("/groups/g0");
        expect(c1.parts).toEqual(["groups", "g0"]);

        expect(rel.child("a").child("b").toString()).toBe("./a/b");
        expect(unanchored.child("a").child("b").toString()).toBe("a/b");

        // Special segments fall back to full sanitization
        expect(c1.child("..").toString()).toBe("/groups");
        expect(c1.child("sub/key").toString()).toBe("/groups/g0/sub/key");

        // StateComparison emits identical cached Path instances across diffs
        const s0 = createStateWithKeyMoment("v0");
        const d1 = s0.getDraft();
        d1.get("keyMoments").get("0").get("label").value = "v1";
        const s1 = d1.metamorphose();
        const cmp1 = new StateComparison(s0, s1);
        const cmp2 = new StateComparison(s0, s1);
        expect(cmp1.compareResult[0][2]).toBe(cmp2.compareResult[0][2]);
        expect(cmp1.compareResult.at(-1)[2]).toBe(cmp2.compareResult.at(-1)[2]);
    });

    it("filters getChangedMap when dependenciesMap is larger or smaller than rootChangedMap", () => {
        const s0 = createStateWithKeyMoment("orig");
        const d1 = s0.getDraft();
        d1.get("keyMoments").get("0").get("label").value = "updated";
        const s1 = d1.metamorphose();

        const cmp = new StateComparison(s0, s1);
        // rootChangedMap has 4 entries ("", "/keyMoments", "/keyMoments/0", "/keyMoments/0/label").
        // Build a larger dependenciesMap so rootChangedMap.size < dependenciesMap.size is exercised.
        const largeDepMap = new Map([
            ["/a", "a"],
            ["/b", "b"],
            ["/c", "c"],
            ["/d", "d"],
            ["/e", "e"],
            ["/keyMoments/0/label", "localLabel"],
        ]);
        const localLarge = cmp.getChangedMap(largeDepMap, true);
        expect([...localLarge.keys()]).toEqual(["localLabel"]);
        expect(localLarge.get("localLabel").value).toBe("updated");
        expect(Object.isFrozen(localLarge)).toBe(true);

        const rootLarge = cmp.getChangedMap(largeDepMap, false);
        expect([...rootLarge.keys()]).toEqual(["/keyMoments/0/label"]);

        // Empty intersection returns a frozen empty map
        const unmatched = cmp.getChangedMap(
            new Map([
                ["/x", "x"],
                ["/y", "y"],
                ["/z", "z"],
                ["/w", "w"],
                ["/v", "v"],
            ]),
        );
        expect(unmatched.size).toBe(0);
        expect(Object.isFrozen(unmatched)).toBe(true);

        // Identical states (empty rootChangedMap) also returns frozen empty map
        const sameCmp = new StateComparison(s1, s1);
        expect(sameCmp.getChangedMap(largeDepMap).size).toBe(0);
    });
});
