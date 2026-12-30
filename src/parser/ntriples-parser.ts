import type { Quad, DataFactory, NamedNode, BlankNode, Quad_Object, Quad_Graph, Literal } from "@rdfjs/types";
import { dataFactory as factory } from "../data-factory.js";
import {
    isPN_CHARS_CODEPOINT,
    isPN_CHARS_U_CODEPOINT,
} from "../lexer/const/pn-chars.js";
import { nextBlankNodeScope } from "./blank-node-scope.js";

export interface NTriplesParserOptions {
    factory?: DataFactory;
    onQuad?: (quad: Quad) => void;
    /** Maximum nesting depth for RDF 1.2 triple terms (default: 256). */
    maxDepth?: number;
    /** Maximum input length in characters (default: unlimited). */
    maxInputLength?: number;
    /** Maximum number of quads emitted per parse() call (default: unlimited). */
    maxQuads?: number;
    /**
     * When true, preserves raw explicit blank node labels (`_:foo` -> `foo`) instead of
     * scoping them uniquely per document (default: false, per W3C N-Triples §2.3).
     */
    preserveBlankNodeLabels?: boolean;
}

const DEFAULT_MAX_DEPTH = 256;
const RDF_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString";
const RDF_DIR_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#dirLangString";
const LANG_TAG_RE = /^[a-zA-Z]{1,8}(?:-[a-zA-Z0-9]{1,8})*$/;
const IRI_CACHE_MAX = 4096;

/** @internal Symbol-keyed method used by NTriplesTransformStream / NQuadsTransformStream. */
export const PARSE_NT_CHUNK: unique symbol = Symbol("parseNTriplesChunk");

// ASCII lookup table for valid IRI characters (0 = invalid, 1 = valid)
const IRI_CHAR_TABLE = new Uint8Array(128);
{
    for (let i = 0x21; i < 128; i++) {
        IRI_CHAR_TABLE[i] = 1;
    }
    IRI_CHAR_TABLE[0x3C] = 0; // <
    IRI_CHAR_TABLE[0x3E] = 0; // >
    IRI_CHAR_TABLE[0x22] = 0; // "
    IRI_CHAR_TABLE[0x7B] = 0; // {
    IRI_CHAR_TABLE[0x7D] = 0; // }
    IRI_CHAR_TABLE[0x7C] = 0; // |
    IRI_CHAR_TABLE[0x5E] = 0; // ^
    IRI_CHAR_TABLE[0x60] = 0; // `
    IRI_CHAR_TABLE[0x5C] = 0; // \
}

/**
 * High-performance single-pass parser for RDF 1.1 & 1.2 N-Triples.
 *
 * Scans directly over the input string without intermediate token allocations.
 */
export class NTriplesParser {
    #factory: DataFactory = factory;
    #defaultGraph: Quad_Graph;
    #onQuad?: (quad: Quad) => void;
    #allowGraph: boolean;
    #input: string = "";
    #len: number = 0;
    #pos: number = 0;
    #iriCache = new Map<string, NamedNode>();
    #lastSubjRaw: string = "";
    #lastSubjNode: NamedNode | null = null;
    #depth: number = 0;
    #maxDepth: number = DEFAULT_MAX_DEPTH;
    #maxInputLength?: number;
    #maxQuads?: number;
    #preserveBlankNodeLabels: boolean = false;
    #blankNodeScope: string = nextBlankNodeScope();
    #totalQuads: number = 0;
    #totalInputLength: number = 0;

    constructor(options?: NTriplesParserOptions, allowGraph = false) {
        if (options?.factory) {
            this.#factory = options.factory;
        }
        this.#defaultGraph = this.#factory.defaultGraph();
        this.#onQuad = options?.onQuad;
        this.#allowGraph = allowGraph;
        if (options?.maxDepth !== undefined) {
            this.#maxDepth = validateLimit("maxDepth", options.maxDepth, 1);
        }
        if (options?.maxInputLength !== undefined) {
            this.#maxInputLength = validateLimit("maxInputLength", options.maxInputLength, 0);
        }
        if (options?.maxQuads !== undefined) {
            this.#maxQuads = validateLimit("maxQuads", options.maxQuads, 0);
        }
        this.#preserveBlankNodeLabels = options?.preserveBlankNodeLabels ?? false;
    }

    /**
     * Parses an N-Triples (or N-Quads) string into an array of RDF/JS Quads,
     * or invokes `onQuad` synchronously for each quad without allocating a result array.
     */
    parse(input: string): Quad[];
    parse(input: string, onQuad: (quad: Quad) => void): void;
    parse(input: string, onQuad?: (quad: Quad) => void): Quad[] | void {
        if (this.#maxInputLength !== undefined && input.length > this.#maxInputLength) {
            throw new RangeError(`Input length (${input.length}) exceeds maxInputLength (${this.#maxInputLength})`);
        }
        this.#blankNodeScope = nextBlankNodeScope();
        this.#totalQuads = 0;
        this.#totalInputLength = input.length;
        this.#iriCache.clear();

        const quadCallback = onQuad ?? this.#onQuad;
        try {
            const quads = this.#parseLines(input, quadCallback);
            return onQuad ? undefined : quads;
        } finally {
            this.#iriCache.clear();
        }
    }

    /**
     * @internal
     * Parses a chunk of complete N-Triples/N-Quads lines while preserving blank node scope,
     * IRI cache, and cumulative resource counters across calls.
     */
    [PARSE_NT_CHUNK](input: string, onQuad: (quad: Quad) => void): void {
        if (this.#maxInputLength !== undefined) {
            const nextTotal = this.#totalInputLength + input.length;
            if (nextTotal > this.#maxInputLength) {
                throw new RangeError(`Input length (${nextTotal}) exceeds maxInputLength (${this.#maxInputLength})`);
            }
            this.#totalInputLength = nextTotal;
        }
        this.#parseLines(input, onQuad);
    }

    #parseLines(input: string, quadCallback?: (quad: Quad) => void): Quad[] {
        this.#input = input;
        this.#len = input.length;
        this.#pos = 0;
        this.#depth = 0;
        this.#lastSubjRaw = "";
        this.#lastSubjNode = null;

        const quads: Quad[] = [];
        const defaultGraph = this.#defaultGraph;
        const len = this.#len;
        const maxQuads = this.#maxQuads;

        try {
            while (this.#pos < len) {
                this.#skipHorizontalWS();
                if (this.#pos >= len) break;

                const ch = input.charCodeAt(this.#pos);

                // Empty line
                if (ch === 0x0A || ch === 0x0D) {
                    this.#skipEOL();
                    continue;
                }

                // Comment line
                if (ch === 0x23) { // '#'
                    this.#skipToEOL();
                    this.#skipEOL();
                    continue;
                }

                // RDF 1.2 VERSION directive: strictly uppercase "VERSION" followed by whitespace and double-quoted string
                if (ch === 0x56 && input.startsWith("VERSION", this.#pos)) { // 'V'
                    const after = this.#pos + 7;
                    if (after < len && (input.charCodeAt(after) === 0x20 || input.charCodeAt(after) === 0x09)) {
                        this.#pos = after;
                        this.#skipHorizontalWS();
                        if (this.#pos >= len || input.charCodeAt(this.#pos) !== 0x22) {
                            throw new Error(`Expected double-quoted version string at position ${this.#pos}`);
                        }
                        this.#readString();
                        this.#expectLineEnd();
                        continue;
                    }
                }

                // Statement: subject predicate object [graph] '.'
                const subject = this.#readSubject(true);
                this.#skipHorizontalWS();
                const predicate = this.#readIRI(true);
                this.#skipHorizontalWS();
                const object = this.#readObject();
                this.#skipHorizontalWS();

                let graph: Quad_Graph = defaultGraph;
                if (this.#allowGraph && this.#pos < len) {
                    const next = input.charCodeAt(this.#pos);
                    if (next === 0x3C || next === 0x5F) { // '<' or '_'
                        graph = this.#readGraphLabel();
                        this.#skipHorizontalWS();
                    }
                }

                if (this.#pos >= len || input.charCodeAt(this.#pos) !== 0x2E) { // '.'
                    throw new Error(`Expected '.' at position ${this.#pos}`);
                }
                this.#pos++; // consume '.'

                if (maxQuads !== undefined && this.#totalQuads >= maxQuads) {
                    throw new RangeError(`Maximum quad count (${maxQuads}) exceeded`);
                }
                this.#totalQuads++;

                const quad = this.#factory.quad(subject, predicate, object, graph);
                if (quadCallback) {
                    quadCallback(quad);
                } else {
                    quads.push(quad);
                }

                this.#expectLineEnd();
            }

            return quads;
        } finally {
            this.#input = "";
            this.#len = 0;
            this.#pos = 0;
            this.#lastSubjRaw = "";
            this.#lastSubjNode = null;
        }
    }

    #skipHorizontalWS(): void {
        const input = this.#input;
        const len = this.#len;
        let pos = this.#pos;
        while (pos < len) {
            const c = input.charCodeAt(pos);
            if (c === 0x20 || c === 0x09) {
                pos++;
            } else {
                break;
            }
        }
        this.#pos = pos;
    }

    #skipToEOL(): void {
        const input = this.#input;
        const len = this.#len;
        let pos = this.#pos;
        while (pos < len) {
            const c = input.charCodeAt(pos);
            if (c === 0x0A || c === 0x0D) break;
            pos++;
        }
        this.#pos = pos;
    }

    #skipEOL(): void {
        const input = this.#input;
        const len = this.#len;
        if (this.#pos < len && input.charCodeAt(this.#pos) === 0x0D) {
            this.#pos++;
        }
        if (this.#pos < len && input.charCodeAt(this.#pos) === 0x0A) {
            this.#pos++;
        }
    }

    #expectLineEnd(): void {
        this.#skipHorizontalWS();
        if (this.#pos >= this.#len) return;
        const c = this.#input.charCodeAt(this.#pos);
        if (c === 0x23) { // '#'
            this.#skipToEOL();
            this.#skipEOL();
            return;
        }
        if (c === 0x0A || c === 0x0D) {
            this.#skipEOL();
            return;
        }
        throw new Error(
            `Unexpected character '${truncateForError(this.#input[this.#pos], 1)}' after statement at position ${this.#pos}`
        );
    }

    #readSubject(useLastSubjectCache = false): NamedNode | BlankNode {
        if (this.#pos >= this.#len) {
            throw new Error(`Unexpected end of input expecting subject at position ${this.#pos}`);
        }
        const ch = this.#input.charCodeAt(this.#pos);
        if (ch === 0x3C) { // '<'
            return useLastSubjectCache ? this.#readSubjectIRI() : this.#readIRI(false);
        }
        if (ch === 0x5F) { // '_'
            return this.#readBlankNode();
        }
        throw new Error(`Invalid subject at position ${this.#pos}`);
    }

    #readSubjectIRI(): NamedNode {
        const input = this.#input;
        const iriStart = this.#pos + 1;
        const iriEnd = input.indexOf(">", iriStart);
        if (iriEnd === -1) {
            throw new Error(`Unterminated IRI at position ${this.#pos}`);
        }
        this.#pos = iriEnd + 1;
        const raw = input.slice(iriStart, iriEnd);
        if (raw === this.#lastSubjRaw && this.#lastSubjNode !== null) {
            return this.#lastSubjNode;
        }
        const node = this.#parseAndValidateIRI(raw, iriStart, iriEnd);
        this.#lastSubjRaw = raw;
        this.#lastSubjNode = node;
        return node;
    }

    #readGraphLabel(): NamedNode | BlankNode {
        const ch = this.#input.charCodeAt(this.#pos);
        if (ch === 0x3C) { // '<'
            return this.#readIRI(true);
        }
        if (ch === 0x5F) { // '_'
            return this.#readBlankNode();
        }
        throw new Error(`Invalid graph label at position ${this.#pos}`);
    }

    #readObject(): Quad_Object {
        if (this.#pos >= this.#len) {
            throw new Error(`Unexpected end of input expecting object at position ${this.#pos}`);
        }
        const ch = this.#input.charCodeAt(this.#pos);
        if (ch === 0x3C) { // '<' or '<<('
            if (
                this.#pos + 2 < this.#len &&
                this.#input.charCodeAt(this.#pos + 1) === 0x3C &&
                this.#input.charCodeAt(this.#pos + 2) === 0x28
            ) {
                return this.#readTripleTerm();
            }
            return this.#readIRI(false);
        }
        if (ch === 0x5F) { // '_'
            return this.#readBlankNode();
        }
        if (ch === 0x22) { // '"'
            return this.#readLiteral();
        }
        throw new Error(`Invalid object at position ${this.#pos}`);
    }

    #readTripleTerm(): Quad {
        if (++this.#depth > this.#maxDepth) {
            throw new RangeError(`Maximum nesting depth (${this.#maxDepth}) exceeded`);
        }
        const input = this.#input;
        const len = this.#len;
        // Consume '<<('
        this.#pos += 3;
        this.#skipHorizontalWS();
        const subj = this.#readSubject(false);
        this.#skipHorizontalWS();
        const pred = this.#readIRI(true);
        this.#skipHorizontalWS();
        const obj = this.#readObject();
        this.#skipHorizontalWS();

        if (
            this.#pos + 2 >= len ||
            input.charCodeAt(this.#pos) !== 0x29 ||     // ')'
            input.charCodeAt(this.#pos + 1) !== 0x3E || // '>'
            input.charCodeAt(this.#pos + 2) !== 0x3E    // '>'
        ) {
            throw new Error(`Expected ')>>' to close triple term at position ${this.#pos}`);
        }
        this.#pos += 3;
        this.#depth--;
        return this.#factory.quad(subj, pred, obj);
    }

    #readIRI(cacheable: boolean): NamedNode {
        const input = this.#input;
        const len = this.#len;
        if (this.#pos >= len || input.charCodeAt(this.#pos) !== 0x3C) {
            throw new Error(`Expected '<' for IRI at position ${this.#pos}`);
        }

        const iriStart = this.#pos + 1;
        const iriEnd = input.indexOf(">", iriStart);
        if (iriEnd === -1) {
            throw new Error(`Unterminated IRI at position ${this.#pos}`);
        }

        this.#pos = iriEnd + 1;
        const raw = input.slice(iriStart, iriEnd);

        if (cacheable) {
            const cached = this.#iriCache.get(raw);
            if (cached) return cached;
        }

        const node = this.#parseAndValidateIRI(raw, iriStart, iriEnd);
        if (cacheable && this.#iriCache.size < IRI_CACHE_MAX) {
            this.#iriCache.set(raw, node);
        }
        return node;
    }

    #parseAndValidateIRI(raw: string, iriStart: number, iriEnd: number): NamedNode {
        const input = this.#input;
        // Validate characters and detect backslash escapes
        let hasEscape = false;
        for (let i = iriStart; i < iriEnd; i++) {
            const c = input.charCodeAt(i);
            if (c < 128) {
                if (IRI_CHAR_TABLE[c] === 0) {
                    if (c === 0x5C) { // '\'
                        hasEscape = true;
                        break;
                    }
                    throw new Error(`Invalid character in IRI at position ${i}`);
                }
            } else if (c >= 0xD800 && c <= 0xDBFF) {
                const low = input.charCodeAt(i + 1);
                if (i + 1 >= iriEnd || low < 0xDC00 || low > 0xDFFF) {
                    throw new Error(`Invalid surrogate pair in IRI at position ${i}`);
                }
                i++;
            } else if (c >= 0xDC00 && c <= 0xDFFF) {
                throw new Error(`Lone low surrogate in IRI at position ${i}`);
            }
        }

        const value = hasEscape ? this.#decodeIRIEscapes(raw) : raw;

        // N-Triples & N-Quads require absolute IRIs (must have a valid scheme)
        if (!hasValidScheme(value)) {
            throw new Error(`Relative IRI not allowed in N-Triples/N-Quads: <${truncateForError(value)}>`);
        }

        return this.#factory.namedNode(value);
    }

    #decodeIRIEscapes(raw: string): string {
        const len = raw.length;
        let result = "";
        let i = 0;

        while (i < len) {
            const c = raw.charCodeAt(i);
            if (c === 0x5C) { // '\'
                if (i + 1 >= len) {
                    throw new Error(`Incomplete escape in IRI`);
                }
                const next = raw.charCodeAt(i + 1);
                let hexLen: number;
                if (next === 0x75) { // 'u'
                    hexLen = 4;
                } else if (next === 0x55) { // 'U'
                    hexLen = 8;
                } else {
                    throw new Error(`Invalid escape \\${truncateForError(raw[i + 1], 1)} in IRI`);
                }
                if (i + 2 + hexLen > len) {
                    throw new Error(`Incomplete Unicode escape in IRI`);
                }
                const cp = parseHex(raw, i + 2, hexLen);
                if (cp < 0 || (cp >= 0xD800 && cp <= 0xDFFF) || cp > 0x10FFFF) {
                    throw new Error(`Invalid Unicode escape in IRI`);
                }
                if (cp < 128 && IRI_CHAR_TABLE[cp] === 0) {
                    throw new Error(`Invalid escaped character in IRI`);
                }
                result += String.fromCodePoint(cp);
                i += 2 + hexLen;
            } else if (c < 128 && IRI_CHAR_TABLE[c] === 0) {
                throw new Error(`Invalid character in IRI`);
            } else if (c >= 0xD800 && c <= 0xDBFF) {
                const low = raw.charCodeAt(i + 1);
                if (i + 1 >= len || low < 0xDC00 || low > 0xDFFF) {
                    throw new Error(`Invalid surrogate pair in IRI`);
                }
                result += raw[i] + raw[i + 1];
                i += 2;
            } else if (c >= 0xDC00 && c <= 0xDFFF) {
                throw new Error(`Lone low surrogate in IRI`);
            } else {
                result += raw[i];
                i++;
            }
        }

        return result;
    }

    #readBlankNode(): BlankNode {
        const input = this.#input;
        const len = this.#len;
        const start = this.#pos;

        if (start + 2 >= len || input.charCodeAt(start) !== 0x5F || input.charCodeAt(start + 1) !== 0x3A) {
            throw new Error(`Invalid blank node at position ${start}`);
        }

        let pos = start + 2;
        const first = readCodePointAt(input, pos, len);
        if (!(isPN_CHARS_U_CODEPOINT(first.cp) || (first.cp >= 0x30 && first.cp <= 0x39))) {
            throw new Error(`Invalid blank node start at position ${pos}`);
        }
        pos += first.size;

        while (pos < len) {
            const { cp, size } = readCodePointAt(input, pos, len);
            if (cp === 0x2E || isPN_CHARS_CODEPOINT(cp)) {
                pos += size;
            } else {
                break;
            }
        }

        // Backtrack trailing '.' so statement terminators like `_:o.` work
        while (pos > start + 2 && input.charCodeAt(pos - 1) === 0x2E) {
            pos--;
        }

        this.#pos = pos;
        const label = input.slice(start + 2, pos);
        return this.#factory.blankNode(
            this.#preserveBlankNodeLabels ? label : `${this.#blankNodeScope}l_${label}`
        );
    }

    #readLiteral(): Literal {
        const value = this.#readString();
        const input = this.#input;
        const len = this.#len;

        if (this.#pos < len) {
            const next = input.charCodeAt(this.#pos);

            // Language tag (with optional RDF 1.2 base direction)
            if (next === 0x40) { // '@'
                const langStart = this.#pos + 1;
                let pos = langStart;
                while (pos < len) {
                    const c = input.charCodeAt(pos);
                    if (
                        (c >= 0x41 && c <= 0x5A) || // A-Z
                        (c >= 0x61 && c <= 0x7A) || // a-z
                        (c >= 0x30 && c <= 0x39) || // 0-9
                        c === 0x2D                  // '-'
                    ) {
                        pos++;
                    } else {
                        break;
                    }
                }
                const rawLang = input.slice(langStart, pos);
                this.#pos = pos;

                const dirIndex = rawLang.indexOf("--");
                if (dirIndex !== -1) {
                    const lang = rawLang.slice(0, dirIndex);
                    const dir = rawLang.slice(dirIndex + 2);
                    if (!LANG_TAG_RE.test(lang)) {
                        throw new Error(`Invalid language tag: ${truncateForError(lang)}`);
                    }
                    if (dir !== "ltr" && dir !== "rtl") {
                        throw new Error(`Invalid base direction: ${truncateForError(dir)}`);
                    }
                    return this.#factory.literal(value, { language: lang, direction: dir });
                }

                if (!LANG_TAG_RE.test(rawLang)) {
                    throw new Error(`Invalid language tag: ${truncateForError(rawLang)}`);
                }
                return this.#factory.literal(value, rawLang);
            }

            // Datatype IRI: '^^' IRIREF
            if (next === 0x5E && this.#pos + 1 < len && input.charCodeAt(this.#pos + 1) === 0x5E) {
                this.#pos += 2;
                const datatype = this.#readIRI(true);
                if (datatype.value === RDF_LANG_STRING || datatype.value === RDF_DIR_LANG_STRING) {
                    throw new Error(`Datatype ${datatype.value} requires a language tag`);
                }
                return this.#factory.literal(value, datatype);
            }
        }

        return this.#factory.literal(value);
    }

    #readString(): string {
        const input = this.#input;
        const len = this.#len;
        const start = this.#pos;

        if (start >= len || input.charCodeAt(start) !== 0x22) {
            throw new Error(`Expected '"' at position ${start}`);
        }

        let pos = start + 1;

        // Fast path: scan for closing '"' without escapes
        const chunkStart = pos;
        while (pos < len) {
            const c = input.charCodeAt(pos);
            if (c === 0x22) { // '"'
                this.#pos = pos + 1;
                return input.slice(chunkStart, pos);
            }
            if (c === 0x5C) { // '\'
                break;
            }
            if (c === 0x0A || c === 0x0D) {
                throw new Error(`Unescaped newline in string literal at position ${pos}`);
            }
            if (c >= 0xD800 && c <= 0xDBFF) {
                const low = input.charCodeAt(pos + 1);
                if (pos + 1 >= len || low < 0xDC00 || low > 0xDFFF) {
                    throw new Error(`Invalid surrogate pair in string literal at position ${pos}`);
                }
                pos += 2;
                continue;
            }
            if (c >= 0xDC00 && c <= 0xDFFF) {
                throw new Error(`Lone low surrogate in string literal at position ${pos}`);
            }
            pos++;
        }

        if (pos >= len) {
            throw new Error(`Unterminated string literal at position ${start}`);
        }

        // Slow path: string contains escape sequences
        let result = input.slice(chunkStart, pos);
        while (pos < len) {
            const segStart = pos;
            while (pos < len) {
                const c = input.charCodeAt(pos);
                if (c === 0x22 || c === 0x5C || c === 0x0A || c === 0x0D) break;
                if (c >= 0xD800 && c <= 0xDBFF) {
                    const low = input.charCodeAt(pos + 1);
                    if (pos + 1 >= len || low < 0xDC00 || low > 0xDFFF) {
                        throw new Error(`Invalid surrogate pair in string literal at position ${pos}`);
                    }
                    pos += 2;
                    continue;
                }
                if (c >= 0xDC00 && c <= 0xDFFF) {
                    throw new Error(`Lone low surrogate in string literal at position ${pos}`);
                }
                pos++;
            }
            if (pos > segStart) {
                result += input.slice(segStart, pos);
            }
            if (pos >= len) {
                throw new Error(`Unterminated string literal at position ${start}`);
            }

            const c = input.charCodeAt(pos);
            if (c === 0x22) { // '"'
                this.#pos = pos + 1;
                return result;
            }
            if (c === 0x0A || c === 0x0D) {
                throw new Error(`Unescaped newline in string literal at position ${pos}`);
            }

            // Backslash escape
            pos++; // skip '\'
            if (pos >= len) {
                throw new Error(`Unterminated escape sequence at position ${pos}`);
            }
            const esc = input.charCodeAt(pos++);
            switch (esc) {
                case 0x74: result += "\t"; break; // t
                case 0x62: result += "\b"; break; // b
                case 0x6E: result += "\n"; break; // n
                case 0x72: result += "\r"; break; // r
                case 0x66: result += "\f"; break; // f
                case 0x22: result += '"'; break;  // "
                case 0x27: result += "'"; break;  // '
                case 0x5C: result += "\\"; break; // \
                case 0x75: // u
                case 0x55: // U
                    {
                        const hexLen = esc === 0x55 ? 8 : 4;
                        if (pos + hexLen > len) {
                            throw new Error(`Incomplete Unicode escape at position ${pos}`);
                        }
                        const cp = parseHex(input, pos, hexLen);
                        if (cp < 0 || (cp >= 0xD800 && cp <= 0xDFFF) || cp > 0x10FFFF) {
                            throw new Error(`Invalid Unicode escape at position ${pos}`);
                        }
                        result += String.fromCodePoint(cp);
                        pos += hexLen;
                    }
                    break;
                default:
                    throw new Error(
                        `Invalid escape sequence \\${truncateForError(String.fromCharCode(esc), 1)} at position ${pos - 1}`
                    );
            }
        }

        throw new Error(`Unterminated string literal at position ${start}`);
    }
}

/**
 * High-performance single-pass parser for RDF 1.1 & 1.2 N-Quads.
 */
export class NQuadsParser extends NTriplesParser {
    constructor(options?: NTriplesParserOptions) {
        super(options, true);
    }
}

function validateLimit(name: string, value: number, min: number): number {
    if (!Number.isInteger(value) || value < min) {
        throw new RangeError(`${name} must be an integer >= ${min}`);
    }
    return value;
}

function truncateForError(str: string, maxLen = 64): string {
    const clean = str.length > maxLen ? str.slice(0, maxLen) + "..." : str;
    return clean.replace(/[\x00-\x1F\x7F]/g, "?");
}

function hasValidScheme(str: string): boolean {
    const len = str.length;
    if (len < 2) return false;
    const c0 = str.charCodeAt(0);
    // First char must be ALPHA
    if (!((c0 >= 0x41 && c0 <= 0x5A) || (c0 >= 0x61 && c0 <= 0x7A))) {
        return false;
    }
    for (let i = 1; i < len; i++) {
        const c = str.charCodeAt(i);
        if (c === 0x3A) return true; // ':'
        if (
            (c >= 0x61 && c <= 0x7A) || // a-z
            (c >= 0x41 && c <= 0x5A) || // A-Z
            (c >= 0x30 && c <= 0x39) || // 0-9
            c === 0x2B ||               // +
            c === 0x2D ||               // -
            c === 0x2E                  // .
        ) {
            continue;
        }
        return false;
    }
    return false;
}

function parseHex(str: string, start: number, count: number): number {
    let val = 0;
    for (let i = 0; i < count; i++) {
        const c = str.charCodeAt(start + i);
        let digit: number;
        if (c >= 0x30 && c <= 0x39) {
            digit = c - 0x30;
        } else if (c >= 0x41 && c <= 0x46) {
            digit = c - 0x37;
        } else if (c >= 0x61 && c <= 0x66) {
            digit = c - 0x57;
        } else {
            return -1;
        }
        val = (val * 16) + digit;
    }
    return val;
}

function readCodePointAt(str: string, pos: number, len: number): { cp: number; size: number } {
    const first = str.charCodeAt(pos);
    if (first >= 0xD800 && first <= 0xDBFF) {
        if (pos + 1 >= len) {
            throw new Error(`Invalid surrogate pair at position ${pos}`);
        }
        const second = str.charCodeAt(pos + 1);
        if (second < 0xDC00 || second > 0xDFFF) {
            throw new Error(`Invalid low surrogate at position ${pos}`);
        }
        return {
            cp: ((first - 0xD800) << 10) + (second - 0xDC00) + 0x10000,
            size: 2,
        };
    }
    return { cp: first, size: 1 };
}
