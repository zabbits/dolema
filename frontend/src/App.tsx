import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Button, KIND, SIZE } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Notification, KIND as NotificationKind } from 'baseui/notification';
import { Spinner } from 'baseui/spinner';
import {
  CalendarDays,
  Check,
  LogOut,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react';

import {
  ApiError,
  CountResponse,
  getCount,
  getCounts,
  getMe,
  incrementCount,
  login,
  logout,
  setCount,
} from './api';
import { formatLocalDate, recentRange } from './date';

const TOKEN_KEY = 'dolema.token';
const DEFAULT_HISTORY_DAYS = 14;

type AuthState = 'checking' | 'signed-out' | 'signed-in';

export default function App() {
  const today = useMemo(() => formatLocalDate(), []);
  const defaultRange = useMemo(() => recentRange(DEFAULT_HISTORY_DAYS, today), [today]);
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [authState, setAuthState] = useState<AuthState>(token ? 'checking' : 'signed-out');
  const [password, setPassword] = useState('');
  const [count, setCountState] = useState<CountResponse | null>(null);
  const [draftCount, setDraftCount] = useState('0');
  const [history, setHistory] = useState<CountResponse[]>([]);
  const [from, setFrom] = useState(defaultRange.from);
  const [to, setTo] = useState(defaultRange.to);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setAuthState('signed-out');
  }, []);

  const handleError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        clearSession();
        setMessage('Session expired. Sign in again.');
        return;
      }

      setMessage(error instanceof Error ? error.message : 'Something went wrong');
    },
    [clearSession],
  );

  const refreshCounts = useCallback(
    async (activeToken = token) => {
      if (!activeToken) {
        return;
      }

      const [todayCount, historyCounts] = await Promise.all([
        getCount(activeToken, today),
        getCounts(activeToken, from, to),
      ]);
      setCountState(todayCount);
      setDraftCount(String(todayCount.count));
      setHistory(historyCounts.counts);
    },
    [from, to, today, token],
  );

  useEffect(() => {
    if (!token) {
      setAuthState('signed-out');
      return;
    }

    let cancelled = false;
    setAuthState('checking');

    getMe(token)
      .then(() => refreshCounts(token))
      .then(() => {
        if (!cancelled) {
          setAuthState('signed-in');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          handleError(error);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [handleError, refreshCounts, token]);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(null);
    setBusy(true);

    try {
      const response = await login(password);
      localStorage.setItem(TOKEN_KEY, response.token);
      setToken(response.token);
      setPassword('');
      await refreshCounts(response.token);
      setAuthState('signed-in');
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    if (!token) {
      return;
    }

    setBusy(true);
    try {
      await logout(token);
    } catch {
      // Local logout should still clear the stored token.
    } finally {
      clearSession();
      setBusy(false);
    }
  }

  async function applyDelta(delta: 1 | -1) {
    if (!token) {
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const next = await incrementCount(token, today, delta);
      setCountState(next);
      setDraftCount(String(next.count));
      await refreshCounts(token);
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  async function applySetCount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      return;
    }

    const parsed = Number(draftCount);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setMessage('Count must be a non-negative whole number.');
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const next = await setCount(token, today, parsed);
      setCountState(next);
      setDraftCount(String(next.count));
      await refreshCounts(token);
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  async function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!token) {
      return;
    }

    setBusy(true);
    setMessage(null);
    try {
      const response = await getCounts(token, from, to);
      setHistory(response.counts);
    } catch (error) {
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  if (authState === 'checking') {
    return (
      <main className="app-shell center-stage">
        <Spinner />
      </main>
    );
  }

  if (authState !== 'signed-in') {
    return (
      <main className="login-screen">
        <section className="login-panel" aria-labelledby="login-title">
          <div>
            <p className="eyebrow">Dolema</p>
            <h1 id="login-title">Daily do count</h1>
          </div>
          {message ? (
            <Notification kind={NotificationKind.negative} closeable onClose={() => setMessage(null)}>
              {message}
            </Notification>
          ) : null}
          <form onSubmit={handleLogin} className="stack">
            <FormControl label="Password">
              <Input
                aria-label="Password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
                autoComplete="current-password"
              />
            </FormControl>
            <Button type="submit" isLoading={busy} disabled={!password}>
              Sign in
            </Button>
          </form>
        </section>
      </main>
    );
  }

  const currentCount = count?.count ?? 0;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Dolema</p>
          <h1>Daily do count</h1>
        </div>
        <Button
          kind={KIND.tertiary}
          size={SIZE.compact}
          startEnhancer={<LogOut size={16} />}
          onClick={handleLogout}
          disabled={busy}
        >
          Log out
        </Button>
      </header>

      {message ? (
        <Notification kind={NotificationKind.negative} closeable onClose={() => setMessage(null)}>
          {message}
        </Notification>
      ) : null}

      <section className="today-band" aria-labelledby="today-title">
        <div className="today-meta">
          <p className="eyebrow">Today</p>
          <h2 id="today-title">{today}</h2>
        </div>
        <div className="count-readout" aria-live="polite">
          {currentCount}
        </div>
        <div className="action-rack">
          <Button
            kind={KIND.secondary}
            size={SIZE.large}
            startEnhancer={<Minus size={18} />}
            onClick={() => applyDelta(-1)}
            disabled={busy || currentCount === 0}
          >
            -1
          </Button>
          <Button
            size={SIZE.large}
            startEnhancer={<Plus size={18} />}
            onClick={() => applyDelta(1)}
            disabled={busy}
          >
            +1
          </Button>
        </div>
        <form className="set-count-form" onSubmit={applySetCount}>
          <FormControl label="Set count">
            <Input
              aria-label="Set count"
              type="number"
              min={0}
              value={draftCount}
              onChange={(event) => setDraftCount(event.currentTarget.value)}
            />
          </FormControl>
          <Button
            type="submit"
            kind={KIND.secondary}
            startEnhancer={<Check size={16} />}
            disabled={busy}
          >
            Apply
          </Button>
        </form>
      </section>

      <section className="history-section" aria-labelledby="history-title">
        <div className="section-heading">
          <div>
            <p className="eyebrow">History</p>
            <h2 id="history-title">Recent days</h2>
          </div>
          <form className="range-form" onSubmit={applyRange}>
            <label>
              <span>From</span>
              <Input
                aria-label="From date"
                size={SIZE.compact}
                type="date"
                value={from}
                onChange={(event) => setFrom(event.currentTarget.value)}
              />
            </label>
            <label>
              <span>To</span>
              <Input
                aria-label="To date"
                size={SIZE.compact}
                type="date"
                value={to}
                onChange={(event) => setTo(event.currentTarget.value)}
              />
            </label>
            <Button
              type="submit"
              size={SIZE.compact}
              kind={KIND.secondary}
              startEnhancer={<RefreshCw size={15} />}
              disabled={busy}
            >
              Refresh
            </Button>
          </form>
        </div>

        <div className="history-table" role="table" aria-label="Daily counts">
          <div className="history-row history-header" role="row">
            <span role="columnheader">Date</span>
            <span role="columnheader">Count</span>
            <span role="columnheader">Updated</span>
          </div>
          {history.map((item) => (
            <div className="history-row" role="row" key={item.date}>
              <span role="cell" className="date-cell">
                <CalendarDays size={15} />
                {item.date}
              </span>
              <strong role="cell">{item.count}</strong>
              <span role="cell" className="muted">
                {formatUpdated(item.updated_at)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </main>
  );
}

function formatUpdated(value: string | null) {
  if (!value) {
    return 'No entry';
  }

  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

