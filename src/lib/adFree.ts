import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { hasAdFree } from './purchases';

// 광고 제거(1회 구매) 상태 — 앱 전체 배너가 같이 따라가게 모듈 단위로 들고 있는다.
// 기기에 마지막 값을 캐시해 둬서, 구매자에게 시작할 때 배너가 잠깐 번쩍이지 않게 한다.

const CACHE_KEY = 'filltime.adFree.v1';
let current: boolean | null = null;
const listeners = new Set<(v: boolean) => void>();

function emit(v: boolean) {
  current = v;
  listeners.forEach((l) => l(v));
  void AsyncStorage.setItem(CACHE_KEY, v ? '1' : '0').catch(() => {});
}

export function setAdFree(v: boolean) {
  emit(v);
}

// 차례로 돈다 — 계정 전환 직후 부른 확인이 이전 계정의 진행 중 확인에 묻히지 않게
let queue: Promise<void> = Promise.resolve();
export function refreshAdFree(): Promise<void> {
  queue = queue.then(async () => {
    if (current == null) {
      const cached = await AsyncStorage.getItem(CACHE_KEY).catch(() => null);
      if (cached != null && current == null) emit(cached === '1');
    }
    // 스토어 확인이 실패하면 캐시를 그대로 둔다(구매자에게 광고가 되살아나지 않게)
    const v = await hasAdFree().catch(() => null);
    if (v != null) emit(v);
    // 결제 키가 없는 빌드 등 확인할 길이 없고 캐시도 없으면 광고 대상으로 본다
    else if (current == null) emit(false);
  });
  return queue;
}

// null = 아직 모름(배너를 띄우지 않는다)
export function useAdFree(): boolean | null {
  const [v, setV] = useState<boolean | null>(current);
  useEffect(() => {
    listeners.add(setV);
    if (current == null) void refreshAdFree();
    else setV(current);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}
