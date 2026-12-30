import * as fs from 'fs';
import * as path from 'path';

const OUTPUT_FILE = path.join(process.cwd(), 'benchmarks', 'large.ttl');
const TRIPLES_COUNT = 100000;

const stream = fs.createWriteStream(OUTPUT_FILE);

stream.write('@prefix ex: <http://example.org/> .\n');
stream.write('@prefix foaf: <http://xmlns.com/foaf/0.1/> .\n');
stream.write('@prefix xsd: <http://www.w3.org/2001/XMLSchema#> .\n\n');

for (let i = 0; i < TRIPLES_COUNT; i++) {
    stream.write(`ex:subject${i} a foaf:Person ;\n`);
    stream.write(`    foaf:name "Person ${i}" ;\n`);
    stream.write(`    foaf:age "${Math.floor(Math.random() * 100)}"^^xsd:integer ;\n`);
    stream.write(`    ex:friend ex:subject${Math.floor(Math.random() * TRIPLES_COUNT)} .\n`);
}

stream.end(() => {
    console.log(`Generated ${TRIPLES_COUNT} triples in ${OUTPUT_FILE}`);
});
