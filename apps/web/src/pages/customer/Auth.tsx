import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, KeyRound, Lock, Phone, ShieldCheck, Sparkles, User as UserIcon } from 'lucide-react';
import { useAuth, homeForRole } from '../../lib/auth';
import { useAppConfig } from '../../lib/config';
import { ApiError, errorMessage } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { Alert, Button, Input, cx } from '../../components/ui';
import { Brand } from '../../components/Brand';

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: { client_id: string; callback: (res: { credential: string }) => void }) => void;
          renderButton: (el: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

function GoogleButton({ clientId, onCredential, onError }: { clientId: string; onCredential: (credential: string) => void; onError: (message: string) => void }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cbRef = useRef(onCredential);
  cbRef.current = onCredential;

  useEffect(() => {
    let cancelled = false;
    function init() {
      if (cancelled || !ref.current || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: clientId,
        callback: (res) => {
          if (res.credential) cbRef.current(res.credential);
          else onError('Google did not return a credential. Try again.');
        },
      });
      window.google.accounts.id.renderButton(ref.current, { theme: 'outline', size: 'large', width: 320, text: 'continue_with', shape: 'pill' });
    }
    if (window.google?.accounts?.id) {
      init();
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-google-gsi]');
      if (existing) {
        existing.addEventListener('load', init, { once: true });
      } else {
        const script = document.createElement('script');
        script.src = 'https://accounts.google.com/gsi/client';
        script.async = true;
        script.defer = true;
        script.dataset.googleGsi = 'true';
        script.onload = init;
        script.onerror = () => onError('Google sign-in could not be loaded. Check your connection.');
        document.head.appendChild(script);
      }
    }
    return () => {
      cancelled = true;
    };
  }, [clientId, onError]);

  return <div ref={ref} className="flex justify-center" />;
}

type Step = 'password' | 'register' | 'otp';

export default function AuthPage({ initialMode = 'login' }: { initialMode?: 'login' | 'register' }) {
  const { login, register, verifyOtp, requestOtp, loginWithGoogle, user } = useAuth();
  const { config } = useAppConfig();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const nextParam = params.get('next');
  const safeNext = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : null;

  const [step, setStep] = useState<Step>(initialMode === 'register' ? 'register' : 'password');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // OTP step state
  const [otpPhone, setOtpPhone] = useState('');
  const [otpPurpose, setOtpPurpose] = useState<'verify_phone' | 'login'>('verify_phone');
  const [otpCode, setOtpCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [otpNotice, setOtpNotice] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (initialMode === 'register') setStep('register');
    else if (initialMode === 'login') setStep((s) => (s === 'register' ? 'password' : s));
    setError(null);
  }, [initialMode]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  function finish(role: string) {
    navigate(safeNext || homeForRole(role), { replace: true });
  }

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await login(identifier.trim(), password);
      toast.success(`Welcome back, ${u.fullName.split(' ')[0]}`);
      finish(u.role);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'PHONE_NOT_VERIFIED') {
        const p = (err.details as { phone?: string } | undefined)?.phone || identifier;
        setError(null);
        setOtpPhone(p);
        setOtpPurpose('verify_phone');
        setOtpCode('');
        setStep('otp');
        try {
          const res = await requestOtp(p, 'verify_phone');
          setDevCode(res.devCode || null);
          setOtpNotice('Verify your phone number to finish signing in. We sent a new 6-digit code.');
          setResendIn(30);
        } catch (e2) {
          setOtpNotice(null);
          setError(errorMessage(e2));
        }
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await register({ fullName: fullName.trim(), phone: phone.trim(), email: email.trim() || undefined, password });
      setOtpPhone(res.phone);
      setOtpPurpose('verify_phone');
      setOtpCode('');
      setDevCode(res.devCode || null);
      setOtpNotice(res.message);
      setResendIn(30);
      setStep('otp');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function startCodeLogin() {
    setError(null);
    const raw = identifier.trim();
    if (!raw) {
      setError('Enter your phone number first, then tap “Sign in with a code”.');
      return;
    }
    setBusy(true);
    try {
      const res = await requestOtp(raw, 'login');
      setOtpPhone(res.phone);
      setOtpPurpose('login');
      setOtpCode('');
      setDevCode(res.devCode || null);
      setOtpNotice(res.message || 'We sent you a 6-digit sign-in code.');
      setResendIn(30);
      setStep('otp');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const u = await verifyOtp({ phone: otpPhone, code: otpCode.trim(), purpose: otpPurpose });
      toast.success(otpPurpose === 'verify_phone' ? 'Phone verified — welcome to Zimbabwe Super App!' : `Welcome back, ${u.fullName.split(' ')[0]}`);
      finish(u.role);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    setBusy(true);
    try {
      const res = await requestOtp(otpPhone, otpPurpose);
      setDevCode(res.devCode || null);
      setOtpNotice(res.message || 'A new code has been sent.');
      setResendIn(30);
      toast.success('New code sent');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleGoogle(credential: string) {
    setError(null);
    setBusy(true);
    try {
      const u = await loginWithGoogle(credential);
      toast.success(`Welcome, ${u.fullName.split(' ')[0]}`);
      finish(u.role);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-forest-900 lg:flex lg:flex-col lg:justify-between lg:p-12">
        <img src="/images/hero.jpg" alt="" className="absolute inset-0 h-full w-full object-cover opacity-25" />
        <div className="absolute inset-0 bg-gradient-to-br from-forest-950/95 via-forest-900/85 to-forest-800/70" />
        <div className="relative">
          <Link to="/">
            <Brand light size={40} showTag />
          </Link>
        </div>
        <div className="relative max-w-md">
          <p className="eyebrow text-maize-300">Zimbabwe&apos;s own delivery app</p>
          <h1 className="mt-3 font-display text-[42px] font-semibold leading-[1.05] text-cream-50">
            The food you love,
            <br />
            from the kitchens
            <br />
            you trust.
          </h1>
          <p className="mt-5 text-[15px] leading-relaxed text-cream-200/80">Sadza, braai, curry, pizza or a proper flat white — ordered in seconds, tracked live to your gate, paid the way Zimbabwe pays.</p>
          <ul className="mt-8 space-y-3 text-sm text-cream-100">
            {['Order from Harare&apos;s best-loved kitchens', 'Track your rider live on the map', 'EcoCash, InnBucks, card or cash on delivery'].map((t) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-maize-400/20 text-maize-300">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <span dangerouslySetInnerHTML={{ __html: t }} />
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-cream-200/50">© {new Date().getFullYear()} Zimbabwe Super App · Harare, Zimbabwe</p>
      </div>

      {/* Form panel */}
      <div className="flex flex-col bg-cream-100">
        <div className="flex items-center justify-between px-5 py-4 lg:hidden">
          <Link to="/">
            <Brand size={32} />
          </Link>
          <Link to="/" className="text-sm font-bold text-forest-700">
            Back to home
          </Link>
        </div>
        <div className="flex flex-1 items-center justify-center px-5 py-8 sm:px-10">
          <div className="w-full max-w-md animate-fade-up">
            {step !== 'otp' ? (
              <>
                <h2 className="font-display text-3xl font-semibold text-forest-900 sm:text-4xl">{step === 'password' ? 'Welcome back' : 'Join Zimbabwe Super App'}</h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  {step === 'password' ? 'Sign in to order, track deliveries and manage your account.' : 'Create your account with your Zimbabwean mobile number — it takes less than a minute.'}
                </p>

                <div className="mt-6 grid grid-cols-2 rounded-2xl bg-forest-900/[0.06] p-1">
                  <button type="button" onClick={() => { setStep('password'); setError(null); }} className={cx('rounded-xl py-2.5 text-sm font-bold transition', step === 'password' ? 'bg-white text-forest-900 shadow-sm' : 'text-ink-soft')}>
                    Sign in
                  </button>
                  <button type="button" onClick={() => { setStep('register'); setError(null); }} className={cx('rounded-xl py-2.5 text-sm font-bold transition', step === 'register' ? 'bg-white text-forest-900 shadow-sm' : 'text-ink-soft')}>
                    Create account
                  </button>
                </div>

                {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}

                {step === 'password' ? (
                  <form onSubmit={handleLogin} className="mt-5 space-y-4" noValidate>
                    <Input label="Phone number or email" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="0771 234 567 or you@example.co.zw" autoComplete="username" autoFocus required />
                    <Input label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Your password" autoComplete="current-password" required />
                    <Button type="submit" size="lg" full loading={busy} iconRight={ArrowRight}>
                      Sign in
                    </Button>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <button type="button" onClick={() => void startCodeLogin()} disabled={busy} className="inline-flex items-center gap-1.5 font-bold text-forest-700 hover:text-clay-600">
                        <KeyRound className="h-3.5 w-3.5" /> Sign in with a code instead
                      </button>
                      <span className="text-ink-mute">Forgot password? Ask support.</span>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleRegister} className="mt-5 space-y-4" noValidate>
                    <Input label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Tendai Moyo" autoComplete="name" required autoFocus />
                    <Input label="Mobile number" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0771 234 567" inputMode="tel" autoComplete="tel" hint="Zimbabwean numbers only — e.g. 0771 234 567, 0712…, 0783…, 0786…" required />
                    <Input label="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.co.zw" autoComplete="email" hint="Used for receipts and order updates." />
                    <Input label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 8 characters, with a number" autoComplete="new-password" hint="Use at least 8 characters, including a letter and a number." required />
                    <Button type="submit" size="lg" full loading={busy} iconRight={ArrowRight}>
                      Create account
                    </Button>
                    <p className="text-center text-[12px] leading-relaxed text-ink-mute">We&apos;ll send a 6-digit code to verify your mobile number. By joining you agree to use Zimbabwe Super App fairly and respectfully.</p>
                  </form>
                )}

                {config?.googleClientId ? (
                  <>
                    <div className="my-6 flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider text-ink-mute">
                      <span className="h-px flex-1 bg-forest-900/10" /> or <span className="h-px flex-1 bg-forest-900/10" />
                    </div>
                    <GoogleButton clientId={config.googleClientId} onCredential={(c) => void handleGoogle(c)} onError={(m) => setError(m)} />
                  </>
                ) : null}
              </>
            ) : (
              <div>
                <button type="button" onClick={() => { setStep('password'); setError(null); }} className="mb-6 inline-flex items-center gap-1.5 text-sm font-bold text-forest-700 hover:text-clay-600">
                  <ArrowLeft className="h-4 w-4" /> Back to sign in
                </button>
                <span className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-forest-800 text-maize-300">
                  <ShieldCheck className="h-7 w-7" />
                </span>
                <h2 className="font-display text-3xl font-semibold text-forest-900">{otpPurpose === 'login' ? 'Enter your sign-in code' : 'Verify your number'}</h2>
                <p className="mt-2 text-sm leading-relaxed text-ink-soft">
                  We sent a 6-digit code to <span className="font-bold text-forest-900">{otpPhone}</span>. Enter it below — the code expires in 10 minutes.
                </p>

                {otpNotice ? <Alert tone="info" className="mt-4">{otpNotice}</Alert> : null}
                {devCode ? (
                  <Alert tone="warning" className="mt-3" title="Development mode — code not sent by SMS">
                    <div className="flex items-center justify-between gap-3">
                      <span>
                        Your code is <span className="font-mono text-base font-extrabold tracking-[0.2em]">{devCode}</span>
                      </span>
                      <Button size="sm" variant="dark" onClick={() => setOtpCode(devCode)}>
                        Fill code
                      </Button>
                    </div>
                  </Alert>
                ) : null}
                {error ? <Alert tone="error" className="mt-4">{error}</Alert> : null}

                <form onSubmit={handleVerify} className="mt-5 space-y-4">
                  <Input
                    label="6-digit code"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    className="[&_input]:text-center [&_input]:font-mono [&_input]:text-2xl [&_input]:font-extrabold [&_input]:tracking-[0.5em]"
                    maxLength={6}
                    autoFocus
                    required
                  />
                  <Button type="submit" size="lg" full loading={busy} disabled={otpCode.length !== 6} iconRight={ArrowRight}>
                    Verify &amp; continue
                  </Button>
                </form>
                <div className="mt-5 flex items-center justify-between text-[13px]">
                  <span className="text-ink-mute">Didn&apos;t get the code?</span>
                  <button type="button" onClick={() => void resend()} disabled={busy || resendIn > 0} className="font-bold text-forest-700 hover:text-clay-600 disabled:text-ink-mute disabled:opacity-60">
                    {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
                  </button>
                </div>
                <p className="mt-6 flex items-center gap-1.5 text-[12px] text-ink-mute">
                  <Phone className="h-3.5 w-3.5" /> Wrong number? Go back and edit it before requesting another code.
                </p>
              </div>
            )}

            {config?.otpDevMode && step !== 'otp' ? (
              <div className="mt-8 rounded-2xl border border-dashed border-forest-900/15 bg-white/60 p-4">
                <p className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-forest-700">
                  <Lock className="h-3.5 w-3.5" /> Local demo accounts
                </p>
                <p className="mt-1 text-[12px] leading-relaxed text-ink-mute">OTP codes are echoed on screen in development. Demo password for every seeded account: <span className="font-mono font-bold text-forest-900">ZimSuper#2026</span></p>
                <div className="mt-2 grid gap-1 text-[12px] text-ink-soft">
                  <span><span className="font-bold">Customer:</span> tendai@example.co.zw</span>
                  <span><span className="font-bold">Restaurant:</span> chido@mbuya.co.zw</span>
                  <span><span className="font-bold">Rider:</span> tapiwa@rider.co.zw</span>
                  <span><span className="font-bold">Admin:</span> admin@zaieats.co.zw</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
        <div className="hidden px-10 pb-6 text-center text-xs text-ink-mute lg:block">
          <UserIcon className="mr-1 inline h-3.5 w-3.5" /> Restaurant partner or rider? Sign in here with the same account.
        </div>
      </div>
    </div>
  );
}
