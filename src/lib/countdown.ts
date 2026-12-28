import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { FilltimeAlarm } from '../../modules/filltime-activity';
import { alarmSupport, uuid } from './alarms';

// 카운트다운 타이머 — 끝나면 알람처럼 울린다.
//  iOS 26+: AlarmKit 타이머(잠금화면 카운트다운 + 무음 모드에서도 울림)
//  Android: 필타임 알람 모듈(정확한 알람 + 전체 화면)
//  그 밖: 로컬 알림(짧은 소리)
// 일시정지는 앱에서만 한다 — 예약을 지우고 남은 시간을 기억했다가 다시 건다.

export type CountdownVia = 'alarmkit' | 'android' | 'notification';

export interface CountdownState {
  id: string;
  label: string;
  totalSec: number;
  endsAt: number | null; // 돌아가는 중이면 끝나는 시각(ms)
  remainingSec: number; // 일시정지 중일 때 남은 초
  via: CountdownVia;
  notificationId: string | null;
}

export const COUNTDOWN_PRESETS = [1, 3, 5, 10, 15, 30, 60];

const KEY = 'filltime.countdown.v1';

export function countdownVia(): CountdownVia {
  if (FilltimeAlarm && alarmSupport() === 'supported') {
    if (Platform.OS === 'ios' && FilltimeAlarm.startTimer) return 'alarmkit';
    if (Platform.OS === 'android') return 'android';
  }
  return 'notification';
}

export function countdownRemaining(st: CountdownState, now: number): number {
  if (st.endsAt == null) return st.remainingSec;
  return Math.max(0, Math.ceil((st.endsAt - now) / 1000));
}

export async function loadCountdown(): Promise<CountdownState | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as CountdownState) : null;
  } catch {
    return null;
  }
}

async function persist(st: CountdownState | null) {
  if (st) await AsyncStorage.setItem(KEY, JSON.stringify(st));
  else await AsyncStorage.removeItem(KEY);
}

async function arm(id: string, seconds: number, label: string, via: CountdownVia): Promise<string | null> {
  if (via === 'alarmkit' && FilltimeAlarm?.startTimer) {
    await FilltimeAlarm.startTimer(id, seconds, label);
    return null;
  }
  if (via === 'android' && FilltimeAlarm) {
    await FilltimeAlarm.schedule({
      id,
      hour: 0,
      minute: 0,
      weekdays: [],
      label,
      mission: 'none',
      level: 1,
      snoozeMinutes: 0,
      fireInSeconds: seconds,
    });
    return null;
  }
  // 지연 로드 — 테스트 환경에서 네이티브 모듈을 끌어오지 않게
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Notifications = require('expo-notifications') as typeof import('expo-notifications');
  return Notifications.scheduleNotificationAsync({
    content: { title: label, body: '타이머가 끝났어요', sound: 'default' },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.max(1, seconds) },
  });
}

async function disarm(st: CountdownState) {
  if (st.via === 'notification') {
    if (!st.notificationId) return;
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    await Notifications.cancelScheduledNotificationAsync(st.notificationId).catch(() => {});
    return;
  }
  FilltimeAlarm?.cancel(st.id);
}

export async function startCountdown(totalSec: number, label = '타이머'): Promise<CountdownState> {
  const via = countdownVia();
  const id = uuid();
  const notificationId = await arm(id, totalSec, label, via);
  const st: CountdownState = {
    id,
    label,
    totalSec,
    endsAt: Date.now() + totalSec * 1000,
    remainingSec: totalSec,
    via,
    notificationId,
  };
  await persist(st);
  return st;
}

export async function pauseCountdown(st: CountdownState): Promise<CountdownState> {
  await disarm(st);
  const next = { ...st, remainingSec: countdownRemaining(st, Date.now()), endsAt: null, notificationId: null };
  await persist(next);
  return next;
}

export async function resumeCountdown(st: CountdownState): Promise<CountdownState> {
  // 같은 id 로 다시 걸면 OS 쪽 상태가 꼬일 수 있어 새 id 를 쓴다
  const id = uuid();
  const notificationId = await arm(id, st.remainingSec, st.label, st.via);
  const next = { ...st, id, endsAt: Date.now() + st.remainingSec * 1000, notificationId };
  await persist(next);
  return next;
}

export async function cancelCountdown(st: CountdownState): Promise<void> {
  await disarm(st);
  await persist(null);
}

// 끝난 타이머를 정리한다(울림은 OS 가 이미 처리)
export async function clearCountdown(): Promise<void> {
  await persist(null);
}
