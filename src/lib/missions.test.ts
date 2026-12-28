import {
  makeMathProblem,
  makeTypingSentence,
  mathMatches,
  nextShake,
  photoMatches,
  shakeTarget,
  typingMatches,
} from './missions';
import { describeRepeat, describeUntil, nextFireDate, sortAlarms } from './alarms';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
}));
jest.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
jest.mock('../../modules/filltime-activity', () => ({ FilltimeAlarm: null }));
jest.mock('./alarmPhotos', () => ({ deleteReferencePhoto: jest.fn() }));
jest.mock('./alarmFallback', () => ({}));

// 고정 난수 — 같은 입력이면 같은 문제
function seq(...vals: number[]) {
  let i = 0;
  return () => vals[i++ % vals.length];
}

describe('수학 미션', () => {
  it('난이도별 문제와 정답이 맞다', () => {
    for (const level of [1, 2, 3]) {
      for (let k = 0; k < 50; k++) {
        const p = makeMathProblem(level);
        const parts = p.text.split(' ');
        // eslint-disable-next-line no-new-func
        const calc = Function(`return ${p.text.replace('×', '*')}`)();
        expect(calc).toBe(p.answer);
        expect(parts.length).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('정답 판정은 숫자만 받는다', () => {
    const p = makeMathProblem(1, seq(0, 0)); // 11 + 11
    expect(p.answer).toBe(22);
    expect(mathMatches(p, ' 22 ')).toBe(true);
    expect(mathMatches(p, '23')).toBe(false);
    expect(mathMatches(p, '')).toBe(false);
  });
});

describe('따라 쓰기 미션', () => {
  it('공백 차이는 봐주고 글자가 다르면 틀린다', () => {
    expect(typingMatches('오늘도 한 걸음', '  오늘도  한 걸음 ')).toBe(true);
    expect(typingMatches('오늘도 한 걸음', '오늘도 한걸음')).toBe(false);
  });

  it('직전 문장은 다시 내지 않는다', () => {
    const first = makeTypingSentence(1, seq(0));
    const second = makeTypingSentence(1, seq(0), first);
    expect(second).not.toBe(first);
  });
});

describe('알람 반복·다음 시각', () => {
  const base = { id: 'a', label: '', mission: 'none' as const, level: 1 as const, snoozeMinutes: 5, enabled: true };

  it('반복 요일 설명', () => {
    expect(describeRepeat([])).toBe('한 번');
    expect(describeRepeat([1, 2, 3, 4, 5])).toBe('평일');
    expect(describeRepeat([6, 0])).toBe('주말');
    expect(describeRepeat([0, 1, 2, 3, 4, 5, 6])).toBe('매일');
    expect(describeRepeat([1, 3])).toBe('월 수');
  });

  it('평일 알람은 금요일 밤이면 월요일에 울린다', () => {
    const fri = new Date(2026, 11, 25, 23, 0); // 2026-12-25 금
    const next = nextFireDate({ ...base, hour: 7, minute: 0, weekdays: [1, 2, 3, 4, 5] }, fri);
    expect(next?.getDay()).toBe(1);
    expect(next?.getDate()).toBe(28);
  });

  it('한 번 알람은 지난 시각이면 내일', () => {
    const now = new Date(2026, 11, 29, 8, 0);
    const next = nextFireDate({ ...base, hour: 7, minute: 30, weekdays: [] }, now);
    expect(next?.getDate()).toBe(30);
    expect(describeUntil({ ...base, hour: 7, minute: 30, weekdays: [] }, now)).toBe('23시간 30분 뒤에 울려요');
  });

  it('시각 순으로 정렬', () => {
    const list = sortAlarms([
      { ...base, id: 'b', hour: 9, minute: 0, weekdays: [] },
      { ...base, id: 'c', hour: 6, minute: 30, weekdays: [] },
    ]);
    expect(list.map((a) => a.id)).toEqual(['c', 'b']);
  });
});

describe('흔들기 미션', () => {
  it('세게 흔들 때만 세고, 너무 빠른 연속 흔들림은 한 번으로 본다', () => {
    let st = { count: 0, lastAt: 0 };
    st = nextShake(st, { x: 0, y: 0, z: 1 }, 1000); // 가만히 — 중력만
    expect(st.count).toBe(0);
    st = nextShake(st, { x: 2, y: 0.5, z: 1 }, 1100);
    expect(st.count).toBe(1);
    st = nextShake(st, { x: 2, y: 0.5, z: 1 }, 1150); // 50ms 뒤 — 같은 동작
    expect(st.count).toBe(1);
    st = nextShake(st, { x: -2, y: 0, z: 1 }, 1300);
    expect(st.count).toBe(2);
  });

  it('난이도별 목표 횟수', () => {
    expect(shakeTarget(1)).toBe(30);
    expect(shakeTarget(3)).toBe(100);
    expect(shakeTarget(9)).toBe(100);
  });
});

describe('사진 미션', () => {
  it('거리가 기준 이하일 때만 통과, 비교 실패(-1)는 항상 실패', () => {
    expect(photoMatches(0.4, 1)).toBe(true);
    expect(photoMatches(0.7, 1)).toBe(true);
    expect(photoMatches(0.7, 3)).toBe(false);
    expect(photoMatches(-1, 1)).toBe(false);
    // Android 는 눈금이 달라 더 빡빡하다
    expect(photoMatches(0.4, 1, 'android')).toBe(true);
    expect(photoMatches(0.5, 1, 'android')).toBe(false);
  });
});
