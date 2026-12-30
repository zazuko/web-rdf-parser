/**
 * RFC 3986 reference resolver (Section 5.2) in TypeScript.
 *
 * Does not use URL. Supports relative bases (e.g. "/foo").
 */

type IRIComponents = {
    scheme?: string;       // without trailing ':'
    authority?: string;    // without leading '//'
    path: string;          // possibly empty
    query?: string;        // without leading '?'
    fragment?: string;     // without leading '#'
};

/**
 * A class for resolving IRIs against a base IRI.
 * 
 */
export class BaseIRI {
    #baseRef: string;
    #parsedBase: IRIComponents;
    #simpleBaseDirPrefix: string | null = null;

    constructor(baseRef: string) {
        this.#baseRef = baseRef;
        this.#parsedBase = this.#parseIRIReference(baseRef);
        this.#simpleBaseDirPrefix = this.#computeSimpleBaseDirPrefix(this.#parsedBase);
    }

    /**
     * Get the current base IRI.
     * 
     * @returns The current base IRI
     */
    getBase(): string {
        return this.#baseRef;
    }

    /**
     * Set the base IRI.
     * 
     * @param newBase The new base IRI
     * @param maxLength Optional maximum allowed length of the resulting base IRI
     */
    setBase(newBase: string, maxLength?: number) {
        const components = this.#parseIRIReference(newBase);  // validate
        if (components.scheme !== undefined) {
            if (maxLength !== undefined && newBase.length > maxLength) {
                throw new RangeError(`IRI length (${newBase.length}) exceeds maxIriLength (${maxLength})`);
            }
            this.#baseRef = newBase;
            this.#parsedBase = components;
            this.#simpleBaseDirPrefix = this.#computeSimpleBaseDirPrefix(components);
            return;
        }
        const resolve = this.resolve(newBase); // resolve against current base
        if (maxLength !== undefined && resolve.length > maxLength) {
            throw new RangeError(`IRI length (${resolve.length}) exceeds maxIriLength (${maxLength})`);
        }
        this.#baseRef = resolve;
        this.#parsedBase = this.#parseIRIReference(resolve);
        this.#simpleBaseDirPrefix = this.#computeSimpleBaseDirPrefix(this.#parsedBase);
    }

    /**
     * Resolve a reference (ref) against the current base according to RFC 3986 §5.2
     * and return the resulting IRI reference string.
     * 
     * @param ref The reference to resolve
     * @returns The resolved IRI reference string
     */
    resolve(ref: string): string {
        // O(|ref|) fast path for simple single-segment relative references (no ':', '/', '?', '#')
        // when the base directory itself contains no dot segments.
        if (
            this.#simpleBaseDirPrefix !== null &&
            ref.length > 0 &&
            ref !== "." &&
            ref !== ".." &&
            isSimpleRelativeSegment(ref)
        ) {
            return this.#simpleBaseDirPrefix + ref;
        }

        // Fast path: if ref is absolute (starts with scheme), return as-is
        // Scheme must start with alpha, followed by alpha/digit/+/-/. and end with :
        // We can do a quick check for common schemes like http/https/urn or just regex
        if (/^[A-Za-z][A-Za-z0-9+.\-]*:/.test(ref)) {
            return ref;
        }

        const base = this.#parsedBase;
        const reference = this.#parseIRIReference(ref);
        if (reference.scheme) {
            return ref;
        }
        const target: IRIComponents = { path: "" };


        if (reference.authority !== undefined) {
            // 2. If reference has authority (starts with //)
            target.authority = reference.authority;
            target.path = this.#removeDotSegments(reference.path);
            target.query = reference.query;
        } else {
            if (reference.path === "") {
                // 3. If ref path empty
                target.path = base.path;
                if (reference.query !== undefined) {
                    target.query = reference.query;
                } else {
                    target.query = base.query;
                }
                target.authority = base.authority;
            } else {
                if (reference.path.startsWith("/")) {
                    // 4. If ref path starts with '/'
                    target.path = this.#removeDotSegments(reference.path);
                    target.authority = base.authority;
                    target.query = reference.query;
                } else {
                    // 5. Merge paths
                    target.authority = base.authority;
                    target.path = this.#removeDotSegments(this.#mergePaths(base, reference.path));
                    target.query = reference.query;
                }
            }
        }
        target.scheme = base.scheme;


        target.fragment = reference.fragment;

        return this.#recompose(target);
    }

    // --------------------
    // Parsing & helpers
    // --------------------

    /**
     * Parse an IRI-reference into components:
     *   [ scheme ":" ] [ "//" authority ] path [ "?" query ] [ "#" fragment ]
     * Scheme and authority are optional (so this works for relative references).
     *
     * Returned scheme/authority/query/fragment do NOT contain the leading ':', '//', '?', '#'.
     */
    #parseIRIReference(input: string): IRIComponents {
        // Regex breakdown:
        // 1. optional scheme:  ^([A-Za-z][A-Za-z0-9+.-]*):
        // 2. optional authority: //([^/?#]*)
        // 3. path: [^?#]*
        // 4. optional query: \?([^#]*)
        // 5. optional fragment: \#([\s\S]*)
        const regex = /^([A-Za-z][A-Za-z0-9+.\-]*:)?(\/\/[^\/\?#]*)?([^?\#]*)(\?[^#]*)?(#[\s\S]*)?$/;
        const m = input.match(regex);
        if (!m) {
            // Fallback: treat entire input as path
            return { path: input || "" };
        }

        const schemePart = m[1];
        const authPart = m[2];
        const pathPart = m[3] ?? "";
        const queryPart = m[4];
        const fragPart = m[5];

        return {
            scheme: schemePart ? schemePart.slice(0, -1) : undefined,
            authority: authPart ? authPart.slice(2) : undefined,
            path: pathPart,
            query: queryPart ? queryPart.slice(1) : undefined,
            fragment: fragPart ? fragPart.slice(1) : undefined,
        };
    }

    /**
     * Merge a base path and a reference path (RFC 3986 §5.2.3).
     * base: parsed base components (may have authority and path)
     * refPath: the relative reference's path (not starting with '/')
     * 
     * @param base The base IRI components (parsed base components)
     * @param refPath The reference path to merge
     */
    #mergePaths(base: IRIComponents, refPath: string): string {
        if (base.authority !== undefined && base.path === "") {
            // If base has authority and empty path, result is "/" + refPath
            return "/" + refPath;
        }

        // Remove last segment from base.path (up to last '/')
        const idx = base.path.lastIndexOf("/");
        if (idx !== -1) {
            const baseDir = base.path.slice(0, idx + 1); // include trailing '/'
            return baseDir + refPath;
        } else {
            // No slash in base path => just append
            return refPath;
        }

    }

    /**
     * Precomputes the resolved base directory prefix when the base directory
     * is already dot-segment-free, enabling O(|ref|) resolution for simple relative IRIs.
     */
    #computeSimpleBaseDirPrefix(base: IRIComponents): string | null {
        let baseDir: string;
        if (base.authority !== undefined && base.path === "") {
            baseDir = "/";
        } else {
            const idx = base.path.lastIndexOf("/");
            baseDir = idx !== -1 ? base.path.slice(0, idx + 1) : "";
        }

        if (base.authority !== undefined && baseDir !== "" && !baseDir.startsWith("/")) {
            return null;
        }

        // Only enable fast path if baseDir itself has no dot segments
        if (this.#removeDotSegments(baseDir) !== baseDir) {
            return null;
        }

        return this.#recompose({
            scheme: base.scheme,
            authority: base.authority,
            path: baseDir,
        });
    }

    /**
     * Remove dot segments per RFC 3986 §5.2.4 in linear O(L) time using an index cursor.
     */
    #removeDotSegments(path: string): string {
        const len = path.length;
        let pos = 0;
        const output: string[] = [];

        while (pos < len) {
            const c0 = path.charCodeAt(pos);

            // A. If the input buffer begins with a prefix of "../" or "./", remove that prefix.
            if (c0 === 0x2E) { // '.'
                if (pos + 1 === len) {
                    // D. Input consists only of "."
                    break;
                }
                const c1 = path.charCodeAt(pos + 1);
                if (c1 === 0x2F) { // "./"
                    pos += 2;
                    continue;
                }
                if (c1 === 0x2E) { // ".."
                    if (pos + 2 === len) {
                        // D. Input consists only of ".."
                        break;
                    }
                    if (path.charCodeAt(pos + 2) === 0x2F) { // "../"
                        pos += 3;
                        continue;
                    }
                }
            } else if (c0 === 0x2F && pos + 1 < len && path.charCodeAt(pos + 1) === 0x2E) { // "/."
                if (pos + 2 === len) {
                    // B. Input is "/." -> replace with "/"
                    output.push("/");
                    break;
                }
                const c2 = path.charCodeAt(pos + 2);
                if (c2 === 0x2F) {
                    // B. Input begins with "/./" -> replace with "/"
                    pos += 2;
                    continue;
                }
                if (c2 === 0x2E) { // "/.."
                    if (pos + 3 === len) {
                        // C. Input is "/.." -> pop last segment and emit "/"
                        output.pop();
                        output.push("/");
                        break;
                    }
                    if (path.charCodeAt(pos + 3) === 0x2F) {
                        // C. Input begins with "/../" -> pop last segment and replace with "/"
                        output.pop();
                        pos += 3;
                        continue;
                    }
                }
            }

            // E. Move the first path segment (including initial "/" if any) to output.
            const startIdx = c0 === 0x2F ? pos + 1 : pos;
            const nextSlash = path.indexOf("/", startIdx);
            if (nextSlash === -1) {
                output.push(path.slice(pos));
                break;
            }
            output.push(path.slice(pos, nextSlash));
            pos = nextSlash;
        }

        return output.join("");
    }

    /**
     * Recompose components into an IRI reference string.
     */
    #recompose(c: IRIComponents): string {
        let out = "";

        if (c.scheme !== undefined) {
            out += c.scheme + ":";
        }

        if (c.authority !== undefined) {
            out += "//" + c.authority;
        }

        // path:
        // - If authority exists and path is non-empty and doesn't start with '/', prefix '/'
        // - If authority is absent and path starts with '//', prefix '/.' so downstream
        //   URI parsers do not promote the first path segment into an authority component
        if (c.authority !== undefined && c.path && !c.path.startsWith("/")) {
            out += "/" + c.path;
        } else if (c.authority === undefined && c.path.startsWith("//")) {
            out += "/." + c.path;
        } else {
            out += c.path;
        }

        if (c.query !== undefined) {
            out += "?" + c.query;
        }
        if (c.fragment !== undefined) {
            out += "#" + c.fragment;
        }

        return out;
    }
}

function isSimpleRelativeSegment(ref: string): boolean {
    for (let i = 0; i < ref.length; i++) {
        const c = ref.charCodeAt(i);
        // ':', '/', '?', '#'
        if (c === 0x3A || c === 0x2F || c === 0x3F || c === 0x23) {
            return false;
        }
    }
    return true;
}