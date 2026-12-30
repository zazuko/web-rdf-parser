import * as fs from 'fs';
import { TurtleParser, NTriplesParser, NQuadsParser } from '../src/index.js';

const turtle = fs.readFileSync('test/big-prefixed.ttl', 'utf8');
const ntriples = fs.readFileSync('test/big.nt', 'utf8');
const turtleMB = Buffer.byteLength(turtle, 'utf8') / (1024 * 1024);
const ntriplesMB = Buffer.byteLength(ntriples, 'utf8') / (1024 * 1024);

function run(name: string, file: string, sizeMB: number, fn: () => number) {
    // Warmup
    fn();
    const start = performance.now();
    const quads = fn();
    const ms = performance.now() - start;
    const secs = ms / 1000;
    return {
        TurtleParser: name,
        File: file,
        Quads: quads,
        'Time (ms)': ms.toFixed(1),
        'MB/s': (sizeMB / secs).toFixed(1),
        'Quads/s': Math.round(quads / secs).toLocaleString('en-US'),
    };
}

console.table([
    run('TurtleParser', 'big-prefixed.ttl', turtleMB, () => new TurtleParser().parse(turtle).length),
    run('NTriplesParser (array)', 'big.nt', ntriplesMB, () => new NTriplesParser().parse(ntriples).length),
    run('NTriplesParser (onQuad)', 'big.nt', ntriplesMB, () => {
        let count = 0;
        new NTriplesParser({ onQuad: () => { count++; } }).parse(ntriples);
        return count;
    }),
    run('NQuadsParser', 'big.nt', ntriplesMB, () => new NQuadsParser().parse(ntriples).length),
]);
