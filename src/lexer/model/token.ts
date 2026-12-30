import { TokenType } from "../const/token-type";


/**
 * A token produced by the lexer.
 * 
 * Includes type, value, and position information.
 * 
 * @property type The type of the token (from TokenType enum).
 * @property value The string value of the token.
 * @property start The starting index of the token in the input.
 * @property end The ending index of the token in the input.
 */
export interface Token {
    type: TokenType;
    start: number;      // Start character index in input
    end: number;        // End character index in input (exclusive)
    startLine: number;  // Line number where token starts (1-based)
    endLine: number;    // Line number where token ends (1-based)
    value?: string;
    columnStart: number; // Column number where token starts (1-based)
    columnEnd: number;   // Column number where token ends (1-based)
    error?: {
        kind: string;
        message: string;
    };
}
