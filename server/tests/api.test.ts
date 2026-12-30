import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Server } from 'node:http';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { DEMO_EMAIL, DEMO_PASSWORD, ensureDemo } from '../src/seed.js';

let server: Server;
let base: string;
let tokenA = '';
let tokenB = '';
let productId = '';
let saleTxId = '';
let invoiceId = '';

async function call(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {},
): Promise<{ status: number; data: any; text: string }> {
  const res = await fetch(`${base}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await res.text();
  let data: any = {};
  try { data = JSON.parse(text); } catch { /* csv */ }
  return { status: res.status, data, text };
}

beforeAll(async () => {
  const db = openDb(':memory:');
  ensureDemo(db);
  const app = createApp(db);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const address = server.address() as { port: number };
  base = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('health & auth', () => {
  it('health endpoint responds', async () => {
    const { status, data } = await call('/api/health');
    expect(status).toBe(200);
    expect(data.ok).toBe(true);
  });

  it('rejects unauthenticated API access', async () => {
    const { status } = await call('/api/products');
    expect(status).toBe(401);
  });

  it('registers two separate businesses', async () => {
    const a = await call('/api/auth/register', {
      method: 'POST',
      body: { name: 'تاجر أ', email: 'a@example.com', password: 'secret1', businessName: 'محل أ' },
    });
    expect(a.status).toBe(201);
    tokenA = a.data.token;
    const b = await call('/api/auth/register', {
      method: 'POST',
      body: { name: 'تاجر ب', email: 'b@example.com', password: 'secret2', businessName: 'محل ب' },
    });
    expect(b.status).toBe(201);
    tokenB = b.data.token;
  });

  it('rejects duplicate email and wrong password', async () => {
    const dup = await call('/api/auth/register', {
      method: 'POST',
      body: { name: 'x', email: 'a@example.com', password: 'secret1', businessName: 'y' },
    });
    expect(dup.status).toBe(409);
    const wrong = await call('/api/auth/login', {
      method: 'POST', body: { email: 'a@example.com', password: 'wrong-pass' },
    });
    expect(wrong.status).toBe(401);
  });

  it('demo account can log in and has seeded data', async () => {
    const login = await call('/api/auth/login', {
      method: 'POST', body: { email: DEMO_EMAIL, password: DEMO_PASSWORD },
    });
    expect(login.status).toBe(200);
    const dash = await call('/api/dashboard', { token: login.data.token });
    expect(dash.data.counts.products).toBeGreaterThan(10);
    expect(dash.data.series).toHaveLength(14);
  });
});

describe('quick entry end to end', () => {
  it('creates a product, then parses and confirms a dialect sale', async () => {
    const created = await call('/api/products', {
      method: 'POST', token: tokenA,
      body: { name: 'سكر', unit: 'كيلو', cost: 3.2, price: 15, stock: 100, low_stock_threshold: 5 },
    });
    expect(created.status).toBe(201);
    productId = created.data.item.id;

    const { data } = await call('/api/quick/parse', {
      method: 'POST', token: tokenA,
      body: { text: 'بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥' },
    });
    expect(data.parsed.matchedProductId).toBe(productId);
    expect(data.parsed.total).toBe(45);

    const confirmed = await call('/api/quick/confirm', {
      method: 'POST', token: tokenA, body: { parsed: data.parsed },
    });
    expect(confirmed.status).toBe(201);
    saleTxId = confirmed.data.item.id;
    expect(confirmed.data.item.total_minor).toBe(4500);
    expect(confirmed.data.item.paid_minor).toBe(2000);
    expect(confirmed.data.item.invoice_number).toBe('INV-0001');
  });

  it('decremented stock and recorded the customer debt', async () => {
    const products = await call('/api/products', { token: tokenA });
    expect(products.data.items[0].stock).toBe(97);
    const parties = await call('/api/parties?kind=customer', { token: tokenA });
    expect(parties.data.items[0].name).toBe('أبو أحمد');
    expect(parties.data.items[0].balance_minor).toBe(2500);
    const debts = await call('/api/debts', { token: tokenA });
    expect(debts.data.receivables_minor).toBe(2500);
    const invoices = await call('/api/invoices', { token: tokenA });
    invoiceId = invoices.data.items[0].id;
    expect(invoices.data.items[0].status).toBe('partial');
  });

  it('accepts a partial debt payment and then full settlement', async () => {
    const partial = await call(`/api/transactions/${saleTxId}/payments`, {
      method: 'POST', token: tokenA, body: { amount: 10, method: 'cash' },
    });
    expect(partial.data.item.paid_minor).toBe(3000);
    const full = await call(`/api/transactions/${saleTxId}/payments`, {
      method: 'POST', token: tokenA, body: { amount: 15, method: 'transfer' },
    });
    expect(full.data.item.paid_minor).toBe(4500);
    const debts = await call('/api/debts', { token: tokenA });
    expect(debts.data.items).toHaveLength(0);
    const invoice = await call(`/api/invoices/${invoiceId}`, { token: tokenA });
    expect(invoice.data.item.status).toBe('paid');
    const overpay = await call(`/api/transactions/${saleTxId}/payments`, {
      method: 'POST', token: tokenA, body: { amount: 1 },
    });
    expect(overpay.status).toBe(400);
  });
});

describe('business isolation', () => {
  it('business B cannot see business A data', async () => {
    const products = await call('/api/products', { token: tokenB });
    expect(products.data.items).toHaveLength(0);
    const tx = await call(`/api/transactions/${saleTxId}`, { token: tokenB });
    expect(tx.status).toBe(404);
    const invoice = await call(`/api/invoices/${invoiceId}`, { token: tokenB });
    expect(invoice.status).toBe(404);
    const del = await call(`/api/products/${productId}`, { method: 'DELETE', token: tokenB });
    expect(del.status).toBe(404);
    const dash = await call('/api/dashboard', { token: tokenB });
    expect(dash.data.kpis.sales_month_minor).toBe(0);
  });
});

describe('purchases, expenses, reports', () => {
  it('purchase increases stock and creates a payable; expense is recorded', async () => {
    const purchase = await call('/api/transactions', {
      method: 'POST', token: tokenA,
      body: {
        type: 'purchase', partyName: 'شركة النور',
        items: [{ productId, name: 'سكر', unit: 'كيلو', quantity: 50, unitPrice: 3.2 }],
        total: 160, paid: 60,
      },
    });
    expect(purchase.status).toBe(201);
    const products = await call('/api/products', { token: tokenA });
    expect(products.data.items[0].stock).toBe(147);
    const debts = await call('/api/debts', { token: tokenA });
    expect(debts.data.payables_minor).toBe(10000);

    const expense = await call('/api/quick/parse', {
      method: 'POST', token: tokenA, body: { text: 'دفعت إيجار المحل 800 شيكل' },
    });
    const confirmed = await call('/api/quick/confirm', {
      method: 'POST', token: tokenA, body: { parsed: expense.data.parsed },
    });
    expect(confirmed.status).toBe(201);
    expect(confirmed.data.item.type).toBe('expense');
  });

  it('reports summary and CSV export work', async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    const summary = await call(`/api/reports/summary?from=${todayStr}&to=${todayStr}`, { token: tokenA });
    expect(summary.status).toBe(200);
    expect(summary.data.profit.revenue_minor).toBe(4500);
    const csv = await call(`/api/reports/export.csv?from=${todayStr}&to=${todayStr}`, { token: tokenA });
    expect(csv.status).toBe(200);
    expect(csv.text).toContain('date,type,party');
    expect(csv.text).toContain('أبو أحمد');
  });

  it('audit log records key actions', async () => {
    const audit = await call('/api/audit', { token: tokenA });
    const actions = audit.data.items.map((row: any) => row.action);
    expect(actions).toContain('transaction.sale.create');
    expect(actions).toContain('debt.payment');
  });

  it('deleting a transaction reverses stock and balances', async () => {
    const sale = await call('/api/transactions', {
      method: 'POST', token: tokenA,
      body: {
        type: 'sale', partyName: 'زبون مؤقت',
        items: [{ productId, name: 'سكر', unit: 'كيلو', quantity: 7, unitPrice: 15 }],
        total: 105, paid: 0,
      },
    });
    const txId = sale.data.item.id;
    let products = await call('/api/products', { token: tokenA });
    expect(products.data.items[0].stock).toBe(140);
    const del = await call(`/api/transactions/${txId}`, { method: 'DELETE', token: tokenA });
    expect(del.status).toBe(200);
    products = await call('/api/products', { token: tokenA });
    expect(products.data.items[0].stock).toBe(147);
    const parties = await call('/api/parties?kind=customer&q=مؤقت', { token: tokenA });
    expect(parties.data.items[0].balance_minor).toBe(0);
  });
});
