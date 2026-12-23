import { useState } from 'react';
import { Link, Navigate, Outlet, useOutletContext } from 'react-router-dom';
import { CircleAlert, History, Hourglass, LifeBuoy, Navigation, RefreshCw, UserRound, Wallet } from 'lucide-react';
import { get } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { formatDate, formatDateTime, VEHICLE_EMOJI, VEHICLE_LABELS } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { DriverProfile } from '../../lib/types';
import { Brand } from '../../components/Brand';
import { PortalLayout, type PortalNavItem } from '../../components/PortalLayout';
import { Button, ErrorState, PageLoader, cx } from '../../components/ui';

export interface DriverPortalContext {
  driver: DriverProfile;
  refresh: () => Promise<void>;
}

export function useDriverPortal(): DriverPortalContext {
  return useOutletContext<DriverPortalContext>();
}

function StatusScreen({ profile, onRefresh, refreshing }: { profile: DriverProfile; onRefresh: () => void; refreshing: boolean }) {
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
            <Link to="/" className="font-bold text-forest-700 hover:text-clay-600">
              Back to Zimbabwe Super App
            </Link>
          </div>
        </div>
      </header>
      <div className="container-x max-w-2xl py-10 sm:py-14">
        <div className="card overflow-hidden">
          <div className={cx('px-6 py-8 text-center sm:px-10', rejected ? 'bg-red-50' : suspended ? 'bg-maize-50' : 'bg-forest-800 text-cream-50')}>
            <span className={cx('mx-auto grid h-16 w-16 place-items-center rounded-full', rejected ? 'bg-red-100 text-red-600' : suspended ? 'bg-maize-200 text-maize-900' : 'bg-maize-400 text-forest-950')}>
              {pending ? <Hourglass className="h-8 w-8" /> : <CircleAlert className="h-8 w-8" />}
            </span>
            <h1 className={cx('mt-4 font-display text-2xl font-semibold sm:text-3xl', pending && 'text-cream-50')}>
              {pending ? 'Your rider application is under review' : rejected ? 'Your application needs changes' : 'Your rider account is paused'}
            </h1>
            <p className={cx('mx-auto mt-2 max-w-md text-sm leading-relaxed', pending ? 'text-cream-200/85' : 'text-ink-soft')}>
              {pending
                ? 'Thanks for applying to ride with Zimbabwe Super App. Our Harare operations team checks IDs, licences and vehicle papers by hand — usually within one working day. We’ll notify you here and on WhatsApp as soon as there’s a decision.'
                : rejected
                  ? profile.rejectionReason || 'Please review your documents and resubmit your application.'
                  : profile.rejectionReason || 'This rider account has been temporarily suspended. Contact Zimbabwe Super App operations for details.'}
            </p>
          </div>
          <div className="space-y-5 px-6 py-6 sm:px-10">
            <dl className="grid gap-4 rounded-2xl bg-cream-100 p-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Rider</dt>
                <dd className="mt-0.5 font-extrabold text-forest-900">{profile.fullName}</dd>
              </div>
              <div>
                <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Vehicle</dt>
                <dd className="mt-0.5 font-semibold text-ink-soft">
                  {VEHICLE_EMOJI[profile.vehicleType]} {VEHICLE_LABELS[profile.vehicleType] || profile.vehicleType}
                  {profile.vehicleRegistration ? ` · ${profile.vehicleRegistration}` : ''}
                </dd>
              </div>
              <div>
                <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Payout method</dt>
                <dd className="mt-0.5 font-semibold capitalize text-ink-soft">{profile.payoutMethod || '—'}</dd>
              </div>
              <div>
                <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Submitted</dt>
                <dd className="mt-0.5 font-semibold text-ink-soft">{formatDateTime(profile.createdAt)}</dd>
              </div>
            </dl>

            {pending ? (
              <div className="rounded-2xl border border-sky-200 bg-sky-50 px-4 py-3 text-[13px] leading-relaxed text-sky-900">
                While you wait, make sure location services are enabled on your phone and that you can sign in to EcoCash, InnBucks or your bank app — you’ll need one of them to receive earnings.
              </div>
            ) : null}

            <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              {pending ? (
                <Button variant="secondary" icon={RefreshCw} loading={refreshing} onClick={onRefresh}>
                  Check status again
                </Button>
              ) : null}
              {rejected ? (
                <Link to="/rider/apply" className="inline-flex h-11 items-center justify-center rounded-2xl bg-clay-500 px-5 text-sm font-bold text-white hover:bg-clay-600">
                  Update &amp; resubmit application
                </Link>
              ) : null}
              {suspended ? (
                <Link to="/support" className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl bg-forest-800 px-5 text-sm font-bold text-cream-50 hover:bg-forest-900">
                  <LifeBuoy className="h-4 w-4" /> Contact support
                </Link>
              ) : null}
              <button
                type="button"
                onClick={() => void logout().then(() => { window.location.href = '/'; })}
                className="inline-flex h-11 items-center justify-center rounded-2xl px-5 text-sm font-bold text-ink-soft hover:bg-forest-900/[0.05]"
              >
                Sign out
              </button>
            </div>
            <p className="text-center text-[12px] text-ink-mute">Questions about your application? <Link to="/support" className="link">Message the rider team</Link>.</p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DriverPortal() {
  const appReq = useAsync(() => get<{ application: DriverProfile | null }>('/driver/application'), []);
  const [refreshing, setRefreshing] = useState(false);
  const app = appReq.data?.application || null;

  if (appReq.loading && !appReq.data) {
    return (
      <div className="grid min-h-screen place-items-center bg-cream-100">
        <div className="text-center">
          <Brand size={40} className="mb-4" />
          <PageLoader label="Opening your rider app…" />
        </div>
      </div>
    );
  }
  if (appReq.error) {
    return (
      <div className="container-x max-w-lg py-16">
        <ErrorState message={appReq.error} onRetry={() => void appReq.refetch()} />
      </div>
    );
  }
  if (!app) return <Navigate to="/rider/apply" replace />;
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
    { to: '/rider', label: 'Deliveries', icon: Navigation, end: true, group: 'Ride' },
    { to: '/rider/earnings', label: 'Earnings', icon: Wallet },
    { to: '/rider/history', label: 'History', icon: History },
    { to: '/rider/profile', label: 'Profile & documents', icon: UserRound, group: 'Account' },
  ];

  return (
    <PortalLayout
      portalName="Rider app"
      portalHint={`${app.fullName.split(' ')[0]} · ${app.isOnline ? 'Online' : 'Offline'} · ${VEHICLE_LABELS[app.vehicleType] || app.vehicleType}`}
      nav={nav}
      accent="maize"
    >
      <Outlet context={{ driver: app, refresh: async () => { await appReq.refetch(); } } satisfies DriverPortalContext} />
    </PortalLayout>
  );
}
