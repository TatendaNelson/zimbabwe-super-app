import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { buildApp } from './app.js';

dotenv.config({
  path: [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')],
  quiet: true,
});

async function main(): Promise<void> {
  const { app, ctx } = await buildApp();
  ctx.realtime.attach(app.server);
  await ctx.realtime.connectRedis();
  ctx.dispatch.startSweeper();

  const address = await app.listen({ port: ctx.config.port, host: ctx.config.host });
  console.log(`Zimbabwe Super App API listening on ${address}`);
  console.log(`Environment: ${ctx.config.nodeEnv} · Database: ${ctx.db.dialect} · Paynow: ${ctx.payments.paynow.isConfigured() ? 'configured' : 'not configured (cash only)'}`);

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    console.log(`\n[${signal}] shutting down…`);
    try {
      await app.close();
      process.exit(0);
    } catch (err) {
      console.error('Shutdown error', err);
      process.exit(1);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('Failed to start Zimbabwe Super App API:', err);
  process.exit(1);
});
