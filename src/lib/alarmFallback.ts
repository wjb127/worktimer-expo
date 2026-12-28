import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import type { FilltimePendingMission } from '../../modules/filltime-activity';

// iOS 26 미만(AlarmKit 없음) 대체 알람 — 로컬 알림으로 울린다.
// 한계: 무음 모드에서는 소리가 안 나고, 소리는 기본 알림음 한 번(최대 30초)뿐이다.
// 그래서 미션 알람은 1분 간격으로 3번 연달아 울리게 해 둔다.
// 알림을 누르면 앱이 열리고 미션 화면이 뜬다(미션 대기는 JS 저장소에 둔다).

const PREFIX = 'ftalarm:';
const PENDING_KEY = 'filltime.alarm.fallbackPending.v1';
const HANDLED_KEY = 'filltime.alarm.fallbackHandled.v1';
// 미션을 끝낸 뒤 이 시간 안에 같은 알람이 연달아 울린 건(1·2분 뒤 알림) 미션으로 다시 띄우지 않는다
const QUIET_AFTER_DONE_MS = 5 * 60_000;
// 알림이 울린 뒤 이 시간 안에 앱을 열면 미션을 이어서 띄운다
const PENDING_TTL_MS = 30 * 60_000;

export interface FallbackAlarmInput {
  id: string;
  hour: number;
  minute: number;
  weekdays: number[];
  label: string;
  mission: string;
  level: number;
}

export interface FallbackSlot {
  weekday: number | null; // 0=일 … 6=토, null 이면 매일(또는 한 번)
  hour: number;
  minute: number;
}

// 시각에 분을 더한다 — 자정을 넘으면 요일도 하루 민다
export function shiftSlot(s: FallbackSlot, addMin: number): FallbackSlot {
  const total = s.hour * 60 + s.minute + addMin;
  const dayShift = Math.floor(total / 1440);
  const m = ((total % 1440) + 1440) % 1440;
  return {
    weekday: s.weekday == null ? null : (((s.weekday + dayShift) % 7) + 7) % 7,
    hour: Math.floor(m / 60),
    minute: m % 60,
  };
}

// 한 알람이 차지할 알림 슬롯 — iOS 는 예약 알림이 64개까지라 아낀다(매일이면 요일별로 쪼개지 않는다)
export function fallbackSlots(a: FallbackAlarmInput): FallbackSlot[] {
  const burst = a.mission !== 'none' ? [0, 1, 2] : [0];
  const days = [...new Set(a.weekdays)].sort();
  const bases: FallbackSlot[] =
    days.length === 0 || days.length === 7
      ? [{ weekday: null, hour: a.hour, minute: a.minute }]
      : days.map((d) => ({ weekday: d, hour: a.hour, minute: a.minute }));
  return bases.flatMap((b) => burst.map((m) => shiftSlot(b, m)));
}

function idPrefix(alarmId: string) {
  return `${PREFIX}${alarmId.toUpperCase()}:`;
}

export async function cancelFallbackAlarm(alarmId: string): Promise<void> {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all
      .filter((n) => n.identifier.startsWith(idPrefix(alarmId)))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

export async function scheduleFallbackAlarm(a: FallbackAlarmInput, fireInSeconds?: number): Promise<void> {
  await cancelFallbackAlarm(a.id);
  const content = {
    title: a.label || '필타임 알람',
    body: a.mission !== 'none' ? '눌러서 미션을 끝내야 알람이 멈춰요' : '알람 시간이에요',
    sound: 'default' as const,
    data: { kind: 'filltime-alarm', alarmId: a.id.toUpperCase(), mission: a.mission, level: a.level, label: a.label },
  };
  const T = Notifications.SchedulableTriggerInputTypes;

  if (fireInSeconds != null) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${idPrefix(a.id)}test`,
      content,
      trigger: { type: T.TIME_INTERVAL, seconds: Math.max(1, Math.round(fireInSeconds)) },
    });
    return;
  }

  const once = a.weekdays.length === 0;
  const slots = fallbackSlots(a);
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    let trigger: Notifications.NotificationTriggerInput;
    if (once) {
      // 한 번 — 다음에 오는 그 시각(지났으면 내일). 연달아 울림은 분만 더한다.
      const d = new Date();
      d.setHours(a.hour, a.minute, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
      d.setMinutes(d.getMinutes() + (i % 3));
      trigger = { type: T.DATE, date: d };
    } else if (s.weekday == null) {
      trigger = { type: T.DAILY, hour: s.hour, minute: s.minute };
    } else {
      trigger = { type: T.WEEKLY, weekday: s.weekday + 1, hour: s.hour, minute: s.minute };
    }
    await Notifications.scheduleNotificationAsync({ identifier: `${idPrefix(a.id)}${i}`, content, trigger });
  }
}

// OS 에 예약이 남아 있는 알람 id — 한 번 알람이 울리고 나면 빠진다
export async function listFallbackAlarmIds(): Promise<Set<string>> {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  const ids = new Set<string>();
  for (const n of all) {
    if (!n.identifier.startsWith(PREFIX)) continue;
    ids.add(n.identifier.slice(PREFIX.length).split(':')[0]);
  }
  return ids;
}

// ── 미션 대기(JS) ──

interface StoredPending extends FilltimePendingMission {
  expiresAt: number;
}

interface Handled {
  key: string | null; // 마지막으로 처리한 알림(id+시각) — 콜드스타트 응답을 두 번 처리하지 않게
  doneAlarmId: string | null;
  doneAt: number;
}

async function readHandled(): Promise<Handled> {
  try {
    const raw = await AsyncStorage.getItem(HANDLED_KEY);
    if (raw) return JSON.parse(raw) as Handled;
  } catch {
    // 무시
  }
  return { key: null, doneAlarmId: null, doneAt: 0 };
}

// firedAt: 알림이 울린 시각(ms), key: 알림 id+시각(같은 응답 중복 처리 방지)
export async function setFallbackPending(
  data: Record<string, unknown> | undefined,
  firedAt: number = Date.now(),
  key: string | null = null,
): Promise<boolean> {
  if (!data || data.kind !== 'filltime-alarm') return false;
  const mission = String(data.mission ?? 'none');
  if (mission === 'none') return false;
  const now = Date.now();
  if (now - firedAt > PENDING_TTL_MS) return false;
  const h = await readHandled();
  if (key && h.key === key) return false;
  const alarmId = String(data.alarmId ?? '');
  if (h.doneAlarmId === alarmId && firedAt - h.doneAt < QUIET_AFTER_DONE_MS) return false;
  if (key) await AsyncStorage.setItem(HANDLED_KEY, JSON.stringify({ ...h, key }));
  const p: StoredPending = {
    rootId: String(data.alarmId ?? ''),
    followUpId: `fallback-${now}`,
    mission,
    level: Number(data.level ?? 1),
    label: String(data.label ?? ''),
    createdAt: now,
    expiresAt: now + PENDING_TTL_MS,
  };
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify(p));
  return true;
}

export async function getFallbackPending(): Promise<FilltimePendingMission | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as StoredPending;
    if (Date.now() > p.expiresAt) {
      await AsyncStorage.removeItem(PENDING_KEY);
      return null;
    }
    return p;
  } catch {
    return null;
  }
}

// 미션 완료 — 대기를 지우고, 이번에 울린(트레이에 남은) 알람 알림을 치운다
export async function completeFallbackMission(): Promise<void> {
  const cur = await getFallbackPending();
  if (cur) {
    const h = await readHandled();
    await AsyncStorage.setItem(HANDLED_KEY, JSON.stringify({ ...h, doneAlarmId: cur.rootId, doneAt: Date.now() }));
  }
  await AsyncStorage.removeItem(PENDING_KEY);
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => n.request.identifier.startsWith(PREFIX))
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier)),
    );
  } catch {
    // 무시
  }
}

// 앱이 열릴 때 — 트레이에 최근 울린 미션 알람이 남아 있으면(알림을 안 누르고 앱을 연 경우) 미션을 띄운다
export async function pendingFromPresented(): Promise<boolean> {
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    const recent = presented
      .filter((n) => n.request.identifier.startsWith(PREFIX))
      .filter((n) => Date.now() - n.date < PENDING_TTL_MS)
      .sort((a, b) => b.date - a.date)[0];
    if (!recent) return false;
    return setFallbackPending(
      recent.request.content.data as Record<string, unknown>,
      recent.date,
      `${recent.request.identifier}@${recent.date}`,
    );
  } catch {
    return false;
  }
}

// 알림 응답(탭) — 콜드스타트 때 지난 응답이 다시 들어와도 한 번만 처리한다
export async function acceptFallbackResponse(r: Notifications.NotificationResponse | null): Promise<boolean> {
  if (!r) return false;
  const n = r.notification;
  return setFallbackPending(
    n.request.content.data as Record<string, unknown>,
    n.date,
    `${n.request.identifier}@${n.date}`,
  );
}
