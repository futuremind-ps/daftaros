import { hashPassword } from './auth.js';
import { openDb, type DB } from './db.js';
import { createTransaction } from './domain.js';
import { id, now, toMinor } from './util.js';

export const DEMO_EMAIL = 'demo@daftaros.app';
export const DEMO_PASSWORD = 'demo1234';

/** Deterministic pseudo-random generator so demo data is stable. */
function rng(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

export function ensureDemo(db: DB): boolean {
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(DEMO_EMAIL);
  if (existing) return false;

  const userId = id();
  const businessId = id();
  const ts = now();
  db.prepare('INSERT INTO users (id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?)').run(
    userId,
    'سامر النجار',
    DEMO_EMAIL,
    hashPassword(DEMO_PASSWORD),
    ts,
  );
  db.prepare(
    `INSERT INTO businesses (id, owner_id, name, currency, currency_symbol, phone, address, invoice_prefix, created_at)
     VALUES (?, ?, ?, 'ILS', '₪', '0599000000', 'شارع الرئيسي، الخليل', 'INV', ?)`,
  ).run(businessId, userId, 'سوبر ماركت النور', ts);

  const productDefs: [string, string, string, number, number, number, string][] = [
    // name, sku, unit, cost, price, stock, category
    ['سكر', 'SUG-001', 'كيلو', 3.2, 4.5, 140, 'مواد غذائية'],
    ['رز مصري', 'RIC-001', 'كيلو', 5.5, 7.5, 95, 'مواد غذائية'],
    ['زيت ذرة', 'OIL-001', 'علبة', 22, 28, 48, 'مواد غذائية'],
    ['حليب', 'MLK-001', 'كرتونة', 38, 48, 26, 'ألبان'],
    ['قهوة عربية', 'COF-001', 'كيس', 18, 25, 34, 'مشروبات'],
    ['شاي', 'TEA-001', 'علبة', 9, 13, 41, 'مشروبات'],
    ['طحين', 'FLR-001', 'كيس', 16, 21, 58, 'مواد غذائية'],
    ['بيض', 'EGG-001', 'كرتونة', 19, 24, 3, 'ألبان'],
    ['جبنة بيضاء', 'CHS-001', 'كيلو', 26, 34, 4, 'ألبان'],
    ['تمر مجدول', 'DAT-001', 'كيلو', 24, 35, 22, 'مواد غذائية'],
    ['عدس أحمر', 'LNT-001', 'كيلو', 6, 8.5, 67, 'مواد غذائية'],
    ['معكرونة', 'PST-001', 'كيس', 3.5, 5, 83, 'مواد غذائية'],
    ['صابون', 'SOP-001', 'حبة', 2.5, 4, 120, 'تنظيف'],
    ['شامبو', 'SHM-001', 'عبوة', 11, 16, 29, 'عناية'],
    ['عصير برتقال', 'JUC-001', 'عبوة', 4.5, 6.5, 52, 'مشروبات'],
    ['بسكويت', 'BSC-001', 'علبة', 7, 10, 44, 'حلويات'],
  ];
  const products = productDefs.map(([name, sku, unit, cost, price, stock, category]) => {
    const productId = id();
    db.prepare(
      `INSERT INTO products (id, business_id, name, sku, unit, cost_minor, price_minor, stock, low_stock_threshold, category, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 5, ?, 1, ?, ?)`,
    ).run(productId, businessId, name, sku, unit, toMinor(cost), toMinor(price), stock, category, ts, ts);
    return { id: productId, name, unit, cost, price };
  });

  const partyDefs: ['customer' | 'supplier', string, string][] = [
    ['customer', 'أبو أحمد', '0599111111'],
    ['customer', 'أم خالد', '0599222222'],
    ['customer', 'سارة حداد', '0599333333'],
    ['customer', 'محمد ناصر', '0599444444'],
    ['customer', 'خالد عمر', '0599555555'],
    ['supplier', 'شركة النور', '022222222'],
    ['supplier', 'مطحنة السلام', '023333333'],
    ['supplier', 'موزع الأمل', '024444444'],
  ];
  const parties = partyDefs.map(([kind, name, phone]) => {
    const partyId = id();
    db.prepare(
      'INSERT INTO parties (id, business_id, kind, name, phone, balance_minor, created_at) VALUES (?, ?, ?, ?, ?, 0, ?)',
    ).run(partyId, businessId, kind, name, phone, ts);
    return { id: partyId, kind, name };
  });
  const customers = parties.filter((p) => p.kind === 'customer');
  const suppliers = parties.filter((p) => p.kind === 'supplier');

  const rand = rng(42);
  const pick = <T,>(arr: T[]): T => arr[Math.floor(rand() * arr.length)];

  // Opening purchases from suppliers (some partly on credit)
  for (let i = 0; i < 5; i++) {
    const product = pick(products);
    const qty = 10 + Math.floor(rand() * 20);
    const total = qty * product.cost;
    const paidRatio = pick([1, 1, 0.5, 0]);
    createTransaction(db, businessId, userId, {
      type: 'purchase',
      partyId: pick(suppliers).id,
      items: [{ productId: product.id, name: product.name, unit: product.unit, quantity: qty, unitPriceMinor: toMinor(product.cost) }],
      totalMinor: toMinor(total),
      paidMinor: toMinor(total * paidRatio),
      date: daysAgo(13 - i * 2),
      source: 'seed',
    });
  }

  // Two weeks of sales
  for (let day = 13; day >= 0; day--) {
    const salesToday = 2 + Math.floor(rand() * 3);
    for (let s = 0; s < salesToday; s++) {
      const product = pick(products);
      const qty = 1 + Math.floor(rand() * 5);
      const total = qty * product.price;
      const onCredit = rand() < 0.35;
      const paidRatio = onCredit ? pick([0, 0.4, 0.5]) : 1;
      createTransaction(db, businessId, userId, {
        type: 'sale',
        partyId: rand() < 0.8 ? pick(customers).id : null,
        items: [{
          productId: product.id,
          name: product.name,
          unit: product.unit,
          quantity: qty,
          unitPriceMinor: toMinor(product.price),
          unitCostMinor: toMinor(product.cost),
        }],
        totalMinor: toMinor(total),
        paidMinor: toMinor(total * paidRatio),
        date: daysAgo(day),
        source: 'seed',
      });
    }
  }

  // A signature quick-entry sale, exactly like the README example
  const sugar = products[0];
  createTransaction(db, businessId, userId, {
    type: 'sale',
    partyName: 'أبو أحمد',
    partyKind: 'customer',
    items: [{ productId: sugar.id, name: 'سكر', unit: 'كيلو', quantity: 3, unitPriceMinor: toMinor(15), unitCostMinor: toMinor(sugar.cost) }],
    totalMinor: toMinor(45),
    paidMinor: toMinor(20),
    date: daysAgo(0),
    source: 'quick',
    rawText: 'بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥',
  });

  // Expenses and a debt collection
  createTransaction(db, businessId, userId, {
    type: 'expense', category: 'إيجار المحل', totalMinor: toMinor(800), paidMinor: toMinor(800),
    date: daysAgo(6), source: 'seed',
  });
  createTransaction(db, businessId, userId, {
    type: 'expense', category: 'كهرباء', totalMinor: toMinor(150), paidMinor: toMinor(150),
    date: daysAgo(3), source: 'seed',
  });
  createTransaction(db, businessId, userId, {
    type: 'payment_in', partyName: 'أم خالد', partyKind: 'customer',
    totalMinor: toMinor(60), paidMinor: toMinor(60), date: daysAgo(1), source: 'seed',
    note: 'دفعة من الحساب',
  });

  return true;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dbPath = process.env.DATABASE_PATH ?? './data/daftaros.db';
  const db = openDb(dbPath);
  const created = ensureDemo(db);
  console.log(created ? `Demo data created. Login: ${DEMO_EMAIL} / ${DEMO_PASSWORD}` : 'Demo data already exists.');
  db.close();
}
