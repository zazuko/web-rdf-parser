import type { Quad } from "@rdfjs/types";

/**
 * Any collection that accepts RDF/JS Quads via `.add(quad)` (e.g., `@rdfjs/dataset`,
 * `@zazuko/env` datasets, `Set<Quad>`, or custom stores).
 */
export interface QuadSink {
    add(quad: Quad): unknown;
}

/**
 * Drains a `ReadableStream<Quad>` into a dataset or collection with an `add(quad)` method
 * and returns the target once the stream finishes.
 */
export async function collectInto<T extends QuadSink>(
    stream: ReadableStream<Quad>,
    target: T
): Promise<T> {
    const reader = stream.getReader();
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            target.add(value);
        }
        return target;
    } finally {
        reader.releaseLock();
    }
}
