export function elapsedSecondsSince(
  startedAt: string,
  nowMs: number = Date.now(),
): number {
  const startedMs = new Date(startedAt).getTime();
  if (!Number.isFinite(startedMs)) return 0;
  return Math.max(0, Math.floor((nowMs - startedMs) / 1000));
}

/**
 * 진행 중 세션이 '오늘(로컬 자정 00:00 이후)'에 기여한 경과 초만 계산한다.
 * 어제 밤 시작해 자정을 넘긴 세션의 어제 몫이 오늘 총 업무 시간에 중복 합산되는 것을 방지.
 */
export function elapsedSecondsToday(
  startedAt: string,
  nowMs: number = Date.now(),
): number {
  const startedMs = new Date(startedAt).getTime();
  if (!Number.isFinite(startedMs)) return 0;
  const now = new Date(nowMs);
  const startOfTodayMs = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    0,
    0,
    0,
    0,
  ).getTime();
  const effectiveStartMs = Math.max(startedMs, startOfTodayMs);
  return Math.max(0, Math.floor((nowMs - effectiveStartMs) / 1000));
}
