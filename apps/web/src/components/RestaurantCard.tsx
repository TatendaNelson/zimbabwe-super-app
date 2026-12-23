import { Link } from 'react-router-dom';
import { Bike, Clock, Heart, MapPin, Star, Tag } from 'lucide-react';
import type { RestaurantCard as RestaurantCardType } from '../lib/types';
import { money } from '../lib/format';
import { cx } from './ui';

interface Props {
  restaurant: RestaurantCardType;
  favourite?: boolean;
  onToggleFavourite?: (restaurant: RestaurantCardType) => void;
  compact?: boolean;
}

export function RestaurantCard({ restaurant: r, favourite, onToggleFavourite, compact }: Props) {
  const cover = r.coverUrl || r.logoUrl || '/images/food/sadza-stew.jpg';
  return (
    <Link to={`/restaurant/${r.slug}`} className={cx('group card relative flex flex-col overflow-hidden transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lift', !r.isOpen && 'opacity-[0.82]')}>
      <div className={cx('relative overflow-hidden bg-cream-200', compact ? 'aspect-[16/9]' : 'aspect-[16/10]')}>
        <img
          src={cover}
          alt={r.name}
          loading="lazy"
          decoding="async"
          className={cx('h-full w-full object-cover transition duration-700 group-hover:scale-[1.04]', !r.isOpen && 'grayscale-[65%]')}
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).src = '/images/food/sadza-stew.jpg';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-forest-950/65 via-forest-950/5 to-transparent" />

        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          {r.vertical !== 'food' ? (
            <span className="inline-flex items-center rounded-full bg-forest-900/85 px-2.5 py-1 text-[11px] font-extrabold text-cream-50 backdrop-blur-sm">{r.vertical === 'retail' ? 'Retail' : r.vertical === 'services' ? 'Services' : 'Groceries'}</span>
          ) : null}
          {r.isFeatured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-maize-400 px-2.5 py-1 text-[11px] font-extrabold text-forest-950 shadow-sm">
              <Star className="h-3 w-3 fill-forest-950" /> Featured
            </span>
          ) : null}
          {r.hasDeals ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-clay-500 px-2.5 py-1 text-[11px] font-extrabold text-white shadow-sm">
              <Tag className="h-3 w-3" /> Deals
            </span>
          ) : null}
        </div>

        {onToggleFavourite ? (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleFavourite(r);
            }}
            className={cx(
              'absolute right-3 top-3 grid h-9 w-9 place-items-center rounded-full backdrop-blur transition active:scale-90',
              favourite ? 'bg-white text-clay-500 shadow' : 'bg-forest-950/35 text-white hover:bg-forest-950/55',
            )}
            aria-label={favourite ? `Remove ${r.name} from favourites` : `Save ${r.name} to favourites`}
            aria-pressed={favourite}
          >
            <Heart className={cx('h-[18px] w-[18px]', favourite && 'fill-clay-500')} />
          </button>
        ) : null}

        {!r.isOpen ? (
          <span className="absolute bottom-3 right-3 rounded-full bg-forest-950/85 px-3 py-1 text-[11.5px] font-bold text-cream-50">Closed now</span>
        ) : r.etaMinutes ? (
          <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11.5px] font-extrabold text-forest-900 shadow-sm">
            <Clock className="h-3.5 w-3.5 text-clay-500" /> {r.etaMinutes} min
          </span>
        ) : null}

        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-cream-50 bg-white text-base font-extrabold text-forest-900 shadow">
            {r.logoUrl ? <img src={r.logoUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : r.name.slice(0, 1)}
          </span>
          <span className="rounded-full bg-forest-950/45 px-2.5 py-1 text-[11.5px] font-bold text-cream-50 backdrop-blur-sm">{r.suburb}</span>
        </div>
      </div>

      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="font-display text-[19px] font-semibold leading-tight text-forest-900 group-hover:text-forest-700">{r.name}</h3>
          <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-forest-50 px-2 py-1 text-[12.5px] font-extrabold text-forest-900">
            <Star className="h-3.5 w-3.5 fill-maize-400 text-maize-400" />
            {r.rating > 0 ? r.rating.toFixed(1) : 'New'}
            {r.ratingCount > 0 ? <span className="font-semibold text-ink-mute">({r.ratingCount})</span> : null}
          </span>
        </div>
        <p className="mt-1 text-[13px] font-medium text-ink-mute">
          {r.cuisines.slice(0, 3).join(' · ')}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] font-semibold text-ink-soft">
          <span className="inline-flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-forest-600" /> {r.prepTimeMinutes} min prep
          </span>
          <span className="inline-flex items-center gap-1">
            <Bike className="h-3.5 w-3.5 text-forest-600" />
            {r.deliveryFeeCents !== null ? `${money(r.deliveryFeeCents)} delivery` : 'Fee at checkout'}
          </span>
          {r.distanceKm !== null ? (
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 text-forest-600" /> {r.distanceKm.toFixed(1)} km
            </span>
          ) : null}
        </div>

        {r.popularItems.length > 0 ? (
          <p className="mt-3 line-clamp-1 border-t border-dashed border-forest-900/10 pt-3 text-[12.5px] text-ink-mute">
            <span className="font-bold text-forest-800">Popular:</span> {r.popularItems.slice(0, 2).map((p) => p.name).join(', ')}
          </p>
        ) : r.description ? (
          <p className="mt-3 line-clamp-1 border-t border-dashed border-forest-900/10 pt-3 text-[12.5px] text-ink-mute">{r.description}</p>
        ) : null}
      </div>
    </Link>
  );
}
