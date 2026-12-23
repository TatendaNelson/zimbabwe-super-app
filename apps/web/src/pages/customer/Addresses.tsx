import { useState } from 'react';
import { Check, MapPin, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../../lib/api';
import { useAppConfig } from '../../lib/config';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { Address } from '../../lib/types';
import LazyMap from '../../components/LazyMap';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Input, Modal, Skeleton, Textarea, cx } from '../../components/ui';

const HARARE_CENTER: [number, number] = [-17.8252, 31.0335];

interface FormState {
  label: string;
  suburb: string;
  street: string;
  landmark: string;
  instructions: string;
  lat: number;
  lng: number;
  isDefault: boolean;
}

const EMPTY: FormState = { label: 'Home', suburb: '', street: '', landmark: '', instructions: '', lat: HARARE_CENTER[0], lng: HARARE_CENTER[1], isDefault: false };

export default function AddressesPage() {
  const toast = useToast();
  const { cities } = useAppConfig();
  const harareId = cities.find((c) => c.slug === 'harare')?.id || 'city-harare';
  const listReq = useAsync(() => get<{ addresses: Address[] }>('/me/addresses'), []);
  const addresses = listReq.data?.addresses || [];

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Address | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Address | null>(null);
  const [deleting, setDeleting] = useState(false);

  function openAdd() {
    setEditing(null);
    setForm(EMPTY);
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(a: Address) {
    setEditing(a);
    setForm({ label: a.label, suburb: a.suburb, street: a.street, landmark: a.landmark || '', instructions: a.instructions || '', lat: a.lat, lng: a.lng, isDefault: a.isDefault });
    setFormError(null);
    setModalOpen(true);
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (form.suburb.trim().length < 2) return setFormError('Enter your suburb, e.g. Avondale.');
    if (form.street.trim().length < 2) return setFormError('Enter your street or building name.');
    setSaving(true);
    try {
      const payload = {
        label: form.label.trim() || 'Home',
        cityId: editing?.cityId || harareId,
        suburb: form.suburb.trim(),
        street: form.street.trim(),
        landmark: form.landmark.trim() || null,
        instructions: form.instructions.trim() || null,
        lat: form.lat,
        lng: form.lng,
        isDefault: form.isDefault,
      };
      if (editing) await patch(`/me/addresses/${editing.id}`, payload);
      else await post('/me/addresses', payload);
      toast.success(editing ? 'Address updated' : 'Address added', 'Your rider will see these details at delivery.');
      setModalOpen(false);
      await listReq.refetch();
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  async function makeDefault(a: Address) {
    try {
      await patch(`/me/addresses/${a.id}`, { isDefault: true });
      toast.success(`${a.label} is now your default address`);
      await listReq.refetch();
    } catch (err) {
      toast.error('Could not update default address', errorMessage(err));
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await del(`/me/addresses/${deleteTarget.id}`);
      toast.success('Address removed');
      setDeleteTarget(null);
      await listReq.refetch();
    } catch (err) {
      toast.error('Could not remove address', errorMessage(err));
    } finally {
      setDeleting(false);
    }
  }

  function locate() {
    if (!navigator.geolocation) {
      setFormError('Location is not available in this browser. Tap the map to drop your pin instead.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setForm((f) => ({ ...f, lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) }));
        setLocating(false);
      },
      () => {
        setLocating(false);
        setFormError('Could not read your location. Tap the map to drop your pin instead.');
      },
      { enableHighAccuracy: true, timeout: 9000 },
    );
  }

  return (
    <div className="container-x max-w-4xl py-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Where we deliver</p>
          <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Delivery addresses</h1>
          <p className="mt-2 max-w-xl text-sm text-ink-soft">Add your suburb, street and nearest landmark so riders find you fast — even when street names are tricky.</p>
        </div>
        <Button icon={Plus} onClick={openAdd}>Add address</Button>
      </div>

      <div className="mt-6 space-y-3">
        {listReq.loading && !listReq.data ? (
          Array.from({ length: 2 }).map((_, i) => <Skeleton key={i} className="h-28 w-full rounded-3xl" />)
        ) : listReq.error ? (
          <ErrorState message={listReq.error} onRetry={listReq.refetch} />
        ) : addresses.length === 0 ? (
          <EmptyState
            icon={MapPin}
            title="No saved addresses"
            description="Save your home, work or a friend's place — you can pick it in one tap at checkout."
            action={<Button icon={Plus} onClick={openAdd}>Add your first address</Button>}
          />
        ) : (
          addresses.map((a) => (
            <div key={a.id} className={cx('card flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5', a.isDefault && 'ring-1 ring-forest-700/25')}>
              <span className={cx('grid h-12 w-12 shrink-0 place-items-center rounded-2xl', a.isDefault ? 'bg-forest-800 text-maize-300' : 'bg-forest-50 text-forest-700')}>
                <MapPin className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-extrabold text-forest-900">{a.label}</h3>
                  {a.isDefault ? <Badge tone="green">Default</Badge> : null}
                </div>
                <p className="mt-0.5 text-sm font-semibold text-ink-soft">{a.street}, {a.suburb}{a.cityName ? `, ${a.cityName}` : ''}</p>
                {a.landmark ? <p className="mt-0.5 text-[12.5px] font-semibold text-clay-700">Landmark: {a.landmark}</p> : null}
                {a.instructions ? <p className="mt-0.5 text-[12.5px] text-ink-mute">Rider note: {a.instructions}</p> : null}
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                {!a.isDefault ? (
                  <Button variant="secondary" size="sm" icon={Star} onClick={() => void makeDefault(a)}>Make default</Button>
                ) : (
                  <span className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-forest-50 px-3 text-[13px] font-bold text-forest-800"><Check className="h-4 w-4" /> Default</span>
                )}
                <Button variant="ghost" size="sm" icon={Pencil} onClick={() => openEdit(a)}>Edit</Button>
                <Button variant="ghost" size="sm" icon={Trash2} onClick={() => setDeleteTarget(a)} aria-label={`Delete ${a.label}`} />
              </div>
            </div>
          ))
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit delivery address' : 'Add a delivery address'}
        description="Tap the map to drop your pin, or use your current location."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setModalOpen(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" form="address-page-form" loading={saving}>{editing ? 'Save changes' : 'Save address'}</Button>
          </>
        }
      >
        <form id="address-page-form" onSubmit={save} className="space-y-4">
          {formError ? <Alert tone="error">{formError}</Alert> : null}
          <div>
            <p className="label-base">Label</p>
            <div className="flex gap-2">
              {['Home', 'Work', 'Other'].map((l) => (
                <button key={l} type="button" onClick={() => setForm((f) => ({ ...f, label: l }))} className={cx('chip', form.label === l && 'chip-active')}>{l}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Suburb" value={form.suburb} onChange={(e) => setForm((f) => ({ ...f, suburb: e.target.value }))} placeholder="e.g. Avondale" required />
            <Input label="Street / building" value={form.street} onChange={(e) => setForm((f) => ({ ...f, street: e.target.value }))} placeholder="e.g. 12 King George Road" required />
          </div>
          <Input label="Nearest landmark" value={form.landmark} onChange={(e) => setForm((f) => ({ ...f, landmark: e.target.value }))} placeholder="e.g. Opposite Avondale Shops" hint="Riders rely on landmarks — it speeds up every delivery." />
          <Textarea label="Directions for the rider (optional)" value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} placeholder="e.g. Blue gate, ring the bell twice." rows={2} />
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="label-base mb-0">Pin your exact spot</p>
              <Button variant="secondary" size="sm" icon={MapPin} loading={locating} onClick={locate}>Use my location</Button>
            </div>
            <LazyMap
              className="h-56 w-full overflow-hidden rounded-2xl border border-forest-900/10"
              markers={[{ id: 'pin', lat: form.lat, lng: form.lng, kind: 'home', label: form.label || 'Drop-off point' }]}
              fit={false}
              zoom={13}
              onClick={(lat, lng) => setForm((f) => ({ ...f, lat, lng }))}
            />
            <p className="mt-1.5 text-[12px] text-ink-mute">Tap the map to move the pin. {form.lat.toFixed(4)}, {form.lng.toFixed(4)}</p>
          </div>
          <label className="flex cursor-pointer items-center gap-2.5 text-sm font-semibold text-forest-900">
            <input type="checkbox" checked={form.isDefault} onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))} className="h-4 w-4 accent-forest-800" />
            Use as my default delivery address
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove this address?"
        message={deleteTarget ? `${deleteTarget.label} — ${deleteTarget.street}, ${deleteTarget.suburb} will be removed from your saved addresses.` : ''}
        confirmLabel="Remove address"
        tone="danger"
        loading={deleting}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
