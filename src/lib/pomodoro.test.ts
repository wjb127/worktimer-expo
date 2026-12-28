import {
  DEFAULT_POMODORO,
  breakAfter,
  breakFrom,
  formatClock,
  isAwaitingFocus,
  remainingSeconds,
  roundInCycle,
  startPhase,
} from './pomodoro';
import { countdownRemaining } from './countdown';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../modules/filltime-activity', () => ({ FilltimeAlarm: null }));
jest.mock('./alarmPhotos', () => ({ deleteReferencePhoto: jest.fn() }));
jest.mock('./alarmFallback', () => ({}));

const S = DEFAULT_POMODORO;

describe('뽀모도로', () => {
  it('4번째 집중 뒤에만 긴 휴식', () => {
    expect(breakAfter(1, S)).toBe('short');
    expect(breakAfter(3, S)).toBe('short');
    expect(breakAfter(4, S)).toBe('long');
    expect(breakAfter(8, S)).toBe('long');
  });

  it('집중 25분 — 끝나는 시각과 남은 시간', () => {
    const f = startPhase('focus', 1, S, 0);
    expect(f.endsAt).toBe(25 * 60_000);
    expect(remainingSeconds(f, 60_000)).toBe(24 * 60);
    expect(remainingSeconds(f, 99 * 60_000)).toBe(0);
  });

  it('앱을 늦게 열어도 휴식은 집중이 끝난 시각부터 센다', () => {
    const f = startPhase('focus', 4, S, 0);
    const b = breakFrom(f, S);
    expect(b.phase).toBe('long');
    expect(b.startedAt).toBe(f.endsAt);
    expect(b.endsAt).toBe(f.endsAt + 15 * 60_000);
    // 휴식도 이미 지났으면 다음 집중 대기
    expect(isAwaitingFocus({ ...b, sessionId: null, notificationIds: [] }, b.endsAt + 1)).toBe(true);
    expect(isAwaitingFocus({ ...b, sessionId: null, notificationIds: [] }, b.endsAt - 1000)).toBe(false);
  });

  it('사이클 안 순번과 시계 표기', () => {
    expect(roundInCycle(5, S)).toBe(1);
    expect(roundInCycle(4, S)).toBe(4);
    expect(formatClock(25 * 60)).toBe('25:00');
    expect(formatClock(65)).toBe('01:05');
  });
});

describe('카운트다운', () => {
  const base = { id: 'x', label: '타이머', totalSec: 300, via: 'notification' as const, notificationId: null };
  it('돌아가는 중이면 끝나는 시각 기준, 일시정지면 남은 초 그대로', () => {
    expect(countdownRemaining({ ...base, endsAt: 10_000, remainingSec: 300 }, 4_000)).toBe(6);
    expect(countdownRemaining({ ...base, endsAt: 10_000, remainingSec: 300 }, 20_000)).toBe(0);
    expect(countdownRemaining({ ...base, endsAt: null, remainingSec: 123 }, 999_999)).toBe(123);
  });
});
