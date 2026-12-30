import type { Quad } from "@rdfjs/types";
import { TurtleParser, PARSE_CHUNK } from "./turtle-parser.js";
import type { TurtleParserOptions } from "./model/parser-options.js";
import { createStringReadableStream } from "./string-stream.js";

export interface TurtleTransformStreamOptions extends TurtleParserOptions {
    /** Maximum unparsed buffer size in characters before aborting the stream (default: 16 MB). */
    maxBufferSize?: number;
}

const DEFAULT_MAX_BUFFER_SIZE = 16 * 1024 * 1024;

const enum ScanState {
    NORMAL = 0,
    NORMAL_ESC = 1,
    COMMENT = 2,
    OPEN_QUOTE_1 = 3,
    OPEN_QUOTE_2 = 4,
    SHORT_STRING = 5,
    SHORT_STRING_ESC = 6,
    LONG_STRING = 7,
    LONG_STRING_ESC = 8,
    LONG_CLOSE_1 = 9,
    LONG_CLOSE_2 = 10,
    OPEN_LT = 11,
    IRI = 12,
    IRI_ESC = 13,
    CLOSE_GT = 14,
    OPEN_LBRACE = 15,
    OPEN_PIPE = 16,
    AFTER_DOT = 17,
}

/**
 * Incremental O(N) scanner that scans each incoming chunk in isolation without
 * concatenating or rescanning previously buffered chunks, avoiding V8 ConsString
 * flattening overhead while locating top-level statement terminators ('.' followed
 * by whitespace or '#').
 */
class IncrementalStatementScanner {
    #state: ScanState = ScanState.NORMAL;
    #quoteChar: number = 0;
    #depth: number = 0;

    reset(): void {
        this.#state = ScanState.NORMAL;
        this.#quoteChar = 0;
        this.#depth = 0;
    }

    /**
     * Scans only `chunk` starting at index 0 using the persisted scanner state.
     * Returns the index within `chunk` (0..chunk.length) of the latest safe statement
     * boundary, or -1 if no safe boundary was completed during this chunk.
     * A return value of 0 means the previous chunk ended with '.' and `chunk[0]`
     * is whitespace or '#'.
     */
    scanChunk(chunk: string): number {
        const len = chunk.length;
        let i = 0;
        let lastSafeEnd = -1;

        while (i < len) {
            const c = chunk.charCodeAt(i);

            switch (this.#state) {
                case ScanState.NORMAL:
                    if (c === 0x23) { // '#'
                        this.#state = ScanState.COMMENT;
                    } else if (c === 0x22 || c === 0x27) { // '"' or "'"
                        this.#quoteChar = c;
                        this.#state = ScanState.OPEN_QUOTE_1;
                    } else if (c === 0x3C) { // '<'
                        this.#state = ScanState.OPEN_LT;
                    } else if (c === 0x3E) { // '>'
                        this.#state = ScanState.CLOSE_GT;
                    } else if (c === 0x5B || c === 0x28) { // '[' or '('
                        this.#depth++;
                    } else if (c === 0x5D || c === 0x29) { // ']' or ')'
                        if (this.#depth > 0) this.#depth--;
                    } else if (c === 0x7B) { // '{'
                        this.#state = ScanState.OPEN_LBRACE;
                    } else if (c === 0x7C) { // '|'
                        this.#state = ScanState.OPEN_PIPE;
                    } else if (c === 0x5C) { // '\' (PN_LOCAL_ESC in prefixed names)
                        this.#state = ScanState.NORMAL_ESC;
                    } else if (c === 0x2E && this.#depth === 0) { // '.'
                        this.#state = ScanState.AFTER_DOT;
                    }
                    i++;
                    break;

                case ScanState.NORMAL_ESC:
                    this.#state = ScanState.NORMAL;
                    i++;
                    break;

                case ScanState.COMMENT:
                    if (c === 0x0A || c === 0x0D) {
                        this.#state = ScanState.NORMAL;
                    }
                    i++;
                    break;

                case ScanState.OPEN_QUOTE_1:
                    if (c === this.#quoteChar) {
                        this.#state = ScanState.OPEN_QUOTE_2;
                    } else if (c === 0x5C) {
                        this.#state = ScanState.SHORT_STRING_ESC;
                    } else {
                        this.#state = ScanState.SHORT_STRING;
                    }
                    i++;
                    break;

                case ScanState.OPEN_QUOTE_2:
                    if (c === this.#quoteChar) {
                        this.#state = ScanState.LONG_STRING;
                        i++;
                    } else {
                        // Was an empty short string ("" or ''); re-process c in NORMAL state
                        this.#state = ScanState.NORMAL;
                    }
                    break;

                case ScanState.SHORT_STRING:
                    if (c === 0x5C) {
                        this.#state = ScanState.SHORT_STRING_ESC;
                    } else if (c === this.#quoteChar) {
                        this.#state = ScanState.NORMAL;
                    }
                    i++;
                    break;

                case ScanState.SHORT_STRING_ESC:
                    this.#state = ScanState.SHORT_STRING;
                    i++;
                    break;

                case ScanState.LONG_STRING:
                    if (c === 0x5C) {
                        this.#state = ScanState.LONG_STRING_ESC;
                    } else if (c === this.#quoteChar) {
                        this.#state = ScanState.LONG_CLOSE_1;
                    }
                    i++;
                    break;

                case ScanState.LONG_STRING_ESC:
                    this.#state = ScanState.LONG_STRING;
                    i++;
                    break;

                case ScanState.LONG_CLOSE_1:
                    if (c === this.#quoteChar) {
                        this.#state = ScanState.LONG_CLOSE_2;
                    } else if (c === 0x5C) {
                        this.#state = ScanState.LONG_STRING_ESC;
                    } else {
                        this.#state = ScanState.LONG_STRING;
                    }
                    i++;
                    break;

                case ScanState.LONG_CLOSE_2:
                    if (c === this.#quoteChar) {
                        this.#state = ScanState.NORMAL;
                    } else if (c === 0x5C) {
                        this.#state = ScanState.LONG_STRING_ESC;
                    } else {
                        this.#state = ScanState.LONG_STRING;
                    }
                    i++;
                    break;

                case ScanState.OPEN_LT:
                    if (c === 0x3C) { // '<<'
                        this.#depth++;
                        this.#state = ScanState.NORMAL;
                    } else if (c === 0x3E) { // '<>' empty IRI
                        this.#state = ScanState.NORMAL;
                    } else if (c === 0x5C) {
                        this.#state = ScanState.IRI_ESC;
                    } else {
                        this.#state = ScanState.IRI;
                    }
                    i++;
                    break;

                case ScanState.IRI:
                    if (c === 0x5C) {
                        this.#state = ScanState.IRI_ESC;
                    } else if (c === 0x3E) { // '>'
                        this.#state = ScanState.NORMAL;
                    }
                    i++;
                    break;

                case ScanState.IRI_ESC:
                    this.#state = ScanState.IRI;
                    i++;
                    break;

                case ScanState.CLOSE_GT:
                    if (c === 0x3E) { // '>>'
                        if (this.#depth > 0) this.#depth--;
                        this.#state = ScanState.NORMAL;
                        i++;
                    } else {
                        this.#state = ScanState.NORMAL;
                    }
                    break;

                case ScanState.OPEN_LBRACE:
                    if (c === 0x7C) { // '{|'
                        this.#depth++;
                        this.#state = ScanState.NORMAL;
                        i++;
                    } else {
                        this.#state = ScanState.NORMAL;
                    }
                    break;

                case ScanState.OPEN_PIPE:
                    if (c === 0x7D) { // '|}'
                        if (this.#depth > 0) this.#depth--;
                        this.#state = ScanState.NORMAL;
                        i++;
                    } else {
                        this.#state = ScanState.NORMAL;
                    }
                    break;

                case ScanState.AFTER_DOT:
                    if (c === 0x20 || c === 0x09 || c === 0x0A || c === 0x0D || c === 0x23) {
                        lastSafeEnd = i;
                    }
                    this.#state = ScanState.NORMAL;
                    break;
            }
        }

        return lastSafeEnd;
    }
}

/**
 * A WHATWG TransformStream for incrementally parsing Turtle text streams into RDF/JS Quads.
 * Native in modern browsers, Node.js 18+, Deno, Bun, and Cloudflare Workers.
 */
export class TurtleTransformStream extends TransformStream<string, Quad> {
    constructor(options?: TurtleTransformStreamOptions) {
        const maxBufferSize = options?.maxBufferSize ?? DEFAULT_MAX_BUFFER_SIZE;
        if (!Number.isInteger(maxBufferSize) || maxBufferSize < 1) {
            throw new RangeError('maxBufferSize must be an integer >= 1');
        }
        const parser = new TurtleParser(options);
        const maxInputLength = options?.maxInputLength;
        const scanner = new IncrementalStatementScanner();
        let chunks: string[] = [];
        let bufferedLength = 0;
        let totalStreamLength = 0;

        const clearBuffer = () => {
            chunks = [];
            bufferedLength = 0;
            scanner.reset();
        };

        super({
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

                const localSafeEnd = scanner.scanChunk(chunk);
                if (localSafeEnd >= 0) {
                    let ready: string;
                    if (localSafeEnd === 0) {
                        ready = chunks.join("");
                        chunks = chunk.length > 0 ? [chunk] : [];
                        bufferedLength = chunk.length;
                    } else {
                        const prefix = chunks.length > 0 ? chunks.join("") : "";
                        ready = prefix + chunk.slice(0, localSafeEnd);
                        const tail = chunk.slice(localSafeEnd);
                        chunks = tail.length > 0 ? [tail] : [];
                        bufferedLength = tail.length;
                    }
                    try {
                        parser[PARSE_CHUNK](ready, (quad) => controller.enqueue(quad));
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
                    if (remaining.trim().length > 0) {
                        try {
                            parser[PARSE_CHUNK](remaining, (quad) => controller.enqueue(quad));
                        } catch (e) {
                            controller.error(e instanceof Error ? e : new Error(String(e)));
                        }
                    }
                } else {
                    clearBuffer();
                }
            }
        });
    }

    /**
     * Convenience helper that streams a Turtle string through a `TurtleTransformStream`
     * in lazy 64 KB chunks and returns the resulting `ReadableStream<Quad>`.
     */
    static fromString(input: string, options?: TurtleTransformStreamOptions): ReadableStream<Quad> {
        return createStringReadableStream(input).pipeThrough(new TurtleTransformStream(options));
    }
}
