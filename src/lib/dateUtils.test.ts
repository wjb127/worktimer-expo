import {
  formatDateString,
  parseLocalDate,
  buildLocalDateTime,
} from './dateUtils';

describe('dateUtils', () => {
  it('parseLocalDate는 YYYY-MM-DD를 UTC 밀림 없이 로컬 자정으로 파싱한다', () => {
    const d = parseLocalDate('2026-12-24');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(24);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    expect(formatDateString(d)).toBe('2026-12-24');
  });

  it('buildLocalDateTime은 로컬 날짜와 시·분을 정확히 조합한다', () => {
    const d = buildLocalDateTime('2026-07-01', 23, 59);
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(6);
    expect(d.getDate()).toBe(1);
    expect(d.getHours()).toBe(23);
    expect(d.getMinutes()).toBe(59);
  });

  it('잘못된 문자열은 Invalid Date를 반환한다', () => {
    expect(Number.isNaN(parseLocalDate('invalid').getTime())).toBe(true);
  });
});
