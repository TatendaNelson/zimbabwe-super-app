import { useMemo, useState } from 'react';
import { Ban, BadgeCheck, RefreshCw, Search, Users } from 'lucide-react';
import { errorMessage, get, post, qs } from '../../lib/api';
import { formatDate, money, titleCase } from '../../lib/format';
import { useAsync, useDebounced } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { AdminUser, Role } from '../../lib/types';
import { Badge, Button, EmptyState, ErrorState, Modal, Skeleton, Textarea, cx } from '../../components/ui';

const ROLES: Array<{ value: string; label: string }> = [
  { value: 'all', label: 'All roles' },
  { value: 'customer', label: 'Customers' },
  { value: 'restaurant_owner', label: 'Restaurant owners' },
  { value: 'restaurant_staff', label: 'Restaurant staff' },
  { value: 'driver', label: 'Riders' },
  { value: 'admin', label: 'Admins' },
];

function roleTone(role: Role | string): string {
  if (role === 'admin') return 'dark';
  if (role === 'restaurant_owner' || role === 'restaurant_staff') return 'clay';
  if (role === 'driver') return 'maize';
  return 'blue';
}

function roleLabel(role: Role | string): string {
  if (role === 'restaurant_owner') return 'Restaurant owner';
  if (role === 'restaurant_staff') return 'Restaurant staff';
  if (role === 'driver') return 'Rider';
  if (role === 'customer') return 'Customer';
  if (role === 'admin') return 'Admin';
  return role;
}

export default function AdminUsersPage() {
  const toast = useToast();
  const [role, setRole] = useState('all');
  const [status, setStatus] = useState('all');
  const [q, setQ] = useState('');
  const debouncedQ = useDebounced(q, 350);
  const listReq = useAsync(() => get<{ users: AdminUser[] }>(`/admin/users${qs({ role, status, q: debouncedQ, limit: 150 })}`), [role, status, debouncedQ]);

  const [suspendTarget, setSuspendTarget] = useState<AdminUser | null>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  const users = useMemo(() => listReq.data?.users || [], [listReq.data]);

  async function refresh() {
    await listReq.silentRefetch();
  }

  async function reactivate(u: AdminUser) {
    setBusyId(u.id);
    try {
      await post(`/admin/users/${u.id}/suspend`, { suspend: false });
      toast.success(`${u.fullName} reactivated`, 'They can sign in and use Zimbabwe Super App again.');
      await refresh();
    } catch (err) {
      toast.error('Could not reactivate the account', errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmSuspend() {
    if (!suspendTarget) return;
    setModalBusy(true);
    try {
      await post(`/admin/users/${suspendTarget.id}/suspend`, { suspend: true, reason: reason.trim() || undefined });
      toast.success(`${suspendTarget.fullName} suspended`, 'Their sessions were revoked and they cannot sign in.');
      setSuspendTarget(null);
      await refresh();
    } catch (err) {
      toast.error('Could not suspend the account', errorMessage(err));
    } finally {
      setModalBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Customers &amp; users</h1>
          <p className="mt-1.5 text-sm text-ink-soft">Every Zimbabwe Super App account — customers, restaurant teams, riders and admins. Suspend accounts that abuse the platform.</p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void refresh()} loading={listReq.loading && !!listReq.data}>
          Refresh
        </Button>
      </div>

      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-mute" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, email or phone" className="input-base h-11 pl-10 text-sm" aria-label="Search users" />
        </div>
        <div className="flex gap-2.5">
          <select value={role} onChange={(e) => setRole(e.target.value)} className="input-base h-11 flex-1 appearance-none text-sm font-semibold lg:w-52" aria-label="Filter by role">
            {ROLES.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className="input-base h-11 flex-1 appearance-none text-sm font-semibold lg:w-40" aria-label="Filter by status">
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>
        </div>
      </div>

      {listReq.error && !listReq.data ? (
        <ErrorState message={listReq.error} onRetry={() => void listReq.refetch()} />
      ) : listReq.loading && !listReq.data ? (
        <div className="card divide-y divide-forest-900/[0.06]">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="flex items-center justify-between gap-3 px-5 py-4">
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          ))}
        </div>
      ) : users.length === 0 ? (
        <EmptyState icon={Users} title="No users found" description="Try a different role, status or search term." />
      ) : (
        <div className="card overflow-hidden">
          <div className="hidden grid-cols-[1.6fr_0.9fr_0.7fr_0.9fr_1fr_auto] gap-3 border-b border-forest-900/[0.06] bg-white/70 px-5 py-2.5 text-[11px] font-bold uppercase tracking-wider text-ink-mute lg:grid">
            <span>User</span>
            <span>Role</span>
            <span>Status</span>
            <span>Joined</span>
            <span>Activity</span>
            <span className="w-24" />
          </div>
          <ul className="divide-y divide-forest-900/[0.05]">
            {users.map((u) => (
              <li key={u.id} className="grid grid-cols-1 gap-2 px-4 py-3.5 transition hover:bg-cream-50/70 sm:px-5 lg:grid-cols-[1.6fr_0.9fr_0.7fr_0.9fr_1fr_auto] lg:items-center lg:gap-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className={cx('grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-extrabold', u.status === 'active' ? 'bg-forest-50 text-forest-800' : 'bg-stone-200 text-stone-600')}>{u.fullName.slice(0, 1).toUpperCase()}</span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-extrabold text-forest-900">{u.fullName}</p>
                    <p className="truncate text-[12px] text-ink-mute">{[u.email, u.phone].filter(Boolean).join(' · ') || 'No contact on file'}</p>
                  </div>
                </div>
                <div>
                  <Badge tone={roleTone(u.role)}>{roleLabel(u.role)}</Badge>
                </div>
                <div>
                  <Badge tone={u.status === 'active' ? 'green' : 'red'} dot>
                    {titleCase(u.status)}
                  </Badge>
                </div>
                <div className="text-[12.5px] text-ink-soft">{formatDate(u.createdAt)}</div>
                <div className="min-w-0 text-[12.5px] text-ink-soft">
                  {u.role === 'customer' ? (
                    <span>
                      {u.orderCount} order{u.orderCount === 1 ? '' : 's'} · {money(u.spentCents)}
                    </span>
                  ) : u.restaurantName ? (
                    <span className="truncate">Restaurant: {u.restaurantName}</span>
                  ) : u.driverStatus ? (
                    <span>Rider status: {u.driverStatus}</span>
                  ) : (
                    <span className="text-ink-mute">—</span>
                  )}
                </div>
                <div className="lg:text-right">
                  {u.status === 'active' ? (
                    <Button size="sm" variant="ghost" icon={Ban} onClick={() => { setReason(''); setSuspendTarget(u); }}>
                      Suspend
                    </Button>
                  ) : (
                    <Button size="sm" variant="soft" icon={BadgeCheck} loading={busyId === u.id} onClick={() => void reactivate(u)}>
                      Reactivate
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Modal
        open={!!suspendTarget}
        onClose={() => (modalBusy ? undefined : setSuspendTarget(null))}
        title={suspendTarget ? `Suspend ${suspendTarget.fullName}?` : 'Suspend account'}
        description="The account is blocked immediately, active sessions are revoked and any rider is taken offline. You can reactivate it later."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSuspendTarget(null)} disabled={modalBusy}>
              Cancel
            </Button>
            <Button variant="danger" onClick={() => void confirmSuspend()} loading={modalBusy} icon={Ban}>
              Suspend account
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          {suspendTarget ? (
            <div className="rounded-2xl bg-cream-100 px-4 py-3 text-[13px]">
              <p className="font-extrabold text-forest-900">{suspendTarget.fullName}</p>
              <p className="text-ink-soft">
                {roleLabel(suspendTarget.role)} · {[suspendTarget.email, suspendTarget.phone].filter(Boolean).join(' · ')}
              </p>
            </div>
          ) : null}
          <Textarea label="Reason (optional, shown to the user)" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Repeated fraudulent refund requests." maxLength={300} />
        </div>
      </Modal>
    </div>
  );
}
