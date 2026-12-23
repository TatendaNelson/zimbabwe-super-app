import { useNavigate } from 'react-router-dom';
import { ArrowRight, Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { lineTotal, lineUnitPrice, useCart } from '../lib/cart';
import { money } from '../lib/format';
import { Button, Drawer, EmptyState } from './ui';

export function CartDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const cart = useCart();
  const navigate = useNavigate();

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          Your order
          {cart.restaurant ? <span className="text-sm font-medium text-ink-mute">· {cart.restaurant.name}</span> : null}
        </span>
      }
      footer={
        cart.lines.length > 0 ? (
          <div>
            <div className="mb-3 flex items-center justify-between text-sm">
              <span className="font-medium text-ink-soft">Subtotal</span>
              <span className="font-display text-xl font-semibold text-forest-900">{money(cart.subtotalCents)}</span>
            </div>
            <p className="mb-3 text-xs leading-snug text-ink-mute">Delivery fee, vouchers and any service fees are confirmed at checkout.</p>
            <Button
              full
              size="lg"
              iconRight={ArrowRight}
              onClick={() => {
                onClose();
                navigate('/checkout');
              }}
            >
              Go to checkout
            </Button>
          </div>
        ) : undefined
      }
    >
      {cart.lines.length === 0 || !cart.restaurant ? (
        <EmptyState
          icon={ShoppingBag}
          title="Your basket is empty"
          description="Find a kitchen you love and add something delicious."
          action={
            <Button
              onClick={() => {
                onClose();
                navigate('/');
              }}
            >
              Browse restaurants
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {cart.lines.map((line) => (
            <div key={line.key} className="flex gap-3 rounded-2xl border border-forest-900/[0.07] bg-white p-3">
              <div className="h-16 w-16 shrink-0 overflow-hidden rounded-xl bg-cream-200">
                {line.imageUrl ? <img src={line.imageUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-bold leading-snug text-forest-900">{line.name}</p>
                  <p className="shrink-0 text-sm font-bold text-forest-900">{money(lineTotal(line))}</p>
                </div>
                {line.options.length > 0 ? <p className="mt-0.5 text-[12px] leading-snug text-ink-mute">{line.options.map((o) => o.name).join(' · ')}</p> : null}
                {line.specialInstructions ? <p className="mt-0.5 text-[12px] italic leading-snug text-clay-700">“{line.specialInstructions}”</p> : null}
                <div className="mt-2 flex items-center justify-between">
                  <div className="inline-flex items-center rounded-full border border-forest-900/10 bg-cream-50">
                    <button type="button" onClick={() => cart.setQuantity(line.key, line.quantity - 1)} className="grid h-8 w-8 place-items-center rounded-full text-forest-900 transition hover:bg-forest-900/[0.06]" aria-label={`Remove one ${line.name}`}>
                      {line.quantity === 1 ? <Trash2 className="h-3.5 w-3.5 text-clay-600" /> : <Minus className="h-3.5 w-3.5" />}
                    </button>
                    <span className="w-7 text-center text-sm font-extrabold text-forest-900">{line.quantity}</span>
                    <button type="button" onClick={() => cart.setQuantity(line.key, line.quantity + 1)} className="grid h-8 w-8 place-items-center rounded-full text-forest-900 transition hover:bg-forest-900/[0.06]" aria-label={`Add one ${line.name}`}>
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <span className="text-[11.5px] font-medium text-ink-mute">{money(lineUnitPrice(line))} each</span>
                </div>
              </div>
            </div>
          ))}
          <button type="button" onClick={() => cart.clear()} className="mx-auto mt-2 block text-xs font-bold text-ink-mute underline-offset-2 hover:text-clay-600 hover:underline">
            Clear basket
          </button>
        </div>
      )}
    </Drawer>
  );
}
