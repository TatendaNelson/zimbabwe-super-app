export interface DayHours {
  open?: string;
  close?: string;
  closed?: boolean;
}

export type OpeningHours = Partial<Record<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun', DayHours>>;

const DAY_KEYS: Array<keyof OpeningHours> = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function harareNow(now = new Date()): { dayKey: keyof OpeningHours; minutes: number; label: string } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Harare',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const weekday = parts.find((p) => p.type === 'weekday')?.value.toLowerCase().slice(0, 3) || 'mon';
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  const index = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(weekday);
  return {
    dayKey: DAY_KEYS[index >= 0 ? index : 1],
    minutes: hour * 60 + minute,
    label: weekday,
  };
}

function parseTime(value: string | undefined): number | null {
  if (!value) return null;
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function isOpenNow(hours: OpeningHours | null | undefined, override: boolean | null | undefined, now = new Date()): boolean {
  if (override === true) return true;
  if (override === false) return false;
  if (!hours || Object.keys(hours).length === 0) return true;
  const { dayKey, minutes } = harareNow(now);
  const today = hours[dayKey];
  if (!today || today.closed) return false;
  const open = parseTime(today.open);
  const close = parseTime(today.close);
  if (open === null || close === null) return true;
  if (close > open) return minutes >= open && minutes < close;
  // Overnight window (e.g. 18:00–02:00): also check yesterday's window after midnight.
  if (minutes >= open) return true;
  if (minutes < close) {
    const prevIndex = (DAY_KEYS.indexOf(dayKey) + 6) % 7;
    const prev = hours[DAY_KEYS[prevIndex]];
    if (!prev || prev.closed) return false;
    const prevOpen = parseTime(prev.open);
    const prevClose = parseTime(prev.close);
    return prevOpen !== null && prevClose !== null && prevClose <= prevOpen;
  }
  return false;
}

/** Harare is UTC+2 year-round (no DST). Returns the UTC instant of local midnight. */
export function harareStartOfDay(now = new Date()): Date {
  const shifted = new Date(now.getTime() + 2 * 3600_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - 2 * 3600_000);
}

/** Harare local Monday 00:00 as a UTC instant. */
export function harareStartOfWeek(now = new Date()): Date {
  const shifted = new Date(now.getTime() + 2 * 3600_000);
  const day = shifted.getUTCDay(); // 0 = Sunday
  const daysSinceMonday = (day + 6) % 7;
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate() - daysSinceMonday) - 2 * 3600_000);
}

/** Harare local first-of-month 00:00 as a UTC instant. */
export function harareStartOfMonth(now = new Date()): Date {
  const shifted = new Date(now.getTime() + 2 * 3600_000);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), 1) - 2 * 3600_000);
}

export const DEFAULT_HOURS: OpeningHours = {
  mon: { open: '09:00', close: '21:00' },
  tue: { open: '09:00', close: '21:00' },
  wed: { open: '09:00', close: '21:00' },
  thu: { open: '09:00', close: '21:00' },
  fri: { open: '09:00', close: '22:00' },
  sat: { open: '09:00', close: '22:00' },
  sun: { open: '10:00', close: '20:00' },
};
