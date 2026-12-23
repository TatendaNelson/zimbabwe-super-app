import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Banknote,
  BellRing,
  Bike,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Navigation,
  PackageCheck,
  Phone,
  Power,
  RefreshCw,
  ShieldCheck,
  Star,
  Store,
  Timer,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { ApiError, errorMessage, get, post } from '../../lib/api';
import { distanceKm, money, PAYMENT_METHOD_LABELS, timeAgo } from '../../lib/format';
import { useAsync, useCountdown, usePolling } from '../../lib/hooks';
import { useSocket, useSocketEvent } from '../../lib/socket';
import { useToast } from '../../lib/toast';
import type { ActiveDelivery, DispatchOffer, DriverEarnings } from '../../lib/types';
import { Alert, Button, ErrorState, Skeleton, cx } from '../../components/ui';
import { useDriverPortal } from './DriverPortal';

/* ------------------------------- helpers ------------------------------- */

function getPosition(): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Location is not supported on this device.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      (err) => {
        if (err.code === err.PERMISSION_DENIED) reject(new Error('Location permission was denied. Allow location access for Zimbabwe Super App in your browser settings, then try again.'));
        else if (err.code === err.TIMEOUT) reject(new Error('Getting your location timed out. Move somewhere with a clearer view of the sky and try again.'));
        else reject(new Error('We could not determine your location. Turn on GPS / location services and try again.'));
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 20_000 },
    );
  });
}

function mapsDir(lat: number, lng: number, vehicle: string): string {
  const mode = vehicle === 'bicycle' ? 'bicycling' : 'driving';
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=${mode}`;
}

function whatsappHref(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(text)}`;
}

function formatCountdown(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/* ------------------------------- Offer card ------------------------------- */

function OfferCard({
  offer,
  busy,
  onAccept,
  onDecline,
  onExpired,
}: {
  offer: DispatchOffer;
  busy: 'accept' | 'decline' | null;
  onAccept: () => void;
  onDecline: () => void;
  onExpired: () => void;
}) {
  const remaining = useCountdown(offer.expiresAt, onExpired);
  const urgent = remaining <= 10;
  const pct = Math.max(0, Math.min(100, (remaining / 45) * 100));

  return (
    <article className={cx('overflow-hidden rounded-3xl border bg-white shadow-lift transition', urgent ? 'border-clay-400' : 'border-forest-900/[0.08]')}>
      {/* Pay + timer */}
      <div className="flex items-center justify-between gap-3 bg-forest-900 px-4 py-3.5 text-cream-50 sm:px-5">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-maize-300">You earn</p>
          <p className="mt-0.5 font-display text-[32px] font-semibold leading-none text-white">{money(offer.driverPayCents)}</p>
          <p className="mt-1 text-[12px] text-cream-200/70">
            Order #{offer.orderNumber} · {offer.itemCount} item{offer.itemCount === 1 ? '' : 's'}
          </p>
        </div>
        <div className="text-right">
          <span className={cx('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-extrabold tabular-nums', urgent ? 'bg-clay-500 text-white' : 'bg-white/10 text-maize-300')}>
            <Timer className="h-4 w-4" /> {formatCountdown(remaining)}
          </span>
          <p className="mt-1.5 text-[11.5px] text-cream-200/65">to respond</p>
        </div>
      </div>
      <div className="h-1 w-full bg-forest-900/10">
        <div className={cx('h-full transition-all duration-1000 ease-linear', urgent ? 'bg-clay-500' : 'bg-maize-400')} style={{ width: `${pct}%` }} />
      </div>

      <div className="space-y-3 px-4 py-4 sm:px-5">
        {/* Route */}
        <div className="relative space-y-3 pl-6">
          <span className="absolute left-[9px] top-2 h-[calc(100%-22px)] w-0.5 rounded bg-forest-900/15" aria-hidden />
          <div className="relative">
            <span className="absolute -left-6 top-1 grid h-5 w-5 place-items-center rounded-full bg-forest-800 text-maize-300">
              <Store className="h-3 w-3" />
            </span>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Pick up · {offer.distanceToRestaurantKm.toFixed(1)} km away</p>
            <p className="mt-0.5 text-[15px] font-extrabold leading-tight text-forest-900">{offer.restaurantName}</p>
            <p className="text-[12.5px] text-ink-soft">
              {offer.restaurantAddress}, {offer.pickupSuburb}
            </p>
          </div>
          <div className="relative">
            <span className="absolute -left-6 top-1 grid h-5 w-5 place-items-center rounded-full bg-clay-500 text-white">
              <MapPin className="h-3 w-3" />
            </span>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Drop off · {offer.deliveryDistanceKm.toFixed(1)} km trip</p>
            <p className="mt-0.5 text-[15px] font-extrabold leading-tight text-forest-900">{offer.dropoffSuburb}</p>
            {offer.dropoffLandmark ? <p className="text-[12.5px] text-ink-soft">Landmark: {offer.dropoffLandmark}</p> : null}
          </div>
        </div>

        <p className="rounded-xl bg-cream-100 px-3 py-2 text-[12.5px] leading-snug text-ink-soft">
          <span className="font-bold text-forest-900">Order:</span> {offer.itemsSummary || `${offer.itemCount} items`}
        </p>
        {offer.note ? (
          <p className="rounded-xl border border-maize-200 bg-maize-50 px-3 py-2 text-[12.5px] font-semibold leading-snug text-maize-900">
            <span className="font-extrabold">Customer note:</span> {offer.note}
          </p>
        ) : null}

        <div className="flex gap-2.5">
          <Button variant="secondary" size="lg" className="flex-1" onClick={onDecline} loading={busy === 'decline'} disabled={busy === 'accept'} icon={X}>
            Decline
          </Button>
          <Button size="lg" className="flex-[1.4]" onClick={onAccept} loading={busy === 'accept'} disabled={busy === 'decline'} icon={CheckCircle2}>
            Accept · {money(offer.driverPayCents)}
          </Button>
        </div>
      </div>
    </article>
  );
}

/* ------------------------------- Active delivery panel ------------------------------- */

function ActiveDeliveryPanel({
  delivery,
  vehicleType,
  busy,
  onArrived,
  onPickedUp,
  onComplete,
}: {
  delivery: ActiveDelivery;
  vehicleType: string;
  busy: string | null;
  onArrived: () => void;
  onPickedUp: () => void;
  onComplete: (code: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  const stepIndex = delivery.status === 'accepted' ? 0 : delivery.status === 'arrived_at_restaurant' ? 1 : 2;
  const steps = [
    { label: 'To restaurant', icon: Navigation },
    { label: 'Collect order', icon: PackageCheck },
    { label: 'Deliver', icon: CheckCircle2 },
  ];
  const orderReady = delivery.orderStatus === 'ready_for_pickup';
  const isCash = delivery.paymentMethod === 'cash' && delivery.cashToCollect > 0;

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{4}$/.test(code)) {
      setCodeError('Enter the 4-digit code from the customer.');
      return;
    }
    setCodeError(null);
    const res = await onComplete(code);
    if (res.ok) {
      setCode('');
    } else if (res.error) {
      setCodeError(res.error);
    }
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-forest-900/[0.08] bg-white shadow-lift">
      <header className="flex flex-wrap items-center justify-between gap-2 bg-forest-800 px-4 py-3 text-cream-50 sm:px-5">
        <div className="flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-maize-400 opacity-70" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-maize-400" />
          </span>
          <p className="text-[14px] font-extrabold">Active delivery · #{delivery.orderNumber}</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-[12.5px] font-extrabold text-maize-300">
          <Wallet className="h-3.5 w-3.5" /> You earn {money(delivery.driverPayCents)}
        </span>
      </header>

      {/* Stepper */}
      <div className="border-b border-forest-900/[0.06] bg-cream-50 px-4 py-4 sm:px-5">
        <ol className="flex items-center">
          {steps.map((s, i) => {
            const done = i < stepIndex;
            const current = i === stepIndex;
            return (
              <li key={s.label} className={cx('flex items-center', i < steps.length - 1 && 'flex-1')}>
                <div className="flex flex-col items-center gap-1">
                  <span
                    className={cx(
                      'grid h-9 w-9 place-items-center rounded-full text-[13px] font-extrabold transition',
                      done ? 'bg-forest-700 text-white' : current ? 'bg-clay-500 text-white ring-4 ring-clay-500/15' : 'bg-forest-900/[0.07] text-ink-mute',
                    )}
                  >
                    {done ? <CheckCircle2 className="h-[18px] w-[18px]" /> : <s.icon className="h-[18px] w-[18px]" />}
                  </span>
                  <span className={cx('text-[11px] font-bold sm:text-[12px]', current ? 'text-clay-700' : done ? 'text-forest-700' : 'text-ink-mute')}>{s.label}</span>
                </div>
                {i < steps.length - 1 ? <span className={cx('mx-2 mb-5 h-0.5 flex-1 rounded', i < stepIndex ? 'bg-forest-700' : 'bg-forest-900/10')} /> : null}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        {/* Stage 1 & 2: pickup */}
        {delivery.status !== 'out_for_delivery' ? (
          <>
            <div className="rounded-2xl bg-cream-100 px-4 py-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Pick up from</p>
              <p className="mt-1 text-[17px] font-extrabold leading-tight text-forest-900">{delivery.restaurant.name}</p>
              <p className="mt-0.5 text-[13px] text-ink-soft">
                {delivery.restaurant.address}, {delivery.restaurant.suburb}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <a href={mapsDir(delivery.restaurant.lat, delivery.restaurant.lng, vehicleType)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-forest-800 px-4 text-[13px] font-bold text-cream-50 transition hover:bg-forest-900">
                  <Navigation className="h-4 w-4" /> Navigate to restaurant
                </a>
                <span className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3 text-[12.5px] font-bold text-ink-soft ring-1 ring-forest-900/10">
                  <Clock className="h-4 w-4 text-forest-600" /> {delivery.orderStatus === 'preparing' ? 'Kitchen is preparing' : orderReady ? 'Order is ready' : delivery.orderStatus.replace(/_/g, ' ')}
                </span>
              </div>
            </div>

            <div className="rounded-2xl border border-forest-900/[0.07] bg-white px-4 py-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Order contents ({delivery.items.reduce((s, i) => s + i.quantity, 0)} items)</p>
              <ul className="mt-1.5 space-y-1 text-[13px] text-forest-900">
                {delivery.items.map((it, idx) => (
                  <li key={`${it.name}-${idx}`} className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{it.name}</span>
                    <span className="font-extrabold tabular-nums">×{it.quantity}</span>
                  </li>
                ))}
              </ul>
            </div>

            {delivery.status === 'accepted' ? (
              <Button size="lg" full icon={MapPin} onClick={onArrived} loading={busy === 'arrived'}>
                I’ve arrived at the restaurant
              </Button>
            ) : orderReady ? (
              <div className="space-y-2">
                <Alert tone="success" title="The order is packed and ready">
                  Confirm once the restaurant has handed the order over to you. Check the items match before you leave.
                </Alert>
                <Button size="lg" full icon={PackageCheck} onClick={onPickedUp} loading={busy === 'picked-up'}>
                  Confirm pickup — start delivery
                </Button>
              </div>
            ) : (
              <div className="space-y-2">
                <Alert tone="warning" title="The kitchen is still preparing this order">
                  You’re checked in at the restaurant. The pickup button unlocks the moment the kitchen marks the order ready — this page updates automatically.
                </Alert>
                <Button size="lg" full variant="secondary" icon={Clock} disabled>
                  Waiting for the kitchen…
                </Button>
              </div>
            )}
          </>
        ) : (
          <>
            {/* Stage 3: drop-off */}
            {isCash ? (
              <div className="flex items-center justify-between gap-3 rounded-2xl border border-maize-300 bg-maize-50 px-4 py-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-maize-800">Collect cash on delivery</p>
                  <p className="mt-0.5 font-display text-2xl font-semibold leading-none text-forest-900">{money(delivery.cashToCollect)}</p>
                </div>
                <Banknote className="h-8 w-8 shrink-0 text-maize-700" />
              </div>
            ) : (
              <p className="flex items-center gap-2 rounded-2xl bg-forest-50 px-4 py-2.5 text-[13px] font-bold text-forest-800">
                <CheckCircle2 className="h-4 w-4" /> Paid online via {PAYMENT_METHOD_LABELS[delivery.paymentMethod] || delivery.paymentMethod} — nothing to collect.
              </p>
            )}

            <div className="rounded-2xl bg-cream-100 px-4 py-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Deliver to</p>
              <p className="mt-1 text-[17px] font-extrabold leading-tight text-forest-900">{delivery.dropoff.address}</p>
              {delivery.dropoff.landmark ? (
                <p className="mt-0.5 text-[13px] text-ink-soft">
                  <span className="font-bold">Landmark:</span> {delivery.dropoff.landmark}
                </p>
              ) : null}
              {delivery.dropoff.instructions ? (
                <p className="mt-0.5 text-[13px] text-ink-soft">
                  <span className="font-bold">Gate / drop-off note:</span> {delivery.dropoff.instructions}
                </p>
              ) : null}
              {delivery.dropoff.note ? (
                <p className="mt-1.5 rounded-xl border border-maize-200 bg-maize-50 px-3 py-1.5 text-[12.5px] font-semibold text-maize-900">
                  <span className="font-extrabold">Customer note:</span> {delivery.dropoff.note}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                <a href={mapsDir(delivery.dropoff.lat, delivery.dropoff.lng, vehicleType)} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-clay-500 px-4 text-[13px] font-bold text-white transition hover:bg-clay-600">
                  <Navigation className="h-4 w-4" /> Navigate to customer
                </a>
                <a href={`tel:${delivery.customer.phone}`} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 transition hover:bg-cream-50">
                  <Phone className="h-4 w-4" /> Call {delivery.customer.name.split(' ')[0]}
                </a>
                <a
                  href={whatsappHref(delivery.customer.phone, `Hi ${delivery.customer.name.split(' ')[0]}, your Zimbabwe Super App rider here. I’m on my way with order #${delivery.orderNumber}.`)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 transition hover:bg-cream-50"
                >
                  <MessageCircle className="h-4 w-4" /> WhatsApp
                </a>
              </div>
            </div>

            <form onSubmit={submitCode} className="rounded-2xl border-2 border-dashed border-forest-900/15 bg-white px-4 py-4">
              <p className="text-[14px] font-extrabold text-forest-900">Hand over the food &amp; confirm</p>
              <p className="mt-0.5 text-[12.5px] leading-snug text-ink-soft">Ask the customer for the 4-digit delivery code shown in their app. This protects both of you and marks the order delivered.</p>
              <div className="mt-3 flex flex-col gap-2.5 sm:flex-row">
                <input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value.replace(/\D/g, '').slice(0, 4));
                    setCodeError(null);
                  }}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="• • • •"
                  aria-label="4-digit delivery code"
                  className={cx(
                    'input-base h-13 flex-1 text-center text-2xl font-extrabold tracking-[0.5em] placeholder:tracking-[0.4em] placeholder:text-forest-900/20',
                    codeError && 'border-red-400 focus:border-red-500 focus:ring-red-500/10',
                  )}
                />
                <Button type="submit" size="lg" icon={CheckCircle2} loading={busy === 'complete'} disabled={code.length !== 4} className="sm:px-6">
                  Complete delivery
                </Button>
              </div>
              {codeError ? <p className="mt-2 text-[12.5px] font-semibold text-red-600">{codeError}</p> : null}
            </form>
          </>
        )}
      </div>
    </section>
  );
}

/* ------------------------------- Dashboard ------------------------------- */

export default function DriverDashboard() {
  const { driver, refresh } = useDriverPortal();
  const { socket, connected } = useSocket();
  const toast = useToast();

  const offersReq = useAsync(() => get<{ offers: DispatchOffer[] }>('/driver/offers'), []);
  const activeReq = useAsync(() => get<{ delivery: ActiveDelivery | null }>('/driver/active'), []);
  const earningsReq = useAsync(() => get<{ earnings: DriverEarnings }>('/driver/earnings'), []);

  const [offers, setOffers] = useState<DispatchOffer[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [lastSentAt, setLastSentAt] = useState<Date | null>(null);
  const [locError, setLocError] = useState<string | null>(null);

  const active = activeReq.data?.delivery ?? null;
  const earnings = earningsReq.data?.earnings ?? null;
  const activeRef = useRef<ActiveDelivery | null>(null);
  activeRef.current = active;

  // Merge server offers with socket-pushed ones, dropping anything expired.
  useEffect(() => {
    if (!offersReq.data) return;
    setOffers((prev) => {
      const map = new Map<string, DispatchOffer>();
      for (const o of offersReq.data!.offers) map.set(o.deliveryId, o);
      const now = Date.now();
      for (const p of prev) {
        if (!map.has(p.deliveryId) && new Date(p.expiresAt).getTime() > now) map.set(p.deliveryId, p);
      }
      return [...map.values()].sort((a, b) => new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime());
    });
  }, [offersReq.data]);

  const refreshActive = useCallback(async () => {
    await activeReq.silentRefetch();
  }, [activeReq]);

  // Realtime: new offers, order updates for my active delivery, reassignment.
  useSocketEvent<DispatchOffer>('delivery:offer', (offer) => {
    if (!offer?.deliveryId) return;
    setOffers((prev) => (prev.some((o) => o.deliveryId === offer.deliveryId) ? prev : [offer, ...prev]));
    toast.info('New delivery offer', `${offer.restaurantName} → ${offer.dropoffSuburb} · earn ${money(offer.driverPayCents)}`);
    try {
      navigator.vibrate?.([180, 90, 180]);
    } catch {
      /* vibration not available */
    }
  });

  useSocketEvent<{ orderId?: string; event?: string }>('order:update', (payload) => {
    if (!payload) return;
    if (payload.event === 'delivery_reassigned') {
      toast.info('Delivery reassigned', 'Operations assigned that order to another rider.');
      void refreshActive();
      return;
    }
    if (activeRef.current && payload.orderId === activeRef.current.orderId) void refreshActive();
  });

  // Polling fallback while online or holding an active delivery.
  usePolling(
    () => {
      void offersReq.silentRefetch();
      void refreshActive();
    },
    8_000,
    driver.isOnline || !!active,
  );

  // Broadcast location while online.
  useEffect(() => {
    if (!driver.isOnline) return;
    if (!('geolocation' in navigator)) return;
    let last = { lat: 0, lng: 0, at: 0 };
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        const now = Date.now();
        const moved = last.at ? distanceKm({ lat, lng }, { lat: last.lat, lng: last.lng }) : Infinity;
        if (last.at && moved < 0.04 && now - last.at < 25_000) return;
        last = { lat, lng, at: now };
        setLastSentAt(new Date(now));
        setLocError(null);
        if (socket?.connected) socket.emit('driver:location', { lat, lng });
        else void post('/driver/location', { lat, lng }).catch(() => undefined);
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) setLocError('Location permission is off — customers can’t see your live position.');
      },
      { enableHighAccuracy: true, maximumAge: 10_000, timeout: 20_000 },
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [driver.isOnline, socket]);

  async function goOnline() {
    setToggling(true);
    try {
      const pos = await getPosition();
      await post('/driver/status', { isOnline: true, lat: pos.coords.latitude, lng: pos.coords.longitude });
      await refresh();
      setLastSentAt(new Date());
      toast.success('You’re online', 'We’ll send delivery offers near you as they come in.');
    } catch (err) {
      toast.error('Could not go online', errorMessage(err));
    } finally {
      setToggling(false);
    }
  }

  async function goOffline() {
    setToggling(true);
    try {
      await post('/driver/status', { isOnline: false });
      await refresh();
      toast.info('You’re offline', 'You won’t receive new delivery offers until you go back online.');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ACTIVE_DELIVERY') toast.error('Finish your active delivery first', err.message);
      else toast.error('Could not go offline', errorMessage(err));
    } finally {
      setToggling(false);
    }
  }

  async function acceptOffer(offer: DispatchOffer) {
    setBusy(`accept:${offer.deliveryId}`);
    try {
      const res = await post<{ deliveryId: string; orderId: string; status: string; active: ActiveDelivery | null }>(`/driver/offers/${offer.deliveryId}/accept`);
      setOffers((prev) => prev.filter((o) => o.deliveryId !== offer.deliveryId));
      if (res.active) activeReq.setData({ delivery: res.active });
      toast.success('Offer accepted', `${offer.restaurantName} → ${offer.dropoffSuburb}. Head to the restaurant when you’re ready.`);
      await refreshActive();
    } catch (err) {
      toast.error('Could not accept the offer', errorMessage(err));
      void offersReq.silentRefetch();
    } finally {
      setBusy(null);
    }
  }

  async function declineOffer(offer: DispatchOffer) {
    setBusy(`decline:${offer.deliveryId}`);
    setOffers((prev) => prev.filter((o) => o.deliveryId !== offer.deliveryId));
    try {
      await post(`/driver/offers/${offer.deliveryId}/reject`, {});
    } catch {
      // Offer may already have expired or been reassigned — nothing else to do.
    } finally {
      setBusy(null);
    }
  }

  async function markArrived() {
    if (!active) return;
    setBusy('arrived');
    try {
      await post(`/driver/deliveries/${active.deliveryId}/arrived`);
      toast.success('Checked in at the restaurant', 'The kitchen has been notified.');
      await refreshActive();
    } catch (err) {
      toast.error('Could not check in', errorMessage(err));
      await refreshActive();
    } finally {
      setBusy(null);
    }
  }

  async function markPickedUp() {
    if (!active) return;
    setBusy('picked-up');
    try {
      await post(`/driver/deliveries/${active.deliveryId}/picked-up`);
      toast.success('Order collected', 'The customer can now track you live on the way.');
      await refreshActive();
    } catch (err) {
      toast.error('Could not confirm pickup', errorMessage(err));
      await refreshActive();
    } finally {
      setBusy(null);
    }
  }

  async function completeDelivery(code: string): Promise<{ ok: boolean; error?: string }> {
    if (!active) return { ok: false, error: 'There is no active delivery to complete.' };
    setBusy('complete');
    try {
      await post(`/driver/deliveries/${active.deliveryId}/complete`, { code });
      toast.success('Delivery completed 🎉', `${money(active.driverPayCents)} added to your pending earnings.`);
      activeReq.setData({ delivery: null });
      setOffers([]);
      void earningsReq.silentRefetch();
      void offersReq.silentRefetch();
      void refresh();
      return { ok: true };
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_DELIVERY_CODE') return { ok: false, error: err.message };
      toast.error('Could not complete the delivery', errorMessage(err));
      await refreshActive();
      return { ok: false };
    } finally {
      setBusy(null);
    }
  }

  async function refreshAll() {
    await Promise.all([offersReq.silentRefetch(), activeReq.silentRefetch(), earningsReq.silentRefetch()]);
  }

  return (
    <div className="space-y-5">
      {/* Header + online switch */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Rider app</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">G’day, {driver.fullName.split(' ')[0]}</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Go online to receive delivery offers near you, then follow each order step by step.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void refreshAll()}>
          Refresh
        </Button>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[320px_1fr]">
        {/* Left: online + stats */}
        <div className="space-y-4">
          <section className={cx('overflow-hidden rounded-3xl border shadow-soft transition', driver.isOnline ? 'border-forest-800 bg-forest-800 text-cream-50' : 'border-forest-900/[0.08] bg-white text-forest-900')}>
            <div className="px-5 py-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className={cx('text-[11.5px] font-bold uppercase tracking-[0.14em]', driver.isOnline ? 'text-maize-300' : 'text-ink-mute')}>Your status</p>
                  <p className="mt-1 font-display text-[26px] font-semibold leading-none">{driver.isOnline ? 'You’re online' : 'You’re offline'}</p>
                </div>
                <span className={cx('relative grid h-12 w-12 place-items-center rounded-2xl', driver.isOnline ? 'bg-maize-400 text-forest-950' : 'bg-forest-900/[0.06] text-ink-mute')}>
                  {driver.isOnline ? <span className="absolute inset-0 animate-ping rounded-2xl bg-maize-400/50" aria-hidden /> : null}
                  <Power className="relative h-5 w-5" />
                </span>
              </div>
              <p className={cx('mt-2.5 text-[13px] leading-snug', driver.isOnline ? 'text-cream-200/80' : 'text-ink-soft')}>
                {driver.isOnline
                  ? 'You’re visible to dispatch and will receive offers for nearby orders. Keep the app open and your location on.'
                  : 'Go online when you’re ready to ride. We only send offers while you’re online.'}
              </p>
              {driver.isOnline ? (
                <p className={cx('mt-3 flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12px] font-semibold', locError ? 'bg-red-500/20 text-red-100' : 'bg-white/10 text-cream-100')}>
                  <MapPin className="h-3.5 w-3.5 shrink-0" />
                  {locError || (lastSentAt ? `Location sharing · updated ${timeAgo(lastSentAt)}` : 'Sharing your location with dispatch…')}
                </p>
              ) : null}
              <div className="mt-4">
                {driver.isOnline ? (
                  <Button variant="secondary" size="lg" full onClick={() => void goOffline()} loading={toggling} icon={Power}>
                    Go offline
                  </Button>
                ) : (
                  <Button variant="primary" size="lg" full onClick={() => void goOnline()} loading={toggling} icon={Power}>
                    Go online
                  </Button>
                )}
              </div>
            </div>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-extrabold text-forest-900">Today</h2>
              <Link to="/rider/earnings" className="inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                Earnings <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {!earnings ? (
              <div className="mt-3 space-y-2">
                <Skeleton className="h-10 w-full rounded-xl" />
                <Skeleton className="h-10 w-full rounded-xl" />
              </div>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl bg-cream-100 px-3.5 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Earned today</p>
                  <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{money(earnings.todayCents)}</p>
                  <p className="mt-1 text-[12px] text-ink-mute">{earnings.todayDeliveries} deliver{earnings.todayDeliveries === 1 ? 'y' : 'ies'}</p>
                </div>
                <div className="rounded-2xl bg-cream-100 px-3.5 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Pending payout</p>
                  <p className="mt-1 font-display text-2xl font-semibold leading-none text-clay-600">{money(earnings.pendingPayoutCents)}</p>
                  <p className="mt-1 text-[12px] text-ink-mute">Settled by Zimbabwe Super App</p>
                </div>
                <div className="rounded-2xl bg-cream-100 px-3.5 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Rating</p>
                  <p className="mt-1 inline-flex items-center gap-1.5 font-display text-2xl font-semibold leading-none text-forest-900">
                    <Star className="h-5 w-5 fill-maize-400 text-maize-400" /> {driver.rating > 0 ? driver.rating.toFixed(1) : 'New'}
                  </p>
                  <p className="mt-1 text-[12px] text-ink-mute">{driver.ratingCount} rating{driver.ratingCount === 1 ? '' : 's'}</p>
                </div>
                <div className="rounded-2xl bg-cream-100 px-3.5 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">This week</p>
                  <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{money(earnings.weekCents)}</p>
                  <p className="mt-1 text-[12px] text-ink-mute">{earnings.weekDeliveries} deliver{earnings.weekDeliveries === 1 ? 'y' : 'ies'}</p>
                </div>
              </div>
            )}
            <p className="mt-3 flex items-center gap-1.5 text-[12px] text-ink-mute">
              <ShieldCheck className="h-3.5 w-3.5 text-forest-600" /> Total completed: {driver.totalDeliveries} · {driver.vehicleType}
            </p>
          </section>
        </div>

        {/* Right: active delivery + offers */}
        <div className="space-y-5">
          {activeReq.error && !activeReq.data ? <ErrorState message={activeReq.error} onRetry={() => void activeReq.refetch()} /> : null}
          {activeReq.loading && !activeReq.data ? (
            <Skeleton className="h-72 w-full rounded-3xl" />
          ) : active ? (
            <ActiveDeliveryPanel
              key={active.deliveryId}
              delivery={active}
              vehicleType={driver.vehicleType}
              busy={busy}
              onArrived={() => void markArrived()}
              onPickedUp={() => void markPickedUp()}
              onComplete={completeDelivery}
            />
          ) : null}

          {/* Offers */}
          <section>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-forest-900">
                <BellRing className="h-[18px] w-[18px] text-clay-500" /> Nearby offers
                {offers.length > 0 ? <span className="grid h-6 min-w-[24px] place-items-center rounded-full bg-clay-500 px-1.5 text-[12px] font-extrabold text-white">{offers.length}</span> : null}
              </h2>
              <span className={cx('inline-flex items-center gap-1.5 text-[12px] font-bold', connected ? 'text-forest-700' : 'text-ink-mute')}>
                <span className={cx('h-1.5 w-1.5 rounded-full', connected ? 'bg-forest-500' : 'bg-stone-400')} />
                {connected ? 'Live updates on' : 'Reconnecting…'}
              </span>
            </div>

            {active ? (
              <div className="rounded-3xl border border-dashed border-forest-900/15 bg-white/70 px-5 py-6 text-center">
                <p className="text-sm font-bold text-forest-900">Finish your active delivery to receive more offers</p>
                <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-snug text-ink-mute">We only send one order at a time so every customer gets their food hot and on time.</p>
              </div>
            ) : !driver.isOnline ? (
              <div className="rounded-3xl border border-dashed border-forest-900/15 bg-white/70 px-5 py-8 text-center">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-forest-50 text-forest-700">
                  <Bike className="h-7 w-7" />
                </span>
                <p className="mt-3 text-[15px] font-extrabold text-forest-900">You’re offline</p>
                <p className="mx-auto mt-1 max-w-sm text-[13px] leading-snug text-ink-mute">Tap “Go online” to start receiving delivery offers near you. Make sure location access is enabled.</p>
                <Button className="mt-4" icon={Power} onClick={() => void goOnline()} loading={toggling}>
                  Go online
                </Button>
              </div>
            ) : offers.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-forest-900/15 bg-white/70 px-5 py-10 text-center">
                <span className="relative mx-auto grid h-16 w-16 place-items-center rounded-full bg-forest-50 text-forest-700">
                  <span className="absolute inset-0 animate-ping rounded-full bg-forest-500/15" aria-hidden />
                  <Bike className="relative h-7 w-7" />
                </span>
                <p className="mt-4 text-[15px] font-extrabold text-forest-900">Looking for orders near you…</p>
                <p className="mx-auto mt-1 max-w-sm text-[13px] leading-snug text-ink-mute">Keep this page open. New offers pop up here with a sound-free alert and a countdown — peak times are breakfast, lunch and 6–8pm.</p>
                <p className="mt-3 text-[12px] text-ink-mute">{offersReq.error ? `Could not refresh offers: ${offersReq.error}` : 'Refreshing automatically every few seconds.'}</p>
              </div>
            ) : (
              <div className="grid items-start gap-4 xl:grid-cols-2">
                {offers.map((offer) => (
                  <OfferCard
                    key={offer.deliveryId}
                    offer={offer}
                    busy={busy === `accept:${offer.deliveryId}` ? 'accept' : busy === `decline:${offer.deliveryId}` ? 'decline' : null}
                    onAccept={() => void acceptOffer(offer)}
                    onDecline={() => void declineOffer(offer)}
                    onExpired={() => setOffers((prev) => prev.filter((o) => o.deliveryId !== offer.deliveryId))}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Tips */}
          {!active ? (
            <section className="card p-5">
              <h2 className="flex items-center gap-2 text-[15px] font-extrabold text-forest-900">
                <TrendingUp className="h-[18px] w-[18px] text-forest-600" /> Ride smart in Harare
              </h2>
              <ul className="mt-3 grid gap-2.5 text-[13px] leading-snug text-ink-soft sm:grid-cols-2">
                <li className="rounded-2xl bg-cream-100 px-3.5 py-2.5"><span className="font-bold text-forest-900">Accept quickly.</span> Offers expire in under a minute — the next rider gets it if you miss it.</li>
                <li className="rounded-2xl bg-cream-100 px-3.5 py-2.5"><span className="font-bold text-forest-900">Confirm each step.</span> Tapping “Arrived”, “Picked up” and the delivery code keeps customers informed and updates your earnings.</li>
                <li className="rounded-2xl bg-cream-100 px-3.5 py-2.5"><span className="font-bold text-forest-900">Check cash orders.</span> The exact amount to collect is shown before you accept and again at drop-off.</li>
                <li className="rounded-2xl bg-cream-100 px-3.5 py-2.5"><span className="font-bold text-forest-900">Keep location on.</span> Accurate location gets you closer, better-paying offers.</li>
              </ul>
            </section>
          ) : null}

          {activeReq.error && activeReq.data ? <Alert tone="warning">Connection hiccup — showing your last known delivery. We’ll keep retrying automatically.</Alert> : null}
        </div>
      </div>
    </div>
  );
}
