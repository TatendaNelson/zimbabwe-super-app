import { Link } from 'react-router-dom';
import { ArrowRight, BadgePercent, Bike, Check, ClipboardList, LineChart, Megaphone, ShieldCheck, Store, Timer, Wallet } from 'lucide-react';
import { Brand } from '../../components/Brand';

export default function PartnersPage() {
  return (
    <div>
      <section className="relative overflow-hidden bg-forest-900 text-cream-50">
        <div className="absolute inset-0 grain opacity-40" />
        <div className="absolute -right-24 top-0 h-80 w-80 rounded-full bg-maize-400/15 blur-3xl" />
        <div className="container-x relative py-12 sm:py-16 lg:py-20">
          <p className="eyebrow text-maize-300">Grow with Zimbabwe Super App</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl font-semibold leading-[1.05] text-cream-50 sm:text-5xl">
            Two ways to earn with Zimbabwe&apos;s own delivery platform.
          </h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-cream-200/85">
            Whether you run a restaurant, supermarket, retail shop or service — or you&apos;re ready to ride — Zimbabwe Super App gives you the tools, transparent earnings and local support to grow — starting in Harare.
          </p>
          <div className="mt-8 grid gap-5 lg:grid-cols-2">
            <div className="rounded-4xl border border-white/15 bg-white/[0.07] p-6 backdrop-blur">
              <span className="inline-flex items-center gap-2 rounded-full bg-maize-400 px-3 py-1 text-[11.5px] font-extrabold text-forest-950"><Store className="h-3.5 w-3.5" /> Merchant partners</span>
              <h2 className="mt-4 font-display text-2xl font-semibold text-cream-50">Reach more of Harare</h2>
              <p className="mt-2 text-sm leading-relaxed text-cream-200/80">A simple partner dashboard for incoming orders, catalogues, availability and payouts. You keep control of your business — we bring the customers and riders.</p>
              <ul className="mt-4 space-y-2 text-sm text-cream-100">
                {['Live order board with accept / reject and prep times', 'Menu, meal deals, prices and sold-out toggles', 'Daily, weekly and monthly sales insights', 'Weekly payouts with a clear commission breakdown'].map((t) => (
                  <li key={t} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-maize-300" /> {t}</li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/restaurant/apply" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-maize-400 px-5 text-sm font-bold text-forest-950 transition hover:bg-maize-300">
                  Apply as a merchant <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/restaurant/orders" className="inline-flex h-11 items-center rounded-2xl border border-white/25 px-5 text-sm font-bold text-cream-50 transition hover:bg-white/10">
                  Partner sign in
                </Link>
              </div>
            </div>

            <div className="rounded-4xl border border-white/15 bg-white/[0.07] p-6 backdrop-blur">
              <span className="inline-flex items-center gap-2 rounded-full bg-clay-500 px-3 py-1 text-[11.5px] font-extrabold text-white"><Bike className="h-3.5 w-3.5" /> Riders</span>
              <h2 className="mt-4 font-display text-2xl font-semibold text-cream-50">Earn on your schedule</h2>
              <p className="mt-2 text-sm leading-relaxed text-cream-200/80">Ride a bicycle, motorcycle or car. Go online when it suits you, get offers near you and see exactly what you earn before you accept.</p>
              <ul className="mt-4 space-y-2 text-sm text-cream-100">
                {['Offers ranked by proximity and workload', 'Clear pay per delivery before you accept', 'In-app navigation, call and WhatsApp shortcuts', 'Daily and weekly earnings summaries'].map((t) => (
                  <li key={t} className="flex items-start gap-2"><Check className="mt-0.5 h-4 w-4 shrink-0 text-maize-300" /> {t}</li>
                ))}
              </ul>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link to="/rider/apply" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-clay-500 px-5 text-sm font-bold text-white transition hover:bg-clay-600">
                  Apply to ride <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/rider" className="inline-flex h-11 items-center rounded-2xl border border-white/25 px-5 text-sm font-bold text-cream-50 transition hover:bg-white/10">
                  Rider sign in
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-x py-12 sm:py-16">
        <div className="text-center">
          <p className="eyebrow">Transparent by design</p>
          <h2 className="section-title mt-2">How the money works</h2>
          <p className="mx-auto mt-2 max-w-2xl text-sm leading-relaxed text-ink-soft">No hidden deductions. Every order shows its commission, delivery fee and payout — for you and for us.</p>
        </div>
        <div className="mt-8 grid gap-5 md:grid-cols-3">
          {[
            { icon: BadgePercent, title: 'Commission per order', body: 'An agreed percentage of the food subtotal (typically 15–20%), set per restaurant and always shown on every order. Existing orders keep their original rate.' },
            { icon: Wallet, title: 'Clear payouts', body: 'Restaurant payouts and rider earnings build up as pending balances in the ledger and are marked paid when we settle — with a reference you can check.' },
            { icon: ShieldCheck, title: 'No fake payments', body: 'Online payments are confirmed by the provider, not by us. If a payment fails, the order is not sent to the kitchen and you are not charged.' },
          ].map((c) => (
            <div key={c.title} className="card p-5 sm:p-6">
              <span className="grid h-11 w-11 place-items-center rounded-2xl bg-forest-800 text-maize-300"><c.icon className="h-5 w-5" /></span>
              <h3 className="mt-4 text-lg font-semibold">{c.title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{c.body}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="container-x pb-16">
        <div className="rounded-4xl bg-forest-800 p-6 text-cream-50 sm:p-10">
          <div className="grid gap-8 lg:grid-cols-3">
            <div>
              <p className="eyebrow text-maize-300">For restaurants</p>
              <h3 className="mt-2 font-display text-2xl font-semibold text-cream-50">What you need to apply</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-cream-200/85">
                {[
                  { icon: Store, t: 'Restaurant name, cuisine and a short description' },
                  { icon: ClipboardList, t: 'Address and map pin for pickups' },
                  { icon: Wallet, t: 'Payout method: EcoCash, InnBucks or bank account' },
                  { icon: Megaphone, t: 'Logo, cover photo and your menu (you can add items after approval)' },
                ].map((i) => (
                  <li key={i.t} className="flex items-start gap-2.5"><i.icon className="mt-0.5 h-4 w-4 shrink-0 text-maize-300" /> {i.t}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow text-maize-300">For riders</p>
              <h3 className="mt-2 font-display text-2xl font-semibold text-cream-50">What you need to apply</h3>
              <ul className="mt-4 space-y-2.5 text-sm text-cream-200/85">
                {[
                  { icon: ShieldCheck, t: 'National ID (upload a clear photo — stored encrypted)' },
                  { icon: Bike, t: 'Bicycle, motorcycle or car details' },
                  { icon: ClipboardList, t: 'Driver’s licence and vehicle papers for motorcycles and cars' },
                  { icon: Wallet, t: 'Emergency contact and payout method' },
                ].map((i) => (
                  <li key={i.t} className="flex items-start gap-2.5"><i.icon className="mt-0.5 h-4 w-4 shrink-0 text-maize-300" /> {i.t}</li>
                ))}
              </ul>
            </div>
            <div>
              <p className="eyebrow text-maize-300">After you apply</p>
              <h3 className="mt-2 font-display text-2xl font-semibold text-cream-50">Reviewed by a human</h3>
              <p className="mt-3 text-sm leading-relaxed text-cream-200/85">Our Harare operations team checks every application — usually within one working day. You&apos;ll get a notification in the app and on WhatsApp when a decision is made, with clear reasons if anything needs fixing.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link to="/restaurant/apply" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-maize-400 px-5 text-sm font-bold text-forest-950 transition hover:bg-maize-300">
                  Restaurant application <ArrowRight className="h-4 w-4" />
                </Link>
                <Link to="/rider/apply" className="inline-flex h-11 items-center gap-2 rounded-2xl bg-clay-500 px-5 text-sm font-bold text-white transition hover:bg-clay-600">
                  Rider application <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container-x pb-16">
        <div className="grid gap-5 md:grid-cols-3">
          {[
            { icon: Timer, title: 'Launching city by city', body: 'Harare is live today. Bulawayo, Mutare, Gweru, Kwekwe, Masvingo and Victoria Falls are next on our roadmap.' },
            { icon: LineChart, title: 'Built to scale', body: 'The platform is designed to grow from our first 100 orders to 100,000+ customers without changing how you work.' },
            { icon: Bike, title: 'Local support', body: 'Real people in Harare answer partner and rider questions on WhatsApp and phone during operating hours.' },
          ].map((c) => (
            <div key={c.title} className="rounded-3xl border border-forest-900/[0.07] bg-white/70 p-5">
              <c.icon className="h-6 w-6 text-clay-500" />
              <h3 className="mt-3 text-base font-semibold">{c.title}</h3>
              <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">{c.body}</p>
            </div>
          ))}
        </div>
        <div className="mt-10 flex justify-center"><Brand size={34} showTag /></div>
      </section>
    </div>
  );
}
