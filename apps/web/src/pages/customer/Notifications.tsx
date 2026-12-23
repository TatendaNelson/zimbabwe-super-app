import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, CheckCheck, CreditCard, Headphones, LifeBuoy, Package, Tag, Wallet } from 'lucide-react';
import { get, post } from '../../lib/api';
import { timeAgo } from '../../lib/format';
import { useSocketEvent } from '../../lib/socket';
import { useToast } from '../../lib/toast';
import type { NotificationItem } from '../../lib/types';
import { Button, EmptyState, ErrorState, Skeleton, cx } from '../../components/ui';

const ICONS: Record<string, typeof Bell> = {
  order: Package,
  delivery: BellRing,
  payment: CreditCard,
  support: LifeBuoy,
  payout: Wallet,
  earnings: Wallet,
  promotion: Tag,
  account: Headphones,
};

export default function NotificationsPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await get<{ notifications: NotificationItem[]; unreadCount: number }>('/me/notifications');
      setItems(res.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load notifications.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useSocketEvent<{ id: string; title: string; body: string; type: string; data?: Record<string, unknown>; created_at?: string }>('notification', (n) => {
    setItems((prev) => [
      { id: n.id, title: n.title, body: n.body, type: n.type, data: n.data || {}, channel: 'in_app', deliveryStatus: 'in_app', readAt: null, createdAt: n.created_at || new Date().toISOString() },
      ...prev.filter((p) => p.id !== n.id),
    ]);
  });

  const unread = items.filter((i) => !i.readAt).length;

  async function openItem(item: NotificationItem) {
    if (!item.readAt) {
      setItems((prev) => prev.map((p) => (p.id === item.id ? { ...p, readAt: new Date().toISOString() } : p)));
      post(`/me/notifications/${item.id}/read`, {}).catch(() => undefined);
    }
    const orderId = typeof item.data?.orderId === 'string' ? item.data.orderId : null;
    if (orderId) navigate(`/orders/${orderId}`);
  }

  async function markAll() {
    setItems((prev) => prev.map((p) => ({ ...p, readAt: p.readAt || new Date().toISOString() })));
    try {
      await post('/me/notifications/read-all', {});
      toast.success('All notifications marked as read');
    } catch {
      toast.error('Could not mark notifications as read');
    }
  }

  return (
    <div className="container-x max-w-3xl py-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Stay in the loop</p>
          <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Notifications</h1>
          <p className="mt-2 text-sm text-ink-soft">Order updates, payment confirmations and messages from Zimbabwe Super App.</p>
        </div>
        {unread > 0 ? (
          <Button variant="secondary" size="sm" icon={CheckCheck} onClick={() => void markAll()}>
            Mark all read ({unread})
          </Button>
        ) : null}
      </div>

      <div className="mt-6">
        {loading ? (
          <div className="space-y-2.5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-2xl" />)}</div>
        ) : error ? (
          <ErrorState message={error} onRetry={() => void load()} />
        ) : items.length === 0 ? (
          <EmptyState icon={Bell} title="No notifications yet" description="Order updates and important account messages will appear here." />
        ) : (
          <div className="space-y-2">
            {items.map((item) => {
              const Icon = ICONS[item.type] || Bell;
              const clickable = Boolean(item.data?.orderId);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void openItem(item)}
                  className={cx('flex w-full items-start gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition', item.readAt ? 'border-forest-900/[0.07] bg-white/70' : 'border-forest-200 bg-white shadow-soft', clickable && 'hover:border-forest-900/20')}
                >
                  <span className={cx('mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl', item.readAt ? 'bg-forest-900/[0.05] text-ink-mute' : 'bg-forest-800 text-maize-300')}>
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-3">
                      <span className={cx('text-sm leading-snug', item.readAt ? 'font-semibold text-ink-soft' : 'font-extrabold text-forest-900')}>{item.title}</span>
                      <span className="shrink-0 text-[11.5px] font-medium text-ink-mute">{timeAgo(item.createdAt)}</span>
                    </span>
                    <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-soft">{item.body}</span>
                  </span>
                  {!item.readAt ? <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-clay-500" aria-label="Unread" /> : null}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
