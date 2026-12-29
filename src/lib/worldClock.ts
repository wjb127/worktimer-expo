// 세계시계 — 도시 목록·시각·시차·낮밤 계산 (화면·지구본과 분리한 순수 로직)
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface City {
  id: string;
  name: string;
  tz: string; // IANA 시간대
  lat: number;
  lon: number;
}

// 고를 수 있는 도시. 좌표는 도심 기준 근삿값(지구본 표시용)
export const CITY_CATALOG: City[] = [
  { id: 'seoul', name: '서울', tz: 'Asia/Seoul', lat: 37.57, lon: 126.98 },
  { id: 'tokyo', name: '도쿄', tz: 'Asia/Tokyo', lat: 35.68, lon: 139.69 },
  { id: 'beijing', name: '베이징', tz: 'Asia/Shanghai', lat: 39.9, lon: 116.4 },
  { id: 'hongkong', name: '홍콩', tz: 'Asia/Hong_Kong', lat: 22.32, lon: 114.17 },
  { id: 'singapore', name: '싱가포르', tz: 'Asia/Singapore', lat: 1.35, lon: 103.82 },
  { id: 'bangkok', name: '방콕', tz: 'Asia/Bangkok', lat: 13.75, lon: 100.5 },
  { id: 'hochiminh', name: '호찌민', tz: 'Asia/Ho_Chi_Minh', lat: 10.82, lon: 106.63 },
  { id: 'delhi', name: '뉴델리', tz: 'Asia/Kolkata', lat: 28.61, lon: 77.21 },
  { id: 'dubai', name: '두바이', tz: 'Asia/Dubai', lat: 25.2, lon: 55.27 },
  { id: 'moscow', name: '모스크바', tz: 'Europe/Moscow', lat: 55.76, lon: 37.62 },
  { id: 'istanbul', name: '이스탄불', tz: 'Europe/Istanbul', lat: 41.01, lon: 28.98 },
  { id: 'cairo', name: '카이로', tz: 'Africa/Cairo', lat: 30.04, lon: 31.24 },
  { id: 'berlin', name: '베를린', tz: 'Europe/Berlin', lat: 52.52, lon: 13.4 },
  { id: 'paris', name: '파리', tz: 'Europe/Paris', lat: 48.86, lon: 2.35 },
  { id: 'london', name: '런던', tz: 'Europe/London', lat: 51.51, lon: -0.13 },
  { id: 'saopaulo', name: '상파울루', tz: 'America/Sao_Paulo', lat: -23.55, lon: -46.63 },
  { id: 'newyork', name: '뉴욕', tz: 'America/New_York', lat: 40.71, lon: -74.0 },
  { id: 'toronto', name: '토론토', tz: 'America/Toronto', lat: 43.65, lon: -79.38 },
  { id: 'chicago', name: '시카고', tz: 'America/Chicago', lat: 41.88, lon: -87.63 },
  { id: 'mexicocity', name: '멕시코시티', tz: 'America/Mexico_City', lat: 19.43, lon: -99.13 },
  { id: 'losangeles', name: '로스앤젤레스', tz: 'America/Los_Angeles', lat: 34.05, lon: -118.24 },
  { id: 'vancouver', name: '밴쿠버', tz: 'America/Vancouver', lat: 49.28, lon: -123.12 },
  { id: 'honolulu', name: '호놀룰루', tz: 'Pacific/Honolulu', lat: 21.31, lon: -157.86 },
  { id: 'sydney', name: '시드니', tz: 'Australia/Sydney', lat: -33.87, lon: 151.21 },
  { id: 'auckland', name: '오클랜드', tz: 'Pacific/Auckland', lat: -36.85, lon: 174.76 },
];

export const DEFAULT_CITY_IDS = ['seoul', 'tokyo', 'newyork', 'london', 'paris', 'sydney'];

const KEY = 'filltime.worldClock.cities';

export function cityById(id: string): City | undefined {
  return CITY_CATALOG.find((c) => c.id === id);
}

export async function loadCityIds(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return DEFAULT_CITY_IDS;
    const ids = JSON.parse(raw);
    if (!Array.isArray(ids)) return DEFAULT_CITY_IDS;
    return ids.filter((x): x is string => typeof x === 'string' && !!cityById(x));
  } catch {
    return DEFAULT_CITY_IDS;
  }
}

export async function saveCityIds(ids: string[]): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(ids));
}

// 시간대의 UTC 오프셋(분). 서머타임 반영.
export function tzOffsetMinutes(tz: string, now: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'));
  const utcMin = Math.floor(now.getTime() / 60000) * 60000;
  return Math.round((wall - utcMin) / 60000);
}

export interface CityTime {
  hour: number;
  minute: number;
  dayDiff: number; // 기기 날짜 대비 -1 어제 / 0 오늘 / 1 내일
  diffMinutes: number; // 기기 시간대 대비 시차(분)
  isDay: boolean;
}

export function cityTime(city: City, now: Date): CityTime {
  const off = tzOffsetMinutes(city.tz, now);
  const localOff = -now.getTimezoneOffset();
  const wall = new Date(now.getTime() + off * 60000); // UTC 필드로 그 도시 벽시계를 읽는다
  const localWall = new Date(now.getTime() + localOff * 60000);
  const dayIdx = (d: Date) => Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 86400000);
  return {
    hour: wall.getUTCHours(),
    minute: wall.getUTCMinutes(),
    dayDiff: dayIdx(wall) - dayIdx(localWall),
    diffMinutes: off - localOff,
    isDay: angularDistanceDeg(city.lat, city.lon, ...subsolarPoint(now)) < 90,
  };
}

// 태양이 머리 위에 있는 지점 [위도, 경도] — 근사식(몇 분 오차)
export function subsolarPoint(now: Date): [number, number] {
  const start = Date.UTC(now.getUTCFullYear(), 0, 0);
  const doy = (now.getTime() - start) / 86400000;
  const decl = -23.44 * Math.cos(((2 * Math.PI) / 365) * (doy + 10));
  const utcHours = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
  let lon = -(utcHours - 12) * 15;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return [decl, lon];
}

export function angularDistanceDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const r = Math.PI / 180;
  const c =
    Math.sin(lat1 * r) * Math.sin(lat2 * r) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon1 - lon2) * r);
  return Math.acos(Math.max(-1, Math.min(1, c))) / r;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

// "오늘 · 같은 시간" / "내일 · +9시간" / "어제 · -14시간 30분"
export function describeDiff(t: CityTime): string {
  const day = t.dayDiff === 0 ? '오늘' : t.dayDiff > 0 ? '내일' : '어제';
  if (t.diffMinutes === 0) return `${day} · 같은 시간`;
  const sign = t.diffMinutes > 0 ? '+' : '-';
  const abs = Math.abs(t.diffMinutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${day} · ${sign}${h}시간${m ? ` ${m}분` : ''}`;
}
