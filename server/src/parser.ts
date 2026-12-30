/**
 * DaftarOS Arabic ledger parser.
 *
 * Deterministic, offline, dependency-free natural-language parsing for the way
 * small merchants actually talk: Palestinian/Levantine dialect, Arabic-Indic
 * digits, quantities and units, paid-vs-remaining, counterparties and products.
 * No external AI API is required; an optional LLM enhancement can be layered
 * on top later (see README roadmap) but the ledger must work without it.
 */

export type TxType = 'sale' | 'purchase' | 'expense' | 'payment_in' | 'payment_out';

export interface CatalogProduct {
  id: string;
  name: string;
  unit?: string;
  priceMinor?: number;
  costMinor?: number;
  stock?: number;
}
export interface CatalogParty {
  id: string;
  name: string;
  kind: 'customer' | 'supplier';
}

export interface ParsedEntry {
  type: TxType;
  /** Major currency units (e.g. shekels), not minor units. */
  total: number | null;
  paid: number | null;
  remaining: number | null;
  quantity: number | null;
  unit: string | null;
  unitPrice: number | null;
  productName: string | null;
  matchedProductId: string | null;
  productSuggestions: { id: string; name: string; score: number }[];
  partyName: string | null;
  partyKind: 'customer' | 'supplier' | null;
  matchedPartyId: string | null;
  category: string | null;
  currency: string;
  date: string;
  confidence: number;
  warnings: string[];
  rawText: string;
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN = '۰۱۲۳۴۵۶۷۸۹';

export function normalizeDigits(text: string): string {
  return text.replace(/[٠-٩۰-۹]/g, (ch) => {
    const a = ARABIC_INDIC.indexOf(ch);
    if (a >= 0) return String(a);
    return String(EASTERN.indexOf(ch));
  });
}

/** Loose normalization used only for matching names, never for display. */
export function normalizeForMatch(text: string): string {
  return normalizeDigits(text)
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function cleanText(text: string): string {
  return normalizeDigits(text)
    .replace(/بـ/g, ' بـ ')
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ(?!\s)/g, '')
    .replace(/[،؛]/g, ' , ')
    .replace(/\s+/g, ' ')
    .trim();
}

const WORD_NUMBERS: Record<string, number> = {
  واحد: 1, وحدة: 1, اثنين: 2, تنين: 2, ثلاث: 3, ثلاثة: 3, اربع: 4, أربعة: 4,
  خمس: 5, خمسة: 5, ست: 6, ستة: 6, سبع: 7, سبعة: 7, ثمان: 8, ثمانية: 8,
  تسع: 9, تسعة: 9, عشر: 10, عشرة: 10, نص: 0.5, نصف: 0.5, ربع: 0.25,
};

const UNIT_SINGULAR: Record<string, string> = {
  علب: 'علبة', حبات: 'حبة', أكياس: 'كيس', كراتين: 'كرتونة', قطع: 'قطعة',
  صناديق: 'صندوق', كيلوغرام: 'كيلو', كيلوات: 'كيلو', لترات: 'لتر',
};
const UNITS = [
  'كيلوغرام', 'كيلوات', 'كيلو', 'غرام', 'علبة', 'علب', 'كرتونة', 'كراتين', 'كرتون',
  'أكياس', 'كيس', 'حبات', 'حبة', 'قطعة', 'قطع', 'لترات', 'لتر', 'صناديق', 'صندوق',
  'رطل', 'متر', 'دزينة', 'طرد', 'عبوة', 'زجاجة', 'قنينة',
];
const UNIT_RE = new RegExp(`(${UNITS.join('|')})`);

const EXPENSE_WORDS = [
  'إيجار', 'ايجار', 'كهرباء', 'كهربا', 'ماء', 'مياه', 'رواتب', 'راتب', 'أجرة', 'اجرة',
  'نقل', 'مواصلات', 'بنزين', 'سولار', 'غاز', 'إنترنت', 'انترنت', 'هاتف', 'تلفون',
  'صيانة', 'ضرائب', 'ضريبة', 'ترخيص', 'مصاريف', 'مصروف', 'نظافة', 'قرطاسية',
];

const PARTY_PREFIX_2 = ['أبو', 'ابو', 'أم', 'ام', 'شركة', 'مطحنة', 'محل', 'مؤسسة', 'سوبر', 'مخبز', 'مصنع', 'وكالة', 'مكتب'];

function isoDaysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
}

function blank(text: string, match: RegExpMatchArray): string {
  if (match.index === undefined) return text;
  return text.slice(0, match.index) + ' '.repeat(match[0].length) + text.slice(match.index + match[0].length);
}

function cleanParty(raw: string): string {
  let name = raw.replace(/[,]/g, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(/^(الزبون|الزبونة|زبون|السيد|السيدة|الحاج|الحاجة|الأخ|الاخ)\s+/, '');
  name = name.replace(/\s+(شيكل|دولار|دينار|دفع|بقي|الباقي|والباقي).*$/, '');
  // Drop trailing filler words that are not part of a name
  name = name.replace(/\s+(اليوم|أمس|امبارح|نقدا|نقدًا|كاش)$/, '');
  return name.trim();
}

function takePartyName(rest: string): string {
  let words = rest.trim().split(/\s+/).filter(Boolean);
  if (['الزبون', 'الزبونة', 'زبون', 'السيد', 'السيدة', 'الحاج', 'الحاجة'].includes(words[0])) {
    words = words.slice(1);
  }
  if (words.length === 0) return '';
  const first = words[0].replace(/,$/, '');
  if (PARTY_PREFIX_2.includes(first) && words[1]) {
    return cleanParty(`${first} ${words[1].replace(/,$/, '')}`);
  }
  return cleanParty(first);
}

function scoreMatch(query: string, candidate: string): number {
  const q = normalizeForMatch(query);
  const c = normalizeForMatch(candidate);
  if (!q || !c) return 0;
  if (q === c) return 1;
  if (c.includes(q) || q.includes(c)) return 0.85;
  const qTokens = new Set(q.split(' ').map((t) => t.replace(/^ال/, '')));
  const cTokens = c.split(' ').map((t) => t.replace(/^ال/, ''));
  const hits = cTokens.filter((t) => qTokens.has(t)).length;
  if (hits === 0) return 0;
  return Math.min(0.8, 0.45 + 0.2 * hits);
}

export function parseEntry(
  rawText: string,
  catalog: { products?: CatalogProduct[]; parties?: CatalogParty[] } = {},
): ParsedEntry {
  const warnings: string[] = [];
  let text = cleanText(rawText);
  const original = text;

  // --- date ---------------------------------------------------------------
  let date = isoDaysAgo(0);
  if (/(أمس|امبارح|إمبارح|البارحة)/.test(text)) date = isoDaysAgo(1);
  if (/قبل\s+يومين/.test(text)) date = isoDaysAgo(2);
  text = text.replace(/(اليوم|أمس|امبارح|إمبارح|البارحة|قبل\s+يومين)/g, ' ');

  // --- currency -------------------------------------------------------------
  let currency = 'ILS';
  if (/(دولار|\$)/.test(text)) currency = 'USD';
  else if (/دينار/.test(text)) currency = 'JOD';

  // --- type -----------------------------------------------------------------
  const hasExpenseWord = EXPENSE_WORDS.some((w) => text.includes(w));
  let type: TxType | null = null;
  if (/(دفعلي|دفع\s+لي|دفع\s+إلي|أعطاني|اعطاني|سلمني)/.test(text)) type = 'payment_in';
  else if (/(قبضت|استلمت|وصلني|أخذت\s+من|اخذت\s+من)/.test(text)) type = 'payment_in';
  else if (/(بعت|ببيع|باع|مبيعات)/.test(text)) type = 'sale';
  else if (/(اشتريت|شريت|اشترينا|جبت\s+بضاعة)/.test(text)) type = 'purchase';
  else if (hasExpenseWord && /(دفعت|مصاريف|مصروف|فاتورة)/.test(text)) type = 'expense';
  else if (/(سددت|سدّدت|دفعت\s+ل|دفعت\s+إلى|دفعت\s+الى)/.test(text)) type = 'payment_out';
  else if (hasExpenseWord) type = 'expense';
  else if (/دفعت/.test(text)) type = 'payment_out';

  if (!type) {
    type = 'sale';
    warnings.push('لم أتعرّف على نوع العملية بوضوح، افترضت أنها عملية بيع — راجعها قبل الحفظ');
  }

  // --- paid / remaining (sale & purchase) -----------------------------------
  let paid: number | null = null;
  let remaining: number | null = null;
  if (type === 'sale' || type === 'purchase') {
    const rem = text.match(/(?:بقي|الباقي|ضل|متبقي|باقي)\s*(?:عليه|عليّ|علي|عليها)?\s*(\d+(?:\.\d+)?)/);
    if (rem) {
      remaining = Number(rem[1]);
      text = blank(text, rem);
    }
    const paidMatch = text.match(/(?:^|[\s,])(?:دفع|دفعت|أعطاني|اعطاني|قبضت\s+منه|استلمت\s+منه)\s*(\d+(?:\.\d+)?)/);
    if (paidMatch) {
      paid = Number(paidMatch[1]);
      text = blank(text, paidMatch);
    }
    text = text.replace(/والباقي\s+على\s+دفعات/g, ' ');
  }

  // --- unit price -------------------------------------------------------------
  let unitPrice: number | null = null;
  const unitPriceMatch = text.match(
    new RegExp(`(?:ال${UNITS.join('|ال')}|سعر\\s+الوحدة|الواحد|الحبة)\\s*بـ?\\s*(\\d+(?:\\.\\d+)?)`),
  );
  if (unitPriceMatch) {
    unitPrice = Number(unitPriceMatch[1]);
    text = blank(text, unitPriceMatch);
  }

  // --- total ------------------------------------------------------------------
  let total: number | null = null;
  const totalMatch =
    text.match(/(?:بمبلغ|بقيمة|الإجمالي|الاجمالي|المجموع|بسعر)\s*(\d+(?:\.\d+)?)/) ??
    text.match(/بـ\s*(\d+(?:\.\d+)?)/) ??
    text.match(/(\d+(?:\.\d+)?)\s*(?:شيكل|دولار|دينار|₪|\$)/) ??
    (type === 'payment_in' || type === 'payment_out' || type === 'expense'
      ? text.match(/(\d+(?:\.\d+)?)/)
      : null);
  if (totalMatch) {
    total = Number(totalMatch[1]);
    text = blank(text, totalMatch);
  }

  // --- quantity + unit ----------------------------------------------------------
  let quantity: number | null = null;
  let unit: string | null = null;
  const qtyUnit = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${UNIT_RE.source}`));
  if (qtyUnit) {
    quantity = Number(qtyUnit[1]);
    unit = UNIT_SINGULAR[qtyUnit[2]] ?? qtyUnit[2];
    text = blank(text, qtyUnit);
  } else {
    const wordQty = text.match(
      new RegExp(`(${Object.keys(WORD_NUMBERS).join('|')})\\s+${UNIT_RE.source}`),
    );
    if (wordQty) {
      quantity = WORD_NUMBERS[wordQty[1]];
      unit = UNIT_SINGULAR[wordQty[2]] ?? wordQty[2];
      text = blank(text, wordQty);
    } else if (type === 'sale' || type === 'purchase') {
      const unitOnly = text.match(new RegExp(`(?:^|\\s)${UNIT_RE.source}(?=\\s|$)`));
      if (unitOnly) {
        quantity = 1;
        unit = UNIT_SINGULAR[unitOnly[1]] ?? unitOnly[1];
        text = blank(text, unitOnly);
      }
    }
  }

  // --- counterparty ---------------------------------------------------------------
  let partyName: string | null = null;
  const partyKind: 'customer' | 'supplier' | null =
    type === 'sale' || type === 'payment_in'
      ? 'customer'
      : type === 'purchase' || type === 'payment_out'
        ? 'supplier'
        : null;

  const tryParty = (re: RegExp, group = 1): boolean => {
    const m = text.match(re);
    if (!m) return false;
    const name = takePartyName(m[group]);
    if (!name) return false;
    partyName = name;
    // Blank only the party words, keep the rest for product extraction.
    const idx = text.indexOf(name.split(' ')[0], m.index ?? 0);
    if (idx >= 0) {
      text = text.slice(0, idx) + ' '.repeat(name.length) + text.slice(idx + name.length);
    }
    text = text.replace(re, (whole) => ' '.repeat(whole.length));
    return true;
  };

  if (type === 'payment_in') {
    tryParty(/(?:دفعلي|دفع\s+لي|دفع\s+إلي|أعطاني|اعطاني|سلمني)\s+([^\d,]+)/) ||
      tryParty(/من\s+([^\d,]+)/);
  } else if (type === 'purchase') {
    tryParty(/من\s+([^\d,]+)/);
  } else if (type === 'sale' || type === 'payment_out') {
    // لـ / ل attached to the name: لأبو أحمد، لشركة النور، لسارة
    const m = text.match(/(?:^|[\s,])ل([^\s,]+(?:\s+[^\s,]+)?)/);
    if (m && !/^(لتر|ليرات)/.test(m[1])) {
      const name = takePartyName(m[1]);
      if (name) {
        partyName = name;
        const idx = text.indexOf(m[1], m.index ?? 0);
        text = text.slice(0, idx) + ' '.repeat(name.length) + text.slice(idx + name.length);
      }
    }
    if (!partyName) tryParty(/(?:إلى|الى)\s+([^\d,]+)/);
  }

  // --- leftover = product / category ---------------------------------------------
  let leftover = text
    .replace(/(اشترينا|اشتريت|دفعلي|دفعت|ببيع|بعت|باع|شريت|قبضت|استلمت|وصلني|سددت|مصاريف|مصروف|فاتورة|دفع)/g, ' ')
    .replace(/(شيكل|دولار|دينار|₪|\$|بـ|من|إلى|الى|على|في|حق|ثمن|قيمة|مبلغ)/g, ' ')
    .replace(/[,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Remove a leading standalone ل left over from party extraction
  leftover = leftover.replace(/^ل\s+/, '').trim();
  const leftoverWords = leftover.split(' ').filter((w) => w.length > 1 && !/^\d+$/.test(w)).slice(0, 4);
  leftover = leftoverWords.join(' ');

  let productName: string | null = null;
  let category: string | null = null;
  if (type === 'sale' || type === 'purchase') {
    productName = leftover || null;
  } else if (type === 'expense') {
    category = leftover || EXPENSE_WORDS.find((w) => original.includes(w)) || 'مصاريف عامة';
  }

  // --- reconcile money --------------------------------------------------------------
  if (total === null && unitPrice !== null && quantity !== null) {
    total = unitPrice * quantity;
  }
  if (total === null && paid !== null && remaining !== null) total = paid + remaining;
  if (total === null && paid !== null && (type === 'sale' || type === 'purchase')) total = paid;
  if (unitPrice === null && total !== null && quantity) unitPrice = total / quantity;

  if (type === 'sale' || type === 'purchase') {
    if (paid === null && remaining !== null && total !== null) paid = Math.max(0, total - remaining);
    if (paid === null) paid = total; // default: settled in cash unless debt was mentioned
    if (remaining === null && total !== null && paid !== null) remaining = Math.max(0, total - paid);
  } else {
    paid = total;
    remaining = 0;
  }

  // --- catalog matching ----------------------------------------------------------------
  const products = catalog.products ?? [];
  const parties = catalog.parties ?? [];
  let matchedProductId: string | null = null;
  const productSuggestions: { id: string; name: string; score: number }[] = [];
  if (productName) {
    for (const p of products) {
      const score = scoreMatch(productName, p.name);
      if (score >= 0.45) productSuggestions.push({ id: p.id, name: p.name, score });
    }
    productSuggestions.sort((a, b) => b.score - a.score);
    if (productSuggestions[0] && productSuggestions[0].score >= 0.8) {
      matchedProductId = productSuggestions[0].id;
      const matched = products.find((p) => p.id === matchedProductId);
      if (matched && !unit) unit = matched.unit ?? unit;
    } else if (products.length > 0) {
      warnings.push(`المنتج «${productName}» غير موجود في المخزون — سيتم إنشاؤه عند الحفظ`);
    }
  }

  let matchedPartyId: string | null = null;
  if (partyName) {
    let best = 0;
    for (const party of parties) {
      const score = scoreMatch(partyName, party.name);
      if (score > best) {
        best = score;
        if (score >= 0.8) matchedPartyId = party.id;
      }
    }
    if (!matchedPartyId && parties.length > 0) {
      warnings.push(`«${partyName}» غير موجود في دفترك — سيتم إضافته عند الحفظ`);
    }
  }

  if (total === null) warnings.push('لم أتعرّف على المبلغ — أدخله يدويًا قبل الحفظ');
  if ((type === 'sale' || type === 'purchase') && !productName) {
    warnings.push('لم أتعرّف على المنتج — حدّده قبل الحفظ');
  }
  if ((type === 'payment_in' || type === 'payment_out') && !partyName) {
    warnings.push('لم أتعرّف على الطرف الآخر — حدّده قبل الحفظ');
  }

  let confidence = 0.25;
  if (total !== null) confidence += 0.3;
  if (productName || category) confidence += 0.2;
  if (partyName) confidence += 0.15;
  if (quantity !== null) confidence += 0.1;
  if (warnings.some((w) => w.includes('افترضت'))) confidence -= 0.2;
  confidence = Math.max(0.05, Math.min(0.99, confidence));

  return {
    type,
    total,
    paid,
    remaining,
    quantity,
    unit,
    unitPrice,
    productName,
    matchedProductId,
    productSuggestions: productSuggestions.slice(0, 3),
    partyName,
    partyKind,
    matchedPartyId,
    category,
    currency,
    date,
    confidence: Math.round(confidence * 100) / 100,
    warnings,
    rawText,
  };
}
