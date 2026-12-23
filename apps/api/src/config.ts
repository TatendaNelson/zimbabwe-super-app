import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  host: string;
  appUrl: string;
  apiPublicUrl: string;
  corsOrigins: string[];
  dataDir: string;
  uploadDir: string;
  /** Optional folder with the built web app (apps/web/dist) for single-origin deployments. */
  webDistDir?: string;
  databaseUrl?: string;
  redisUrl?: string;
  jwtSecret: string;
  encryptionKey: string;
  devEchoOtp: boolean;
  offerTtlSeconds: number;
  dispatchSweepMs: number;
  defaultCommissionRate: number;
  driverBasePayCents: number;
  driverPerKmCents: number;
  driverMaxActiveDeliveries: number;
  paynow: {
    integrationId?: string;
    integrationKey?: string;
    resultUrl: string;
    returnUrl: string;
    initiateUrl: string;
  };
  whatsapp: {
    token?: string;
    phoneNumberId?: string;
    otpTemplate?: string;
    notifyTemplate?: string;
    apiVersion: string;
  };
  twilio: {
    accountSid?: string;
    authToken?: string;
    fromNumber?: string;
  };
  googleClientId?: string;
  seedDemo: boolean;
}

function num(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnv = (env.NODE_ENV as AppConfig['nodeEnv']) || 'development';
  const isProduction = nodeEnv === 'production';
  const root = resolve(process.cwd(), '../..');
  const dataDir = env.DATA_DIR ? resolve(env.DATA_DIR) : resolve(process.cwd(), '../../data');
  const uploadDir = env.UPLOAD_DIR ? resolve(env.UPLOAD_DIR) : resolve(dataDir, 'uploads');
  const appUrl = (env.APP_URL || 'http://localhost:5173').replace(/\/$/, '');
  const apiPublicUrl = (env.API_PUBLIC_URL || 'http://localhost:3001').replace(/\/$/, '');
  const devFallbackSecret = 'zaieats-local-dev-jwt-secret-do-not-use-in-production-2026';

  const config: AppConfig = {
    nodeEnv,
    isProduction,
    port: num(env.PORT, 3001),
    host: env.HOST || '0.0.0.0',
    appUrl,
    apiPublicUrl,
    corsOrigins: (env.CORS_ORIGINS || `${appUrl},http://localhost:5173,http://127.0.0.1:5173`)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    dataDir: dataDir || root + '/data',
    uploadDir,
    webDistDir: env.WEB_DIST_DIR ? resolve(env.WEB_DIST_DIR) : resolve(process.cwd(), '../../apps/web/dist'),
    databaseUrl: env.DATABASE_URL || undefined,
    redisUrl: env.REDIS_URL || undefined,
    jwtSecret: env.JWT_SECRET || devFallbackSecret,
    encryptionKey: env.ENCRYPTION_KEY || devFallbackSecret,
    devEchoOtp: bool(env.DEV_ECHO_OTP, !isProduction),
    offerTtlSeconds: num(env.OFFER_TTL_SECONDS, 45),
    dispatchSweepMs: num(env.DISPATCH_SWEEP_MS, 10_000),
    defaultCommissionRate: num(env.DEFAULT_COMMISSION_RATE, 0.10),
    driverBasePayCents: num(env.DRIVER_BASE_PAY_CENTS, 60),
    driverPerKmCents: num(env.DRIVER_PER_KM_CENTS, 16),
    driverMaxActiveDeliveries: num(env.DRIVER_MAX_ACTIVE_DELIVERIES, 1),
    paynow: {
      integrationId: env.PAYNOW_INTEGRATION_ID || undefined,
      integrationKey: env.PAYNOW_INTEGRATION_KEY || undefined,
      resultUrl: env.PAYNOW_RESULT_URL || `${apiPublicUrl}/api/payments/paynow/webhook`,
      returnUrl: env.PAYNOW_RETURN_URL || `${appUrl}/payment/return`,
      initiateUrl: env.PAYNOW_INITIATE_URL || 'https://www.paynow.co.zw/interface/initiatetransaction',
    },
    whatsapp: {
      token: env.WHATSAPP_TOKEN || undefined,
      phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID || undefined,
      otpTemplate: env.WHATSAPP_OTP_TEMPLATE || undefined,
      notifyTemplate: env.WHATSAPP_NOTIFY_TEMPLATE || undefined,
      apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    },
    twilio: {
      accountSid: env.TWILIO_ACCOUNT_SID || undefined,
      authToken: env.TWILIO_AUTH_TOKEN || undefined,
      fromNumber: env.TWILIO_FROM_NUMBER || undefined,
    },
    googleClientId: env.GOOGLE_CLIENT_ID || undefined,
    seedDemo: bool(env.SEED_DEMO, true),
  };

  if (isProduction) {
    if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
      throw new Error('JWT_SECRET must be set to at least 32 characters in production');
    }
    if (!env.ENCRYPTION_KEY || env.ENCRYPTION_KEY.length < 32) {
      throw new Error('ENCRYPTION_KEY must be set to at least 32 characters in production');
    }
    if (!env.DATABASE_URL) {
      throw new Error('DATABASE_URL is required in production (PGlite is for local development only)');
    }
    if (config.devEchoOtp) {
      throw new Error('DEV_ECHO_OTP must be disabled in production');
    }
  }

  return { ...config, ...overrides };
}

export function encryptionKeyBytes(config: Pick<AppConfig, 'encryptionKey'>): Buffer {
  // Accept a 32-byte base64/hex key, otherwise derive 32 bytes deterministically.
  const raw = config.encryptionKey;
  try {
    const b64 = Buffer.from(raw, 'base64');
    if (b64.length === 32) return b64;
  } catch {
    /* ignore */
  }
  return createHash('sha256').update(raw).digest();
}
