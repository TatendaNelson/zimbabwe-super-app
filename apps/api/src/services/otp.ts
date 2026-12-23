import type { AppContext } from '../context.js';
import { badRequest, serviceUnavailable, tooMany } from '../lib/errors.js';
import { generateOtp, hmacOtp, newId, safeEqualHex } from '../lib/security.js';

export type OtpPurpose = 'verify_phone' | 'login' | 'complete_profile';

export async function issueOtp(ctx: AppContext, phone: string, purpose: OtpPurpose): Promise<{ channel: string; devCode?: string; expiresInSeconds: number }> {
  const recent = await ctx.db.query<any>(
    'SELECT created_at FROM otp_codes WHERE phone = $1 AND purpose = $2 ORDER BY created_at DESC LIMIT 1',
    [phone, purpose],
  );
  if (recent.rows[0] && Date.now() - new Date(recent.rows[0].created_at).getTime() < 30_000) {
    throw tooMany('Please wait a moment before requesting another code.', 'OTP_COOLDOWN');
  }
  const hourly = await ctx.db.query<{ count: string }>(
    "SELECT COUNT(*)::int AS count FROM otp_codes WHERE phone = $1 AND created_at > now() - interval '1 hour'",
    [phone],
  );
  if (Number(hourly.rows[0]?.count || 0) >= 6) throw tooMany('Too many codes requested. Try again in an hour.', 'OTP_HOURLY_LIMIT');

  const code = generateOtp();
  const codeHash = hmacOtp(phone, purpose, code, ctx.config.jwtSecret);
  const expiresAt = new Date(Date.now() + 10 * 60_000);
  await ctx.db.query(
    "INSERT INTO otp_codes (id, phone, purpose, code_hash, expires_at) VALUES ($1,$2,$3,$4,$5)",
    [newId(), phone, purpose, codeHash, expiresAt.toISOString()],
  );
  try {
    const delivery = await ctx.notifications.sendOtp(phone, code, purpose);
    return { channel: delivery.channel, devCode: delivery.devCode, expiresInSeconds: 600 };
  } catch (err) {
    await ctx.db.query('DELETE FROM otp_codes WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL', [phone, purpose]);
    throw serviceUnavailable(`We could not send your verification code. ${(err as Error).message}`, 'OTP_DELIVERY_FAILED');
  }
}

export async function consumeOtp(ctx: AppContext, phone: string, purpose: OtpPurpose, code: string): Promise<void> {
  const res = await ctx.db.query<any>(
    'SELECT * FROM otp_codes WHERE phone = $1 AND purpose = $2 AND consumed_at IS NULL ORDER BY created_at DESC LIMIT 1',
    [phone, purpose],
  );
  const otp = res.rows[0];
  if (!otp) throw badRequest('OTP_NOT_FOUND', 'Request a new verification code.');
  if (new Date(otp.expires_at).getTime() < Date.now()) throw badRequest('OTP_EXPIRED', 'This code has expired. Request a new one.');
  if (Number(otp.attempts) >= 5) throw tooMany('Too many incorrect attempts. Request a new code.', 'OTP_ATTEMPTS_EXCEEDED');
  const expected = hmacOtp(phone, purpose, String(code).trim(), ctx.config.jwtSecret);
  if (!safeEqualHex(expected, otp.code_hash)) {
    await ctx.db.query('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1', [otp.id]);
    throw badRequest('OTP_INVALID', 'That code is not correct. Check the digits and try again.');
  }
  await ctx.db.query('UPDATE otp_codes SET consumed_at = now() WHERE id = $1', [otp.id]);
}
