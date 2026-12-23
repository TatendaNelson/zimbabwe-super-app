import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Building2, FileText, HeartPulse, Save, ShieldCheck, Smartphone, Star, Truck, Wallet } from 'lucide-react';
import { errorMessage, openPrivateFile, patch } from '../../lib/api';
import { formatDate, VEHICLE_EMOJI, VEHICLE_LABELS } from '../../lib/format';
import { useToast } from '../../lib/toast';
import { ImageUpload } from '../../components/ImageUpload';
import { Alert, Badge, Button, Input, cx } from '../../components/ui';
import { useDriverPortal } from './DriverPortal';

type PayoutMethod = 'ecocash' | 'innbucks' | 'bank';

const PAYOUT_METHODS: Array<{ value: PayoutMethod; label: string }> = [
  { value: 'ecocash', label: 'EcoCash' },
  { value: 'innbucks', label: 'InnBucks' },
  { value: 'bank', label: 'Bank transfer' },
];

export default function DriverProfilePage() {
  const { driver, refresh } = useDriverPortal();
  const toast = useToast();

  /* ---------- Profile + emergency contact ---------- */
  const [photoUrl, setPhotoUrl] = useState<string | null>(driver.profilePhotoUrl);
  const [emergencyName, setEmergencyName] = useState(driver.emergencyContactName || '');
  const [emergencyPhone, setEmergencyPhone] = useState(driver.emergencyContactPhone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  async function saveProfile() {
    if (emergencyName.trim().length < 2) {
      toast.error('Emergency contact needed', 'Enter the full name of your emergency contact.');
      return;
    }
    if (emergencyPhone.trim().length < 9) {
      toast.error('Check the phone number', 'Enter a valid Zimbabwean phone number for your emergency contact.');
      return;
    }
    setSavingProfile(true);
    try {
      await patch('/driver/me', {
        profilePhotoUrl: photoUrl,
        emergencyContactName: emergencyName.trim(),
        emergencyContactPhone: emergencyPhone.trim(),
      });
      toast.success('Profile updated', 'Your photo and emergency contact have been saved.');
      await refresh();
    } catch (err) {
      toast.error('Could not save your profile', errorMessage(err));
    } finally {
      setSavingProfile(false);
    }
  }

  /* ---------- Payout ---------- */
  const [payoutMethod, setPayoutMethod] = useState<PayoutMethod>((driver.payoutMethod as PayoutMethod) || 'ecocash');
  const [payoutNumber, setPayoutNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [branch, setBranch] = useState('');
  const [savingPayout, setSavingPayout] = useState(false);

  async function savePayout() {
    const details: Record<string, string> =
      payoutMethod === 'bank'
        ? { bankName: bankName.trim(), accountName: accountName.trim(), accountNumber: accountNumber.trim(), branch: branch.trim() }
        : { number: payoutNumber.trim() };
    if (Object.values(details).some((v) => !v)) {
      toast.error('Missing payout details', payoutMethod === 'bank' ? 'Fill in the bank name, account name, account number and branch.' : 'Enter the mobile money number for payouts.');
      return;
    }
    setSavingPayout(true);
    try {
      await patch('/driver/me', { payoutMethod, payoutDetails: details });
      toast.success('Payout details saved', 'Your next settlement will use these details.');
      setPayoutNumber('');
      setBankName('');
      setAccountName('');
      setAccountNumber('');
      setBranch('');
      await refresh();
    } catch (err) {
      toast.error('Could not save payout details', errorMessage(err));
    } finally {
      setSavingPayout(false);
    }
  }

  const documents: Array<{ label: string; url: string | null }> = [
    { label: 'National ID', url: driver.idDocumentUrl },
    { label: 'Driver’s licence', url: driver.licenceDocumentUrl },
    { label: 'Vehicle papers', url: driver.vehicleDocumentUrl },
  ];

  return (
    <div className="space-y-5">
      <div>
        <p className="eyebrow">Rider app</p>
        <h1 className="mt-1 font-display text-3xl font-semibold text-forest-900 sm:text-4xl">Profile &amp; documents</h1>
        <p className="mt-1.5 text-sm text-ink-soft">Keep your photo, emergency contact and payout details up to date so we can reach you and pay you without delays.</p>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          {/* Profile + emergency */}
          <section className="card p-5">
            <h2 className="text-[16px] font-extrabold text-forest-900">Your profile</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-mute">Customers see your first name and rating; your photo helps them recognise you at the door.</p>

            <div className="mt-4 flex flex-col gap-4 sm:flex-row">
              <div className="w-full sm:w-44">
                <ImageUpload label="Profile photo" value={photoUrl} onChange={setPhotoUrl} aspect="square" kind="driver-profile" compact={false} />
              </div>
              <dl className="grid flex-1 gap-x-4 gap-y-3 text-[13px] sm:grid-cols-2">
                <div>
                  <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Full name</dt>
                  <dd className="mt-0.5 font-extrabold text-forest-900">{driver.fullName}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Phone</dt>
                  <dd className="mt-0.5 font-bold text-forest-900">{driver.phone}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Email</dt>
                  <dd className="mt-0.5 font-semibold text-ink-soft">{driver.email || '—'}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Rider since</dt>
                  <dd className="mt-0.5 font-semibold text-ink-soft">{driver.approvedAt ? formatDate(driver.approvedAt) : formatDate(driver.createdAt)}</dd>
                </div>
                <div>
                  <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Rating</dt>
                  <dd className="mt-0.5 inline-flex items-center gap-1 font-bold text-forest-900">
                    <Star className="h-4 w-4 fill-maize-400 text-maize-400" /> {driver.rating > 0 ? driver.rating.toFixed(1) : 'New'} <span className="font-medium text-ink-mute">({driver.ratingCount})</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[11.5px] font-bold uppercase tracking-wider text-ink-mute">Completed deliveries</dt>
                  <dd className="mt-0.5 font-bold text-forest-900">{driver.totalDeliveries}</dd>
                </div>
              </dl>
            </div>

            <div className="mt-5 rounded-2xl bg-cream-100 p-4">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-forest-900">
                <HeartPulse className="h-4 w-4 text-clay-500" /> Emergency contact
              </h3>
              <p className="mt-0.5 text-[12px] text-ink-mute">Someone we can call if something happens while you’re on a delivery.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Input label="Contact name" value={emergencyName} onChange={(e) => setEmergencyName(e.target.value)} placeholder="e.g. Rutendo Moyo" maxLength={80} />
                <Input label="Contact phone" value={emergencyPhone} onChange={(e) => setEmergencyPhone(e.target.value)} inputMode="tel" placeholder="0771 234 567" />
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <Button onClick={() => void saveProfile()} loading={savingProfile} icon={Save}>
                Save profile
              </Button>
            </div>
          </section>

          {/* Payout */}
          <section className="card p-5">
            <h2 className="flex items-center gap-1.5 text-[16px] font-extrabold text-forest-900">
              <Wallet className="h-[18px] w-[18px] text-forest-600" /> Payout details
            </h2>
            <p className="mt-0.5 text-[12.5px] text-ink-mute">
              Current channel: <span className="font-bold text-forest-700">{PAYOUT_METHODS.find((m) => m.value === driver.payoutMethod)?.label || driver.payoutMethod}</span>. For security we never display saved account numbers — re-enter them to switch channels.
            </p>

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
                  <Input label="Bank name" value={bankName} onChange={(e) => setBankName(e.target.value)} placeholder="e.g. CBZ Bank" />
                  <Input label="Branch" value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. Avondale" />
                  <Input label="Account name" value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Your full name" />
                  <Input label="Account number" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} inputMode="numeric" placeholder="01234567890" />
                </>
              ) : (
                <div className="sm:col-span-2">
                  <Input label={payoutMethod === 'ecocash' ? 'EcoCash number' : 'InnBucks number'} value={payoutNumber} onChange={(e) => setPayoutNumber(e.target.value)} inputMode="tel" placeholder="0771 234 567" hint="Use the number registered in your own name." />
                </div>
              )}
            </div>

            <div className="mt-4 flex justify-end">
              <Button onClick={() => void savePayout()} loading={savingPayout} icon={Save}>
                Save payout details
              </Button>
            </div>
          </section>
        </div>

        {/* Aside: vehicle + docs */}
        <aside className="space-y-4">
          <section className="card p-5">
            <h2 className="flex items-center gap-1.5 text-[15px] font-extrabold text-forest-900">
              <Truck className="h-[18px] w-[18px] text-forest-600" /> Your vehicle
            </h2>
            <div className="mt-3 flex items-center gap-3 rounded-2xl bg-cream-100 px-4 py-3">
              <span className="text-3xl" aria-hidden>
                {VEHICLE_EMOJI[driver.vehicleType]}
              </span>
              <div>
                <p className="text-sm font-extrabold text-forest-900">{VEHICLE_LABELS[driver.vehicleType] || driver.vehicleType}</p>
                <p className="text-[12.5px] text-ink-soft">
                  {[driver.vehicleRegistration, driver.vehicleMakeModel].filter(Boolean).join(' · ') || 'No registration on file'}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-ink-soft">Need to change your vehicle or licence? Message the rider team from the <Link to="/support" className="link">Support page</Link> and we’ll update it after checking your new papers.</p>
          </section>

          <section className="card p-5">
            <h2 className="flex items-center gap-1.5 text-[15px] font-extrabold text-forest-900">
              <ShieldCheck className="h-[18px] w-[18px] text-forest-600" /> Verification documents
            </h2>
            <ul className="mt-3 space-y-2">
              {documents.map((doc) => (
                <li key={doc.label} className="flex items-center justify-between gap-2 rounded-xl border border-forest-900/[0.07] bg-white px-3 py-2.5 text-[13px]">
                  <span className="flex min-w-0 items-center gap-2 font-bold text-forest-900">
                    <FileText className="h-4 w-4 shrink-0 text-forest-600" />
                    <span className="truncate">{doc.label}</span>
                  </span>
                  {doc.url ? (
                    <button
                      type="button"
                      onClick={() => void openPrivateFile(doc.url!).catch((e) => toast.error('Could not open document', errorMessage(e)))}
                      className="shrink-0 rounded-lg px-2 py-1 text-[12px] font-bold text-forest-700 transition hover:bg-forest-50"
                    >
                      View
                    </button>
                  ) : (
                    <Badge tone="gray">Not required</Badge>
                  )}
                </li>
              ))}
            </ul>
            <p className="mt-3 flex items-start gap-1.5 text-[12px] leading-snug text-ink-mute">
              <BadgeCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-forest-600" />
              Documents are stored privately and encrypted. Only the Zimbabwe Super App verification team can view them.
            </p>
          </section>

          <Alert tone="info" title="Account approved">
            Your rider account is active. To pause your account temporarily, just go offline on the Deliveries tab.
          </Alert>
        </aside>
      </div>
    </div>
  );
}
