import type {
  AuthData,
  AuthUser,
  TripRecord,
  TripSaveRequest,
  UserProfile,
} from '@/types/protocol';
import { requestApi } from './http';

const TOKEN_KEY = 'trip_planner_auth_token';

export function getAuthToken(): string {
  try {
    return window.localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token: string): void {
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token);
    else window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // 忽略无痕模式存储异常
  }
}

export async function sendCode(
  email: string
): Promise<{ expires_in: number; resend_after: number }> {
  return requestApi<{ expires_in: number; resend_after: number }>(
    '/api/auth/send-code',
    { method: 'POST', body: { email } }
  );
}

export async function register(
  email: string,
  password: string,
  code: string
): Promise<AuthData> {
  const data = await requestApi<AuthData>('/api/auth/register', {
    method: 'POST',
    body: { email, password, code },
  });
  setAuthToken(data.token);
  return data;
}

export async function login(email: string, password: string): Promise<AuthData> {
  const data = await requestApi<AuthData>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  setAuthToken(data.token);
  return data;
}

export function logout(): void {
  setAuthToken('');
}

export async function fetchMe(): Promise<AuthUser> {
  return authRequest<AuthUser>('/api/auth/me', { method: 'GET' });
}

export async function fetchProfile(): Promise<UserProfile> {
  return authRequest<UserProfile>('/api/user/profile', { method: 'GET' });
}

export async function saveProfile(
  patch: Partial<Omit<UserProfile, 'updated_at'>>
): Promise<UserProfile> {
  return authRequest<UserProfile>('/api/user/profile', {
    method: 'PUT',
    body: patch,
  });
}

export async function listCloudTrips(): Promise<TripRecord[]> {
  return authRequest<TripRecord[]>('/api/trips', { method: 'GET' });
}

export async function saveCloudTrip(payload: TripSaveRequest): Promise<TripRecord> {
  return authRequest<TripRecord>('/api/trips', {
    method: 'POST',
    body: payload,
  });
}

export async function deleteCloudTrip(tripId: string): Promise<{ deleted: string }> {
  return authRequest<{ deleted: string }>(`/api/trips/${encodeURIComponent(tripId)}`, {
    method: 'DELETE',
  });
}

async function authRequest<T>(path: string, options: Parameters<typeof requestApi>[1] = {}): Promise<T> {
  const token = getAuthToken();
  return requestApi<T>(path, {
    ...options,
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
  } as Parameters<typeof requestApi>[1]);
}
