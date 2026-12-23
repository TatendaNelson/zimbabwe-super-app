import type { Server as HttpServer } from 'node:http';
import { Server as IOServer, type Socket } from 'socket.io';
import type { AppConfig } from './config.js';
import type { Db } from './lib/db.js';
import { isValidLatLng } from './lib/geo.js';
import { newId, verifyAccessToken } from './lib/security.js';

interface SocketUser {
  id: string;
  role: string;
  name: string;
}

export class Realtime {
  private io: IOServer | null = null;
  private redisClients: Array<{ quit: () => Promise<unknown> }> = [];

  constructor(
    private readonly db: Db,
    private readonly config: AppConfig,
  ) {}

  attach(httpServer: HttpServer): IOServer {
    if (this.io) return this.io;
    const io = new IOServer(httpServer, {
      cors: { origin: this.config.corsOrigins, credentials: true },
      transports: ['websocket', 'polling'],
      pingInterval: 25_000,
      pingTimeout: 20_000,
    });
    this.io = io;

    io.use(async (socket, next) => {
      try {
        const token = String(socket.handshake.auth?.token || '');
        if (!token) return next(new Error('unauthorized'));
        const payload = verifyAccessToken(token, this.config);
        const result = await this.db.query<{ id: string; role: string; full_name: string; status: string }>(
          'SELECT id, role, full_name, status FROM users WHERE id = $1',
          [payload.sub],
        );
        const user = result.rows[0];
        if (!user || user.status !== 'active') return next(new Error('unauthorized'));
        (socket.data as { user?: SocketUser }).user = { id: user.id, role: user.role, name: user.full_name };
        return next();
      } catch {
        return next(new Error('unauthorized'));
      }
    });

    io.on('connection', (socket) => {
      void this.onConnection(socket);
    });

    return io;
  }

  async connectRedis(): Promise<void> {
    if (!this.io || !this.config.redisUrl) return;
    try {
      const { default: Redis } = await import('ioredis');
      const { createAdapter } = await import('@socket.io/redis-adapter');
      const pub = new Redis(this.config.redisUrl);
      const sub = pub.duplicate();
      this.io.adapter(createAdapter(pub, sub));
      this.redisClients = [pub, sub];
      console.log('[realtime] Redis adapter connected');
    } catch (err) {
      console.error('[realtime] Redis adapter unavailable, using in-memory adapter:', (err as Error).message);
    }
  }

  private async onConnection(socket: Socket): Promise<void> {
    const user = (socket.data as { user?: SocketUser }).user;
    if (!user) {
      socket.disconnect(true);
      return;
    }
    await socket.join(`user:${user.id}`);
    if (user.role === 'admin') await socket.join('admins');
    if (user.role === 'driver') await socket.join(`drivers:${user.id}`);
    if (user.role === 'restaurant_owner' || user.role === 'restaurant_staff') {
      const rows = await this.db.query<{ restaurant_id: string }>(
        `SELECT restaurant_id FROM restaurant_staff WHERE user_id = $1
         UNION SELECT id AS restaurant_id FROM restaurants WHERE owner_id = $1`,
        [user.id],
      );
      for (const row of rows.rows) await socket.join(`restaurant:${row.restaurant_id}`);
    }

    socket.on('order:subscribe', async (payload: { orderId?: string }, ack?: (res: { ok: boolean }) => void) => {
      try {
        const orderId = String(payload?.orderId || '');
        const allowed = await this.canViewOrder(user, orderId);
        if (allowed) {
          await socket.join(`order:${orderId}`);
          ack?.({ ok: true });
        } else {
          ack?.({ ok: false });
        }
      } catch {
        ack?.({ ok: false });
      }
    });

    socket.on('order:unsubscribe', async (payload: { orderId?: string }) => {
      if (payload?.orderId) await socket.leave(`order:${payload.orderId}`);
    });

    socket.on('driver:location', async (payload: { lat?: number; lng?: number }, ack?: (res: { ok: boolean }) => void) => {
      try {
        if (user.role !== 'driver') return ack?.({ ok: false });
        const lat = Number(payload?.lat);
        const lng = Number(payload?.lng);
        if (!isValidLatLng(lat, lng)) return ack?.({ ok: false });
        const ok = await this.recordDriverLocation(user.id, lat, lng);
        return ack?.({ ok });
      } catch {
        return ack?.({ ok: false });
      }
    });
  }

  private async canViewOrder(user: SocketUser, orderId: string): Promise<boolean> {
    if (!orderId) return false;
    if (user.role === 'admin') return true;
    const order = await this.db.query<{ customer_id: string; driver_id: string | null; restaurant_id: string }>(
      'SELECT customer_id, driver_id, restaurant_id FROM orders WHERE id = $1',
      [orderId],
    );
    const row = order.rows[0];
    if (!row) return false;
    if (row.customer_id === user.id || row.driver_id === user.id) return true;
    if (user.role === 'restaurant_owner' || user.role === 'restaurant_staff') {
      const staff = await this.db.query(
        `SELECT 1 FROM restaurant_staff WHERE restaurant_id = $1 AND user_id = $2
         UNION SELECT 1 FROM restaurants WHERE id = $1 AND owner_id = $2`,
        [row.restaurant_id, user.id],
      );
      return staff.rows.length > 0;
    }
    return false;
  }

  async recordDriverLocation(driverId: string, lat: number, lng: number): Promise<boolean> {
    const profile = await this.db.query<{ status: string; is_online: boolean }>(
      'SELECT status, is_online FROM driver_profiles WHERE user_id = $1',
      [driverId],
    );
    if (!profile.rows[0] || profile.rows[0].status !== 'approved') return false;
    await this.db.query(
      'UPDATE driver_profiles SET last_lat = $1, last_lng = $2, last_location_at = now(), updated_at = now() WHERE user_id = $3',
      [lat, lng, driverId],
    );
    const active = await this.db.query<{ id: string; order_id: string }>(
      `SELECT id, order_id FROM deliveries
       WHERE driver_id = $1 AND status IN ('accepted','arrived_at_restaurant','out_for_delivery')
       ORDER BY created_at DESC LIMIT 1`,
      [driverId],
    );
    const delivery = active.rows[0];
    if (delivery) {
      await this.db.query('INSERT INTO delivery_locations (id, delivery_id, lat, lng) VALUES ($1,$2,$3,$4)', [newId(), delivery.id, lat, lng]);
      this.emitOrderUpdate(delivery.order_id, 'order:location', {
        orderId: delivery.order_id,
        deliveryId: delivery.id,
        lat,
        lng,
        recordedAt: new Date().toISOString(),
      });
    }
    return true;
  }

  emitToUser(userId: string, event: string, payload: unknown): void {
    this.io?.to(`user:${userId}`).emit(event, payload);
  }

  emitToRestaurant(restaurantId: string, event: string, payload: unknown): void {
    this.io?.to(`restaurant:${restaurantId}`).emit(event, payload);
  }

  emitOrderUpdate(
    orderId: string,
    event: string,
    payload: unknown,
    extra: { userIds?: Array<string | null | undefined>; restaurantId?: string | null } = {},
  ): void {
    if (!this.io) return;
    const rooms = new Set<string>([`order:${orderId}`, 'admins']);
    for (const id of extra.userIds || []) if (id) rooms.add(`user:${id}`);
    if (extra.restaurantId) rooms.add(`restaurant:${extra.restaurantId}`);
    this.io.to([...rooms]).emit(event, payload);
  }

  async close(): Promise<void> {
    for (const client of this.redisClients) await client.quit().catch(() => undefined);
    this.redisClients = [];
    if (this.io) {
      await new Promise<void>((resolve) => this.io!.close(() => resolve()));
      this.io = null;
    }
  }
}
