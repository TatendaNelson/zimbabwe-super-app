import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { toInt } from '../lib/db.js';
import { notFound, unauthorized } from '../lib/errors.js';
import { parseWith, requireUser } from '../lib/http.js';

const cartItemSchema = z.object({
  menuItemId: z.string().min(1),
  quantity: z.number().int().min(1).max(50),
  optionIds: z.array(z.string()).max(20).optional(),
  specialInstructions: z.string().max(300).optional(),
});

const quoteSchema = z.object({
  restaurantId: z.string().min(1),
  addressId: z.string().min(1),
  items: z.array(cartItemSchema).min(1, 'Your cart is empty.').max(40),
  voucherCode: z.string().trim().max(40).optional().nullable(),
});

const createOrderSchema = quoteSchema.extend({
  paymentMethod: z.enum(['cash', 'ecocash', 'onemoney', 'innbucks', 'card', 'zipit', 'bank_transfer']),
  customerNote: z.string().trim().max(500).optional().nullable(),
});

const parcelBaseSchema = z.object({
  pickupAddress: z.string().trim().min(4).max(300),
  pickupLat: z.number().min(-90).max(90),
  pickupLng: z.number().min(-180).max(180),
  addressId: z.string().min(1),
  parcelSize: z.enum(['document', 'small', 'medium', 'large']),
  description: z.string().trim().max(500).optional().nullable(),
  scheduledFor: z.string().datetime().optional().nullable(),
});

const parcelQuoteSchema = parcelBaseSchema;
const parcelCreateSchema = parcelBaseSchema.extend({
  paymentMethod: z.enum(['cash', 'ecocash', 'onemoney', 'innbucks', 'card', 'zipit', 'bank_transfer']),
});

const reviewSchema = z.object({
  restaurantRating: z.number().int().min(1).max(5),
  driverRating: z.number().int().min(1).max(5).optional().nullable(),
  restaurantComment: z.string().trim().max(1000).optional().nullable(),
  driverComment: z.string().trim().max(1000).optional().nullable(),
});

export async function orderRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  app.get('/config', async () => ({
    brand: 'Zimbabwe Super App',
    tagline: 'One Platform. Everyday Needs. Connected Local Commerce.',
    currency: 'USD',
    city: 'Harare',
    paynowConfigured: ctx.payments.paynow.isConfigured(),
    zipitConfigured: ctx.payments.zipit.isConfigured(),
    bankTransferConfigured: ctx.payments.bankTransfer.isConfigured(),
    googleClientId: config.googleClientId || null,
    whatsappConfigured: ctx.notifications.whatsappEnabled,
    smsConfigured: ctx.notifications.twilioEnabled,
    otpDevMode: config.devEchoOtp,
    supportPhone: process.env.SUPPORT_PHONE || '+263771000001',
    supportWhatsApp: process.env.SUPPORT_WHATSAPP || '',
  }));

  app.get('/payments/methods', async () => ({ methods: ctx.payments.methods() }));

  /** The five service verticals from the Zimbabwe Super App business plan. */
  app.get('/verticals', async () => {
    const counts = await db.query<{ vertical: string; count: string }>(
      "SELECT vertical, COUNT(*)::int AS count FROM restaurants WHERE status = 'approved' GROUP BY vertical",
    );
    const byVertical = new Map(counts.rows.map((r) => [r.vertical, toInt(r.count)]));
    return {
      verticals: [
        { id: 'food', label: 'Food Delivery', tagline: 'Restaurants, fast food, takeaways, cafes, bakeries.', cover: '/images/verticals/food.svg', merchantCount: byVertical.get('food') || 0 },
        { id: 'groceries', label: 'Groceries', tagline: 'Supermarkets, fresh produce, butcheries, essentials.', cover: '/images/verticals/groceries.svg', merchantCount: byVertical.get('groceries') || 0 },
        { id: 'retail', label: 'Retail & Shopping', tagline: 'Clothing, electronics, furniture, beauty products.', cover: '/images/verticals/retail.svg', merchantCount: byVertical.get('retail') || 0 },
        { id: 'parcel', label: 'Parcel & Courier', tagline: 'Documents, small packages, B2B, scheduled drops.', cover: '/images/verticals/parcel.svg', merchantCount: byVertical.get('parcel') || 0, href: '/parcel' },
        { id: 'services', label: 'More Services', tagline: 'Laundry, flowers, gifts, shopping errands.', cover: '/images/verticals/services.svg', merchantCount: byVertical.get('services') || 0 },
      ],
    };
  });

  app.post('/parcels/quote', async (req) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<z.infer<typeof parcelQuoteSchema>>(parcelQuoteSchema, req.body);
    return { quote: await ctx.orders.quoteParcel(user.id, body) };
  });

  app.post('/parcels', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<z.infer<typeof parcelCreateSchema>>(parcelCreateSchema, req.body);
    const result = await ctx.orders.createParcelOrder(user.id, body);
    return reply.code(201).send(result);
  });

  app.post('/orders/quote', async (req) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<z.infer<typeof quoteSchema>>(quoteSchema, req.body);
    return { quote: await ctx.orders.quote(user.id, body) };
  });

  app.post('/orders', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<z.infer<typeof createOrderSchema>>(createOrderSchema, req.body);
    const result = await ctx.orders.createOrder(user.id, body);
    return reply.code(201).send(result);
  });

  app.get('/orders', async (req) => {
    const user = await requireUser(req, ctx);
    return { orders: await ctx.orders.listCustomerOrders(user.id) };
  });

  app.get('/orders/:id', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    return { order: await ctx.orders.getOrderDetail(id, user) };
  });

  app.post('/orders/:id/cancel', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ reason: string }>(z.object({ reason: z.string().trim().max(300).default('Changed my mind') }), req.body ?? {});
    return { order: await ctx.orders.cancelOrder(id, user, body.reason) };
  });

  app.post('/orders/:id/review', async (req, reply) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<z.infer<typeof reviewSchema>>(reviewSchema, req.body);
    const review = await ctx.orders.createReview(id, user.id, body);
    return reply.code(201).send({ review, order: await ctx.orders.getOrderDetail(id, user) });
  });

  app.post('/orders/:id/pay', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const payment = await ctx.orders.retryPayment(id, user.id);
    return { payment, order: await ctx.orders.getOrderDetail(id, user) };
  });

  app.get('/payments/:id', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const res = await db.query<any>('SELECT p.*, o.customer_id FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.id = $1', [id]);
    const payment = res.rows[0];
    if (!payment) throw notFound('Payment not found.');
    if (user.role !== 'admin' && payment.customer_id !== user.id) throw unauthorized();
    return { payment: ctx.payments.publicPayment(payment) };
  });

  app.post('/payments/:id/poll', async (req) => {
    const user = await requireUser(req, ctx);
    const { id } = req.params as { id: string };
    const payment = await ctx.payments.pollPayment(id, user);
    return { payment };
  });

  app.post('/payments/resolve', async (req) => {
    const user = await requireUser(req, ctx);
    const body = parseWith<{ reference: string }>(z.object({ reference: z.string().trim().min(3).max(80) }), req.body);
    const payment = await ctx.payments.findPaymentByReference(body.reference);
    if (!payment) throw notFound('No payment matches that reference.');
    const order = await db.query<any>('SELECT customer_id FROM orders WHERE id = $1', [payment.order_id]);
    if (user.role !== 'admin' && order.rows[0]?.customer_id !== user.id) throw notFound('No payment matches that reference.');
    const polled = await ctx.payments.pollPayment(payment.id, user);
    return { payment: polled, orderId: payment.order_id };
  });

  /**
   * Paynow result URL. Raw URL-encoded body is verified against SHA-512 hash.
   * Paynow expects the literal text "ok" for accepted status updates.
   */
  app.post('/payments/paynow/webhook', { config: { rateLimit: false } }, async (req, reply) => {
    try {
      const raw = typeof req.body === 'string' ? req.body : new URLSearchParams(req.body as Record<string, string>).toString();
      if (!raw) return reply.code(400).type('text/plain').send('error');
      await ctx.payments.handlePaynowWebhook(raw);
      return reply.code(200).type('text/plain').send('ok');
    } catch (err) {
      req.log.warn({ err: (err as Error).message }, 'paynow webhook rejected');
      return reply.code(400).type('text/plain').send('error');
    }
  });

  // Expose the webhook URL builder for docs/tests without leaking secrets.
  app.get('/payments/paynow/webhook', async () => ({ configured: ctx.payments.paynow.isConfigured(), resultUrl: config.paynow.resultUrl }));
}
