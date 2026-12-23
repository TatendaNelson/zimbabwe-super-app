import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bike, History as HistoryIcon, RefreshCw } from 'lucide-react';
import { get } from '../../lib/api';
import { formatDateTime, money, PAYMENT_METHOD_LABELS, timeAgo } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { DriverDeliveryHistory } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Skeleton, cx } from '../../components/ui';

type FilterKey = 'all' | 'delivered' | 'not_completed';

const FILTERS: Array<{ key: FilterKey; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'not_completed', label: 'Not completed' },
];

function statusTone(status: string): string {
  if (status === 'delivered') return 'green';
  if (status === 'cancelled') return 'gray';
  return 'amber';
}

function statusLabel(status: string): string {
  if (status === 'delivered') return 'Delivered';
  if (status === 'rejected') return 'Declined by you';
  if (status === 'expired') return 'Offer expired';
  if (status === 'cancelled') return 'Cancelled';
  return status.replace(/_/g, ' ');
}

export default function DriverHistoryPage() {
  const historyReq = useAsync(() => get<{ deliveries: DriverDeliveryHistory[] }>('/driver/history'), []);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [refreshing, setRefreshing] = useState(false);

  const all = useMemo(() => historyReq.data?.deliveries || [], [historyReq.data]);
  const counts = useMemo(
    () => ({
      all: all.length,
      delivered: all.filter((d) => d.status === 'delivered').length,
      not_completed: all.filter((d) => d.status !== 'delivered').length,
    }),
    [all],
  );
  const visible = useMemo(() => (filter === 'all' ? all : all.filter((d) => (filter === 'delivered' ? d.status === 'delivered' : d.status !== 'delivered'))), [all, filter]);
  const deliveredTotal = useMemo(() => all.filter((d) => d.status === 'delivered').reduce((s, d) => s + d.driverPayCents, 0), [all]);

  async function refresh() {
    setRefreshing(true);
    await historyReq.refetch();
    setRefreshing(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Rider app</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Delivery history</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Every offer you’ve accepted, declined or completed — with the pay for each one.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} loading={refreshing} onClick={() => void refresh()}>
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Completed</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{counts.delivered}</p>
        </div>
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Earned from these</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{money(deliveredTotal)}</p>
        </div>
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Not completed</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-ink-soft">{counts.not_completed}</p>
        </div>
      </div>

      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            className={cx(
              'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-[13px] font-bold transition',
              filter === f.key ? 'bg-forest-800 text-cream-50 shadow-soft' : 'bg-white text-ink-soft ring-1 ring-forest-900/[0.07] hover:bg-cream-50 hover:text-forest-900',
            )}
          >
            {f.label}
            <span className={cx('rounded-full px-1.5 py-0.5 text-[10.5px] font-extrabold leading-none', filter === f.key ? 'bg-maize-400 text-forest-950' : 'bg-forest-900/10 text-forest-900')}>{counts[f.key]}</span>
          </button>
        ))}
      </div>

      {historyReq.error && !historyReq.data ? (
        <ErrorState message={historyReq.error} onRetry={() => void historyReq.refetch()} />
      ) : historyReq.loading && !historyReq.data ? (
        <div className="card divide-y divide-forest-900/[0.06]">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-4 py-4 sm:px-5">
              <div className="space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-28" />
              </div>
              <Skeleton className="h-6 w-16 rounded-full" />
            </div>
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          icon={all.length === 0 ? Bike : HistoryIcon}
          title={all.length === 0 ? 'No deliveries yet' : 'Nothing in this filter'}
          description={all.length === 0 ? 'Go online on the Deliveries tab to receive your first offer. Completed and declined offers will be listed here.' : 'Try another filter to see your other deliveries.'}
          action={
            all.length === 0 ? (
              <Link to="/rider" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-clay-500 px-5 text-sm font-bold text-white hover:bg-clay-600">
                Go to deliveries <ArrowRight className="h-4 w-4" />
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          {/* Table header (desktop) */}
          <div className="hidden grid-cols-[1.6fr_1fr_0.9fr_0.7fr_0.6fr] gap-3 border-b border-forest-900/[0.06] bg-white/70 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute md:grid">
            <span>Order &amp; restaurant</span>
            <span>When</span>
            <span>Status</span>
            <span>Payment</span>
            <span className="text-right">You earned</span>
          </div>
          <ul className="divide-y divide-forest-900/[0.05]">
            {visible.map((d) => (
              <li key={d.deliveryId} className="grid grid-cols-1 gap-2 px-4 py-3.5 sm:px-5 md:grid-cols-[1.6fr_1fr_0.9fr_0.7fr_0.6fr] md:items-center md:gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold text-forest-900">
                    #{d.orderNumber}
                    <span className="font-semibold text-ink-soft">· {d.restaurantName}</span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-ink-mute md:hidden">{d.deliveredAt ? `Delivered ${formatDateTime(d.deliveredAt)}` : formatDateTime(d.createdAt)}</p>
                </div>
                <div className="hidden text-[12.5px] text-ink-soft md:block">
                  <p className="font-semibold text-forest-900">{d.deliveredAt ? timeAgo(d.deliveredAt) : timeAgo(d.createdAt)}</p>
                  <p className="text-[11.5px] text-ink-mute">{formatDateTime(d.deliveredAt || d.createdAt)}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(d.status)} dot>
                    {statusLabel(d.status)}
                  </Badge>
                </div>
                <div className="text-[12.5px] text-ink-soft">
                  <p className="font-semibold">{PAYMENT_METHOD_LABELS[d.paymentMethod] || d.paymentMethod}</p>
                  <p className="text-[11.5px] text-ink-mute">Order {money(d.orderTotalCents)}</p>
                </div>
                <div className="text-left md:text-right">
                  <p className={cx('text-[15px] font-extrabold tabular-nums', d.status === 'delivered' ? 'text-forest-800' : 'text-ink-mute')}>
                    {d.status === 'delivered' ? `+${money(d.driverPayCents)}` : '—'}
                  </p>
                  {d.status === 'delivered' ? <p className="text-[11px] font-semibold text-ink-mute">added to earnings</p> : null}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
