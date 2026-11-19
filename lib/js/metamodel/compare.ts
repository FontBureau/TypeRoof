import {
    _BaseModel,
    _BaseSimpleModel,
    _BaseContainerModel,
    FreezableMap,
} from "./base-model.ts";
import { _AbstractStructModel } from "./struct-model.ts";
import { _AbstractListModel } from "./list-model.ts";
import { _AbstractOrderedMapModel } from "./ordered-map-model.ts";
import { _AbstractDynamicStructModel } from "./dynamic-struct-model.ts";
import { ForeignKey } from "./foreign-key.ts";
import { Path } from "./path.ts";
import { getEntry, getAllPathsAndValues } from "./accessors.ts";

// States need comparison, state.eq(otherState).
// Also, it would be very nice if state were immutable, thus:
//          state.setSomeValue() => aNewState;
// we would be recreating state a lot though as this would have to change application state.
// but we would move parallell/sibling states that did not change to the new object.
// and checkiing is always done on initialization.
//
//    No: this.value = ...
//    But: that = this.set(value);
// that === this === true === no change???
// It's interesting. but is it overkill?
// is it a big effort to teach the Model how to update itself?
// can a visitor do so?

//Allright: TODO:
//
// change multiple values
//      transaction like behavior is actually super easy when we do the
//      immutable/copy on write thing:
//          * get the state
//          * transform as much as you like
//          * set the state to the application.
//
// Inherent coherenceFunctions!!!
//
// produce changed paths in a comparison(oldState, newState)
//          NOTE: in arrays/maps add/delete operation could be tracked
//                not sure we need this though, maybe just acknowledge that
//                the thing has changed???
//                especially for deletions, as for additons we can just
//                output the new path.
//                BTW: size/length could be treated as a change indicator
//                      so the ui knows wherther to rebuild a list rather
//                      than to update it?
//
// hmm for simple types and structs everything is always changed
// maps can also have added/deleted
// arrays can have added/deleted but also moves, when the element is still
// in the array but has another index.

class CompareStatus {
    declare readonly name: string;
    constructor(name: string) {
        this.name = name;
        Object.freeze(this);
    }
    toString(): string {
        return `[compare ${this.name}]`;
    }
}
export const COMPARE_STATUSES: Readonly<
    Record<
        "EQUALS" | "CHANGED" | "NEW" | "DELETED" | "MOVED" | "LIST_NEW_ORDER",
        CompareStatus
    >
> = Object.freeze(
    Object.fromEntries(
        ["EQUALS", "CHANGED", "NEW", "DELETED", "MOVED", "LIST_NEW_ORDER"].map(
            (name) => [name, new CompareStatus(name)],
        ),
    ),
) as Record<
    "EQUALS" | "CHANGED" | "NEW" | "DELETED" | "MOVED" | "LIST_NEW_ORDER",
    CompareStatus
>;

type NewOrderData = readonly (readonly [CompareStatus, ...number[]])[];
type CompareResultEntry = [CompareStatus, NewOrderData | null, ...string[]];
type ComparisonEntry = [CompareStatus, NewOrderData | null, Path];

const { EQUALS, CHANGED, NEW, DELETED, MOVED, LIST_NEW_ORDER } =
    COMPARE_STATUSES;
const EXPECTED_CHANGED_MAP_STATUSES = new Set<CompareStatus>([
    CHANGED,
    NEW,
    MOVED,
    EQUALS,
    DELETED,
]);
const SKIP_CHANGED_MAP_STATUSES = new Set<CompareStatus>([LIST_NEW_ORDER]);

function _validateCompareArgs(
    oldState: _BaseModel,
    newState: _BaseModel,
): void {
    if (!(oldState instanceof _BaseModel) || !(newState instanceof _BaseModel))
        throw new Error(
            `TYPE ERROR oldState ${oldState} and ` +
                `newState ${newState} must be instances of _BaseModel.`,
        );

    if (oldState.isDraft || newState.isDraft)
        throw new Error(
            `TYPE ERROR oldState ${oldState} and ` +
                `newState ${newState} must not be drafts.`,
        );
}

/**
 * Stack-based tree diff that emits `(status, data, pathPartsSlice, newEntry)`
 * via a callback, avoiding O(depth²) array-spread allocations and nested
 * generator frames while keeping the exact traversal order of `rawCompare`.
 */
function _walkCompare(
    oldState: _BaseModel,
    newState: _BaseModel,
    pathStack: string[],
    emit: (
        status: CompareStatus,
        data: NewOrderData | null,
        pathStack: string[],
        newEntry: _BaseModel | null,
    ) => void,
): void {
    _validateCompareArgs(oldState, newState);

    if (oldState === newState) {
        emit(EQUALS, null, pathStack, newState);
        return;
    }

    if (oldState.constructor !== newState.constructor) {
        emit(CHANGED, null, pathStack, newState);
        return;
    }

    if (
        oldState instanceof _AbstractDynamicStructModel &&
        oldState.WrappedType !==
            (newState as _AbstractDynamicStructModel).WrappedType
    ) {
        emit(NEW, null, pathStack, newState);
        return;
    }

    emit(CHANGED, null, pathStack, newState);

    if (oldState instanceof _BaseSimpleModel) return;

    if (
        oldState instanceof _AbstractStructModel ||
        oldState instanceof _AbstractDynamicStructModel
    ) {
        const newContainer = newState as
            | _AbstractStructModel
            | _AbstractDynamicStructModel;
        const oldStruct =
            oldState instanceof _AbstractDynamicStructModel
                ? oldState.hasWrapped
                    ? (oldState.wrapped as _AbstractStructModel)
                    : null
                : oldState;
        const newStruct =
            newContainer instanceof _AbstractDynamicStructModel
                ? newContainer.hasWrapped
                    ? (newContainer.wrapped as _AbstractStructModel)
                    : null
                : newContainer;
        if (oldStruct !== null && newStruct !== null) {
            const ctor = oldStruct.constructor as typeof _AbstractStructModel;
            const allKeys = ctor._allKeys;
            const ownCount = ctor._ownKeys.length;
            const oldMap = oldStruct._value;
            const newMap = newStruct._value;
            for (let i = 0; i < allKeys.length; i++) {
                const key = allKeys[i]!;
                const oldEntry =
                    i < ownCount
                        ? oldMap.get(key)!
                        : (oldStruct.get(key) as _BaseModel);
                const newEntry =
                    i < ownCount
                        ? newMap.get(key)!
                        : (newStruct.get(key) as _BaseModel);
                const oldIsNull = (oldEntry as unknown) === ForeignKey.NULL,
                    newIsNull = (newEntry as unknown) === ForeignKey.NULL;
                pathStack.push(key);
                if (oldIsNull && !newIsNull) {
                    emit(NEW, null, pathStack, newEntry);
                } else if (!oldIsNull && newIsNull) {
                    emit(DELETED, null, pathStack, null);
                } else if (oldIsNull && newIsNull) {
                    emit(EQUALS, null, pathStack, null);
                } else if (oldEntry === newEntry) {
                    emit(EQUALS, null, pathStack, newEntry);
                } else {
                    _walkCompare(oldEntry, newEntry, pathStack, emit);
                }
                pathStack.pop();
            }
        }
        return;
    }

    if (oldState instanceof _AbstractListModel) {
        const newList = newState as _AbstractListModel;
        const oldValues = oldState.value;
        const newValues = newList.value;
        const oldLen = oldValues.length;
        const newLen = newValues.length;
        const newOrder: [CompareStatus, ...number[]][] = new Array(newLen);

        for (let i = 0; i < newLen; i++) {
            const newEntry = newValues[i]!;
            if (i < oldLen && oldValues[i] === newEntry) {
                newOrder[i] = [EQUALS];
            } else {
                newOrder[i] = i >= oldLen ? [NEW] : [CHANGED];
            }
        }
        Object.freeze(newOrder);
        emit(LIST_NEW_ORDER, newOrder, pathStack, newState);

        for (let i = 0; i < newLen; i++) {
            const status = newOrder[i]![0];
            const key = String(i);
            pathStack.push(key);
            if (status === EQUALS || status === MOVED || status === NEW) {
                emit(
                    status,
                    null,
                    pathStack,
                    status === NEW ? newValues[i]! : newValues[i]!,
                );
            } else if (status === CHANGED) {
                _walkCompare(oldValues[i]!, newValues[i]!, pathStack, emit);
            } else {
                pathStack.pop();
                throw new Error(`Don't know how to handle status ${status}`);
            }
            pathStack.pop();
        }
        return;
    }

    if (oldState instanceof _AbstractOrderedMapModel) {
        const newMap = newState as _AbstractOrderedMapModel;
        const oldEntries = oldState._value;
        const newEntries = newMap._value;
        const oldKeys = oldState._keys;
        const newKeys = newMap._keys;
        for (let i = 0; i < oldEntries.length; i++) {
            const key = oldEntries[i]![0];
            if (!newKeys.has(key)) {
                pathStack.push(key);
                emit(DELETED, null, pathStack, null);
                pathStack.pop();
            }
        }
        for (let i = 0; i < newEntries.length; i++) {
            const entry = newEntries[i]!;
            const key = entry[0];
            const newEntry = entry[1];
            pathStack.push(key);
            const oldIdx = oldKeys.get(key);
            if (oldIdx === undefined) {
                emit(NEW, null, pathStack, newEntry);
            } else {
                const oldEntry = oldEntries[oldIdx]![1];
                if (oldEntry === newEntry) {
                    emit(EQUALS, null, pathStack, newEntry);
                } else {
                    _walkCompare(oldEntry, newEntry, pathStack, emit);
                }
            }
            pathStack.pop();
        }
        return;
    }

    throw new Error(`VALUE ERROR Don't know how to compare ${oldState}`);
}

export function* rawCompare(
    oldState: _BaseModel,
    newState: _BaseModel,
): Generator<CompareResultEntry> {
    const entries: CompareResultEntry[] = [];
    _walkCompare(oldState, newState, [], (status, data, pathStack) => {
        entries.push([status, data, ...pathStack]);
    });
    yield* entries;
}

export function* compare(
    oldState: _BaseModel,
    newState: _BaseModel,
): Generator<ComparisonEntry> {
    const entries: ComparisonEntry[] = [];
    _walkCompare(oldState, newState, [], (status, data, pathStack) => {
        entries.push([status, data, Path.fromCleanParts(Path.ROOT, pathStack)]);
    });
    yield* entries;
}

export class StateComparison {
    static COMPARE_STATUSES = COMPARE_STATUSES;

    declare readonly oldState: _BaseModel | null;
    declare readonly newState: _BaseModel;
    declare readonly compareResult: readonly ComparisonEntry[];
    declare private _compareEntryValues: readonly (_BaseModel | null)[] | null;
    declare private _compareDetailsMap: FreezableMap<
        string,
        Map<CompareStatus, unknown>
    > | null;
    declare private _rootChangedMap: FreezableMap<string, _BaseModel> | null;

    constructor(oldState: _BaseModel | null, newState: _BaseModel) {
        Object.defineProperties(this, {
            oldState: {
                value: oldState,
                enumerable: true,
            },
            newState: {
                value: newState,
                enumerable: true,
            },
        });

        this._compareEntryValues = null;
        if (oldState !== null) {
            const compareResult: ComparisonEntry[] = [];
            const entryValues: (_BaseModel | null)[] = [];
            _walkCompare(
                oldState,
                newState,
                [],
                (status, data, pathStack, newEntry) => {
                    const path = Path.fromCleanParts(Path.ROOT, pathStack);
                    compareResult.push([status, data, path]);
                    entryValues.push(newEntry);
                },
            );
            Object.defineProperty(this, "compareResult", {
                value: Object.freeze(compareResult),
                enumerable: true,
            });
            this._compareEntryValues = entryValues;
        }

        this._compareDetailsMap = null;
        this._rootChangedMap = null;
    }
    static createInitial(
        newState: _BaseModel,
        dependencies: Map<string, string> | null = null,
        anchoring: string = Path.ROOT /* null || Path.ROOT || Path.RELATIVE */,
    ): InitialStateComparison {
        return new InitialStateComparison(newState, dependencies, anchoring);
    }

    map<T>(fn: (entry: ComparisonEntry) => T): T[] {
        return this.compareResult.map(fn);
    }
    *[Symbol.iterator]() {
        yield* this.compareResult;
    }
    toLog() {
        console.log(`>>> ${this.constructor.name}.toLog ...`);
        for (const [status, data, path] of this) {
            if (status === COMPARE_STATUSES.LIST_NEW_ORDER) {
                console.log(`    ${status}: ${path} ;;`);
                for (const [i, [st, ...val]] of data!.entries())
                    console.log(`        #${i} ${st} data:`, ...val, ";;");
            } else
                console.log(
                    `    ${status}: ${path}${data !== null ? " (data: " + data + ")" : ""} ;;`,
                );
        }
        console.log(`<<< ${this.constructor.name}.toLog DONE!`);
    }
    getDetaislMap() {
        // could be cached!
        if (this._compareDetailsMap !== null) return this._compareDetailsMap;

        const compareDetailsMap = new FreezableMap<
            string,
            Map<CompareStatus, unknown>
        >();
        const compareResult = this.compareResult;
        for (let i = 0; i < compareResult.length; i++) {
            const entry = compareResult[i]!;
            const path = entry[2].toString();
            let statusMap = compareDetailsMap.get(path);
            if (statusMap === undefined) {
                statusMap = new Map();
                Map.prototype.set.call(compareDetailsMap, path, statusMap);
            }
            statusMap.set(entry[0], entry[1]);
        }
        Object.defineProperty(this, "_compareDetailsMap", {
            value: Object.freeze(compareDetailsMap),
        });
        return this._compareDetailsMap;
    }
    _getRootChangedMap() {
        // COMPARE_STATUSES:
        // EQUALS CHANGED NEW DELETED MOVED LIST_NEW_ORDER
        const changedMap = new FreezableMap<string, _BaseModel>();
        const entryValues = this._compareEntryValues;
        if (entryValues !== null) {
            // Fast path: reuse the newEntry references already captured
            // during _walkCompare / InitialStateComparison instead of
            // re-walking the state tree from root via getEntry().
            const compareResult = this.compareResult;
            for (let i = 0; i < compareResult.length; i++) {
                const entryTuple = compareResult[i]!;
                const status = entryTuple[0];
                if (
                    status === EQUALS ||
                    status === DELETED ||
                    status === LIST_NEW_ORDER
                )
                    continue;
                if (status !== CHANGED && status !== NEW && status !== MOVED)
                    throw new Error(
                        `NOT IMPLEMENTED don't know how to handle ${status} #${entryTuple[2].toString()}`,
                    );
                const path = entryTuple[2].toString();
                if (changedMap.has(path)) continue;
                const captured = entryValues[i];
                Map.prototype.set.call(
                    changedMap,
                    path,
                    captured !== null && captured !== undefined
                        ? captured
                        : getEntry(this.newState, path),
                );
            }
            return changedMap;
        }
        // Fallback if a subclass overrides compareResult without populating
        // _compareEntryValues.
        for (const [status /* data */, , pathInstance] of this) {
            const path = pathInstance.toString();
            if (SKIP_CHANGED_MAP_STATUSES.has(status)) continue;
            else if (!EXPECTED_CHANGED_MAP_STATUSES.has(status))
                throw new Error(
                    `NOT IMPLEMENTED don't know how to handle ${status} #${path}`,
                );
            else if (status === EQUALS || status === DELETED) continue;
            if (changedMap.has(path)) continue;
            const entry = getEntry(this.newState, path);
            changedMap.set(path, entry);
        }
        return changedMap;
    }
    getChangedMap(
        dependenciesMap: Map<string, string> | null = null,
        toLocal: boolean = true,
    ): FreezableMap<string, _BaseModel> {
        if (this._rootChangedMap === null)
            Object.defineProperty(this, "_rootChangedMap", {
                value: Object.freeze(this._getRootChangedMap()),
            });
        if (dependenciesMap === null) return this._rootChangedMap!;
        const filteredChangedMap = new FreezableMap<string, _BaseModel>();
        const rootChangedMap = this._rootChangedMap!;
        for (const [rootPath, localPath] of dependenciesMap.entries()) {
            const entry = rootChangedMap.get(rootPath);
            if (entry === undefined && !rootChangedMap.has(rootPath)) continue;
            Map.prototype.set.call(
                filteredChangedMap,
                toLocal ? localPath : rootPath,
                entry as _BaseModel,
            );
        }
        return Object.freeze(filteredChangedMap) as FreezableMap<
            string,
            _BaseModel
        >;
    }

    get isInitial() {
        return false;
    }
    protected _setCompareEntryValues(
        entries: readonly (_BaseModel | null)[],
    ): void {
        this._compareEntryValues = entries;
    }
}

function _walkAllPathsAndValues(
    state: _BaseModel,
    anchoring: string | null,
    pathStack: string[],
    prefix: string,
    compareResultEntries: ComparisonEntry[],
    entryValues: (_BaseModel | null)[],
): void {
    const sep = Path.SEPARATOR;
    if (
        state instanceof _AbstractStructModel ||
        state instanceof _AbstractDynamicStructModel
    ) {
        const struct =
            state instanceof _AbstractDynamicStructModel
                ? state.hasWrapped
                    ? (state.wrapped as _AbstractStructModel)
                    : null
                : state;
        if (struct !== null) {
            const ctor = struct.constructor as typeof _AbstractStructModel;
            const allKeys = ctor._allKeys;
            const ownCount = ctor._ownKeys.length;
            const valueMap = struct._value;
            for (let i = 0; i < allKeys.length; i++) {
                const key = allKeys[i]!;
                const entry =
                    i < ownCount
                        ? valueMap.get(key)!
                        : (struct.get(key) as _BaseModel);
                pathStack.push(key);
                _walkAllPathsAndValues(
                    entry,
                    anchoring,
                    pathStack,
                    prefix === ""
                        ? anchoring === sep
                            ? sep + key
                            : anchoring === null
                              ? key
                              : anchoring + sep + key
                        : prefix + sep + key,
                    compareResultEntries,
                    entryValues,
                );
                pathStack.pop();
            }
        }
    } else if (state instanceof _AbstractListModel) {
        const values = state._value;
        for (let i = 0; i < values.length; i++) {
            const key = String(i);
            pathStack.push(key);
            _walkAllPathsAndValues(
                values[i]!,
                anchoring,
                pathStack,
                prefix === ""
                    ? anchoring === sep
                        ? sep + key
                        : anchoring === null
                          ? key
                          : anchoring + sep + key
                    : prefix + sep + key,
                compareResultEntries,
                entryValues,
            );
            pathStack.pop();
        }
    } else if (state instanceof _AbstractOrderedMapModel) {
        const entries = state._value;
        for (let i = 0; i < entries.length; i++) {
            const entry = entries[i]!;
            const key = entry[0];
            pathStack.push(key);
            _walkAllPathsAndValues(
                entry[1],
                anchoring,
                pathStack,
                prefix === ""
                    ? anchoring === sep
                        ? sep + key
                        : anchoring === null
                          ? key
                          : anchoring + sep + key
                    : prefix + sep + key,
                compareResultEntries,
                entryValues,
            );
            pathStack.pop();
        }
    } else if (state instanceof _BaseContainerModel) {
        for (const [key, entry] of state.allEntries()) {
            pathStack.push(key);
            _walkAllPathsAndValues(
                entry,
                anchoring,
                pathStack,
                prefix === ""
                    ? anchoring === sep
                        ? sep + key
                        : anchoring === null
                          ? key
                          : anchoring + sep + key
                    : prefix + sep + key,
                compareResultEntries,
                entryValues,
            );
            pathStack.pop();
        }
    } else {
        const pathInstance = Path.fromCleanParts(
            anchoring,
            pathStack,
            pathStack.length === 0 ? undefined : prefix,
        );
        compareResultEntries.push([
            NEW,
            undefined as unknown as null,
            pathInstance,
        ]);
        entryValues.push(state);
    }
}

// Not exported, accessed via StateComparison.createInitial(...)
class InitialStateComparison extends StateComparison {
    constructor(
        newState: _BaseModel,
        dependencies: Map<string, string> | null = null,
        anchoring: string = Path.ROOT /* null || Path.ROOT || Path.RELATIVE */,
    ) {
        super(null, newState);
        const compareResultEntries: ComparisonEntry[] = [];
        const entryValues: (_BaseModel | null)[] = [];
        if (dependencies === null) {
            _walkAllPathsAndValues(
                newState,
                anchoring,
                [],
                "",
                compareResultEntries,
                entryValues,
            );
        } else {
            for (const depKey of dependencies.keys()) {
                const pathInstance = Path.fromString(depKey);
                const resolved = getEntry(newState, pathInstance, null);
                if (resolved === null) {
                    console.warn(
                        `InitialStateComparison: skipping dependency ` +
                            `path, can't be resolved in newState: ${pathInstance.toString()}`,
                    );
                    continue;
                }
                compareResultEntries.push([
                    NEW,
                    undefined as unknown as null,
                    pathInstance,
                ]);
                entryValues.push(resolved as _BaseModel);
            }
        }

        Object.defineProperty(this, "compareResult", {
            value: Object.freeze(compareResultEntries),
            enumerable: true,
        });
        this._setCompareEntryValues(entryValues);
    }

    _getPathsFromState(
        state: _BaseModel,
        anchoring: string | null = null,
    ): Path[] {
        const paths = [];
        for (const [, /*value*/ ...parts] of getAllPathsAndValues(state)) {
            const path = Path.fromCleanParts(anchoring, parts);
            paths.push(path);
        }
        return paths;
    }

    get isInitial() {
        return true;
    }
}
