// Returns true if the character is allowed in IRIREF (excluding UCHAR and '>')
export function isIRIREF_CHAR(ch: string): boolean {
    if (!ch) return false;
    const cp = ch.codePointAt(0);
    // Exclude control characters (#x00-#x20)
    if (cp !== undefined && cp <= 0x20) return false;
    // Exclude forbidden characters per Turtle spec
    switch (ch) {
        case '<':
        case '>':
        case '"':
        case '{':
        case '}':
        case '|':
        case '^':
        case '`':
        case '\\':
            return false;
    }
    // All other characters are allowed (UCHAR handled separately in recognizer)
    return true;
}

// Unicode-aware PN_CHARS, PN_CHARS_BASE, PN_CHARS_U helpers for Turtle grammar

export function isPN_CHARS_BASE_CODEPOINT(cp: number): boolean {
    return (
        (cp >= 0x41 && cp <= 0x5A) || // A-Z
        (cp >= 0x61 && cp <= 0x7A) || // a-z
        (cp >= 0x00C0 && cp <= 0x00D6) ||
        (cp >= 0x00D8 && cp <= 0x00F6) ||
        (cp >= 0x00F8 && cp <= 0x02FF) ||
        (cp >= 0x0370 && cp <= 0x037D) ||
        (cp >= 0x037F && cp <= 0x1FFF) ||
        (cp >= 0x200C && cp <= 0x200D) ||
        (cp >= 0x2070 && cp <= 0x218F) ||
        (cp >= 0x2C00 && cp <= 0x2FEF) ||
        (cp >= 0x3001 && cp <= 0xD7FF) ||
        (cp >= 0xF900 && cp <= 0xFDCF) ||
        (cp >= 0xFDF0 && cp <= 0xFFFD) ||
        (cp >= 0x10000 && cp <= 0xEFFFF)
    );
}

export function isPN_CHARS_BASE(ch: string): boolean {
    if (!ch) return false;
    const cp = ch.codePointAt(0);
    if (cp === undefined) return false;
    return isPN_CHARS_BASE_CODEPOINT(cp);
}

export function isPN_CHARS_U(ch: string): boolean {
    return isPN_CHARS_BASE(ch) || ch === '_';
}

// ASCII lookup table for fast PN_CHARS validation (covers 0-127)
const PN_CHARS_ASCII_TABLE = new Uint8Array(128);
{
    // Initialize lookup table
    // A-Z (0x41-0x5A)
    for (let i = 0x41; i <= 0x5A; i++) PN_CHARS_ASCII_TABLE[i] = 1;
    // a-z (0x61-0x7A)
    for (let i = 0x61; i <= 0x7A; i++) PN_CHARS_ASCII_TABLE[i] = 1;
    // 0-9 (0x30-0x39)
    for (let i = 0x30; i <= 0x39; i++) PN_CHARS_ASCII_TABLE[i] = 1;
    // Special chars: _ (0x5F), - (0x2D)
    PN_CHARS_ASCII_TABLE[0x5F] = 1; // _
    PN_CHARS_ASCII_TABLE[0x2D] = 1; // -
}

/**
 * Optimized PN_CHARS validation with codepoint.
 * Uses lookup table for ASCII, falls back to range checks for Unicode.
 */
export function isPN_CHARS_CODEPOINT(cp: number): boolean {
    // Fast path for ASCII
    if (cp < 128) {
        return PN_CHARS_ASCII_TABLE[cp] === 1;
    }

    // Unicode path
    return (
        isPN_CHARS_BASE_CODEPOINT(cp) ||
        cp === 0x00B7 ||
        (cp >= 0x0300 && cp <= 0x036F) ||
        (cp >= 0x203F && cp <= 0x2040)
    );
}

export function isPN_CHARS(ch: string): boolean {
    if (!ch) return false;
    const cp = ch.codePointAt(0);
    if (cp === undefined) return false;
    return isPN_CHARS_CODEPOINT(cp);
}

// Codepoint-based versions for performance
export function isPN_CHARS_U_CODEPOINT(cp: number): boolean {
    return cp === 0x5F || isPN_CHARS_BASE_CODEPOINT(cp);
}

export function isPN_PREFIX_CHAR(ch: string): boolean {
    return isPN_CHARS(ch) || ch === '.';
}

/**
 * Codepoint-based PN_PREFIX_CHAR validation.
 * Used in prefix parsing for better performance.
 */
export function isPN_PREFIX_CHAR_CODEPOINT(cp: number): boolean {
    return isPN_CHARS_CODEPOINT(cp) || cp === 0x2E; // '.'
}

export function isPN_LOCAL_START(ch: string): boolean {
    return isPN_CHARS_U(ch) || ch === ':' || (ch >= '0' && ch <= '9') || ch === '%' || ch === '\\';
}

export function isPN_LOCAL_BODY(ch: string): boolean {
    return isPN_CHARS(ch) || ch === '.' || ch === ':' || ch === '%' || ch === '\\';
}

/**
 * Codepoint-based PN_LOCAL_BODY validation.
 * Faster than string-based version.
 */
export function isPN_LOCAL_BODY_CODEPOINT(cp: number): boolean {
    return (
        isPN_CHARS_CODEPOINT(cp) ||
        cp === 0x2E ||  // '.'
        cp === 0x3A ||  // ':'
        cp === 0x25 ||  // '%'
        cp === 0x5C     // '\\'
    );
}

// Lookup table for valid LOCAL_ESCAPE characters
const LOCAL_ESCAPE_CHARS = new Set([
    0x5F,  // '_'
    0x7E,  // '~'
    0x2E,  // '.'
    0x2D,  // '-'
    0x21,  // '!'
    0x24,  // '$'
    0x26,  // '&'
    0x27,  // "'"
    0x28,  // '('
    0x29,  // ')'
    0x2A,  // '*'
    0x2B,  // '+'
    0x2C,  // ','
    0x3B,  // ';'
    0x3D,  // '='
    0x2F,  // '/'
    0x3F,  // '?'
    0x23,  // '#'
    0x40,  // '@'
    0x25   // '%'
]);

/**
 * Check if a character code is a valid LOCAL_ESCAPE character.
 * Much faster than array.includes().
 */
export function isLocalEscapeChar(cp: number): boolean {
    return LOCAL_ESCAPE_CHARS.has(cp);
}

export function getCodePointAndLen(str: string, i: number): { cp: number, len: number } | null {
    if (i >= str.length) return null;
    const cp = str.codePointAt(i);
    if (cp === undefined) return null;
    const len = cp > 0xFFFF ? 2 : 1;
    return { cp, len };
}