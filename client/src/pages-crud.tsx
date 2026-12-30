import { useState, type FormEvent } from 'react';
import { api, fmtDate, fmtMoney, fmtNum, TX_LABELS, type Row } from './api';
import {
  Badge, Empty, ErrorState, Field, Modal, Pagination, Spinner, useAsync, type PageProps,
} from './components';

// --------------------------------------------------------------- products
export function ProductsPage({ business, notify }: PageProps) {
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useAsync<any>(
    () => api(`/api/products?q=${encodeURIComponent(q)}&page=${page}&limit=20`),
    [q, page],
  );
  const sym = business.currency_symbol;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = {
      name: form.get('name'), sku: form.get('sku') || null, unit: form.get('unit'),
      cost: Number(form.get('cost')), price: Number(form.get('price')),
      stock: Number(form.get('stock')), low_stock_threshold: Number(form.get('low')),
      category: form.get('category') || null,
    };
    try {
      if (editing) await api(`/api/products/${editing.id}`, { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/products', { method: 'POST', body: JSON.stringify(body) });
      notify(editing ? 'تم تحديث المنتج' : 'تمت إضافة المنتج');
      setEditing(null); setCreating(false); reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  const remove = async (item: Row) => {
    if (!window.confirm(`حذف «${item.name}» من المخزون؟`)) return;
    try {
      await api(`/api/products/${item.id}`, { method: 'DELETE' });
      notify('تم حذف المنتج'); reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  const form = (item: Row | null) => (
    <form onSubmit={submit}>
      <div className="form-grid">
        <Field label="اسم المنتج"><input name="name" required defaultValue={item?.name ?? ''} /></Field>
        <Field label="الرمز SKU"><input name="sku" defaultValue={item?.sku ?? ''} /></Field>
        <Field label="الوحدة"><input name="unit" required defaultValue={item?.unit ?? 'حبة'} /></Field>
        <Field label="الفئة"><input name="category" defaultValue={item?.category ?? ''} /></Field>
        <Field label={`التكلفة (${sym})`}><input name="cost" type="number" step="any" min="0" required defaultValue={item ? item.cost_minor / 100 : ''} /></Field>
        <Field label={`سعر البيع (${sym})`}><input name="price" type="number" step="any" min="0" required defaultValue={item ? item.price_minor / 100 : ''} /></Field>
        <Field label="المخزون الحالي"><input name="stock" type="number" step="any" required defaultValue={item?.stock ?? 0} /></Field>
        <Field label="تنبيه عند أقل من"><input name="low" type="number" step="any" required defaultValue={item?.low_stock_threshold ?? 5} /></Field>
      </div>
      <div className="form-actions"><button className="btn" type="submit">حفظ</button></div>
    </form>
  );

  return (
    <>
      <div className="page-head">
        <div><h1>المخزون</h1><p>منتجاتك وكمياتها وأسعارها — تُحدَّث تلقائيًا مع كل بيع وشراء.</p></div>
        <button className="btn" onClick={() => setCreating(true)}>＋ منتج جديد</button>
      </div>
      <div className="search-row">
        <input placeholder="ابحث بالاسم أو الرمز أو الفئة…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error} retry={reload} /> :
        data.items.length === 0 ? <Empty title="لا منتجات بعد" hint="أضف أول منتج، أو سجّل عملية شراء وسيُنشأ تلقائيًا." /> : (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>المنتج</th><th>الفئة</th><th>التكلفة</th><th>السعر</th><th>المخزون</th><th></th></tr></thead>
              <tbody>
                {data.items.map((p: Row) => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong>{p.sku && <div className="muted" style={{ fontSize: '0.82rem' }}>{p.sku}</div>}</td>
                    <td>{p.category ?? '—'}</td>
                    <td>{fmtMoney(p.cost_minor, sym)}</td>
                    <td className="accent">{fmtMoney(p.price_minor, sym)}</td>
                    <td>
                      {fmtNum(p.stock)} {p.unit}{' '}
                      {p.stock <= p.low_stock_threshold && <Badge tone="amber">منخفض</Badge>}
                    </td>
                    <td><div className="row-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)}>تعديل</button>
                      <button className="btn btn-danger btn-sm" onClick={() => void remove(p)}>حذف</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <Pagination page={page} total={data.total} limit={20} onPage={setPage} />
          </>
        )}
      {creating && <Modal title="منتج جديد" onClose={() => setCreating(false)}>{form(null)}</Modal>}
      {editing && <Modal title={`تعديل ${editing.name}`} onClose={() => setEditing(null)}>{form(editing)}</Modal>}
    </>
  );
}

// ---------------------------------------------------------------- parties
export function PartiesPage({ business, notify, kind }: PageProps & { kind: 'customer' | 'supplier' }) {
  const isCustomer = kind === 'customer';
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<Row | null>(null);
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useAsync<any>(
    () => api(`/api/parties?kind=${kind}&q=${encodeURIComponent(q)}&page=${page}&limit=20`),
    [q, page, kind],
  );
  const sym = business.currency_symbol;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const body = { kind, name: form.get('name'), phone: form.get('phone') || null, notes: form.get('notes') || null };
    try {
      if (editing) await api(`/api/parties/${editing.id}`, { method: 'PUT', body: JSON.stringify(body) });
      else await api('/api/parties', { method: 'POST', body: JSON.stringify(body) });
      notify('تم الحفظ'); setEditing(null); setCreating(false); reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  const remove = async (item: Row) => {
    if (!window.confirm(`حذف «${item.name}»؟`)) return;
    try {
      await api(`/api/parties/${item.id}`, { method: 'DELETE' });
      notify('تم الحذف'); reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  const form = (item: Row | null) => (
    <form onSubmit={submit}>
      <Field label="الاسم"><input name="name" required defaultValue={item?.name ?? ''} /></Field>
      <Field label="الهاتف"><input name="phone" defaultValue={item?.phone ?? ''} /></Field>
      <Field label="ملاحظات"><textarea name="notes" rows={2} defaultValue={item?.notes ?? ''} /></Field>
      <div className="form-actions"><button className="btn" type="submit">حفظ</button></div>
    </form>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{isCustomer ? 'الزبائن' : 'الموردون'}</h1>
          <p>{isCustomer ? 'أرصدة الزبائن: الموجب يعني دينًا لنا عندهم.' : 'أرصدة الموردين: السالب يعني دينًا علينا لهم.'}</p>
        </div>
        <button className="btn" onClick={() => setCreating(true)}>＋ {isCustomer ? 'زبون جديد' : 'مورد جديد'}</button>
      </div>
      <div className="search-row">
        <input placeholder="ابحث بالاسم أو الهاتف…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error} retry={reload} /> :
        data.items.length === 0 ? <Empty title={`لا ${isCustomer ? 'زبائن' : 'موردين'} بعد`} hint="سيظهرون هنا تلقائيًا عند تسجيل عمليات بأسمائهم." /> : (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>الاسم</th><th>الهاتف</th><th>الرصيد</th><th>الحالة</th><th></th></tr></thead>
              <tbody>
                {data.items.map((p: Row) => (
                  <tr key={p.id}>
                    <td><strong>{p.name}</strong>{p.notes && <div className="muted" style={{ fontSize: '0.82rem' }}>{p.notes}</div>}</td>
                    <td dir="ltr" style={{ textAlign: 'end' }}>{p.phone ?? '—'}</td>
                    <td className={p.balance_minor > 0 ? 'amber' : p.balance_minor < 0 ? 'red' : 'muted'}>
                      {fmtMoney(Math.abs(p.balance_minor), sym)}
                    </td>
                    <td>
                      {p.balance_minor > 0 ? <Badge tone="amber">لنا عنده</Badge>
                        : p.balance_minor < 0 ? <Badge tone="red">علينا له</Badge>
                        : <Badge tone="green">مسدد</Badge>}
                    </td>
                    <td><div className="row-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => setEditing(p)}>تعديل</button>
                      <button className="btn btn-danger btn-sm" onClick={() => void remove(p)}>حذف</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <Pagination page={page} total={data.total} limit={20} onPage={setPage} />
          </>
        )}
      {creating && <Modal title={isCustomer ? 'زبون جديد' : 'مورد جديد'} onClose={() => setCreating(false)}>{form(null)}</Modal>}
      {editing && <Modal title={`تعديل ${editing.name}`} onClose={() => setEditing(null)}>{form(editing)}</Modal>}
    </>
  );
}

// ------------------------------------------------------------ transactions
export function TransactionsPage({ business, notify }: PageProps) {
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [detail, setDetail] = useState<Row | null>(null);
  const { data, error, loading, reload } = useAsync<any>(
    () => api(`/api/transactions?type=${type}&q=${encodeURIComponent(q)}&page=${page}&limit=20`),
    [type, q, page],
  );
  const sym = business.currency_symbol;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const txType = String(form.get('type'));
    const total = Number(form.get('total'));
    const body: Row = {
      type: txType,
      partyName: form.get('partyName') || null,
      total,
      paid: form.get('paid') === '' ? undefined : Number(form.get('paid')),
      category: form.get('category') || null,
      note: form.get('note') || null,
      date: form.get('date') || undefined,
    };
    const productName = String(form.get('productName') ?? '').trim();
    if ((txType === 'sale' || txType === 'purchase') && productName) {
      const qty = Number(form.get('quantity') || 1);
      body.items = [{
        name: productName, unit: form.get('unit') || null,
        quantity: qty, unitPrice: qty > 0 ? total / qty : total,
      }];
    }
    try {
      await api('/api/transactions', { method: 'POST', body: JSON.stringify(body) });
      notify('تم تسجيل العملية'); setCreating(false); reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  const remove = async (item: Row) => {
    if (!window.confirm('حذف هذه العملية؟ سيتم عكس أثرها على المخزون والأرصدة.')) return;
    try {
      await api(`/api/transactions/${item.id}`, { method: 'DELETE' });
      notify('تم حذف العملية وعكس أثرها'); reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  const showDetail = async (item: Row) => {
    try {
      const { item: full } = await api(`/api/transactions/${item.id}`);
      setDetail(full);
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  return (
    <>
      <div className="page-head">
        <div><h1>العمليات</h1><p>كل ما دخل دفترك: بيع وشراء وقبض ودفع ومصاريف.</p></div>
        <button className="btn" onClick={() => setCreating(true)}>＋ عملية يدوية</button>
      </div>
      <div className="search-row">
        <input placeholder="ابحث باسم أو ملاحظة أو نص العملية…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} style={{ flex: '0 1 180px' }}>
          <option value="">كل الأنواع</option>
          <option value="sale">بيع</option><option value="purchase">شراء</option>
          <option value="expense">مصروف</option><option value="payment_in">قبض</option>
          <option value="payment_out">دفع</option>
        </select>
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error} retry={reload} /> :
        data.items.length === 0 ? <Empty title="لا عمليات مطابقة" /> : (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>التاريخ</th><th>النوع</th><th>الطرف / البند</th><th>الفاتورة</th><th>المبلغ</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
              <tbody>
                {data.items.map((t: Row) => (
                  <tr key={t.id}>
                    <td>{fmtDate(t.date)}</td>
                    <td><Badge tone={t.type === 'sale' ? 'green' : t.type === 'expense' ? 'red' : 'blue'}>{TX_LABELS[t.type]}</Badge></td>
                    <td>{t.party_name ?? t.category ?? '—'}{t.raw_text && <div className="muted" style={{ fontSize: '0.82rem' }}>«{t.raw_text}»</div>}</td>
                    <td>{t.invoice_number ?? '—'}</td>
                    <td>{fmtMoney(t.total_minor, sym)}</td>
                    <td>{fmtMoney(t.paid_minor, sym)}</td>
                    <td className={t.total_minor > t.paid_minor ? 'amber' : 'muted'}>{fmtMoney(t.total_minor - t.paid_minor, sym)}</td>
                    <td><div className="row-actions">
                      <button className="btn btn-ghost btn-sm" onClick={() => void showDetail(t)}>التفاصيل</button>
                      <button className="btn btn-danger btn-sm" onClick={() => void remove(t)}>حذف</button>
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <Pagination page={page} total={data.total} limit={20} onPage={setPage} />
          </>
        )}

      {creating && (
        <Modal title="عملية يدوية" onClose={() => setCreating(false)}>
          <form onSubmit={submit}>
            <div className="form-grid">
              <Field label="النوع">
                <select name="type" required>
                  <option value="sale">بيع</option><option value="purchase">شراء</option>
                  <option value="expense">مصروف</option><option value="payment_in">قبض من زبون</option>
                  <option value="payment_out">دفع لمورد</option>
                </select>
              </Field>
              <Field label="التاريخ"><input name="date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} /></Field>
              <Field label="اسم الزبون / المورد"><input name="partyName" placeholder="اتركه فارغًا للنقدي" /></Field>
              <Field label="بند المصروف"><input name="category" placeholder="للمصاريف فقط" /></Field>
              <Field label="المنتج"><input name="productName" placeholder="للببيع والشراء" /></Field>
              <div className="form-grid">
                <Field label="الكمية"><input name="quantity" type="number" step="any" defaultValue={1} /></Field>
                <Field label="الوحدة"><input name="unit" placeholder="كيلو / علبة…" /></Field>
              </div>
              <Field label={`المبلغ الكلي (${sym})`}><input name="total" type="number" step="any" min="0" required /></Field>
              <Field label={`المدفوع الآن (${sym})`} hint="اتركه فارغًا إذا دُفع كاملًا"><input name="paid" type="number" step="any" min="0" /></Field>
            </div>
            <Field label="ملاحظة"><input name="note" /></Field>
            <div className="form-actions"><button className="btn" type="submit">تسجيل</button></div>
          </form>
        </Modal>
      )}

      {detail && (
        <Modal title={`${TX_LABELS[detail.type]} — ${fmtDate(detail.date)}`} onClose={() => setDetail(null)}>
          <p>{detail.party_name && <>الطرف: <strong>{detail.party_name}</strong><br /></>}
            المبلغ: <strong>{fmtMoney(detail.total_minor, sym)}</strong> · المدفوع: {fmtMoney(detail.paid_minor, sym)}
            {detail.invoice_number && <> · الفاتورة: {detail.invoice_number}</>}
          </p>
          {detail.raw_text && <p className="muted">«{detail.raw_text}»</p>}
          {detail.items?.length > 0 && (
            <table style={{ minWidth: 0 }}><thead><tr><th>الصنف</th><th>الكمية</th><th>السعر</th><th>المجموع</th></tr></thead>
              <tbody>{detail.items.map((item: Row) => (
                <tr key={item.id}><td>{item.name}</td><td>{fmtNum(item.quantity)} {item.unit ?? ''}</td>
                  <td>{fmtMoney(item.unit_price_minor, sym)}</td><td>{fmtMoney(item.line_total_minor, sym)}</td></tr>
              ))}</tbody></table>
          )}
          {detail.payments?.length > 0 && (
            <>
              <h4>الدفعات</h4>
              <ul>{detail.payments.map((p: Row) => (
                <li key={p.id}>{fmtDate(p.date)} — {fmtMoney(p.amount_minor, sym)} ({p.method === 'cash' ? 'نقدًا' : p.method})</li>
              ))}</ul>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
