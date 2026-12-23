import { useMemo, useState } from 'react';
import { BadgeCheck, Ban, Bike, CheckCircle2, FileText, MapPin, Phone, RefreshCw, Search, Star, XCircle } from 'lucide-react';
import { errorMessage, get, openPrivateFile, post } from '../../lib/api';
import { formatDateTime, money, timeAgo, VEHICLE_EMOJI, VEHICLE_LABELS } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminDriver } from '../../lib/types';
import { Badge, Button, Drawer, EmptyState, ErrorState, Modal, Skeleton, Textarea, cx } from '../../components/ui';

type TabKey = 'pending' | 'approved' | 'suspended' | 'rejected' | 'all';
type ModalState = { kind: 'reject' | 'suspend'; d: AdminDriver } | null;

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

export default function AdminDriversPage() {
  const toast = useToast();
  const listReq = useAsync(() => get<{ drivers: AdminDriver[] }>('/admin/drivers'), []);
  const [tab, setTab] = useState<TabKey>('pending');
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<AdminDriver | null>(null);
  const [modal, setModal] = useState<ModalState>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  const all = useMemo(() => listReq.data?.drivers || [], [listReq.data]);
  const counts = useMemo(() => {
    const c: Record<TabKey, number> = { pending: 0, approved: 0, suspended: 0, rejected: 0, all: all.length };
    for (const d of all) if (d.status in c) c[d.status as TabKey] += 1;
    return c;
  }, [all]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((d) => {
      if (tab !== 'all' && d.status !== tab) return false;
      if (!q) return true;
      return [d.fullName, d.phone, d.email || '', d.nationalId || '', d.vehicleRegistration || ''].some((v) => v.toLowerCase().includes(q));
    });
  }, [all, tab, query]);

  async function refresh() {
    await listReq.silentRefetch();
  }

  async function approve(d: AdminDriver) {
    setBusyId(d.userId);
    try {
      await post(`/admin/drivers/${d.userId}/approve`);
      toast.success(`${d.fullName} approved to ride`, 'They can now go online in the rider app and receive offers.');
      setDetail(null);
      await refresh();
    } catch (err) {
      toast.error('Could not approve the rider', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function reactivate(d: AdminDriver) {
    setBusyId(d.userId);
    try {
      await post(`/admin/drivers/${d.userId}/suspend`, { suspend: false });
      toast.success(`${d.fullName} reactivated`, 'They can go online again.');
      setDetail(null);
      await refresh();
    } catch (err) {
      toast.error('Could not reactivate the rider', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function submitModal() {
    if (!modal) return;
    if (modal.kind === 'reject' && reason.trim().length < 3) {
      toast.error('Add a reason', 'Tell the rider what needs fixing (at least 3 characters).');
      return;
    }
    setModalBusy(true);
    try {
      if (modal.kind === 'reject') await post(`/admin/drivers/${modal.d.userId}/reject`, { reason: reason.trim() });
      else await post(`/admin/drivers/${modal.d.userId}/suspend`, { suspend: true, reason: reason.trim() || undefined });
      toast.success(modal.kind === 'reject' ? 'Application rejected' : 'Rider suspended', modal.kind === 'reject' ? 'The rider has been notified with your reason.' : 'They have been taken offline and cannot receive offers.');
      setModal(null);
      setDetail(null);
      await refresh();
    } catch (err) {
      toast.error(modal.kind === 'reject' ? 'Could not reject the application' : 'Could not suspend the rider', errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  async function viewDoc(url: string) {
    try {
      await openPrivateFile(url);
    } catch (err) {
      toast.error('Could not open the document', errorMessage(err));
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Riders</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Verify rider documents, approve new riders and manage who can deliver on Zimbabwe Super App.</p>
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
        <div className="relative sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, phone, ID or plate" className="input-base h-10 pl-10 text-[13.5px]" aria-label="Search riders" />
        </div>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="grid gap-4 xl:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-48 rounded-3xl" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState icon={Bike} title={tab === 'pending' ? 'No rider applications waiting' : 'No riders match'} description={tab === 'pending' ? 'New rider applications will appear here with their ID, licence and vehicle papers for verification.' : 'Try a different tab or clear your search.'} />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-2">
          {visible.map((d) => (
            <article key={d.userId} className={cx('card p-4 sm:p-5', d.status === 'pending' && 'ring-2 ring-clay-400/60')}>
              <div className="flex items-start gap-3">
                <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl bg-forest-50 text-[18px] font-extrabold text-forest-800">
                  {d.profilePhotoUrl ? <img src={d.profilePhotoUrl} alt="" className="h-full w-full object-cover" /> : d.fullName.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <h2 className="text-[15px] font-extrabold leading-tight text-forest-900">{d.fullName}</h2>
                    <Badge tone={statusTone(d.status)} dot>
                      {d.status === 'pending' ? 'Pending' : d.status === 'approved' ? 'Approved' : d.status === 'rejected' ? 'Rejected' : 'Suspended'}
                    </Badge>
                    {d.status === 'approved' ? <Badge tone={d.isOnline ? 'green' : 'gray'} dot>{d.isOnline ? 'Online' : 'Offline'}</Badge> : null}
                  </div>
                  <p className="mt-1 text-[12.5px] text-ink-soft">
                    {VEHICLE_EMOJI[d.vehicleType]} {VEHICLE_LABELS[d.vehicleType] || d.vehicleType}
                    {d.vehicleRegistration ? ` · ${d.vehicleRegistration}` : ''}
                    {d.vehicleMakeModel ? ` · ${d.vehicleMakeModel}` : ''}
                  </p>
                  <p className="mt-0.5 truncate text-[12.5px] text-ink-mute">{[d.phone, d.email].filter(Boolean).join(' · ')}</p>
                </div>
              </div>

              {d.status === 'rejected' && d.rejectionReason ? <p className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-800">Rejected: {d.rejectionReason}</p> : null}
              {d.status === 'suspended' && d.rejectionReason ? <p className="mt-3 rounded-xl bg-maize-50 px-3 py-2 text-[12.5px] font-semibold text-maize-900">Suspended: {d.rejectionReason}</p> : null}

              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[12.5px] sm:grid-cols-4">
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Rating</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-bold text-forest-900">
                    <Star className="h-3.5 w-3.5 fill-maize-400 text-maize-400" /> {d.rating > 0 ? d.rating.toFixed(1) : 'New'} <span className="font-medium text-ink-mute">({d.ratingCount})</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Deliveries</dt>
                  <dd className="mt-0.5 font-bold text-forest-900">{d.totalDeliveries}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Pending payout</dt>
                  <dd className="mt-0.5 font-extrabold text-forest-900">{money(d.pendingPayoutCents)}</dd>
                </div>
                <div>
                  <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Applied</dt>
                  <dd className="mt-0.5 font-semibold text-ink-soft">{timeAgo(d.createdAt)}</dd>
                </div>
              </dl>

              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-forest-900/[0.06] pt-3">
                {d.status === 'pending' ? (
                  <>
                    <Button size="sm" icon={CheckCircle2} onClick={() => void approve(d)} loading={busyId === d.userId}>
                      Approve rider
                    </Button>
                    <Button size="sm" variant="secondary" icon={XCircle} onClick={() => { setReason(''); setModal({ kind: 'reject', d }); }}>
                      Reject
                    </Button>
                  </>
                ) : null}
                {d.status === 'approved' ? (
                  <Button size="sm" variant="ghost" icon={Ban} onClick={() => { setReason(''); setModal({ kind: 'suspend', d }); }}>
                    Suspend
                  </Button>
                ) : null}
                {d.status === 'suspended' ? (
                  <Button size="sm" icon={BadgeCheck} onClick={() => void reactivate(d)} loading={busyId === d.userId}>
                    Reactivate
                  </Button>
                ) : null}
                <Button size="sm" variant="ghost" onClick={() => setDetail(d)}>
                  Review documents &amp; details
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Detail drawer */}
      <Drawer open={!!detail} onClose={() => setDetail(null)} title={detail ? detail.fullName : 'Rider'}>
        {detail ? (
          <div className="space-y-4 text-[13px]">
            <div className="flex items-center gap-3">
              <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl bg-forest-50 text-xl font-extrabold text-forest-800">
                {detail.profilePhotoUrl ? <img src={detail.profilePhotoUrl} alt="" className="h-full w-full object-cover" /> : detail.fullName.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <p className="text-base font-extrabold text-forest-900">{detail.fullName}</p>
                <p className="text-[12.5px] text-ink-soft">
                  {VEHICLE_EMOJI[detail.vehicleType]} {VEHICLE_LABELS[detail.vehicleType] || detail.vehicleType} · {detail.phone}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <Badge tone={statusTone(detail.status)} dot>
                    {detail.status}
                  </Badge>
                  <Badge tone={detail.isOnline ? 'green' : 'gray'} dot>
                    {detail.isOnline ? 'Online' : 'Offline'}
                  </Badge>
                  <Badge tone={detail.userStatus === 'active' ? 'green' : 'red'}>Account {detail.userStatus}</Badge>
                </div>
              </div>
            </div>

            {detail.rejectionReason ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-800">Last decision note: {detail.rejectionReason}</p> : null}

            <div>
              <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute">Verification documents (private)</p>
              <div className="grid gap-2">
                {[
                  { label: 'National ID document', url: detail.idDocumentUrl },
                  { label: 'Driver’s licence document', url: detail.licenceDocumentUrl },
                  { label: 'Vehicle papers', url: detail.vehicleDocumentUrl },
                ].map((doc) => (
                  <div key={doc.label} className="flex items-center justify-between gap-2 rounded-xl border border-forest-900/[0.07] bg-white px-3 py-2.5">
                    <span className="flex items-center gap-2 font-bold text-forest-900">
                      <FileText className="h-4 w-4 text-forest-600" /> {doc.label}
                    </span>
                    {doc.url ? (
                      <Button variant="soft" size="sm" onClick={() => void viewDoc(doc.url!)}>
                        View
                      </Button>
                    ) : (
                      <Badge tone="gray">Not provided</Badge>
                    )}
                  </div>
                ))}
              </div>
              <p className="mt-1.5 text-[11.5px] text-ink-mute">Documents open in a new tab through an authenticated, short-lived link.</p>
            </div>

            <dl className="space-y-2.5 rounded-2xl border border-forest-900/[0.07] bg-white px-4 py-3.5">
              {[
                ['National ID number', detail.nationalId || '—'],
                ['Licence number', detail.licenceNumber || 'Not required (bicycle)'],
                ['Licence expiry', detail.licenceExpiry || '—'],
                ['Vehicle', `${VEHICLE_LABELS[detail.vehicleType] || detail.vehicleType}${detail.vehicleRegistration ? ` · ${detail.vehicleRegistration}` : ''}${detail.vehicleMakeModel ? ` · ${detail.vehicleMakeModel}` : ''}`],
                ['Emergency contact', `${detail.emergencyContactName} · ${detail.emergencyContactPhone}`],
                ['Payout method', detail.payoutMethod],
                ...Object.entries(detail.payoutDetails || {}).map(([k, v]) => [`Payout · ${k}`, v] as [string, string]),
                ['Last location', detail.lastLat !== null && detail.lastLng !== null ? `${detail.lastLat.toFixed(5)}, ${detail.lastLng.toFixed(5)}${detail.lastLocationAt ? ` · ${timeAgo(detail.lastLocationAt)}` : ''}` : 'Never reported'],
                ['Rating', detail.rating > 0 ? `★ ${detail.rating.toFixed(1)} (${detail.ratingCount} ratings)` : 'No ratings yet'],
                ['Completed deliveries', String(detail.totalDeliveries)],
                ['Pending payout', money(detail.pendingPayoutCents)],
                ['Approved', detail.approvedAt ? formatDateTime(detail.approvedAt) : '—'],
                ['Applied', formatDateTime(detail.createdAt)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-start justify-between gap-4">
                  <dt className="shrink-0 text-ink-mute">{label}</dt>
                  <dd className="break-all text-right font-semibold text-forest-900">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-wrap gap-2">
              {detail.status === 'pending' ? (
                <>
                  <Button size="sm" icon={CheckCircle2} onClick={() => void approve(detail)} loading={busyId === detail.userId}>
                    Approve rider
                  </Button>
                  <Button size="sm" variant="secondary" icon={XCircle} onClick={() => { setReason(''); setModal({ kind: 'reject', d: detail }); }}>
                    Reject
                  </Button>
                </>
              ) : null}
              {detail.status === 'approved' ? (
                <Button size="sm" variant="danger" icon={Ban} onClick={() => { setReason(''); setModal({ kind: 'suspend', d: detail }); }}>
                  Suspend rider
                </Button>
              ) : null}
              {detail.status === 'suspended' ? (
                <Button size="sm" icon={BadgeCheck} onClick={() => void reactivate(detail)} loading={busyId === detail.userId}>
                  Reactivate rider
                </Button>
              ) : null}
              <a href={`tel:${detail.phone}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50">
                <Phone className="h-4 w-4" /> Call rider
              </a>
              {detail.lastLat !== null && detail.lastLng !== null ? (
                <a href={`https://www.google.com/maps?q=${detail.lastLat},${detail.lastLng}`} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 hover:bg-cream-50">
                  <MapPin className="h-4 w-4" /> Last location
                </a>
              ) : null}
            </div>
          </div>
        ) : null}
      </Drawer>

      {/* Reject / suspend modal */}
      <Modal
        open={!!modal}
        onClose={() => (modalBusy ? undefined : setModal(null))}
        title={modal ? (modal.kind === 'reject' ? `Reject ${modal.d.fullName}’s application` : `Suspend ${modal.d.fullName}`) : ''}
        description={
          modal?.kind === 'reject'
            ? 'The rider sees this reason and can fix their documents and reapply.'
            : 'The rider is taken offline immediately and cannot receive delivery offers until reactivated.'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModal(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void submitModal()} loading={modalBusy} icon={modal?.kind === 'reject' ? XCircle : Ban}>
              {modal?.kind === 'reject' ? 'Reject application' : 'Suspend rider'}
            </Button>
          </>
        }
      >
        <Textarea
          label={modal?.kind === 'reject' ? 'Reason for the rider' : 'Reason (optional, shown to the rider)'}
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={modal?.kind === 'reject' ? 'e.g. The licence photo is blurry. Please upload a clear photo of the front of your licence.' : 'e.g. Repeated late collections during peak hours.'}
          maxLength={400}
          required={modal?.kind === 'reject'}
        />
      </Modal>
    </div>
  );
}
