import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BellRing,
  Bike,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  RefreshCw,
  ReceiptText,
  StickyNote,
  Store,
  User,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { formatDateTime, formatTime, money, orderLabel, orderTone, PAYMENT_METHOD_LABELS, timeAgo } from '../../lib/format';
import { useAsync, usePolling } from '../../lib/hooks';
import { useSocketEvent } from '../../lib/socket';
import { useToast } from '../../lib/toast';
import type { RestaurantOrder } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Modal, Skeleton, Textarea, cx } from '../../components/ui';
import { useRestaurantPortal } from './RestaurantPortal';

const TABS = [
  { key: 'live', label: 'Live' },
  { key: 'new', label: 'New' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'out_for_delivery', label: 'On the way' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
  { key: 'all', label: 'All' },
] as const;
type TabKey = (typeof TABS)[number]['key'];

const TAB_STATUSES: Record<TabKey, string[] | null> = {
  live: ['pending_restaurant', 'preparing', 'ready_for_pickup', 'out_for_delivery'],
  new: ['pending_restaurant'],
  preparing: ['preparing'],
  ready: ['ready_for_pickup'],
  out_for_delivery: ['out_for_delivery'],
  completed: ['delivered'],
  cancelled: ['cancelled', 'rejected', 'refunded'],
  all: null,
};

const DELIVERY_STATUS: Record<string, string> = {
  offered: 'Offer sent to rider',
  accepted: 'Rider accepted — heading to you',
  arrived_at_restaurant: 'Rider at the restaurant',
  out_for_delivery: 'Rider collected the order',
  delivered: 'Delivered',
  rejected: 'Offer declined',
  expired: 'Offer expired',
  cancelled: 'Cancelled',
};

const REJECT_REASONS = ['An item is sold out', 'Kitchen is too busy right now', 'We are closing soon', 'Delivery address is out of range'];

const PREP_PRESETS = [10, 15, 20, 30, 45, 60];

function whatsappHref(phone: string, text: string): string {
  return `https://wa.me/${phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(text)}`;
}

function isCashDue(order: RestaurantOrder): boolean {
  return order.paymentMethod === 'cash' && order.paymentStatus !== 'paid';
}

function dueText(order: RestaurantOrder): string | null {
  if (!order.acceptedAt) return null;
  const due = new Date(order.acceptedAt).getTime() + order.estimatedPrepMinutes * 60_000;
  const diffMin = Math.round((due - Date.now()) / 60_000);
  if (diffMin > 0) return `Due in ~${diffMin} min (${formatTime(new Date(due))})`;
  return `Was due ${Math.abs(diffMin)} min ago`;
}

function OrderCard({
  order,
  restaurantName,
  busy,
  onAccept,
  onReject,
  onReady,
}: {
  order: RestaurantOrder;
  restaurantName: string;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
  onReady: () => void;
}) {
  const isNew = order.status === 'pending_restaurant';
  const isPreparing = order.status === 'preparing';
  const isReady = order.status === 'ready_for_pickup';
  const isOut = order.status === 'out_for_delivery';
  const isClosed = ['delivered', 'cancelled', 'rejected', 'refunded', 'payment_failed'].includes(order.status);
  const cashDue = isCashDue(order);
  const due = isPreparing ? dueText(order) : null;

  return (
    <article
      className={cx(
        'card overflow-hidden transition',
        isNew && 'ring-2 ring-clay-400/70 shadow-glow',
        isPreparing && 'ring-1 ring-sky-300/70',
        isReady && 'ring-1 ring-violet-300/70',
      )}
    >
      {/* Header */}
      <header className={cx('flex flex-wrap items-center justify-between gap-2 border-b border-forest-900/[0.06] px-4 py-3 sm:px-5', isNew ? 'bg-clay-50/70' : 'bg-white/60')}>
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-xl', isNew ? 'bg-clay-500 text-white' : 'bg-forest-50 text-forest-700')}>
            <ReceiptText className="h-[18px] w-[18px]" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold leading-tight text-forest-900">#{order.orderNumber}</p>
            <p className="text-[12px] font-medium text-ink-mute">
              {timeAgo(order.createdAt)} · {formatDateTime(order.createdAt)}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Badge tone={orderTone(order.status)} dot>
            {orderLabel(order.status)}
          </Badge>
          <Badge tone={cashDue ? 'amber' : order.paymentStatus === 'paid' ? 'green' : 'gray'}>
            {cashDue ? `Collect cash ${money(order.totalCents)}` : `${PAYMENT_METHOD_LABELS[order.paymentMethod] || order.paymentMethod}${order.paymentStatus === 'paid' ? ' · paid' : ''}`}
          </Badge>
        </div>
      </header>

      <div className="space-y-4 px-4 py-4 sm:px-5">
        {/* Items */}
        <section>
          <ul className="space-y-2.5">
            {order.items.map((item) => (
              <li key={item.id} className="flex items-start gap-3">
                <span className="mt-0.5 grid h-6 min-w-[26px] shrink-0 place-items-center rounded-lg bg-forest-800 px-1.5 text-[12.5px] font-extrabold text-cream-50">{item.quantity}×</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold leading-snug text-forest-900">{item.name}</p>
                  {item.options.length > 0 ? (
                    <p className="mt-0.5 text-[12.5px] leading-snug text-ink-soft">
                      {item.options.map((o) => (o.groupName ? `${o.groupName}: ${o.name}` : o.name)).join(' · ')}
                    </p>
                  ) : null}
                  {item.specialInstructions ? (
                    <p className="mt-1 inline-flex items-start gap-1 rounded-lg bg-maize-50 px-2 py-1 text-[12px] font-semibold leading-snug text-maize-900">
                      <StickyNote className="mt-px h-3.5 w-3.5 shrink-0" /> {item.specialInstructions}
                    </p>
                  ) : null}
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-forest-900">{money(item.lineTotalCents)}</span>
              </li>
            ))}
          </ul>
          {order.customerNote ? (
            <p className="mt-3 rounded-xl border border-maize-200 bg-maize-50 px-3 py-2 text-[12.5px] font-semibold leading-snug text-maize-900">
              <span className="font-extrabold">Note for the kitchen:</span> {order.customerNote}
            </p>
          ) : null}
        </section>

        {/* Delivery details */}
        <section className="rounded-2xl bg-cream-100 px-3.5 py-3 text-[13px]">
          <div className="flex items-start gap-2.5">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-clay-500" />
            <div className="min-w-0 flex-1">
              <p className="font-bold leading-snug text-forest-900">{order.deliveryAddress}</p>
              {order.deliveryLandmark ? <p className="mt-0.5 text-ink-soft">Landmark: {order.deliveryLandmark}</p> : null}
              {order.deliveryInstructions ? <p className="mt-0.5 text-ink-soft">Drop-off note: {order.deliveryInstructions}</p> : null}
            </div>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-forest-900/[0.06] pt-2.5">
            <span className="inline-flex items-center gap-1.5 font-bold text-forest-900">
              <User className="h-4 w-4 text-forest-600" /> {order.customer.name}
            </span>
            {order.customer.phone ? (
              <span className="flex items-center gap-1">
                <a href={`tel:${order.customer.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 text-[12.5px] font-bold text-forest-800 shadow-sm ring-1 ring-forest-900/10 transition hover:bg-forest-50">
                  <Phone className="h-3.5 w-3.5" /> Call
                </a>
                <a
                  href={whatsappHref(order.customer.phone, `Hi ${order.customer.name.split(' ')[0]}, this is ${restaurantName} about your Zimbabwe Super App order #${order.orderNumber}.`)}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-2.5 text-[12.5px] font-bold text-forest-800 shadow-sm ring-1 ring-forest-900/10 transition hover:bg-forest-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" /> WhatsApp
                </a>
              </span>
            ) : null}
          </div>
        </section>

        {/* Rider */}
        {order.driver ? (
          <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-forest-900/[0.07] bg-white px-3.5 py-2.5 text-[13px]">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-forest-50 text-forest-700">
                <Bike className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate font-bold leading-tight text-forest-900">{order.driver.name}</p>
                <p className="truncate text-[12px] text-ink-mute">{order.delivery ? DELIVERY_STATUS[order.delivery.status] || order.delivery.status : 'Assigned rider'}</p>
              </div>
            </div>
            <a href={`tel:${order.driver.phone}`} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-forest-50 px-2.5 text-[12.5px] font-bold text-forest-800 transition hover:bg-forest-100">
              <Phone className="h-3.5 w-3.5" /> Call rider
            </a>
          </section>
        ) : isReady || isPreparing ? (
          <p className="flex items-center gap-2 rounded-2xl border border-dashed border-forest-900/15 bg-white/60 px-3.5 py-2.5 text-[12.5px] font-semibold text-ink-mute">
            <Bike className="h-4 w-4 shrink-0 text-forest-600" />
            {order.delivery?.status === 'offered' ? 'Offer sent to a nearby rider — waiting for acceptance.' : 'We are finding the closest available rider for this order.'}
          </p>
        ) : null}

        {/* Status strip */}
        {due ? (
          <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-sky-800">
            <Clock className="h-4 w-4" /> {due} · prep time {order.estimatedPrepMinutes} min
          </p>
        ) : null}
        {isNew ? (
          <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-clay-700">
            <BellRing className="h-4 w-4" /> Accept or decline — customers see an update the moment you respond.
          </p>
        ) : null}
        {order.status === 'delivered' && order.deliveredAt ? (
          <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-forest-700">
            <CheckCircle2 className="h-4 w-4" /> Delivered {formatDateTime(order.deliveredAt)}
          </p>
        ) : null}
        {order.cancellationReason && ['cancelled', 'rejected', 'refunded'].includes(order.status) ? (
          <p className="flex items-start gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-800">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" /> {order.cancellationReason}
          </p>
        ) : null}

        {/* Money */}
        <section className="grid grid-cols-3 gap-2 rounded-2xl bg-forest-900 px-3.5 py-3 text-cream-50">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-cream-200/60">Subtotal</p>
            <p className="mt-0.5 text-sm font-extrabold tabular-nums">{money(order.subtotalCents)}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-cream-200/60">Commission</p>
            <p className="mt-0.5 text-sm font-extrabold tabular-nums text-maize-300">−{money(order.commissionCents)}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-cream-200/60">Your payout</p>
            <p className="mt-0.5 text-sm font-extrabold tabular-nums text-maize-300">{money(order.restaurantPayoutCents)}</p>
          </div>
        </section>
      </div>

      {/* Actions */}
      {!isClosed ? (
        <footer className="flex flex-col gap-2 border-t border-forest-900/[0.06] bg-white/70 px-4 py-3 sm:flex-row sm:items-center sm:justify-end sm:px-5">
          {isNew ? (
            <>
              <Button variant="secondary" onClick={onReject} disabled={busy} icon={XCircle}>
                Decline
              </Button>
              <Button onClick={onAccept} loading={busy} icon={CheckCircle2}>
                Accept order
              </Button>
            </>
          ) : null}
          {isPreparing ? (
            <Button variant="dark" onClick={onReady} loading={busy} icon={UtensilsCrossed}>
              Mark as ready for pickup
            </Button>
          ) : null}
          {isReady ? (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-violet-800">
              <Store className="h-4 w-4" /> Packed and waiting for the rider to collect.
            </span>
          ) : null}
          {isOut ? (
            <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold text-clay-700">
              <Bike className="h-4 w-4" /> On the way to the customer.
            </span>
          ) : null}
        </footer>
      ) : null}
    </article>
  );
}

export default function RestaurantOrders() {
  const { restaurant } = useRestaurantPortal();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get('tab') as TabKey | null;
  const tab: TabKey = tabParam && TABS.some((t) => t.key === tabParam) ? tabParam : 'live';

  const ordersReq = useAsync(() => get<{ orders: RestaurantOrder[] }>('/restaurant/orders?status=all&limit=100'), []);
  const orders = useMemo(() => ordersReq.data?.orders || [], [ordersReq.data]);

  const [accepting, setAccepting] = useState<RestaurantOrder | null>(null);
  const [prepMinutes, setPrepMinutes] = useState<number>(restaurant.prepTimeMinutes || 25);
  const [rejecting, setRejecting] = useState<RestaurantOrder | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    await ordersReq.silentRefetch();
  };

  useSocketEvent<{ orderId?: string; status?: string }>('order:update', (payload) => {
    void refresh();
    if (payload?.status === 'pending_restaurant') {
      toast.info('New order received', 'Review the items and accept it for your kitchen.');
    }
  });
  useSocketEvent('notification', () => {
    void refresh();
  });
  usePolling(() => refresh(), 20_000, true);

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { live: 0, new: 0, preparing: 0, ready: 0, out_for_delivery: 0, completed: 0, cancelled: 0, all: orders.length };
    for (const o of orders) {
      for (const key of Object.keys(TAB_STATUSES) as TabKey[]) {
        const statuses = TAB_STATUSES[key];
        if (statuses && statuses.includes(o.status)) c[key] += 1;
      }
    }
    return c;
  }, [orders]);

  const visible = useMemo(() => {
    const statuses = TAB_STATUSES[tab];
    return statuses ? orders.filter((o) => statuses.includes(o.status)) : orders;
  }, [orders, tab]);

  function setTab(next: TabKey) {
    const nextParams = new URLSearchParams(params);
    if (next === 'live') nextParams.delete('tab');
    else nextParams.set('tab', next);
    setParams(nextParams, { replace: true });
  }

  function openAccept(order: RestaurantOrder) {
    setPrepMinutes(restaurant.prepTimeMinutes || 25);
    setAccepting(order);
  }

  function openReject(order: RestaurantOrder) {
    setReason('');
    setRejecting(order);
  }

  async function confirmAccept() {
    if (!accepting) return;
    setBusy(accepting.id);
    try {
      await post(`/restaurant/orders/${accepting.id}/accept`, { prepMinutes });
      toast.success(`Order #${accepting.orderNumber} accepted`, `Promise the customer ${prepMinutes} minutes for preparation.`);
      setAccepting(null);
      await refresh();
    } catch (err) {
      toast.error('Could not accept the order', errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function confirmReject() {
    if (!rejecting) return;
    if (reason.trim().length < 3) {
      toast.error('Tell the customer why', 'Add a short reason (at least 3 characters).');
      return;
    }
    setBusy(rejecting.id);
    try {
      await post(`/restaurant/orders/${rejecting.id}/reject`, { reason: reason.trim() });
      toast.success(`Order #${rejecting.orderNumber} declined`, 'The customer has been notified.');
      setRejecting(null);
      await refresh();
    } catch (err) {
      toast.error('Could not decline the order', errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function markReady(order: RestaurantOrder) {
    setBusy(order.id);
    try {
      await post(`/restaurant/orders/${order.id}/ready`);
      toast.success(`Order #${order.orderNumber} is ready`, 'We are assigning the closest rider now.');
      await refresh();
    } catch (err) {
      toast.error('Could not mark the order ready', errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  async function manualRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Kitchen board</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Orders</h1>
          <p className="mt-1.5 text-sm text-ink-soft">New orders appear here instantly — keep this screen open during service.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge tone={restaurant.isOpen ? 'green' : 'gray'} dot>
            {restaurant.isOpen ? 'Open now' : 'Closed'}
          </Badge>
          <Button variant="secondary" size="sm" icon={RefreshCw} loading={refreshing} onClick={() => void manualRefresh()}>
            Refresh
          </Button>
        </div>
      </div>

      {!restaurant.isOpen ? (
        <Alert tone="warning" title="Your kitchen is marked closed">
          Customers cannot place new orders while you are closed. Flip the switch in Settings to start receiving orders again.
        </Alert>
      ) : null}

      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Order status">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cx(
              'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-[13px] font-bold transition',
              tab === t.key ? 'bg-forest-800 text-cream-50 shadow-soft' : 'bg-white text-ink-soft ring-1 ring-forest-900/[0.07] hover:bg-cream-50 hover:text-forest-900',
            )}
          >
            {t.label}
            <span className={cx('rounded-full px-1.5 py-0.5 text-[10.5px] font-extrabold leading-none', tab === t.key ? 'bg-maize-400 text-forest-950' : counts[t.key] > 0 ? 'bg-forest-900/10 text-forest-900' : 'bg-forest-900/[0.04] text-ink-mute')}>
              {counts[t.key]}
            </span>
          </button>
        ))}
      </div>

      {ordersReq.error && !ordersReq.data ? (
        <ErrorState message={ordersReq.error} onRetry={() => void ordersReq.refetch()} />
      ) : ordersReq.loading && !ordersReq.data ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="card space-y-4 p-5">
              <div className="flex items-center justify-between">
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-16 w-full rounded-2xl" />
              <Skeleton className="h-12 w-full rounded-2xl" />
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={tab === 'live' ? UtensilsCrossed : ReceiptText}
          title={tab === 'live' ? 'No live orders right now' : tab === 'new' ? 'No new orders waiting' : tab === 'cancelled' ? 'No cancelled orders' : 'Nothing here yet'}
          description={
            tab === 'live'
              ? 'When a customer checks out, their order will pop up here and the sidebar counter will update. Make sure your kitchen is marked open.'
              : 'Orders will appear in this tab as soon as there is activity.'
          }
        />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {visible.map((order) => (
            <OrderCard
              key={order.id}
              order={order}
              restaurantName={restaurant.name}
              busy={busy === order.id}
              onAccept={() => openAccept(order)}
              onReject={() => openReject(order)}
              onReady={() => void markReady(order)}
            />
          ))}
        </div>
      )}

      {/* Accept modal */}
      <Modal
        open={!!accepting}
        onClose={() => (busy ? undefined : setAccepting(null))}
        title={accepting ? `Accept order #${accepting.orderNumber}` : 'Accept order'}
        description="Choose how long the kitchen needs. The customer and rider both see this estimate."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAccepting(null)} disabled={!!busy}>
              Cancel
            </Button>
            <Button onClick={() => void confirmAccept()} loading={!!busy} icon={CheckCircle2}>
              Accept · {prepMinutes} min
            </Button>
          </>
        }
      >
        {accepting ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-cream-100 px-4 py-3 text-sm">
              <p className="font-bold text-forest-900">
                {accepting.items.reduce((s, i) => s + i.quantity, 0)} items · {money(accepting.subtotalCents)} food subtotal
              </p>
              <p className="mt-0.5 text-[12.5px] text-ink-soft">
                {accepting.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
              </p>
            </div>
            <div>
              <p className="label-base">Preparation time</p>
              <div className="flex flex-wrap gap-2">
                {PREP_PRESETS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPrepMinutes(m)}
                    className={cx(
                      'h-10 min-w-[64px] rounded-xl px-3 text-sm font-bold transition',
                      prepMinutes === m ? 'bg-forest-800 text-cream-50 shadow-soft' : 'bg-white text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50',
                    )}
                  >
                    {m} min
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <button type="button" onClick={() => setPrepMinutes((v) => Math.max(5, v - 5))} className="grid h-10 w-10 place-items-center rounded-xl bg-white text-lg font-extrabold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50" aria-label="Decrease prep time">
                  −
                </button>
                <div className="flex h-10 flex-1 items-center justify-center rounded-xl bg-cream-100 text-sm font-extrabold text-forest-900">{prepMinutes} minutes</div>
                <button type="button" onClick={() => setPrepMinutes((v) => Math.min(180, v + 5))} className="grid h-10 w-10 place-items-center rounded-xl bg-white text-lg font-extrabold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50" aria-label="Increase prep time">
                  +
                </button>
              </div>
              <p className="mt-2 text-[12.5px] text-ink-mute">Your default prep time is {restaurant.prepTimeMinutes} minutes — change it in Settings.</p>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Reject modal */}
      <Modal
        open={!!rejecting}
        onClose={() => (busy ? undefined : setRejecting(null))}
        title={rejecting ? `Decline order #${rejecting.orderNumber}` : 'Decline order'}
        description="The customer is refunded automatically for paid orders. Please give a clear reason."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejecting(null)} disabled={!!busy}>
              Keep order
            </Button>
            <Button variant="danger" onClick={() => void confirmReject()} loading={!!busy} icon={XCircle}>
              Decline order
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {REJECT_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReason(r)}
                className={cx('rounded-full px-3 py-1.5 text-[12.5px] font-bold transition', reason === r ? 'bg-clay-500 text-white' : 'bg-white text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50')}
              >
                {r}
              </button>
            ))}
          </div>
          <Textarea label="Reason shown to the customer" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Oxtail is sold out for today — sorry!" required />
        </div>
      </Modal>
    </div>
  );
}
