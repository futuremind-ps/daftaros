import { useEffect, useState } from 'react';
import {
  api, fmtDate, fmtMoney, fmtNum, getQueue, queueEntry, removeQueued, syncQueue,
  TX_LABELS, type Row,
} from './api';
import { Badge, Empty, ErrorState, Field, Spinner, useAsync, type PageProps } from './components';

export function DashboardPage({ business, navigate }: PageProps) {
  const { data, error, loading, reload } = useAsync<any>(() => api('/api/dashboard'));
  if (loading) return <Spinner />;
  if (error || !data) return <ErrorState message={error ?? 'لا بيانات'} retry={reload} />;
  const sym = business.currency_symbol;
  const k = data.kpis;
  const maxSales = Math.max(1, ...data.series.map((s: Row) => s.sales_minor));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>لوحة {business.name}</h1>
          <p>نظرة سريعة على محلك اليوم — مبيعات، ديون، ومخزون.</p>
        </div>
        <button className="btn" onClick={() => navigate('#/quick')}>＋ إدخال سريع باللهجة</button>
      </div>

      <div className="grid grid-kpi">
        <div className="card"><div className="kpi-label">مبيعات اليوم</div><div className="kpi-value accent">{fmtMoney(k.sales_today_minor, sym)}</div><div className="kpi-sub">مبيعات الشهر: {fmtMoney(k.sales_month_minor, sym)}</div></div>
        <div className="card"><div className="kpi-label">ديون لنا عند الزبائن</div><div className="kpi-value amber">{fmtMoney(k.receivables_minor, sym)}</div><div className="kpi-sub">{fmtNum(data.counts.openDebts)} دين مفتوح</div></div>
        <div className="card"><div className="kpi-label">ديون علينا للموردين</div><div className="kpi-value red">{fmtMoney(k.payables_minor, sym)}</div><div className="kpi-sub">مصاريف الشهر: {fmtMoney(k.expenses_month_minor, sym)}</div></div>
        <div className="card"><div className="kpi-label">حركة النقد هذا الشهر</div><div className="kpi-value">{fmtMoney(k.cash_in_month_minor - k.cash_out_month_minor, sym)}</div><div className="kpi-sub">داخل {fmtMoney(k.cash_in_month_minor, sym)} · خارج {fmtMoney(k.cash_out_month_minor, sym)}</div></div>
      </div>

      <div className="grid grid-2" style={{ marginTop: '1rem' }}>
        <div className="card">
          <h3>المبيعات — آخر 14 يومًا</h3>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 160, marginTop: '1rem' }} dir="ltr">
            {data.series.map((s: Row) => (
              <div key={s.date} style={{ flex: 1, textAlign: 'center' }} title={`${s.date}: ${fmtMoney(s.sales_minor, sym)}`}>
                <div style={{
                  height: `${Math.max(3, (s.sales_minor / maxSales) * 128)}px`,
                  background: 'linear-gradient(180deg, var(--accent), rgba(46,230,168,.35))',
                  borderRadius: '6px 6px 2px 2px',
                }} />
                <div style={{ fontSize: 10, color: 'var(--muted)', marginTop: 4 }}>{s.date.slice(8)}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h3>الأكثر مبيعًا</h3>
          {data.topProducts.length === 0 ? <p className="muted">لا مبيعات بعد.</p> : (
            <table style={{ minWidth: 0 }}><tbody>
              {data.topProducts.map((p: Row) => (
                <tr key={p.name}><td>{p.name}</td><td>{fmtNum(p.quantity)}</td><td className="accent">{fmtMoney(p.revenue_minor, sym)}</td></tr>
              ))}
            </tbody></table>
          )}
          <h3 style={{ marginTop: '1.2rem' }}>مخزون منخفض</h3>
          {data.lowStock.length === 0 ? <p className="muted">المخزون بخير، لا تنبيهات.</p> : (
            <div className="chips">
              {data.lowStock.map((p: Row) => (
                <span key={p.id} className="chip" onClick={() => navigate('#/products')}>
                  {p.name}: {fmtNum(p.stock)} {p.unit}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: '1rem' }}>
        <h3>آخر العمليات</h3>
        {data.recent.length === 0 ? <Empty title="لا عمليات بعد" hint="ابدأ بأول إدخال سريع بلهجتك." /> : (
          <div className="table-wrap" style={{ border: 0 }}>
            <table><thead><tr><th>التاريخ</th><th>النوع</th><th>الطرف</th><th>المبلغ</th><th>المدفوع</th><th>المتبقي</th></tr></thead>
              <tbody>
                {data.recent.map((t: Row) => (
                  <tr key={t.id}>
                    <td>{fmtDate(t.date)}</td>
                    <td><Badge tone={t.type === 'sale' ? 'green' : t.type === 'expense' ? 'red' : 'blue'}>{TX_LABELS[t.type]}</Badge></td>
                    <td>{t.party_name ?? t.category ?? '—'}</td>
                    <td>{fmtMoney(t.total_minor, sym)}</td>
                    <td>{fmtMoney(t.paid_minor, sym)}</td>
                    <td className={t.total_minor > t.paid_minor ? 'amber' : 'muted'}>{fmtMoney(t.total_minor - t.paid_minor, sym)}</td>
                  </tr>
                ))}
              </tbody></table>
          </div>
        )}
      </div>
    </>
  );
}

const EXAMPLES = [
  'بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥',
  'اشتريت 10 علب زيت بـ300 شيكل من شركة النور',
  'قبضت 100 شيكل من أبو أحمد',
  'دفعت إيجار المحل 800 شيكل',
  'بعت كرتونة حليب لسارة بـ60، بقي 60',
  'شريت ٢٠ كيس طحين بـ٤٠٠ من مطحنة السلام',
];

export function QuickPage({ business, notify, navigate }: PageProps) {
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState(getQueue());
  const sym = business.currency_symbol;

  useEffect(() => {
    const refresh = () => setQueue(getQueue());
    window.addEventListener('daftaros-queue-changed', refresh);
    return () => window.removeEventListener('daftaros-queue-changed', refresh);
  }, []);

  const doParse = async (value: string) => {
    if (!value.trim()) return;
    setBusy(true);
    try {
      const { parsed: result } = await api('/api/quick/parse', {
        method: 'POST', body: JSON.stringify({ text: value }),
      });
      setParsed(result);
    } catch (err) {
      queueEntry(value);
      setText('');
      notify('لا يوجد اتصال — حفظت الإدخال في قائمة الانتظار وسيُزامَن عند عودة الاتصال', 'err');
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!parsed) return;
    setBusy(true);
    try {
      await api('/api/quick/confirm', { method: 'POST', body: JSON.stringify({ parsed }) });
      notify('تم تسجيل العملية في دفترك ✓');
      setParsed(null);
      setText('');
      navigate('#/transactions');
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const doSync = async () => {
    setBusy(true);
    try {
      const { synced, review } = await syncQueue();
      notify(synced > 0 ? `تمت مزامنة ${synced} عملية` : review > 0 ? 'بعض الإدخالات تحتاج مراجعتك' : 'لا شيء للمزامنة');
    } finally {
      setBusy(false);
    }
  };

  const set = (key: string, value: unknown) =>
    setParsed((p) => (p ? { ...p, [key]: value } : p));
  const numOrNull = (v: string) => (v === '' ? null : Number(v));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>إدخال سريع</h1>
          <p>اكتب العملية مثل ما بتحكيها، ودفتر بيفهمها وبيسجلها: بيع، شراء، قبض، دفع، أو مصروف.</p>
        </div>
      </div>

      <div className="card quick-box">
        <Field label="احكِ العملية بلهجتك">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="مثال: بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥"
            rows={3}
          />
        </Field>
        <div className="chips" style={{ marginBottom: '1rem' }}>
          {EXAMPLES.map((ex) => (
            <button key={ex} className="chip" onClick={() => { setText(ex); void doParse(ex); }}>{ex}</button>
          ))}
        </div>
        <button className="btn" disabled={busy || !text.trim()} onClick={() => void doParse(text)}>
          {busy ? 'جارٍ الفهم…' : 'افهم العملية'}
        </button>
      </div>

      {queue.length > 0 && (
        <div className="offline-banner" style={{ marginTop: '1rem' }}>
          عندك {queue.length} إدخال بانتظار المزامنة
          <button className="btn btn-sm btn-amber" style={{ marginInlineStart: '0.8rem' }} disabled={busy} onClick={() => void doSync()}>
            زامِن الآن
          </button>
          <ul style={{ margin: '0.6rem 0 0' }}>
            {queue.map((entry) => (
              <li key={entry.id}>
                {entry.text} {entry.needsReview && <Badge tone="amber">يحتاج مراجعة</Badge>}{' '}
                <button className="chip" onClick={() => { setText(entry.text); removeQueued(entry.id); }}>راجعها</button>{' '}
                <button className="chip" onClick={() => removeQueued(entry.id)}>احذف</button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {parsed && (
        <div className="card parse-preview" style={{ marginTop: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem' }}>
            <h3>هيك فهمتها — راجع وعدّل قبل الحفظ</h3>
            <Badge tone={parsed.confidence >= 0.8 ? 'green' : parsed.confidence >= 0.6 ? 'amber' : 'red'}>
              ثقة الفهم {Math.round(parsed.confidence * 100)}٪
            </Badge>
          </div>
          <div className="confidence" style={{ margin: '0.6rem 0 1rem' }}>
            <div style={{ width: `${parsed.confidence * 100}%` }} />
          </div>
          {parsed.warnings?.length > 0 && (
            <ul className="warning-list">
              {parsed.warnings.map((w: string) => <li key={w}>{w}</li>)}
            </ul>
          )}
          <div className="parse-grid">
            <Field label="النوع">
              <select value={parsed.type} onChange={(e) => set('type', e.target.value)}>
                <option value="sale">بيع</option>
                <option value="purchase">شراء</option>
                <option value="expense">مصروف</option>
                <option value="payment_in">قبض من زبون</option>
                <option value="payment_out">دفع لمورد</option>
              </select>
            </Field>
            {(parsed.type === 'sale' || parsed.type === 'purchase') && (
              <>
                <Field label="المنتج">
                  <input value={parsed.productName ?? ''} onChange={(e) => set('productName', e.target.value)} />
                </Field>
                <Field label="الكمية">
                  <input type="number" step="any" value={parsed.quantity ?? ''} onChange={(e) => set('quantity', numOrNull(e.target.value))} />
                </Field>
                <Field label="الوحدة">
                  <input value={parsed.unit ?? ''} onChange={(e) => set('unit', e.target.value)} />
                </Field>
              </>
            )}
            {parsed.type === 'expense' && (
              <Field label="بند المصروف">
                <input value={parsed.category ?? ''} onChange={(e) => set('category', e.target.value)} />
              </Field>
            )}
            {parsed.type !== 'expense' && (
              <Field label={parsed.partyKind === 'supplier' ? 'المورد' : 'الزبون'}>
                <input value={parsed.partyName ?? ''} onChange={(e) => set('partyName', e.target.value)} placeholder="بدون اسم = نقدي" />
              </Field>
            )}
            <Field label={`المبلغ الكلي (${sym})`}>
              <input type="number" step="any" value={parsed.total ?? ''} onChange={(e) => set('total', numOrNull(e.target.value))} />
            </Field>
            <Field label={`المدفوع (${sym})`}>
              <input type="number" step="any" value={parsed.paid ?? ''} onChange={(e) => set('paid', numOrNull(e.target.value))} />
            </Field>
            <Field label="التاريخ">
              <input type="date" value={parsed.date} onChange={(e) => set('date', e.target.value)} />
            </Field>
          </div>
          {parsed.total !== null && parsed.paid !== null && parsed.total > parsed.paid && (
            <p className="amber">سيُسجَّل دين متبقٍّ بقيمة {fmtMoney((parsed.total - parsed.paid) * 100, sym)}</p>
          )}
          <div className="form-actions">
            <button className="btn" disabled={busy || parsed.total === null} onClick={() => void confirm()}>
              سجّل في الدفتر
            </button>
            <button className="btn btn-ghost" onClick={() => setParsed(null)}>إلغاء</button>
          </div>
        </div>
      )}
    </>
  );
}
