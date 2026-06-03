import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import App from './App';
import { CountResponse } from './api';
import { monthRange, shiftMonth } from './calendar';
import { addDays, formatLocalDate } from './date';

describe('App', () => {
  it('renders the public calendar dashboard without requiring login', async () => {
    const { today, fetchMock } = mockDashboardApi();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByLabelText('月历')).toBeInTheDocument());
    expect(screen.getByLabelText('月历')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument();
    expect(screen.queryByLabelText('访问密码')).not.toBeInTheDocument();
    expect(screen.queryByText('可爱的每日次数手账')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /今天做了/ })).not.toBeInTheDocument();
    expect(screen.queryByText('空白')).not.toBeInTheDocument();
    expect(screen.queryByText('轻轻点一下，把今天的 do 记到手账里。')).not.toBeInTheDocument();
    expect(screen.queryByText('图表')).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '每日次数趋势折线图' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('按星期汇总柱状图')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('月度节奏点阵图')).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${today}，4 次` })).toBeInTheDocument();
    expect(publicCountReadCalls(fetchMock)).toHaveLength(2);
    expect(authenticatedCalls(fetchMock)).toHaveLength(0);
  });

  it('logs in from a pending today increment and applies it once', async () => {
    const { fetchMock, today } = mockDashboardApi();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByLabelText('月历')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: '加一次' }));

    expect(screen.getByRole('dialog', { name: 'Dolema 登录' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('访问密码'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: '打开手账' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`/api/counts/${today}/increment`, {
        method: 'POST',
        headers: expect.any(Headers),
        body: JSON.stringify({ delta: 1 }),
      }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: `${today}，5 次` })).toBeInTheDocument());
    expect(localStorage.getItem('dolema.token')).toBe('token-123');
    expect(screen.queryByRole('dialog', { name: 'Dolema 登录' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '退出' })).toBeInTheDocument();
  });

  it('logs in from a pending selected-day edit and applies it without refetching the month', async () => {
    const { fetchMock, range } = mockDashboardApi();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByLabelText('月历')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: `${range.from}，2 次` }));
    const input = screen.getByLabelText('修改次数');
    await userEvent.clear(input);
    await userEvent.type(input, '7');
    await userEvent.click(screen.getByRole('button', { name: '贴到日历' }));

    expect(screen.getByRole('dialog', { name: 'Dolema 登录' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('访问密码'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: '打开手账' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`/api/counts/${range.from}`, {
        method: 'PUT',
        headers: expect.any(Headers),
        body: JSON.stringify({ count: 7 }),
      }),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: `${range.from}，7 次` })).toBeInTheDocument());
    expect(screen.getByLabelText('月历')).toBeInTheDocument();
    expect(monthRangeCalls(fetchMock)).toHaveLength(1);
  });

  it('loads the next month when the month switcher is used', async () => {
    const { fetchMock, monthKey } = mockDashboardApi();
    vi.stubGlobal('fetch', fetchMock);
    const nextRange = monthRange(shiftMonth(monthKey, 1));

    render(<App />);

    await waitFor(() => expect(screen.getByLabelText('月历')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: '下个月' }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(`/api/counts?from=${nextRange.from}&to=${nextRange.to}`, {
        method: 'GET',
        headers: expect.any(Headers),
        body: undefined,
      }),
    );
    expect(authenticatedCalls(fetchMock)).toHaveLength(0);
  });

  it('silently validates a stored token without blocking the public dashboard', async () => {
    localStorage.setItem('dolema.token', 'stored-token');
    const { fetchMock } = mockDashboardApi();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByLabelText('月历')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: '退出' })).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith('/api/me', {
      method: 'GET',
      headers: expect.any(Headers),
      body: undefined,
    });
  });

  it('clears an invalid stored token while keeping the public dashboard visible', async () => {
    localStorage.setItem('dolema.token', 'expired-token');
    const { fetchMock } = mockDashboardApi({ meStatus: 401 });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => expect(screen.getByLabelText('月历')).toBeInTheDocument());
    await waitFor(() => expect(screen.getByRole('button', { name: '登录' })).toBeInTheDocument());
    expect(localStorage.getItem('dolema.token')).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Dolema 登录' })).not.toBeInTheDocument();
  });
});

function mockDashboardApi({ meStatus = 200 }: { meStatus?: number } = {}) {
  const today = formatLocalDate();
  const monthKey = today.slice(0, 7);
  const range = monthRange(monthKey);

  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    if (url === '/api/auth/login') {
      return jsonResponse({ token: 'token-123' });
    }
    if (url === '/api/me') {
      if (meStatus === 401) {
        return jsonResponse({ error: 'authentication required' }, 401);
      }
      return jsonResponse({ authenticated: true });
    }
    if (url === `/api/counts/${today}` && init?.method === 'GET') {
      return jsonResponse({ date: today, count: 4, updated_at: null });
    }
    if (url.startsWith('/api/counts?')) {
      const params = new URLSearchParams(url.split('?')[1]);
      const from = params.get('from') ?? range.from;
      const to = params.get('to') ?? range.to;
      return jsonResponse({ counts: buildRecords(from, to, today) });
    }
    if (url.endsWith('/increment') && init?.method === 'POST') {
      const date = url.split('/').at(-2) ?? today;
      return jsonResponse({ date, count: 5, updated_at: `${date}T08:00:00Z` });
    }
    if (url.startsWith('/api/counts/') && init?.method === 'PUT') {
      const date = url.split('/').at(-1) ?? today;
      return jsonResponse({ date, count: 7, updated_at: `${date}T08:00:00Z` });
    }
    return jsonResponse({ ok: true });
  });

  return { fetchMock, monthKey, range, today };
}

function buildRecords(from: string, to: string, today: string): CountResponse[] {
  const records: CountResponse[] = [];
  let cursor = from;
  while (cursor <= to) {
    const count = cursor === from ? 2 : cursor === today ? 4 : Number(cursor.slice(-2)) % 5;
    records.push({
      date: cursor,
      count,
      updated_at: count ? `${cursor}T08:00:00Z` : null,
    });
    cursor = addDays(cursor, 1);
  }
  return records;
}

function monthRangeCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([input, init]) => String(input).startsWith('/api/counts?') && init?.method === 'GET');
}

function publicCountReadCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([input, init]) => {
    const url = String(input);
    return init?.method === 'GET' && (url.startsWith('/api/counts?') || /^\/api\/counts\/\d{4}-\d{2}-\d{2}$/.test(url));
  });
}

function authenticatedCalls(fetchMock: ReturnType<typeof vi.fn>) {
  return fetchMock.mock.calls.filter(([, init]) => {
    const headers = init?.headers as Headers | undefined;
    return headers?.has('Authorization');
  });
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
