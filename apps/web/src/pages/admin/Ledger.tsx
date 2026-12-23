import { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpenText,
  Percent,
  RefreshCw,
  RotateCcw,
  Ticket,
  Truck,
  Wallet,
} from 'lucide-react';
import { get } from '../../lib/api';
import { formatDateTime, money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { LedgerTransaction } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Skeleton, cx } from '../../components/ui';

interface Revenue {
  grossCommissionCents?: number;
  commissionCents?: number;
  deliveryMarginCents: number;
  deliverySubsidyCents: number;
  promoExpenseCents: number;
  refundExpenseCents: number;
  netRevenueCents: number;
}

interface LedgerResponse {
  revenue: Revenue;
  transactions: LedgerTransaction[];
}

const ACCOUNT_LABELS: Record<string, string> = {
  payment_clearing: 'Payment clearing',
  restaurant_payable: 'Restaurant payable',
  driver_payable: 'Rider payable',
  platform_commission: 'Platform commission',
  platform_delivery_margin: 'Delivery margin',
  platform_delivery_subsidy: 'Delivery subsidy',
  platform_promo_expense: 'Promo expense',
  platform_refund_expense: 'Refund expense',
};

const ACCOUNT_HINTS: Record<string, string> = {
  payment_clearing: 'Money collected from customers (cash or online)',
  restaurant_payable: 'Owed to the restaurant once the order is delivered',
  driver_payable: 'Owed to the rider for the delivery',
  platform_commission: 'Zimbabwe Super App commission on the food subtotal',
  platform_delivery_margin: 'Delivery fee kept by Zimbabwe Super App after paying the rider',
  platform_delivery_subsidy: 'Zimbabwe Super App top-up when the rider fee exceeds the delivery fee',
  platform_promo_expense: 'Voucher discount funded by Zimbabwe Super App',
  platform_refund_expense: 'Refunds issued to customers',
};

const TYPE_META: Record<string, { label: string; tone: 'green' | 'clay' | 'amber' }> = {
  order_sale: { label: 'Order sale', tone: 'green' },
  refund: { label: 'Refund', tone: 'clay' },
  payout: { label: 'Payout', tone: 'amber' },
};

function accountTone(account: string): 'green' | 'amber' | 'gray' {
  if (account.startsWith('platform_')) return 'green';
  if (account.endsWith('_payable')) return 'amber';
  return 'gray';
}

function payoutTone(status: string | null): 'green' | 'amber' | 'gray' {
  if (status === 'paid') return 'green';
  if (status === 'pending') return 'amber';
  return 'gray';
}

export default function AdminLedgerPage() {
  const ledgerReq = useAsync(() => get<LedgerResponse>('/admin/ledger?limit=80'), []);
  const [typeFilter, setTypeFilter] = useState<'all' | 'order_sale' | 'refund'>('all');

  const revenue = ledgerReq.data?.revenue;
  const transactions = ledgerReq.data?.transactions || [];

  const filtered = useMemo(() => {
    if (typeFilter === 'all') return transactions;
    return transactions.filter((t) => t.type === typeFilter);
  }, [transactions, typeFilter]);

  const grossCommission = revenue ? revenue.grossCommissionCents ?? revenue.commissionCents ?? 0 : 0;

  const revenueCards = revenue
    ? [
        { label: 'Gross commission', value: money(grossCommission), hint: 'Restaurant commission earned', icon: Percent, tone: 'forest' as const },
        { label: 'Delivery margin', value: money(revenue.deliveryMarginCents), hint: 'Delivery fees kept after rider pay', icon: Truck, tone: 'forest' as const },
        { label: 'Delivery subsidy', value: `− ${money(revenue.deliverySubsidyCents)}`, hint: 'Top-ups when rider pay exceeds fee', icon: Wallet, tone: 'clay' as const },
        { label: 'Promo expense', value: `− ${money(revenue.promoExpenseCents)}`, hint: 'Voucher discounts funded by Zimbabwe Super App', icon: Ticket, tone: 'clay' as const },
        { label: 'Refund expense', value: `− ${money(revenue.refundExpenseCents)}`, hint: 'Refunds issued to customers', icon: RotateCcw, tone: 'clay' as const },
        { label: 'Net platform revenue', value: money(revenue.netRevenueCents), hint: 'Commission + margin − subsidies − promos − refunds', icon: BookOpenText, tone: 'forest' as const },
      ]
    : [];

  const counts = useMemo(
    () => ({
      all: transactions.length,
      order_sale: transactions.filter((t) => t.type === 'order_sale').length,
      refund: transactions.filter((t) => t.type === 'refund').length,
    }),
    [transactions],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Ledger</h1>
          <p className="mt-1.5 text-sm text-ink-soft">
            Every delivered order and refund is recorded as a balanced double-entry transaction, so you can always see where each dollar went.
          </p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void ledgerReq.silentRefetch()} loading={ledgerReq.loading && !!ledgerReq.data}>
          Refresh
        </Button>
      </div>

      {ledgerReq.error && !ledgerReq.data ? (
        <ErrorState message={ledgerReq.error} onRetry={() => void ledgerReq.refetch()} />
      ) : ledgerReq.loading && !ledgerReq.data ? (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
          <Skeleton className="h-64" />
        </div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {revenueCards.map((card) => {
              const Icon = card.icon;
              const highlight = card.label === 'Net platform revenue';
              return (
                <div key={card.label} className={cx('card-flat px-4 py-4', highlight && 'border-forest-900 bg-forest-900 text-cream-50')}>
                  <div className="flex items-center justify-between gap-2">
                    <p className={cx('text-[11.5px] font-bold uppercase tracking-wider', highlight ? 'text-cream-200/80' : 'text-ink-mute')}>{card.label}</p>
                    <Icon size={16} className={cx(highlight ? 'text-maize-400' : card.tone === 'clay' ? 'text-clay-500' : 'text-forest-700')} />
                  </div>
                  <p className={cx('mt-2 font-display text-2xl font-semibold leading-none', highlight ? 'text-cream-50' : card.tone === 'clay' ? 'text-clay-600' : 'text-forest-900')}>
                    {card.value}
                  </p>
                  <p className={cx('mt-2 text-xs', highlight ? 'text-cream-200/75' : 'text-ink-mute')}>{card.hint}</p>
                </div>
              );
            })}
          </div>

          <Alert tone="info" title="How to read this ledger">
            Each transaction is a balanced set of entries: debits (money in or value received) equal credits (money owed or earned).{' '}
            <strong>Payment clearing</strong> is the money collected from the customer; <strong>restaurant payable</strong> and <strong>rider payable</strong> stay
            pending until you settle them on the Payouts page. Amounts are shown in USD.
          </Alert>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['all', 'All transactions'],
                  ['order_sale', 'Order sales'],
                  ['refund', 'Refunds'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTypeFilter(key)}
                  className={cx(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors',
                    typeFilter === key
                      ? 'border-forest-900 bg-forest-900 text-cream-50'
                      : 'border-forest-900/[0.08] bg-white text-ink-soft hover:border-forest-300 hover:text-forest-900',
                  )}
                >
                  {label}
                  <span className={cx('rounded-full px-1.5 text-[10.5px]', typeFilter === key ? 'bg-white/15 text-cream-50' : 'bg-cream-200 text-ink-mute')}>{counts[key]}</span>
                </button>
              ))}
            </div>
            <p className="text-xs text-ink-mute">Showing the {filtered.length} most recent {filtered.length === 1 ? 'transaction' : 'transactions'}</p>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={BookOpenText}
              title={transactions.length === 0 ? 'No ledger activity yet' : 'Nothing matches this filter'}
              description={
                transactions.length === 0
                  ? 'Delivered orders and processed refunds will appear here automatically as balanced transactions.'
                  : 'Try a different transaction type.'
              }
            />
          ) : (
            <div className="space-y-3">
              {filtered.map((tx) => {
                const meta = TYPE_META[tx.type] || { label: tx.type.replace(/_/g, ' '), tone: 'gray' as const };
                const total = tx.entries.filter((e) => e.direction === 'debit').reduce((s, e) => s + e.amountCents, 0);
                return (
                  <div key={tx.id} className="card-flat overflow-hidden">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-forest-900/[0.08] px-4 py-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          {tx.orderNumber && <span className="font-mono text-xs font-semibold text-ink-soft">#{tx.orderNumber}</span>}
                          <span className="text-xs text-ink-mute">{formatDateTime(tx.createdAt)}</span>
                        </div>
                        <p className="mt-1 text-sm font-medium text-ink">{tx.description}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-mute">Transaction value</p>
                        <p className="font-display text-lg font-semibold leading-tight text-forest-900">{money(total)}</p>
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[520px] text-left text-sm">
                        <thead>
                          <tr className="border-b border-forest-900/[0.08] bg-cream-100/60 text-[10.5px] font-bold uppercase tracking-wider text-ink-mute">
                            <th className="px-4 py-2">Account</th>
                            <th className="px-4 py-2">Direction</th>
                            <th className="px-4 py-2 text-right">Amount</th>
                            <th className="px-4 py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tx.entries.map((e) => (
                            <tr key={e.id} className="border-b border-forest-900/[0.08]/70 last:border-0">
                              <td className="px-4 py-2.5">
                                <div className="flex items-center gap-2">
                                  <span
                                    className={cx(
                                      'flex h-6 w-6 shrink-0 items-center justify-center rounded-full',
                                      e.direction === 'debit' ? 'bg-forest-50 text-forest-700' : 'bg-maize-100 text-maize-800',
                                    )}
                                  >
                                    {e.direction === 'debit' ? <ArrowDownLeft size={13} /> : <ArrowUpRight size={13} />}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate text-[13px] font-semibold text-ink">{ACCOUNT_LABELS[e.account] || e.account}</p>
                                    <p className="truncate text-[11px] text-ink-mute">{ACCOUNT_HINTS[e.account] || e.account}</p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-2.5">
                                <Badge tone={accountTone(e.account)}>{e.direction === 'debit' ? 'Debit' : 'Credit'}</Badge>
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[13px] font-semibold text-ink">{money(e.amountCents)}</td>
                              <td className="px-4 py-2.5">
                                {e.payoutStatus ? <Badge tone={payoutTone(e.payoutStatus)} dot>{e.payoutStatus === 'paid' ? 'Paid out' : 'Pending payout'}</Badge> : <span className="text-xs text-ink-mute">—</span>}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
