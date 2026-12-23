import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Banknote, CalendarDays, Calculator, RefreshCw, Star, TrendingUp, Wallet } from 'lucide-react';
import { get } from '../../lib/api';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { DriverEarnings } from '../../lib/types';
import { Badge, Button, ErrorState, Skeleton, StatCard } from '../../components/ui';
import { useDriverPortal } from './DriverPortal';

const PAYOUT_LABELS: Record<string, string> = { ecocash: 'EcoCash', innbucks: 'InnBucks', bank: 'Bank transfer' };

export default function DriverEarningsPage() {
  const { driver } = useDriverPortal();
  const earningsReq = useAsync(() => get<{ earnings: DriverEarnings }>('/driver/earnings'), []);
  const [refreshing, setRefreshing] = useState(false);
  const e = earningsReq.data?.earnings ?? null;

  async function refresh() {
    setRefreshing(true);
    await earningsReq.refetch();
    setRefreshing(false);
  }

  if (earningsReq.error && !e) return <ErrorState message={earningsReq.error} onRetry={() => void earningsReq.refetch()} />;

  const weekAvg = e ? Math.round(e.weekCents / 7) : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Rider app</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Earnings</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Everything you’ve earned delivering with Zimbabwe Super App, and what’s waiting to be paid out.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} loading={refreshing} onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>

      {!e ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 rounded-3xl" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Today" value={money(e.todayCents)} icon={Banknote} tone="forest" hint={`${e.todayDeliveries} deliver${e.todayDeliveries === 1 ? 'y' : 'ies'} completed today`} />
            <StatCard label="This week" value={money(e.weekCents)} icon={CalendarDays} tone="white" hint={`${e.weekDeliveries} deliver${e.weekDeliveries === 1 ? 'y' : 'ies'} · avg ${money(weekAvg)}/day`} />
            <StatCard label="Lifetime" value={money(e.lifetimeCents)} icon={TrendingUp} tone="white" hint={`${e.lifetimeDeliveries} deliver${e.lifetimeDeliveries === 1 ? 'y' : 'ies'} in total`} />
            <StatCard label="Pending payout" value={money(e.pendingPayoutCents)} icon={Wallet} tone={e.pendingPayoutCents > 0 ? 'maize' : 'white'} hint={e.pendingPayoutCents > 0 ? 'Waiting for the next settlement run' : 'All earnings settled'} />
          </div>

          <div className="grid items-start gap-4 lg:grid-cols-3">
            {/* How pay works */}
            <section className="card p-5 lg:col-span-2">
              <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-forest-900">
                <Calculator className="h-[18px] w-[18px] text-forest-600" /> How your delivery pay is calculated
              </h2>
              <p className="mt-0.5 text-[12.5px] text-ink-mute">Transparent and shown before you accept any offer — the amount on the offer card is exactly what you earn.</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl bg-cream-100 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">1 · Base fee</p>
                  <p className="mt-1 text-sm font-bold leading-snug text-forest-900">A fixed amount for every pickup, whatever the distance.</p>
                </div>
                <div className="rounded-2xl bg-cream-100 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">2 · Distance rate</p>
                  <p className="mt-1 text-sm font-bold leading-snug text-forest-900">A per-kilometre rate for the trip to the customer, plus a 2 km allowance for reaching the restaurant.</p>
                </div>
                <div className="rounded-2xl bg-cream-100 px-4 py-3">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">3 · Pending → paid</p>
                  <p className="mt-1 text-sm font-bold leading-snug text-forest-900">Completed deliveries are added to your pending balance, then settled to your payout account.</p>
                </div>
              </div>
              <div className="mt-4 grid gap-3 border-t border-forest-900/[0.06] pt-4 sm:grid-cols-3">
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Avg per delivery</p>
                  <p className="mt-0.5 text-lg font-extrabold text-forest-900">{e.lifetimeDeliveries > 0 ? money(Math.round(e.lifetimeCents / e.lifetimeDeliveries)) : '—'}</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Avg per day this week</p>
                  <p className="mt-0.5 text-lg font-extrabold text-forest-900">{money(weekAvg)}</p>
                </div>
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Total deliveries</p>
                  <p className="mt-0.5 text-lg font-extrabold text-forest-900">{driver.totalDeliveries}</p>
                </div>
              </div>
              <p className="mt-4 rounded-xl bg-forest-50 px-3.5 py-2.5 text-[12.5px] leading-relaxed text-forest-900">
                <span className="font-bold">Cash orders:</span> when a customer pays cash on delivery, the full order total is shown on the offer and at drop-off. The cash is collected by you on Zimbabwe Super App’ behalf — your delivery pay is still added to your pending balance as usual.
              </p>
            </section>

            {/* Payout details */}
            <div className="space-y-4">
              <section className="card p-5">
                <h2 className="text-[16px] font-extrabold text-forest-900">Getting paid</h2>
                <div className="mt-3 rounded-2xl bg-forest-800 px-4 py-3.5 text-cream-50">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/60">Pending balance</p>
                  <p className="mt-1 font-display text-3xl font-semibold text-maize-300">{money(e.pendingPayoutCents)}</p>
                  <p className="mt-1 text-[12px] text-cream-200/70">Settled by Zimbabwe Super App operations, usually weekly.</p>
                </div>
                <dl className="mt-3 space-y-2 text-[13px]">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-soft">Payout method</dt>
                    <dd className="font-extrabold text-forest-900">{PAYOUT_LABELS[driver.payoutMethod] || driver.payoutMethod}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-soft">Account status</dt>
                    <dd>
                      <Badge tone="green" dot>
                        Approved
                      </Badge>
                    </dd>
                  </div>
                </dl>
                <Link to="/rider/profile" className="mt-3 inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                  Change payout details <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </section>

              <section className="card p-5">
                <h2 className="flex items-center gap-2 text-[16px] font-extrabold text-forest-900">
                  <Star className="h-[18px] w-[18px] fill-maize-400 text-maize-400" /> Your rating
                </h2>
                <div className="mt-2 flex items-end gap-3">
                  <p className="font-display text-5xl font-semibold leading-none text-forest-900">{driver.rating > 0 ? driver.rating.toFixed(1) : 'New'}</p>
                  <p className="pb-1 text-[12.5px] text-ink-mute">
                    from {driver.ratingCount} rating{driver.ratingCount === 1 ? '' : 's'}
                  </p>
                </div>
                <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">
                  Customers rate their rider after each delivery. Polite service, careful handling and on-time drop-offs keep your rating high and help you get more offers.
                </p>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
