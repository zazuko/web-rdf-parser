// src/lexer/context.ts
// Context object for functional recognizer pattern

import { Token } from "./token";

/**
 * Lexer context interface representing the current state of the lexer.
 * 
 * @property input     The entire input string being tokenized.
 * @property pos       The current position (index) in the input string.
 * @property length    The total length of the input string.
 * @property line      The current line number (1-based).
 */
export interface LexerContext {
    readonly input: string;
    readonly pos: number;
    readonly length: number;
    readonly line: number;
}

export interface RecognizerResult {
    context: LexerContext;
    token?: Token;
}

export type Recognizer = (context: LexerContext) => RecognizerResult;
