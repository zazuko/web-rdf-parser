import { describe, it, expect } from 'vitest';
import type { Quad } from '@rdfjs/types';
import env from '@zazuko/env/web';
import { TurtleTransformStream } from '../src/parser/turtle-transform-stream.js';
import { NTriplesTransformStream, NQuadsTransformStream } from '../src/parser/ntriples-transform-stream.js';
import { collectInto } from '../src/parser/stream-helpers.js';

async function collectStream(chunks: string[], transform: TransformStream<string, Quad>): Promise<Quad[]> {
    const stream = new ReadableStream<string>({
        start(controller) {
            for (const c of chunks) controller.enqueue(c);
            controller.close();
        }
    });
    const reader = stream.pipeThrough(transform).getReader();
    const quads: Quad[] = [];
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        quads.push(value);
    }
    return quads;
}

async function readAll(stream: ReadableStream<Quad>): Promise<Quad[]> {
    const reader = stream.getReader();
    const out: Quad[] = [];
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        out.push(value);
    }
    return out;
}

describe('TurtleTransformStream', () => {
    it('should parse chunks of Turtle text streamed through native ReadableStream', async () => {
        const chunk1 = `@prefix ex: <http://example.org/> .\n ex:alice a ex:`;
        const chunk2 = `Person ;\n ex:name "Alice" .`;
        const chunk3 = `\n ex:bob a ex:Person .`;

        const quads = await collectStream([chunk1, chunk2, chunk3], new TurtleTransformStream());

        expect(quads.length).toBe(3);
        expect(quads[0].subject.value).toBe('http://example.org/alice');
        expect(quads[0].object.value).toBe('http://example.org/Person');
        expect(quads[1].predicate.value).toBe('http://example.org/name');
        expect(quads[1].object.value).toBe('Alice');
        expect(quads[2].subject.value).toBe('http://example.org/bob');
    });

    it('should handle arbitrary 2-character chunks cut across keywords, IRIs, and literals', async () => {
        const fullText = `@prefix schema: <http://schema.org/> .
@prefix ex: <http://example.org/> .

ex:alice a schema:Person ;
    schema:name "Alice in Wonderland" ;
    schema:age 30 .

ex:bob a schema:Person ;
    schema:knows ex:alice .
`;

        const chunks: string[] = [];
        for (let i = 0; i < fullText.length; i += 2) {
            chunks.push(fullText.slice(i, i + 2));
        }

        const quads = await collectStream(chunks, new TurtleTransformStream());

        expect(quads.length).toBe(5);
        expect(quads[0].subject.value).toBe('http://example.org/alice');
        expect(quads[1].object.value).toBe('Alice in Wonderland');
        expect(quads[4].subject.value).toBe('http://example.org/bob');
        expect(quads[4].object.value).toBe('http://example.org/alice');
    });

    it('handles empty streams, interspersed empty chunks, and whitespace/comment-only streams', async () => {
        expect(await collectStream([], new TurtleTransformStream())).toEqual([]);
        expect(await collectStream(['', '', ''], new TurtleTransformStream())).toEqual([]);
        expect(await collectStream(['   \n\t# just a comment\n  '], new TurtleTransformStream())).toEqual([]);

        const quads = await collectStream(
            ['', '<http://example.org/s>', '', ' <http://example.org/p> ', '', '"ok" .', ''],
            new TurtleTransformStream()
        );
        expect(quads).toHaveLength(1);
        expect(quads[0].object.value).toBe('ok');
    });

    it('preserves baseIri and handles @base / @prefix redefinition across chunk boundaries', async () => {
        const chunks = [
            '<initial> <http://example.org/p> "0" .\n',
            '@base <https://first.example/dir/> .\n',
            '@prefix ex: <sub/> .\n',
            '<rel1> ex:p "1" .\n',
            '@base <https://second.example/> .\n',
            'PREFIX ex: <https://override.example/>\n',
            '<rel2> ex:p "2" .\n',
        ];

        const quads = await collectStream(chunks, new TurtleTransformStream({ baseIri: 'https://root.example/' }));
        expect(quads).toHaveLength(3);
        expect(quads[0].subject.value).toBe('https://root.example/initial');
        expect(quads[1].subject.value).toBe('https://first.example/dir/rel1');
        expect(quads[1].predicate.value).toBe('https://first.example/dir/sub/p');
        expect(quads[2].subject.value).toBe('https://second.example/rel2');
        expect(quads[2].predicate.value).toBe('https://override.example/p');
    });

    it('handles nested collections, blank node property lists, and RDF 1.2 constructs across chunks', async () => {
        const doc = `
            @prefix ex: <http://example.org/> .
            [ ex:list ( 1 2 [ ex:nested "yes" ] ) ] ex:ref <<( ex:s ex:p "tt" )>> {| ex:by ex:me |} .
        `;
        const chunks: string[] = [];
        for (let i = 0; i < doc.length; i += 3) {
            chunks.push(doc.slice(i, i + 3));
        }
        const quads = await collectStream(chunks, new TurtleTransformStream());
        expect(quads.length).toBeGreaterThanOrEqual(10);
    });

    it('propagates syntax errors both mid-stream (transform) and at EOF (flush)', async () => {
        // Mid-stream syntax error on first complete statement
        await expect(
            collectStream(
                ['<http://example.org/s> INVALID .\n', '<http://example.org/s> <http://example.org/p> "2" .\n'],
                new TurtleTransformStream()
            )
        ).rejects.toThrow();

        // EOF syntax error in flush (missing object and '.')
        await expect(
            collectStream(['<http://example.org/s> <http://example.org/p>'], new TurtleTransformStream())
        ).rejects.toThrow();

        // Unterminated string literal at EOF
        await expect(
            collectStream(['<http://example.org/s> <http://example.org/p> "unterminated'], new TurtleTransformStream())
        ).rejects.toThrow();
    });

    it('forwards custom factory, preserveBlankNodeLabels, maxDepth, maxIriLength, and cumulative maxQuads', async () => {
        const customQuads = await collectStream(
            ['_:raw <http://example.org/p> "1" .\n'],
            new TurtleTransformStream({ factory: env, preserveBlankNodeLabels: true })
        );
        expect(customQuads[0].subject.value).toBe('raw');
        expect(env.dataset(customQuads).size).toBe(1);

        // Cumulative maxQuads across chunks
        await expect(
            collectStream(
                [
                    '<http://example.org/s> <http://example.org/p> "1" .\n',
                    '<http://example.org/s> <http://example.org/p> "2" .\n',
                    '<http://example.org/s> <http://example.org/p> "3" .\n',
                ],
                new TurtleTransformStream({ maxQuads: 2 })
            )
        ).rejects.toThrow(RangeError);

        // maxDepth across chunks
        const deep = '('.repeat(10) + ' <http://example.org/x> ' + ')'.repeat(10) + ' <http://example.org/p> "v" .\n';
        await expect(
            collectStream([deep.slice(0, 15), deep.slice(15)], new TurtleTransformStream({ maxDepth: 5 }))
        ).rejects.toThrow(RangeError);

        // maxIriLength across chunks
        await expect(
            collectStream(
                ['@base <http://example.org/' + 'a'.repeat(40) + '/> .\n', '<item> <http://example.org/p> "1" .\n'],
                new TurtleTransformStream({ maxIriLength: 50 })
            )
        ).rejects.toThrow(RangeError);
    });

    it('works end-to-end with Uint8Array -> TextDecoderStream -> TurtleTransformStream on split UTF-8 bytes', async () => {
        const text = '@prefix ex: <http://example.org/> .\nex:s ex:label "Flüchtlingsanlehre مرحبا 😀" .\n';
        const bytes = new TextEncoder().encode(text);

        // Emit 1 byte at a time so every multi-byte UTF-8 sequence is split across chunks
        const byteStream = new ReadableStream<BufferSource>({
            start(controller) {
                for (let i = 0; i < bytes.length; i++) {
                    controller.enqueue(bytes.subarray(i, i + 1));
                }
                controller.close();
            }
        });

        const quadStream = byteStream
            .pipeThrough(new TextDecoderStream())
            .pipeThrough(new TurtleTransformStream());

        const quads = await readAll(quadStream);
        expect(quads).toHaveLength(1);
        expect(quads[0].object.value).toBe('Flüchtlingsanlehre مرحبا 😀');
    });
});

describe('NTriplesTransformStream & NQuadsTransformStream', () => {
    it('streams N-Triples across arbitrary small chunks, CRLF splits, comments, and RDF 1.2 syntax', async () => {
        const doc = [
            'VERSION "1.2"\r\n',
            '# comment line\n',
            '<http://example.org/s1> <http://example.org/p> "Hello"@en--ltr .\r\n',
            '_:b1 <http://example.org/p> <<( <http://example.org/a> <http://example.org/b> "1" )>> .\n',
            '_:b1 <http://example.org/p2> "final line without trailing newline" .',
        ].join('');

        const chunks: string[] = [];
        for (let i = 0; i < doc.length; i += 2) {
            chunks.push(doc.slice(i, i + 2));
        }

        const quads = await collectStream(chunks, new NTriplesTransformStream());
        expect(quads).toHaveLength(3);
        expect(quads[0].object.value).toBe('Hello');
        expect(quads[1].object.termType).toBe('Quad');
        expect(quads[1].subject.equals(quads[2].subject)).toBe(true);
        expect(quads[2].object.value).toBe('final line without trailing newline');
    });

    it('streams N-Quads with named graphs, blank node graphs, and default graph', async () => {
        const chunks = [
            '<http://example.org/s> <http://example.org/p> "g1" <http://example.org/g1> .\n',
            '_:g <http://example.org/p> "g2" _:g .\n',
            '<http://example.org/s> <http://example.org/p> "default" .\n',
        ];

        const quads = await collectStream(chunks, new NQuadsTransformStream());
        expect(quads).toHaveLength(3);
        expect(quads[0].graph.value).toBe('http://example.org/g1');
        expect(quads[1].subject.equals(quads[1].graph)).toBe(true);
        expect(quads[2].graph.termType).toBe('DefaultGraph');
    });

    it('handles empty streams, interspersed empty chunks, comments, and CR-only line endings', async () => {
        expect(await collectStream([], new NTriplesTransformStream())).toEqual([]);
        expect(await collectStream(['', ''], new NQuadsTransformStream())).toEqual([]);
        expect(await collectStream(['# comment\n   \r\n'], new NTriplesTransformStream())).toEqual([]);

        const crOnly = await collectStream(
            [
                '',
                '<http://example.org/s> <http://example.org/p> "1" .\r',
                '',
                '<http://example.org/s> <http://example.org/p> "2" .\r',
            ],
            new NTriplesTransformStream()
        );
        expect(crOnly).toHaveLength(2);
        expect(crOnly[0].object.value).toBe('1');
        expect(crOnly[1].object.value).toBe('2');
    });

    it('propagates syntax errors both mid-stream (transform) and at EOF (flush)', async () => {
        await expect(
            collectStream(
                ['<http://example.org/s> INVALID .\n', '<http://example.org/s> <http://example.org/p> "2" .\n'],
                new NTriplesTransformStream()
            )
        ).rejects.toThrow();

        await expect(
            collectStream(
                ['<http://example.org/s> <http://example.org/p> "missing dot"'],
                new NTriplesTransformStream()
            )
        ).rejects.toThrow();

        await expect(
            collectStream(
                ['<http://example.org/s> <http://example.org/p> "bad" <http://example.org/g>'],
                new NQuadsTransformStream()
            )
        ).rejects.toThrow();
    });

    it('isolates blank node scopes across separate instances and supports preserveBlankNodeLabels & custom factory', async () => {
        const s1 = await collectStream(
            ['_:shared <http://example.org/p> "1" .\n'],
            new NTriplesTransformStream()
        );
        const s2 = await collectStream(
            ['_:shared <http://example.org/p> "2" .\n'],
            new NTriplesTransformStream()
        );
        expect(s1[0].subject.equals(s2[0].subject)).toBe(false);

        const raw = await collectStream(
            ['_:keep <http://example.org/p> "1" <http://example.org/g> .\n'],
            new NQuadsTransformStream({ factory: env, preserveBlankNodeLabels: true })
        );
        expect(raw[0].subject.value).toBe('keep');
        expect(env.dataset(raw).size).toBe(1);
    });

    it('enforces maxBufferSize, cumulative maxInputLength, cumulative maxQuads, maxDepth, and invalid limits', async () => {
        expect(() => new NTriplesTransformStream({ maxBufferSize: Number.NaN })).toThrow(RangeError);
        expect(() => new NTriplesTransformStream({ maxBufferSize: 0 })).toThrow(RangeError);

        await expect(
            collectStream(
                ['<http://example.org/s> <http://example.org/p> "' + 'a'.repeat(120)],
                new NTriplesTransformStream({ maxBufferSize: 100 })
            )
        ).rejects.toThrow(RangeError);

        await expect(
            collectStream(
                [
                    '<http://example.org/s> <http://example.org/p> "1" .\n',
                    '<http://example.org/s> <http://example.org/p> "2" .\n',
                    '<http://example.org/s> <http://example.org/p> "3" .\n',
                ],
                new NTriplesTransformStream({ maxInputLength: 100 })
            )
        ).rejects.toThrow(RangeError);

        await expect(
            collectStream(
                [
                    '<http://example.org/s> <http://example.org/p> "1" .\n',
                    '<http://example.org/s> <http://example.org/p> "2" .\n',
                    '<http://example.org/s> <http://example.org/p> "3" .\n',
                ],
                new NTriplesTransformStream({ maxQuads: 2 })
            )
        ).rejects.toThrow(RangeError);

        let term = '<http://example.org/o>';
        for (let i = 0; i < 10; i++) {
            term = `<<( <http://example.org/s> <http://example.org/p> ${term} )>>`;
        }
        await expect(
            collectStream(
                [`<http://example.org/s> <http://example.org/p> ${term} .\n`],
                new NTriplesTransformStream({ maxDepth: 5 })
            )
        ).rejects.toThrow(RangeError);
    });

    it('works end-to-end with Uint8Array -> TextDecoderStream -> NQuadsTransformStream on split UTF-8 bytes', async () => {
        const text = '<http://example.org/s> <http://example.org/p> "Zürich 🚀" <http://example.org/g> .\n';
        const bytes = new TextEncoder().encode(text);

        const byteStream = new ReadableStream<BufferSource>({
            start(controller) {
                for (let i = 0; i < bytes.length; i++) {
                    controller.enqueue(bytes.subarray(i, i + 1));
                }
                controller.close();
            }
        });

        const quadStream = byteStream
            .pipeThrough(new TextDecoderStream())
            .pipeThrough(new NQuadsTransformStream());

        const quads = await readAll(quadStream);
        expect(quads).toHaveLength(1);
        expect(quads[0].object.value).toBe('Zürich 🚀');
        expect(quads[0].graph.value).toBe('http://example.org/g');
    });

    it('supports fromString() and early reader.cancel() across all three stream classes', async () => {
        // Include a >64KB string with a surrogate pair (😀) right at the 65536 boundary
        const padding = 'a'.repeat(65535 - '<http://example.org/s> <http://example.org/p> "'.length);
        const bigTurtle = `<http://example.org/s> <http://example.org/p> "${padding}\uD83D\uDE00" .\n`;
        const ttlQuads = await readAll(TurtleTransformStream.fromString(bigTurtle));
        expect(ttlQuads).toHaveLength(1);
        expect(ttlQuads[0].object.value.endsWith('\uD83D\uDE00')).toBe(true);

        const ntQuads = await readAll(
            NTriplesTransformStream.fromString('<http://example.org/s> <http://example.org/p> "nt" .\n')
        );
        expect(ntQuads).toHaveLength(1);
        expect(ntQuads[0].object.value).toBe('nt');

        const nqQuads = await readAll(
            NQuadsTransformStream.fromString('<http://example.org/s> <http://example.org/p> "nq" <http://example.org/g> .\n')
        );
        expect(nqQuads).toHaveLength(1);
        expect(nqQuads[0].graph.value).toBe('http://example.org/g');

        // Early cancellation mid-stream stops cleanly without throwing
        const manyLines = '<http://example.org/s> <http://example.org/p> "v" .\n'.repeat(5000);
        for (const stream of [
            TurtleTransformStream.fromString(manyLines),
            NTriplesTransformStream.fromString(manyLines),
            NQuadsTransformStream.fromString(manyLines),
        ]) {
            const reader = stream.getReader();
            const first = await reader.read();
            expect(first.done).toBe(false);
            await expect(reader.cancel('done early')).resolves.toBeUndefined();
        }
    });

    it('collectInto() drains a quad stream into an RDF/JS dataset or Set and propagates errors', async () => {
        const prefixes = new Map<string, string>();
        const dataset = await collectInto(
            TurtleTransformStream.fromString(
                '@prefix ex: <http://example.org/> .\nPREFIX : <http://default.example/>\n:a ex:p "1", "2" .\n',
                {
                    factory: env,
                    onPrefix: (prefix, iri) => prefixes.set(prefix, iri.value),
                }
            ),
            env.dataset()
        );
        expect(dataset.size).toBe(2);
        expect(prefixes.get('ex')).toBe('http://example.org/');
        expect(prefixes.get('')).toBe('http://default.example/');

        const set = await collectInto(
            NTriplesTransformStream.fromString('<http://example.org/s> <http://example.org/p> "1" .\n'),
            new Set<Quad>()
        );
        expect(set.size).toBe(1);

        await expect(
            collectInto(TurtleTransformStream.fromString('<http://example.org/s> BAD .'), env.dataset())
        ).rejects.toThrow();
    });
});
