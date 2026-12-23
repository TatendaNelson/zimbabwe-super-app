import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, LifeBuoy, MessageCircle, Phone, Send } from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { useAppConfig } from '../../lib/config';
import { formatDateTime, titleCase } from '../../lib/format';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { Complaint, OrderSummary } from '../../lib/types';
import { Alert, Badge, Button, EmptyState, ErrorState, Select, Skeleton, Textarea, Input } from '../../components/ui';

const CATEGORIES = [
  { value: 'order_issue', label: 'Problem with my order' },
  { value: 'missing_item', label: 'Missing or wrong item' },
  { value: 'late_delivery', label: 'Late delivery' },
  { value: 'payment', label: 'Payment or refund' },
  { value: 'driver', label: 'Rider conduct' },
  { value: 'restaurant', label: 'Restaurant quality' },
  { value: 'other', label: 'Something else' },
];

const STATUS_TONE: Record<string, string> = { open: 'amber', in_review: 'blue', resolved: 'green', rejected: 'gray' };

export default function SupportPage() {
  const [params] = useSearchParams();
  const toast = useToast();
  const { config } = useAppConfig();
  const ordersReq = useAsync(() => get<{ orders: OrderSummary[] }>('/orders'), []);
  const complaintsReq = useAsync(() => get<{ complaints: Complaint[] }>('/me/complaints'), []);

  const [orderId, setOrderId] = useState(params.get('orderId') || '');
  const [category, setCategory] = useState('order_issue');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const oid = params.get('orderId');
    if (oid) setOrderId(oid);
  }, [params]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (subject.trim().length < 3) return setError('Add a short subject so we can route your ticket quickly.');
    if (description.trim().length < 10) return setError('Tell us what happened in a little more detail (at least 10 characters).');
    setBusy(true);
    try {
      await post('/me/complaints', { orderId: orderId || null, category, subject: subject.trim(), description: description.trim() });
      toast.success('Message sent', 'Our support team will review your ticket and reply in the app.');
      setSubject('');
      setDescription('');
      setCategory('order_issue');
      await complaintsReq.refetch();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const orders = ordersReq.data?.orders || [];
  const complaints = complaintsReq.data?.complaints || [];
  const supportPhone = config?.supportPhone || '+263771000001';
  const waDigits = (config?.supportWhatsApp || supportPhone).replace(/[^0-9]/g, '');

  return (
    <div className="container-x max-w-5xl py-6 sm:py-8">
      <p className="eyebrow">We&apos;re here to help</p>
      <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Help &amp; support</h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">Missing item, late delivery or a payment question? Send us the details and our Harare support team will sort it out. Most tickets are answered within a few hours.</p>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><LifeBuoy className="h-5 w-5 text-clay-500" /> Open a support ticket</h2>
            <form onSubmit={submit} className="mt-4 space-y-4">
              {error ? <Alert tone="error">{error}</Alert> : null}
              <div className="grid gap-4 sm:grid-cols-2">
                <Select label="What is this about?" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </Select>
                <Select label="Related order (optional)" value={orderId} onChange={(e) => setOrderId(e.target.value)}>
                  <option value="">Not about a specific order</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>{o.orderNumber} · {o.restaurant.name} · {formatDateTime(o.createdAt)}</option>
                  ))}
                </Select>
              </div>
              <Input label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="e.g. Chips were missing from my order" maxLength={120} required />
              <Textarea label="What happened?" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tell us what went wrong, what you expected and anything the restaurant or rider said." rows={5} maxLength={2000} required />
              <Button type="submit" size="lg" loading={busy} icon={Send}>Send to support</Button>
            </form>
          </section>

          <section>
            <h2 className="mb-3 text-lg font-semibold">Your tickets</h2>
            {complaintsReq.loading && !complaintsReq.data ? (
              <div className="space-y-2.5"><Skeleton className="h-24 w-full rounded-2xl" /><Skeleton className="h-24 w-full rounded-2xl" /></div>
            ) : complaintsReq.error ? (
              <ErrorState message={complaintsReq.error} onRetry={complaintsReq.refetch} />
            ) : complaints.length === 0 ? (
              <EmptyState icon={LifeBuoy} title="No tickets yet" description="If something isn't right with an order, open a ticket above and we'll look into it." />
            ) : (
              <div className="space-y-3">
                {complaints.map((c) => (
                  <div key={c.id} className="card p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-bold text-forest-900">{c.subject}</h3>
                        <p className="mt-0.5 text-[12px] font-medium text-ink-mute">{titleCase(c.category)} · {formatDateTime(c.createdAt)}{c.orderNumber ? ` · Order ${c.orderNumber}` : ''}</p>
                      </div>
                      <Badge tone={STATUS_TONE[c.status] || 'gray'} dot>{titleCase(c.status)}</Badge>
                    </div>
                    <p className="mt-2 text-[13px] leading-relaxed text-ink-soft">{c.description}</p>
                    {c.resolutionNote ? (
                      <div className="mt-3 flex items-start gap-2 rounded-2xl bg-forest-50 px-3.5 py-3 text-[13px] leading-relaxed text-forest-900">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-700" />
                        <span><span className="font-bold">Zimbabwe Super App support:</span> {c.resolutionNote}</span>
                      </div>
                    ) : (
                      <p className="mt-3 inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink-mute"><Clock className="h-3.5 w-3.5" /> Awaiting review from our team</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <div className="rounded-3xl bg-forest-900 p-5 text-cream-50">
            <h3 className="font-display text-xl font-semibold text-cream-50">Talk to a human</h3>
            <p className="mt-1 text-[13px] leading-relaxed text-cream-200/80">Support hours: every day, 08:00 – 22:00 (Harare time).</p>
            <div className="mt-4 space-y-2">
              <a href={`tel:${supportPhone}`} className="flex h-11 items-center gap-2.5 rounded-2xl bg-white/10 px-4 text-sm font-bold transition hover:bg-white/15">
                <Phone className="h-4 w-4 text-maize-300" /> {supportPhone}
              </a>
              <a href={`https://wa.me/${waDigits}`} target="_blank" rel="noreferrer" className="flex h-11 items-center gap-2.5 rounded-2xl bg-white/10 px-4 text-sm font-bold transition hover:bg-white/15">
                <MessageCircle className="h-4 w-4 text-maize-300" /> WhatsApp support
              </a>
            </div>
          </div>
          <div className="card p-5 text-[13px] leading-relaxed text-ink-soft">
            <h3 className="text-base font-semibold text-forest-900">How refunds work</h3>
            <ul className="mt-2 list-disc space-y-1.5 pl-4">
              <li>Cash orders are refunded in cash or via EcoCash by our team.</li>
              <li>Online payments are refunded to the original payment method once approved.</li>
              <li>Every refund is reviewed by a person — nothing is deducted automatically without a ticket.</li>
              <li>You&apos;ll get a notification at each step.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
