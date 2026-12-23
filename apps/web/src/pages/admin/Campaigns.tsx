import { useMemo, useState } from 'react';
import { Ban, Megaphone, Play, Plus, RefreshCw, Sparkles, Square } from 'lucide-react';
import { errorMessage, get, patch, post } from '../../lib/api';
import { dollarsToCents, formatDate, money, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminCampaign, AdminRestaurant } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Input, Modal, Select, Skeleton, Textarea, cx } from '../../components/ui';

const TYPES: Array<{ value: AdminCampaign['type']; label: string; blurb: string }> = [
  { value: 'featured_placement', label: 'Featured placement', blurb: 'Pins the restaurant in the “Featured” row on the home page and adds a Featured badge while the campaign is active.' },
  { value: 'search_boost', label: 'Search boost', blurb: 'Tracks a paid ranking boost for the restaurant in discovery and search results.' },
  { value: 'homepage_banner', label: 'Homepage banner', blurb: 'Reserves a promotional banner slot for the restaurant on the customer home page.' },
];

function statusTone(status: string): string {
  if (status === 'active') return 'green';
  if (status === 'scheduled') return 'blue';
  if (status === 'cancelled') return 'red';
  return 'gray';
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function CampaignModal({ restaurants, onClose, onSaved }: { restaurants: AdminRestaurant[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * 86_400_000);
  const [restaurantId, setRestaurantId] = useState('');
  const [type, setType] = useState<AdminCampaign['type']>('featured_placement');
  const [startsAt, setStartsAt] = useState(toLocalInput(now));
  const [endsAt, setEndsAt] = useState(toLocalInput(weekAhead));
  const [amount, setAmount] = useState('25.00');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const selectedType = TYPES.find((t) => t.value === type)!;

  async function save() {
    setError(null);
    if (!restaurantId) return setError('Choose the restaurant buying this campaign.');
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return setError('Enter valid start and end dates.');
    if (end <= start) return setError('The campaign must end after it starts.');
    const amountCents = dollarsToCents(amount);
    if (amountCents < 0) return setError('Amount cannot be negative.');
    setSaving(true);
    try {
      await post('/admin/campaigns', { restaurantId, type, startsAt: start.toISOString(), endsAt: end.toISOString(), amountCents, notes: notes.trim() || undefined });
      toast.success('Campaign created', type === 'featured_placement' ? 'Featured placement is synced automatically while the campaign is active.' : 'The campaign is now on the books.');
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
      title="New advertising campaign"
      description="Record a paid placement or sponsorship sold to a restaurant. Active featured placements automatically mark the restaurant as Featured."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} icon={Plus}>
            Create campaign
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Select label="Restaurant" required value={restaurantId} onChange={(e) => setRestaurantId(e.target.value)}>
          <option value="">Choose a restaurant…</option>
          {restaurants.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name} · {r.suburb}
            </option>
          ))}
        </Select>

        <div>
          <p className="label-base">Campaign type</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {TYPES.map((t) => (
              <button
                key={t.value}
                type="button"
                onClick={() => setType(t.value)}
                className={cx('rounded-2xl border px-3 py-2.5 text-left text-[13px] font-bold transition', type === t.value ? 'border-forest-700 bg-forest-50 text-forest-900 shadow-soft' : 'border-forest-900/10 bg-white text-ink-soft hover:border-forest-900/25')}
              >
                {t.label}
              </button>
            ))}
          </div>
          <p className="mt-2 rounded-xl bg-cream-100 px-3 py-2 text-[12.5px] leading-snug text-ink-soft">{selectedType.blurb}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Starts" required type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          <Input label="Ends" required type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </div>
        <Input label="Amount charged (USD)" prefix="$" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} hint="What the restaurant pays Zimbabwe Super App for this campaign." />
        <Textarea label="Notes (optional)" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Paid via EcoCash, invoice #1042. Includes 2-week home banner." maxLength={400} />

        {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{error}</p> : null}
      </div>
    </Modal>
  );
}

export default function AdminCampaignsPage() {
  const toast = useToast();
  const listReq = useAsync(() => get<{ campaigns: AdminCampaign[] }>('/admin/campaigns'), []);
  const restaurantsReq = useAsync(() => get<{ restaurants: AdminRestaurant[] }>('/admin/restaurants'), []);
  const [modal, setModal] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const campaigns = useMemo(() => listReq.data?.campaigns || [], [listReq.data]);
  const approvedRestaurants = useMemo(() => (restaurantsReq.data?.restaurants || []).filter((r) => r.status === 'approved'), [restaurantsReq.data]);
  const activeCount = campaigns.filter((c) => c.status === 'active').length;
  const totalBooked = campaigns.reduce((s, c) => s + c.amountCents, 0);

  async function refresh() {
    await listReq.silentRefetch();
  }

  async function setStatus(c: AdminCampaign, status: 'active' | 'scheduled' | 'expired' | 'cancelled') {
    setBusyId(c.id);
    try {
      await patch(`/admin/campaigns/${c.id}`, { status });
      toast.success(`Campaign ${status}`, status === 'active' ? 'Featured placement is now live on the storefront.' : status === 'cancelled' ? 'The campaign has been cancelled.' : 'Status updated.');
      await refresh();
    } catch (err) {
      toast.error('Could not update the campaign', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Ad campaigns</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Paid placements, search boosts and banners sold to restaurants — a second revenue stream alongside commissions.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void refresh()} loading={listReq.loading && !!listReq.data}>
            Refresh
          </Button>
          <Button size="sm" icon={Plus} onClick={() => setModal(true)}>
            New campaign
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Active campaigns</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{activeCount}</p>
        </div>
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Total campaigns</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{campaigns.length}</p>
        </div>
        <div className="card-flat px-4 py-3">
          <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Total booked value</p>
          <p className="mt-1 font-display text-2xl font-semibold leading-none text-forest-900">{money(totalBooked)}</p>
        </div>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28 w-full rounded-3xl" />
          ))}
        </div>
      ) : campaigns.length === 0 ? (
        <EmptyState icon={Megaphone} title="No campaigns yet" description="Sell a featured placement to a restaurant that wants the top of the home page. Active featured campaigns automatically pin the restaurant in the Featured row." action={<Button icon={Plus} onClick={() => setModal(true)}>Create first campaign</Button>} />
      ) : (
        <div className="space-y-3">
          {campaigns.map((c) => (
            <article key={c.id} className="card flex flex-wrap items-center gap-x-5 gap-y-3 px-4 py-4 sm:px-5">
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', c.status === 'active' ? 'bg-forest-800 text-maize-300' : 'bg-forest-50 text-forest-700')}>
                  {c.type === 'featured_placement' ? <Sparkles className="h-5 w-5" /> : <Megaphone className="h-5 w-5" />}
                </span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-[15px] font-extrabold text-forest-900">
                    {c.restaurantName}
                    <Badge tone="clay">{titleCase(c.type)}</Badge>
                    <Badge tone={statusTone(c.status)} dot>
                      {titleCase(c.status)}
                    </Badge>
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-ink-soft">
                    {formatDate(c.startsAt)} → {formatDate(c.endsAt)} · {Math.max(1, Math.round((new Date(c.endsAt).getTime() - new Date(c.startsAt).getTime()) / 86_400_000))} day
                    {Math.round((new Date(c.endsAt).getTime() - new Date(c.startsAt).getTime()) / 86_400_000) === 1 ? '' : 's'}
                  </p>
                  {c.notes ? <p className="mt-1 text-[12.5px] text-ink-mute">{c.notes}</p> : null}
                </div>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Campaign value</p>
                <p className="font-display text-2xl font-semibold leading-tight text-forest-900">{money(c.amountCents)}</p>
              </div>
              <div className="flex w-full flex-wrap gap-2 border-t border-forest-900/[0.06] pt-3 sm:w-auto sm:border-0 sm:pt-0">
                {c.status === 'scheduled' ? (
                  <>
                    <Button size="sm" icon={Play} onClick={() => void setStatus(c, 'active')} loading={busyId === c.id}>
                      Activate
                    </Button>
                    <Button size="sm" variant="ghost" icon={Ban} onClick={() => void setStatus(c, 'cancelled')} disabled={busyId === c.id}>
                      Cancel
                    </Button>
                  </>
                ) : null}
                {c.status === 'active' ? (
                  <>
                    <Button size="sm" variant="secondary" icon={Square} onClick={() => void setStatus(c, 'expired')} loading={busyId === c.id}>
                      End now
                    </Button>
                    <Button size="sm" variant="ghost" icon={Ban} onClick={() => void setStatus(c, 'cancelled')} disabled={busyId === c.id}>
                      Cancel
                    </Button>
                  </>
                ) : null}
                {c.status === 'cancelled' || c.status === 'expired' ? <span className="self-center text-[12px] font-semibold text-ink-mute">No actions available</span> : null}
              </div>
            </article>
          ))}
        </div>
      )}

      {modal ? <CampaignModal restaurants={approvedRestaurants} onClose={() => setModal(false)} onSaved={refresh} /> : null}
    </div>
  );
}
