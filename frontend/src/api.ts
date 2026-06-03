const API_BASE = import.meta.env.VITE_API_BASE ?? '';

export type LoginResponse = {
  token: string;
};

export type MeResponse = {
  authenticated: boolean;
};

export type CountResponse = {
  date: string;
  count: number;
  updated_at: string | null;
};

export type CountsResponse = {
  counts: CountResponse[];
};

type RequestOptions = {
  method?: string;
  token?: string | null;
  body?: unknown;
};

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers = new Headers();
  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  if (options.token) {
    headers.set('Authorization', `Bearer ${options.token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  if (!response.ok) {
    let message = 'Request failed';
    try {
      const payload = (await response.json()) as { error?: string };
      message = payload.error ?? message;
    } catch {
      message = response.statusText || message;
    }
    throw new ApiError(response.status, message);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function login(password: string) {
  return request<LoginResponse>('/api/auth/login', {
    method: 'POST',
    body: { password },
  });
}

export function logout(token: string) {
  return request<void>('/api/auth/logout', {
    method: 'POST',
    token,
  });
}

export function getMe(token: string) {
  return request<MeResponse>('/api/me', { token });
}

export function getCount(token: string, date: string) {
  return request<CountResponse>(`/api/counts/${date}`, { token });
}

export function setCount(token: string, date: string, count: number) {
  return request<CountResponse>(`/api/counts/${date}`, {
    method: 'PUT',
    token,
    body: { count },
  });
}

export function incrementCount(token: string, date: string, delta: 1 | -1) {
  return request<CountResponse>(`/api/counts/${date}/increment`, {
    method: 'POST',
    token,
    body: { delta },
  });
}

export function getCounts(token: string, from: string, to: string) {
  return request<CountsResponse>(`/api/counts?from=${from}&to=${to}`, { token });
}

