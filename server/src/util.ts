import { randomUUID } from 'node:crypto';

export const id = (): string => randomUUID();
export const now = (): string => new Date().toISOString();
export const today = (): string => new Date().toISOString().slice(0, 10);

/** Money is stored as integer minor units (agorot/cents). */
export const toMinor = (major: number): number => Math.round(major * 100);
export const toMajor = (minor: number): number => Math.round(minor) / 100;

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function requireString(value: unknown, field: string, max = 500): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new HttpError(400, `الحقل «${field}» مطلوب`);
  }
  if (value.length > max) throw new HttpError(400, `الحقل «${field}» طويل جدًا`);
  return value.trim();
}

export function optionalString(value: unknown, max = 1000): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new HttpError(400, 'قيمة نصية غير صالحة');
  return value.trim().slice(0, max) || null;
}

export function requireNumber(value: unknown, field: string): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isFinite(n)) {
    throw new HttpError(400, `الحقل «${field}» يجب أن يكون رقمًا`);
  }
  return n;
}

export function pagination(query: Record<string, unknown>): { limit: number; offset: number; page: number } {
  const page = Math.max(1, parseInt(String(query.page ?? '1'), 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(String(query.limit ?? '25'), 10) || 25));
  return { limit, offset: (page - 1) * limit, page };
}
