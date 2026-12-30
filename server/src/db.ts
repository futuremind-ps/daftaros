import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

export type DB = DatabaseSync;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS businesses (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(id),
  name TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'ILS',
  currency_symbol TEXT NOT NULL DEFAULT '₪',
  phone TEXT,
  address TEXT,
  tax_rate REAL NOT NULL DEFAULT 0,
  invoice_prefix TEXT NOT NULL DEFAULT 'INV',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  name TEXT NOT NULL,
  sku TEXT,
  unit TEXT NOT NULL DEFAULT 'حبة',
  cost_minor INTEGER NOT NULL DEFAULT 0,
  price_minor INTEGER NOT NULL DEFAULT 0,
  stock REAL NOT NULL DEFAULT 0,
  low_stock_threshold REAL NOT NULL DEFAULT 5,
  category TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_products_business ON products(business_id, active);
CREATE TABLE IF NOT EXISTS parties (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  kind TEXT NOT NULL CHECK (kind IN ('customer','supplier')),
  name TEXT NOT NULL,
  phone TEXT,
  notes TEXT,
  balance_minor INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_parties_business ON parties(business_id, kind);
CREATE TABLE IF NOT EXISTS transactions (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  type TEXT NOT NULL CHECK (type IN ('sale','purchase','expense','payment_in','payment_out')),
  party_id TEXT REFERENCES parties(id),
  total_minor INTEGER NOT NULL DEFAULT 0,
  paid_minor INTEGER NOT NULL DEFAULT 0,
  category TEXT,
  note TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  raw_text TEXT,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tx_business_date ON transactions(business_id, date DESC);
CREATE TABLE IF NOT EXISTS transaction_items (
  id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id),
  name TEXT NOT NULL,
  unit TEXT,
  quantity REAL NOT NULL DEFAULT 1,
  unit_price_minor INTEGER NOT NULL DEFAULT 0,
  unit_cost_minor INTEGER NOT NULL DEFAULT 0,
  line_total_minor INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  transaction_id TEXT NOT NULL UNIQUE REFERENCES transactions(id),
  number TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sale','purchase')),
  total_minor INTEGER NOT NULL,
  paid_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK (status IN ('paid','partial','unpaid')),
  date TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (business_id, number)
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  transaction_id TEXT REFERENCES transactions(id),
  party_id TEXT REFERENCES parties(id),
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  amount_minor INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  note TEXT,
  date TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL REFERENCES businesses(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  transaction_id TEXT REFERENCES transactions(id),
  delta REAL NOT NULL,
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  business_id TEXT NOT NULL,
  user_id TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_business ON audit_log(business_id, created_at DESC);
CREATE TABLE IF NOT EXISTS counters (
  business_id TEXT NOT NULL,
  name TEXT NOT NULL,
  value INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (business_id, name)
);
`;

export function openDb(dbPath: string): DB {
  if (dbPath !== ':memory:') {
    mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(db: DB): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (row.user_version < 1) {
    db.exec(SCHEMA);
    db.exec('PRAGMA user_version = 1');
  }
}

export function nextCounter(db: DB, businessId: string, name: string): number {
  db.prepare(
    `INSERT INTO counters (business_id, name, value) VALUES (?, ?, 1)
     ON CONFLICT(business_id, name) DO UPDATE SET value = value + 1`,
  ).run(businessId, name);
  const row = db
    .prepare('SELECT value FROM counters WHERE business_id = ? AND name = ?')
    .get(businessId, name) as { value: number };
  return row.value;
}

export function audit(
  db: DB,
  businessId: string,
  userId: string | null,
  action: string,
  entity?: string,
  entityId?: string,
  detail?: string,
): void {
  db.prepare(
    'INSERT INTO audit_log (id, business_id, user_id, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    // inline uuid to avoid a circular import
    globalThis.crypto.randomUUID(),
    businessId,
    userId,
    action,
    entity ?? null,
    entityId ?? null,
    detail ?? null,
    new Date().toISOString(),
  );
}
