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

let refreshing: Promise<void> | null = null;
export function refreshAdFree(): Promise<void> {
  if (refreshing) return refreshing;
  refreshing = (async () => {
    try {
      if (current == null) {
        const cached = await AsyncStorage.getItem(CACHE_KEY).catch(() => null);
        if (cached != null && current == null) emit(cached === '1');
      }
      // 스토어 확인이 실패하면 캐시를 그대로 둔다(구매자에게 광고가 되살아나지 않게)
      const v = await hasAdFree();
      if (v != null) emit(v);
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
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
