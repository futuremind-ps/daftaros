import { useState, type FormEvent } from 'react';
import { api, downloadCsv, fmtDate, fmtMoney, fmtNum, TX_LABELS, type Row } from './api';
import {
  Badge, Empty, ErrorState, Field, Modal, Pagination, Spinner, useAsync, type PageProps,
} from './components';

const STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'red' }> = {
  paid: { label: 'مدفوعة', tone: 'green' },
  partial: { label: 'مدفوعة جزئيًا', tone: 'amber' },
  unpaid: { label: 'غير مدفوعة', tone: 'red' },
};

// --------------------------------------------------------------- invoices
export function InvoicesPage({ business, navigate }: PageProps) {
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useAsync<any>(
    () => api(`/api/invoices?q=${encodeURIComponent(q)}&status=${status}&page=${page}&limit=20`),
    [q, status, page],
  );
  const sym = business.currency_symbol;
  return (
    <>
      <div className="page-head">
        <div><h1>الفواتير</h1><p>فواتير البيع والشراء مرقّمة تلقائيًا وجاهزة للطباعة.</p></div>
      </div>
      <div className="search-row">
        <input placeholder="ابحث برقم الفاتورة أو الاسم…" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} style={{ flex: '0 1 190px' }}>
          <option value="">كل الحالات</option>
          <option value="paid">مدفوعة</option>
          <option value="partial">مدفوعة جزئيًا</option>
          <option value="unpaid">غير مدفوعة</option>
        </select>
      </div>
      {loading ? <Spinner /> : error ? <ErrorState message={error} retry={reload} /> :
        data.items.length === 0 ? <Empty title="لا فواتير بعد" hint="تُنشأ الفاتورة تلقائيًا مع كل عملية بيع أو شراء." /> : (
          <>
            <div className="table-wrap"><table>
              <thead><tr><th>الرقم</th><th>التاريخ</th><th>النوع</th><th>الطرف</th><th>المبلغ</th><th>المدفوع</th><th>الحالة</th><th></th></tr></thead>
              <tbody>
                {data.items.map((inv: Row) => (
                  <tr key={inv.id}>
                    <td dir="ltr" style={{ textAlign: 'end' }}><strong>{inv.number}</strong></td>
                    <td>{fmtDate(inv.date)}</td>
                    <td>{inv.kind === 'sale' ? 'بيع' : 'شراء'}</td>
                    <td>{inv.party_name ?? 'نقدي'}</td>
                    <td>{fmtMoney(inv.total_minor, sym)}</td>
                    <td>{fmtMoney(inv.paid_minor, sym)}</td>
                    <td><Badge tone={STATUS[inv.status].tone}>{STATUS[inv.status].label}</Badge></td>
                    <td><button className="btn btn-ghost btn-sm" onClick={() => navigate(`#/invoices/${inv.id}`)}>عرض / طباعة</button></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <Pagination page={page} total={data.total} limit={20} onPage={setPage} />
          </>
        )}
    </>
  );
}

export function InvoiceDetailPage({ business, navigate, id }: PageProps & { id: string }) {
  const { data, error, loading, reload } = useAsync<any>(() => api(`/api/invoices/${id}`), [id]);
  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState message={error ?? 'لا بيانات'} retry={reload} />;
  const inv = data.item;
  const sym = business.currency_symbol;
  const remaining = inv.total_minor - inv.paid_minor;
  return (
    <>
      <div className="page-head no-print">
        <div><h1>فاتورة {inv.number}</h1></div>
        <div className="form-actions" style={{ margin: 0 }}>
          <button className="btn btn-ghost" onClick={() => navigate('#/invoices')}>رجوع</button>
          <button className="btn" onClick={() => window.print()}>طباعة</button>
        </div>
      </div>
      <div className="invoice-sheet">
        <div className="invoice-head">
          <div>
            <h2 style={{ margin: 0 }}>{inv.business.name}</h2>
            {inv.business.address && <div className="muted">{inv.business.address}</div>}
            {inv.business.phone && <div className="muted" dir="ltr" style={{ textAlign: 'end' }}>{inv.business.phone}</div>}
          </div>
          <div>
            <div><strong>{inv.kind === 'sale' ? 'فاتورة بيع' : 'فاتورة شراء'}</strong> <span dir="ltr">{inv.number}</span></div>
            <div className="muted">التاريخ: {fmtDate(inv.date)}</div>
            <div className="muted">الطرف: {inv.party_name ?? 'نقدي'}{inv.party_phone ? ` · ${inv.party_phone}` : ''}</div>
          </div>
        </div>
        <table style={{ minWidth: 0 }}>
          <thead><tr><th>الصنف</th><th>الكمية</th><th>سعر الوحدة</th><th>المجموع</th></tr></thead>
          <tbody>
            {(inv.transaction?.items ?? []).map((item: Row) => (
              <tr key={item.id}>
                <td>{item.name}</td>
                <td>{fmtNum(item.quantity)} {item.unit ?? ''}</td>
                <td>{fmtMoney(item.unit_price_minor, sym)}</td>
                <td>{fmtMoney(item.line_total_minor, sym)}</td>
              </tr>
            ))}
            {(inv.transaction?.items ?? []).length === 0 && (
              <tr><td colSpan={4}>عملية بدون أصناف مفصّلة</td></tr>
            )}
          </tbody>
        </table>
        <div className="invoice-totals">
          <div><span>الإجمالي</span><span>{fmtMoney(inv.total_minor, sym)}</span></div>
          <div><span>المدفوع</span><span>{fmtMoney(inv.paid_minor, sym)}</span></div>
          <div className="grand"><span>المتبقي</span><span>{fmtMoney(remaining, sym)}</span></div>
        </div>
        <p className="muted" style={{ marginTop: '2rem' }}>شكرًا لتعاملكم معنا — دفتر · DaftarOS</p>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ debts
export function DebtsPage({ business, notify }: PageProps) {
  const [paying, setPaying] = useState<Row | null>(null);
  const { data, error, loading, reload } = useAsync<any>(() => api('/api/debts'));
  const sym = business.currency_symbol;

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!paying) return;
    const form = new FormData(e.currentTarget);
    try {
      await api(`/api/transactions/${paying.id}/payments`, {
        method: 'POST',
        body: JSON.stringify({ amount: Number(form.get('amount')), method: form.get('method') }),
      });
      notify('تم تسجيل السداد');
      setPaying(null);
      reload();
    } catch (err) { notify((err as Error).message, 'err'); }
  };

  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState message={error ?? 'لا بيانات'} retry={reload} />;
  return (
    <>
      <div className="page-head">
        <div><h1>الديون</h1><p>كل دين مفتوح في مكان واحد — سدّد كليًا أو على دفعات.</p></div>
      </div>
      <div className="grid grid-kpi" style={{ marginBottom: '1rem' }}>
        <div className="card"><div className="kpi-label">لنا عند الزبائن</div><div className="kpi-value amber">{fmtMoney(data.receivables_minor, sym)}</div></div>
        <div className="card"><div className="kpi-label">علينا للموردين</div><div className="kpi-value red">{fmtMoney(data.payables_minor, sym)}</div></div>
      </div>
      {data.items.length === 0 ? <Empty title="لا ديون مفتوحة" hint="كل الحسابات مسددة. أحسنت!" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>التاريخ</th><th>النوع</th><th>الطرف</th><th>الفاتورة</th><th>المبلغ</th><th>المدفوع</th><th>المتبقي</th><th></th></tr></thead>
          <tbody>
            {data.items.map((t: Row) => (
              <tr key={t.id}>
                <td>{fmtDate(t.date)}</td>
                <td><Badge tone={t.type === 'sale' ? 'amber' : 'red'}>{t.type === 'sale' ? 'لنا' : 'علينا'}</Badge></td>
                <td>{t.party_name ?? '—'}{t.party_phone && <div className="muted" style={{ fontSize: '0.82rem' }}>{t.party_phone}</div>}</td>
                <td>{t.invoice_number ?? '—'}</td>
                <td>{fmtMoney(t.total_minor, sym)}</td>
                <td>{fmtMoney(t.paid_minor, sym)}</td>
                <td className="amber"><strong>{fmtMoney(t.remaining_minor, sym)}</strong></td>
                <td><button className="btn btn-sm" onClick={() => setPaying(t)}>سداد</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      {paying && (
        <Modal title={`سداد دين ${paying.party_name ?? ''}`} onClose={() => setPaying(null)}>
          <form onSubmit={submit}>
            <p className="muted">المتبقي: <strong className="amber">{fmtMoney(paying.remaining_minor, sym)}</strong></p>
            <Field label={`مبلغ السداد (${sym})`}>
              <input name="amount" type="number" step="any" min="0" max={paying.remaining_minor / 100} required defaultValue={paying.remaining_minor / 100} />
            </Field>
            <Field label="طريقة الدفع">
              <select name="method">
                <option value="cash">نقدًا</option>
                <option value="transfer">تحويل</option>
                <option value="card">بطاقة</option>
                <option value="check">شيك</option>
              </select>
            </Field>
            <div className="form-actions"><button className="btn" type="submit">تسجيل السداد</button></div>
          </form>
        </Modal>
      )}
    </>
  );
}

// ---------------------------------------------------------------- reports
export function ReportsPage({ business, notify }: PageProps) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(`${todayStr.slice(0, 8)}01`);
  const [to, setTo] = useState(todayStr);
  const { data, error, loading, reload } = useAsync<any>(
    () => api(`/api/reports/summary?from=${from}&to=${to}`),
    [from, to],
  );
  const sym = business.currency_symbol;
  const exportCsv = async () => {
    try { await downloadCsv(from, to); notify('تم تنزيل التقرير'); }
    catch (err) { notify((err as Error).message, 'err'); }
  };
  return (
    <>
      <div className="page-head">
        <div><h1>التقارير</h1><p>ملخص الفترة، الربح التقديري، والمصاريف حسب البند.</p></div>
        <button className="btn btn-amber" onClick={() => void exportCsv()}>تصدير CSV</button>
      </div>
      <div className="search-row">
        <Field label="من"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="إلى"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {loading ? <Spinner /> : error || !data ? <ErrorState message={error ?? 'لا بيانات'} retry={reload} /> : (
        <>
          <div className="grid grid-kpi">
            <div className="card"><div className="kpi-label">إيرادات البيع</div><div className="kpi-value accent">{fmtMoney(data.profit.revenue_minor, sym)}</div></div>
            <div className="card"><div className="kpi-label">تكلفة البضاعة المباعة</div><div className="kpi-value">{fmtMoney(data.profit.cost_minor, sym)}</div></div>
            <div className="card"><div className="kpi-label">الربح الإجمالي التقديري</div><div className="kpi-value amber">{fmtMoney(data.profit.revenue_minor - data.profit.cost_minor, sym)}</div></div>
          </div>
          <div className="grid grid-2" style={{ marginTop: '1rem' }}>
            <div className="card">
              <h3>العمليات حسب النوع</h3>
              <table style={{ minWidth: 0 }}><thead><tr><th>النوع</th><th>العدد</th><th>المبلغ</th><th>المدفوع</th></tr></thead>
                <tbody>{data.byType.map((row: Row) => (
                  <tr key={row.type}><td>{TX_LABELS[row.type]}</td><td>{fmtNum(row.count)}</td>
                    <td>{fmtMoney(row.total_minor, sym)}</td><td>{fmtMoney(row.paid_minor, sym)}</td></tr>
                ))}</tbody></table>
            </div>
            <div className="card">
              <h3>المصاريف حسب البند</h3>
              {data.expensesByCategory.length === 0 ? <p className="muted">لا مصاريف في الفترة.</p> : (
                <table style={{ minWidth: 0 }}><tbody>
                  {data.expensesByCategory.map((row: Row) => (
                    <tr key={row.category}><td>{row.category}</td><td className="red">{fmtMoney(row.total_minor, sym)}</td></tr>
                  ))}
                </tbody></table>
              )}
              <h3 style={{ marginTop: '1.2rem' }}>أفضل الزبائن</h3>
              {data.topCustomers.length === 0 ? <p className="muted">لا مبيعات بأسماء في الفترة.</p> : (
                <table style={{ minWidth: 0 }}><tbody>
                  {data.topCustomers.map((row: Row) => (
                    <tr key={row.name}><td>{row.name}</td><td>{fmtNum(row.count)} عملية</td><td className="accent">{fmtMoney(row.total_minor, sym)}</td></tr>
                  ))}
                </tbody></table>
              )}
            </div>
          </div>
        </>
      )}
    </>
  );
}

// --------------------------------------------------------------- settings
export function SettingsPage({ business, notify }: PageProps) {
  const [saving, setSaving] = useState(false);
  const { data: auditData } = useAsync<any>(() => api('/api/audit?limit=15'));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setSaving(true);
    try {
      await api('/api/business', {
        method: 'PUT',
        body: JSON.stringify({
          name: form.get('name'), currency: form.get('currency'),
          currency_symbol: form.get('currency_symbol'), phone: form.get('phone') || null,
          address: form.get('address') || null, tax_rate: Number(form.get('tax_rate') || 0),
          invoice_prefix: form.get('invoice_prefix'),
        }),
      });
      notify('تم حفظ الإعدادات — حدّث الصفحة لرؤية الاسم الجديد');
    } catch (err) { notify((err as Error).message, 'err'); }
    finally { setSaving(false); }
  };

  return (
    <>
      <div className="page-head">
        <div><h1>الإعدادات</h1><p>بيانات محلك والعملة وبادئة أرقام الفواتير.</p></div>
      </div>
      <div className="grid grid-2">
        <div className="card">
          <h3>بيانات المحل</h3>
          <form onSubmit={submit}>
            <Field label="اسم المحل"><input name="name" required defaultValue={business.name} /></Field>
            <div className="form-grid">
              <Field label="العملة"><input name="currency" defaultValue={business.currency} /></Field>
              <Field label="رمز العملة"><input name="currency_symbol" defaultValue={business.currency_symbol} /></Field>
              <Field label="الهاتف"><input name="phone" defaultValue={business.phone ?? ''} /></Field>
              <Field label="بادئة الفواتير"><input name="invoice_prefix" defaultValue={business.invoice_prefix} /></Field>
            </div>
            <Field label="العنوان"><input name="address" defaultValue={business.address ?? ''} /></Field>
            <Field label="نسبة الضريبة ٪" hint="تُحفظ للاستخدام المستقبلي في الفواتير">
              <input name="tax_rate" type="number" step="any" min="0" defaultValue={business.tax_rate} />
            </Field>
            <div className="form-actions"><button className="btn" type="submit" disabled={saving}>حفظ</button></div>
          </form>
        </div>
        <div className="card">
          <h3>سجل النشاط</h3>
          {!auditData ? <Spinner /> : auditData.items.length === 0 ? <p className="muted">لا نشاط مسجل بعد.</p> : (
            <table style={{ minWidth: 0 }}><tbody>
              {auditData.items.map((row: Row) => (
                <tr key={row.id}>
                  <td dir="ltr" style={{ textAlign: 'end', fontSize: '0.85rem' }}>{row.action}</td>
                  <td className="muted">{new Date(row.created_at).toLocaleString('ar-EG')}</td>
                </tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
    </>
  );
}
