import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Clock, MapPin, Receipt, RefreshCw, Star } from 'lucide-react';
import { errorMessage, get } from '../../lib/api';
import { useCart } from '../../lib/cart';
import { formatDateTime, money, orderIsActive, orderLabel, orderTone, VERTICAL_LABELS } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { MenuCategory, MenuItem, OrderDetail, OrderSummary, RestaurantDetail } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Skeleton, Tabs, cx } from '../../components/ui';

type Filter = 'all' | 'active' | 'delivered' | 'cancelled';

export default function OrdersPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const cart = useCart();
  const [filter, setFilter] = useState<Filter>('all');
  const [reordering, setReordering] = useState<string | null>(null);

  const ordersReq = useAsync(() => get<{ orders: OrderSummary[] }>('/orders'), []);
  const orders = ordersReq.data?.orders || [];

  const counts = useMemo(
    () => ({
      all: orders.length,
      active: orders.filter((o) => orderIsActive(o.status)).length,
      delivered: orders.filter((o) => o.status === 'delivered').length,
      cancelled: orders.filter((o) => ['cancelled', 'rejected', 'refunded', 'payment_failed'].includes(o.status)).length,
    }),
    [orders],
  );

  const filtered = orders.filter((o) => {
    if (filter === 'all') return true;
    if (filter === 'active') return orderIsActive(o.status);
    if (filter === 'delivered') return o.status === 'delivered';
    return ['cancelled', 'rejected', 'refunded', 'payment_failed'].includes(o.status);
  });

  async function reorder(order: OrderSummary) {
    if (reordering) return;
    setReordering(order.id);
    try {
      const [detailRes, menuRes] = await Promise.all([
        get<{ order: OrderDetail }>(`/orders/${order.id}`),
        get<{ restaurant: RestaurantDetail; menu: MenuCategory[] }>(`/restaurants/${encodeURIComponent(order.restaurant.slug)}`, { auth: false }),
      ]);
      const rest = menuRes.restaurant;
      const menuItemMap = new Map<string, MenuItem>();
      for (const cat of menuRes.menu) for (const item of cat.items) menuItemMap.set(item.id, item);

      const skipped: string[] = [];
      const rebuilt: Array<{ item: MenuItem; options: Array<{ groupId: string; groupName: string; optionId: string; name: string; priceDeltaCents: number }>; qty: number; instructions: string }> = [];
      for (const oi of detailRes.order.items) {
        const mi = oi.menuItemId ? menuItemMap.get(oi.menuItemId) : undefined;
        if (!mi || !mi.isAvailable) {
          skipped.push(oi.name);
          continue;
        }
        const optionIndex = new Map<string, { groupId: string; groupName: string; optionId: string; name: string; priceDeltaCents: number }>();
        for (const g of mi.optionGroups) for (const op of g.options) if (op.isAvailable) optionIndex.set(op.id, { groupId: g.id, groupName: g.name, optionId: op.id, name: op.name, priceDeltaCents: op.priceDeltaCents });
        const options = (oi.options || []).map((o) => (o.optionId ? optionIndex.get(o.optionId) : undefined)).filter(Boolean) as Array<{ groupId: string; groupName: string; optionId: string; name: string; priceDeltaCents: number }>;
        const satisfied = mi.optionGroups.every((g) => {
          const need = Math.max(g.required ? 1 : 0, g.minSelect || 0);
          return options.filter((o) => o.groupId === g.id).length >= need;
        });
        if (!satisfied) {
          skipped.push(oi.name);
          continue;
        }
        rebuilt.push({ item: mi, options, qty: oi.quantity, instructions: oi.specialInstructions || '' });
      }

      if (rebuilt.length === 0) {
        toast.error('Nothing could be reordered', 'The items from this order are no longer available on the menu.');
        return;
      }
      const restInfo = { id: rest.id, slug: rest.slug, name: rest.name, logoUrl: rest.logoUrl, suburb: rest.suburb };
      cart.startNewCart(restInfo);
      rebuilt.forEach((line, idx) => {
        cart.addItem(restInfo, { id: line.item.id, name: line.item.name, imageUrl: line.item.imageUrl, priceCents: line.item.priceCents }, line.options, line.qty, line.instructions, { replace: idx === 0 });
      });
      toast.success('Your basket is ready', skipped.length ? `${skipped.length} item${skipped.length === 1 ? '' : 's'} unavailable and left out.` : 'We added the same items from your last order.');
      navigate(`/restaurant/${rest.slug}`);
    } catch (err) {
      toast.error('Could not reorder', errorMessage(err));
    } finally {
      setReordering(null);
    }
  }

  return (
    <div className="container-x max-w-4xl py-6 sm:py-8">
      <p className="eyebrow">Your history</p>
      <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">My orders</h1>
      <p className="mt-2 text-sm text-ink-soft">Track live orders, reorder your favourites and leave a review.</p>

      <div className="mt-5">
        <Tabs<Filter>
          value={filter}
          onChange={setFilter}
          tabs={[
            { value: 'all', label: 'All', count: counts.all },
            { value: 'active', label: 'Active', count: counts.active },
            { value: 'delivered', label: 'Delivered', count: counts.delivered },
            { value: 'cancelled', label: 'Cancelled', count: counts.cancelled },
          ]}
          className="sm:inline-flex"
        />
      </div>

      <div className="mt-5 space-y-3">
        {ordersReq.loading && !ordersReq.data ? (
          Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-36 w-full rounded-3xl" />)
        ) : ordersReq.error ? (
          <ErrorState message={ordersReq.error} onRetry={ordersReq.refetch} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title={orders.length === 0 ? 'No orders yet' : 'Nothing here yet'}
            description={orders.length === 0 ? 'When you place your first order it will show up here, with live tracking and receipts.' : 'Try another filter to see your other orders.'}
            action={orders.length === 0 ? <Button onClick={() => navigate('/')}>Find something tasty</Button> : undefined}
          />
        ) : (
          filtered.map((o) => {
            const active = orderIsActive(o.status);
            return (
              <div key={o.id} className={cx('card overflow-hidden p-4 sm:p-5', active && 'ring-1 ring-clay-200')}>
                <div className="flex flex-wrap items-start gap-4">
                  <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-cream-200 text-lg font-extrabold text-forest-900">
                    {o.restaurant.logoUrl ? <img src={o.restaurant.logoUrl} alt="" className="h-full w-full object-cover" /> : o.restaurant.name.slice(0, 1)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-lg font-semibold leading-tight text-forest-900">{o.restaurant.name}</h3>
                      {o.vertical !== 'food' ? <Badge tone="forest">{VERTICAL_LABELS[o.vertical] || o.vertical}</Badge> : null}
                      <Badge tone={orderTone(o.status)} dot>{orderLabel(o.status, true)}</Badge>
                    </div>
                    <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] font-medium text-ink-mute">
                      <span className="font-mono font-bold text-forest-800">{o.orderNumber}</span>
                      <span>· {formatDateTime(o.createdAt)}</span>
                      <span className="inline-flex items-center gap-0.5">· <MapPin className="h-3 w-3" /> {o.restaurant.suburb}</span>
                    </p>
                    <p className="mt-2 line-clamp-1 text-[13px] text-ink-soft">{o.itemsPreview || `${o.itemCount} items`}</p>
                  </div>
                  <div className="ml-auto text-right">
                    <p className="font-display text-xl font-semibold text-forest-900">{money(o.totalCents)}</p>
                    <p className="text-[12px] font-medium text-ink-mute">{o.itemCount} item{o.itemCount === 1 ? '' : 's'}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-forest-900/[0.06] pt-3.5">
                  {active ? (
                    <Button size="sm" iconRight={ArrowRight} onClick={() => navigate(`/orders/${o.id}`)}>
                      {o.status === 'pending_payment' ? 'Complete payment' : 'Track order'}
                    </Button>
                  ) : (
                    <Button size="sm" variant="dark" onClick={() => navigate(`/orders/${o.id}`)}>View details</Button>
                  )}
                  {o.status === 'delivered' && !o.hasReview ? (
                    <Button size="sm" variant="secondary" icon={Star} onClick={() => navigate(`/orders/${o.id}`)}>Rate order</Button>
                  ) : null}
                  {['delivered', 'cancelled', 'rejected'].includes(o.status) ? (
                    <Button size="sm" variant="secondary" icon={RefreshCw} loading={reordering === o.id} onClick={() => void reorder(o)}>
                      Reorder
                    </Button>
                  ) : null}
                  {active ? <span className="ml-auto inline-flex items-center gap-1 text-[12px] font-bold text-clay-600"><Clock className="h-3.5 w-3.5" /> Updates live</span> : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      <p className="mt-6 text-center text-[12.5px] text-ink-mute">
        Need help with an order? <Link to="/support" className="link">Contact support</Link>
      </p>
    </div>
  );
}
