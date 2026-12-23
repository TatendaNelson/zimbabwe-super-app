import { useMemo, useState } from 'react';
import {
  Banknote,
  Bike,
  ChevronDown,
  Megaphone,
  RefreshCw,
  ReceiptText,
  ScrollText,
  Search,
  ShieldCheck,
  Store,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { get } from '../../lib/api';
import { formatDateTime, timeAgo, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { AuditLog } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Skeleton, cx } from '../../components/ui';

type CategoryKey = 'all' | 'orders' | 'restaurants' | 'riders' | 'users' | 'finance' | 'growth' | 'other';

const CATEGORIES: Array<{ key: CategoryKey; label: string; icon: LucideIcon }> = [
  { key: 'all', label: 'All activity', icon: ScrollText },
  { key: 'orders', label: 'Orders', icon: ReceiptText },
  { key: 'restaurants', label: 'Restaurants', icon: Store },
  { key: 'riders', label: 'Riders', icon: Bike },
  { key: 'users', label: 'Users', icon: Users },
  { key: 'finance', label: 'Finance', icon: Banknote },
  { key: 'growth', label: 'Growth', icon: Megaphone },
  { key: 'other', label: 'Other', icon: ShieldCheck },
];

function categoryOf(action: string): Exclude<CategoryKey, 'all'> {
  const prefix = action.split('.')[0];
  if (prefix === 'order') return 'orders';
  if (prefix === 'restaurant') return 'restaurants';
  if (prefix === 'driver') return 'riders';
  if (prefix === 'user') return 'users';
  if (prefix === 'refund' || prefix === 'payout' || prefix === 'report' || prefix === 'payment') return 'finance';
  if (prefix === 'voucher' || prefix === 'campaign' || prefix === 'city' || prefix === 'zone' || prefix === 'ad') return 'growth';
  return 'other';
}

const SUBJECT_LABELS: Record<string, string> = {
  order: 'order',
  restaurant: 'restaurant',
  driver: 'rider',
  user: 'user',
  city: 'city',
  zone: 'delivery zone',
  voucher: 'voucher',
  campaign: 'ad campaign',
  complaint: 'complaint',
  refund: 'refund',
  payout: 'payout',
  report: 'report',
  payment: 'payment',
};

const VERB_LABELS: Record<string, string> = {
  approve: 'Approved',
  reject: 'Rejected',
  suspend: 'Suspended',
  reactivate: 'Reactivated',
  assign_driver: 'Assigned a rider to',
  commission_update: 'Updated commission for',
  staff_created: 'Added a staff account to',
  apply: 'Received application for',
  create: 'Created',
  update: 'Updated',
  status: 'Changed status of',
  paid: 'Recorded payout for',
  financial_export: 'Exported financial report',
};

function describeAction(action: string): string {
  if (action === 'report.financial_export') return 'Exported financial report';
  const [subject, verb] = action.split('.');
  const subjectLabel = SUBJECT_LABELS[subject] || subject.replace(/_/g, ' ');
  const verbLabel = VERB_LABELS[verb] || titleCase(verb || action);
  return `${verbLabel} ${subjectLabel}`;
}

const CATEGORY_TONE: Record<Exclude<CategoryKey, 'all'>, 'green' | 'clay' | 'amber' | 'blue' | 'violet' | 'gray'> = {
  orders: 'green',
  restaurants: 'clay',
  riders: 'amber',
  users: 'blue',
  finance: 'green',
  growth: 'violet',
  other: 'gray',
};

const ROLE_TONE: Record<string, 'green' | 'clay' | 'amber' | 'blue' | 'violet' | 'gray'> = {
  admin: 'clay',
  restaurant_owner: 'green',
  restaurant_staff: 'green',
  driver: 'amber',
  customer: 'blue',
};

function formatMetaValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function metaLabel(key: string): string {
  return titleCase(key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' '));
}

export default function AdminAuditPage() {
  const auditReq = useAsync(() => get<{ logs: AuditLog[] }>('/admin/audit'), []);
  const [category, setCategory] = useState<CategoryKey>('all');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);

  const logs = useMemo(() => auditReq.data?.logs || [], [auditReq.data]);

  const counts = useMemo(() => {
    const base: Record<CategoryKey, number> = { all: logs.length, orders: 0, restaurants: 0, riders: 0, users: 0, finance: 0, growth: 0, other: 0 };
    for (const log of logs) base[categoryOf(log.action)] += 1;
    return base;
  }, [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((log) => {
      if (category !== 'all' && categoryOf(log.action) !== category) return false;
      if (!q) return true;
      const haystack = [log.actorName, log.actorRole || '', log.action, log.entityType, log.entityId || '', log.ip || '', JSON.stringify(log.metadata)].join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [logs, category, search]);

  const activeCategories = CATEGORIES.filter((c) => c.key === 'all' || counts[c.key] > 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Audit log</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-soft">
            A tamper-evident history of sensitive actions: approvals, suspensions, commission changes, refunds, payouts and report exports — with who did what, when, and from which address.
          </p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void auditReq.silentRefetch()} loading={auditReq.loading && !!auditReq.data}>
          Refresh
        </Button>
      </div>

      {auditReq.error && !auditReq.data ? (
        <ErrorState message={auditReq.error} onRetry={() => void auditReq.refetch()} />
      ) : auditReq.loading && !auditReq.data ? (
        <div className="space-y-3">
          <Skeleton className="h-11" />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : (
        <>
          <Alert tone="info" title="What gets recorded">
            Admin actions such as approving or suspending a restaurant or rider, changing commission, issuing and processing refunds, recording payouts, editing vouchers, campaigns, cities and zones, and exporting reports. Partner and rider actions like applications and staff accounts are logged too. The log shows the most recent 100 entries.
          </Alert>

          <div className="flex flex-col gap-3">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-mute" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by person, action, entity ID, IP or details…"
                className="input-base pl-10"
                aria-label="Search audit log"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeCategories.map((c) => {
                const Icon = c.icon;
                const active = category === c.key;
                return (
                  <button
                    key={c.key}
                    type="button"
                    onClick={() => setCategory(c.key)}
                    className={cx(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition-colors',
                      active ? 'border-forest-900 bg-forest-900 text-cream-50' : 'border-forest-900/10 bg-white text-ink-soft hover:border-forest-300 hover:text-forest-900',
                    )}
                  >
                    <Icon size={13} />
                    {c.label}
                    <span className={cx('rounded-full px-1.5 text-[10.5px]', active ? 'bg-white/15 text-cream-50' : 'bg-cream-200 text-ink-mute')}>{counts[c.key]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={logs.length === 0 ? 'No audited actions yet' : 'No entries match your filters'}
              description={
                logs.length === 0
                  ? 'When an admin approves a restaurant, processes a refund, records a payout or changes a setting, it will appear here.'
                  : 'Try clearing the search or choosing a different category.'
              }
              action={
                logs.length > 0 ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setSearch('');
                      setCategory('all');
                    }}
                  >
                    Clear filters
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <p className="text-xs text-ink-mute">
                Showing {filtered.length} of {logs.length} {logs.length === 1 ? 'entry' : 'entries'}
              </p>
              <div className="space-y-2">
                {filtered.map((log) => {
                  const cat = categoryOf(log.action);
                  const catMeta = CATEGORIES.find((c) => c.key === cat) || CATEGORIES[CATEGORIES.length - 1];
                  const Icon = catMeta.icon;
                  const metaEntries = Object.entries(log.metadata || {});
                  const isOpen = expanded === log.id;
                  return (
                    <div key={log.id} className={cx('card-flat overflow-hidden transition-colors', isOpen && 'border-forest-900/20')}>
                      <button
                        type="button"
                        onClick={() => setExpanded(isOpen ? null : log.id)}
                        aria-expanded={isOpen}
                        className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-cream-100/50"
                      >
                        <span
                          className={cx(
                            'mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl',
                            cat === 'restaurants' || cat === 'other'
                              ? 'bg-clay-50 text-clay-600'
                              : cat === 'riders'
                                ? 'bg-maize-100 text-maize-800'
                                : cat === 'users'
                                  ? 'bg-sky-50 text-sky-700'
                                  : cat === 'growth'
                                    ? 'bg-violet-50 text-violet-700'
                                    : 'bg-forest-50 text-forest-700',
                          )}
                        >
                          <Icon size={17} />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <p className="text-sm font-semibold text-ink">{describeAction(log.action)}</p>
                            <Badge tone={CATEGORY_TONE[cat]}>{catMeta.label}</Badge>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-soft">
                            <span className="font-semibold text-forest-800">{log.actorName}</span>
                            {log.actorRole ? <Badge tone={ROLE_TONE[log.actorRole] || 'gray'}>{titleCase(log.actorRole)}</Badge> : null}
                            <span className="text-ink-mute">·</span>
                            <span>
                              {log.entityType.replace(/_/g, ' ')}
                              {log.entityId ? <span className="ml-1 font-mono text-[11px] text-ink-mute">{log.entityId.length > 10 ? `${log.entityId.slice(0, 8)}…` : log.entityId}</span> : null}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-ink-mute">
                            <span title={formatDateTime(log.createdAt)}>{timeAgo(log.createdAt)}</span>
                            <span>·</span>
                            <span>{formatDateTime(log.createdAt)}</span>
                            {log.ip ? (
                              <>
                                <span>·</span>
                                <span className="font-mono">{log.ip}</span>
                              </>
                            ) : null}
                          </div>
                        </div>

                        <span className="mt-1 flex shrink-0 items-center gap-1 text-ink-mute">
                          {metaEntries.length > 0 ? <span className="hidden text-[11px] font-semibold sm:inline">{metaEntries.length} detail{metaEntries.length === 1 ? '' : 's'}</span> : null}
                          <ChevronDown size={16} className={cx('transition-transform', isOpen && 'rotate-180')} />
                        </span>
                      </button>

                      {isOpen ? (
                        <div className="border-t border-forest-900/[0.08] bg-cream-100/50 px-4 py-3">
                          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-ink-mute">
                            <span className="font-mono text-[11px] font-semibold text-ink-soft">{log.action}</span>
                            <span>·</span>
                            <span>
                              Entity: <span className="font-semibold text-ink-soft">{log.entityType}</span>
                            </span>
                            {log.entityId ? (
                              <>
                                <span>·</span>
                                <span className="font-mono">{log.entityId}</span>
                              </>
                            ) : null}
                          </div>
                          {metaEntries.length === 0 ? (
                            <p className="mt-2 text-[13px] text-ink-mute">No extra details were recorded for this action.</p>
                          ) : (
                            <dl className="mt-2.5 grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">
                              {metaEntries.map(([key, value]) => (
                                <div key={key} className="rounded-xl border border-forest-900/[0.07] bg-white px-3 py-2">
                                  <dt className="text-[10.5px] font-bold uppercase tracking-wider text-ink-mute">{metaLabel(key)}</dt>
                                  <dd className="mt-0.5 break-words font-mono text-[12px] text-ink">{formatMetaValue(value)}</dd>
                                </div>
                              ))}
                            </dl>
                          )}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
