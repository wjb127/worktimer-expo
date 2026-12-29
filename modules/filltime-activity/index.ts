import { requireOptionalNativeModule } from 'expo-modules-core';

// 필타임 Live Activity 네이티브 모듈.
// 이 모듈이 없는 구빌드·Android·웹에서는 null → 호출부가 조용히 no-op 처리한다(OTA 안전).
export interface FilltimeActivityNative {
  isSupported(): boolean;
  isRunning(): boolean;
  start(
    sessionStartMs: number,
    todayBaseSeconds: number,
    todayCountFromMs: number,
    goalSeconds: number,
  ): Promise<string | null>;
  update(todayBaseSeconds: number, todayCountFromMs: number, goalSeconds: number): Promise<boolean>;
  end(): Promise<boolean>;
  // 1.1.0+ 빌드에만 있다(구빌드는 undefined)
  setPhase?(label: string | null, endMs: number | null): Promise<boolean>;
}

export const FilltimeActivity = requireOptionalNativeModule<FilltimeActivityNative>('FilltimeActivity');

// 필타임 알람(AlarmKit, iOS 26+). 모듈이 없거나 iOS 26 미만이면 isSupported() 가 false.
export interface FilltimeAlarmScheduleOptions {
  id: string; // UUID
  hour: number;
  minute: number;
  weekdays: number[]; // 0=일 … 6=토, 비면 한 번
  label: string;
  mission: string; // none | math | typing | shake | photo
  level: number; // 1~3
  snoozeMinutes: number;
  fireInSeconds?: number; // 시험용
  sound?: string; // 알람음 id(ft_sunny 등). 구빌드는 무시하고 기본음
}

export interface FilltimePendingMission {
  rootId: string;
  followUpId: string;
  mission: string;
  level: number;
  label: string;
  createdAt: number;
}

export interface FilltimeAlarmNative {
  isSupported(): boolean;
  authorizationStatus(): 'authorized' | 'denied' | 'notDetermined' | 'unsupported';
  requestAuthorization(): Promise<'authorized' | 'denied' | 'notDetermined' | 'unsupported'>;
  schedule(opts: FilltimeAlarmScheduleOptions): Promise<string>;
  cancel(id: string): void;
  list(): { id: string; state: string }[];
  getPendingMission(): FilltimePendingMission | null;
  // rootId: 미션 화면이 보고 있는 알람 사슬(1.1.0 빌드부터)
  extendFollowUp(seconds: number, rootId?: string | null): Promise<void>;
  completeMission(rootId?: string | null): boolean;
  compareImages(a: string, b: string): Promise<number>; // 거리, 실패 -1
  // iOS 26+ 전용 — AlarmKit 카운트다운 타이머(잠금화면 카운트다운, 끝나면 알람처럼 울림)
  startTimer?(id: string, seconds: number, label: string): Promise<string>;
  // Android 전용 — Android 14+ 전체 화면 알람 허용 여부와 설정 열기
  canUseFullScreen?(): boolean;
  openFullScreenSettings?(): void;
}

export const FilltimeAlarm = requireOptionalNativeModule<FilltimeAlarmNative>('FilltimeAlarm');
