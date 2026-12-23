import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  ExternalLink,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Sparkles,
  Tags,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { del, errorMessage, get, patch, post } from '../../lib/api';
import { centsToDollarsInput, dollarsToCents, money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { MenuCategoryAdmin, MenuItem } from '../../lib/types';
import { ImageUpload } from '../../components/ImageUpload';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Input, Modal, Select, Skeleton, Textarea, Toggle, cx } from '../../components/ui';
import { useRestaurantPortal } from './RestaurantPortal';

/* ----------------------------- Draft helpers ----------------------------- */

let keySeq = 0;
const nextKey = () => `k${++keySeq}`;

interface OptionDraft {
  key: string;
  name: string;
  price: string;
}

interface GroupDraft {
  key: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: OptionDraft[];
}

interface ItemDraft {
  categoryId: string;
  name: string;
  description: string;
  price: string;
  originalPrice: string;
  imageUrl: string | null;
  isAvailable: boolean;
  isPopular: boolean;
  isMealDeal: boolean;
  tags: string;
  prepTimeMinutes: string;
  sortOrder: string;
  optionGroups: GroupDraft[];
}

function toDraft(item: MenuItem | null, categoryId: string): ItemDraft {
  if (!item) {
    return {
      categoryId,
      name: '',
      description: '',
      price: '',
      originalPrice: '',
      imageUrl: null,
      isAvailable: true,
      isPopular: false,
      isMealDeal: false,
      tags: '',
      prepTimeMinutes: '15',
      sortOrder: '0',
      optionGroups: [],
    };
  }
  return {
    categoryId: item.categoryId,
    name: item.name,
    description: item.description,
    price: centsToDollarsInput(item.priceCents),
    originalPrice: item.originalPriceCents !== null ? centsToDollarsInput(item.originalPriceCents) : '',
    imageUrl: item.imageUrl,
    isAvailable: item.isAvailable,
    isPopular: item.isPopular,
    isMealDeal: item.isMealDeal,
    tags: item.tags.join(', '),
    prepTimeMinutes: String(item.prepTimeMinutes),
    sortOrder: String((item as MenuItem & { sortOrder?: number }).sortOrder ?? 0),
    optionGroups: item.optionGroups.map((g) => ({
      key: nextKey(),
      name: g.name,
      required: g.required,
      minSelect: g.minSelect,
      maxSelect: g.maxSelect,
      options: g.options.map((o) => ({ key: nextKey(), name: o.name, price: o.priceDeltaCents ? centsToDollarsInput(o.priceDeltaCents) : '' })),
    })),
  };
}

/* ----------------------------- Item editor ----------------------------- */

function ItemEditor({
  item,
  categories,
  defaultCategoryId,
  onClose,
  onSaved,
}: {
  item: MenuItem | null;
  categories: MenuCategoryAdmin[];
  defaultCategoryId: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState<ItemDraft>(() => toDraft(item, defaultCategoryId));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof ItemDraft>(key: K, value: ItemDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };

  const updateGroup = (groupKey: string, updater: (g: GroupDraft) => GroupDraft) => {
    setDraft((d) => ({ ...d, optionGroups: d.optionGroups.map((g) => (g.key === groupKey ? updater(g) : g)) }));
  };

  const addGroup = () => {
    setDraft((d) => ({
      ...d,
      optionGroups: [...d.optionGroups, { key: nextKey(), name: '', required: false, minSelect: 0, maxSelect: 1, options: [{ key: nextKey(), name: '', price: '' }] }],
    }));
  };

  const removeGroup = (groupKey: string) => {
    setDraft((d) => ({ ...d, optionGroups: d.optionGroups.filter((g) => g.key !== groupKey) }));
  };

  const addOption = (groupKey: string) => {
    updateGroup(groupKey, (g) => ({ ...g, options: [...g.options, { key: nextKey(), name: '', price: '' }] }));
  };

  const removeOption = (groupKey: string, optionKey: string) => {
    updateGroup(groupKey, (g) => ({ ...g, options: g.options.filter((o) => o.key !== optionKey) }));
  };

  const updateOption = (groupKey: string, optionKey: string, patchValue: Partial<OptionDraft>) => {
    updateGroup(groupKey, (g) => ({ ...g, options: g.options.map((o) => (o.key === optionKey ? { ...o, ...patchValue } : o)) }));
  };

  function validate(): Record<string, string> {
    const e: Record<string, string> = {};
    if (!draft.categoryId) e.categoryId = 'Choose a menu category.';
    if (draft.name.trim().length < 1) e.name = 'Give this dish a name.';
    const price = dollarsToCents(draft.price);
    if (!draft.price.trim()) e.price = 'Enter a price in USD.';
    else if (price <= 0) e.price = 'Price must be greater than $0.00.';
    if (draft.originalPrice.trim()) {
      const original = dollarsToCents(draft.originalPrice);
      if (original <= price) e.originalPrice = 'The original price must be higher than the deal price.';
    }
    const prep = Number(draft.prepTimeMinutes);
    if (!Number.isFinite(prep) || prep < 1 || prep > 180) e.prepTimeMinutes = 'Use 1–180 minutes.';
    draft.optionGroups.forEach((g, gi) => {
      if (!g.name.trim()) e[`group-${gi}-name`] = 'Name this option group (e.g. Choose your side).';
      if (g.maxSelect < 1) e[`group-${gi}-max`] = 'Allow at least 1 choice.';
      if (g.options.length === 0) e[`group-${gi}-options`] = 'Add at least one option.';
      g.options.forEach((o, oi) => {
        if (!o.name.trim()) e[`group-${gi}-opt-${oi}`] = 'Option needs a name.';
      });
    });
    return e;
  }

  async function save() {
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length > 0) {
      toast.error('Check the highlighted fields', 'A few details need fixing before saving.');
      return;
    }
    const priceCents = dollarsToCents(draft.price);
    const payload = {
      categoryId: draft.categoryId,
      name: draft.name.trim(),
      description: draft.description.trim(),
      priceCents,
      originalPriceCents: draft.originalPrice.trim() ? dollarsToCents(draft.originalPrice) : null,
      imageUrl: draft.imageUrl || null,
      isAvailable: draft.isAvailable,
      isPopular: draft.isPopular,
      isMealDeal: draft.isMealDeal,
      tags: draft.tags
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean)
        .slice(0, 8),
      prepTimeMinutes: Math.round(Number(draft.prepTimeMinutes) || 15),
      sortOrder: Math.max(0, Math.round(Number(draft.sortOrder) || 0)),
      optionGroups: draft.optionGroups.map((g) => ({
        name: g.name.trim(),
        required: g.required,
        minSelect: g.required ? Math.max(1, Math.min(g.minSelect, Math.max(1, g.maxSelect))) : Math.min(g.minSelect, Math.max(1, g.maxSelect)),
        maxSelect: Math.max(1, g.maxSelect),
        options: g.options.map((o) => ({ name: o.name.trim(), priceDeltaCents: dollarsToCents(o.price || '0') })),
      })),
    };
    setSaving(true);
    try {
      if (item) await patch(`/restaurant/items/${item.id}`, payload);
      else await post('/restaurant/items', payload);
      toast.success(item ? `${payload.name} updated` : `${payload.name} added to your menu`, item ? 'Changes are live on your storefront.' : 'Customers can order it as soon as your kitchen is open.');
      await onSaved();
      onClose();
    } catch (err) {
      toast.error('Could not save the item', errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={item ? `Edit ${item.name}` : 'Add a menu item'}
      description="Photos, prices, availability and customisation options all appear on your storefront instantly."
      size="xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} icon={item ? Pencil : Plus}>
            {item ? 'Save changes' : 'Add item'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Dish name" required value={draft.name} onChange={(e) => set('name', e.target.value)} error={errors.name} placeholder="e.g. Beef Stew & Sadza" maxLength={100} />
          <Select label="Category" required value={draft.categoryId} onChange={(e) => set('categoryId', e.target.value)} error={errors.categoryId}>
            <option value="">Choose a category…</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </div>

        <Textarea label="Description" rows={2} value={draft.description} onChange={(e) => set('description', e.target.value)} maxLength={600} placeholder="Slow-cooked beef in rich gravy with freshly steamed sadza and greens." hint="Short, appetising and specific — mention key ingredients and portion size." />

        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Price (USD)" required prefix="$" inputMode="decimal" value={draft.price} onChange={(e) => set('price', e.target.value)} error={errors.price} placeholder="8.50" />
          <Input
            label="Original price (optional)"
            prefix="$"
            inputMode="decimal"
            value={draft.originalPrice}
            onChange={(e) => set('originalPrice', e.target.value)}
            error={errors.originalPrice}
            placeholder="10.00"
            hint="Set a higher price to show a strike-through deal."
          />
          <Input label="Prep time (min)" type="number" min={1} max={180} value={draft.prepTimeMinutes} onChange={(e) => set('prepTimeMinutes', e.target.value)} error={errors.prepTimeMinutes} suffix={<span className="text-xs font-semibold text-ink-mute">min</span>} />
        </div>

        <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
          <div className="space-y-4">
            <Input label="Tags" value={draft.tags} onChange={(e) => set('tags', e.target.value)} placeholder="spicy, vegetarian, bestseller" hint="Comma-separated, up to 8 tags. Used for search and filters." />
            <div className="grid gap-3 rounded-2xl bg-cream-100 p-4 sm:grid-cols-3">
              <Toggle checked={draft.isAvailable} onChange={(v) => set('isAvailable', v)} label="Available" description="Customers can order it now" />
              <Toggle checked={draft.isPopular} onChange={(v) => set('isPopular', v)} label="Popular" description="Show a popular badge" />
              <Toggle checked={draft.isMealDeal} onChange={(v) => set('isMealDeal', v)} label="Meal deal" description="Appears in Deals" />
            </div>
          </div>
          <ImageUpload label="Photo" value={draft.imageUrl} onChange={(url) => set('imageUrl', url)} aspect="wide" kind="menu" compact={false} />
        </div>

        {/* Option groups */}
        <section className="rounded-2xl border border-forest-900/[0.08] bg-white/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-1.5 text-sm font-extrabold text-forest-900">
                <Layers className="h-4 w-4 text-forest-600" /> Customisation options
              </h4>
              <p className="mt-0.5 text-[12.5px] text-ink-mute">Let customers pick a size, side, drink or extras. Optional.</p>
            </div>
            <Button variant="soft" size="sm" icon={Plus} onClick={addGroup}>
              Add option group
            </Button>
          </div>

          {draft.optionGroups.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-forest-900/15 px-3 py-4 text-center text-[12.5px] text-ink-mute">
              No options yet. Example: a “Choose your side” group with Sadza, Chips or Rice.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {draft.optionGroups.map((g, gi) => (
                <div key={g.key} className="rounded-2xl bg-cream-100 p-3">
                  <div className="flex flex-wrap items-start gap-2">
                    <div className="min-w-[180px] flex-1">
                      <Input value={g.name} onChange={(e) => updateGroup(g.key, (x) => ({ ...x, name: e.target.value }))} placeholder="Group name, e.g. Choose your side" error={errors[`group-${gi}-name`]} maxLength={60} />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="flex h-11 cursor-pointer items-center gap-2 rounded-2xl bg-white px-3 text-[12.5px] font-bold text-forest-900 ring-1 ring-forest-900/10">
                        <input
                          type="checkbox"
                          checked={g.required}
                          onChange={(e) =>
                            updateGroup(g.key, (x) => ({
                              ...x,
                              required: e.target.checked,
                              minSelect: e.target.checked ? Math.max(1, x.minSelect) : 0,
                            }))
                          }
                          className="h-4 w-4 accent-forest-700"
                        />
                        Required
                      </label>
                      <label className="flex h-11 items-center gap-1.5 rounded-2xl bg-white px-2.5 text-[12.5px] font-bold text-forest-900 ring-1 ring-forest-900/10">
                        Min
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={g.minSelect}
                          onChange={(e) => updateGroup(g.key, (x) => ({ ...x, minSelect: Math.max(0, Math.min(10, Number(e.target.value) || 0)) }))}
                          className="w-12 rounded-lg border border-forest-900/10 px-1.5 py-1 text-center font-bold"
                        />
                      </label>
                      <label className="flex h-11 items-center gap-1.5 rounded-2xl bg-white px-2.5 text-[12.5px] font-bold text-forest-900 ring-1 ring-forest-900/10">
                        Max
                        <input
                          type="number"
                          min={1}
                          max={10}
                          value={g.maxSelect}
                          onChange={(e) => updateGroup(g.key, (x) => ({ ...x, maxSelect: Math.max(1, Math.min(10, Number(e.target.value) || 1)) }))}
                          className="w-12 rounded-lg border border-forest-900/10 px-1.5 py-1 text-center font-bold"
                        />
                      </label>
                      <button type="button" onClick={() => removeGroup(g.key)} className="grid h-10 w-10 place-items-center rounded-full text-ink-mute transition hover:bg-red-50 hover:text-red-600" aria-label="Remove option group">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                  {errors[`group-${gi}-max`] ? <p className="mt-1 text-[12px] font-medium text-red-600">{errors[`group-${gi}-max`]}</p> : null}
                  {g.required && g.minSelect < 1 ? <p className="mt-1 text-[12px] font-medium text-amber-700">Required groups must allow at least 1 selection — we’ll use 1 when saving.</p> : null}

                  <div className="mt-2.5 space-y-1.5">
                    {g.options.map((o, oi) => (
                      <div key={o.key} className="flex items-start gap-2">
                        <input
                          value={o.name}
                          onChange={(e) => updateOption(g.key, o.key, { name: e.target.value })}
                          placeholder="Option name, e.g. Chips"
                          maxLength={60}
                          className={cx('input-base h-10 flex-1 py-2 text-[13.5px]', errors[`group-${gi}-opt-${oi}`] && 'border-red-400')}
                        />
                        <div className="relative w-28 shrink-0">
                          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[13px] font-semibold text-ink-mute">+$</span>
                          <input
                            value={o.price}
                            onChange={(e) => updateOption(g.key, o.key, { price: e.target.value })}
                            placeholder="0.00"
                            inputMode="decimal"
                            className="input-base h-10 py-2 pl-8 text-[13.5px]"
                            aria-label="Extra price"
                          />
                        </div>
                        <button type="button" onClick={() => removeOption(g.key, o.key)} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-ink-mute transition hover:bg-red-50 hover:text-red-600" aria-label="Remove option">
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                  {errors[`group-${gi}-options`] ? <p className="mt-1 text-[12px] font-medium text-red-600">{errors[`group-${gi}-options`]}</p> : null}
                  <button type="button" onClick={() => addOption(g.key)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] font-bold text-forest-700 transition hover:bg-forest-50">
                    <Plus className="h-3.5 w-3.5" /> Add option
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Display order" type="number" min={0} value={draft.sortOrder} onChange={(e) => set('sortOrder', e.target.value)} hint="Lower numbers appear first inside the category." />
          <div className="flex items-end">
            <p className="rounded-xl bg-cream-100 px-3 py-2 text-[12.5px] leading-snug text-ink-soft">
              <Clock className="mr-1 inline h-3.5 w-3.5 -translate-y-px" />
              Customers see “{draft.prepTimeMinutes || '15'} min” prep on this item. Keep it realistic so riders arrive on time.
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/* ----------------------------- Category modal ----------------------------- */

function CategoryModal({
  category,
  nextSortOrder,
  onClose,
  onSaved,
}: {
  category: MenuCategoryAdmin | null;
  nextSortOrder: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const toast = useToast();
  const [name, setName] = useState(category?.name || '');
  const [sortOrder, setSortOrder] = useState(String(category?.sortOrder ?? nextSortOrder));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (name.trim().length < 1) {
      setError('Enter a category name.');
      return;
    }
    setSaving(true);
    try {
      const payload = { name: name.trim(), sortOrder: Math.max(0, Math.round(Number(sortOrder) || 0)) };
      if (category) await patch(`/restaurant/categories/${category.id}`, payload);
      else await post('/restaurant/categories', payload);
      toast.success(category ? 'Category updated' : `“${payload.name}” added`, category ? undefined : 'Now add dishes to it.');
      await onSaved();
      onClose();
    } catch (err) {
      toast.error('Could not save the category', errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={() => (saving ? undefined : onClose())}
      title={category ? 'Edit category' : 'New menu category'}
      description="Categories group dishes on your storefront, e.g. Mains, Braai, Drinks, Desserts."
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving}>
            {category ? 'Save' : 'Add category'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input label="Category name" required value={name} onChange={(e) => { setName(e.target.value); setError(null); }} error={error} placeholder="e.g. Mains" maxLength={60} autoFocus />
        <Input label="Display order" type="number" min={0} value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} hint="Lower numbers appear first on the storefront." />
      </div>
    </Modal>
  );
}

/* ----------------------------- Page ----------------------------- */

export default function RestaurantMenu() {
  const { restaurant } = useRestaurantPortal();
  const toast = useToast();
  const menuReq = useAsync(() => get<{ categories: MenuCategoryAdmin[] }>('/restaurant/menu'), []);
  const categories = useMemo(() => menuReq.data?.categories || [], [menuReq.data]);

  const [editor, setEditor] = useState<{ item: MenuItem | null; categoryId: string; seed: number } | null>(null);
  const [catModal, setCatModal] = useState<{ category: MenuCategoryAdmin | null } | null>(null);
  const [deletingItem, setDeletingItem] = useState<MenuItem | null>(null);
  const [deletingCategory, setDeletingCategory] = useState<MenuCategoryAdmin | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const stats = useMemo(() => {
    const items = categories.flatMap((c) => c.items);
    return {
      categories: categories.length,
      items: items.length,
      unavailable: items.filter((i) => !i.isAvailable).length,
      deals: items.filter((i) => i.isMealDeal || i.originalPriceCents !== null).length,
    };
  }, [categories]);

  const refresh = async () => {
    await menuReq.silentRefetch();
  };

  async function toggleCategoryActive(cat: MenuCategoryAdmin) {
    setBusyId(cat.id);
    try {
      await patch(`/restaurant/categories/${cat.id}`, { isActive: !cat.isActive });
      toast.success(cat.isActive ? `“${cat.name}” hidden` : `“${cat.name}” is visible`, cat.isActive ? 'Customers will no longer see this category.' : 'Customers can browse it again.');
      await refresh();
    } catch (err) {
      toast.error('Could not update the category', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function toggleItemAvailable(item: MenuItem) {
    setBusyId(item.id);
    try {
      await patch(`/restaurant/items/${item.id}`, { isAvailable: !item.isAvailable });
      toast.success(item.isAvailable ? `${item.name} marked sold out` : `${item.name} is available again`);
      await refresh();
    } catch (err) {
      toast.error('Could not update availability', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteItem() {
    if (!deletingItem) return;
    setConfirmBusy(true);
    try {
      await del(`/restaurant/items/${deletingItem.id}`);
      toast.success(`${deletingItem.name} deleted`);
      setDeletingItem(null);
      await refresh();
    } catch (err) {
      toast.error('Could not delete the item', errorMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  async function confirmDeleteCategory() {
    if (!deletingCategory) return;
    setConfirmBusy(true);
    try {
      await del(`/restaurant/categories/${deletingCategory.id}`);
      toast.success(`“${deletingCategory.name}” deleted`);
      setDeletingCategory(null);
      await refresh();
    } catch (err) {
      toast.error('Could not delete the category', errorMessage(err));
    } finally {
      setConfirmBusy(false);
    }
  }

  const firstCategoryId = categories[0]?.id || '';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Storefront</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Menu &amp; deals</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Update prices, flip items off when they sell out, and build meal deals in seconds.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/restaurant/${restaurant.slug}`} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-2xl bg-white px-3.5 text-[13px] font-bold text-forest-900 ring-1 ring-forest-900/10 transition hover:bg-cream-50">
            <ExternalLink className="h-4 w-4" /> View storefront
          </Link>
          <Button variant="secondary" icon={FolderPlus} onClick={() => setCatModal({ category: null })}>
            New category
          </Button>
          <Button icon={Plus} onClick={() => setEditor({ item: null, categoryId: firstCategoryId, seed: Date.now() })} disabled={categories.length === 0}>
            Add item
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: 'Categories', value: stats.categories },
          { label: 'Dishes & drinks', value: stats.items },
          { label: 'Sold out', value: stats.unavailable, tone: stats.unavailable > 0 ? 'text-clay-600' : '' },
          { label: 'Deals live', value: stats.deals, tone: stats.deals > 0 ? 'text-forest-700' : '' },
        ].map((s) => (
          <div key={s.label} className="card-flat px-4 py-3">
            <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">{s.label}</p>
            <p className={cx('mt-1 font-display text-2xl font-semibold leading-none text-forest-900', s.tone)}>{s.value}</p>
          </div>
        ))}
      </div>

      {categories.length === 0 && !menuReq.loading && !menuReq.error ? (
        <Alert tone="info" title="Start with a category">
          A menu needs at least one category before you can add dishes. Good starters: <strong>Mains</strong>, <strong>Braai &amp; grills</strong>, <strong>Sides</strong>, <strong>Drinks</strong>.
        </Alert>
      ) : null}

      {menuReq.error && !menuReq.data ? (
        <ErrorState message={menuReq.error} onRetry={() => void menuReq.refetch()} />
      ) : menuReq.loading && !menuReq.data ? (
        <div className="space-y-4">
          {[0, 1].map((i) => (
            <div key={i} className="card p-5">
              <Skeleton className="h-6 w-40" />
              <div className="mt-4 space-y-3">
                <Skeleton className="h-16 w-full rounded-2xl" />
                <Skeleton className="h-16 w-full rounded-2xl" />
                <Skeleton className="h-16 w-full rounded-2xl" />
              </div>
            </div>
          ))}
        </div>
      ) : categories.length === 0 ? (
        <EmptyState
          icon={UtensilsCrossed}
          title="Your menu is empty"
          description="Create your first category, then add dishes with photos, prices and options. Your storefront updates the moment you save."
          action={
            <Button icon={FolderPlus} onClick={() => setCatModal({ category: null })}>
              Create first category
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          {categories.map((cat) => (
            <section key={cat.id} className={cx('card overflow-hidden', !cat.isActive && 'opacity-80')}>
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-forest-900/[0.06] bg-white/70 px-4 py-3 sm:px-5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <h2 className="truncate text-[16px] font-extrabold text-forest-900">{cat.name}</h2>
                  <Badge tone="gray">{cat.items.length} {cat.items.length === 1 ? 'item' : 'items'}</Badge>
                  {!cat.isActive ? <Badge tone="amber">Hidden</Badge> : null}
                </div>
                <div className="flex items-center gap-1">
                  <Button variant="ghost" size="sm" icon={Plus} onClick={() => setEditor({ item: null, categoryId: cat.id, seed: Date.now() })}>
                    Add item
                  </Button>
                  <button type="button" onClick={() => setCatModal({ category: cat })} className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06] hover:text-forest-900" aria-label={`Edit ${cat.name}`} title="Edit category">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void toggleCategoryActive(cat)}
                    disabled={busyId === cat.id}
                    className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06] hover:text-forest-900 disabled:opacity-50"
                    aria-label={cat.isActive ? `Hide ${cat.name}` : `Show ${cat.name}`}
                    title={cat.isActive ? 'Hide category from customers' : 'Show category to customers'}
                  >
                    {cat.isActive ? <span className="text-[11px] font-extrabold">ON</span> : <span className="text-[11px] font-extrabold">OFF</span>}
                  </button>
                  <button type="button" onClick={() => setDeletingCategory(cat)} className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${cat.name}`} title="Delete category">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </header>

              {cat.items.length === 0 ? (
                <div className="px-4 py-8 text-center sm:px-5">
                  <p className="text-sm font-semibold text-ink-soft">No items in {cat.name} yet.</p>
                  <Button variant="soft" size="sm" icon={Plus} className="mt-3" onClick={() => setEditor({ item: null, categoryId: cat.id, seed: Date.now() })}>
                    Add the first item
                  </Button>
                </div>
              ) : (
                <ul className="divide-y divide-forest-900/[0.05]">
                  {cat.items.map((item) => (
                    <li key={item.id} className={cx('flex flex-wrap items-start gap-3 px-4 py-3.5 sm:flex-nowrap sm:px-5', !item.isAvailable && 'bg-stone-50/70')}>
                      <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-cream-200 ring-1 ring-forest-900/[0.06]">
                        {item.imageUrl ? (
                          <img src={item.imageUrl} alt={item.name} loading="lazy" className={cx('h-full w-full object-cover', !item.isAvailable && 'grayscale')} />
                        ) : (
                          <span className="grid h-full w-full place-items-center text-forest-900/25">
                            <UtensilsCrossed className="h-6 w-6" />
                          </span>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <h3 className={cx('text-[14.5px] font-extrabold leading-tight text-forest-900', !item.isAvailable && 'text-ink-mute line-through')}>{item.name}</h3>
                          {!item.isAvailable ? <Badge tone="gray">Sold out</Badge> : null}
                          {item.isPopular ? (
                            <Badge tone="maize">
                              <Sparkles className="h-3 w-3" /> Popular
                            </Badge>
                          ) : null}
                          {item.isMealDeal ? (
                            <Badge tone="clay">
                              <Tags className="h-3 w-3" /> Meal deal
                            </Badge>
                          ) : null}
                          {item.optionGroups.length > 0 ? (
                            <Badge tone="blue">
                              <Layers className="h-3 w-3" /> {item.optionGroups.length} {item.optionGroups.length === 1 ? 'option group' : 'option groups'}
                            </Badge>
                          ) : null}
                        </div>
                        {item.description ? <p className="mt-1 line-clamp-2 max-w-xl text-[12.5px] leading-snug text-ink-soft">{item.description}</p> : null}
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
                          <span className="font-extrabold tabular-nums text-forest-900">{money(item.priceCents)}</span>
                          {item.originalPriceCents !== null ? <span className="font-semibold tabular-nums text-ink-mute line-through">{money(item.originalPriceCents)}</span> : null}
                          <span className="inline-flex items-center gap-1 text-[12px] font-medium text-ink-mute">
                            <Clock className="h-3.5 w-3.5" /> {item.prepTimeMinutes} min
                          </span>
                          {item.tags.length > 0 ? <span className="text-[12px] text-ink-mute">{item.tags.join(' · ')}</span> : null}
                        </div>
                      </div>

                      <div className="flex w-full shrink-0 items-center justify-end gap-1.5 sm:w-auto">
                        <div className="mr-1 flex items-center gap-2">
                          <span className={cx('text-[11.5px] font-bold', item.isAvailable ? 'text-forest-700' : 'text-ink-mute')}>{item.isAvailable ? 'Available' : 'Sold out'}</span>
                          <Toggle checked={item.isAvailable} onChange={() => void toggleItemAvailable(item)} disabled={busyId === item.id} />
                        </div>
                        <button type="button" onClick={() => setEditor({ item, categoryId: item.categoryId, seed: Date.now() })} className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-forest-900/[0.06] hover:text-forest-900" aria-label={`Edit ${item.name}`} title="Edit item">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => setDeletingItem(item)} className="grid h-9 w-9 place-items-center rounded-full text-ink-mute transition hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${item.name}`} title="Delete item">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      {editor ? (
        <ItemEditor
          key={editor.seed}
          item={editor.item}
          categories={categories}
          defaultCategoryId={editor.categoryId}
          onClose={() => setEditor(null)}
          onSaved={refresh}
        />
      ) : null}

      {catModal ? (
        <CategoryModal
          category={catModal.category}
          nextSortOrder={categories.length}
          onClose={() => setCatModal(null)}
          onSaved={refresh}
        />
      ) : null}

      <ConfirmDialog
        open={!!deletingItem}
        title={deletingItem ? `Delete “${deletingItem.name}”?` : 'Delete item'}
        message="This removes the dish from your menu permanently. Past orders keep their record."
        confirmLabel="Delete item"
        tone="danger"
        loading={confirmBusy}
        onConfirm={() => void confirmDeleteItem()}
        onCancel={() => setDeletingItem(null)}
      />

      <ConfirmDialog
        open={!!deletingCategory}
        title={deletingCategory ? `Delete “${deletingCategory.name}”?` : 'Delete category'}
        message={
          deletingCategory && deletingCategory.items.length > 0
            ? `This category still has ${deletingCategory.items.length} item${deletingCategory.items.length === 1 ? '' : 's'}. Move or delete them first, then delete the category.`
            : 'This removes the empty category from your storefront.'
        }
        confirmLabel="Delete category"
        tone="danger"
        loading={confirmBusy}
        onConfirm={() => void confirmDeleteCategory()}
        onCancel={() => setDeletingCategory(null)}
      />
    </div>
  );
}
