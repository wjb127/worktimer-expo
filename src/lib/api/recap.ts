import { apiJson } from './client';

export type RecapRange = 'day' | 'week' | 'month';

export interface RecapHighlight {
  key: string;
  label: string;
  value: string;
}

export interface RecapResponse {
  range: RecapRange;
  offset: number;
  label: string;
  from: string;
  to: string;
  empty: boolean;
  totalSeconds: number;
  sessionCount: number;
  activeDays: number;
  deltaSeconds: number;
  comparable: boolean;
  highlights: RecapHighlight[];
  headline: string;
  lines: string[];
  pushBody: string;
}

export interface RecapDeepLinkParams {
  range: RecapRange;
  offset: number;
}

const VALID_RANGES: ReadonlySet<string> = new Set(['day', 'week', 'month']);

/**
 * 푸시 알림 data에서 리캡 딥링크 파라미터를 안전하게 추출한다.
 * data.type !== 'recap'이면 null.
 * 파라미터가 유실/오염돼도 서버 규약에 맞춰 안전한 기본값(week, offset=1)으로 흡수.
 */
export function parseRecapDeepLink(
  data: unknown,
): RecapDeepLinkParams | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  if (record.type !== 'recap') return null;
  const rawRange = typeof record.range === 'string' ? record.range : 'week';
  const range: RecapRange = VALID_RANGES.has(rawRange)
    ? (rawRange as RecapRange)
    : 'week';
  const rawOffset = Number(record.offset);
  const offset =
    Number.isInteger(rawOffset) && rawOffset >= 0 ? rawOffset : 1;
  return { range, offset };
}

export const apiGetRecap = (
  range: RecapRange = 'week',
  offset: number = 1,
): Promise<RecapResponse> =>
  apiJson<RecapResponse>(
    `/worktimer/recap?range=${encodeURIComponent(range)}&offset=${offset}`,
  );
