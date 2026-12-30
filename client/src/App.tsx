import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, getQueue, getToken, setToken, syncQueue, type Business, type User } from './api';
import { Field, Spinner, type PageProps } from './components';
import { DashboardPage, QuickPage } from './pages-main';
import { PartiesPage, ProductsPage, TransactionsPage } from './pages-crud';
import { DebtsPage, InvoiceDetailPage, InvoicesPage, ReportsPage, SettingsPage } from './pages-more';

interface Toast { id: number; message: string; kind: 'ok' | 'err' }

const NAV: [string, string, string][] = [
  ['#/dashboard', '🏠', 'اللوحة'],
  ['#/quick', '✍️', 'إدخال سريع'],
  ['#/products', '📦', 'المخزون'],
  ['#/customers', '👥', 'الزبائن'],
  ['#/suppliers', '🚚', 'الموردون'],
  ['#/transactions', '🧾', 'العمليات'],
  ['#/invoices', '📄', 'الفواتير'],
  ['#/debts', '💰', 'الديون'],
  ['#/reports', '📊', 'التقارير'],
  ['#/settings', '⚙️', 'الإعدادات'],
];

function useHashRoute(): string {
  const [route, setRoute] = useState(() => window.location.hash || '#/');
  useEffect(() => {
    const onChange = () => setRoute(window.location.hash || '#/');
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export default function App() {
  const route = useHashRoute();
  const [user, setUser] = useState<User | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [checking, setChecking] = useState(Boolean(getToken()));
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [online, setOnline] = useState(navigator.onLine);
  const [queued, setQueued] = useState(getQueue().length);

  const notify = useCallback((message: string, kind: 'ok' | 'err' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, message, kind }]);
    setTimeout(() => setToasts((t) => t.filter((toast) => toast.id !== id)), 4200);
  }, []);
  const navigate = useCallback((target: string) => { window.location.hash = target; }, []);

  const loadMe = useCallback(async () => {
    const data = await api('/api/auth/me');
    setUser(data.user);
    setBusiness(data.business);
  }, []);

  useEffect(() => {
    if (!getToken()) { setChecking(false); return; }
    loadMe().catch(() => setToken(null)).finally(() => setChecking(false));
  }, [loadMe]);

  useEffect(() => {
    const refreshQueue = () => setQueued(getQueue().length);
    const onOnline = () => {
      setOnline(true);
      if (getToken() && getQueue().length > 0) {
        void syncQueue().then(({ synced }) => {
          if (synced > 0) notify(`عاد الاتصال — تمت مزامنة ${synced} عملية من قائمة الانتظار`);
        });
      }
    };
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('daftaros-queue-changed', refreshQueue);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('daftaros-queue-changed', refreshQueue);
    };
  }, [notify]);

  const logout = () => {
    setToken(null);
    setUser(null);
    setBusiness(null);
    navigate('#/');
  };

  const toastUi = (
    <div className="toasts">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.kind === 'err' ? 'toast-err' : ''}`}>{toast.message}</div>
      ))}
    </div>
  );

  if (checking) return <><Spinner label="جارٍ فتح دفترك…" />{toastUi}</>;

  if (!user || !business) {
    return (
      <>
        {route === '#/login' || route === '#/register' ? (
          <AuthPage mode={route === '#/register' ? 'register' : 'login'} notify={notify} navigate={navigate}
            onAuthed={async () => { await loadMe(); navigate('#/dashboard'); }} />
        ) : (
          <Landing navigate={navigate} />
        )}
        {toastUi}
      </>
    );
  }

  const props: PageProps = { business, notify, navigate };
  const invoiceMatch = route.match(/^#\/invoices\/(.+)$/);
  let page: React.ReactNode;
  if (route === '#/' || route === '#/dashboard') page = <DashboardPage {...props} />;
  else if (route === '#/quick') page = <QuickPage {...props} />;
  else if (route === '#/products') page = <ProductsPage {...props} />;
  else if (route === '#/customers') page = <PartiesPage {...props} kind="customer" />;
  else if (route === '#/suppliers') page = <PartiesPage {...props} kind="supplier" />;
  else if (route === '#/transactions') page = <TransactionsPage {...props} />;
  else if (invoiceMatch) page = <InvoiceDetailPage {...props} id={invoiceMatch[1]} />;
  else if (route === '#/invoices') page = <InvoicesPage {...props} />;
  else if (route === '#/debts') page = <DebtsPage {...props} />;
  else if (route === '#/reports') page = <ReportsPage {...props} />;
  else if (route === '#/settings') page = <SettingsPage {...props} />;
  else page = <DashboardPage {...props} />;

  return (
    <div className="shell">
      <aside className="sidebar">
        <a href="#/dashboard" className="logo" style={{ color: 'var(--text)' }}>
          <span className="logo-mark">د</span>
          <span>دفتر<small>DaftarOS · {business.name}</small></span>
        </a>
        <nav className="nav">
          {NAV.map(([href, icon, label]) => (
            <a key={href} href={href} className={route === href || (href === '#/invoices' && invoiceMatch) ? 'active' : ''}>
              <span>{icon}</span>{label}
              {href === '#/quick' && queued > 0 && <span className="badge badge-amber">{queued}</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div>{user.name}</div>
          <div dir="ltr" style={{ textAlign: 'end' }}>{user.email}</div>
          <button className="btn btn-ghost btn-sm" style={{ marginTop: '0.6rem' }} onClick={logout}>تسجيل الخروج</button>
        </div>
      </aside>
      <main className="main">
        {!online && (
          <div className="offline-banner">
            أنت غير متصل — الإدخالات السريعة ستُحفظ في قائمة الانتظار وتُزامَن تلقائيًا عند عودة الاتصال.
          </div>
        )}
        {page}
      </main>
      {toastUi}
    </div>
  );
}

function Landing({ navigate }: { navigate: (r: string) => void }) {
  return (
    <div className="landing">
      <nav className="landing-nav">
        <span className="logo"><span className="logo-mark">د</span><span>دفتر<small>DaftarOS</small></span></span>
        <div className="form-actions" style={{ margin: 0 }}>
          <button className="btn btn-ghost" onClick={() => navigate('#/login')}>دخول</button>
          <button className="btn" onClick={() => navigate('#/register')}>افتح دفترك مجانًا</button>
        </div>
      </nav>

      <section className="hero">
        <h1>احكِ مع دفترك<br /><span className="accent">بلهجتك</span></h1>
        <p className="lead">
          نظام تشغيل المحل العربي الأول: اكتب العملية مثل ما بتحكيها، ودفتر بيفهمها
          وبيسجل البيع والدين والمخزون والفاتورة — بدون نماذج معقدة وبدون إنترنت إجباري.
        </p>
        <div className="hero-actions">
          <button className="btn" onClick={() => navigate('#/register')}>ابدأ الآن</button>
          <button className="btn btn-ghost" onClick={() => navigate('#/login')}>جرّب الحساب التجريبي</button>
        </div>

        <div className="ledger-demo">
          <p className="sentence">«بعت ٣ كيلو سكر لأبو أحمد بـ٤٥ شيكل، دفع ٢٠ وبقي ٢٥»</p>
          <p className="parsed">
            ← بيع · سكر × ٣ كيلو · الزبون أبو أحمد · المبلغ ٤٥ ₪ · المدفوع ٢٠ ₪ ·
            <span className="amber"> دين متبقٍّ ٢٥ ₪</span> · فاتورة INV-0001 · المخزون تحدّث
          </p>
        </div>
      </section>

      <section className="feature-grid">
        <div className="card"><h3>✍️ إدخال باللهجة</h3><p>بعت، اشتريت، قبضت، دفعت — بأرقام عربية أو إنجليزية، مع معاينة وتصحيح قبل الحفظ. يعمل دون أي مفتاح ذكاء اصطناعي.</p></div>
        <div className="card"><h3>📦 مخزون حي</h3><p>كل بيع ينقّص وكل شراء يزيد، مع تنبيهات انخفاض المخزون وسجل حركات كامل.</p></div>
        <div className="card"><h3>💰 ديون واضحة</h3><p>من له عندك ومن لك عنده، بسداد جزئي أو كامل ودفعات موثقة — بلا دفتر ورقي يضيع.</p></div>
        <div className="card"><h3>📄 فواتير جاهزة</h3><p>ترقيم تلقائي وصفحة طباعة أنيقة لكل عملية بيع أو شراء.</p></div>
        <div className="card"><h3>📊 تقارير وربح</h3><p>مبيعات آخر 14 يومًا، الربح التقديري، المصاريف حسب البند، وتصدير CSV.</p></div>
        <div className="card"><h3>📴 يعمل دون اتصال</h3><p>تطبيق ويب تقدمي: الإدخالات أثناء انقطاع النت تُحفظ وتُزامَن تلقائيًا عند عودته.</p></div>
      </section>

      <footer style={{ textAlign: 'center', marginTop: '4rem' }} className="muted">
        دفتر مشروع مفتوح المصدر من FutureMind Technologies — صُنع في فلسطين 🇵🇸
      </footer>
    </div>
  );
}

function AuthPage({
  mode, notify, navigate, onAuthed,
}: {
  mode: 'login' | 'register';
  notify: (m: string, k?: 'ok' | 'err') => void;
  navigate: (r: string) => void;
  onAuthed: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const body = mode === 'register'
        ? { name: form.get('name'), businessName: form.get('businessName'), email: form.get('email'), password: form.get('password') }
        : { email: form.get('email'), password: form.get('password') };
      const data = await api(`/api/auth/${mode}`, { method: 'POST', body: JSON.stringify(body) });
      setToken(data.token);
      notify(mode === 'register' ? 'أهلًا بك في دفتر 🎉' : 'أهلًا بعودتك');
      await onAuthed();
    } catch (err) {
      notify((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="auth-wrap">
      <div style={{ textAlign: 'center', marginBottom: '1.4rem' }}>
        <span className="logo" style={{ justifyContent: 'center' }}>
          <span className="logo-mark">د</span><span>دفتر<small>DaftarOS</small></span>
        </span>
      </div>
      <div className="card">
        <h2>{mode === 'register' ? 'افتح دفتر محلك' : 'تسجيل الدخول'}</h2>
        <form onSubmit={submit}>
          {mode === 'register' && (
            <>
              <Field label="اسمك"><input name="name" required autoComplete="name" /></Field>
              <Field label="اسم المحل"><input name="businessName" required placeholder="مثال: سوبر ماركت النور" /></Field>
            </>
          )}
          <Field label="البريد الإلكتروني">
            <input name="email" type="email" required autoComplete="email" dir="ltr" style={{ textAlign: 'end' }}
              defaultValue={mode === 'login' ? 'demo@daftaros.app' : ''} />
          </Field>
          <Field label="كلمة المرور">
            <input name="password" type="password" required minLength={6} autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
              defaultValue={mode === 'login' ? 'demo1234' : ''} />
          </Field>
          <button className="btn" type="submit" disabled={busy} style={{ width: '100%' }}>
            {busy ? 'جارٍ…' : mode === 'register' ? 'إنشاء الحساب' : 'دخول'}
          </button>
        </form>
        {mode === 'login' && (
          <p className="muted" style={{ marginTop: '0.9rem', fontSize: '0.9rem' }}>
            الحساب التجريبي معبّأ مسبقًا — اضغط «دخول» لتجربة دفتر ببيانات واقعية.
          </p>
        )}
        <p style={{ marginTop: '0.9rem' }}>
          {mode === 'register'
            ? <>عندك حساب؟ <a href="#/login">سجّل دخولك</a></>
            : <>جديد على دفتر؟ <a href="#/register">افتح دفترك مجانًا</a></>}
        </p>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('#/')}>رجوع للرئيسية</button>
      </div>
    </div>
  );
}
