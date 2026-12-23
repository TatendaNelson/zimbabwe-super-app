import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Banknote, Bike, Check, CircleAlert, CircleCheck, ClipboardList, Clock, CreditCard, Home, LifeBuoy, MapPin, MessageCircle, Package, Phone, RefreshCw, Star, Truck, Wallet, X } from 'lucide-react';
import { get, post } from '../../lib/api';
import { useAppConfig } from '../../lib/config';
import { formatDateTime, formatTime, money, orderIsActive, orderLabel, orderTone, PAYMENT_METHOD_LABELS, PAYMENT_STATUS, VEHICLE_EMOJI, VEHICLE_LABELS } from '../../lib/format';
import { useAsync, usePolling } from '../../lib/hooks';
import { useSocket, useSocketEvent } from '../../lib/socket';
import { useToast } from '../../lib/toast';
import type { OrderDetail, PaymentInfo } from '../../lib/types';
import LazyMap, { type MapMarker } from '../../components/LazyMap';
import { Alert, Badge, Button, ErrorState, Modal, PageLoader, Skeleton, StarInput, Stars, Textarea, cx } from '../../components/ui';

const TERMINAL = ['delivered', 'cancelled', 'rejected', 'refunded', 'payment_failed'];

function waLink(phone: string): string {
  const digits = phone.replace(/[^0-9]/g, '');
  const intl = digits.startsWith('0') ? `263${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

export default function OrderTrackingPage() {
  const { id } = useParams<{ id: string }>();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const { config } = useAppConfig();
  const { socket } = useSocket();
  const justPlaced = params.get('placed') === '1';

  const [driverLoc, setDriverLoc] = useState<{ lat: number; lng: number } | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [pollingPay, setPollingPay] = useState(false);

  const [restRating, setRestRating] = useState(0);
  const [driverRating, setDriverRating] = useState(0);
  const [restComment, setRestComment] = useState('');
  const [driverComment, setDriverComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const orderReq = useAsync(() => get<{ order: OrderDetail }>(`/orders/${id}`), [id]);
  const order = orderReq.data?.order || null;
  const prevStatus = useRef<string | null>(null);

  // Subscribe to realtime order updates.
  useEffect(() => {
    if (!socket || !id) return;
    socket.emit('order:subscribe', { orderId: id });
    return () => {
      socket.emit('order:unsubscribe', { orderId: id });
    };
  }, [socket, id]);

  useSocketEvent<{ orderId: string; status?: string; event?: string }>('order:update', (payload) => {
    if (payload.orderId === id) void orderReq.silentRefetch();
  });

  useSocketEvent<{ orderId: string; lat: number; lng: number }>('order:location', (payload) => {
    if (payload.orderId === id && typeof payload.lat === 'number' && typeof payload.lng === 'number') {
      setDriverLoc({ lat: payload.lat, lng: payload.lng });
    }
  });

  // Polling fallback so status still updates if the socket drops (common on mobile networks).
  usePolling(
    () => {
      if (order && !TERMINAL.includes(order.status)) void orderReq.silentRefetch();
    },
    15_000,
    Boolean(order && !TERMINAL.includes(order.status)),
  );

  // Announce status changes coming from the kitchen or rider.
  useEffect(() => {
    if (!order) return;
    if (prevStatus.current && prevStatus.current !== order.status) {
      const label = orderLabel(order.status, true);
      if (order.status === 'delivered') toast.success('Delivered — enjoy your meal!', 'Don’t forget to rate your kitchen and rider.');
      else if (order.status === 'cancelled' || order.status === 'rejected') toast.error(label, order.cancellationReason || undefined);
      else toast.info(label, `Order ${order.orderNumber} is now: ${label}.`);
    }
    prevStatus.current = order.status;
  }, [order?.status, order?.cancellationReason, order?.orderNumber, toast]);

  // Poll the provider while an online payment is pending (webhook may be delayed).
  const pendingPayment = order?.status === 'pending_payment' && order.payment && ['pending'].includes(order.payment.status) && order.payment.provider === 'paynow';
  const pollPayment = useCallback(async () => {
    if (!order?.payment || pollingPay) return;
    setPollingPay(true);
    try {
      await post(`/payments/${order.payment.id}/poll`, {});
      await orderReq.silentRefetch();
    } catch {
      // Provider may be unreachable; the webhook or manual "Check payment" still resolves it.
    } finally {
      setPollingPay(false);
    }
  }, [order?.payment, orderReq, pollingPay]);
  usePolling(() => void pollPayment(), 6000, Boolean(pendingPayment && config?.paynowConfigured));

  async function retryPayment() {
    if (!order) return;
    setPayBusy(true);
    try {
      const res = await post<{ payment: PaymentInfo; order: OrderDetail }>(`/orders/${order.id}/pay`, {});
      if (res.payment.redirectUrl) {
        window.location.href = res.payment.redirectUrl;
        return;
      }
      toast.error('Payment could not be started', 'The payment provider is not reachable right now. Please try again shortly.');
      await orderReq.silentRefetch();
    } catch (err) {
      toast.error('Payment could not be started', err instanceof Error ? err.message : undefined);
    } finally {
      setPayBusy(false);
    }
  }

  async function cancelOrder() {
    if (!order) return;
    setCancelling(true);
    try {
      await post(`/orders/${order.id}/cancel`, { reason: cancelReason.trim() || 'Changed my mind' });
      setCancelOpen(false);
      toast.success('Order cancelled', 'The kitchen has been notified.');
      await orderReq.refetch();
    } catch (err) {
      toast.error('Could not cancel order', err instanceof Error ? err.message : undefined);
    } finally {
      setCancelling(false);
    }
  }

  async function submitReview(e: React.FormEvent) {
    e.preventDefault();
    if (!order) return;
    if (restRating < 1) {
      setReviewError('Give the restaurant a star rating first.');
      return;
    }
    setReviewError(null);
    setReviewBusy(true);
    try {
      await post(`/orders/${order.id}/review`, {
        restaurantRating: restRating,
        driverRating: order.driver && driverRating > 0 ? driverRating : null,
        restaurantComment: restComment.trim() || null,
        driverComment: order.driver && driverComment.trim() ? driverComment.trim() : null,
      });
      toast.success('Thanks for your feedback!', 'Your rating helps the whole Zimbabwe Super App community.');
      await orderReq.refetch();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Could not submit your review.');
    } finally {
      setReviewBusy(false);
    }
  }

  if (orderReq.loading && !order) {
    return (
      <div className="container-x max-w-5xl py-8">
        <PageLoader label="Loading your order…" />
      </div>
    );
  }
  if (orderReq.error || !order) {
    return (
      <div className="container-x max-w-2xl py-12">
        {orderReq.error ? <ErrorState message={orderReq.error} onRetry={orderReq.refetch} /> : null}
        <div className="mt-4 text-center"><Link to="/orders" className="link">Back to my orders</Link></div>
      </div>
    );
  }

  const statusInfo = PAYMENT_STATUS[order.paymentStatus] || { label: order.paymentStatus, tone: 'gray' };
  const isActive = orderIsActive(order.status);
  const isTerminalBad = ['cancelled', 'rejected', 'refunded', 'payment_failed'].includes(order.status);
  const showCode = Boolean(order.deliveryCode) && ['preparing', 'ready_for_pickup', 'out_for_delivery'].includes(order.status) && Boolean(order.driver);
  const methodLabel = PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod;

  const steps = [
    { key: 'placed', label: 'Order placed', description: 'We received your order', at: order.createdAt, icon: ClipboardList },
    { key: 'accepted', label: 'Restaurant accepted', description: order.estimatedPrepMinutes ? `Preparing — about ${order.estimatedPrepMinutes} min` : 'The kitchen is preparing your food', at: order.acceptedAt, icon: Check },
    { key: 'ready', label: 'Ready for pickup', description: 'Packed and waiting for your rider', at: order.readyAt, icon: Package },
    { key: 'picked_up', label: 'On the way', description: 'Your rider has collected the order', at: order.pickedUpAt, icon: Truck },
    { key: 'delivered', label: 'Delivered', description: 'Enjoy your meal!', at: order.deliveredAt, icon: Home },
  ];
  const currentStepIndex = (() => {
    if (order.status === 'pending_payment') return -1;
    if (order.status === 'pending_restaurant') return 0;
    if (order.status === 'preparing') return 1;
    if (order.status === 'ready_for_pickup') return 2;
    if (order.status === 'out_for_delivery') return 3;
    if (order.status === 'delivered') return 4;
    return 0;
  })();

  const isParcel = order.vertical === 'parcel';
  const markers: MapMarker[] = [
    isParcel && order.pickupLat !== null && order.pickupLng !== null
      ? { id: 'restaurant', lat: order.pickupLat, lng: order.pickupLng, kind: 'restaurant', label: 'Collection point' }
      : { id: 'restaurant', lat: order.restaurant.lat, lng: order.restaurant.lng, kind: 'restaurant', label: order.restaurant.name },
    { id: 'home', lat: order.delivery.lat, lng: order.delivery.lng, kind: 'home', label: 'Drop-off' },
  ];
  if (driverLoc) markers.push({ id: 'driver', lat: driverLoc.lat, lng: driverLoc.lng, kind: 'driver', label: order.driver ? `${order.driver.fullName} (your rider)` : 'Your rider' });

  return (
    <div className="container-x max-w-6xl py-6 sm:py-8">
      <Link to="/orders" className="inline-flex items-center gap-1.5 text-sm font-bold text-forest-700 hover:text-clay-600">
        <ArrowLeft className="h-4 w-4" /> My orders
      </Link>

      {justPlaced ? (
        <Alert tone="success" className="mt-4" title="Order placed successfully 🎉">
          {order.status === 'pending_payment' ? 'Complete your payment below so we can dispatch your rider.' : `We received ${isParcel ? 'your courier request' : `order ${order.orderNumber}`} for ${order.restaurant.name}. You can follow every step here.`}
        </Alert>
      ) : null}

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-forest-900/10 bg-white text-xl font-extrabold text-forest-900 shadow-soft">
            {order.restaurant.logoUrl ? <img src={order.restaurant.logoUrl} alt="" className="h-full w-full object-cover" /> : order.restaurant.name.slice(0, 1)}
          </span>
          <div>
            <p className="text-[12px] font-bold uppercase tracking-wider text-ink-mute">Order {order.orderNumber}</p>
            <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">{order.restaurant.name}</h1>
            <p className="mt-0.5 text-[13px] font-medium text-ink-mute">Placed {formatDateTime(order.createdAt)} · {order.items.reduce((s, i) => s + i.quantity, 0)} items</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={orderTone(order.status)} dot className="px-3 py-1 text-[12.5px]">{orderLabel(order.status, true)}</Badge>
          <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
        </div>
      </div>

      {isTerminalBad ? (
        <Alert tone={order.status === 'cancelled' ? 'warning' : 'error'} className="mt-5" title={orderLabel(order.status, true)}>
          {order.cancellationReason ? <span>{order.cancellationReason}. </span> : null}
          {order.paymentStatus === 'refund_pending' ? 'Any refund due will be processed by our team — you will be notified.' : order.status === 'cancelled' ? 'You were not charged for this order.' : 'If you paid online, any refund will appear on your order once processed.'}
        </Alert>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        <div className="space-y-5">
          {/* Payment pending */}
          {order.status === 'pending_payment' ? (
            <section className="card p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-maize-100 text-maize-800"><Wallet className="h-5 w-5" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-semibold">Complete your payment</h2>
                  <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                    Pay <span className="font-extrabold text-forest-900">{money(order.totalCents)}</span> with {methodLabel} to send your order to {order.restaurant.name}. We only notify the kitchen once the provider confirms your payment.
                  </p>
                  {order.payment?.instructions ? <p className="mt-2 rounded-xl bg-cream-100 px-3 py-2 text-[13px] font-medium text-ink-soft">{order.payment.instructions}</p> : null}
                  {order.payment?.status === 'failed' || order.paymentStatus === 'failed' ? (
                    <Alert tone="error" className="mt-3" title="Your last payment attempt did not complete">No money was taken for this attempt. You can safely try again.</Alert>
                  ) : null}
                  <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                    {order.payment?.redirectUrl && order.payment.status === 'pending' ? (
                      <Button size="lg" iconRight={CreditCard} onClick={() => { window.location.href = order.payment!.redirectUrl!; }}>
                        Pay now with {methodLabel}
                      </Button>
                    ) : null}
                    <Button size="lg" variant={order.payment?.redirectUrl && order.payment.status === 'pending' ? 'secondary' : 'primary'} loading={payBusy} icon={RefreshCw} onClick={() => void retryPayment()}>
                      {order.payment?.status === 'failed' || order.paymentStatus === 'failed' ? 'Try payment again' : 'Start a new payment'}
                    </Button>
                    {pendingPayment && config?.paynowConfigured ? (
                      <Button size="lg" variant="ghost" loading={pollingPay} onClick={() => void pollPayment()}>I&apos;ve paid — check status</Button>
                    ) : null}
                  </div>
                  {order.payments && order.payments.length > 1 ? (
                    <p className="mt-3 text-[12px] text-ink-mute">{order.payments.length} payment attempts recorded. Only a confirmed payment releases your order.</p>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          {/* Live status */}
          {!isTerminalBad ? (
            <section className="card overflow-hidden">
              <div className={cx('px-5 py-4 sm:px-6', order.status === 'delivered' ? 'bg-forest-800 text-cream-50' : 'bg-cream-50')}>
                <div className="flex items-center gap-3">
                  <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-2xl', order.status === 'delivered' ? 'bg-maize-400 text-forest-950' : 'bg-forest-800 text-maize-300')}>
                    {order.status === 'delivered' ? <CircleCheck className="h-5 w-5" /> : <Bike className="h-5 w-5" />}
                  </span>
                  <div>
                    <h2 className={cx('font-display text-xl font-semibold', order.status === 'delivered' && 'text-cream-50')}>
                      {order.status === 'delivered' ? 'Delivered — enjoy your meal!' : order.status === 'out_for_delivery' ? 'Your order is on the way' : order.status === 'pending_restaurant' ? 'Waiting for the kitchen to accept' : order.status === 'preparing' ? 'The kitchen is cooking' : order.status === 'ready_for_pickup' ? 'Ready — finding your rider' : 'Order update'}
                    </h2>
                    <p className={cx('mt-0.5 text-[13px]', order.status === 'delivered' ? 'text-cream-200/80' : 'text-ink-mute')}>
                      {order.status === 'out_for_delivery' ? `Arriving in about ${Math.max(5, order.estimatedDeliveryMinutes)} min · ${order.deliveryDistanceKm.toFixed(1)} km away` : order.status === 'preparing' ? `Estimated prep time ${order.estimatedPrepMinutes} min` : order.status === 'pending_restaurant' ? 'Most kitchens respond within 2 minutes.' : order.status === 'ready_for_pickup' ? 'A nearby rider is being offered your delivery.' : order.status === 'delivered' && order.deliveredAt ? `Delivered at ${formatTime(order.deliveredAt)}` : ''}
                    </p>
                  </div>
                </div>
              </div>
              <ol className="px-5 py-5 sm:px-6">
                {steps.map((step, idx) => {
                  const done = idx <= currentStepIndex;
                  const current = idx === currentStepIndex && order.status !== 'delivered';
                  return (
                    <li key={step.key} className="relative flex gap-4 pb-6 last:pb-0">
                      {idx < steps.length - 1 ? <span className={cx('absolute left-[17px] top-9 h-[calc(100%-24px)] w-0.5', idx < currentStepIndex ? 'bg-forest-700' : 'bg-forest-900/10')} /> : null}
                      <span className={cx('relative z-10 grid h-9 w-9 shrink-0 place-items-center rounded-full border-2 transition', done ? 'border-forest-700 bg-forest-700 text-white' : 'border-forest-900/15 bg-white text-forest-900/30')}>
                        {current ? <span className="absolute inset-0 animate-ping rounded-full bg-clay-400/50" /> : null}
                        <step.icon className={cx('relative h-4 w-4', current && 'text-white')} />
                        {current ? <span className="absolute inset-0 grid place-items-center rounded-full bg-clay-500 text-white"><step.icon className="h-4 w-4" /></span> : null}
                      </span>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex items-baseline justify-between gap-3">
                          <p className={cx('text-sm font-extrabold', done ? 'text-forest-900' : 'text-ink-mute')}>{step.label}</p>
                          {step.at ? <span className="shrink-0 text-[12px] font-semibold text-ink-mute">{formatTime(step.at)}</span> : current ? <span className="shrink-0 rounded-full bg-clay-50 px-2 py-0.5 text-[11px] font-extrabold text-clay-700">In progress</span> : null}
                        </div>
                        <p className="mt-0.5 text-[12.5px] leading-snug text-ink-mute">{step.description}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}

          {/* Delivery code */}
          {showCode ? (
            <section className="rounded-3xl border-2 border-dashed border-clay-300 bg-clay-50 p-5 sm:p-6">
              <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="eyebrow text-clay-700">Your handover code</p>
                  <h2 className="mt-1 font-display text-xl font-semibold text-forest-900">Give this 4-digit code to your rider at the door</h2>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">It confirms the right order reached the right person. Never share it before your food arrives.</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {order.deliveryCode!.split('').map((d, i) => (
                    <span key={i} className="grid h-14 w-11 place-items-center rounded-2xl bg-forest-900 font-mono text-2xl font-extrabold text-cream-50 shadow-soft sm:h-16 sm:w-12 sm:text-3xl">{d}</span>
                  ))}
                </div>
              </div>
            </section>
          ) : null}

          {/* Driver */}
          {order.driver && order.status !== 'delivered' && order.status !== 'cancelled' && order.status !== 'rejected' ? (
            <section className="card p-5 sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-semibold">Your rider</h2>
                <span className="text-[12px] font-bold text-ink-mute">{driverLoc ? 'Live location on map' : 'Location updates while riding'}</span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-forest-800 text-2xl">{VEHICLE_EMOJI[order.driver.vehicleType] || '🛵'}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-base font-extrabold text-forest-900">{order.driver.fullName}</p>
                  <p className="text-[13px] font-medium text-ink-mute">
                    {VEHICLE_LABELS[order.driver.vehicleType] || order.driver.vehicleType}{order.driver.vehicleRegistration ? ` · ${order.driver.vehicleRegistration}` : ''}
                    {order.driver.rating > 0 ? ` · ${order.driver.rating.toFixed(1)} ★` : ''}
                  </p>
                </div>
                <div className="flex gap-2">
                  <a href={`tel:${order.driver.phone}`} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-forest-800 px-4 text-sm font-bold text-cream-50 transition hover:bg-forest-900">
                    <Phone className="h-4 w-4" /> Call
                  </a>
                  <a href={waLink(order.driver.phone)} target="_blank" rel="noreferrer" className="inline-flex h-11 items-center gap-2 rounded-2xl border border-forest-900/15 bg-white px-4 text-sm font-bold text-forest-900 transition hover:bg-cream-100">
                    <MessageCircle className="h-4 w-4" /> WhatsApp
                  </a>
                </div>
              </div>
            </section>
          ) : null}

          {/* Review */}
          {order.status === 'delivered' ? (
            order.review ? (
              <section className="card p-5 sm:p-6">
                <h2 className="text-lg font-semibold">Your review</h2>
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-bold text-forest-900">Restaurant:</span> <Stars rating={order.review.restaurantRating} /><span className="text-ink-mute">{order.review.restaurantRating}/5</span></div>
                  {order.review.restaurantComment ? <p className="rounded-2xl bg-cream-100 px-4 py-3 text-sm italic text-ink-soft">“{order.review.restaurantComment}”</p> : null}
                  {order.review.driverRating ? (
                    <div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-bold text-forest-900">Rider:</span> <Stars rating={order.review.driverRating} /><span className="text-ink-mute">{order.review.driverRating}/5</span></div>
                  ) : null}
                  {order.review.driverComment ? <p className="rounded-2xl bg-cream-100 px-4 py-3 text-sm italic text-ink-soft">“{order.review.driverComment}”</p> : null}
                </div>
              </section>
            ) : (
              <section className="card p-5 sm:p-6">
                <h2 className="text-lg font-semibold">How was your order?</h2>
                <p className="mt-1 text-[13px] text-ink-mute">Your rating helps {order.restaurant.name} and your rider — and helps other Harare food lovers choose well.</p>
                <form onSubmit={submitReview} className="mt-4 space-y-4">
                  {reviewError ? <Alert tone="error">{reviewError}</Alert> : null}
                  <StarInput label={`Rate ${order.restaurant.name}`} value={restRating} onChange={setRestRating} />
                  <Textarea label="Comment for the restaurant (optional)" value={restComment} onChange={(e) => setRestComment(e.target.value)} placeholder="What did you love? What could be better?" rows={2} maxLength={1000} />
                  {order.driver ? (
                    <>
                      <StarInput label={`Rate your rider, ${order.driver.fullName}`} value={driverRating} onChange={setDriverRating} />
                      <Textarea label="Comment for the rider (optional)" value={driverComment} onChange={(e) => setDriverComment(e.target.value)} placeholder="Was delivery smooth and friendly?" rows={2} maxLength={1000} />
                    </>
                  ) : null}
                  <Button type="submit" size="lg" loading={reviewBusy} icon={Star}>Submit review</Button>
                </form>
              </section>
            )
          ) : null}

          {/* Items & events */}
          <section className="card p-5 sm:p-6">
            <h2 className="text-lg font-semibold">Order details</h2>
            <ul className="mt-4 divide-y divide-forest-900/[0.06]">
              {order.items.map((item) => (
                <li key={item.id} className="flex items-start justify-between gap-4 py-3 first:pt-0">
                  <div className="flex min-w-0 gap-3">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-forest-50 text-[12px] font-extrabold text-forest-800">{item.quantity}×</span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-forest-900">{item.name}</p>
                      {item.options.length > 0 ? <p className="mt-0.5 text-[12px] leading-snug text-ink-mute">{item.options.map((o) => o.name).join(' · ')}</p> : null}
                      {item.specialInstructions ? <p className="mt-0.5 text-[12px] italic text-clay-700">“{item.specialInstructions}”</p> : null}
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-bold text-forest-900">{money(item.lineTotalCents)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-3 space-y-2 border-t border-dashed border-forest-900/10 pt-3 text-sm">
              <div className="flex justify-between"><dt className="text-ink-soft">Subtotal</dt><dd className="font-semibold">{money(order.subtotalCents)}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-soft">Delivery fee</dt><dd className="font-semibold">{money(order.deliveryFeeCents)}</dd></div>
              {order.discountCents > 0 ? <div className="flex justify-between text-forest-700"><dt className="font-semibold">Voucher {order.voucherCode ? `(${order.voucherCode})` : ''}</dt><dd className="font-bold">−{money(order.discountCents)}</dd></div> : null}
              <div className="flex justify-between border-t border-dashed border-forest-900/10 pt-2 text-base font-extrabold text-forest-900"><dt>Total</dt><dd>{money(order.totalCents)}</dd></div>
            </dl>
            {order.events.length > 0 ? (
              <div className="mt-5">
                <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-mute">Activity</p>
                <ul className="space-y-2">
                  {order.events.slice().reverse().map((ev) => (
                    <li key={ev.id} className="flex items-start gap-2.5 text-[12.5px]">
                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-forest-500" />
                      <span className="flex-1 text-ink-soft">{ev.message}</span>
                      <span className="shrink-0 font-medium text-ink-mute">{formatTime(ev.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
        </div>

        {/* Sidebar */}
        <aside className="space-y-5">
          <div className="card overflow-hidden">
            <LazyMap markers={markers} className="h-60 w-full" />
            <div className="p-4">
              {isParcel && order.pickupAddressText ? (
                <p className="mb-2 flex items-start gap-2 text-[13px] font-semibold text-forest-900">
                  <Package className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" />
                  <span>Collect from: {order.pickupAddressText}{order.parcelSize ? <span className="block text-[12.5px] font-medium capitalize text-ink-mute">{order.parcelSize} parcel{order.parcelDescription ? ` · ${order.parcelDescription}` : ''}</span> : null}</span>
                </p>
              ) : null}
              <p className="flex items-start gap-2 text-[13px] font-semibold text-forest-900">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay-500" />
                <span>Deliver to: {order.delivery.addressText}{order.delivery.landmark ? <span className="block text-[12.5px] font-medium text-ink-mute">Landmark: {order.delivery.landmark}</span> : null}</span>
              </p>
              {order.delivery.instructions ? <p className="mt-2 rounded-xl bg-cream-100 px-3 py-2 text-[12.5px] text-ink-soft">Note: {order.delivery.instructions}</p> : null}
              {driverLoc ? <p className="mt-2 text-[12px] font-bold text-forest-700">● Rider location updating live</p> : null}
            </div>
          </div>

          <div className="card p-5">
            <h3 className="text-base font-semibold">Need a hand?</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-mute">Something wrong with this order? Our Harare support team can help with missing items, late deliveries or refunds.</p>
            <div className="mt-3 flex flex-col gap-2">
              <Link to={`/support?orderId=${order.id}`} className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-forest-900/15 bg-white text-sm font-bold text-forest-900 transition hover:bg-cream-100">
                <LifeBuoy className="h-4 w-4" /> Get help with this order
              </Link>
              <a href={`tel:${order.restaurant.phone}`} className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-forest-900/15 bg-white text-sm font-bold text-forest-900 transition hover:bg-cream-100">
                <Phone className="h-4 w-4" /> Call {order.restaurant.name}
              </a>
              {order.status === 'pending_restaurant' ? (
                <Button variant="ghost" className="text-clay-600 hover:bg-clay-50" icon={X} onClick={() => { setCancelReason(''); setCancelOpen(true); }}>
                  Cancel order
                </Button>
              ) : null}
            </div>
            {order.status === 'pending_restaurant' ? <p className="mt-2 text-[11.5px] leading-snug text-ink-mute">You can cancel free of charge until the restaurant accepts your order.</p> : null}
          </div>

          <div className="rounded-2xl bg-forest-900 p-4 text-[12.5px] leading-relaxed text-cream-200/85">
            <p className="flex items-center gap-2 font-bold text-cream-50"><Banknote className="h-4 w-4 text-maize-300" /> {methodLabel}</p>
            <p className="mt-1">{order.paymentMethod === 'cash' ? (order.paymentStatus === 'paid' ? 'Cash received by your rider. Thank you!' : 'Please have the exact total ready to hand to your rider.') : order.paymentStatus === 'paid' ? 'Paid online — no need to pay the rider.' : 'Your online payment is still being confirmed.'}</p>
          </div>
        </aside>
      </div>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel this order?"
        description="The kitchen hasn't accepted it yet, so you won't be charged."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCancelOpen(false)} disabled={cancelling}>Keep order</Button>
            <Button variant="danger" loading={cancelling} onClick={() => void cancelOrder()}>Cancel order</Button>
          </>
        }
      >
        <Textarea label="Reason (optional)" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="e.g. Ordered the wrong restaurant" rows={2} maxLength={300} />
      </Modal>
    </div>
  );
}
