import type { DataFactory, NamedNode } from "@rdfjs/types";

export interface TurtleParserOptions {
    factory?: DataFactory;
    baseIri?: string;
    /** Optional callback invoked whenever a `@prefix` or `PREFIX` directive is parsed (`prefix` has no trailing `:`). */
    onPrefix?: (prefix: string, iri: NamedNode) => void;
    /** Maximum nesting depth for recursive constructs (default: 256). */
    maxDepth?: number;
    /** Maximum input length in characters (default: unlimited). Enforced cumulatively across stream chunks. */
    maxInputLength?: number;
    /** Maximum number of quads emitted per parse() call or stream (default: unlimited). */
    maxQuads?: number;
    /** Maximum length in characters for any IRI (base, prefix, or resolved) (default: 16384). */
    maxIriLength?: number;
    /** Maximum number of distinct prefix bindings allowed per document/stream (default: 4096). */
    maxPrefixes?: number;
    /**
     * When true, preserves raw explicit blank node labels (`_:foo` -> `foo`) instead of
     * scoping them uniquely per document (default: false, per W3C Turtle §2.6).
     */
    preserveBlankNodeLabels?: boolean;
}