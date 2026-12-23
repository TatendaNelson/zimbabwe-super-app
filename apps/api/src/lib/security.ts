import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { encryptionKeyBytes, type AppConfig } from '../config.js';

export const newId = (): string => randomUUID();

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string | null | undefined): Promise<boolean> {
  if (!hash) return false;
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

export function generateOtp(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function generateDeliveryCode(): string {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

export function hmacOtp(phone: string, purpose: string, code: string, secret: string): string {
  return createHmac('sha256', secret).update(`${phone}|${purpose}|${code}`).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  try {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && timingSafeEqual(ba, bb);
  } catch {
    return false;
  }
}

export interface AccessTokenPayload {
  sub: string;
  role: string;
  name: string;
}

export function signAccessToken(payload: AccessTokenPayload, config: AppConfig): string {
  return jwt.sign(payload, config.jwtSecret, {
    expiresIn: 15 * 60,
    issuer: 'zaieats',
    audience: 'zaieats-api',
  });
}

export function verifyAccessToken(token: string, config: AppConfig): AccessTokenPayload {
  const decoded = jwt.verify(token, config.jwtSecret, { issuer: 'zaieats', audience: 'zaieats-api' });
  if (typeof decoded === 'string' || !decoded.sub) throw new Error('Invalid token');
  return { sub: String(decoded.sub), role: String((decoded as any).role), name: String((decoded as any).name || '') };
}

/** AES-256-GCM encryption for sensitive PII at rest. Returns "v1:<iv>:<tag>:<ciphertext>" base64url. */
export function encryptSensitive(plaintext: string, config: AppConfig): string {
  const key = encryptionKeyBytes(config);
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['v1', iv.toString('base64url'), tag.toString('base64url'), encrypted.toString('base64url')].join(':');
}

export function decryptSensitive(payload: string | null | undefined, config: AppConfig): string | null {
  if (!payload) return null;
  try {
    const [version, ivB64, tagB64, dataB64] = payload.split(':');
    if (version !== 'v1' || !ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv('aes-256-gcm', encryptionKeyBytes(config), Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function last4(value: string | null | undefined): string {
  if (!value) return '';
  const digits = value.replace(/\s+/g, '');
  return digits.slice(-4);
}

export function csvEscape(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function orderNumber(date = new Date()): string {
  const yy = String(date.getUTCFullYear()).slice(-2);
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const suffix = randomBytes(2).toString('hex').toUpperCase();
  return `ZE-${yy}${mm}${dd}-${suffix}`;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
}
