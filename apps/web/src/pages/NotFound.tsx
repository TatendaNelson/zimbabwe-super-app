import { Link } from 'react-router-dom';
import { ArrowLeft, Bike, LifeBuoy, Store } from 'lucide-react';
import { Brand } from '../components/Brand';

export default function NotFoundPage() {
  return (
    <div className="min-h-[70vh] bg-cream-100">
      <div className="container-x flex max-w-2xl flex-col items-center py-16 text-center sm:py-24">
        <Brand size={40} showTag />
        <p className="eyebrow mt-10">Error 404</p>
        <h1 className="mt-2 font-display text-4xl font-semibold text-forest-900 sm:text-5xl">This page has been eaten.</h1>
        <p className="mt-3 max-w-md text-[15px] leading-relaxed text-ink-soft">
          We couldn&apos;t find the page you were looking for. It may have moved, or the link might be mistyped. Let&apos;s get you back to something delicious.
        </p>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link to="/" className="inline-flex h-12 items-center gap-2 rounded-2xl bg-clay-500 px-6 text-sm font-bold text-white shadow-glow transition hover:bg-clay-600">
            <ArrowLeft className="h-4 w-4" /> Back to home
          </Link>
          <Link to="/support" className="inline-flex h-12 items-center gap-2 rounded-2xl border border-forest-900/15 bg-white px-6 text-sm font-bold text-forest-900 transition hover:border-forest-900/30">
            <LifeBuoy className="h-4 w-4" /> Get help
          </Link>
        </div>

        <div className="mt-12 grid w-full gap-3 sm:grid-cols-2">
          <Link to="/partners" className="card-flat flex items-center gap-3 px-4 py-3.5 text-left transition hover:border-forest-900/25">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-forest-50 text-forest-700">
              <Store size={18} />
            </span>
            <span>
              <span className="block text-sm font-bold text-forest-900">Partner with Zimbabwe Super App</span>
              <span className="block text-xs text-ink-mute">Restaurants and kitchens</span>
            </span>
          </Link>
          <Link to="/rider/apply" className="card-flat flex items-center gap-3 px-4 py-3.5 text-left transition hover:border-forest-900/25">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-maize-100 text-maize-800">
              <Bike size={18} />
            </span>
            <span>
              <span className="block text-sm font-bold text-forest-900">Become a rider</span>
              <span className="block text-xs text-ink-mute">Earn on your own schedule</span>
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
}
