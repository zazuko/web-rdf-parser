# GitHub Copilot Instructions

This project is a hand-written RDF 1.1 & 1.2 Turtle, N-Triples, and N-Quads parser (`@zazuko/web-rdf-parser`).

The test files are located in the `./tests` directory. The tests are currently coming from an older parser project and will be adapted as needed.

This parser and lexer are part of an RDF library that I am building. That mean it will be part of a language server and error reporting about syntax problems will be important. And the token positions to report errors or warnings have to be accurate.

avoid deprecated string function substr and use slice instead.

Here are some guildelines about programming:
## General Guidelines
- This is a typescript project. Please use typescript for all code and use strong typing wherever possible.
- Follow best practices for code organization, modularity, and readability.
- Avoid using any node specific libraries or features, as the parser should be platform-agnostic or runnable in browser environments without polyfills.
- You import and never require modules.
- Use ESM module syntax.


## Security and Privacy
- Do not accept suggestions that include sensitive data or credentials.
- Avoid using Copilot to generate proprietary or confidential code.
