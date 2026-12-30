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

const EVAL_BASE = path.join(__dirname, 'w3c-tests/rdf12/rdf-turtle/eval/');
const SYNTAX_BASE = path.join(__dirname, 'w3c-tests/rdf12/rdf-turtle/syntax/');

function parseTurtleWithCustomParser(ttlPath: string, assumedBase: string): Quad[] {
    const ttl = fs.readFileSync(ttlPath, 'utf8');
    const fileName = path.basename(ttlPath);
    const baseIri = `${assumedBase}${fileName}`;
    const parser = new TurtleParser({ factory: env, baseIri });
    return parser.parse(ttl);
}

interface TestCase {
    name: string;
    type: 'eval' | 'positiveSyntax' | 'negativeSyntax' | 'negativeEval';
    input: string;
    expected?: string;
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
        const resultPath = testNode.out(mf.result).value;

        if (!inputPath) continue;

        const input = path.join(baseDir, path.basename(inputPath));

        if (typeIri?.endsWith('TestTurtleEval') && resultPath) {
            testCases.push({
                name,
                type: 'eval',
                input,
                expected: path.join(baseDir, path.basename(resultPath)),
            });
        } else if (typeIri?.endsWith('TestTurtlePositiveSyntax')) {
            testCases.push({
                name,
                type: 'positiveSyntax',
                input,
            });
        } else if (typeIri?.endsWith('TestTurtleNegativeSyntax') || typeIri?.endsWith('TestNTriplesNegativeSyntax')) {
            testCases.push({
                name,
                type: 'negativeSyntax',
                input,
            });
        } else if (typeIri?.endsWith('TestTurtleNegativeEval')) {
            testCases.push({
                name,
                type: 'negativeEval',
                input,
            });
        }
    }

    return testCases;
}

describe('W3C Turtle Test Suite - RDF 1.2 Eval', () => {
    const assumedBase = 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-turtle/eval/';
    for (const test of loadManifest(EVAL_BASE, assumedBase)) {
        it(test.name, () => {
            if (test.type === 'eval' && test.expected) {
                const nt = fs.readFileSync(test.expected, 'utf8');
                const expected = new NTriplesParser({ factory: env }).parse(nt);
                const actual = parseTurtleWithCustomParser(test.input, assumedBase);

                expect(isomorphic(actual, expected)).toBe(true);
            }
        });
    }
});

describe('W3C Turtle Test Suite - RDF 1.2 Syntax', () => {
    const assumedBase = 'https://w3c.github.io/rdf-tests/rdf/rdf12/rdf-turtle/syntax/';
    for (const test of loadManifest(SYNTAX_BASE, assumedBase)) {
        it(test.name, () => {
            if (test.type === 'positiveSyntax') {
                expect(() => parseTurtleWithCustomParser(test.input, assumedBase)).not.toThrow();
            } else if (test.type === 'negativeSyntax' || test.type === 'negativeEval') {
                expect(() => parseTurtleWithCustomParser(test.input, assumedBase)).toThrow();
            }
        });
    }
});
