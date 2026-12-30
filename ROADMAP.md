# Roadmap & Future Ideas

Notes on planned enhancements and API designs for `@zazuko/web-rdf-parser`.


## 2. CI / Automation

- [x] Add `.github/workflows/ci.yaml` to run:
  1. `npm run w3c:sync` (cached by `hashFiles('external-tests/w3c-tests.lock.json')`)
  2. `npm run type-check`
  3. `npm test`
  4. `npm run build`

## 3. Additional RDF 1.1 & 1.2 Formats

- [ ] **TriG 1.1 & 1.2**: Add named graph blocks (`GRAPH <g> { ... }` / `<g> { ... }`) on top of the Turtle parser and wire up the W3C TriG 1.1 & 1.2 test suites in `scripts/sync-w3c-tests.mjs`.
