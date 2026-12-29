// 필타임/Filltime 색 토큰.
// ★ 테마는 앱 시작 때 한 번 정해진다(src/theme/themeStore.ts → index.ts 부트스트랩).
//   화면 모듈이 StyleSheet.create 로 값을 박아 넣기 전에 applyTheme() 가 이 객체를 제자리에서 바꾼다.
//   테마를 바꾸면 앱을 다시 불러와 적용한다(설정 > 테마).
export type ThemeName = 'basic' | 'glass';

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

export const colors = { ...BASIC };
export type AppColors = typeof colors;

// 지금 적용된 테마 이름 (부트스트랩 전에는 basic)
export let themeName: ThemeName = 'basic';

// 영역별 바탕 그라데이션 (글라스 전용). [시작색, 중간색, 끝색]
export const glassGradients: Record<string, [string, string, string]> = {
  알람: ['#6B3A1F', '#4A1838', '#1E0F33'],
  타이머: ['#7A3A1A', '#5C1540', '#1E0F3A'],
  기록: ['#0B4A44', '#103A5C', '#0A1A2E'],
  설정: ['#5A1F4A', '#2E1F66', '#120C26'],
};

// ── 히트맵/달력 색상 (2시간 단위, 0~14h+ 8단계) ──
// 밝은 블루 → 진한 블루. 14시간 초과는 최대 색상으로 고정.
export let heatEmpty = '#EBEDF0';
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
  return seconds >= 8 * 3600 ? '#FFFFFF' : colors.ink;
}

// 글라스 히트 스케일: 청록 → 민트 → 라임
const GLASS_HEAT = ['#0F5E5A', '#0F7A70', '#12A58C', '#18C9A4', '#18E0B5', '#6FEA88', '#A6F25E', '#C6FF4A'];

// 화면 모듈을 불러오기 전에 한 번 호출한다.
export function applyTheme(name: ThemeName) {
  themeName = name;
  Object.assign(colors, name === 'glass' ? GLASS : BASIC);
  if (name === 'glass') {
    heatEmpty = 'rgba(255,255,255,0.10)';
    heatScale.splice(0, heatScale.length, ...GLASS_HEAT);
  }
}
