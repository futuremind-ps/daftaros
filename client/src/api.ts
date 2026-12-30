export interface Business {
  id: string;
  name: string;
  currency: string;
  currency_symbol: string;
  phone: string | null;
  address: string | null;
  tax_rate: number;
  invoice_prefix: string;
}
export interface User { id: string; name: string; email: string }
export type Row = Record<string, any>;

const TOKEN_KEY = 'daftaros.token';
export const getToken = (): string | null => localStorage.getItem(TOKEN_KEY);
export const setToken = (token: string | null): void => {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  let response: Response;
  try {
    response = await fetch(path, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(0, 'لا يوجد اتصال بالخادم');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401) setToken(null);
    throw new ApiError(response.status, data.error ?? 'حدث خطأ غير متوقع');
  }
  return data as T;
}

export async function downloadCsv(from: string, to: string): Promise<void> {
  const token = getToken();
  const response = await fetch(`/api/reports/export.csv?from=${from}&to=${to}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) throw new ApiError(response.status, 'فشل تصدير التقرير');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'daftaros-transactions.csv';
  a.click();
  URL.revokeObjectURL(url);
}

// ------------------------------------------------------------- formatting
export const fmtMoney = (minor: number, symbol = '₪'): string =>
  `${(minor / 100).toLocaleString('ar-EG', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} ${symbol}`;
export const fmtNum = (n: number): string =>
  n.toLocaleString('ar-EG', { maximumFractionDigits: 2 });
export const fmtDate = (iso: string): string => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('ar-EG', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const TX_LABELS: Record<string, string> = {
  sale: 'بيع', purchase: 'شراء', expense: 'مصروف', payment_in: 'قبض', payment_out: 'دفع',
};

// ---------------------------------------------------------- offline queue
export interface QueuedEntry { id: string; text: string; queuedAt: string; needsReview?: boolean }
const QUEUE_KEY = 'daftaros.offlineQueue';

export function getQueue(): QueuedEntry[] {
  try { return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as QueuedEntry[]; }
  catch { return []; }
}
function saveQueue(queue: QueuedEntry[]): void {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
  window.dispatchEvent(new CustomEvent('daftaros-queue-changed'));
}
export function queueEntry(text: string): QueuedEntry {
  const entry: QueuedEntry = {
    id: Math.random().toString(36).slice(2),
    text,
    queuedAt: new Date().toISOString(),
  };
  saveQueue([...getQueue(), entry]);
  return entry;
}
export function removeQueued(id: string): void {
  saveQueue(getQueue().filter((e) => e.id !== id));
}

/** Sync queued offline entries: parse each; auto-confirm only confident parses. */
export async function syncQueue(): Promise<{ synced: number; review: number }> {
  const queue = getQueue();
  let synced = 0;
  let review = 0;
  const remaining: QueuedEntry[] = [];
  for (const entry of queue) {
    try {
      const { parsed } = await api('/api/quick/parse', {
        method: 'POST',
        body: JSON.stringify({ text: entry.text }),
      });
      if (parsed.confidence >= 0.7 && parsed.total !== null) {
        await api('/api/quick/confirm', { method: 'POST', body: JSON.stringify({ parsed }) });
        synced += 1;
      } else {
        remaining.push({ ...entry, needsReview: true });
        review += 1;
      }
    } catch {
      remaining.push(entry);
    }
  }
  saveQueue(remaining);
  return { synced, review };
}
