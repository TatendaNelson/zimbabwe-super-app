import { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, CreditCard, RefreshCw, RotateCcw } from 'lucide-react';
import { errorMessage, get, post, qs } from '../../lib/api';
import { centsToDollarsInput, dollarsToCents, formatDateTime, money, PAYMENT_METHOD_LABELS, PAYMENT_STATUS, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminPayment, AdminRefund } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Input, Modal, Skeleton, Textarea, cx } from '../../components/ui';

type TabKey = 'payments' | 'refunds';

const PAYMENT_STATUSES = ['all', 'paid', 'pending', 'unpaid', 'failed', 'partially_refunded', 'refunded'];

function refundTone(status: string): string {
  if (status === 'processed') return 'green';
  if (status === 'pending') return 'amber';
  if (status === 'failed') return 'red';
  return 'gray';
}

export default function AdminPaymentsPage() {
  const toast = useToast();
  const [tab, setTab] = useState<TabKey>('payments');
  const [status, setStatus] = useState('all');

  const paymentsReq = useAsync(() => get<{ payments: AdminPayment[] }>(`/admin/payments${qs({ status })}`), [status]);
  const refundsReq = useAsync(() => get<{ refunds: AdminRefund[] }>('/admin/refunds'), [], { enabled: tab === 'refunds' });

  const [refunding, setRefunding] = useState<AdminPayment | null>(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [processing, setProcessing] = useState<AdminRefund | null>(null);
  const [providerRef, setProviderRef] = useState('');
  const [processNotes, setProcessNotes] = useState('');
  const [modalBusy, setModalBusy] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const payments = useMemo(() => paymentsReq.data?.payments || [], [paymentsReq.data]);
  const refunds = useMemo(() => refundsReq.data?.refunds || [], [refundsReq.data]);
  const pendingRefunds = refunds.filter((r) => r.status === 'pending').length;

  function openRefund(p: AdminPayment) {
    setRefunding(p);
    setRefundAmount(centsToDollarsInput(p.amountCents));
    setRefundReason('');
    setModalError(null);
  }

  async function createRefund() {
    if (!refunding) return;
    setModalError(null);
    const cents = dollarsToCents(refundAmount);
    if (cents < 1) return setModalError('Enter a refund amount above $0.00.');
    if (refundReason.trim().length < 3) return setModalError('Add a short reason for the refund (it appears in the ledger and customer notification).');
    setModalBusy(true);
    try {
      await post(`/admin/payments/${refunding.id}/refund`, { amountCents: cents, reason: refundReason.trim() });
      toast.success('Refund created', 'It is now pending — switch to the Refunds tab to mark it processed once the money has been sent back.');
      setRefunding(null);
      await paymentsReq.silentRefetch();
      if (tab === 'refunds') await refundsReq.silentRefetch();
    } catch (err) {
      setModalError(errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  function openProcess(r: AdminRefund) {
    setProcessing(r);
    setProviderRef('');
    setProcessNotes('');
    setModalError(null);
  }

  async function processRefund() {
    if (!processing) return;
    setModalError(null);
    setModalBusy(true);
    try {
      await post(`/admin/refunds/${processing.id}/process`, { providerRefundRef: providerRef.trim() || undefined, notes: processNotes.trim() || undefined });
      toast.success('Refund marked processed', `${money(processing.amountCents)} recorded in the ledger and the customer has been notified.`);
      setProcessing(null);
      await Promise.all([refundsReq.silentRefetch(), paymentsReq.silentRefetch()]);
    } catch (err) {
      setModalError(errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Payments &amp; refunds</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Every customer payment attempt, and the refund queue. Refunds are created here and marked processed only after the money is actually returned.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void (tab === 'payments' ? paymentsReq.silentRefetch() : refundsReq.silentRefetch())}>
          Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5 rounded-2xl bg-forest-900/[0.05] p-1">
          {(
            [
              { key: 'payments', label: 'Payments', icon: CreditCard },
              { key: 'refunds', label: `Refunds${pendingRefunds > 0 ? ` (${pendingRefunds})` : ''}`, icon: RotateCcw },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cx('inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-bold transition', tab === t.key ? 'bg-white text-forest-900 shadow-sm' : 'text-ink-soft hover:text-forest-900')}
            >
              <t.icon className="h-4 w-4" /> {t.label}
            </button>
          ))}
        </div>
        {tab === 'payments' ? (
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-base h-10 w-56 appearance-none text-[13px] font-semibold" aria-label="Filter payments by status">
            {PAYMENT_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === 'all' ? 'All payment statuses' : PAYMENT_STATUS[s]?.label || titleCase(s)}
              </option>
            ))}
          </select>
        ) : null}
      </div>

      {tab === 'payments' ? (
        paymentsReq.error && !paymentsReq.data ? (
          <ErrorState message={paymentsReq.error} onRetry={() => void paymentsReq.refetch()} />
        ) : paymentsReq.loading && !paymentsReq.data ? (
          <div className="card divide-y divide-forest-900/[0.06]">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-5 py-4">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-6 w-24 rounded-full" />
              </div>
            ))}
          </div>
        ) : payments.length === 0 ? (
          <EmptyState icon={CreditCard} title="No payments found" description="Payments appear here as soon as customers check out with cash or an online method." />
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[900px] text-left text-[13px]">
              <thead>
                <tr className="border-b border-forest-900/[0.06] text-[11px] font-bold uppercase tracking-wider text-ink-mute">
                  <th className="px-5 py-2.5">Order</th>
                  <th className="px-3 py-2.5">Customer / restaurant</th>
                  <th className="px-3 py-2.5">Method</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Reference</th>
                  <th className="px-3 py-2.5">Created</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-forest-900/[0.05]">
                {payments.map((p) => {
                  const refundable = p.status === 'paid' || p.status === 'partially_refunded';
                  return (
                    <tr key={p.id} className="hover:bg-cream-50/60">
                      <td className="px-5 py-3">
                        <p className="font-extrabold text-forest-900">#{p.orderNumber}</p>
                        <p className="text-[11.5px] text-ink-mute">{p.orderStatus.replace(/_/g, ' ')}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-forest-900">{p.customerName}</p>
                        <p className="text-[12px] text-ink-mute">{p.restaurantName}</p>
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-forest-900">{PAYMENT_METHOD_LABELS[p.method] || p.method}</p>
                        <p className="text-[11.5px] text-ink-mute">{p.provider}</p>
                      </td>
                      <td className="px-3 py-3 text-right font-extrabold tabular-nums text-forest-900">{money(p.amountCents)}</td>
                      <td className="px-3 py-3">
                        <Badge tone={PAYMENT_STATUS[p.status]?.tone || 'gray'} dot>
                          {PAYMENT_STATUS[p.status]?.label || titleCase(p.status)}
                        </Badge>
                      </td>
                      <td className="max-w-[160px] truncate px-3 py-3 font-mono text-[11.5px] text-ink-soft">{p.providerReference || '—'}</td>
                      <td className="px-3 py-3 text-[12px] text-ink-soft">{formatDateTime(p.createdAt)}</td>
                      <td className="px-5 py-3 text-right">
                        {refundable ? (
                          <Button size="sm" variant="soft" icon={RotateCcw} onClick={() => openRefund(p)}>
                            Refund
                          </Button>
                        ) : (
                          <span className="text-[12px] text-ink-mute">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : refundsReq.error && !refundsReq.data ? (
        <ErrorState message={refundsReq.error} onRetry={() => void refundsReq.refetch()} />
      ) : refundsReq.loading && !refundsReq.data ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-3xl" />
          ))}
        </div>
      ) : refunds.length === 0 ? (
        <EmptyState icon={RotateCcw} title="No refunds yet" description="Refunds you create from a paid payment — or from a complaint — appear here for processing." />
      ) : (
        <div className="space-y-3">
          {refunds.map((r) => (
            <article key={r.id} className={cx('card p-4 sm:p-5', r.status === 'pending' && 'ring-1 ring-maize-300')}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-forest-900">
                    Refund · #{r.orderNumber}
                    <Badge tone={refundTone(r.status)} dot>
                      {titleCase(r.status)}
                    </Badge>
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-ink-soft">
                    {r.customerName} · {PAYMENT_METHOD_LABELS[r.method] || r.method} via {r.provider} · payment {money(r.paymentAmountCents)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Refund amount</p>
                  <p className="font-display text-2xl font-semibold leading-tight text-clay-600">{money(r.amountCents)}</p>
                </div>
              </div>
              <p className="mt-2.5 rounded-xl bg-cream-100 px-3 py-2 text-[12.5px] leading-snug text-ink-soft">
                <span className="font-bold text-forest-900">Reason:</span> {r.reason}
              </p>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-forest-900/[0.06] pt-3">
                <p className="text-[12px] text-ink-mute">
                  Created {formatDateTime(r.createdAt)}
                  {r.providerRefundRef ? ` · provider ref ${r.providerRefundRef}` : ''}
                  {r.processedAt ? ` · processed ${formatDateTime(r.processedAt)}` : ''}
                </p>
                {r.status === 'pending' ? (
                  <Button size="sm" icon={CheckCircle2} onClick={() => openProcess(r)}>
                    Mark as processed
                  </Button>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Create refund modal */}
      <Modal
        open={!!refunding}
        onClose={() => (modalBusy ? undefined : setRefunding(null))}
        title={refunding ? `Refund payment for #${refunding.orderNumber}` : 'Refund payment'}
        description="This creates a pending refund record. No money moves until you process it from the Refunds tab after returning the funds through the payment provider."
        footer={
          <>
            <Button variant="secondary" onClick={() => setRefunding(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button onClick={() => void createRefund()} loading={modalBusy} icon={RotateCcw}>
              Create refund
            </Button>
          </>
        }
      >
        {refunding ? (
          <div className="space-y-4">
            <div className="rounded-2xl bg-cream-100 px-4 py-3 text-[13px]">
              <p className="font-extrabold text-forest-900">
                {refunding.customerName} · {money(refunding.amountCents)} paid via {PAYMENT_METHOD_LABELS[refunding.method] || refunding.method}
              </p>
              <p className="mt-0.5 text-[12px] text-ink-mute">
                {refunding.restaurantName} · {formatDateTime(refunding.paidAt || refunding.createdAt)} · ref {refunding.providerReference || '—'}
              </p>
            </div>
            <Input label="Refund amount" prefix="$" inputMode="decimal" value={refundAmount} onChange={(e) => setRefundAmount(e.target.value)} hint="Partial refunds are allowed as long as the total stays within the payment amount." />
            <Textarea label="Reason" rows={3} value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="e.g. Order cancelled by restaurant before preparation — full refund." maxLength={400} />
            {refunding.provider === 'cash' ? <Alert tone="warning">This is a cash payment. Refund the customer in cash directly, then mark the refund processed to keep the ledger accurate.</Alert> : null}
            {modalError ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{modalError}</p> : null}
          </div>
        ) : null}
      </Modal>

      {/* Process refund modal */}
      <Modal
        open={!!processing}
        onClose={() => (modalBusy ? undefined : setProcessing(null))}
        title={processing ? `Mark refund as processed · #${processing.orderNumber}` : 'Process refund'}
        description="Only confirm once the money has actually been returned to the customer through the provider (or in cash). This records the refund in the ledger and notifies the customer."
        footer={
          <>
            <Button variant="secondary" onClick={() => setProcessing(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button onClick={() => void processRefund()} loading={modalBusy} icon={CheckCircle2}>
              Confirm processed
            </Button>
          </>
        }
      >
        {processing ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-forest-800 px-4 py-3.5 text-cream-50">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/60">Returning to customer</p>
                <p className="mt-0.5 font-display text-3xl font-semibold text-maize-300">{money(processing.amountCents)}</p>
              </div>
              <Banknote className="h-8 w-8 text-maize-300" />
            </div>
            <p className="text-[13px] leading-relaxed text-ink-soft">
              {processing.customerName} paid {money(processing.paymentAmountCents)} via {PAYMENT_METHOD_LABELS[processing.method] || processing.method} ({processing.provider}). Reason: “{processing.reason}”.
            </p>
            <Input label="Provider refund reference (optional)" value={providerRef} onChange={(e) => setProviderRef(e.target.value)} placeholder="e.g. Paynow refund ref or cash voucher no." maxLength={120} />
            <Textarea label="Internal notes (optional)" rows={2} value={processNotes} onChange={(e) => setProcessNotes(e.target.value)} placeholder="e.g. Returned to EcoCash wallet ending 4567 by T. Moyo." maxLength={400} />
            {modalError ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{modalError}</p> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
