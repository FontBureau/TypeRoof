// Equivalence test for _keepDeepestPaths (the update-relevance
// changedRoots filter) against the naive pairwise reference it
// replaces — including the false-prefix trap ("a/b" must not count as
// an ancestor of "ab/c") and a property-based run on generated
// document-shaped path lists.
import { describe, it, expect } from "vitest";

import {
    _keepDeepestPaths,
    _BaseComponent,
    _BaseContainerComponent,
    SimpleProtocolHandler,
    UPDATE_STRATEGY,
    UPDATE_STRATEGY_SIMPLE,
} from "./component.mjs";
import { Path, StateComparison } from "../../metamodel.mjs";

// The naive (quadratic) formulation of the intended semantics — "keep
// the paths that have no proper descendant in the set" — kept here as
// the reference. NOTE: this is not character-for-character the code
// that was replaced: the original tested `q.startsWith(`${p}/`)`,
// which (quirk) never dropped the root "/" ("" is no path's start)
// even when it had descendants. Dropping the root then is correct and
// covered: root-level deps match via context.changedPrefixes (the
// ancestors of the kept deep roots), deep deps via the kept deep
// roots — see _modelDepIntersectsChangedRoots in component.mjs.
function keepDeepestPathsReference(paths) {
    return new Set(
        paths.filter(
            (p) =>
                !paths.some(
                    (q) =>
                        q !== p &&
                        q.length > p.length &&
                        q.startsWith(`${p === "/" ? "" : p}/`),
                ),
        ),
    );
}

const CASES = [
    [],
    ["/"],
    ["/a"],
    // classic ancestor chains
    ["/", "/a", "/a/b", "/a/b/c", "/b"],
    // the separator-removal trap: "a/b" must not count as an ancestor
    // of "ab/c" (removed separators made "ab" a prefix of "abc")
    ["/a/b", "/ab/c"],
    // sibling-prefix trap with numbers: "1" must not shadow "10"
    ["/1/a", "/10/b"],
    ["/1", "/10", "/2", "/20"],
    // combined adversarial set (numeric siblings, string siblings,
    // root): => ["/10", "/1/x", "a/b/c", "ab"] with "/1", "/a/b", "/"
    // dropped as ancestors
    ["/", "/1", "/10", "/1/x", "a", "a/b", "ab", "a/b/c"],
    // duplicates collapse like the reference (Set + last occurrence)
    ["/a/b", "/a/b", "/a"],
    ["/x", "/x", "/y"],
    // document-shaped: ancestors of every change are present
    // (rawCompare yields CHANGED down to the root)
    [
        "/",
        "/activeState",
        "/activeState/document",
        "/activeState/document/content",
        "/activeState/document/content/0",
        "/activeState/document/content/0/attrs",
        "/activeState/document/content/1",
        "/activeState/document/content/1/content",
        "/activeState/document/content/1/content/0",
        "/activeState/document/content/1/content/0/text",
    ],
];

describe("_keepDeepestPaths", () => {
    for (const [index, paths] of CASES.entries())
        it(`matches the reference on case #${index}`, () => {
            expect(_keepDeepestPaths(paths)).toEqual(
                keepDeepestPathsReference(paths),
            );
        });

    it("keeps exactly the expected leaves of the adversarial set", () => {
        expect(
            _keepDeepestPaths([
                "/",
                "/1",
                "/10",
                "/1/x",
                "a",
                "a/b",
                "ab",
                "a/b/c",
            ]),
        ).toEqual(new Set(["/10", "/1/x", "ab", "a/b/c"]));
    });

    it("matches the reference on generated path lists (property)", () => {
        // Deterministic PRNG (LCG), so failures reproduce.
        let seed = 42;
        const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31);
        for (let run = 0; run < 50; run++) {
            const segment = () => `${random() % 15}`,
                count = random() % 200,
                paths = [];
            for (let i = 0; i < count; i++) {
                const depth = 1 + (random() % 5),
                    parts = [];
                for (let d = 0; d < depth; d++) parts.push(segment());
                paths.push(`/${parts.join("/")}`);
            }
            // Add some prefixes of already generated paths, like
            // rawCompare's ancestor entries would.
            for (let i = 0; i < count / 4 && paths.length; i++) {
                const victim = paths[random() % paths.length],
                    cut = victim.indexOf("/", 1);
                if (cut > 0) paths.push(victim.slice(0, cut));
            }
            expect(_keepDeepestPaths(paths)).toEqual(
                keepDeepestPathsReference(paths),
            );
        }
    });
});

describe("ComponentWrapper getEntry / getExternalName caching", () => {
    class LeafWidget extends _BaseComponent {}
    class NestedContainer extends _BaseContainerComponent {
        constructor(widgetBus, zones, widgets) {
            super(widgetBus, zones, widgets);
        }
    }

    function createRootBus(store, protocolHandlers = new Map()) {
        return {
            rootPath: Path.fromParts("/"),
            protocolHandlers,
            getEntry: (path) => store.get(path.toString()),
        };
    }

    it("resolves absolute, relative, mapped, and protocol entries across nested wrappers", () => {
        const store = new Map([
            ["/a/b/c", "val-abc"],
            ["/a/b/d", "val-abd"],
            ["/global", "val-global"],
        ]);
        const [protoName, protoHandler] = SimpleProtocolHandler.create("foo@");
        protoHandler.register("/a/b", "proto-ab");
        protoHandler.register("/other", "proto-other");

        const root = new NestedContainer(
            createRootBus(store, new Map([[protoName, protoHandler]])),
            new Map(),
            [
                [
                    { rootPath: Path.fromParts("/", "a") },
                    [],
                    NestedContainer,
                    new Map(),
                    [
                        [
                            { rootPath: Path.fromParts(".", "b") },
                            [
                                ["./c", "localC"],
                                ["/global", "glob"],
                                ["foo@.", "foo@"],
                            ],
                            LeafWidget,
                        ],
                    ],
                ],
            ],
        );
        const outer = root._widgets[0];
        outer.create();
        const inner = outer.widget._widgets[0];
        inner.create();

        // Warm and repeat (hits cache on 2nd call)
        for (let i = 0; i < 2; i++) {
            expect(inner.widget.getEntry("localC")).toBe("val-abc");
            expect(inner.widget.getEntry("glob")).toBe("val-global");
            expect(inner.widget.getEntry("./d")).toBe("val-abd");
            expect(inner.widget.getEntry("/a/b/c")).toBe("val-abc");
            expect(inner.widget.getEntry("foo@")).toBe("proto-ab");
            expect(inner.widget.getEntry("foo@/other")).toBe("proto-other");
            expect(inner.widget.widgetBus.getExternalName("localC")).toBe(
                "/a/b/c",
            );
            expect(inner.widget.widgetBus.getExternalName("./d")).toBe(
                "/a/b/d",
            );
        }

        // Underlying store mutation is always observed (values are not cached)
        store.set("/a/b/c", "val-abc-2");
        expect(inner.widget.getEntry("localC")).toBe("val-abc-2");

        // updateRootPath invalidates cached resolution (relativeRootPath "./b" stays, so /x/b/...)
        inner.updateRootPath(Path.fromParts("/", "x"));
        store.set("/x/b/c", "val-xbc");
        store.set("/x/b/d", "val-xbd");
        expect(inner.widget.getEntry("localC")).toBe("val-xbc");
        expect(inner.widget.getEntry("./d")).toBe("val-xbd");
    });

    it("invalidates protocol handler cache on setProtocolHandlerImplementation and destroy", () => {
        const store = new Map();
        const [protoName, h1] = SimpleProtocolHandler.create("bar@");
        const [, h2] = SimpleProtocolHandler.create("bar@");
        h1.register("/p", "from-h1");
        h2.register("/p", "from-h2");

        const root = new NestedContainer(
            createRootBus(store, new Map([[protoName, h1]])),
            new Map(),
            [
                [
                    { rootPath: Path.fromParts("/", "p") },
                    [["bar@.", "bar@"]],
                    LeafWidget,
                ],
            ],
        );
        const wrapper = root._widgets[0];
        wrapper.create();
        expect(wrapper.widget.getEntry("bar@")).toBe("from-h1");

        wrapper.setProtocolHandlerImplementation(protoName, h2);
        expect(wrapper.widget.getEntry("bar@")).toBe("from-h2");
    });

    it("preserves custom intermediate getEntry interceptors", () => {
        const store = new Map([["/a/x", "direct"]]);
        const intercepted = [];
        const parentBus = createRootBus(store);
        const customChildBus = Object.assign(Object.create(parentBus), {
            getEntry: (path) => {
                intercepted.push(path.toString());
                return "intercepted";
            },
        });
        const root = new NestedContainer(customChildBus, new Map(), [
            [
                { rootPath: Path.fromParts("/", "a") },
                [["./x", "x"]],
                LeafWidget,
            ],
        ]);
        const wrapper = root._widgets[0];
        wrapper.create();
        expect(wrapper.widget.getEntry("x")).toBe("intercepted");
        expect(wrapper.widget.getEntry("x")).toBe("intercepted");
        expect(intercepted).toEqual(["/a/x", "/a/x"]);
    });
});

describe("UPDATE_RELEVANCE_FILTER behavior", () => {
    class RecordingLeaf extends _BaseComponent {
        [UPDATE_STRATEGY] = UPDATE_STRATEGY_SIMPLE;
        constructor(widgetBus, log, label) {
            super(widgetBus);
            this._log = log;
            this._label = label;
        }
        update(changedMap) {
            this._log.push([this._label, [...changedMap.keys()]]);
        }
    }

    class TestContainer extends _BaseContainerComponent {
        constructor(widgetBus, zones, widgets) {
            super(widgetBus, zones, widgets);
        }
    }

    function makeFakeCompare(changedEntries) {
        const changedSet = new Set(
            changedEntries.map(([, p]) => Path.fromString(p).toString()),
        );
        return {
            newState: {},
            *[Symbol.iterator]() {
                for (const [status, pathStr] of changedEntries) {
                    yield [status, null, Path.fromString(pathStr)];
                }
            },
            getChangedMap(depMap, toLocal = true) {
                const out = new Map();
                for (const [ext, local] of depMap.entries()) {
                    if (changedSet.has(ext)) {
                        out.set(toLocal ? local : ext, ext);
                    }
                }
                return out;
            },
        };
    }

    function createRootBus(protocolHandlers = new Map()) {
        return {
            rootPath: Path.fromParts("/"),
            protocolHandlers,
            getEntry: () => undefined,
        };
    }

    it("skips unaffected subtrees and wakes exact, descendant, ancestor, and root-dependent widgets", () => {
        const log = [];
        const root = new TestContainer(createRootBus(), new Map(), [
            [
                { rootPath: Path.fromParts("/", "a") },
                [],
                TestContainer,
                new Map(),
                [
                    [{}, [["./leaf", "leaf"]], RecordingLeaf, log, "exact"],
                    [
                        {},
                        [["./leaf/child", "child"]],
                        RecordingLeaf,
                        log,
                        "descendant",
                    ],
                    [{}, [["/a", "anc"]], RecordingLeaf, log, "ancestor"],
                    [{}, [["/", "root"]], RecordingLeaf, log, "root"],
                ],
            ],
            [
                { rootPath: Path.fromParts("/", "b") },
                [],
                TestContainer,
                new Map(),
                [
                    [{}, [["./other", "other"]], RecordingLeaf, log, "sibling"],
                    // Prefix trap: "/a/leaf2" must not match "/a/leaf"
                    [
                        {},
                        [["/a/leaf2", "trap"]],
                        RecordingLeaf,
                        log,
                        "prefixTrap",
                    ],
                ],
            ],
        ]);
        for (const w of root._widgets) {
            w.create();
            for (const c of w.widget._widgets) c.create();
        }

        // Single changed root: /a/leaf
        const { CHANGED } = StateComparison.COMPARE_STATUSES;
        const cmp1 = makeFakeCompare([
            [CHANGED, "/"],
            [CHANGED, "/a"],
            [CHANGED, "/a/leaf"],
        ]);
        // Only "exact", "ancestor", "root" have entries in changedSet;
        // "descendant" is relevant (under /a/leaf) so its container runs,
        // while sibling container is skipped entirely.
        const siblingContainer = root._widgets[1].widget;
        let siblingVisited = 0;
        const origUpdate = siblingContainer.update.bind(siblingContainer);
        siblingContainer.update = (c) => {
            siblingVisited++;
            return origUpdate(c);
        };

        root.update(cmp1);
        expect(siblingVisited).toBe(0);
        expect(log.map(([label]) => label)).toEqual([
            "exact",
            "ancestor",
            "root",
        ]);

        // Multi-root change (exercises multi-root path as well)
        log.length = 0;
        const cmp2 = makeFakeCompare([
            [CHANGED, "/"],
            [CHANGED, "/a"],
            [CHANGED, "/a/leaf"],
            [CHANGED, "/b"],
            [CHANGED, "/b/other"],
        ]);
        root.update(cmp2);
        expect(siblingVisited).toBe(1);
        expect(log.map(([label]) => label)).toEqual([
            "exact",
            "ancestor",
            "root",
            "sibling",
        ]);
    });

    it("detects protocol updates and unregistered protocol deps (re-verifying after unregister)", () => {
        const log = [];
        const [protoName, handler] = SimpleProtocolHandler.create("spec@", {
            treatAdressAsRootPath: false,
        });
        const [fbName, fbHandler] = SimpleProtocolHandler.create("opt@", {
            treatAdressAsRootPath: false,
            notFoundFallbackValue: null,
        });
        const unregisterA = handler.register("a", { v: 1 });

        const root = new TestContainer(
            createRootBus(
                new Map([
                    [protoName, handler],
                    [fbName, fbHandler],
                ]),
            ),
            new Map(),
            [
                [{}, [["spec@a", "specA"]], RecordingLeaf, log, "strictSpec"],
                [
                    {},
                    [["opt@missing", "optMissing"]],
                    RecordingLeaf,
                    log,
                    "fallbackOpt",
                ],
            ],
        );
        for (const w of root._widgets) w.create();

        const { CHANGED } = StateComparison.COMPARE_STATUSES;
        const unrelatedCmp = () =>
            makeFakeCompare([
                [CHANGED, "/"],
                [CHANGED, "/unrelated"],
            ]);

        // Neither protocol updated; spec@a is registered; opt@missing has fallback -> both skipped.
        const strictSpy = root._widgets[0].widget;
        const fallbackSpy = root._widgets[1].widget;
        let strictCalls = 0;
        let fallbackCalls = 0;
        const origStrict = strictSpy.update.bind(strictSpy);
        const origFallback = fallbackSpy.update.bind(fallbackSpy);
        strictSpy.update = (m) => {
            strictCalls++;
            return origStrict(m);
        };
        fallbackSpy.update = (m) => {
            fallbackCalls++;
            return origFallback(m);
        };

        root.update(unrelatedCmp());
        // Second call hits the verifiedEpoch fast path
        root.update(unrelatedCmp());
        expect(strictCalls).toBe(0);
        expect(fallbackCalls).toBe(0);

        // Mark spec@a updated -> strictSpec wakes up, fallbackOpt stays skipped
        handler.setUpdated("a");
        root.update(unrelatedCmp());
        expect(strictCalls).toBe(1);
        expect(fallbackCalls).toBe(0);
        handler.resetUpdatedLog();

        // Mark opt@missing updated -> fallbackOpt wakes up
        fbHandler.setUpdated("missing");
        root.update(unrelatedCmp());
        expect(strictCalls).toBe(1);
        expect(fallbackCalls).toBe(1);
        fbHandler.resetUpdatedLog();

        // Unregister spec@a -> bumps _unregisterEpoch so strictSpec is treated as
        // conservatively relevant again (and getChangedMap throws KEY ERROR as expected).
        unregisterA();
        expect(() => root.update(unrelatedCmp())).toThrow(/KEY ERROR/);
    });
});
