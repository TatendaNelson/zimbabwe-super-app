import type { FastifyRequest } from 'fastify';
import type { AppContext } from '../context.js';
import { AppError, forbidden, unauthorized } from './errors.js';
import { verifyAccessToken } from './security.js';

export interface AuthUser {
  id: string;
  role: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  phoneVerified?: boolean;
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: AuthUser;
  }
}

export async function authenticate(req: FastifyRequest, ctx: AppContext): Promise<AuthUser> {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) throw unauthorized();
  let payload;
  try {
    payload = verifyAccessToken(token, ctx.config);
  } catch {
    throw unauthorized('Your session has expired. Please sign in again.', 'TOKEN_EXPIRED');
  }
  const res = await ctx.db.query<any>(
    'SELECT id, role, full_name, email, phone, phone_verified, status FROM users WHERE id = $1',
    [payload.sub],
  );
  const user = res.rows[0];
  if (!user) throw unauthorized();
  if (user.status !== 'active') throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact support.');
  return { id: user.id, role: user.role, name: user.full_name, email: user.email, phone: user.phone, phoneVerified: user.phone_verified };
}

export async function requireUser(req: FastifyRequest, ctx: AppContext): Promise<AuthUser> {
  if (!req.user) req.user = await authenticate(req, ctx);
  return req.user;
}

export function requireRole(user: AuthUser, ...roles: string[]): void {
  if (!roles.includes(user.role)) throw forbidden('Your account does not have access to this area.');
}

export function parseWith<T>(schema: { safeParse: (data: unknown) => any }, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = (result.error?.issues || []).map((i: any) => ({ path: (i.path || []).join('.'), message: i.message }));
    throw new AppError(400, 'VALIDATION_ERROR', issues[0]?.message ? `${issues[0].path ? issues[0].path + ': ' : ''}${issues[0].message}` : 'Invalid request.', issues);
  }
  return result.data as T;
}

export function publicUser(user: any): any {
  return {
    id: user.id,
    role: user.role,
    fullName: user.full_name,
    email: user.email || null,
    phone: user.phone || null,
    emailVerified: Boolean(user.email_verified),
    phoneVerified: Boolean(user.phone_verified),
    avatarUrl: user.avatar_url || null,
    status: user.status,
    createdAt: user.created_at,
  };
}

export async function audit(
  ctx: AppContext,
  input: { actorId?: string | null; actorRole?: string | null; action: string; entityType: string; entityId?: string | null; metadata?: Record<string, unknown>; ip?: string | null },
): Promise<void> {
  try {
    await ctx.db.query(
      `INSERT INTO audit_logs (id, actor_id, actor_role, action, entity_type, entity_id, metadata, ip)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)`,
      [
        (await import('./security.js')).newId(),
        input.actorId || null,
        input.actorRole || null,
        input.action,
        input.entityType,
        input.entityId || null,
        JSON.stringify(input.metadata || {}),
        input.ip || null,
      ],
    );
  } catch (err) {
    console.error('[audit] failed', (err as Error).message);
  }
}
