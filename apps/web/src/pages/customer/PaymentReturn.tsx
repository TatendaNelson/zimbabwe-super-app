import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CircleAlert, CircleCheck, Clock, RefreshCw, Search } from 'lucide-react';
import { errorMessage, post } from '../../lib/api';
import { money } from '../../lib/format';
import { useToast } from '../../lib/toast';
import type { PaymentInfo } from '../../lib/types';
import { Alert, Button, Input, Spinner, cx } from '../../components/ui';

interface ResolveResponse {
  payment: PaymentInfo;
  orderId: string;
}

export default function PaymentReturnPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const referenceParam = params.get('reference') || params.get('reference_id') || '';
  const [reference, setReference] = useState(referenceParam);
  const [input, setInput] = useState(referenceParam);
  const [state, setState] = useState<'idle' | 'checking' | 'paid' | 'pending' | 'failed' | 'error'>('idle');
  const [payment, setPayment] = useState<PaymentInfo | null>(null);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resolve = useCallback(
    async (ref: string, silent = false) => {
      if (!ref.trim()) return;
      if (!silent) setState('checking');
      setMessage(null);
      try {
        const res = await post<ResolveResponse>('/payments/resolve', { reference: ref.trim() });
        setPayment(res.payment);
        setOrderId(res.orderId);
        if (res.payment.status === 'paid') {
          setState('paid');
          toast.success('Payment confirmed', 'Your order is on its way to the kitchen.');
        } else if (['failed', 'cancelled'].includes(res.payment.status)) {
          setState('failed');
        } else {
          setState('pending');
        }
      } catch (err) {
        setState('error');
        setMessage(errorMessage(err));
      }
    },
    [toast],
  );

  useEffect(() => {
    if (referenceParam) void resolve(referenceParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // While the provider has not confirmed yet, keep checking (webhook may still be in flight).
  useEffect(() => {
    if (state !== 'pending' || !reference) return;
    if (attempts >= 15) return;
    timerRef.current = setTimeout(() => {
      setAttempts((a) => a + 1);
      void resolve(reference, true);
    }, 4000);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [state, reference, attempts, resolve]);

  const providerStatus = params.get('status');

  return (
    <div className="container-x max-w-2xl py-10 sm:py-14">
      <div className="card overflow-hidden">
        <div className={cx('px-6 py-8 text-center sm:px-10', state === 'paid' ? 'bg-forest-800 text-cream-50' : state === 'failed' || state === 'error' ? 'bg-red-50' : 'bg-cream-50')}>
          {state === 'checking' || state === 'idle' ? (
            <>
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-white shadow-soft"><Spinner className="h-8 w-8" /></span>
              <h1 className="mt-4 font-display text-2xl font-semibold sm:text-3xl">Checking your payment…</h1>
              <p className="mt-2 text-sm text-ink-soft">We&apos;re confirming the result with the payment provider. This usually takes a few seconds.</p>
            </>
          ) : state === 'paid' ? (
            <>
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-maize-400 text-forest-950"><CircleCheck className="h-9 w-9" /></span>
              <h1 className="mt-4 font-display text-2xl font-semibold text-cream-50 sm:text-3xl">Payment confirmed</h1>
              <p className="mt-2 text-sm text-cream-200/85">
                {payment ? `${money(payment.amountCents)} received via ${payment.method.toUpperCase()}.` : 'Your payment was received.'} The kitchen has your order.
              </p>
            </>
          ) : state === 'pending' ? (
            <>
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-maize-100 text-maize-800"><Clock className="h-8 w-8" /></span>
              <h1 className="mt-4 font-display text-2xl font-semibold sm:text-3xl">Waiting for confirmation</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                We haven&apos;t received a final result from the payment provider yet{providerStatus ? ` (provider status: ${providerStatus})` : ''}. If you completed the payment, it will be confirmed automatically — keep this page open or check your order in a moment.
              </p>
            </>
          ) : state === 'failed' ? (
            <>
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-red-100 text-red-600"><CircleAlert className="h-8 w-8" /></span>
              <h1 className="mt-4 font-display text-2xl font-semibold text-red-900 sm:text-3xl">Payment not completed</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">The provider reported that this payment was {payment?.status || 'not completed'}. No order was sent to the kitchen. You can retry payment from your order page.</p>
            </>
          ) : (
            <>
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-red-100 text-red-600"><CircleAlert className="h-8 w-8" /></span>
              <h1 className="mt-4 font-display text-2xl font-semibold text-red-900 sm:text-3xl">We couldn&apos;t verify that payment</h1>
              <p className="mt-2 text-sm leading-relaxed text-ink-soft">{message || 'Enter the payment reference from your order to check its status.'}</p>
            </>
          )}
        </div>

        <div className="space-y-5 px-6 py-6 sm:px-10">
          {state === 'pending' ? (
            <div className="rounded-2xl bg-cream-100 px-4 py-3 text-center text-[13px] font-semibold text-ink-soft">
              Checking again automatically… {attempts > 0 ? `attempt ${attempts + 1} of 16` : ''}
            </div>
          ) : null}

          {payment ? (
            <dl className="grid gap-2 rounded-2xl bg-cream-100 p-4 text-sm sm:grid-cols-2">
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Reference</dt><dd className="font-mono font-bold text-forest-900">{payment.providerReference || reference}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Amount</dt><dd className="font-bold text-forest-900">{money(payment.amountCents)} {payment.currency}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Method</dt><dd className="font-bold text-forest-900">{payment.method.toUpperCase()}</dd></div>
              <div><dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Status</dt><dd className="font-bold capitalize text-forest-900">{payment.status.replace(/_/g, ' ')}</dd></div>
            </dl>
          ) : null}

          <div className="flex flex-col gap-2.5 sm:flex-row">
            {orderId ? (
              <Button full size="lg" iconRight={ArrowRight} onClick={() => navigate(`/orders/${orderId}`)}>
                {state === 'paid' ? 'Track your order' : 'View order'}
              </Button>
            ) : null}
            {state === 'pending' && reference ? (
              <Button variant="secondary" size="lg" icon={RefreshCw} onClick={() => void resolve(reference)}>
                Check now
              </Button>
            ) : null}
          </div>

          {state !== 'checking' ? (
            <div className="border-t border-forest-900/[0.07] pt-5">
              <p className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-forest-900"><Search className="h-4 w-4" /> Check another payment</p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setReference(input.trim());
                  setAttempts(0);
                  void resolve(input.trim());
                }}
                className="flex flex-col gap-2 sm:flex-row sm:items-end"
              >
                <Input className="flex-1" value={input} onChange={(e) => setInput(e.target.value)} placeholder="Order number or payment reference, e.g. ZE-260622-1042" aria-label="Payment reference" />
                <Button type="submit" variant="dark" disabled={!input.trim()}>Check status</Button>
              </form>
              <p className="mt-2 text-[12px] text-ink-mute">Find the reference on your order confirmation or in the Paynow message on your phone. <Link to="/orders" className="link">Go to my orders</Link></p>
            </div>
          ) : null}

          {state === 'pending' ? (
            <Alert tone="info">
              If money left your account but the status stays pending for more than 15 minutes, contact Zimbabwe Super App support with your reference — we will reconcile it with the provider. We never mark an unpaid order as paid.
            </Alert>
          ) : null}
        </div>
      </div>
    </div>
  );
}
