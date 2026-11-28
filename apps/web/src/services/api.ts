import { createAuthClient } from 'better-auth/react';
import { usernameClient, adminClient } from 'better-auth/client/plugins';

const BASE_API = import.meta.env.VITE_API_URL || '/api';
const AUTH_ORIGIN = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';

export const authClient = createAuthClient({
  baseURL: AUTH_ORIGIN,
  basePath: `${BASE_API}/auth`,
  plugins: [usernameClient(), adminClient()],
});

export async function apiFetch<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const url = path.startsWith('http') ? path : `${BASE_API}${path}`;
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include', // Cookies httpOnly de Better Auth (sin localStorage)
  });

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ message: `Error HTTP ${res.status}` }));
    const err = new Error(errBody.message || `Error HTTP ${res.status}`) as Error & {
      status?: number;
      code?: string;
      data?: unknown;
    };
    err.status = res.status;
    err.code = errBody.code;
    err.data = errBody;
    throw err;
  }

  if (res.status === 204) return undefined as T;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/pdf') || contentType.includes('application/vnd.apple.pkpass')) {
    return (await res.blob()) as unknown as T;
  }
  return (await res.json()) as T;
}

export function getLocalTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isTripInPast(fecha: string, horaSalida: string, now: Date = new Date()): boolean {
  const today = getLocalTodayIso(now);
  if (fecha < today) return true;
  if (fecha > today) return false;
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return horaSalida.slice(0, 5) <= `${hh}:${mm}`;
}
