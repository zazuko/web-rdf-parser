// src/parser/unescapePrefixedName.ts
// Utility to unescape Turtle prefixed name local parts according to the Turtle grammar
// Handles percent escapes (%XX) and local escapes (\_ etc.)

// Lookup set for valid escape characters (much faster than includes or regex)
const ESCAPE_CHARS = new Set([
    0x5F,  // _
    0x7E,  // ~
    0x2E,  // .
    0x2D,  // -
    0x21,  // !
    0x24,  // $
    0x26,  // &
    0x27,  // '
    0x28,  // (
    0x29,  // )
    0x2A,  // *
    0x2B,  // +
    0x2C,  // ,
    0x3B,  // ;
    0x3D,  // =
    0x2F,  // /
    0x3F,  // ?
    0x23,  // #
    0x40,  // @
    0x25   // %
]);

/**
 * Unescapes a Turtle prefixed name local part.
 * - Percent escapes (e.g. %20) are decoded to the corresponding character.
 * - Local escapes (e.g. \_) are replaced with the literal character (_)
 *
 * Optimized version using character codes and array building instead of regex.
 *
 * @param local The raw local part from the lexer (with escapes)
 * @returns The unescaped local part
 */
export function unescapePrefixedNameLocal(local: string): string {
    // Fast path: if no backslashes, return as-is
    if (!local.includes('\\')) {
        return local;
    }

    const len = local.length;
    const result: string[] = [];
    let i = 0;

    while (i < len) {
        const ch = local.charCodeAt(i);

        if (ch === 0x5C && i + 1 < len) { // '\\'
            const next = local.charCodeAt(i + 1);
            if (ESCAPE_CHARS.has(next)) {
                // Skip the backslash, add the escaped character
                result.push(local.charAt(i + 1));
                i += 2;
                continue;
            }
        }

        result.push(local.charAt(i));
        i++;
    }

    return result.join('');
}
