import { useEffect, useState } from 'react';

// 알람 미션이 떠 있는지 — 미션은 앱 루트의 모달로 뜨는데, iOS 는 다른 모달이 이미 떠 있으면
// 새 모달을 못 띄운다. 그래서 미션 중에는 다른 모달(AppModal)을 잠깐 숨긴다(상태는 그대로).
let active = false;
const listeners = new Set<(v: boolean) => void>();

export function setMissionActive(v: boolean) {
  if (active === v) return;
  active = v;
  listeners.forEach((l) => l(v));
}

export function useMissionActive(): boolean {
  const [v, setV] = useState(active);
  useEffect(() => {
    listeners.add(setV);
    setV(active);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return v;
}
