import { TokenType } from '../src/lexer/const/token-type';
import { Lexer } from '../src/lexer/lexer';
import type { Token } from '../src/lexer/model/token';



describe('Lexer', () => {


    it('should tokenize whitespace correctly', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('\t\t       \n') as Token[];

        expect(tokens.length).toBe(1); // EOF
        expect(tokens[0].type).toEqual(TokenType.EOF);
        expect(tokens[0].startLine).toBe(1);
        expect(tokens[0].endLine).toBe(1);
    });

    it('should tokenize punctuation correctly', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('.,;[()]') as Token[];

        const expectedTypes = [
            TokenType.DOT,
            TokenType.COMMA,
            TokenType.SEMICOLON,
            TokenType.LBRACKET,
            TokenType.LPAR,
            TokenType.RPAR,
            TokenType.RBRACKET,
            TokenType.EOF,
        ];

        expect(tokens.length).toBe(expectedTypes.length);

        for (let i = 0; i < expectedTypes.length; i++) {
            expect(tokens[i].type).toEqual(expectedTypes[i]);
        }
    });

    it('should create an error token for invalid input', () => {
        // Example of invalid Turtle input (e.g., illegal character)
        const input = '@illegal_token';
        const lexer = new Lexer();
        const tokens = lexer.tokenize(input);
        const firstToken = tokens[0];
        const secondToken = tokens[1];
        const thirdToken = tokens[2];

        expect(firstToken.type).toBe(TokenType.LANGTAG);
        expect(secondToken.type).toBe(TokenType.ERROR);
        expect(thirdToken.type).toBe(TokenType.EOF);
    });



    it('should create tokens for datatyped literals', () => {
        const input = '<a><b>"123"^^<http://www.w3.org/2001/XMLSchema#integer> .';
        const lexer = new Lexer();
        const tokens = lexer.tokenize(input);

        expect(tokens).toBeDefined();
        expect(tokens.length).toBeGreaterThan(0);

        const hatHatToken = tokens.find(t => t.type === TokenType.HAT_HAT);
        expect(hatHatToken).toBeDefined();
    });

    it('should parse an anonymous node', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('[] <a> <b>.');

        expect(tokens[0].type).toBe(TokenType.ANON);
        expect(tokens[1].type).toBe(TokenType.IRIREF);
        expect(tokens[2].type).toBe(TokenType.IRIREF);
        expect(tokens[3].type).toBe(TokenType.DOT);
        expect(tokens[4].type).toBe(TokenType.EOF);
    });

    it('should tokenize a triple with an implicit integer datatype', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('<a><b> 123 .');
        expect(tokens.length).toBe(5);
        expect(tokens[0].type).toBe(TokenType.IRIREF);
        expect(tokens[1].type).toBe(TokenType.IRIREF);
        expect(tokens[2].type).toBe(TokenType.INTEGER);
        expect(tokens[3].type).toBe(TokenType.DOT);
        expect(tokens[4].type).toBe(TokenType.EOF);
    });

    it('should tokenize a triple with an implicit decimal datatype', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('<a><b> 123.45 .');
        expect(tokens.length).toBe(5);
        expect(tokens[0].type).toBe(TokenType.IRIREF);
        expect(tokens[1].type).toBe(TokenType.IRIREF);
        expect(tokens[2].type).toBe(TokenType.DECIMAL);
        expect(tokens[3].type).toBe(TokenType.DOT);
        expect(tokens[4].type).toBe(TokenType.EOF);
    });

    it('should tokenize a triple with an implicit integer datatype', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('<a><b> 123.');
        expect(tokens.length).toBe(5);
        expect(tokens[0].type).toBe(TokenType.IRIREF);
        expect(tokens[1].type).toBe(TokenType.IRIREF);
        expect(tokens[2].type).toBe(TokenType.INTEGER);
        expect(tokens[3].type).toBe(TokenType.DOT);
        expect(tokens[4].type).toBe(TokenType.EOF);
    });

    it('should tokenize comments correctly', () => {
        const lexer = new Lexer({ emitCommentTokens: true });
        const tokens = lexer.tokenize('# This is a comment\n<a> <b> <c> .') as Token[];

        expect(tokens.length).toBe(6); // COMMENT, IRIREF, IRIREF, IRIREF, DOT, EOF

        expect(tokens[0].type).toEqual(TokenType.COMMENT);

        expect(tokens[1].type).toEqual(TokenType.IRIREF);

        expect(tokens[2].type).toEqual(TokenType.IRIREF);

        expect(tokens[3].type).toEqual(TokenType.IRIREF);

        expect(tokens[4].type).toEqual(TokenType.DOT);

        const lexer2 = new Lexer({ emitCommentTokens: false });
        const tokens2 = lexer2.tokenize('# This is a comment\n<a> <b> <c> .') as Token[];

        expect(tokens2.length).toBe(5); // IRIREF, IRIREF, IRIREF, DOT, EOF


        expect(tokens2[0].type).toEqual(TokenType.IRIREF);

        expect(tokens2[1].type).toEqual(TokenType.IRIREF);
        expect(tokens2[2].type).toEqual(TokenType.IRIREF);

        expect(tokens2[3].type).toEqual(TokenType.DOT);
        expect(tokens2[4].type).toEqual(TokenType.EOF);
    });

    it('should tokenize whitespace correctly', () => {
        const lexer = new Lexer({ emitWhitespaceTokens: true });
        const tokens = lexer.tokenize('# This is a comment\n<a> <b> <c> .') as Token[];
        expect(tokens.length).toBe(9);


        const lexer2 = new Lexer({ emitCommentTokens: false });
        const tokens2 = lexer2.tokenize('# This is a comment\n<a> <b> <c> .') as Token[];

        expect(tokens2.length).toBe(5); // IRIREF, IRIREF, IRIREF, DOT, EOF


        expect(tokens2[0].type).toEqual(TokenType.IRIREF);

        expect(tokens2[1].type).toEqual(TokenType.IRIREF);
        expect(tokens2[2].type).toEqual(TokenType.IRIREF);

        expect(tokens2[3].type).toEqual(TokenType.DOT);
        expect(tokens2[4].type).toEqual(TokenType.EOF);
    });

    it('should tokenize RDF 1.2 delimiters, directives, and directional language tags', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('@version "1.2" . VERSION \'1.2\' << :s :p <<( :a :b "hi"@en--ltr )>> ~ :r >> {| :q "مرحبا"@ar-EG--rtl |} .');
        const types = tokens.map(t => t.type);
        expect(types).toEqual([
            TokenType.AT_VERSION,
            TokenType.STRING_LITERAL_QUOTE,
            TokenType.DOT,
            TokenType.VERSION,
            TokenType.STRING_LITERAL_SINGLE_QUOTE,
            TokenType.LTLT,
            TokenType.PNAME_LN,
            TokenType.PNAME_LN,
            TokenType.LTLT_LPAR,
            TokenType.PNAME_LN,
            TokenType.PNAME_LN,
            TokenType.STRING_LITERAL_QUOTE,
            TokenType.LANGTAG,
            TokenType.RPAR_GTGT,
            TokenType.TILDE,
            TokenType.PNAME_LN,
            TokenType.GTGT,
            TokenType.LBRACE_PIPE,
            TokenType.PNAME_LN,
            TokenType.STRING_LITERAL_QUOTE,
            TokenType.LANGTAG,
            TokenType.PIPE_RBRACE,
            TokenType.DOT,
            TokenType.EOF,
        ]);
        expect(tokens[12].value).toBe('@en--ltr');
        expect(tokens[20].value).toBe('@ar-EG--rtl');
    });



    /**
    it('should tokenize byte order mark at beginning as empty string', () => {
        const lexer = new Lexer();
        const tokens = lexer.tokenize('\ufeff') as Token[];
        expect(tokens).toEqual([
            expect.objectContaining({ type: 'eof', line: 1 })
        ]);
    });
 */
});
