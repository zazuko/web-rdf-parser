import { TokenType } from "./const/token-type.js";
import { Token } from "./model/token.js";
import { LexerContext } from "./model/context.js";

import {
    isPN_CHARS_BASE_CODEPOINT,
    isPN_CHARS_CODEPOINT,
    isPN_CHARS_U_CODEPOINT,
    isPN_PREFIX_CHAR_CODEPOINT,
    isPN_LOCAL_BODY_CODEPOINT,
    isLocalEscapeChar
} from "./const/pn-chars.js";

import { LexerOptions } from "./model/lexer-options.js";


export class Lexer {
    #input = '';
    #pos: number = 0;
    #length: number = 0;
    #line: number = 0;
    #column: number = 0;

    #emitWhitespaceTokens: boolean = false;
    #emitCommentTokens: boolean = false;

    constructor(options: LexerOptions = {}) {
        this.#emitWhitespaceTokens = options.emitWhitespaceTokens ?? false;
        this.#emitCommentTokens = options.emitCommentTokens ?? false;
    }

    /**
     * Tokenizes the input string into an array of tokens.
     * 
     * @param input  The input string to tokenize.
     * @returns  An array of tokens.
     */
    public setInput(input: string) {
        this.#input = input;
        this.#length = input.length;
        this.#pos = 0;
        this.#line = 0;
        this.#column = 1;
    }

    /**
     * Tokenizes the input string into an array of tokens.
     * 
     * @param input  The input string to tokenize.
     * @returns  An array of tokens.
     */
    public tokenize(input: string): Token[] {
        this.setInput(input);

        const tokens: Token[] = [];
        let token: Token | undefined = undefined;
        do {
            token = this.nextToken();
            if (token) {
                tokens.push(token);
            }
        } while (token?.type !== TokenType.EOF);
        return tokens;
    }



    /**
     * Returns the next token in the input string.
     * 
     * @returns The next token or undefined if the end of the input has been reached.
     */
    public nextToken(): Token | undefined {

        while (true) {

            // EOF
            if (this.#pos >= this.#length) {
                return {
                    type: TokenType.EOF,
                    value: '',
                    start: this.#pos,
                    end: this.#pos,
                    startLine: this.#line,
                    endLine: this.#line,
                    columnStart: this.#column,
                    columnEnd: this.#column
                };
            }

            const ch = this.#input.charCodeAt(this.#pos);

            // Whitespace
            if (isWSCharCode(ch)) {
                const tok = this.#readWhitespace();
                if (this.#emitWhitespaceTokens) {
                    return tok;
                }
                // just skip the whitespace
                continue; // skip
            }

            // Comment
            if (ch === 0x23) { // '#'
                const tok = this.#readComment();
                if (this.#emitCommentTokens) {
                    return tok;
                }
                // just skip the comment
                continue;
            }

            // Single-char punctuation quick path
            // But need to check multi-char combos (^^, <<, <<(, >>, )>>, {|, |})
            switch (ch) {
                case 0x3C: // '<'
                    if (this.#peekChar(1) === '<') {
                        const start = this.#pos;
                        const startCol = this.#column;
                        this.#advanceChar(); // '<'
                        this.#advanceChar(); // '<'
                        if (this.#peekChar(0) === '(') {
                            this.#advanceChar(); // '('
                            return {
                                type: TokenType.LTLT_LPAR,
                                start,
                                end: this.#pos,
                                startLine: this.#line,
                                endLine: this.#line,
                                columnStart: startCol,
                                columnEnd: this.#column,
                            };
                        }
                        return {
                            type: TokenType.LTLT,
                            start,
                            end: this.#pos,
                            startLine: this.#line,
                            endLine: this.#line,
                            columnStart: startCol,
                            columnEnd: this.#column,
                        };
                    }
                    const iriTokend = this.#readIRI();
                    if (iriTokend) {
                        return iriTokend;
                    }
                    // else fallthrough (invalid)
                    break;
                case 0x3E: // '>' possibly '>>'
                    if (this.#peekChar(1) === '>') {
                        const start = this.#pos;
                        const startCol = this.#column;
                        this.#advanceChar(); // '>'
                        this.#advanceChar(); // '>'
                        return {
                            type: TokenType.GTGT,
                            start,
                            end: this.#pos,
                            startLine: this.#line,
                            endLine: this.#line,
                            columnStart: startCol,
                            columnEnd: this.#column,
                        };
                    }
                    break;
                case 0x5F: // '_' blank node label start
                    if (this.#peekChar(1) === ':') {
                        const tok = this.#readBlankNodeLabel();
                        if (tok) {
                            return tok;
                        }
                    }
                    // else fallthrough (invalid)
                    break;


                case 0x22: // "
                case 0x27: // '
                    const stringToken = this.#readString();
                    if (stringToken) {
                        return stringToken;
                    }
                    // else fallthrough (invalid)
                    break;

                case 0x2E: // '.'
                    if (this.#peekChar(1) >= '0' && this.#peekChar(1) <= '9') {
                        const numTok = this.#readNumber();
                        if (numTok) return numTok;
                    }
                    return this.#simpleToken(TokenType.DOT);
                case 0x3B: return this.#simpleToken(TokenType.SEMICOLON); // ;
                case 0x2C: return this.#simpleToken(TokenType.COMMA);     // ,
                case 0x5B:  // [
                    const anonToken = this.#readAnon();
                    if (anonToken) {
                        return anonToken;
                    }
                    return this.#simpleToken(TokenType.LBRACKET);

                case 0x5D: return this.#simpleToken(TokenType.RBRACKET);  // ]
                case 0x7B: // '{' possibly '{|'
                    if (this.#peekChar(1) === '|') {
                        const start = this.#pos;
                        const startCol = this.#column;
                        this.#advanceChar(); // '{'
                        this.#advanceChar(); // '|'
                        return {
                            type: TokenType.LBRACE_PIPE,
                            start,
                            end: this.#pos,
                            startLine: this.#line,
                            endLine: this.#line,
                            columnStart: startCol,
                            columnEnd: this.#column,
                        };
                    }
                    return this.#simpleToken(TokenType.LBRACE);    // {
                case 0x7D: return this.#simpleToken(TokenType.RBRACE);    // }
                case 0x7C: // '|' possibly '|}'
                    if (this.#peekChar(1) === '}') {
                        const start = this.#pos;
                        const startCol = this.#column;
                        this.#advanceChar(); // '|'
                        this.#advanceChar(); // '}'
                        return {
                            type: TokenType.PIPE_RBRACE,
                            start,
                            end: this.#pos,
                            startLine: this.#line,
                            endLine: this.#line,
                            columnStart: startCol,
                            columnEnd: this.#column,
                        };
                    }
                    break;
                case 0x7E: return this.#simpleToken(TokenType.TILDE);     // ~
                case 0x28: return this.#simpleToken(TokenType.LPAR);    // (
                case 0x29: // ')' possibly ')>>'
                    if (this.#peekChar(1) === '>' && this.#peekChar(2) === '>') {
                        const start = this.#pos;
                        const startCol = this.#column;
                        this.#advanceChar(); // ')'
                        this.#advanceChar(); // '>'
                        this.#advanceChar(); // '>'
                        return {
                            type: TokenType.RPAR_GTGT,
                            start,
                            end: this.#pos,
                            startLine: this.#line,
                            endLine: this.#line,
                            columnStart: startCol,
                            columnEnd: this.#column,
                        };
                    }
                    return this.#simpleToken(TokenType.RPAR);    // )

                case 0x5E: // '^' possibly '^^'
                    if (this.#peekChar(1) === '^') {
                        this.#advanceChar(); // first '^'
                        this.#advanceChar(); // second '^'
                        return {
                            type: TokenType.HAT_HAT,
                            start: this.#pos - 2,
                            end: this.#pos,
                            startLine: this.#line,
                            endLine: this.#line,
                            columnStart: this.#column - 2,
                            columnEnd: this.#column,
                        };
                    }
                //  case 0x40: return this.#simpleToken(TokenType.AT); // '@' alone (should be part of directive/langtag)
                // fallback below for letters, digits, prefix names...


            }

            const c = this.#input.charAt(this.#pos);
            if (c === 'a') {
                const next = this.#peekCode(1);

                // if next is WS or punctuation mark that separates tokens -> 'a' keyword
                if (next && (isWSCharCode(next) || isPunctuationTokenSeparator(next))) {
                    const start = this.#pos;
                    const startCol = this.#column;
                    this.#advanceChar();
                    return {
                        type: TokenType.A,
                        start,
                        end: this.#pos,
                        startLine: this.#line,
                        endLine: this.#line,
                        columnStart: startCol,
                        columnEnd: this.#column,
                    };
                }
            }



            if (
                isDigitCode(ch) ||
                ch === 0x2B ||  // '+'
                ch === 0x2D     // '-'
            ) {
                const numTok = this.#readNumber();
                if (numTok) {
                    return numTok;
                }
            }

            if (
                c === ':' ||
                isPN_CHARS_BASE_CODEPOINT(ch) ||
                c === '_') {
                // Try prefixed name recognizer
                const tok = this.#readPrefixedName();
                if (tok) {
                    return tok;
                }

            }

            // Try keyword recognizer
            const tok = this.#readKeyword();
            if (tok) {
                return tok;
            }

            // Try langtag recognizer
            const langtagTok = this.#readLangtag();
            if (langtagTok) {
                return langtagTok;
            }

            // Error recovery: emit ERROR token and skip to next whitespace or delimiter
            const errorStart = this.#pos;

            let errorEnd = errorStart + 1;
            while (
                errorEnd < this.#length &&
                !/\s|[.,;\[\](){}]/.test(this.#input[errorEnd])
            ) {
                errorEnd++;
            }
            const errorSnippet = truncateErrorSnippet(this.#input.slice(errorStart, errorEnd));
            const errorToken: Token = {
                type: TokenType.ERROR,
                start: errorStart,
                end: errorEnd,
                startLine: this.#line,
                endLine: this.#line,
                columnStart: this.#column,
                columnEnd: this.#column + (errorEnd - errorStart),
                error: {
                    kind: "UnrecognizedInput",
                    message: `Unrecognized input: '${errorSnippet}'`
                }
            };
            this.#pos = errorEnd;
            return errorToken;
        }


    }

    #readWhitespace(): Token {
        const start = this.#pos;
        const startCol = this.#column;
        const startLine = this.#line;

        while (this.#pos < this.#length) {
            const ch = this.#input.charCodeAt(this.#pos);
            if (ch === 32 || ch === 9 || ch === 13) { // space, tab, CR
                this.#pos++;
                this.#column++;
            } else if (ch === 10) { // LF
                this.#pos++;
                this.#line++;
                this.#column = 1;
            } else {
                break;
            }
        }
        return {
            type: TokenType.WS,
            start,
            end: this.#pos,
            startLine,
            endLine: this.#line,
            columnStart: startCol,
            columnEnd: this.#column,
        };
    }

    #readNumber(): Token | null {
        const start = this.#pos;
        const startCol = this.#column;
        const startLine = this.#line;

        // optional +/-
        const firstChar = this.#peekCode(0);
        if (
            firstChar === 0x2B || // +
            firstChar === 0x2D    // -
        ) {
            this.#pos++; this.#column++;
        }

        // Check if starting with dot (e.g. .1 or .1e2)
        if (this.#pos < this.#length && this.#input.charCodeAt(this.#pos) === 0x2E) {
            this.#pos++; this.#column++; // consume '.'
            let fracDigits = false;
            while (this.#pos < this.#length) {
                const c = this.#input.charCodeAt(this.#pos);
                if (!isDigitCode(c)) break;
                this.#pos++; this.#column++;
                fracDigits = true;
            }
            if (!fracDigits) {
                // Backtrack
                this.#pos = start;
                this.#column = startCol;
                return null;
            }
            const isExponent = this.#readExponentIfPresent();
            return {
                type: isExponent ? TokenType.DOUBLE : TokenType.DECIMAL,
                start,
                end: this.#pos,
                startLine,
                endLine: this.#line,
                columnStart: startCol,
                columnEnd: this.#column,
            };
        }

        // Digits before dot
        let hasDigits = false;
        while (this.#pos < this.#length) {
            const c = this.#input.charCodeAt(this.#pos);
            if (!isDigitCode(c)) break;
            this.#pos++; this.#column++;
            hasDigits = true;
        }

        if (!hasDigits) {
            this.#pos = start;
            this.#column = startCol;
            return null;
        }

        // Check for decimal dot or exponent (e.g. 123.45, 123.E+1)
        if (this.#pos < this.#length && this.#input.charCodeAt(this.#pos) === 0x2E) {
            const nextChar = this.#peekCode(1);
            const hasNextDigit = nextChar !== null && isDigitCode(nextChar);
            const hasNextExp = nextChar !== null && (nextChar === 0x45 || nextChar === 0x65); // E or e

            if (hasNextDigit || hasNextExp) {
                this.#pos++; this.#column++; // consume '.'
                while (this.#pos < this.#length) {
                    const c = this.#input.charCodeAt(this.#pos);
                    if (!isDigitCode(c)) break;
                    this.#pos++; this.#column++;
                }
                const isExponent = this.#readExponentIfPresent();
                return {
                    type: isExponent ? TokenType.DOUBLE : TokenType.DECIMAL,
                    start,
                    end: this.#pos,
                    startLine,
                    endLine: this.#line,
                    columnStart: startCol,
                    columnEnd: this.#column,
                };
            }
        }

        const isExponent = this.#readExponentIfPresent();
        return {
            type: isExponent ? TokenType.DOUBLE : TokenType.INTEGER,
            start,
            end: this.#pos,
            startLine,
            endLine: this.#line,
            columnStart: startCol,
            columnEnd: this.#column,
        };
    }

    #readExponentIfPresent(): boolean {
        // returns true if exponent present and consumed, false if absent, null if need more input
        if (this.#pos >= this.#length) {
            return false;
        }
        const c = this.#input.charCodeAt(this.#pos);
        if (c !== 0x45 && c !== 0x65) { // 'E' or 'e'
            return false
        };

        this.#pos++; this.#column++; // E/e
        const next = this.#input.charCodeAt(this.#pos);
        if (next === 0x2B || next === 0x2D) { // +/-
            this.#pos++; this.#column++;
        }

        // need at least one digit
        let seen = false;
        while (this.#pos < this.#length) {
            const d = this.#input.charCodeAt(this.#pos);
            if (!isDigitCode(d)) {
                break;
            }
            this.#pos++; this.#column++;
            seen = true;
        }
        if (!seen) {
            throw new Error(`Invalid exponent at ${this.#line}:${this.#column} `);
        }
        return true;
    }

    #readAnon(): Token | null {
        const start = this.#pos;
        const startLine = this.#line;
        let endLine = this.#line;
        const startColumn = this.#column;
        let endColumn = this.#column;
        let pos = this.#pos;

        // next char
        pos++;
        let ch = this.#input[pos];

        // skip whitespace between [ and ]
        while (
            pos < this.#length &&
            (
                ch === ' ' ||
                ch === '\t' ||
                ch === '\r' ||
                ch === '\n'
            )
        ) {
            if (ch === '\n') {
                endLine++;
                endColumn = 1;

            }
            pos++;
            endColumn++;
            ch = this.#input[pos];
        }

        // expect closing ] if not present, no token recognized
        if (this.#input[pos] !== ']') {
            return null;
        }

        pos++;
        this.#pos = pos;
        this.#line = endLine;
        this.#column = endColumn;
        const value = this.#input.slice(start, pos);
        const token: Token = {
            type: TokenType.ANON,
            start,
            end: pos,
            startLine,
            endLine: this.#line,
            columnStart: startColumn,
            columnEnd: endColumn,
        };
        return token;
    }

    #readComment(): Token {
        const start = this.#pos;
        const startCol = this.#column;
        this.#advanceChar(); // '#'
        while (this.#pos < this.#length) {
            const c = this.#input.charCodeAt(this.#pos);
            if (
                c === 0x0A || // '\n'
                c === 0x0D    // '\r'
            ) {
                break;
            }
            this.#advanceChar();
        }
        return {
            type: TokenType.COMMENT,
            start,
            end: this.#pos,
            startLine: this.#line,
            endLine: this.#line,
            columnStart: this.#column,
            columnEnd: this.#column,
        };
    }

    #advanceChar(): string {
        const ch = this.#input.charAt(this.#pos++);
        if (ch === '\n') {
            this.#line++;
            this.#column = 1;
        }
        else {
            this.#column++;
        }
        return ch;
    }

    /**
     * Recognizes a prefixed name (PNAME_NS or PNAME_LN).
     * 
     * Optimized to work with codepoints directly, avoiding String.fromCodePoint() calls.
     */
    #readPrefixedName(): Token | null {
        const start = this.#pos;
        const startLine = this.#line;
        const startCol = this.#column;

        // Fast path for ASCII prefix scanning (no newlines allowed in prefix names)
        const input = this.#input;
        const len = this.#length;
        let pos = this.#pos;

        // Parse PN_PREFIX: can be empty, so we just check if it starts valid
        const firstCp = this.#readCodePoint();

        if (isPN_CHARS_BASE_CODEPOINT(firstCp)) {
            let lastValidCp = firstCp;
            pos += firstCp > 0xFFFF ? 2 : 1;

            while (pos < len) {
                const c = input.charCodeAt(pos);
                if (c < 128) {
                    if (!isPN_PREFIX_CHAR_CODEPOINT(c)) break;
                    lastValidCp = c;
                    pos++;
                } else {
                    this.#column += pos - this.#pos;
                    this.#pos = pos;
                    const cp = this.#readCodePoint();
                    if (!isPN_PREFIX_CHAR_CODEPOINT(cp)) break;
                    lastValidCp = cp;
                    pos += cp > 0xFFFF ? 2 : 1;
                }
            }

            // Last char must be PN_CHARS if prefix is not empty
            if (!isPN_CHARS_CODEPOINT(lastValidCp)) {
                // Backtrack
                this.#pos = start;
                this.#line = startLine;
                this.#column = startCol;
                return null;
            }
        }

        // Now expect ':'
        if (pos >= len || input.charCodeAt(pos) !== 0x3A) {
            // Backtrack
            this.#pos = start;
            this.#line = startLine;
            this.#column = startCol;
            return null;
        }
        pos++; // consume ':'
        this.#column += pos - this.#pos;
        this.#pos = pos;

        // Now try to parse PN_LOCAL (optional)
        if (pos >= len) {
            // No local part - return PNAME_NS
            return {
                type: TokenType.PNAME_NS,
                start,
                end: pos,
                startLine,
                endLine: this.#line,
                columnStart: startCol,
                columnEnd: this.#column,
            };
        }

        const cp = this.#readCodePoint();

        // Check if this is a valid local name start
        const isValidLocalStart = (
            isPN_CHARS_U_CODEPOINT(cp) ||
            (cp >= 0x30 && cp <= 0x39) || // '0'-'9'
            cp === 0x3A ||  // ':'
            cp === 0x25 ||  // '%'
            cp === 0x5C     // '\\'
        );

        if (isValidLocalStart) {
            // Handle escapes at start
            if (cp === 0x5C) { // '\\'
                if (pos + 1 >= len || !isLocalEscapeChar(input.charCodeAt(pos + 1))) {
                    throw new Error(`Invalid local escape sequence in prefixed name at line ${this.#line}`);
                }
                pos += 2;
            } else if (cp === 0x25) { // '%'
                if (pos + 2 >= len || !isHexCode(input.charCodeAt(pos + 1)) || !isHexCode(input.charCodeAt(pos + 2))) {
                    throw new Error(`Invalid percent escape sequence in prefixed name at line ${this.#line}`);
                }
                pos += 3;
            } else {
                pos += cp > 0xFFFF ? 2 : 1;
            }

            // Track last valid end of PN_LOCAL (unescaped '.' cannot end PN_LOCAL, but escaped '\.' can)
            let lastValidEnd = pos;

            // Parse the rest of PN_LOCAL_BODY
            while (pos < len) {
                const c = input.charCodeAt(pos);
                if (c < 128) {
                    if (c === 0x25) { // '%'
                        if (pos + 2 >= len || !isHexCode(input.charCodeAt(pos + 1)) || !isHexCode(input.charCodeAt(pos + 2))) {
                            throw new Error(`Invalid percent escape sequence in prefixed name at line ${this.#line}`);
                        }
                        pos += 3;
                        lastValidEnd = pos;
                    } else if (c === 0x5C) { // '\\'
                        if (pos + 1 >= len || !isLocalEscapeChar(input.charCodeAt(pos + 1))) {
                            throw new Error(`Invalid local escape sequence in prefixed name at line ${this.#line}`);
                        }
                        pos += 2;
                        lastValidEnd = pos;
                    } else if (isPN_LOCAL_BODY_CODEPOINT(c)) {
                        pos++;
                        if (c !== 0x2E) {
                            lastValidEnd = pos;
                        }
                    } else {
                        break;
                    }
                } else {
                    this.#column += pos - this.#pos;
                    this.#pos = pos;
                    const cp2 = this.#readCodePoint();
                    if (!isPN_LOCAL_BODY_CODEPOINT(cp2)) break;
                    pos += cp2 > 0xFFFF ? 2 : 1;
                    lastValidEnd = pos;
                }
            }

            pos = lastValidEnd;

            this.#column = startCol + (pos - start);
            this.#pos = pos;

            // Return PNAME_LN
            return {
                type: TokenType.PNAME_LN,
                start,
                end: pos,
                startLine,
                endLine: this.#line,
                columnStart: startCol,
                columnEnd: this.#column,
            };
        } else {
            // No local part, just prefix and colon: PNAME_NS
            return {
                type: TokenType.PNAME_NS,
                start,
                end: this.#pos,
                startLine,
                endLine: this.#line,
                columnStart: startCol,
                columnEnd: this.#column,
            };
        }
    }

    /**
     * Recognizes Turtle keywords and directives.
     * Keywords: @prefix, @base, PREFIX, BASE, a, true, false
     */
    #readKeyword(): Token | null {
        const KEYWORDS: [string, TokenType, boolean][] = [
            ["@prefix", TokenType.AT_PREFIX, false],
            ["@base", TokenType.AT_BASE, false],
            ["@version", TokenType.AT_VERSION, false],
            ["PREFIX", TokenType.PREFIX, true],
            ["BASE", TokenType.BASE, true],
            ["VERSION", TokenType.VERSION, true],
            ["a", TokenType.A, false],
            ["true", TokenType.TRUE, false],
            ["false", TokenType.FALSE, false],
        ];

        for (const [kw, type, caseInsensitive] of KEYWORDS) {
            const len = kw.length;
            if (this.#pos + len > this.#length) continue;

            const slice = this.#input.slice(this.#pos, this.#pos + len);
            const matches = caseInsensitive
                ? slice.toLowerCase() === kw.toLowerCase()
                : slice === kw;

            if (matches) {
                // Check that keyword is not part of a longer identifier
                const next = this.#input[this.#pos + len];
                if (next && /[A-Za-z0-9_]/.test(next)) {
                    continue;
                }

                const start = this.#pos;
                const startCol = this.#column;
                const startLine = this.#line;

                for (let i = 0; i < len; i++) {
                    this.#advanceChar();
                }

                return {
                    type,
                    value: slice,
                    start,
                    end: this.#pos,
                    startLine,
                    endLine: this.#line,
                    columnStart: startCol,
                    columnEnd: this.#column,
                };
            }
        }
        return null;
    }

    /**
     * Recognizes LANGTAG tokens (e.g., @en, @de-CH).
     */
    #readLangtag(): Token | null {
        const input = this.#input;
        const len = this.#length;
        const start = this.#pos;

        // Must start with '@'
        if (start >= len || input.charCodeAt(start) !== 0x40) {
            return null;
        }

        const startCol = this.#column;
        const startLine = this.#line;
        let pos = start + 1;

        // Must have at least one ASCII letter
        if (pos >= len || !isAsciiAlpha(input.charCodeAt(pos))) {
            return null;
        }
        pos++;

        while (pos < len && isAsciiAlpha(input.charCodeAt(pos))) {
            pos++;
        }

        // Optional: -[a-zA-Z0-9]+
        while (pos < len && input.charCodeAt(pos) === 0x2D) { // '-'
            // RDF 1.2 base direction separator '--'
            if (pos + 1 < len && input.charCodeAt(pos + 1) === 0x2D) {
                break;
            }
            pos++;
            if (pos >= len || !isAsciiAlphaNum(input.charCodeAt(pos))) {
                return null;
            }
            pos++;
            while (pos < len && isAsciiAlphaNum(input.charCodeAt(pos))) {
                pos++;
            }
        }

        // Optional RDF 1.2 base direction: '--' ('ltr' | 'rtl')
        if (pos + 1 < len && input.charCodeAt(pos) === 0x2D && input.charCodeAt(pos + 1) === 0x2D) {
            pos += 2;
            const dirStart = pos;
            while (pos < len && (isAsciiAlphaNum(input.charCodeAt(pos)) || input.charCodeAt(pos) === 0x2D)) {
                pos++;
            }
            const dir = input.slice(dirStart, pos);
            if (dir !== 'ltr' && dir !== 'rtl') {
                return null;
            }
        }

        this.#pos = pos;
        this.#column = startCol + (pos - start);
        const value = input.slice(start, pos);
        return {
            type: TokenType.LANGTAG,
            value,
            start,
            end: pos,
            startLine,
            endLine: this.#line,
            columnStart: startCol,
            columnEnd: this.#column,
        };
    }

    createContext(): LexerContext {
        return {
            pos: this.#pos,
            line: this.#line,
            input: this.#input,
            length: this.#length,
        }
    }

    #readIRI(): Token | null {
        // expects current char is '<'
        const start = this.#pos;
        const startCol = this.#column;
        this.#advanceChar(); // skip '<'
        const iriStart = this.#pos;
        while (true) {
            // Optimization: scan forward
            const chunkStart = this.#pos;
            let chunkEnd = chunkStart;

            while (chunkEnd < this.#length) {
                const c = this.#input.charCodeAt(chunkEnd);
                // Stop at: > (end), \ (escape), % (percent), surrogates, or invalid chars
                if (c === 0x3E || c === 0x5C || c === 0x25 || c <= 0x20 ||
                    c === 0x3C || c === 0x22 || c === 0x7B || c === 0x7D || c === 0x7C || c === 0x5E || c === 0x60 ||
                    (c >= 0xD800 && c <= 0xDFFF)) {
                    break;
                }
                chunkEnd++;
            }

            if (chunkEnd > chunkStart) {
                this.#column += (chunkEnd - chunkStart);
                this.#pos = chunkEnd;
            }

            if (this.#pos >= this.#length) {
                throw new Error(`Unterminated IRI at ${this.#line}:${this.#column} `);
            }

            const c = this.#input.charCodeAt(this.#pos);
            // end of IRI
            if (c === 0x3E) { // '>'
                const iriEnd = this.#pos;
                this.#advanceChar(); // consume '>'
                // intern once
                //    const id = this.internIRI(iriString);
                return {
                    type: TokenType.IRIREF,
                    start: iriStart,
                    end: this.#pos - 1,
                    startLine: this.#line,
                    endLine: this.#line,
                    columnStart: startCol + (iriStart - start),
                    columnEnd: this.#column,
                };
            }

            if (c === 0x5C) { // '\'
                const next = this.#input.charCodeAt(this.#pos + 1);

                if (next === 0x75 || next === 0x55) { // 'u' or 'U'
                    const isBigU = next === 0x55;
                    const hexLen = isBigU ? 8 : 4;
                    const cp = this.#parseHexEscape(this.#pos + 2, hexLen);
                    if (cp < 0) {
                        throw new Error(`Invalid \\${isBigU ? 'UXXXXXXXX' : 'uXXXX'} escape in IRI at ${this.#line}:${this.#column}`);
                    }
                    if ((cp >= 0xD800 && cp <= 0xDFFF) || cp > 0x10FFFF) {
                        throw new Error(`Invalid Unicode code point in IRI at ${this.#line}:${this.#column}`);
                    }
                    if (isForbiddenIRICodePoint(cp)) {
                        throw new Error(`Invalid character in IRI at ${this.#line}:${this.#column}`);
                    }
                    this.#advanceBy(2 + hexLen);
                    continue;
                }

                throw new Error(`Invalid escape in IRI at ${this.#line}:${this.#column} `);
            }
            // percent-escape
            if (c === 0x25) { // '%'
                // need two hex digits following
                const h1 = this.#input.charAt(this.#pos + 1);
                const h2 = this.#input.charAt(this.#pos + 2);
                if (!isHexChar(h1) || !isHexChar(h2)) {
                    throw new Error(`Invalid percent - escape in IRI at ${this.#line}:${this.#column} `);
                }
                // consume %HH
                this.#advanceBy(3);
                continue;
            }

            // disallowed control/space or special chars
            if (c <= 0x20 || c === 0x3C || c === 0x3E || c === 0x22 || c === 0x7B || c === 0x7D || c === 0x7C || c === 0x5C || c === 0x5E || c === 0x60) {
                throw new Error(`Invalid character in IRI at ${this.#line}:${this.#column} `);
            }
            // normal char
            // surrogate pair handling: if high surrogate, ensure valid low surrogate exists
            if (isHighSurrogateAt(this.#input, this.#pos)) {
                if (this.#pos + 1 >= this.#length) {
                    throw new Error(`Invalid surrogate pair in IRI at ${this.#line}:${this.#column}`);
                }
                const low = this.#input.charCodeAt(this.#pos + 1);
                if (low < 0xDC00 || low > 0xDFFF) {
                    throw new Error(`Invalid surrogate pair in IRI at ${this.#line}:${this.#column}`);
                }
                // accept surrogate pair
                this.#advanceBy(2);
            } else if (c >= 0xDC00 && c <= 0xDFFF) {
                throw new Error(`Lone low surrogate in IRI at ${this.#line}:${this.#column}`);
            } else {
                this.#advanceBy(1);
            }
        }
    }

    // Advance by given number of UTF-16 code units (1 or 2 for surrogate pair)
    #advanceBy(units: number) {
        for (let i = 0; i < units; i++) this.#advanceChar();
    }

    #parseHexEscape(start: number, count: number): number {
        if (start + count > this.#length) return -1;
        let val = 0;
        for (let i = 0; i < count; i++) {
            const c = this.#input.charCodeAt(start + i);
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
    #peekChar(offset = 0): string {
        return this.#input.charAt(this.#pos + offset) ?? '';
    }


    #readBlankNodeLabel(): Token | null {
        // current pos at '_', and peekChar(1) == ':'
        const start = this.#pos;
        const startCol = this.#column;
        // consume "_:"
        this.#advanceChar(); // '_'
        this.#advanceChar(); // ':'
        // Now PN_LOCAL rules
        // first codepoint must be PN_CHARS_U or digit
        const firstCp = this.#readCodePoint();
        if (!(isPN_CHARS_U_CODEPOINT(firstCp) || isDigitCode(firstCp))) {
            throw new Error(`Invalid blank node start at ${this.#line}:${this.#column} `);
        }
        this.#acceptCodePoint(firstCp);
        while (this.#pos < this.#length) {
            const cp = this.#readCodePoint();
            if (cp === 0x2E || isPN_CHARS_CODEPOINT(cp)) {
                this.#acceptCodePoint(cp);
                continue;
            }
            break;
        }
        // Blank node label cannot end with '.' — backtrack trailing dots so statement terminators like `_:o.` work
        while (this.#pos > start + 2 && this.#input.charCodeAt(this.#pos - 1) === 0x2E) {
            this.#pos--;
            this.#column--;
        }
        return {
            type: TokenType.BLANK_NODE_LABEL,
            start,
            end: this.#pos,
            startLine: this.#line,
            endLine: this.#line,
            columnStart: startCol,
            columnEnd: this.#column,
        };
    }


    #readCodePoint(): number {
        const first = this.#input.charCodeAt(this.#pos);
        if (
            first >= 0xD800 &&
            first <= 0xDBFF) { // high surrogate
            if (this.#pos + 1 >= this.#length) {
                throw new Error(`Invalid surrogate pair at ${this.#line}:${this.#column}`);
            }
            // low surrogate must exist
            const second = this.#input.charCodeAt(this.#pos + 1);
            if (second < 0xDC00 || second > 0xDFFF) {
                throw new Error(`Invalid low surrogate at ${this.#line}:${this.#column}`);
            }
            return ((first - 0xD800) << 10) + (second - 0xDC00) + 0x10000;
        }
        return first;
    }

    #acceptCodePoint(cp: number) {
        if (cp > 0xFFFF) {
            // surrogate pair consumed
            this.#advanceBy(2);
        } else {
            this.#advanceBy(1);
        }
    }


    #readString(): Token | null {
        const start = this.#pos;
        const startCol = this.#column;
        const startLine = this.#line;
        const quoteChar = this.#input.charCodeAt(this.#pos);
        const isSingleQuote = quoteChar === 0x27; // '

        this.#advanceChar(); // consume opening quote

        // Check for long string (triple quote)
        let isLongString = false;
        if (this.#pos + 1 < this.#length &&
            this.#input.charCodeAt(this.#pos) === quoteChar &&
            this.#input.charCodeAt(this.#pos + 1) === quoteChar) {
            isLongString = true;
            this.#advanceChar();
            this.#advanceChar();
        }

        let content = "";

        while (true) {
            if (this.#pos >= this.#length) {
                throw new Error(`Unterminated string literal at ${startLine}:${startCol} `);
            }

            // Optimization: scan forward
            const chunkStart = this.#pos;
            let chunkEnd = chunkStart;

            while (chunkEnd < this.#length) {
                const c = this.#input.charCodeAt(chunkEnd);
                if (c === quoteChar || c === 0x5C || c === 0x0A || c === 0x0D) {
                    break;
                }
                if (c >= 0xD800 && c <= 0xDFFF) {
                    if (c <= 0xDBFF) {
                        if (chunkEnd + 1 >= this.#length) {
                            throw new Error(`Invalid surrogate pair in string literal at ${this.#line}:${this.#column + (chunkEnd - chunkStart)}`);
                        }
                        const low = this.#input.charCodeAt(chunkEnd + 1);
                        if (low < 0xDC00 || low > 0xDFFF) {
                            throw new Error(`Invalid surrogate pair in string literal at ${this.#line}:${this.#column + (chunkEnd - chunkStart)}`);
                        }
                        chunkEnd += 2;
                        continue;
                    }
                    throw new Error(`Lone low surrogate in string literal at ${this.#line}:${this.#column + (chunkEnd - chunkStart)}`);
                }
                chunkEnd++;
            }

            if (chunkEnd > chunkStart) {
                const chunk = this.#input.slice(chunkStart, chunkEnd);
                content += chunk;
                this.#column += (chunkEnd - chunkStart);
                this.#pos = chunkEnd;
                if (this.#pos >= this.#length) continue;
            }

            const ch = this.#input.charCodeAt(this.#pos);

            // Check for end of string
            if (ch === quoteChar) {
                if (!isLongString) {
                    this.#advanceChar();
                    return {
                        type: isSingleQuote ? TokenType.STRING_LITERAL_SINGLE_QUOTE : TokenType.STRING_LITERAL_QUOTE,
                        start,
                        end: this.#pos,
                        startLine,
                        endLine: this.#line,
                        value: content,
                        columnStart: startCol,
                        columnEnd: this.#column,
                    };
                } else {
                    // Long string: check for triple quote
                    if (this.#pos + 2 < this.#length &&
                        this.#input.charCodeAt(this.#pos + 1) === quoteChar &&
                        this.#input.charCodeAt(this.#pos + 2) === quoteChar) {
                        this.#advanceChar();
                        this.#advanceChar();
                        this.#advanceChar();
                        return {
                            type: isSingleQuote ? TokenType.STRING_LITERAL_LONG_SINGLE_QUOTE : TokenType.STRING_LITERAL_LONG_QUOTE,
                            start,
                            end: this.#pos,
                            startLine,
                            endLine: this.#line,
                            value: content,
                            columnStart: startCol,
                            columnEnd: this.#column
                        };
                    }
                    // Just a quote inside a long string, treat as content
                    content += String.fromCharCode(ch);
                    this.#advanceChar();
                    continue;
                }
            }

            // Handle escape sequences
            if (ch === 0x5C) { // \
                this.#advanceChar(); // consume backslash
                if (this.#pos >= this.#length) {
                    throw new Error(`Unterminated escape sequence at ${this.#line}:${this.#column} `);
                }
                const esc = this.#input.charCodeAt(this.#pos);
                this.#advanceChar(); // consume escaped char

                switch (esc) {
                    case 0x74: content += '\t'; break; // t
                    case 0x62: content += '\b'; break; // b
                    case 0x6E: content += '\n'; break; // n
                    case 0x72: content += '\r'; break; // r
                    case 0x66: content += '\f'; break; // f
                    case 0x22: content += '"'; break;  // "
                    case 0x27: content += "'"; break;  // '
                    case 0x5C: content += '\\'; break; // \
                    case 0x75: // u
                    case 0x55: // U
                        {
                            const isBigU = esc === 0x55;
                            const len = isBigU ? 8 : 4;
                            if (this.#pos + len > this.#length) {
                                throw new Error(`Incomplete Unicode escape at ${this.#line}:${this.#column} `);
                            }
                            const hex = this.#input.slice(this.#pos, this.#pos + len);
                            if (!isAllHex(hex)) {
                                throw new Error(`Invalid Unicode escape \\${isBigU ? 'U' : 'u'}${truncateErrorSnippet(hex)} at ${this.#line}:${this.#column}`);
                            }
                            const codePoint = parseInt(hex, 16);
                            if ((codePoint >= 0xD800 && codePoint <= 0xDFFF) || codePoint > 0x10FFFF) {
                                throw new Error(`Invalid Unicode code point U+${truncateErrorSnippet(hex)} at ${this.#line}:${this.#column}`);
                            }
                            content += String.fromCodePoint(codePoint);
                            this.#advanceBy(len);
                        }
                        break;
                    default:
                        throw new Error(`Invalid escape sequence \\${truncateErrorSnippet(String.fromCharCode(esc), 1)} at ${this.#line}:${this.#column}`);
                }
                continue;
            }

            // Validate characters
            if (ch === 0x0A || ch === 0x0D) {
                if (!isLongString) {
                    throw new Error(`Unescaped newline in string literal at ${this.#line}:${this.#column} `);
                }
                // Long string: allow newline
                content += String.fromCharCode(ch);
                this.#advanceChar();
                continue;
            }

            // Should not be reached if chunk scan works correctly
            content += String.fromCharCode(ch);
            this.#advanceChar();
        }
    }

    #simpleToken(type: TokenType): Token {
        const start = this.#pos;
        const colStart = this.#column;
        this.#advanceChar();
        return {
            type,
            start,
            end: this.#pos,
            startLine: this.#line,
            endLine: this.#line,
            columnStart: colStart,
            columnEnd: this.#column,
        };
    }


    #peekCode(offset = 0): number | null {
        const p = this.#pos + offset;
        if (p >= this.#length) {
            return null
        };
        return this.#input.charCodeAt(p);
    }
}


function isForbiddenIRICodePoint(cp: number): boolean {
    return (
        cp <= 0x20 ||
        cp === 0x3C || // <
        cp === 0x3E || // >
        cp === 0x22 || // "
        cp === 0x7B || // {
        cp === 0x7D || // }
        cp === 0x7C || // |
        cp === 0x5C || // \
        cp === 0x5E || // ^
        cp === 0x60    // `
    );
}

function truncateErrorSnippet(str: string, maxLen = 64): string {
    const clean = str.length > maxLen ? str.slice(0, maxLen) + '...' : str;
    return clean.replace(/[\x00-\x1F\x7F]/g, '?');
}

function isWSCharCode(c: number): boolean {
    return c === 32 || c === 9 || c === 10 || c === 13;
}


function isHexCode(code: number): boolean {
    return (code >= 0x30 && code <= 0x39) || // 0-9
        (code >= 0x41 && code <= 0x46) || // A-F
        (code >= 0x61 && code <= 0x66);   // a-f
}

function isHexChar(ch: string): boolean {
    const c = ch.charCodeAt(0);
    return (c >= 0x30 && c <= 0x39) || (c >= 0x41 && c <= 0x46) || (c >= 0x61 && c <= 0x66);
}


function isHighSurrogateAt(s: string, pos: number): boolean {
    if (pos >= s.length) return false;
    const code = s.charCodeAt(pos);
    return code >= 0xD800 && code <= 0xDBFF;
}




function isDigitCode(c: number): boolean {
    return c >= 0x30 && c <= 0x39;
}

function isAsciiAlpha(c: number): boolean {
    return (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A);
}

function isAsciiAlphaNum(c: number): boolean {
    return (c >= 0x41 && c <= 0x5A) || (c >= 0x61 && c <= 0x7A) || (c >= 0x30 && c <= 0x39);
}

function isAllHex(str: string): boolean {
    for (let i = 0; i < str.length; i++) if (!isHexChar(str.charAt(i))) return false;
    return true;
}

function isPunctuationTokenSeparator(code: number) {
    // punctuation that would separate tokens: whitespace or . , ; ( ) [ ] { } < > " ' @ ^ ~ | etc.
    return isWSCharCode(code) || code === 0x2E || code === 0x2C || code === 0x3B || code === 0x28 || code === 0x29 ||
        code === 0x5B || code === 0x5D || code === 0x7B || code === 0x7D || code === 0x3C || code === 0x3E ||
        code === 0x22 || code === 0x27 || code === 0x40 || code === 0x5E || code === 0x7E || code === 0x7C;
}

