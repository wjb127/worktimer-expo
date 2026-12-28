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
}

export const FilltimeActivity = requireOptionalNativeModule<FilltimeActivityNative>('FilltimeActivity');
