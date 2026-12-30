import { TurtleParser } from "../src/parser/turtle-parser";
import { NTriplesParser, NQuadsParser } from "../src/parser/ntriples-parser";
import * as fs from "fs";
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const EXPECTED_QUADS = 177670;

// Shared CI runners are slower and noisier than development machines
const BUDGET_FACTOR = process.env.CI ? 2 : 1;
const SAMPLES = 3;
const TEST_TIMEOUT_MS = 30_000;

const turtle = fs.readFileSync(join(__dirname, "big-prefixed.ttl"), "utf-8");
const ntriples = fs.readFileSync(join(__dirname, "big.nt"), "utf-8");
const turtleMB = Buffer.byteLength(turtle, "utf-8") / (1024 * 1024);
const ntriplesMB = Buffer.byteLength(ntriples, "utf-8") / (1024 * 1024);

interface PerfRow {
    TurtleParser: string;
    File: string;
    'Time (ms)': string;
    'Budget (ms)': string;
    'MB/s': string;
    'Quads/s': string;
}

/** Runs `fn` several times and keeps the fastest run, which is the least affected by other processes and GC pauses. */
function measure<T>(fn: () => T): { result: T; ms: number } {
    let best: { result: T; ms: number } | undefined;
    for (let i = 0; i < SAMPLES; i++) {
        const start = performance.now();
        const result = fn();
        const ms = performance.now() - start;
        if (!best || ms < best.ms) {
            best = { result, ms };
        }
    }
    return best!;
}

function formatRow(
    parserName: string,
    file: string,
    sizeMB: number,
    quads: number,
    ms: number,
    budgetMs: number
): PerfRow {
    const secs = ms / 1000;
    return {
        TurtleParser: parserName,
        File: file,
        'Time (ms)': ms.toFixed(1),
        'Budget (ms)': String(budgetMs),
        'MB/s': (sizeMB / secs).toFixed(1),
        'Quads/s': Math.round(quads / secs).toLocaleString('en-US'),
    };
}

function printTable(rows: PerfRow[]): void {
    const columns: (keyof PerfRow)[] = ['TurtleParser', 'File', 'Time (ms)', 'Budget (ms)', 'MB/s', 'Quads/s'];
    const rightAlign = new Set<keyof PerfRow>(['Time (ms)', 'Budget (ms)', 'MB/s', 'Quads/s']);
    const widths = columns.map((col) =>
        Math.max(col.length, ...rows.map((r) => r[col].length))
    );

    const line = (left: string, mid: string, right: string) =>
        left + widths.map((w) => '─'.repeat(w + 2)).join(mid) + right;

    const formatCells = (values: string[], alignRight: boolean[]) =>
        '│ ' + values.map((v, i) => (alignRight[i] ? v.padStart(widths[i]) : v.padEnd(widths[i]))).join(' │ ') + ' │';

    const out = [
        `Dataset: ${EXPECTED_QUADS.toLocaleString('en-US')} quads`,
        line('┌', '┬', '┐'),
        formatCells(columns, columns.map(() => false)),
        line('├', '┼', '┤'),
        ...rows.map((r) => formatCells(columns.map((c) => r[c]), columns.map((c) => rightAlign.has(c)))),
        line('└', '┴', '┘'),
    ];
    console.log(out.join('\n'));
}

describe('Parser Performance Regression Tests', { timeout: TEST_TIMEOUT_MS }, () => {
    const results: PerfRow[] = [];

    afterAll(() => {
        printTable(results);
    });

    it('TurtleParser parses big-prefixed.ttl (9.7 MB, 177k quads) within regression budget', () => {
        const budgetMs = 600 * BUDGET_FACTOR;
        // Warmup JIT
        new TurtleParser().parse(turtle);

        const { result: quads, ms } = measure(() =>
            new TurtleParser().parse(turtle)
        );

        results.push(formatRow('TurtleParser', 'big-prefixed.ttl (9.7 MB)', turtleMB, quads.length, ms, budgetMs));

        expect(quads.length).toBe(EXPECTED_QUADS);
        expect(ms).toBeLessThan(budgetMs);
    });

    it('NTriplesParser parses big.nt (22 MB, 177k quads) within regression budget', () => {
        const budgetMs = 250 * BUDGET_FACTOR;
        // Warmup JIT
        new NTriplesParser().parse(ntriples);

        const { result: quads, ms: ntMs } = measure(() =>
            new NTriplesParser().parse(ntriples)
        );

        let callbackCount = 0;
        const { result: emptyResult, ms: onQuadMs } = measure(() => {
            callbackCount = 0;
            return new NTriplesParser({
                onQuad: () => { callbackCount++; }
            }).parse(ntriples);
        });

        results.push(
            formatRow('NTriplesParser (array)', 'big.nt (22.0 MB)', ntriplesMB, quads.length, ntMs, budgetMs),
            formatRow('NTriplesParser (onQuad)', 'big.nt (22.0 MB)', ntriplesMB, callbackCount, onQuadMs, budgetMs)
        );

        expect(quads.length).toBe(EXPECTED_QUADS);
        expect(callbackCount).toBe(EXPECTED_QUADS);
        expect(emptyResult.length).toBe(0);
        expect(ntMs).toBeLessThan(budgetMs);
        expect(onQuadMs).toBeLessThan(budgetMs);
    });

    it('NQuadsParser parses big.nt (22 MB, 177k quads) within regression budget', () => {
        const budgetMs = 250 * BUDGET_FACTOR;
        // Warmup JIT
        new NQuadsParser().parse(ntriples);

        const { result: quads, ms } = measure(() =>
            new NQuadsParser().parse(ntriples)
        );

        results.push(formatRow('NQuadsParser', 'big.nt (22.0 MB)', ntriplesMB, quads.length, ms, budgetMs));

        expect(quads.length).toBe(EXPECTED_QUADS);
        expect(ms).toBeLessThan(budgetMs);
    });
});
