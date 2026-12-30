
export enum TokenType {
    // Punctuation and symbols
    DOT = '.',
    COMMA = ',',
    SEMICOLON = ';',
    LBRACKET = '[',
    RBRACKET = ']',
    LPAR = '(',
    RPAR = ')',
    LBRACE = '{',
    RBRACE = '}',
    // RDF 1.2 punctuation and delimiters
    LTLT = '<<',
    GTGT = '>>',
    LTLT_LPAR = '<<(',
    RPAR_GTGT = ')>>',
    LBRACE_PIPE = '{|',
    PIPE_RBRACE = '|}',
    TILDE = '~',
    // Keywords and directives
    HAT_HAT = '^^',
    AT_PREFIX = '@prefix',
    AT_BASE = '@base',
    AT_VERSION = '@version',
    PREFIX = 'PREFIX',
    BASE = 'BASE',
    VERSION = 'VERSION',
    A = 'a',
    AT = '@',
    TRUE = 'true',
    FALSE = 'false',
    // Name and reference types
    IRIREF = 'IRIREF',
    PNAME_NS = 'PNAME_NS', // Prefix name (e.g., ex:)
    PNAME_LN = 'PNAME_LN', // Prefix name with local part (e.g., ex:local)
    // PREFixedName = 'PrefixedName',
    BLANK_NODE_LABEL = 'BLANK_NODE_LABEL',
    LANGTAG = 'LANGTAG',
    ANON = 'ANON',
    // Literals
    STRING_LITERAL_QUOTE = 'STRING_LITERAL_QUOTE',
    STRING_LITERAL_SINGLE_QUOTE = 'STRING_LITERAL_SINGLE_QUOTE',
    STRING_LITERAL_LONG_SINGLE_QUOTE = 'STRING_LITERAL_LONG_SINGLE_QUOTE',
    STRING_LITERAL_LONG_QUOTE = 'STRING_LITERAL_LONG_QUOTE',
    INTEGER = 'INTEGER',
    DECIMAL = 'DECIMAL',
    DOUBLE = 'DOUBLE',
    EXPONENT = 'EXPONENT',
    // Escapes and special
    UCHAR = 'UCHAR',
    ECHAR = 'ECHAR',
    PERCENT = 'PERCENT',
    PN_LOCAL_ESC = 'PN_LOCAL_ESC',
    // PN_CHARS and related (for completeness, though not always tokenized directly)
    PN_PREFIX = 'PN_PREFIX',
    PN_CHARS_BASE = 'PN_CHARS_BASE',
    PN_CHARS_U = 'PN_CHARS_U',
    PN_CHARS = 'PN_CHARS',
    PN_LOCAL = 'PN_LOCAL',
    PLX = 'PLX',
    // Special
    COMMENT = 'COMMENT',      // # ...
    WS = 'WS',                // Whitespace
    EOF = 'EOF',              // End of File
    // Error token type
    ERROR = 'ERROR'           // Error token - used for invalid tokens not part of Turtle spec
}