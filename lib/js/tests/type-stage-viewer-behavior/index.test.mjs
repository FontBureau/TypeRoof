// @vitest-environment jsdom
// Behavior safety net for the document-tree walker/renderer separation
// (Phase 5a, thoughts/plans/2026-09-05-2159-document-tree-walker-renderer-separation.md).
// These tests pin *observable* viewer behavior — DOM structure, element
// identity, text content, mode switching — and must pass UNCHANGED before
// and after the refactor. They deliberately never reference viewer-internal
// class or method names: implementations may move freely.
import { describe, it, expect, beforeAll } from "vitest";
import { existsSync } from "node:fs";

import { StateComparison } from "../../metamodel.mjs";
import {
    NodeModel,
    MarkModel,
} from "../../components/prosemirror/models.typeroof.jsx";
import { buildWorld } from "../type-stage-toggles/harness.mjs";

const HAVE_FIXTURE = existsSync("lib/js/tests/fixtures/typography-small.html");

// Viewer DOM queries — the only coupling to the rendered output.
const layoutZone = (world) => world.zones.get("layout"),
    queryArticle = (world) =>
        layoutZone(world).querySelector("article.typeroof-document"),
    queryHost = (world) =>
        layoutZone(world).querySelector(".ui_prosemirror_host"),
    // Direct rendered children of the article, in DOM order, as their
    // data-node-type values (the fixture's top-level nodes are all
    // rendered elements).
    articleChildTypes = (world) =>
        [...queryArticle(world).children].map((el) =>
            el.getAttribute("data-node-type"),
        );

// Model access helpers — document tree navigation only, no viewer internals.
// NOTE: list-model iteration yields [key, value] pairs.
const documentModel = (state) => state.get("activeState").get("document"),
    contentList = (state) => documentModel(state).get("content"),
    listValues = (list) => [...list].map(([, value]) => value),
    topLevelTypes = (state) =>
        listValues(contentList(state)).map((node) => node.get("typeKey").value);

// Find the first text node in the document tree (depth-first); returns
// the node or null.
function findFirstTextNode(node) {
    if (node.get("typeKey").value === "text") return node;
    for (const [, child] of node.get("content")) {
        const found = findFirstTextNode(child);
        if (found) return found;
    }
    return null;
}

describe.skipIf(!HAVE_FIXTURE)("type-stage viewer behavior", () => {
    let world, oldState;

    const applyChange = (fn) => {
        const draft = oldState.getDraft();
        fn(draft.get("activeState"));
        const newState = draft.metamorphose();
        // The shell sets the current state before dispatching the
        // update; provisioning (activation tests) reads current state.
        world.setState(newState);
        world.root.update(new StateComparison(oldState, newState));
        oldState = newState;
    };

    beforeAll(async () => {
        world = await buildWorld();
        oldState = world.getState();
    }, 300_000);

    it("G1: compare mode mounts editor host and viewer article side by side", () => {
        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "compare";
        });
        const host = queryHost(world),
            article = queryArticle(world);
        expect(host).not.toBeNull();
        expect(article).not.toBeNull();
        // Both are children of the same layout container.
        expect(host.parentElement).toBe(article.parentElement);
        // Both are live: the article has rendered content, the host
        // contains the ProseMirror editor.
        expect(article.children.length).toBeGreaterThan(0);
        expect(host.querySelector(".ProseMirror")).not.toBeNull();
    });

    it("G2: viewer DOM is correct after an editor round-trip", () => {
        const expectedTypes = topLevelTypes(oldState);
        // Capture the rendered structure before leaving viewer mode.
        const beforeTypes = articleChildTypes(world);
        expect(beforeTypes).toEqual(expectedTypes);

        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "editor";
        });
        expect(queryArticle(world)).toBeNull();
        expect(queryHost(world)).not.toBeNull();

        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "viewer";
        });
        expect(queryHost(world)).toBeNull();
        // The old article element was destroyed; re-query.
        const article = queryArticle(world);
        expect(article).not.toBeNull();
        expect(articleChildTypes(world)).toEqual(expectedTypes);
        // Text content survives the round-trip.
        const firstTextNode = findFirstTextNode(documentModel(oldState));
        expect(article.textContent).toContain(firstTextNode.get("text").value);
    });

    it("G3: inserting nodes into the document renders them in order", () => {
        const typesBefore = articleChildTypes(world);
        const insertNode = (index, typeKey, text) =>
            applyChange((activeState) => {
                const draft = NodeModel.createPrimalDraft({});
                draft.get("typeKey").value = typeKey;
                if (text !== undefined) {
                    // Block node with inline content: wrap the text run.
                    const textDraft = NodeModel.createPrimalDraft({});
                    textDraft.get("typeKey").value = "text";
                    textDraft.get("text").value = text;
                    draft.get("content").push(textDraft.metamorphose());
                }
                activeState
                    .get("document")
                    .get("content")
                    .splice(index, 0, draft.metamorphose());
            });

        // Insert at the front (a typeKey that exists in the schema).
        insertNode(0, "heading-3", "Inserted heading");
        expect(articleChildTypes(world)[0]).toBe("heading-3");
        expect(queryArticle(world).children[0].textContent).toContain(
            "Inserted heading",
        );
        expect(articleChildTypes(world).length).toBe(typesBefore.length + 1);

        // Insert in the middle; DOM order follows collection order.
        insertNode(2, "heading-3", "Inserted subheading");
        const types = articleChildTypes(world);
        expect(types[0]).toBe("heading-3");
        expect(types[2]).toBe("heading-3");
        expect(types[1]).toBe(typesBefore[0]);
        expect(types[3]).toBe(typesBefore[1]);
        expect(types.length).toBe(typesBefore.length + 2);
    });

    it("G4: removing a node removes its rendered element", () => {
        // Insert a uniquely identifiable node, then remove it — the
        // assertion does not depend on test order or document fixtures.
        applyChange((activeState) => {
            const draft = NodeModel.createPrimalDraft({});
            draft.get("typeKey").value = "heading-3";
            const textDraft = NodeModel.createPrimalDraft({});
            textDraft.get("typeKey").value = "text";
            textDraft.get("text").value = "G4-UNIQUE-REMOVE-ME";
            draft.get("content").push(textDraft.metamorphose());
            activeState
                .get("document")
                .get("content")
                .splice(1, 0, draft.metamorphose());
        });
        expect(queryArticle(world).children[1].textContent).toContain(
            "G4-UNIQUE-REMOVE-ME",
        );
        const removedElement = queryArticle(world).children[1],
            typesBefore = articleChildTypes(world),
            expectedAfter = typesBefore.filter((_, i) => i !== 1);
        applyChange((activeState) => {
            activeState.get("document").get("content").splice(1, 1);
        });
        expect(articleChildTypes(world)).toEqual(expectedAfter);
        // The removed node's element is detached; its content is gone.
        expect(removedElement.isConnected).toBe(false);
        expect(queryArticle(world).textContent).not.toContain(
            "G4-UNIQUE-REMOVE-ME",
        );
    });

    it("G5: reordering nodes reorders the rendered elements", () => {
        // Two unique marker nodes at positions 0 and 1; move entry 1 to
        // the front. Content-level pinning makes the test independent of
        // prior model state.
        applyChange((activeState) => {
            const content = activeState.get("document").get("content");
            for (const [index, text] of [
                [0, "G5-UNIQUE-FIRST"],
                [1, "G5-UNIQUE-SECOND"],
            ]) {
                const draft = NodeModel.createPrimalDraft({});
                draft.get("typeKey").value = "heading-3";
                const textDraft = NodeModel.createPrimalDraft({});
                textDraft.get("typeKey").value = "text";
                textDraft.get("text").value = text;
                draft.get("content").push(textDraft.metamorphose());
                content.splice(index, 0, draft.metamorphose());
            }
        });
        const typesBefore = articleChildTypes(world);
        expect(queryArticle(world).children[0].textContent).toContain(
            "G5-UNIQUE-FIRST",
        );
        expect(queryArticle(world).children[1].textContent).toContain(
            "G5-UNIQUE-SECOND",
        );

        applyChange((activeState) => {
            const content = activeState.get("document").get("content"),
                [moved] = content.splice(1, 1);
            content.splice(0, 0, moved);
        });
        const types = articleChildTypes(world);
        expect(types.length).toBe(typesBefore.length);
        expect(types[0]).toBe(typesBefore[1]);
        expect(types[1]).toBe(typesBefore[0]);
        // Rendered content follows the collection order.
        expect(queryArticle(world).children[0].textContent).toContain(
            "G5-UNIQUE-SECOND",
        );
        expect(queryArticle(world).children[1].textContent).toContain(
            "G5-UNIQUE-FIRST",
        );

        // Cleanup: remove the marker nodes so later tests see a stable doc.
        applyChange((activeState) => {
            activeState.get("document").get("content").splice(0, 2);
        });
    });

    it("G6: changing a node's typeKey rebuilds its element", () => {
        // Insert a uniquely identifiable node at the front, then change
        // its typeKey — independent of prior model state.
        applyChange((activeState) => {
            const draft = NodeModel.createPrimalDraft({});
            draft.get("typeKey").value = "heading-3";
            const textDraft = NodeModel.createPrimalDraft({});
            textDraft.get("typeKey").value = "text";
            textDraft.get("text").value = "G6-UNIQUE-REBUILD";
            draft.get("content").push(textDraft.metamorphose());
            activeState
                .get("document")
                .get("content")
                .splice(0, 0, draft.metamorphose());
        });
        const oldElement = queryArticle(world).children[0];
        expect(oldElement.getAttribute("data-node-type")).toBe("heading-3");
        expect(oldElement.textContent).toContain("G6-UNIQUE-REBUILD");

        applyChange((activeState) => {
            activeState
                .get("document")
                .get("content")
                .get("0")
                .get("typeKey").value = "heading-2";
        });
        const newElement = queryArticle(world).children[0];
        expect(newElement.getAttribute("data-node-type")).toBe("heading-2");
        // The element was rebuilt (new identity) …
        expect(newElement).not.toBe(oldElement);
        // … and its content subtree re-rendered.
        expect(newElement.textContent).toContain("G6-UNIQUE-REBUILD");

        // Cleanup.
        applyChange((activeState) => {
            activeState.get("document").get("content").splice(0, 1);
        });
    });

    it("G7: text updates render; adding/removing a mark wraps/unwraps the run", () => {
        // The second top-level paragraph of the fixture starts with the
        // text run "The term typography is also applied …" — untouched by
        // the earlier tests (G6's pinned quirk emptied the first heading,
        // and G3's inserted nodes sit at the front).
        const paragraphIndex = articleChildTypes(world).indexOf("paragraph"),
            paragraph = queryArticle(world).children[paragraphIndex],
            originalText = paragraph.textContent.trim().split(/\s{2,}/)[0];
        expect(originalText.length).toBeGreaterThan(0);

        // Change that paragraph's first text run; the rendered run follows.
        const updatedText = "Behavior net updated text.";
        applyChange((activeState) => {
            const paragraphNode = activeState
                    .get("document")
                    .get("content")
                    .get(String(paragraphIndex)),
                textNode = findFirstTextNode(paragraphNode);
            textNode.get("text").value = updatedText;
        });
        expect(
            queryArticle(world).children[paragraphIndex].textContent,
        ).toContain(updatedText);

        // Add a "tag-strong" mark to the updated run (the state's
        // structure mark for <strong>/<b>; the schema-agnostic
        // behavior is what matters here, not the mark's semantics).
        applyChange((activeState) => {
            const paragraphNode = activeState
                    .get("document")
                    .get("content")
                    .get(String(paragraphIndex)),
                textNode = findFirstTextNode(paragraphNode),
                markDraft = MarkModel.createPrimalDraft({});
            markDraft.get("typeKey").value = "tag-strong";
            textNode.get("marks").push(markDraft.metamorphose());
        });
        // A mark added to an existing text run wraps it. data-style-name
        // is the INTENT identity (generic-style only); schema marks carry
        // data-mark-type (their own parse-back identity) — so query that.
        const paragraph2 = queryArticle(world).children[paragraphIndex],
            styledRuns = [...paragraph2.querySelectorAll("[data-mark-type]")],
            wrappedUpdatedRun = styledRuns.find((el) =>
                el.textContent.includes(updatedText),
            );
        expect(wrappedUpdatedRun).toBeDefined();
        expect(wrappedUpdatedRun.tagName).toBe("STRONG");
        expect(paragraph2.textContent).toContain(updatedText);

        // Removing the mark leaves the text in place.
        applyChange((activeState) => {
            const paragraphNode = activeState
                    .get("document")
                    .get("content")
                    .get(String(paragraphIndex)),
                textNode = findFirstTextNode(paragraphNode);
            textNode.get("marks").splice(0, 1);
        });
        expect(
            queryArticle(world).children[paragraphIndex].textContent,
        ).toContain(updatedText);
    });

    it("editor-only mode: no viewer article, but per-node nodeProperties@ registrations are live", () => {
        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "editor";
        });
        // No renderer is attached: the viewer article does not exist.
        expect(queryArticle(world)).toBeNull();
        expect(queryHost(world)).not.toBeNull();

        // The meta tree walks the document regardless of render mode:
        // every document node has a live nodeProperties@ registration,
        // id = its absolute document-node path (observable via the
        // layout controller's protocol handler).
        const controller = world.root.getWidgetById("typeStageController"),
            nodePropertiesHandler =
                controller.widgetBus.getProtocolHandlerImplementation(
                    "nodeProperties@",
                    null,
                );
        expect(nodePropertiesHandler).not.toBeNull();
        const registeredIds = new Set(
            Array.from(nodePropertiesHandler, ([id]) => id),
        );
        const expectedIds = [];
        (function collect(node, path) {
            for (const [key, child] of node.get("content")) {
                const childPath = `${path}/content/${key}`;
                expectedIds.push(`nodeProperties@${childPath}`);
                collect(child, childPath);
            }
        })(documentModel(oldState), "/activeState/document");
        // The document nodes plus the pre-existing root registration.
        expect(expectedIds.length).toBeGreaterThan(0);
        for (const id of expectedIds) expect(registeredIds.has(id)).toBe(true);

        // Delegation baseline, updated for the real per-node scopes
        // (Phase 5b): every per-node payload answers a *per-node*
        // content width, computed from its host typeSpecnion's style
        // facts — distinct from the root scope's pane width, which
        // stays the root registration's answer. The per-node
        // availableWidth is no longer the root's (the Phase 2 change);
        // layout/width remains inherited everywhere.
        const documentNodeIds = expectedIds,
            rootId = [...registeredIds].find(
                (id) => !documentNodeIds.includes(id),
            );
        expect(rootId).toBeDefined();
        const rootScope = nodePropertiesHandler
                .getRegistered(rootId)
                .nodeProperties.getProperties(),
            rootAvailableWidth = rootScope.get("layout/availableWidth");
        expect(rootAvailableWidth).toBeDefined();
        for (const id of documentNodeIds) {
            const payload = nodePropertiesHandler.getRegistered(id),
                effective = payload.nodeProperties.getProperties();
            // Per-node scopes are real: the content width is defined
            // on every node (computed from the host typeSpecnion's
            // style facts, or inherited from a computing ancestor).
            expect(effective.get("layout/availableWidth")).toBeDefined();
            // layout/width is computed per node from its own style
            // facts (width-semantics handoff): a node with an explicit
            // lineLength shrinks to its measure instead of inheriting
            // the pane width.
            expect(effective.get("layout/width")).toBeDefined();
        }

        // Restore viewer mode for a clean teardown; the article
        // re-appears (the renderer re-attaches).
        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "viewer";
        });
        expect(queryArticle(world)).not.toBeNull();
    });

    it("G8: a child's node-properties scope observes its parent's settled map", () => {
        // Phase 5b ordering proof: per-node scopes form a cascade —
        // a node's effective map sees its parent node's effective map
        // through the "parent" layer. This pins the *contract* (parent
        // map settled and visible to the child) rather than the
        // mechanism that achieves it (framework parent-first update
        // order, component.mjs:1184-1282).
        //
        // The fixture's <ul><li> nesting provides document nodes at
        // two meta levels (list → item). Find them by walking the
        // model — no fixture positions are hard-coded.
        const controller = world.root.getWidgetById("typeStageController"),
            nodePropertiesHandler =
                controller.widgetBus.getProtocolHandlerImplementation(
                    "nodeProperties@",
                    null,
                );
        // Depth-first search for the first nested *element* document
        // node (depth ≥ 2 in meta terms, e.g. the fixture's <ul><li>).
        // Text nodes are skipped: their payload delegates to the parent
        // element's scope (consume-only), so the cascade observation
        // below only distinguishes real per-node scopes on elements.
        let parentPath = null,
            childPath = null;
        (function findNested(node, path, parentContentPath) {
            if (childPath !== null) return;
            for (const [key, child] of node.get("content")) {
                const childNodePath = `${path}/content/${key}`;
                if (
                    parentContentPath !== null &&
                    childPath === null &&
                    child.get("typeKey").value !== "text"
                ) {
                    // child sits inside a node that itself sits inside
                    // a content collection: parentContentPath is the
                    // parent node's path.
                    parentPath = parentContentPath;
                    childPath = childNodePath;
                    return;
                }
                findNested(child, childNodePath, childNodePath);
                if (childPath !== null) return;
            }
        })(documentModel(oldState), "/activeState/document", null);
        expect(childPath).not.toBeNull();

        const parentPayload = nodePropertiesHandler.getRegistered(
                `nodeProperties@${parentPath}`,
            ),
            childPayload = nodePropertiesHandler.getRegistered(
                `nodeProperties@${childPath}`,
            ),
            // The child's parent layer is the parent's OUTBOUND
            // projection (inheritance controls applied — plain Map),
            // not the parent's own effective cascade. The observable
            // contract: the child reads the parent's settled values
            // through its cascade's parent layer. NOTE: the projection
            // is a deliberate SUBSET of the effective map — inheritance
            // controls (tombstones, e.g. the horizontal-layout
            // consumption policy) withhold keys by design — so the
            // comparison runs against getInheritableProperties(), not
            // getProperties().
            parentProjection =
                parentPayload.nodeProperties.inheritableSettledProperties,
            childScope = childPayload.nodeProperties,
            childParentLayer = childScope.getProperties().getLayer("parent");
        expect(childParentLayer).toBeDefined();
        // Content equality with the parent's projection (identity is
        // an implementation detail of the meta layer's scope building;
        // the contract is the child's view of the parent's settled
        // values).
        expect([...childParentLayer.keys()]).toEqual(
            expect.arrayContaining([...parentProjection.keys()]),
        );
        for (const [key, value] of parentProjection)
            expect(childParentLayer.get(key)).toEqual(value);

        // After a no-op state pass (the update cycle settles), the
        // observation still holds — the child's cascade keeps tracking
        // the parent's current settled map.
        applyChange(() => {});
        const childLayerAfter = nodePropertiesHandler
                .getRegistered(`nodeProperties@${childPath}`)
                .nodeProperties.getProperties()
                .getLayer("parent"),
            parentProjectionAfter = nodePropertiesHandler.getRegistered(
                `nodeProperties@${parentPath}`,
            ).nodeProperties.inheritableSettledProperties;
        expect(childLayerAfter).toBeDefined();
        for (const [key, value] of parentProjectionAfter)
            expect(childLayerAfter.get(key)).toEqual(value);
    });

    it("G9: node scopes compute per-node geometry from the typeSpec style facts", () => {
        // Node-properties geometry proof: a node's scope computes its
        // own layout/width from its resolved typeSpecnion's style facts
        // (fontSize — the en factor) and the inherited availableWidth,
        // via the horizontalLayoutNodePropertiesGen synthetics. With no
        // explicit lineLength (the fill case), a node's width equals
        // its inherited available width — asserted against the
        // environment-published layout size, the observable end of the
        // channel, no fixture positions hard-coded.
        const controller = world.root.getWidgetById("typeStageController"),
            nodePropertiesHandler =
                controller.widgetBus.getProtocolHandlerImplementation(
                    "nodeProperties@",
                    null,
                ),
            documentNodeId = [...nodePropertiesHandler]
                .map(([id]) => id)
                .find((id) =>
                    id.startsWith(
                        "nodeProperties@/activeState/document/content/",
                    ),
                ),
            nodeScope = nodePropertiesHandler
                .getRegistered(documentNodeId)
                .nodeProperties.getProperties(),
            hostProperties = nodePropertiesHandler
                .getRegistered(documentNodeId)
                .nodeProperties._typeSpecnion.getProperties(),
            fontSizePT = hostProperties.get("generic/fontSize");
        expect(fontSizePT).toBeDefined();
        // Fill semantics: width equals the inherited available width
        // (the environment layout width in pt; the harness publishes
        // 0 by default — 0 is a resolved width, not a dropped one).
        const availableWidth = nodeScope.get("layout/availableWidth");
        expect(availableWidth).toBeDefined();
        expect(nodeScope.get("layout/width")).toBe(availableWidth);
        // Per-node computation proof: change the environment, the
        // node's width follows (the channel re-resolves).
        world.environmentHandler._unregister("layout");
        world.environmentHandler.register("layout", {
            width: 400,
            height: 300,
        });
        world.environmentHandler.setUpdated("layout");
        applyChange(() => {});
        const nodeScopeAfter = nodePropertiesHandler
            .getRegistered(documentNodeId)
            .nodeProperties.getProperties();
        // 400 css-px = 300 pt
        expect(nodeScopeAfter.get("layout/availableWidth")).toBe(300);
        expect(nodeScopeAfter.get("layout/width")).toBe(300);
    });

    it("siblings with identical typeSpec and parent scope share resolved node-properties scope and re-resolve together", () => {
        const controller = world.root.getWidgetById("typeStageController"),
            nodePropertiesHandler =
                controller.widgetBus.getProtocolHandlerImplementation(
                    "nodeProperties@",
                    null,
                ),
            // Find two top-level sibling elements that share the same
            // resolved typeSpecnion and parent projection.
            topLevelScopes = [...nodePropertiesHandler]
                .filter(([id]) =>
                    /^nodeProperties@\/activeState\/document\/content\/\d+$/.test(
                        id,
                    ),
                )
                .map(([id, payload]) => ({
                    id,
                    dnp: payload.nodeProperties,
                }))
                .filter(({ dnp }) => dnp?.hasScope);
        const byInputs = new Map();
        let pair = null;
        for (const item of topLevelScopes) {
            const key = item.dnp._typeSpecnion;
            const prev = byInputs.get(key);
            if (
                prev &&
                prev.dnp._parentNodePropertiesSeen ===
                    item.dnp._parentNodePropertiesSeen
            ) {
                pair = [prev, item];
                break;
            }
            byInputs.set(key, item);
        }
        expect(pair).not.toBeNull();
        const [a, b] = pair;
        // Shared HierarchicalScopeNodeProperties instance means identical
        // effective and inheritable property maps.
        expect(a.dnp.getProperties()).toBe(b.dnp.getProperties());
        expect(a.dnp.inheritableSettledProperties).toBe(
            b.dnp.inheritableSettledProperties,
        );

        // Mutating the environment updates both siblings to the new shared
        // scope and new computed geometry.
        const prevProps = a.dnp.getProperties();
        world.environmentHandler._unregister("layout");
        world.environmentHandler.register("layout", {
            width: 600,
            height: 400,
        });
        world.environmentHandler.setUpdated("layout");
        applyChange(() => {});
        const nextPropsA = nodePropertiesHandler
                .getRegistered(a.id)
                .nodeProperties.getProperties(),
            nextPropsB = nodePropertiesHandler
                .getRegistered(b.id)
                .nodeProperties.getProperties();
        expect(nextPropsA).not.toBe(prevProps);
        expect(nextPropsA).toBe(nextPropsB);
        // 600 css-px = 450 pt
        expect(nextPropsA.get("layout/availableWidth")).toBe(450);
        expect(nextPropsA.get("layout/width")).toBe(450);
    });

    it("compare mode: editor and viewer apply identical per-node styling (shared nodeProperties@ channel)", () => {
        // Phase 3 (editor nodeProperties@ wiring): before it, the editor
        // styled from the typeSpecnion alone while the viewer consumed the
        // per-node nodeProperties@ channel — the same node rendered with
        // different property universes. Now both renderers map
        // nodeProperties@<documentNodePath> and consume the identical
        // per-node map, so their geometry-ish output for the same node
        // matches. Asserted on the observable surfaces: the channel maps
        // (public protocol handler) and the rendered CSS width both
        // renderers derive from it — whatever that width currently is
        // (the width-semantics takeover owns its value; this test pins
        // PARITY, not the value).
        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "compare";
        });

        const controller = world.root.getWidgetById("typeStageController"),
            nodePropertiesHandler =
                controller.widgetBus.getProtocolHandlerImplementation(
                    "nodeProperties@",
                    null,
                );

        // Collect the per-node maps the channel publishes, keyed by
        // document-node path (viewer blocks carry data-node-type; both
        // renderers address the same ids).
        const channelMaps = new Map(); // documentNodePath -> properties map
        for (const [id, payload] of nodePropertiesHandler) {
            if (!id.startsWith("nodeProperties@/activeState/document/content/"))
                continue;
            const path = id.slice("nodeProperties@".length),
                map = payload?.nodeProperties?.getProperties?.();
            if (map) channelMaps.set(path, map);
        }
        expect(channelMaps.size).toBeGreaterThan(0);

        // Both renderers mark rendered block elements with
        // data-node-type — EXCEPT reproducing atoms, which the editor
        // renders as the bare reproduced element (e.g. <table>) with no
        // data-node-type wrapper while the viewer wraps them. So the
        // symmetric, aligned surface is the set of NON-atom styled nodes;
        // reproducing atoms are excluded from the sequence comparison
        // (both renderers still render and style them, just with
        // different DOM marking).
        const REPRODUCING_ATOM_TYPES = new Set(["raw_html_block"]);
        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "viewer";
        });
        const viewerBlocks = [
            ...queryArticle(world).querySelectorAll("[data-node-type]"),
        ]
            .map((el) => ({
                type: el.getAttribute("data-node-type"),
                width: el.style.width || null,
            }))
            .filter((b) => !REPRODUCING_ATOM_TYPES.has(b.type));

        applyChange((activeState) => {
            activeState.get("documentRendererMode").value = "editor";
        });
        // The editor's width goes to the block wrapper element itself
        // (outer, data-node-type) — since the type labels moved to the
        // block start, the width is required on the outer element,
        // making it the direct analogue of the viewer's single element.
        const editorBlocks = [
            ...queryHost(world).querySelectorAll("[data-node-type]"),
        ]
            .map((el) => ({
                type: el.getAttribute("data-node-type"),
                width: el.style.width || null,
            }))
            .filter((b) => !REPRODUCING_ATOM_TYPES.has(b.type));

        // Parity: the same (non-atom) styled nodes render on both sides
        // (type sequence identical), and the width each renderer derived
        // from the shared per-node channel agrees node-for-node.
        expect(editorBlocks.map((b) => b.type)).toEqual(
            viewerBlocks.map((b) => b.type),
        );
        for (let i = 0; i < viewerBlocks.length; i++)
            expect(editorBlocks[i].width).toBe(viewerBlocks[i].width);

        // The channel actually feeds the styling: at least one node's
        // map carries the geometry the renderers read (availableWidth),
        // proving the shared per-node source rather than an empty fallback.
        const feedsGeometry = [...channelMaps.values()].some((map) =>
            map.has("layout/availableWidth"),
        );
        expect(feedsGeometry).toBe(true);
    });
});
