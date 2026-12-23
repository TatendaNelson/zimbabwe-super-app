import { useState } from 'react';
import { Banknote, Bike, CheckCircle2, RefreshCw, Store, Wallet } from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { formatDateTime, money, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminPayouts } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Input, Modal, Skeleton, Textarea, cx } from '../../components/ui';

type PendingParty = AdminPayouts['pending'][number];

const METHOD_LABELS: Record<string, string> = { ecocash: 'EcoCash', innbucks: 'InnBucks', bank: 'Bank transfer' };

export default function AdminPayoutsPage() {
  const toast = useToast();
  const listReq = useAsync(() => get<AdminPayouts>('/admin/payouts'), []);
  const [target, setTarget] = useState<PendingParty | null>(null);
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pending = listReq.data?.pending || [];
  const payouts = listReq.data?.payouts || [];
  const totalPending = pending.reduce((s, p) => s + p.amountCents, 0);
  const totalPaid = payouts.reduce((s, p) => s + (p.status === 'paid' ? p.amountCents : 0), 0);

  function openPay(p: PendingParty) {
    setTarget(p);
    setReference('');
    setNotes('');
    setError(null);
  }

  async function confirmPay() {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      await post('/admin/payouts', { partyType: target.partyType, partyId: target.partyId, reference: reference.trim() || undefined, notes: notes.trim() || undefined });
      toast.success(`Payout recorded for ${target.partyName || 'partner'}`, `${money(target.amountCents)} marked as paid and the partner has been notified.`);
      setTarget(null);
      await listReq.silentRefetch();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Payouts</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Settle pending restaurant and rider balances. Pay the partner through their chosen channel first, then record the payout reference here.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void listReq.silentRefetch()} loading={listReq.loading && !!listReq.data}>
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Owed to partners</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-clay-600">{money(totalPending)}</p>
        </div>
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Partners awaiting payout</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{pending.length}</p>
        </div>
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Total paid out</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{money(totalPaid)}</p>
        </div>
      </div>

      <Alert tone="info" title="How payouts work">
        Every delivered order posts the restaurant’s net share to <strong>restaurant payable</strong> and the rider’s fee to <strong>rider payable</strong> in the double-entry ledger. Marking a payout as paid clears those pending entries and creates an audited payout record. Zimbabwe Super App does not move money automatically — pay via EcoCash, InnBucks or bank transfer using the partner’s saved details, then record the reference below.
      </Alert>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-3xl" />
          ))}
        </div>
      ) : (
        <>
          {/* Pending */}
          <section className="space-y-3">
            <h2 className="flex items-center gap-2 text-[17px] font-extrabold text-forest-900">
              <Wallet className="h-[18px] w-[18px] text-clay-500" /> Pending settlements
              {pending.length > 0 ? <span className="grid h-6 min-w-[24px] place-items-center rounded-full bg-clay-500 px-1.5 text-[12px] font-extrabold text-white">{pending.length}</span> : null}
            </h2>
            {pending.length === 0 ? (
              <EmptyState icon={CheckCircle2} title="Everyone is settled up" description="When new orders are delivered, restaurant and rider balances will appear here for payout." />
            ) : (
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {pending.map((p) => (
                  <article key={`${p.partyType}-${p.partyId}`} className="card p-4 sm:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', p.partyType === 'restaurant' ? 'bg-forest-800 text-maize-300' : 'bg-maize-400 text-forest-950')}>
                          {p.partyType === 'restaurant' ? <Store className="h-5 w-5" /> : <Bike className="h-5 w-5" />}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-extrabold leading-tight text-forest-900">{p.partyName || 'Unknown partner'}</p>
                          <p className="mt-0.5 text-[12.5px] text-ink-soft">
                            {p.partyType === 'restaurant' ? 'Restaurant' : 'Rider'} · {p.entries} ledger entr{p.entries === 1 ? 'y' : 'ies'}
                          </p>
                          <p className="text-[12.5px] text-ink-mute">
                            {p.partyPhone || 'No phone'} · {METHOD_LABELS[p.payoutMethod || ''] || p.payoutMethod || 'No payout method'}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Amount due</p>
                        <p className="font-display text-2xl font-semibold leading-tight text-forest-900">{money(p.amountCents)}</p>
                      </div>
                    </div>
                    <div className="mt-3.5 flex justify-end border-t border-forest-900/[0.06] pt-3">
                      <Button size="sm" icon={Banknote} onClick={() => openPay(p)}>
                        Mark as paid
                      </Button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {/* History */}
          <section className="space-y-3">
            <h2 className="text-[17px] font-extrabold text-forest-900">Payout history</h2>
            {payouts.length === 0 ? (
              <EmptyState icon={Banknote} title="No payouts recorded yet" description="Once you settle a partner balance, the payout and its reference are listed here permanently." />
            ) : (
              <div className="card overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-forest-900/[0.06] text-[11px] font-bold uppercase tracking-wider text-ink-mute">
                      <th className="px-5 py-2.5">Partner</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5 text-right">Amount</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Reference / notes</th>
                      <th className="px-5 py-2.5">Paid at</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-forest-900/[0.05]">
                    {payouts.map((p) => (
                      <tr key={p.id} className="hover:bg-cream-50/60">
                        <td className="px-5 py-3 font-bold text-forest-900">{p.partyName || p.partyId}</td>
                        <td className="px-3 py-3">
                          <Badge tone={p.partyType === 'restaurant' ? 'green' : 'maize'}>{titleCase(p.partyType)}</Badge>
                        </td>
                        <td className="px-3 py-3 text-right font-extrabold tabular-nums text-forest-900">{money(p.amountCents)}</td>
                        <td className="px-3 py-3">
                          <Badge tone={p.status === 'paid' ? 'green' : 'amber'} dot>
                            {titleCase(p.status)}
                          </Badge>
                        </td>
                        <td className="px-3 py-3 text-[12px] text-ink-soft">
                          {p.reference ? <span className="font-mono font-semibold text-forest-900">{p.reference}</span> : '—'}
                          {p.notes ? <span className="block text-ink-mute">{p.notes}</span> : null}
                        </td>
                        <td className="px-5 py-3 text-[12px] text-ink-soft">{p.paidAt ? formatDateTime(p.paidAt) : formatDateTime(p.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <Modal
        open={!!target}
        onClose={() => (busy ? undefined : setTarget(null))}
        title={target ? `Record payout to ${target.partyName || 'partner'}` : 'Record payout'}
        description="Only record this after you have actually sent the money through the partner’s payout channel. The payout clears their pending ledger balance and notifies them."
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void confirmPay()} loading={busy} icon={CheckCircle2}>
              Confirm payout sent
            </Button>
          </>
        }
      >
        {target ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-forest-800 px-4 py-3.5 text-cream-50">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/60">Paying {target.partyName || 'partner'}</p>
                <p className="mt-0.5 font-display text-3xl font-semibold text-maize-300">{money(target.amountCents)}</p>
                <p className="mt-0.5 text-[12px] text-cream-200/70">
                  {target.partyPhone || 'No phone'} · {METHOD_LABELS[target.payoutMethod || ''] || target.payoutMethod || 'No method on file'}
                </p>
              </div>
              <Banknote className="h-9 w-9 shrink-0 text-maize-300" />
            </div>
            <p className="text-[12.5px] leading-relaxed text-ink-soft">
              Send <span className="font-bold text-forest-900">{money(target.amountCents)}</span> to {target.partyName || 'the partner'} using the payout details saved on their profile, then enter the transaction reference so finance can reconcile it.
            </p>
            <Input label="Transaction reference" value={reference} onChange={(e) => setReference(e.target.value)} placeholder="e.g. EcoCash ref 1234567890" maxLength={120} hint="Optional but strongly recommended for reconciliation." />
            <Textarea label="Internal notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Covers deliveries 3–9 March." maxLength={400} />
            {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{error}</p> : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
