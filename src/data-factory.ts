import type {
    BaseQuad,
    BlankNode,
    DataFactory,
    DefaultGraph,
    DirectionalLanguage,
    Literal,
    NamedNode,
    Quad,
    Quad_Graph,
    Quad_Object,
    Quad_Predicate,
    Quad_Subject,
    Term,
    Variable,
} from "@rdfjs/types";

class NamedNodeImpl<Iri extends string = string> implements NamedNode<Iri> {
    readonly termType = "NamedNode" as const;
    readonly value: Iri;

    constructor(value: Iri) {
        this.value = value;
    }

    equals(other: Term | null | undefined): boolean {
        return !!other && other.termType === "NamedNode" && other.value === this.value;
    }
}

class BlankNodeImpl implements BlankNode {
    readonly termType = "BlankNode" as const;
    readonly value: string;

    constructor(value: string) {
        this.value = value;
    }

    equals(other: Term | null | undefined): boolean {
        return !!other && other.termType === "BlankNode" && other.value === this.value;
    }
}

const XSD_STRING = new NamedNodeImpl("http://www.w3.org/2001/XMLSchema#string");
const RDF_LANG_STRING = new NamedNodeImpl("http://www.w3.org/1999/02/22-rdf-syntax-ns#langString");
const RDF_DIR_LANG_STRING = new NamedNodeImpl("http://www.w3.org/1999/02/22-rdf-syntax-ns#dirLangString");

class LiteralImpl implements Literal {
    readonly termType = "Literal" as const;
    readonly value: string;
    readonly language: string;
    readonly direction: "ltr" | "rtl" | "";
    readonly datatype: NamedNode;

    constructor(
        value: string,
        language: string,
        datatype: NamedNode,
        direction: "ltr" | "rtl" | "" = ""
    ) {
        this.value = value;
        this.language = language;
        this.direction = direction;
        this.datatype = datatype;
    }

    equals(other: Term | null | undefined): boolean {
        return (
            !!other &&
            other.termType === "Literal" &&
            other.value === this.value &&
            other.language === this.language &&
            (other.direction ?? "") === this.direction &&
            this.datatype.equals(other.datatype)
        );
    }
}

class VariableImpl implements Variable {
    readonly termType = "Variable" as const;
    readonly value: string;

    constructor(value: string) {
        this.value = value;
    }

    equals(other: Term | null | undefined): boolean {
        return !!other && other.termType === "Variable" && other.value === this.value;
    }
}

class DefaultGraphImpl implements DefaultGraph {
    readonly termType = "DefaultGraph" as const;
    readonly value = "" as const;

    equals(other: Term | null | undefined): boolean {
        return !!other && other.termType === "DefaultGraph";
    }
}

const DEFAULT_GRAPH = new DefaultGraphImpl();

const MAX_TERM_DEPTH = 256;
const MAX_TERM_VISITS = 65536;

interface TraversalBudget {
    visits: number;
}

function truncateForError(str: string, maxLen = 64): string {
    const clean = str.length > maxLen ? str.slice(0, maxLen) + "..." : str;
    return clean.replace(/[\x00-\x1F\x7F]/g, "?");
}

function termsEqual(
    a: Term | null | undefined,
    b: Term | null | undefined,
    depth: number,
    budget: TraversalBudget
): boolean {
    if (++budget.visits > MAX_TERM_VISITS) {
        throw new RangeError(`Maximum term comparison budget (${MAX_TERM_VISITS}) exceeded`);
    }
    if (!a || !b) {
        return false;
    }
    if (a === b) {
        return true;
    }
    if (a.termType !== b.termType) {
        return false;
    }
    if (a.termType === "Quad") {
        if (depth >= MAX_TERM_DEPTH) {
            throw new RangeError(`Maximum term nesting depth (${MAX_TERM_DEPTH}) exceeded`);
        }
        const qa = a as BaseQuad;
        const qb = b as BaseQuad;
        return (
            termsEqual(qa.subject, qb.subject, depth + 1, budget) &&
            termsEqual(qa.predicate, qb.predicate, depth + 1, budget) &&
            termsEqual(qa.object, qb.object, depth + 1, budget) &&
            termsEqual(qa.graph, qb.graph, depth + 1, budget)
        );
    }
    return a.equals(b);
}

class QuadImpl implements Quad {
    readonly termType = "Quad" as const;
    readonly value = "" as const;
    readonly subject: Quad_Subject;
    readonly predicate: Quad_Predicate;
    readonly object: Quad_Object;
    readonly graph: Quad_Graph;

    constructor(
        subject: Quad_Subject,
        predicate: Quad_Predicate,
        object: Quad_Object,
        graph: Quad_Graph = DEFAULT_GRAPH
    ) {
        this.subject = subject;
        this.predicate = predicate;
        this.object = object;
        this.graph = graph;
    }

    equals(other: Term | null | undefined): boolean {
        return termsEqual(this, other, 0, { visits: 0 });
    }
}

let blankNodeCounter = 0;

function fromTerm(original: NamedNode): NamedNode;
function fromTerm(original: BlankNode): BlankNode;
function fromTerm(original: Literal): Literal;
function fromTerm(original: Variable): Variable;
function fromTerm(original: DefaultGraph): DefaultGraph;
function fromTerm(original: BaseQuad): Quad;
function fromTerm(original: Term): Term {
    return fromTermWithDepth(original, 0, { visits: 0 });
}

function fromTermWithDepth(original: Term, depth: number, budget: TraversalBudget): Term {
    if (++budget.visits > MAX_TERM_VISITS) {
        throw new RangeError(`Maximum term conversion budget (${MAX_TERM_VISITS}) exceeded`);
    }
    if (depth > MAX_TERM_DEPTH) {
        throw new RangeError(`Maximum term nesting depth (${MAX_TERM_DEPTH}) exceeded`);
    }
    switch (original.termType) {
        case "NamedNode":
            return new NamedNodeImpl(original.value);
        case "BlankNode":
            return new BlankNodeImpl(original.value);
        case "Literal":
            if (original.direction === "ltr" || original.direction === "rtl") {
                return new LiteralImpl(
                    original.value,
                    original.language,
                    RDF_DIR_LANG_STRING,
                    original.direction
                );
            }
            if (original.language) {
                return new LiteralImpl(original.value, original.language, RDF_LANG_STRING);
            }
            return new LiteralImpl(original.value, "", new NamedNodeImpl(original.datatype.value));
        case "Variable":
            return new VariableImpl(original.value);
        case "DefaultGraph":
            return DEFAULT_GRAPH;
        case "Quad":
            return fromQuadWithDepth(original as Quad, depth + 1, budget);
        default:
            throw new TypeError(
                `Unsupported RDF termType: ${truncateForError(String((original as { termType?: unknown })?.termType))}`
            );
    }
}

function fromQuad(original: Quad): Quad {
    return fromQuadWithDepth(original, 0, { visits: 0 });
}

function fromQuadWithDepth(original: Quad, depth: number, budget: TraversalBudget): Quad {
    if (++budget.visits > MAX_TERM_VISITS) {
        throw new RangeError(`Maximum term conversion budget (${MAX_TERM_VISITS}) exceeded`);
    }
    if (depth > MAX_TERM_DEPTH) {
        throw new RangeError(`Maximum term nesting depth (${MAX_TERM_DEPTH}) exceeded`);
    }
    return new QuadImpl(
        fromTermWithDepth(original.subject, depth, budget) as Quad_Subject,
        fromTermWithDepth(original.predicate, depth, budget) as Quad_Predicate,
        fromTermWithDepth(original.object, depth, budget) as Quad_Object,
        fromTermWithDepth(original.graph, depth, budget) as Quad_Graph
    );
}

/**
 * Lightweight, zero-dependency RDF/JS DataFactory (supporting RDF 1.1 & 1.2).
 */
export const dataFactory: DataFactory = {
    namedNode<Iri extends string = string>(value: Iri): NamedNode<Iri> {
        return new NamedNodeImpl(value);
    },

    blankNode(value?: string): BlankNode {
        return new BlankNodeImpl(value !== undefined ? value : `b${++blankNodeCounter}`);
    },

    literal(value: string, languageOrDatatype?: string | NamedNode | DirectionalLanguage): Literal {
        if (languageOrDatatype === undefined || languageOrDatatype === "") {
            return new LiteralImpl(value, "", XSD_STRING);
        }
        if (typeof languageOrDatatype === "string") {
            return new LiteralImpl(value, languageOrDatatype, RDF_LANG_STRING);
        }
        if ("termType" in languageOrDatatype) {
            return new LiteralImpl(value, "", languageOrDatatype);
        }
        const dir = languageOrDatatype.direction;
        if (dir === "ltr" || dir === "rtl") {
            return new LiteralImpl(value, languageOrDatatype.language, RDF_DIR_LANG_STRING, dir);
        }
        if (languageOrDatatype.language) {
            return new LiteralImpl(value, languageOrDatatype.language, RDF_LANG_STRING);
        }
        return new LiteralImpl(value, "", XSD_STRING);
    },

    variable(value: string): Variable {
        return new VariableImpl(value);
    },

    defaultGraph(): DefaultGraph {
        return DEFAULT_GRAPH;
    },

    quad(
        subject: Quad_Subject,
        predicate: Quad_Predicate,
        object: Quad_Object,
        graph: Quad_Graph = DEFAULT_GRAPH
    ): Quad {
        return new QuadImpl(subject, predicate, object, graph);
    },

    fromTerm,
    fromQuad,
};
