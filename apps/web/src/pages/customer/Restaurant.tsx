import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { ArrowLeft, BadgePercent, Bike, Check, ChevronRight, Clock, Heart, Info, MapPin, Minus, Phone, Plus, ShoppingBag, Star, Store, Tag, X } from 'lucide-react';
import { del, get, post, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useCart, type CartOption } from '../../lib/cart';
import { formatTime, money, DAYS } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { Address, MenuItem, MenuOptionGroup, PublicVoucher, RestaurantDetail } from '../../lib/types';
import { Alert, Badge, Button, ConfirmDialog, Drawer, EmptyState, ErrorState, Modal, Skeleton, cx } from '../../components/ui';

interface DetailResponse {
  restaurant: RestaurantDetail;
  menu: Array<{ id: string; name: string; items: MenuItem[] }>;
  vouchers: PublicVoucher[];
}

function readGeo(): { lat: number; lng: number } | null {
  try {
    const raw = localStorage.getItem('zaieats.geo.v1');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { lat: number; lng: number };
    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') return parsed;
  } catch {
    // ignore
  }
  return null;
}

function groupRule(g: MenuOptionGroup): number {
  return Math.max(g.required ? 1 : 0, g.minSelect || 0);
}

export default function RestaurantPage() {
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const { user } = useAuth();
  const cart = useCart();
  const { openCart } = useOutletContext<{ openCart: () => void }>();

  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(() => readGeo());
  const [fav, setFav] = useState(false);
  const [activeCat, setActiveCat] = useState<string>('');
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [selection, setSelection] = useState<Record<string, string[]>>({});
  const [qty, setQty] = useState(1);
  const [instructions, setInstructions] = useState('');
  const [modalError, setModalError] = useState<string | null>(null);
  const [pendingItem, setPendingItem] = useState<{ item: MenuItem; options: CartOption[]; quantity: number; instructions: string } | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});

  useEffect(() => {
    if (!user) return;
    let active = true;
    get<{ addresses: Address[] }>('/me/addresses')
      .then((res) => {
        const def = res.addresses.find((a) => a.isDefault) || res.addresses[0];
        if (active && def) setCoords({ lat: def.lat, lng: def.lng });
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user]);

  const detail = useAsync(
    () => get<DetailResponse>(`/restaurants/${encodeURIComponent(slug || '')}${qs({ lat: coords?.lat, lng: coords?.lng })}`, { auth: false }),
    [slug, coords?.lat, coords?.lng],
  );

  const restaurant = detail.data?.restaurant || null;

  useEffect(() => {
    if (!user || !restaurant) {
      setFav(false);
      return;
    }
    let active = true;
    get<{ restaurantIds: string[] }>('/me/favourites')
      .then((res) => {
        if (active) setFav(res.restaurantIds.includes(restaurant.id));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user, restaurant?.id]);

  useEffect(() => {
    if (detail.data?.menu?.length && !activeCat) setActiveCat(detail.data.menu[0].id);
  }, [detail.data, activeCat]);

  const cartRestaurant = cart.restaurant && restaurant && cart.restaurant.id === restaurant.id ? cart.restaurant : null;
  const cartCountHere = cartRestaurant ? cart.itemCount : 0;

  const toggleFav = useCallback(async () => {
    if (!restaurant) return;
    if (!user) {
      toast.info('Sign in to save favourites');
      navigate(`/login?next=${encodeURIComponent(`/restaurant/${restaurant.slug}`)}`);
      return;
    }
    const next = !fav;
    setFav(next);
    try {
      if (next) await post(`/me/favourites/${restaurant.id}`, {});
      else await del(`/me/favourites/${restaurant.id}`);
    } catch {
      setFav(!next);
      toast.error('Could not update favourites');
    }
  }, [restaurant, user, fav, navigate, toast]);

  function openItem(item: MenuItem) {
    if (!restaurant?.isOpen) {
      toast.info('This merchant is closed right now', 'You can browse the catalogue, but ordering reopens when they are back.');
      return;
    }
    if (!item.isAvailable) return;
    setSelectedItem(item);
    setSelection({});
    setQty(1);
    setInstructions('');
    setModalError(null);
  }

  const selectedOptions = useMemo(() => {
    if (!selectedItem) return [] as CartOption[];
    const out: CartOption[] = [];
    for (const group of selectedItem.optionGroups) {
      const chosen = selection[group.id] || [];
      for (const opt of group.options) {
        if (chosen.includes(opt.id)) out.push({ groupId: group.id, groupName: group.name, optionId: opt.id, name: opt.name, priceDeltaCents: opt.priceDeltaCents });
      }
    }
    return out;
  }, [selectedItem, selection]);

  const modalUnitPrice = selectedItem ? selectedItem.priceCents + selectedOptions.reduce((s, o) => s + o.priceDeltaCents, 0) : 0;

  function toggleOption(group: MenuOptionGroup, optionId: string) {
    if (!selectedItem) return;
    const current = selection[group.id] || [];
    if (group.maxSelect === 1) {
      if (current.includes(optionId)) {
        if (groupRule(group) >= 1) return; // required single-select cannot be emptied
        setSelection({ ...selection, [group.id]: [] });
      } else {
        setSelection({ ...selection, [group.id]: [optionId] });
      }
      setModalError(null);
      return;
    }
    if (current.includes(optionId)) {
      setSelection({ ...selection, [group.id]: current.filter((id) => id !== optionId) });
    } else {
      if (current.length >= group.maxSelect) {
        setModalError(`You can choose up to ${group.maxSelect} in “${group.name}”.`);
        return;
      }
      setSelection({ ...selection, [group.id]: [...current, optionId] });
    }
    setModalError(null);
  }

  function commitAdd(item: MenuItem, options: CartOption[], quantity: number, note: string, replace = false) {
    if (!restaurant) return;
    cart.addItem(
      { id: restaurant.id, slug: restaurant.slug, name: restaurant.name, logoUrl: restaurant.logoUrl, suburb: restaurant.suburb },
      { id: item.id, name: item.name, imageUrl: item.imageUrl, priceCents: item.priceCents },
      options,
      quantity,
      note,
      { replace },
    );
    setSelectedItem(null);
    setPendingItem(null);
    toast.success(`${quantity}× ${item.name} added`, "Open your basket when you're ready to checkout.");
  }

  function addSelected() {
    if (!selectedItem) return;
    for (const group of selectedItem.optionGroups) {
      const count = (selection[group.id] || []).length;
      if (count < groupRule(group)) {
        setModalError(`Choose ${groupRule(group) > 1 ? `at least ${groupRule(group)}` : 'an option'} in “${group.name}”.`);
        return;
      }
      if (count > group.maxSelect) {
        setModalError(`Choose up to ${group.maxSelect} in “${group.name}”.`);
        return;
      }
    }
    if (cart.restaurant && cart.restaurant.id !== restaurant?.id) {
      setPendingItem({ item: selectedItem, options: selectedOptions, quantity: qty, instructions });
      return;
    }
    commitAdd(selectedItem, selectedOptions, qty, instructions);
  }

  function quickAdd(item: MenuItem) {
    if (!restaurant) return;
    if (!restaurant.isOpen) {
      toast.info('This merchant is closed right now');
      return;
    }
    if (item.optionGroups.length > 0) {
      openItem(item);
      return;
    }
    if (cart.restaurant && cart.restaurant.id !== restaurant.id) {
      setPendingItem({ item, options: [], quantity: 1, instructions: '' });
      return;
    }
    commitAdd(item, [], 1, '');
  }

  function scrollToCategory(id: string) {
    setActiveCat(id);
    const el = sectionRefs.current[id];
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function applyVoucher(code: string) {
    cart.setVoucherCode(code);
    toast.success(`Voucher ${code} saved`, 'It will be applied to your order at checkout.');
  }

  if (detail.loading && !detail.data) {
    return (
      <div className="container-x py-6">
        <Skeleton className="h-52 w-full rounded-4xl sm:h-64" />
        <div className="mt-5 flex items-center gap-4">
          <Skeleton className="h-16 w-16 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-7 w-56" />
            <Skeleton className="h-4 w-72" />
          </div>
        </div>
        <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}
          </div>
          <Skeleton className="hidden h-80 w-full lg:block" />
        </div>
      </div>
    );
  }

  if (detail.error || !restaurant) {
    return (
      <div className="container-x py-16">
        {detail.error ? (
          <ErrorState message={detail.error} onRetry={detail.refetch} />
        ) : (
          <EmptyState icon={Store} title="Merchant not found" description="This merchant may have moved or is no longer on Zimbabwe Super App." action={<Button onClick={() => navigate('/')}>Back to discover</Button>} />
        )}
      </div>
    );
  }

  const cover = restaurant.coverUrl || '/images/hero.jpg';
  const todayKey = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'Africa/Harare' }).format(new Date()).toLowerCase().slice(0, 3);

  return (
    <div className="pb-8">
      {/* Cover */}
      <div className="relative">
        <div className="relative h-48 overflow-hidden sm:h-64 lg:h-72">
          <img src={cover} alt="" className={cx('h-full w-full object-cover', !restaurant.isOpen && 'grayscale-[55%]')} />
          <div className="absolute inset-0 bg-gradient-to-t from-forest-950/80 via-forest-950/25 to-forest-950/10" />
        </div>
        <div className="container-x relative -mt-16 sm:-mt-20">
          <Link to="/" className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-forest-950/50 px-3 py-1.5 text-[12.5px] font-bold text-cream-50 backdrop-blur transition hover:bg-forest-950/70">
            <ArrowLeft className="h-3.5 w-3.5" /> All merchants
          </Link>
          <div className="card relative p-4 sm:p-6">
            <div className="flex items-start gap-4">
              <span className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-forest-900/10 bg-cream-100 text-2xl font-extrabold text-forest-900 shadow-soft sm:h-20 sm:w-20">
                {restaurant.logoUrl ? <img src={restaurant.logoUrl} alt="" className="h-full w-full object-cover" /> : restaurant.name.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="font-display text-2xl font-semibold leading-tight text-forest-900 sm:text-3xl">{restaurant.name}</h1>
                  {restaurant.isFeatured ? <Badge tone="maize">Featured</Badge> : null}
                  <Badge tone={restaurant.isOpen ? 'green' : 'gray'} dot>{restaurant.isOpen ? 'Open now' : 'Closed'}</Badge>
                </div>
                <p className="mt-1 text-sm font-medium text-ink-soft">
                  {restaurant.cuisines.join(' · ')} · {restaurant.suburb}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] font-semibold text-ink-soft">
                  <span className="inline-flex items-center gap-1 text-forest-900">
                    <Star className="h-4 w-4 fill-maize-400 text-maize-400" />
                    {restaurant.rating > 0 ? restaurant.rating.toFixed(1) : 'New'}
                    {restaurant.ratingCount > 0 ? <span className="font-medium text-ink-mute">({restaurant.ratingCount} ratings)</span> : null}
                  </span>
                  <span className="inline-flex items-center gap-1"><Clock className="h-4 w-4 text-forest-600" /> {restaurant.etaMinutes ?? restaurant.prepTimeMinutes + 20} min</span>
                  <span className="inline-flex items-center gap-1">
                    <Bike className="h-4 w-4 text-forest-600" />
                    {restaurant.deliveryFeeCents !== null ? `${money(restaurant.deliveryFeeCents)} delivery` : 'Delivery fee at checkout'}
                  </span>
                  {restaurant.distanceKm !== null ? <span className="inline-flex items-center gap-1"><MapPin className="h-4 w-4 text-forest-600" /> {restaurant.distanceKm.toFixed(1)} km</span> : null}
                  <span>Min. order {money(restaurant.minOrderCents)}</span>
                </div>
              </div>
              <div className="flex shrink-0 gap-1.5">
                <button type="button" onClick={() => void toggleFav()} className={cx('grid h-10 w-10 place-items-center rounded-full border transition', fav ? 'border-clay-200 bg-clay-50 text-clay-500' : 'border-forest-900/10 text-forest-900 hover:bg-cream-100')} aria-label={fav ? 'Remove from favourites' : 'Save to favourites'} aria-pressed={fav}>
                  <Heart className={cx('h-[18px] w-[18px]', fav && 'fill-clay-500')} />
                </button>
                <button type="button" onClick={() => setInfoOpen(true)} className="grid h-10 w-10 place-items-center rounded-full border border-forest-900/10 text-forest-900 transition hover:bg-cream-100" aria-label="Restaurant information">
                  <Info className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>
            {restaurant.description ? <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-soft">{restaurant.description}</p> : null}
          </div>
        </div>
      </div>

      {!restaurant.isOpen ? (
        <div className="container-x mt-4">
          <Alert tone="warning" title="This merchant is closed right now">
            You can browse the catalogue, but ordering opens when they are back. {restaurant.isOpenOverride === false ? 'The merchant has paused orders for now.' : `Typical hours today: ${restaurant.openingHours[todayKey]?.open || '—'}–${restaurant.openingHours[todayKey]?.close || '—'}.`}
          </Alert>
        </div>
      ) : null}

      {restaurant.distanceKm !== null && !restaurant.deliversTo ? (
        <div className="container-x mt-4">
          <Alert tone="error" title="Just outside the delivery radius">
            {restaurant.name} delivers within {restaurant.deliveryRadiusKm} km of {restaurant.suburb}. You&apos;re {restaurant.distanceKm.toFixed(1)} km away — try a closer merchant or update your address.
          </Alert>
        </div>
      ) : null}

      {/* Vouchers */}
      {detail.data?.vouchers?.length ? (
        <div className="container-x mt-5">
          <div className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {detail.data.vouchers.map((v) => {
              const active = cart.voucherCode === v.code;
              return (
                <button
                  key={v.code}
                  type="button"
                  onClick={() => applyVoucher(v.code)}
                  className={cx('flex shrink-0 items-center gap-2.5 rounded-2xl border border-dashed px-3.5 py-2 text-left transition', active ? 'border-forest-700 bg-forest-50' : 'border-clay-300 bg-clay-50/60 hover:bg-clay-50')}
                >
                  <Tag className="h-4 w-4 shrink-0 text-clay-600" />
                  <span>
                    <span className="block text-[12.5px] font-extrabold text-forest-900">
                      {v.code} · {v.discountType === 'percent' ? `${v.discountValue}% off` : `${money(v.discountValue)} off`}
                    </span>
                    <span className="block text-[11.5px] leading-snug text-ink-soft">{v.description}</span>
                  </span>
                  {active ? <Check className="h-4 w-4 shrink-0 text-forest-700" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Menu */}
      <div className="container-x mt-8 grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {detail.data?.menu.length === 0 ? (
            <EmptyState icon={Store} title="Catalogue coming soon" description="This merchant is still setting up its catalogue on Zimbabwe Super App. Check back shortly." />
          ) : (
            <>
              {/* Category chips */}
              <div className="sticky top-[104px] z-20 -mx-4 mb-6 border-b border-forest-900/[0.06] bg-cream-100/95 px-4 py-2.5 backdrop-blur sm:top-16 sm:mx-0 sm:rounded-2xl sm:border sm:border-forest-900/[0.07] sm:bg-white/90 sm:px-2 sm:shadow-soft">
                <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                  {detail.data?.menu.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => scrollToCategory(cat.id)}
                      className={cx('shrink-0 rounded-full px-3.5 py-2 text-[13px] font-bold transition', activeCat === cat.id ? 'bg-forest-800 text-cream-50' : 'text-forest-900 hover:bg-forest-900/[0.06]')}
                    >
                      {cat.name}
                      <span className="ml-1.5 opacity-60">{cat.items.filter((i) => i.isAvailable).length}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-10">
                {detail.data?.menu.map((cat) => (
                  <section
                    key={cat.id}
                    ref={(el) => {
                      sectionRefs.current[cat.id] = el;
                    }}
                    className="scroll-mt-44 sm:scroll-mt-32"
                  >
                    <div className="mb-4 flex items-center gap-3">
                      <h2 className="font-display text-2xl font-semibold text-forest-900">{cat.name}</h2>
                      <span className="h-px flex-1 bg-forest-900/10" />
                      <span className="text-xs font-bold text-ink-mute">{cat.items.length} item{cat.items.length === 1 ? '' : 's'}</span>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {cat.items.map((item) => {
                        const available = item.isAvailable && restaurant.isOpen;
                        return (
                          <div
                            key={item.id}
                            className={cx('group relative flex cursor-pointer gap-3 rounded-3xl border border-forest-900/[0.07] bg-white p-3 shadow-soft transition hover:-translate-y-0.5 hover:shadow-lift', !available && 'opacity-60')}
                            onClick={() => (item.optionGroups.length > 0 ? openItem(item) : quickAdd(item))}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                if (item.optionGroups.length > 0) openItem(item);
                                else quickAdd(item);
                              }
                            }}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-[15px] font-bold leading-snug text-forest-900">{item.name}</h3>
                                {item.isPopular ? <Badge tone="maize">Popular</Badge> : null}
                                {item.isMealDeal ? <Badge tone="clay">Deal</Badge> : null}
                              </div>
                              <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-ink-soft">{item.description}</p>
                              <div className="mt-2.5 flex items-center gap-2">
                                <span className="text-[15px] font-extrabold text-forest-900">{money(item.priceCents)}</span>
                                {item.originalPriceCents ? <span className="text-[13px] font-semibold text-ink-mute line-through">{money(item.originalPriceCents)}</span> : null}
                                {item.optionGroups.length > 0 ? <span className="text-[11.5px] font-semibold text-ink-mute">· Customisable</span> : null}
                              </div>
                              {!item.isAvailable ? <p className="mt-1.5 text-[12px] font-bold text-clay-600">Sold out today</p> : null}
                            </div>
                            <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-cream-200 sm:h-28 sm:w-28">
                              {item.imageUrl ? (
                                <img src={item.imageUrl} alt={item.name} loading="lazy" className={cx('h-full w-full object-cover transition duration-500 group-hover:scale-105', !available && 'grayscale')} />
                              ) : (
                                <span className="grid h-full w-full place-items-center text-3xl">🍽️</span>
                              )}
                              <button
                                type="button"
                                disabled={!available}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (item.optionGroups.length > 0) openItem(item);
                                  else quickAdd(item);
                                }}
                                className="absolute bottom-1.5 right-1.5 grid h-8 w-8 place-items-center rounded-full bg-white text-forest-900 shadow-lift transition hover:bg-clay-500 hover:text-white active:scale-90 disabled:cursor-not-allowed disabled:bg-white/70 disabled:text-ink-mute"
                                aria-label={`Add ${item.name}`}
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Desktop basket summary */}
        <aside className="hidden lg:block">
          <div className="sticky top-24">
            {cartRestaurant && cart.lines.length > 0 ? (
              <div className="card p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">Your basket</h3>
                  <span className="rounded-full bg-forest-50 px-2.5 py-0.5 text-xs font-extrabold text-forest-800">{cart.itemCount} item{cart.itemCount === 1 ? '' : 's'}</span>
                </div>
                <p className="mt-0.5 text-[12.5px] text-ink-mute">from {restaurant.name}</p>
                <div className="mt-4 space-y-2.5">
                  {cart.lines.map((l) => (
                    <div key={l.key} className="flex items-start justify-between gap-3 text-[13px]">
                      <span className="min-w-0 text-ink-soft">
                        <span className="font-bold text-forest-900">{l.quantity}×</span> {l.name}
                        {l.options.length > 0 ? <span className="block text-[11.5px] text-ink-mute">{l.options.map((o) => o.name).join(', ')}</span> : null}
                      </span>
                      <span className="shrink-0 font-bold text-forest-900">{money((l.basePriceCents + l.options.reduce((s, o) => s + o.priceDeltaCents, 0)) * l.quantity)}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex items-center justify-between border-t border-dashed border-forest-900/10 pt-3">
                  <span className="text-sm font-semibold text-ink-soft">Subtotal</span>
                  <span className="font-display text-xl font-semibold text-forest-900">{money(cart.subtotalCents)}</span>
                </div>
                <Button full size="lg" className="mt-4" iconRight={ChevronRight} onClick={openCart}>
                  Review basket &amp; checkout
                </Button>
                <Link to="/checkout" className="mt-2 block text-center text-[12.5px] font-bold text-forest-700 hover:text-clay-600">
                  Go straight to checkout
                </Link>
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-forest-900/15 bg-white/50 p-6 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-forest-50 text-forest-700"><ShoppingBag className="h-6 w-6" /></span>
                <p className="mt-3 text-sm font-bold text-forest-900">Your basket is empty</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink-mute">Add something from the catalogue and it will appear here, ready for checkout.</p>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Mobile floating basket bar */}
      {cartRestaurant && cart.lines.length > 0 ? (
        <div className="fixed inset-x-3 bottom-[84px] z-30 lg:hidden">
          <button type="button" onClick={openCart} className="flex w-full items-center justify-between gap-3 rounded-2xl bg-forest-900 px-4 py-3.5 text-cream-50 shadow-lift active:scale-[0.99]">
            <span className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-full bg-clay-500 text-sm font-extrabold">{cart.itemCount}</span>
              <span className="text-left">
                <span className="block text-[13px] font-extrabold leading-tight">View basket</span>
                <span className="block text-[11.5px] text-cream-200/75">Subtotal {money(cart.subtotalCents)}</span>
              </span>
            </span>
            <span className="inline-flex items-center gap-1 text-[13px] font-extrabold text-maize-300">
              Checkout <ChevronRight className="h-4 w-4" />
            </span>
          </button>
        </div>
      ) : null}

      {/* Item customisation modal */}
      <Modal
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItem(null)}
        title={selectedItem?.name}
        description={selectedItem?.description}
        size="lg"
        footer={
          selectedItem ? (
            <>
              <div className="flex items-center gap-3 sm:mr-auto">
                <div className="inline-flex items-center rounded-full border border-forest-900/15 bg-white">
                  <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} className="grid h-10 w-10 place-items-center rounded-full hover:bg-cream-100" aria-label="Decrease quantity">
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-8 text-center text-sm font-extrabold">{qty}</span>
                  <button type="button" onClick={() => setQty((q) => Math.min(50, q + 1))} className="grid h-10 w-10 place-items-center rounded-full hover:bg-cream-100" aria-label="Increase quantity">
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <span className="text-sm text-ink-mute">Total</span>
                <span className="font-display text-2xl font-semibold text-forest-900">{money(modalUnitPrice * qty)}</span>
              </div>
              <Button size="lg" onClick={addSelected} icon={ShoppingBag}>
                Add to basket
              </Button>
            </>
          ) : undefined
        }
      >
        {selectedItem ? (
          <div className="space-y-6">
            {selectedItem.imageUrl ? (
              <div className="overflow-hidden rounded-3xl">
                <img src={selectedItem.imageUrl} alt={selectedItem.name} className="aspect-[16/8] w-full object-cover" />
              </div>
            ) : null}

            {selectedItem.optionGroups.map((group) => {
              const chosen = selection[group.id] || [];
              const rule = groupRule(group);
              const single = group.maxSelect === 1;
              return (
                <fieldset key={group.id}>
                  <legend className="mb-2 flex w-full items-center justify-between gap-2">
                    <span className="text-[15px] font-bold text-forest-900">{group.name}</span>
                    <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-extrabold', rule > 0 ? 'bg-clay-50 text-clay-700' : 'bg-forest-50 text-forest-700')}>
                      {rule > 0 ? `Required · choose ${group.maxSelect > 1 ? `${rule}–${group.maxSelect}` : '1'}` : single ? 'Optional' : `Optional · up to ${group.maxSelect}`}
                    </span>
                  </legend>
                  <div className="space-y-2">
                    {group.options.map((opt) => {
                      const checked = chosen.includes(opt.id);
                      const disabled = !opt.isAvailable;
                      return (
                        <label
                          key={opt.id}
                          className={cx(
                            'flex cursor-pointer items-center justify-between gap-3 rounded-2xl border px-3.5 py-3 transition',
                            checked ? 'border-forest-700 bg-forest-50' : 'border-forest-900/10 bg-white hover:border-forest-900/25',
                            disabled && 'cursor-not-allowed opacity-50',
                          )}
                        >
                          <span className="flex items-center gap-3">
                            <span className={cx('grid h-5 w-5 place-items-center border-2 transition', single ? 'rounded-full' : 'rounded-md', checked ? 'border-forest-700 bg-forest-700 text-white' : 'border-forest-900/25 bg-white')}>
                              {checked ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : null}
                            </span>
                            <span className="text-sm font-semibold text-forest-900">
                              {opt.name}
                              {!opt.isAvailable ? <span className="ml-1.5 text-[11px] font-bold text-clay-600">(unavailable)</span> : null}
                            </span>
                          </span>
                          <span className="shrink-0 text-[13px] font-bold text-ink-soft">{opt.priceDeltaCents > 0 ? `+${money(opt.priceDeltaCents)}` : 'Free'}</span>
                          <input type={single ? 'radio' : 'checkbox'} name={group.id} className="sr-only" checked={checked} disabled={disabled} onChange={() => toggleOption(group, opt.id)} />
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              );
            })}

            <div>
              <label htmlFor="item-note" className="label-base">
                Special instructions <span className="font-normal text-ink-mute">(optional)</span>
              </label>
              <textarea
                id="item-note"
                rows={2}
                value={instructions}
                onChange={(e) => setInstructions(e.target.value.slice(0, 300))}
                placeholder="e.g. No onions, extra gravy on the side…"
                className="input-base resize-none"
              />
            </div>

            {modalError ? <Alert tone="error">{modalError}</Alert> : null}
          </div>
        ) : null}
      </Modal>

      {/* Switch restaurant confirmation */}
      <ConfirmDialog
        open={Boolean(pendingItem)}
        title="Start a new basket?"
        message={`Your basket has items from ${cart.restaurant?.name || 'another merchant'}. Adding this item will clear it and start a fresh basket.`}
        confirmLabel="Start new basket"
        cancelLabel="Keep current basket"
        tone="primary"
        onCancel={() => setPendingItem(null)}
        onConfirm={() => {
          if (!pendingItem) return;
          commitAdd(pendingItem.item, pendingItem.options, pendingItem.quantity, pendingItem.instructions, true);
        }}
      />

      {/* Info drawer */}
      <Drawer open={infoOpen} onClose={() => setInfoOpen(false)} title={restaurant.name}>
        <div className="space-y-5 text-sm">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">About</p>
            <p className="mt-1 leading-relaxed text-ink-soft">{restaurant.description || 'A local merchant on Zimbabwe Super App.'}</p>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute"><MapPin className="h-3.5 w-3.5" /> Address</p>
            <p className="font-semibold text-forest-900">{restaurant.addressLine}</p>
            <p className="text-ink-soft">{restaurant.suburb}, Harare</p>
            <a href={`tel:${restaurant.phone}`} className="mt-3 inline-flex items-center gap-1.5 font-bold text-forest-700 hover:text-clay-600">
              <Phone className="h-4 w-4" /> {restaurant.phone}
            </a>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute"><Clock className="h-3.5 w-3.5" /> Opening hours</p>
            <ul className="space-y-1.5">
              {DAYS.map((d) => {
                const h = restaurant.openingHours[d.key];
                const isToday = d.key === todayKey;
                return (
                  <li key={d.key} className={cx('flex items-center justify-between rounded-lg px-2 py-1 text-[13px]', isToday && 'bg-forest-50 font-bold text-forest-900')}>
                    <span>{d.label}</span>
                    <span className={h?.closed || !h ? 'text-ink-mute' : ''}>{h?.closed || !h ? 'Closed' : `${h.open} – ${h.close}`}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="rounded-2xl bg-white p-4">
            <p className="mb-2 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute"><Bike className="h-3.5 w-3.5" /> Delivery</p>
            <p className="text-ink-soft">Delivers within <span className="font-bold text-forest-900">{restaurant.deliveryRadiusKm} km</span> of {restaurant.suburb}. Minimum order {money(restaurant.minOrderCents)}.</p>
            {restaurant.zoneName ? <p className="mt-1 text-ink-soft">Your zone: <span className="font-bold text-forest-900">{restaurant.zoneName}</span>{restaurant.distanceKm !== null ? ` · ${restaurant.distanceKm.toFixed(1)} km away` : ''}</p> : null}
          </div>
          <div className="flex items-start gap-2 rounded-2xl bg-cream-200/60 p-4 text-[12.5px] leading-relaxed text-ink-soft">
            <BadgePercent className="mt-0.5 h-4 w-4 shrink-0 text-clay-600" />
            <span>Prices are set by the restaurant and shown in USD. Delivery fees are calculated by distance zone at checkout.</span>
          </div>
        </div>
      </Drawer>
    </div>
  );
}
