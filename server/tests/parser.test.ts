import { describe, expect, it } from 'vitest';
import { normalizeDigits, parseEntry } from '../src/parser.js';

const catalog = {
  products: [
    { id: 'p-sugar', name: 'سكر', unit: 'كيلو' },
    { id: 'p-oil', name: 'زيت ذرة', unit: 'علبة' },
    { id: 'p-milk', name: 'حليب', unit: 'كرتونة' },
  ],
  parties: [
    { id: 'c-abu', name: 'أبو أحمد', kind: 'customer' as const },
    { id: 's-noor', name: 'شركة النور', kind: 'supplier' as const },
  ],
};

describe('normalizeDigits', () => {
  it('converts Arabic-Indic and Eastern digits', () => {
    expect(normalizeDigits('٣٤٥')).toBe('345');
    expect(normalizeDigits('۳۴۵')).toBe('345');
    expect(normalizeDigits('a1٢')).toBe('a12');
  });
});

describe('parseEntry — sales', () => {
  it('parses the signature example with Arabic-Indic digits and partial payment', () => {
    const p = parseEntry('بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥', catalog);
    expect(p.type).toBe('sale');
    expect(p.quantity).toBe(3);
    expect(p.unit).toBe('كيلو');
    expect(p.productName).toBe('سكر');
    expect(p.matchedProductId).toBe('p-sugar');
    expect(p.partyName).toBe('أبو أحمد');
    expect(p.matchedPartyId).toBe('c-abu');
    expect(p.total).toBe(45);
    expect(p.paid).toBe(20);
    expect(p.remaining).toBe(25);
    expect(p.unitPrice).toBe(15);
    expect(p.confidence).toBeGreaterThan(0.85);
  });

  it('parses a fully-on-credit sale with implicit quantity 1', () => {
    const p = parseEntry('بعت كرتونة حليب لسارة بـ60، بقي 60', catalog);
    expect(p.type).toBe('sale');
    expect(p.quantity).toBe(1);
    expect(p.unit).toBe('كرتونة');
    expect(p.productName).toBe('حليب');
    expect(p.partyName).toBe('سارة');
    expect(p.total).toBe(60);
    expect(p.paid).toBe(0);
    expect(p.remaining).toBe(60);
  });

  it('derives total from unit price × quantity', () => {
    const p = parseEntry('بعت 5 كيلو رز الكيلو بـ8 شيكل لأم خالد', catalog);
    expect(p.type).toBe('sale');
    expect(p.unitPrice).toBe(8);
    expect(p.total).toBe(40);
    expect(p.partyName).toBe('أم خالد');
    expect(p.productName).toBe('رز');
  });

  it('handles party before product', () => {
    const p = parseEntry('بعت لأبو أحمد سكر بـ30', catalog);
    expect(p.partyName).toBe('أبو أحمد');
    expect(p.productName).toBe('سكر');
    expect(p.total).toBe(30);
  });

  it('handles remaining-on-installments wording', () => {
    const p = parseEntry('بعت تلفون بـ1200 شيكل لخالد دفع 500 والباقي على دفعات', catalog);
    expect(p.total).toBe(1200);
    expect(p.paid).toBe(500);
    expect(p.remaining).toBe(700);
  });

  it('understands yesterday', () => {
    const p = parseEntry('أمس بعت 3 حبات شوكولاتة بـ15 شيكل', catalog);
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    expect(p.date).toBe(yesterday.toISOString().slice(0, 10));
    expect(p.quantity).toBe(3);
    expect(p.unit).toBe('حبة');
  });
});

describe('parseEntry — purchases', () => {
  it('parses a purchase with Western digits and supplier matching', () => {
    const p = parseEntry('اشتريت 10 علب زيت بـ300 شيكل من شركة النور', catalog);
    expect(p.type).toBe('purchase');
    expect(p.quantity).toBe(10);
    expect(p.unit).toBe('علبة');
    expect(p.matchedProductId).toBe('p-oil');
    expect(p.partyName).toBe('شركة النور');
    expect(p.matchedPartyId).toBe('s-noor');
    expect(p.total).toBe(300);
    expect(p.paid).toBe(300);
  });

  it('parses dialect verb شريت with Arabic-Indic digits', () => {
    const p = parseEntry('شريت ٢٠ كيس طحين بـ٤٠٠ من مطحنة السلام', catalog);
    expect(p.type).toBe('purchase');
    expect(p.quantity).toBe(20);
    expect(p.unit).toBe('كيس');
    expect(p.productName).toBe('طحين');
    expect(p.partyName).toBe('مطحنة السلام');
    expect(p.total).toBe(400);
  });

  it('parses a partly-paid purchase', () => {
    const p = parseEntry('اشتريت سكر بـ100 من أبو العبد، دفعت 40 وبقي 60', catalog);
    expect(p.type).toBe('purchase');
    expect(p.total).toBe(100);
    expect(p.paid).toBe(40);
    expect(p.remaining).toBe(60);
    expect(p.partyName).toBe('أبو العبد');
  });
});

describe('parseEntry — payments and expenses', () => {
  it('parses money received from a customer', () => {
    const p = parseEntry('قبضت 100 شيكل من أبو أحمد', catalog);
    expect(p.type).toBe('payment_in');
    expect(p.total).toBe(100);
    expect(p.partyName).toBe('أبو أحمد');
    expect(p.matchedPartyId).toBe('c-abu');
  });

  it('parses دفعلي (he paid me)', () => {
    const p = parseEntry('دفعلي محمد ٥٠ شيكل', catalog);
    expect(p.type).toBe('payment_in');
    expect(p.total).toBe(50);
    expect(p.partyName).toBe('محمد');
  });

  it('parses paying a supplier', () => {
    const p = parseEntry('دفعت لشركة النور 200 شيكل', catalog);
    expect(p.type).toBe('payment_out');
    expect(p.total).toBe(200);
    expect(p.matchedPartyId).toBe('s-noor');
  });

  it('parses rent as an expense, not a supplier payment', () => {
    const p = parseEntry('دفعت إيجار المحل 800 شيكل', catalog);
    expect(p.type).toBe('expense');
    expect(p.total).toBe(800);
    expect(p.category).toContain('إيجار');
  });

  it('parses a bare expense with category', () => {
    const p = parseEntry('مصاريف كهرباء 150', catalog);
    expect(p.type).toBe('expense');
    expect(p.category).toBe('كهرباء');
    expect(p.total).toBe(150);
  });

  it('detects dinar currency and strips the word الزبون from names', () => {
    const p = parseEntry('استلمت من الزبون عمر 75 دينار', catalog);
    expect(p.type).toBe('payment_in');
    expect(p.partyName).toBe('عمر');
    expect(p.currency).toBe('JOD');
  });

  it('detects dollar currency', () => {
    const p = parseEntry('بعت لابتوب بـ500 دولار لسامي', catalog);
    expect(p.currency).toBe('USD');
    expect(p.total).toBe(500);
  });
});

describe('parseEntry — robustness', () => {
  it('warns instead of inventing an amount', () => {
    const p = parseEntry('بعت سكر لأبو أحمد', catalog);
    expect(p.total).toBeNull();
    expect(p.warnings.length).toBeGreaterThan(0);
  });

  it('works with an empty catalog', () => {
    const p = parseEntry('بعت 2 كيلو قهوة بـ50 شيكل');
    expect(p.type).toBe('sale');
    expect(p.productName).toBe('قهوة');
    expect(p.matchedProductId).toBeNull();
  });

  it('parses word quantities', () => {
    const p = parseEntry('بعت ثلاث كيلو سكر بـ45 شيكل', catalog);
    expect(p.quantity).toBe(3);
    expect(p.unit).toBe('كيلو');
  });
});
