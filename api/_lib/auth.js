// Session, password and rate-limit helpers for the gallery admin API.
// Secrets come only from Vercel environment variables, never from the code.
import { createHmac, timingSafeEqual } from 'node:crypto';

const COOKIE = 'gallery_admin';
const SESSION_HOURS = 8;
const MIN_PASSWORD_LENGTH = 12;
const MIN_SECRET_LENGTH = 32;

export function configError() {
  const pw = process.env.GALLERY_ADMIN_PASSWORD || '';
  const secret = process.env.GALLERY_SESSION_SECRET || '';
  if (pw.length < MIN_PASSWORD_LENGTH) return 'GALLERY_ADMIN_PASSWORD is not set (or is shorter than 12 characters).';
  if (secret.length < MIN_SECRET_LENGTH) return 'GALLERY_SESSION_SECRET is not set (or is shorter than 32 characters).';
  if (!process.env.BLOB_READ_WRITE_TOKEN) return 'No Vercel Blob store is connected to this project.';
  return '';
}

const hmac = (data) => createHmac('sha256', process.env.GALLERY_SESSION_SECRET).update(data).digest();
const b64u = (buf) => Buffer.from(buf).toString('base64url');

export function passwordMatches(candidate) {
  if (typeof candidate !== 'string' || candidate.length > 256) return false;
  // Compare fixed-length HMACs so the comparison takes the same time whatever the input.
  return timingSafeEqual(hmac('pw:' + candidate), hmac('pw:' + process.env.GALLERY_ADMIN_PASSWORD));
}

export function sessionCookie() {
  const payload = b64u(JSON.stringify({ exp: Date.now() + SESSION_HOURS * 3600e3 }));
  const value = payload + '.' + b64u(hmac('s:' + payload));
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_HOURS * 3600}`;
}

export const clearCookie = () => `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

export function isAuthed(request) {
  if (configError()) return false;
  const raw = (request.headers.get('cookie') || '').split(/;\s*/).find((c) => c.startsWith(COOKIE + '='));
  if (!raw) return false;
  const [payload, sig] = raw.slice(COOKIE.length + 1).split('.');
  if (!payload || !sig) return false;
  const expected = hmac('s:' + payload);
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now();
  } catch {
    return false;
  }
}

// State-changing requests must come from this site (the cookie is also SameSite=Strict).
export function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !!origin && origin === new URL(request.url).origin;
}

// Simple sliding-window limiter per client IP, kept in the function instance's memory.
// Vercel reuses warm instances, so this slows down guessing; a Vercel Firewall rate-limit
// rule on /api/admin (see README.md) adds a limit across all instances.
const buckets = new Map();
export function rateLimited(request, key, max, windowMs) {
  const ip = (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const id = key + ':' + ip;
  const now = Date.now();
  const hits = (buckets.get(id) || []).filter((t) => now - t < windowMs);
  hits.push(now);
  buckets.set(id, hits);
  if (buckets.size > 5000) buckets.clear();
  return hits.length > max;
}

export const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
