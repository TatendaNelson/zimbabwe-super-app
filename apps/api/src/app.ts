import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyMultipart from '@fastify/multipart';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import { loadConfig, type AppConfig } from './config.js';
import { createContext, type AppContext } from './context.js';
import { createDb, toInt, type Db } from './lib/db.js';
import { AppError } from './lib/errors.js';
import { migrate } from './lib/migrate.js';
import { seedDatabase } from './db/seed.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { customerRoutes } from './routes/customer.js';
import { driverRoutes } from './routes/driver.js';
import { orderRoutes } from './routes/orders.js';
import { publicRoutes } from './routes/public.js';
import { restaurantRoutes } from './routes/restaurant.js';
import { uploadRoutes } from './routes/uploads.js';
import type { PaynowProvider } from './services/payments/paynow.js';

export interface BuildOptions {
  config?: AppConfig;
  db?: Db;
  skipMigrate?: boolean;
  skipSeed?: boolean;
  paynow?: PaynowProvider;
}

export interface BuiltApp {
  app: FastifyInstance;
  ctx: AppContext;
}

export async function buildApp(options: BuildOptions = {}): Promise<BuiltApp> {
  const config = options.config || loadConfig();
  const db = options.db || (await createDb(config));
  if (!options.skipMigrate) await migrate(db, { silent: true });

  if (!options.skipSeed && config.seedDemo) {
    const count = await db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM users');
    if (toInt(count.rows[0]?.count) === 0) {
      const result = await seedDatabase(db, config);
      if (result.seeded) console.log('[seed] Demo data inserted (development seed).');
    }
  }

  const ctx = createContext(db, config, { paynow: options.paynow });
  const app = Fastify({
    logger: config.nodeEnv === 'test' ? false : { level: process.env.LOG_LEVEL || 'info' },
    trustProxy: true,
    bodyLimit: 1_500_000,
  });

  await app.register(fastifyHelmet, {
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: false,
  });
  await app.register(fastifyCors, {
    origin: (origin, cb) => {
      if (!origin || config.corsOrigins.includes(origin)) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
  });
  await app.register(fastifyCookie);
  await app.register(fastifyRateLimit, {
    global: true,
    max: Number(process.env.RATE_LIMIT_MAX || 600),
    timeWindow: '1 minute',
    allowList: (req) => req.url.startsWith('/api/payments/paynow/webhook') || req.url.startsWith('/api/health'),
  });
  await app.register(fastifyMultipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 10 } });

  // If the web app has been built (apps/web/dist), serve it from the same origin.
  const webDist =
    config.nodeEnv !== 'test' && config.webDistDir && existsSync(resolve(config.webDistDir, 'index.html')) ? config.webDistDir : null;
  const webAssets = webDist ? resolve(webDist, 'assets') : null;

  const publicUploads = resolve(config.uploadDir, 'public');
  mkdirSync(publicUploads, { recursive: true });
  await app.register(fastifyStatic, {
    root: publicUploads,
    prefix: '/uploads/',
    decorateReply: false,
    cacheControl: true,
    maxAge: '7d',
  });

  // Hashed build assets are cached for a year; index.html is never cached.
  if (webDist) {
    await app.register(fastifyStatic, {
      root: webDist,
      prefix: '/',
      cacheControl: true,
      maxAge: '1h',
      setHeaders(reply, filePath) {
        if (filePath.endsWith('index.html')) reply.header('Cache-Control', 'no-cache');
        else if (webAssets && filePath.startsWith(webAssets)) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      },
    });
  }

  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (_req, body, done) => {
    done(null, body);
  });

  app.get('/api/health', async () => {
    await db.query('SELECT 1');
    return {
      status: 'ok',
      service: 'zaieats-api',
      version: '1.0.0',
      database: db.dialect,
      realtime: Boolean(ctx.realtime),
      time: new Date().toISOString(),
    };
  });

  await app.register(async (instance) => authRoutes(instance, ctx), { prefix: '/api/auth' });
  await app.register(async (instance) => publicRoutes(instance, ctx), { prefix: '/api' });
  await app.register(async (instance) => customerRoutes(instance, ctx), { prefix: '/api' });
  await app.register(async (instance) => orderRoutes(instance, ctx), { prefix: '/api' });
  await app.register(async (instance) => uploadRoutes(instance, ctx), { prefix: '/api' });
  await app.register(async (instance) => restaurantRoutes(instance, ctx), { prefix: '/api/restaurant' });
  await app.register(async (instance) => driverRoutes(instance, ctx), { prefix: '/api/driver' });
  await app.register(async (instance) => adminRoutes(instance, ctx), { prefix: '/api/admin' });

  app.setNotFoundHandler((req, reply) => {
    // Single-origin deployment: serve the built web app for non-API GET routes (SPA fallback).
    const isApiPath = req.url.startsWith('/api') || req.url.startsWith('/uploads') || req.url.startsWith('/socket.io');
    if (webDist && req.method === 'GET' && !isApiPath) {
      return reply.type('text/html').header('Cache-Control', 'no-cache').sendFile('index.html');
    }
    reply.code(404).send({ error: `Route ${req.method} ${req.url} was not found.`, code: 'NOT_FOUND' });
  });

  app.setErrorHandler((err: any, req, reply) => {
    if (err instanceof AppError) {
      return reply.code(err.status).send({ error: err.message, code: err.code, details: err.details });
    }
    if (err?.name === 'ZodError' || Array.isArray(err?.issues)) {
      return reply.code(400).send({ error: err.issues?.[0]?.message || 'Invalid request.', code: 'VALIDATION_ERROR', details: err.issues });
    }
    if (err?.statusCode === 429 || err?.code === 'FST_ERR_RATE_LIMIT') {
      return reply.code(429).send({ error: 'Too many requests. Please slow down and try again shortly.', code: 'RATE_LIMITED' });
    }
    if (err?.statusCode === 413 || err?.code === 'FST_REQ_FILE_TOO_LARGE') {
      return reply.code(413).send({ error: 'The request is too large.', code: 'PAYLOAD_TOO_LARGE' });
    }
    if (err?.code === '23505') {
      return reply.code(409).send({ error: 'That record already exists.', code: 'DUPLICATE' });
    }
    if (err?.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send({ error: err.message || 'Invalid request.', code: err.code || 'BAD_REQUEST' });
    }
    req.log.error({ err }, 'Unhandled request error');
    return reply.code(500).send({ error: 'Something went wrong on our side. Please try again.', code: 'INTERNAL_ERROR' });
  });

  app.addHook('onClose', async () => {
    ctx.dispatch.stopSweeper();
    await ctx.realtime.close();
    await db.close();
  });

  return { app, ctx };
}
