import { describe, it, expect } from 'vitest';
import { isomorphic } from 'rdf-isomorphic';

import { TurtleParser } from '../src/parser/turtle-parser';
import { NTriplesParser } from '../src/parser/ntriples-parser';
import { Quad } from '@rdfjs/types';
import env from '@zazuko/env/web';
import fs from 'fs';
import path from 'path';

const mf = env.namespace('http://www.w3.org/2001/sw/DataAccess/tests/test-manifest#');
const rdf = env.namespace('http://www.w3.org/1999/02/22-rdf-syntax-ns#');

const NT11_BASE = path.join(__dirname, 'w3c-tests/rdf11/rdf-n-triples/');
const NT12_SYNTAX_BASE = path.join(__dirname, 'w3c-tests/rdf12/rdf-n-triples/syntax/');

function parseNTriples(ntPath: string): Quad[] {
    const nt = fs.readFileSync(ntPath, 'utf8');
    return new NTriplesParser({ factory: env }).parse(nt);
}

interface TestCase {
    name: string;
    type: 'positive' | 'negative';
    input: string;
}

function loadManifest(baseDir: string, assumedBase: string): TestCase[] {
    const manifestPath = path.join(baseDir, 'manifest.ttl');
    if (!fs.existsSync(manifestPath)) {
        throw new Error(`W3C test manifest not found at ${manifestPath}. Run "npm run w3c:sync" to download the W3C test suite.`);
    }
    const manifest = fs.readFileSync(manifestPath, 'utf8');

    const parser = new TurtleParser({ factory: env, baseIri: `${assumedBase}manifest.ttl` });
    const manifestDataset = env.dataset(parser.parse(manifest));
    const manifestGraph = env.clownface({ dataset: manifestDataset });

    const testCases: TestCase[] = [];
    const testList = manifestGraph.out(mf.entries).map(t => t.list())[0];

    if (!testList) {
        return [];
    }

    for (const testNode of [...testList]) {
        const typeIri = testNode.out(rdf['type']).value;
        const name = testNode.out(mf`name`).value || 'Unnamed test';
        const inputPath = testNode.out(mf.action).value;

        if (!inputPath) continue;

        const input = path.join(baseDir, path.basename(inputPath));

        if (typeIri?.endsWith('TestNTriplesPositiveSyntax')) {
            testCases.push({ name, type: 'positive', input });
        } else if (typeIri?.endsWith('TestNTriplesNegativeSyntax')) {
            testCases.push({ name, type: 'negative', input });
        }
    }

    return testCases;
}

describe('W3C N-Triples Test Suite - RDF 1.1', () => {
    const assumedBase = 'https://w3c.github.io/rdf-tests/rdf/rdf11/rdf-n-triples/';
    for (const test of loadManifest(NT11_BASE, assumedBase)) {
        it(test.name, () => {
            if (test.type === 'positive') {
                const nt = fs.readFileSync(test.input, 'utf8');
                const actual = parseNTriples(test.input);
                const viaTurtle = new TurtleParser({ factory: env, baseIri: `${assumedBase}${path.basename(test.input)}` }).parse(nt);
                expect(isomorphic(actual, viaTurtle)).toBe(true);
            } else {
                expect(() => parseNTriples(test.input)).toThrow();
            }
        });
    }
});

describe('W3C N-Triples Test Suite - RDF 1.2', () => {
    const assumedBase = 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-n-triples/syntax/';
    for (const test of loadManifest(NT12_SYNTAX_BASE, assumedBase)) {
        it(test.name, () => {
            if (test.type === 'positive') {
                const nt = fs.readFileSync(test.input, 'utf8');
                const actual = parseNTriples(test.input);
                const viaTurtle = new TurtleParser({ factory: env, baseIri: `${assumedBase}${path.basename(test.input)}` }).parse(nt);
                expect(isomorphic(actual, viaTurtle)).toBe(true);
            } else {
                expect(() => parseNTriples(test.input)).toThrow();
            }
        });
    }
});
