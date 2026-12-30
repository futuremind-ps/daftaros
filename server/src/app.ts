import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { audit, type DB } from './db.js';
import { authMiddleware, hashPassword, signToken, verifyPassword, type AuthedRequest } from './auth.js';
import { createTransaction, deleteTransaction, getTransaction, payTransactionDebt } from './domain.js';
import { parseEntry, type TxType } from './parser.js';
import { HttpError, id, now, optionalString, pagination, requireNumber, requireString, toMinor, today } from './util.js';

type Row = Record<string, any>;
const wrap =
  (fn: (req: Request, res: Response) => void) =>
  (req: Request, res: Response, next: NextFunction): void => {
    try {
      fn(req, res);
    } catch (err) {
      next(err);
    }
  };
const auth = (req: Request): AuthedRequest => req as AuthedRequest;

export function createApp(db: DB): express.Express {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'daftaros', time: now() });
  });

  // ------------------------------------------------------------------ auth
  app.post('/api/auth/register', wrap((req, res) => {
    const name = requireString(req.body?.name, 'الاسم');
    const email = requireString(req.body?.email, 'البريد الإلكتروني').toLowerCase();
    const password = requireString(req.body?.password, 'كلمة المرور');
    const businessName = requireString(req.body?.businessName, 'اسم المحل');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, 'البريد الإلكتروني غير صالح');
    if (password.length < 6) throw new HttpError(400, 'كلمة المرور يجب أن تكون 6 أحرف على الأقل');
    const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (exists) throw new HttpError(409, 'هذا البريد مسجل مسبقًا');
    const userId = id();
    const businessId = id();
    const ts = now();
    db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(userId, name, email, hashPassword(password), ts);
    db.prepare('INSERT INTO businesses (id, owner_id, name, created_at) VALUES (?, ?, ?, ?)')
      .run(businessId, userId, businessName, ts);
    audit(db, businessId, userId, 'auth.register', 'business', businessId);
    res.status(201).json({ token: signToken(userId, email), user: { id: userId, name, email } });
  }));

  app.post('/api/auth/login', wrap((req, res) => {
    const email = requireString(req.body?.email, 'البريد الإلكتروني').toLowerCase();
    const password = requireString(req.body?.password, 'كلمة المرور');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as Row | undefined;
    if (!user || !verifyPassword(password, user.password_hash as string)) {
      throw new HttpError(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة');
    }
    const business = db.prepare('SELECT id FROM businesses WHERE owner_id = ?').get(user.id) as Row;
    audit(db, business.id as string, user.id as string, 'auth.login');
    res.json({
      token: signToken(user.id as string, email),
      user: { id: user.id, name: user.name, email },
    });
  }));

  app.use('/api', authMiddleware(db));

  app.get('/api/auth/me', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const user = db.prepare('SELECT id, name, email FROM users WHERE id = ?').get(userId);
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
    res.json({ user, business });
  }));

  app.put('/api/business', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const name = requireString(req.body?.name, 'اسم المحل');
    db.prepare(
      `UPDATE businesses SET name = ?, currency = ?, currency_symbol = ?, phone = ?, address = ?, tax_rate = ?, invoice_prefix = ?
       WHERE id = ?`,
    ).run(
      name,
      optionalString(req.body?.currency, 10) ?? 'ILS',
      optionalString(req.body?.currency_symbol, 10) ?? '₪',
      optionalString(req.body?.phone, 50),
      optionalString(req.body?.address, 300),
      typeof req.body?.tax_rate === 'number' ? req.body.tax_rate : 0,
      optionalString(req.body?.invoice_prefix, 10) ?? 'INV',
      businessId,
    );
    audit(db, businessId, userId, 'business.update', 'business', businessId);
    res.json({ business: db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId) });
  }));

  // -------------------------------------------------------------- products
  app.get('/api/products', wrap((req, res) => {
    const { businessId } = auth(req);
    const q = String(req.query.q ?? '').trim();
    const { limit, offset, page } = pagination(req.query as Record<string, unknown>);
    const where = q ? 'AND (name LIKE ? OR sku LIKE ? OR category LIKE ?)' : '';
    const params = q ? [`%${q}%`, `%${q}%`, `%${q}%`] : [];
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM products WHERE business_id = ? AND active = 1 ${where}`)
      .get(businessId, ...params) as Row).c as number;
    const items = db.prepare(
      `SELECT * FROM products WHERE business_id = ? AND active = 1 ${where} ORDER BY name LIMIT ? OFFSET ?`,
    ).all(businessId, ...params, limit, offset);
    res.json({ items, total, page, limit });
  }));

  app.post('/api/products', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const productId = id();
    const ts = now();
    db.prepare(
      `INSERT INTO products (id, business_id, name, sku, unit, cost_minor, price_minor, stock, low_stock_threshold, category, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(
      productId, businessId,
      requireString(req.body?.name, 'اسم المنتج'),
      optionalString(req.body?.sku, 60),
      optionalString(req.body?.unit, 30) ?? 'حبة',
      toMinor(requireNumber(req.body?.cost ?? 0, 'التكلفة')),
      toMinor(requireNumber(req.body?.price ?? 0, 'السعر')),
      requireNumber(req.body?.stock ?? 0, 'المخزون'),
      requireNumber(req.body?.low_stock_threshold ?? 5, 'حد التنبيه'),
      optionalString(req.body?.category, 80),
      ts, ts,
    );
    audit(db, businessId, userId, 'product.create', 'product', productId);
    res.status(201).json({ item: db.prepare('SELECT * FROM products WHERE id = ?').get(productId) });
  }));

  app.put('/api/products/:id', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const existing = db.prepare('SELECT * FROM products WHERE id = ? AND business_id = ?')
      .get(req.params.id, businessId) as Row | undefined;
    if (!existing) throw new HttpError(404, 'المنتج غير موجود');
    db.prepare(
      `UPDATE products SET name = ?, sku = ?, unit = ?, cost_minor = ?, price_minor = ?, stock = ?,
       low_stock_threshold = ?, category = ?, updated_at = ? WHERE id = ? AND business_id = ?`,
    ).run(
      requireString(req.body?.name ?? existing.name, 'اسم المنتج'),
      optionalString(req.body?.sku ?? existing.sku, 60),
      optionalString(req.body?.unit ?? existing.unit, 30) ?? 'حبة',
      toMinor(requireNumber(req.body?.cost ?? (existing.cost_minor as number) / 100, 'التكلفة')),
      toMinor(requireNumber(req.body?.price ?? (existing.price_minor as number) / 100, 'السعر')),
      requireNumber(req.body?.stock ?? existing.stock, 'المخزون'),
      requireNumber(req.body?.low_stock_threshold ?? existing.low_stock_threshold, 'حد التنبيه'),
      optionalString(req.body?.category ?? existing.category, 80),
      now(), req.params.id, businessId,
    );
    audit(db, businessId, userId, 'product.update', 'product', req.params.id);
    res.json({ item: db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id) });
  }));

  app.delete('/api/products/:id', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const result = db.prepare('UPDATE products SET active = 0 WHERE id = ? AND business_id = ?')
      .run(req.params.id, businessId);
    if (result.changes === 0) throw new HttpError(404, 'المنتج غير موجود');
    audit(db, businessId, userId, 'product.delete', 'product', req.params.id);
    res.json({ ok: true });
  }));

  // --------------------------------------------------------------- parties
  app.get('/api/parties', wrap((req, res) => {
    const { businessId } = auth(req);
    const kind = String(req.query.kind ?? '');
    const q = String(req.query.q ?? '').trim();
    const { limit, offset, page } = pagination(req.query as Record<string, unknown>);
    const clauses = ['business_id = ?'];
    const params: any[] = [businessId];
    if (kind === 'customer' || kind === 'supplier') { clauses.push('kind = ?'); params.push(kind); }
    if (q) { clauses.push('(name LIKE ? OR phone LIKE ?)'); params.push(`%${q}%`, `%${q}%`); }
    const where = clauses.join(' AND ');
    const total = (db.prepare(`SELECT COUNT(*) AS c FROM parties WHERE ${where}`).get(...params) as Row).c as number;
    const items = db.prepare(
      `SELECT * FROM parties WHERE ${where} ORDER BY ABS(balance_minor) DESC, name LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset);
    res.json({ items, total, page, limit });
  }));

  app.post('/api/parties', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const kind = req.body?.kind;
    if (kind !== 'customer' && kind !== 'supplier') throw new HttpError(400, 'نوع الطرف غير صالح');
    const partyId = id();
    db.prepare(
      'INSERT INTO parties (id, business_id, kind, name, phone, notes, balance_minor, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    ).run(partyId, businessId, kind, requireString(req.body?.name, 'الاسم'),
      optionalString(req.body?.phone, 50), optionalString(req.body?.notes, 500), now());
    audit(db, businessId, userId, 'party.create', 'party', partyId);
    res.status(201).json({ item: db.prepare('SELECT * FROM parties WHERE id = ?').get(partyId) });
  }));

  app.put('/api/parties/:id', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const existing = db.prepare('SELECT * FROM parties WHERE id = ? AND business_id = ?')
      .get(req.params.id, businessId) as Row | undefined;
    if (!existing) throw new HttpError(404, 'الطرف غير موجود');
    db.prepare('UPDATE parties SET name = ?, phone = ?, notes = ? WHERE id = ? AND business_id = ?').run(
      requireString(req.body?.name ?? existing.name, 'الاسم'),
      optionalString(req.body?.phone ?? existing.phone, 50),
      optionalString(req.body?.notes ?? existing.notes, 500),
      req.params.id, businessId,
    );
    audit(db, businessId, userId, 'party.update', 'party', req.params.id);
    res.json({ item: db.prepare('SELECT * FROM parties WHERE id = ?').get(req.params.id) });
  }));

  app.delete('/api/parties/:id', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const existing = db.prepare('SELECT * FROM parties WHERE id = ? AND business_id = ?')
      .get(req.params.id, businessId) as Row | undefined;
    if (!existing) throw new HttpError(404, 'الطرف غير موجود');
    const txCount = (db.prepare('SELECT COUNT(*) AS c FROM transactions WHERE party_id = ?')
      .get(req.params.id) as Row).c as number;
    if (txCount > 0 || existing.balance_minor !== 0) {
      throw new HttpError(409, 'لا يمكن حذف طرف لديه عمليات أو رصيد قائم');
    }
    db.prepare('DELETE FROM parties WHERE id = ? AND business_id = ?').run(req.params.id, businessId);
    audit(db, businessId, userId, 'party.delete', 'party', req.params.id);
    res.json({ ok: true });
  }));

  // ---------------------------------------------------------- transactions
  const TX_TYPES: TxType[] = ['sale', 'purchase', 'expense', 'payment_in', 'payment_out'];

  app.get('/api/transactions', wrap((req, res) => {
    const { businessId } = auth(req);
    const { limit, offset, page } = pagination(req.query as Record<string, unknown>);
    const clauses = ['t.business_id = ?'];
    const params: any[] = [businessId];
    if (TX_TYPES.includes(req.query.type as TxType)) { clauses.push('t.type = ?'); params.push(req.query.type); }
    if (req.query.from) { clauses.push('t.date >= ?'); params.push(String(req.query.from)); }
    if (req.query.to) { clauses.push('t.date <= ?'); params.push(String(req.query.to)); }
    if (req.query.q) {
      clauses.push('(p.name LIKE ? OR t.note LIKE ? OR t.category LIKE ? OR t.raw_text LIKE ?)');
      const like = `%${String(req.query.q)}%`;
      params.push(like, like, like, like);
    }
    const where = clauses.join(' AND ');
    const total = (db.prepare(
      `SELECT COUNT(*) AS c FROM transactions t LEFT JOIN parties p ON p.id = t.party_id WHERE ${where}`,
    ).get(...params) as Row).c as number;
    const items = db.prepare(
      `SELECT t.*, p.name AS party_name, i.number AS invoice_number, i.status AS invoice_status
       FROM transactions t
       LEFT JOIN parties p ON p.id = t.party_id
       LEFT JOIN invoices i ON i.transaction_id = t.id
       WHERE ${where} ORDER BY t.date DESC, t.created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset);
    res.json({ items, total, page, limit });
  }));

  app.post('/api/transactions', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const type = req.body?.type as TxType;
    if (!TX_TYPES.includes(type)) throw new HttpError(400, 'نوع العملية غير صالح');
    const items = Array.isArray(req.body?.items)
      ? req.body.items.map((item: Row) => ({
          productId: (item.productId as string) ?? null,
          name: requireString(item.name, 'اسم الصنف'),
          unit: optionalString(item.unit, 30),
          quantity: requireNumber(item.quantity ?? 1, 'الكمية'),
          unitPriceMinor: toMinor(requireNumber(item.unitPrice ?? 0, 'سعر الوحدة')),
          unitCostMinor: item.unitCost !== undefined ? toMinor(requireNumber(item.unitCost, 'التكلفة')) : undefined,
        }))
      : [];
    const tx = createTransaction(db, businessId, userId, {
      type,
      partyId: optionalString(req.body?.partyId, 80),
      partyName: optionalString(req.body?.partyName, 120),
      partyKind: req.body?.partyKind ?? null,
      items,
      totalMinor: req.body?.total !== undefined ? toMinor(requireNumber(req.body.total, 'المبلغ')) : undefined,
      paidMinor: req.body?.paid !== undefined ? toMinor(requireNumber(req.body.paid, 'المدفوع')) : undefined,
      category: optionalString(req.body?.category, 120),
      note: optionalString(req.body?.note, 500),
      date: optionalString(req.body?.date, 10) ?? today(),
      source: optionalString(req.body?.source, 30) ?? 'manual',
      rawText: optionalString(req.body?.rawText, 1000),
    });
    res.status(201).json({ item: tx });
  }));

  app.get('/api/transactions/:id', wrap((req, res) => {
    const { businessId } = auth(req);
    const tx = getTransaction(db, businessId, req.params.id);
    if (!tx) throw new HttpError(404, 'العملية غير موجودة');
    res.json({ item: tx });
  }));

  app.patch('/api/transactions/:id', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const existing = db.prepare('SELECT * FROM transactions WHERE id = ? AND business_id = ?')
      .get(req.params.id, businessId) as Row | undefined;
    if (!existing) throw new HttpError(404, 'العملية غير موجودة');
    db.prepare('UPDATE transactions SET note = ?, category = ?, date = ? WHERE id = ? AND business_id = ?').run(
      optionalString(req.body?.note ?? existing.note, 500),
      optionalString(req.body?.category ?? existing.category, 120),
      optionalString(req.body?.date ?? existing.date, 10),
      req.params.id, businessId,
    );
    audit(db, businessId, userId, 'transaction.update', 'transaction', req.params.id);
    res.json({ item: getTransaction(db, businessId, req.params.id) });
  }));

  app.delete('/api/transactions/:id', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    deleteTransaction(db, businessId, userId, req.params.id);
    res.json({ ok: true });
  }));

  app.post('/api/transactions/:id/payments', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const amount = toMinor(requireNumber(req.body?.amount, 'مبلغ السداد'));
    const tx = payTransactionDebt(
      db, businessId, userId, req.params.id, amount,
      optionalString(req.body?.method, 30) ?? 'cash',
      optionalString(req.body?.date, 10) ?? today(),
    );
    res.json({ item: tx });
  }));

  // --------------------------------------------------------------- invoices
  app.get('/api/invoices', wrap((req, res) => {
    const { businessId } = auth(req);
    const { limit, offset, page } = pagination(req.query as Record<string, unknown>);
    const clauses = ['i.business_id = ?'];
    const params: any[] = [businessId];
    if (req.query.status) { clauses.push('i.status = ?'); params.push(String(req.query.status)); }
    if (req.query.kind) { clauses.push('i.kind = ?'); params.push(String(req.query.kind)); }
    if (req.query.q) {
      clauses.push('(i.number LIKE ? OR p.name LIKE ?)');
      params.push(`%${String(req.query.q)}%`, `%${String(req.query.q)}%`);
    }
    const where = clauses.join(' AND ');
    const total = (db.prepare(
      `SELECT COUNT(*) AS c FROM invoices i JOIN transactions t ON t.id = i.transaction_id
       LEFT JOIN parties p ON p.id = t.party_id WHERE ${where}`,
    ).get(...params) as Row).c as number;
    const items = db.prepare(
      `SELECT i.*, p.name AS party_name, t.type AS tx_type
       FROM invoices i JOIN transactions t ON t.id = i.transaction_id
       LEFT JOIN parties p ON p.id = t.party_id
       WHERE ${where} ORDER BY i.date DESC, i.created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset);
    res.json({ items, total, page, limit });
  }));

  app.get('/api/invoices/:id', wrap((req, res) => {
    const { businessId } = auth(req);
    const invoice = db.prepare(
      `SELECT i.*, p.name AS party_name, p.phone AS party_phone, p.kind AS party_kind
       FROM invoices i JOIN transactions t ON t.id = i.transaction_id
       LEFT JOIN parties p ON p.id = t.party_id
       WHERE i.id = ? AND i.business_id = ?`,
    ).get(req.params.id, businessId) as Row | undefined;
    if (!invoice) throw new HttpError(404, 'الفاتورة غير موجودة');
    const tx = getTransaction(db, businessId, invoice.transaction_id as string);
    const business = db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId);
    res.json({ item: { ...invoice, transaction: tx, business } });
  }));

  // ------------------------------------------------------------------ debts
  app.get('/api/debts', wrap((req, res) => {
    const { businessId } = auth(req);
    const items = db.prepare(
      `SELECT t.*, p.name AS party_name, p.kind AS party_kind, p.phone AS party_phone,
              i.number AS invoice_number, (t.total_minor - t.paid_minor) AS remaining_minor
       FROM transactions t
       LEFT JOIN parties p ON p.id = t.party_id
       LEFT JOIN invoices i ON i.transaction_id = t.id
       WHERE t.business_id = ? AND t.type IN ('sale','purchase') AND t.total_minor > t.paid_minor
       ORDER BY t.date ASC`,
    ).all(businessId) as Row[];
    const receivables = items.filter((i) => i.type === 'sale')
      .reduce((s, i) => s + (i.remaining_minor as number), 0);
    const payables = items.filter((i) => i.type === 'purchase')
      .reduce((s, i) => s + (i.remaining_minor as number), 0);
    res.json({ items, receivables_minor: receivables, payables_minor: payables });
  }));

  // -------------------------------------------------------------- dashboard
  app.get('/api/dashboard', wrap((req, res) => {
    const { businessId } = auth(req);
    const sum = (sql: string, ...params: any[]): number =>
      ((db.prepare(sql).get(businessId, ...params) as Row).v as number) ?? 0;
    const todayStr = today();
    const monthStart = `${todayStr.slice(0, 8)}01`;
    const salesToday = sum(
      "SELECT COALESCE(SUM(total_minor),0) AS v FROM transactions WHERE business_id = ? AND type = 'sale' AND date = ?", todayStr);
    const salesMonth = sum(
      "SELECT COALESCE(SUM(total_minor),0) AS v FROM transactions WHERE business_id = ? AND type = 'sale' AND date >= ?", monthStart);
    const expensesMonth = sum(
      "SELECT COALESCE(SUM(total_minor),0) AS v FROM transactions WHERE business_id = ? AND type = 'expense' AND date >= ?", monthStart);
    const receivables = sum(
      "SELECT COALESCE(SUM(balance_minor),0) AS v FROM parties WHERE business_id = ? AND balance_minor > 0");
    const payables = -sum(
      "SELECT COALESCE(SUM(balance_minor),0) AS v FROM parties WHERE business_id = ? AND balance_minor < 0");
    const cashInMonth = sum(
      "SELECT COALESCE(SUM(amount_minor),0) AS v FROM payments WHERE business_id = ? AND direction = 'in' AND date >= ?", monthStart);
    const cashOutMonth = sum(
      "SELECT COALESCE(SUM(amount_minor),0) AS v FROM payments WHERE business_id = ? AND direction = 'out' AND date >= ?", monthStart);

    const series: { date: string; sales_minor: number }[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      series.push({
        date: dateStr,
        sales_minor: sum(
          "SELECT COALESCE(SUM(total_minor),0) AS v FROM transactions WHERE business_id = ? AND type = 'sale' AND date = ?", dateStr),
      });
    }
    const topProducts = db.prepare(
      `SELECT ti.name, SUM(ti.quantity) AS quantity, SUM(ti.line_total_minor) AS revenue_minor
       FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.business_id = ? AND t.type = 'sale'
       GROUP BY ti.name ORDER BY revenue_minor DESC LIMIT 5`,
    ).all(businessId);
    const lowStock = db.prepare(
      'SELECT * FROM products WHERE business_id = ? AND active = 1 AND stock <= low_stock_threshold ORDER BY stock ASC LIMIT 8',
    ).all(businessId);
    const recent = db.prepare(
      `SELECT t.*, p.name AS party_name FROM transactions t LEFT JOIN parties p ON p.id = t.party_id
       WHERE t.business_id = ? ORDER BY t.date DESC, t.created_at DESC LIMIT 8`,
    ).all(businessId);
    const counts = {
      products: sum('SELECT COUNT(*) AS v FROM products WHERE business_id = ? AND active = 1'),
      customers: sum("SELECT COUNT(*) AS v FROM parties WHERE business_id = ? AND kind = 'customer'"),
      suppliers: sum("SELECT COUNT(*) AS v FROM parties WHERE business_id = ? AND kind = 'supplier'"),
      openDebts: sum(
        "SELECT COUNT(*) AS v FROM transactions WHERE business_id = ? AND type IN ('sale','purchase') AND total_minor > paid_minor"),
    };
    res.json({
      kpis: {
        sales_today_minor: salesToday, sales_month_minor: salesMonth, expenses_month_minor: expensesMonth,
        receivables_minor: receivables, payables_minor: payables,
        cash_in_month_minor: cashInMonth, cash_out_month_minor: cashOutMonth,
      },
      series, topProducts, lowStock, recent, counts,
    });
  }));

  // ---------------------------------------------------------------- reports
  app.get('/api/reports/summary', wrap((req, res) => {
    const { businessId } = auth(req);
    const from = String(req.query.from ?? `${today().slice(0, 8)}01`);
    const to = String(req.query.to ?? today());
    const byType = db.prepare(
      `SELECT type, COUNT(*) AS count, COALESCE(SUM(total_minor),0) AS total_minor, COALESCE(SUM(paid_minor),0) AS paid_minor
       FROM transactions WHERE business_id = ? AND date BETWEEN ? AND ? GROUP BY type`,
    ).all(businessId, from, to) as Row[];
    const profit = db.prepare(
      `SELECT COALESCE(SUM(ti.line_total_minor),0) AS revenue_minor,
              COALESCE(SUM(ti.quantity * ti.unit_cost_minor),0) AS cost_minor
       FROM transaction_items ti JOIN transactions t ON t.id = ti.transaction_id
       WHERE t.business_id = ? AND t.type = 'sale' AND t.date BETWEEN ? AND ?`,
    ).get(businessId, from, to) as Row;
    const expensesByCategory = db.prepare(
      `SELECT COALESCE(category,'أخرى') AS category, COALESCE(SUM(total_minor),0) AS total_minor
       FROM transactions WHERE business_id = ? AND type = 'expense' AND date BETWEEN ? AND ?
       GROUP BY category ORDER BY total_minor DESC`,
    ).all(businessId, from, to);
    const topCustomers = db.prepare(
      `SELECT p.name, COALESCE(SUM(t.total_minor),0) AS total_minor, COUNT(*) AS count
       FROM transactions t JOIN parties p ON p.id = t.party_id
       WHERE t.business_id = ? AND t.type = 'sale' AND t.date BETWEEN ? AND ?
       GROUP BY p.name ORDER BY total_minor DESC LIMIT 5`,
    ).all(businessId, from, to);
    res.json({ from, to, byType, profit, expensesByCategory, topCustomers });
  }));

  app.get('/api/reports/export.csv', wrap((req, res) => {
    const { businessId } = auth(req);
    const from = String(req.query.from ?? '0000-01-01');
    const to = String(req.query.to ?? '9999-12-31');
    const rows = db.prepare(
      `SELECT t.date, t.type, COALESCE(p.name,'') AS party, COALESCE(t.category,'') AS category,
              t.total_minor, t.paid_minor, (t.total_minor - t.paid_minor) AS remaining_minor,
              COALESCE(t.note,'') AS note, COALESCE(t.raw_text,'') AS raw_text
       FROM transactions t LEFT JOIN parties p ON p.id = t.party_id
       WHERE t.business_id = ? AND t.date BETWEEN ? AND ? ORDER BY t.date, t.created_at`,
    ).all(businessId, from, to) as Row[];
    const esc = (v: unknown): string => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      'date,type,party,category,total,paid,remaining,note,raw_text',
      ...rows.map((r) => [
        r.date, r.type, esc(r.party), esc(r.category),
        ((r.total_minor as number) / 100).toFixed(2),
        ((r.paid_minor as number) / 100).toFixed(2),
        ((r.remaining_minor as number) / 100).toFixed(2),
        esc(r.note), esc(r.raw_text),
      ].join(',')),
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="daftaros-transactions.csv"');
    res.send('﻿' + lines.join('\n'));
  }));

  // ------------------------------------------------------------- quick entry
  const catalog = (businessId: string) => ({
    products: db.prepare('SELECT id, name, unit, price_minor, cost_minor, stock FROM products WHERE business_id = ? AND active = 1')
      .all(businessId) as Row[],
    parties: db.prepare('SELECT id, name, kind FROM parties WHERE business_id = ?').all(businessId) as Row[],
  });

  app.post('/api/quick/parse', wrap((req, res) => {
    const { businessId } = auth(req);
    const text = requireString(req.body?.text, 'النص', 1000);
    const cat = catalog(businessId);
    const parsed = parseEntry(text, {
      products: cat.products.map((p) => ({
        id: p.id as string, name: p.name as string, unit: p.unit as string,
        priceMinor: p.price_minor as number, costMinor: p.cost_minor as number, stock: p.stock as number,
      })),
      parties: cat.parties.map((p) => ({
        id: p.id as string, name: p.name as string, kind: p.kind as 'customer' | 'supplier',
      })),
    });
    const business = db.prepare('SELECT currency FROM businesses WHERE id = ?').get(businessId) as Row;
    if (parsed.currency !== business.currency) {
      parsed.warnings.push(
        `العملة المذكورة (${parsed.currency}) تختلف عن عملة المحل (${business.currency}) — سيُسجَّل المبلغ كما هو دون تحويل`,
      );
    }
    res.json({ parsed });
  }));

  app.post('/api/quick/confirm', wrap((req, res) => {
    const { userId, businessId } = auth(req);
    const p = req.body?.parsed as Row | undefined;
    if (!p) throw new HttpError(400, 'بيانات العملية مفقودة');
    const type = p.type as TxType;
    if (!TX_TYPES.includes(type)) throw new HttpError(400, 'نوع العملية غير صالح');
    const total = requireNumber(p.total, 'المبلغ');
    if (total < 0) throw new HttpError(400, 'المبلغ غير صالح');
    const quantity = typeof p.quantity === 'number' && p.quantity > 0 ? p.quantity : 1;
    const unitPrice = typeof p.unitPrice === 'number' && p.unitPrice > 0 ? p.unitPrice : total / quantity;
    const items =
      (type === 'sale' || type === 'purchase') && p.productName
        ? [{
            productId: (p.matchedProductId as string) ?? null,
            name: requireString(p.productName, 'اسم المنتج'),
            unit: optionalString(p.unit, 30),
            quantity,
            unitPriceMinor: toMinor(unitPrice),
          }]
        : [];
    const tx = createTransaction(db, businessId, userId, {
      type,
      partyId: (p.matchedPartyId as string) ?? null,
      partyName: optionalString(p.partyName, 120),
      partyKind: (p.partyKind as 'customer' | 'supplier') ?? null,
      items,
      totalMinor: toMinor(total),
      paidMinor: typeof p.paid === 'number' ? toMinor(p.paid) : undefined,
      category: optionalString(p.category, 120),
      note: optionalString(req.body?.note, 500),
      date: optionalString(p.date, 10) ?? today(),
      source: 'quick',
      rawText: optionalString(p.rawText, 1000),
      createMissing: true,
    });
    res.status(201).json({ item: tx });
  }));

  // ------------------------------------------------------------------ audit
  app.get('/api/audit', wrap((req, res) => {
    const { businessId } = auth(req);
    const { limit, offset, page } = pagination(req.query as Record<string, unknown>);
    const total = (db.prepare('SELECT COUNT(*) AS c FROM audit_log WHERE business_id = ?')
      .get(businessId) as Row).c as number;
    const items = db.prepare(
      'SELECT * FROM audit_log WHERE business_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?',
    ).all(businessId, limit, offset);
    res.json({ items, total, page, limit });
  }));

  // ------------------------------------------------------- static + errors
  const here = path.dirname(fileURLToPath(import.meta.url));
  const clientDist = path.resolve(here, '../dist-client');
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'حدث خطأ غير متوقع في الخادم' });
  });

  return app;
}
