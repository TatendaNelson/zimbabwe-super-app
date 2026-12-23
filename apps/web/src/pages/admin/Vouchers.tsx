import { useMemo, useState } from 'react';
import { Pencil, Plus, RefreshCw, Ticket } from 'lucide-react';
import { errorMessage, get, patch, post } from '../../lib/api';
import { centsToDollarsInput, dollarsToCents, formatDate, money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminRestaurant, AdminVoucher } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Input, Modal, Select, Skeleton, Textarea, Toggle, cx } from '../../components/ui';

function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function discountSummary(v: AdminVoucher): string {
  if (v.discountType === 'percent') return `${v.discountValue}% off${v.maxDiscountCents ? ` (max ${money(v.maxDiscountCents)})` : ''}`;
  return `${money(v.discountValue)} off`;
}

function VoucherModal({ voucher, restaurants, onClose, onSaved }: { voucher: AdminVoucher | null; restaurants: AdminRestaurant[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [form, setForm] = useState({
    code: voucher?.code || '',
    description: voucher?.description || '',
    discountType: voucher?.discountType || ('percent' as 'percent' | 'fixed'),
    discountValue: voucher ? (voucher.discountType === 'percent' ? String(voucher.discountValue) : centsToDollarsInput(voucher.discountValue)) : '10',
    minOrder: voucher ? centsToDollarsInput(voucher.minOrderCents) : '0',
    maxDiscount: voucher?.maxDiscountCents ? centsToDollarsInput(voucher.maxDiscountCents) : '',
    restaurantId: voucher?.restaurantId || '',
    firstOrderOnly: voucher?.firstOrderOnly ?? false,
    maxUses: voucher?.maxUses ? String(voucher.maxUses) : '',
    perUserLimit: String(voucher?.perUserLimit ?? 1),
    startsAt: toLocalInput(voucher?.startsAt ?? null),
    expiresAt: toLocalInput(voucher?.expiresAt ?? null),
    isActive: voucher?.isActive ?? true,
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function set<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }

  async function save() {
    setError(null);
    const errs: Record<string, string> = {};
    const code = form.code.trim().toUpperCase();
    if (!/^[A-Za-z0-9_-]{3,24}$/.test(code)) errs.code = '3–24 characters: letters, numbers, dashes or underscores.';
    if (form.description.trim().length < 3) errs.description = 'Describe the offer (at least 3 characters).';
    let discountValue = 0;
    if (form.discountType === 'percent') {
      const n = Number(form.discountValue);
      if (!Number.isInteger(n) || n < 1 || n > 90) errs.discountValue = 'Enter a whole percentage between 1 and 90.';
      else discountValue = n;
    } else {
      const cents = dollarsToCents(form.discountValue);
      if (cents < 1) errs.discountValue = 'Enter a discount amount above $0.00.';
      else discountValue = cents;
    }
    const perUser = Number(form.perUserLimit);
    if (!Number.isInteger(perUser) || perUser < 1 || perUser > 100) errs.perUserLimit = 'Between 1 and 100.';
    let maxUses: number | null = null;
    if (form.maxUses.trim()) {
      const n = Number(form.maxUses);
      if (!Number.isInteger(n) || n < 1) errs.maxUses = 'Whole number of uses, or leave blank for unlimited.';
      else maxUses = n;
    }
    const starts = form.startsAt ? new Date(form.startsAt) : null;
    const expires = form.expiresAt ? new Date(form.expiresAt) : null;
    if (starts && Number.isNaN(starts.getTime())) errs.startsAt = 'Invalid start date.';
    if (expires && Number.isNaN(expires.getTime())) errs.expiresAt = 'Invalid expiry date.';
    if (starts && expires && expires <= starts) errs.expiresAt = 'Expiry must be after the start date.';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const payload = {
        code,
        description: form.description.trim(),
        discountType: form.discountType,
        discountValue,
        minOrderCents: dollarsToCents(form.minOrder || '0'),
        maxDiscountCents: form.discountType === 'percent' && form.maxDiscount.trim() ? dollarsToCents(form.maxDiscount) : null,
        restaurantId: form.restaurantId || null,
        firstOrderOnly: form.firstOrderOnly,
        maxUses,
        perUserLimit: perUser,
        startsAt: starts ? starts.toISOString() : undefined,
        expiresAt: expires ? expires.toISOString() : null,
        isActive: form.isActive,
      };
      if (voucher) await patch(`/admin/vouchers/${voucher.id}`, payload);
      else await post('/admin/vouchers', payload);
      toast.success(voucher ? `${code} updated` : `Voucher ${code} created`, voucher ? 'Changes apply to new redemptions.' : 'Customers can enter this code at checkout when it is active.');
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
      title={voucher ? `Edit voucher · ${voucher.code}` : 'Create a voucher'}
      description="Vouchers discount the customer’s food subtotal at checkout. The discount is recorded against the platform’s promo expense."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} icon={voucher ? Pencil : Plus}>
            {voucher ? 'Save voucher' : 'Create voucher'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <Input label="Voucher code" required value={form.code} onChange={(e) => set('code', e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} error={errors.code} placeholder="e.g. HARARE10" maxLength={24} />
          <Input label="Description" required value={form.description} onChange={(e) => set('description', e.target.value)} error={errors.description} placeholder="e.g. 10% off your Harare lunch order" maxLength={160} />
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Select label="Discount type" value={form.discountType} onChange={(e) => set('discountType', e.target.value as 'percent' | 'fixed')}>
            <option value="percent">Percentage off</option>
            <option value="fixed">Fixed amount off</option>
          </Select>
          <Input
            label={form.discountType === 'percent' ? 'Percentage off' : 'Amount off'}
            required
            prefix={form.discountType === 'percent' ? undefined : '$'}
            suffix={form.discountType === 'percent' ? <span className="text-xs font-semibold text-ink-mute">%</span> : undefined}
            inputMode="decimal"
            value={form.discountValue}
            onChange={(e) => set('discountValue', e.target.value)}
            error={errors.discountValue}
          />
          <Input
            label={form.discountType === 'percent' ? 'Max discount (optional)' : 'Min order'}
            prefix="$"
            inputMode="decimal"
            value={form.discountType === 'percent' ? form.maxDiscount : form.minOrder}
            onChange={(e) => set(form.discountType === 'percent' ? 'maxDiscount' : 'minOrder', e.target.value)}
            hint={form.discountType === 'percent' ? 'Cap the total discount.' : 'Food subtotal needed.'}
          />
        </div>
        {form.discountType === 'percent' ? (
          <Input label="Minimum food subtotal" prefix="$" inputMode="decimal" value={form.minOrder} onChange={(e) => set('minOrder', e.target.value)} hint="0 means no minimum." />
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Select label="Applies to" value={form.restaurantId} onChange={(e) => set('restaurantId', e.target.value)} hint="Platform-wide or a single kitchen.">
            <option value="">All restaurants (platform-wide)</option>
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} · {r.suburb}
              </option>
            ))}
          </Select>
          <Input label="Total uses allowed" type="number" min={1} value={form.maxUses} onChange={(e) => set('maxUses', e.target.value)} error={errors.maxUses} placeholder="Unlimited" hint="Leave blank for unlimited." />
          <Input label="Uses per customer" type="number" min={1} max={100} value={form.perUserLimit} onChange={(e) => set('perUserLimit', e.target.value)} error={errors.perUserLimit} />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Starts at (optional)" type="datetime-local" value={form.startsAt} onChange={(e) => set('startsAt', e.target.value)} error={errors.startsAt} hint="Leave blank to start immediately." />
          <Input label="Expires at (optional)" type="datetime-local" value={form.expiresAt} onChange={(e) => set('expiresAt', e.target.value)} error={errors.expiresAt} hint="Leave blank for no expiry." />
        </div>

        <div className="grid gap-3 rounded-2xl bg-cream-100 p-4 sm:grid-cols-2">
          <Toggle checked={form.firstOrderOnly} onChange={(v) => set('firstOrderOnly', v)} label="First order only" description="Valid only on a customer’s first paid order" />
          <Toggle checked={form.isActive} onChange={(v) => set('isActive', v)} label="Active" description="Customers can redeem the code" />
        </div>

        {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{error}</p> : null}
      </div>
    </Modal>
  );
}

export default function AdminVouchersPage() {
  const toast = useToast();
  const listReq = useAsync(() => get<{ vouchers: AdminVoucher[] }>('/admin/vouchers'), []);
  const restaurantsReq = useAsync(() => get<{ restaurants: AdminRestaurant[] }>('/admin/restaurants'), []);
  const [modal, setModal] = useState<{ voucher: AdminVoucher | null; seed: number } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const vouchers = useMemo(() => listReq.data?.vouchers || [], [listReq.data]);
  const approvedRestaurants = useMemo(() => (restaurantsReq.data?.restaurants || []).filter((r) => r.status === 'approved'), [restaurantsReq.data]);

  async function refresh() {
    await listReq.silentRefetch();
  }

  async function toggle(v: AdminVoucher) {
    setBusyId(v.id);
    try {
      await patch(`/admin/vouchers/${v.id}`, { isActive: !v.isActive });
      toast.success(v.isActive ? `${v.code} paused` : `${v.code} is active`, v.isActive ? 'Customers can no longer redeem this code.' : 'Customers can redeem this code at checkout.');
      await refresh();
    } catch (err) {
      toast.error('Could not update the voucher', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Vouchers</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Create promo codes, track redemptions and see how much discount each campaign has given away.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void refresh()} loading={listReq.loading && !!listReq.data}>
            Refresh
          </Button>
          <Button size="sm" icon={Plus} onClick={() => setModal({ voucher: null, seed: Date.now() })}>
            Create voucher
          </Button>
        </div>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="grid gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-44 rounded-3xl" />
          ))}
        </div>
      ) : vouchers.length === 0 ? (
        <EmptyState icon={Ticket} title="No vouchers yet" description="Create a welcome offer or a lunch promo to drive first orders. Vouchers can be platform-wide or tied to one restaurant." action={<Button icon={Plus} onClick={() => setModal({ voucher: null, seed: Date.now() })}>Create first voucher</Button>} />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {vouchers.map((v) => {
            const expired = v.expiresAt ? new Date(v.expiresAt).getTime() < Date.now() : false;
            const exhausted = v.maxUses !== null && v.usedCount >= v.maxUses;
            const live = v.isActive && !expired && !exhausted;
            return (
              <article key={v.id} className={cx('card overflow-hidden', !live && 'bg-white/70')}>
                <div className="flex flex-wrap items-start justify-between gap-3 px-4 pt-4 sm:px-5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className={cx('grid h-11 min-w-[64px] place-items-center rounded-2xl px-2.5 font-mono text-[13px] font-extrabold tracking-wide', live ? 'bg-forest-800 text-maize-300' : 'bg-stone-200 text-stone-600')}>{v.code}</span>
                    <div className="min-w-0">
                      <p className="text-[15px] font-extrabold leading-tight text-forest-900">{discountSummary(v)}</p>
                      <p className="mt-0.5 text-[12.5px] leading-snug text-ink-soft">{v.description}</p>
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <Badge tone={live ? 'green' : expired ? 'red' : exhausted ? 'amber' : 'gray'} dot>
                      {expired ? 'Expired' : exhausted ? 'Used up' : v.isActive ? 'Active' : 'Paused'}
                    </Badge>
                    {v.firstOrderOnly ? <Badge tone="clay">First order only</Badge> : null}
                  </div>
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 px-4 text-[12.5px] sm:grid-cols-4 sm:px-5">
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Min order</dt>
                    <dd className="mt-0.5 font-bold text-forest-900">{v.minOrderCents > 0 ? money(v.minOrderCents) : 'None'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Scope</dt>
                    <dd className="mt-0.5 truncate font-bold text-forest-900">{v.restaurantName || 'All restaurants'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Used</dt>
                    <dd className="mt-0.5 font-bold text-forest-900">
                      {v.usedCount}
                      {v.maxUses !== null ? ` / ${v.maxUses}` : ' · unlimited'}
                      <span className="font-medium text-ink-mute"> · {v.perUserLimit}/customer</span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Discount given</dt>
                    <dd className="mt-0.5 font-extrabold text-clay-600">{money(v.discountGivenCents)}</dd>
                  </div>
                </dl>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-forest-900/[0.06] px-4 py-3 sm:px-5">
                  <p className="text-[12px] text-ink-mute">
                    {v.expiresAt ? `${expired ? 'Expired' : 'Expires'} ${formatDate(v.expiresAt)}` : 'No expiry'}
                    {v.startsAt && new Date(v.startsAt).getTime() > Date.now() ? ` · starts ${formatDate(v.startsAt)}` : ''}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <span className="mr-1 text-[11.5px] font-bold text-ink-mute">{v.isActive ? 'Active' : 'Paused'}</span>
                    <Toggle checked={v.isActive} onChange={() => void toggle(v)} disabled={busyId === v.id} />
                    <button type="button" onClick={() => setModal({ voucher: v, seed: Date.now() })} className="ml-1 grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06] hover:text-forest-900" aria-label={`Edit ${v.code}`}>
                      <Pencil className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {modal ? <VoucherModal key={modal.seed} voucher={modal.voucher} restaurants={approvedRestaurants} onClose={() => setModal(null)} onSaved={refresh} /> : null}
    </div>
  );
}
