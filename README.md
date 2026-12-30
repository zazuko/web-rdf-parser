# @zazuko/web-rdf-parser

A lightweight, fast, zero-dependency RDF 1.1 & 1.2 **Turtle**, **N-Triples**, and **N-Quads** parser built specifically for **web applications**, **browsers**, and modern JavaScript runtimes.

## Scope & Mission

Traditional RDF parsers often carry heavy Node.js stream and Buffer polyfills that add bundle bloat and build complexity in web projects. 

`@zazuko/web-rdf-parser` is designed from the ground up to be:
- 🌐 **Web-First & Isomorphic**: Zero Node stream/buffer polyfills. Runs natively in browsers, Web Workers, Vite, Next.js, Cloudflare Workers, Deno, and Bun.
- 🪶 **Ultra-Lightweight**: ~22 KB gzipped (~93 KB minified) — nearly 50% smaller than traditional alternatives.
- ⚡ **High Performance**: ~75–90 MB/s for Turtle and ~190 MB/s with the dedicated single-pass `NTriplesParser` / `NQuadsParser` in pure JavaScript.
- 🎯 **100% W3C Specification Compliant**: Passes all 313 W3C Turtle 1.1 tests, all 109 W3C RDF 1.2 Turtle tests, all 104 W3C N-Triples 1.1 & 1.2 tests, and all 118 W3C N-Quads 1.1 & 1.2 tests.
- 🌊 **Native Web Streams Support**: Includes `TurtleTransformStream`, `NTriplesTransformStream`, and `NQuadsTransformStream` for native `fetch()` response streaming in browsers.

## Installation

```bash
npm install @zazuko/web-rdf-parser
```

## Quick Start

### Synchronous Turtle Parsing

```typescript
import { TurtleParser } from '@zazuko/web-rdf-parser';

const turtle = `
@prefix schema: <http://schema.org/> .
@prefix ex: <http://example.org/> .

ex:alice a schema:Person ;
    schema:name "Alice" .
`;

const parser = new TurtleParser({
  baseIri: 'http://example.org/',
});

// Return all quads as an array
const quads = parser.parse(turtle);

for (const quad of quads) {
  console.log(`${quad.subject.value} -> ${quad.predicate.value} -> ${quad.object.value}`);
}
```

### Zero-Allocation Callback Mode

Pass an `onQuad` callback as the second argument to `parse()` to stream quads synchronously into an RDF/JS dataset without allocating an intermediate `Quad[]` array (returns `void`):

```typescript
import { TurtleParser, dataFactory } from '@zazuko/web-rdf-parser';
import rdfDataset from '@rdfjs/dataset';

const turtle = `
@prefix schema: <http://schema.org/> .
@prefix ex: <http://example.org/> .

ex:alice a schema:Person ;
    schema:name "Alice" .
`;

const dataset = rdfDataset.dataset();
const parser = new TurtleParser({
  baseIri: 'http://example.org/',
  factory: dataFactory, // optional — defaults to the built-in dataFactory
});

parser.parse(turtle, (quad) => {
  dataset.add(quad);
});

console.log(`Loaded ${dataset.size} quads`);
```

**Why use the callback mode?**
- **Lower peak memory & GC pressure:** Skips allocating and resizing a large intermediate `Quad[]` array when parsing hundreds of thousands of quads.
- **Higher throughput:** Avoids a second pass over the returned array (in `NTriplesParser` benchmarks, callback mode is ~15–20% faster than array collection).
- **Zero async overhead:** Runs synchronously with no per-quad `Promise` or microtask allocations.
- **On-the-fly filtering & indexing:** Lets you filter, aggregate, or insert directly into your target store/dataset without holding the full parsed list in memory.

`TurtleParser` instances can be safely reused across multiple documents — `@base`, `@prefix` bindings, and blank node scopes are automatically reset on each `parse()` call.

### RDF 1.2 (Triple Terms, Reification, Annotations & Base Direction)

```typescript
import { TurtleParser } from '@zazuko/web-rdf-parser';

const parser = new TurtleParser();
const quads = parser.parse(`
  VERSION "1.2"
  PREFIX ex: <http://example.org/>

  ex:alice ex:greeting "مرحبا"@ar--rtl ;
           ex:knows ex:bob {| ex:since 2024 |} .
  ex:claim ex:about <<( ex:alice ex:knows ex:bob )>> .
`);
```

### N-Triples & N-Quads (Fast Single-Pass Parsers)

For N-Triples and N-Quads, use the dedicated `NTriplesParser` and `NQuadsParser` (both support returning `Quad[]` or streaming via `parse(input, onQuad)`):

```typescript
import { NTriplesParser, NQuadsParser } from '@zazuko/web-rdf-parser';

const ntParser = new NTriplesParser();
const triples = ntParser.parse(
  '<http://example.org/s> <http://example.org/p> "Hello"@en--ltr .\n'
);

const nqParser = new NQuadsParser();
nqParser.parse(
  '<http://example.org/s> <http://example.org/p> <http://example.org/o> <http://example.org/g> .\n',
  (quad) => {
    console.log(quad.graph.value, quad.subject.value);
  }
);
```

### Native Web Streaming (`fetch()` / Web Streams)

Parse Turtle, N-Triples, or N-Quads streamed over HTTP directly into an RDF/JS dataset using browser-native `fetch()`, Web Streams, and `collectInto()` without any Node.js dependencies:

```typescript
import { TurtleTransformStream, collectInto } from '@zazuko/web-rdf-parser';
import rdfDataset from '@rdfjs/dataset';

const response = await fetch('https://example.org/dataset.ttl');

// Stream Turtle chunks incrementally into an RDF/JS dataset
// (or use NTriplesTransformStream / NQuadsTransformStream for line-by-line N-Triples / N-Quads)
const quadStream = response.body!
  .pipeThrough(new TextDecoderStream())
  .pipeThrough(new TurtleTransformStream({ baseIri: 'https://example.org/' }));

const dataset = await collectInto(quadStream, rdfDataset.dataset());

console.log(`Loaded ${dataset.size} quads`);
```

You can also stream an in-memory string directly into a dataset using `fromString()` (available on `TurtleTransformStream`, `NTriplesTransformStream`, and `NQuadsTransformStream`), which lazily slices the string into 64 KB chunks:

```typescript
import { TurtleTransformStream, collectInto } from '@zazuko/web-rdf-parser';
import rdfDataset from '@rdfjs/dataset';

const turtle = `
@prefix ex: <http://example.org/> .
ex:alice ex:name "Alice" .
ex:bob ex:knows ex:alice .
`;

const dataset = await collectInto(
  TurtleTransformStream.fromString(turtle, { baseIri: 'http://example.org/' }),
  rdfDataset.dataset()
);

console.log(`Loaded ${dataset.size} quads`);
```

### Extracting Prefixes (`onPrefix`)

Pass an `onPrefix` callback to capture `@prefix` and `PREFIX` declarations (works with both `TurtleParser` and `TurtleTransformStream`; `prefix` is provided without the trailing `:`):

```typescript
import { TurtleParser } from '@zazuko/web-rdf-parser';

const prefixes: Record<string, string> = {};
const parser = new TurtleParser({
  onPrefix: (prefix, iri) => {
    prefixes[prefix] = iri.value;
  },
});

const quads = parser.parse(`
  @prefix schema: <http://schema.org/> .
  PREFIX : <http://example.org/>
  :alice a schema:Person .
`);

// prefixes => { schema: 'http://schema.org/', '': 'http://example.org/' }
```

### Custom RDF/JS `DataFactory`

By default, all parsers use the built-in zero-dependency `dataFactory` (also exported if you want to construct terms directly). You can pass any RDF/JS compliant `DataFactory`:

```typescript
import { TurtleParser, dataFactory } from '@zazuko/web-rdf-parser';
import customFactory from '@rdfjs/data-model';

const parser = new TurtleParser({ factory: customFactory });
const quads = parser.parse('<http://example.org/s> <http://example.org/p> "ok" .');

// Or construct terms with the built-in factory
const predicate = dataFactory.namedNode('http://example.org/p');
```

## Options

### `TurtleParser` (`TurtleParserOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `baseIri` | `string` | `""` | Base IRI used to resolve relative IRIs. Validated against forbidden IRI characters and `maxIriLength`, and automatically reset between `parse()` calls. |
| `factory` | `DataFactory` | `dataFactory` | RDF/JS compliant `DataFactory` (defaults to the built-in zero-dependency `dataFactory`). |
| `onPrefix` | `(prefix: string, iri: NamedNode) => void` | `undefined` | Optional callback invoked whenever a `@prefix` or `PREFIX` directive is parsed (`prefix` has no trailing `:`, e.g. `"ex"` or `""` for `:`). |
| `maxDepth` | `number` | `256` | Maximum nesting depth for recursive constructs (collections, blank node property lists, RDF 1.2 triple terms, reified triples, and annotation blocks). |
| `maxInputLength` | `number` | unlimited | Maximum input length in characters. Enforced cumulatively across streams. |
| `maxQuads` | `number` | unlimited | Maximum number of quads emitted per `parse()` call or stream. |
| `maxIriLength` | `number` | `16384` | Maximum length in characters for any IRI (`baseIri`, `@base`, `@prefix`, resolved relative IRIs, and expanded prefixed names). |
| `maxPrefixes` | `number` | `4096` | Maximum number of distinct prefix bindings allowed per document or stream (redefining an existing prefix is always allowed). |
| `preserveBlankNodeLabels` | `boolean` | `false` | When `false` (W3C spec compliant), explicit blank node labels (`_:foo`) are scoped uniquely per document and isolated from generated anonymous blank nodes. Set `true` to preserve raw labels (`foo`). |

### `TurtleTransformStream` (`TurtleTransformStreamOptions`)

Accepts all `TurtleParserOptions` above, plus:

| Option | Type | Default | Description |
|---|---|---|---|
| `maxBufferSize` | `number` | `16777216` (16 MB) | Maximum unparsed buffer size in characters before aborting the stream with a `RangeError`. |

### `NTriplesParser` & `NQuadsParser` (`NTriplesParserOptions`)

| Option | Type | Default | Description |
|---|---|---|---|
| `factory` | `DataFactory` | `dataFactory` | RDF/JS compliant `DataFactory`. |
| `onQuad` | `(quad: Quad) => void` | `undefined` | Optional synchronous callback invoked per quad (skips accumulating quads in the returned array for lower memory overhead). |
| `maxDepth` | `number` | `256` | Maximum nesting depth for RDF 1.2 triple terms. |
| `maxInputLength` | `number` | unlimited | Maximum input length in characters per `parse()` call. |
| `maxQuads` | `number` | unlimited | Maximum number of quads emitted per `parse()` call. |
| `preserveBlankNodeLabels` | `boolean` | `false` | When `false` (W3C spec compliant), blank node labels are scoped uniquely per `parse()` call. Set `true` to preserve raw labels. |

### `NTriplesTransformStream` & `NQuadsTransformStream` (`NTriplesTransformStreamOptions`)

Accepts all `NTriplesParserOptions` above (except `onQuad`), plus:

| Option | Type | Default | Description |
|---|---|---|---|
| `maxBufferSize` | `number` | `16777216` (16 MB) | Maximum unparsed line buffer size in characters before aborting the stream with a `RangeError`. |

> **Security Tip (Untrusted Input):** `maxDepth`, `maxIriLength`, `maxPrefixes`, `maxBufferSize`, and per-document blank node scoping are enabled by default. When parsing untrusted RDF from external users or network endpoints, set explicit `maxInputLength` and `maxQuads` limits appropriate for your environment:
>
> ```typescript
> const parser = new TurtleParser({
>   baseIri: 'https://example.org/',
>   maxInputLength: 5 * 1024 * 1024, // 5 MB
>   maxQuads: 100_000,
>   maxDepth: 64,
> });
> ```

## Testing & W3C Test Suite

The official W3C Turtle 1.1 and RDF 1.2 test fixtures are fetched on demand from [`w3c/rdf-tests`](https://github.com/w3c/rdf-tests) and pinned in `external-tests/w3c-tests.lock.json` (the downloaded files in `external-tests/w3c-tests/` are gitignored).

### Syncing & Updating W3C Tests

```bash
# Download the pinned W3C Turtle 1.1 & 1.2 test suites (required once after cloning)
npm run w3c:sync

# Update to the latest upstream w3c/rdf-tests commit and update external-tests/w3c-tests.lock.json
npm run w3c:update
```

### Running Tests

```bash
# Run the full test suite (unit, streaming, performance, W3C Turtle 1.1 & 1.2)
npm test

# Run only the W3C Turtle 1.1 test suite
npm run test:w3c-turtle

# Run only the W3C RDF 1.2 Turtle test suite (eval & syntax)
npm run test:w3c-turtle-12

# Run only the W3C N-Triples 1.1 & 1.2 test suites
npm run test:w3c-ntriples

# Run only the W3C N-Quads 1.1 & 1.2 test suites
npm run test:w3c-nquads

# Run the performance regression benchmark suite
npm run test:perf

# Run tests with coverage report
npm run coverage

# Open the interactive Vitest UI
npm run test:ui
```

## License

[MIT](LICENSE.md)
