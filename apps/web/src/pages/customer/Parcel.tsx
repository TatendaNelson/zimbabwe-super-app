import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Banknote, CalendarClock, Check, CreditCard, FileText, Landmark, Loader2, LocateFixed, MapPin, Package, QrCode, ShieldCheck, Smartphone, Truck } from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAppConfig } from '../../lib/config';
import { money } from '../../lib/format';
import { useToast } from '../../lib/toast';
import type { Address, PaymentInfo } from '../../lib/types';
import { Alert, Button, ErrorState, Input, Select, Skeleton, Textarea, cx } from '../../components/ui';

const METHOD_ICONS: Record<string, typeof Banknote> = {
  cash: Banknote,
  ecocash: Smartphone,
  onemoney: Smartphone,
  innbucks: QrCode,
  card: CreditCard,
  zipit: Landmark,
  bank_transfer: Landmark,
};

const PICKUP_PRESETS = [
  { label: 'Harare CBD (Eastgate)', lat: -17.8295, lng: 31.052, address: 'Eastgate Mall, Robert Mugabe Road, Harare Central' },
  { label: 'Avondale', lat: -17.7995, lng: 31.0395, address: 'King George Road, Avondale, Harare' },
  { label: 'Borrowdale / Sam Levy', lat: -17.764, lng: 31.084, address: 'Sam Levy Village, Borrowdale, Harare' },
  { label: 'Belgravia', lat: -17.804, lng: 31.049, address: 'Borrowdale Road, Belgravia, Harare' },
  { label: 'Mbare', lat: -17.842, lng: 31.039, address: 'Matapi Road, Mbare, Harare' },
];

const SIZES: Array<{ id: 'document' | 'small' | 'medium' | 'large'; label: string; hint: string }> = [
  { id: 'document', label: 'Document', hint: 'Envelopes, contracts, papers' },
  { id: 'small', label: 'Small parcel', hint: 'Up to 2 kg · shoebox size' },
  { id: 'medium', label: 'Medium parcel', hint: 'Up to 8 kg · carton' },
  { id: 'large', label: 'Large parcel', hint: 'Up to 20 kg · bulky item' },
];

interface ParcelQuote {
  distanceKm: number;
  deliveryFeeCents: number;
  handlingFeeCents: number;
  totalCents: number;
  driverPayCents: number;
  etaMinutes: number;
  zoneName: string;
  currency: string;
}

export default function ParcelPage() {
  const { user } = useAuth();
  const { methods } = useAppConfig();
  const toast = useToast();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [pickupAddress, setPickupAddress] = useState(PICKUP_PRESETS[0].address);
  const [pickupLat, setPickupLat] = useState(PICKUP_PRESETS[0].lat);
  const [pickupLng, setPickupLng] = useState(PICKUP_PRESETS[0].lng);
  const [parcelSize, setParcelSize] = useState<'document' | 'small' | 'medium' | 'large'>('document');
  const [description, setDescription] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [method, setMethod] = useState('cash');
  const [quote, setQuote] = useState<ParcelQuote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    if (!user) return;
    get<{ addresses: Address[] }>('/me/addresses')
      .then((res) => {
        setAddresses(res.addresses);
        const preferred = res.addresses.find((a) => a.isDefault) || res.addresses[0];
        if (preferred) setAddressId(preferred.id);
      })
      .catch(() => undefined);
  }, [user]);

  useEffect(() => {
    if (!methods.length) return;
    const current = methods.find((m) => m.id === method);
    if (!current || !current.available) {
      const firstAvailable = methods.find((m) => m.available);
      if (firstAvailable) setMethod(firstAvailable.id);
    }
  }, [methods, method]);

  useEffect(() => {
    if (!addressId) return;
    let active = true;
    setQuoting(true);
    setQuoteError(null);
    post<{ quote: ParcelQuote }>('/parcels/quote', {
      pickupAddress,
      pickupLat,
      pickupLng,
      addressId,
      parcelSize,
      description: description || null,
      scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
    })
      .then((res) => {
        if (active) setQuote(res.quote);
      })
      .catch((err) => {
        if (active) {
          setQuote(null);
          setQuoteError(errorMessage(err));
        }
      })
      .finally(() => {
        if (active) setQuoting(false);
      });
    return () => {
      active = false;
    };
  }, [pickupAddress, pickupLat, pickupLng, addressId, parcelSize, description, scheduledFor]);

  function useMyLocation() {
    if (!navigator.geolocation) {
      toast.error('Location not available', 'Your browser does not support location access.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPickupLat(Number(pos.coords.latitude.toFixed(6)));
        setPickupLng(Number(pos.coords.longitude.toFixed(6)));
        setPickupAddress('My current location, Harare');
        setLocating(false);
        toast.success('Pickup location set', 'Using your current location as the collection point.');
      },
      () => {
        setLocating(false);
        toast.error('Could not get your location', 'Choose a pickup area below instead.');
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 300_000 },
    );
  }

  async function requestCourier() {
    if (!user) {
      navigate(`/login?next=${encodeURIComponent('/parcel')}`);
      return;
    }
    setPlacing(true);
    setPlaceError(null);
    try {
      const res = await post<{ order: { id: string }; payment: PaymentInfo | null; paymentError?: string }>('/parcels', {
        pickupAddress,
        pickupLat,
        pickupLng,
        addressId,
        parcelSize,
        description: description || null,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : null,
        paymentMethod: method,
      });
      if (res.payment?.redirectUrl) {
        window.location.href = res.payment.redirectUrl;
        return;
      }
      toast.success('Courier requested', `Job ${res.order.id.slice(-6).toUpperCase()} is on the shared rider network.`);
      navigate(`/orders/${res.order.id}`);
    } catch (err) {
      setPlaceError(errorMessage(err));
    } finally {
      setPlacing(false);
    }
  }

  const selectedMethod = methods.find((m) => m.id === method);
  const canSubmit = Boolean(user && addressId && quote && !quoting && !placing && (selectedMethod?.available ?? false));

  return (
    <div className="container-x py-8 sm:py-10">
      <Link to="/" className="inline-flex items-center gap-1.5 text-[13px] font-bold text-forest-700 hover:underline">
        <ArrowLeft className="h-4 w-4" /> Back to services
      </Link>

      <div className="mt-5 grid gap-8 lg:grid-cols-[1.1fr_0.9fr]">
        <div>
          <span className="eyebrow inline-flex items-center gap-1.5"><Package className="h-4 w-4" /> Parcel &amp; Courier</span>
          <h1 className="mt-2 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Send it across Harare today.</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-soft">
            Document collection, personal parcels, business deliveries and scheduled drops — all on the same verified delivery network that powers our marketplace.
          </p>

          {!user ? (
            <Alert tone="warning" className="mt-5" title="Sign in to request a courier">
              <Link to={`/login?next=${encodeURIComponent('/parcel')}`} className="font-bold underline">Sign in or create an account</Link> to save addresses, track your rider live and get delivery updates.
            </Alert>
          ) : null}

          <div className="mt-7 space-y-6">
            {/* Collection */}
            <div className="rounded-3xl border border-forest-900/[0.08] bg-white p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="flex items-center gap-2 text-lg font-bold text-forest-900"><MapPin className="h-5 w-5 text-clay-500" /> 1. Collection point</h2>
                <button type="button" onClick={useMyLocation} disabled={locating} className="inline-flex items-center gap-1.5 rounded-full bg-cream-100 px-3 py-1.5 text-[12px] font-bold text-forest-900 hover:bg-cream-200 disabled:opacity-60">
                  <LocateFixed className="h-3.5 w-3.5" /> {locating ? 'Locating…' : 'Use my location'}
                </button>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {PICKUP_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => { setPickupAddress(p.address); setPickupLat(p.lat); setPickupLng(p.lng); }}
                    className={cx('chip', pickupAddress === p.address && 'chip-active')}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <Input label="Collection address" required value={pickupAddress} onChange={(e) => setPickupAddress(e.target.value)} placeholder="Street, building, suburb" className="mt-4" />
              <p className="mt-2 text-[11.5px] text-ink-mute">Pin: {pickupLat.toFixed(4)}, {pickupLng.toFixed(4)}</p>
            </div>

            {/* Drop-off */}
            <div className="rounded-3xl border border-forest-900/[0.08] bg-white p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-lg font-bold text-forest-900"><Truck className="h-5 w-5 text-forest-700" /> 2. Drop-off address</h2>
              {addresses.length ? (
                <div className="mt-4 space-y-2">
                  {addresses.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAddressId(a.id)}
                      className={cx('flex w-full items-center gap-3 rounded-2xl border p-3.5 text-left transition', addressId === a.id ? 'border-forest-800 bg-forest-50' : 'border-forest-900/[0.08] hover:border-forest-900/20')}
                    >
                      <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-xl', addressId === a.id ? 'bg-forest-800 text-maize-300' : 'bg-cream-100 text-forest-800')}>
                        {addressId === a.id ? <Check className="h-4 w-4" /> : <MapPin className="h-4 w-4" />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[13.5px] font-bold text-forest-900">{a.label} · {a.suburb}</span>
                        <span className="block truncate text-[12px] text-ink-mute">{a.street}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <div className="mt-3">
                  <Select label="Drop-off address" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
                    <option value="">{user ? 'Save an address first' : 'Sign in to choose an address'}</option>
                  </Select>
                  {user ? <Link to="/addresses" className="mt-2 inline-block text-[12.5px] font-bold text-clay-600 hover:underline">+ Add a delivery address</Link> : null}
                </div>
              )}
            </div>

            {/* Parcel details */}
            <div className="rounded-3xl border border-forest-900/[0.08] bg-white p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-lg font-bold text-forest-900"><FileText className="h-5 w-5 text-maize-600" /> 3. What are you sending?</h2>
              <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {SIZES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setParcelSize(s.id)}
                    className={cx('rounded-2xl border p-3 text-left transition', parcelSize === s.id ? 'border-forest-800 bg-forest-50 ring-1 ring-forest-800/20' : 'border-forest-900/[0.08] hover:border-forest-900/20')}
                  >
                    <span className="block text-[13px] font-extrabold text-forest-900">{s.label}</span>
                    <span className="mt-0.5 block text-[11px] leading-snug text-ink-mute">{s.hint}</span>
                  </button>
                ))}
              </div>
              <Textarea label="Parcel description / instructions" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Sealed A4 envelope, hand to reception; call on arrival" rows={3} className="mt-4" />
              <Input label="Scheduled pickup (optional)" type="datetime-local" value={scheduledFor} onChange={(e) => setScheduledFor(e.target.value)} hint="Leave blank for same-day collection as soon as a rider is nearby." className="mt-4" />
            </div>

            {/* Payment */}
            <div className="rounded-3xl border border-forest-900/[0.08] bg-white p-5 sm:p-6">
              <h2 className="flex items-center gap-2 text-lg font-bold text-forest-900"><Smartphone className="h-5 w-5 text-forest-700" /> 4. Payment method</h2>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {methods.map((m) => {
                  const Icon = METHOD_ICONS[m.id] || Landmark;
                  const active = method === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!m.available}
                      onClick={() => setMethod(m.id)}
                      className={cx('flex items-start gap-3 rounded-2xl border p-3.5 text-left transition', active && m.available ? 'border-forest-800 bg-forest-50' : 'border-forest-900/[0.08]', !m.available && 'cursor-not-allowed opacity-55')}
                    >
                      <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', active ? 'bg-forest-800 text-maize-300' : 'bg-cream-100 text-forest-900')}><Icon className="h-4.5 w-4.5" /></span>
                      <span className="min-w-0">
                        <span className="block text-[13.5px] font-extrabold text-forest-900">{m.label}</span>
                        <span className="block text-[11.5px] leading-snug text-ink-mute">{m.available ? m.description : m.reason}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>

        {/* Quote summary */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="rounded-3xl border border-forest-900/[0.08] bg-white p-6 shadow-soft">
            <span className="eyebrow">Delivery quote</span>
            <h2 className="mt-1 font-display text-2xl font-semibold text-forest-900">Shared network pricing</h2>
            <p className="mt-1 text-[12.5px] text-ink-mute">Distance-based fee plus parcel handling. No hidden charges.</p>

            {quoteError ? <div className="mt-4"><ErrorState message={quoteError} /></div> : null}
            {quoting && !quote ? (
              <div className="mt-5 space-y-3"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-2/3" /><Skeleton className="h-10 w-full" /></div>
            ) : null}

            {quote ? (
              <>
                <dl className="mt-5 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between"><dt className="text-ink-soft">Route distance</dt><dd className="font-bold text-forest-900">{quote.distanceKm.toFixed(1)} km</dd></div>
                  <div className="flex items-center justify-between">
                    <dt className="text-ink-soft">Delivery fee <span className="block text-[11.5px] text-ink-mute">{quote.zoneName}</span></dt>
                    <dd className="font-bold text-forest-900">{money(quote.deliveryFeeCents)}</dd>
                  </div>
                  <div className="flex items-center justify-between"><dt className="text-ink-soft">{SIZES.find((s) => s.id === parcelSize)?.label} handling</dt><dd className="font-bold text-forest-900">{money(quote.handlingFeeCents)}</dd></div>
                  <div className="flex items-center justify-between border-t border-dashed border-forest-900/15 pt-3">
                    <dt className="text-base font-extrabold text-forest-900">Total</dt>
                    <dd className="font-display text-2xl font-semibold text-forest-900">{money(quote.totalCents)}</dd>
                  </div>
                </dl>
                <div className="mt-4 flex items-center gap-2 rounded-2xl bg-cream-100 px-3.5 py-2.5 text-[12.5px] font-semibold text-ink-soft">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-forest-800"><CalendarClock className="h-4 w-4" /></span>
                  Estimated delivery in about <span className="font-extrabold text-forest-900">{quote.etaMinutes} min</span>
                </div>
                {placeError ? <Alert tone="error" className="mt-4" title="Could not request courier">{placeError}</Alert> : null}
                <Button full size="lg" className="mt-5" loading={placing} disabled={!canSubmit} iconRight={placing ? Loader2 : ArrowRight} onClick={() => void requestCourier()}>
                  {placing ? 'Requesting…' : method === 'cash' ? `Request courier · ${money(quote.totalCents)} cash on delivery` : `Pay ${money(quote.totalCents)} & request courier`}
                </Button>
                <p className="mt-3 text-center text-[11.5px] leading-relaxed text-ink-mute">
                  A verified rider collects from your pickup point and delivers to your saved address. You&apos;ll share a 4-digit code at drop-off.
                </p>
              </>
            ) : null}
          </div>

          <div className="mt-4 rounded-2xl bg-forest-900 p-4 text-[12.5px] leading-relaxed text-cream-200/85">
            <p className="flex items-center gap-1.5 font-bold text-cream-50"><ShieldCheck className="h-4 w-4 text-maize-300" /> One network, every service</p>
            <p className="mt-1">Parcel &amp; courier jobs share the same vetted riders, live tracking and audited payments as food, grocery and retail orders.</p>
          </div>
        </aside>
      </div>
    </div>
  );
}
