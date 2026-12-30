import { Literal, Quad } from "@rdfjs/types";
import { TurtleParser } from "../src/parser/turtle-parser";
import { NTriplesParser, NQuadsParser } from "../src/parser/ntriples-parser";

describe('TurtleParser', () => {
    it('should parse a triple', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b><c>.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].object.value).toBe('c');
    });

    it('should parse a triple with whitespace', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a> <b> <c> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].object.value).toBe('c');
    });

    it('should parse a triple IRIS', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<http://example.org/a> <http://example.org/b> <http://example.org/c> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse multiple triples', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b><c>.<d><e><f>.');
        expect(quads.length).toBe(2);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].object.value).toBe('c');
        expect(quads[1].subject.value).toBe('d');
        expect(quads[1].predicate.value).toBe('e');
        expect(quads[1].object.value).toBe('f');
    });

    it('should parse multiple triples with whitespace', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a> <b> <c> .\n <d> <e> <f> .\n\n');
        expect(quads.length).toBe(2);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].object.value).toBe('c');
        expect(quads[1].subject.value).toBe('d');
        expect(quads[1].predicate.value).toBe('e');
        expect(quads[1].object.value).toBe('f');
    });

    it('should parse a triple with prefixes', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('@prefix ex: <http://example.org/>.\nex:a ex:b ex:c .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });


    it('should parse a triple with a prefixes', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('@prefix ex: <http://example.org/>.\nex:a ex:b ex:c .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse a triple with a sparql prefix', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('PREFIX ex: <http://example.org/>\nex:a ex:b ex:c .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse a triple with a base', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('@base <http://example.org/>.\n<a> <b> <c> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse a triple with a SPARQL base', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('BASE <http://example.org/>\n<a> <b> <c> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse a triple with a SPARQL base and prefix', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('BASE <http://base.org/>\nPREFIX ex: <http://example.org/>\nex:a ex:b <c> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://base.org/c');
    });

    it('should parse a triple with an empty prefix', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('PREFIX : <http://example.org/>\n:a :b :c .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://example.org/a');
        expect(quads[0].predicate.value).toBe('http://example.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse a triple with a base and empty iri', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('BASE <http://base.org/>\n<> <b> <http://example.org/c> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://base.org/');
        expect(quads[0].predicate.value).toBe('http://base.org/b');
        expect(quads[0].object.value).toBe('http://example.org/c');
    });

    it('should parse a blank node', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('_:b0 <http://example.org/p> <http://example.org/o> . _:b0 <http://example.org/p2> <http://example.org/o2> .');
        expect(quads.length).toBe(2);
        expect(quads[0].subject.termType).toBe('BlankNode');
        expect(quads[0].subject.equals(quads[1].subject)).toBe(true);
        expect(quads[0].predicate.value).toBe('http://example.org/p');
        expect(quads[0].object.value).toBe('http://example.org/o');
    });

    it('should preserve raw blank node labels when preserveBlankNodeLabels is enabled', () => {
        const parser = new TurtleParser({ preserveBlankNodeLabels: true });
        const quads = parser.parse('_:b0 <http://example.org/p> <http://example.org/o>.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('b0');
        expect(quads[0].subject.termType).toBe('BlankNode');
    });

    it('should parse an anonymous node', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('[] <http://example.org/p> <http://example.org/o>.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.termType).toBe('BlankNode');
        expect(quads[0].predicate.value).toBe('http://example.org/p');
        expect(quads[0].object.value).toBe('http://example.org/o');
    });

    it('should parse blank node list', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('[<b><c>; <d><e>].');
        expect(quads.length).toBe(2);
        expect(quads[0].subject.termType).toBe('BlankNode');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].subject.equals(quads[1].subject)).toBe(true);
        expect(quads[0].object.value).toBe('c');
        expect(quads[1].subject.termType).toBe('BlankNode');
        expect(quads[1].predicate.value).toBe('d');
        expect(quads[1].object.value).toBe('e');
    });


    it('should parse a nested blank node list', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('[<a><b>; <c> [<d><e>]].');
        expect(quads.length).toBe(3);
        expect(quads[0].subject.termType).toBe('BlankNode');
        expect(quads[0].predicate.value).toBe('a');
        expect(quads[0].object.value).toBe('b');

        expect(quads[1].predicate.value).toBe('d');
        expect(quads[1].object.value).toBe('e');

        expect(quads[2].subject.equals(quads[0].subject)).toBe(true);
        expect(quads[2].predicate.value).toBe('c');
        expect(quads[2].object.equals(quads[1].subject)).toBe(true);
        expect(quads[2].object.termType).toBe('BlankNode');
    });

    it('should parse a triple with a string literal', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> "c".');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].object.termType).toBe('Literal');
        expect((quads[0].object as Literal).datatype.value).toBe('http://www.w3.org/2001/XMLSchema#string');
        expect(quads[0].object.value).toBe('c');
    });

    it('should parse a triple with a multi-line string literal', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> """a\nb\nc""".');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#string');
        expect(obj.value).toBe('a\nb\nc');
    });



    it('should parse a triple with a multi-line string literal with escape', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> """a\nb\\nc""".');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#string');
        expect(obj.value).toBe('a\nb\nc');
    });

    it('should parse a triple with a string literal with language tag', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> "c"@en.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('c');
        expect(obj.language).toBe('en');
    });


    it('should parse a triple with a string literal with a long language tag', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> "c"@de-CH-nothING.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('c');
        expect(obj.language).toBe('de-CH-nothING');
    });

    it('should parse a triple with a multi-line string literal with a long language tag', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> """c\ne"""@de-CH-nothING.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('c\ne');
        expect(obj.language).toBe('de-CH-nothING');
    });


    it('should parse a triple with a datatype', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> "123"^^<http://www.w3.org/2001/XMLSchema#integer> .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#integer');
        expect(obj.value).toBe('123');
    });

    it('should parse a triple with an implicit decimal datatype', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> 123.45.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#decimal');
        expect(obj.value).toBe('123.45');
    });

    it('should parse a triple with an implicit string datatype', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> "abc" .');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#string');
        expect(obj.value).toBe('abc');
    });

    it('should parse a triple with an implicit integer datatype', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> 123.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#integer');
        expect(obj.value).toBe('123');
    });

    it('should parse a triple with an implicit double datatype', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> 123.45e2.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#double');
        expect(obj.value).toBe('123.45e2');
    });


    it('should parse a triple with an implicit boolean datatype', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> true.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#boolean');
        expect(obj.value).toBe('true');
    });

    it('should parse a triple with an implicit boolean datatype -false', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> false.');
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/2001/XMLSchema#boolean');
        expect(obj.value).toBe('false');
    });

    it('should parse a triple with object list', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> <c>, <d>, <e> .');
        expect(quads.length).toBe(3);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('b');
        expect(quads[0].object.value).toBe('c');
        expect(quads[1].subject.value).toBe('a');
        expect(quads[1].predicate.value).toBe('b');
        expect(quads[1].object.value).toBe('d');
        expect(quads[2].subject.value).toBe('a');
        expect(quads[2].predicate.value).toBe('b');
        expect(quads[2].object.value).toBe('e');
    });

    it('should parse a triple with predicate-object list', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a> a <b>;<c> <d>;<e> <f> .');
        expect(quads.length).toBe(3);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
        expect(quads[0].object.value).toBe('b');
        expect(quads[1].subject.value).toBe('a');
        expect(quads[1].predicate.value).toBe('c');
        expect(quads[1].object.value).toBe('d');
        expect(quads[2].subject.value).toBe('a');
        expect(quads[2].predicate.value).toBe('e');
        expect(quads[2].object.value).toBe('f');
    });

    it('should parse a triple with predicate-object list with a blank node', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a> a <b>;<c> [<x> <y>];<e> <f> .');

        expect(quads.length).toBe(4);
        expect(quads[0].subject.value).toBe('a');
        expect(quads[0].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#type');
        expect(quads[0].object.value).toBe('b');

        expect(quads[1].subject.termType).toBe('BlankNode');
        expect(quads[1].predicate.value).toBe('x');
        expect(quads[1].object.value).toBe('y');

        expect(quads[2].subject.value).toBe('a');
        expect(quads[2].predicate.value).toBe('c');
        expect(quads[2].object.termType).toBe('BlankNode');

        expect(quads[3].subject.value).toBe('a');
        expect(quads[3].predicate.value).toBe('e');
        expect(quads[3].object.value).toBe('f');
    });

    it('should parse a collection aka RDF list', () => {
        const parser = new TurtleParser();
        const quads = parser.parse('<a><b> ( <c> <d> ) .');

        expect(quads.length).toBe(5);

        const listNode1 = quads[0].subject;

        expect(quads[0].subject.value).toBe(listNode1.value);
        expect(quads[0].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#first');
        expect(quads[0].object.value).toBe('c');

        expect(quads[1].subject.value).toBe(listNode1.value);
        expect(quads[1].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#rest');
        expect(quads[1].object.termType).toBe('BlankNode');

        const listNode2 = quads[1].object;

        expect(quads[2].subject.value).toBe(listNode2.value);
        expect(quads[2].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#first');
        expect(quads[2].object.value).toBe('d');

        expect(quads[3].subject.value).toBe(listNode2.value);
        expect(quads[3].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#rest');
        expect(quads[3].object.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#nil');

        expect(quads[4].subject.value).toBe('a');
        expect(quads[4].predicate.value).toBe('b');
        expect(quads[4].object.termType).toBe('BlankNode');
        expect(quads[4].object.value).toBe(listNode1.value);

    });
    it('prefix only iri', () => {
        const parser = new TurtleParser();
        const quads = parser.parse(`@prefix p: <http://a.example/s>.
p: <http://a.example/p> <http://a.example/o> .`);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('http://a.example/s');
        expect(quads[0].predicate.value).toBe('http://a.example/p');
        expect(quads[0].object.value).toBe('http://a.example/o');
    });

    it('should parse a triple with an escaped dubble string literal', () => {
        const turtle = `<https://register.ld.admin.ch/termdat/91547> <http://schema.org/name> "Pilotprojekt \\"Fl\\u00FCchtlingsanlehre\\""@de .`;

        const parser = new TurtleParser();
        const quads = parser.parse(turtle);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('https://register.ld.admin.ch/termdat/91547');
        expect(quads[0].predicate.value).toBe('http://schema.org/name');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('Pilotprojekt "Flüchtlingsanlehre"');
    });


    it('should parse a triple with an escaped single string literal', () => {
        const turtle = `<https://register.ld.admin.ch/termdat/91547> <http://schema.org/name> 'Pilotprojekt \\'Fl\\u00FCchtlingsanlehre\\''@de .`;

        const parser = new TurtleParser();
        const quads = parser.parse(turtle);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('https://register.ld.admin.ch/termdat/91547');
        expect(quads[0].predicate.value).toBe('http://schema.org/name');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('Pilotprojekt \'Flüchtlingsanlehre\'');
    });

    it('should parse a triple with an escaped single string literal', () => {
        const turtle = `<https://register.ld.admin.ch/termdat/91547> <http://schema.org/name> 'Pilotprojekt \\'Fl\\u00FCchtlingsanlehre\\''@de .`;

        const parser = new TurtleParser();
        const quads = parser.parse(turtle);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('https://register.ld.admin.ch/termdat/91547');
        expect(quads[0].predicate.value).toBe('http://schema.org/name');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('Pilotprojekt \'Flüchtlingsanlehre\'');
    });

    it('should parse a triple with an escaped long single string literal', () => {
        const turtle = `<https://register.ld.admin.ch/termdat/91547> <http://schema.org/name> '''Pilotprojekt \\'Fl\\u00FCchtlingsanlehre\\''''@de .`;

        const parser = new TurtleParser();
        const quads = parser.parse(turtle);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('https://register.ld.admin.ch/termdat/91547');
        expect(quads[0].predicate.value).toBe('http://schema.org/name');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('Pilotprojekt \'Flüchtlingsanlehre\'');
    });

    it('should parse a triple with an escaped long single string literal', () => {
        const turtle = `<https://register.ld.admin.ch/termdat/91547> <http://schema.org/name> """Pilotprojekt \\"Fl\\u00FCchtlingsanlehre\\""""@de .`;
        const parser = new TurtleParser();
        const quads = parser.parse(turtle);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('https://register.ld.admin.ch/termdat/91547');
        expect(quads[0].predicate.value).toBe('http://schema.org/name');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('Pilotprojekt \"Flüchtlingsanlehre\"');
    });

    it('should parse a triple with using the other quote single string literal', () => {
        const turtle = `<https://register.ld.admin.ch/termdat/91547> <http://schema.org/name> 'Pilotprojekt "Fl\\u00FCchtlingsanlehre"'@de .`;

        const parser = new TurtleParser();
        const quads = parser.parse(turtle);
        expect(quads.length).toBe(1);
        expect(quads[0].subject.value).toBe('https://register.ld.admin.ch/termdat/91547');
        expect(quads[0].predicate.value).toBe('http://schema.org/name');
        const obj = quads[0].object as Literal;
        expect(obj.termType).toBe('Literal');
        expect(obj.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#langString');
        expect(obj.value).toBe('Pilotprojekt "Flüchtlingsanlehre"');
    });

    describe('RDF 1.2', () => {
        it('should parse directional language-tagged literals', () => {
            const turtle = `
                PREFIX : <http://example.org/>
                :s :ltr "Hello"@en-US--ltr ;
                   :rtl "مرحبا"@ar--rtl .
            `;
            const parser = new TurtleParser();
            const quads = parser.parse(turtle);
            expect(quads.length).toBe(2);

            const ltr = quads[0].object as Literal;
            expect(ltr.termType).toBe('Literal');
            expect(ltr.value).toBe('Hello');
            expect(ltr.language).toBe('en-US');
            expect(ltr.direction).toBe('ltr');
            expect(ltr.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#dirLangString');

            const rtl = quads[1].object as Literal;
            expect(rtl.termType).toBe('Literal');
            expect(rtl.value).toBe('مرحبا');
            expect(rtl.language).toBe('ar');
            expect(rtl.direction).toBe('rtl');
            expect(rtl.datatype.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#dirLangString');
        });

        it('should reject invalid base direction in language tags', () => {
            const parser = new TurtleParser();
            expect(() => parser.parse('<http://e/s> <http://e/p> "Hello"@en--LTR .')).toThrow();
            expect(() => parser.parse('<http://e/s> <http://e/p> "Hello"@en--unk .')).toThrow();
            expect(() => parser.parse('<http://e/s> <http://e/p> "Hello"@en--ltr-extra .')).toThrow();
        });

        it('should parse triple terms, reified triples, annotations, and version directives', () => {
            const turtle = `
                VERSION "1.2"
                @version '1.2-basic' .
                PREFIX : <http://example.org/>
                PREFIX rdf: <http://www.w3.org/1999/02/22-rdf-syntax-ns#>

                :r rdf:reifies <<( :s a :Person )>> .
                << :s :knows :o ~ :reifier >> :source :doc .
                :alice :knows :bob ~ :ann {| :confidence 1 ; |} .
            `;
            const parser = new TurtleParser();
            const quads = parser.parse(turtle);
            expect(quads.length).toBe(6);

            // Triple term object
            expect(quads[0].object.termType).toBe('Quad');
            // Reified triple emits rdf:reifies + outer triple
            expect(quads[1].subject.value).toBe('http://example.org/reifier');
            expect(quads[1].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies');
            expect(quads[2].subject.value).toBe('http://example.org/reifier');
            expect(quads[2].predicate.value).toBe('http://example.org/source');
            // Annotated triple emits asserted triple + rdf:reifies + annotation property
            expect(quads[3].subject.value).toBe('http://example.org/alice');
            expect(quads[4].subject.value).toBe('http://example.org/ann');
            expect(quads[4].predicate.value).toBe('http://www.w3.org/1999/02/22-rdf-syntax-ns#reifies');
            expect(quads[5].subject.value).toBe('http://example.org/ann');
            expect(quads[5].predicate.value).toBe('http://example.org/confidence');
        });
    });

    describe('onQuad callback overload', () => {
        it('streams quads synchronously into onQuad and returns void in TurtleParser', () => {
            const parser = new TurtleParser({ baseIri: 'http://example.org/' });
            const collected: Quad[] = [];
            const result = parser.parse('<a> <b> "1", "2" .', (q) => collected.push(q));

            expect(result).toBeUndefined();
            expect(collected).toHaveLength(2);
            expect(collected[0].subject.value).toBe('http://example.org/a');
            expect(collected[0].object.value).toBe('1');
            expect(collected[1].object.value).toBe('2');

            // Subsequent call without callback returns Quad[] as usual
            const arr = parser.parse('<a> <b> "3" .');
            expect(arr).toHaveLength(1);
            expect(arr[0].object.value).toBe('3');
        });

        it('streams quads synchronously into onQuad and returns void in NTriplesParser and NQuadsParser', () => {
            const ntParser = new NTriplesParser();
            const ntCollected: Quad[] = [];
            const ntRes = ntParser.parse(
                '<http://example.org/s> <http://example.org/p> "1" .\n' +
                '<http://example.org/s> <http://example.org/p> "2" .\n',
                (q) => ntCollected.push(q)
            );
            expect(ntRes).toBeUndefined();
            expect(ntCollected).toHaveLength(2);

            const nqParser = new NQuadsParser();
            const nqCollected: Quad[] = [];
            const nqRes = nqParser.parse(
                '<http://example.org/s> <http://example.org/p> "1" <http://example.org/g> .\n',
                (q) => nqCollected.push(q)
            );
            expect(nqRes).toBeUndefined();
            expect(nqCollected).toHaveLength(1);
            expect(nqCollected[0].graph.value).toBe('http://example.org/g');
        });
    });

    describe('onPrefix callback option', () => {
        it('emits parsed @prefix and PREFIX directives (including default prefix, relative IRIs, and redefinitions)', () => {
            const seen: Array<[string, string]> = [];
            const parser = new TurtleParser({
                baseIri: 'http://example.org/base/',
                onPrefix: (prefix, iri) => {
                    expect(iri.termType).toBe('NamedNode');
                    seen.push([prefix, iri.value]);
                },
            });

            parser.parse(`
                @prefix : <default/> .
                @prefix ex: <http://first.example/> .
                PREFIX ex: <http://second.example/>
                :s ex:p "ok" .
            `);

            expect(seen).toEqual([
                ['', 'http://example.org/base/default/'],
                ['ex', 'http://first.example/'],
                ['ex', 'http://second.example/'],
            ]);
        });
    });
});
