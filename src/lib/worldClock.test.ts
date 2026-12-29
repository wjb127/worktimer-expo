import { angularDistanceDeg, cityById, cityTime, describeDiff, subsolarPoint, tzOffsetMinutes } from './worldClock';

describe('worldClock', () => {
  const now = new Date('2026-12-29T07:12:00Z'); // 서울 16:12

  it('시간대 오프셋 — 서울 +9h, 뉴욕 겨울 -5h, 시드니 여름 +11h', () => {
    expect(tzOffsetMinutes('Asia/Seoul', now)).toBe(540);
    expect(tzOffsetMinutes('America/New_York', now)).toBe(-300);
    expect(tzOffsetMinutes('Australia/Sydney', now)).toBe(660);
    expect(tzOffsetMinutes('Asia/Kolkata', now)).toBe(330);
  });

  it('도시 벽시계 시각', () => {
    const t = cityTime(cityById('newyork')!, now);
    expect([t.hour, t.minute]).toEqual([2, 12]);
  });

  it('시차 문구', () => {
    expect(describeDiff({ hour: 0, minute: 0, dayDiff: 0, diffMinutes: 0, isDay: true })).toBe('오늘 · 같은 시간');
    expect(describeDiff({ hour: 0, minute: 0, dayDiff: -1, diffMinutes: -870, isDay: true })).toBe('어제 · -14시간 30분');
    expect(describeDiff({ hour: 0, minute: 0, dayDiff: 1, diffMinutes: 120, isDay: true })).toBe('내일 · +2시간');
  });

  it('태양 직하점 — 12월 말은 남회귀선 근처, UTC 07:12 는 동경 72도 근처', () => {
    const [lat, lon] = subsolarPoint(now);
    expect(lat).toBeLessThan(-22);
    expect(lon).toBeGreaterThan(70);
    expect(lon).toBeLessThan(75);
  });

  it('각거리', () => {
    expect(Math.round(angularDistanceDeg(0, 0, 0, 90))).toBe(90);
    expect(Math.round(angularDistanceDeg(90, 0, -90, 0))).toBe(180);
  });
});
