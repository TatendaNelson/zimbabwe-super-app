import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Banknote, BarChart3, CircleCheck, Clock, MessageSquareQuote, RefreshCw, Star, TrendingUp, UtensilsCrossed, Wallet } from 'lucide-react';
import { get } from '../../lib/api';
import { formatDate, money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { RestaurantAnalytics, RestaurantReview } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Skeleton, Stars, StatCard, cx } from '../../components/ui';
import { useRestaurantPortal } from './RestaurantPortal';

function RatingBar({ label, count, total }: { label: string; count: number; total: number }) {
  const pct = total > 0 ? (count / total) * 100 : 0;
  return (
    <div className="flex items-center gap-2 text-[12.5px]">
      <span className="w-8 shrink-0 font-bold text-ink-soft">{label}</span>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-forest-900/[0.07]">
        <div className="h-full rounded-full bg-maize-400" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-6 shrink-0 text-right font-bold tabular-nums text-forest-900">{count}</span>
    </div>
  );
}

export default function RestaurantInsights() {
  const { restaurant } = useRestaurantPortal();
  const [refreshing, setRefreshing] = useState(false);
  const analyticsReq = useAsync(() => get<{ analytics: RestaurantAnalytics } | RestaurantAnalytics>('/restaurant/analytics'), []);
  const reviewsReq = useAsync(() => get<{ reviews: RestaurantReview[] }>('/restaurant/reviews'), []);

  const raw = analyticsReq.data as (RestaurantAnalytics & { analytics?: RestaurantAnalytics }) | null;
  const a: RestaurantAnalytics | null = raw ? (raw.analytics ?? raw) : null;
  const reviews = reviewsReq.data?.reviews || [];

  const maxQty = Math.max(1, ...(a?.topItems.map((i) => i.quantity) || [1]));

  const ratingCounts = [5, 4, 3, 2, 1].map((star) => ({ star, count: reviews.filter((r) => Math.round(r.restaurantRating) === star).length }));
  const totalRated = ratingCounts.reduce((s, r) => s + r.count, 0);

  async function refreshAll() {
    setRefreshing(true);
    await Promise.all([analyticsReq.silentRefetch(), reviewsReq.silentRefetch()]);
    setRefreshing(false);
  }

  if (analyticsReq.error && !a) {
    return <ErrorState message={analyticsReq.error} onRetry={() => void analyticsReq.refetch()} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Grow</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Insights &amp; reviews</h1>
          <p className="mt-1.5 text-sm text-ink-soft">How {restaurant.name} is performing on Zimbabwe Super App, and what your customers are saying.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} loading={refreshing} onClick={() => void refreshAll()}>
          Refresh
        </Button>
      </div>

      {!a ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-3xl" />
          ))}
        </div>
      ) : (
        <>
          {/* Headline stats */}
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Sales this month" value={money(a.month.salesCents)} icon={TrendingUp} tone="forest" hint={`${a.month.orders} delivered order${a.month.orders === 1 ? '' : 's'} · avg ${money(a.month.avgOrderCents)}`} />
            <StatCard label="Sales today" value={money(a.today.salesCents)} icon={Banknote} tone="white" hint={`${a.today.orders} delivered order${a.today.orders === 1 ? '' : 's'}`} />
            <StatCard label="Sales this week" value={money(a.week.salesCents)} icon={BarChart3} tone="white" hint={`${a.week.orders} delivered order${a.week.orders === 1 ? '' : 's'}`} />
            <StatCard label="Pending payout" value={money(a.pendingPayoutCents)} icon={Wallet} tone={a.pendingPayoutCents > 0 ? 'maize' : 'white'} hint={`${a.pendingPayoutEntries} order${a.pendingPayoutEntries === 1 ? '' : 's'} awaiting settlement`} />
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            {/* Money breakdown */}
            <section className="card p-5 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">This month at a glance</h2>
                  <p className="mt-0.5 text-[12.5px] text-ink-mute">Gross food sales, Zimbabwe Super App commission and what lands in your account.</p>
                </div>
                <Link to="/restaurant/settings" className="inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                  Payout settings <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-cream-100 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Gross sales</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-forest-900">{money(a.month.salesCents)}</p>
                  <p className="mt-0.5 text-[12px] text-ink-mute">Customer order totals</p>
                </div>
                <div className="rounded-2xl bg-cream-100 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Commission ({Math.round(restaurant.commissionRate * 1000) / 10}%)</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-clay-600">−{money(a.month.commissionCents)}</p>
                  <p className="mt-0.5 text-[12px] text-ink-mute">Charged on food subtotal</p>
                </div>
                <div className="rounded-2xl bg-forest-800 px-4 py-3 text-cream-50">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/60">Est. net to you</p>
                  <p className="mt-1 font-display text-2xl font-semibold text-maize-300">{money(Math.max(0, a.month.salesCents - a.month.commissionCents))}</p>
                  <p className="mt-0.5 text-[12px] text-cream-200/70">Before any delivery or promo share</p>
                </div>
              </div>

              <div className="mt-4 grid gap-3 border-t border-forest-900/[0.06] pt-4 sm:grid-cols-4">
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Lifetime sales</p>
                  <p className="mt-0.5 text-lg font-extrabold text-forest-900">{money(a.lifetime.salesCents)}</p>
                  <p className="text-[12px] text-ink-mute">{a.lifetime.orders} orders</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Live orders</p>
                  <p className="mt-0.5 text-lg font-extrabold text-forest-900">{a.activeOrders}</p>
                  <p className="text-[12px] text-ink-mute">In the kitchen or on the road</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Declined orders</p>
                  <p className="mt-0.5 text-lg font-extrabold text-forest-900">{a.rejectedOrders}</p>
                  <p className="text-[12px] text-ink-mute">Rejected by the kitchen</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Storefront</p>
                  <p className="mt-1">
                    <Badge tone={a.isOpen ? 'green' : 'gray'} dot>
                      {a.isOpen ? 'Open now' : 'Closed'}
                    </Badge>
                  </p>
                  <p className="mt-1 inline-flex items-center gap-1 text-[12px] text-ink-mute">
                    <Clock className="h-3.5 w-3.5" /> Default prep {restaurant.prepTimeMinutes} min
                  </p>
                </div>
              </div>
            </section>

            {/* Rating summary */}
            <section className="card p-5">
              <h2 className="text-[16px] font-extrabold text-forest-900">Customer rating</h2>
              <div className="mt-4 flex items-center gap-4">
                <div className="text-center">
                  <p className="font-display text-5xl font-semibold leading-none text-forest-900">{a.rating > 0 ? a.rating.toFixed(1) : '—'}</p>
                  <div className="mt-1.5">
                    <Stars rating={a.rating} size="md" />
                  </div>
                  <p className="mt-1 text-[12px] font-semibold text-ink-mute">{a.ratingCount} rating{a.ratingCount === 1 ? '' : 's'}</p>
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  {ratingCounts.map((r) => (
                    <RatingBar key={r.star} label={`${r.star}★`} count={r.count} total={totalRated || 1} />
                  ))}
                </div>
              </div>
              <p className="mt-4 rounded-xl bg-cream-100 px-3 py-2.5 text-[12.5px] leading-snug text-ink-soft">
                {a.ratingCount === 0
                  ? 'No ratings yet. Every delivered order can be rated — pack orders neatly and arrive hot to earn 5 stars.'
                  : a.rating >= 4.5
                    ? 'Outstanding — your kitchen is a local favourite. Keep consistency high during peak hours.'
                    : a.rating >= 4
                      ? 'Strong rating. Reply to feedback quickly and double-check customisation notes to push towards 4.5+.'
                      : 'Ratings need attention. Review recent comments below for recurring issues like temperature, missing items or wait times.'}
              </p>
              <p className="mt-2 text-[12px] text-ink-mute">Based on the latest {totalRated} review{totalRated === 1 ? '' : 's'} shown below.</p>
            </section>
          </div>

          {/* Top items */}
          <section className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-extrabold text-forest-900">Top sellers — last 30 days</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-mute">The dishes driving your revenue. Make sure they never sell out at peak time.</p>
              </div>
              <Link to="/restaurant/menu" className="inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                Manage menu <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
            {a.topItems.length === 0 ? (
              <EmptyState className="mt-4" icon={UtensilsCrossed} title="No sales data yet" description="Once you deliver your first orders, your best-selling dishes will be ranked here." />
            ) : (
              <ul className="mt-4 space-y-3">
                {a.topItems.map((item, idx) => (
                  <li key={item.name} className="flex items-center gap-3">
                    <span className={cx('grid h-8 w-8 shrink-0 place-items-center rounded-xl text-[13px] font-extrabold', idx === 0 ? 'bg-maize-400 text-forest-950' : 'bg-forest-50 text-forest-800')}>{idx + 1}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="truncate text-sm font-bold text-forest-900">{item.name}</p>
                        <p className="shrink-0 text-sm font-extrabold tabular-nums text-forest-900">{money(item.revenueCents)}</p>
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-2 flex-1 overflow-hidden rounded-full bg-forest-900/[0.06]">
                          <div className="h-full rounded-full bg-clay-500" style={{ width: `${Math.max(6, (item.quantity / maxQty) * 100)}%` }} />
                        </div>
                        <span className="w-16 shrink-0 text-right text-[12px] font-bold text-ink-mute">{item.quantity} sold</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {/* Reviews */}
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-forest-900">
              <MessageSquareQuote className="h-[18px] w-[18px] text-forest-600" /> Recent reviews
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-mute">Verified feedback from customers who ordered and received their food.</p>
          </div>
          {reviewsReq.loading && !reviewsReq.data ? <Skeleton className="h-6 w-24 rounded-full" /> : <Badge tone="gray">{reviews.length} review{reviews.length === 1 ? '' : 's'}</Badge>}
        </div>

        {reviewsReq.error && !reviewsReq.data ? (
          <ErrorState className="mt-4" message={reviewsReq.error} onRetry={() => void reviewsReq.refetch()} />
        ) : reviewsReq.loading && !reviewsReq.data ? (
          <div className="mt-4 space-y-3">
            {[0, 1].map((i) => (
              <Skeleton key={i} className="h-24 w-full rounded-2xl" />
            ))}
          </div>
        ) : reviews.length === 0 ? (
          <EmptyState className="mt-4" icon={Star} title="No reviews yet" description="Customers are invited to rate their order and rider after each delivery. Their comments will show up here." />
        ) : (
          <ul className="mt-4 grid gap-3 lg:grid-cols-2">
            {reviews.map((r) => (
              <li key={r.id} className="rounded-2xl border border-forest-900/[0.07] bg-white px-4 py-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-forest-50 text-[13px] font-extrabold text-forest-800">{r.customerName.slice(0, 1).toUpperCase()}</span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold leading-tight text-forest-900">{r.customerName}</p>
                      <p className="text-[12px] text-ink-mute">
                        #{r.orderNumber} · {formatDate(r.createdAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-0.5">
                    <Stars rating={r.restaurantRating} showValue />
                    {r.driverRating !== null ? <span className="text-[11.5px] font-semibold text-ink-mute">Rider {r.driverRating}★</span> : null}
                  </div>
                </div>
                {r.restaurantComment ? (
                  <p className="mt-2.5 rounded-xl bg-cream-100 px-3 py-2 text-[13px] leading-relaxed text-ink-soft">“{r.restaurantComment}”</p>
                ) : (
                  <p className="mt-2.5 text-[12.5px] italic text-ink-mute">No written comment — rated {r.restaurantRating} star{r.restaurantRating === 1 ? '' : 's'}.</p>
                )}
                {r.restaurantRating <= 2 ? (
                  <p className="mt-2 inline-flex items-center gap-1 text-[12px] font-bold text-clay-700">
                    <CircleCheck className="h-3.5 w-3.5" /> Follow up — a quick apology or voucher goes a long way.
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
