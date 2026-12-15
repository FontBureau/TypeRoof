import {
    _BaseModel,
    _BaseSimpleModel,
    _BaseContainerModel,
    OLD_STATE,
    _IS_DRAFT_MARKER,
    _DEFERRED_DEPENDENCIES,
    SERIALIZE_OPTIONS,
    SERIALIZE,
    DESERIALIZE,
    immutableWriteError,
    _serializeContainer,
    type DependenciesMap,
    type ResourceRequirement,
    type SerializationOptions,
    type SerializationResult,
    type TSerializedInput,
} from "./base-model.ts";
import {
    _NOTDEF,
    objectEntriesAreEqual,
    collectDependencies,
    unwrapPotentialWriteProxy,
} from "./util.ts";
import {
    _PotentialWriteProxy,
    _HAS_DRAFT_FOR_PROXY,
    _HAS_DRAFT_FOR_OLD_STATE_KEY,
    _GET_DRAFT_FOR_PROXY,
    _GET_DRAFT_FOR_OLD_STATE_KEY,
    _OLD_TO_NEW_SLOT,
} from "./potential-write-proxy.ts";
import { _PRIMARY_SERIALIZED_VALUE } from "./serialization.ts";
import { ForeignKey } from "./foreign-key.ts";

// list/array type
// items are accessed by index
// has a size/length
// I'd prefer to have a single type for all items, that way,
// we can't have undefined entries, however, a type could be
// of the form TypeOrEmpty...
// MultipleTargets ...!
type OldToNewSlot = [number, unknown][]; // [oldIndex, proxy | null]

export class _AbstractListModel extends _BaseContainerModel {
    static Model: typeof _BaseModel;

    declare _value: _BaseModel[];
    declare _dependencies: Readonly<DependenciesMap> | null;
    declare [_OLD_TO_NEW_SLOT]: OldToNewSlot;
    declare _proxyToSlot: Map<unknown, [number, unknown]> | null;
    declare [_PRIMARY_SERIALIZED_VALUE]:
        | [TSerializedInput, SerializationOptions]
        | null;

    override get dependencies(): Readonly<DependenciesMap> {
        if (this._dependencies !== null) return this._dependencies;
        if (this[OLD_STATE] === null)
            throw new Error("Primal State has no dependencies yet!");
        // In draft-mode, this[OLD_STATE] has the dependencies.
        return this[OLD_STATE]!.dependencies as Readonly<DependenciesMap>;
    }

    static get dependencies() {
        return this.Model.dependencies;
    }

    static createClass(className: string, Model: typeof _BaseModel) {
        // this way name will naturally become class.name.
        const result = {
            [className]: class extends this {
                static Model = Model;
            },
        };
        // Can't override class.Model anymore, would be possible w/o the freeze.
        Object.freeze(result[className]);
        return result[className];
    }

    constructor(
        oldState: _AbstractListModel | null = null,
        dependencies:
            | DependenciesMap
            | typeof _DEFERRED_DEPENDENCIES
            | null = null,
        serializedValue: TSerializedInput | null = null,
        serializeOptions: SerializationOptions = SERIALIZE_OPTIONS,
    ) {
        if (oldState === null && dependencies === null)
            throw new Error(
                `TYPE ERROR either oldState or dependencies are required.`,
            );
        if (oldState !== null && dependencies !== null)
            // The problem is that metamorphose may return OLD_STATE but
            // as a constructor that is invoked with the `new` keyword,
            // a new object must be returned.
            throw new Error(
                `TYPE ERROR can't constuct with both oldState and dependencies`,
            );

        if (oldState && (oldState as _AbstractListModel).isDraft)
            throw new Error(
                `LIFECYCLE ERROR ` +
                    `oldState ${oldState} is draft but must be immutable.`,
            );
        super(oldState as _BaseModel | null);

        const oldStateTyped = this[
            OLD_STATE
        ] as unknown as _AbstractListModel | null;
        const oldLen = oldStateTyped !== null ? oldStateTyped._value.length : 0;

        // Start with an empty this._value for quick not-changed comparison.
        this._value = new Array(oldLen);
        this._dependencies = null;
        // Keep track of proxies and OLD_STATE original indexes in a
        // shadow of this._value that is kept in sync with value!
        // Entries may get replaced by set or moved/removed by splice.
        const slots: OldToNewSlot = new Array(oldLen);
        for (let i = 0; i < oldLen; i++) {
            slots[i] = [i, null /*proxy*/];
        }
        this[_OLD_TO_NEW_SLOT] = slots;
        this._proxyToSlot = null;
        this[_PRIMARY_SERIALIZED_VALUE] =
            dependencies !== null && serializedValue !== null
                ? [serializedValue, serializeOptions]
                : null;

        // Create an immutable primal state if OLD_STATE is null:
        if (dependencies !== null) {
            // Must return a new object (when called with `new`).
            // only works when there was no OLD_STATE
            if (dependencies !== _DEFERRED_DEPENDENCIES)
                return this.metamorphose(
                    dependencies as DependenciesMap,
                ) as this;
        }
    }

    *#_metamorphoseGen(
        dependencies: DependenciesMap = {},
    ): Generator<ResourceRequirement, this, unknown> {
        const ctor = this.constructor as typeof _AbstractListModel;
        //CAUTION: `this` is the object not the class.
        //
        // All the following runs, to change deep down a single axis location value.
        //        It is very important to make this as lightweight as possible.
        //        At the same time, it is important that the change bubbles
        //        through the whole structure.

        // Allow case without or with incomplete dependencies argument,
        // will re-use this[OLD_STATE].dependencies.
        // Fails in the if dependencies are missing.
        const dependenciesData = collectDependencies(
            ctor.dependencies,
            dependencies,
            this[OLD_STATE]?.dependencies,
        );

        // Required for comparison between OLD_STATE and this.
        // These are the names and values of the dependencies of the class.
        // We need to compare these to see if a change of the object is required.
        //
        // It's interesting, I'm not sure we need to do this comparision
        // in here! We may not even have to keep reccord of these, as the
        // children will do. If there are no children, this will not actually
        // have dependencies, if there are children, the children will report...
        //
        // There's a case: when in draft, to create a child for insertion
        // it's good to have the dependencies for the constructor. They can
        // be taken from [OLD_STATE] basically and be used directly.
        //
        // myOldList // maybe like myDraftList[OLD_STATE] or from the app state
        // newEntry = myOldList.Model.createPrimalState(myOldList.dependencies)
        // or
        // newEntry = new myOldList.Model(null, myOldList.dependencies);

        this._dependencies = Object.freeze(dependenciesData);

        if (this[_PRIMARY_SERIALIZED_VALUE] !== null) {
            const [serializedValues, serializeOptions] =
                this[_PRIMARY_SERIALIZED_VALUE];
            this[_PRIMARY_SERIALIZED_VALUE] = null;
            const src = serializedValues as unknown[];
            const srcLen = src.length;
            const childItems = new Array<_BaseModel>(srcLen);
            const isSyncSimple =
                (ctor.Model as unknown as { _isSyncSimpleModel?: boolean })
                    ._isSyncSimpleModel === true;
            const deps = this.dependencies;
            for (let i = 0; i < srcLen; i++) {
                const serializedValue = src[i];
                childItems[i] = isSyncSimple
                    ? (
                          ctor.Model as unknown as typeof _BaseSimpleModel
                      ).createPrimalState(
                          null,
                          serializedValue as TSerializedInput,
                          serializeOptions,
                      )
                    : yield* ctor.Model.createPrimalStateGen(
                          deps,
                          serializedValue,
                          serializeOptions,
                      );
            }
            this.push(...childItems);
        }

        const oldState = this[OLD_STATE] as _AbstractListModel | null;
        const dependenciesAreEqual =
            oldState !== null &&
            objectEntriesAreEqual(oldState.dependencies, this.dependencies);

        const values = this._value;
        const len = values.length;

        // shortcut
        if (dependenciesAreEqual && len === oldState!.size) {
            let hasOwnEntry = false;
            for (let i = 0; i < len; i++) {
                if (values[i] !== undefined) {
                    hasOwnEntry = true;
                    break;
                }
            }
            if (!hasOwnEntry) return oldState as unknown as this;
        }

        const slots = this[_OLD_TO_NEW_SLOT];
        const oldValues = oldState !== null ? oldState._value : null;
        const deps = this.dependencies;
        const hasDeps = ctor.dependencies.size > 0;
        const isSyncSimple =
            (ctor.Model as unknown as { _isSyncSimpleModel?: boolean })
                ._isSyncSimpleModel === true;
        for (let index = 0; index < len; index++) {
            let item = values[index];
            if (item === undefined && oldValues !== null) {
                item = oldValues[slots[index]![0]];
            }

            if (!(item instanceof ctor.Model))
                throw new Error(
                    `TYPE ERROR ${ctor.name} ` +
                        `expects ${ctor.Model.name} ` +
                        `wrong type in ${index} ("${item}" typeof ${typeof item}).`,
                );
            const immutable = item.isDraft
                ? isSyncSimple
                    ? item.metamorphose()
                    : yield* item.metamorphoseGen(deps)
                : hasDeps && !objectEntriesAreEqual(deps, item.dependencies)
                  ? yield* item.getDraft().metamorphoseGen(deps)
                  : item;
            values[index] = immutable;
        }
        // last stop to detect a no-change
        if (
            oldValues !== null &&
            dependenciesAreEqual &&
            len === oldValues.length
        ) {
            let allSame = true;
            for (let index = 0; index < len; index++) {
                if (values[index] !== oldValues[index]) {
                    allSame = false;
                    break;
                }
            }
            if (allSame) return oldState as unknown as this;
        }
        return this;
    }

    #_lockAndFreeze() {
        this[OLD_STATE] = null;
        this[_OLD_TO_NEW_SLOT] = null!;
        this._proxyToSlot = null;
        this[_IS_DRAFT_MARKER] = false;
        Object.freeze(this._value);
        Object.freeze(this);
    }

    #_metamorphoseCleanUp() {
        this._dependencies = null;
    }

    *metamorphoseGen(
        dependencies: DependenciesMap = {},
    ): Generator<ResourceRequirement, this, unknown> {
        if (!this.isDraft)
            throw new Error(
                `LIFECYCLE ERROR ${this} must be in draft mode to metamorphose.`,
            );
        let result: this = undefined!;
        try {
            result = yield* this.#_metamorphoseGen(dependencies);
        } finally {
            if (result === this) {
                // This metamorphosed into a new state!
                this.#_lockAndFreeze();
            } else {
                // on error or if(result === this[OLD_STATE]) {
                // reset metamorphose residues so that this draft could
                // be metamorphosed again (it happens, see the commit).
                this.#_metamorphoseCleanUp();
            }
        }
        return result;
    }

    get value(): _BaseModel[] {
        if (this.isDraft)
            throw new Error(
                `LIFECYCLE ERROR ${this} will only return this.value when immutable/not a draft..`,
            );
        return this._value;
    }

    get length(): number {
        return this._value.length;
    }

    get size(): number {
        return this._value.length;
    }

    hasOwn(key: string): boolean {
        const [index /*message*/] = this.keyToIndex(key);
        return index !== null;
    }

    ownKeys(): string[] {
        const len = this._value.length;
        const keys = new Array<string>(len);
        for (let i = 0; i < len; i++) keys[i] = String(i);
        return keys;
    }

    *[Symbol.iterator](): Generator<[string, _BaseModel], void, unknown> {
        const len = this._value.length;
        if (!this.isDraft && !_PotentialWriteProxy.isProxy(this)) {
            for (let i = 0; i < len; i++) yield [String(i), this._value[i]!];
            return;
        }
        for (let i = 0; i < len; i++) {
            const key = String(i);
            yield [key, this.get(key)];
        }
    }

    _findSlotIndexByProxy(proxy: unknown): number {
        if (this._proxyToSlot === null) return -1;
        const slot = this._proxyToSlot.get(proxy);
        if (slot === undefined) return -1;
        const slots = this[_OLD_TO_NEW_SLOT];
        const origIdx = slot[0];
        if (origIdx >= 0 && origIdx < slots.length && slots[origIdx] === slot)
            return origIdx;
        return slots.indexOf(slot);
    }

    _findSlotIndexByOldIndex(oldIndex: number): number {
        const slots = this[_OLD_TO_NEW_SLOT];
        if (
            oldIndex >= 0 &&
            oldIndex < slots.length &&
            slots[oldIndex]![0] === oldIndex
        )
            return oldIndex;
        for (let i = 0; i < slots.length; i++) {
            if (slots[i]![0] === oldIndex) return i;
        }
        return -1;
    }

    /**
     * hasDraftFor and getDraftFor are likely only a required interfaces
     * for _BaseContainerModel.
     */
    [_HAS_DRAFT_FOR_PROXY](proxy: unknown): boolean {
        if (!this.isDraft) return false;
        const index = this._findSlotIndexByProxy(proxy);
        if (index === -1) return false;
        const item = this._value[index];
        return item !== undefined && item.isDraft;
    }
    [_HAS_DRAFT_FOR_OLD_STATE_KEY](oldKey: string): boolean {
        if (!this.isDraft) return false;
        const oldState = this[OLD_STATE] as _AbstractListModel;
        const [oldIndex, message] = oldState.keyToIndex(oldKey);
        if (oldIndex === null) throw new Error(message as string);
        const index = this._findSlotIndexByOldIndex(oldIndex);
        if (index === -1) return false;
        const item = this._value[index];
        return item !== undefined && item.isDraft;
    }

    [_GET_DRAFT_FOR_OLD_STATE_KEY](oldKey: string): _BaseModel | false {
        if (!this.isDraft)
            throw immutableWriteError(
                new Error(
                    `IMMUTABLE WRITE ATTEMPT ` +
                        `${this}[_GET_DRAFT_FOR_OLD_STATE_KEY](${oldKey}) is immutable, not a draft.`,
                ),
            );
        const oldState = this[OLD_STATE] as _AbstractListModel;
        const [oldIndex, message] = oldState.keyToIndex(oldKey);
        if (oldIndex === null) throw new Error(message as string);
        const index = this._findSlotIndexByOldIndex(oldIndex);
        if (index === -1) return false;
        const item = this._value[index] ?? oldState._value[oldIndex]!;
        if (item.isDraft) return item;
        const draft = item.getDraft();
        this._value[index] = draft;
        return draft;
    }

    /**
     * Raises KeyError if key is not available.
     * Raises ImmutableWriteError if this is not a draft.
     * Returns False, if draft is not natively created by this function
     * i.e. set from the outside.
     * Returns a draft for key otherwise.
     * this is likely only for _BaseContainerModel
     */
    [_GET_DRAFT_FOR_PROXY](proxy: unknown): _BaseModel | false {
        if (!this.isDraft)
            throw immutableWriteError(
                new Error(
                    `IMMUTABLE WRITE ATTEMPT ` +
                        `${this} is immutable, not a draft in [_GET_DRAFT_FOR_PROXY].`,
                ),
            );
        const index = this._findSlotIndexByProxy(proxy);
        if (index === -1) return false;
        let item = this._value[index];
        if (item === undefined) {
            const oldIndex = this[_OLD_TO_NEW_SLOT][index]![0];
            item = (this[OLD_STATE] as unknown as _AbstractListModel)._value[
                oldIndex
            ]!;
        }
        if (item.isDraft) return item;
        const draft = item.getDraft();
        this._value[index] = draft;
        return draft;
    }

    getDraftFor(
        key: string,
        defaultReturn: unknown = _NOTDEF,
    ): _BaseModel | false | unknown {
        const proxyOrDraft = this.get(key, defaultReturn);
        if (_PotentialWriteProxy.isProxy(proxyOrDraft))
            return this[_GET_DRAFT_FOR_PROXY](proxyOrDraft);
        return proxyOrDraft;
    }

    /**
     * Zero-based index of the array element to be returned, converted
     * to an integer. Negative index counts back from the end of the
     * array — if index < 0, index + array.length is accessed.
     */
    keyToIndex(
        key: string | number | symbol | undefined,
    ): [number, null] | [null, string] {
        if (key === ForeignKey.NULL)
            return [null, `KEY ERROR ForeignKey.NULL is not a key.`];
        if (key === undefined) return [null, `KEY ERROR key is undefined.`];
        const stringKey = key.toString();
        let index = parseInt(stringKey, 10);
        if (isNaN(index))
            return [null, `KEY ERROR can't parse "${stringKey}" as integer.`];
        if (index < 0) index = index + this._value.length;
        if (index < 0 || index >= this._value.length)
            return [
                null,
                `KEY ERROR NOT FOUND key "${stringKey}" is not an index (parseInt: ${index})` +
                    ` (index < 0 || index >= lenght ${this._value.length}). in ${this}`,
            ];
        return [index, null];
    }

    indexOfKey(key: string | number | symbol | undefined): number;
    indexOfKey<D>(
        key: string | number | symbol | undefined,
        defaultReturn: D,
    ): number | D;
    indexOfKey(
        key: string | number | symbol | undefined,
        defaultReturn: unknown = _NOTDEF,
    ) {
        const [index, message] = this.keyToIndex(key);
        if (index === null) {
            if (defaultReturn !== _NOTDEF) return defaultReturn;
            throw new Error(message);
        }
        return index;
    }

    indexOf(item: _BaseModel, fromIndex?: number): number {
        return this._value.indexOf(item, fromIndex);
    }

    get(key: string): _BaseModel;
    get<D>(key: string, defaultReturn: D): _BaseModel | D;
    get(key: string, defaultReturn: unknown = _NOTDEF) {
        let index: number;
        if (typeof key === "string" || typeof key === "number") {
            const parsed =
                typeof key === "number" ? Math.trunc(key) : parseInt(key, 10);
            if (!isNaN(parsed)) {
                const len = this._value.length;
                const resolved = parsed < 0 ? parsed + len : parsed;
                if (resolved >= 0 && resolved < len) {
                    index = resolved;
                } else {
                    if (defaultReturn !== _NOTDEF) return defaultReturn;
                    const [, message] = this.keyToIndex(key);
                    throw new Error(message!);
                }
            } else {
                if (defaultReturn !== _NOTDEF) return defaultReturn;
                const [, message] = this.keyToIndex(key);
                throw new Error(message!);
            }
        } else {
            const [resolved, message] = this.keyToIndex(key);
            if (resolved === null) {
                if (defaultReturn !== _NOTDEF) return defaultReturn;
                throw new Error(message);
            }
            index = resolved;
        }

        if (!this.isDraft) return this._value[index];

        // Can be a draft or immutable e.g. via set(index, element)
        let item = this._value[index];
        if (item === undefined) {
            // If there's no item in value[index] yet, oldIndex will exist.
            const slot = this[_OLD_TO_NEW_SLOT][index]!;
            if (slot[1] !== null) return slot[1] as _BaseModel;
            item = (this[OLD_STATE] as unknown as _AbstractListModel)._value[
                slot[0]
            ]!;
        }

        const proxyOrDraft = _PotentialWriteProxy.create(
            this as unknown as _BaseModel,
            item,
        ) as _BaseModel;
        if (_PotentialWriteProxy.isProxy(proxyOrDraft)) {
            const slot = this[_OLD_TO_NEW_SLOT][index]!;
            slot[1] = proxyOrDraft;
            if (this._proxyToSlot === null) this._proxyToSlot = new Map();
            this._proxyToSlot.set(proxyOrDraft, slot);
        }
        return proxyOrDraft;
    }

    // FIXME: thinking, if this has a child-type with dependencies,
    //        it should be possible to create a new 'blank'/default entry
    //        at that index as a draft and manipulate it, there's not really
    //        a use for a set function then.
    // Also, if a dependency changes, it will be interesting how to handle
    // that change in a list etc. will we try to keep state or basically reset
    // everything? I guess this will be an afterthought, after establishing a
    // general working model for dependency management. And maybe configurable
    // per case.
    // TODO: remove `set`
    //       add interface to createAt(key) => primal->draft
    //       only in draft mode
    set(key: string, entry: _BaseModel): void {
        const [index, message] = this.keyToIndex(key);
        if (index === null) throw new Error(message);
        this.splice(index, 1, entry);
    }

    push(...entries: _BaseModel[]): number {
        this.splice(Infinity, 0, ...entries);
        return this.length;
    }
    unshift(...entries: _BaseModel[]): number {
        this.splice(0, 0, ...entries);
        return this.length;
    }
    pop(): _BaseModel {
        return this.splice(-1, 1)[0]!;
    }
    shift(): _BaseModel {
        return this.splice(0, 1)[0]!;
    }
    delete(key: string): _BaseModel | undefined {
        const [index /* message*/] = this.keyToIndex(key);
        if (index === null) return;
        return this.splice(index, 1)[0];
    }
    // The Swiss Army Knive of array methods.
    splice(
        start: number,
        deleteCount: number,
        ...entries: _BaseModel[]
    ): _BaseModel[] {
        if (!this.isDraft)
            // FIXME: for the potential write proxy, it becomes very
            // interesting trying to write many entries.
            // Also interesting for that when trying to write no entries and just removing stuff.
            throw immutableWriteError(
                new Error(
                    `NOT DRAFT ERROR: ${this} can't call splice when not in draft phase.`,
                ),
            );

        const removed = this._value.splice(
                start,
                deleteCount,
                ...entries.map((entry) => unwrapPotentialWriteProxy(entry)),
            ),
            // Replaces [index, proxy] by empty arrays, disconnecting proxies
            oldToNewRemoved = this[_OLD_TO_NEW_SLOT].splice(
                start,
                deleteCount,
                ...new Array(entries.length)
                    .fill(null)
                    .map((): [number, unknown] => [-1, null]),
            );
        if (this._proxyToSlot !== null) {
            for (let i = 0; i < oldToNewRemoved.length; i++) {
                const p = oldToNewRemoved[i]![1];
                if (p !== null) this._proxyToSlot.delete(p);
            }
        }
        const oldState = this[
            OLD_STATE
        ] as unknown as _AbstractListModel | null;
        for (let index = 0; index < removed.length; index++) {
            if (removed[index] === undefined) {
                const oldIndex = oldToNewRemoved[index]![0];
                removed[index] = oldState!._value[oldIndex]!;
            }
        }
        return removed;
    }
    [SERIALIZE](
        options: SerializationOptions = SERIALIZE_OPTIONS,
    ): SerializationResult {
        return _serializeContainer(
            this as unknown as _BaseContainerModel,
            /*presenceIsInformation*/ true,
            /*keepKeys*/ false,
            options,
        );
    }

    [DESERIALIZE](
        _serializedValue: TSerializedInput,
        _options: SerializationOptions,
    ): void {
        throw new Error(
            "NOT IMPLEMENTED: list models use constructor deserialization.",
        );
    }
}
