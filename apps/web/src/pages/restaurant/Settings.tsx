import { useMemo, useState } from 'react';
import { Banknote, Building2, Clock, Info, Save, ShieldCheck, Smartphone, Trash2, UserPlus, Users, Wallet } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../../lib/api';
import { centsToDollarsInput, DAYS, dollarsToCents, formatDate, formatDateTime, money, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { PayoutInfo, RestaurantPayouts, RestaurantProfile, StaffMember } from '../../lib/types';
import { ImageUpload } from '../../components/ImageUpload';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Input, Modal, Select, Skeleton, Textarea, Toggle, cx } from '../../components/ui';
import { useRestaurantPortal } from './RestaurantPortal';

type PayoutMethod = 'ecocash' | 'innbucks' | 'bank';
type DayHoursDraft = { open: string; close: string; closed: boolean };

const DAY_KEYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;

function buildHours(profile: RestaurantProfile): Record<string, DayHoursDraft> {
  const out: Record<string, DayHoursDraft> = {};
  for (const key of DAY_KEYS) {
    const h = profile.openingHours?.[key];
    out[key] = {
      open: h?.open || '09:00',
      close: h?.close || '21:00',
      closed: Boolean(h?.closed) || !h,
    };
  }
  return out;
}

function payoutTone(status: string): string {
  if (status === 'paid' || status === 'completed') return 'green';
  if (status === 'pending' || status === 'processing') return 'amber';
  if (status === 'failed') return 'red';
  return 'gray';
}

export default function RestaurantSettings() {
  const { restaurant, refresh } = useRestaurantPortal();
  const toast = useToast();
  const isOwner = restaurant.staffRole !== 'staff' && restaurant.staffRole !== 'manager';

  /* ---------- Kitchen profile ---------- */
  const [profile, setProfile] = useState({
    description: restaurant.description,
    phone: restaurant.phone,
    email: restaurant.email,
    prepTimeMinutes: String(restaurant.prepTimeMinutes),
    minOrder: centsToDollarsInput(restaurant.minOrderCents),
    deliveryRadiusKm: String(restaurant.deliveryRadiusKm),
    logoUrl: restaurant.logoUrl,
    coverUrl: restaurant.coverUrl,
  });
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  function setP<K extends keyof typeof profile>(key: K, value: (typeof profile)[K]) {
    setProfile((p) => ({ ...p, [key]: value }));
    setProfileErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  }

  async function saveProfile() {
    const errors: Record<string, string> = {};
    if (profile.phone.trim().length < 9) errors.phone = 'Enter a valid Zimbabwean phone number.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(profile.email.trim())) errors.email = 'Enter a valid email address.';
    const prep = Number(profile.prepTimeMinutes);
    if (!Number.isFinite(prep) || prep < 5 || prep > 180) errors.prepTimeMinutes = 'Use 5–180 minutes.';
    const radius = Number(profile.deliveryRadiusKm);
    if (!Number.isFinite(radius) || radius < 1 || radius > 30) errors.deliveryRadiusKm = 'Use 1–30 km.';
    const minOrderCents = dollarsToCents(profile.minOrder || '0');
    if (minOrderCents > 500000) errors.minOrder = 'Minimum order cannot exceed $5,000.';
    setProfileErrors(errors);
    if (Object.keys(errors).length > 0) {
      toast.error('Check the highlighted fields', 'A few profile details need fixing.');
      return;
    }
    setSavingProfile(true);
    try {
      await patch('/restaurant/me', {
        description: profile.description.trim(),
        phone: profile.phone.trim(),
        email: profile.email.trim(),
        prepTimeMinutes: Math.round(prep),
        minOrderCents,
        deliveryRadiusKm: radius,
        logoUrl: profile.logoUrl,
        coverUrl: profile.coverUrl,
      });
      toast.success('Kitchen profile saved', 'Your storefront now shows the updated details.');
      await refresh();
    } catch (err) {
      toast.error('Could not save your profile', errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  /* ---------- Opening hours ---------- */
  const [hours, setHours] = useState<Record<string, DayHoursDraft>>(() => buildHours(restaurant));
  const [savingHours, setSavingHours] = useState(false);

  function setDay(key: string, patchValue: Partial<DayHoursDraft>) {
    setHours((h) => ({ ...h, [key]: { ...h[key], ...patchValue } }));
  }

  function applyMondayToAll() {
    setHours((h) => {
      const mon = h.mon;
      const next: Record<string, DayHoursDraft> = {};
      for (const key of DAY_KEYS) next[key] = { ...mon };
      return next;
    });
    toast.info('Monday’s hours copied to every day', 'Adjust the days that differ, then save.');
  }

  async function saveHours() {
    const payload: Record<string, { open?: string; close?: string; closed?: boolean }> = {};
    for (const key of DAY_KEYS) {
      const d = hours[key];
      if (d.closed) {
        payload[key] = { closed: true };
      } else {
        if (!d.open || !d.close) {
          toast.error('Incomplete hours', `Add opening and closing times for ${titleCase(key)}, or mark it closed.`);
          return;
        }
        payload[key] = { open: d.open, close: d.close };
      }
    }
    setSavingHours(true);
    try {
      await patch('/restaurant/me', { openingHours: payload });
      toast.success('Opening hours updated', 'Customers will see your new schedule right away.');
      await refresh();
    } catch (err) {
      toast.error('Could not save opening hours', errorMessage(err));
    } finally {
      setSavingHours(false);
    }
  }

  /* ---------- Storefront open / closed ---------- */
  const [togglingOpen, setTogglingOpen] = useState(false);

  async function setOpen(next: boolean) {
    setTogglingOpen(true);
    try {
      await patch('/restaurant/me', { isOpenOverride: next });
      toast.success(next ? 'You are open for orders' : 'You are marked closed', next ? 'Your kitchen is now visible as open to customers.' : 'Customers cannot place new orders until you reopen.');
      await refresh();
    } catch (err) {
      toast.error('Could not update your status', errorMessage(err));
    } finally {
      setTogglingOpen(false);
    }
  }

  async function followHours() {
    setTogglingOpen(true);
    try {
      await patch('/restaurant/me', { isOpenOverride: null });
      toast.success('Following opening hours', 'Your storefront now opens and closes automatically on schedule.');
      await refresh();
    } catch (err) {
      toast.error('Could not update your status', errorMessage(err));
    } finally {
      setTogglingOpen(false);
    }
  }

  /* ---------- Payout method ---------- */
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>((restaurant.payoutMethod as PayoutMethod) || 'ecocash');
  const [payoutFields, setPayoutFields] = useState({ number: '', bankName: '', accountName: '', accountNumber: '', branch: '' });
  const [savingPayout, setSavingPayout] = useState(false);

  async function savePayout() {
    const details: Record<string, string> =
      payoutMethod === 'bank'
        ? { bankName: payoutFields.bankName.trim(), accountName: payoutFields.accountName.trim(), accountNumber: payoutFields.accountNumber.trim(), branch: payoutFields.branch.trim() }
        : { number: payoutFields.number.trim() };
    if (Object.values(details).some((v) => !v)) {
      toast.error('Missing payout details', payoutMethod === 'bank' ? 'Fill in the bank name, account name, account number and branch.' : 'Enter the mobile money number for payouts.');
      return;
    }
    setSavingPayout(true);
    try {
      await patch('/restaurant/me', { payoutMethod, payoutDetails: details });
      toast.success('Payout details saved', 'New details are encrypted and used for your next settlement.');
      setPayoutFields({ number: '', bankName: '', accountName: '', accountNumber: '', branch: '' });
      await refresh();
    } catch (err) {
      toast.error('Could not save payout details', errorMessage(err));
    } finally {
      setSavingPayout(false);
    }
  }

  /* ---------- Payouts & history ---------- */
  const payoutsReq = useAsync(() => get<RestaurantPayouts>('/restaurant/payouts'), []);

  /* ---------- Staff ---------- */
  const staffReq = useAsync(() => get<{ staff: StaffMember[] }>('/restaurant/staff'), [], { enabled: isOwner });
  const staff = useMemo(() => staffReq.data?.staff || [], [staffReq.data]);
  const [staffModal, setStaffModal] = useState(false);
  const [staffDraft, setStaffDraft] = useState({ fullName: '', email: '', phone: '', password: '', role: 'staff' as 'staff' | 'manager' });
  const [staffErrors, setStaffErrors] = useState<Record<string, string>>({});
  const [savingStaff, setSavingStaff] = useState(false);
  const [removingStaff, setRemovingStaff] = useState<StaffMember | null>(null);
  const [removingBusy, setRemovingBusy] = useState(false);

  function openStaffModal() {
    setStaffDraft({ fullName: '', email: '', phone: '', password: '', role: 'staff' });
    setStaffErrors({});
    setStaffModal(true);
  }

  async function createStaff() {
    const errors: Record<string, string> = {};
    if (staffDraft.fullName.trim().length < 2) errors.fullName = 'Enter their full name.';
    if (!staffDraft.email.trim() && !staffDraft.phone.trim()) errors.contact = 'Add an email or phone number so they can sign in.';
    if (staffDraft.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(staffDraft.email.trim())) errors.email = 'Enter a valid email address.';
    if (staffDraft.password.length < 8 || !/[A-Za-z]/.test(staffDraft.password) || !/\d/.test(staffDraft.password)) errors.password = 'At least 8 characters, including a letter and a number.';
    setStaffErrors(errors);
    if (Object.keys(errors).length > 0) return;
    setSavingStaff(true);
    try {
      await post('/restaurant/staff', {
        fullName: staffDraft.fullName.trim(),
        email: staffDraft.email.trim() || undefined,
        phone: staffDraft.phone.trim() || undefined,
        password: staffDraft.password,
        role: staffDraft.role,
      });
      toast.success(`${staffDraft.fullName.trim()} can now sign in`, 'Share their email or phone and the password you set. They should change it after signing in.');
      setStaffModal(false);
      await staffReq.silentRefetch();
    } catch (err) {
      toast.error('Could not create the staff account', errorMessage(err));
    } finally {
      setSavingStaff(false);
    }
  }

  async function removeStaff() {
    if (!removingStaff) return;
    setRemovingBusy(true);
    try {
      await del(`/restaurant/staff/${removingStaff.id}`);
      toast.success(`${removingStaff.fullName} removed`, 'They can no longer access your partner dashboard.');
      setRemovingStaff(null);
      await staffReq.silentRefetch();
    } catch (err) {
      toast.error('Could not remove the staff member', errorMessage(err));
    } finally {
      setRemovingBusy(false);
    }
  }

  const payouts = payoutsReq.data;
  const override = restaurant.isOpenOverride;

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow">Manage</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Settings &amp; payouts</h1>
        <p className="mt-1.5 text-sm text-ink-soft">Storefront details, opening hours, where your money is paid and who can access this dashboard.</p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        {/* Kitchen profile */}
        <section className="card p-5 lg:col-span-2">
          <h2 className="text-[16px] font-extrabold text-forest-900">Kitchen profile</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">Shown on your Zimbabwe Super App storefront and used to calculate delivery estimates.</p>

          <div className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <ImageUpload label="Logo" hint="square" value={profile.logoUrl} onChange={(url) => setP('logoUrl', url)} aspect="square" kind="logo" compact />
              <ImageUpload label="Cover photo" hint="wide banner" value={profile.coverUrl} onChange={(url) => setP('coverUrl', url)} aspect="banner" kind="cover" compact={false} />
            </div>

            <Textarea label="Description" rows={3} value={profile.description} onChange={(e) => setP('description', e.target.value)} maxLength={600} placeholder="Tell customers what makes your kitchen special…" hint="Up to 600 characters. Mention signature dishes and what you’re known for." />

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Restaurant phone" required value={profile.phone} onChange={(e) => setP('phone', e.target.value)} error={profileErrors.phone} inputMode="tel" placeholder="0771 234 567" hint="Riders and customers call this number." />
              <Input label="Restaurant email" required type="email" value={profile.email} onChange={(e) => setP('email', e.target.value)} error={profileErrors.email} placeholder="orders@yourkitchen.co.zw" />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <Input label="Default prep time" type="number" min={5} max={180} value={profile.prepTimeMinutes} onChange={(e) => setP('prepTimeMinutes', e.target.value)} error={profileErrors.prepTimeMinutes} suffix={<span className="text-xs font-semibold text-ink-mute">min</span>} hint="Suggested when accepting orders." />
              <Input label="Minimum order" prefix="$" inputMode="decimal" value={profile.minOrder} onChange={(e) => setP('minOrder', e.target.value)} error={profileErrors.minOrder} hint="Food subtotal needed to check out." />
              <Input label="Delivery radius" type="number" min={1} max={30} step={0.5} value={profile.deliveryRadiusKm} onChange={(e) => setP('deliveryRadiusKm', e.target.value)} error={profileErrors.deliveryRadiusKm} suffix={<span className="text-xs font-semibold text-ink-mute">km</span>} hint="How far you’ll deliver." />
            </div>

            <div className="flex justify-end">
              <Button onClick={() => void saveProfile()} loading={savingProfile} icon={Save}>
                Save profile
              </Button>
            </div>
          </div>
        </section>

        {/* Storefront status */}
        <div className="space-y-4">
          <section className="card overflow-hidden">
            <div className={cx('px-5 py-4', restaurant.isOpen ? 'bg-forest-800 text-cream-50' : 'bg-stone-200 text-forest-900')}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-bold uppercase tracking-wider opacity-70">Storefront status</p>
                <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold', restaurant.isOpen ? 'bg-maize-400 text-forest-950' : 'bg-white/70 text-forest-900')}>
                  <span className={cx('h-1.5 w-1.5 rounded-full', restaurant.isOpen ? 'bg-forest-900' : 'bg-stone-500')} />
                  {restaurant.isOpen ? 'Open now' : 'Closed'}
                </span>
              </div>
              <p className="mt-2 font-display text-2xl font-semibold">{restaurant.isOpen ? 'Receiving orders' : 'Not taking orders'}</p>
              <p className={cx('mt-1 text-[12.5px] leading-snug', restaurant.isOpen ? 'text-cream-200/80' : 'text-ink-soft')}>
                {override === null
                  ? 'Your storefront follows your weekly opening hours automatically.'
                  : override === true
                    ? 'You have manually forced your storefront open, ignoring opening hours.'
                    : 'You have manually closed your storefront, ignoring opening hours.'}
              </p>
            </div>
            <div className="space-y-3 px-5 py-4">
              <Toggle
                checked={restaurant.isOpen}
                onChange={(next) => void setOpen(next)}
                disabled={togglingOpen}
                label="Accepting orders now"
                description="Switch off to pause new orders during a rush or stock-take."
              />
              {override !== null ? (
                <Button variant="soft" size="sm" icon={Clock} onClick={() => void followHours()} loading={togglingOpen} full>
                  Follow opening hours instead
                </Button>
              ) : (
                <p className="flex items-start gap-1.5 rounded-xl bg-cream-100 px-3 py-2 text-[12px] leading-snug text-ink-soft">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" />
                  Using manual overrides temporarily disables your schedule until you switch back.
                </p>
              )}
            </div>
          </section>

          <section className="card p-5">
            <h3 className="flex items-center gap-1.5 text-[15px] font-extrabold text-forest-900">
              <ShieldCheck className="h-[18px] w-[18px] text-forest-600" /> Commission &amp; terms
            </h3>
            <dl className="mt-3 space-y-2.5 text-[13px]">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Zimbabwe Super App commission</dt>
                <dd className="font-extrabold text-forest-900">{Math.round(restaurant.commissionRate * 1000) / 10}% of food subtotal</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Approved on</dt>
                <dd className="font-bold text-forest-900">{restaurant.approvedAt ? formatDate(restaurant.approvedAt) : '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Featured placement</dt>
                <dd>{restaurant.isFeatured ? <Badge tone="maize">Featured</Badge> : <span className="font-semibold text-ink-mute">Not featured</span>}</dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-ink-soft">Business registration</dt>
                <dd className="font-bold text-forest-900">{restaurant.businessRegistration || '—'}</dd>
              </div>
            </dl>
            <p className="mt-3 rounded-xl bg-cream-100 px-3 py-2 text-[12px] leading-snug text-ink-soft">
              Commission applies to the food subtotal only — never to delivery fees. Orders keep the commission rate that was active when they were placed. Talk to your account manager to adjust your rate.
            </p>
          </section>
        </div>
      </div>

      {/* Opening hours */}
      <section className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-[16px] font-extrabold text-forest-900">
              <Clock className="h-[18px] w-[18px] text-forest-600" /> Opening hours
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-mute">Harare time (CAT). Overnight windows like 18:00–02:00 work too.</p>
          </div>
          <Button variant="soft" size="sm" onClick={applyMondayToAll}>
            Apply Monday to all days
          </Button>
        </div>

        <div className="mt-4 space-y-2">
          {DAYS.map((d) => {
            const h = hours[d.key];
            return (
              <div key={d.key} className={cx('flex flex-wrap items-center gap-2.5 rounded-2xl px-3 py-2.5 transition', h.closed ? 'bg-stone-100/80' : 'bg-cream-100')}>
                <span className={cx('w-[92px] shrink-0 text-sm font-extrabold', h.closed ? 'text-ink-mute' : 'text-forest-900')}>{d.label}</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    value={h.open}
                    disabled={h.closed}
                    onChange={(e) => setDay(d.key, { open: e.target.value })}
                    aria-label={`${d.label} opening time`}
                    className="input-base h-10 w-[118px] px-3 py-0 text-[13.5px] font-bold disabled:opacity-40"
                  />
                  <span className="text-ink-mute">–</span>
                  <input
                    type="time"
                    value={h.close}
                    disabled={h.closed}
                    onChange={(e) => setDay(d.key, { close: e.target.value })}
                    aria-label={`${d.label} closing time`}
                    className="input-base h-10 w-[118px] px-3 py-0 text-[13.5px] font-bold disabled:opacity-40"
                  />
                </div>
                <label className={cx('ml-auto inline-flex cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-[12.5px] font-bold transition', h.closed ? 'bg-forest-800 text-cream-50' : 'text-ink-soft hover:bg-white/70')}>
                  <input type="checkbox" checked={h.closed} onChange={(e) => setDay(d.key, { closed: e.target.checked })} className="h-4 w-4 accent-forest-700" />
                  Closed all day
                </label>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex justify-end">
          <Button onClick={() => void saveHours()} loading={savingHours} icon={Save}>
            Save opening hours
          </Button>
        </div>
      </section>

      {/* Payout method + payouts */}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="flex items-center gap-1.5 text-[16px] font-extrabold text-forest-900">
            <Wallet className="h-[18px] w-[18px] text-forest-600" /> Payout method
          </h2>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">
            Where Zimbabwe Super App sends your earnings.{' '}
            {restaurant.payoutDetailsSaved ? (
              <span className="font-bold text-forest-700">
                Current: {payoutMethodLabel(restaurant.payoutMethod)} · details on file (encrypted)
              </span>
            ) : (
              <span className="font-bold text-clay-700">No payout details saved yet.</span>
            )}
          </p>

          <div className="mt-4 space-y-4">
            <div>
              <p className="label-base">Payout channel</p>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { value: 'ecocash', label: 'EcoCash', icon: Smartphone },
                    { value: 'innbucks', label: 'InnBucks', icon: Smartphone },
                    { value: 'bank', label: 'Bank transfer', icon: Building2 },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPayoutMethod(opt.value)}
                    className={cx(
                      'flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-[12.5px] font-bold transition',
                      payoutMethod === opt.value ? 'border-forest-700 bg-forest-50 text-forest-900 shadow-soft' : 'border-forest-900/10 bg-white text-ink-soft hover:border-forest-900/25',
                    )}
                  >
                    <opt.icon className={cx('h-5 w-5', payoutMethod === opt.value ? 'text-forest-700' : 'text-ink-mute')} />
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {payoutMethod === 'bank' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Bank name" value={payoutFields.bankName} onChange={(e) => setPayoutFields((f) => ({ ...f, bankName: e.target.value }))} placeholder="e.g. CBZ Bank" />
                <Input label="Branch" value={payoutFields.branch} onChange={(e) => setPayoutFields((f) => ({ ...f, branch: e.target.value }))} placeholder="e.g. Avondale" />
                <Input label="Account name" value={payoutFields.accountName} onChange={(e) => setPayoutFields((f) => ({ ...f, accountName: e.target.value }))} placeholder="Registered business or owner name" />
                <Input label="Account number" value={payoutFields.accountNumber} onChange={(e) => setPayoutFields((f) => ({ ...f, accountNumber: e.target.value }))} inputMode="numeric" placeholder="01234567890" />
              </div>
            ) : (
              <Input
                label={payoutMethod === 'ecocash' ? 'EcoCash number' : 'InnBucks number'}
                value={payoutFields.number}
                onChange={(e) => setPayoutFields((f) => ({ ...f, number: e.target.value }))}
                inputMode="tel"
                placeholder="0771 234 567"
                hint="Use the number registered to the EcoCash / InnBucks wallet in the business name."
              />
            )}

            <Alert tone="info">
              Payout details are encrypted at rest and never shown on your public storefront. For security, we don’t display saved account numbers back in full — re-enter them whenever you change channels.
            </Alert>

            <div className="flex justify-end">
              <Button onClick={() => void savePayout()} loading={savingPayout} icon={Save}>
                Save payout details
              </Button>
            </div>
          </div>
        </section>

        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-1.5 text-[16px] font-extrabold text-forest-900">
              <Banknote className="h-[18px] w-[18px] text-forest-600" /> Payouts
            </h2>
            {payouts ? (
              <Badge tone={payouts.pendingCents > 0 ? 'amber' : 'green'} dot>
                {payouts.pendingCents > 0 ? `${money(payouts.pendingCents)} pending` : 'All settled'}
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink-mute">Zimbabwe Super App operations settles pending balances to your payout method, usually weekly. Your net payout is food subtotal minus commission.</p>

          {payoutsReq.error && !payouts ? (
            <ErrorState className="mt-4" message={payoutsReq.error} onRetry={() => void payoutsReq.refetch()} />
          ) : !payouts ? (
            <div className="mt-4 space-y-3">
              <Skeleton className="h-20 w-full rounded-2xl" />
              <Skeleton className="h-24 w-full rounded-2xl" />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between gap-3 rounded-2xl bg-forest-800 px-4 py-3.5 text-cream-50">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-cream-200/60">Pending balance</p>
                  <p className="mt-1 font-display text-3xl font-semibold text-maize-300">{money(payouts.pendingCents)}</p>
                </div>
                <p className="max-w-[150px] text-right text-[12px] leading-snug text-cream-200/75">{payouts.pendingEntries.length} delivered order{payouts.pendingEntries.length === 1 ? '' : 's'} awaiting settlement</p>
              </div>

              {payouts.pendingEntries.length > 0 ? (
                <div>
                  <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Pending orders</p>
                  <ul className="mt-2 max-h-52 divide-y divide-forest-900/[0.06] overflow-y-auto rounded-2xl border border-forest-900/[0.07] bg-white">
                    {payouts.pendingEntries.map((e) => (
                      <li key={e.id} className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[13px]">
                        <div className="min-w-0">
                          <p className="truncate font-bold text-forest-900">#{e.orderNumber}</p>
                          <p className="text-[12px] text-ink-mute">{formatDate(e.createdAt)}</p>
                        </div>
                        <span className="shrink-0 font-extrabold tabular-nums text-forest-800">+{money(e.amountCents)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <div>
                <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Payout history</p>
                {payouts.payouts.length === 0 ? (
                  <p className="mt-2 rounded-2xl border border-dashed border-forest-900/15 px-4 py-5 text-center text-[12.5px] text-ink-mute">No payouts have been sent yet. Your first settlement will appear here once processed.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-forest-900/[0.06] rounded-2xl border border-forest-900/[0.07] bg-white">
                    {payouts.payouts.map((p: PayoutInfo) => (
                      <li key={p.id} className="flex items-center justify-between gap-3 px-3.5 py-3 text-[13px]">
                        <div className="min-w-0">
                          <p className="font-extrabold text-forest-900">{money(p.amountCents)}</p>
                          <p className="text-[12px] text-ink-mute">
                            {p.paidAt ? `Paid ${formatDateTime(p.paidAt)}` : `Created ${formatDate(p.createdAt)}`}
                            {p.reference ? ` · ref ${p.reference}` : ''}
                          </p>
                          {p.notes ? <p className="mt-0.5 text-[12px] text-ink-soft">{p.notes}</p> : null}
                        </div>
                        <Badge tone={payoutTone(p.status)} dot>
                          {titleCase(p.status)}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Staff */}
      {isOwner ? (
        <section className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-1.5 text-[16px] font-extrabold text-forest-900">
                <Users className="h-[18px] w-[18px] text-forest-600" /> Staff accounts
              </h2>
              <p className="mt-0.5 text-[12.5px] text-ink-mute">Give your kitchen team their own sign-in to manage incoming orders and the menu. They cannot change payouts or staff.</p>
            </div>
            <Button variant="secondary" size="sm" icon={UserPlus} onClick={openStaffModal}>
              Add staff member
            </Button>
          </div>

          {staffReq.error && !staffReq.data ? (
            <ErrorState className="mt-4" message={staffReq.error} onRetry={() => void staffReq.refetch()} />
          ) : staffReq.loading && !staffReq.data ? (
            <div className="mt-4 space-y-2">
              <Skeleton className="h-14 w-full rounded-2xl" />
              <Skeleton className="h-14 w-full rounded-2xl" />
            </div>
          ) : staff.length === 0 ? (
            <EmptyState className="mt-4" icon={Users} title="No staff accounts yet" description="Add a manager or kitchen staff member so orders get accepted even when you’re away from the phone." />
          ) : (
            <ul className="mt-4 divide-y divide-forest-900/[0.06] rounded-2xl border border-forest-900/[0.07] bg-white">
              {staff.map((s) => {
                const isOwnerRow = s.role === 'owner';
                return (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-full text-[13px] font-extrabold', isOwnerRow ? 'bg-forest-800 text-maize-300' : 'bg-forest-50 text-forest-800')}>{s.fullName.slice(0, 1).toUpperCase()}</span>
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-1.5 text-sm font-extrabold text-forest-900">
                          <span className="truncate">{s.fullName}</span>
                          <Badge tone={isOwnerRow ? 'dark' : s.role === 'manager' ? 'clay' : 'blue'}>{isOwnerRow ? 'Owner' : s.role === 'manager' ? 'Manager' : 'Kitchen staff'}</Badge>
                          {s.status !== 'active' ? <Badge tone="red">{titleCase(s.status)}</Badge> : null}
                        </p>
                        <p className="truncate text-[12px] text-ink-mute">{[s.email, s.phone].filter(Boolean).join(' · ') || '—'}</p>
                      </div>
                    </div>
                    {!isOwnerRow ? (
                      <Button variant="ghost" size="sm" icon={Trash2} onClick={() => setRemovingStaff(s)}>
                        Remove
                      </Button>
                    ) : (
                      <span className="text-[12px] font-semibold text-ink-mute">Full access</span>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : (
        <Alert tone="info" title="Signed in as a team member">
          You can manage orders, the menu and see insights. Only the restaurant owner can change payout details or staff accounts.
        </Alert>
      )}

      {/* Add staff modal */}
      <Modal
        open={staffModal}
        onClose={() => (savingStaff ? undefined : setStaffModal(false))}
        title="Add a staff member"
        description="They sign in at the normal login page with the email or phone and password you set here."
        footer={
          <>
            <Button variant="secondary" onClick={() => setStaffModal(false)} disabled={savingStaff}>
              Cancel
            </Button>
            <Button onClick={() => void createStaff()} loading={savingStaff} icon={UserPlus}>
              Create account
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input label="Full name" required value={staffDraft.fullName} onChange={(e) => setStaffDraft((d) => ({ ...d, fullName: e.target.value }))} error={staffErrors.fullName} placeholder="e.g. Rudo Moyo" maxLength={80} />
          <Select label="Role" value={staffDraft.role} onChange={(e) => setStaffDraft((d) => ({ ...d, role: e.target.value as 'staff' | 'manager' }))} hint="Managers and staff can do everything except payouts and staff management.">
            <option value="staff">Kitchen staff — orders &amp; menu</option>
            <option value="manager">Manager — orders, menu, insights &amp; settings</option>
          </Select>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Email" type="email" value={staffDraft.email} onChange={(e) => setStaffDraft((d) => ({ ...d, email: e.target.value }))} error={staffErrors.email || (staffErrors.contact ? ' ' : null)} placeholder="rudo@yourkitchen.co.zw" />
            <Input label="Phone" value={staffDraft.phone} onChange={(e) => setStaffDraft((d) => ({ ...d, phone: e.target.value }))} inputMode="tel" placeholder="0771 234 567" />
          </div>
          {staffErrors.contact ? <p className="-mt-2 text-[12.5px] font-medium text-red-600">{staffErrors.contact}</p> : null}
          <Input
            label="Temporary password"
            required
            type="text"
            value={staffDraft.password}
            onChange={(e) => setStaffDraft((d) => ({ ...d, password: e.target.value }))}
            error={staffErrors.password}
            hint="At least 8 characters with a letter and a number. Share it privately."
            autoComplete="new-password"
            placeholder="e.g. Kitchen2026!"
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={!!removingStaff}
        title={removingStaff ? `Remove ${removingStaff.fullName}?` : 'Remove staff member'}
        message="They will be signed out and lose access to your partner dashboard immediately."
        confirmLabel="Remove access"
        tone="danger"
        loading={removingBusy}
        onConfirm={() => void removeStaff()}
        onCancel={() => setRemovingStaff(null)}
      />
    </div>
  );
}

function payoutMethodLabel(method: string | null): string {
  if (method === 'ecocash') return 'EcoCash';
  if (method === 'innbucks') return 'InnBucks';
  if (method === 'bank') return 'Bank transfer';
  return 'Not set';
}
