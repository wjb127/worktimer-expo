// 알람 미션 문제 생성 — 순수 함수(테스트 가능). 화면은 src/screens/MissionScreen.tsx.

export interface MathProblem {
  text: string; // "37 + 48"
  answer: number;
}

type Rand = () => number;

function int(rand: Rand, min: number, max: number): number {
  return Math.floor(rand() * (max - min + 1)) + min;
}

// 난이도 1: 두 자리 덧셈 / 2: 두 자리 × 한 자리 + 두 자리 / 3: 두 자리 × 두 자리 + 세 자리
export function makeMathProblem(level: number, rand: Rand = Math.random): MathProblem {
  if (level <= 1) {
    const a = int(rand, 11, 89);
    const b = int(rand, 11, 89);
    return { text: `${a} + ${b}`, answer: a + b };
  }
  if (level === 2) {
    const a = int(rand, 12, 49);
    const b = int(rand, 3, 9);
    const c = int(rand, 11, 99);
    return { text: `${a} × ${b} + ${c}`, answer: a * b + c };
  }
  const a = int(rand, 12, 39);
  const b = int(rand, 12, 29);
  const c = int(rand, 101, 499);
  return { text: `${a} × ${b} + ${c}`, answer: a * b + c };
}

// 몇 문제를 맞혀야 꺼지는지
export const MATH_COUNT = 3;
export const TYPING_COUNT = 2;

const SENTENCES: Record<1 | 2 | 3, string[]> = {
  1: [
    '오늘도 한 걸음',
    '지금 일어나면 이긴다',
    '물 한 잔 마시기',
    '창문 열고 숨쉬기',
    '오늘 할 일은 세 가지',
  ],
  2: [
    '어제보다 조금 더 몰입하는 하루',
    '일어나자마자 이불부터 정리하자',
    '시작이 반이고 나머지는 습관이다',
    '오늘 채울 시간을 먼저 정한다',
  ],
  3: [
    '눈을 뜬 지금이 하루를 내 편으로 만들 기회다',
    '작은 몰입이 쌓여서 결국 큰 차이를 만든다',
    '알람을 끈 다음 오 분이 오늘 하루를 결정한다',
  ],
};

export function makeTypingSentence(level: number, rand: Rand = Math.random, exclude?: string): string {
  const key = (Math.max(1, Math.min(3, level)) as 1 | 2 | 3);
  const pool = SENTENCES[key].filter((s) => s !== exclude);
  return pool[int(rand, 0, pool.length - 1)];
}

// 따라 쓰기 판정 — 앞뒤 공백과 연속 공백 차이는 봐준다
export function typingMatches(target: string, input: string): boolean {
  const norm = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ');
  return norm(target) === norm(input);
}

export function mathMatches(p: MathProblem, input: string): boolean {
  const v = Number(input.trim());
  return input.trim() !== '' && Number.isFinite(v) && v === p.answer;
}
