// Formatting + display helpers shared across portals.

export function money(cents: number | null | undefined, opts: { compact?: boolean } = {}): string {
  const value = (cents ?? 0) / 100;
  if (opts.compact && Math.abs(value) >= 1000) {
    return `$${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}k`;
  }
  return `$${value.toFixed(2)}`;
}

export function dollarsToCents(input: string | number): number {
  const num = typeof input === 'number' ? input : Number(String(input).replace(/[^0-9.]/g, ''));
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function centsToDollarsInput(cents: number | null | undefined): string {
  return ((cents ?? 0) / 100).toFixed(2);
}

export function formatDate(input: string | Date | null | undefined, opts: Intl.DateTimeFormatOptions = {}): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', day: 'numeric', month: 'short', year: 'numeric', ...opts }).format(d);
}

export function formatDateTime(input: string | Date | null | undefined): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function formatTime(input: string | Date | null | undefined): string {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function timeAgo(input: string | Date): string {
  const then = new Date(input).getTime();
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 45) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? '' : 's'} ago`;
  return formatDate(input);
}

export function greeting(): string {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Harare', hour: 'numeric', hour12: false }).format(new Date()));
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export const ORDER_STATUS: Record<string, { label: string; customerLabel: string; tone: string; description: string }> = {
  pending_payment: { label: 'Awaiting payment', customerLabel: 'Awaiting payment', tone: 'amber', description: 'We are waiting for your payment to be confirmed.' },
  pending_restaurant: { label: 'New', customerLabel: 'Waiting for restaurant', tone: 'amber', description: 'The restaurant is reviewing your order.' },
  preparing: { label: 'Preparing', customerLabel: 'Being prepared', tone: 'blue', description: 'The kitchen is preparing your food.' },
  ready_for_pickup: { label: 'Ready for pickup', customerLabel: 'Ready for a rider', tone: 'violet', description: 'Your order is packed and waiting for a rider.' },
  out_for_delivery: { label: 'On the way', customerLabel: 'On the way', tone: 'clay', description: 'Your rider has collected the order and is heading to you.' },
  delivered: { label: 'Delivered', customerLabel: 'Delivered', tone: 'green', description: 'Delivered. Enjoy your meal!' },
  cancelled: { label: 'Cancelled', customerLabel: 'Cancelled', tone: 'gray', description: 'This order was cancelled.' },
  rejected: { label: 'Rejected', customerLabel: 'Declined by restaurant', tone: 'red', description: 'The restaurant could not accept this order.' },
  payment_failed: { label: 'Payment failed', customerLabel: 'Payment failed', tone: 'red', description: 'Your payment was not completed.' },
  refunded: { label: 'Refunded', customerLabel: 'Refunded', tone: 'gray', description: 'This order was refunded.' },
};

export const PAYMENT_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Payment pending', tone: 'amber' },
  paid: { label: 'Paid', tone: 'green' },
  failed: { label: 'Payment failed', tone: 'red' },
  unpaid: { label: 'Cash on delivery', tone: 'blue' },
  refund_pending: { label: 'Refund pending', tone: 'amber' },
  refunded: { label: 'Refunded', tone: 'gray' },
  partially_refunded: { label: 'Partially refunded', tone: 'amber' },
};

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash on delivery',
  ecocash: 'EcoCash',
  onemoney: 'OneMoney',
  innbucks: 'InnBucks',
  card: 'Visa / Mastercard',
  zipit: 'ZIPIT',
  bank_transfer: 'Bank transfer',
};

export const VERTICAL_LABELS: Record<string, string> = {
  food: 'Food Delivery',
  groceries: 'Groceries',
  retail: 'Retail & Shopping',
  services: 'More Services',
  parcel: 'Parcel & Courier',
};

export const VEHICLE_LABELS: Record<string, string> = {
  bicycle: 'Bicycle',
  motorcycle: 'Motorcycle',
  car: 'Car',
};

export const VEHICLE_EMOJI: Record<string, string> = {
  bicycle: '🚲',
  motorcycle: '🛵',
  car: '🚗',
};

export const DAYS: Array<{ key: string; label: string }> = [
  { key: 'mon', label: 'Monday' },
  { key: 'tue', label: 'Tuesday' },
  { key: 'wed', label: 'Wednesday' },
  { key: 'thu', label: 'Thursday' },
  { key: 'fri', label: 'Friday' },
  { key: 'sat', label: 'Saturday' },
  { key: 'sun', label: 'Sunday' },
];

export const TONE_CLASSES: Record<string, string> = {
  amber: 'bg-maize-100 text-maize-800 border-maize-300/60',
  blue: 'bg-sky-50 text-sky-800 border-sky-200',
  violet: 'bg-violet-50 text-violet-800 border-violet-200',
  clay: 'bg-clay-50 text-clay-700 border-clay-200',
  green: 'bg-forest-50 text-forest-800 border-forest-200',
  red: 'bg-red-50 text-red-700 border-red-200',
  gray: 'bg-stone-100 text-stone-600 border-stone-200',
};

export function orderTone(status: string): string {
  return ORDER_STATUS[status]?.tone || 'gray';
}

export function orderLabel(status: string, forCustomer = false): string {
  const entry = ORDER_STATUS[status];
  if (!entry) return status.replace(/_/g, ' ');
  return forCustomer ? entry.customerLabel : entry.label;
}

export function orderIsActive(status: string): boolean {
  return ['pending_payment', 'pending_restaurant', 'preparing', 'ready_for_pickup', 'out_for_delivery'].includes(status);
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function titleCase(input: string): string {
  return input.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function stars(rating: number): string {
  return '★★★★★'.slice(0, Math.round(rating)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(rating));
}

export function pct(value: number): string {
  return `${Math.round(value * 1000) / 10}%`;
}

/** Haversine distance in km — used for sorting/ETA hints client-side. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}
