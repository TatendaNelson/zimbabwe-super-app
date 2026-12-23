import { useMemo, useState } from 'react';
import { CheckCircle2, MessageSquareWarning, Phone, RefreshCw } from 'lucide-react';
import { errorMessage, get, patch } from '../../lib/api';
import { dollarsToCents, formatDateTime, money, orderLabel, orderTone, PAYMENT_METHOD_LABELS, timeAgo, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminComplaint } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Input, Modal, Select, Skeleton, Textarea, cx } from '../../components/ui';

type TabKey = 'open' | 'in_review' | 'resolved' | 'rejected' | 'all';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'open', label: 'Open' },
  { key: 'in_review', label: 'In review' },
  { key: 'resolved', label: 'Resolved' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

function statusTone(status: string): string {
  if (status === 'open') return 'amber';
  if (status === 'in_review') return 'blue';
  if (status === 'resolved') return 'green';
  return 'gray';
}

function ResolveModal({ complaint, onClose, onSaved }: { complaint: AdminComplaint; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [status, setStatus] = useState<'open' | 'in_review' | 'resolved' | 'rejected'>((complaint.status as 'open' | 'in_review' | 'resolved' | 'rejected') || 'resolved');
  const [note, setNote] = useState(complaint.resolutionNote || '');
  const [refund, setRefund] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const canRefund = Boolean(complaint.orderId) && complaint.paymentMethod !== 'cash' && !complaint.refundId;

  async function save() {
    setError(null);
    const refundCents = refund.trim() ? dollarsToCents(refund) : undefined;
    if (refund.trim() && (!refundCents || refundCents < 1)) return setError('Enter a refund amount above $0.00, or leave it blank.');
    if ((status === 'resolved' || status === 'rejected') && note.trim().length < 3) return setError('Add a short resolution note — the customer sees it in their support ticket.');
    setSaving(true);
    try {
      const res = await patch<{ ok: boolean; refundId: string | null }>(`/admin/complaints/${complaint.id}`, {
        status,
        resolutionNote: note.trim() || undefined,
        refundAmountCents: refundCents,
      });
      toast.success(
        status === 'resolved' ? 'Complaint resolved' : status === 'rejected' ? 'Complaint closed' : 'Complaint updated',
        res.refundId ? 'A refund has been created — process it from Payments & refunds.' : 'The customer has been notified.',
      );
      await onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={`Handle complaint · ${complaint.subject}`}
      description={`${complaint.customer.name} · ${complaint.category} · opened ${timeAgo(complaint.createdAt)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} icon={CheckCircle2}>
            Save decision
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl bg-cream-100 px-4 py-3 text-[13px] leading-relaxed text-ink-soft">
          <p className="font-bold text-forest-900">Customer’s message</p>
          <p className="mt-1 whitespace-pre-line">{complaint.description}</p>
          {complaint.orderNumber ? (
            <p className="mt-2 text-[12.5px]">
              Order #{complaint.orderNumber} · {complaint.restaurantName || 'Restaurant'} · {complaint.orderTotalCents !== null ? money(complaint.orderTotalCents) : '—'} ·{' '}
              {PAYMENT_METHOD_LABELS[complaint.paymentMethod || ''] || complaint.paymentMethod || 'Unknown payment'}
              {complaint.orderStatus ? ` · ${orderLabel(complaint.orderStatus)}` : ''}
            </p>
          ) : (
            <p className="mt-2 text-[12.5px]">Not linked to an order.</p>
          )}
        </div>

        <Select label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
          <option value="open">Open — still needs attention</option>
          <option value="in_review">In review — investigating</option>
          <option value="resolved">Resolved — issue fixed</option>
          <option value="rejected">Rejected — no action warranted</option>
        </Select>

        <Textarea label="Resolution note (shown to the customer when resolved or rejected)" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. We spoke to the restaurant and refunded the missing item. Sorry for the trouble!" maxLength={1000} />

        {canRefund ? (
          <div className="rounded-2xl border border-forest-900/[0.08] bg-white p-4">
            <Input
              label="Refund amount (optional)"
              prefix="$"
              inputMode="decimal"
              value={refund}
              onChange={(e) => setRefund(e.target.value)}
              placeholder={complaint.orderTotalCents !== null ? (complaint.orderTotalCents / 100).toFixed(2) : '0.00'}
              hint={`Creates a refund against the paid ${PAYMENT_METHOD_LABELS[complaint.paymentMethod || ''] || 'online'} payment. You’ll then process it from Payments & refunds.`}
            />
            <p className="mt-2 text-[12px] leading-snug text-ink-mute">Leave blank for no refund. Cash orders and already-refunded orders can’t be refunded here — handle cash directly with the customer.</p>
          </div>
        ) : complaint.refundId ? (
          <Alert tone="info">A refund has already been created for this complaint. Process or review it under Payments &amp; refunds.</Alert>
        ) : complaint.orderId ? (
          <Alert tone="warning">This order was paid in cash (or has no paid online payment), so a refund can’t be issued here. Arrange a cash refund or voucher directly with the customer.</Alert>
        ) : null}

        {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{error}</p> : null}
      </div>
    </Modal>
  );
}

export default function AdminComplaintsPage() {
  const listReq = useAsync(() => get<{ complaints: AdminComplaint[] }>('/admin/complaints'), []);
  const [tab, setTab] = useState<TabKey>('open');
  const [active, setActive] = useState<AdminComplaint | null>(null);

  const all = useMemo(() => listReq.data?.complaints || [], [listReq.data]);
  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { open: 0, in_review: 0, resolved: 0, rejected: 0, all: all.length };
    for (const x of all) if (x.status in c) c[x.status as TabKey] += 1;
    return c;
  }, [all]);
  const visible = useMemo(() => (tab === 'all' ? all : all.filter((c) => c.status === tab)), [all, tab]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Complaints</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Support tickets raised by customers. Reply with a clear outcome and issue refunds where the order went wrong.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void listReq.silentRefetch()} loading={listReq.loading && !!listReq.data}>
          Refresh
        </Button>
      </div>

      <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cx(
              'inline-flex h-10 shrink-0 items-center gap-1.5 rounded-2xl px-3.5 text-[13px] font-bold transition',
              tab === t.key ? 'bg-forest-800 text-cream-50 shadow-soft' : 'bg-white text-ink-soft ring-1 ring-forest-900/[0.07] hover:bg-cream-50 hover:text-forest-900',
            )}
          >
            {t.label}
            <span className={cx('rounded-full px-1.5 py-0.5 text-[10.5px] font-extrabold leading-none', tab === t.key ? 'bg-maize-400 text-forest-950' : counts[t.key] > 0 ? 'bg-clay-500 text-white' : 'bg-forest-900/10 text-forest-900')}>{counts[t.key]}</span>
          </button>
        ))}
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 w-full rounded-3xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon={MessageSquareWarning} title={tab === 'open' ? 'No open complaints' : 'Nothing in this tab'} description={tab === 'open' ? 'When a customer reports a problem with an order, it lands here for review.' : 'Try another tab to see other tickets.'} />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {visible.map((c) => (
            <article key={c.id} className={cx('card p-4 sm:p-5', c.status === 'open' && 'ring-1 ring-maize-300')}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-extrabold leading-tight text-forest-900">{c.subject}</p>
                  <p className="mt-0.5 text-[12px] text-ink-mute">
                    {c.customer.name} · {c.category} · {timeAgo(c.createdAt)}
                  </p>
                </div>
                <Badge tone={statusTone(c.status)} dot>
                  {titleCase(c.status)}
                </Badge>
              </div>

              <p className="mt-2.5 line-clamp-3 whitespace-pre-line text-[13px] leading-relaxed text-ink-soft">{c.description}</p>

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12.5px]">
                {c.orderNumber ? (
                  <>
                    <span className="font-bold text-forest-900">#{c.orderNumber}</span>
                    {c.orderStatus ? (
                      <Badge tone={orderTone(c.orderStatus)}>{orderLabel(c.orderStatus)}</Badge>
                    ) : null}
                    {c.orderTotalCents !== null ? <span className="font-semibold text-ink-soft">{money(c.orderTotalCents)}</span> : null}
                    {c.restaurantName ? <span className="text-ink-mute">{c.restaurantName}</span> : null}
                  </>
                ) : (
                  <span className="text-ink-mute">General enquiry (no order linked)</span>
                )}
              </div>

              {c.resolutionNote ? (
                <p className="mt-3 rounded-xl bg-forest-50 px-3 py-2 text-[12.5px] leading-snug text-forest-900">
                  <span className="font-extrabold">Resolution:</span> {c.resolutionNote}
                  {c.resolvedAt ? <span className="text-forest-700/70"> · {formatDateTime(c.resolvedAt)}</span> : null}
                </p>
              ) : null}
              {c.refundId ? <p className="mt-2 text-[12px] font-bold text-clay-700">Refund record created — see Payments &amp; refunds to process it.</p> : null}

              <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-forest-900/[0.06] pt-3">
                <Button size="sm" variant={c.status === 'open' || c.status === 'in_review' ? 'primary' : 'secondary'} onClick={() => setActive(c)}>
                  {c.status === 'open' || c.status === 'in_review' ? 'Handle ticket' : 'Update decision'}
                </Button>
                <a href={`tel:${c.customer.phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3 text-[12.5px] font-bold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50">
                  <Phone className="h-3.5 w-3.5" /> {c.customer.phone || 'No phone'}
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      {active ? <ResolveModal key={active.id} complaint={active} onClose={() => setActive(null)} onSaved={async () => { await listReq.silentRefetch(); }} /> : null}
    </div>
  );
}
