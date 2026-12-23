import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, ClipboardList, Heart, Home, LogOut, MapPin, Package, Search, ShoppingBag, Store, Bike, ShieldCheck, User as UserIcon, LifeBuoy, Bell } from 'lucide-react';
import { useAuth, homeForRole } from '../lib/auth';
import { useCart } from '../lib/cart';
import { get } from '../lib/api';
import type { Address } from '../lib/types';
import { Brand } from './Brand';
import { CartDrawer } from './CartDrawer';
import { NotificationBell } from './NotificationBell';
import { cx, useClickOutside } from './ui';

function AccountMenu() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useClickOutside<HTMLDivElement>(() => setOpen(false));

  if (!user) {
    return (
      <Link to="/login" className="hidden h-10 items-center rounded-full bg-forest-800 px-4 text-sm font-bold text-cream-50 transition hover:bg-forest-900 sm:inline-flex">
        Sign in
      </Link>
    );
  }

  const roleLink =
    user.role === 'admin'
      ? { to: '/admin', label: 'Admin console', icon: ShieldCheck }
      : user.role === 'restaurant_owner' || user.role === 'restaurant_staff'
        ? { to: '/restaurant/orders', label: 'Partner dashboard', icon: Store }
        : user.role === 'driver'
          ? { to: '/rider', label: 'Rider app', icon: Bike }
          : null;

  return (
    <div className="relative" ref={ref}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1.5 rounded-full p-0.5 pr-1 transition hover:bg-forest-900/[0.05]" aria-label="Account menu" aria-expanded={open}>
        <span className="grid h-9 w-9 place-items-center rounded-full bg-forest-800 text-sm font-extrabold text-cream-50">
          {user.avatarUrl ? <img src={user.avatarUrl} alt="" className="h-full w-full rounded-full object-cover" /> : user.fullName.slice(0, 1).toUpperCase()}
        </span>
        <ChevronDown className="h-4 w-4 text-ink-mute" />
      </button>
      {open ? (
        <div className="absolute right-0 top-12 z-50 w-64 overflow-hidden rounded-3xl border border-forest-900/10 bg-white shadow-lift animate-fade-up">
          <div className="border-b border-forest-900/[0.07] px-4 py-3">
            <p className="truncate text-sm font-bold text-forest-900">{user.fullName}</p>
            <p className="truncate text-xs text-ink-mute">{user.phone || user.email}</p>
          </div>
          <div className="p-1.5">
            {roleLink ? (
              <Link to={roleLink.to} onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-forest-900 hover:bg-cream-100">
                <roleLink.icon className="h-4 w-4 text-clay-500" /> {roleLink.label}
              </Link>
            ) : null}
            {[
              { to: '/parcel', label: 'Send a parcel', icon: Package },
              { to: '/orders', label: 'My orders', icon: ClipboardList },
              { to: '/favourites', label: 'Favourites', icon: Heart },
              { to: '/addresses', label: 'Delivery addresses', icon: MapPin },
              { to: '/notifications', label: 'Notifications', icon: Bell },
              { to: '/support', label: 'Help & support', icon: LifeBuoy },
              { to: '/account', label: 'Account settings', icon: UserIcon },
            ].map((item) => (
              <Link key={item.to} to={item.to} onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-forest-900 hover:bg-cream-100">
                <item.icon className="h-4 w-4 text-forest-700" /> {item.label}
              </Link>
            ))}
            {!roleLink ? (
              <Link to="/partners" onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold text-forest-900 hover:bg-cream-100">
                <Store className="h-4 w-4 text-forest-700" /> Partner with Zimbabwe Super App
              </Link>
            ) : null}
          </div>
          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await logout();
              navigate('/');
            }}
            className="flex w-full items-center gap-2.5 border-t border-forest-900/[0.07] px-4 py-3 text-sm font-bold text-clay-600 hover:bg-clay-50"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function CustomerLayout() {
  const { user } = useAuth();
  const cart = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [cartOpen, setCartOpen] = useState(false);
  const [address, setAddress] = useState<Address | null>(null);
  const [q, setQ] = useState(params.get('q') || '');

  useEffect(() => {
    setQ(location.pathname === '/' ? params.get('q') || '' : '');
  }, [params, location.pathname]);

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
    return () => {
      active = false;
    };
  }, [user, location.pathname]);

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    const term = q.trim();
    navigate(term ? `/?q=${encodeURIComponent(term)}` : '/');
  }

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    cx('rounded-full px-3.5 py-2 text-sm font-bold transition', isActive ? 'bg-forest-800 text-cream-50' : 'text-forest-900 hover:bg-forest-900/[0.06]');

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-forest-900/[0.06] glass">
        <div className="container-x flex h-16 items-center gap-3 sm:gap-5">
          <Link to="/" aria-label="Zimbabwe Super App home" className="shrink-0">
            <Brand size={34} />
          </Link>

          <Link to="/addresses" className="hidden min-w-0 items-center gap-1.5 rounded-full border border-forest-900/10 bg-white/70 px-3 py-2 text-left transition hover:border-forest-900/25 lg:flex lg:max-w-[220px]">
            <MapPin className="h-4 w-4 shrink-0 text-clay-500" />
            <span className="min-w-0">
              <span className="block text-[10px] font-bold uppercase leading-none tracking-wider text-ink-mute">Deliver to</span>
              <span className="block truncate text-[13px] font-bold leading-tight text-forest-900">{address ? `${address.label} · ${address.suburb}` : 'Harare'}</span>
            </span>
          </Link>

          <form onSubmit={submitSearch} className="relative hidden flex-1 md:block" role="search">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-mute" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search food, groceries, shops, services…"
              className="h-11 w-full rounded-full border border-forest-900/10 bg-white/80 pl-11 pr-4 text-sm text-ink placeholder:text-ink-mute/80 focus:border-forest-700 focus:outline-none focus:ring-4 focus:ring-forest-700/10"
              aria-label="Search merchants and products"
            />
          </form>

          <nav className="ml-auto hidden items-center gap-1 lg:flex">
            <NavLink to="/" end className={navLinkClass}>
              Discover
            </NavLink>
            <NavLink to="/parcel" className={navLinkClass}>
              Parcel &amp; Courier
            </NavLink>
            <NavLink to="/?deals=true" className={() => cx('rounded-full px-3.5 py-2 text-sm font-bold transition', params.get('deals') === 'true' ? 'bg-forest-800 text-cream-50' : 'text-forest-900 hover:bg-forest-900/[0.06]')}>
              Offers
            </NavLink>
            <NavLink to="/partners" className={navLinkClass}>
              Partner with us
            </NavLink>
          </nav>

          <div className="ml-auto flex items-center gap-0.5 lg:ml-1">
            <Link to="/orders" className="grid h-10 w-10 place-items-center rounded-full text-forest-900 transition hover:bg-forest-900/[0.06] md:hidden" aria-label="My orders">
              <ClipboardList className="h-5 w-5" />
            </Link>
            <NotificationBell viewAllTo="/notifications" orderLinkBase="/orders" />
            <button type="button" onClick={() => setCartOpen(true)} className="relative grid h-10 w-10 place-items-center rounded-full text-forest-900 transition hover:bg-forest-900/[0.06]" aria-label={`Basket, ${cart.itemCount} items`}>
              <ShoppingBag className="h-5 w-5" />
              {cart.itemCount > 0 ? (
                <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-clay-500 px-1 text-[10px] font-extrabold leading-none text-white">{cart.itemCount > 99 ? '99+' : cart.itemCount}</span>
              ) : null}
            </button>
            <div className="hidden sm:block">
              <AccountMenu />
            </div>
            <Link to={user ? homeForRole(user.role) : '/login'} className="grid h-10 w-10 place-items-center rounded-full text-forest-900 hover:bg-forest-900/[0.06] sm:hidden" aria-label={user ? 'Account' : 'Sign in'}>
              <UserIcon className="h-5 w-5" />
            </Link>
          </div>
        </div>

        <form onSubmit={submitSearch} className="container-x pb-3 md:hidden" role="search">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-mute" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search dishes or restaurants"
              className="h-10 w-full rounded-full border border-forest-900/10 bg-white/85 pl-10 pr-4 text-sm focus:border-forest-700 focus:outline-none"
              aria-label="Search restaurants and dishes"
            />
          </div>
        </form>
      </header>

      <main className="flex-1 pb-24 lg:pb-0">
        <Outlet context={{ openCart: () => setCartOpen(true) }} />
      </main>

      <footer className="mt-16 hidden border-t border-forest-900/[0.07] bg-forest-900 text-cream-100 lg:block">
        <div className="container-x grid grid-cols-12 gap-8 py-12">
          <div className="col-span-4">
            <Brand light size={38} showTag />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-cream-200/75">Zimbabwe&apos;s own food delivery marketplace. Built in Harare for the way we eat, pay and move.</p>
            <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-xs font-bold text-maize-300">
              <MapPin className="h-3.5 w-3.5" /> Now delivering across Harare
            </p>
          </div>
          <div className="col-span-2">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-maize-300">Order</p>
            <ul className="space-y-2 text-sm text-cream-200/80">
              <li><Link to="/" className="hover:text-white">Discover merchants</Link></li>
              <li><Link to="/parcel" className="hover:text-white">Parcel &amp; courier</Link></li>
              <li><Link to="/?deals=true" className="hover:text-white">Deals</Link></li>
              <li><Link to="/orders" className="hover:text-white">Track an order</Link></li>
              <li><Link to="/favourites" className="hover:text-white">Favourites</Link></li>
            </ul>
          </div>
          <div className="col-span-3">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-maize-300">Grow with Zimbabwe Super App</p>
            <ul className="space-y-2 text-sm text-cream-200/80">
              <li><Link to="/partners" className="hover:text-white">Merchant partners</Link></li>
              <li><Link to="/rider/apply" className="hover:text-white">Become a rider</Link></li>
              <li><Link to="/support" className="hover:text-white">Help &amp; support</Link></li>
            </ul>
          </div>
          <div className="col-span-3">
            <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.16em] text-maize-300">Good to know</p>
            <ul className="space-y-2 text-sm text-cream-200/80">
              <li>Prices shown in USD</li>
              <li>Pay by EcoCash, OneMoney, InnBucks, card or cash</li>
              <li>Live rider tracking on every order</li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="container-x flex items-center justify-between py-5 text-xs text-cream-200/60">
            <span>© {new Date().getFullYear()} Zimbabwe Super App. One Platform. Everyday Needs.</span>
            <span>Harare · Zimbabwe</span>
          </div>
        </div>
      </footer>

      {/* Mobile bottom navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-forest-900/[0.08] glass pb-safe lg:hidden" aria-label="Primary">
        <div className="mx-auto grid h-16 max-w-lg grid-cols-5 items-center px-2">
          <NavLink to="/" end className={({ isActive }) => cx('flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-bold', isActive ? 'text-clay-600' : 'text-ink-mute')}>
            <Home className="h-[22px] w-[22px]" /> Home
          </NavLink>
          <NavLink to="/orders" className={({ isActive }) => cx('flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-bold', isActive ? 'text-clay-600' : 'text-ink-mute')}>
            <ClipboardList className="h-[22px] w-[22px]" /> Orders
          </NavLink>
          <button type="button" onClick={() => setCartOpen(true)} className="relative mx-auto -mt-6 grid h-14 w-14 place-items-center rounded-full bg-clay-500 text-white shadow-glow ring-4 ring-cream-100 transition active:scale-95" aria-label={`Open basket, ${cart.itemCount} items`}>
            <ShoppingBag className="h-6 w-6" />
            {cart.itemCount > 0 ? <span className="absolute -right-1 -top-1 grid h-5 min-w-[20px] place-items-center rounded-full bg-forest-800 px-1 text-[10px] font-extrabold text-white">{cart.itemCount}</span> : null}
          </button>
          <NavLink to="/favourites" className={({ isActive }) => cx('flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-bold', isActive ? 'text-clay-600' : 'text-ink-mute')}>
            <Heart className="h-[22px] w-[22px]" /> Saved
          </NavLink>
          <NavLink to={user ? (user.role === 'customer' ? '/account' : homeForRole(user.role)) : '/login'} className={({ isActive }) => cx('flex flex-col items-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-bold', isActive ? 'text-clay-600' : 'text-ink-mute')}>
            <UserIcon className="h-[22px] w-[22px]" /> {user ? 'Account' : 'Sign in'}
          </NavLink>
        </div>
      </nav>

      <CartDrawer open={cartOpen} onClose={() => setCartOpen(false)} />
    </div>
  );
}
