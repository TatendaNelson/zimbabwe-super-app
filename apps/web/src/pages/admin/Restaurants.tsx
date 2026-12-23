import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Ban, CheckCircle2, ExternalLink, MapPin, Percent, Phone, RefreshCw, Search, Store, XCircle } from 'lucide-react';
import { errorMessage, get, patch, post } from '../../lib/api';
import { formatDate, formatDateTime, money, VERTICAL_LABELS } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminRestaurant } from '../../lib/types';
import { Badge, Button, Drawer, EmptyState, ErrorState, Input, Modal, Skeleton, Textarea, cx } from '../../components/ui';

type TabKey = 'pending' | 'approved' | 'suspended' | 'rejected' | 'all';
type ModalState =
  | { kind: 'approve'; r: AdminRestaurant }
  | { kind: 'reject'; r: AdminRestaurant }
  | { kind: 'suspend'; r: AdminRestaurant }
  | { kind: 'commission'; r: AdminRestaurant }
  | null;

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'pending', label: 'Pending approval' },
  { key: 'approved', label: 'Approved' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'rejected', label: 'Rejected' },
  { key: 'all', label: 'All' },
];

function statusTone(status: string): string {
  if (status === 'approved') return 'green';
  if (status === 'pending') return 'amber';
  if (status === 'rejected') return 'red';
  return 'gray';
}

export default function AdminRestaurantsPage() {
  const toast = useToast();
  const listReq = useAsync(() => get<{ restaurants: AdminRestaurant[] }>('/admin/restaurants'), []);
  const [tab, setTab] = useState<TabKey>('pending');
  const [vertical, setVertical] = useState('');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState<ModalState>(null);
  const [detail, setDetail] = useState<AdminRestaurant | null>(null);
  const [rateInput, setRateInput] = useState('');
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  const all = useMemo(() => listReq.data?.restaurants || [], [listReq.data]);
  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { pending: 0, approved: 0, suspended: 0, rejected: 0, all: all.length };
    for (const r of all) {
      if (r.status in c) c[r.status as TabKey] += 1;
    }
    return c;
  }, [all]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => {
      if (tab !== 'all' && r.status !== tab) return false;
      if (vertical && r.vertical !== vertical) return false;
      if (!q) return true;
      return [r.name, r.suburb, r.owner.name, r.owner.email || '', r.owner.phone || '', r.phone].some((v) => v.toLowerCase().includes(q));
    });
  }, [all, tab, query]);

  async function refresh() {
    await listReq.silentRefetch();
  }

  function openModal(next: ModalState) {
    setReason('');
    if (next?.kind === 'approve' || next?.kind === 'commission') setRateInput(String(Math.round(next.r.commissionRate * 1000) / 10));
    else setRateInput('');
    setModal(next);
  }

  function parseRate(): number | null {
    const pctValue = Number(rateInput);
    if (!Number.isFinite(pctValue) || pctValue < 0 || pctValue > 50) return null;
    return Math.round(pctValue * 10) / 1000;
  }

  async function approve() {
    if (modal?.kind !== 'approve') return;
    const rate = parseRate();
    if (rate === null) {
      toast.error('Check the commission rate', 'Enter a percentage between 0% and 50%.');
      return;
    }
    setModalBusy(true);
    try {
      await post(`/admin/restaurants/${modal.r.id}/approve`, { commissionRate: rate });
      toast.success(`${modal.r.name} is approved`, `Commission set to ${rateInput}%. The owner can now open their partner dashboard.`);
      setModal(null);
      await refresh();
    } catch (err) {
      toast.error('Could not approve the restaurant', errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  async function reject() {
    if (modal?.kind !== 'reject') return;
    if (reason.trim().length < 3) {
      toast.error('Add a reason', 'Tell the owner what needs to change (at least 3 characters).');
      return;
    }
    setModalBusy(true);
    try {
      await post(`/admin/restaurants/${modal.r.id}/reject`, { reason: reason.trim() });
      toast.success(`${modal.r.name} application rejected`, 'The owner has been notified with your reason.');
      setModal(null);
      await refresh();
    } catch (err) {
      toast.error('Could not reject the application', errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  async function setSuspended(r: AdminRestaurant, suspend: boolean) {
    if (!suspend) {
      setBusyId(r.id);
      try {
        await post(`/admin/restaurants/${r.id}/suspend`, { suspend: false });
        toast.success(`${r.name} reactivated`, 'The restaurant is live again on Zimbabwe Super App.');
        await refresh();
      } catch (err) {
        toast.error('Could not reactivate the restaurant', errorMessage(err));
      } finally {
        setBusyId(null);
      }
      return;
    }
    openModal({ kind: 'suspend', r });
  }

  async function confirmSuspend() {
    if (modal?.kind !== 'suspend') return;
    setModalBusy(true);
    try {
      await post(`/admin/restaurants/${modal.r.id}/suspend`, { suspend: true, reason: reason.trim() || undefined });
      toast.success(`${modal.r.name} suspended`, 'Customers can no longer order from this restaurant.');
      setModal(null);
      await refresh();
    } catch (err) {
      toast.error('Could not suspend the restaurant', errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  async function saveCommission() {
    if (modal?.kind !== 'commission') return;
    const rate = parseRate();
    if (rate === null) {
      toast.error('Check the commission rate', 'Enter a percentage between 0% and 50%.');
      return;
    }
    setModalBusy(true);
    try {
      await patch(`/admin/restaurants/${modal.r.id}/commission`, { commissionRate: rate });
      toast.success('Commission updated', `${modal.r.name} is now on ${rateInput}%. Existing orders keep their original rate.`);
      setModal(null);
      await refresh();
    } catch (err) {
      toast.error('Could not update commission', errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Merchants</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Review partner applications across every service vertical, manage commission rates and suspend merchants that break the rules.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void refresh()} loading={listReq.loading && !!listReq.data}>
          Refresh
        </Button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
        <div className="flex items-center gap-2">
          <select value={vertical} onChange={(e) => setVertical(e.target.value)} aria-label="Filter by vertical" className="h-10 rounded-2xl border border-forest-900/10 bg-white px-3 text-[13px] font-bold text-forest-900 focus:border-forest-700 focus:outline-none">
            <option value="">All verticals</option>
            {Object.entries(VERTICAL_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <div className="relative sm:w-64">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, suburb or owner" className="input-base h-10 pl-10 text-[13.5px]" aria-label="Search merchants" />
          </div>
        </div>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-56 rounded-3xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon={Store} title={tab === 'pending' ? 'No applications waiting' : 'No restaurants match'} description={tab === 'pending' ? 'New partner applications from Harare kitchens will appear here for review.' : 'Try a different tab or clear your search.'} />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {visible.map((r) => (
            <article key={r.id} className={cx('card overflow-hidden', r.status === 'pending' && 'ring-2 ring-clay-400/60')}>
              {/* Cover strip */}
              <div className="relative h-24 bg-forest-800">
                {r.coverUrl ? <img src={r.coverUrl} alt="" className="h-full w-full object-cover opacity-80" /> : null}
                <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 to-transparent" />
                <div className="absolute inset-x-4 bottom-2.5 flex items-end justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-2xl bg-white text-forest-800 shadow-lift ring-2 ring-white/60">
                      {r.logoUrl ? <img src={r.logoUrl} alt="" className="h-full w-full object-cover" /> : <Store className="h-6 w-6" />}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-extrabold leading-tight text-white">{r.name}</p>
                      <p className="truncate text-[12px] text-cream-100/85">
                        {r.suburb}, {r.cityName} · {r.cuisines.join(', ') || 'No cuisines'}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone={statusTone(r.status)} dot>
                      {r.status === 'pending' ? 'Pending' : r.status === 'approved' ? 'Approved' : r.status === 'rejected' ? 'Rejected' : 'Suspended'}
                    </Badge>
                    {r.vertical !== 'food' ? <Badge tone="forest">{VERTICAL_LABELS[r.vertical] || r.vertical}</Badge> : null}
                    {r.isFeatured ? <Badge tone="maize">Featured</Badge> : null}
                  </div>
                </div>
              </div>

              <div className="space-y-3 px-4 py-4 sm:px-5">
                {r.description ? <p className="line-clamp-2 text-[13px] leading-snug text-ink-soft">{r.description}</p> : null}
                {r.status === 'rejected' && r.rejectionReason ? (
                  <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-800">Rejected: {r.rejectionReason}</p>
                ) : null}
                {r.status === 'suspended' && r.rejectionReason ? (
                  <p className="rounded-xl bg-maize-50 px-3 py-2 text-[12.5px] font-semibold text-maize-900">Suspended: {r.rejectionReason}</p>
                ) : null}

                <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-3">
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Owner</dt>
                    <dd className="mt-0.5 truncate font-bold text-forest-900">{r.owner.name}</dd>
                    <dd className="truncate text-ink-mute">{r.owner.email}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Contact</dt>
                    <dd className="mt-0.5 truncate font-semibold text-forest-900">{r.phone}</dd>
                    <dd className="truncate text-ink-mute">{r.email}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Commission</dt>
                    <dd className="mt-0.5 font-extrabold text-forest-900">{Math.round(r.commissionRate * 1000) / 10}%</dd>
                    <dd className="text-ink-mute">of food subtotal</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Menu / orders</dt>
                    <dd className="mt-0.5 font-bold text-forest-900">{r.menuCount} items · {r.orderCount} orders</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Rating</dt>
                    <dd className="mt-0.5 font-bold text-forest-900">{r.rating > 0 ? `★ ${r.rating.toFixed(1)} (${r.ratingCount})` : 'No ratings yet'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Pending payout</dt>
                    <dd className="mt-0.5 font-extrabold text-forest-900">{money(r.pendingPayoutCents)}</dd>
                  </div>
                </dl>

                <div className="flex flex-wrap items-center gap-2 border-t border-forest-900/[0.06] pt-3">
                  {r.status === 'pending' ? (
                    <>
                      <Button size="sm" icon={CheckCircle2} onClick={() => openModal({ kind: 'approve', r })}>
                        Approve
                      </Button>
                      <Button size="sm" variant="secondary" icon={XCircle} onClick={() => openModal({ kind: 'reject', r })}>
                        Reject
                      </Button>
                    </>
                  ) : null}
                  {r.status === 'approved' ? (
                    <>
                      <Button size="sm" variant="secondary" icon={Percent} onClick={() => openModal({ kind: 'commission', r })}>
                        Edit commission
                      </Button>
                      <Button size="sm" variant="ghost" icon={Ban} onClick={() => void setSuspended(r, true)} loading={busyId === r.id}>
                        Suspend
                      </Button>
                    </>
                  ) : null}
                  {r.status === 'suspended' ? (
                    <Button size="sm" icon={BadgeCheck} onClick={() => void setSuspended(r, false)} loading={busyId === r.id}>
                      Reactivate
                    </Button>
                  ) : null}
                  <Button size="sm" variant="ghost" onClick={() => setDetail(r)}>
                    View details
                  </Button>
                  {r.status === 'approved' ? (
                    <Link to={`/restaurant/${r.slug}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                      Storefront <ExternalLink className="h-3.5 w-3.5" />
                    </Link>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Details drawer */}
      <Drawer open={!!detail} onClose={() => setDetail(null)} title={detail ? detail.name : 'Restaurant'}>
        {detail ? (
          <div className="space-y-4 text-[13px]">
            <div className="flex items-start gap-3">
              <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-forest-50 text-forest-700">
                {detail.logoUrl ? <img src={detail.logoUrl} alt="" className="h-full w-full object-cover" /> : <Store className="h-7 w-7" />}
              </span>
              <div className="min-w-0">
                <p className="text-base font-extrabold text-forest-900">{detail.name}</p>
                <p className="text-[12.5px] text-ink-soft">{detail.cuisines.join(' · ')}</p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={statusTone(detail.status)} dot>
                    {detail.status}
                  </Badge>
                  {detail.isFeatured ? <Badge tone="maize">Featured{detail.featuredUntil ? ` until ${formatDate(detail.featuredUntil)}` : ''}</Badge> : null}
                </div>
              </div>
            </div>
            {detail.description ? <p className="rounded-2xl bg-cream-100 px-3.5 py-2.5 leading-relaxed text-ink-soft">{detail.description}</p> : null}

            <dl className="space-y-2.5 rounded-2xl border border-forest-900/[0.07] bg-white px-4 py-3.5">
              {[
                ['Address', `${detail.addressLine}, ${detail.suburb}, ${detail.cityName}`],
                ['Coordinates', `${detail.lat.toFixed(5)}, ${detail.lng.toFixed(5)}`],
                ['Phone', detail.phone],
                ['Email', detail.email],
                ['Owner', `${detail.owner.name} · ${detail.owner.email} · ${detail.owner.phone}`],
                ['Owner account', detail.owner.status],
                ['Business registration', detail.businessRegistration || '—'],
                ['Tax number', detail.taxNumber || '—'],
                ['Commission rate', `${Math.round(detail.commissionRate * 1000) / 10}%`],
                ['Prep time / min order', `${detail.prepTimeMinutes} min · ${money(detail.minOrderCents)}`],
                ['Delivery radius', `${detail.deliveryRadiusKm} km`],
                ['Payout method', `${detail.payoutMethod || '—'}${detail.payoutDetailsSaved ? ' · details on file (encrypted)' : ' · no details saved'}`],
                ['Menu items / orders', `${detail.menuCount} items · ${detail.orderCount} orders`],
                ['Rating', detail.rating > 0 ? `★ ${detail.rating.toFixed(1)} (${detail.ratingCount} ratings)` : 'No ratings yet'],
                ['Pending payout', money(detail.pendingPayoutCents)],
                ['Applied', formatDateTime(detail.createdAt)],
                ['Approved', detail.approvedAt ? formatDateTime(detail.approvedAt) : '—'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-4">
                  <dt className="shrink-0 text-ink-mute">{label}</dt>
                  <dd className="text-right font-semibold text-forest-900">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-wrap gap-2">
              {detail.status === 'approved' ? (
                <a href={`https://www.google.com/maps?q=${detail.lat},${detail.lng}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50">
                  <MapPin className="h-4 w-4" /> Open in Maps
                </a>
              ) : null}
              <a href={`tel:${detail.phone}`} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50">
                <Phone className="h-4 w-4" /> Call restaurant
              </a>
              {detail.status === 'pending' ? (
                <>
                  <Button size="sm" icon={CheckCircle2} onClick={() => { setDetail(null); openModal({ kind: 'approve', r: detail }); }}>
                    Approve
                  </Button>
                  <Button size="sm" variant="secondary" icon={XCircle} onClick={() => { setDetail(null); openModal({ kind: 'reject', r: detail }); }}>
                    Reject
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Approve modal */}
      <Modal
        open={modal?.kind === 'approve'}
        onClose={() => (modalBusy ? undefined : setModal(null))}
        title={modal?.kind === 'approve' ? `Approve ${modal.r.name}` : 'Approve restaurant'}
        description="Set the commission Zimbabwe Super App keeps from each order’s food subtotal. You can change it later."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button onClick={() => void approve()} loading={modalBusy} icon={CheckCircle2}>
              Approve restaurant
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input
            label="Commission rate (%)"
            type="number"
            min={0}
            max={50}
            step={0.5}
            value={rateInput}
            onChange={(e) => setRateInput(e.target.value)}
            suffix={<span className="text-xs font-semibold text-ink-mute">%</span>}
            hint="Standard rate is 15%. Commission applies to the food subtotal only, never delivery fees."
          />
          <div className="rounded-2xl bg-cream-100 px-3.5 py-2.5 text-[12.5px] leading-snug text-ink-soft">
            On a <span className="font-bold text-forest-900">$20.00</span> food order, Zimbabwe Super App keeps <span className="font-bold text-clay-700">{money(Math.round(2000 * (parseRate() ?? 0)))}</span> and the restaurant receives{' '}
            <span className="font-bold text-forest-800">{money(2000 - Math.round(2000 * (parseRate() ?? 0)))}</span>.
          </div>
        </div>
      </Modal>

      {/* Reject modal */}
      <Modal
        open={modal?.kind === 'reject'}
        onClose={() => (modalBusy ? undefined : setModal(null))}
        title={modal?.kind === 'reject' ? `Reject ${modal.r.name}` : 'Reject application'}
        description="The owner sees this reason in their dashboard and can fix the issues and resubmit."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void reject()} loading={modalBusy} icon={XCircle}>
              Reject application
            </Button>
          </>
        }
      >
        <Textarea label="Reason for the owner" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. The pickup address could not be verified. Please add a landmark and resubmit." maxLength={400} required />
      </Modal>

      {/* Suspend modal */}
      <Modal
        open={modal?.kind === 'suspend'}
        onClose={() => (modalBusy ? undefined : setModal(null))}
        title={modal?.kind === 'suspend' ? `Suspend ${modal.r.name}` : 'Suspend restaurant'}
        description="Customers will not be able to order from this restaurant while it is suspended. You can reactivate it at any time."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmSuspend()} loading={modalBusy} icon={Ban}>
              Suspend restaurant
            </Button>
          </>
        }
      >
        <Textarea label="Reason (optional, shown to the owner)" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Repeated late handovers during peak hours." maxLength={300} />
      </Modal>

      {/* Commission modal */}
      <Modal
        open={modal?.kind === 'commission'}
        onClose={() => (modalBusy ? undefined : setModal(null))}
        title={modal?.kind === 'commission' ? `Commission for ${modal.r.name}` : 'Edit commission'}
        description="New orders use the new rate. Orders already placed keep the rate they were created with."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button onClick={() => void saveCommission()} loading={modalBusy} icon={Percent}>
              Save commission
            </Button>
          </>
        }
      >
        <Input label="Commission rate (%)" type="number" min={0} max={50} step={0.5} value={rateInput} onChange={(e) => setRateInput(e.target.value)} suffix={<span className="text-xs font-semibold text-ink-mute">%</span>} hint="Enter a percentage between 0% and 50%." />
      </Modal>
    </div>
  );
}
