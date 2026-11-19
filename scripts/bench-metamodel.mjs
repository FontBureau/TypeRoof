#!/usr/bin/env node
import process from "node:process";
/**
 * Fast standalone Node benchmark & equivalence verifier for lib/js/metamodel.
 *
 * Usage:
 *   node scripts/bench-metamodel.mjs
 *   node scripts/bench-metamodel.mjs --json
 *   node scripts/bench-metamodel.mjs --save-baseline /tmp/metamodel-baseline.json
 *   node scripts/bench-metamodel.mjs --compare /tmp/metamodel-baseline.json
 *   node scripts/bench-metamodel.mjs --profile [/tmp/metamodel.cpuprofile]
 *   node --expose-gc scripts/bench-metamodel.mjs --gc
 *   node scripts/bench-metamodel.mjs --only deep_leaf_edit,compare_wide_list
 *
 * Runs directly on Node's native TypeScript stripping (no Vite/Vitest/browser),
 * taking ~2-4 seconds for a full suite + equivalence check.
 */
import { performance } from "node:perf_hooks";
import { createHash } from "node:crypto";
import fs from "node:fs";
import inspector from "node:inspector";

import {
    _AbstractStructModel,
    _AbstractDynamicStructModel,
    _AbstractListModel,
    _AbstractOrderedMapModel,
    _AbstractEnumModel,
    _AbstractNumberModel,
    _AbstractGenericModel,
    _AbstractSimpleOrEmptyModel,
    StringModel,
    BooleanDefaultTrueModel,
    IntegerModel,
    CoherenceFunction,
    ForeignKey,
    ValueLink,
    FallBackValue,
    InternalizedDependency,
    StaticDependency,
    createAvailableTypes,
    serialize,
    deserializeSync,
    SERIALIZE_FORMAT_OBJECT,
    SERIALIZE_OPTIONS,
    StateComparison,
    getEntry,
    Path,
} from "../lib/js/metamodel/metamodel.ts";

// ============================================================================
// Realistic synthetic schema mirroring TypeRoof's metamodel graph patterns:
//   - Recursive / deeply nested TypeSpec-like structs with ordered maps
//   - AxesLocations ordered map (KEYS_ALPHA) of clamped numbers
//   - DynamicStruct (color / algorithm style) with StaticDependency + ForeignKey + ValueLink
//   - Document-like list of blocks with runs & marks
//   - InternalizedDependency + FallBackValue + CoherenceFunction
// ============================================================================

const AxisValueModel = _AbstractNumberModel.createClass("BenchAxisValueModel", {
        min: 0,
        max: 1000,
        toFixedDigits: 2,
        defaultValue: 400,
    }),
    AxesLocationsModel = _AbstractOrderedMapModel.createClass(
        "BenchAxesLocationsModel",
        AxisValueModel,
        { ordering: _AbstractOrderedMapModel.ORDER.KEYS_ALPHA },
    ),
    OptionalNumberModel = _AbstractSimpleOrEmptyModel.createClass(
        AxisValueModel,
        "BenchOptionalNumberModel",
    ),
    AlignEnumModel = _AbstractEnumModel.createClass(
        "BenchAlignEnumModel",
        ["left", "center", "right", "justify"],
        "left",
    ),
    GenericTypeModel = _AbstractGenericModel.createClass(
        "BenchGenericTypeModel",
    ),
    AvailableTypeModel = _AbstractStructModel.createClass(
        "BenchAvailableTypeModel",
        ["label", StringModel],
        ["typeClass", GenericTypeModel],
    ),
    AvailableTypesModel = _AbstractOrderedMapModel.createClass(
        "BenchAvailableTypesModel",
        AvailableTypeModel,
    ),
    ColorOKLCHModel = _AbstractStructModel.createClass(
        "BenchColorOKLCHModel",
        ["L", AxisValueModel],
        ["C", AxisValueModel],
        ["H", AxisValueModel],
        ["alpha", AxisValueModel],
    ),
    ColorRGBModel = _AbstractStructModel.createClass(
        "BenchColorRGBModel",
        ["R", AxisValueModel],
        ["G", AxisValueModel],
        ["B", AxisValueModel],
    ),
    [availableColorTypes] = createAvailableTypes(AvailableTypesModel, [
        ["OKLCH", "OKLCH", ColorOKLCHModel],
        ["RGB", "RGB", ColorRGBModel],
    ]),
    ColorModel = _AbstractStructModel.createClass(
        "BenchColorModel",
        ...StaticDependency.createWithInternalizedDependency(
            "availableColorTypes",
            AvailableTypesModel,
            availableColorTypes,
        ),
        [
            "colorTypeKey",
            new ForeignKey(
                "availableColorTypes",
                ForeignKey.ALLOW_NULL,
                ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
            ),
        ],
        ["colorTypeModel", new ValueLink("colorTypeKey")],
        [
            "instance",
            _AbstractDynamicStructModel.createClass(
                "BenchDynamicColorModel",
                "availableColorTypes",
                "colorTypeModel",
                ["availableColorTypes"],
            ),
        ],
    ),
    StyleLeafModel = _AbstractStructModel.createClass(
        "BenchStyleLeafModel",
        ["label", StringModel],
        ["fontSize", OptionalNumberModel],
        ["align", AlignEnumModel],
        ["autoOPSZ", BooleanDefaultTrueModel],
        ["textColor", ColorModel],
        ["axesLocations", AxesLocationsModel],
        ["parentMode", new InternalizedDependency("mode", AlignEnumModel)],
        CoherenceFunction.create(
            ["parentMode", "label"],
            function touchMode({ parentMode, label }) {
                if (parentMode.value === "justify" && label.value === "")
                    label.value = "justified";
            },
        ),
    ),
    StyleMapModel = _AbstractOrderedMapModel.createClass(
        "BenchStyleMapModel",
        StyleLeafModel,
    ),
    StyleGroupModel = _AbstractStructModel.createClass(
        "BenchStyleGroupModel",
        ["title", StringModel],
        ["fontSize", AxisValueModel],
        ["backgroundColor", ColorModel],
        ["axesLocations", AxesLocationsModel],
        ["children", StyleMapModel],
        ["mode", new InternalizedDependency("mode", AlignEnumModel)],
    ),
    StyleGroupMapModel = _AbstractOrderedMapModel.createClass(
        "BenchStyleGroupMapModel",
        StyleGroupModel,
    ),
    TextRunModel = _AbstractStructModel.createClass(
        "BenchTextRunModel",
        ["text", StringModel],
        ["mark", StringModel],
        ["weight", OptionalNumberModel],
    ),
    TextRunListModel = _AbstractListModel.createClass(
        "BenchTextRunListModel",
        TextRunModel,
    ),
    BlockNodeModel = _AbstractStructModel.createClass(
        "BenchBlockNodeModel",
        ["nodeType", StringModel],
        ["styleRef", StringModel],
        ["runs", TextRunListModel],
    ),
    BlockListModel = _AbstractListModel.createClass(
        "BenchBlockListModel",
        BlockNodeModel,
    ),
    SimpleItemModel = _AbstractStructModel.createClass(
        "BenchSimpleItemModel",
        ["label", StringModel],
        ["value", IntegerModel],
    ),
    WideListModel = _AbstractListModel.createClass(
        "BenchWideListModel",
        SimpleItemModel,
    ),
    WideOrderedMapModel = _AbstractOrderedMapModel.createClass(
        "BenchWideOrderedMapModel",
        SimpleItemModel,
    ),
    WideAlphaMapModel = _AbstractOrderedMapModel.createClass(
        "BenchWideAlphaMapModel",
        SimpleItemModel,
        { ordering: _AbstractOrderedMapModel.ORDER.KEYS_ALPHA },
    ),
    GroupConsumerModel = _AbstractStructModel.createClass(
        "BenchGroupConsumerModel",
        ["fallbackGroup", new InternalizedDependency("fallbackGroup", StyleGroupModel)],
        ["groups", new InternalizedDependency("groups", StyleGroupMapModel)],
        [
            "selectedKey",
            new ForeignKey(
                "groups",
                ForeignKey.ALLOW_NULL,
                ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
            ),
        ],
        ["selectedGroup", new ValueLink("selectedKey")],
        [
            "effectiveGroup",
            new FallBackValue("selectedGroup", "fallbackGroup", StyleGroupModel),
        ],
    ),
    RootModel = _AbstractStructModel.createClass(
        "BenchRootModel",
        ["mode", AlignEnumModel],
        ["baseFontSize", AxisValueModel],
        ["groups", StyleGroupMapModel],
        [
            "activeGroupKey",
            new ForeignKey(
                "groups",
                ForeignKey.ALLOW_NULL,
                ForeignKey.SET_DEFAULT_FIRST_OR_NULL,
            ),
        ],
        ["activeGroup", new ValueLink("activeGroupKey")],
        ["fallbackGroup", StyleGroupModel],
        ["consumer", GroupConsumerModel],
        ["blocks", BlockListModel],
    );

const OBJ_SERIALIZE_OPTIONS = {
    ...SERIALIZE_OPTIONS,
    format: SERIALIZE_FORMAT_OBJECT,
};

// ============================================================================
// Deterministic fixture builders
// ============================================================================

function buildSerializedRootData(numGroups = 8, stylesPerGroup = 10, numBlocks = 80, runsPerBlock = 6) {
    const groups = [];
    for (let g = 0; g < numGroups; g++) {
        const children = [];
        for (let s = 0; s < stylesPerGroup; s++) {
            children.push([
                `style_${String(s).padStart(2, "0")}`,
                {
                    label: `Style ${g}-${s}`,
                    fontSize: String(12 + ((g + s) % 10)),
                    align: ["left", "center", "right", "justify"][s % 4],
                    textColor: {
                        colorTypeKey: "OKLCH",
                        instance: {
                            L: String((g * 10 + s) % 100),
                            C: "12.5",
                            H: String((s * 35) % 360),
                            alpha: "100",
                        },
                    },
                    axesLocations: [
                        ["wght", String(300 + s * 50)],
                        ["wdth", String(75 + g * 5)],
                        ["opsz", String(12 + s)],
                    ],
                },
            ]);
        }
        groups.push([
            `group_${String(g).padStart(2, "0")}`,
            {
                title: `Group ${g}`,
                fontSize: String(14 + g),
                axesLocations: [
                    ["wght", String(400 + g * 20)],
                    ["opsz", "14"],
                ],
                children,
            },
        ]);
    }
    const blocks = [];
    for (let b = 0; b < numBlocks; b++) {
        const runs = [];
        for (let r = 0; r < runsPerBlock; r++) {
            runs.push({
                text: `Paragraph ${b} run ${r} typography sample text.`,
                mark: r % 3 === 0 ? "em" : "",
                weight: r % 2 === 0 ? String(400 + (r * 50)) : null,
            });
        }
        blocks.push({
            nodeType: b % 10 === 0 ? "heading" : "paragraph",
            styleRef: `group_00/style_0${b % stylesPerGroup}`,
            runs,
        });
    }
    return {
        mode: "left",
        baseFontSize: "16",
        groups,
        activeGroupKey: "group_00",
        blocks,
    };
}

function buildWideList(size = 800) {
    const draft = WideListModel.createPrimalDraft({});
    for (let i = 0; i < size; i++) {
        const item = SimpleItemModel.createPrimalDraft({});
        item.get("label").value = `item_${i}`;
        item.get("value").value = i;
        draft.push(item);
    }
    return draft.metamorphose();
}

function buildWideMap(Model, size = 800) {
    const draft = Model.createPrimalDraft({});
    for (let i = 0; i < size; i++) {
        const item = SimpleItemModel.createPrimalDraft({});
        item.get("label").value = `entry_${i}`;
        item.get("value").value = i;
        draft.set(`k_${String(i).padStart(4, "0")}`, item);
    }
    return draft.metamorphose();
}

// ============================================================================
// Equivalence fingerprinting
// ============================================================================

function hashString(str) {
    return createHash("sha256").update(str).digest("hex").slice(0, 16);
}

function fingerprintComparison(cmp) {
    const rawEntries = [];
    for (const [status, data, path] of cmp) {
        const dataStr =
            data === null || data === undefined
                ? ""
                : Array.isArray(data)
                  ? data
                        .map(([st, ...rest]) => `${st.name}:${rest.join(",")}`)
                        .join("|")
                  : String(data);
        rawEntries.push(`${status.name}@${path.toString()}=${dataStr}`);
    }
    const changedKeys = [...cmp.getChangedMap().keys()];
    const detailsKeys = [];
    for (const [p, statusMap] of cmp.getDetaislMap()) {
        detailsKeys.push(
            `${p}:[${[...statusMap.keys()].map((s) => s.name).join(",")}]`,
        );
    }
    return hashString(
        JSON.stringify({ rawEntries, changedKeys, detailsKeys }),
    );
}

function fingerprintState(state) {
    const [errors, data] = serialize(state, OBJ_SERIALIZE_OPTIONS);
    if (errors.length > 0)
        throw new Error(`Serialization errors: ${errors.join("; ")}`);
    return hashString(JSON.stringify(data));
}

// ============================================================================
// Scenarios
// ============================================================================

const serializedRoot = buildSerializedRootData();
const baseRoot = deserializeSync(
    RootModel,
    {},
    serializedRoot,
    OBJ_SERIALIZE_OPTIONS,
);
const wideList = buildWideList(800);
const wideOrderedMap = buildWideMap(WideOrderedMapModel, 800);
const wideAlphaMap = buildWideMap(WideAlphaMapModel, 800);

// Pre-build realistic dependency filter map (~200 paths) for InitialStateComparison & getEntry
const sampleDepPaths = [];
for (let g = 0; g < 8; g++) {
    const gk = `group_${String(g).padStart(2, "0")}`;
    for (let s = 0; s < 10; s++) {
        const sk = `style_${String(s).padStart(2, "0")}`;
        sampleDepPaths.push(`/groups/${gk}/children/${sk}/axesLocations/wght`);
        sampleDepPaths.push(`/groups/${gk}/children/${sk}/label`);
    }
}
for (let b = 0; b < 40; b++) {
    sampleDepPaths.push(`/blocks/${b}/runs/0/text`);
}
const sampleDepMap = new Map(sampleDepPaths.map((p, i) => [p, `local_${i}`]));

const SCENARIOS = [
    {
        name: "deserialize_root",
        description: "Full primal deserialization of nested RootModel (~80 styles + 80 blocks x 6 runs)",
        warmup: 3,
        batchOps: 1,
        batches: 9,
        run() {
            const state = deserializeSync(
                RootModel,
                {},
                serializedRoot,
                OBJ_SERIALIZE_OPTIONS,
            );
            return state;
        },
        verify(state) {
            return fingerprintState(state);
        },
    },
    {
        name: "deep_leaf_metamorphose",
        description: "Hot drag tick: mutate 1 deep axis value via proxy + metamorphose()",
        warmup: 20,
        batchOps: 25,
        batches: 11,
        state: baseRoot,
        counter: 0,
        run() {
            this.counter++;
            const draft = this.state.getDraft();
            draft
                .get("groups")
                .get("group_03")
                .get("children")
                .get("style_05")
                .get("axesLocations")
                .get("wght").value = 300 + (this.counter % 500);
            const next = draft.metamorphose();
            this.state = next;
            return next;
        },
        verify() {
            const d = baseRoot.getDraft();
            d.get("groups")
                .get("group_03")
                .get("children")
                .get("style_05")
                .get("axesLocations")
                .get("wght").value = 654.25;
            const s1 = d.metamorphose();
            return `${fingerprintState(s1)}:${fingerprintComparison(new StateComparison(baseRoot, s1))}`;
        },
    },
    {
        name: "deep_leaf_compare",
        description: "StateComparison + getChangedMap() + filtered getChangedMap() on a deep leaf edit",
        warmup: 100,
        batchOps: 200,
        batches: 15,
        setup() {
            const d = baseRoot.getDraft();
            d.get("groups")
                .get("group_03")
                .get("children")
                .get("style_05")
                .get("axesLocations")
                .get("wght").value = 777;
            this.edited = d.metamorphose();
        },
        run() {
            const cmp = new StateComparison(baseRoot, this.edited);
            cmp.getChangedMap();
            cmp.getChangedMap(sampleDepMap);
            return cmp;
        },
        verify(cmp) {
            return fingerprintComparison(cmp);
        },
    },
    {
        name: "noop_proxy_draft",
        description: "getDraft() -> deep proxy reads without writes -> metamorphose() returning OLD_STATE",
        warmup: 20,
        batchOps: 40,
        batches: 11,
        run() {
            const draft = baseRoot.getDraft();
            const v1 = draft
                .get("groups")
                .get("group_04")
                .get("children")
                .get("style_07")
                .get("axesLocations")
                .get("wght").value;
            const v2 = draft.get("blocks").get("42").get("runs").get("3").get("text").value;
            const res = draft.metamorphose();
            if (res !== baseRoot || v1 === undefined || v2 === undefined)
                throw new Error("noop draft did not return OLD_STATE");
            return res;
        },
        verify(res) {
            return res === baseRoot ? "same-ref" : "changed";
        },
    },
    {
        name: "dependency_cascade",
        description: "Change root 'mode' dependency forcing all 8 groups x 10 styles to re-metamorphose + compare",
        warmup: 8,
        batchOps: 5,
        batches: 11,
        toggle: false,
        run() {
            this.toggle = !this.toggle;
            const draft = baseRoot.getDraft();
            draft.get("mode").value = this.toggle ? "right" : "center";
            const next = draft.metamorphose();
            const cmp = new StateComparison(baseRoot, next);
            cmp.getChangedMap();
            return { next, cmp };
        },
        verify() {
            const d = baseRoot.getDraft();
            d.get("mode").value = "right";
            const next = d.metamorphose();
            return `${fingerprintState(next)}:${fingerprintComparison(new StateComparison(baseRoot, next))}`;
        },
    },
    {
        name: "wide_list_edit_and_compare",
        description: "Mutate 3 entries + splice 1 in 800-item List -> metamorphose() + StateComparison",
        warmup: 15,
        batchOps: 15,
        batches: 13,
        counter: 0,
        run() {
            this.counter++;
            const draft = wideList.getDraft();
            draft.get("10").get("value").value = this.counter;
            draft.get("400").get("value").value = this.counter + 1;
            draft.get("790").get("value").value = this.counter + 2;
            const extra = SimpleItemModel.createPrimalDraft({});
            extra.get("label").value = "spliced";
            extra.get("value").value = this.counter;
            draft.splice(200, 1, extra);
            const next = draft.metamorphose();
            const cmp = new StateComparison(wideList, next);
            cmp.getChangedMap();
            return { next, cmp };
        },
        verify() {
            const d = wideList.getDraft();
            d.get("10").get("value").value = 9991;
            d.get("400").get("value").value = 9992;
            const extra = SimpleItemModel.createPrimalDraft({});
            extra.get("label").value = "spliced";
            extra.get("value").value = 9993;
            d.splice(200, 1, extra);
            const next = d.metamorphose();
            return `${fingerprintState(next)}:${fingerprintComparison(new StateComparison(wideList, next))}`;
        },
    },
    {
        name: "wide_map_unordered_edit_and_compare",
        description: "Mutate 3 entries in 800-item unordered OrderedMap -> metamorphose() + StateComparison",
        warmup: 15,
        batchOps: 15,
        batches: 13,
        counter: 0,
        run() {
            this.counter++;
            const draft = wideOrderedMap.getDraft();
            draft.get("k_0010").get("value").value = this.counter;
            draft.get("k_0400").get("value").value = this.counter + 1;
            draft.get("k_0790").get("value").value = this.counter + 2;
            const next = draft.metamorphose();
            const cmp = new StateComparison(wideOrderedMap, next);
            cmp.getChangedMap();
            return { next, cmp };
        },
        verify() {
            const d = wideOrderedMap.getDraft();
            d.get("k_0010").get("value").value = 8881;
            d.get("k_0400").get("value").value = 8882;
            const next = d.metamorphose();
            return `${fingerprintState(next)}:${fingerprintComparison(new StateComparison(wideOrderedMap, next))}`;
        },
    },
    {
        name: "wide_map_alpha_edit_and_compare",
        description: "Mutate 3 entries in 800-item KEYS_ALPHA OrderedMap -> metamorphose() + StateComparison",
        warmup: 8,
        batchOps: 10,
        batches: 11,
        counter: 0,
        run() {
            this.counter++;
            const draft = wideAlphaMap.getDraft();
            draft.get("k_0010").get("value").value = this.counter;
            draft.get("k_0400").get("value").value = this.counter + 1;
            draft.get("k_0790").get("value").value = this.counter + 2;
            const next = draft.metamorphose();
            const cmp = new StateComparison(wideAlphaMap, next);
            cmp.getChangedMap();
            return { next, cmp };
        },
        verify() {
            const d = wideAlphaMap.getDraft();
            d.get("k_0010").get("value").value = 7771;
            d.get("k_0400").get("value").value = 7772;
            const next = d.metamorphose();
            return `${fingerprintState(next)}:${fingerprintComparison(new StateComparison(wideAlphaMap, next))}`;
        },
    },
    {
        name: "initial_comparison_full",
        description: "StateComparison.createInitial(baseRoot) + getChangedMap() (full tree)",
        warmup: 3,
        batchOps: 1,
        batches: 9,
        run() {
            const cmp = StateComparison.createInitial(baseRoot);
            cmp.getChangedMap();
            return cmp;
        },
        verify(cmp) {
            return fingerprintComparison(cmp);
        },
    },
    {
        name: "initial_comparison_filtered",
        description: "StateComparison.createInitial(baseRoot, 200-path depMap) + getChangedMap()",
        warmup: 30,
        batchOps: 30,
        batches: 13,
        run() {
            const cmp = StateComparison.createInitial(baseRoot, sampleDepMap);
            cmp.getChangedMap();
            return cmp;
        },
        verify(cmp) {
            return fingerprintComparison(cmp);
        },
    },
    {
        name: "get_entry_paths",
        description: "200 getEntry() lookups by string and Path instance on baseRoot",
        warmup: 40,
        batchOps: 50,
        batches: 13,
        setup() {
            this.pathInstances = sampleDepPaths.map((p) => Path.fromString(p));
        },
        run() {
            let hits = 0;
            for (const p of sampleDepPaths) {
                if (getEntry(baseRoot, p) !== null) hits++;
            }
            for (const p of this.pathInstances) {
                if (getEntry(baseRoot, p) !== null) hits++;
            }
            return hits;
        },
        verify(hits) {
            return String(hits);
        },
    },
];

// ============================================================================
// Runner & CLI
// ============================================================================

function parseArgs(argv) {
    const opts = {
        json: false,
        gc: false,
        saveBaseline: null,
        compare: null,
        profile: null,
        only: null,
    };
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === "--json") opts.json = true;
        else if (a === "--gc") opts.gc = true;
        else if (a === "--save-baseline") opts.saveBaseline = argv[++i];
        else if (a === "--compare") opts.compare = argv[++i];
        else if (a === "--profile") {
            const next = argv[i + 1];
            if (next && !next.startsWith("--")) {
                opts.profile = argv[++i];
            } else {
                opts.profile = "/tmp/metamodel.cpuprofile";
            }
        } else if (a === "--only") {
            opts.only = new Set(argv[++i].split(",").map((s) => s.trim()));
        } else {
            throw new Error(`Unknown argument: ${a}`);
        }
    }
    return opts;
}

function stats(samples) {
    const sorted = [...samples].sort((a, b) => a - b);
    const n = sorted.length;
    const median =
        n % 2 === 1
            ? sorted[(n - 1) / 2]
            : (sorted[n / 2 - 1] + sorted[n / 2]) / 2;
    const p25 = sorted[Math.floor(n * 0.25)];
    const p75 = sorted[Math.floor(n * 0.75)];
    return {
        medianMs: median,
        iqrMs: p75 - p25,
        minMs: sorted[0],
        maxMs: sorted[n - 1],
    };
}

function runScenario(sc, opts) {
    if (sc.setup) sc.setup();
    let last;
    for (let i = 0; i < sc.warmup; i++) last = sc.run();

    let heapDeltaKB = null;
    if (opts.gc && typeof globalThis.gc === "function") {
        globalThis.gc();
        const before = process.memoryUsage().heapUsed;
        const retained = [];
        for (let i = 0; i < Math.min(sc.batchOps, 20); i++) {
            retained.push(sc.run());
        }
        const after = process.memoryUsage().heapUsed;
        heapDeltaKB = (after - before) / 1024 / retained.length;
    }

    const perOpMs = [];
    for (let b = 0; b < sc.batches; b++) {
        const t0 = performance.now();
        for (let i = 0; i < sc.batchOps; i++) {
            last = sc.run();
        }
        const elapsed = performance.now() - t0;
        perOpMs.push(elapsed / sc.batchOps);
    }

    const digest = sc.verify(last);
    return {
        name: sc.name,
        description: sc.description,
        ...stats(perOpMs),
        heapDeltaKB,
        digest,
    };
}

async function runWithOptionalProfile(fn, profilePath) {
    if (!profilePath) return fn();
    const session = new inspector.Session();
    session.connect();
    const post = (method, params = {}) =>
        new Promise((resolve, reject) =>
            session.post(method, params, (err, res) =>
                err ? reject(err) : resolve(res),
            ),
        );
    await post("Profiler.enable");
    await post("Profiler.setSamplingInterval", { interval: 200 });
    await post("Profiler.start");
    const result = fn();
    const { profile } = await post("Profiler.stop");
    session.disconnect();
    fs.writeFileSync(profilePath, JSON.stringify(profile));
    return result;
}

function formatMs(ms) {
    if (ms >= 10) return `${ms.toFixed(2)} ms`;
    if (ms >= 1) return `${ms.toFixed(3)} ms`;
    return `${(ms * 1000).toFixed(1)} µs`;
}

async function main() {
    const opts = parseArgs(process.argv.slice(2));
    const selected = opts.only
        ? SCENARIOS.filter((s) => opts.only.has(s.name))
        : SCENARIOS;

    const tStart = performance.now();
    const results = await runWithOptionalProfile(
        () => selected.map((sc) => runScenario(sc, opts)),
        opts.profile,
    );
    const totalMs = performance.now() - tStart;

    let baseline = null;
    let digestMismatches = [];
    if (opts.compare) {
        baseline = JSON.parse(fs.readFileSync(opts.compare, "utf8"));
        const baseMap = new Map(baseline.results.map((r) => [r.name, r]));
        for (const r of results) {
            const b = baseMap.get(r.name);
            if (!b) continue;
            if (b.digest !== r.digest) {
                digestMismatches.push({
                    name: r.name,
                    expected: b.digest,
                    actual: r.digest,
                });
            }
            r.baselineMs = b.medianMs;
            r.deltaPct = ((r.medianMs - b.medianMs) / b.medianMs) * 100;
            r.speedup = b.medianMs / r.medianMs;
        }
    }

    const payload = {
        nodeVersion: process.version,
        timestamp: new Date().toISOString(),
        totalMs,
        results,
        digestMismatches,
    };

    if (opts.saveBaseline) {
        fs.writeFileSync(opts.saveBaseline, JSON.stringify(payload, null, 2));
    }

    if (opts.json) {
        console.log(JSON.stringify(payload, null, 2));
    } else {
        const pad = (s, n) => String(s).padEnd(n);
        const rpad = (s, n) => String(s).padStart(n);
        console.log(
            `Metamodel benchmark (Node ${process.version}, total ${(totalMs / 1000).toFixed(2)}s)`,
        );
        console.log("");
        const header = opts.compare
            ? `${pad("Scenario", 36)} ${rpad("Baseline", 11)} ${rpad("Current", 11)} ${rpad("Delta", 9)} ${rpad("Speedup", 8)} ${rpad("IQR", 10)}  Digest`
            : `${pad("Scenario", 36)} ${rpad("Median", 11)} ${rpad("IQR", 10)} ${rpad("Min", 11)}  Digest`;
        console.log(header);
        console.log("-".repeat(header.length + 14));
        for (const r of results) {
            if (opts.compare && r.baselineMs !== undefined) {
                const sign = r.deltaPct > 0 ? "+" : "";
                const ok = r.digest === baseline.results.find((b) => b.name === r.name)?.digest ? "OK" : "MISMATCH!";
                console.log(
                    `${pad(r.name, 36)} ${rpad(formatMs(r.baselineMs), 11)} ${rpad(formatMs(r.medianMs), 11)} ${rpad(`${sign}${r.deltaPct.toFixed(1)}%`, 9)} ${rpad(`${r.speedup.toFixed(2)}x`, 8)} ${rpad(formatMs(r.iqrMs), 10)}  ${ok}`,
                );
            } else {
                const heap =
                    r.heapDeltaKB !== null
                        ? `  heap:${r.heapDeltaKB.toFixed(1)}KB`
                        : "";
                console.log(
                    `${pad(r.name, 36)} ${rpad(formatMs(r.medianMs), 11)} ${rpad(formatMs(r.iqrMs), 10)} ${rpad(formatMs(r.minMs), 11)}  ${r.digest}${heap}`,
                );
            }
        }
        if (opts.profile) {
            console.log(`\nCPU profile written to ${opts.profile}`);
        }
        if (opts.saveBaseline) {
            console.log(`Baseline written to ${opts.saveBaseline}`);
        }
    }

    if (digestMismatches.length > 0) {
        console.error(
            "\nEQUIVALENCE CHECK FAILED — output digests changed:",
            digestMismatches,
        );
        process.exit(1);
    }
}

main();
