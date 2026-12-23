import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, X, type LucideIcon } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Brand } from './Brand';
import { NotificationBell } from './NotificationBell';
import { cx } from './ui';

export interface PortalNavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badge?: number;
  group?: string;
}

interface PortalLayoutProps {
  portalName: string;
  portalHint?: string;
  nav: PortalNavItem[];
  accent?: 'forest' | 'clay' | 'maize';
  /** Optional content (e.g. an Outlet with context). Defaults to a plain Outlet. */
  children?: ReactNode;
}

export function PortalLayout({ portalName, portalHint, nav, accent = 'forest', children }: PortalLayoutProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  const accentClasses = {
    forest: 'bg-forest-800 text-maize-300',
    clay: 'bg-clay-500 text-white',
    maize: 'bg-maize-400 text-forest-950',
  }[accent];

  const sidebar = (
    <div className="flex h-full flex-col bg-forest-900 text-cream-100">
      <div className="flex items-center justify-between px-5 pb-4 pt-5">
        <Brand light size={34} />
        <button type="button" onClick={() => setOpen(false)} className="grid h-9 w-9 place-items-center rounded-full text-cream-200 hover:bg-white/10 lg:hidden" aria-label="Close menu">
          <X className="h-5 w-5" />
        </button>
      </div>
      <div className="px-5">
        <div className={cx('rounded-2xl px-3 py-2.5', accentClasses)}>
          <p className="text-[13px] font-extrabold leading-tight">{portalName}</p>
          {portalHint ? <p className="mt-0.5 text-[11px] font-medium opacity-80">{portalHint}</p> : null}
        </div>
      </div>

      <nav className="mt-4 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4" aria-label={`${portalName} navigation`}>
        {nav.map((item, idx) => {
          const showGroup = item.group && (idx === 0 || nav[idx - 1]?.group !== item.group);
          return (
            <div key={item.to}>
              {showGroup ? <p className="mb-1 mt-4 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-cream-200/45 first:mt-0">{item.group}</p> : null}
              <NavLink
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cx(
                    'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-bold transition',
                    isActive ? 'bg-white/[0.12] text-white shadow-inner' : 'text-cream-200/75 hover:bg-white/[0.06] hover:text-white',
                  )
                }
              >
                <item.icon className="h-[18px] w-[18px] shrink-0" />
                <span className="flex-1">{item.label}</span>
                {item.badge ? <span className="grid h-5 min-w-[20px] place-items-center rounded-full bg-clay-500 px-1 text-[10.5px] font-extrabold text-white">{item.badge > 99 ? '99+' : item.badge}</span> : null}
              </NavLink>
            </div>
          );
        })}
      </nav>

      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-extrabold text-maize-300">{user?.fullName.slice(0, 1).toUpperCase() || '?'}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-bold text-white">{user?.fullName}</p>
            <p className="truncate text-[11px] text-cream-200/60">{user?.phone || user?.email}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              await logout();
              navigate('/');
            }}
            className="grid h-9 w-9 place-items-center rounded-full text-cream-200/70 transition hover:bg-white/10 hover:text-white"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-cream-100">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 lg:block">{sidebar}</aside>

      {/* Mobile drawer */}
      {open ? (
        <div className="fixed inset-0 z-[800] lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-forest-950/55 backdrop-blur-[2px] animate-fade-in" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-[280px] shadow-lift animate-fade-in">{sidebar}</aside>
        </div>
      ) : null}

      <div className="lg:pl-64">
        {/* Mobile top bar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-forest-900/[0.07] glass px-4 lg:hidden">
          <button type="button" onClick={() => setOpen(true)} className="grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/[0.06]" aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          <Brand size={30} />
          <NotificationBell />
        </header>

        {/* Desktop utility strip */}
        <div className="sticky top-0 z-30 hidden h-14 items-center justify-between border-b border-forest-900/[0.06] glass px-8 lg:flex">
          <p className="text-[12.5px] font-semibold text-ink-mute">
            {portalName}
            {portalHint ? <span className="text-ink-mute/70"> · {portalHint}</span> : null}
          </p>
          <div className="flex items-center gap-2">
            <NotificationBell />
          </div>
        </div>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children ?? <Outlet />}</main>
      </div>
    </div>
  );
}
