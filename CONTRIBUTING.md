# Contributing to DaftarOS

Shukran for helping build the Arabic-first merchant OS! 📒

## The most valuable contribution: dialect sentences

If the parser misunderstands a sentence a real merchant would say, that's a bug
we want. Open an issue with:

1. The exact sentence (dialect welcome — that's the point).
2. What DaftarOS parsed.
3. What it should have parsed.

Even better: add it as a failing test in `server/tests/parser.test.ts` and make
it pass. Parser changes must keep the whole suite green.

## Development setup

```bash
npm install
npm run dev         # API :4000 + web :5173
npm test            # parser + API integration tests
npm run typecheck
npm run build
```

Node.js ≥ 22.5 is required (built-in `node:sqlite`).

## Guidelines

- **Money is integer minor units** in the database and API (`*_minor` fields).
  Never store floats for money.
- **Every query is scoped by `business_id`.** New endpoints must enforce
  isolation and ideally add an isolation test.
- **The parser stays deterministic and offline.** Optional LLM enhancement may
  be layered on top, but core entry must never require an API key or network.
- **Arabic first in the UI.** New strings go in Arabic; keep RTL correct
  (logical CSS properties, `dir` handled at the root).
- Keep PRs focused; describe the merchant problem, not just the code change.

## Reporting security issues

Please do not open public issues for vulnerabilities — see [SECURITY.md](SECURITY.md).
