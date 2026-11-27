#!/usr/bin/env node
/**
 * Standalone headless jsdom benchmark for TypeStage update propagation.
 *
 * Boots the real TypeStageController + UIDocumentViewer via Vite SSR
 * (lib/js/tests/type-stage-toggles/harness.mjs) and measures:
 *   - initialBoot (buildWorld + initialUpdate)
 *   - bgOn / bgOff (origin typeSpec backgroundColor.L, filter ON/OFF)
 *   - fontSizeOn (origin typeSpec baseFontSize, filter ON)
 *   - textOn / textOff (localized single text-run edit, filter ON/OFF)
 *
 * Usage:
 *   node scripts/bench-update-propagation.mjs
 *   node scripts/bench-update-propagation.mjs --fixture downloads/typeroof-20261009-210314.TypeStageWikipedia.json
 *   node scripts/bench-update-propagation.mjs --nostylers
 *   node scripts/bench-update-propagation.mjs --runs 7 --json
 *   node scripts/bench-update-propagation.mjs --repeat 25
 *
 * Without --fixture, generates a realistic multi-section synthetic HTML
 * document by repeating lib/js/tests/fixtures/typography-small.html
 * (--repeat N, default 25 -> ~750 elements / ~1,100 text runs, similar in
 * scale to the Wikipedia Typography article).
 */
import process from "node:process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { performance } from "node:perf_hooks";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

const __dirname = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(__dirname, "..");

function parseArgs(argv) {
    const opts = {
        fixture: null,
        noStylers: false,
        runs: 5,
        repeat: 25,
        json: false,
    };
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        if (arg === "--nostylers") opts.noStylers = true;
        else if (arg === "--json") opts.json = true;
        else if (arg === "--fixture") opts.fixture = argv[++i];
        else if (arg === "--runs") opts.runs = Math.max(1, Number(argv[++i]));
        else if (arg === "--repeat")
            opts.repeat = Math.max(1, Number(argv[++i]));
        else if (arg === "-h" || arg === "--help") {
            console.log(
                "Usage: node scripts/bench-update-propagation.mjs " +
                    "[--fixture <state.json>] [--repeat <N>] [--runs <N>] [--nostylers] [--json]",
            );
            process.exit(0);
        } else {
            throw new Error(`Unknown argument: ${arg}`);
        }
    }
    return opts;
}

function installJsdomGlobals() {
    const dom = new JSDOM("<!doctype html><html><body></body></html>", {
        url: "http://localhost/",
    });
    globalThis.window = dom.window;
    globalThis.document = dom.window.document;
    globalThis.DOMParser = dom.window.DOMParser;
    globalThis.Node = dom.window.Node;
    globalThis.Element = dom.window.Element;
    globalThis.HTMLElement = dom.window.HTMLElement;
    globalThis.DocumentFragment = dom.window.DocumentFragment;
    globalThis.Comment = dom.window.Comment;
    globalThis.Text = dom.window.Text;
    globalThis.MutationObserver = dom.window.MutationObserver;
    dom.window.ResizeObserver = globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
    };
    globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
    dom.window.requestAnimationFrame = globalThis.requestAnimationFrame = (
        fn,
    ) => setTimeout(fn, 0);
    dom.window.cancelAnimationFrame = globalThis.cancelAnimationFrame = (id) =>
        clearTimeout(id);
    globalThis.CSS = { supports: () => true, escape: (s) => s };
    if (!globalThis.navigator) globalThis.navigator = dom.window.navigator;
    if (!globalThis.SVGElement) globalThis.SVGElement = dom.window.SVGElement;
}

function buildSyntheticHtml(repeat) {
    const sample = readFileSync(
        resolve(repoRoot, "lib/js/tests/fixtures/typography-small.html"),
        "utf8",
    );
    const bodyMatch = sample.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const inner = bodyMatch ? bodyMatch[1] : sample;
    const chunks = [];
    for (let i = 0; i < repeat; i++) {
        chunks.push(inner);
    }
    return `<html><head><title>Synthetic benchmark fixture</title></head><body>${chunks.join("\n")}</body></html>`;
}

function countDocumentStats(docNode) {
    let elements = 0;
    let textRuns = 0;
    let marks = 0;
    let maxDepth = 0;
    let firstTextPath = null;

    function walk(node, parts, depth) {
        if (depth > maxDepth) maxDepth = depth;
        if (node.get("typeKey").value === "text") {
            textRuns++;
            marks += node.get("marks").size;
            if (!firstTextPath) firstTextPath = parts;
            return;
        }
        elements++;
        for (const [k, c] of node.get("content")) {
            walk(c, [...parts, "content", k], depth + 1);
        }
    }
    walk(docNode, [], 0);
    return { elements, textRuns, marks, maxDepth, firstTextPath };
}

function countWrappers(rootWidget) {
    let totalWrappers = 0;
    let activeWrappers = 0;
    let containers = 0;
    function walk(widget) {
        if (!widget || !Array.isArray(widget._widgets)) return;
        containers++;
        for (const wrapper of widget._widgets) {
            totalWrappers++;
            if (wrapper.widget !== null) {
                activeWrappers++;
                walk(wrapper.widget);
            }
        }
    }
    walk(rootWidget);
    return { totalWrappers, activeWrappers, containers };
}

function median(arr) {
    const s = [...arr].sort((a, b) => a - b);
    return s[Math.floor(s.length / 2)];
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    installJsdomGlobals();
    process.chdir(repoRoot);

    const vite = await createServer({
        root: repoRoot,
        configFile: resolve(repoRoot, "vitest.config.mjs"),
        server: { middlewareMode: true, hmr: false },
        appType: "custom",
        logLevel: "error",
    });

    try {
        await vite.ssrLoadModule("/lib/js/tests/setup.ts");
        const metamodel = await vite.ssrLoadModule("/lib/js/metamodel.mjs");
        const harness = await vite.ssrLoadModule(
            "/lib/js/tests/type-stage-toggles/harness.mjs",
        );
        const componentMod = await vite.ssrLoadModule(
            "/lib/js/components/basics/component.mjs",
        );
        const typeSpecMod = await vite.ssrLoadModule(
            "/lib/js/components/prosemirror/type-spec.typeroof.jsx",
        );

        const { StateComparison } = metamodel;
        const { buildWorld } = harness;
        const { _CommonContainerComponent } = componentMod;
        const { UIDocumentTypeSpecStyler, UIDocumentStyleStyler } = typeSpecMod;

        if (opts.noStylers) {
            UIDocumentTypeSpecStyler.prototype.update = function () {};
            UIDocumentStyleStyler.prototype.update = function () {};
        }

        const buildOpts = {};
        let sourceLabel;
        if (opts.fixture !== null) {
            const fixtureAbs = resolve(repoRoot, opts.fixture);
            const saved = JSON.parse(readFileSync(fixtureAbs, "utf8"));
            buildOpts.defaultState = saved.activeState ?? saved;
            buildOpts.useDefaultDocument = true;
            sourceLabel = opts.fixture;
        } else {
            buildOpts.htmlOverride = buildSyntheticHtml(opts.repeat);
            sourceLabel = `synthetic(typography-small x${opts.repeat})`;
        }

        const t0 = performance.now();
        // Silence noisy [ingest] stdout logs during synthetic HTML ingest.
        const origLog = console.log;
        console.log = () => {};
        let world;
        try {
            world = await buildWorld(buildOpts);
        } finally {
            console.log = origLog;
        }
        const initialBootMs = performance.now() - t0;

        const article = world.zones
            .get("layout")
            .querySelector("article.typeroof-document");

        let state = world.getState();
        const docStats = countDocumentStats(
            state.get("activeState").get("document"),
        );
        const wrapperStats = countWrappers(world.root);
        const textPath = docStats.firstTextPath;

        const runScenario = (n, mutate, enableFilter = true) => {
            const prev = _CommonContainerComponent.UPDATE_RELEVANCE_FILTER;
            _CommonContainerComponent.UPDATE_RELEVANCE_FILTER = enableFilter;
            const times = [];
            for (let i = 0; i < n; i++) {
                const draft = state.getDraft();
                mutate(draft.get("activeState"), i);
                const ns = draft.metamorphose();
                const cmp = new StateComparison(state, ns);
                world.setState(ns);
                const ts = performance.now();
                world.root.update(cmp);
                times.push(performance.now() - ts);
                state = ns;
            }
            _CommonContainerComponent.UPDATE_RELEVANCE_FILTER = prev;
            return {
                median: +median(times).toFixed(2),
                all: times.map((x) => +x.toFixed(1)),
            };
        };

        // Warmup
        runScenario(2, (as, i) => {
            as.get("typeSpec")
                .get("backgroundColor")
                .get("instance")
                .get("L").value = 91 + i;
        });
        runScenario(2, (as, i) => {
            as.get("typeSpec").get("baseFontSize").value = 14 + (i % 2) * 0.5;
        });
        runScenario(2, (as, i) => {
            let cur = as.get("document");
            for (const p of textPath) cur = cur.get(p);
            cur.get("text").value = `Warmup ${i}`;
        });

        const bgOn = runScenario(
            opts.runs,
            (as, i) => {
                as.get("typeSpec")
                    .get("backgroundColor")
                    .get("instance")
                    .get("L").value = 90 + (i % 9);
            },
            true,
        );
        const lastBg = article ? article.style.backgroundColor : null;
        const bgOff = runScenario(
            opts.runs,
            (as, i) => {
                as.get("typeSpec")
                    .get("backgroundColor")
                    .get("instance")
                    .get("L").value = 80 + (i % 9);
            },
            false,
        );
        const fontSizeOn = runScenario(
            opts.runs,
            (as, i) => {
                as.get("typeSpec").get("baseFontSize").value = 13 + (i % 5);
            },
            true,
        );
        const textOn = runScenario(
            opts.runs,
            (as, i) => {
                let cur = as.get("document");
                for (const p of textPath) cur = cur.get(p);
                cur.get("text").value = `Edit ${i}`;
            },
            true,
        );
        const textOff = runScenario(
            opts.runs,
            (as, i) => {
                let cur = as.get("document");
                for (const p of textPath) cur = cur.get(p);
                cur.get("text").value = `EditOff ${i}`;
            },
            false,
        );

        const result = {
            source: sourceLabel,
            noStylers: opts.noStylers,
            runs: opts.runs,
            doc: {
                elements: docStats.elements,
                textRuns: docStats.textRuns,
                marks: docStats.marks,
                maxDepth: docStats.maxDepth,
            },
            tree: wrapperStats,
            initialBootMs: +initialBootMs.toFixed(1),
            bgOn,
            bgOff,
            fontSizeOn,
            textOn,
            textOff,
            sanity: { lastBg },
        };

        if (opts.json) {
            console.log(JSON.stringify(result, null, 2));
        } else {
            console.log(
                `Update-propagation benchmark | ${sourceLabel} | stylers=${opts.noStylers ? "OFF" : "ON"} | runs=${opts.runs}`,
            );
            console.log(
                `  doc: ${docStats.elements} elements, ${docStats.textRuns} text runs, ${docStats.marks} marks, maxDepth ${docStats.maxDepth}`,
            );
            console.log(
                `  tree: ${wrapperStats.totalWrappers} wrappers (${wrapperStats.activeWrappers} active), ${wrapperStats.containers} containers`,
            );
            console.log(
                `  initialBoot: ${result.initialBootMs.toFixed(1)} ms`,
            );
            for (const [label, data] of [
                ["bgOn", bgOn],
                ["bgOff", bgOff],
                ["fontSizeOn", fontSizeOn],
                ["textOn", textOn],
                ["textOff", textOff],
            ]) {
                console.log(
                    `  ${label.padEnd(11)} median=${data.median.toFixed(2).padStart(7)} ms  [${data.all.join(", ")}]`,
                );
            }
        }
    } finally {
        await vite.close();
    }
}

await main();
