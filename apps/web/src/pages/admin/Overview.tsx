import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowUpRight,
  Banknote,
  Bike,
  CircleX,
  Clock,
  Percent,
  RefreshCw,
  Store,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { get } from '../../lib/api';
import { formatDate, money, orderLabel, orderTone } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { AdminOverview } from '../../lib/types';
import { Badge, Button, ErrorState, Skeleton, StatCard, cx } from '../../components/ui';

function Chart({ data }: { data: AdminOverview['chart'] }) {
  const max = Math.max(1, ...data.map((d) => d.gmvCents));
  const totalGmv = data.reduce((s, d) => s + d.gmvCents, 0);
  const totalOrders = data.reduce((s, d) => s + d.orders, 0);
  const totalCommission = data.reduce((s, d) => s + d.commissionCents, 0);

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-extrabold text-forest-900">Delivered GMV — last 14 days</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">Customer order totals for delivered orders, by Harare calendar day.</p>
        </div>
        <div className="flex gap-4 text-right">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">14-day GMV</p>
            <p className="text-lg font-extrabold leading-tight text-forest-900">{money(totalGmv)}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Orders</p>
            <p className="text-lg font-extrabold leading-tight text-forest-900">{totalOrders}</p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Commission</p>
            <p className="text-lg font-extrabold leading-tight text-clay-600">{money(totalCommission)}</p>
          </div>
        </div>
      </div>

      <div className="mt-5 flex h-44 items-end gap-1.5 sm:gap-2" role="img" aria-label="Daily delivered GMV for the last 14 days">
        {data.map((d, i) => {
          const h = Math.max(3, Math.round((d.gmvCents / max) * 100));
          return (
            <div key={d.date} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
              <div className="relative flex w-full flex-1 items-end justify-center">
                <div
                  className={cx(
                    'w-full max-w-[34px] rounded-t-lg transition-all duration-300',
                    d.gmvCents > 0 ? 'bg-forest-700 group-hover:bg-clay-500' : 'bg-forest-900/[0.07]',
                    i === data.length - 1 && d.gmvCents > 0 && 'bg-clay-500',
                  )}
                  style={{ height: `${d.gmvCents > 0 ? h : 3}%` }}
                  title={`${d.label}: ${money(d.gmvCents)} · ${d.orders} order${d.orders === 1 ? '' : 's'} · commission ${money(d.commissionCents)}`}
                />
                {d.gmvCents > 0 ? (
                  <span className="pointer-events-none absolute -top-1 left-1/2 z-10 hidden -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg bg-forest-900 px-2 py-1 text-[11px] font-bold text-cream-50 shadow-lift group-hover:block">
                    {money(d.gmvCents)} · {d.orders} ord
                  </span>
                ) : null}
              </div>
              <span className={cx('truncate text-[9.5px] font-semibold text-ink-mute sm:text-[10.5px]', i % 2 === 1 && 'hidden sm:block')}>{d.label.split(' ')[0]}</span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[11px] font-semibold text-ink-mute">
        <span>{formatDate(data[0]?.date)}</span>
        <span>Today</span>
      </div>
    </section>
  );
}

export default function AdminOverviewPage() {
  const overviewReq = useAsync(() => get<AdminOverview>('/admin/overview'), []);
  const [refreshing, setRefreshing] = useState(false);
  const data = overviewReq.data;

  async function refresh() {
    setRefreshing(true);
    await overviewReq.refetch();
    setRefreshing(false);
  }

  if (overviewReq.error && !data) return <ErrorState message={overviewReq.error} onRetry={() => void overviewReq.refetch()} />;

  if (!data) {
    return (
      <div className="space-y-5">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Operations overview</h1>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <Skeleton key={i} className="h-32 rounded-3xl" />
          ))}
        </div>
        <Skeleton className="h-72 w-full rounded-3xl" />
      </div>
    );
  }

  const m = data.metrics;
  const platform = m.platform;
  const statusMax = Math.max(1, ...data.statusBreakdown.map((s) => s.count));
  const statusSorted = [...data.statusBreakdown].sort((a, b) => b.count - a.count);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Operations overview</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Live pulse of the Harare marketplace — orders, revenue, restaurants, riders and payouts.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} loading={refreshing} onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>

      {/* Headline metrics */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Today's GMV" value={money(m.todayGmvCents)} icon={Banknote} tone="forest" hint={`${m.todayOrders} order${m.todayOrders === 1 ? '' : 's'} placed today · week ${money(m.weekGmvCents)}`} />
        <StatCard label="This month's GMV" value={money(m.monthGmvCents)} icon={TrendingUp} tone="white" hint={`${m.monthOrders} orders · discounts ${money(m.monthDiscountsCents)}`} />
        <StatCard label="Commission this month" value={money(m.monthCommissionCents)} icon={Percent} tone="maize" hint={`Lifetime commission ${money(m.lifetimeCommissionCents)}`} />
        <StatCard label="Avg delivery time" value={`${m.avgDeliveryMinutes} min`} icon={Clock} tone="white" hint={`Across ${m.deliveredOrders} delivered orders`} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active orders" value={m.activeOrders} icon={Activity} tone="white" hint="Pending payment, in the kitchen or on the road" />
        <StatCard label="Cancellation rate" value={`${m.cancellationRate}%`} icon={CircleX} tone="white" hint={`${m.cancelledOrders} cancelled or rejected of ${m.totalOrders} total orders`} />
        <StatCard label="Active customers (30d)" value={m.activeCustomers} icon={Users} tone="white" hint={`${m.totalCustomers} registered customers`} />
        <StatCard label="Pending payouts" value={money(m.pendingPayoutsCents)} icon={Wallet} tone="white" hint="Owed to restaurants and riders" />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Chart data={data.chart} />

          {/* Top performers */}
          <div className="grid gap-4 lg:grid-cols-2">
            <section className="card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">Top restaurants</h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-mute">By delivered revenue, last 30 days.</p>
                </div>
                <Link to="/admin/restaurants" className="inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                  All <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {data.topRestaurants.length === 0 ? (
                <p className="mt-4 rounded-2xl border border-dashed border-forest-900/15 px-4 py-6 text-center text-[12.5px] text-ink-mute">No delivered orders in the last 30 days yet.</p>
              ) : (
                <ol className="mt-3 space-y-2.5">
                  {data.topRestaurants.map((r, i) => (
                    <li key={r.id} className="flex items-center gap-3">
                      <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[13px] font-extrabold', i === 0 ? 'bg-maize-400 text-forest-950' : 'bg-forest-50 text-forest-800')}>{i + 1}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-bold text-forest-900">{r.name}</p>
                        <p className="text-[12px] text-ink-mute">
                          {r.suburb} · ★ {r.rating > 0 ? r.rating.toFixed(1) : 'New'} · {r.orders} order{r.orders === 1 ? '' : 's'}
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-extrabold tabular-nums text-forest-900">{money(r.revenueCents)}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section className="card p-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">Most popular meals</h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-mute">By quantity sold, last 30 days.</p>
                </div>
                <Link to="/admin/orders" className="inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                  Orders <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
              {data.topMeals.length === 0 ? (
                <p className="mt-4 rounded-2xl border border-dashed border-forest-900/15 px-4 py-6 text-center text-[12.5px] text-ink-mute">No meal sales data yet.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {data.topMeals.map((meal) => {
                    const max = Math.max(1, data.topMeals[0]?.quantity || 1);
                    return (
                      <li key={meal.name}>
                        <div className="flex items-baseline justify-between gap-3">
                          <p className="truncate text-sm font-bold text-forest-900">{meal.name}</p>
                          <p className="shrink-0 text-sm font-extrabold tabular-nums text-forest-900">{money(meal.revenueCents)}</p>
                        </div>
                        <div className="mt-1 flex items-center gap-2">
                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-forest-900/[0.06]">
                            <div className="h-full rounded-full bg-clay-500" style={{ width: `${Math.max(6, (meal.quantity / max) * 100)}%` }} />
                          </div>
                          <span className="w-14 shrink-0 text-right text-[11.5px] font-bold text-ink-mute">{meal.quantity} sold</span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>

        {/* Side column */}
        <div className="space-y-4">
          {/* Platform revenue */}
          <section className="card p-5">
            <h2 className="text-[16px] font-extrabold text-forest-900">Platform revenue</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-mute">From the double-entry ledger (all time, delivered orders).</p>
            <dl className="mt-3 space-y-2 text-[13px]">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Restaurant commissions</dt>
                <dd className="font-bold tabular-nums text-forest-900">+{money(platform.commissionCents)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Delivery margin</dt>
                <dd className="font-bold tabular-nums text-forest-900">+{money(platform.deliveryMarginCents)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Delivery subsidy</dt>
                <dd className="font-bold tabular-nums text-clay-600">−{money(platform.deliverySubsidyCents)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Promo / voucher expense</dt>
                <dd className="font-bold tabular-nums text-clay-600">−{money(platform.promoExpenseCents)}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Refund expense</dt>
                <dd className="font-bold tabular-nums text-clay-600">−{money(platform.refundExpenseCents)}</dd>
              </div>
            </dl>
            <div className="mt-3 flex items-center justify-between gap-2 rounded-2xl bg-forest-800 px-4 py-3 text-cream-50">
              <span className="text-[12px] font-bold uppercase tracking-wider text-cream-200/70">Net platform revenue</span>
              <span className="font-display text-2xl font-semibold text-maize-300">{money(platform.netRevenueCents)}</span>
            </div>
          </section>

          {/* Network */}
          <section className="card p-5">
            <h2 className="text-[16px] font-extrabold text-forest-900">Supply network</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <Link to="/admin/restaurants" className="rounded-2xl bg-cream-100 px-4 py-3 transition hover:bg-cream-200">
                <p className="flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">
                  <Store className="h-3.5 w-3.5" /> Restaurants
                </p>
                <p className="mt-1 font-display text-3xl font-semibold leading-none text-forest-900">{m.restaurants.approved}</p>
                <p className="mt-1 text-[12px] text-ink-mute">
                  approved of {m.restaurants.total}
                  {m.restaurants.pending > 0 ? <span className="ml-1 font-bold text-clay-600">· {m.restaurants.pending} pending</span> : null}
                </p>
              </Link>
              <Link to="/admin/drivers" className="rounded-2xl bg-cream-100 px-4 py-3 transition hover:bg-cream-200">
                <p className="flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">
                  <Bike className="h-3.5 w-3.5" /> Riders
                </p>
                <p className="mt-1 font-display text-3xl font-semibold leading-none text-forest-900">{m.drivers.approved}</p>
                <p className="mt-1 text-[12px] text-ink-mute">
                  <span className="font-bold text-forest-700">{m.drivers.online} online</span> of {m.drivers.total}
                  {m.drivers.pending > 0 ? <span className="ml-1 font-bold text-clay-600">· {m.drivers.pending} pending</span> : null}
                </p>
              </Link>
            </div>
            <p className="mt-3 text-[12px] leading-snug text-ink-mute">Orders are dispatched automatically to the best-scored online rider by proximity, workload and idle time. You can always reassign manually from the Orders page.</p>
          </section>

          {/* Status breakdown */}
          <section className="card p-5">
            <h2 className="text-[16px] font-extrabold text-forest-900">Orders by status</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-mute">All-time count of orders in each state.</p>
            {statusSorted.length === 0 ? (
              <p className="mt-3 text-[12.5px] text-ink-mute">No orders yet.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {statusSorted.map((s) => (
                  <li key={s.status} className="flex items-center gap-2.5">
                    <Badge tone={orderTone(s.status)} className="w-[132px] justify-center">
                      {orderLabel(s.status)}
                    </Badge>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-forest-900/[0.06]">
                      <div className="h-full rounded-full bg-forest-700" style={{ width: `${Math.max(4, (s.count / statusMax) * 100)}%` }} />
                    </div>
                    <span className="w-8 shrink-0 text-right text-[12.5px] font-extrabold tabular-nums text-forest-900">{s.count}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
