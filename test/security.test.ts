import { describe, it, expect } from 'vitest';
import { TurtleParser, PARSE_CHUNK } from '../src/parser/turtle-parser.js';
import { NTriplesParser, NQuadsParser } from '../src/parser/ntriples-parser.js';
import { TurtleTransformStream } from '../src/parser/turtle-transform-stream.js';
import { Lexer } from '../src/lexer/lexer.js';
import { TokenType } from '../src/lexer/const/token-type.js';
import { BaseIRI } from '../src/parser/base-iri.js';
import { dataFactory } from '../src/data-factory.js';
// @ts-expect-error -- plain ESM script without declaration file
import { validateLockConfig } from '../scripts/sync-w3c-tests.mjs';

describe('Security Regression Tests', () => {
    describe('IRI Cache Isolation & Prefix Redefinition', () => {
        it('does not collide between prefixed names and explicit IRIs with the same raw text', () => {
            const parser = new TurtleParser();
            const quads = parser.parse(`
                @prefix urn: <https://hijacked.example/> .
                urn:foo <http://example.org/p> <urn:foo> .
            `);
            expect(quads).toHaveLength(1);
            expect(quads[0].subject.value).toBe('https://hijacked.example/foo');
            expect(quads[0].object.value).toBe('urn:foo');
        });

        it('does not allow a prior explicit IRI to bypass unknown prefix checks', () => {
            const parser = new TurtleParser();
            expect(() =>
                parser.parse(`
                    <ex:foo> <http://example.org/p> "ok" .
                    ex:foo <http://example.org/p> "should-fail" .
                `)
            ).toThrow(/Unknown prefix/);
        });

        it('invalidates cached prefixed names when @prefix or PREFIX is redefined', () => {
            const parser = new TurtleParser();
            const quads = parser.parse(`
                @prefix ex: <https://first.example/> .
                ex:item <http://example.org/v> "1" .
                @prefix ex: <https://second.example/> .
                ex:item <http://example.org/v> "2" .
                PREFIX ex: <https://third.example/>
                ex:item <http://example.org/v> "3" .
            `);
            expect(quads).toHaveLength(3);
            expect(quads[0].subject.value).toBe('https://first.example/item');
            expect(quads[1].subject.value).toBe('https://second.example/item');
            expect(quads[2].subject.value).toBe('https://third.example/item');
        });
    });

    describe('Cross-Document Base IRI Isolation', () => {
        it('resets @base between parse() calls on a reused TurtleParser instance', () => {
            const parser = new TurtleParser({ baseIri: 'https://default.example/root/' });

            const doc1 = parser.parse(`
                @base <https://attacker.example/other/> .
                <item> <http://example.org/p> "1" .
            `);
            expect(doc1[0].subject.value).toBe('https://attacker.example/other/item');

            const doc2 = parser.parse(`<item> <http://example.org/p> "2" .`);
            expect(doc2[0].subject.value).toBe('https://default.example/root/item');
        });
    });

    describe('Nesting Depth Limits (Stack Exhaustion Protection)', () => {
        it('rejects deeply nested collections', () => {
            const parser = new TurtleParser({ maxDepth: 16 });
            const nested = '('.repeat(20) + ' <http://example.org/x> ' + ')'.repeat(20);
            expect(() => parser.parse(`${nested} <http://example.org/p> "v" .`)).toThrow(RangeError);
        });

        it('rejects deeply nested blank node property lists', () => {
            const parser = new TurtleParser({ maxDepth: 16 });
            let doc = '<http://example.org/x>';
            for (let i = 0; i < 20; i++) {
                doc = `[ <http://example.org/p> ${doc} ]`;
            }
            expect(() => parser.parse(`${doc} .`)).toThrow(RangeError);
        });

        it('rejects deeply nested RDF 1.2 triple terms in TurtleParser', () => {
            const parser = new TurtleParser({ maxDepth: 16 });
            let term = '<http://example.org/o>';
            for (let i = 0; i < 20; i++) {
                term = `<<( <http://example.org/s> <http://example.org/p> ${term} )>>`;
            }
            expect(() => parser.parse(`<http://example.org/s> <http://example.org/p> ${term} .`)).toThrow(RangeError);
        });

        it('rejects deeply nested RDF 1.2 reified triples in TurtleParser', () => {
            const parser = new TurtleParser({ maxDepth: 16 });
            let term = '<http://example.org/o>';
            for (let i = 0; i < 20; i++) {
                term = `<< <http://example.org/s> <http://example.org/p> ${term} >>`;
            }
            expect(() => parser.parse(`${term} .`)).toThrow(RangeError);
        });

        it('rejects deeply nested RDF 1.2 annotation blocks', () => {
            const parser = new TurtleParser({ maxDepth: 16 });
            let doc = '<http://example.org/s> <http://example.org/p> <http://example.org/o>';
            for (let i = 0; i < 20; i++) {
                doc += ' {| <http://example.org/a> <http://example.org/b>';
            }
            doc += ' |}'.repeat(20) + ' .';
            expect(() => parser.parse(doc)).toThrow(RangeError);
        });

        it('rejects deeply nested RDF 1.2 triple terms in NTriplesParser', () => {
            const parser = new NTriplesParser({ maxDepth: 16 });
            let term = '<http://example.org/o>';
            for (let i = 0; i < 20; i++) {
                term = `<<( <http://example.org/s> <http://example.org/p> ${term} )>>`;
            }
            expect(() => parser.parse(`<http://example.org/s> <http://example.org/p> ${term} .\n`)).toThrow(RangeError);
        });

        it('throws TypeError in dataFactory.fromTerm for unknown termType', () => {
            expect(() => dataFactory.fromTerm({ termType: 'Unknown' } as never)).toThrow(TypeError);
        });
    });

    describe('Resource Limits & Error Truncation', () => {
        it('enforces maxInputLength and maxQuads in TurtleParser', () => {
            const limitedLen = new TurtleParser({ maxInputLength: 10 });
            expect(() => limitedLen.parse('<http://example.org/a> <http://example.org/b> <http://example.org/c> .')).toThrow(RangeError);

            const limitedQuads = new TurtleParser({ maxQuads: 2 });
            expect(() =>
                limitedQuads.parse(`
                    <http://example.org/a> <http://example.org/p> "1", "2", "3" .
                `)
            ).toThrow(RangeError);
        });

        it('enforces maxInputLength and maxQuads in NTriplesParser', () => {
            const limitedLen = new NTriplesParser({ maxInputLength: 10 });
            expect(() => limitedLen.parse('<http://example.org/a> <http://example.org/b> <http://example.org/c> .\n')).toThrow(RangeError);

            const limitedQuads = new NTriplesParser({ maxQuads: 1 });
            expect(() =>
                limitedQuads.parse(
                    '<http://example.org/a> <http://example.org/p> "1" .\n' +
                    '<http://example.org/a> <http://example.org/p> "2" .\n'
                )
            ).toThrow(RangeError);
        });

        it('truncates long unrecognized tokens in Lexer error messages', () => {
            const lexer = new Lexer();
            const longBadToken = '!'.repeat(500);
            const tokens = lexer.tokenize(longBadToken);
            const errTok = tokens.find(t => t.type === TokenType.ERROR);
            expect(errTok?.error?.message.length).toBeLessThan(120);
        });
    });

    describe('Directive IRI Validation & Lexer IRI Edge Cases', () => {
        it('rejects forbidden characters decoded from Unicode escapes in @prefix and @base', () => {
            const parser = new TurtleParser();
            expect(() => parser.parse('@prefix ex: <http://example.org/\\u0020bad/> .')).toThrow(/Invalid character in IRI/);
            expect(() => parser.parse('PREFIX ex: <http://example.org/\\u003Cbad/>')).toThrow(/Invalid character in IRI/);
            expect(() => parser.parse('@base <http://example.org/\\u0000bad/> .')).toThrow(/Invalid character in IRI/);
            expect(() => parser.parse('BASE <http://example.org/\\u0022bad/>')).toThrow(/Invalid character in IRI/);
        });

        it('decodes valid Unicode escapes in @prefix and @base', () => {
            const parser = new TurtleParser();
            const quads = parser.parse(`
                @prefix ex: <http://example.org/\\u0061/> .
                ex:item <http://example.org/p> "ok" .
            `);
            expect(quads[0].subject.value).toBe('http://example.org/a/item');
        });

        it('rejects backtick and lone surrogates in Lexer.readIRI()', () => {
            const lexer = new Lexer();
            expect(() => lexer.tokenize('<http://example.org/a`b>')).toThrow(/Invalid character in IRI/);
            // Lone high surrogate immediately before '>' must not skip over '>'
            expect(() => lexer.tokenize('<http://example.org/\uD800>')).toThrow(/Invalid surrogate pair in IRI/);
            // Lone low surrogate
            expect(() => lexer.tokenize('<http://example.org/\uDC00>')).toThrow(/Lone low surrogate in IRI/);
        });
    });

    describe('TurtleTransformStream Incremental Bounds & Correctness', () => {
        it('enforces maxBufferSize on unbounded streams without statement terminators', async () => {
            const stream = new ReadableStream<string>({
                start(controller) {
                    controller.enqueue('<http://example.org/s> <http://example.org/p> "' + 'a'.repeat(200));
                    controller.close();
                }
            });

            const quadStream = stream.pipeThrough(new TurtleTransformStream({ maxBufferSize: 100 }));
            const reader = quadStream.getReader();
            await expect(reader.read()).rejects.toThrow(RangeError);
        });

        it('does not mis-split prefixed names or decimals with dots across chunk boundaries', async () => {
            const chunks = [
                '@prefix ex: <http://example.org/> .\n',
                'ex:item.',
                'sub ex:val 1.',
                '5 ;\n ex:note "a. b." .\n',
                '# comment with . dot\n',
                'ex:other ex:val 2 .'
            ];

            const stream = new ReadableStream<string>({
                start(controller) {
                    for (const c of chunks) controller.enqueue(c);
                    controller.close();
                }
            });

            const quadStream = stream.pipeThrough(new TurtleTransformStream());
            const reader = quadStream.getReader();
            const quads = [];
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                quads.push(value);
            }

            expect(quads).toHaveLength(3);
            expect(quads[0].subject.value).toBe('http://example.org/item.sub');
            expect(quads[0].object.value).toBe('1.5');
            expect(quads[1].object.value).toBe('a. b.');
            expect(quads[2].subject.value).toBe('http://example.org/other');
        });
    });

    describe('BaseIRI RFC 3986 Dot-Segment Resolution', () => {
        it('resolves RFC 3986 §5.4 dot-segment examples accurately', () => {
            const base = new BaseIRI('http://a/b/c/d;p?q');
            expect(base.resolve('/./g')).toBe('http://a/g');
            expect(base.resolve('/../g')).toBe('http://a/g');
            expect(base.resolve('../../../g')).toBe('http://a/g');
            expect(base.resolve('a/b/c/./../../g')).toBe('http://a/b/c/a/g');
            expect(base.resolve('mid/content=5/../6')).toBe('http://a/b/c/mid/6');
            expect(base.resolve('g')).toBe('http://a/b/c/g');
            expect(base.resolve('.')).toBe('http://a/b/c/');
            expect(base.resolve('..')).toBe('http://a/b/');
            expect(base.resolve('')).toBe('http://a/b/c/d;p?q');
            expect(base.resolve('#s')).toBe('http://a/b/c/d;p?q#s');
        });

        it('handles relative @base without double-resolving paths', () => {
            const parser = new TurtleParser({ baseIri: 'a/b/' });
            const quads = parser.parse('@base <c/d/> .\n<item> <http://example.org/p> "ok" .');
            expect(quads[0].subject.value).toBe('a/b/c/d/item');
        });

        it('removes thousands of dot-segments in linear time', () => {
            const base = new BaseIRI('http://example.org/root/');
            const dotPath = '/' + './'.repeat(10_000) + '../'.repeat(10_000) + 'target';
            const start = performance.now();
            const resolved = base.resolve(dotPath);
            const elapsed = performance.now() - start;
            expect(resolved).toBe('http://example.org/target');
            expect(elapsed).toBeLessThan(250);
        });
    });

    describe('F-01: IRI Expansion Amplification Limits (maxIriLength)', () => {
        it('rejects oversized options.baseIri', () => {
            expect(() => new TurtleParser({ baseIri: 'http://example.org/' + 'a'.repeat(100), maxIriLength: 64 })).toThrow(RangeError);
        });

        it('enforces default maxIriLength (16384) against long @base / @prefix IRIs', () => {
            const parser = new TurtleParser();
            const hugeBase = `@base <http://example.org/${'a'.repeat(20_000)}/> .\n<x> <http://example.org/p> "1" .`;
            expect(() => parser.parse(hugeBase)).toThrow(RangeError);
        });

        it('rejects @base, BASE, and chained relative @base exceeding maxIriLength', () => {
            const parser = new TurtleParser({ maxIriLength: 64 });
            expect(() => parser.parse(`@base <http://example.org/${'a'.repeat(60)}/> .`)).toThrow(RangeError);
            expect(() => parser.parse(`BASE <http://example.org/${'a'.repeat(60)}/>`)).toThrow(RangeError);
            // Chained relative @base that exceeds maxIriLength after resolution
            expect(() =>
                parser.parse(`
                    @base <http://example.org/${'a'.repeat(30)}/> .
                    @base <${'b'.repeat(30)}/> .
                `)
            ).toThrow(RangeError);
        });

        it('rejects @prefix, PREFIX, resolved relative IRIs, and expanded prefixed names exceeding maxIriLength', () => {
            const parser = new TurtleParser({ maxIriLength: 64 });
            expect(() => parser.parse(`@prefix ex: <http://example.org/${'a'.repeat(60)}/> .`)).toThrow(RangeError);
            expect(() => parser.parse(`PREFIX ex: <http://example.org/${'a'.repeat(60)}/>`)).toThrow(RangeError);

            // Relative IRI whose resolved value exceeds maxIriLength
            expect(() =>
                parser.parse(`
                    @base <http://example.org/${'a'.repeat(35)}/> .
                    <${'b'.repeat(20)}> <http://example.org/p> "1" .
                `)
            ).toThrow(RangeError);

            // Prefixed name whose expanded value (base + local) exceeds maxIriLength
            expect(() =>
                parser.parse(`
                    @prefix ex: <http://example.org/${'a'.repeat(35)}/> .
                    ex:${'b'.repeat(20)} <http://example.org/p> "1" .
                `)
            ).toThrow(RangeError);

            // Unicode-escaped IRIREF whose decoded value exceeds maxIriLength
            expect(() =>
                parser.parse(`<http://example.org/${'\\u0061'.repeat(60)}> <http://example.org/p> "1" .`)
            ).toThrow(RangeError);
        });
    });

    describe('F-02: Streaming O(N) Scanning, Cumulative Limits, and Prefix Caps', () => {
        it('enforces maxPrefixes on @prefix and PREFIX while allowing redefinition at the cap', () => {
            const parser = new TurtleParser({ maxPrefixes: 2 });
            const ok = parser.parse(`
                @prefix a: <http://example.org/a/> .
                PREFIX b: <http://example.org/b/>
                @prefix a: <http://example.org/a2/> .
                a:s b:p "ok" .
            `);
            expect(ok).toHaveLength(1);
            expect(ok[0].subject.value).toBe('http://example.org/a2/s');

            expect(() =>
                parser.parse(`
                    @prefix a: <http://example.org/a/> .
                    @prefix b: <http://example.org/b/> .
                    @prefix c: <http://example.org/c/> .
                `)
            ).toThrow(RangeError);

            expect(() =>
                parser.parse(`
                    PREFIX a: <http://example.org/a/>
                    PREFIX b: <http://example.org/b/>
                    PREFIX c: <http://example.org/c/>
                `)
            ).toThrow(RangeError);
        });

        it('enforces maxPrefixes cumulatively across TurtleTransformStream chunks', async () => {
            const stream = new ReadableStream<string>({
                start(controller) {
                    controller.enqueue('@prefix p1: <http://example.org/1/> .\n');
                    controller.enqueue('@prefix p2: <http://example.org/2/> .\n');
                    controller.enqueue('@prefix p3: <http://example.org/3/> .\n');
                    controller.close();
                }
            });

            const quadStream = stream.pipeThrough(new TurtleTransformStream({ maxPrefixes: 2 }));
            const reader = quadStream.getReader();
            await expect(reader.read()).rejects.toThrow(RangeError);
        });

        it('enforces cumulative maxInputLength across TurtleTransformStream chunks and comments', async () => {
            const stream = new ReadableStream<string>({
                start(controller) {
                    for (let i = 0; i < 10; i++) {
                        controller.enqueue('<http://example.org/s> <http://example.org/p> "v" .\n');
                    }
                    controller.close();
                }
            });

            const quadStream = stream.pipeThrough(new TurtleTransformStream({ maxInputLength: 120 }));
            const reader = quadStream.getReader();
            await expect(
                (async () => {
                    while (true) {
                        const { done } = await reader.read();
                        if (done) break;
                    }
                })()
            ).rejects.toThrow(RangeError);

            // Also catches comment-only streams with zero quads
            const commentStream = new ReadableStream<string>({
                start(controller) {
                    for (let i = 0; i < 10; i++) {
                        controller.enqueue('# ' + 'x'.repeat(20) + '\n');
                    }
                    controller.close();
                }
            });
            const commentQuads = commentStream.pipeThrough(new TurtleTransformStream({ maxInputLength: 100 }));
            const commentReader = commentQuads.getReader();
            await expect(commentReader.read()).rejects.toThrow(RangeError);
        });

        it('enforces cumulative maxInputLength across internal incremental chunk calls', () => {
            const parser = new TurtleParser({ maxInputLength: 100 });
            const stmt = '<http://example.org/s> <http://example.org/p> "1" .\n';
            expect(parser[PARSE_CHUNK](stmt)).toHaveLength(1);
            expect(() => parser[PARSE_CHUNK](stmt)).toThrow(RangeError);
        });

        it('scans many small unfinished stream chunks in linear O(N) time', async () => {
            // 2,000 chunks of 256 bytes (~512 KB) inside one string literal before closing '.'
            const chunkPayload = 'a'.repeat(256);
            const stream = new ReadableStream<string>({
                start(controller) {
                    controller.enqueue('<http://example.org/s> <http://example.org/p> "');
                    for (let i = 0; i < 2000; i++) {
                        controller.enqueue(chunkPayload);
                    }
                    controller.enqueue('" .\n');
                    controller.close();
                }
            });

            const start = performance.now();
            const quadStream = stream.pipeThrough(new TurtleTransformStream());
            const reader = quadStream.getReader();
            const quads = [];
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                quads.push(value);
            }
            const elapsed = performance.now() - start;

            expect(quads).toHaveLength(1);
            expect(quads[0].object.value.length).toBe(2000 * 256);
            expect(elapsed).toBeLessThan(250);
        });

        it('handles chunk boundaries across PN_LOCAL_ESC, empty strings, triple quotes, and RDF 1.2 delimiters', async () => {
            const doc = [
                '@prefix ex: <http://example.org/> .\n',
                'ex:a\\. ex:b\\\'c "" .\n',
                'ex:d\\#e ex:f\\(g """hello . "" world""" .\n',
                '<< ex:s ex:p ex:o >> ex:note "ok" {| ex:k """""" |} .\n',
            ].join('');

            // Feed 1 character at a time to stress every incremental state transition
            const stream = new ReadableStream<string>({
                start(controller) {
                    for (let i = 0; i < doc.length; i++) {
                        controller.enqueue(doc[i]);
                    }
                    controller.close();
                }
            });

            const quadStream = stream.pipeThrough(new TurtleTransformStream());
            const reader = quadStream.getReader();
            const quads = [];
            while (true) {
                const { done, value } = await reader.read();
                if (done) break;
                quads.push(value);
            }

            expect(quads).toHaveLength(6);
            expect(quads[0].subject.value).toBe('http://example.org/a.');
            expect(quads[0].predicate.value).toBe("http://example.org/b'c");
            expect(quads[0].object.value).toBe('');
            expect(quads[1].subject.value).toBe('http://example.org/d#e');
            expect(quads[1].predicate.value).toBe('http://example.org/f(g');
            expect(quads[1].object.value).toBe('hello . "" world');
        });

        it('rejects non-finite or invalid numeric security limit options', () => {
            expect(() => new TurtleParser({ maxDepth: Number.NaN })).toThrow(RangeError);
            expect(() => new TurtleParser({ maxDepth: 0 })).toThrow(RangeError);
            expect(() => new TurtleParser({ maxInputLength: -1 })).toThrow(RangeError);
            expect(() => new TurtleParser({ maxQuads: Number.POSITIVE_INFINITY })).toThrow(RangeError);
            expect(() => new TurtleParser({ maxIriLength: 0 })).toThrow(RangeError);
            expect(() => new TurtleParser({ maxPrefixes: -5 })).toThrow(RangeError);
            expect(() => new TurtleTransformStream({ maxBufferSize: Number.NaN })).toThrow(RangeError);
            expect(() => new TurtleTransformStream({ maxBufferSize: 0 })).toThrow(RangeError);
            expect(() => new NTriplesParser({ maxDepth: Number.NaN })).toThrow(RangeError);
            expect(() => new NTriplesParser({ maxDepth: 0 })).toThrow(RangeError);
            expect(() => new NTriplesParser({ maxInputLength: -1 })).toThrow(RangeError);
            expect(() => new NTriplesParser({ maxQuads: Number.POSITIVE_INFINITY })).toThrow(RangeError);
        });
    });

    describe('F-03: Blank Node Scoping & Collision Prevention', () => {
        it('prevents explicit blank node labels from colliding with anonymous blank nodes', () => {
            const parser = new TurtleParser();
            const quads = parser.parse(`
                _:b1 <http://example.org/p> "explicit1" .
                _:g_1 <http://example.org/p> "explicit2" .
                [] <http://example.org/p> "anon" .
                [ <http://example.org/p> "plist" ] .
                ( "item" ) <http://example.org/p> "list" .
            `);
            const explicit1 = quads[0].subject;
            const explicit2 = quads[1].subject;
            const anon = quads[2].subject;
            const plist = quads[3].subject;
            const listHead = quads[4].subject;

            expect(explicit1.equals(anon)).toBe(false);
            expect(explicit2.equals(anon)).toBe(false);
            expect(explicit1.equals(plist)).toBe(false);
            expect(anon.equals(plist)).toBe(false);
            expect(explicit1.equals(listHead)).toBe(false);
        });

        it('isolates explicit blank node labels across documents while keeping them consistent within one document', () => {
            const turtleParser = new TurtleParser();
            const doc1 = turtleParser.parse('_:shared <http://example.org/p> "1" . _:shared <http://example.org/q> "2" .');
            const doc2 = turtleParser.parse('_:shared <http://example.org/p> "3" .');
            expect(doc1[0].subject.equals(doc1[1].subject)).toBe(true);
            expect(doc1[0].subject.equals(doc2[0].subject)).toBe(false);

            const ntParser = new NTriplesParser();
            const nt1 = ntParser.parse('_:shared <http://example.org/p> "1" .\n_:shared <http://example.org/q> "2" .\n');
            const nt2 = ntParser.parse('_:shared <http://example.org/p> "3" .\n');
            expect(nt1[0].subject.equals(nt1[1].subject)).toBe(true);
            expect(nt1[0].subject.equals(nt2[0].subject)).toBe(false);
            expect(doc1[0].subject.equals(nt1[0].subject)).toBe(false);

            const nqParser = new NQuadsParser();
            const nq1 = nqParser.parse('_:g <http://example.org/p> "1" _:g .\n');
            const nq2 = nqParser.parse('_:g <http://example.org/p> "1" _:g .\n');
            expect(nq1[0].subject.equals(nq1[0].graph)).toBe(true);
            expect(nq1[0].subject.equals(nq2[0].subject)).toBe(false);
        });

        it('preserves blank node identity across chunks within one TurtleTransformStream but isolates across streams', async () => {
            const runStream = async (chunks: string[]) => {
                const stream = new ReadableStream<string>({
                    start(controller) {
                        for (const c of chunks) controller.enqueue(c);
                        controller.close();
                    }
                });
                const reader = stream.pipeThrough(new TurtleTransformStream()).getReader();
                const out = [];
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    out.push(value);
                }
                return out;
            };

            const s1 = await runStream([
                '_:node <http://example.org/p> "1" .\n',
                '_:node <http://example.org/q> "2" .\n',
            ]);
            const s2 = await runStream([
                '_:node <http://example.org/p> "3" .\n',
            ]);

            expect(s1[0].subject.equals(s1[1].subject)).toBe(true);
            expect(s1[0].subject.equals(s2[0].subject)).toBe(false);
        });

        it('supports opt-in preserveBlankNodeLabels on NTriplesParser', () => {
            const ntParser = new NTriplesParser({ preserveBlankNodeLabels: true });
            const quads = ntParser.parse('_:raw1 <http://example.org/p> "1" .\n');
            expect(quads[0].subject.value).toBe('raw1');
        });
    });

    describe('F-04: W3C Sync Script Lockfile Validation', () => {
        const validRepo = 'https://github.com/w3c/rdf-tests.git';
        const validSha = 'd50a26826f57e04c356d5c30f47fc03125d2a370';
        const validPaths = ['rdf/rdf11/rdf-turtle'];

        it('accepts a valid lockfile configuration', () => {
            expect(() => validateLockConfig(validRepo, 'main', validSha, validPaths)).not.toThrow();
        });

        it('rejects git option injection in commit SHA and invalid commits', () => {
            expect(() => validateLockConfig(validRepo, 'main', '--upload-pack=id', validPaths)).toThrow(/Invalid commit SHA/);
            expect(() => validateLockConfig(validRepo, 'main', 'not-a-sha', validPaths)).toThrow(/Invalid commit SHA/);
        });

        it('rejects untrusted repo URLs, invalid branches, and path traversal', () => {
            expect(() => validateLockConfig('https://evil.example/repo.git', 'main', validSha, validPaths)).toThrow(/Untrusted repository/);
            expect(() => validateLockConfig(validRepo, '-flag', validSha, validPaths)).toThrow(/Invalid branch/);
            expect(() => validateLockConfig(validRepo, 'main..other', validSha, validPaths)).toThrow(/Invalid branch/);
            expect(() => validateLockConfig(validRepo, 'main', validSha, ['../outside'])).toThrow(/Path traversal/);
            expect(() => validateLockConfig(validRepo, 'main', validSha, ['rdf\\..\\outside'])).toThrow(/Path traversal/);
        });
    });

    describe('F-07 & F-08: IRI Validation, Authority Promotion, Surrogates, and Error Sanitization', () => {
        it('rejects invalid options.baseIri containing forbidden chars or lone surrogates', () => {
            expect(() => new TurtleParser({ baseIri: 'http://example.org/bad iri' })).toThrow(/Invalid character in base IRI/);
            expect(() => new TurtleParser({ baseIri: 'http://example.org/#frag\ninjected' })).toThrow(/Invalid character in base IRI/);
            expect(() => new TurtleParser({ baseIri: 'http://example.org/\uD800' })).toThrow(/surrogate/);
            expect(() => new TurtleParser({ baseIri: 'http://example.org/\uDC00' })).toThrow(/surrogate/);
        });

        it('prevents authority promotion when recomposing scheme-only or relative bases with // paths', () => {
            const urnBase = new BaseIRI('urn:foo/bar');
            expect(urnBase.resolve('/.//evil.example/x')).toBe('urn:/.//evil.example/x');

            const pathOnlyHttp = new BaseIRI('http:/a/b');
            expect(pathOnlyHttp.resolve('/.//evil.example/x')).toBe('http:/.//evil.example/x');

            const relBase = new BaseIRI('/a/b');
            expect(relBase.resolve('/.//evil.example/x')).toBe('/.//evil.example/x');

            // Normal authority-bearing bases and protocol-relative refs remain RFC 3986 compliant
            const httpBase = new BaseIRI('http://example.org/a/b');
            expect(httpBase.resolve('//other.example/x')).toBe('http://other.example/x');
            expect(httpBase.resolve('/.//x')).toBe('http://example.org//x');
        });

        it('rejects raw lone surrogates in Turtle string literals and EOF high surrogates in Lexer', () => {
            const lexer = new Lexer();
            expect(() => lexer.tokenize('"bad\uD800str"')).toThrow(/surrogate/);
            expect(() => lexer.tokenize('"bad\uDC00str"')).toThrow(/surrogate/);
            // Valid surrogate pair (😀) is accepted
            expect(() => lexer.tokenize('"good\uD83D\uDE00str"')).not.toThrow();
            // Trailing lone high surrogate at EOF in blank node label must throw instead of producing NaN
            expect(() => lexer.tokenize('_:a\uD800')).toThrow(/surrogate/);
        });

        it('validates decoded Unicode escapes in standalone Lexer.readIRI()', () => {
            const lexer = new Lexer();
            expect(() => lexer.tokenize('<http://example.org/\\u0020>')).toThrow(/Invalid character in IRI/);
            expect(() => lexer.tokenize('<http://example.org/\\u003C>')).toThrow(/Invalid character in IRI/);
            expect(() => lexer.tokenize('<http://example.org/\\uD800>')).toThrow(/Invalid Unicode code point/);
            expect(() => lexer.tokenize('<http://example.org/\\U00110000>')).toThrow(/Invalid Unicode code point/);
            expect(() => lexer.tokenize('<http://example.org/\\u0061>')).not.toThrow();
        });

        it('truncates long invalid language tags and sanitizes control chars in error messages', () => {
            const parser = new TurtleParser();
            const longLang = 'a'.repeat(500);
            try {
                parser.parse(`<http://example.org/s> <http://example.org/p> "v"@${longLang} .`);
                expect.unreachable('should have thrown');
            } catch (e) {
                expect((e as Error).message.length).toBeLessThan(120);
            }

            const ntParser = new NTriplesParser();
            try {
                ntParser.parse('<http://example.org/s> <http://example.org/p> "v" .\x1b');
                expect.unreachable('should have thrown');
            } catch (e) {
                expect((e as Error).message).not.toContain('\x1b');
            }

            try {
                dataFactory.fromTerm({ termType: '\x1b' + 'X'.repeat(200) } as never);
                expect.unreachable('should have thrown');
            } catch (e) {
                expect((e as Error).message).not.toContain('\x1b');
                expect((e as Error).message.length).toBeLessThan(120);
            }
        });
    });

    describe('F-10: Mixed-Factory Depth Guard & DAG Budget in dataFactory', () => {
        it('enforces nesting depth in QuadImpl.equals() across foreign Quad implementations', () => {
            const s = dataFactory.namedNode('http://example.org/s');
            const p = dataFactory.namedNode('http://example.org/p');
            const g = dataFactory.defaultGraph();

            // Build deeply nested foreign (plain-object, not QuadImpl) Quads
            let foreignA: any = dataFactory.namedNode('http://example.org/o');
            let foreignB: any = dataFactory.namedNode('http://example.org/o');
            for (let i = 0; i < 270; i++) {
                foreignA = { termType: 'Quad', value: '', subject: s, predicate: p, object: foreignA, graph: g, equals: () => true };
                foreignB = { termType: 'Quad', value: '', subject: s, predicate: p, object: foreignB, graph: g, equals: () => true };
            }
            const wrappedA = dataFactory.quad(s, p, foreignA, g);
            const wrappedB = dataFactory.quad(s, p, foreignB, g);
            expect(() => wrappedA.equals(wrappedB)).toThrow(RangeError);
        });

        it('bounds exponential DAG traversal in QuadImpl.equals() and dataFactory.fromQuad()', () => {
            const p = dataFactory.namedNode('http://example.org/p');
            const g = dataFactory.defaultGraph();
            const leafA = dataFactory.namedNode('http://example.org/leaf');
            const leafB = dataFactory.namedNode('http://example.org/leaf');

            // 20-level binary DAG has 2^20 (> 1,000,000) paths but only 20 depth
            let dagA: any = leafA;
            let dagB: any = leafB;
            for (let i = 0; i < 20; i++) {
                dagA = dataFactory.quad(dagA, p, dagA, g);
                dagB = dataFactory.quad(dagB, p, dagB, g);
            }

            expect(() => dagA.equals(dagB)).toThrow(RangeError);
            expect(() => dataFactory.fromQuad(dagA)).toThrow(RangeError);
        });
    });
});
