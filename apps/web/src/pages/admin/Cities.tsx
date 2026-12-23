import { useState } from 'react';
import { MapPin, Pencil, Plus, RefreshCw } from 'lucide-react';
import { errorMessage, get, patch, post } from '../../lib/api';
import { centsToDollarsInput, dollarsToCents, money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminCity } from '../../lib/types';
import { Badge, Button, ErrorState, Input, Modal, Skeleton, Toggle, cx } from '../../components/ui';

type Zone = AdminCity['zones'][number];

function CityModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', slug: '', currency: 'USD', centerLat: '', centerLng: '', isActive: false });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    if (form.name.trim().length < 2) return setError('Enter the city name.');
    if (!/^[a-z0-9-]{2,60}$/.test(form.slug.trim())) return setError('Slug must be lowercase letters, numbers or dashes (e.g. victoria-falls).');
    const lat = Number(form.centerLat);
    const lng = Number(form.centerLng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return setError('Enter valid centre coordinates (latitude and longitude).');
    if (form.currency.trim().length !== 3) return setError('Currency must be a 3-letter code like USD.');
    setSaving(true);
    try {
      await post('/admin/cities', { name: form.name.trim(), slug: form.slug.trim(), currency: form.currency.trim().toUpperCase(), centerLat: lat, centerLng: lng, isActive: form.isActive });
      toast.success(`${form.name.trim()} added`, form.isActive ? 'Customers can now browse it.' : 'It is inactive until you switch it on and add delivery zones.');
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
      title="Add a city"
      description="Launch Zimbabwe Super App in a new Zimbabwean city. Keep it inactive while you onboard restaurants and configure delivery zones."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} icon={Plus}>
            Add city
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="City name" required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Bulawayo" maxLength={80} />
          <Input label="Slug" required value={form.slug} onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') }))} placeholder="e.g. bulawayo" maxLength={60} hint="Used in URLs and API filters." />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Currency" required value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value.toUpperCase().slice(0, 3) }))} maxLength={3} />
          <Input label="Centre latitude" required value={form.centerLat} onChange={(e) => setForm((f) => ({ ...f, centerLat: e.target.value }))} placeholder="-20.1325" inputMode="decimal" />
          <Input label="Centre longitude" required value={form.centerLng} onChange={(e) => setForm((f) => ({ ...f, centerLng: e.target.value }))} placeholder="28.6265" inputMode="decimal" />
        </div>
        <Toggle checked={form.isActive} onChange={(v) => setForm((f) => ({ ...f, isActive: v }))} label="Open this city to customers" description="Only switch on once restaurants and zones are ready." />
        {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{error}</p> : null}
      </div>
    </Modal>
  );
}

function ZoneModal({ cityId, zone, onClose, onSaved }: { cityId: string; zone: Zone | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const toast = useToast();
  const [name, setName] = useState(zone?.name || '');
  const [baseFee, setBaseFee] = useState(zone ? centsToDollarsInput(zone.baseFeeCents) : '1.50');
  const [perKm, setPerKm] = useState(zone ? centsToDollarsInput(zone.perKmCents) : '0.40');
  const [minFee, setMinFee] = useState(zone ? centsToDollarsInput(zone.minFeeCents) : '1.50');
  const [maxDistance, setMaxDistance] = useState(zone ? String(zone.maxDistanceKm) : '10');
  const [surge, setSurge] = useState(zone ? String(zone.surgeMultiplier) : '1');
  const [isActive, setIsActive] = useState(zone?.isActive ?? true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    if (name.trim().length < 2) return setError('Give the zone a name, e.g. “Harare North”.');
    const maxDist = Number(maxDistance);
    if (!Number.isFinite(maxDist) || maxDist < 0.5 || maxDist > 100) return setError('Max distance must be between 0.5 and 100 km.');
    const surgeVal = Number(surge);
    if (!Number.isFinite(surgeVal) || surgeVal < 1 || surgeVal > 5) return setError('Surge multiplier must be between 1 and 5.');
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        baseFeeCents: dollarsToCents(baseFee),
        perKmCents: dollarsToCents(perKm),
        minFeeCents: dollarsToCents(minFee),
        maxDistanceKm: maxDist,
        surgeMultiplier: surgeVal,
        isActive,
      };
      if (zone) await patch(`/admin/zones/${zone.id}`, payload);
      else await post(`/admin/cities/${cityId}/zones`, payload);
      toast.success(zone ? 'Delivery zone updated' : 'Delivery zone added', 'New quotes use these fees immediately.');
      await onSaved();
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const sample = Math.round(dollarsToCents(baseFee) + dollarsToCents(perKm) * 4);

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={zone ? `Edit zone · ${zone.name}` : 'Add a delivery zone'}
      description="Zones price delivery by distance: fee = base fee + per-km rate × distance, never below the minimum fee, multiplied by surge at peak times."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            {zone ? 'Save zone' : 'Add zone'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Zone name" required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Harare North (Borrowdale, Mount Pleasant)" maxLength={80} />
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Base fee" prefix="$" inputMode="decimal" value={baseFee} onChange={(e) => setBaseFee(e.target.value)} />
          <Input label="Per km" prefix="$" inputMode="decimal" value={perKm} onChange={(e) => setPerKm(e.target.value)} />
          <Input label="Minimum fee" prefix="$" inputMode="decimal" value={minFee} onChange={(e) => setMinFee(e.target.value)} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Max distance (km)" type="number" min={0.5} max={100} step={0.5} value={maxDistance} onChange={(e) => setMaxDistance(e.target.value)} />
          <Input label="Surge multiplier" type="number" min={1} max={5} step={0.05} value={surge} onChange={(e) => setSurge(e.target.value)} hint="1 = no surge." />
          <div className="flex items-end pb-2">
            <Toggle checked={isActive} onChange={setIsActive} label="Zone active" />
          </div>
        </div>
        <p className="rounded-2xl bg-cream-100 px-3.5 py-2.5 text-[12.5px] leading-snug text-ink-soft">
          Example: a 4 km delivery in this zone costs <span className="font-extrabold text-forest-900">{money(Math.max(dollarsToCents(minFee), sample))}</span> before surge. Restaurants beyond the max distance won’t deliver to this zone.
        </p>
        {error ? <p className="rounded-xl bg-red-50 px-3 py-2 text-[12.5px] font-semibold text-red-700">{error}</p> : null}
      </div>
    </Modal>
  );
}

export default function AdminCitiesPage() {
  const toast = useToast();
  const listReq = useAsync(() => get<{ cities: AdminCity[] }>('/admin/cities'), []);
  const [cityModal, setCityModal] = useState(false);
  const [zoneModal, setZoneModal] = useState<{ cityId: string; zone: Zone | null } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const cities = listReq.data?.cities || [];

  async function refresh() {
    await listReq.silentRefetch();
  }

  async function toggleCity(city: AdminCity) {
    setBusyId(city.id);
    try {
      await patch(`/admin/cities/${city.id}`, { isActive: !city.isActive });
      toast.success(city.isActive ? `${city.name} deactivated` : `${city.name} is live`, city.isActive ? 'Customers can no longer browse this city.' : 'Customers in this city can now order.');
      await refresh();
    } catch (err) {
      toast.error('Could not update the city', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleZone(zone: Zone) {
    setBusyId(zone.id);
    try {
      await patch(`/admin/zones/${zone.id}`, { isActive: !zone.isActive });
      toast.success(zone.isActive ? `${zone.name} paused` : `${zone.name} active`);
      await refresh();
    } catch (err) {
      toast.error('Could not update the zone', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Cities &amp; delivery zones</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Control where Zimbabwe Super App operates and how delivery fees are calculated in each zone.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void refresh()} loading={listReq.loading && !!listReq.data}>
            Refresh
          </Button>
          <Button size="sm" icon={Plus} onClick={() => setCityModal(true)}>
            Add city
          </Button>
        </div>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="space-y-4">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-56 w-full rounded-3xl" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {cities.map((city) => (
            <section key={city.id} className={cx('card overflow-hidden', !city.isActive && 'bg-white/70')}>
              <header className="flex flex-wrap items-center justify-between gap-3 border-b border-forest-900/[0.06] px-4 py-3.5 sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className={cx('grid h-11 w-11 shrink-0 place-items-center rounded-2xl', city.isActive ? 'bg-forest-800 text-maize-300' : 'bg-stone-200 text-stone-500')}>
                    <MapPin className="h-5 w-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[16px] font-extrabold text-forest-900">
                      {city.name}
                      <Badge tone={city.isActive ? 'green' : 'gray'} dot>
                        {city.isActive ? 'Live' : 'Inactive'}
                      </Badge>
                    </p>
                    <p className="text-[12px] text-ink-mute">
                      slug: {city.slug} · {city.country} · {city.currency} · centre {city.centerLat.toFixed(3)}, {city.centerLng.toFixed(3)} · {city.zones.length} zone{city.zones.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="secondary" size="sm" icon={Plus} onClick={() => setZoneModal({ cityId: city.id, zone: null })}>
                    Add zone
                  </Button>
                  <Button variant={city.isActive ? 'ghost' : 'primary'} size="sm" onClick={() => void toggleCity(city)} loading={busyId === city.id}>
                    {city.isActive ? 'Deactivate city' : 'Activate city'}
                  </Button>
                </div>
              </header>

              {city.zones.length === 0 ? (
                <div className="px-4 py-8 text-center sm:px-5">
                  <p className="text-sm font-semibold text-ink-soft">No delivery zones yet in {city.name}.</p>
                  <p className="mx-auto mt-1 max-w-md text-[12.5px] text-ink-mute">Add at least one zone so restaurants in this city can quote delivery fees. Zones are priced by distance from the restaurant.</p>
                  <Button variant="soft" size="sm" icon={Plus} className="mt-3" onClick={() => setZoneModal({ cityId: city.id, zone: null })}>
                    Add first zone
                  </Button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-[13px]">
                    <thead>
                      <tr className="border-b border-forest-900/[0.06] text-[11px] font-bold uppercase tracking-wider text-ink-mute">
                        <th className="px-5 py-2.5 font-bold">Zone</th>
                        <th className="px-3 py-2.5 text-right font-bold">Base fee</th>
                        <th className="px-3 py-2.5 text-right font-bold">Per km</th>
                        <th className="px-3 py-2.5 text-right font-bold">Min fee</th>
                        <th className="px-3 py-2.5 text-right font-bold">Max km</th>
                        <th className="px-3 py-2.5 text-right font-bold">Surge</th>
                        <th className="px-3 py-2.5 text-center font-bold">Active</th>
                        <th className="px-5 py-2.5 text-right font-bold">Edit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-forest-900/[0.05]">
                      {city.zones.map((z) => (
                        <tr key={z.id} className={cx(!z.isActive && 'bg-stone-50/70 text-ink-mute')}>
                          <td className="px-5 py-3 font-bold text-forest-900">
                            {z.name}
                            {!z.isActive ? <Badge tone="gray" className="ml-2">Paused</Badge> : null}
                          </td>
                          <td className="px-3 py-3 text-right tabular-nums">{money(z.baseFeeCents)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{money(z.perKmCents)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{money(z.minFeeCents)}</td>
                          <td className="px-3 py-3 text-right tabular-nums">{z.maxDistanceKm} km</td>
                          <td className="px-3 py-3 text-right tabular-nums">{z.surgeMultiplier}×</td>
                          <td className="px-3 py-3 text-center">
                            <button
                              type="button"
                              role="switch"
                              aria-checked={z.isActive}
                              aria-label={`Toggle ${z.name}`}
                              disabled={busyId === z.id}
                              onClick={() => void toggleZone(z)}
                              className={cx('relative inline-flex h-6 w-11 items-center rounded-full transition-colors disabled:opacity-50', z.isActive ? 'bg-forest-700' : 'bg-forest-900/15')}
                            >
                              <span className={cx('inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform', z.isActive ? 'translate-x-6' : 'translate-x-1')} />
                            </button>
                          </td>
                          <td className="px-5 py-3 text-right">
                            <button type="button" onClick={() => setZoneModal({ cityId: city.id, zone: z })} className="grid h-8 w-8 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06] hover:text-forest-900" aria-label={`Edit ${z.name}`}>
                              <Pencil className="h-4 w-4" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </div>
      )}

      {cityModal ? <CityModal onClose={() => setCityModal(false)} onSaved={refresh} /> : null}
      {zoneModal ? <ZoneModal cityId={zoneModal.cityId} zone={zoneModal.zone} onClose={() => setZoneModal(null)} onSaved={refresh} /> : null}
    </div>
  );
}
