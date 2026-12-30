import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DB } from './db.js';
import { HttpError } from './util.js';

const SECRET = process.env.JWT_SECRET ?? 'daftaros-dev-secret-change-me';
const TOKEN_TTL_SECONDS = 60 * 60 * 24 * 14;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const candidate = scryptSync(password, parts[1], 64);
  const expected = Buffer.from(parts[2], 'hex');
  return candidate.length === expected.length && timingSafeEqual(candidate, expected);
}

const b64url = (input: Buffer | string): string =>
  Buffer.from(input).toString('base64url');

export interface TokenPayload {
  sub: string;
  email: string;
  exp: number;
}

export function signToken(userId: string, email: string): string {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = b64url(
    JSON.stringify({ sub: userId, email, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS }),
  );
  const signature = createHmac('sha256', SECRET).update(`${header}.${payload}`).digest('base64url');
  return `${header}.${payload}.${signature}`;
}

export function verifyToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const expected = createHmac('sha256', SECRET).update(`${parts[0]}.${parts[1]}`).digest();
  const given = Buffer.from(parts[2], 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as TokenPayload;
    if (!payload.sub || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  userId: string;
  businessId: string;
}

export function authMiddleware(db: DB) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const header = req.header('authorization') ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const payload = token ? verifyToken(token) : null;
    if (!payload) return next(new HttpError(401, 'يلزم تسجيل الدخول'));
    const business = db
      .prepare('SELECT id FROM businesses WHERE owner_id = ?')
      .get(payload.sub) as { id: string } | undefined;
    if (!business) return next(new HttpError(401, 'الحساب غير مكتمل'));
    (req as AuthedRequest).userId = payload.sub;
    (req as AuthedRequest).businessId = business.id;
    next();
  };
}
