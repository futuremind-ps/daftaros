<div align="center">

# 📒 دفتر · DaftarOS

### The Arabic-first operating system for small merchants.
### Talk to your ledger in your dialect.

[![CI](https://github.com/futuremind-ps/daftaros/actions/workflows/ci.yml/badge.svg)](https://github.com/futuremind-ps/daftaros/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-2ee6a8.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%E2%89%A522.5-2ee6a8.svg)](https://nodejs.org)

**[العربية](README.ar.md)** · Built by [FutureMind Technologies](https://futuremind.ps) · Open source from Palestine 🇵🇸

</div>

---

A merchant types one sentence, the way they actually speak:

> **«بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥»**
> *"Sold 3 kilos of sugar to Abu Ahmad for 45 shekels, he paid 20 and 25 remains."*

DaftarOS understands it — dialect verb, Arabic-Indic digits, quantity and unit,
product matched against inventory, customer, total, paid vs. remaining — shows a
confirmation preview, then records the sale, decrements stock, updates Abu Ahmad's
balance, and issues invoice `INV-0001`. No forms. No accounting degree. **No AI API
key**: the parser is deterministic, offline, and fully tested.

## Why

Millions of small shops across the Arab world still run on a paper notebook
(*daftar*) and memory. Existing POS/accounting software assumes English, formal
Arabic, constant connectivity, and a trained cashier. DaftarOS assumes the opposite:
the merchant talks, the ledger listens — in Palestinian/Levantine dialect first,
with an architecture ready for more dialects.

## Features

- **✍️ Dialect quick entry** — `بعت / اشتريت / شريت / قبضت / دفعلي / دفعت / مصاريف`,
  Arabic-Indic (٣٤٥) and Western digits, word quantities (ثلاث كيلو), units
  (كيلو، علبة، كرتونة، كيس…), unit-price math (`الكيلو بـ8`), paid/remaining,
  relative dates (`أمس`), currency detection (شيكل/دولار/دينار), fuzzy product &
  party matching, confidence score, editable preview, and honest warnings instead
  of silent guesses.
- **📦 Inventory** — products with SKU, cost/sale price, stock, low-stock alerts,
  categories; stock moves automatically with every sale/purchase; full movement log.
- **👥 Customers & suppliers** — balances that always reconcile
  (positive = they owe you, negative = you owe them), phones, notes, search.
- **🧾 Transactions & invoices** — sale / purchase / expense / payment-in /
  payment-out, line items, automatic invoice numbering, printable invoice page.
- **💰 Debts** — every open debt in one place, partial or full settlement,
  payment history per transaction.
- **📊 Dashboard & reports** — today's/month's sales, receivables, payables, cash
  flow, 14-day sales chart, top products, low stock, period reports with
  estimated gross profit, expenses by category, top customers, **CSV export**.
- **📴 Offline-first PWA** — installable, app-shell caching; quick entries typed
  offline are queued and auto-synced when connectivity returns (low-confidence
  parses wait for your review instead of being guessed).
- **🔐 Real auth & isolation** — scrypt-hashed passwords, signed tokens,
  per-business data isolation enforced on every query (and tested), audit log.
- **🌙 Arabic-first RTL UI** — dark ledger-inspired design, responsive,
  loading/empty/error states, toasts, form validation.

## Quickstart (< 5 minutes)

Requires **Node.js ≥ 22.5** (uses the built-in `node:sqlite` — no native builds).

```bash
git clone https://github.com/futuremind-ps/daftaros.git
cd daftaros
npm install
npm run dev        # API on :4000, web on http://localhost:5173
```

On first run a demo shop is seeded automatically. Log in with the **demo-only**
account (prefilled on the login page):

| Email | Password |
|---|---|
| `demo@daftaros.app` | `demo1234` |

Production:

```bash
npm run build
JWT_SECRET="a-long-random-secret" npm start   # serves API + web on :4000
```

Or with Docker:

```bash
docker compose up --build   # http://localhost:4000
```

Configuration lives in [`.env.example`](.env.example). Set `SEED_DEMO=false` to
skip demo data, and always change `JWT_SECRET` in production.

## How the parser works

`server/src/parser.ts` is a dependency-free, deterministic pipeline:

1. **Normalize** — Arabic-Indic/Eastern digits → Western, diacritics/tatweel stripped.
2. **Classify** — ordered dialect-verb rules (expense words beat supplier-payment
   guessing: `دفعت إيجار` is rent, `دفعت لشركة النور` is a supplier payment).
3. **Extract with span-blanking** — remaining → paid → unit price → total →
   quantity+unit → counterparty → leftover words become the product/category.
4. **Reconcile money** — `total = paid + remaining`, `total = unitPrice × qty`, etc.
5. **Match the catalog** — loose Arabic normalization (ة/ه, إ/ا, ال-prefix) with
   scored suggestions; unknown products/parties are created on confirm, with a warning.
6. **Score confidence** — the UI shows it; offline auto-sync only confirms ≥ 70%.

20 unit tests cover dialect examples end to end. An optional OpenAI-compatible
enhancement hook is documented in `.env.example` but is **not required** and not
yet wired in — the ledger must work with the internet cable unplugged.

## Architecture

```mermaid
flowchart LR
    subgraph Client["React + Vite PWA (RTL)"]
        UI[Pages: dashboard · quick entry<br/>inventory · parties · invoices<br/>debts · reports · settings]
        SW[Service worker<br/>app-shell cache]
        Q[Offline queue<br/>localStorage]
    end
    subgraph Server["Express API (TypeScript)"]
        AUTH[Auth: scrypt + signed tokens]
        PARSER[Arabic dialect parser]
        DOMAIN[Domain: transactions<br/>stock · balances · invoices · debts]
    end
    DB[(SQLite<br/>node:sqlite, WAL)]
    UI -->|REST /api| AUTH
    UI -->|/api/quick/parse| PARSER
    PARSER --> DOMAIN
    AUTH --> DOMAIN
    DOMAIN --> DB
    Q -. sync on reconnect .-> PARSER
```

Money is stored as **integer minor units** everywhere. Every table is scoped by
`business_id`; deleting a transaction reverses its stock and balance effects.

### API overview

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register` · `POST /api/auth/login` · `GET /api/auth/me` |
| Business | `PUT /api/business` |
| Products | `GET/POST /api/products` · `PUT/DELETE /api/products/:id` |
| Parties | `GET/POST /api/parties?kind=customer\|supplier` · `PUT/DELETE /api/parties/:id` |
| Transactions | `GET/POST /api/transactions` · `GET/PATCH/DELETE /api/transactions/:id` · `POST /api/transactions/:id/payments` |
| Invoices | `GET /api/invoices` · `GET /api/invoices/:id` |
| Debts | `GET /api/debts` |
| Dashboard | `GET /api/dashboard` |
| Reports | `GET /api/reports/summary?from&to` · `GET /api/reports/export.csv` |
| Quick entry | `POST /api/quick/parse` · `POST /api/quick/confirm` |
| Audit | `GET /api/audit` · `GET /api/health` |

List endpoints support `q` search and `page`/`limit` pagination.

## Development

```bash
npm run dev         # API (tsx watch) + Vite dev server with /api proxy
npm test            # 33 tests: parser units + API integration incl. isolation
npm run typecheck   # strict TypeScript, server + client
npm run build       # tsc (server) + vite build (client)
npm run seed        # (re)create demo data in DATABASE_PATH
```

```
daftaros/
├── client/            React + Vite PWA (RTL Arabic UI)
│   ├── public/        manifest, service worker, icon
│   └── src/           App, pages, api client, design system
├── server/
│   ├── src/           parser · domain · auth · db · seed · routes
│   └── tests/         parser + API integration tests
├── Dockerfile · docker-compose.yml
└── .github/workflows/ CI: typecheck, test, build
```

## Roadmap

- [ ] Voice entry (Arabic speech-to-text → same parser)
- [ ] More dialects: Egyptian, Gulf, Maghrebi verb/unit packs
- [ ] WhatsApp debt reminders & invoice sharing
- [ ] Barcode scanning for products
- [ ] Multi-user roles per business (owner / cashier)
- [ ] Optional LLM parser enhancement (bring your own key)
- [ ] Tax-inclusive invoicing (tax rate is stored today, not yet applied)
- [ ] Multi-currency conversion (currency is detected today; amounts record as-is)

## Known limitations

- One business per user account in v0.1.
- Quick entry parses one product line per sentence (manual entry covers the rest).
- Auth tokens live in `localStorage`; use HTTPS in production.

## Contributing

Issues and PRs are welcome — especially dialect examples that the parser gets
wrong. Add the sentence as a failing test in `server/tests/parser.test.ts` and
make it pass. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © FutureMind Technologies
