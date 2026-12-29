const store: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => store[k] ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    store[k] = v;
  }),
  removeItem: jest.fn(async (k: string) => {
    delete store[k];
  }),
}));
// 예약 알림을 메모리로 흉내 낸다
const scheduled = new Map<string, unknown>();
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date', DAILY: 'daily', WEEKLY: 'weekly', TIME_INTERVAL: 'timeInterval' },
  getAllScheduledNotificationsAsync: jest.fn(async () => [...scheduled.keys()].map((identifier) => ({ identifier }))),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
    scheduled.delete(id);
  }),
  scheduleNotificationAsync: jest.fn(async (r: { identifier: string; trigger: unknown }) => {
    scheduled.set(r.identifier, r.trigger);
    return r.identifier;
  }),
  getPresentedNotificationsAsync: jest.fn(async () => []),
  dismissNotificationAsync: jest.fn(),
}));

import {
  completeFallbackMission,
  fallbackSlots,
  nextOccurrences,
  notificationMs,
  scheduleFallbackAlarm,
  refillFallbackBursts,
  setFallbackPending,
  shiftSlot,
} from './alarmFallback';

const base = { id: 'a', hour: 7, minute: 0, label: '', level: 1 };

beforeEach(() => {
  scheduled.clear();
  for (const k of Object.keys(store)) delete store[k];
});

describe('iOS 26 미만 대체 알람 슬롯', () => {
  it('기본 슬롯은 요일마다 한 번(연달아 울림은 따로)', () => {
    expect(fallbackSlots({ ...base, weekdays: [1], mission: 'math' })).toEqual([{ weekday: 1, hour: 7, minute: 0 }]);
    expect(fallbackSlots({ ...base, weekdays: [1, 3], mission: 'none' })).toHaveLength(2);
  });

  it('매일·한 번은 요일로 쪼개지 않는다(예약 64개 한도 절약)', () => {
    expect(fallbackSlots({ ...base, weekdays: [0, 1, 2, 3, 4, 5, 6], mission: 'math' })).toHaveLength(1);
    expect(fallbackSlots({ ...base, weekdays: [], mission: 'none' })[0].weekday).toBeNull();
  });

  it('자정을 넘기면 요일도 하루 민다(토 23:59 +2분 → 일 00:01)', () => {
    expect(shiftSlot({ weekday: 6, hour: 23, minute: 59 }, 2)).toEqual({ weekday: 0, hour: 0, minute: 1 });
    expect(shiftSlot({ weekday: null, hour: 23, minute: 59 }, 1)).toEqual({ weekday: null, hour: 0, minute: 0 });
  });

  it('다가오는 회차 — 울리기 시작한 지 3분 안이면 진행 중으로 포함', () => {
    const now = new Date(2026, 11, 28, 7, 1, 0).getTime(); // 월 07:01
    const occ = nextOccurrences({ ...base, weekdays: [1, 3], mission: 'math' }, now, 2);
    expect(occ.map((t) => new Date(t).getDate())).toEqual([28, 30]); // 오늘(월) 07:00, 수
    const later = new Date(2026, 11, 28, 7, 10, 0).getTime();
    expect(nextOccurrences({ ...base, weekdays: [1, 3], mission: 'math' }, later, 1).map((t) => new Date(t).getDate())).toEqual([30]);
  });
});

describe('미션을 끝내면 남은 울림 취소', () => {
  it('매일 미션 알람: 기본 1개 + 다가오는 2회차 × 2번', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 28, 6, 0, 0));
    await scheduleFallbackAlarm({ ...base, weekdays: [0, 1, 2, 3, 4, 5, 6], mission: 'math' });
    expect(scheduled.size).toBe(5);
    jest.useRealTimers();
  });

  it('07:00 울림 → 07:00:50 미션 완료 → 07:01·07:02 울림 취소, 내일 것은 유지', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 28, 6, 0, 0));
    const a = { ...base, id: 'abc', weekdays: [0, 1, 2, 3, 4, 5, 6], mission: 'math' };
    await scheduleFallbackAlarm(a);
    jest.setSystemTime(new Date(2026, 11, 28, 7, 0, 50));
    const fired = new Date(2026, 11, 28, 7, 0, 0).getTime();
    await setFallbackPending({ kind: 'filltime-alarm', alarmId: 'ABC', mission: 'math', level: 1 }, fired, 'k1');
    await completeFallbackMission();
    const left = [...scheduled.keys()];
    expect(left.filter((id) => id.includes(`b${fired}:`))).toEqual([]);
    expect(left.some((id) => id.endsWith(':0'))).toBe(true);
    expect(left.filter((id) => id.includes(':b')).length).toBe(2); // 내일 회차
    jest.useRealTimers();
  });

  it('예약 도중 실패하면 이미 건 것도 지운다', async () => {
    const N = jest.requireMock('expo-notifications');
    let n = 0;
    N.scheduleNotificationAsync.mockImplementationOnce(async (r: { identifier: string }) => {
      scheduled.set(r.identifier, 1);
      n++;
    });
    N.scheduleNotificationAsync.mockImplementationOnce(async () => {
      throw new Error('native');
    });
    await expect(scheduleFallbackAlarm({ ...base, id: 'x', weekdays: [1, 3], mission: 'none' })).rejects.toThrow('native');
    expect(n).toBe(1);
    expect(scheduled.size).toBe(0);
  });
});

describe('알림 시각 단위', () => {
  it('iOS 는 초, Android 는 ms — 둘 다 ms 로', () => {
    expect(notificationMs(1_800_000_000)).toBe(1_800_000_000_000);
    expect(notificationMs(1_800_000_000_000)).toBe(1_800_000_000_000);
  });

  it('다른 알람의 미션 완료가 앞 알람의 완료 기록을 덮어쓰지 않는다', async () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 28, 6, 0, 0));
    const A = { ...base, id: 'aa', weekdays: [0, 1, 2, 3, 4, 5, 6], mission: 'math' };
    const B = { ...base, id: 'bb', weekdays: [0, 1, 2, 3, 4, 5, 6], mission: 'math' };
    await scheduleFallbackAlarm(A);
    await scheduleFallbackAlarm(B);
    const fired = new Date(2026, 11, 28, 7, 0, 0).getTime();
    jest.setSystemTime(new Date(2026, 11, 28, 7, 0, 50));
    await setFallbackPending({ kind: 'filltime-alarm', alarmId: 'AA', mission: 'math', level: 1 }, fired, 'ka');
    await completeFallbackMission();
    jest.setSystemTime(new Date(2026, 11, 28, 7, 1, 30));
    await setFallbackPending({ kind: 'filltime-alarm', alarmId: 'BB', mission: 'math', level: 1 }, fired, 'kb');
    await completeFallbackMission();
    // 앱이 다시 열려 A 를 채워도 오늘 07:00 회차 울림은 다시 생기지 않는다
    await refillFallbackBursts(A);
    expect([...scheduled.keys()].filter((id) => id.startsWith('ftalarm:AA:') && id.includes(`b${fired}:`))).toEqual([]);
    jest.useRealTimers();
  });

  it('미션 완료 시 트레이에서 해당 알람의 알림만 치우고 다른 알람 알림은 남긴다', async () => {
    const N = jest.requireMock('expo-notifications');
    N.dismissNotificationAsync.mockClear();
    N.getPresentedNotificationsAsync.mockResolvedValueOnce([
      { request: { identifier: 'ftalarm:AA:0' } },
      { request: { identifier: 'ftalarm:BB:0' } },
    ]);
    await setFallbackPending({ kind: 'filltime-alarm', alarmId: 'AA', mission: 'math', level: 1 }, Date.now(), 'k-tr');
    await completeFallbackMission();
    expect(N.dismissNotificationAsync).toHaveBeenCalledWith('ftalarm:AA:0');
    expect(N.dismissNotificationAsync).not.toHaveBeenCalledWith('ftalarm:BB:0');
  });
});
