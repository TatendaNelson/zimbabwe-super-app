import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, Clock, MapPin, Store, Wallet } from 'lucide-react';
import { errorMessage, get, post } from '../../lib/api';
import { useAppConfig } from '../../lib/config';
import { useAsync } from '../../lib/hooks';
import { useToast } from '../../lib/toast';
import type { RestaurantProfile } from '../../lib/types';
import { Brand } from '../../components/Brand';
import { ImageUpload } from '../../components/ImageUpload';
import LazyMap from '../../components/LazyMap';
import { Alert, Button, Input, Select, Textarea, cx } from '../../components/ui';

const CUISINE_SUGGESTIONS = ['Zimbabwean', 'Braai', 'Pizza', 'Burgers', 'Indian', 'Café', 'Chicken', 'Healthy', 'Bakery', 'Chinese', 'Fast Food', 'Desserts'];
const HARARE_CENTER: [number, number] = [-17.8252, 31.0335];

export default function RestaurantApplyPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const { cities } = useAppConfig();
  const activeCities = cities.filter((c) => c.isActive);
  const existingReq = useAsync(() => get<{ application: RestaurantProfile | null }>('/restaurant/application'), []);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [cuisines, setCuisines] = useState<string[]>([]);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [addressLine, setAddressLine] = useState('');
  const [suburb, setSuburb] = useState('');
  const [cityId, setCityId] = useState('');
  const [lat, setLat] = useState(HARARE_CENTER[0]);
  const [lng, setLng] = useState(HARARE_CENTER[1]);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [businessRegistration, setBusinessRegistration] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [payoutMethod, setPayoutMethod] = useState<'ecocash' | 'innbucks' | 'bank'>('ecocash');
  const [payoutNumber, setPayoutNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [branch, setBranch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  useEffect(() => {
    if (!cityId && activeCities.length) setCityId(activeCities[0].id);
  }, [activeCities, cityId]);

  useEffect(() => {
    const app = existingReq.data?.application;
    if (!app || prefilled) return;
    if (app.status === 'approved') {
      navigate('/restaurant/orders', { replace: true });
      return;
    }
    if (app.status === 'pending') {
      navigate('/restaurant/orders', { replace: true });
      return;
    }
    setName(app.name);
    setDescription(app.description);
    setCuisines(app.cuisines);
    setPhone(app.phone);
    setEmail(app.email);
    setAddressLine(app.addressLine);
    setSuburb(app.suburb);
    setCityId(app.cityId);
    setLat(app.lat);
    setLng(app.lng);
    setLogoUrl(app.logoUrl);
    setCoverUrl(app.coverUrl);
    setBusinessRegistration(app.businessRegistration || '');
    setTaxNumber(app.taxNumber || '');
    setPayoutMethod((app.payoutMethod as 'ecocash' | 'innbucks' | 'bank') || 'ecocash');
    setPrefilled(true);
  }, [existingReq.data, prefilled, navigate]);

  function toggleCuisine(c: string) {
    setCuisines((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : prev.length >= 6 ? prev : [...prev, c]));
  }

  function useMyLocation() {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(Number(pos.coords.latitude.toFixed(6)));
        setLng(Number(pos.coords.longitude.toFixed(6)));
        toast.success('Pin moved to your current location');
      },
      () => toast.error('Could not read your location', 'Tap the map to place the pin instead.'),
      { enableHighAccuracy: true, timeout: 9000 },
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) return setError('Enter the restaurant name.');
    if (cuisines.length === 0) return setError('Choose at least one cuisine.');
    if (addressLine.trim().length < 3) return setError('Enter the street address for pickups.');
    if (suburb.trim().length < 2) return setError('Enter the suburb.');
    if (!cityId) return setError('Choose a city.');
    const payoutDetails = payoutMethod === 'bank' ? { bankName: bankName.trim(), accountName: accountName.trim(), accountNumber: accountNumber.trim(), branch: branch.trim() } : { number: payoutNumber.trim() };
    if (Object.values(payoutDetails).some((v) => !v)) return setError(payoutMethod === 'bank' ? 'Fill in all bank account details.' : 'Enter the mobile money number for payouts.');
    setBusy(true);
    try {
      await post('/restaurant/apply', {
        name: name.trim(),
        description: description.trim(),
        cuisines,
        phone: phone.trim(),
        email: email.trim(),
        addressLine: addressLine.trim(),
        suburb: suburb.trim(),
        cityId,
        lat,
        lng,
        logoUrl,
        coverUrl,
        businessRegistration: businessRegistration.trim() || null,
        taxNumber: taxNumber.trim() || null,
        payoutMethod,
        payoutDetails,
      });
      toast.success('Application submitted', 'Our Harare team will review it, usually within one working day.');
      navigate('/restaurant/orders', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-cream-100">
      <header className="border-b border-forest-900/[0.06] bg-cream-100/90 glass">
        <div className="container-x flex h-16 items-center justify-between">
          <Link to="/"><Brand size={32} /></Link>
          <Link to="/partners" className="inline-flex items-center gap-1.5 text-sm font-bold text-forest-700 hover:text-clay-600"><ArrowLeft className="h-4 w-4" /> Partner information</Link>
        </div>
      </header>

      <div className="container-x max-w-3xl py-8 sm:py-10">
        <p className="eyebrow">Restaurant partnership</p>
        <h1 className="mt-1 font-display text-3xl font-semibold sm:text-4xl">Apply to sell on Zimbabwe Super App</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">Tell us about your kitchen. Once approved, you&apos;ll get a partner dashboard to add your menu, receive orders and track payouts. Applications are reviewed by our Harare team.</p>

        {existingReq.data?.application?.status === 'rejected' && existingReq.data.application.rejectionReason ? (
          <Alert tone="warning" className="mt-5" title="Your previous application needs changes">
            {existingReq.data.application.rejectionReason}. Update the details below and resubmit.
          </Alert>
        ) : null}

        <form onSubmit={submit} className="mt-6 space-y-5">
          {error ? <Alert tone="error">{error}</Alert> : null}

          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Store className="h-5 w-5 text-clay-500" /> The kitchen</h2>
            <div className="mt-4 space-y-4">
              <Input label="Restaurant name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Mbuya's Kitchen" maxLength={100} required />
              <Textarea label="Short description" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What makes your food special? e.g. Home-style sadza, slow-cooked beef stew and fresh dovi, cooked the way your grandmother did." rows={3} maxLength={600} />
              <div>
                <p className="label-base">Cuisines <span className="font-normal text-ink-mute">(choose up to 6)</span></p>
                <div className="flex flex-wrap gap-2">
                  {CUISINE_SUGGESTIONS.map((c) => (
                    <button key={c} type="button" onClick={() => toggleCuisine(c)} className={cx('chip', cuisines.includes(c) && 'chip-active')}>{c}</button>
                  ))}
                </div>
                {cuisines.length === 0 ? <p className="mt-1.5 text-[12.5px] text-ink-mute">Pick the cuisines that best describe your menu.</p> : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <ImageUpload label="Logo" hint="square works best" value={logoUrl} onChange={setLogoUrl} aspect="square" compact />
                <ImageUpload label="Cover photo" hint="16:9 dish or restaurant shot" value={coverUrl} onChange={setCoverUrl} aspect="wide" />
              </div>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><MapPin className="h-5 w-5 text-clay-500" /> Pickup location &amp; contact</h2>
            <div className="mt-4 space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Restaurant phone" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0242 700 000 or 0771 234 567" required />
                <Input label="Restaurant email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="orders@yourkitchen.co.zw" required />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="Street address" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} placeholder="e.g. 14 Lanark Road, Belgravia" required />
                <Input label="Suburb" value={suburb} onChange={(e) => setSuburb(e.target.value)} placeholder="e.g. Belgravia" required />
              </div>
              <Select label="City" value={cityId} onChange={(e) => setCityId(e.target.value)} required hint={activeCities.length <= 1 ? 'We are live in Harare. More cities are coming soon.' : undefined}>
                {activeCities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <div>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="label-base mb-0">Pin your kitchen on the map</p>
                  <Button variant="secondary" size="sm" icon={MapPin} onClick={useMyLocation}>Use my location</Button>
                </div>
                <LazyMap className="h-56 w-full overflow-hidden rounded-2xl border border-forest-900/10" markers={[{ id: 'kitchen', lat, lng, kind: 'restaurant', label: name || 'Your kitchen' }]} fit={false} zoom={13} onClick={(la, ln) => { setLat(la); setLng(ln); }} />
                <p className="mt-1.5 text-[12px] text-ink-mute">Tap the map to move the pin. {lat.toFixed(4)}, {lng.toFixed(4)}</p>
              </div>
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Building2 className="h-5 w-5 text-clay-500" /> Registration <span className="text-sm font-normal text-ink-mute">(optional)</span></h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Input label="Business registration number" value={businessRegistration} onChange={(e) => setBusinessRegistration(e.target.value)} placeholder="e.g. 12345/2024" />
              <Input label="Tax (BPN / VAT) number" value={taxNumber} onChange={(e) => setTaxNumber(e.target.value)} placeholder="e.g. 2000123456" />
            </div>
          </section>

          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold"><Wallet className="h-5 w-5 text-clay-500" /> Payout details</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-ink-mute">Where should we send your earnings? Details are encrypted at rest and only used for payouts.</p>
            <div className="mt-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {([['ecocash', 'EcoCash'], ['innbucks', 'InnBucks'], ['bank', 'Bank transfer']] as const).map(([value, label]) => (
                  <button key={value} type="button" onClick={() => setPayoutMethod(value)} className={cx('chip', payoutMethod === value && 'chip-active')}>{label}</button>
                ))}
              </div>
              {payoutMethod === 'bank' ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Bank name" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. CBZ Bank" required />
                  <Input label="Account name" value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Registered business name" required />
                  <Input label="Account number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} placeholder="01234567890" required />
                  <Input label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. Kwame Nkrumah" required />
                </div>
              ) : (
                <Input label={payoutMethod === 'ecocash' ? 'EcoCash number' : 'InnBucks number'} value={payoutNumber} onChange={(e) => setPayoutNumber(e.target.value)} placeholder="0771 234 567" inputMode="tel" required />
              )}
            </div>
          </section>

          <div className="rounded-2xl bg-forest-50 px-4 py-3 text-[12.5px] leading-relaxed text-forest-900">
            <span className="inline-flex items-center gap-1.5 font-bold"><Clock className="h-4 w-4" /> What happens next?</span>
            <p className="mt-1">We review your application, then your dashboard opens with your default opening hours (09:00–21:00 weekdays). You can add your menu and start receiving orders as soon as you&apos;re approved.</p>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Link to="/partners" className="inline-flex h-12 items-center justify-center rounded-2xl border border-forest-900/15 bg-white px-6 text-sm font-bold text-forest-900 hover:bg-cream-50">Cancel</Link>
            <Button type="submit" size="lg" loading={busy} iconRight={ArrowRight}>{existingReq.data?.application?.status === 'rejected' ? 'Resubmit application' : 'Submit application'}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
