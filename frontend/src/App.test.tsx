import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import App from './App';
import { formatLocalDate } from './date';

describe('App', () => {
  it('logs in and loads today plus history', async () => {
    const today = formatLocalDate();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === '/api/auth/login') {
        return jsonResponse({ token: 'token-123' });
      }
      if (url === `/api/counts/${today}`) {
        return jsonResponse({ date: today, count: 4, updated_at: null });
      }
      if (url.startsWith('/api/counts?')) {
        return jsonResponse({
          counts: [{ date: today, count: 4, updated_at: null }],
        });
      }
      return jsonResponse({ authenticated: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: today })).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Set count')).toHaveValue(4);
    expect(localStorage.getItem('dolema.token')).toBe('token-123');
  });
});

function jsonResponse(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
