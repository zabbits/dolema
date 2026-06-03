import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, KIND, SIZE } from 'baseui/button';
import { FormControl } from 'baseui/form-control';
import { Input } from 'baseui/input';
import { Notification, KIND as NotificationKind } from 'baseui/notification';
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  LogIn,
  LogOut,
  Minus,
  Plus,
  X,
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
import {
  CalendarCell,
  WEEKDAY_LABELS,
  buildMonthGrid,
  calculateMonthStats,
  currentMonthKey,
  formatMonthTitle,
  monthRange,
  shiftMonth,
} from './calendar';
import { formatLocalDate } from './date';

const TOKEN_KEY = 'dolema.token';

type AuthState = 'checking' | 'signed-out' | 'signed-in';
type PendingAction =
  | { kind: 'today-delta'; delta: 1 | -1 }
  | { kind: 'selected-count'; date: string; count: number }
  | null;

export default function App() {
  const today = useMemo(() => formatLocalDate(), []);
  const [token, setToken] = useState(() => localStorage.getItem(TOKEN_KEY));
  const [authState, setAuthState] = useState<AuthState>(token ? 'checking' : 'signed-out');
  const [password, setPassword] = useState('');
  const [todayCount, setTodayCount] = useState<CountResponse | null>(null);
  const [monthKey, setMonthKey] = useState(() => currentMonthKey());
  const [monthCounts, setMonthCounts] = useState<CountResponse[]>([]);
  const [selectedDate, setSelectedDate] = useState(today);
  const [selectedDraft, setSelectedDraft] = useState('0');
  const [busy, setBusy] = useState(false);
  const [monthLoading, setMonthLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [loginMessage, setLoginMessage] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingAction>(null);

  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setAuthState('signed-out');
  }, []);

  const handleError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        clearSession();
        setMessage('登录已过期，请重新登录。');
        return;
      }

      setMessage(error instanceof Error ? error.message : '数据加载失败，请稍后重试。');
    },
    [clearSession],
  );

  const refreshDashboard = useCallback(
    async (targetMonth: string) => {
      const range = monthRange(targetMonth);
      const [nextToday, nextMonthCounts] = await Promise.all([
        getCount(today),
        getCounts(range.from, range.to),
      ]);
      setTodayCount(nextToday);
      setMonthCounts(nextMonthCounts.counts);
    },
    [today],
  );

  const mergeCountIntoMonth = useCallback(
    (record: CountResponse) => {
      const range = monthRange(monthKey);
      if (record.date < range.from || record.date > range.to) {
        return;
      }

      setMonthCounts((items) => {
        const exists = items.some((item) => item.date === record.date);
        if (!exists) {
          return [...items, record].sort((left, right) => left.date.localeCompare(right.date));
        }
        return items.map((item) => (item.date === record.date ? record : item));
      });
    },
    [monthKey],
  );

  useEffect(() => {
    if (!token) {
      setAuthState('signed-out');
      return;
    }

    if (authState === 'signed-in') {
      return;
    }

    let cancelled = false;
    setAuthState('checking');
    getMe(token)
      .then(() => {
        if (!cancelled) {
          setAuthState('signed-in');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          if (error instanceof ApiError && error.status === 401) {
            clearSession();
            return;
          }
          setAuthState('signed-out');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [authState, clearSession, token]);

  useEffect(() => {
    let cancelled = false;
    setMonthLoading(true);

    refreshDashboard(monthKey)
      .then(() => {
        if (!cancelled) {
          setMessage(null);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          handleError(error);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setMonthLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [handleError, monthKey, refreshDashboard]);

  useEffect(() => {
    const selected = monthCounts.find((item) => item.date === selectedDate);
    setSelectedDraft(String(selected?.count ?? 0));
  }, [monthCounts, selectedDate]);

  function openLoginModal(action: PendingAction = null) {
    setPendingAction(action);
    setPassword('');
    setLoginMessage(null);
    setLoginModalOpen(true);
  }

  function closeLoginModal() {
    if (busy) {
      return;
    }

    setLoginModalOpen(false);
    setPendingAction(null);
    setLoginMessage(null);
    setPassword('');
  }

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoginMessage(null);
    setBusy(true);

    let nextToken: string | null = null;
    let actionToRun: PendingAction = null;

    try {
      const response = await login(password);
      localStorage.setItem(TOKEN_KEY, response.token);
      setToken(response.token);
      setAuthState('signed-in');
      setPassword('');
      setLoginModalOpen(false);
      nextToken = response.token;
      actionToRun = pendingAction;
      setPendingAction(null);
    } catch (error) {
      setLoginMessage(error instanceof Error ? error.message : '登录失败，请稍后重试。');
    } finally {
      setBusy(false);
    }

    if (nextToken && actionToRun) {
      await runMutation(actionToRun, nextToken);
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
      // 本地退出仍需要清掉浏览器里的 token。
    } finally {
      clearSession();
      setBusy(false);
    }
  }

  async function runMutation(action: NonNullable<PendingAction>, activeToken: string) {
    setBusy(true);
    setMessage(null);
    try {
      if (action.kind === 'today-delta') {
        const next = await incrementCount(activeToken, today, action.delta);
        setTodayCount(next);
        mergeCountIntoMonth(next);
      } else {
        const next = await setCount(activeToken, action.date, action.count);
        if (action.date === today) {
          setTodayCount(next);
        }
        mergeCountIntoMonth(next);
        if (action.date === selectedDate) {
          setSelectedDraft(String(next.count));
        }
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        clearSession();
        openLoginModal(action);
        setLoginMessage('登录已过期，请重新登录。');
        return;
      }
      handleError(error);
    } finally {
      setBusy(false);
    }
  }

  async function requestMutation(action: NonNullable<PendingAction>) {
    if (!token) {
      openLoginModal(action);
      return;
    }

    await runMutation(action, token);
  }

  async function applyTodayDelta(delta: 1 | -1) {
    await requestMutation({ kind: 'today-delta', delta });
  }

  async function applySelectedCount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsed = Number(selectedDraft);
    if (!Number.isInteger(parsed) || parsed < 0) {
      setMessage('次数必须是非负整数。');
      return;
    }

    await requestMutation({ kind: 'selected-count', date: selectedDate, count: parsed });
  }

  function changeMonth(delta: number) {
    const nextMonth = shiftMonth(monthKey, delta);
    setMonthKey(nextMonth);
    setSelectedDate(nextMonth === currentMonthKey() ? today : monthRange(nextMonth).from);
  }

  const currentTodayCount = todayCount?.count ?? 0;
  const monthStats = calculateMonthStats(monthCounts);
  const calendarCells = buildMonthGrid(monthKey, monthCounts, today);
  const selectedRecord = monthCounts.find((item) => item.date === selectedDate);
  const selectedCount = selectedRecord?.count ?? 0;
  const signedIn = authState === 'signed-in' && Boolean(token);

  return (
    <main className="app-shell scrapbook" id="main-content">
      <header className="topbar">
        <div className="paper-kicker">Dolema</div>
        {signedIn ? (
          <Button
            kind={KIND.tertiary}
            size={SIZE.compact}
            startEnhancer={<LogOut size={16} />}
            onClick={handleLogout}
            disabled={busy}
          >
            退出
          </Button>
        ) : (
          <Button
            kind={KIND.tertiary}
            size={SIZE.compact}
            startEnhancer={<LogIn size={16} />}
            onClick={() => openLoginModal()}
            disabled={busy || authState === 'checking'}
          >
            {authState === 'checking' ? '登录中...' : '登录'}
          </Button>
        )}
      </header>

      {message ? (
        <Notification kind={NotificationKind.negative} closeable onClose={() => setMessage(null)}>
          {message}
        </Notification>
      ) : null}

      <section className="today-board" aria-labelledby="today-title">
        <div className="today-copy">
          <p className="eyebrow">今日快记</p>
          <h2 id="today-title">{formatFriendlyDate(today)}</h2>
        </div>
        <div className="count-sticker" aria-live="polite">
          <span>{currentTodayCount}</span>
          <small>次</small>
        </div>
        <div className="action-rack">
          <Button
            kind={KIND.secondary}
            size={SIZE.large}
            startEnhancer={<Minus size={18} />}
            onClick={() => applyTodayDelta(-1)}
            disabled={busy || currentTodayCount === 0}
          >
            少一次
          </Button>
          <Button
            size={SIZE.large}
            startEnhancer={<Plus size={18} />}
            onClick={() => applyTodayDelta(1)}
            disabled={busy}
          >
            加一次
          </Button>
        </div>
      </section>

      <section className="dashboard-grid" aria-label="月度统计">
        <div className="calendar-panel sketch-card">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">日历</p>
              <h2>{formatMonthTitle(monthKey)}</h2>
            </div>
            <div className="month-switcher" aria-label="切换月份">
              {monthLoading ? <span className="loading-pill">换页中...</span> : null}
              <IconButton label="上个月" onClick={() => changeMonth(-1)} disabled={busy || monthLoading}>
                <ChevronLeft size={18} />
              </IconButton>
              <IconButton label="下个月" onClick={() => changeMonth(1)} disabled={busy || monthLoading}>
                <ChevronRight size={18} />
              </IconButton>
            </div>
          </div>
          <CalendarBoard cells={calendarCells} selectedDate={selectedDate} onSelect={setSelectedDate} />
        </div>

        <aside className="side-stack">
          <StickerSummary stats={monthStats} />
          <form className="selected-editor sketch-card tape-coral" onSubmit={applySelectedCount}>
            <div>
              <p className="eyebrow">选中日期</p>
              <h2>{formatFriendlyDate(selectedDate)}</h2>
              <p className="muted-line">现在记录为 {selectedCount} 次。</p>
            </div>
            <FormControl label="修改次数">
              <Input
                aria-label="修改次数"
                type="number"
                min={0}
                value={selectedDraft}
                onChange={(event) => setSelectedDraft(event.currentTarget.value)}
              />
            </FormControl>
            <Button
              type="submit"
              kind={KIND.secondary}
              startEnhancer={<Check size={16} />}
              disabled={busy}
            >
              贴到日历
            </Button>
          </form>
        </aside>
      </section>

      {loginModalOpen ? (
        <div className="login-modal-backdrop">
          <section className="login-panel login-dialog" role="dialog" aria-modal="true" aria-label="Dolema 登录">
            <div className="dialog-heading">
              <div className="paper-kicker">Dolema</div>
              <IconButton label="关闭登录" onClick={closeLoginModal} disabled={busy}>
                <X size={16} />
              </IconButton>
            </div>
            {loginMessage ? (
              <Notification kind={NotificationKind.negative} closeable onClose={() => setLoginMessage(null)}>
                {loginMessage}
              </Notification>
            ) : null}
            <form onSubmit={handleLogin} className="stack">
              <Input
                aria-label="访问密码"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.currentTarget.value)}
                autoComplete="current-password"
                autoFocus
              />
              <Button type="submit" isLoading={busy} disabled={!password}>
                打开手账
              </Button>
            </form>
          </section>
        </div>
      ) : null}
    </main>
  );
}

function IconButton({
  children,
  disabled,
  label,
  onClick,
}: {
  children: ReactNode;
  disabled?: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className="icon-button" type="button" aria-label={label} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

function CalendarBoard({
  cells,
  onSelect,
  selectedDate,
}: {
  cells: CalendarCell[];
  onSelect: (date: string) => void;
  selectedDate: string;
}) {
  return (
    <div className="calendar-board" aria-label="月历">
      {WEEKDAY_LABELS.map((label) => (
        <div className="weekday-label" key={label}>
          周{label}
        </div>
      ))}
      {cells.map((cell) => (
        <button
          className={[
            'calendar-cell',
            cell.inMonth ? '' : 'is-outside',
            cell.isToday ? 'is-today' : '',
            cell.date === selectedDate ? 'is-selected' : '',
            intensityClass(cell.count),
          ]
            .filter(Boolean)
            .join(' ')}
          type="button"
          key={cell.date}
          onClick={() => onSelect(cell.date)}
          aria-pressed={cell.date === selectedDate}
          aria-label={`${cell.date}，${cell.count} 次${cell.inMonth ? '' : '，非本月'}`}
        >
          <span className="day-number">{cell.dayOfMonth}</span>
          {cell.count ? <span className="day-count">{cell.count} 次</span> : null}
        </button>
      ))}
    </div>
  );
}

function StickerSummary({ stats }: { stats: ReturnType<typeof calculateMonthStats> }) {
  const items = [
    { label: '本月合计', value: `${stats.total}`, suffix: '次', tape: 'tape-mint' },
    { label: '有记录', value: `${stats.activeDays}`, suffix: '天', tape: 'tape-lemon' },
    { label: '日均', value: formatDecimal(stats.average), suffix: '次', tape: 'tape-lilac' },
    { label: '最长连续', value: `${stats.longestStreak}`, suffix: '天', tape: 'tape-coral' },
  ];

  return (
    <div className="sticker-summary" aria-label="月度摘要">
      {items.map((item) => (
        <div className={`stat-sticker ${item.tape}`} key={item.label}>
          <span>{item.label}</span>
          <strong>
            {item.value}
            <small>{item.suffix}</small>
          </strong>
        </div>
      ))}
      <div className="best-day-note">
        <CalendarDays size={16} />
        {stats.bestDay ? `最高是 ${formatFriendlyDate(stats.bestDay.date)}，${stats.bestDay.count} 次` : '这个月还没有记录'}
      </div>
    </div>
  );
}

function intensityClass(count: number) {
  if (count >= 8) {
    return 'count-high';
  }
  if (count >= 4) {
    return 'count-mid';
  }
  if (count > 0) {
    return 'count-low';
  }
  return '';
}

function formatFriendlyDate(date: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    month: 'long',
    day: 'numeric',
    weekday: 'short',
  }).format(new Date(`${date}T00:00:00`));
}

function formatDecimal(value: number) {
  return value.toLocaleString('zh-CN', {
    maximumFractionDigits: 1,
  });
}
