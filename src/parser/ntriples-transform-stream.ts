import type { Quad } from "@rdfjs/types";
import { NTriplesParser, PARSE_NT_CHUNK } from "./ntriples-parser.js";
import type { NTriplesParserOptions } from "./ntriples-parser.js";
import { createStringReadableStream } from "./string-stream.js";

export interface NTriplesTransformStreamOptions extends Omit<NTriplesParserOptions, "onQuad"> {
    /** Maximum unparsed line buffer size in characters before aborting the stream (default: 16 MB). */
    maxBufferSize?: number;
}

const DEFAULT_MAX_BUFFER_SIZE = 16 * 1024 * 1024;

function createLineTransformTransformer(
    options: NTriplesTransformStreamOptions | undefined,
    allowGraph: boolean
): Transformer<string, Quad> {
    const maxBufferSize = options?.maxBufferSize ?? DEFAULT_MAX_BUFFER_SIZE;
    if (!Number.isInteger(maxBufferSize) || maxBufferSize < 1) {
        throw new RangeError("maxBufferSize must be an integer >= 1");
    }

    const parser = new NTriplesParser(options, allowGraph);
    const maxInputLength = options?.maxInputLength;
    let chunks: string[] = [];
    let bufferedLength = 0;
    let totalStreamLength = 0;

    const clearBuffer = () => {
        chunks = [];
        bufferedLength = 0;
    };

    return {
        transform(chunk: string, controller: TransformStreamDefaultController<Quad>) {
            if (maxInputLength !== undefined) {
                totalStreamLength += chunk.length;
                if (totalStreamLength > maxInputLength) {
                    clearBuffer();
                    controller.error(
                        new RangeError(`Input length (${totalStreamLength}) exceeds maxInputLength (${maxInputLength})`)
                    );
                    return;
                }
            }

            if (bufferedLength + chunk.length > maxBufferSize) {
                clearBuffer();
                controller.error(
                    new RangeError(`Stream buffer size exceeded maxBufferSize (${maxBufferSize})`)
                );
                return;
            }

            // N-Triples & N-Quads statements are strictly single-line (no unescaped LF/CR inside tokens).
            const lastLF = chunk.lastIndexOf("\n");
            const lastCR = chunk.lastIndexOf("\r");
            const lastEOL = lastLF > lastCR ? lastLF : lastCR;

            if (lastEOL !== -1) {
                const splitEnd = lastEOL + 1;
                const prefix = chunks.length > 0 ? chunks.join("") : "";
                const ready = prefix + chunk.slice(0, splitEnd);
                const tail = chunk.slice(splitEnd);
                chunks = tail.length > 0 ? [tail] : [];
                bufferedLength = tail.length;

                try {
                    parser[PARSE_NT_CHUNK](ready, (quad) => controller.enqueue(quad));
                } catch (e) {
                    clearBuffer();
                    controller.error(e instanceof Error ? e : new Error(String(e)));
                }
            } else if (chunk.length > 0) {
                chunks.push(chunk);
                bufferedLength += chunk.length;
            }
        },
        flush(controller: TransformStreamDefaultController<Quad>) {
            if (bufferedLength > 0) {
                const remaining = chunks.join("");
                clearBuffer();
                try {
                    parser[PARSE_NT_CHUNK](remaining, (quad) => controller.enqueue(quad));
                } catch (e) {
                    controller.error(e instanceof Error ? e : new Error(String(e)));
                }
            } else {
                clearBuffer();
            }
        },
    };
}

/**
 * A WHATWG TransformStream for line-by-line streaming of RDF 1.1 & 1.2 N-Triples into RDF/JS Quads.
 * Uses constant memory for multi-GB streams and runs natively in browsers, Node.js 18+, Deno, Bun,
 * and Cloudflare Workers.
 */
export class NTriplesTransformStream extends TransformStream<string, Quad> {
    constructor(options?: NTriplesTransformStreamOptions) {
        super(createLineTransformTransformer(options, false));
    }

    /**
     * Convenience helper that streams an N-Triples string through an `NTriplesTransformStream`
     * in lazy 64 KB chunks and returns the resulting `ReadableStream<Quad>`.
     */
    static fromString(input: string, options?: NTriplesTransformStreamOptions): ReadableStream<Quad> {
        return createStringReadableStream(input).pipeThrough(new NTriplesTransformStream(options));
    }
}

/**
 * A WHATWG TransformStream for line-by-line streaming of RDF 1.1 & 1.2 N-Quads into RDF/JS Quads.
 * Uses constant memory for multi-GB streams and runs natively in browsers, Node.js 18+, Deno, Bun,
 * and Cloudflare Workers.
 */
export class NQuadsTransformStream extends TransformStream<string, Quad> {
    constructor(options?: NTriplesTransformStreamOptions) {
        super(createLineTransformTransformer(options, true));
    }

    /**
     * Convenience helper that streams an N-Quads string through an `NQuadsTransformStream`
     * in lazy 64 KB chunks and returns the resulting `ReadableStream<Quad>`.
     */
    static fromString(input: string, options?: NTriplesTransformStreamOptions): ReadableStream<Quad> {
        return createStringReadableStream(input).pipeThrough(new NQuadsTransformStream(options));
    }
}
