import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { resolveAlarmSound } from './alarmSounds';
import type { FilltimePendingMission } from '../../modules/filltime-activity';

// iOS 26 미만(AlarmKit 없음) 대체 알람 — 로컬 알림으로 울린다.
// 한계: 무음 모드에서는 소리가 안 나고, 소리는 기본 알림음 한 번(최대 30초)뿐이다.
// 그래서 미션 알람은 1분 간격으로 3번 연달아 울리게 해 둔다.
// 알림을 누르면 앱이 열리고 미션 화면이 뜬다(미션 대기는 JS 저장소에 둔다).

const PREFIX = 'ftalarm:';

// expo-notifications 의 알림 date 는 iOS 에선 초, Android 에선 ms 다 → ms 로 맞춘다
export function notificationMs(d: number): number {
  return d < 1e12 ? d * 1000 : d;
}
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
  sound?: string; // 알람음 id — 번들의 <id>.caf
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

// 한 알람의 '기본' 슬롯(정시 한 번) — 반복 예약. iOS 는 예약 알림이 64개까지라 매일이면 요일별로 쪼개지 않는다.
// 미션 알람의 +1·+2분 연달아 울림은 반복 예약이 아니라 다가오는 회차만 날짜 예약한다(BURST_*).
// → 미션을 끝내면 그 회차의 남은 울림을 취소할 수 있고, 슬롯도 덜 쓴다.
export function fallbackSlots(a: FallbackAlarmInput): FallbackSlot[] {
  const days = [...new Set(a.weekdays)].sort();
  return days.length === 0 || days.length === 7
    ? [{ weekday: null, hour: a.hour, minute: a.minute }]
    : days.map((d) => ({ weekday: d, hour: a.hour, minute: a.minute }));
}

export const BURST_MINUTES = [1, 2];
// 연달아 울림을 미리 깔아 둘 회차 수(앱을 열 때마다 다시 채운다)
const BURST_OCCURRENCES = 2;
// 울리기 시작한 회차는 이 시간 동안 '진행 중'으로 보고 연달아 울림을 유지한다
const IN_PROGRESS_MS = 3 * 60_000;

// 반복 알람의 다가오는 정시(ms) — now-3분 이후, 최대 count 개
export function nextOccurrences(a: FallbackAlarmInput, now: number, count: number): number[] {
  const days = new Set(a.weekdays);
  const out: number[] = [];
  const d = new Date(now);
  d.setHours(a.hour, a.minute, 0, 0);
  d.setDate(d.getDate() - 1);
  for (let i = 0; i < 10 && out.length < count; i++) {
    const t = d.getTime();
    if (t > now - IN_PROGRESS_MS && (days.size === 0 || days.size === 7 || days.has(d.getDay()))) out.push(t);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

function idPrefix(alarmId: string) {
  return `${PREFIX}${alarmId.toUpperCase()}:`;
}

function burstId(alarmId: string, baseMs: number, k: number) {
  return `${idPrefix(alarmId)}b${baseMs}:${k}`;
}

// 'ftalarm:ID:b<base>:<k>' → base(ms). 연달아 울림이 아니면 null
function burstBase(identifier: string): number | null {
  const m = /:b(\d+):\d+$/.exec(identifier);
  return m ? Number(m[1]) : null;
}

export async function cancelFallbackAlarm(alarmId: string): Promise<void> {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all
      .filter((n) => n.identifier.startsWith(idPrefix(alarmId)))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

// iOS 26 으로 올라가 AlarmKit 를 쓰게 되면 남은 대체 알림을 전부 지운다(두 번 울림 방지)
export async function cancelAllFallbackAlarms(): Promise<void> {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  await Promise.all(
    all
      .filter((n) => n.identifier.startsWith(PREFIX))
      .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
  );
}

function contentFor(a: FallbackAlarmInput) {
  return {
    title: a.label || '필타임 알람',
    body: a.mission !== 'none' ? '눌러서 미션을 끝내야 알람이 멈춰요' : '알람 시간이에요',
    sound: `${resolveAlarmSound(a.sound)}.caf`,
    data: { kind: 'filltime-alarm', alarmId: a.id.toUpperCase(), mission: a.mission, level: a.level, label: a.label },
  };
}

// 업무 중 반복 알림(notifications.ts 의 'interval-work-')보다 알람이 먼저다 —
// iOS 는 가까운 64개만 남기므로, 넘치면 가장 먼 업무 알림부터 지운다.
const IOS_LIMIT = 64;
const INTERVAL_PREFIX = 'interval-work-';
async function keepWithinIosLimit(): Promise<void> {
  const all = await Notifications.getAllScheduledNotificationsAsync();
  let over = all.length - IOS_LIMIT;
  if (over <= 0) return;
  const work = all
    .filter((n) => n.identifier.startsWith(INTERVAL_PREFIX))
    .sort((x, y) => Number(y.identifier.slice(INTERVAL_PREFIX.length)) - Number(x.identifier.slice(INTERVAL_PREFIX.length)));
  for (const n of work) {
    if (over <= 0) break;
    await Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
    over--;
  }
}

// 연달아 울림을 다가오는 회차만큼 채운다 — 미션을 이미 끝낸 회차, 지난 시각은 빼고.
// 앱을 열 때마다(reconcile) 불러서 다음 회차를 깔아 둔다.
export async function refillFallbackBursts(a: FallbackAlarmInput, now: number = Date.now()): Promise<void> {
  if (a.mission === 'none' || a.weekdays.length === 0) return; // 한 번 알람은 저장할 때 다 깔았다
  const h = await readHandled();
  const ID = a.id.toUpperCase();
  const bases = nextOccurrences(a, now, BURST_OCCURRENCES).filter(
    (b) => !((h.done?.[ID] ?? 0) >= b),
  );
  const want = new Map<string, number>();
  for (const b of bases) for (const k of BURST_MINUTES) want.set(burstId(a.id, b, k), b + k * 60_000);

  const all = await Notifications.getAllScheduledNotificationsAsync();
  const have = new Set<string>();
  for (const n of all) {
    if (!n.identifier.startsWith(idPrefix(a.id)) || burstBase(n.identifier) == null) continue;
    if (want.has(n.identifier)) have.add(n.identifier);
    else await Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {});
  }
  const T = Notifications.SchedulableTriggerInputTypes;
  for (const [id, at] of want) {
    if (have.has(id) || at <= now) continue;
    await Notifications.scheduleNotificationAsync({ identifier: id, content: contentFor(a), trigger: { type: T.DATE, date: new Date(at) } });
  }
  await keepWithinIosLimit().catch(() => {});
}

export async function scheduleFallbackAlarm(a: FallbackAlarmInput, fireInSeconds?: number): Promise<void> {
  await cancelFallbackAlarm(a.id);
  const content = contentFor(a);
  const T = Notifications.SchedulableTriggerInputTypes;

  if (fireInSeconds != null) {
    await Notifications.scheduleNotificationAsync({
      identifier: `${idPrefix(a.id)}test`,
      content,
      trigger: { type: T.TIME_INTERVAL, seconds: Math.max(1, Math.round(fireInSeconds)) },
    });
    return;
  }

  // 중간에 실패하면 이미 건 것도 지운다 — 목록에 없는 알람이 울리면 끌 방법이 없다
  try {
    if (a.weekdays.length === 0) {
      // 한 번 — 다음에 오는 그 시각(지났으면 내일). 미션이면 연달아 울림도 같이 날짜 예약.
      const d = new Date();
      d.setHours(a.hour, a.minute, 0, 0);
      if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
      const base = d.getTime();
      await Notifications.scheduleNotificationAsync({ identifier: `${idPrefix(a.id)}0`, content, trigger: { type: T.DATE, date: new Date(base) } });
      if (a.mission !== 'none') {
        for (const k of BURST_MINUTES) {
          await Notifications.scheduleNotificationAsync({
            identifier: burstId(a.id, base, k),
            content,
            trigger: { type: T.DATE, date: new Date(base + k * 60_000) },
          });
        }
      }
    } else {
      const slots = fallbackSlots(a);
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i];
        const trigger: Notifications.NotificationTriggerInput =
          s.weekday == null
            ? { type: T.DAILY, hour: s.hour, minute: s.minute }
            : { type: T.WEEKLY, weekday: s.weekday + 1, hour: s.hour, minute: s.minute };
        await Notifications.scheduleNotificationAsync({ identifier: `${idPrefix(a.id)}${i}`, content, trigger });
      }
      await refillFallbackBursts(a);
    }
  } catch (e) {
    await cancelFallbackAlarm(a.id).catch(() => {});
    throw e;
  }
  await keepWithinIosLimit().catch(() => {});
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
  done: Record<string, number>; // 알람 id → 미션을 끝낸 시각(알람마다 따로 — 다른 알람 완료가 덮어쓰지 않게)
}

async function readHandled(): Promise<Handled> {
  try {
    const raw = await AsyncStorage.getItem(HANDLED_KEY);
    if (raw) {
      const o = JSON.parse(raw) as Handled & { doneAlarmId?: string | null; doneAt?: number };
      const done = o.done ?? (o.doneAlarmId ? { [o.doneAlarmId]: o.doneAt ?? 0 } : {});
      return { key: o.key ?? null, done };
    }
  } catch {
    // 무시
  }
  return { key: null, done: {} };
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
  if (firedAt - (h.done[alarmId] ?? 0) < QUIET_AFTER_DONE_MS) return false;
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
    // 하루 넘은 기록은 버린다(쌓이지 않게)
    const done = Object.fromEntries(Object.entries(h.done).filter(([, t]) => Date.now() - t < 86_400_000));
    done[cur.rootId.toUpperCase()] = Date.now();
    await AsyncStorage.setItem(HANDLED_KEY, JSON.stringify({ key: h.key, done }));
    // 이번 회차(이미 울리기 시작한 것)의 +1·+2분 울림을 취소한다 — 미션을 끝냈으면 더 울리면 안 된다
    try {
      const now = Date.now();
      const all = await Notifications.getAllScheduledNotificationsAsync();
      await Promise.all(
        all
          .filter((n) => n.identifier.startsWith(idPrefix(cur.rootId)))
          .filter((n) => {
            const b = burstBase(n.identifier);
            return b != null && b <= now;
          })
          .map((n) => Notifications.cancelScheduledNotificationAsync(n.identifier).catch(() => {})),
      );
    } catch {
      // 무시
    }
  }
  await AsyncStorage.removeItem(PENDING_KEY);
  try {
    const targetPrefix = cur ? idPrefix(cur.rootId) : PREFIX;
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => n.request.identifier.startsWith(targetPrefix))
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
      .filter((n) => Date.now() - notificationMs(n.date) < PENDING_TTL_MS)
      .sort((a, b) => notificationMs(b.date) - notificationMs(a.date))[0];
    if (!recent) return false;
    return setFallbackPending(
      recent.request.content.data as Record<string, unknown>,
      notificationMs(recent.date),
      `${recent.request.identifier}@${notificationMs(recent.date)}`,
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
    notificationMs(n.date),
    `${n.request.identifier}@${notificationMs(n.date)}`,
  );
}
