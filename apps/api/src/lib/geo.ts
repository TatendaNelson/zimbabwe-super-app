export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

export function haversineKm(a: LatLng, b: LatLng): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function roundKm(km: number): number {
  return Math.round(km * 100) / 100;
}

export type VehicleType = 'bicycle' | 'motorcycle' | 'car';

const SPEEDS_KMH: Record<VehicleType, number> = {
  bicycle: 12,
  motorcycle: 24,
  car: 20,
};

/** Estimated travel minutes including a small handover buffer. */
export function etaMinutes(distanceKm: number, vehicle: VehicleType = 'motorcycle'): number {
  const minutes = (distanceKm / SPEEDS_KMH[vehicle]) * 60 + 4;
  return Math.max(3, Math.round(minutes));
}

export function isValidLatLng(lat: unknown, lng: unknown): boolean {
  const la = Number(lat);
  const ln = Number(lng);
  return Number.isFinite(la) && Number.isFinite(ln) && la >= -90 && la <= 90 && ln >= -180 && ln <= 180;
}

/**
 * Normalise Zimbabwe mobile numbers to E.164 (+2637XXXXXXXX).
 * Accepts 0771234567, 263771234567, +263771234567, 077 123 4567.
 */
export function normalizeZimbabwePhone(input: string): string | null {
  if (!input) return null;
  let digits = String(input).replace(/[\s\-().]/g, '');
  if (digits.startsWith('+')) digits = digits.slice(1);
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('0')) digits = '263' + digits.slice(1);
  if (digits.startsWith('2630')) digits = '263' + digits.slice(4);
  if (!digits.startsWith('263')) digits = '263' + digits;
  if (!/^2637[1378]\d{7}$/.test(digits)) return null;
  return `+${digits}`;
}

export function normalizeEmail(input: string): string {
  return String(input).trim().toLowerCase();
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return '';
  if (phone.length < 6) return '•••';
  return `${phone.slice(0, 5)}•••${phone.slice(-3)}`;
}

export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const [user, domain] = email.split('@');
  if (!domain) return '•••';
  return `${user.slice(0, 2)}•••@${domain}`;
}
