import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Banknote, Check, CreditCard, Landmark, Loader2, MapPin, Minus, Plus, QrCode, ShieldCheck, ShoppingBag, Smartphone, Tag, Trash2, X } from 'lucide-react';
import { ApiError, errorMessage, get, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useCart, lineTotal } from '../../lib/cart';
import { useAppConfig } from '../../lib/config';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { Address, OrderDetail, PaymentInfo, Quote } from '../../lib/types';
import LazyMap from '../../components/LazyMap';
import { Alert, Badge, Button, EmptyState, ErrorState, Input, Modal, Skeleton, Textarea, cx } from '../../components/ui';

const METHOD_ICONS: Record<string, typeof Banknote> = {
  cash: Banknote,
  ecocash: Smartphone,
  onemoney: Smartphone,
  innbucks: QrCode,
  card: CreditCard,
  zipit: Landmark,
  bank_transfer: Landmark,
};

const HARARE_CENTER: [number, number] = [-17.8252, 31.0335];

interface AddressForm {
  label: string;
  suburb: string;
  street: string;
  landmark: string;
  instructions: string;
  lat: number;
  lng: number;
}

const EMPTY_ADDRESS_FORM: AddressForm = { label: 'Home', suburb: '', street: '', landmark: '', instructions: '', lat: HARARE_CENTER[0], lng: HARARE_CENTER[1] };

export default function CheckoutPage() {
  const { user } = useAuth();
  const cart = useCart();
  const { methods, config, cities } = useAppConfig();
  const harareCityId = cities.find((c) => c.slug === 'harare')?.id || 'city-harare';
  const toast = useToast();
  const navigate = useNavigate();

  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState<string>('');
  const [addressLoading, setAddressLoading] = useState(true);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [addressModal, setAddressModal] = useState(false);
  const [addressForm, setAddressForm] = useState<AddressForm>(EMPTY_ADDRESS_FORM);
  const [addressFormError, setAddressFormError] = useState<string | null>(null);
  const [savingAddress, setSavingAddress] = useState(false);
  const [locating, setLocating] = useState(false);

  const [voucherInput, setVoucherInput] = useState(cart.voucherCode || '');
  const [method, setMethod] = useState<string>('cash');
  const [placing, setPlacing] = useState(false);
  const [placeError, setPlaceError] = useState<string | null>(null);

  useEffect(() => {
    setVoucherInput(cart.voucherCode || '');
  }, [cart.voucherCode]);

  // Default the payment method to the first available one.
  useEffect(() => {
    if (!methods.length) return;
    const current = methods.find((m) => m.id === method);
    if (!current || !current.available) {
      const firstAvailable = methods.find((m) => m.available);
      if (firstAvailable) setMethod(firstAvailable.id);
    }
  }, [methods, method]);

  async function loadAddresses(selectId?: string) {
    setAddressError(null);
    try {
      const res = await get<{ addresses: Address[] }>('/me/addresses');
      setAddresses(res.addresses);
      const preferred = selectId || addressId || res.addresses.find((a) => a.isDefault)?.id || res.addresses[0]?.id || '';
      setAddressId(preferred);
    } catch (err) {
      setAddressError(errorMessage(err));
    } finally {
      setAddressLoading(false);
    }
  }

  useEffect(() => {
    void loadAddresses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const items = useMemo(() => cart.lines.map((l) => ({ menuItemId: l.menuItemId, quantity: l.quantity, optionIds: l.options.map((o) => o.optionId), specialInstructions: l.specialInstructions || undefined })), [cart.lines]);
  const itemsKey = JSON.stringify(items);

  const quote = useAsync(
    () =>
      post<{ quote: Quote }>('/orders/quote', {
        restaurantId: cart.restaurant?.id,
        addressId,
        items,
        voucherCode: cart.voucherCode || undefined,
      }),
    [cart.restaurant?.id, addressId, itemsKey, cart.voucherCode],
    { enabled: Boolean(cart.restaurant && addressId && items.length > 0) },
  );

  const q = quote.data?.quote || null;
  const voucherError = quote.errorObj?.code?.startsWith('VOUCHER_') ? quote.error : null;
  const quoteError = quote.error && !voucherError ? quote.error : null;

  function applyVoucher(e: React.FormEvent) {
    e.preventDefault();
    const code = voucherInput.trim().toUpperCase();
    if (!code) return;
    cart.setVoucherCode(code);
  }

  async function saveAddress(e: React.FormEvent) {
    e.preventDefault();
    setAddressFormError(null);
    if (addressForm.suburb.trim().length < 2) return setAddressFormError('Enter your suburb, e.g. Avondale.');
    if (addressForm.street.trim().length < 2) return setAddressFormError('Enter your street or building name.');
    setSavingAddress(true);
    try {
      const res = await post<{ address: Address }>('/me/addresses', {
        label: addressForm.label.trim() || 'Home',
        cityId: harareCityId,
        suburb: addressForm.suburb.trim(),
        street: addressForm.street.trim(),
        landmark: addressForm.landmark.trim() || null,
        instructions: addressForm.instructions.trim() || null,
        lat: addressForm.lat,
        lng: addressForm.lng,
        isDefault: addresses.length === 0,
      });
      setAddressModal(false);
      setAddressForm(EMPTY_ADDRESS_FORM);
      toast.success('Address saved');
      await loadAddresses(res.address.id);
    } catch (err) {
      setAddressFormError(errorMessage(err));
    } finally {
      setSavingAddress(false);
    }
  }

  function useCurrentLocationForAddress() {
    if (!navigator.geolocation) {
      setAddressFormError('Location is not available in this browser. Tap the map to drop your pin instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setAddressForm((f) => ({ ...f, lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }));
        setLocating(false);
      },
      () => {
        setLocating(false);
        setAddressFormError('Could not read your location. Tap the map to drop your pin instead.');
      },
      { enableHighAccuracy: true, timeout: 9000 },
    );
  }

  async function placeOrder() {
    if (!cart.restaurant || !addressId || placing) return;
    setPlaceError(null);
    setPlacing(true);
    try {
      const res = await post<{ order: OrderDetail; payment: PaymentInfo | null; paymentError?: string }>('/orders', {
        restaurantId: cart.restaurant.id,
        addressId,
        items,
        voucherCode: cart.voucherCode || undefined,
        paymentMethod: method,
        customerNote: cart.note.trim() || undefined,
      });
      cart.clear();
      if (res.payment?.redirectUrl) {
        toast.info('Redirecting to secure checkout…', 'Complete your payment with Paynow to send the order to the kitchen.');
        window.location.href = res.payment.redirectUrl;
        return;
      }
      if (res.paymentError) {
        toast.error('Payment could not be started', res.paymentError);
      } else {
        toast.success('Order placed!', 'We sent it to the kitchen. Track progress on your order page.');
      }
      navigate(`/orders/${res.order.id}?placed=1`, { replace: true });
    } catch (err) {
      const message = errorMessage(err);
      setPlaceError(message);
      if (err instanceof ApiError && ['RESTAURANT_CLOSED', 'MIN_ORDER_NOT_MET', 'PHONE_VERIFICATION_REQUIRED'].includes(err.code)) {
        quote.silentRefetch();
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setPlacing(false);
    }
  }

  // ---------- Guard states ----------
  if (!cart.restaurant || cart.lines.length === 0) {
    return (
      <div className="container-x py-12">
        <EmptyState
          icon={ShoppingBag}
          title="Your basket is empty"
          description="Add a few dishes from a kitchen you love and come back here to check out."
          action={<Button onClick={() => navigate('/')}>Browse kitchens</Button>}
        />
      </div>
    );
  }

  if (user && (!user.phone || !user.phoneVerified)) {
    return (
      <div className="container-x max-w-xl py-12">
        <div className="card p-6 text-center sm:p-8">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-maize-100 text-maize-800"><ShieldCheck className="h-7 w-7" /></span>
          <h1 className="mt-4 font-display text-2xl font-semibold">Verify your phone number first</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">For your security and so your rider can reach you at the gate, we need a verified Zimbabwean mobile number before you place an order.</p>
          <Button className="mt-5" onClick={() => navigate('/account')}>Go to account settings</Button>
        </div>
      </div>
    );
  }

  const selectedAddress = addresses.find((a) => a.id === addressId) || null;
  const availableMethods = methods.filter((m) => m.available);
  const selectedMethodInfo = methods.find((m) => m.id === method);
  const canPlace = Boolean(q && q.restaurantOpen && !placing && !quote.loading && !voucherError);

  return (
    <div className="container-x py-6 sm:py-8">
      <button type="button" onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-bold text-forest-700 hover:text-clay-600">
        <ArrowLeft className="h-4 w-4" /> Back
      </button>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Almost there</p>
          <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Checkout</h1>
        </div>
        <p className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-mute"><ShieldCheck className="h-4 w-4 text-forest-700" /> Secure checkout · prices in USD</p>
      </div>

      {placeError ? <Alert tone="error" title="We couldn't place your order" className="mt-5">{placeError}</Alert> : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_400px]">
        <div className="space-y-5">
          {/* 1. Delivery address */}
          <section className="card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2.5 text-lg font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-forest-800 text-[12px] font-extrabold text-cream-50">1</span> Delivery address</h2>
              <Button variant="secondary" size="sm" icon={Plus} onClick={() => { setAddressForm(EMPTY_ADDRESS_FORM); setAddressFormError(null); setAddressModal(true); }}>
                Add address
              </Button>
            </div>

            {addressLoading ? (
              <div className="mt-4 space-y-3"><Skeleton className="h-20 w-full" /><Skeleton className="h-20 w-full" /></div>
            ) : addressError ? (
              <div className="mt-4"><ErrorState message={addressError} onRetry={() => void loadAddresses()} /></div>
            ) : addresses.length === 0 ? (
              <div className="mt-4 rounded-2xl border border-dashed border-forest-900/15 bg-cream-50 p-5 text-center">
                <MapPin className="mx-auto h-6 w-6 text-forest-700" />
                <p className="mt-2 text-sm font-bold text-forest-900">No delivery address yet</p>
                <p className="mt-1 text-[13px] text-ink-mute">Add your suburb, street and nearest landmark so your rider can find you.</p>
                <Button className="mt-4" size="sm" icon={Plus} onClick={() => { setAddressForm(EMPTY_ADDRESS_FORM); setAddressFormError(null); setAddressModal(true); }}>
                  Add delivery address
                </Button>
              </div>
            ) : (
              <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                {addresses.map((a) => {
                  const active = a.id === addressId;
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAddressId(a.id)}
                      className={cx('rounded-2xl border p-3.5 text-left transition', active ? 'border-forest-700 bg-forest-50 ring-2 ring-forest-700/15' : 'border-forest-900/10 bg-white hover:border-forest-900/25')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-sm font-extrabold text-forest-900">
                          <span className={cx('grid h-5 w-5 place-items-center rounded-full border-2', active ? 'border-forest-700 bg-forest-700 text-white' : 'border-forest-900/25')}>{active ? <Check className="h-3 w-3" strokeWidth={3} /> : null}</span>
                          {a.label}
                        </span>
                        {a.isDefault ? <Badge tone="green">Default</Badge> : null}
                      </div>
                      <p className="mt-1.5 text-[13px] font-semibold text-ink-soft">{a.street}</p>
                      <p className="text-[12.5px] text-ink-mute">{a.suburb}{a.cityName ? `, ${a.cityName}` : ''}</p>
                      {a.landmark ? <p className="mt-1 text-[12px] font-semibold text-clay-700">Landmark: {a.landmark}</p> : null}
                    </button>
                  );
                })}
              </div>
            )}
            {selectedAddress && !selectedAddress.landmark ? (
              <p className="mt-3 rounded-xl bg-maize-50 px-3 py-2 text-[12.5px] font-medium text-maize-900">Tip: add a landmark to this address so your rider finds your gate faster. <Link to="/addresses" className="font-bold underline">Edit address</Link></p>
            ) : null}
          </section>

          {/* 2. Items */}
          <section className="card p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="flex items-center gap-2.5 text-lg font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-forest-800 text-[12px] font-extrabold text-cream-50">2</span> Your order</h2>
              <Link to={`/restaurant/${cart.restaurant.slug}`} className="text-[13px] font-bold text-forest-700 hover:text-clay-600">Add more items</Link>
            </div>
            <p className="mt-1 text-[13px] text-ink-mute">From <span className="font-bold text-forest-900">{cart.restaurant.name}</span> · {cart.restaurant.suburb}</p>

            <div className="mt-4 divide-y divide-forest-900/[0.06]">
              {cart.lines.map((l) => (
                <div key={l.key} className="flex gap-3 py-3 first:pt-0">
                  <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-cream-200">
                    {l.imageUrl ? <img src={l.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-bold leading-snug text-forest-900">{l.name}</p>
                      <p className="shrink-0 text-sm font-extrabold text-forest-900">{money(lineTotal(l))}</p>
                    </div>
                    {l.options.length > 0 ? <p className="mt-0.5 text-[12px] leading-snug text-ink-mute">{l.options.map((o) => `${o.name}${o.priceDeltaCents > 0 ? ` (+${money(o.priceDeltaCents)})` : ''}`).join(' · ')}</p> : null}
                    {l.specialInstructions ? <p className="mt-0.5 text-[12px] italic text-clay-700">“{l.specialInstructions}”</p> : null}
                    <div className="mt-2 flex items-center gap-2">
                      <div className="inline-flex items-center rounded-full border border-forest-900/10 bg-cream-50">
                        <button type="button" onClick={() => cart.setQuantity(l.key, l.quantity - 1)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-forest-900/[0.06]" aria-label={`Remove one ${l.name}`}>
                          {l.quantity === 1 ? <Trash2 className="h-3.5 w-3.5 text-clay-600" /> : <Minus className="h-3.5 w-3.5" />}
                        </button>
                        <span className="w-7 text-center text-sm font-extrabold">{l.quantity}</span>
                        <button type="button" onClick={() => cart.setQuantity(l.key, l.quantity + 1)} className="grid h-8 w-8 place-items-center rounded-full hover:bg-forest-900/[0.06]" aria-label={`Add one ${l.name}`}>
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4">
              <label htmlFor="order-note" className="label-base">Note for the kitchen or rider <span className="font-normal text-ink-mute">(optional)</span></label>
              <textarea id="order-note" rows={2} value={cart.note} onChange={(e) => cart.setNote(e.target.value)} placeholder="e.g. Call me when you reach the gate. Flat 4, blue gate." className="input-base resize-none" maxLength={500} />
            </div>
          </section>

          {/* 3. Payment */}
          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2.5 text-lg font-semibold"><span className="grid h-7 w-7 place-items-center rounded-full bg-forest-800 text-[12px] font-extrabold text-cream-50">3</span> Payment method</h2>
            <p className="mt-1 text-[13px] text-ink-mute">Choose how you want to pay. Online payments are confirmed by the provider before the kitchen receives your order.</p>

            <div className="mt-4 space-y-2.5">
              {methods.length === 0 ? (
                <div className="space-y-2.5"><Skeleton className="h-[68px] w-full" /><Skeleton className="h-[68px] w-full" /></div>
              ) : (
                methods.map((m) => {
                  const Icon = METHOD_ICONS[m.id] || Banknote;
                  const active = method === m.id;
                  const disabled = !m.available;
                  return (
                    <label
                      key={m.id}
                      className={cx(
                        'flex items-start gap-3 rounded-2xl border p-3.5 transition',
                        disabled ? 'cursor-not-allowed border-forest-900/[0.07] bg-cream-100/70 opacity-70' : 'cursor-pointer',
                        !disabled && active ? 'border-forest-700 bg-forest-50 ring-2 ring-forest-700/15' : !disabled && 'border-forest-900/10 bg-white hover:border-forest-900/25',
                      )}
                    >
                      <input type="radio" name="payment-method" className="sr-only" checked={active} disabled={disabled} onChange={() => setMethod(m.id)} />
                      <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', disabled ? 'bg-forest-900/[0.06] text-ink-mute' : active ? 'bg-forest-800 text-maize-300' : 'bg-forest-50 text-forest-700')}>
                        <Icon className="h-5 w-5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-extrabold text-forest-900">{m.label}</span>
                          {disabled ? <Badge tone="gray">Not available yet</Badge> : m.id === 'cash' ? <Badge tone="green">Pay on arrival</Badge> : <Badge tone="blue">Paynow</Badge>}
                        </span>
                        <span className="mt-0.5 block text-[12.5px] leading-snug text-ink-soft">{disabled ? m.reason || 'This payment method is not configured on this server yet.' : m.description}</span>
                        {m.id === 'cash' && !disabled ? <span className="mt-1 block text-[12px] font-semibold text-clay-700">Please have {q ? money(q.totalCents) : 'the exact total'} ready for your rider.</span> : null}
                      </span>
                      {!disabled ? <span className={cx('mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2', active ? 'border-forest-700 bg-forest-700 text-white' : 'border-forest-900/25')}>{active ? <Check className="h-3 w-3" strokeWidth={3} /> : null}</span> : null}
                    </label>
                  );
                })
              )}
            </div>

            {!config?.paynowConfigured ? (
              <div className="mt-4 flex items-start gap-2.5 rounded-2xl bg-cream-200/60 px-4 py-3 text-[12.5px] leading-relaxed text-ink-soft">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" />
                <span>
                  <span className="font-bold text-forest-900">Online payments are not switched on yet.</span> EcoCash, InnBucks and card go live as soon as Paynow merchant credentials are added to the server — we never fake a successful payment. Cash on delivery works today.
                </span>
              </div>
            ) : null}
          </section>
        </div>

        {/* Summary */}
        <aside>
          <div className="sticky top-24 space-y-4">
            <div className="card p-5 sm:p-6">
              <h2 className="text-lg font-semibold">Order summary</h2>

              {/* Voucher */}
              {voucherError ? (
                <div className="mt-4">
                  <Alert tone="error">
                    <div className="flex items-start justify-between gap-2">
                      <span>{voucherError}</span>
                      <button type="button" onClick={() => { cart.setVoucherCode(null); setVoucherInput(''); }} className="shrink-0 rounded-lg p-0.5 hover:bg-red-100" aria-label="Remove voucher"><X className="h-4 w-4" /></button>
                    </div>
                  </Alert>
                </div>
              ) : cart.voucherCode && q?.voucher ? (
                <div className="mt-4 flex items-center justify-between gap-2 rounded-2xl border border-dashed border-forest-300 bg-forest-50 px-3.5 py-2.5">
                  <span className="flex min-w-0 items-center gap-2 text-[13px] font-extrabold text-forest-900"><Tag className="h-4 w-4 shrink-0 text-clay-600" /> {q.voucher.code} applied</span>
                  <button type="button" onClick={() => { cart.setVoucherCode(null); setVoucherInput(''); }} className="shrink-0 text-[12px] font-bold text-clay-600 hover:underline">Remove</button>
                </div>
              ) : (
                <form onSubmit={applyVoucher} className="mt-4 flex gap-2">
                  <div className="relative flex-1">
                    <Tag className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
                    <input value={voucherInput} onChange={(e) => setVoucherInput(e.target.value.toUpperCase())} placeholder="Voucher code" className="input-base h-11 pl-9 uppercase placeholder:normal-case" aria-label="Voucher code" />
                  </div>
                  <Button type="submit" variant="dark" disabled={!voucherInput.trim() || quote.loading}>Apply</Button>
                </form>
              )}

              {quoteError ? <div className="mt-4"><ErrorState message={quoteError} onRetry={quote.refetch} /></div> : null}

              {!q && quote.loading ? (
                <div className="mt-5 space-y-3"><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-full" /><Skeleton className="h-5 w-3/4" /><Skeleton className="h-10 w-full" /></div>
              ) : null}

              {q ? (
                <>
                  <dl className="mt-5 space-y-2.5 text-sm">
                    <div className="flex items-center justify-between"><dt className="text-ink-soft">Subtotal</dt><dd className="font-bold text-forest-900">{money(q.subtotalCents)}</dd></div>
                    <div className="flex items-center justify-between">
                      <dt className="text-ink-soft">Delivery fee <span className="block text-[11.5px] text-ink-mute">{q.zoneName} · {q.deliveryDistanceKm.toFixed(1)} km</span></dt>
                      <dd className="font-bold text-forest-900">{money(q.deliveryFeeCents)}</dd>
                    </div>
                    {q.discountCents > 0 ? (
                      <div className="flex items-center justify-between text-forest-700"><dt className="font-semibold">Voucher discount</dt><dd className="font-extrabold">−{money(q.discountCents)}</dd></div>
                    ) : null}
                    <div className="flex items-center justify-between border-t border-dashed border-forest-900/15 pt-3">
                      <dt className="text-base font-extrabold text-forest-900">Total</dt>
                      <dd className="font-display text-2xl font-semibold text-forest-900">{money(q.totalCents)}</dd>
                    </div>
                  </dl>

                  <div className="mt-4 flex items-center gap-2 rounded-2xl bg-cream-100 px-3.5 py-2.5 text-[12.5px] font-semibold text-ink-soft">
                    <span className="grid h-7 w-7 place-items-center rounded-full bg-white text-forest-800"><ClockIcon /></span>
                    Estimated arrival in about <span className="font-extrabold text-forest-900">{q.estimatedPrepMinutes + q.estimatedDeliveryMinutes} min</span>
                  </div>

                  {!q.restaurantOpen ? (
                    <Alert tone="warning" className="mt-3" title="The kitchen is closed right now">You can keep your basket, but the order can only be placed while the restaurant is open.</Alert>
                  ) : null}

                  <Button
                    full
                    size="lg"
                    className="mt-5"
                    loading={placing}
                    disabled={!canPlace}
                    iconRight={placing ? undefined : ArrowRight}
                    onClick={() => void placeOrder()}
                  >
                    {placing ? 'Placing your order…' : method === 'cash' ? `Place order · pay ${q ? money(q.totalCents) : ''} cash on delivery` : `Pay ${q ? money(q.totalCents) : ''} securely`}
                  </Button>
                  <p className="mt-3 text-center text-[11.5px] leading-relaxed text-ink-mute">
                    By placing this order you agree to Zimbabwe Super App&apos; fair-use and refund rules. {selectedMethodInfo?.provider === 'paynow' ? 'You will be redirected to Paynow to complete payment.' : ''}
                  </p>
                </>
              ) : null}
            </div>

            <div className="rounded-2xl bg-forest-900 p-4 text-[12.5px] leading-relaxed text-cream-200/85">
              <p className="font-bold text-cream-50">Paying with cash?</p>
              <p className="mt-1">Please have {q ? money(q.totalCents) : 'the exact amount'} ready. Your rider will confirm the 4-digit delivery code at your door.</p>
            </div>
          </div>
        </aside>
      </div>

      {/* Add address modal */}
      <Modal
        open={addressModal}
        onClose={() => setAddressModal(false)}
        title="Add a delivery address"
        description="Tap the map to drop your pin, or use your current location."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddressModal(false)} disabled={savingAddress}>Cancel</Button>
            <Button type="submit" form="address-form" loading={savingAddress}>Save address</Button>
          </>
        }
      >
        <form id="address-form" onSubmit={saveAddress} className="space-y-4">
          {addressFormError ? <Alert tone="error">{addressFormError}</Alert> : null}
          <div>
            <p className="label-base">Label</p>
            <div className="flex gap-2">
              {['Home', 'Work', 'Other'].map((l) => (
                <button key={l} type="button" onClick={() => setAddressForm((f) => ({ ...f, label: l }))} className={cx('chip', addressForm.label === l && 'chip-active')}>{l}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Suburb" value={addressForm.suburb} onChange={(e) => setAddressForm((f) => ({ ...f, suburb: e.target.value }))} placeholder="e.g. Avondale" required />
            <Input label="Street / building" value={addressForm.street} onChange={(e) => setAddressForm((f) => ({ ...f, street: e.target.value }))} placeholder="e.g. 12 King George Road" required />
          </div>
          <Input label="Nearest landmark" value={addressForm.landmark} onChange={(e) => setAddressForm((f) => ({ ...f, landmark: e.target.value }))} placeholder="e.g. Opposite Avondale Shops, next to the pharmacy" hint="Landmarks help riders find you quickly." />
          <Textarea label="Directions for the rider (optional)" value={addressForm.instructions} onChange={(e) => setAddressForm((f) => ({ ...f, instructions: e.target.value }))} placeholder="e.g. Blue gate, ring the bell twice." rows={2} />
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="label-base mb-0">Pin your exact spot</p>
              <Button variant="secondary" size="sm" icon={MapPin} loading={locating} onClick={useCurrentLocationForAddress}>Use my location</Button>
            </div>
            <LazyMap
              className="h-56 w-full overflow-hidden rounded-2xl border border-forest-900/10"
              markers={[{ id: 'pin', lat: addressForm.lat, lng: addressForm.lng, kind: 'home', label: 'Drop-off point' }]}
              fit={false}
              zoom={13}
              onClick={(lat, lng) => setAddressForm((f) => ({ ...f, lat, lng }))}
            />
            <p className="mt-1.5 text-[12px] text-ink-mute">Tap anywhere on the map to move the pin. {addressForm.lat.toFixed(4)}, {addressForm.lng.toFixed(4)}</p>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function ClockIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}
