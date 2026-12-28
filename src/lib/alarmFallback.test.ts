import { fallbackSlots, shiftSlot } from './alarmFallback';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));
jest.mock('expo-notifications', () => ({ SchedulableTriggerInputTypes: {} }));

const base = { id: 'a', hour: 7, minute: 0, label: '', level: 1 };

describe('iOS 26 미만 대체 알람 슬롯', () => {
  it('미션 알람은 1분 간격 3번, 미션 없으면 1번', () => {
    expect(fallbackSlots({ ...base, weekdays: [1], mission: 'math' })).toEqual([
      { weekday: 1, hour: 7, minute: 0 },
      { weekday: 1, hour: 7, minute: 1 },
      { weekday: 1, hour: 7, minute: 2 },
    ]);
    expect(fallbackSlots({ ...base, weekdays: [1, 3], mission: 'none' })).toHaveLength(2);
  });

  it('매일·한 번은 요일로 쪼개지 않는다(예약 64개 한도 절약)', () => {
    expect(fallbackSlots({ ...base, weekdays: [0, 1, 2, 3, 4, 5, 6], mission: 'math' })).toHaveLength(3);
    expect(fallbackSlots({ ...base, weekdays: [], mission: 'none' })[0].weekday).toBeNull();
  });

  it('자정을 넘기면 요일도 하루 민다(토 23:59 +2분 → 일 00:01)', () => {
    expect(shiftSlot({ weekday: 6, hour: 23, minute: 59 }, 2)).toEqual({ weekday: 0, hour: 0, minute: 1 });
    expect(shiftSlot({ weekday: null, hour: 23, minute: 59 }, 1)).toEqual({ weekday: null, hour: 0, minute: 0 });
  });
});
