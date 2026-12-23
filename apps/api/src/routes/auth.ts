import type { FastifyInstance, FastifyReply } from 'fastify';
import { OAuth2Client } from 'google-auth-library';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { AppError, badRequest, conflict, forbidden, notFound, serviceUnavailable, unauthorized } from '../lib/errors.js';
import { normalizeEmail, normalizeZimbabwePhone } from '../lib/geo.js';
import { authenticate, parseWith, publicUser, requireUser } from '../lib/http.js';
import { hashPassword, newId, randomToken, sha256, signAccessToken, verifyPassword } from '../lib/security.js';
import { consumeOtp, issueOtp, type OtpPurpose } from '../services/otp.js';

const REFRESH_COOKIE = 'zaieats_refresh';
const REFRESH_DAYS = 30;

const phoneSchema = z.string().trim().min(9, 'Enter a valid Zimbabwean mobile number.').max(20);
const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters.')
  .max(100)
  .regex(/[A-Za-z]/, 'Password must include a letter.')
  .regex(/\d/, 'Password must include a number.');

const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name.').max(80),
  phone: phoneSchema,
  email: z.string().trim().email('Enter a valid email address.').optional().or(z.literal('')),
  password: passwordSchema,
});

const loginSchema = z.object({ identifier: z.string().trim().min(3, 'Enter your phone number or email.'), password: z.string().min(1, 'Enter your password.') });
const otpVerifySchema = z.object({
  phone: phoneSchema,
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code.'),
  purpose: z.enum(['verify_phone', 'login']).default('verify_phone'),
});
const otpRequestSchema = z.object({ phone: phoneSchema, purpose: z.enum(['verify_phone', 'login']).default('verify_phone') });
const googleSchema = z.object({ idToken: z.string().min(20) });

function requirePhone(raw: string): string {
  const phone = normalizeZimbabwePhone(raw);
  if (!phone) throw badRequest('INVALID_PHONE', 'Enter a valid Zimbabwean mobile number, e.g. 0771 234 567.');
  return phone;
}

export async function authRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  async function issueSession(reply: FastifyReply, user: any): Promise<any> {
    const accessToken = signAccessToken({ sub: user.id, role: user.role, name: user.full_name }, config);
    const refreshToken = randomToken(48);
    const expiresAt = new Date(Date.now() + REFRESH_DAYS * 86_400_000);
    await db.query('INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at) VALUES ($1,$2,$3,$4)', [newId(), user.id, sha256(refreshToken), expiresAt.toISOString()]);
    reply.setCookie(REFRESH_COOKIE, refreshToken, {
      httpOnly: true,
      sameSite: 'lax',
      secure: config.isProduction,
      path: '/api/auth',
      maxAge: REFRESH_DAYS * 24 * 3600,
    });
    return { accessToken, expiresIn: 900, user: publicUser(user) };
  }

  app.post('/register', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = parseWith<z.infer<typeof registerSchema>>(registerSchema, req.body);
    const phone = requirePhone(body.phone);
    const email = body.email ? normalizeEmail(body.email) : null;
    const existing = await db.query<any>('SELECT id FROM users WHERE phone = $1 OR ($2::text IS NOT NULL AND lower(email) = $2) LIMIT 1', [phone, email]);
    if (existing.rows[0]) {
      const row = await db.query<any>('SELECT phone FROM users WHERE id = $1', [existing.rows[0].id]);
      throw conflict(row.rows[0]?.phone === phone ? 'An account with this phone number already exists. Sign in instead.' : 'An account with this email already exists. Sign in instead.', 'ACCOUNT_EXISTS');
    }
    const id = newId();
    const passwordHash = await hashPassword(body.password);
    await db.query(
      "INSERT INTO users (id, role, full_name, email, phone, password_hash, phone_verified) VALUES ($1,'customer',$2,$3,$4,$5,FALSE)",
      [id, body.fullName, email, phone, passwordHash],
    );
    try {
      const otp = await issueOtp(ctx, phone, 'verify_phone');
      return reply.code(201).send({ userId: id, phone, channel: otp.channel, devCode: otp.devCode, expiresInSeconds: otp.expiresInSeconds, message: 'We sent a 6-digit code to verify your phone number.' });
    } catch (err) {
      await db.query('DELETE FROM users WHERE id = $1 AND phone_verified = FALSE', [id]);
      throw err;
    }
  });

  app.post('/otp/request', { config: { rateLimit: { max: 8, timeWindow: '10 minutes' } } }, async (req) => {
    const body = parseWith<z.infer<typeof otpRequestSchema>>(otpRequestSchema, req.body);
    const phone = requirePhone(body.phone);
    const userRes = await db.query<any>('SELECT * FROM users WHERE phone = $1', [phone]);
    const user = userRes.rows[0];
    if (!user) throw notFound('No account uses this phone number.', 'ACCOUNT_NOT_FOUND');
    if (user.status !== 'active') throw forbidden('This account has been suspended.', 'ACCOUNT_SUSPENDED');
    if (body.purpose === 'verify_phone' && user.phone_verified) throw badRequest('PHONE_ALREADY_VERIFIED', 'This phone number is already verified. Sign in with your password.');
    if (body.purpose === 'login' && !user.phone_verified) throw badRequest('PHONE_NOT_VERIFIED', 'Verify your phone number first.');
    const otp = await issueOtp(ctx, phone, body.purpose as OtpPurpose);
    return { phone, channel: otp.channel, devCode: otp.devCode, expiresInSeconds: otp.expiresInSeconds, message: 'A new code has been sent.' };
  });

  app.post('/verify-otp', { config: { rateLimit: { max: 15, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = parseWith<z.infer<typeof otpVerifySchema>>(otpVerifySchema, req.body);
    const phone = requirePhone(body.phone);
    const userRes = await db.query<any>('SELECT * FROM users WHERE phone = $1', [phone]);
    const user = userRes.rows[0];
    if (!user) throw notFound('No account uses this phone number.', 'ACCOUNT_NOT_FOUND');
    if (user.status !== 'active') throw forbidden('This account has been suspended.', 'ACCOUNT_SUSPENDED');
    await consumeOtp(ctx, phone, body.purpose, body.code);
    if (body.purpose === 'verify_phone') {
      await db.query('UPDATE users SET phone_verified = TRUE, updated_at = now() WHERE id = $1', [user.id]);
      user.phone_verified = true;
    } else if (!user.phone_verified) {
      throw forbidden('Verify your phone number first.', 'PHONE_NOT_VERIFIED');
    }
    return issueSession(reply, user);
  });

  app.post('/login', { config: { rateLimit: { max: 15, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = parseWith<z.infer<typeof loginSchema>>(loginSchema, req.body);
    const maybePhone = body.identifier.startsWith('+') || /^0\d{9}$/.test(body.identifier) || /^263\d+$/.test(body.identifier) ? normalizeZimbabwePhone(body.identifier) : null;
    const email = body.identifier.includes('@') ? normalizeEmail(body.identifier) : null;
    const userRes = await db.query<any>(
      'SELECT * FROM users WHERE ($1::text IS NOT NULL AND lower(email) = $1) OR ($2::text IS NOT NULL AND phone = $2) LIMIT 1',
      [email, maybePhone],
    );
    const user = userRes.rows[0];
    const valid = user ? await verifyPassword(body.password, user.password_hash) : false;
    if (!user || !valid) throw unauthorized('Incorrect phone/email or password.', 'INVALID_CREDENTIALS');
    if (user.status !== 'active') throw forbidden('This account has been suspended. Contact support.', 'ACCOUNT_SUSPENDED');
    if (user.phone && !user.phone_verified) {
      throw new AppError(403, 'PHONE_NOT_VERIFIED', 'Verify your phone number to continue. Request a new code.', { phone: user.phone });
    }
    return issueSession(reply, user);
  });

  app.post('/google', { config: { rateLimit: { max: 15, timeWindow: '10 minutes' } } }, async (req, reply) => {
    const body = parseWith<z.infer<typeof googleSchema>>(googleSchema, req.body);
    if (!config.googleClientId) throw serviceUnavailable('Google sign-in is not configured on this server.', 'GOOGLE_NOT_CONFIGURED');
    let payload: any;
    try {
      const client = new OAuth2Client(config.googleClientId);
      const ticket = await client.verifyIdToken({ idToken: body.idToken, audience: config.googleClientId });
      payload = ticket.getPayload();
    } catch {
      throw unauthorized('Google sign-in could not be verified. Try again.', 'GOOGLE_TOKEN_INVALID');
    }
    if (!payload?.email || !payload.email_verified) throw unauthorized('Your Google email is not verified.', 'GOOGLE_EMAIL_UNVERIFIED');
    const email = normalizeEmail(payload.email);
    const existing = await db.query<any>('SELECT * FROM users WHERE google_sub = $1 OR lower(email) = $2 LIMIT 1', [payload.sub, email]);
    let user = existing.rows[0];
    if (user) {
      if (user.status !== 'active') throw forbidden('This account has been suspended. Contact support.', 'ACCOUNT_SUSPENDED');
      await db.query('UPDATE users SET google_sub = $1, email_verified = TRUE, avatar_url = COALESCE(avatar_url, $2), updated_at = now() WHERE id = $3', [payload.sub, payload.picture || null, user.id]);
      user.google_sub = payload.sub;
      user.email_verified = true;
    } else {
      const id = newId();
      await db.query(
        "INSERT INTO users (id, role, full_name, email, google_sub, avatar_url, email_verified, phone_verified) VALUES ($1,'customer',$2,$3,$4,$5,TRUE,FALSE)",
        [id, payload.name || email.split('@')[0], email, payload.sub, payload.picture || null],
      );
      user = (await db.query<any>('SELECT * FROM users WHERE id = $1', [id])).rows[0];
    }
    return issueSession(reply, user);
  });

  app.post('/refresh', async (req, reply) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (!token) throw unauthorized('No active session.', 'NO_SESSION');
    const hash = sha256(token);
    const res = await db.query<any>(
      `SELECT rt.*, u.id AS uid, u.role, u.full_name, u.email, u.phone, u.phone_verified, u.email_verified, u.avatar_url, u.status, u.created_at AS user_created_at
       FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id WHERE rt.token_hash = $1`,
      [hash],
    );
    const row = res.rows[0];
    if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) {
      reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      throw unauthorized('Your session has expired. Please sign in again.', 'REFRESH_INVALID');
    }
    if (row.status !== 'active') {
      reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
      throw forbidden('This account has been suspended. Contact support.', 'ACCOUNT_SUSPENDED');
    }
    // Rotate: revoke the used token and issue a fresh one.
    await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const user = {
      id: row.uid,
      role: row.role,
      full_name: row.full_name,
      email: row.email,
      phone: row.phone,
      phone_verified: row.phone_verified,
      email_verified: row.email_verified,
      avatar_url: row.avatar_url,
      status: row.status,
      created_at: row.user_created_at,
    };
    return issueSession(reply, user);
  });

  app.post('/logout', async (req, reply) => {
    const token = req.cookies?.[REFRESH_COOKIE];
    if (token) await db.query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [sha256(token)]);
    reply.clearCookie(REFRESH_COOKIE, { path: '/api/auth' });
    return { ok: true };
  });

  app.get('/me', async (req) => {
    const user = await requireUser(req, ctx);
    const res = await db.query<any>('SELECT * FROM users WHERE id = $1', [user.id]);
    return { user: publicUser(res.rows[0]) };
  });
}
