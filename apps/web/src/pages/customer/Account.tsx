import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bike, Check, CircleAlert, LogOut, Phone, Save, ShieldCheck, Store, Shield, User as UserIcon } from 'lucide-react';
import { errorMessage, patch, post } from '../../lib/api';
import { useAuth, homeForRole } from '../../lib/auth';
import { formatDate, initials } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { Alert, Badge, Button, Input } from '../../components/ui';

export default function AccountPage() {
  const { user, logout, refreshUser, updateUser, requestOtp, verifyOtp } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);

  const [phoneStep, setPhoneStep] = useState<'idle' | 'enter' | 'otp'>('idle');
  const [newPhone, setNewPhone] = useState('');
  const [otpPhone, setOtpPhone] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [phoneBusy, setPhoneBusy] = useState(false);

  if (!user) return null;

  async function saveName(e: React.FormEvent) {
    e.preventDefault();
    setNameError(null);
    if (fullName.trim().length < 2) {
      setNameError('Enter your full name.');
      return;
    }
    setSavingName(true);
    try {
      await patch('/me', { fullName: fullName.trim() });
      updateUser({ fullName: fullName.trim() });
      toast.success('Profile updated');
    } catch (err) {
      setNameError(errorMessage(err));
    } finally {
      setSavingName(false);
    }
  }

  async function sendVerificationForCurrent() {
    const phone = user?.phone;
    if (!phone) return;
    setPhoneError(null);
    setPhoneBusy(true);
    try {
      const res = await requestOtp(phone, 'verify_phone');
      setOtpPhone(phone);
      setDevCode(res.devCode || null);
      setNotice(res.message || 'We sent a 6-digit code to your phone.');
      setOtpCode('');
      setPhoneStep('otp');
    } catch (err) {
      setPhoneError(errorMessage(err));
    } finally {
      setPhoneBusy(false);
    }
  }

  async function submitNewPhone(e: React.FormEvent) {
    e.preventDefault();
    setPhoneError(null);
    setPhoneBusy(true);
    try {
      const res = await post<{ phone: string; channel: string; devCode?: string; expiresInSeconds: number }>('/me/phone', { phone: newPhone.trim() });
      setOtpPhone(res.phone);
      setDevCode(res.devCode || null);
      setNotice('We sent a 6-digit code to verify your new number.');
      setOtpCode('');
      setPhoneStep('otp');
      await refreshUser();
    } catch (err) {
      setPhoneError(errorMessage(err));
    } finally {
      setPhoneBusy(false);
    }
  }

  async function confirmOtp(e: React.FormEvent) {
    e.preventDefault();
    setPhoneError(null);
    setPhoneBusy(true);
    try {
      const updated = await verifyOtp({ phone: otpPhone, code: otpCode.trim(), purpose: 'verify_phone' });
      toast.success('Phone number verified', 'You can now place orders and receive delivery updates.');
      setPhoneStep('idle');
      setDevCode(null);
      setNotice(null);
      setNewPhone('');
      if (updated) updateUser(updated);
    } catch (err) {
      setPhoneError(errorMessage(err));
    } finally {
      setPhoneBusy(false);
    }
  }

  const portalLink =
    user.role === 'admin'
      ? { to: '/admin', label: 'Open admin console', icon: Shield }
      : user.role === 'restaurant_owner' || user.role === 'restaurant_staff'
        ? { to: '/restaurant/orders', label: 'Open partner dashboard', icon: Store }
        : user.role === 'driver'
          ? { to: '/rider', label: 'Open rider app', icon: Bike }
          : null;

  return (
    <div className="container-x max-w-3xl py-6 sm:py-8">
      <p className="eyebrow">Your profile</p>
      <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Account settings</h1>

      <div className="card mt-6 flex flex-wrap items-center gap-4 p-5 sm:p-6">
        <span className="grid h-16 w-16 place-items-center rounded-full bg-forest-800 text-xl font-extrabold text-cream-50">{initials(user.fullName)}</span>
        <div className="min-w-0 flex-1">
          <p className="font-display text-xl font-semibold text-forest-900">{user.fullName}</p>
          <p className="mt-0.5 text-[13px] text-ink-mute">{user.email || 'No email on file'} · Joined {formatDate(user.createdAt)}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Badge tone="dark">{user.role.replace(/_/g, ' ')}</Badge>
            {user.phoneVerified ? <Badge tone="green"><Check className="h-3 w-3" /> Phone verified</Badge> : <Badge tone="amber">Phone not verified</Badge>}
          </div>
        </div>
        {portalLink ? (
          <Link to={portalLink.to} className="inline-flex h-11 items-center gap-2 rounded-2xl bg-forest-800 px-4 text-sm font-bold text-cream-50 transition hover:bg-forest-900">
            <portalLink.icon className="h-4 w-4" /> {portalLink.label}
          </Link>
        ) : null}
      </div>

      <div className="mt-5 grid gap-5">
        {/* Profile */}
        <section className="card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><UserIcon className="h-5 w-5 text-clay-500" /> Personal details</h2>
          <form onSubmit={saveName} className="mt-4 space-y-4">
            {nameError ? <Alert tone="error">{nameError}</Alert> : null}
            <Input label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} maxLength={80} required />
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="label-base">Email address</p>
                <p className="rounded-2xl border border-forest-900/10 bg-cream-100 px-4 py-3 text-[15px] text-ink-soft">{user.email || 'Not added yet'}</p>
              </div>
              <div>
                <p className="label-base">Account role</p>
                <p className="rounded-2xl border border-forest-900/10 bg-cream-100 px-4 py-3 text-[15px] capitalize text-ink-soft">{user.role.replace(/_/g, ' ')}</p>
              </div>
            </div>
            <Button type="submit" loading={savingName} icon={Save} disabled={fullName.trim() === user.fullName}>Save changes</Button>
          </form>
        </section>

        {/* Phone */}
        <section className="card p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-semibold"><Phone className="h-5 w-5 text-clay-500" /> Mobile number</h2>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-mute">Your mobile number is used for delivery calls, OTP sign-in and order updates on WhatsApp where available.</p>

          {phoneError ? <Alert tone="error" className="mt-4">{phoneError}</Alert> : null}

          {phoneStep === 'otp' ? (
            <div className="mt-4 space-y-4">
              {notice ? <Alert tone="info">{notice}</Alert> : null}
              {devCode ? (
                <Alert tone="warning" title="Development mode — code not sent by SMS">
                  <div className="flex items-center justify-between gap-3">
                    <span>Your code is <span className="font-mono text-base font-extrabold tracking-[0.2em]">{devCode}</span></span>
                    <Button size="sm" variant="dark" onClick={() => setOtpCode(devCode)}>Fill code</Button>
                  </div>
                </Alert>
              ) : null}
              <form onSubmit={confirmOtp} className="space-y-3">
                <Input
                  label={`6-digit code sent to ${otpPhone}`}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••••"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="[&_input]:text-center [&_input]:font-mono [&_input]:text-2xl [&_input]:font-extrabold [&_input]:tracking-[0.5em]"
                  maxLength={6}
                  required
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" loading={phoneBusy} disabled={otpCode.length !== 6} icon={ShieldCheck}>Verify number</Button>
                  <Button variant="ghost" onClick={() => { setPhoneStep('idle'); setPhoneError(null); }} disabled={phoneBusy}>Cancel</Button>
                </div>
              </form>
            </div>
          ) : (
            <>
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-forest-900/10 bg-cream-50 px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <span className="grid h-10 w-10 place-items-center rounded-xl bg-forest-50 text-forest-700"><Phone className="h-5 w-5" /></span>
                  <div>
                    <p className="text-sm font-extrabold text-forest-900">{user.phone || 'No number linked'}</p>
                    <p className="text-[12px] font-medium text-ink-mute">{user.phone ? (user.phoneVerified ? 'Verified — ready for orders' : 'Not verified yet') : 'Add a number to place orders'}</p>
                  </div>
                </div>
                {user.phone ? (
                  user.phoneVerified ? (
                    <Button variant="secondary" size="sm" onClick={() => { setNewPhone(''); setPhoneStep('enter'); setPhoneError(null); }}>Change number</Button>
                  ) : (
                    <Button size="sm" icon={ShieldCheck} loading={phoneBusy} onClick={() => void sendVerificationForCurrent()}>Verify now</Button>
                  )
                ) : (
                  <Button size="sm" onClick={() => { setPhoneStep('enter'); setPhoneError(null); }}>Add number</Button>
                )}
              </div>

              {phoneStep === 'enter' ? (
                <form onSubmit={submitNewPhone} className="mt-4 space-y-3 rounded-2xl border border-forest-900/10 bg-white p-4">
                  {!user.phoneVerified ? (
                    <Alert tone="warning">Changing your number will sign you out of checkout until the new number is verified. Your basket is kept.</Alert>
                  ) : null}
                  <Input label="New Zimbabwean mobile number" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="0771 234 567" inputMode="tel" hint="We'll send a 6-digit code to confirm it's yours." required />
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" loading={phoneBusy} icon={Phone}>Send code</Button>
                    <Button variant="ghost" onClick={() => setPhoneStep('idle')} disabled={phoneBusy}>Cancel</Button>
                  </div>
                </form>
              ) : null}

              {!user.phoneVerified && user.phone && phoneStep === 'idle' ? (
                <p className="mt-3 flex items-start gap-2 text-[12.5px] leading-relaxed text-maize-900"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" /> Verify your number to place orders — it protects your account and lets your rider reach you.</p>
              ) : null}
            </>
          )}
        </section>

        <section className="card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-semibold">Sign out</h2>
            <p className="mt-0.5 text-[13px] text-ink-mute">Sign out of Zimbabwe Super App on this device. Your basket stays saved locally.</p>
          </div>
          <Button
            variant="secondary"
            icon={LogOut}
            onClick={async () => {
              await logout();
              navigate('/');
            }}
          >
            Sign out
          </Button>
        </section>
      </div>
    </div>
  );
}
