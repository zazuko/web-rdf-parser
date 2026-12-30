const DEFAULT_STRING_CHUNK_SIZE = 65536;

/**
 * Wraps a string in a pull-based `ReadableStream<string>` that emits slices on demand
 * without splitting UTF-16 surrogate pairs across chunk boundaries.
 */
export function createStringReadableStream(
    input: string,
    chunkSize = DEFAULT_STRING_CHUNK_SIZE
): ReadableStream<string> {
    let offset = 0;
    const len = input.length;

    return new ReadableStream<string>({
        pull(controller) {
            if (offset >= len) {
                controller.close();
                return;
            }
            let end = Math.min(offset + chunkSize, len);
            // Keep UTF-16 surrogate pairs intact across chunk boundaries
            if (end < len) {
                const lastCode = input.charCodeAt(end - 1);
                if (lastCode >= 0xD800 && lastCode <= 0xDBFF) {
                    end++;
                }
            }
            controller.enqueue(input.slice(offset, end));
            offset = end;
        },
    });
}
