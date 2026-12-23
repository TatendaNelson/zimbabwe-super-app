import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Heart, MapPin, Star, Trash2 } from 'lucide-react';
import { del, get } from '../../lib/api';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { RestaurantCard } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Skeleton } from '../../components/ui';

interface FavouriteRestaurant {
  id: string;
  name: string;
  slug: string;
  description: string;
  cuisines: string[];
  logoUrl: string | null;
  coverUrl: string | null;
  suburb: string;
  rating: number;
  ratingCount: number;
  prepTimeMinutes: number;
  minOrderCents: number;
  isFeatured: boolean;
}

export default function FavouritesPage() {
  const toast = useToast();
  const [removing, setRemoving] = useState<string | null>(null);
  const favReq = useAsync(() => get<{ restaurantIds: string[]; restaurants: FavouriteRestaurant[] }>('/me/favourites'), []);
  const restaurants = favReq.data?.restaurants || [];

  async function remove(r: FavouriteRestaurant) {
    setRemoving(r.id);
    try {
      await del(`/me/favourites/${r.id}`);
      favReq.setData((prev) => (prev ? { restaurantIds: prev.restaurantIds.filter((id) => id !== r.id), restaurants: prev.restaurants.filter((x) => x.id !== r.id) } : prev));
      toast.success('Removed from favourites', `${r.name} is no longer saved.`);
    } catch {
      toast.error('Could not remove favourite');
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="container-x max-w-5xl py-6 sm:py-8">
      <p className="eyebrow">Saved for later</p>
      <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Favourites</h1>
      <p className="mt-2 text-sm text-ink-soft">The kitchens you keep coming back to — one tap away.</p>

      <div className="mt-6">
        {favReq.loading && !favReq.data ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-40 w-full rounded-3xl" />)}
          </div>
        ) : favReq.error ? (
          <ErrorState message={favReq.error} onRetry={favReq.refetch} />
        ) : restaurants.length === 0 ? (
          <EmptyState
            icon={Heart}
            title="No favourites yet"
            description="Tap the heart on any kitchen to save it here for next time."
            action={<Link to="/"><Button>Discover kitchens</Button></Link>}
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {restaurants.map((r) => (
              <div key={r.id} className="card group flex gap-4 overflow-hidden p-3.5">
                <Link to={`/restaurant/${r.slug}`} className="relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-cream-200">
                  <img src={r.coverUrl || r.logoUrl || '/images/food/sadza-stew.jpg'} alt={r.name} loading="lazy" className="h-full w-full object-cover transition duration-500 group-hover:scale-105" />
                </Link>
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <Link to={`/restaurant/${r.slug}`} className="min-w-0">
                      <h3 className="truncate font-display text-lg font-semibold leading-tight text-forest-900 hover:text-forest-700">{r.name}</h3>
                      <p className="mt-0.5 truncate text-[12.5px] font-medium text-ink-mute">{r.cuisines.slice(0, 3).join(' · ')} · {r.suburb}</p>
                    </Link>
                    <button type="button" onClick={() => void remove(r)} disabled={removing === r.id} className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-clay-500 transition hover:bg-clay-50 disabled:opacity-50" aria-label={`Remove ${r.name} from favourites`}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-ink-soft">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-forest-50 px-2 py-0.5 text-forest-900"><Star className="h-3.5 w-3.5 fill-maize-400 text-maize-400" /> {r.rating > 0 ? r.rating.toFixed(1) : 'New'}</span>
                    <span>{r.prepTimeMinutes} min prep</span>
                    <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" /> {r.suburb}</span>
                    {r.isFeatured ? <Badge tone="maize">Featured</Badge> : null}
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2 pt-2.5">
                    <span className="text-[12px] font-medium text-ink-mute">Min. order {money(r.minOrderCents)}</span>
                    <Link to={`/restaurant/${r.slug}`} className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-forest-800 px-3.5 text-[13px] font-bold text-cream-50 transition hover:bg-forest-900">
                      Order <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
