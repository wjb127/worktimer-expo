import * as LiveActivity from 'expo-live-activity';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const STORAGE_ACTIVITY_ID = '@liveActivity/currentId';
const STORAGE_START_TIME = '@liveActivity/startTime';

let currentActivityId: string | null = null;
let sessionStartTime: Date | null = null;
let hydrated = false;

async function hydrateState(): Promise<void> {
  if (hydrated) return;
  hydrated = true;
  try {
    const [savedId, savedStart] = await Promise.all([
      AsyncStorage.getItem(STORAGE_ACTIVITY_ID),
      AsyncStorage.getItem(STORAGE_START_TIME),
    ]);
    if (!currentActivityId && savedId) {
      currentActivityId = savedId;
    }
    if (!sessionStartTime && savedStart) {
      const parsed = new Date(savedStart);
      if (Number.isFinite(parsed.getTime())) {
        sessionStartTime = parsed;
      }
    }
  } catch {
    // 스토리지 조회 실패는 무시 (메모리 상태 그대로 사용)
  }
}

async function persistState(id: string | null, start: Date | null): Promise<void> {
  try {
    if (id) {
      await AsyncStorage.setItem(STORAGE_ACTIVITY_ID, id);
    } else {
      await AsyncStorage.removeItem(STORAGE_ACTIVITY_ID);
    }
    if (start) {
      await AsyncStorage.setItem(STORAGE_START_TIME, start.toISOString());
    } else {
      await AsyncStorage.removeItem(STORAGE_START_TIME);
    }
  } catch {
    // 무시
  }
}

const formatTime = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

const formatStartTime = (date: Date): string => {
  const hours = date.getHours();
  const mins = date.getMinutes();
  return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
};

// 일일 목표 미설정 시 기본값 8시간 (기존 15시간 하드코딩 제거)
const DEFAULT_DAILY_GOAL_SECONDS = 8 * 3600;
const LIVE_ACTIVITY_IMAGE_NAME = 'filltime-mark';
const LIVE_ACTIVITY_ISLAND_IMAGE_NAME = 'filltime-mark-island';

function resolveGoalSeconds(dailyGoalSeconds?: number): number {
  return dailyGoalSeconds && dailyGoalSeconds > 0
    ? dailyGoalSeconds
    : DEFAULT_DAILY_GOAL_SECONDS;
}

type BrandedLiveActivityState = Omit<
  LiveActivity.LiveActivityState,
  'imageName' | 'dynamicIslandImageName'
>;

// 업데이트 상태가 전체 교체돼도 브랜드 마크가 사라지지 않게 항상 함께 전달한다.
const withBrandImages = (
  state: BrandedLiveActivityState
): LiveActivity.LiveActivityState => ({
  ...state,
  imageName: LIVE_ACTIVITY_IMAGE_NAME,
  dynamicIslandImageName: LIVE_ACTIVITY_ISLAND_IMAGE_NAME,
});

/**
 * Live Activity 시작
 * @param startTime 세션 시작 시간
 * @param todayTotal 오늘 총 업무 시간 (초)
 * @param dailyGoalSeconds 사용자 일일 목표 (초, 미지정 시 8시간)
 */
export async function startLiveActivity(
  startTime: Date,
  todayTotal: number,
  dailyGoalSeconds?: number,
): Promise<string | null> {
  if (Platform.OS !== 'ios') return null;

  try {
    await hydrateState();
    // 이미 남아있는 고아 Activity가 있으면 먼저 종료해 중복 생성을 방지
    if (currentActivityId) {
      try {
        LiveActivity.stopActivity(
          currentActivityId,
          withBrandImages({ title: '업무 종료', subtitle: '수고하셨습니다' }),
        );
      } catch {
        // 이미 OS에서 정리된 경우 무시
      }
      currentActivityId = null;
    }

    sessionStartTime = startTime;
    const goal = resolveGoalSeconds(dailyGoalSeconds);
    const progress = Math.min(Math.max(todayTotal, 0) / goal, 1);

    const state = withBrandImages({
      title: `${formatStartTime(startTime)} 시작`,
      subtitle: `현재 세션: ${formatTime(0)}`,
      progressBar: {
        progress: progress,
      },
    });

    const config: LiveActivity.LiveActivityConfig = {
      backgroundColor: '#1C1C1E',
      titleColor: '#FFFFFF',
      subtitleColor: '#8E8E93',
      progressViewTint: '#34C759',
      timerType: 'digital' as const,
      imagePosition: 'left',
      imageAlign: 'center',
      imageSize: { width: 36, height: 36 },
      contentFit: 'contain',
    };

    const activityId = LiveActivity.startActivity(state, config);
    currentActivityId = activityId ?? null;
    await persistState(currentActivityId, currentActivityId ? startTime : null);
    console.log('Live Activity started:', activityId);
    return activityId ?? null;
  } catch (error) {
    console.error('Failed to start Live Activity:', error);
    return null;
  }
}

/**
 * Live Activity 업데이트
 * @param elapsedSeconds 경과 시간 (초)
 * @param todayTotal 오늘 총 업무 시간 (초)
 * @param dailyGoalSeconds 사용자 일일 목표 (초, 미지정 시 8시간)
 */
export async function updateLiveActivity(
  elapsedSeconds: number,
  todayTotal: number,
  dailyGoalSeconds?: number,
): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  await hydrateState();
  if (!currentActivityId) return false;

  try {
    const totalSeconds = todayTotal + elapsedSeconds;
    const goal = resolveGoalSeconds(dailyGoalSeconds);
    const progress = Math.min(Math.max(totalSeconds, 0) / goal, 1);
    const startTimeStr = sessionStartTime ? formatStartTime(sessionStartTime) : '--:--';

    const state = withBrandImages({
      title: `${startTimeStr} 시작`,
      subtitle: `현재 세션: ${formatTime(elapsedSeconds)}`,
      progressBar: {
        progress: progress,
      },
    });

    LiveActivity.updateActivity(currentActivityId, state);
    return true;
  } catch (error) {
    console.error('Failed to update Live Activity:', error);
    return false;
  }
}

/**
 * Live Activity 종료
 */
export async function endLiveActivity(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  await hydrateState();
  if (!currentActivityId) return false;

  try {
    const finalState = withBrandImages({
      title: '업무 종료',
      subtitle: '수고하셨습니다',
    });
    LiveActivity.stopActivity(currentActivityId, finalState);
    console.log('Live Activity ended:', currentActivityId);
    currentActivityId = null;
    sessionStartTime = null;
    await persistState(null, null);
    return true;
  } catch (error) {
    console.error('Failed to end Live Activity:', error);
    currentActivityId = null;
    sessionStartTime = null;
    await persistState(null, null);
    return false;
  }
}

/**
 * Live Activity 실행 중인지 확인
 */
export async function isLiveActivityRunning(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  await hydrateState();
  return currentActivityId !== null;
}

/**
 * Live Activities 활성화 여부 확인
 */
export async function areLiveActivitiesEnabled(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  // expo-live-activity는 iOS 16.2+ 에서 자동으로 활성화 체크
  return true;
}
