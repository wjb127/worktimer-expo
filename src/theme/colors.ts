// 필타임/Filltime 색 토큰.
// ★ 테마는 앱 시작 때 한 번 정해진다(src/theme/themeStore.ts → index.ts 부트스트랩).
//   화면 모듈이 StyleSheet.create 로 값을 박아 넣기 전에 applyTheme() 가 이 객체를 제자리에서 바꾼다.
//   테마를 바꾸면 앱을 다시 불러와 적용한다(설정 > 테마).
export type ThemeName = 'basic' | 'glass' | 'neon';

const BASIC = {
  // 브랜드 블루 스케일 (밝은 스카이 A: 500=#3F86E0 / 600=#2F6FC4)
  primary: '#3F86E0', // 메인 블루 (버튼·강조)
  primaryDark: '#2F6FC4', // 진한 블루 (hover·강조, 흰 글씨 대비 확보)
  primaryMid: '#5B9DF0', // 중간 블루
  primaryLight: '#BCD9FB', // 연한 블루
  primaryFaint: '#F0F7FF', // 아주 연한 블루 (배경)

  // 텍스트 / 라인 / 배경
  ink: '#1E293B', // 라이트 배경 위 본문 텍스트
  inkSub: '#64748B', // 보조 텍스트
  line: '#E2E8F0', // 구분선/보더
  bg: '#F5F7FA', // 화면 배경
  card: '#FFFFFF', // 카드
  surface: '#FFFFFF', // 헤더·탭바·입력칸 같은 면 (글자색 white 와 분리)
  sheet: '#FFFFFF', // 모달·시트 (뒤가 비치면 안 되는 면)
  white: '#FFFFFF', // 진한 바탕 위 글자·아이콘

  // 위험 (종료 버튼 전용)
  danger: '#EF4444',
};

// 리퀴드 글라스: 어두운 그라데이션 바탕 위에 반투명 면. 역할색은 선셋 오렌지.
const GLASS: typeof BASIC = {
  primary: '#FF8A3D',
  primaryDark: '#E86A22',
  primaryMid: '#FFA766',
  primaryLight: 'rgba(255,138,61,0.45)',
  primaryFaint: 'rgba(255,255,255,0.12)',
  ink: '#FFFFFF',
  inkSub: 'rgba(255,255,255,0.68)',
  line: 'rgba(255,255,255,0.16)',
  bg: 'transparent',
  card: 'rgba(255,255,255,0.10)',
  surface: 'rgba(255,255,255,0.10)',
  sheet: '#2A1B45',
  white: '#FFFFFF',
  danger: '#FF6B7A',
};

// 네온: 남보라 우주 바탕에 마젠타·시안 발광. 면은 보랏빛 반투명.
const NEON: typeof BASIC = {
  primary: '#FF4FD8',
  primaryDark: '#D92FB5',
  primaryMid: '#FF85E6',
  primaryLight: 'rgba(255,79,216,0.45)',
  primaryFaint: 'rgba(122,92,255,0.16)',
  ink: '#FFFFFF',
  inkSub: 'rgba(214,206,255,0.72)',
  line: 'rgba(140,120,255,0.28)',
  bg: 'transparent',
  card: 'rgba(110,80,255,0.12)',
  surface: 'rgba(110,80,255,0.12)',
  sheet: '#1A1240',
  white: '#FFFFFF',
  danger: '#FF5C7A',
};

export const colors = { ...BASIC };
export type AppColors = typeof colors;

// 지금 적용된 테마 이름 (부트스트랩 전에는 basic)
export let themeName: ThemeName = 'basic';

// 어두운 그라데이션 계열(글라스·네온)인지. 바탕 그라데이션·흐린 탭바·밝은 상태바를 함께 쓴다.
export function isDarkTheme(): boolean {
  return themeName !== 'basic';
}

// 스택 화면(알림·대시보드 등)과 앱 맨 뒤의 단색 바탕
export let darkBase = '#1A1033';

// 영역별 바탕 그라데이션 (글라스·네온). [시작색, 중간색, 끝색]. applyTheme 이 테마에 맞게 채운다.
const GLASS_GRADIENTS: Record<string, [string, string, string]> = {
  알람: ['#6B3A1F', '#4A1838', '#1E0F33'],
  타이머: ['#7A3A1A', '#5C1540', '#1E0F3A'],
  세계시계: ['#1E2A6B', '#3A1460', '#120C26'],
  기록: ['#0B4A44', '#103A5C', '#0A1A2E'],
  설정: ['#5A1F4A', '#2E1F66', '#120C26'],
};
const NEON_GRADIENTS: Record<string, [string, string, string]> = {
  알람: ['#3A0A5C', '#170A3A', '#06041A'],
  타이머: ['#2A0A66', '#2B0640', '#07041C'],
  세계시계: ['#0A2A5C', '#1A0A4A', '#05041A'],
  기록: ['#062E55', '#120E44', '#05040F'],
  설정: ['#4A0A55', '#1A0A44', '#07041A'],
};
export const glassGradients: Record<string, [string, string, string]> = { ...GLASS_GRADIENTS };

// ── 히트맵/달력 색상 (2시간 단위, 0~14h+ 8단계) ──
// 밝은 블루 → 진한 블루. 14시간 초과는 최대 색상으로 고정.
export let heatEmpty = '#EBEDF0';
// 달 구분: 짝수 달(2·4·6…월) 칸에 두르는 옅은 안쪽 테두리와 그 달 빈칸 색
export let heatBandLine = 'rgba(15,23,42,0.12)';
export let heatEmptyAlt = '#E1E4E9';
export const heatScale: string[] = [
  '#DBEAFE', // 0–2h
  '#BFDBFE', // 2–4h
  '#93C5FD', // 4–6h
  '#60A5FA', // 6–8h
  '#3B82F6', // 8–10h
  '#2563EB', // 10–12h
  '#1D4ED8', // 12–14h
  '#1E40AF', // 14h+ (최대)
];

// 근무 초 → 히트 색상 (2시간 버킷). 0이면 empty.
export function getHeatColor(seconds: number): string {
  if (seconds <= 0) return heatEmpty;
  const idx = Math.min(
    Math.floor(seconds / (2 * 3600)),
    heatScale.length - 1,
  );
  return heatScale[idx];
}

// 셀 위 글자색: 진한 칸(8h↑ = #3B82F6 이상)은 흰색, 그 외는 ink (대비 확보)
export function getHeatTextColor(seconds: number): string {
  if (themeName === 'glass') return seconds >= 6 * 3600 ? '#062019' : '#FFFFFF';
  if (themeName === 'neon') return seconds >= 10 * 3600 ? '#06041A' : '#FFFFFF';
  return seconds >= 8 * 3600 ? '#FFFFFF' : colors.ink;
}

// 글라스 히트 스케일: 청록 → 민트 → 라임
const GLASS_HEAT = ['#0F5E5A', '#0F7A70', '#12A58C', '#18C9A4', '#18E0B5', '#6FEA88', '#A6F25E', '#C6FF4A'];
// 네온 히트 스케일: 보라 → 남색 → 시안
const NEON_HEAT = ['#2B1460', '#3A1C8C', '#4B2BC0', '#5B3DF0', '#7A5CFF', '#3FA9FF', '#22D3FF', '#5CFFF0'];

// 기본(basic) 값 스냅샷 — applyTheme 을 다시 부를 때 이전 테마 값이 남지 않게 먼저 되돌린다
const DEFAULT_HEAT = [...heatScale];
const DEFAULT_TOKENS = { heatEmpty, heatBandLine, heatEmptyAlt, darkBase };

// 화면 모듈을 불러오기 전에 한 번 호출한다.
export function applyTheme(name: ThemeName) {
  themeName = name;
  Object.assign(colors, name === 'glass' ? GLASS : name === 'neon' ? NEON : BASIC);
  heatEmpty = DEFAULT_TOKENS.heatEmpty;
  heatBandLine = DEFAULT_TOKENS.heatBandLine;
  heatEmptyAlt = DEFAULT_TOKENS.heatEmptyAlt;
  darkBase = DEFAULT_TOKENS.darkBase;
  heatScale.splice(0, heatScale.length, ...DEFAULT_HEAT);
  Object.assign(glassGradients, GLASS_GRADIENTS);
  if (name === 'glass') {
    heatEmpty = 'rgba(255,255,255,0.10)';
    heatBandLine = 'rgba(255,255,255,0.26)';
    heatEmptyAlt = 'rgba(255,255,255,0.16)';
    heatScale.splice(0, heatScale.length, ...GLASS_HEAT);
  }
  if (name === 'neon') {
    heatEmpty = 'rgba(140,120,255,0.12)';
    heatBandLine = 'rgba(200,185,255,0.28)';
    heatEmptyAlt = 'rgba(140,120,255,0.2)';
    heatScale.splice(0, heatScale.length, ...NEON_HEAT);
    Object.assign(glassGradients, NEON_GRADIENTS);
    darkBase = '#0B0726';
  }
}
