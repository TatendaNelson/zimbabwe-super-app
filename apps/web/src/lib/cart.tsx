import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface CartOption {
  groupId: string;
  groupName: string;
  optionId: string;
  name: string;
  priceDeltaCents: number;
}

export interface CartLine {
  key: string;
  menuItemId: string;
  name: string;
  imageUrl: string | null;
  basePriceCents: number;
  options: CartOption[];
  quantity: number;
  specialInstructions: string;
}

export interface CartRestaurant {
  id: string;
  slug: string;
  name: string;
  logoUrl: string | null;
  suburb: string;
}

interface CartState {
  restaurant: CartRestaurant | null;
  lines: CartLine[];
  voucherCode: string | null;
  note: string;
  updatedAt: string | null;
}

interface CartContextValue extends CartState {
  itemCount: number;
  subtotalCents: number;
  addItem: (restaurant: CartRestaurant, item: { id: string; name: string; imageUrl: string | null; priceCents: number }, options: CartOption[], quantity: number, instructions?: string, opts?: { replace?: boolean }) => void;
  startNewCart: (restaurant: CartRestaurant) => void;
  setQuantity: (key: string, quantity: number) => void;
  removeLine: (key: string) => void;
  setVoucherCode: (code: string | null) => void;
  setNote: (note: string) => void;
  clear: () => void;
}

const STORAGE_KEY = 'zaieats.cart.v1';
const EMPTY: CartState = { restaurant: null, lines: [], voucherCode: null, note: '', updatedAt: null };

function lineKey(menuItemId: string, options: CartOption[], instructions: string): string {
  const optKey = options
    .map((o) => o.optionId)
    .sort()
    .join(',');
  return `${menuItemId}|${optKey}|${instructions.trim().toLowerCase()}`;
}

function load(): CartState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as CartState;
    if (!parsed || !Array.isArray(parsed.lines)) return EMPTY;
    return { ...EMPTY, ...parsed };
  } catch {
    return EMPTY;
  }
}

const CartContext = createContext<CartContextValue | null>(null);

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<CartState>(() => load());

  useEffect(() => {
    try {
      if (state.lines.length === 0 && !state.restaurant) localStorage.removeItem(STORAGE_KEY);
      else localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage may be unavailable (private mode); the cart still works in memory.
    }
  }, [state]);

  const addItem = useCallback<CartContextValue['addItem']>((restaurant, item, options, quantity, instructions = '', opts) => {
    setState((prev) => {
      const sameRestaurant = !opts?.replace && prev.restaurant && prev.restaurant.id === restaurant.id;
      const base: CartState = sameRestaurant ? prev : { ...EMPTY, restaurant, updatedAt: new Date().toISOString() };
      const key = lineKey(item.id, options, instructions);
      const existing = base.lines.find((l) => l.key === key);
      const lines = existing
        ? base.lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(50, l.quantity + quantity) } : l))
        : [
            ...base.lines,
            {
              key,
              menuItemId: item.id,
              name: item.name,
              imageUrl: item.imageUrl,
              basePriceCents: item.priceCents,
              options,
              quantity: Math.max(1, Math.min(50, quantity)),
              specialInstructions: instructions.trim().slice(0, 300),
            },
          ];
      return { ...base, restaurant, lines, updatedAt: new Date().toISOString() };
    });
  }, []);

  const startNewCart = useCallback((restaurant: CartRestaurant) => {
    setState({ restaurant, lines: [], voucherCode: null, note: '', updatedAt: new Date().toISOString() });
  }, []);

  const setQuantity = useCallback((key: string, quantity: number) => {
    setState((prev) => {
      if (quantity <= 0) {
        const lines = prev.lines.filter((l) => l.key !== key);
        return lines.length === 0 ? { ...EMPTY } : { ...prev, lines, updatedAt: new Date().toISOString() };
      }
      return { ...prev, lines: prev.lines.map((l) => (l.key === key ? { ...l, quantity: Math.min(50, quantity) } : l)), updatedAt: new Date().toISOString() };
    });
  }, []);

  const removeLine = useCallback((key: string) => {
    setState((prev) => {
      const lines = prev.lines.filter((l) => l.key !== key);
      return lines.length === 0 ? { ...EMPTY } : { ...prev, lines, updatedAt: new Date().toISOString() };
    });
  }, []);

  const setVoucherCode = useCallback((code: string | null) => {
    setState((prev) => ({ ...prev, voucherCode: code ? code.trim().toUpperCase() : null }));
  }, []);

  const setNote = useCallback((note: string) => {
    setState((prev) => ({ ...prev, note: note.slice(0, 500) }));
  }, []);

  const clear = useCallback(() => setState({ ...EMPTY }), []);

  const itemCount = useMemo(() => state.lines.reduce((sum, l) => sum + l.quantity, 0), [state.lines]);
  const subtotalCents = useMemo(
    () => state.lines.reduce((sum, l) => sum + (l.basePriceCents + l.options.reduce((s, o) => s + o.priceDeltaCents, 0)) * l.quantity, 0),
    [state.lines],
  );

  const value = useMemo<CartContextValue>(
    () => ({ ...state, itemCount, subtotalCents, addItem, startNewCart, setQuantity, removeLine, setVoucherCode, setNote, clear }),
    [state, itemCount, subtotalCents, addItem, startNewCart, setQuantity, removeLine, setVoucherCode, setNote, clear],
  );

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}

export function lineUnitPrice(line: CartLine): number {
  return line.basePriceCents + line.options.reduce((s, o) => s + o.priceDeltaCents, 0);
}

export function lineTotal(line: CartLine): number {
  return lineUnitPrice(line) * line.quantity;
}
