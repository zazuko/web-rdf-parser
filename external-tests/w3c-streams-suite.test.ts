import { describe, it, expect } from 'vitest';
import { isomorphic } from 'rdf-isomorphic';
import type { Quad } from '@rdfjs/types';
import env from '@zazuko/env/web';
import fs from 'fs';
import path from 'path';

import { TurtleParser } from '../src/parser/turtle-parser';
import { NTriplesParser, NQuadsParser } from '../src/parser/ntriples-parser';
import { TurtleTransformStream } from '../src/parser/turtle-transform-stream';
import { NTriplesTransformStream, NQuadsTransformStream } from '../src/parser/ntriples-transform-stream';

const mf = env.namespace('http://www.w3.org/2001/sw/DataAccess/tests/test-manifest#');
const rdf = env.namespace('http://www.w3.org/1999/02/22-rdf-syntax-ns#');

// Prime chunk size to hit arbitrary mid-token boundaries across all W3C fixtures
const CHUNK_SIZE = 17;

async function streamText(text: string, transform: TransformStream<string, Quad>): Promise<Quad[]> {
    const stream = new ReadableStream<string>({
        start(controller) {
            for (let i = 0; i < text.length; i += CHUNK_SIZE) {
                let end = Math.min(i + CHUNK_SIZE, text.length);
                // Keep UTF-16 surrogate pairs intact (TextDecoderStream guarantees whole code points)
                if (end < text.length) {
                    const lastCode = text.charCodeAt(end - 1);
                    if (lastCode >= 0xD800 && lastCode <= 0xDBFF) {
                        end++;
                        i++;
                    }
                }
                controller.enqueue(text.slice(i, end));
            }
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

interface ManifestEntry {
    name: string;
    kind: 'positive' | 'negative';
    inputPath: string;
    baseIri: string;
}

function loadManifestEntries(baseDir: string, baseUrl: string): ManifestEntry[] {
    const manifestPath = path.join(baseDir, 'manifest.ttl');
    if (!fs.existsSync(manifestPath)) {
        throw new Error(`W3C test manifest not found at ${manifestPath}. Run "npm run w3c:sync" to download the W3C test suite.`);
    }
    const manifest = fs.readFileSync(manifestPath, 'utf8');
    const parser = new TurtleParser({ factory: env, baseIri: `${baseUrl}manifest.ttl` });
    const dataset = env.dataset(parser.parse(manifest));
    const graph = env.clownface({ dataset });

    const entries: ManifestEntry[] = [];
    const list = graph.out(mf.entries).map(t => t.list())[0];
    if (!list) return entries;

    for (const node of [...list]) {
        const typeIri = node.out(rdf.type).value ?? '';
        const name = node.out(mf.name).value || 'Unnamed test';
        const action = node.out(mf.action).value;
        if (!action) continue;

        const fileName = path.basename(action);
        const inputPath = path.join(baseDir, fileName);
        const baseIri = `${baseUrl}${fileName}`;

        if (typeIri.includes('Negative')) {
            entries.push({ name, kind: 'negative', inputPath, baseIri });
        } else if (typeIri.includes('Eval') || typeIri.includes('Positive')) {
            entries.push({ name, kind: 'positive', inputPath, baseIri });
        }
    }
    return entries;
}

describe('W3C Streaming Conformance — TurtleTransformStream (RDF 1.1 & 1.2)', () => {
    const suites = [
        {
            label: 'RDF 1.1 Turtle',
            dir: path.join(__dirname, 'w3c-tests/rdf11/rdf-turtle/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf11/rdf-turtle/',
        },
        {
            label: 'RDF 1.2 Turtle (eval)',
            dir: path.join(__dirname, 'w3c-tests/rdf12/rdf-turtle/eval/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-turtle/eval/',
        },
        {
            label: 'RDF 1.2 Turtle (syntax)',
            dir: path.join(__dirname, 'w3c-tests/rdf12/rdf-turtle/syntax/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-turtle/syntax/',
        },
    ];

    for (const suite of suites) {
        describe(suite.label, () => {
            for (const entry of loadManifestEntries(suite.dir, suite.url)) {
                it(entry.name, async () => {
                    const input = fs.readFileSync(entry.inputPath, 'utf8');
                    if (entry.kind === 'positive') {
                        const expected = new TurtleParser({ factory: env, baseIri: entry.baseIri }).parse(input);
                        const actual = await streamText(
                            input,
                            new TurtleTransformStream({ factory: env, baseIri: entry.baseIri })
                        );
                        expect(isomorphic(actual, expected)).toBe(true);
                    } else {
                        await expect(
                            streamText(input, new TurtleTransformStream({ factory: env, baseIri: entry.baseIri }))
                        ).rejects.toThrow();
                    }
                });
            }
        });
    }
});

describe('W3C Streaming Conformance — NTriplesTransformStream (RDF 1.1 & 1.2)', () => {
    const suites = [
        {
            label: 'RDF 1.1 N-Triples',
            dir: path.join(__dirname, 'w3c-tests/rdf11/rdf-n-triples/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf11/rdf-n-triples/',
        },
        {
            label: 'RDF 1.2 N-Triples (syntax)',
            dir: path.join(__dirname, 'w3c-tests/rdf12/rdf-n-triples/syntax/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-n-triples/syntax/',
        },
    ];

    for (const suite of suites) {
        describe(suite.label, () => {
            for (const entry of loadManifestEntries(suite.dir, suite.url)) {
                it(entry.name, async () => {
                    const input = fs.readFileSync(entry.inputPath, 'utf8');
                    if (entry.kind === 'positive') {
                        const expected = new NTriplesParser({ factory: env }).parse(input);
                        const actual = await streamText(input, new NTriplesTransformStream({ factory: env }));
                        expect(isomorphic(actual, expected)).toBe(true);
                    } else {
                        await expect(
                            streamText(input, new NTriplesTransformStream({ factory: env }))
                        ).rejects.toThrow();
                    }
                });
            }
        });
    }
});

describe('W3C Streaming Conformance — NQuadsTransformStream (RDF 1.1 & 1.2)', () => {
    const suites = [
        {
            label: 'RDF 1.1 N-Quads',
            dir: path.join(__dirname, 'w3c-tests/rdf11/rdf-n-quads/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf11/rdf-n-quads/',
        },
        {
            label: 'RDF 1.2 N-Quads (syntax)',
            dir: path.join(__dirname, 'w3c-tests/rdf12/rdf-n-quads/syntax/'),
            url: 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-n-quads/syntax/',
        },
    ];

    for (const suite of suites) {
        describe(suite.label, () => {
            for (const entry of loadManifestEntries(suite.dir, suite.url)) {
                it(entry.name, async () => {
                    const input = fs.readFileSync(entry.inputPath, 'utf8');
                    if (entry.kind === 'positive') {
                        const expected = new NQuadsParser({ factory: env }).parse(input);
                        const actual = await streamText(input, new NQuadsTransformStream({ factory: env }));
                        expect(isomorphic(actual, expected)).toBe(true);
                    } else {
                        await expect(
                            streamText(input, new NQuadsTransformStream({ factory: env }))
                        ).rejects.toThrow();
                    }
                });
            }
        });
    }
});
