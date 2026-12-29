import { Platform } from 'react-native';
import { FilltimeActivity } from '../../modules/filltime-activity';

// 필타임 Live Activity (잠금화면·다이내믹 아일랜드).
// 초 단위 표시는 위젯 확장이 OS 타이머로 직접 센다 → 여기서는 기준값(세션 시작·오늘 누적·목표)만 넘긴다.
// 네이티브 모듈이 없는 구빌드·Android·웹에서는 전부 조용히 no-op (OTA로 이 파일만 받아도 안전).

// 일일 목표 미설정 시 기본값 8시간
const DEFAULT_DAILY_GOAL_SECONDS = 8 * 3600;

function resolveGoalSeconds(dailyGoalSeconds?: number): number {
  return dailyGoalSeconds && dailyGoalSeconds > 0 ? dailyGoalSeconds : DEFAULT_DAILY_GOAL_SECONDS;
}

function nativeModule() {
  if (Platform.OS !== 'ios') return null;
  return FilltimeActivity;
}

let sessionStartMs: number | null = null;
// 뽀모도로 단계(없으면 null) — Live Activity 가 나중에 시작돼도 붙일 수 있게 들고 있는다
let phase: { label: string; endMs: number } | null = null;
// 마지막으로 보낸 기준값 — 같으면 update 를 생략한다(10초마다 불려도 실제 호출은 거의 없음)
let lastSentKey: string | null = null;

// 진행 중 세션의 '오늘 몫'을 세기 시작한 시각 = max(세션 시작, 오늘 0시)
function todayCountFromMs(startMs: number, now = new Date()): number {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  return Math.max(startMs, midnight.getTime());
}

/**
 * Live Activity 시작
 * @param startTime 세션 시작 시간
 * @param todayTotal 오늘 이미 끝난 세션 합계 (초, 진행 중 세션 제외)
 * @param dailyGoalSeconds 사용자 일일 목표 (초, 미지정 시 8시간)
 */
export async function startLiveActivity(
  startTime: Date,
  todayTotal: number,
  dailyGoalSeconds?: number,
): Promise<string | null> {
  const native = nativeModule();
  if (!native) return null;
  try {
    const startMs = startTime.getTime();
    const goal = resolveGoalSeconds(dailyGoalSeconds);
    const base = Math.max(0, Math.floor(todayTotal));
    const from = todayCountFromMs(startMs);
    const id = await native.start(startMs, base, from, goal);
    sessionStartMs = id ? startMs : null;
    lastSentKey = id ? `${base}|${from}|${goal}` : null;
    if (id && phase && native.setPhase) await native.setPhase(phase.label, phase.endMs);
    return id ?? null;
  } catch (error) {
    console.error('Failed to start Live Activity:', error);
    return null;
  }
}

/**
 * Live Activity 기준값 갱신 — 오늘 누적·목표가 바뀌었을 때만 실제로 네이티브를 부른다.
 * @param _elapsedSeconds (호환용, 사용 안 함 — 경과 시간은 OS가 센다)
 * @param todayTotal 오늘 이미 끝난 세션 합계 (초)
 * @param dailyGoalSeconds 사용자 일일 목표 (초)
 */
export async function updateLiveActivity(
  _elapsedSeconds: number,
  todayTotal: number,
  dailyGoalSeconds?: number,
  startTime?: Date,
): Promise<boolean> {
  const native = nativeModule();
  if (!native) return false;
  try {
    if (!native.isRunning()) return false;
    if (startTime) sessionStartMs = startTime.getTime();
    // 앱 재시작으로 시작 시각을 모르는 상태면 OS 가 들고 있는 기존 todayCountFrom 을 덮어쓰지 않는다
    if (sessionStartMs == null) return false;
    const goal = resolveGoalSeconds(dailyGoalSeconds);
    const base = Math.max(0, Math.floor(todayTotal));
    const from = todayCountFromMs(sessionStartMs);
    const key = `${base}|${from}|${goal}`;
    if (key === lastSentKey) return true;
    const ok = await native.update(base, from, goal);
    if (ok) lastSentKey = key;
    return ok;
  } catch (error) {
    console.error('Failed to update Live Activity:', error);
    return false;
  }
}

/**
 * 뽀모도로 단계 표시 — label 이 있으면 잠금화면 큰 타이머가 endMs 까지 거꾸로 센다.
 * null 이면 평소 '몰입 중' 표시. 활동이 아직 없으면 기억만 해 두고 시작할 때 붙인다.
 */
export async function setLiveActivityPhase(label: string | null, endMs: number | null): Promise<void> {
  phase = label && endMs ? { label, endMs } : null;
  const native = nativeModule();
  if (!native?.setPhase) return;
  try {
    if (!native.isRunning()) return;
    await native.setPhase(phase?.label ?? null, phase?.endMs ?? null);
  } catch (error) {
    console.error('Failed to set Live Activity phase:', error);
  }
}

/**
 * Live Activity 종료
 */
export async function endLiveActivity(): Promise<boolean> {
  const native = nativeModule();
  sessionStartMs = null;
  phase = null;
  lastSentKey = null;
  if (!native) return false;
  try {
    return await native.end();
  } catch (error) {
    console.error('Failed to end Live Activity:', error);
    return false;
  }
}

/**
 * Live Activity 실행 중인지 확인 (OS 상태 기준 — 앱 재시작 후에도 정확)
 */
export async function isLiveActivityRunning(): Promise<boolean> {
  const native = nativeModule();
  if (!native) return false;
  try {
    return native.isRunning();
  } catch {
    return false;
  }
}

/**
 * Live Activities 사용 가능 여부 (iOS 16.2+ 이고 설정에서 켜져 있음)
 */
export async function areLiveActivitiesEnabled(): Promise<boolean> {
  const native = nativeModule();
  if (!native) return false;
  try {
    return native.isSupported();
  } catch {
    return false;
  }
}
