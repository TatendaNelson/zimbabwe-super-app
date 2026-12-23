// Typed fetch wrapper for the Zimbabwe Super App API.
// Access tokens live in memory only; the refresh token is an httpOnly cookie scoped to /api/auth.

const API_BASE = '/api';

let accessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

export function getAccessToken(): string | null {
  return accessToken;
}

export function setAccessToken(token: string | null): void {
  if (token === accessToken) return;
  accessToken = token;
  for (const listener of tokenListeners) listener(token);
}

export function onTokenChange(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return 'Something went wrong. Please try again.';
}

let refreshInFlight: Promise<boolean> | null = null;

/** Attempts to rotate the refresh cookie into a fresh access token. */
export async function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, { method: 'POST', credentials: 'include' });
        if (!res.ok) return false;
        const data = (await res.json()) as { accessToken?: string };
        if (data.accessToken) {
          setAccessToken(data.accessToken);
          return true;
        }
        return false;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }
  return refreshInFlight;
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
  auth?: boolean;
  retry?: boolean;
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, auth = true, retry = true, headers, ...rest } = options;
  const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
  const finalHeaders: Record<string, string> = { Accept: 'application/json', ...(headers as Record<string, string> | undefined) };
  if (body !== undefined && !isForm) finalHeaders['Content-Type'] = 'application/json';
  if (auth && accessToken) finalHeaders.Authorization = `Bearer ${accessToken}`;

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      ...rest,
      headers: finalHeaders,
      credentials: 'include',
      body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'We could not reach Zimbabwe Super App. Check your connection and try again.');
  }

  if (res.status === 401 && auth && retry && !path.startsWith('/auth/')) {
    const refreshed = await refreshSession();
    if (refreshed) return api<T>(path, { ...options, retry: false });
  }

  if (!res.ok) {
    let payload: { error?: string; code?: string; details?: unknown } | null = null;
    try {
      payload = (await res.json()) as { error?: string; code?: string; details?: unknown };
    } catch {
      payload = null;
    }
    throw new ApiError(res.status, payload?.code || 'REQUEST_FAILED', payload?.error || `Request failed (${res.status}).`, payload?.details);
  }

  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) return (await res.json()) as T;
  return (await res.text()) as unknown as T;
}

export const get = <T,>(path: string, options?: RequestOptions) => api<T>(path, { ...options, method: 'GET' });
export const post = <T,>(path: string, body?: unknown, options?: RequestOptions) => api<T>(path, { ...options, method: 'POST', body });
export const patch = <T,>(path: string, body?: unknown, options?: RequestOptions) => api<T>(path, { ...options, method: 'PATCH', body });
export const del = <T,>(path: string, options?: RequestOptions) => api<T>(path, { ...options, method: 'DELETE' });

export function qs(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

export interface UploadedFile {
  id: string;
  url: string;
  isPrivate: boolean;
  mimeType: string;
  sizeBytes: number;
}

/** Uploads an image (public) or verification document (private, JPG/PNG/WebP/PDF ≤ 5 MB). */
export async function uploadFile(file: File, opts: { private?: boolean; kind?: string } = {}): Promise<UploadedFile> {
  if (file.size > 5 * 1024 * 1024) throw new ApiError(400, 'FILE_TOO_LARGE', 'Files must be 5 MB or smaller. Choose a smaller photo or document.');
  const form = new FormData();
  form.append('file', file);
  const query = qs({ private: opts.private ? '1' : undefined, kind: opts.kind });
  const res = await api<{ file: UploadedFile }>(`/uploads${query}`, { method: 'POST', body: form });
  return res.file;
}

/** Opens a private upload (e.g. a rider's ID document) by fetching it with the auth header. */
export async function openPrivateFile(path: string): Promise<void> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const res = await fetch(path, { headers, credentials: 'include' });
  if (!res.ok) throw new ApiError(res.status, 'FILE_UNAVAILABLE', 'This document could not be opened.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Downloads the admin financial CSV with the auth header, then triggers a browser save. */
export async function downloadFinancialCsv(from: string, to: string, label?: { from: string; to: string }): Promise<void> {
  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  const res = await fetch(`${API_BASE}/admin/reports/financial.csv${qs({ from, to })}`, { headers, credentials: 'include' });
  if (!res.ok) throw new ApiError(res.status, 'REPORT_FAILED', 'The financial report could not be generated.');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `zaieats-financial-${(label?.from ?? from).slice(0, 10)}-to-${(label?.to ?? to).slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
