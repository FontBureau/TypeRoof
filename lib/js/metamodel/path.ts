import { PATH_SEPARATOR } from "./util.ts";

const INTERNAL_PRE_SANITIZED = Symbol("Path._PRE_SANITIZED");

function _formatPathString(
    ctor: typeof Path,
    anchoring: string | null,
    parts: readonly string[],
): string {
    const sep = ctor.SEPARATOR;
    const len = parts.length;
    if (anchoring === null) {
        if (len === 0) return "";
        if (len === 1) return parts[0]!;
        let out = parts[0]!;
        for (let i = 1; i < len; i++) out += sep + parts[i]!;
        return out;
    }
    if (len === 0) return anchoring === sep ? "" : anchoring;
    let out = anchoring === sep ? sep + parts[0]! : anchoring + sep + parts[0]!;
    for (let i = 1; i < len; i++) out += sep + parts[i]!;
    return out;
}

export class Path {
    static SEPARATOR = PATH_SEPARATOR;
    static RELATIVE = ".";
    static ROOT = "/";
    static PARENT = "..";

    readonly parts!: readonly string[];
    readonly explicitAnchoring!: string | null;
    readonly isExplicitlyRelative!: boolean;
    readonly isExplicitlyAbsolute!: boolean;
    private readonly _defaultString!: string;

    /* Without actually knowing the model structure, the save
     * way to do this is to remove single dot path parts and
     * reduce consecutive slashes into single slashes.
     * Double dots could be handled as well, e.g.:
     *     '/hello/beautiful/../world' => '/hello/world'
     * But, when we decide to follow links, which are implemented
     * in the model, the links would have to be resolved first,
     * in place, before removing path parts.
     *
     * In the terminal a path is relative, until it begins with
     * '/' but in a way I'd prefer it to be absulute until it begins
     * with '.' or '..'
     * Maybe we can use a switch for this, but thinking about this:
     * if(pathParts[0] !== '')
     *     pathParts.unshift(this.RELATIVE);
     * In the end, this is the wrong place to decide! We know
     * if the first element is this.RELATIVE that the path is explicitly
     * relative, and if it is '' the part is explicitly absolute
     * otherwise we don't know in here.
     */
    static sanitize(...rawPathParts: (string | number)[]): string[] {
        const sep = this.SEPARATOR,
            rel = this.RELATIVE,
            root = this.ROOT,
            parent = this.PARENT,
            cleanParts: string[] = [];
        let partIndex = 0;

        const pushPart = (part: string) => {
            const i = partIndex++;
            if (part === rel) {
                // Only keep as first part, at the other positions it
                // is meaningless!
                // also void in a strings like:
                //         /./path/to => path/to NOT: ./path/to
                //         .././path/to => ../path/to
                //         path/.././to => to NOT ./to
                if (i === 0 && cleanParts.length === 0) cleanParts.push(part);
                return;
            }
            if (part === "") {
                // filter the remains of consecutive separators/slashes
                if (i === 0 && cleanParts.length === 0)
                    // explicitly absolute
                    cleanParts.push(root);
                return;
            }
            if (part !== parent) {
                // regular path part
                cleanParts.push(part);
                return;
            }

            // else: part === parent
            if (cleanParts.length === 0) {
                // this path is relative beyond its origin
                // => cleanParts = ['..']
                cleanParts.push(part);
                return;
            }
            const last = cleanParts[cleanParts.length - 1];
            if (last === rel) {
                // Only happens when cleanParts.length === 1, see above
                // this.RELATIVE is kept only as first item.
                // cleanParts = ['.'] => cleanParts = ['..']
                cleanParts[cleanParts.length - 1] = part;
                return;
            }
            if (last === parent) {
                // this path is relative beyond its origin and more
                //  => ['..', '..']
                cleanParts.push(part);
                return;
            }
            // last is a regular pathPart — consumes that one
            cleanParts.pop();
        };

        for (let r = 0; r < rawPathParts.length; r++) {
            const raw = rawPathParts[r]!;
            if (typeof raw === "number") {
                pushPart(raw.toString(10));
            } else if (raw.indexOf(sep) === -1) {
                pushPart(raw);
            } else {
                const pieces = raw.split(sep);
                for (let j = 0; j < pieces.length; j++) {
                    pushPart(pieces[j]!);
                }
            }
        }
        return cleanParts;
    }
    static stringSanitize(str: string): string {
        return this.fromString(str).toString();
    }
    constructor(
        ...pathParts: (string | number | symbol | readonly string[])[]
    ) {
        const ctor = this.constructor as typeof Path;
        if (pathParts[0] === INTERNAL_PRE_SANITIZED) {
            const explicitAnchoring = pathParts[1] as string | null;
            const parts = pathParts[2] as readonly string[];
            const precomputedString = pathParts[3] as string | undefined;
            this.explicitAnchoring = explicitAnchoring;
            this.isExplicitlyRelative = explicitAnchoring === ctor.RELATIVE;
            this.isExplicitlyAbsolute = explicitAnchoring === ctor.ROOT;
            this.parts = parts;
            this._defaultString =
                precomputedString !== undefined
                    ? precomputedString
                    : _formatPathString(ctor, explicitAnchoring, parts);
            Object.freeze(this);
            return;
        }
        const sanitized = ctor.sanitize(...(pathParts as (string | number)[])),
            firstPart = sanitized[0],
            // ctor.PARENT is not interesting in here as it
            // won't change serialisation
            explicitAnchoring =
                firstPart === ctor.ROOT || firstPart === ctor.RELATIVE
                    ? firstPart
                    : null;
        let parts: string[];
        if (explicitAnchoring !== null) {
            parts = sanitized.slice(1);
        } else {
            parts = sanitized;
        }
        this.explicitAnchoring = explicitAnchoring;
        this.isExplicitlyRelative = explicitAnchoring === ctor.RELATIVE;
        this.isExplicitlyAbsolute = explicitAnchoring === ctor.ROOT;
        this.parts = Object.freeze(parts);
        this._defaultString = _formatPathString(ctor, explicitAnchoring, parts);
        Object.freeze(this);
    }
    static fromParts(...pathParts: (string | number)[]): Path {
        return new this(...pathParts);
    }
    /**
     * Fast-path constructor for callers that already hold clean,
     * separator-free segments (e.g. model keys from `compare()` or
     * `getAllPathsAndValues()`). Falls back to full sanitization if any
     * segment contains a separator or special token (`.`, `..`, `""`).
     */
    static fromCleanParts(
        explicitAnchoring: string | null,
        parts: readonly string[],
        precomputedString?: string,
    ): Path {
        const sep = this.SEPARATOR,
            rel = this.RELATIVE,
            parent = this.PARENT,
            len = parts.length;
        const copy = new Array<string>(len);
        for (let i = 0; i < len; i++) {
            const p = parts[i]!;
            if (
                p === "" ||
                p === rel ||
                p === parent ||
                p.indexOf(sep) !== -1
            ) {
                return explicitAnchoring !== null
                    ? this.fromParts(explicitAnchoring, ...parts)
                    : this.fromParts(...parts);
            }
            copy[i] = p;
        }
        return new this(
            INTERNAL_PRE_SANITIZED,
            explicitAnchoring as unknown as string,
            Object.freeze(copy),
            precomputedString as unknown as string,
        );
    }
    // Path instances are immutable and fromString is a pure function of
    // the string, so interning is safe. Profiling (UIDocumentViewer with
    // a big document) showed Path construction/sanitizing to be the
    // single biggest cost of update propagation, because paths get
    // re-parsed from strings repeatedly (getExternalName, getEntry, …).
    private static _fromStringCache = new Map<string, Path>();
    static FROM_STRING_CACHE_LIMIT = 10000;
    private static _rootPath: Path | null = null;
    private static _relativeBasePath: Path | null = null;
    private static _unanchoredBasePath: Path | null = null;
    // Bounded parent->segment->child cache for fast incremental tree walks
    // (compare / InitialStateComparison). Avoids re-allocating identical
    // frozen Path + parts arrays + strings across repeated state diffs.
    private static _childCache = new WeakMap<Path, Map<string, Path>>();
    private static _childCacheCount = 0;
    static CHILD_CACHE_LIMIT = 10000;
    static baseForAnchoring(explicitAnchoring: string | null): Path {
        if (explicitAnchoring === this.ROOT) {
            if (this._rootPath === null)
                this._rootPath = this.fromCleanParts(this.ROOT, []);
            return this._rootPath;
        }
        if (explicitAnchoring === this.RELATIVE) {
            if (this._relativeBasePath === null)
                this._relativeBasePath = this.fromCleanParts(this.RELATIVE, []);
            return this._relativeBasePath;
        }
        if (explicitAnchoring === null) {
            if (this._unanchoredBasePath === null)
                this._unanchoredBasePath = this.fromCleanParts(null, []);
            return this._unanchoredBasePath;
        }
        throw new Error(
            `TYPE ERROR explicitAnchoring must be null, ` +
                `${this.name}.RELATIVE or ${this.name}.ROOT but it is: "${explicitAnchoring}".`,
        );
    }
    /**
     * Fast cached child-segment extension for tree walks (e.g. `compare()`
     * and `StateComparison`). Falls back to `fromCleanParts` if the segment
     * contains a separator or special token (`.`, `..`, `""`).
     */
    child(segment: string): Path {
        const ctor = this.constructor as typeof Path;
        if (
            segment === "" ||
            segment === ctor.RELATIVE ||
            segment === ctor.PARENT ||
            segment.indexOf(ctor.SEPARATOR) !== -1
        ) {
            const combined = [...this.parts, segment];
            return this.explicitAnchoring !== null
                ? ctor.fromParts(this.explicitAnchoring, ...combined)
                : ctor.fromParts(...combined);
        }
        let children = ctor._childCache.get(this);
        if (children !== undefined) {
            const cached = children.get(segment);
            if (cached !== undefined) return cached;
        }
        const sep = ctor.SEPARATOR;
        const nextParts = new Array<string>(this.parts.length + 1);
        for (let i = 0; i < this.parts.length; i++)
            nextParts[i] = this.parts[i]!;
        nextParts[this.parts.length] = segment;
        const prefix = this._defaultString;
        const nextString =
            prefix === ""
                ? this.explicitAnchoring === sep
                    ? sep + segment
                    : segment
                : prefix + sep + segment;
        const childPath = new ctor(
            INTERNAL_PRE_SANITIZED,
            this.explicitAnchoring as unknown as string,
            Object.freeze(nextParts),
            nextString as unknown as string,
        );
        if (ctor._childCacheCount >= ctor.CHILD_CACHE_LIMIT) {
            ctor._childCache = new WeakMap();
            ctor._childCacheCount = 0;
            children = undefined;
        }
        if (children === undefined) {
            children = new Map();
            ctor._childCache.set(this, children);
        }
        children.set(segment, childPath);
        ctor._childCacheCount++;
        return childPath;
    }
    static fromString(pathString: string): Path {
        const cached = this._fromStringCache.get(pathString);
        if (cached !== undefined) return cached;
        const splitted =
            pathString === "" ? [] : pathString.split(this.SEPARATOR);
        const path = this.fromParts(...splitted);
        if (this._fromStringCache.size >= this.FROM_STRING_CACHE_LIMIT)
            // cheap eviction strategy: start over
            this._fromStringCache.clear();
        this._fromStringCache.set(pathString, path);
        return path;
    }
    fromString(pathString: string): Path {
        return (this.constructor as typeof Path).fromString(pathString);
    }
    fromParts(...pathParts: (string | number)[]): Path {
        return (this.constructor as typeof Path).fromParts(...pathParts);
    }
    toString(
        defaultAnchoring: string | null = null /*ROOT || RELATIVE || null */,
    ): string {
        const ctor = this.constructor as typeof Path;
        if (
            defaultAnchoring !== null &&
            defaultAnchoring !== ctor.RELATIVE &&
            defaultAnchoring !== ctor.ROOT
        )
            throw new Error(
                `TYPE ERROR defaultAnchoring must be either null, ` +
                    `${ctor.name}.RELATIVE or ` +
                    `${ctor.name}.ROOT but it is: "${defaultAnchoring}".`,
            );
        if (defaultAnchoring === null || this.explicitAnchoring !== null)
            return this._defaultString;
        return _formatPathString(ctor, defaultAnchoring, this.parts);
    }
    *[Symbol.iterator]() {
        if (this.explicitAnchoring !== null) yield this.explicitAnchoring;
        yield* this.parts;
    }
    appendString(pathString: string): Path {
        return this.append(...this.fromString(pathString).parts);
    }
    append(...pathParts: (string | number)[]): Path {
        return this.fromParts(...this, ...pathParts);
    }
    get isBase() {
        return this.parts.length === 0;
    }
    slice(from: number, to?: number): Path {
        const sliced = this.parts.slice(from, to);
        return (this.constructor as typeof Path).fromCleanParts(
            this.explicitAnchoring,
            sliced,
        );
    }
    get parent() {
        if (this.isBase)
            throw new Error("Can't get parent path is a base path.");
        return this.slice(0, -1);
    }
    startsWith(rootPath: Path): boolean {
        const parts = [...this];
        for (const part of rootPath) {
            if (parts.shift() !== part) return false;
        }
        // Each part of rootPath is at the beginning of this;
        return true;
    }
    isRootOf(pathOrString: Path | string): boolean {
        const path =
            typeof pathOrString === "string"
                ? Path.fromString(pathOrString)
                : pathOrString;
        return path.startsWith(this);
    }
    equals(pathOrString: Path | string): boolean {
        if (pathOrString === this) return true;
        const path =
            typeof pathOrString === "string"
                ? Path.fromString(pathOrString)
                : pathOrString;
        return path.startsWith(this) && this.startsWith(path);
    }
    toRelative(rootPath: Path): Path {
        if (!this.startsWith(rootPath))
            throw new Error(
                `VALUE ERROR ${this.constructor.name}.toRelative ` +
                    `this ${this} does not start with rootPath ${rootPath}`,
            );
        const parts = [...this],
            rootPathParts = [...rootPath],
            relativeParts = parts.slice(rootPathParts.length);
        return Path.fromParts(".", ...relativeParts);
    }
}
