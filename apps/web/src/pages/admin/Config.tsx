import { useMemo, type ReactNode } from 'react';
import {
  AlertTriangle,
  Bike,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  Globe,
  KeyRound,
  MessageCircle,
  MessageSquare,
  Percent,
  RefreshCw,
  Server,
  Settings2,
  ShieldCheck,
  Timer,
  Wallet,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { get } from '../../lib/api';
import { money } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import type { ConfigStatus } from '../../lib/types';
import { Alert, Badge, Button, ErrorState, Skeleton, cx } from '../../components/ui';

function StatusPill({ ok, okLabel, offLabel }: { ok: boolean; okLabel?: string; offLabel?: string }) {
  return ok ? (
    <Badge tone="green" dot>
      {okLabel || 'Configured'}
    </Badge>
  ) : (
    <Badge tone="amber" dot>
      {offLabel || 'Not configured'}
    </Badge>
  );
}

function IntegrationCard({
  icon: Icon,
  name,
  description,
  ok,
  okLabel,
  offLabel,
  reason,
  children,
}: {
  icon: LucideIcon;
  name: string;
  description: string;
  ok: boolean;
  okLabel?: string;
  offLabel?: string;
  reason?: string | null;
  children?: ReactNode;
}) {
  return (
    <div className="card-flat p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className={cx('grid h-10 w-10 shrink-0 place-items-center rounded-xl', ok ? 'bg-forest-50 text-forest-700' : 'bg-cream-200 text-ink-mute')}>
            <Icon size={19} />
          </span>
          <div>
            <h3 className="font-semibold leading-tight text-forest-900">{name}</h3>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-soft">{description}</p>
          </div>
        </div>
        <StatusPill ok={ok} okLabel={okLabel} offLabel={offLabel} />
      </div>
      {!ok && reason ? (
        <div className="mt-3 rounded-xl border border-maize-300/70 bg-maize-50 px-3 py-2 text-[12.5px] leading-relaxed text-maize-900">
          <span className="font-bold">Why it is off: </span>
          {reason}
        </div>
      ) : null}
      {children ? <div className="mt-3">{children}</div> : null}
    </div>
  );
}

function ChecklistRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex items-start gap-3 px-4 py-3">
      {ok ? <CheckCircle2 size={18} className="mt-0.5 shrink-0 text-forest-600" /> : <XCircle size={18} className="mt-0.5 shrink-0 text-clay-500" />}
      <div className="min-w-0">
        <p className={cx('text-sm font-semibold', ok ? 'text-forest-900' : 'text-ink')}>{label}</p>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-mute">{detail}</p>
      </div>
    </div>
  );
}

export default function AdminConfigPage() {
  const configReq = useAsync(() => get<ConfigStatus>('/admin/config-status'), []);
  const c = configReq.data;

  const checklist = useMemo(() => {
    if (!c) return [];
    return [
      {
        ok: c.environment === 'production',
        label: 'Running in production mode',
        detail: c.environment === 'production' ? 'Environment is set to production.' : `Environment is "${c.environment}". Set NODE_ENV=production on the live server so development helpers are disabled.`,
      },
      {
        ok: c.database !== 'pglite',
        label: 'Connected to PostgreSQL',
        detail: c.database === 'pglite' ? 'Using the embedded PGlite database, which is fine for local development but not for a multi-instance production deployment. Set DATABASE_URL to a managed PostgreSQL server.' : 'The API is using a PostgreSQL connection pool (DATABASE_URL).',
      },
      {
        ok: !c.seedDemoData,
        label: 'Demo seed data disabled',
        detail: c.seedDemoData ? 'SEED_DEMO=true is on. Turn it off in production so sample restaurants, riders and orders are never created on the live platform.' : 'Demo accounts and sample orders will not be created on boot.',
      },
      {
        ok: !c.otpDevMode,
        label: 'OTP codes are not echoed in responses',
        detail: c.otpDevMode ? 'DEV_ECHO_OTP=true returns the phone verification code in the API response. This must be off in production — connect an SMS or WhatsApp sender instead.' : 'Phone verification codes are never returned by the API.',
      },
      {
        ok: c.paynow.configured,
        label: 'Online payments enabled (Paynow)',
        detail: c.paynow.configured ? 'EcoCash, InnBucks and card checkouts are offered to customers.' : 'Only cash on delivery is offered at checkout until Paynow integration credentials are set.',
      },
      {
        ok: c.redis,
        label: 'Redis configured',
        detail: c.redis ? 'Realtime events and rate limits are shared across instances through Redis.' : 'Without REDIS_URL, realtime sockets and rate limits live in a single API process. Fine for launch, but set Redis before running multiple instances.',
      },
      {
        ok: c.whatsapp.configured,
        label: 'WhatsApp notifications enabled',
        detail: c.whatsapp.configured ? 'Order updates can be sent over WhatsApp.' : 'Order updates appear in the app and on the web only. Configure the WhatsApp Cloud API to message customers and riders directly.',
      },
      {
        ok: c.google.configured,
        label: 'Google sign-in enabled',
        detail: c.google.configured ? 'Customers can sign in with Google.' : 'Customers sign in with phone OTP or email and password. Add a Google OAuth client ID to enable Google sign-in.',
      },
    ];
  }, [c]);

  const readyCount = checklist.filter((i) => i.ok).length;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">Zimbabwe Super App HQ</p>
          <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Configuration status</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-ink-soft">
            Which integrations and safeguards are active on the API server right now. Secrets and keys are never shown here — only whether each service is configured.
          </p>
        </div>
        <Button variant="secondary" size="sm" icon={RefreshCw} onClick={() => void configReq.silentRefetch()} loading={configReq.loading && !!configReq.data}>
          Refresh
        </Button>
      </div>

      {configReq.error && !c ? (
        <ErrorState message={configReq.error} onRetry={() => void configReq.refetch()} />
      ) : configReq.loading && !c ? (
        <div className="space-y-4">
          <Skeleton className="h-24" />
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        </div>
      ) : c ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="card-flat px-4 py-3">
              <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Environment</p>
              <div className="mt-1.5 flex items-center gap-2">
                <Badge tone={c.environment === 'production' ? 'green' : 'amber'} dot>
                  {c.environment}
                </Badge>
              </div>
            </div>
            <div className="card-flat px-4 py-3">
              <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Database</p>
              <p className="mt-1 font-display text-xl font-semibold leading-tight text-forest-900">{c.database === 'pglite' ? 'PGlite (embedded)' : c.database === 'postgres' ? 'PostgreSQL' : c.database}</p>
            </div>
            <div className="card-flat px-4 py-3">
              <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Realtime fan-out</p>
              <p className="mt-1 font-display text-xl font-semibold leading-tight text-forest-900">{c.redis ? 'Redis adapter' : 'Single process'}</p>
            </div>
            <div className="card-flat px-4 py-3">
              <p className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Go-live checks</p>
              <p className="mt-1 font-display text-xl font-semibold leading-tight text-forest-900">
                {readyCount} <span className="text-base font-medium text-ink-mute">of {checklist.length} ready</span>
              </p>
            </div>
          </div>

          {c.environment !== 'production' || c.otpDevMode || c.seedDemoData ? (
            <Alert tone="warning" title="Development settings are active">
              {c.otpDevMode ? 'Phone verification codes are being returned in API responses (DEV_ECHO_OTP). ' : ''}
              {c.seedDemoData ? 'Demo seed data is enabled, so sample accounts and orders may exist. ' : ''}
              {c.environment !== 'production' ? 'The server is not in production mode. ' : ''}
              Review the launch checklist below before accepting real orders.
            </Alert>
          ) : (
            <Alert tone="success" title="Production safeguards look good">
              The API is running in production mode with demo data and OTP echo disabled. Review the remaining integration items below to enable online payments and messaging.
            </Alert>
          )}

          <section>
            <div className="mb-3 flex items-center gap-2">
              <CreditCard size={17} className="text-clay-600" />
              <h2 className="font-display text-xl font-semibold text-forest-900">Payments</h2>
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <IntegrationCard
                icon={Wallet}
                name="Paynow — EcoCash, OneMoney, InnBucks & card"
                description="Hosted payment page for EcoCash, OneMoney, InnBucks wallet and Visa/Mastercard. Customers are redirected to Paynow and the order is only marked paid after the server verifies Paynow's result."
                ok={c.paynow.configured}
                okLabel="Live"
                offLabel="Not configured"
                reason={c.paynow.reason}
              >
                <dl className="grid gap-2 text-[12.5px]">
                  <div className="flex items-start justify-between gap-3 rounded-xl bg-cream-100 px-3 py-2">
                    <dt className="font-semibold text-ink-soft">Result webhook URL</dt>
                    <dd className="break-all text-right font-mono text-[11.5px] text-ink">{c.paynow.resultUrl || '—'}</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3 rounded-xl bg-cream-100 px-3 py-2">
                    <dt className="font-semibold text-ink-soft">Customer return URL</dt>
                    <dd className="break-all text-right font-mono text-[11.5px] text-ink">{c.paynow.returnUrl || '—'}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-[12px] leading-relaxed text-ink-mute">
                  {c.paynow.configured
                    ? 'EcoCash, OneMoney, InnBucks and card are offered at checkout. Cash on delivery remains available.'
                    : 'Until Paynow credentials (integration ID and key) are set, customers only see cash on delivery. No payment is ever simulated as successful.'}
                </p>
              </IntegrationCard>

              <IntegrationCard
                icon={Globe}
                name="ZIPIT — bank-to-wallet transfers"
                description="ZIPIT instant bank transfers require a sponsoring bank or aggregator integration. Zimbabwe Super App ships an honest adapter that reports it as unavailable rather than pretending to accept it."
                ok={c.zipit.configured}
                okLabel="Connected"
                offLabel="Not available"
                reason={c.zipit.reason || (c.zipit.configured ? null : 'ZIPIT is not enabled on this deployment.')}
              >
                <p className="text-[12px] leading-relaxed text-ink-mute">
                  When a ZIPIT provider is integrated, it will appear automatically at checkout alongside the other methods. Customers paying by bank transfer today should choose cash on delivery or Paynow.
                </p>
              </IntegrationCard>

              <IntegrationCard
                icon={CreditCard}
                name="Direct bank transfer (EFT / RTGS)"
                description="Bank-to-bank transfers require a bank-approved merchant reconciliation API so payments can be verified before an order is released."
                ok={c.bankTransfer?.configured ?? false}
                okLabel="Connected"
                offLabel="Not available"
                reason={c.bankTransfer?.reason || null}
              >
                <p className="text-[12px] leading-relaxed text-ink-mute">
                  We never mark an order paid from an unverified transfer. Once your bank provides a reconciliation API, this rail activates automatically at checkout.
                </p>
              </IntegrationCard>
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <MessageCircle size={17} className="text-clay-600" />
              <h2 className="font-display text-xl font-semibold text-forest-900">Notifications & sign-in</h2>
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <IntegrationCard
                icon={MessageCircle}
                name="WhatsApp notifications"
                description="Order status updates sent through the WhatsApp Business Cloud API, so customers and riders get updates without opening the app."
                ok={c.whatsapp.configured}
                okLabel="Enabled"
                offLabel="Not configured"
                reason={c.whatsapp.configured ? null : 'Add the WhatsApp Cloud API access token and phone number ID to enable WhatsApp messages.'}
              />
              <IntegrationCard
                icon={MessageSquare}
                name="SMS notifications"
                description="Text-message updates and phone verification codes through an SMS gateway (Twilio-compatible)."
                ok={c.sms.configured}
                okLabel="Enabled"
                offLabel="Not configured"
                reason={c.sms.configured ? null : 'Add SMS gateway credentials to send text messages and verification codes by SMS.'}
              />
              <IntegrationCard
                icon={KeyRound}
                name="Google sign-in"
                description="Lets customers create an account or sign in with their Google account on the web."
                ok={c.google.configured}
                okLabel="Enabled"
                offLabel="Not configured"
                reason={c.google.configured ? null : 'Set a Google OAuth client ID to show the “Continue with Google” option.'}
              />
            </div>
          </section>

          <section>
            <div className="mb-3 flex items-center gap-2">
              <Percent size={17} className="text-clay-600" />
              <h2 className="font-display text-xl font-semibold text-forest-900">Platform pricing defaults</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: 'Default commission', value: `${(c.pricing.defaultCommissionRate * 100).toFixed(1)}%`, hint: 'Applied to newly approved restaurants until changed', icon: Percent },
                { label: 'Rider base pay', value: money(c.pricing.driverBasePayCents), hint: 'Paid per delivery before distance pay', icon: Bike },
                { label: 'Rider distance pay', value: `${money(c.pricing.driverPerKmCents)} / km`, hint: 'Plus a 2 km pickup allowance per delivery', icon: Wallet },
                { label: 'Max active deliveries', value: String(c.pricing.driverMaxActiveDeliveries), hint: 'Per rider at the same time', icon: Clock },
                { label: 'Offer timeout', value: `${c.pricing.offerTtlSeconds}s`, hint: 'Time a rider has to accept an offer', icon: Timer },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div key={item.label} className="card-flat px-4 py-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-mute">{item.label}</p>
                      <Icon size={15} className="text-forest-700" />
                    </div>
                    <p className="mt-1.5 font-display text-xl font-semibold leading-none text-forest-900">{item.value}</p>
                    <p className="mt-1.5 text-[11.5px] leading-snug text-ink-mute">{item.hint}</p>
                  </div>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-ink-mute">
              These defaults come from server environment variables. Per-restaurant commission is set when a restaurant is approved and can be changed on the Restaurants page. Delivery fees are configured per city zone on the Cities &amp; zones page.
            </p>
          </section>

          <section className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-forest-900/[0.08] px-5 py-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={18} className="text-forest-700" />
                <h2 className="font-display text-xl font-semibold text-forest-900">Launch checklist</h2>
              </div>
              <Badge tone={readyCount === checklist.length ? 'green' : readyCount >= checklist.length - 2 ? 'amber' : 'clay'}>
                {readyCount} of {checklist.length} ready
              </Badge>
            </div>
            <div className="divide-y divide-forest-900/[0.06]">
              {checklist.map((item) => (
                <ChecklistRow key={item.label} ok={item.ok} label={item.label} detail={item.detail} />
              ))}
            </div>
          </section>

          <div className="card-flat flex items-start gap-3 px-4 py-3.5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-cream-200 text-ink-soft">
              <Settings2 size={17} />
            </span>
            <div className="text-[12.5px] leading-relaxed text-ink-soft">
              <p className="font-semibold text-forest-900">How to change these settings</p>
              <p className="mt-0.5">
                Integrations and pricing defaults are read from the API server&apos;s environment (see <code className="rounded bg-cream-200 px-1 py-0.5 font-mono text-[11.5px]">.env.example</code> and the deployment guide). After editing environment variables, restart the API process and refresh this page. Changes to commission, delivery zones, vouchers and campaigns are made live from their pages in this portal.
              </p>
              <div className="mt-2 flex flex-wrap gap-3 text-[12px] text-ink-mute">
                <span className="inline-flex items-center gap-1.5">
                  <Server size={13} /> API environment
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Database size={13} /> Database: {c.database}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <AlertTriangle size={13} /> Secrets are never displayed
                </span>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
