import { elapsedSecondsSince, elapsedSecondsToday } from './timerElapsed';

describe('elapsedSecondsSince', () => {
  it('절대 시각 기준으로 백그라운드 경과 시간을 복원한다', () => {
    expect(
      elapsedSecondsSince('2026-07-25T00:00:00.000Z', Date.parse('2026-07-25T00:02:03.900Z')),
    ).toBe(123);
  });

  it('미래 시각과 잘못된 시각은 0초로 제한한다', () => {
    expect(
      elapsedSecondsSince('2026-07-25T00:10:00.000Z', Date.parse('2026-07-25T00:00:00.000Z')),
    ).toBe(0);
    expect(elapsedSecondsSince('invalid', Date.now())).toBe(0);
  });
});

describe('elapsedSecondsToday', () => {
  it('자정을 넘긴 세션은 오늘 00:00 이후 경과분만 반환한다', () => {
    const yesterday23 = new Date(2026, 6, 24, 23, 0, 0).toISOString();
    const today01 = new Date(2026, 6, 25, 1, 30, 0).getTime();
    expect(elapsedSecondsToday(yesterday23, today01)).toBe(90 * 60);
  });

  it('오늘 시작한 세션은 시작 시각부터 경과 초를 반환한다', () => {
    const today09 = new Date(2026, 6, 25, 9, 0, 0).toISOString();
    const today10 = new Date(2026, 6, 25, 10, 5, 0).getTime();
    expect(elapsedSecondsToday(today09, today10)).toBe(65 * 60);
  });
});
