import { useMemo, useState } from 'react';
import { Bike, Clock, MapPin, Phone, RefreshCw, Search, Send, User, Wallet } from 'lucide-react';
import { errorMessage, get, post, qs } from '../../lib/api';
import { formatDateTime, money, orderLabel, orderTone, PAYMENT_METHOD_LABELS, PAYMENT_STATUS, timeAgo, VEHICLE_EMOJI, VEHICLE_LABELS } from '../../lib/format';
import { useAsync, useDebounced } from '../../lib/hooks';
import { useSocketEvent } from '../../lib/socket';
import { useToast } from '../../lib/toast';
import type { AdminDriver, AdminOrder, OrderDetail } from '../../lib/types';
import { Badge, Button, Drawer, EmptyState, ErrorState, Modal, Select, Skeleton, cx } from '../../components/ui';

const STATUS_OPTIONS = ['all', 'pending_payment', 'pending_restaurant', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'delivered', 'cancelled', 'rejected', 'refunded', 'payment_failed'];

const DELIVERY_STATUS: Record<string, string> = {
  offered: 'Offer sent — awaiting rider response',
  accepted: 'Rider accepted — heading to restaurant',
  arrived_at_restaurant: 'Rider at restaurant',
  out_for_delivery: 'Rider collected — on the way',
  delivered: 'Delivered',
  rejected: 'Offer declined',
  expired: 'Offer expired',
  cancelled: 'Cancelled',
};

export default function AdminOrdersPage() {
  const toast = useToast();
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 350);
  const listReq = useAsync(() => get<{ orders: AdminOrder[] }>(`/admin/orders${qs({ status, q: debouncedQ, limit: 100 })}`), [status, debouncedQ]);

  const [detailId, setDetailId] = useState<string | null>(null);
  const detailReq = useAsync(() => get<{ order: OrderDetail }>(`/admin/orders/${detailId}`), [detailId], { enabled: !!detailId });

  const [assignOpen, setAssignOpen] = useState(false);
  const [driverId, setDriverId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const driversReq = useAsync(() => get<{ drivers: AdminDriver[] }>('/admin/drivers?status=approved'), [], { enabled: assignOpen });

  const orders = useMemo(() => listReq.data?.orders || [], [listReq.data]);
  const detail = detailId ? detailReq.data?.order || null : null;

  useSocketEvent<{ orderId?: string }>('order:update', () => {
    void listReq.silentRefetch();
    if (detailId) void detailReq.silentRefetch();
  });

  function openDetail(id: string) {
    detailReq.setData(null);
    setDetailId(id);
  }

  function openAssign() {
    setDriverId(detail?.driver?.id || '');
    setAssignOpen(true);
  }

  async function assign() {
    if (!detailId) return;
    if (!driverId) {
      toast.error('Choose a rider', 'Select an approved rider to send the offer to.');
      return;
    }
    setAssigning(true);
    try {
      const res = await post<{ offer: { deliveryId: string; expiresAt: string }; order: OrderDetail }>(`/admin/orders/${detailId}/assign`, { driverId });
      const chosen = (driversReq.data?.drivers || []).find((d) => d.userId === driverId);
      toast.success(`Offer sent to ${chosen?.fullName || 'the rider'}`, 'They have 2 minutes to accept before it expires.');
      setAssignOpen(false);
      detailReq.setData({ order: res.order });
      void listReq.silentRefetch();
    } catch (err) {
      toast.error('Could not assign the rider', errorMessage(err));
    } finally {
      setAssigning(false);
    }
  }

  const canAssign = detail ? ['preparing', 'ready_for_pickup'].includes(detail.status) : false;
  const drivers = driversReq.data?.drivers || [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Orders</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Every order across the marketplace. Open one to see the full money trail and assign or reassign a rider.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void listReq.silentRefetch()} loading={listReq.loading && !!listReq.data}>
          Refresh
        </Button>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search order number, customer or restaurant" className="input-base h-11 pl-10 text-sm" aria-label="Search orders" />
        </div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-base h-11 w-full appearance-none text-sm font-semibold sm:w-56" aria-label="Filter by status">
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {s === 'all' ? 'All statuses' : orderLabel(s)}
            </option>
          ))}
        </select>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="card divide-y divide-forest-900/[0.06]">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-5 py-4">
              <Skeleton className="h-4 w-48" />
              <Skeleton className="h-6 w-24 rounded-full" />
            </div>
          ))}
        </div>
      ) : orders.length === 0 ? (
        <EmptyState icon={Search} title="No orders found" description="Try a different status filter or clear the search." />
      ) : (
        <div className="card overflow-hidden">
          {/* Desktop header */}
          <div className="hidden grid-cols-[1.1fr_1.2fr_1.2fr_0.9fr_0.8fr_0.7fr_0.7fr_auto] gap-3 border-b border-forest-900/[0.06] bg-white/70 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute xl:grid">
            <span>Order</span>
            <span>Customer</span>
            <span>Restaurant</span>
            <span>Status</span>
            <span>Payment</span>
            <span className="text-right">Total</span>
            <span>Rider</span>
            <span className="w-14" />
          </div>
          <ul className="divide-y divide-forest-900/[0.05]">
            {orders.map((o) => (
              <li key={o.id} className="grid grid-cols-1 gap-2 px-4 py-3.5 transition hover:bg-cream-50/70 sm:px-5 xl:grid-cols-[1.1fr_1.2fr_1.2fr_0.9fr_0.8fr_0.7fr_0.7fr_auto] xl:items-center xl:gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-extrabold text-forest-900">#{o.orderNumber}</p>
                  <p className="text-[12px] text-ink-mute">
                    {timeAgo(o.createdAt)} · {formatDateTime(o.createdAt)}
                  </p>
                </div>
                <div className="min-w-0 text-[12.5px]">
                  <p className="truncate font-bold text-forest-900">{o.customer.name}</p>
                  <p className="truncate text-ink-mute">{o.customer.phone}</p>
                </div>
                <div className="min-w-0 text-[12.5px]">
                  <p className="truncate font-bold text-forest-900">{o.restaurant.name}</p>
                  <p className="truncate text-ink-mute">{o.restaurant.suburb}</p>
                </div>
                <div>
                  <Badge tone={orderTone(o.status)} dot>
                    {orderLabel(o.status)}
                  </Badge>
                </div>
                <div className="text-[12.5px]">
                  <p className="font-semibold text-forest-900">{PAYMENT_METHOD_LABELS[o.paymentMethod] || o.paymentMethod}</p>
                  <p className="text-[11.5px] text-ink-mute">{PAYMENT_STATUS[o.paymentStatus]?.label || o.paymentStatus}</p>
                </div>
                <div className="text-[13px] xl:text-right">
                  <p className="font-extrabold tabular-nums text-forest-900">{money(o.totalCents)}</p>
                  <p className="text-[11px] text-ink-mute">comm. {money(o.commissionCents)}</p>
                </div>
                <div className="min-w-0 text-[12.5px]">
                  {o.driver ? (
                    <p className="truncate font-semibold text-forest-900">{o.driver.name}</p>
                  ) : o.delivery ? (
                    <span className="text-[11.5px] font-bold text-clay-700">{DELIVERY_STATUS[o.delivery.status]?.split(' ')[0] || o.delivery.status}</span>
                  ) : (
                    <span className="text-ink-mute">Unassigned</span>
                  )}
                </div>
                <div className="xl:text-right">
                  <Button size="sm" variant="soft" onClick={() => openDetail(o.id)}>
                    View
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Order detail drawer */}
      <Drawer open={!!detailId} onClose={() => setDetailId(null)} title={detail ? `Order #${detail.orderNumber}` : 'Order details'}>
        {detailReq.loading && !detail ? (
          <div className="space-y-3">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-32 w-full rounded-2xl" />
            <Skeleton className="h-32 w-full rounded-2xl" />
          </div>
        ) : detailReq.error && !detail ? (
          <ErrorState message={detailReq.error} onRetry={() => void detailReq.refetch()} />
        ) : detail ? (
          <div className="space-y-4 text-[13px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone={orderTone(detail.status)} dot>
                {orderLabel(detail.status)}
              </Badge>
              <Badge tone={PAYMENT_STATUS[detail.paymentStatus]?.tone || 'gray'}>{PAYMENT_STATUS[detail.paymentStatus]?.label || detail.paymentStatus}</Badge>
              <Badge tone="gray">{PAYMENT_METHOD_LABELS[detail.paymentMethod] || detail.paymentMethod}</Badge>
            </div>

            {detail.cancellationReason ? <p className="rounded-xl bg-red-50 px-3 py-2 font-semibold text-red-800">{detail.cancellationReason}</p> : null}

            {/* Money */}
            <section className="rounded-2xl bg-forest-900 px-4 py-3.5 text-cream-50">
              <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/60">Order economics</p>
              <dl className="mt-2 space-y-1.5 text-[13px]">
                <div className="flex justify-between gap-2"><dt className="text-cream-200/80">Food subtotal</dt><dd className="font-bold tabular-nums">{money(detail.subtotalCents)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-cream-200/80">Delivery fee</dt><dd className="font-bold tabular-nums">{money(detail.deliveryFeeCents)}</dd></div>
                {detail.discountCents > 0 ? (
                  <div className="flex justify-between gap-2"><dt className="text-cream-200/80">Discount{detail.voucherCode ? ` (${detail.voucherCode})` : ''}</dt><dd className="font-bold tabular-nums text-maize-300">−{money(detail.discountCents)}</dd></div>
                ) : null}
                <div className="flex justify-between gap-2 border-t border-white/15 pt-1.5"><dt className="font-bold">Customer total</dt><dd className="font-extrabold tabular-nums">{money(detail.totalCents)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-cream-200/80">Commission ({Math.round(detail.commissionRate * 1000) / 10}%)</dt><dd className="font-bold tabular-nums text-maize-300">{money(detail.commissionCents)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-cream-200/80">Restaurant payout</dt><dd className="font-bold tabular-nums">{money(detail.restaurantPayoutCents)}</dd></div>
                <div className="flex justify-between gap-2"><dt className="text-cream-200/80">Rider pay</dt><dd className="font-bold tabular-nums">{money(detail.driverPayCents)}</dd></div>
                <div className="flex justify-between gap-2 border-t border-white/15 pt-1.5"><dt className="font-bold">Platform net</dt><dd className="font-extrabold tabular-nums text-maize-300">{money(detail.platformNetCents)}</dd></div>
              </dl>
            </section>

            {/* People */}
            <section className="grid gap-2.5 sm:grid-cols-2">
              <div className="rounded-2xl border border-forest-900/[0.07] bg-white px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute"><User className="h-3.5 w-3.5" /> Customer</p>
                <p className="mt-1 font-bold text-forest-900">{detail.customer.fullName}</p>
                {detail.customer.phone ? (
                  <a href={`tel:${detail.customer.phone}`} className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-forest-700 hover:text-clay-600">
                    <Phone className="h-3.5 w-3.5" /> {detail.customer.phone}
                  </a>
                ) : null}
              </div>
              <div className="rounded-2xl border border-forest-900/[0.07] bg-white px-3.5 py-3">
                <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute"><Bike className="h-3.5 w-3.5" /> Rider</p>
                {detail.driver ? (
                  <>
                    <p className="mt-1 font-bold text-forest-900">{detail.driver.fullName}</p>
                    <p className="text-[12.5px] text-ink-soft">
                      {VEHICLE_EMOJI[detail.driver.vehicleType] || ''} {VEHICLE_LABELS[detail.driver.vehicleType] || detail.driver.vehicleType}
                      {detail.driver.vehicleRegistration ? ` · ${detail.driver.vehicleRegistration}` : ''} · ★ {detail.driver.rating.toFixed(1)}
                    </p>
                    <a href={`tel:${detail.driver.phone}`} className="mt-0.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-forest-700 hover:text-clay-600">
                      <Phone className="h-3.5 w-3.5" /> {detail.driver.phone}
                    </a>
                  </>
                ) : (
                  <p className="mt-1 text-ink-mute">No rider assigned yet.</p>
                )}
                {detail.deliveryRecord ? (
                  <p className="mt-2 rounded-lg bg-cream-100 px-2.5 py-1.5 text-[12px] font-semibold text-ink-soft">
                    {DELIVERY_STATUS[detail.deliveryRecord.status] || detail.deliveryRecord.status}
                    {detail.deliveryRecord.status === 'offered' ? ` · expires ${formatDateTime(detail.deliveryRecord.expiresAt)}` : ''}
                  </p>
                ) : null}
              </div>
            </section>

            {/* Delivery */}
            <section className="rounded-2xl border border-forest-900/[0.07] bg-white px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute"><MapPin className="h-3.5 w-3.5" /> Delivery</p>
              <p className="mt-1 font-bold text-forest-900">{detail.delivery.addressText}</p>
              {detail.delivery.landmark ? <p className="text-[12.5px] text-ink-soft">Landmark: {detail.delivery.landmark}</p> : null}
              {detail.delivery.instructions ? <p className="text-[12.5px] text-ink-soft">Instructions: {detail.delivery.instructions}</p> : null}
              <p className="mt-1 text-[12px] text-ink-mute">
                {detail.deliveryDistanceKm.toFixed(1)} km trip · est. prep {detail.estimatedPrepMinutes} min · est. total {detail.estimatedDeliveryMinutes} min
              </p>
              {detail.customerNote ? <p className="mt-2 rounded-lg bg-maize-50 px-2.5 py-1.5 text-[12px] font-semibold text-maize-900">Customer note: {detail.customerNote}</p> : null}
            </section>

            {/* Items */}
            <section>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute">Items</p>
              <ul className="divide-y divide-forest-900/[0.06] rounded-2xl border border-forest-900/[0.07] bg-white">
                {detail.items.map((it) => (
                  <li key={it.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="font-bold text-forest-900">
                        {it.quantity}× {it.name}
                      </p>
                      {it.options.length > 0 ? <p className="text-[12px] text-ink-soft">{it.options.map((o) => (o.groupName ? `${o.groupName}: ${o.name}` : o.name)).join(' · ')}</p> : null}
                      {it.specialInstructions ? <p className="text-[12px] font-semibold text-maize-800">Note: {it.specialInstructions}</p> : null}
                    </div>
                    <span className="shrink-0 font-bold tabular-nums text-forest-900">{money(it.lineTotalCents)}</span>
                  </li>
                ))}
              </ul>
            </section>

            {/* Payment */}
            {detail.payments && detail.payments.length > 0 ? (
              <section>
                <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute">Payments</p>
                <ul className="space-y-2">
                  {detail.payments.map((p) => (
                    <li key={p.id} className="rounded-2xl border border-forest-900/[0.07] bg-white px-3.5 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-forest-900">
                          {PAYMENT_METHOD_LABELS[p.method] || p.method} · {money(p.amountCents)}
                        </span>
                        <Badge tone={PAYMENT_STATUS[p.status]?.tone || 'gray'}>{PAYMENT_STATUS[p.status]?.label || p.status}</Badge>
                      </div>
                      <p className="mt-0.5 text-[12px] text-ink-mute">
                        {p.provider} · ref {p.providerReference || '—'} · {formatDateTime(p.createdAt)}
                        {p.paidAt ? ` · paid ${formatDateTime(p.paidAt)}` : ''}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {/* Timeline */}
            <section>
              <p className="mb-1.5 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute">
                <Clock className="h-3.5 w-3.5" /> Timeline
              </p>
              <ol className="space-y-2.5 border-l-2 border-forest-900/10 pl-3.5">
                {detail.events.map((ev) => (
                  <li key={ev.id} className="relative">
                    <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full border-2 border-cream-50 bg-forest-600" />
                    <p className="text-[12.5px] font-semibold leading-snug text-forest-900">{ev.message}</p>
                    <p className="text-[11.5px] text-ink-mute">
                      {formatDateTime(ev.createdAt)} · {ev.actorType}
                    </p>
                  </li>
                ))}
              </ol>
            </section>

            {/* Assign */}
            <div className="sticky bottom-0 -mx-5 border-t border-forest-900/[0.07] bg-cream-50/95 px-5 py-3 backdrop-blur">
              {canAssign ? (
                <Button full icon={Send} onClick={openAssign}>
                  {detail.driver ? 'Reassign rider' : 'Assign a rider'}
                </Button>
              ) : (
                <p className="flex items-start gap-1.5 text-[12px] leading-snug text-ink-mute">
                  <Wallet className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  Riders can be assigned once the restaurant has accepted the order (status “Preparing” or “Ready for pickup”). Orders are auto-dispatched to the best online rider.
                </p>
              )}
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Assign modal */}
      <Modal
        open={assignOpen}
        onClose={() => (assigning ? undefined : setAssignOpen(false))}
        title={detail?.driver ? 'Reassign rider' : 'Assign a rider'}
        description="The chosen rider receives an offer for 2 minutes. Any previous offer on this order is cancelled."
        footer={
          <>
            <Button variant="secondary" onClick={() => setAssignOpen(false)} disabled={assigning}>
              Cancel
            </Button>
            <Button onClick={() => void assign()} loading={assigning} icon={Send} disabled={!driverId}>
              Send offer
            </Button>
          </>
        }
      >
        {driversReq.loading && !driversReq.data ? (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-2xl" />
            ))}
          </div>
        ) : driversReq.error && !driversReq.data ? (
          <ErrorState message={driversReq.error} onRetry={() => void driversReq.refetch()} />
        ) : drivers.length === 0 ? (
          <EmptyState icon={Bike} title="No approved riders" description="Approve a rider first from the Riders page." />
        ) : (
          <div className="space-y-3">
            <Select label="Rider" value={driverId} onChange={(e) => setDriverId(e.target.value)} hint="Online riders near the restaurant are listed first.">
              <option value="">Choose a rider…</option>
              {[...drivers]
                .sort((a, b) => Number(b.isOnline) - Number(a.isOnline) || b.rating - a.rating)
                .map((d) => (
                  <option key={d.userId} value={d.userId}>
                    {d.isOnline ? '🟢 Online' : '⚪ Offline'} · {d.fullName} · {VEHICLE_LABELS[d.vehicleType] || d.vehicleType} · ★ {d.rating.toFixed(1)} · {d.totalDeliveries} trips
                  </option>
                ))}
            </Select>
            {driverId ? (
              (() => {
                const chosen = drivers.find((d) => d.userId === driverId);
                if (!chosen) return null;
                return (
                  <div className={cx('rounded-2xl px-4 py-3 text-[13px]', chosen.isOnline ? 'bg-forest-50 text-forest-900' : 'bg-maize-50 text-maize-900')}>
                    <p className="font-extrabold">
                      {chosen.fullName} · {VEHICLE_EMOJI[chosen.vehicleType]} {VEHICLE_LABELS[chosen.vehicleType] || chosen.vehicleType}
                      {chosen.vehicleRegistration ? ` · ${chosen.vehicleRegistration}` : ''}
                    </p>
                    <p className="mt-0.5">
                      {chosen.phone} · ★ {chosen.rating.toFixed(1)} ({chosen.ratingCount}) · {chosen.totalDeliveries} deliveries
                    </p>
                    <p className="mt-1 text-[12px]">
                      {chosen.isOnline ? 'Currently online — they should see the offer immediately in the rider app.' : 'This rider is currently offline. They will still get the offer but may not respond in time.'}
                    </p>
                  </div>
                );
              })()
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  );
}
