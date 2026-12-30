import type { Quad, DataFactory, NamedNode, BlankNode, Quad_Object, Quad_Graph, Literal } from "@rdfjs/types";

import { dataFactory as factory } from "../data-factory.js";

import type { Token } from "../lexer/model/token.js";
import { TokenType } from "../lexer/const/token-type.js";
import { Lexer } from "../lexer/lexer.js";

import type { TurtleParserOptions } from "./model/parser-options.js";
import { unescapePrefixedNameLocal } from "./unescapePrefixedName.js";
import { BaseIRI } from "./base-iri.js";
import { nextBlankNodeScope } from "./blank-node-scope.js";

const IRI_CACHE_MAX = 8192;
const DEFAULT_MAX_DEPTH = 256;
const DEFAULT_MAX_IRI_LENGTH = 16384;
const DEFAULT_MAX_PREFIXES = 4096;
const RDF_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#langString";
const RDF_DIR_LANG_STRING = "http://www.w3.org/1999/02/22-rdf-syntax-ns#dirLangString";

/** @internal Symbol-keyed method used by TurtleTransformStream for incremental statement parsing. */
export const PARSE_CHUNK: unique symbol = Symbol('parseChunk');


/**
 * A parser for Turtle.
 * 
 * @see https://www.w3.org/TR/turtle/
 */
export class TurtleParser {
    #factory: DataFactory = factory;
    #lexer: Lexer = new Lexer();
    #peekedToken: Token | null = null;
    #quads: Quad[] = [];
    #onQuad?: (quad: Quad) => void;
    #onPrefix?: (prefix: string, iri: NamedNode) => void;
    #prefixes = new Map<string, string>();
    #initialBaseIri: string = "";
    #baseIRI: BaseIRI;
    #input: string = "";
    #depth: number = 0;
    #maxDepth: number = DEFAULT_MAX_DEPTH;
    #maxInputLength?: number;
    #maxQuads?: number;
    #maxIriLength: number = DEFAULT_MAX_IRI_LENGTH;
    #maxPrefixes: number = DEFAULT_MAX_PREFIXES;
    #preserveBlankNodeLabels: boolean = false;
    #blankNodeScope: string = nextBlankNodeScope();
    #anonBlankNodeCounter: number = 0;
    #totalQuads: number = 0;
    #totalInputLength: number = 0;

    // Cached well-known RDF/XSD nodes (avoids re-allocating on every triple/literal)
    #rdfType: NamedNode;
    #rdfFirst: NamedNode;
    #rdfRest: NamedNode;
    #rdfNil: NamedNode;
    #rdfReifies: NamedNode;
    #xsdInteger: NamedNode;
    #xsdDecimal: NamedNode;
    #xsdDouble: NamedNode;
    #xsdBoolean: NamedNode;
    #defaultGraph: Quad_Graph;

    // Separate IRI caches to prevent key collisions between IRIREF and prefixed names
    #iriRefCache = new Map<string, NamedNode>();
    #pnameCache = new Map<string, NamedNode>();

    constructor(options?: TurtleParserOptions) {
        if (options?.factory) {
            this.#factory = options.factory;
        }
        this.#onPrefix = options?.onPrefix;

        if (options?.maxDepth !== undefined) {
            this.#maxDepth = validateLimit('maxDepth', options.maxDepth, 1);
        }
        if (options?.maxInputLength !== undefined) {
            this.#maxInputLength = validateLimit('maxInputLength', options.maxInputLength, 0);
        }
        if (options?.maxQuads !== undefined) {
            this.#maxQuads = validateLimit('maxQuads', options.maxQuads, 0);
        }
        if (options?.maxIriLength !== undefined) {
            this.#maxIriLength = validateLimit('maxIriLength', options.maxIriLength, 1);
        }
        if (options?.maxPrefixes !== undefined) {
            this.#maxPrefixes = validateLimit('maxPrefixes', options.maxPrefixes, 0);
        }
        this.#preserveBlankNodeLabels = options?.preserveBlankNodeLabels ?? false;

        if (options?.baseIri) {
            this.#checkIriLength(options.baseIri);
            validateRawIriCharacters(options.baseIri);
            this.#initialBaseIri = options.baseIri;
            this.#baseIRI = new BaseIRI(options.baseIri);
        } else {
            this.#baseIRI = new BaseIRI("");
        }

        const f = this.#factory;
        this.#rdfType = f.namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
        this.#rdfFirst = f.namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#first');
        this.#rdfRest = f.namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#rest');
        this.#rdfNil = f.namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#nil');
        this.#rdfReifies = f.namedNode('http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies');
        this.#xsdInteger = f.namedNode('http://www.w3.org/2001/XMLSchema#integer');
        this.#xsdDecimal = f.namedNode('http://www.w3.org/2001/XMLSchema#decimal');
        this.#xsdDouble = f.namedNode('http://www.w3.org/2001/XMLSchema#double');
        this.#xsdBoolean = f.namedNode('http://www.w3.org/2001/XMLSchema#boolean');
        this.#defaultGraph = f.defaultGraph();
    }

    /**
     * Parses the input string and returns the resulting quads, or invokes `onQuad`
     * synchronously for each quad without allocating a result array.
     * Resets document-scoped state (prefixes, base IRI, caches) on each call.
     *
     * @param input The input string to parse.
     * @returns The resulting quads when no callback is provided, or `void` when `onQuad` is given.
     */
    parse(input: string): Quad[];
    parse(input: string, onQuad: (quad: Quad) => void): void;
    parse(input: string, onQuad?: (quad: Quad) => void): Quad[] | void {
        if (this.#maxInputLength !== undefined && input.length > this.#maxInputLength) {
            throw new RangeError(`Input length (${input.length}) exceeds maxInputLength (${this.#maxInputLength})`);
        }
        this.#lexer.setInput(input);
        this.#input = input;
        this.#peekedToken = null;
        this.#quads = [];
        this.#onQuad = onQuad;
        this.#totalQuads = 0;
        this.#totalInputLength = input.length;
        this.#depth = 0;
        this.#blankNodeScope = nextBlankNodeScope();
        this.#anonBlankNodeCounter = 0;
        this.#prefixes.clear();
        this.#baseIRI = new BaseIRI(this.#initialBaseIri);
        this.#iriRefCache.clear();
        this.#pnameCache.clear();
        try {
            this.#turtleDoc();
            return onQuad ? undefined : this.#quads;
        } finally {
            this.#input = "";
            this.#lexer.setInput("");
            this.#peekedToken = null;
            this.#quads = [];
            this.#onQuad = undefined;
            this.#prefixes.clear();
            this.#iriRefCache.clear();
            this.#pnameCache.clear();
            this.#baseIRI = new BaseIRI(this.#initialBaseIri);
        }
    }

    /**
     * @internal
     * Parses a chunk of complete Turtle statements while preserving prefix, base IRI,
     * blank node scope, and cumulative resource counters across calls.
     */
    [PARSE_CHUNK](input: string): Quad[];
    [PARSE_CHUNK](input: string, onQuad: (quad: Quad) => void): void;
    [PARSE_CHUNK](input: string, onQuad?: (quad: Quad) => void): Quad[] | void {
        if (this.#maxInputLength !== undefined) {
            const nextTotal = this.#totalInputLength + input.length;
            if (nextTotal > this.#maxInputLength) {
                throw new RangeError(`Input length (${nextTotal}) exceeds maxInputLength (${this.#maxInputLength})`);
            }
            this.#totalInputLength = nextTotal;
        }
        this.#lexer.setInput(input);
        this.#input = input;
        this.#peekedToken = null;
        this.#quads = [];
        this.#onQuad = onQuad;
        this.#depth = 0;
        try {
            this.#turtleDoc();
            return onQuad ? undefined : this.#quads;
        } finally {
            this.#input = "";
            this.#lexer.setInput("");
            this.#peekedToken = null;
            this.#quads = [];
            this.#onQuad = undefined;
        }
    }

    #newAnonymousBlankNode(): BlankNode {
        return this.#factory.blankNode(`${this.#blankNodeScope}g_${++this.#anonBlankNodeCounter}`);
    }

    #labeledBlankNode(label: string): BlankNode {
        return this.#factory.blankNode(
            this.#preserveBlankNodeLabels ? label : `${this.#blankNodeScope}l_${label}`
        );
    }

    #checkIriLength(iri: string): void {
        if (iri.length > this.#maxIriLength) {
            throw new RangeError(`IRI length (${iri.length}) exceeds maxIriLength (${this.#maxIriLength})`);
        }
    }

    #enterDepth(): void {
        if (++this.#depth > this.#maxDepth) {
            throw new RangeError(`Maximum nesting depth (${this.#maxDepth}) exceeded`);
        }
    }

    #pushQuad(quad: Quad): void {
        if (this.#maxQuads !== undefined && this.#totalQuads >= this.#maxQuads) {
            throw new RangeError(`Maximum quad count (${this.#maxQuads}) exceeded`);
        }
        this.#totalQuads++;
        if (this.#onQuad) {
            this.#onQuad(quad);
        } else {
            this.#quads.push(quad);
        }
    }

    /**
     * See turtleDoc in the Turtle grammar.
     * 
     * turtleDoc
     *    : statement* EOF
     *    ;
     *
     */
    #turtleDoc(): void {

        while (!this.#match('EOF') && !this.#isAtEnd()) {
            this.#statement();
        }

    }

    /**
     * See statement in the Turtle grammar.
     * 
     * statement
     *    : directive
     *    | triples '.'
     *    ;
     */
    #statement(): void {
        if (this.#isDirective()) {
            this.#directive();
        } else {
            this.#triples();
            this.#getNextExpectedToken(TokenType.DOT, "Expected '.' after triples");
        }
    }

    /**
     * See directive in the Turtle grammar.
     * 
     * directive
     *    : prefixID
     *    | base
     *    | sparqlPrefix
     *    | sparqlBase
     *    ;
     */
    #directive(): void {
        // directive: prefixID | base | version | sparqlPrefix | sparqlBase | sparqlVersion
        const token = this.#peek();
        switch (token.type) {
            case TokenType.AT_PREFIX:
                this.#prefixID();
                break;
            case TokenType.AT_BASE:
                this.#base();
                break;
            case TokenType.AT_VERSION:
                this.#version();
                break;
            case TokenType.PREFIX:
                this.#sparqlPrefix();
                break;
            case TokenType.BASE:
                this.#sparqlBase();
                break;
            case TokenType.VERSION:
                this.#sparqlVersion();
                break;
            default:
                throw new Error(`Unknown directive at position ${token.start}`);
        }
    }

    /**
     * See triples in the Turtle grammar.
     * 
     * triples
     *    : subject predicateObjectList
     *    | blankNodePropertyList predicateObjectList?
     *    | reifiedTriple predicateObjectList?
     *    ;
     */
    #triples(): void {
        if (this.#isBlankNodePropertyList()) {
            // Generate a blank node for the property list and use it as subject
            const subj = this.#blankNodePropertyList();
            if (this.#isPredicateObjectList()) {
                this.#predicateObjectList(subj);
            }
        } else if (this.#peek().type === TokenType.LTLT) {
            const subj = this.#reifiedTriple();
            if (this.#isPredicateObjectList()) {
                this.#predicateObjectList(subj);
            }
        } else {
            const subj = this.#subject();
            this.#predicateObjectList(subj);
        }
    }

    /**
     * See subject in the Turtle grammar.
     * 
     * subject
     *    : iri
     *    | BlankNode
     *    | collection
     *    ;
     */
    #subject(): NamedNode | BlankNode {
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            case TokenType.LPAR:
                return this.#collection();
            default:
                throw new Error(`Invalid subject at position ${token.start}`);
        }
    }

    /**
 * See iri in the Turtle grammar.
 * 
 * iri
 *    : IRIREF
 *    | PrefixedName
 *    ;
 * 
 * @returns The iri as a NamedNode.
 * 
 */
    #decodeAndValidateIriRef(raw: string): string {
        let iriValue = raw;
        if (iriValue.includes('\\')) {
            // Even with maximum escape compression (\UXXXXXXXX -> 1-2 UTF-16 code units),
            // raw lengths beyond 10x maxIriLength cannot decode within maxIriLength.
            if (raw.length > this.#maxIriLength * 10) {
                throw new RangeError(`IRI length exceeds maxIriLength (${this.#maxIriLength})`);
            }
            iriValue = this.#decodeUnicodeEscapes(iriValue);
        }
        this.#checkIriLength(iriValue);
        // Validate IRI characters (no control characters, space, <, >, ", {, }, |, ^, `, \)
        if (/[\x00-\x20<>"{}|^`\\]/.test(iriValue)) {
            throw new Error(`Invalid character in IRI: ${truncateForError(iriValue)}`);
        }
        return iriValue;
    }

    #iri(): NamedNode {
        const token = this.#peek();
        if (token.type === TokenType.IRIREF) {
            const t = this.#advance();
            const raw = this.#input.slice(t.start, t.end);

            // Check IRIREF cache
            const cached = this.#iriRefCache.get(raw);
            if (cached) return cached;

            const validated = this.#decodeAndValidateIriRef(raw);

            // If baseIRI is set and iriValue is relative, resolve it
            const iriValue = this.#baseIRI.resolve(validated);
            this.#checkIriLength(iriValue);
            const result = this.#factory.namedNode(iriValue);
            if (this.#iriRefCache.size < IRI_CACHE_MAX) {
                this.#iriRefCache.set(raw, result);
            }
            return result;
        }
        if (token.type === TokenType.PNAME_LN) {
            // PNAME_LN: PrefixedName e.g. prefix:local ex:foo
            const t = this.#advance();
            const raw = this.#input.slice(t.start, t.end);

            // Check prefixed-name cache first (common for predicates like schema:name)
            const cached = this.#pnameCache.get(raw);
            if (cached) {
                return cached;
            }

            const colonIndex = raw.indexOf(':');
            if (colonIndex === -1) {
                throw new Error(`Invalid prefixed name: ${truncateForError(raw)}`);
            }
            const prefix = raw.slice(0, colonIndex + 1);
            const local = raw.slice(colonIndex + 1);
            const base = this.#prefixes.get(prefix);
            if (base === undefined) {
                throw new Error(`Unknown prefix: ${truncateForError(prefix)}`);
            }
            // Unescape the local part according to Turtle rules
            const unescapedLocal = unescapePrefixedNameLocal(local);
            if (base.length + unescapedLocal.length > this.#maxIriLength) {
                throw new RangeError(`IRI length (${base.length + unescapedLocal.length}) exceeds maxIriLength (${this.#maxIriLength})`);
            }
            const result = this.#factory.namedNode(base + unescapedLocal);
            if (this.#pnameCache.size < IRI_CACHE_MAX) {
                this.#pnameCache.set(raw, result);
            }
            return result;
        }
        if (token.type === TokenType.PNAME_NS) {
            // PNAME_NS: PrefixedName e.g. prefix: or ex:
            const t = this.#advance();
            const prefixValue = this.#input.slice(t.start, t.end);

            // Check prefixed-name cache
            const cached = this.#pnameCache.get(prefixValue);
            if (cached) {
                return cached;
            }

            const iri = this.#prefixes.get(prefixValue);
            if (iri === undefined) {
                throw new Error(`Unknown prefix: ${truncateForError(prefixValue)}`);
            }
            const result = this.#factory.namedNode(iri);
            if (this.#pnameCache.size < IRI_CACHE_MAX) {
                this.#pnameCache.set(prefixValue, result);
            }
            return result;
        }
        else {
            throw new Error(`Expected IRI or PrefixedName at position ${token.start}`);
        }
    }

    /**
     * Decodes Unicode escapes in an IRI string.
     * Handles \uXXXX and \UXXXXXXXX escapes.
     * Optimized version using manual parsing instead of regex.
     */
    #decodeUnicodeEscapes(str: string): string {
        const len = str.length;
        const result: string[] = [];
        let i = 0;

        while (i < len) {
            if (str.charCodeAt(i) === 0x5C && i + 1 < len) { // '\\'
                const next = str.charCodeAt(i + 1);

                // Handle \uXXXX (4 hex digits)
                if (next === 0x75) { // 'u'
                    if (i + 6 > len) {
                        throw new Error(`Incomplete Unicode escape \\u in IRI`);
                    }
                    const hex = str.slice(i + 2, i + 6);
                    if (!/^[0-9A-Fa-f]{4}$/.test(hex)) {
                        throw new Error(`Invalid Unicode escape \\u${hex} in IRI`);
                    }
                    const codePoint = parseInt(hex, 16);
                    if ((codePoint >= 0xD800 && codePoint <= 0xDFFF) || codePoint > 0x10FFFF) {
                        throw new Error(`Invalid Unicode code point U+${hex} in IRI`);
                    }
                    result.push(String.fromCodePoint(codePoint));
                    i += 6;
                    continue;
                }
                // Handle \UXXXXXXXX (8 hex digits)
                else if (next === 0x55) { // 'U'
                    if (i + 10 > len) {
                        throw new Error(`Incomplete Unicode escape \\U in IRI`);
                    }
                    const hex = str.slice(i + 2, i + 10);
                    if (!/^[0-9A-Fa-f]{8}$/.test(hex)) {
                        throw new Error(`Invalid Unicode escape \\U${hex} in IRI`);
                    }
                    const codePoint = parseInt(hex, 16);
                    if ((codePoint >= 0xD800 && codePoint <= 0xDFFF) || codePoint > 0x10FFFF) {
                        throw new Error(`Invalid Unicode code point U+${hex} in IRI`);
                    }
                    result.push(String.fromCodePoint(codePoint));
                    i += 10;
                    continue;
                }
            }

            result.push(str.charAt(i));
            i++;
        }

        return result.join("");
    }
    /**
     * See blankNode in the Turtle grammar.
     * 
     * BlankNode
     *    : BLANK_NODE_LABEL
     *    | ANON
     *    ;
     * 
     * @returns The blank node.
     * 
     */
    #blankNode(): BlankNode {
        const token = this.#peek();
        if (token.type === TokenType.BLANK_NODE_LABEL) {
            // BLANK_NODE_LABEL: _:label e.g. _:foo
            const t = this.#advance();
            const label = this.#input.slice(t.start, t.end);
            return label ? this.#labeledBlankNode(label.slice(2)) : this.#newAnonymousBlankNode();
        }
        if (token.type === TokenType.ANON) {
            // ANON: [] e.g. []
            this.#advance();
            return this.#newAnonymousBlankNode();
        } else {
            throw new Error(`Expected BlankNode at position ${token.start}`);
        }
    }

    /**
     * See collection in the Turtle grammar.
     * 
     * collection
     *    : '(' object_* ')'
     *    ;
     * 
     * Collections are used to represent RDF Collections (linked lists of blank nodes).
     * The reason why why it can return a NamedNode is that the collection can be empty.
     * In that case, it returns the empty collection (http://www.w3.org/1999/02/22-rdf-syntax-ns#nil).
     * 
     * @returns The collection as a BlankNode or NamedNode.
     * 
     */
    #collection(): BlankNode | NamedNode {
        // collection: '(' object_* ')'
        this.#enterDepth();
        this.#getNextExpectedToken(TokenType.LPAR, "Expected '(' to start collection");
        const items: Quad_Object[] = [];

        while (!this.#isAtEnd() && this.#peek().type !== TokenType.RPAR) {
            const obj = this.#object_();
            if (obj) items.push(obj);
        }

        this.#getNextExpectedToken(TokenType.RPAR, "Expected ')' to end collection");
        this.#depth--;
        // Generate RDF Collection (linked list of blank nodes)
        if (items.length === 0) {
            return this.#rdfNil;
        }
        let head = this.#newAnonymousBlankNode();
        let current = head;
        for (let i = 0; i < items.length; i++) {
            this.#pushQuad(this.#factory.quad(
                current,
                this.#rdfFirst,
                items[i],
                this.#defaultGraph
            ));
            if (i === items.length - 1) {
                this.#pushQuad(this.#factory.quad(
                    current,
                    this.#rdfRest,
                    this.#rdfNil,
                    this.#defaultGraph
                ));
            } else {
                const next = this.#newAnonymousBlankNode();
                this.#pushQuad(this.#factory.quad(
                    current,
                    this.#rdfRest,
                    next,
                    this.#defaultGraph
                ));
                current = next;
            }
        }
        return head;
    }

    /**
     * See object_ in the Turtle grammar.
     * 
     * object_
     *    : iri | BlankNode | collection | blankNodePropertyList | literal
     *    ;
     * 
     * @returns The object as a NamedNode, BlankNode, Literal, or Quad.
     * 
     */
    #object_(): Quad_Object {
        // object_: iri | BlankNode | collection | blankNodePropertyList | literal
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            case TokenType.LPAR:
                return this.#collection();
            case TokenType.LBRACKET:
                return this.#blankNodePropertyList();
            case TokenType.STRING_LITERAL_QUOTE:
            case TokenType.STRING_LITERAL_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_QUOTE:
            case TokenType.INTEGER:
            case TokenType.DECIMAL:
            case TokenType.DOUBLE:
            case TokenType.TRUE:
            case TokenType.FALSE:
                return this.#literal();
            case TokenType.LTLT_LPAR:
                return this.#tripleTerm();
            case TokenType.LTLT:
                return this.#reifiedTriple();
            default:
                throw new Error(`Invalid object at position ${token.start}`);
        }
    }

    /**
     * See tripleTerm in the RDF 1.2 Turtle grammar.
     *
     * tripleTerm
     *    : '<<(' ttSubject verb ttObject ')>>'
     *    ;
     */
    #tripleTerm(): Quad {
        this.#enterDepth();
        this.#getNextExpectedToken(TokenType.LTLT_LPAR, "Expected '<<(' to start triple term");
        const subj = this.#ttSubject();
        const pred = this.#verb();
        const obj = this.#ttObject();
        this.#getNextExpectedToken(TokenType.RPAR_GTGT, "Expected ')>>' to end triple term");
        this.#depth--;
        return this.#factory.quad(subj, pred, obj);
    }

    /**
     * See ttSubject in the RDF 1.2 Turtle grammar.
     *
     * ttSubject
     *    : iri
     *    | BlankNode
     *    ;
     */
    #ttSubject(): NamedNode | BlankNode {
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            default:
                throw new Error(`Invalid triple term subject at position ${token.start}`);
        }
    }

    /**
     * See ttObject in the RDF 1.2 Turtle grammar.
     *
     * ttObject
     *    : iri
     *    | BlankNode
     *    | literal
     *    | tripleTerm
     *    ;
     */
    #ttObject(): Quad_Object {
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            case TokenType.STRING_LITERAL_QUOTE:
            case TokenType.STRING_LITERAL_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_QUOTE:
            case TokenType.INTEGER:
            case TokenType.DECIMAL:
            case TokenType.DOUBLE:
            case TokenType.TRUE:
            case TokenType.FALSE:
                return this.#literal();
            case TokenType.LTLT_LPAR:
                return this.#tripleTerm();
            default:
                throw new Error(`Invalid triple term object at position ${token.start}`);
        }
    }

    /**
     * See reifiedTriple in the RDF 1.2 Turtle grammar.
     *
     * reifiedTriple
     *    : '<<' rtSubject verb rtObject reifier? '>>'
     *    ;
     */
    #reifiedTriple(): NamedNode | BlankNode {
        this.#enterDepth();
        this.#getNextExpectedToken(TokenType.LTLT, "Expected '<<' to start reified triple");
        const subj = this.#rtSubject();
        const pred = this.#verb();
        const obj = this.#rtObject();
        const reifierTerm = this.#peek().type === TokenType.TILDE
            ? this.#reifier()
            : this.#newAnonymousBlankNode();
        this.#getNextExpectedToken(TokenType.GTGT, "Expected '>>' to end reified triple");
        this.#depth--;

        const tripleTerm = this.#factory.quad(subj, pred, obj, this.#defaultGraph);
        this.#pushQuad(this.#factory.quad(
            reifierTerm,
            this.#rdfReifies,
            tripleTerm,
            this.#defaultGraph
        ));
        return reifierTerm;
    }

    /**
     * See rtSubject in the RDF 1.2 Turtle grammar.
     *
     * rtSubject
     *    : iri
     *    | BlankNode
     *    | reifiedTriple
     *    ;
     */
    #rtSubject(): NamedNode | BlankNode {
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            case TokenType.LTLT:
                return this.#reifiedTriple();
            default:
                throw new Error(`Invalid reified triple subject at position ${token.start}`);
        }
    }

    /**
     * See rtObject in the RDF 1.2 Turtle grammar.
     *
     * rtObject
     *    : iri
     *    | BlankNode
     *    | literal
     *    | tripleTerm
     *    | reifiedTriple
     *    ;
     */
    #rtObject(): Quad_Object {
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            case TokenType.STRING_LITERAL_QUOTE:
            case TokenType.STRING_LITERAL_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_QUOTE:
            case TokenType.INTEGER:
            case TokenType.DECIMAL:
            case TokenType.DOUBLE:
            case TokenType.TRUE:
            case TokenType.FALSE:
                return this.#literal();
            case TokenType.LTLT_LPAR:
                return this.#tripleTerm();
            case TokenType.LTLT:
                return this.#reifiedTriple();
            default:
                throw new Error(`Invalid reified triple object at position ${token.start}`);
        }
    }

    /**
     * See reifier in the RDF 1.2 Turtle grammar.
     *
     * reifier
     *    : '~' (iri | BlankNode)?
     *    ;
     */
    #reifier(): NamedNode | BlankNode {
        this.#getNextExpectedToken(TokenType.TILDE, "Expected '~' for reifier");
        const token = this.#peek();
        switch (token.type) {
            case TokenType.IRIREF:
            case TokenType.PNAME_NS:
            case TokenType.PNAME_LN:
                return this.#iri();
            case TokenType.BLANK_NODE_LABEL:
            case TokenType.ANON:
                return this.#blankNode();
            default:
                return this.#newAnonymousBlankNode();
        }
    }

    /**
     * See literal in the Turtle grammar.
     * 
     * 
     * literal
     *    : rdfLiteral
     *    | NumericLiteral
     *    | BooleanLiteral
     *    ;
     * 
     * @returns The literal as a Literal.
     * 
     */
    #literal(): Literal {
        // literal: rdfLiteral | NumericLiteral | BooleanLiteral
        const token = this.#peek();
        switch (token.type) {
            case TokenType.STRING_LITERAL_QUOTE:
            case TokenType.STRING_LITERAL_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE:
            case TokenType.STRING_LITERAL_LONG_QUOTE:
                return this.#rdfLiteral();
            case TokenType.INTEGER:
            case TokenType.DECIMAL:
            case TokenType.DOUBLE:
                return this.#numericLiteral();
            case TokenType.TRUE:
            case TokenType.FALSE:
                return this.#booleanLiteral();
            default:
                throw new Error(`Invalid literal at position ${token.start}`);
        }
    }

    /** 
     * See rdfLiteral in the Turtle grammar.
     * 
     * 
     * rdfLiteral
     *    : String (LANGTAG | '^^' iri)?
     *    ;
     * 
     * @returns The literal as a Literal.
     * 
     */
    #rdfLiteral(): Literal {
        // rdfLiteral: String (LANGTAG | '^^' iri)?
        const t = this.#peek();
        this.#isString();
        let value = t.value || "";
        if (t.type === TokenType.STRING_LITERAL_QUOTE || t.type === TokenType.STRING_LITERAL_SINGLE_QUOTE) {
            // Unescape string according to Turtle rules
            //    value = this.escapeTurtleString(value);
        } else if (
            t.type === TokenType.STRING_LITERAL_LONG_QUOTE ||
            t.type === TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE
        ) {
            // Unescape long string according to Turtle rules
            //  value = value.replace(/\\/g, '\\\\');
            //      value = this.escapeTurtleString(value);
        }
        // Unicode escapes are already handled by the Lexer

        let language: string | undefined = undefined;
        let datatype: NamedNode | undefined = undefined;
        if (!this.#isAtEnd()) {
            const next = this.#peek();
            if (next.type === TokenType.LANGTAG) {
                const langToken = this.#advance();
                language = this.#input.slice(langToken.start + 1, langToken.end); // remove '@'
            } else if (next.type === TokenType.HAT_HAT) {
                this.#advance();
                datatype = this.#iri();
            }
        }
        if (language) {
            const dirIndex = language.indexOf('--');
            const langTag = dirIndex !== -1 ? language.slice(0, dirIndex) : language;
            if (!isValidLangTag(langTag)) {
                throw new Error(`Invalid language tag: ${truncateForError(langTag)}`);
            }
            if (dirIndex !== -1) {
                const direction = language.slice(dirIndex + 2) as 'ltr' | 'rtl';
                return this.#factory.literal(value, { language: langTag, direction });
            }
            return this.#factory.literal(value, langTag);
        } else if (datatype) {
            if (
                datatype.value === RDF_LANG_STRING ||
                datatype.value === RDF_DIR_LANG_STRING
            ) {
                throw new Error(`Datatype ${datatype.value} requires a language tag`);
            }
            return this.#factory.literal(value, datatype);
        } else {
            return this.#factory.literal(value);
        }
    }

    /**
     * Implements the String rule from the grammar:
     * 
     * String
     *    : STRING_LITERAL_QUOTE
     *    | STRING_LITERAL_SINGLE_QUOTE
     *    | STRING_LITERAL_LONG_SINGLE_QUOTE
     *    | STRING_LITERAL_LONG_QUOTE
     *    ;
     * 
     * This method checks if the current token is a string literal (of any type defined by the `String` grammar rule).
     * If it is, the token is consumed (advanced past). Otherwise, it throws an error.
     * 
     */
    #isString(): void {
        const type = this.#peek().type;
        if (
            type === TokenType.STRING_LITERAL_QUOTE ||
            type === TokenType.STRING_LITERAL_SINGLE_QUOTE ||
            type === TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE ||
            type === TokenType.STRING_LITERAL_LONG_QUOTE
        ) {
            this.#advance();
        } else {
            throw new Error(`Expected string literal at position ${this.#peek().start}`);
        }
    }

    /**
     * See numericLiteral in the Turtle grammar.
     * 
     * numericLiteral
     *    : INTEGER
     *    | DECIMAL
     *    | DOUBLE
     *    ;
     * 
     * This method checks if the current token is a numeric literal (of any type defined by the `numericLiteral` grammar rule).
     * If it is, the token is consumed (advanced past). Otherwise, it throws an error.
     * 
     * @returns The numeric literal as a Literal.
     * 
     */
    #numericLiteral(): Literal {
        const t = this.#peek();
        if (
            t.type === TokenType.INTEGER ||
            t.type === TokenType.DECIMAL ||
            t.type === TokenType.DOUBLE
        ) {
            this.#advance();
            const value = this.#input.slice(t.start, t.end);
            const datatype = t.type === TokenType.INTEGER
                ? this.#xsdInteger
                : t.type === TokenType.DECIMAL
                    ? this.#xsdDecimal
                    : this.#xsdDouble;
            return this.#factory.literal(value, datatype);
        } else {
            throw new Error(`Expected numeric literal at position ${t.start}`);
        }
    }

    /**
     * See booleanLiteral in the Turtle grammar.
     * 
     * booleanLiteral
     *    : 'true'
     *    | 'false'
     *    ;
     * 
     * This method checks if the current token is a boolean literal (of any type defined by the `booleanLiteral` grammar rule).
     * If it is, the token is consumed (advanced past). Otherwise, it throws an error.
     * 
     * @returns The boolean literal as a Literal.
     * 
     */
    #booleanLiteral(): Literal {
        // BooleanLiteral: 'true' | 'false'
        const t = this.#peek();
        if (t.type === TokenType.TRUE || t.type === TokenType.FALSE) {
            this.#advance();
            const value = this.#input.slice(t.start, t.end);
            return this.#factory.literal(value, this.#xsdBoolean);
        } else {
            throw new Error(`Expected boolean literal at position ${t.start}`);
        }
    }

    /**
     * See predicateObjectList in the Turtle grammar.
     * 
     * predicateObjectList
     *    : verb objectList (';' (verb objectList)?)*
     *    ;
     * 
     * @returns The predicate object list as a PredicateObjectList.
     * 
     */
    #predicateObjectList(subject: NamedNode | BlankNode): void {
        let pred = this.#verb();
        this.#objectList(subject, pred);
        while (this.#match(TokenType.SEMICOLON)) {
            const nextToken = this.#peek();
            if (
                !this.#isAtEnd() &&
                nextToken.type !== TokenType.DOT &&
                nextToken.type !== TokenType.RBRACKET &&
                nextToken.type !== TokenType.PIPE_RBRACE &&
                nextToken.type !== TokenType.SEMICOLON
            ) {
                pred = this.#verb();
                this.#objectList(subject, pred);
            }
        }
    }

    /**
     * See objectList in the Turtle grammar.
     * 
     * objectList
     *    : object_ annotation (',' object_ annotation)*
     *    ;
     * 
     * This method takes a subject and a predicate as arguments and adds the object list to the quad list.
     * 
     * @param subject The subject of the object list.
     * @param predicate The predicate of the object list.
     * 
     */
    #objectList(subject: NamedNode | BlankNode, predicate: NamedNode): void {
        let obj = this.#object_();
        if (subject && predicate && obj) {
            const quad = this.#factory.quad(subject, predicate, obj, this.#defaultGraph);
            this.#pushQuad(quad);
            const nextType = this.#peek().type;
            if (nextType === TokenType.TILDE || nextType === TokenType.LBRACE_PIPE) {
                this.#annotation(quad);
            }
        }
        while (this.#match(TokenType.COMMA)) {
            obj = this.#object_();
            if (subject && predicate && obj) {
                const quad = this.#factory.quad(subject, predicate, obj, this.#defaultGraph);
                this.#pushQuad(quad);
                const nextType = this.#peek().type;
                if (nextType === TokenType.TILDE || nextType === TokenType.LBRACE_PIPE) {
                    this.#annotation(quad);
                }
            }
        }
    }

    /**
     * See annotation in the RDF 1.2 Turtle grammar.
     *
     * annotation
     *    : (reifier | annotationBlock)*
     *    ;
     */
    #annotation(tripleTerm: Quad): void {
        const rdfReifies = this.#rdfReifies;
        while (this.#peek().type === TokenType.TILDE || this.#peek().type === TokenType.LBRACE_PIPE) {
            if (this.#peek().type === TokenType.TILDE) {
                const reifierTerm = this.#reifier();
                this.#pushQuad(this.#factory.quad(reifierTerm, rdfReifies, tripleTerm, this.#defaultGraph));
                if (this.#peek().type === TokenType.LBRACE_PIPE) {
                    this.#annotationBlock(reifierTerm);
                }
            } else {
                const reifierTerm = this.#newAnonymousBlankNode();
                this.#pushQuad(this.#factory.quad(reifierTerm, rdfReifies, tripleTerm, this.#defaultGraph));
                this.#annotationBlock(reifierTerm);
            }
        }
    }

    /**
     * See annotationBlock in the RDF 1.2 Turtle grammar.
     *
     * annotationBlock
     *    : '{|' predicateObjectList '|}'
     *    ;
     */
    #annotationBlock(reifierTerm: NamedNode | BlankNode): void {
        this.#enterDepth();
        this.#getNextExpectedToken(TokenType.LBRACE_PIPE, "Expected '{|' to start annotation block");
        this.#predicateObjectList(reifierTerm);
        this.#getNextExpectedToken(TokenType.PIPE_RBRACE, "Expected '|}' to end annotation block");
        this.#depth--;
    }

    /**
     * See verb in the Turtle grammar.
     * 
     * verb
     *    : predicate
     *    | 'a'
     *    ;
    * 
     * @returns The verb (the predicate) as a NamedNode. 
     * 
     */
    #verb(): NamedNode {
        if (this.#peek().type === TokenType.A) {
            this.#advance();
            // 'a' is shorthand for rdf:type
            return this.#rdfType;
        } else {
            return this.#predicate();
        }
    }

    /**
     * See predicate in the Turtle grammar.
     * 
     * predicate
     *    : iri
     *    ;
     * 
     * @returns The predicate as a Node.
     * 
     */
    #predicate(): NamedNode {
        return this.#iri();
    }

    /**
     * See blankNodePropertyList in the Turtle grammar.
     * 
     * blankNodePropertyList
     *    : '[' predicateObjectList ']'
     *    ;
     * 
     * @returns The blank node property list as a BlankNodePropertyList.
     * 
     */
    #blankNodePropertyList(): BlankNode {
        this.#enterDepth();
        this.#getNextExpectedToken(TokenType.LBRACKET, "Expected '[' to start blank node property list");
        const bnode = this.#newAnonymousBlankNode();
        this.#predicateObjectList(bnode);
        this.#getNextExpectedToken(TokenType.RBRACKET, "Expected ']' to end blank node property list");
        this.#depth--;
        return bnode;
    }

    /**
     * Checks if the next token is a blank node property list.
     * 
     * @returns True if the next token is a blank node property list.
     * 
     */
    #isBlankNodePropertyList(): boolean {
        return this.#peek().type === TokenType.LBRACKET;
    }

    /**
     * Checks if the next token is a predicate object list.
     * 
     * @returns True if the next token is a predicate object list.
     * 
     */
    #isPredicateObjectList(): boolean {
        // According to grammar: verb = predicate | 'a'
        // predicate = iri
        // iri = IRIREF | PrefixedName (PNAME_NS, PNAME_LN, PREFixedName)
        const type = this.#peek().type;
        return (
            type === TokenType.IRIREF ||
            type === TokenType.PNAME_NS ||
            type === TokenType.PNAME_LN ||
            type === TokenType.A
        );
    }

    // --- Directive rules ---

    /**
     * See prefixID in the Turtle grammar.
     * 
     * prefixID
     *    : '@prefix' PNAME_NS IRIREF '.'
     *    ;
     * 
     * This method sets a prefix mapping for the document. It is used to resolve IRIs in the document.
     * 
     */
    #prefixID(): void {
        this.#getNextExpectedToken(TokenType.AT_PREFIX, "Expected '@prefix'");
        const prefixToken = this.#getNextExpectedToken(TokenType.PNAME_NS, "Expected prefix name (PNAME_NS)");
        const iriToken = this.#getNextExpectedToken(TokenType.IRIREF, "Expected IRIREF after prefix name");
        this.#getNextExpectedToken(TokenType.DOT, "Expected '.' after prefixID");
        const prefix = this.#input.slice(prefixToken.start, prefixToken.end);
        const iri = this.#decodeAndValidateIriRef(this.#input.slice(iriToken.start, iriToken.end));
        const resolved = this.#baseIRI.resolve(iri);
        this.#checkIriLength(resolved);
        if (this.#prefixes.has(prefix)) {
            this.#pnameCache.clear();
        } else if (this.#prefixes.size >= this.#maxPrefixes) {
            throw new RangeError(`Maximum prefix count (${this.#maxPrefixes}) exceeded`);
        }
        this.#prefixes.set(prefix, resolved);
        if (this.#onPrefix) {
            this.#onPrefix(prefix.slice(0, -1), this.#factory.namedNode(resolved));
        }
    }

    /**
     * See base in the Turtle grammar.
     * 
     * base
     *    : '@base' IRIREF '.'
     *    ;
     * 
     * This method sets the base IRI for the document. It is used to resolve relative IRIs in the document.
     * 
     */
    #base(): void {
        this.#getNextExpectedToken(TokenType.AT_BASE, "Expected '@base'");
        const iriToken = this.#getNextExpectedToken(TokenType.IRIREF, "Expected IRIREF after '@base'");
        this.#getNextExpectedToken(TokenType.DOT, "Expected '.' after base directive");
        const iriValue = this.#decodeAndValidateIriRef(this.#input.slice(iriToken.start, iriToken.end));
        this.#baseIRI.setBase(iriValue, this.#maxIriLength);
        this.#iriRefCache.clear(); // Clear cache as relative IRIs will resolve differently
    }

    /**
     * See sparqlPrefix in the Turtle grammar.
     * 
     * sparqlPrefix
     *    : 'PREFIX' PNAME_NS IRIREF
     *    ;
     * 
     * This method sets a prefix mapping for the document. It is used to resolve IRIs in the document.
     * 
     */
    #sparqlPrefix(): void {
        this.#getNextExpectedToken(TokenType.PREFIX, "Expected 'PREFIX'");
        const prefixToken = this.#getNextExpectedToken(TokenType.PNAME_NS, "Expected prefix name (PNAME_NS)");
        const iriToken = this.#getNextExpectedToken(TokenType.IRIREF, "Expected IRIREF after prefix name");
        const prefix = this.#input.slice(prefixToken.start, prefixToken.end);
        const iri = this.#decodeAndValidateIriRef(this.#input.slice(iriToken.start, iriToken.end));
        const resolved = this.#baseIRI.resolve(iri);
        this.#checkIriLength(resolved);
        if (this.#prefixes.has(prefix)) {
            this.#pnameCache.clear();
        } else if (this.#prefixes.size >= this.#maxPrefixes) {
            throw new RangeError(`Maximum prefix count (${this.#maxPrefixes}) exceeded`);
        }
        this.#prefixes.set(prefix, resolved);
        if (this.#onPrefix) {
            this.#onPrefix(prefix.slice(0, -1), this.#factory.namedNode(resolved));
        }
    }

    /**
     * See sparqlBase in the Turtle grammar.
     * 
     * sparqlBase
     *    : 'BASE' IRIREF
     *    ;
     * 
     * This method sets the base IRI for the document. It is used to resolve relative IRIs in the document.
     * 
     */
    #sparqlBase(): void {
        this.#getNextExpectedToken(TokenType.BASE, "Expected 'BASE'");
        const iriToken = this.#getNextExpectedToken(TokenType.IRIREF, "Expected IRIREF after 'BASE'");
        const iriValue = this.#decodeAndValidateIriRef(this.#input.slice(iriToken.start, iriToken.end));
        this.#baseIRI.setBase(iriValue, this.#maxIriLength);
        this.#iriRefCache.clear(); // Clear cache as relative IRIs will resolve differently
    }

    /**
     * See version in the RDF 1.2 Turtle grammar.
     *
     * version
     *    : '@version' VersionSpecifier '.'
     *    ;
     */
    #version(): void {
        this.#getNextExpectedToken(TokenType.AT_VERSION, "Expected '@version'");
        this.#versionSpecifier();
        this.#getNextExpectedToken(TokenType.DOT, "Expected '.' after version directive");
    }

    /**
     * See sparqlVersion in the RDF 1.2 Turtle grammar.
     *
     * sparqlVersion
     *    : 'VERSION' VersionSpecifier
     *    ;
     */
    #sparqlVersion(): void {
        this.#getNextExpectedToken(TokenType.VERSION, "Expected 'VERSION'");
        this.#versionSpecifier();
    }

    /**
     * See VersionSpecifier in the RDF 1.2 Turtle grammar.
     *
     * VersionSpecifier
     *    : STRING_LITERAL_QUOTE
     *    | STRING_LITERAL_SINGLE_QUOTE
     *    ;
     */
    #versionSpecifier(): string {
        const token = this.#peek();
        if (
            token.type === TokenType.STRING_LITERAL_QUOTE ||
            token.type === TokenType.STRING_LITERAL_SINGLE_QUOTE
        ) {
            const t = this.#advance();
            return t.value || "";
        }
        throw new Error(`Expected version string literal at position ${token.start}`);
    }

    /**
     * Checks if the next token is a directive.
     * 
     * @returns True if the next token is a directive.
     * 
     */
    #isDirective(): boolean {
        const type = this.#peek().type;
        return (
            type === TokenType.AT_PREFIX ||
            type === TokenType.AT_BASE ||
            type === TokenType.AT_VERSION ||
            type === TokenType.PREFIX ||
            type === TokenType.BASE ||
            type === TokenType.VERSION
        );
    }


    // --- Utility methods ---


    #match(type: string): boolean {
        if (this.#isAtEnd()) return false;
        if (this.#peek().type === type) {
            this.#advance();
            return true;
        }
        return false;
    }

    /**
     * Consumes the next token if it matches the expected type.
     * It throws an error if the next token does not match the expected type.
     * 
     * @param type The expected token type.
     * @param errorMessage The error message to display if the next token does not match the expected type.
     * @returns The next token.
     */
    #getNextExpectedToken(type: string, errorMessage: string): Token {
        if (this.#peek().type === type) {
            return this.#advance();
        }
        throw new Error(errorMessage + ` at position ${this.#peek().start}`);
    }

    /**
     * Consumes the next token and returns it.
     * 
     * @returns The next token.
     */
    #advance(): Token {
        const token = this.#peek();
        this.#peekedToken = null;
        return token;
    }

    /**
     * Returns the next token without consuming it.
     * 
     * @returns The next token.
     */
    #peek(): Token {
        if (!this.#peekedToken) {
            const t = this.#lexer.nextToken();
            if (t) {
                this.#peekedToken = t;
            } else {
                // Should not happen if lexer returns EOF token
                throw new Error("Unexpected end of input");
            }
        }
        return this.#peekedToken;
    }

    /**
     * Checks if the next token is the end of the input.
     * 
     * @returns True if the next token is the end of the input.
     * 
     */
    #isAtEnd(): boolean {
        return this.#peek().type === TokenType.EOF;
    }

    get rdfEnvironment() {
        return factory;
    }
}

function validateRawIriCharacters(iri: string): void {
    if (/[\x00-\x20<>"{}|^`\\]/.test(iri)) {
        throw new Error(`Invalid character in base IRI: ${truncateForError(iri)}`);
    }
    for (let i = 0; i < iri.length; i++) {
        const c = iri.charCodeAt(i);
        if (c >= 0xD800 && c <= 0xDBFF) {
            if (i + 1 >= iri.length) {
                throw new Error(`Invalid surrogate pair in base IRI`);
            }
            const low = iri.charCodeAt(i + 1);
            if (low < 0xDC00 || low > 0xDFFF) {
                throw new Error(`Invalid surrogate pair in base IRI`);
            }
            i++;
        } else if (c >= 0xDC00 && c <= 0xDFFF) {
            throw new Error(`Lone low surrogate in base IRI`);
        }
    }
}

function validateLimit(name: string, value: number, min: number): number {
    if (!Number.isInteger(value) || value < min) {
        throw new RangeError(`${name} must be an integer >= ${min}`);
    }
    return value;
}

function truncateForError(str: string, maxLen = 64): string {
    const clean = str.length > maxLen ? str.slice(0, maxLen) + '...' : str;
    return clean.replace(/[\x00-\x1F\x7F]/g, '?');
}

function isValidLangTag(tag: string): boolean {
    const len = tag.length;
    if (len === 0) return false;
    let subtagLen = 0;
    let isFirst = true;
    for (let i = 0; i < len; i++) {
        const c = tag.charCodeAt(i);
        if (c === 0x2D) { // '-'
            if (subtagLen === 0 || subtagLen > 8) return false;
            subtagLen = 0;
            isFirst = false;
        } else if (
            (c >= 0x41 && c <= 0x5A) ||
            (c >= 0x61 && c <= 0x7A) ||
            (!isFirst && c >= 0x30 && c <= 0x39)
        ) {
            subtagLen++;
            if (subtagLen > 8) return false;
        } else {
            return false;
        }
    }
    return subtagLen > 0 && subtagLen <= 8;
}