import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { toInt, toNum } from '../lib/db.js';
import { badRequest, conflict, forbidden } from '../lib/errors.js';
import { isValidLatLng, normalizeZimbabwePhone } from '../lib/geo.js';
import { audit, parseWith, publicUser, requireRole, requireUser, type AuthUser } from '../lib/http.js';
import { encryptSensitive, newId } from '../lib/security.js';

const payoutMethods = ['ecocash', 'innbucks', 'bank'] as const;

const applySchema = z.object({
  fullName: z.string().trim().min(2).max(80).optional(),
  nationalId: z.string().trim().min(5, 'Enter your national ID number.').max(40),
  licenceNumber: z.string().trim().max(40).optional().nullable(),
  licenceExpiry: z.string().trim().max(20).optional().nullable(),
  vehicleType: z.enum(['bicycle', 'motorcycle', 'car']),
  vehicleRegistration: z.string().trim().max(30).optional().nullable(),
  vehicleMakeModel: z.string().trim().max(80).optional().nullable(),
  profilePhotoUrl: z.string().trim().max(500).optional().nullable(),
  idDocumentUrl: z.string().trim().min(1, 'Upload a copy of your national ID.').max(500),
  licenceDocumentUrl: z.string().trim().max(500).optional().nullable(),
  vehicleDocumentUrl: z.string().trim().max(500).optional().nullable(),
  emergencyContactName: z.string().trim().min(2, 'Enter an emergency contact.').max(80),
  emergencyContactPhone: z.string().trim().min(9, 'Enter a valid emergency contact number.').max(20),
  payoutMethod: z.enum(payoutMethods),
  payoutDetails: z.record(z.string(), z.string().max(120)).refine((v) => Object.keys(v).length > 0, 'Add payout details.'),
});

function mapProfile(p: any) {
  return {
    userId: p.user_id,
    fullName: p.full_name,
    phone: p.phone,
    email: p.email || null,
    vehicleType: p.vehicle_type,
    vehicleRegistration: p.vehicle_registration || null,
    vehicleMakeModel: p.vehicle_make_model || null,
    profilePhotoUrl: p.profile_photo_url || null,
    idDocumentUrl: p.id_document_url || null,
    licenceDocumentUrl: p.licence_document_url || null,
    vehicleDocumentUrl: p.vehicle_document_url || null,
    emergencyContactName: p.emergency_contact_name,
    emergencyContactPhone: p.emergency_contact_phone,
    payoutMethod: p.payout_method,
    status: p.status,
    rejectionReason: p.rejection_reason || null,
    isOnline: Boolean(p.is_online),
    lastLat: p.last_lat === null || p.last_lat === undefined ? null : toNum(p.last_lat),
    lastLng: p.last_lng === null || p.last_lng === undefined ? null : toNum(p.last_lng),
    lastLocationAt: p.last_location_at || null,
    rating: toNum(p.rating),
    ratingCount: toInt(p.rating_count),
    totalDeliveries: toInt(p.total_deliveries),
    approvedAt: p.approved_at || null,
    createdAt: p.created_at,
  };
}

async function findProfile(ctx: AppContext, userId: string): Promise<any | null> {
  const res = await ctx.db.query<any>(
    `SELECT dp.*, u.full_name, u.phone, u.email, u.role, u.status AS user_status
     FROM driver_profiles dp JOIN users u ON u.id = dp.user_id WHERE dp.user_id = $1`,
    [userId],
  );
  return res.rows[0] || null;
}

async function requireDriver(req: any, ctx: AppContext): Promise<{ user: AuthUser; profile: any }> {
  const user = await requireUser(req, ctx);
  requireRole(user, 'driver');
  const profile = await findProfile(ctx, user.id);
  if (!profile) throw forbidden('No driver profile is linked to this account.', 'NO_DRIVER_PROFILE');
  if (profile.status !== 'approved') {
    throw forbidden(profile.status === 'pending' ? 'Your driver application is still awaiting approval.' : 'Your driver account is not active.', 'DRIVER_NOT_APPROVED');
  }
  return { user, profile };
}

export async function driverRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { db, config } = ctx;

  app.post('/apply', async (req, reply) => {
    const user = await requireUser(req, ctx);
    if (!['customer', 'driver'].includes(user.role)) throw forbidden('Only customer accounts can apply to become riders.');
    const body = parseWith<z.infer<typeof applySchema>>(applySchema, req.body);
    const me = (await db.query<any>('SELECT * FROM users WHERE id = $1', [user.id])).rows[0];
    if (!me.phone || !me.phone_verified) throw badRequest('PHONE_VERIFICATION_REQUIRED', 'Verify your phone number before applying to ride.');
    if (body.vehicleType !== 'bicycle' && !body.licenceNumber) throw badRequest('LICENCE_REQUIRED', 'Enter your driver’s licence number for a motorcycle or car.');
    if (body.vehicleType !== 'bicycle' && !body.vehicleRegistration) throw badRequest('VEHICLE_REGISTRATION_REQUIRED', 'Enter your vehicle registration number.');
    if (body.vehicleType !== 'bicycle' && !body.licenceDocumentUrl) throw badRequest('LICENCE_DOCUMENT_REQUIRED', 'Upload a photo of your driver’s licence.');
    const emergencyPhone = normalizeZimbabwePhone(body.emergencyContactPhone);
    if (!emergencyPhone) throw badRequest('INVALID_EMERGENCY_PHONE', 'Enter a valid Zimbabwean phone number for your emergency contact.');
    const existing = await findProfile(ctx, user.id);
    if (existing && existing.status !== 'rejected') {
      throw conflict(existing.status === 'pending' ? 'Your driver application is already under review.' : 'You are already an approved Zimbabwe Super App rider.', 'APPLICATION_EXISTS');
    }
    const enc = (v: string) => encryptSensitive(v, config);
    const params = [
      enc(body.nationalId),
      body.licenceNumber ? enc(body.licenceNumber) : null,
      body.licenceExpiry || null,
      body.vehicleType,
      body.vehicleRegistration || null,
      body.vehicleMakeModel || null,
      body.profilePhotoUrl || null,
      body.idDocumentUrl,
      body.licenceDocumentUrl || null,
      body.vehicleDocumentUrl || null,
      body.emergencyContactName,
      emergencyPhone,
      body.payoutMethod,
      enc(JSON.stringify(body.payoutDetails)),
    ];
    await db.tx(async (tx) => {
      if (body.fullName) await tx.query('UPDATE users SET full_name = $1, updated_at = now() WHERE id = $2', [body.fullName, user.id]);
      if (existing) {
        await tx.query(
          `UPDATE driver_profiles SET national_id_encrypted=$1, licence_number_encrypted=$2, licence_expiry=$3, vehicle_type=$4, vehicle_registration=$5,
             vehicle_make_model=$6, profile_photo_url=$7, id_document_url=$8, licence_document_url=$9, vehicle_document_url=$10,
             emergency_contact_name=$11, emergency_contact_phone=$12, payout_method=$13, payout_details_encrypted=$14,
             status='pending', rejection_reason=NULL, updated_at=now() WHERE user_id=$15`,
          [...params, user.id],
        );
      } else {
        await tx.query(
          `INSERT INTO driver_profiles (user_id, national_id_encrypted, licence_number_encrypted, licence_expiry, vehicle_type, vehicle_registration,
             vehicle_make_model, profile_photo_url, id_document_url, licence_document_url, vehicle_document_url, emergency_contact_name,
             emergency_contact_phone, payout_method, payout_details_encrypted, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'pending')`,
          [user.id, ...params],
        );
      }
    });
    await audit(ctx, { actorId: user.id, actorRole: user.role, action: 'driver.apply', entityType: 'driver', entityId: user.id, metadata: { vehicleType: body.vehicleType }, ip: req.ip });
    const fresh = await findProfile(ctx, user.id);
    return reply.code(201).send({ application: mapProfile(fresh) });
  });

  app.get('/application', async (req) => {
    const user = await requireUser(req, ctx);
    const profile = await findProfile(ctx, user.id);
    return { application: profile ? mapProfile(profile) : null };
  });

  app.get('/me', async (req) => {
    const { user, profile } = await requireDriver(req, ctx);
    const full = await db.query<any>('SELECT * FROM users WHERE id = $1', [user.id]);
    return { driver: mapProfile(profile), user: publicUser(full.rows[0]), earnings: await ctx.dispatch.driverEarnings(user.id) };
  });

  app.patch('/me', async (req) => {
    const { user, profile } = await requireDriver(req, ctx);
    const body = parseWith<{ profilePhotoUrl?: string | null; emergencyContactName?: string; emergencyContactPhone?: string; payoutMethod?: 'ecocash' | 'innbucks' | 'bank'; payoutDetails?: Record<string, string> }>(
      z.object({
        profilePhotoUrl: z.string().trim().max(500).nullable().optional(),
        emergencyContactName: z.string().trim().min(2).max(80).optional(),
        emergencyContactPhone: z.string().trim().min(9).max(20).optional(),
        payoutMethod: z.enum(payoutMethods).optional(),
        payoutDetails: z.record(z.string(), z.string().max(120)).optional(),
      }),
      req.body,
    );
    let emergencyPhone: string | null = null;
    if (body.emergencyContactPhone) {
      emergencyPhone = normalizeZimbabwePhone(body.emergencyContactPhone);
      if (!emergencyPhone) throw badRequest('INVALID_EMERGENCY_PHONE', 'Enter a valid Zimbabwean phone number.');
    }
    await db.query(
      `UPDATE driver_profiles SET
         profile_photo_url = CASE WHEN $1::boolean THEN $2 ELSE profile_photo_url END,
         emergency_contact_name = COALESCE($3, emergency_contact_name),
         emergency_contact_phone = COALESCE($4, emergency_contact_phone),
         payout_method = COALESCE($5, payout_method),
         payout_details_encrypted = COALESCE($6, payout_details_encrypted),
         updated_at = now() WHERE user_id = $7`,
      [body.profilePhotoUrl !== undefined, body.profilePhotoUrl || null, body.emergencyContactName ?? null, emergencyPhone, body.payoutMethod ?? null, body.payoutDetails ? encryptSensitive(JSON.stringify(body.payoutDetails), config) : null, user.id],
    );
    const fresh = await findProfile(ctx, user.id);
    return { driver: mapProfile(fresh) };
  });

  app.post('/status', async (req) => {
    const { user, profile } = await requireDriver(req, ctx);
    const body = parseWith<{ isOnline: boolean; lat?: number; lng?: number }>(
      z.object({ isOnline: z.boolean(), lat: z.number().min(-90).max(90).optional(), lng: z.number().min(-180).max(180).optional() }),
      req.body,
    );
    if (!body.isOnline) {
      const active = await db.query(
        "SELECT 1 FROM deliveries WHERE driver_id = $1 AND status IN ('accepted','arrived_at_restaurant','out_for_delivery') LIMIT 1",
        [user.id],
      );
      if (active.rows[0]) throw conflict('Finish your active delivery before going offline.', 'ACTIVE_DELIVERY');
      await db.query('UPDATE driver_profiles SET is_online = FALSE, updated_at = now() WHERE user_id = $1', [user.id]);
      return { isOnline: false };
    }
    const hasCoords = body.lat !== undefined && body.lng !== undefined && isValidLatLng(body.lat, body.lng);
    const lat = hasCoords ? body.lat! : profile.last_lat === null ? null : toNum(profile.last_lat);
    const lng = hasCoords ? body.lng! : profile.last_lng === null ? null : toNum(profile.last_lng);
    if (lat === null || lng === null) throw badRequest('LOCATION_REQUIRED', 'Turn on location access so we can find deliveries near you.');
    await db.query('UPDATE driver_profiles SET is_online = TRUE, last_lat = $1, last_lng = $2, last_location_at = now(), updated_at = now() WHERE user_id = $3', [lat, lng, user.id]);

    // Kick dispatch for any orders that were waiting for a rider.
    const waiting = await db.query<any>(
      `SELECT o.id FROM orders o WHERE o.status IN ('preparing','ready_for_pickup') AND o.driver_id IS NULL
         AND NOT EXISTS (SELECT 1 FROM deliveries d WHERE d.order_id = o.id AND d.status IN ('offered','accepted','arrived_at_restaurant','out_for_delivery'))
       ORDER BY o.created_at ASC LIMIT 5`,
    );
    for (const row of waiting.rows) await ctx.dispatch.offerNextDriver(row.id).catch(() => undefined);
    return { isOnline: true, lat, lng };
  });

  app.post('/location', async (req) => {
    const { user } = await requireDriver(req, ctx);
    const body = parseWith<{ lat: number; lng: number }>(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }), req.body);
    const ok = await ctx.realtime.recordDriverLocation(user.id, body.lat, body.lng);
    if (!ok) throw badRequest('LOCATION_REJECTED', 'Location could not be recorded.');
    return { ok: true };
  });

  app.get('/offers', async (req) => {
    const { user } = await requireDriver(req, ctx);
    return { offers: await ctx.dispatch.listOffersForDriver(user.id) };
  });

  app.post('/offers/:id/accept', async (req) => {
    const { user } = await requireDriver(req, ctx);
    const { id } = req.params as { id: string };
    const result = await ctx.dispatch.acceptOffer(id, user.id);
    return { ...result, active: await ctx.dispatch.activeDeliveryForDriver(user.id) };
  });

  app.post('/offers/:id/reject', async (req) => {
    const { user } = await requireDriver(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ reason?: string }>(z.object({ reason: z.string().trim().max(200).optional() }), req.body ?? {});
    return ctx.dispatch.rejectOffer(id, user.id, body.reason);
  });

  app.get('/active', async (req) => {
    const { user } = await requireDriver(req, ctx);
    return { delivery: await ctx.dispatch.activeDeliveryForDriver(user.id) };
  });

  app.post('/deliveries/:id/arrived', async (req) => {
    const { user } = await requireDriver(req, ctx);
    const { id } = req.params as { id: string };
    return ctx.dispatch.markArrived(id, user.id);
  });

  app.post('/deliveries/:id/picked-up', async (req) => {
    const { user } = await requireDriver(req, ctx);
    const { id } = req.params as { id: string };
    return ctx.dispatch.markPickedUp(id, user.id);
  });

  app.post('/deliveries/:id/complete', async (req) => {
    const { user } = await requireDriver(req, ctx);
    const { id } = req.params as { id: string };
    const body = parseWith<{ code: string }>(z.object({ code: z.string().trim().regex(/^\d{4}$/, 'Enter the customer’s 4-digit delivery code.') }), req.body);
    return ctx.dispatch.completeDelivery(id, user.id, body.code);
  });

  app.get('/history', async (req) => {
    const { user } = await requireDriver(req, ctx);
    return { deliveries: await ctx.dispatch.driverHistory(user.id) };
  });

  app.get('/earnings', async (req) => {
    const { user } = await requireDriver(req, ctx);
    return { earnings: await ctx.dispatch.driverEarnings(user.id) };
  });
}
