import { useMemo, useState } from 'react';
import { CalendarRange, Download, FileSpreadsheet, Landmark, ListChecks } from 'lucide-react';
import { downloadFinancialCsv, errorMessage } from '../../lib/api';
import { formatDate } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { Alert, Button, Field, Input, cx } from '../../components/ui';
import { Link } from 'react-router-dom';

/** Today's date in Harare as YYYY-MM-DD. */
function harareDate(offsetDays = 0): string {
  const d = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Harare', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

/** Local (Harare, UTC+2, no DST) midnight at the start or end of a YYYY-MM-DD day, as ISO. */
function harareBoundary(dateStr: string, endOfDay: boolean): string {
  return new Date(`${dateStr}T${endOfDay ? '23:59:59' : '00:00:00'}+02:00`).toISOString();
}

const COLUMNS: Array<{ name: string; note: string }> = [
  { name: 'order_number', note: 'Human-readable order reference (e.g. ZE-1042).' },
  { name: 'created_at / delivered_at', note: 'ISO timestamps (UTC) for when the order was placed and delivered. Empty if not delivered.' },
  { name: 'status', note: 'Final order status: delivered, cancelled, rejected, payment_failed, refunded, or an in-progress state.' },
  { name: 'payment_method / payment_status', note: 'How the customer paid (cash, ecocash, innbucks, card) and whether it was paid, unpaid (cash), pending, failed or refunded.' },
  { name: 'restaurant / customer / driver', note: 'Names of the restaurant, customer, and rider (rider is empty if none was assigned).' },
  { name: 'currency', note: 'Always USD in this launch market.' },
  { name: 'subtotal', note: 'Food and drink total before delivery fees and discounts.' },
  { name: 'delivery_fee', note: 'Delivery fee charged to the customer.' },
  { name: 'discount', note: 'Voucher discount applied, funded by Zimbabwe Super App.' },
  { name: 'total', note: 'What the customer paid: subtotal + delivery fee − discount.' },
  { name: 'commission_rate', note: 'Restaurant commission as a decimal (e.g. 0.1500 = 15%).' },
  { name: 'commission', note: 'Platform commission on the subtotal: subtotal × commission_rate.' },
  { name: 'restaurant_payout', note: 'Restaurant net share: subtotal − commission.' },
  { name: 'driver_pay', note: 'Rider fee: base pay + per-km pay for the delivery distance (plus the 2 km pickup allowance).' },
  { name: 'platform_net', note: 'Platform contribution for this order: commission + delivery fee − rider pay − discount.' },
  { name: 'voucher_code', note: 'Voucher redeemed on the order, if any.' },
];

export default function AdminReportsPage() {
  const toast = useToast();
  const [from, setFrom] = useState(() => harareDate(-29));
  const [to, setTo] = useState(() => harareDate(0));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const today = useMemo(() => harareDate(0), []);
  const monthStart = useMemo(() => `${today.slice(0, 8)}01`, [today]);

  const validation = useMemo(() => {
    if (!from || !to) return 'Choose both a start date and an end date.';
    if (from > to) return 'The start date must be on or before the end date.';
    return null;
  }, [from, to]);

  const dayCount = useMemo(() => {
    if (validation) return 0;
    const start = new Date(`${from}T00:00:00+02:00`).getTime();
    const end = new Date(`${to}T00:00:00+02:00`).getTime();
    return Math.round((end - start) / 86_400_000) + 1;
  }, [from, to, validation]);

  const presets: Array<{ label: string; from: string; to: string }> = [
    { label: 'Last 7 days', from: harareDate(-6), to: today },
    { label: 'Last 30 days', from: harareDate(-29), to: today },
    { label: 'This month', from: monthStart, to: today },
  ];

  async function handleDownload() {
    if (validation) return;
    setBusy(true);
    setError(null);
    try {
      await downloadFinancialCsv(harareBoundary(from, false), harareBoundary(to, true), { from, to });
      toast.success('Report downloaded', `Orders placed from ${formatDate(`${from}T12:00:00+02:00`)} to ${formatDate(`${to}T12:00:00+02:00`)} were exported to CSV.`);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow">Zimbabwe Super App HQ</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Financial reports</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-ink-soft">
          Export a spreadsheet-ready CSV of every order placed in a date range, with the full money breakdown for each order: totals, commission, restaurant payout, rider pay and platform net.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <div className="card p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-forest-50 text-forest-700">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-display text-xl font-semibold text-forest-900">Order-level CSV export</h2>
              <p className="mt-1 text-sm text-ink-soft">Includes all orders created in the range, whatever their status, so totals reconcile with the ledger and cash orders are never missed.</p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-1.5">
            {presets.map((p) => {
              const active = from === p.from && to === p.to;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => {
                    setFrom(p.from);
                    setTo(p.to);
                    setError(null);
                  }}
                  className={cx(
                    'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors',
                    active ? 'border-forest-900 bg-forest-900 text-cream-50' : 'border-forest-900/[0.08] bg-white text-ink-soft hover:border-forest-300 hover:text-forest-900',
                  )}
                >
                  <CalendarRange size={13} />
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Field label="From" htmlFor="report-from" error={!from ? 'Required' : undefined}>
              <Input id="report-from" type="date" value={from} max={to || today} onChange={(e) => setFrom(e.target.value)} />
            </Field>
            <Field label="To (inclusive)" htmlFor="report-to" error={!to ? 'Required' : undefined}>
              <Input id="report-to" type="date" value={to} min={from || undefined} max={today} onChange={(e) => setTo(e.target.value)} />
            </Field>
          </div>

          <div className="mt-4 rounded-2xl bg-cream-100 px-4 py-3 text-sm text-ink-soft">
            {validation ? (
              <span className="font-semibold text-clay-600">{validation}</span>
            ) : (
              <>
                <span className="font-semibold text-forest-900">
                  {formatDate(`${from}T12:00:00+02:00`)} → {formatDate(`${to}T12:00:00+02:00`)}
                </span>{' '}
                · {dayCount} day{dayCount === 1 ? '' : 's'} · Harare time (UTC+2)
              </>
            )}
          </div>

          {error ? (
            <Alert tone="error" title="Download failed" className="mt-4">
              {error}
            </Alert>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <Button icon={Download} onClick={() => void handleDownload()} loading={busy} disabled={!!validation}>
              Download CSV
            </Button>
            <p className="text-xs text-ink-mute">Amounts are in USD with 2 decimal places; commission rate is a decimal.</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="card p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-maize-100 text-maize-800">
                <Landmark className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-semibold text-forest-900">Need platform totals instead?</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  The ledger shows lifetime platform revenue (commission, delivery margin, subsidies, promo and refund expense) and every balanced transaction behind it.
                </p>
                <Link to="/admin/ledger" className="link mt-2 inline-block text-sm">
                  Open the ledger
                </Link>
              </div>
            </div>
          </div>

          <div className="card p-5">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-clay-50 text-clay-600">
                <ListChecks className="h-5 w-5" />
              </span>
              <div>
                <h3 className="font-semibold text-forest-900">Reconciling a payout</h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-soft">
                  Filter the CSV by <code className="rounded bg-cream-200 px-1 py-0.5 text-[11.5px]">status = delivered</code> and sum{' '}
                  <code className="rounded bg-cream-200 px-1 py-0.5 text-[11.5px]">restaurant_payout</code> or{' '}
                  <code className="rounded bg-cream-200 px-1 py-0.5 text-[11.5px]">driver_pay</code> for a period. Payouts you have already recorded are listed on the Payouts page and in the ledger.
                </p>
                <Link to="/admin/payouts" className="link mt-2 inline-block text-sm">
                  Go to payouts
                </Link>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-forest-900/[0.08] px-5 py-4">
          <h2 className="font-display text-xl font-semibold text-forest-900">What is in the CSV</h2>
          <p className="mt-0.5 text-sm text-ink-soft">One row per order, newest last. Columns appear in this order.</p>
        </div>
        <div className="divide-y divide-forest-900/[0.07]">
          {COLUMNS.map((col) => (
            <div key={col.name} className="grid gap-1 px-5 py-3 sm:grid-cols-[240px_1fr] sm:gap-4">
              <code className="text-[12.5px] font-semibold text-forest-800">{col.name}</code>
              <p className="text-[13px] leading-relaxed text-ink-soft">{col.note}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
