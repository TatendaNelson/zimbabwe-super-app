import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ArrowLeft, Banknote, Bike, Building2, Car, CheckCircle2, Clock, HeartPulse, MapPin, ShieldCheck, Smartphone, User, Wallet } from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { DriverProfile } from '../../lib/types';
import { Brand } from '../../components/Brand';
import { ImageUpload } from '../../components/ImageUpload';
import { Alert, Button, ErrorState, Input, PageLoader, Select, cx } from '../../components/ui';

type VehicleType = 'bicycle' | 'motorcycle' | 'car';
type PayoutMethod = 'ecocash' | 'innbucks' | 'bank';

const VEHICLES: Array<{ value: VehicleType; label: string; emoji: string; blurb: string; needsLicence: boolean }> = [
  { value: 'bicycle', label: 'Bicycle', emoji: '🚲', blurb: 'Great for short trips around the neighbourhood. No licence needed.', needsLicence: false },
  { value: 'motorcycle', label: 'Motorcycle', emoji: '🛵', blurb: 'Fast and efficient across Harare. Licence & registration required.', needsLicence: true },
  { value: 'car', label: 'Car', emoji: '🚗', blurb: 'Larger orders and bad-weather days. Licence & registration required.', needsLicence: true },
];

const PAYOUT_METHODS: Array<{ value: PayoutMethod; label: string }> = [
  { value: 'ecocash', label: 'EcoCash' },
  { value: 'innbucks', label: 'InnBucks' },
  { value: 'bank', label: 'Bank transfer' },
];

export default function DriverApply() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const appReq = useAsync(() => get<{ application: DriverProfile | null }>('/driver/application'), []);

  const [fullName, setFullName] = useState(user?.fullName || '');
  const [nationalId, setNationalId] = useState('');
  const [profilePhotoUrl, setProfilePhotoUrl] = useState<string | null>(null);
  const [idDocumentUrl, setIdDocumentUrl] = useState<string | null>(null);

  const [vehicleType, setVehicleType] = useState<VehicleType>('motorcycle');
  const [licenceNumber, setLicenceNumber] = useState('');
  const [licenceExpiry, setLicenceExpiry] = useState('');
  const [vehicleRegistration, setVehicleRegistration] = useState('');
  const [vehicleMakeModel, setVehicleMakeModel] = useState('');
  const [licenceDocumentUrl, setLicenceDocumentUrl] = useState<string | null>(null);
  const [vehicleDocumentUrl, setVehicleDocumentUrl] = useState<string | null>(null);

  const [emergencyName, setEmergencyName] = useState('');
  const [emergencyPhone, setEmergencyPhone] = useState('');

  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>('ecocash');
  const [payoutNumber, setPayoutNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [branch, setBranch] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const existing = appReq.data?.application || null;
  const needsLicence = useMemo(() => vehicleType !== 'bicycle', [vehicleType]);

  useEffect(() => {
    if (!existing) return;
    setFullName(existing.fullName || user?.fullName || '');
    setProfilePhotoUrl(existing.profilePhotoUrl || null);
    setIdDocumentUrl(existing.idDocumentUrl || null);
    setVehicleType(existing.vehicleType || 'motorcycle');
    setVehicleRegistration(existing.vehicleRegistration || '');
    setVehicleMakeModel(existing.vehicleMakeModel || '');
    setLicenceDocumentUrl(existing.licenceDocumentUrl || null);
    setVehicleDocumentUrl(existing.vehicleDocumentUrl || null);
    setEmergencyName(existing.emergencyContactName || '');
    setEmergencyPhone(existing.emergencyContactPhone || '');
    setPayoutMethod((existing.payoutMethod as PayoutMethod) || 'ecocash');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existing?.userId]);

  if (appReq.loading && !appReq.data) {
    return (
      <div className="grid min-h-screen place-items-center bg-cream-100">
        <div className="text-center">
          <Brand size={40} className="mb-4" />
          <PageLoader label="Loading your rider application…" />
        </div>
      </div>
    );
  }
  if (appReq.error) {
    return (
      <div className="container-x max-w-lg py-16">
        <ErrorState message={appReq.error} onRetry={() => void appReq.refetch()} />
      </div>
    );
  }
  if (existing && existing.status !== 'rejected') return <Navigate to="/rider" replace />;

  const phoneOk = Boolean(user?.phone && user?.phoneVerified);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!phoneOk) return setError('Verify your phone number in Account settings before applying.');
    if (fullName.trim().length < 2) return setError('Enter your full name as it appears on your national ID.');
    if (nationalId.trim().length < 5) return setError('Enter your national ID number.');
    if (!idDocumentUrl) return setError('Upload a clear photo or PDF of your national ID.');
    if (needsLicence) {
      if (!licenceNumber.trim()) return setError('Enter your driver’s licence number.');
      if (!vehicleRegistration.trim()) return setError('Enter your vehicle registration number.');
      if (!licenceDocumentUrl) return setError('Upload a photo of your driver’s licence.');
    }
    if (emergencyName.trim().length < 2) return setError('Enter the name of your emergency contact.');
    if (emergencyPhone.trim().length < 9) return setError('Enter a valid phone number for your emergency contact.');

    const payoutDetails: Record<string, string> =
      payoutMethod === 'bank'
        ? { bankName: bankName.trim(), accountName: accountName.trim(), accountNumber: accountNumber.trim(), branch: branch.trim() }
        : { number: payoutNumber.trim() };
    if (Object.values(payoutDetails).some((v) => !v)) {
      return setError(payoutMethod === 'bank' ? 'Fill in all bank account details.' : 'Enter the mobile money number for your payouts.');
    }

    setSubmitting(true);
    try {
      await post('/driver/apply', {
        fullName: fullName.trim(),
        nationalId: nationalId.trim(),
        licenceNumber: needsLicence ? licenceNumber.trim() : null,
        licenceExpiry: needsLicence && licenceExpiry ? licenceExpiry : null,
        vehicleType,
        vehicleRegistration: needsLicence ? vehicleRegistration.trim() : null,
        vehicleMakeModel: vehicleMakeModel.trim() || null,
        profilePhotoUrl,
        idDocumentUrl,
        licenceDocumentUrl: needsLicence ? licenceDocumentUrl : null,
        vehicleDocumentUrl: vehicleDocumentUrl || null,
        emergencyContactName: emergencyName.trim(),
        emergencyContactPhone: emergencyPhone.trim(),
        payoutMethod,
        payoutDetails,
      });
      toast.success('Application submitted', 'Our Harare team reviews rider applications — usually within one working day.');
      navigate('/rider', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-cream-100">
      <header className="border-b border-forest-900/[0.06] bg-cream-100/90 glass">
        <div className="container-x flex h-16 items-center justify-between">
          <Brand size={32} />
          <Link to="/" className="inline-flex items-center gap-1.5 text-[13px] font-bold text-forest-700 hover:text-clay-600">
            <ArrowLeft className="h-4 w-4" /> Back to Zimbabwe Super App
          </Link>
        </div>
      </header>

      <div className="container-x max-w-6xl py-8 sm:py-10">
        <div className="max-w-2xl">
          <p className="eyebrow">Ride with Zimbabwe Super App</p>
          <h1 className="mt-1.5 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Earn on your own schedule</h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            Deliver food from Harare’s best kitchens using a bicycle, motorcycle or car. Go online when it suits you, accept the offers you want, and get paid for every completed delivery. Applications are reviewed by our team, usually within one working day.
          </p>
        </div>

        {existing?.status === 'rejected' ? (
          <Alert tone="error" title="Your previous application needs changes" className="mt-5 max-w-2xl">
            {existing.rejectionReason || 'Please review your details and resubmit.'}
          </Alert>
        ) : null}

        {!phoneOk ? (
          <Alert tone="warning" title="Verify your phone number first" className="mt-5 max-w-2xl">
            Riders need a verified Zimbabwean mobile number so customers and restaurants can reach you.{' '}
            <Link to="/account" className="font-bold underline">
              Verify your number in Account settings
            </Link>{' '}
            and then come back to this page.
          </Alert>
        ) : null}

        <form onSubmit={submit} className="mt-6 grid items-start gap-5 lg:grid-cols-[1fr_340px]">
          <div className="space-y-5">
            {/* About you */}
            <section className="card p-5 sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest-50 text-forest-700">
                  <User className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">About you</h2>
                  <p className="text-[12.5px] text-ink-mute">Exactly as it appears on your national ID.</p>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Input label="Full name" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. Tapiwa Moyo" maxLength={80} />
                <div>
                  <p className="label-base">Mobile number</p>
                  <div className="flex h-12 items-center justify-between rounded-2xl border border-forest-200 bg-forest-50 px-4 text-sm font-bold text-forest-900">
                    <span>{user?.phone || 'Not set'}</span>
                    {phoneOk ? (
                      <span className="inline-flex items-center gap-1 text-[12px] font-bold text-forest-700">
                        <CheckCircle2 className="h-4 w-4" /> Verified
                      </span>
                    ) : (
                      <Link to="/account" className="text-[12px] font-bold text-clay-600 underline">
                        Verify
                      </Link>
                    )}
                  </div>
                </div>
                <Input label="National ID number" required value={nationalId} onChange={(e) => setNationalId(e.target.value)} placeholder="e.g. 63-1234567 A 00" hint="Encrypted and only used to verify your identity." maxLength={40} autoComplete="off" />
                <div>
                  <p className="label-base">Email</p>
                  <div className="flex h-12 items-center rounded-2xl border border-forest-900/10 bg-cream-100 px-4 text-sm font-semibold text-ink-soft">{user?.email || 'Not provided'}</div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <ImageUpload label="Profile photo" hint="optional" value={profilePhotoUrl} onChange={setProfilePhotoUrl} aspect="square" kind="driver-profile" compact />
                <ImageUpload label="National ID" hint="required · photo or PDF" value={idDocumentUrl} onChange={setIdDocumentUrl} isPrivate kind="driver-id" allowPdf />
              </div>
            </section>

            {/* Vehicle */}
            <section className="card p-5 sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest-50 text-forest-700">
                  <Bike className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">Your vehicle</h2>
                  <p className="text-[12.5px] text-ink-mute">Pick what you’ll deliver with. You can change it later with operations.</p>
                </div>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                {VEHICLES.map((v) => (
                  <button
                    key={v.value}
                    type="button"
                    onClick={() => setVehicleType(v.value)}
                    className={cx(
                      'rounded-2xl border p-3.5 text-left transition',
                      vehicleType === v.value ? 'border-forest-700 bg-forest-50 shadow-soft ring-2 ring-forest-700/15' : 'border-forest-900/10 bg-white hover:border-forest-900/25',
                    )}
                  >
                    <span className="text-2xl" aria-hidden>
                      {v.emoji}
                    </span>
                    <p className="mt-1.5 text-sm font-extrabold text-forest-900">{v.label}</p>
                    <p className="mt-0.5 text-[12px] leading-snug text-ink-mute">{v.blurb}</p>
                  </button>
                ))}
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {needsLicence ? (
                  <>
                    <Input label="Driver’s licence number" required value={licenceNumber} onChange={(e) => setLicenceNumber(e.target.value)} placeholder="e.g. 12345678" maxLength={40} />
                    <Input label="Licence expiry date" type="date" value={licenceExpiry} onChange={(e) => setLicenceExpiry(e.target.value)} hint="Optional, but helps us remind you before it lapses." />
                    <Input label="Vehicle registration" required value={vehicleRegistration} onChange={(e) => setVehicleRegistration(e.target.value.toUpperCase())} placeholder="e.g. ABC 1234" maxLength={30} />
                    <Input label="Make & model" value={vehicleMakeModel} onChange={(e) => setVehicleMakeModel(e.target.value)} placeholder="e.g. Honda CB125 / Toyota Wish" maxLength={80} />
                  </>
                ) : (
                  <div className="sm:col-span-2">
                    <Input label="Bicycle details" value={vehicleMakeModel} onChange={(e) => setVehicleMakeModel(e.target.value)} placeholder="e.g. Mountain bike, size L (optional)" maxLength={80} hint="No licence or registration needed for bicycle riders." />
                  </div>
                )}
              </div>

              {needsLicence ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <ImageUpload label="Driver’s licence" hint="required · photo or PDF" value={licenceDocumentUrl} onChange={setLicenceDocumentUrl} isPrivate kind="driver-licence" allowPdf />
                  <ImageUpload label="Vehicle papers" hint="optional · registration book / insurance" value={vehicleDocumentUrl} onChange={setVehicleDocumentUrl} isPrivate kind="driver-vehicle" allowPdf />
                </div>
              ) : null}

              <p className="mt-4 flex items-start gap-1.5 rounded-xl bg-cream-100 px-3 py-2 text-[12px] leading-snug text-ink-soft">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" />
                Documents are stored privately and encrypted. Only the Zimbabwe Super App verification team can view them.
              </p>
            </section>

            {/* Emergency contact */}
            <section className="card p-5 sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest-50 text-forest-700">
                  <HeartPulse className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">Emergency contact</h2>
                  <p className="text-[12.5px] text-ink-mute">Someone we can call if something happens while you’re on a delivery.</p>
                </div>
              </div>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Input label="Contact name" required value={emergencyName} onChange={(e) => setEmergencyName(e.target.value)} placeholder="e.g. Rutendo Moyo" maxLength={80} />
                <Input label="Contact phone" required value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} placeholder="0771 234 567" inputMode="tel" />
              </div>
            </section>

            {/* Payout */}
            <section className="card p-5 sm:p-6">
              <div className="flex items-center gap-2.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-forest-50 text-forest-700">
                  <Wallet className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <h2 className="text-[16px] font-extrabold text-forest-900">Where should we pay you?</h2>
                  <p className="text-[12.5px] text-ink-mute">Your delivery earnings are settled to this account. Details are encrypted at rest.</p>
                </div>
              </div>

              <div className="mt-4">
                <p className="label-base">Payout channel</p>
                <div className="grid grid-cols-3 gap-2">
                  {PAYOUT_METHODS.map((m) => (
                    <button
                      key={m.value}
                      type="button"
                      onClick={() => setPayoutMethod(m.value)}
                      className={cx(
                        'flex h-12 items-center justify-center gap-1.5 rounded-2xl border px-2 text-[13px] font-bold transition',
                        payoutMethod === m.value ? 'border-forest-700 bg-forest-50 text-forest-900 shadow-soft' : 'border-forest-900/10 bg-white text-ink-soft hover:border-forest-900/25',
                      )}
                    >
                      {m.value === 'bank' ? <Building2 className="h-4 w-4" /> : <Smartphone className="h-4 w-4" />}
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {payoutMethod === 'bank' ? (
                  <>
                    <Input label="Bank name" required value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. CBZ Bank" />
                    <Input label="Branch" required value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. Avondale" />
                    <Input label="Account name" required value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Your full name" />
                    <Input label="Account number" required value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} inputMode="numeric" placeholder="01234567890" />
                  </>
                ) : (
                  <div className="sm:col-span-2">
                    <Input label={payoutMethod === 'ecocash' ? 'EcoCash number' : 'InnBucks number'} required value={payoutNumber} onChange={(e) => setPayoutNumber(e.target.value)} inputMode="tel" placeholder="0771 234 567" hint="Use the number registered in your own name." />
                  </div>
                )}
              </div>
            </section>

            {error ? <Alert tone="error">{error}</Alert> : null}

            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-[12px] leading-snug text-ink-mute">
                By applying you confirm the information is accurate and agree to Zimbabwe Super App’ rider terms and safety rules.
              </p>
              <Button type="submit" size="lg" loading={submitting} disabled={!phoneOk} icon={CheckCircle2} className="shrink-0">
                {existing?.status === 'rejected' ? 'Resubmit application' : 'Submit application'}
              </Button>
            </div>
          </div>

          {/* Aside */}
          <aside className="space-y-4 lg:sticky lg:top-6">
            <div className="overflow-hidden rounded-3xl bg-forest-900 text-cream-50 shadow-lift">
              <div className="bg-gradient-to-br from-forest-800 to-forest-900 px-5 pb-5 pt-5">
                <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-maize-300">Rider earnings</p>
                <p className="mt-1.5 font-display text-2xl font-semibold leading-tight">Get paid per delivery</p>
                <p className="mt-1.5 text-[13px] leading-relaxed text-cream-200/80">A base fee for every pickup plus a per-kilometre rate for the distance to the customer. The exact amount is shown on every offer before you accept — no surprises.</p>
              </div>
              <ul className="space-y-3 px-5 py-4 text-[13px]">
                {[
                  { icon: Banknote, title: 'Keep 100% of your delivery pay', text: 'Riders are paid the full delivery fee shown on the offer.' },
                  { icon: Clock, title: 'Work when you want', text: 'Go online and offline whenever it suits you — no shifts or rotas.' },
                  { icon: MapPin, title: 'Offers near you', text: 'We send offers based on your location, ETA and current workload.' },
                  { icon: Smartphone, title: 'Cash orders are clear', text: 'If an order is cash on delivery, the amount to collect is shown up front.' },
                ].map((item) => (
                  <li key={item.title} className="flex items-start gap-3">
                    <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-white/10 text-maize-300">
                      <item.icon className="h-4 w-4" />
                    </span>
                    <div>
                      <p className="font-bold leading-snug text-white">{item.title}</p>
                      <p className="mt-0.5 text-[12px] leading-snug text-cream-200/70">{item.text}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="card p-5">
              <h3 className="text-[15px] font-extrabold text-forest-900">What you’ll need</h3>
              <ul className="mt-3 space-y-2 text-[13px] text-ink-soft">
                {['A verified Zimbabwean mobile number', 'National ID (photo or PDF)', 'Driver’s licence & vehicle papers for motorcycle or car', 'A smartphone with location turned on', 'EcoCash, InnBucks or a bank account'].map((t) => (
                  <li key={t} className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-forest-600" />
                    {t}
                  </li>
                ))}
              </ul>
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-cream-100 px-3 py-2.5 text-[12.5px] text-ink-soft">
                <Car className="h-4 w-4 shrink-0 text-forest-600" />
                Bicycles, motorcycles and cars are all welcome.
              </div>
            </div>
          </aside>
        </form>
      </div>
    </div>
  );
}
