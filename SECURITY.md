# Security Policy

## Reporting a vulnerability

Please report security issues privately to **futuremind.ps@gmail.com** instead of
opening a public issue. Include steps to reproduce and the potential impact.
We aim to acknowledge reports within a few days.

## Deployment notes

- Always set a long random `JWT_SECRET` in production.
- Serve DaftarOS over HTTPS; auth tokens are stored in `localStorage`.
- Set `SEED_DEMO=false` (or delete the demo account) before real use — the demo
  credentials are public by design.
- Back up the SQLite database file (`DATABASE_PATH`) regularly; it contains the
  entire ledger.
