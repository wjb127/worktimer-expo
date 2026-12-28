import AsyncStorage from '@react-native-async-storage/async-storage';

// 뽀모도로 — 집중(업무 기록) → 짧은 휴식 → … 4번째마다 긴 휴식.
// 상태는 절대 시각(ms)으로만 들고 있어서 앱이 꺼졌다 켜져도 그대로 이어진다.

export type PomodoroPhase = 'focus' | 'short' | 'long';

export interface PomodoroSettings {
  focusMin: number;
  shortMin: number;
  longMin: number;
  roundsBeforeLong: number;
}

export const DEFAULT_POMODORO: PomodoroSettings = {
  focusMin: 25,
  shortMin: 5,
  longMin: 15,
  roundsBeforeLong: 4,
};

export const FOCUS_OPTIONS = [15, 25, 50];
export const SHORT_OPTIONS = [5, 10];

export interface PomodoroState {
  phase: PomodoroPhase;
  round: number; // 지금(또는 방금 끝난) 집중이 몇 번째인지 1부터
  startedAt: number; // ms
  endsAt: number; // ms
  sessionId: string | null; // 집중 중 기록하고 있는 업무 세션
  notificationIds: string[]; // 이 단계에 걸어 둔 알림(집중 끝·휴식 끝)
}

export const PHASE_LABEL: Record<PomodoroPhase, string> = {
  focus: '집중',
  short: '짧은 휴식',
  long: '긴 휴식',
};

export function phaseMinutes(phase: PomodoroPhase, s: PomodoroSettings): number {
  if (phase === 'focus') return s.focusMin;
  if (phase === 'short') return s.shortMin;
  return s.longMin;
}

// 집중이 끝난 뒤의 휴식 종류
export function breakAfter(round: number, s: PomodoroSettings): PomodoroPhase {
  return round % s.roundsBeforeLong === 0 ? 'long' : 'short';
}

export function startPhase(
  phase: PomodoroPhase,
  round: number,
  s: PomodoroSettings,
  now: number,
): Omit<PomodoroState, 'sessionId' | 'notificationIds'> {
  return { phase, round, startedAt: now, endsAt: now + phaseMinutes(phase, s) * 60_000 };
}

export function remainingSeconds(st: Pick<PomodoroState, 'endsAt'>, now: number): number {
  return Math.max(0, Math.ceil((st.endsAt - now) / 1000));
}

export function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const STATE_KEY = 'filltime.pomodoro.state.v1';
const SETTINGS_KEY = 'filltime.pomodoro.settings.v1';

export async function loadPomodoroState(): Promise<PomodoroState | null> {
  try {
    const raw = await AsyncStorage.getItem(STATE_KEY);
    return raw ? (JSON.parse(raw) as PomodoroState) : null;
  } catch {
    return null;
  }
}

export async function savePomodoroState(st: PomodoroState | null): Promise<void> {
  if (st) await AsyncStorage.setItem(STATE_KEY, JSON.stringify(st));
  else await AsyncStorage.removeItem(STATE_KEY);
}

export async function loadPomodoroSettings(): Promise<PomodoroSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_POMODORO, ...JSON.parse(raw) } : DEFAULT_POMODORO;
  } catch {
    return DEFAULT_POMODORO;
  }
}

export async function savePomodoroSettings(s: PomodoroSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

// 집중이 끝난 시각 기준으로 휴식 단계를 만든다 — 앱이 늦게 열려도 휴식은 집중 끝부터 센다
export function breakFrom(focus: Pick<PomodoroState, 'round' | 'endsAt'>, s: PomodoroSettings) {
  return startPhase(breakAfter(focus.round, s), focus.round, s, focus.endsAt);
}

// 휴식이 끝나 다음 집중을 기다리는 중인지
export function isAwaitingFocus(st: PomodoroState, now: number): boolean {
  return st.phase !== 'focus' && now >= st.endsAt;
}

// 한 사이클(4회) 안에서 몇 번째인지 1~roundsBeforeLong
export function roundInCycle(round: number, s: PomodoroSettings): number {
  return ((round - 1) % s.roundsBeforeLong) + 1;
}
