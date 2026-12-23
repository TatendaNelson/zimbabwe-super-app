import { useState } from 'react';
import { Link, Navigate, Outlet, useOutletContext } from 'react-router-dom';
import { BarChart3, CircleAlert, Clock, Hourglass, LifeBuoy, RefreshCw, Settings, Store, UtensilsCrossed } from 'lucide-react';
import { get } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDateTime, money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { RestaurantProfile } from '../../lib/types';
import { Brand } from '../../components/Brand';
import { PortalLayout, type PortalNavItem } from '../../components/PortalLayout';
import { Alert, Button, ErrorState, PageLoader, cx } from '../../components/ui';

export interface RestaurantPortalContext {
  restaurant: RestaurantProfile;
  refresh: () => Promise<void>;
}

export function useRestaurantPortal(): RestaurantPortalContext {
  return useOutletContext<RestaurantPortalContext>();
}

function StatusScreen({ profile, onRefresh, refreshing }: { profile: RestaurantProfile; onRefresh: () => void; refreshing: boolean }) {
  const { user, logout } = useAuth();
  const pending = profile.status === 'pending';
  const rejected = profile.status === 'rejected';
  const suspended = profile.status === 'suspended';

  return (
    <div className="min-h-screen bg-cream-100">
      <header className="border-b border-forest-900/[0.06] bg-cream-100/90 glass">
        <div className="container-x flex h-16 items-center justify-between">
          <Brand size={32} />
          <div className="flex items-center gap-3 text-[13px] font-semibold text-ink-soft">
            <span className="hidden sm:inline">{user?.fullName}</span>
            <Link to="/" className="font-bold text-forest-700 hover:text-clay-600">Back to Zimbabwe Super App</Link>
          </div>
        </div>
      </header>
      <div className="container-x max-w-2xl py-10 sm:py-14">
        <div className="card overflow-hidden">
          <div className={cx('px-6 py-8 text-center sm:px-10', rejected ? 'bg-red-50' : suspended ? 'bg-maize-50' : 'bg-forest-800 text-cream-50')}>
            <span className={cx('mx-auto grid h-16 w-16 place-items-center rounded-full', rejected ? 'bg-red-100 text-red-600' : suspended ? 'bg-maize-200 text-maize-900' : 'bg-maize-400 text-forest-950')}>
              {rejected ? <CircleAlert className="h-8 w-8" /> : suspended ? <CircleAlert className="h-8 w-8" /> : <Hourglass className="h-8 w-8" />}
            </span>
            <h1 className={cx('mt-4 font-display text-2xl font-semibold sm:text-3xl', pending && 'text-cream-50')}>
              {pending ? 'Your application is under review' : rejected ? 'Your application needs changes' : 'Your restaurant is paused'}
            </h1>
            <p className={cx('mx-auto mt-2 max-w-md text-sm leading-relaxed', pending ? 'text-cream-200/85' : 'text-ink-soft')}>
              {pending
                ? 'Thanks for applying to sell on Zimbabwe Super App. Our Harare operations team reviews every kitchen by hand — usually within one working day. We’ll notify you here and on WhatsApp as soon as there’s a decision.'
                : rejected
                  ? profile.rejectionReason || 'Please review your details and resubmit your application.'
                  : profile.rejectionReason || 'This restaurant has been temporarily suspended. Contact Zimbabwe Super App operations for details.'}
            </p>
          </div>
          <div className="space-y-5 px-6 py-6 sm:px-10">
            <dl className="grid gap-4 rounded-2xl bg-cream-100 p-4 text-sm sm:grid-cols-2">
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Restaurant</dt><dd className="mt-0.5 font-extrabold text-forest-900">{profile.name}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Cuisines</dt><dd className="mt-0.5 font-semibold text-ink-soft">{profile.cuisines.join(', ')}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Pickup address</dt><dd className="mt-0.5 font-semibold text-ink-soft">{profile.addressLine}, {profile.suburb}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Payout method</dt><dd className="mt-0.5 font-semibold capitalize text-ink-soft">{profile.payoutMethod || '—'}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Submitted</dt><dd className="mt-0.5 font-semibold text-ink-soft">{formatDateTime(profile.createdAt)}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Commission on approval</dt><dd className="mt-0.5 font-semibold text-ink-soft">{Math.round(profile.commissionRate * 1000) / 10}% of food subtotal</dd></div>
            </dl>

            {pending ? (
              <Alert tone="info">
                While you wait, you can prepare your menu, photos and prices — you&apos;ll be able to add them the moment you&apos;re approved. Minimum order on your storefront will be {money(profile.minOrderCents)} with a {profile.deliveryRadiusKm} km delivery radius.
              </Alert>
            ) : null}

            <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              {pending ? (
                <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={onRefresh}>Check status again</Button>
              ) : null}
              {rejected ? (
                <Link to="/restaurant/apply" className="inline-flex h-11 items-center justify-center rounded-2xl bg-clay-500 px-5 text-sm font-bold text-white hover:bg-clay-600">Update &amp; resubmit application</Link>
              ) : null}
              {suspended ? (
                <Link to="/support" className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-forest-800 px-5 text-sm font-bold text-cream-50 hover:bg-forest-900"><LifeBuoy className="h-4 w-4" /> Contact support</Link>
              ) : null}
              <button type="button" onClick={() => void logout().then(() => { window.location.href = '/'; })} className="inline-flex h-11 items-center justify-center rounded-2xl px-5 text-sm font-bold text-ink-soft hover:bg-forest-900/[0.05]">Sign out</button>
            </div>
            <p className="text-center text-[12px] text-ink-mute">Questions about your application? <Link to="/support" className="link">Message the partner team</Link>.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RestaurantPortal() {
  const appReq = useAsync(() => get<{ application: RestaurantProfile | null }>('/restaurant/application'), []);
  const [refreshing, setRefreshing] = useState(false);
  const app = appReq.data?.application || null;

  if (appReq.loading && !appReq.data) {
    return (
      <div className="grid min-h-screen place-items-center bg-cream-100">
        <div className="text-center">
          <Brand size={40} className="mb-4" />
          <PageLoader label="Opening your partner dashboard…" />
        </div>
      </div>
    );
  }
  if (appReq.error) {
    return (
      <div className="container-x max-w-lg py-16">
        <ErrorState message={appReq.error} onRetry={appReq.refetch} />
      </div>
    );
  }
  if (!app) return <Navigate to="/restaurant/apply" replace />;
  if (app.status !== 'approved') {
    return (
      <StatusScreen
        profile={app}
        refreshing={refreshing}
        onRefresh={async () => {
          setRefreshing(true);
          await appReq.refetch();
          setRefreshing(false);
        }}
      />
    );
  }

  const nav: PortalNavItem[] = [
    { to: '/restaurant/orders', label: 'Orders', icon: Store, group: 'Kitchen' },
    { to: '/restaurant/menu', label: 'Menu & deals', icon: UtensilsCrossed },
    { to: '/restaurant/insights', label: 'Insights & reviews', icon: BarChart3, group: 'Grow' },
    { to: '/restaurant/settings', label: 'Settings & payouts', icon: Settings, group: 'Manage' },
  ];

  return (
    <PortalLayout
      portalName="Partner dashboard"
      portalHint={`${app.name} · ${app.isOpen ? 'Open' : 'Closed'}`}
      nav={nav}
      accent="forest"
    >
      <Outlet context={{ restaurant: app, refresh: async () => { await appReq.refetch(); } } satisfies RestaurantPortalContext} />
    </PortalLayout>
  );
}
