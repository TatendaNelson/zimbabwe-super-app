import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BadgePercent, Bike, Check, Clock, LocateFixed, MapPin, Package, Search, ShieldCheck, ShoppingBasket, Shirt, Sparkles, Store, Utensils, Wallet, X } from 'lucide-react';
import { del, get, post, qs } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAppConfig } from '../../lib/config';
import { useAsync, useOnline } from '../../lib/hooks';
import { money } from '../../lib/format';
import { useToast } from '../../lib/toast';
import type { Address, Collection, RestaurantCard as RestaurantCardType, VerticalId, VerticalInfo } from '../../lib/types';
import { RestaurantCard } from '../../components/RestaurantCard';
import { Button, EmptyState, ErrorState, Skeleton, cx } from '../../components/ui';

interface ListResponse {
  city: { id: string; name: string; slug: string; currency: string };
  total: number;
  restaurants: RestaurantCardType[];
}

interface GeoCoords {
  lat: number;
  lng: number;
  label: string;
}

const GEO_KEY = 'zaieats.geo.v1';

function readGeo(): GeoCoords | null {
  try {
    const raw = localStorage.getItem(GEO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GeoCoords;
    if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') return parsed;
  } catch {
    // ignore
  }
  return null;
}

const SORTS = [
  { value: 'recommended', label: 'Recommended' },
  { value: 'rating', label: 'Top rated' },
  { value: 'eta', label: 'Fastest' },
  { value: 'fee', label: 'Lowest delivery fee' },
];

export default function HomePage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const online = useOnline();
  const { user } = useAuth();
  const { cities } = useAppConfig();

  const q = params.get('q') || '';
  const cuisine = params.get('cuisine') || '';
  const vertical = (params.get('vertical') || '') as VerticalId | '';
  const deals = params.get('deals') === 'true';
  const openNow = params.get('open') === 'true';
  const sort = params.get('sort') || 'recommended';

  const [geo, setGeo] = useState<GeoCoords | null>(() => readGeo());
  const [address, setAddress] = useState<Address | null>(null);
  const [locating, setLocating] = useState(false);
  const [favIds, setFavIds] = useState<Set<string>>(new Set());

  const coords = useMemo(() => {
    if (address) return { lat: address.lat, lng: address.lng, label: `${address.label} · ${address.suburb}` };
    if (geo) return geo;
    return null;
  }, [address, geo]);

  useEffect(() => {
    if (!user) {
      setAddress(null);
      return;
    }
    let active = true;
    get<{ addresses: Address[] }>('/me/addresses')
      .then((res) => {
        if (active) setAddress(res.addresses.find((a) => a.isDefault) || res.addresses[0] || null);
      })
      .catch(() => undefined);
    get<{ restaurantIds: string[] }>('/me/favourites')
      .then((res) => {
        if (active) setFavIds(new Set(res.restaurantIds));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [user]);

  const categories = useAsync(() => get<{ collections: Collection[]; cuisines: Array<{ name: string; count: number }> }>('/categories', { auth: false }), []);
  const verticals = useAsync(() => get<{ verticals: VerticalInfo[] }>('/verticals', { auth: false }), []);

  const list = useAsync(
    () =>
      get<ListResponse>(
        `/restaurants${qs({
          city: 'harare',
          vertical: vertical || undefined,
          q: q || undefined,
          cuisine: cuisine || undefined,
          deals: deals ? 'true' : undefined,
          open: openNow ? 'true' : undefined,
          sort,
          lat: coords?.lat,
          lng: coords?.lng,
          limit: 48,
        })}`,
        { auth: false },
      ),
    [vertical, q, cuisine, deals, openNow, sort, coords?.lat, coords?.lng],
  );

  const update = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params);
      for (const [key, value] of Object.entries(patch)) {
        if (value === null || value === '') next.delete(key);
        else next.set(key, value);
      }
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  function useMyLocation() {
    if (!navigator.geolocation) {
      toast.error('Location is not available', 'Your browser does not support location access.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const next: GeoCoords = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), label: 'Current location' };
        setGeo(next);
        try {
          localStorage.setItem(GEO_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        setLocating(false);
        toast.success('Location updated', 'Showing kitchens that deliver to you.');
      },
      () => {
        setLocating(false);
        toast.error('Could not get your location', 'Allow location access in your browser, or save a delivery address instead.');
      },
      { enableHighAccuracy: true, timeout: 9000, maximumAge: 300_000 },
    );
  }

  function clearLocation() {
    setGeo(null);
    try {
      localStorage.removeItem(GEO_KEY);
    } catch {
      // ignore
    }
  }

  async function toggleFavourite(r: RestaurantCardType) {
    if (!user) {
      toast.info('Sign in to save favourites', 'Create a free account to keep your favourite kitchens close.');
      navigate(`/login?next=${encodeURIComponent('/')}`);
      return;
    }
    const isFav = favIds.has(r.id);
    setFavIds((prev) => {
      const next = new Set(prev);
      if (isFav) next.delete(r.id);
      else next.add(r.id);
      return next;
    });
    try {
      if (isFav) await del(`/me/favourites/${r.id}`);
      else await post(`/me/favourites/${r.id}`, {});
    } catch {
      setFavIds((prev) => {
        const next = new Set(prev);
        if (isFav) next.add(r.id);
        else next.delete(r.id);
        return next;
      });
      toast.error('Could not update favourites', 'Please try again.');
    }
  }

  const hasFilters = Boolean(vertical || q || cuisine || deals || openNow || sort !== 'recommended');
  const restaurants = list.data?.restaurants || [];
  const activeCity = cities.find((c) => c.slug === 'harare');
  const inHarare = !coords || (Math.abs(coords.lat - (activeCity?.centerLat ?? -17.8252)) < 0.9 && Math.abs(coords.lng - (activeCity?.centerLng ?? 31.0335)) < 0.9);

  const collections = categories.data?.collections || [];
  const cuisines = (categories.data?.cuisines || []).slice(0, 8);
  const verticalList = verticals.data?.verticals || [];
  const activeVertical = verticalList.find((v) => v.id === vertical);
  const VERTICAL_ICONS: Record<string, typeof Utensils> = { food: Utensils, groceries: ShoppingBasket, retail: Shirt, parcel: Package, services: Sparkles };

  return (
    <div>
      {!online ? (
        <div className="bg-maize-400 px-4 py-2 text-center text-[13px] font-bold text-forest-950">You&apos;re offline — showing what we have. Orders need a connection.</div>
      ) : null}

      {/* ---------------- Hero ---------------- */}
      <section className="relative overflow-hidden bg-forest-900 text-cream-50">
        <div className="absolute inset-0 grain opacity-40" />
        <div className="absolute -right-32 -top-32 h-96 w-96 rounded-full bg-maize-400/15 blur-3xl" />
        <div className="absolute -bottom-40 left-1/3 h-96 w-96 rounded-full bg-clay-500/20 blur-3xl" />
        <div className="container-x relative grid items-center gap-10 py-10 sm:py-14 lg:grid-cols-[1.05fr_1fr] lg:py-20">
          <div className="animate-fade-up">
            <p className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.07] px-3.5 py-1.5 text-[12px] font-bold text-maize-300">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-maize-300 opacity-70" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-maize-300" />
              </span>
              Harare launch pilot · December 2026
            </p>
            <h1 className="mt-5 font-display text-[38px] font-semibold leading-[1.03] text-cream-50 sm:text-[52px] lg:text-[58px]">
              One Platform.
              <span className="block text-maize-300">Everyday Needs.</span>
            </h1>
            <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-cream-200/85 sm:text-base">
              Food, groceries, retail, parcels and local services — connected through one shared delivery network. Simplify everyday life with reliable delivery, convenient payments and local commerce.
            </p>

            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <a href="#services" className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-clay-500 px-6 text-[15px] font-bold text-white shadow-glow transition hover:bg-clay-600 active:scale-[0.98]">
                Explore services <ArrowRight className="h-[18px] w-[18px]" />
              </a>
              <Link to="/partners" className="inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-white/20 bg-white/[0.06] px-6 text-[15px] font-bold text-cream-50 transition hover:bg-white/[0.12]">
                <Store className="h-[18px] w-[18px]" /> Partner with Zimbabwe Super App
              </Link>
            </div>

            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3 text-[13px] font-semibold text-cream-200/80">
              <span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-maize-300" /> Live rider tracking</span>
              <span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-maize-300" /> EcoCash, OneMoney &amp; card</span>
              <span className="inline-flex items-center gap-1.5"><Check className="h-4 w-4 text-maize-300" /> Cash on delivery</span>
            </div>
          </div>

          <div className="relative hidden animate-fade-up sm:block">
            <div className="relative ml-auto max-w-md overflow-hidden rounded-[2rem] border border-white/15 shadow-lift">
              <img src="/images/hero.jpg" alt="A spread of freshly prepared dishes" className="aspect-[4/3] w-full object-cover" />
              <div className="absolute inset-0 bg-gradient-to-t from-forest-950/70 via-transparent to-transparent" />
              <div className="absolute inset-x-4 bottom-4 flex items-center justify-between rounded-2xl bg-cream-50/95 p-3 text-forest-900 shadow-lift backdrop-blur">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-forest-800 text-maize-300"><Bike className="h-5 w-5" /></span>
                  <div>
                    <p className="text-[13px] font-extrabold leading-tight">Rider on the way</p>
                    <p className="text-[11.5px] font-medium text-ink-mute">Tapiwa · 8 min to your gate</p>
                  </div>
                </div>
                <span className="rounded-full bg-forest-50 px-2.5 py-1 text-[11px] font-extrabold text-forest-800">Live</span>
              </div>
            </div>
            <div className="absolute -left-4 top-8 hidden rounded-2xl bg-cream-50 p-3.5 text-forest-900 shadow-lift lg:block">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">Mbuya&apos;s Kitchen</p>
              <p className="mt-1 font-display text-xl font-semibold leading-none">4.8 ★</p>
              <p className="mt-1 text-[11.5px] font-medium text-ink-mute">Sadza &amp; traditional</p>
            </div>
            <div className="absolute -bottom-4 -left-14 hidden max-w-[205px] rounded-2xl bg-maize-400 px-4 py-3 text-forest-950 shadow-lift lg:block">
              <p className="text-[11px] font-extrabold uppercase tracking-wider opacity-70">Pay your way</p>
              <p className="mt-0.5 text-[13px] font-extrabold">EcoCash · OneMoney · Card · Cash</p>
            </div>
          </div>
        </div>

        {/* Location strip */}
        <div className="relative border-t border-white/10 bg-forest-950/40">
          <div className="container-x flex flex-wrap items-center gap-3 py-3.5 text-[13px]">
            <span className="inline-flex items-center gap-1.5 font-bold text-cream-100">
              <MapPin className="h-4 w-4 text-clay-400" />
              {coords ? (
                <>Delivering to <span className="text-maize-300">{coords.label}</span></>
              ) : (
                <>Set your location for accurate delivery fees</>
              )}
            </span>
            <div className="ml-auto flex items-center gap-2">
              {coords ? (
                <button type="button" onClick={() => { setAddress(null); clearLocation(); }} className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-bold text-cream-200/70 hover:bg-white/10 hover:text-white">
                  <X className="h-3.5 w-3.5" /> Clear
                </button>
              ) : null}
              <button type="button" onClick={useMyLocation} disabled={locating} className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-[12.5px] font-bold text-cream-50 transition hover:bg-white/20 disabled:opacity-60">
                <LocateFixed className="h-3.5 w-3.5" /> {locating ? 'Locating…' : 'Use my location'}
              </button>
              <Link to="/addresses" className="hidden rounded-full bg-white/10 px-3 py-1.5 text-[12.5px] font-bold text-cream-50 transition hover:bg-white/20 sm:inline-flex">
                Saved addresses
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Our Services (Super App verticals) ---------------- */}
      <section id="services" className="container-x scroll-mt-24 pt-8 sm:pt-10">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Our services</p>
            <h2 className="section-title mt-1">One app, everyday needs</h2>
          </div>
          <span className="hidden text-[13px] font-semibold text-ink-mute sm:block">Shared logistics across every category</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {verticalList.length
            ? verticalList.map((v) => {
                const Icon = VERTICAL_ICONS[v.id] || Store;
                const active = vertical === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => {
                      if (v.href) {
                        navigate(v.href);
                        return;
                      }
                      update({ vertical: active ? null : v.id, cuisine: null, q: null, deals: null });
                      document.getElementById('kitchens')?.scrollIntoView({ behavior: 'smooth' });
                    }}
                    className={cx(
                      'group overflow-hidden rounded-3xl border text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lift',
                      active ? 'border-forest-800 ring-2 ring-forest-800/20' : 'border-forest-900/[0.08] bg-white',
                    )}
                  >
                    <div className="relative h-24 overflow-hidden bg-forest-900">
                      <img src={v.cover} alt="" loading="lazy" className="h-full w-full object-cover transition duration-700 group-hover:scale-105" />
                      <div className="absolute inset-0 bg-gradient-to-t from-forest-950/45 to-transparent" />
                      <span className="absolute bottom-2.5 left-3 grid h-8 w-8 place-items-center rounded-xl bg-cream-50/95 text-forest-900 shadow">
                        <Icon className="h-4 w-4" />
                      </span>
                    </div>
                    <div className="p-3.5">
                      <p className="text-[14px] font-extrabold leading-tight text-forest-900">{v.label}</p>
                      <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-ink-mute">{v.tagline}</p>
                      <p className="mt-2 text-[11px] font-bold text-clay-600">
                        {v.href ? 'Request a courier →' : `${v.merchantCount} partners`}
                      </p>
                    </div>
                  </button>
                );
              })
            : Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-[190px] w-full rounded-3xl" />)}
        </div>
      </section>

      {/* ---------------- Collections (food vertical) ---------------- */}
      {(vertical === '' || vertical === 'food') ? (
      <section className="container-x pt-8 sm:pt-10">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <p className="eyebrow">What are you craving?</p>
            <h2 className="section-title mt-1">Browse by craving</h2>
          </div>
          <span className="hidden text-[13px] font-semibold text-ink-mute sm:block">Harare · {list.data?.total ?? '—'} kitchens</span>
        </div>
        <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-4 sm:overflow-visible sm:px-0 lg:grid-cols-8">
          {categories.loading
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-[108px] w-[150px] shrink-0 sm:w-auto" />)
            : collections.map((c) => {
                const active = c.filter.cuisine ? cuisine === c.filter.cuisine : c.filter.deals ? deals : c.filter.q ? q === c.filter.q : false;
                return (
                  <button
                    key={c.slug}
                    type="button"
                    onClick={() => update({ cuisine: c.filter.cuisine || null, deals: c.filter.deals || null, q: c.filter.q || null })}
                    className={cx(
                      'group flex w-[150px] shrink-0 flex-col items-start gap-1 rounded-3xl border p-3.5 text-left transition sm:w-auto',
                      active ? 'border-forest-800 bg-forest-800 text-cream-50 shadow-soft' : 'border-forest-900/[0.08] bg-white hover:-translate-y-0.5 hover:border-forest-900/20 hover:shadow-soft',
                    )}
                  >
                    <span className="text-2xl" aria-hidden="true">{c.emoji}</span>
                    <span className={cx('text-[13.5px] font-extrabold leading-tight', active ? 'text-cream-50' : 'text-forest-900')}>{c.label}</span>
                    <span className={cx('text-[11px] leading-snug', active ? 'text-cream-200/75' : 'text-ink-mute')}>{c.description}</span>
                  </button>
                );
              })}
        </div>
      </section>
      ) : null}

      {/* ---------------- Merchants ---------------- */}
      <section id="kitchens" className="container-x scroll-mt-24 pt-10">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            {q ? (
              <>
                <p className="eyebrow">Search results</p>
                <h2 className="section-title mt-1">“{q}”</h2>
              </>
            ) : activeVertical ? (
              <>
                <p className="eyebrow">{activeVertical.label} in Harare</p>
                <h2 className="section-title mt-1">{activeVertical.label} near you</h2>
              </>
            ) : cuisine ? (
              <>
                <p className="eyebrow">{cuisine} in Harare</p>
                <h2 className="section-title mt-1">{cuisine} kitchens near you</h2>
              </>
            ) : deals ? (
              <>
                <p className="eyebrow">Save on your order</p>
                <h2 className="section-title mt-1">Meal deals &amp; combos</h2>
              </>
            ) : (
              <>
                <p className="eyebrow">Discover in Harare</p>
                <h2 className="section-title mt-1">Merchants worth ordering from</h2>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => update({ open: openNow ? null : 'true' })} className={cx('chip', openNow && 'chip-active')}>
              <Clock className="h-3.5 w-3.5" /> Open now
            </button>
            <button type="button" onClick={() => update({ deals: deals ? null : 'true' })} className={cx('chip', deals && 'chip-active')}>
              <BadgePercent className="h-3.5 w-3.5" /> Deals
            </button>
            <select
              value={sort}
              onChange={(e) => update({ sort: e.target.value === 'recommended' ? null : e.target.value })}
              className="h-[34px] rounded-full border border-forest-900/10 bg-white px-3.5 text-[13px] font-semibold text-forest-900 focus:border-forest-700 focus:outline-none"
              aria-label="Sort restaurants"
            >
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>{s.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="no-scrollbar -mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          {verticalList.filter((v) => v.id !== 'parcel').map((v) => (
            <button key={v.id} type="button" onClick={() => update({ vertical: vertical === v.id ? null : v.id, cuisine: null, q: null })} className={cx('chip shrink-0', vertical === v.id && 'chip-active')}>
              {v.label} <span className="opacity-60">{v.merchantCount}</span>
            </button>
          ))}
          {cuisines.length > 0 && (vertical === '' || vertical === 'food') ? (
            <>
              <span className="mx-1 hidden h-6 w-px self-center bg-forest-900/10 sm:block" />
              {cuisines.map((c) => (
                <button key={c.name} type="button" onClick={() => update({ cuisine: cuisine === c.name ? null : c.name, q: null })} className={cx('chip shrink-0', cuisine === c.name && 'chip-active')}>
                  {c.name} <span className="opacity-60">{c.count}</span>
                </button>
              ))}
            </>
          ) : null}
          {hasFilters ? (
            <button type="button" onClick={() => setParams(new URLSearchParams(), { replace: true })} className="inline-flex shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-bold text-clay-600 hover:bg-clay-50">
              <X className="h-3.5 w-3.5" /> Clear all
            </button>
          ) : null}
        </div>

        {coords && !inHarare ? (
          <div className="mt-5 rounded-2xl border border-maize-300 bg-maize-50 px-4 py-3 text-[13px] font-medium text-maize-900">
            Your location looks like it&apos;s outside Harare. We&apos;re launching in Bulawayo, Mutare, Gweru, Kwekwe, Masvingo and Victoria Falls soon — distances and fees below are measured from your pin.
          </div>
        ) : null}

        <div className="mt-6">
          {list.loading && !list.data ? (
            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="card overflow-hidden">
                  <Skeleton className="aspect-[16/10] w-full rounded-none" />
                  <div className="space-y-2.5 p-4">
                    <Skeleton className="h-5 w-2/3" />
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-4 w-full" />
                  </div>
                </div>
              ))}
            </div>
          ) : list.error ? (
            <ErrorState message={list.error} onRetry={list.refetch} />
          ) : restaurants.length === 0 ? (
            <EmptyState
              icon={Search}
              title="No merchants match that search"
              description="Try a different service, dish or clear your filters — new partners join Zimbabwe Super App every week."
              action={
                <Button variant="dark" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <>
              <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {restaurants.map((r) => (
                  <RestaurantCard key={r.id} restaurant={r} favourite={favIds.has(r.id)} onToggleFavourite={(x) => void toggleFavourite(x)} />
                ))}
              </div>
              {list.data && list.data.total > restaurants.length ? (
                <p className="mt-6 text-center text-[13px] font-medium text-ink-mute">Showing {restaurants.length} of {list.data.total} merchants. Narrow your filters to see more.</p>
              ) : null}
            </>
          )}
        </div>
      </section>

      {/* ---------------- How it works ---------------- */}
      <section className="container-x pt-16">
        <div className="overflow-hidden rounded-4xl bg-white p-6 shadow-soft sm:p-10">
          <div className="max-w-xl">
            <p className="eyebrow">Simple as 1-2-3</p>
            <h2 className="section-title mt-1">From order to your gate</h2>
          </div>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {[
              { icon: ShoppingBasket, title: 'Choose a service', body: 'Food, groceries, retail, local services or a courier request — browse real catalogues with USD prices.', n: '01' },
              { icon: Wallet, title: 'Pay your way', body: 'EcoCash, OneMoney, InnBucks, Visa or Mastercard through secure checkout — or pay cash on delivery.', n: '02' },
              { icon: Bike, title: 'Track it live', body: 'One shared rider network collects and delivers your order. Share your 4-digit code at the door.', n: '03' },
            ].map((step) => (
              <div key={step.n} className="relative rounded-3xl border border-forest-900/[0.07] bg-cream-50 p-5">
                <span className="absolute right-4 top-4 font-display text-3xl font-semibold text-forest-900/10">{step.n}</span>
                <span className="grid h-11 w-11 place-items-center rounded-2xl bg-forest-800 text-maize-300">
                  <step.icon className="h-5 w-5" />
                </span>
                <h3 className="mt-4 text-lg font-semibold">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{step.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------- Partner CTA ---------------- */}
      <section className="container-x pt-10">
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="relative overflow-hidden rounded-4xl bg-forest-800 p-7 text-cream-50 sm:p-9">
            <div className="absolute -right-10 -top-10 h-44 w-44 rounded-full bg-maize-400/15 blur-2xl" />
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11.5px] font-bold text-maize-300"><Store className="h-3.5 w-3.5" /> For merchants</span>
            <h3 className="mt-4 font-display text-2xl font-semibold text-cream-50 sm:text-3xl">Sell more — across every category.</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-cream-200/80">Restaurants, supermarkets, shops and service providers: manage your catalogue, orders and availability from one dashboard, with transparent commissions and reliable payouts.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/partners" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-maize-400 px-5 text-sm font-bold text-forest-950 transition hover:bg-maize-300">
                Become a partner <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/restaurant/orders" className="inline-flex h-11 items-center rounded-2xl border border-white/20 px-5 text-sm font-bold text-cream-50 transition hover:bg-white/10">
                Partner sign in
              </Link>
            </div>
          </div>
          <div className="relative overflow-hidden rounded-4xl bg-clay-500 p-7 text-white sm:p-9">
            <div className="absolute -bottom-12 -right-8 h-48 w-48 rounded-full bg-forest-950/15 blur-2xl" />
            <span className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-[11.5px] font-bold"><Bike className="h-3.5 w-3.5" /> For riders</span>
            <h3 className="mt-4 font-display text-2xl font-semibold text-white sm:text-3xl">Earn on every delivery.</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-white/85">Ride by bicycle, motorcycle or car. Go online when it suits you, accept offers near you and get paid weekly — with clear earnings for every trip.</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link to="/rider/apply" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-forest-900 px-5 text-sm font-bold text-cream-50 transition hover:bg-forest-950">
                Start riding <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/rider" className="inline-flex h-11 items-center rounded-2xl border border-white/25 px-5 text-sm font-bold text-white transition hover:bg-white/10">
                Rider sign in
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ---------------- Trust strip ---------------- */}
      <section className="container-x pt-10">
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 rounded-3xl border border-forest-900/[0.07] bg-white/60 px-6 py-5 text-[13px] font-semibold text-ink-soft">
          <span className="inline-flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-forest-700" /> Secure payments — never simulated</span>
          <span className="inline-flex items-center gap-2"><Sparkles className="h-4 w-4 text-forest-700" /> Vetted local merchants</span>
          <span className="inline-flex items-center gap-2"><Bike className="h-4 w-4 text-forest-700" /> Verified riders</span>
          <span className="inline-flex items-center gap-2"><MapPin className="h-4 w-4 text-forest-700" /> Landmark-first addresses</span>
        </div>
      </section>
    </div>
  );
}
