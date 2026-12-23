import type { AppConfig } from './config.js';
import type { Db } from './lib/db.js';
import { Realtime } from './realtime.js';
import { DispatchService } from './services/dispatch.js';
import { LedgerService } from './services/ledger.js';
import { NotificationService } from './services/notifications.js';
import { OrdersService } from './services/orders.js';
import { PaymentService } from './services/payments/index.js';
import type { PaynowProvider } from './services/payments/paynow.js';

export interface AppContext {
  config: AppConfig;
  db: Db;
  realtime: Realtime;
  notifications: NotificationService;
  payments: PaymentService;
  ledger: LedgerService;
  dispatch: DispatchService;
  orders: OrdersService;
}

export function createContext(db: Db, config: AppConfig, opts: { paynow?: PaynowProvider } = {}): AppContext {
  const realtime = new Realtime(db, config);
  const notifications = new NotificationService(db, config, realtime);
  const ledger = new LedgerService(db);
  const dispatch = new DispatchService(db, config, notifications, realtime, ledger);
  const payments = new PaymentService(db, config, notifications, realtime, opts.paynow, dispatch);
  const orders = new OrdersService(db, config, notifications, realtime, payments, dispatch);
  return { config, db, realtime, notifications, payments, ledger, dispatch, orders };
}
