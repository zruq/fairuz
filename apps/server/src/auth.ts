import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export function generateSessionToken(): string {
  return randomBytes(32).toString('hex');
}

export function verifySessionToken(
  expected: string,
  candidate: string | null | undefined,
): boolean {
  if (!candidate) return false;
  const expectedBuf = Buffer.from(expected, 'utf8');
  const candidateBuf = Buffer.from(candidate, 'utf8');
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, candidateBuf);
}

/** Where a request goes; null for what is no address, such as `//`, which anyone can send. */
export const addressOf = (req: IncomingMessage): URL | null =>
  URL.parse(req.url ?? '/', 'http://127.0.0.1');

export function extractTokenFromRequest(req: IncomingMessage): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  const tokenHeader = req.headers['x-fairuz-token'];
  if (typeof tokenHeader === 'string' && tokenHeader.trim()) {
    return tokenHeader.trim();
  }
  return addressOf(req)?.searchParams.get('token') || null;
}

export function isAllowedOrigin(
  originHeader: string | undefined,
  allowedOrigins: ReadonlySet<string>,
): boolean {
  if (!originHeader) {
    return true;
  }
  return allowedOrigins.has(originHeader);
}
