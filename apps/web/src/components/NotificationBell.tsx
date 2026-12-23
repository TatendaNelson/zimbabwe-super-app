import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellOff, CheckCheck } from 'lucide-react';
import { get, post } from '../lib/api';
import { useAuth } from '../lib/auth';
import { timeAgo } from '../lib/format';
import { useSocketEvent } from '../lib/socket';
import { useToast } from '../lib/toast';
import type { NotificationItem } from '../lib/types';
import { cx, useClickOutside } from './ui';

interface NotificationBellProps {
  light?: boolean;
  viewAllTo?: string;
  orderLinkBase?: string;
}

interface NotificationEvent {
  id: string;
  title: string;
  body: string;
  type: string;
  data?: Record<string, unknown>;
  created_at?: string;
}

export function NotificationBell({ light = false, viewAllTo, orderLinkBase }: NotificationBellProps) {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);
  const panelRef = useClickOutside<HTMLDivElement>(() => setOpen(false));

  const load = useCallback(async () => {
    if (!user) return;
    try {
      const res = await get<{ notifications: NotificationItem[]; unreadCount: number }>('/me/notifications');
      setItems(res.notifications);
      setUnread(res.unreadCount);
    } catch {
      // Silent: the bell is a secondary surface.
    }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    void load();
    const timer = setInterval(() => void load(), 60_000);
    return () => clearInterval(timer);
  }, [user, load]);

  useSocketEvent<NotificationEvent>('notification', (n) => {
    setItems((prev) => [
      {
        id: n.id,
        title: n.title,
        body: n.body,
        type: n.type,
        data: n.data || {},
        channel: 'in_app',
        deliveryStatus: 'in_app',
        readAt: null,
        createdAt: n.created_at || new Date().toISOString(),
      },
      ...prev.filter((p) => p.id !== n.id),
    ].slice(0, 50));
    setUnread((u) => u + 1);
    toast.info(n.title, n.body);
  });

  if (!user) return null;

  async function markRead(item: NotificationItem) {
    if (item.readAt) return;
    setItems((prev) => prev.map((p) => (p.id === item.id ? { ...p, readAt: new Date().toISOString() } : p)));
    setUnread((u) => Math.max(0, u - 1));
    try {
      await post(`/me/notifications/${item.id}/read`, {});
    } catch {
      // Best-effort.
    }
  }

  async function markAll() {
    setItems((prev) => prev.map((p) => ({ ...p, readAt: p.readAt || new Date().toISOString() })));
    setUnread(0);
    try {
      await post('/me/notifications/read-all', {});
    } catch {
      // Best-effort.
    }
  }

  function handleItem(item: NotificationItem) {
    void markRead(item);
    const orderId = typeof item.data?.orderId === 'string' ? item.data.orderId : null;
    if (orderId && orderLinkBase) {
      setOpen(false);
      navigate(`${orderLinkBase}/${orderId}`);
    } else if (viewAllTo) {
      setOpen(false);
      navigate(viewAllTo);
    }
  }

  const buttonClass = light
    ? 'relative grid h-10 w-10 place-items-center rounded-full text-cream-50 transition hover:bg-white/10'
    : 'relative grid h-10 w-10 place-items-center rounded-full text-forest-900 transition hover:bg-forest-900/[0.06]';

  return (
    <div className="relative" ref={panelRef}>
      <button type="button" className={buttonClass} onClick={() => { setOpen((o) => !o); if (!open) void load(); }} aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
        <Bell className="h-5 w-5" />
        {unread > 0 ? (
          <span className="absolute right-1 top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-clay-500 px-1 text-[10px] font-extrabold leading-none text-white ring-2 ring-cream-100">
            {unread > 9 ? '9+' : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 top-12 z-50 w-[min(92vw,360px)] overflow-hidden rounded-3xl border border-forest-900/10 bg-white shadow-lift animate-fade-up">
          <div className="flex items-center justify-between border-b border-forest-900/[0.07] px-4 py-3">
            <p className="text-sm font-bold text-forest-900">Notifications</p>
            {unread > 0 ? (
              <button type="button" onClick={() => void markAll()} className="inline-flex items-center gap-1 text-xs font-bold text-forest-700 hover:text-clay-600">
                <CheckCheck className="h-3.5 w-3.5" /> Mark all read
              </button>
            ) : null}
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-ink-mute">
                <BellOff className="h-7 w-7 opacity-50" />
                <p className="text-sm font-medium">{loading ? 'Loading…' : 'You are all caught up.'}</p>
              </div>
            ) : (
              items.slice(0, 20).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleItem(item)}
                  className={cx('flex w-full items-start gap-3 border-b border-forest-900/[0.05] px-4 py-3 text-left transition last:border-0 hover:bg-cream-100', !item.readAt && 'bg-forest-50/50')}
                >
                  <span className={cx('mt-1.5 h-2 w-2 shrink-0 rounded-full', item.readAt ? 'bg-transparent' : 'bg-clay-500')} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[13px] font-bold leading-snug text-forest-900">{item.title}</span>
                    <span className="mt-0.5 line-clamp-2 block text-[12.5px] leading-snug text-ink-soft">{item.body}</span>
                    <span className="mt-1 block text-[11px] font-medium text-ink-mute">{timeAgo(item.createdAt)}</span>
                  </span>
                </button>
              ))
            )}
          </div>
          {viewAllTo ? (
            <button type="button" onClick={() => { setOpen(false); navigate(viewAllTo); }} className="block w-full border-t border-forest-900/[0.07] bg-cream-50 px-4 py-3 text-center text-[13px] font-bold text-forest-800 hover:bg-cream-100">
              View all notifications
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
