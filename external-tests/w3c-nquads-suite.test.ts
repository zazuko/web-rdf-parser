import { describe, it, expect } from 'vitest';

import { TurtleParser } from '../src/parser/turtle-parser';
import { NQuadsParser } from '../src/parser/ntriples-parser';
import { Quad } from '@rdfjs/types';
import env from '@zazuko/env/web';
import fs from 'fs';
import path from 'path';

const mf = env.namespace('http://www.w3.org/2001/sw/DataAccess/tests/test-manifest#');
const rdf = env.namespace('http://www.w3.org/1999/02/22-rdf-syntax-ns#');

const NQ11_BASE = path.join(__dirname, 'w3c-tests/rdf11/rdf-n-quads/');
const NQ12_SYNTAX_BASE = path.join(__dirname, 'w3c-tests/rdf12/rdf-n-quads/syntax/');

function parseNQuads(nqPath: string): Quad[] {
    const nq = fs.readFileSync(nqPath, 'utf8');
    return new NQuadsParser({ factory: env }).parse(nq);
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

        if (typeIri?.endsWith('TestNQuadsPositiveSyntax')) {
            testCases.push({ name, type: 'positive', input });
        } else if (typeIri?.endsWith('TestNQuadsNegativeSyntax')) {
            testCases.push({ name, type: 'negative', input });
        }
    }

    return testCases;
}

describe('W3C N-Quads Test Suite - RDF 1.1', () => {
    const assumedBase = 'https://w3c.github.io/rdf-tests/rdf/rdf11/rdf-n-quads/';
    for (const test of loadManifest(NQ11_BASE, assumedBase)) {
        it(test.name, () => {
            if (test.type === 'positive') {
                expect(() => parseNQuads(test.input)).not.toThrow();
            } else {
                expect(() => parseNQuads(test.input)).toThrow();
            }
        });
    }
});

describe('W3C N-Quads Test Suite - RDF 1.2', () => {
    const assumedBase = 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-n-quads/syntax/';
    for (const test of loadManifest(NQ12_SYNTAX_BASE, assumedBase)) {
        it(test.name, () => {
            if (test.type === 'positive') {
                expect(() => parseNQuads(test.input)).not.toThrow();
            } else {
                expect(() => parseNQuads(test.input)).toThrow();
            }
        });
    }
});
