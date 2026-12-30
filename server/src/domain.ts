import { audit, nextCounter, type DB } from './db.js';
import type { TxType } from './parser.js';
import { HttpError, id, now, today } from './util.js';

export interface TxItemInput {
  productId?: string | null;
  name: string;
  unit?: string | null;
  quantity: number;
  unitPriceMinor: number;
  unitCostMinor?: number;
}

export interface CreateTxInput {
  type: TxType;
  partyId?: string | null;
  partyName?: string | null;
  partyKind?: 'customer' | 'supplier' | null;
  items?: TxItemInput[];
  totalMinor?: number;
  paidMinor?: number;
  category?: string | null;
  note?: string | null;
  date?: string;
  source?: string;
  rawText?: string | null;
  createMissing?: boolean;
}

type Row = Record<string, any>;

function inTransaction<T>(db: DB, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function resolveParty(
  db: DB,
  businessId: string,
  input: CreateTxInput,
): string | null {
  if (input.partyId) {
    const party = db
      .prepare('SELECT id FROM parties WHERE id = ? AND business_id = ?')
      .get(input.partyId, businessId) as Row | undefined;
    if (!party) throw new HttpError(404, 'الطرف غير موجود');
    return input.partyId;
  }
  if (!input.partyName) return null;
  const kind =
    input.partyKind ??
    (input.type === 'sale' || input.type === 'payment_in' ? 'customer' : 'supplier');
  const existing = db
    .prepare('SELECT id FROM parties WHERE business_id = ? AND kind = ? AND name = ?')
    .get(businessId, kind, input.partyName) as Row | undefined;
  if (existing) return existing.id as string;
  if (input.createMissing === false) throw new HttpError(400, `الطرف «${input.partyName}» غير موجود`);
  const partyId = id();
  db.prepare(
    'INSERT INTO parties (id, business_id, kind, name, balance_minor, created_at) VALUES (?, ?, ?, ?, 0, ?)',
  ).run(partyId, businessId, kind, input.partyName, now());
  return partyId;
}

function resolveProduct(
  db: DB,
  businessId: string,
  item: TxItemInput,
  type: TxType,
  createMissing: boolean,
): { productId: string | null; unitCostMinor: number } {
  if (item.productId) {
    const product = db
      .prepare('SELECT id, cost_minor FROM products WHERE id = ? AND business_id = ?')
      .get(item.productId, businessId) as Row | undefined;
    if (!product) throw new HttpError(404, 'المنتج غير موجود');
    return {
      productId: item.productId,
      unitCostMinor: item.unitCostMinor ?? (product.cost_minor as number),
    };
  }
  const existing = db
    .prepare('SELECT id, cost_minor FROM products WHERE business_id = ? AND name = ? AND active = 1')
    .get(businessId, item.name) as Row | undefined;
  if (existing) {
    return {
      productId: existing.id as string,
      unitCostMinor: item.unitCostMinor ?? (existing.cost_minor as number),
    };
  }
  if (!createMissing) return { productId: null, unitCostMinor: item.unitCostMinor ?? 0 };
  const productId = id();
  const ts = now();
  db.prepare(
    `INSERT INTO products (id, business_id, name, unit, cost_minor, price_minor, stock, low_stock_threshold, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, 5, 1, ?, ?)`,
  ).run(
    productId,
    businessId,
    item.name,
    item.unit ?? 'حبة',
    type === 'purchase' ? item.unitPriceMinor : (item.unitCostMinor ?? 0),
    type === 'sale' ? item.unitPriceMinor : 0,
    ts,
    ts,
  );
  return { productId, unitCostMinor: item.unitCostMinor ?? (type === 'purchase' ? item.unitPriceMinor : 0) };
}

export function createTransaction(
  db: DB,
  businessId: string,
  userId: string | null,
  input: CreateTxInput,
): Row {
  return inTransaction(db, () => {
    const items = input.items ?? [];
    const itemsTotal = items.reduce(
      (sum, item) => sum + Math.round(item.quantity * item.unitPriceMinor),
      0,
    );
    const totalMinor = input.totalMinor ?? itemsTotal;
    if (!Number.isFinite(totalMinor) || totalMinor < 0) {
      throw new HttpError(400, 'المبلغ غير صالح');
    }
    if ((input.type === 'sale' || input.type === 'purchase') && items.length === 0 && totalMinor === 0) {
      throw new HttpError(400, 'أضف صنفًا واحدًا على الأقل أو أدخل المبلغ');
    }
    let paidMinor = input.paidMinor ?? totalMinor;
    paidMinor = Math.max(0, Math.min(totalMinor, Math.round(paidMinor)));
    const date = input.date ?? today();
    const partyId = resolveParty(db, businessId, input);
    const txId = id();
    const ts = now();

    db.prepare(
      `INSERT INTO transactions (id, business_id, type, party_id, total_minor, paid_minor, category, note, source, raw_text, date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      txId,
      businessId,
      input.type,
      partyId,
      Math.round(totalMinor),
      paidMinor,
      input.category ?? null,
      input.note ?? null,
      input.source ?? 'manual',
      input.rawText ?? null,
      date,
      ts,
    );

    for (const item of items) {
      if (!(item.quantity > 0)) throw new HttpError(400, 'الكمية يجب أن تكون أكبر من صفر');
      const { productId, unitCostMinor } = resolveProduct(
        db,
        businessId,
        item,
        input.type,
        input.createMissing !== false,
      );
      db.prepare(
        `INSERT INTO transaction_items (id, transaction_id, product_id, name, unit, quantity, unit_price_minor, unit_cost_minor, line_total_minor)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id(),
        txId,
        productId,
        item.name,
        item.unit ?? null,
        item.quantity,
        Math.round(item.unitPriceMinor),
        Math.round(unitCostMinor),
        Math.round(item.quantity * item.unitPriceMinor),
      );
      if (productId && (input.type === 'sale' || input.type === 'purchase')) {
        const delta = input.type === 'sale' ? -item.quantity : item.quantity;
        db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').run(delta, ts, productId);
        if (input.type === 'purchase') {
          db.prepare('UPDATE products SET cost_minor = ? WHERE id = ?').run(
            Math.round(item.unitPriceMinor),
            productId,
          );
        }
        db.prepare(
          'INSERT INTO stock_movements (id, business_id, product_id, transaction_id, delta, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ).run(id(), businessId, productId, txId, delta, input.type, ts);
      }
    }

    if (input.type === 'sale' || input.type === 'purchase') {
      const business = db
        .prepare('SELECT invoice_prefix FROM businesses WHERE id = ?')
        .get(businessId) as Row;
      const prefix = input.type === 'sale' ? String(business.invoice_prefix ?? 'INV') : 'PUR';
      const seq = nextCounter(db, businessId, `invoice_${input.type}`);
      const number = `${prefix}-${String(seq).padStart(4, '0')}`;
      const status = paidMinor >= totalMinor ? 'paid' : paidMinor > 0 ? 'partial' : 'unpaid';
      db.prepare(
        `INSERT INTO invoices (id, business_id, transaction_id, number, kind, total_minor, paid_minor, status, date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id(), businessId, txId, number, input.type, Math.round(totalMinor), paidMinor, status, date, ts);
    }

    if (paidMinor > 0) {
      const direction = input.type === 'sale' || input.type === 'payment_in' ? 'in' : 'out';
      db.prepare(
        `INSERT INTO payments (id, business_id, transaction_id, party_id, direction, amount_minor, method, date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'cash', ?, ?)`,
      ).run(id(), businessId, txId, partyId, direction, paidMinor, date, ts);
    }

    if (partyId) {
      const remaining = Math.round(totalMinor) - paidMinor;
      let delta = 0;
      if (input.type === 'sale') delta = remaining;
      else if (input.type === 'purchase') delta = -remaining;
      else if (input.type === 'payment_in') delta = -Math.round(totalMinor);
      else if (input.type === 'payment_out') delta = Math.round(totalMinor);
      if (delta !== 0) {
        db.prepare('UPDATE parties SET balance_minor = balance_minor + ? WHERE id = ?').run(delta, partyId);
      }
    }

    audit(db, businessId, userId, `transaction.${input.type}.create`, 'transaction', txId, input.rawText ?? undefined);
    return getTransaction(db, businessId, txId) as Row;
  });
}

export function getTransaction(db: DB, businessId: string, txId: string): Row | null {
  const tx = db
    .prepare(
      `SELECT t.*, p.name AS party_name, p.kind AS party_kind, i.number AS invoice_number, i.status AS invoice_status
       FROM transactions t
       LEFT JOIN parties p ON p.id = t.party_id
       LEFT JOIN invoices i ON i.transaction_id = t.id
       WHERE t.id = ? AND t.business_id = ?`,
    )
    .get(txId, businessId) as Row | undefined;
  if (!tx) return null;
  const items = db
    .prepare('SELECT * FROM transaction_items WHERE transaction_id = ?')
    .all(txId) as Row[];
  const payments = db
    .prepare('SELECT * FROM payments WHERE transaction_id = ? ORDER BY created_at')
    .all(txId) as Row[];
  return { ...tx, items, payments };
}

export function payTransactionDebt(
  db: DB,
  businessId: string,
  userId: string | null,
  txId: string,
  amountMinor: number,
  method = 'cash',
  date = today(),
): Row {
  return inTransaction(db, () => {
    const tx = db
      .prepare('SELECT * FROM transactions WHERE id = ? AND business_id = ?')
      .get(txId, businessId) as Row | undefined;
    if (!tx) throw new HttpError(404, 'العملية غير موجودة');
    if (tx.type !== 'sale' && tx.type !== 'purchase') {
      throw new HttpError(400, 'هذه العملية ليست دينًا قابلًا للسداد');
    }
    const remaining = (tx.total_minor as number) - (tx.paid_minor as number);
    if (remaining <= 0) throw new HttpError(400, 'هذا الدين مسدد بالكامل');
    const amount = Math.round(amountMinor);
    if (!(amount > 0) || amount > remaining) {
      throw new HttpError(400, 'مبلغ السداد غير صالح أو أكبر من المتبقي');
    }
    const newPaid = (tx.paid_minor as number) + amount;
    db.prepare('UPDATE transactions SET paid_minor = ? WHERE id = ?').run(newPaid, txId);
    const status = newPaid >= (tx.total_minor as number) ? 'paid' : 'partial';
    db.prepare('UPDATE invoices SET paid_minor = ?, status = ? WHERE transaction_id = ?').run(newPaid, status, txId);
    db.prepare(
      `INSERT INTO payments (id, business_id, transaction_id, party_id, direction, amount_minor, method, date, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id(),
      businessId,
      txId,
      tx.party_id ?? null,
      tx.type === 'sale' ? 'in' : 'out',
      amount,
      method,
      date,
      now(),
    );
    if (tx.party_id) {
      const delta = tx.type === 'sale' ? -amount : amount;
      db.prepare('UPDATE parties SET balance_minor = balance_minor + ? WHERE id = ?').run(delta, tx.party_id);
    }
    audit(db, businessId, userId, 'debt.payment', 'transaction', txId, String(amount));
    return getTransaction(db, businessId, txId) as Row;
  });
}

export function deleteTransaction(db: DB, businessId: string, userId: string | null, txId: string): void {
  inTransaction(db, () => {
    const tx = db
      .prepare('SELECT * FROM transactions WHERE id = ? AND business_id = ?')
      .get(txId, businessId) as Row | undefined;
    if (!tx) throw new HttpError(404, 'العملية غير موجودة');
    const items = db
      .prepare('SELECT * FROM transaction_items WHERE transaction_id = ?')
      .all(txId) as Row[];
    for (const item of items) {
      if (item.product_id && (tx.type === 'sale' || tx.type === 'purchase')) {
        const delta = tx.type === 'sale' ? (item.quantity as number) : -(item.quantity as number);
        db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').run(delta, now(), item.product_id);
      }
    }
    if (tx.party_id) {
      const remaining = (tx.total_minor as number) - (tx.paid_minor as number);
      let delta = 0;
      if (tx.type === 'sale') delta = -remaining;
      else if (tx.type === 'purchase') delta = remaining;
      else if (tx.type === 'payment_in') delta = tx.total_minor as number;
      else if (tx.type === 'payment_out') delta = -(tx.total_minor as number);
      if (delta !== 0) {
        db.prepare('UPDATE parties SET balance_minor = balance_minor + ? WHERE id = ?').run(delta, tx.party_id);
      }
    }
    db.prepare('DELETE FROM payments WHERE transaction_id = ?').run(txId);
    db.prepare('DELETE FROM invoices WHERE transaction_id = ?').run(txId);
    db.prepare('DELETE FROM stock_movements WHERE transaction_id = ?').run(txId);
    db.prepare('DELETE FROM transaction_items WHERE transaction_id = ?').run(txId);
    db.prepare('DELETE FROM transactions WHERE id = ?').run(txId);
    audit(db, businessId, userId, 'transaction.delete', 'transaction', txId);
  });
}
