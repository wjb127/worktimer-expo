import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { FilltimeAlarm } from '../../modules/filltime-activity';
import { deleteReferencePhoto } from './alarmPhotos';
import { DEFAULT_ALARM_SOUND, resolveAlarmSound } from './alarmSounds';
import {
  cancelAllFallbackAlarms,
  cancelFallbackAlarm,
  listFallbackAlarmIds,
  refillFallbackBursts,
  scheduleFallbackAlarm,
} from './alarmFallback';

// 필타임 알람 — 목록은 기기(AsyncStorage)가 원본, 실제로 울리는 건 OS(iOS AlarmKit · Android AlarmManager).
// 서버에는 올리지 않는다(알람은 기기마다 다르게 쓰는 게 자연스럽고, 오프라인에서도 확실히 울려야 한다).

export type MissionType = 'none' | 'math' | 'typing' | 'shake' | 'photo';

export interface AlarmItem {
  id: string; // UUID (OS 알람 id 와 같다)
  hour: number;
  minute: number;
  weekdays: number[]; // 0=일 … 6=토, 비면 한 번
  label: string;
  mission: MissionType;
  level: 1 | 2 | 3;
  snoozeMinutes: number;
  enabled: boolean;
  sound?: string; // 알람음 id(src/lib/alarmSounds.ts). 없으면 기본음
}

export const MISSION_LABEL: Record<MissionType, string> = {
  none: '미션 없음',
  math: '수학 문제',
  typing: '따라 쓰기',
  shake: '흔들기',
  photo: '사진 찍기',
};

export const AVAILABLE_MISSIONS: MissionType[] = ['none', 'math', 'typing', 'shake', 'photo'];

export const WEEKDAY_SHORT = ['일', '월', '화', '수', '목', '금', '토'];

const STORAGE_KEY = 'filltime.alarms.v1';

// supported: OS 알람(iOS AlarmKit · Android 알람 모듈) / fallback: iOS 26 미만 — 로컬 알림으로 대체
export type AlarmSupport = 'supported' | 'fallback' | 'not-yet';

export function alarmSupport(): AlarmSupport {
  if (Platform.OS === 'ios') return FilltimeAlarm?.isSupported() ? 'supported' : 'fallback';
  if (Platform.OS === 'android') return FilltimeAlarm ? 'supported' : 'not-yet';
  return 'not-yet'; // 웹
}

export function uuid(): string {
  // RFC4122 v4 — crypto.randomUUID 가 없는 Hermes 대비
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16).toUpperCase();
  });
}

export function newAlarm(): AlarmItem {
  return {
    id: uuid(),
    hour: 7,
    minute: 0,
    weekdays: [1, 2, 3, 4, 5],
    label: '',
    mission: 'math',
    level: 1,
    snoozeMinutes: 5,
    enabled: true,
    sound: DEFAULT_ALARM_SOUND,
  };
}

export function sortAlarms(list: AlarmItem[]): AlarmItem[] {
  return [...list].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
}

export function formatTime(a: Pick<AlarmItem, 'hour' | 'minute'>): string {
  return `${String(a.hour).padStart(2, '0')}:${String(a.minute).padStart(2, '0')}`;
}

export function describeRepeat(weekdays: number[]): string {
  const d = [...new Set(weekdays)].sort();
  if (d.length === 0) return '한 번';
  if (d.length === 7) return '매일';
  if (d.join() === '1,2,3,4,5') return '평일';
  if (d.join() === '0,6') return '주말';
  return d.map((i) => WEEKDAY_SHORT[i]).join(' ');
}

// 다음에 울릴 시각 (지금 기준)
export function nextFireDate(a: AlarmItem, now: Date = new Date()): Date | null {
  for (let add = 0; add <= 7; add++) {
    const d = new Date(now);
    d.setDate(now.getDate() + add);
    d.setHours(a.hour, a.minute, 0, 0);
    if (d <= now) continue;
    if (a.weekdays.length === 0 || a.weekdays.includes(d.getDay())) return d;
  }
  return null;
}

// "7시간 12분 뒤에 울려요"
export function describeUntil(a: AlarmItem, now: Date = new Date()): string {
  const next = nextFireDate(a, now);
  if (!next) return '';
  const mins = Math.max(1, Math.round((next.getTime() - now.getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m}분 뒤에 울려요`;
  if (m === 0) return `${h}시간 뒤에 울려요`;
  return `${h}시간 ${m}분 뒤에 울려요`;
}

export async function loadAlarms(): Promise<AlarmItem[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? sortAlarms(parsed) : [];
  } catch {
    return [];
  }
}

async function persist(list: AlarmItem[]): Promise<void> {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(list));
}

async function applyToOS(a: AlarmItem): Promise<void> {
  if (alarmSupport() === 'fallback') {
    if (a.enabled) await scheduleFallbackAlarm(a);
    else await cancelFallbackAlarm(a.id);
    return;
  }
  if (!FilltimeAlarm || alarmSupport() !== 'supported') {
    // 울릴 수 없는 알람을 켜진 채 저장하지 않는다
    if (a.enabled) throw new Error('이 기기에서는 아직 알람을 쓸 수 없어요');
    return;
  }
  if (Platform.OS === 'ios') await cancelFallbackAlarm(a.id).catch(() => {});
  if (!a.enabled) {
    FilltimeAlarm.cancel(a.id);
    return;
  }
  await FilltimeAlarm.schedule({
    id: a.id,
    hour: a.hour,
    minute: a.minute,
    weekdays: a.weekdays,
    label: a.label,
    mission: a.mission,
    level: a.level,
    snoozeMinutes: a.snoozeMinutes,
    sound: resolveAlarmSound(a.sound),
  });
}

// 저장 + OS 예약. OS 예약이 실패하면 저장도 하지 않는다(울리지 않는 알람을 켜진 것처럼 보이지 않게).
// 저장·삭제는 차례로 돌고, 넘겨받은 목록이 아니라 저장소의 최신 목록을 고친다
// (빠르게 두 번 토글하면 화면의 옛 목록으로 앞의 변경을 덮어쓰던 문제).
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => {});
  return run;
}

export function saveAlarm(_list: AlarmItem[], a: AlarmItem): Promise<AlarmItem[]> {
  return serial(async () => {
    await applyToOS(a);
    const latest = await loadAlarms();
    const next = sortAlarms([...latest.filter((x) => x.id !== a.id), a]);
    await persist(next);
    return next;
  });
}

export function deleteAlarm(_list: AlarmItem[], id: string): Promise<AlarmItem[]> {
  return serial(async () => {
    FilltimeAlarm?.cancel(id);
    // iOS 는 지원 여부와 상관없이 대체 알림도 지운다(예전 iOS 에서 만든 알람이 남아 있을 수 있다)
    if (Platform.OS === 'ios') await cancelFallbackAlarm(id).catch(() => {});
    deleteReferencePhoto(id);
    const next = (await loadAlarms()).filter((x) => x.id !== id);
    await persist(next);
    return next;
  });
}

// 앱 시작 시 — 켜져 있는데 OS 에 없는 알람(재설치·한 번 알람이 울린 뒤 등)을 맞춘다.
// 한 번 알람이 이미 울려서 OS 에서 사라졌으면 꺼짐으로 바꾼다.
export function reconcileAlarms(_list: AlarmItem[]): Promise<AlarmItem[]> {
  return serial(async () => reconcileNow(await loadAlarms()));
}

async function reconcileNow(list: AlarmItem[]): Promise<AlarmItem[]> {
  const support = alarmSupport();
  if (support === 'not-yet' || (support === 'supported' && !FilltimeAlarm)) return list;
  // iOS 26 으로 올라간 뒤 — 예전 대체 알림이 남아 있으면 AlarmKit 와 두 번 울린다
  if (support === 'supported' && Platform.OS === 'ios') await cancelAllFallbackAlarms().catch(() => {});
  const inOS =
    support === 'fallback'
      ? await listFallbackAlarmIds().catch(() => new Set<string>())
      : new Set(FilltimeAlarm!.list().map((x) => x.id.toUpperCase()));
  let changed = false;
  const next: AlarmItem[] = [];
  for (const a of list) {
    if (!a.enabled || inOS.has(a.id.toUpperCase())) {
      // 대체 알람은 다음 회차의 연달아 울림(+1·+2분)을 앱을 열 때마다 채운다
      if (a.enabled && support === 'fallback') await refillFallbackBursts(a).catch(() => {});
      next.push(a);
      continue;
    }
    if (a.weekdays.length === 0) {
      next.push({ ...a, enabled: false });
      changed = true;
      continue;
    }
    try {
      await applyToOS(a);
    } catch {
      // 다음 실행 때 다시 시도
    }
    next.push(a);
  }
  if (changed) await persist(next);
  return next;
}

export async function requestAlarmPermission(): Promise<boolean> {
  if (alarmSupport() === 'fallback') return requestNotificationPermission();
  if (!FilltimeAlarm || alarmSupport() !== 'supported') return false;
  if (Platform.OS === 'android') return requestAndroidAlarmPermission();
  const cur = FilltimeAlarm.authorizationStatus();
  if (cur === 'authorized') return true;
  if (cur === 'denied') return false;
  return (await FilltimeAlarm.requestAuthorization()) === 'authorized';
}

async function requestNotificationPermission(): Promise<boolean> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Notifications = require('expo-notifications') as typeof import('expo-notifications');
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

// Android — 알림 권한(13+)을 먼저 묻고, 정확한 알람이 막혀 있으면 설정 화면으로 보낸다.
// USE_EXACT_ALARM 을 쓰므로 13+ 에서는 정확한 알람이 기본 허용이다.
async function requestAndroidAlarmPermission(): Promise<boolean> {
  if (!FilltimeAlarm) return false;
  if (FilltimeAlarm.authorizationStatus() === 'authorized') return true;
  try {
    // 지연 로드 — 테스트 환경에서 네이티브 모듈을 끌어오지 않게
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    await Notifications.requestPermissionsAsync();
  } catch {
    // 알림 권한 요청 실패 — 아래 상태로 판정
  }
  return (await FilltimeAlarm.requestAuthorization()) === 'authorized';
}

// Android 14+ — 잠금화면 위에 알람 화면을 띄우는 권한. 꺼져 있어도 소리·알림으로는 울린다.
export function needsFullScreenPermission(): boolean {
  return Platform.OS === 'android' && FilltimeAlarm?.canUseFullScreen?.() === false;
}

export function openFullScreenSettings(): void {
  FilltimeAlarm?.openFullScreenSettings?.();
}

// 시험용 — 지금부터 N초 뒤 한 번 울린다 (설정 > 알람 시험)
export async function scheduleTestAlarm(seconds: number, mission: MissionType): Promise<void> {
  if (alarmSupport() === 'fallback') {
    await scheduleFallbackAlarm(
      { id: uuid(), hour: 0, minute: 0, weekdays: [], label: '필타임 알람 시험', mission, level: 1, sound: DEFAULT_ALARM_SOUND },
      seconds,
    );
    return;
  }
  if (!FilltimeAlarm || alarmSupport() !== 'supported') throw new Error('unsupported');
  await FilltimeAlarm.schedule({
    id: uuid(),
    hour: 0,
    minute: 0,
    weekdays: [],
    label: '필타임 알람 시험',
    mission,
    level: 1,
    snoozeMinutes: 1,
    fireInSeconds: seconds,
    sound: DEFAULT_ALARM_SOUND,
  });
}
