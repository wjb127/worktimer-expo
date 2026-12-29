// 잔디 3D 도시 — 1년 잔디 한 칸이 빌딩 하나, 한 달이 한 블록(가로 4 × 세로 3).
// 그날 몰입한 시간만큼 빌딩이 솟는다. 손가락으로 돌리고(가로)·기울이고(세로)·두 손가락으로 확대한다.
// 빌딩을 누르면 그날 기록이 위 카드에 뜬다.
// 그리기: 프레임마다 UI 스레드에서 Skia Picture 를 새로 녹화한다(먼 빌딩부터 그리는 화가 알고리즘).
// 경로·붓은 하나씩만 만들어 재사용해 프레임당 할당을 줄였다.
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, useWindowDimensions } from 'react-native';
import {
  Canvas,
  BlendMode,
  BlurStyle,
  LinearGradient,
  Picture,
  RadialGradient,
  Rect,
  Skia,
  vec,
} from '@shopify/react-native-skia';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  Easing,
  runOnJS,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import AppModal from './AppModal';
import { formatDateString } from '../lib/dateUtils';

type Props = {
  visible: boolean;
  onClose: () => void;
  year: number;
  // 'YYYY-MM-DD' → 그날 몰입 초
  yearData: Record<string, number>;
};

const CELL = 1;
const S = 1.25; // 칸 간격(빌딩 폭 1 + 골목 0.25)
const MAX_HOURS = 12; // 이 이상은 같은 높이
const UNIT_PER_HOUR = 1.6;
const FLOOR_SEC = 20 * 60; // 1층 = 20분

// 빌딩 색 사다리(낮은 빌딩 → 높은 빌딩). 테마와 상관없이 보랏빛 밤 도시로 고정한다.
// 깊은 보라 → 보라 → 라벤더 → 분홍 → 하늘빛 끝.
function rampStops(): string[] {
  return ['#2B1460', '#4B2BC0', '#7A5CFF', '#B07CFF', '#FF6FE0', '#7FE8FF'];
}
const SKY_COLORS: [string, string, string] = ['#0A0626', '#140B3C', '#05030F'];
const GLOW = '#B04FFF';
// 크리스탈 기둥: 육각 기둥 + 뾰족한 끝. 면은 비치고 모서리에 무지개 빛이 돈다.
const TIP = 0.55; // 끝 높이(낮은 기둥은 더 짧게)
// 빛 방향(화면 공간)과 반사광 기준 방향
const LN = Math.hypot(0.45, 0.7, 0.55);
const LX = -0.45 / LN;
const LY = 0.7 / LN;
const LZ = -0.55 / LN;
const HN = Math.hypot(LX, LY, LZ - 1);
const HX = LX / HN;
const HY = LY / HN;
const HZ = (LZ - 1) / HN;

// 무지개 빛을 보라 계열(하늘~보라~분홍)로 좁힌다
function gemHue(deg: number): number {
  'worklet';
  return 260 + 70 * Math.sin((deg * Math.PI) / 180);
}
function hsl(hDeg: number, s: number, l: number): [number, number, number] {
  'worklet';
  const h = ((((hDeg % 360) + 360) % 360) / 360);
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const ch = (tt: number) => {
    let x = tt;
    if (x < 0) x += 1;
    if (x > 1) x -= 1;
    if (x < 1 / 6) return p + (q - p) * 6 * x;
    if (x < 1 / 2) return q;
    if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
    return p;
  };
  return [ch(h + 1 / 3), ch(h), ch(h - 1 / 3)];
}

function hexRgb(h: string): [number, number, number] {
  const m = h.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }
  // rgba(…) 같은 값은 쓰지 않지만 혹시 오면 회색
  return [0.5, 0.5, 0.6];
}
function rampColor(stops: [number, number, number][], t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const k = x - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

type City = {
  n: number;
  gx: number[];
  gz: number[];
  hu: number[]; // 높이(단위)
  hours: number[];
  r: number[];
  g: number[];
  b: number[];
  kind: number[]; // 0 빈 날, 1 빌딩, 2 아직 안 온 날
  dates: string[];
  sec: number[];
  best: number;
  built: number;
  floors: number;
  streak: number;
};

function buildCity(year: number, data: Record<string, number>): City {
  const stops = rampStops().map(hexRgb);
  const today = formatDateString(new Date());
  const c: City = {
    n: 0, gx: [], gz: [], hu: [], hours: [], r: [], g: [], b: [], kind: [], dates: [], sec: [],
    best: -1, built: 0, floors: 0, streak: 0,
  };
  let maxSec = 0;
  for (const v of Object.values(data)) maxSec = Math.max(maxSec, v);
  const maxH = Math.max(1, Math.min(MAX_HOURS, maxSec / 3600));
  let run = 0;
  for (let d = new Date(year, 0, 1); d.getFullYear() === year; d.setDate(d.getDate() + 1)) {
    const ds = formatDateString(d);
    const sec = data[ds] || 0;
    const m = d.getMonth();
    const dom = d.getDate() - 1;
    const hours = sec / 3600;
    const future = ds > today;
    c.gx.push((m % 4) * 8.5 + (dom % 7));
    c.gz.push(Math.floor(m / 4) * 6.5 + Math.floor(dom / 7));
    c.hu.push(sec > 0 ? Math.max(0.25, Math.min(MAX_HOURS, hours) * UNIT_PER_HOUR) : 0.05);
    c.hours.push(hours);
    const col = sec > 0 ? rampColor(stops, Math.min(MAX_HOURS, hours) / maxH) : future ? [0.1, 0.1, 0.16] : [0.17, 0.15, 0.3];
    c.r.push(col[0]);
    c.g.push(col[1]);
    c.b.push(col[2]);
    c.kind.push(sec > 0 ? 1 : future ? 2 : 0);
    c.dates.push(ds);
    c.sec.push(sec);
    if (sec > 0) {
      c.built++;
      c.floors += Math.floor(sec / FLOOR_SEC);
      run++;
      c.streak = Math.max(c.streak, run);
      if (c.best < 0 || sec > c.sec[c.best]) c.best = c.n;
    } else if (!future) run = 0;
    c.n++;
  }
  return c;
}

const OX = -(31.5 * S + CELL) / 2;
// z 는 1월 줄이 화면 위쪽에 오도록 뒤집어 둔다
const OZ = (17 * S - CELL) / 2;
const STARS = 90;
const MOTES = 40;
const CY = 0.5; // 도시 중심의 화면 높이 비율
// 카메라 거리. 가까우면 키 큰 빌딩이 바깥으로 심하게 벌어져서 멀리 두고 그만큼 확대한다.
const CAM = 130;

// 3D → 화면. [x, y, 눈까지 거리]. 카메라는 위에서 pitch 만큼 내려다본다(π/2 = 수직).
function proj(
  x: number, y: number, z: number,
  cyaw: number, syaw: number, cp: number, sp: number,
  f0: number, cx0: number, cy0: number,
): [number, number, number] {
  'worklet';
  const cx = x * cyaw - z * syaw;
  const cz = x * syaw + z * cyaw;
  const ry = y * cp + cz * sp;
  const rz = cz * cp - y * sp;
  const f = f0 / (rz + CAM);
  return [cx0 + cx * f, cy0 - ry * f, Math.sqrt(cx * cx + ry * ry + (rz + CAM) * (rz + CAM))];
}

function fmtHours(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h}시간 ${m}분` : `${m}분`;
}
function fmtDate(ds: string): string {
  const [, m, d] = ds.split('-').map(Number);
  return `${m}월 ${d}일`;
}

function CityCanvas({ city, width, height, onPick }: {
  city: City; width: number; height: number; onPick: (i: number) => void;
}) {
  const yaw = useSharedValue(0);
  const pitch = useSharedValue(1.35);
  const zoom = useSharedValue(1);
  const vel = useSharedValue(0);
  const dragging = useSharedValue(false);
  const clock = useSharedValue(0);
  const grow = useSharedValue(0);
  const picked = useSharedValue(city.best);
  const zoomStart = useSharedValue(1);

  useEffect(() => {
    grow.value = 0;
    grow.value = withTiming(1, { duration: 2200, easing: Easing.out(Easing.cubic) });
    picked.value = city.best;
  }, [city, grow, picked]);

  useFrameCallback((f) => {
    const dt = Math.min(0.05, (f.timeSincePreviousFrame ?? 16) / 1000);
    clock.value += dt;
    if (!dragging.value) {
      vel.value *= Math.pow(0.95, dt * 60);
      yaw.value += vel.value; // 자동 회전 없음 — 손으로만 돌린다
    }
  });

  const W = width;
  const H = height;
  const n = city.n;
  const { gx, gz, hu, r, g, b, kind, hours } = city;

  const picture = useDerivedValue(() => {
    const rec = Skia.PictureRecorder();
    const cv = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
    const cyaw = Math.cos(yaw.value);
    const syaw = Math.sin(yaw.value);
    const cp = Math.cos(pitch.value);
    const sp = Math.sin(pitch.value);
    const f0 = W * 0.95 * (CAM / 52) * zoom.value;
    const cx0 = W / 2;
    const cy0 = H * CY;
    const t = clock.value;
    const gr = grow.value;

    // 눈에서 먼 빌딩부터 그리려고 빌딩 바닥 중심까지 거리로 정렬
    const depth: number[] = new Array(n);
    const order: number[] = new Array(n);
    for (let i = 0; i < n; i++) {
      const x = OX + gx[i] * S + 0.5;
      const z = OZ - gz[i] * S + 0.5;
      depth[i] = proj(x, 0, z, cyaw, syaw, cp, sp, f0, cx0, cy0)[2];
      order[i] = i;
    }
    order.sort((a, c) => depth[c] - depth[a]);

    // 반짝이는 별(깜빡임)
    const star = Skia.Paint();
    star.setAntiAlias(true);
    for (let q = 0; q < STARS; q++) {
      const a1 = Math.abs(Math.sin(q * 12.9898) * 43758.5453) % 1;
      const a2 = Math.abs(Math.sin(q * 78.233) * 24634.6345) % 1;
      const a3 = Math.abs(Math.sin(q * 39.425) * 11111.111) % 1;
      const al = 0.15 + 0.7 * Math.abs(Math.sin(t * (0.6 + a3) + q));
      star.setColor(Float32Array.of(1, 0.95, 1, al));
      cv.drawCircle(a1 * W, a2 * H, 0.5 + a3 * 0.9, star);
    }

    const paint = Skia.Paint();
    paint.setAntiAlias(true);
    const edge = Skia.Paint();
    edge.setAntiAlias(true);
    edge.setStyle(1);
    const glint = Skia.Paint();
    glint.setAntiAlias(true);
    glint.setStrokeWidth(1.2);
    glint.setBlendMode(BlendMode.Plus);
    // 반사광: 더하기 합성 + 흐림으로 보석이 번쩍이며 번지게
    const shine = Skia.Paint();
    shine.setAntiAlias(true);
    shine.setBlendMode(BlendMode.Plus);
    const bloom = Skia.Paint();
    bloom.setAntiAlias(true);
    bloom.setBlendMode(BlendMode.Plus);
    bloom.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 3, true));
    const beam = Skia.Paint();
    beam.setAntiAlias(true);
    beam.setStyle(1);
    beam.setBlendMode(BlendMode.Plus);
    const path = Skia.Path.Make();
    // 육각 크리스탈: 바닥 6점, 어깨 6점, 끝 1점
    const bx: number[] = new Array(6).fill(0);
    const by: number[] = new Array(6).fill(0);
    const tx: number[] = new Array(6).fill(0);
    const ty: number[] = new Array(6).fill(0);
    // 면 12개(옆 6 + 끝 6)의 화면 공간 법선
    const fnx: number[] = new Array(12).fill(0);
    const fny: number[] = new Array(12).fill(0);
    const fnz: number[] = new Array(12).fill(0);
    const RAD = 0.42;
    const AP = RAD * Math.cos(Math.PI / 6); // 중심에서 옆면까지 거리
    const yawDeg = yaw.value * 140;
    const face = (fi: number) => {
      path.rewind();
      if (fi < 6) {
        const k2 = (fi + 1) % 6;
        path.moveTo(bx[fi], by[fi]);
        path.lineTo(bx[k2], by[k2]);
        path.lineTo(tx[k2], ty[k2]);
        path.lineTo(tx[fi], ty[fi]);
      } else {
        const k = fi - 6;
        const k2 = (k + 1) % 6;
        path.moveTo(tx[k], ty[k]);
        path.lineTo(tx[k2], ty[k2]);
        path.lineTo(apx, apy);
      }
      path.close();
    };
    let apx = 0;
    let apy = 0;

    for (let kk = 0; kk < n; kk++) {
      const i = order[kk];
      const x = OX + gx[i] * S + 0.5;
      const z = OZ - gz[i] * S + 0.5;
      if (kind[i] !== 1) {
        // 빈 날: 바닥에 옅은 육각 자리만
        path.rewind();
        for (let q = 0; q < 6; q++) {
          const a = Math.PI / 6 + (q * Math.PI) / 3;
          const p = proj(x + 0.34 * Math.cos(a), 0.02, z + 0.34 * Math.sin(a), cyaw, syaw, cp, sp, f0, cx0, cy0);
          if (q === 0) path.moveTo(p[0], p[1]);
          else path.lineTo(p[0], p[1]);
        }
        path.close();
        paint.setColor(kind[i] === 2 ? Float32Array.of(0.16, 0.12, 0.31, 0.22) : Float32Array.of(0.43, 0.31, 0.78, 0.26));
        cv.drawPath(path, paint);
        continue;
      }
      // 1월 빌딩부터 차례로 솟는다
      const local = Math.max(0, Math.min(1, gr * 1.4 - (i / n) * 0.4));
      const e = 1 - Math.pow(1 - local, 3);
      const h = Math.max(0.05, hu[i] * (0.15 + 0.85 * e));
      const tip = TIP * Math.min(1, 0.4 + h / 2);
      for (let q = 0; q < 6; q++) {
        const a = Math.PI / 6 + (q * Math.PI) / 3;
        const vx = x + RAD * Math.cos(a);
        const vz = z + RAD * Math.sin(a);
        const p0 = proj(vx, 0, vz, cyaw, syaw, cp, sp, f0, cx0, cy0);
        const p1 = proj(vx, h, vz, cyaw, syaw, cp, sp, f0, cx0, cy0);
        bx[q] = p0[0];
        by[q] = p0[1];
        tx[q] = p1[0];
        ty[q] = p1[1];
      }
      const apex = proj(x, h + tip, z, cyaw, syaw, cp, sp, f0, cx0, cy0);
      apx = apex[0];
      apy = apex[1];
      // 면 법선(월드) → 화면 공간
      const tl = Math.sqrt(tip * tip + AP * AP);
      for (let fi = 0; fi < 12; fi++) {
        const a = Math.PI / 6 + (((fi % 6) + 0.5) * Math.PI) / 3;
        let wx = Math.cos(a);
        let wy = 0;
        let wz = Math.sin(a);
        if (fi >= 6) {
          wx *= tip / tl;
          wz *= tip / tl;
          wy = AP / tl;
        }
        const ncx = wx * cyaw - wz * syaw;
        const ncz = wx * syaw + wz * cyaw;
        fny[fi] = wy * cp + ncz * sp;
        fnz[fi] = ncz * cp - wy * sp;
        fnx[fi] = ncx;
      }
      const cr = r[i];
      const cg = g[i];
      const cb = b[i];
      // 유리라 뒷면도 비친다: 등진 면을 먼저 옅게
      edge.setStrokeWidth(0.6);
      edge.setColor(Float32Array.of(Math.min(1, cr * 1.6 + 0.16), Math.min(1, cg * 1.6 + 0.16), Math.min(1, cb * 1.6 + 0.16), 0.2));
      for (let fi = 0; fi < 12; fi++) {
        if (fnz[fi] < 0) continue;
        const hue = gemHue(Math.atan2(fny[fi], fnx[fi]) * 57.3 + yawDeg + i * 9 + t * 30 + 90);
        const c = hsl(hue, 0.9, 0.7);
        face(fi);
        paint.setColor(Float32Array.of(c[0], c[1], c[2], 0.07));
        cv.drawPath(path, paint);
        cv.drawPath(path, edge);
      }
      // 속에서 올라오는 빛 줄기
      const b0 = proj(x, 0, z, cyaw, syaw, cp, sp, f0, cx0, cy0);
      const b1 = proj(x, h + tip * 0.7, z, cyaw, syaw, cp, sp, f0, cx0, cy0);
      beam.setStrokeWidth(Math.max(0.8, (f0 / b0[2]) * 0.16));
      beam.setColor(Float32Array.of(Math.min(1, cr * 1.6 + 0.32), Math.min(1, cg * 1.6 + 0.32), Math.min(1, cb * 1.6 + 0.32), 0.3));
      cv.drawLine(b0[0], b0[1], b1[0], b1[1], beam);
      // 마주 보는 면: 빛 받은 만큼 밝게, 모서리에 무지개(분산) 빛
      edge.setStrokeWidth(0.9);
      for (let fi = 0; fi < 12; fi++) {
        const vx = fnx[fi];
        const vy = fny[fi];
        const vz = fnz[fi];
        if (vz >= 0) continue;
        const isTip = fi >= 6;
        const lam = Math.max(0, vx * LX + vy * LY + vz * LZ);
        const fres = 1 - Math.abs(vz);
        const hue = gemHue(Math.atan2(vy, vx) * 57.3 + yawDeg + i * 9 + t * 30);
        const m = (isTip ? 1.3 : 0.9) * (0.5 + 0.7 * lam);
        face(fi);
        paint.setColor(Float32Array.of(Math.min(1, cr * m + 0.06), Math.min(1, cg * m + 0.06), Math.min(1, cb * m + 0.06), isTip ? 0.5 : 0.3));
        cv.drawPath(path, paint);
        const ec = hsl(hue, 1, 0.74);
        edge.setColor(Float32Array.of(ec[0], ec[1], ec[2], 0.3 + 0.6 * fres));
        cv.drawPath(path, edge);
        const sdot = Math.max(0, vx * HX + vy * HY + vz * HZ);
        const sv = Math.pow(sdot, 26) * (0.7 + 0.3 * Math.sin(t * 2 + i + fi));
        if (sv > 0.12) {
          const sc = hsl(hue, 1, 0.82);
          shine.setColor(Float32Array.of(sc[0], sc[1], sc[2], sv * 0.5));
          cv.drawPath(path, shine);
          const bc = hsl(hue, 1, 0.72);
          bloom.setColor(Float32Array.of(bc[0], bc[1], bc[2], Math.min(1, sv * 0.8)));
          cv.drawPath(path, bloom);
        }
      }
      // 높은 크리스탈 끝에서 가끔 별빛이 반짝인다
      if (hours[i] > 3 && local >= 1) {
        const tw = Math.sin(t * 1.3 + i * 7.13);
        if (tw > 0.9) {
          const L = 4 + (tw - 0.9) * 110;
          const d = L * 0.38;
          glint.setColor(Float32Array.of(0.95, 0.91, 1, Math.min(1, (tw - 0.9) * 14)));
          glint.setStrokeWidth(1.2);
          cv.drawLine(apx - L, apy, apx + L, apy, glint);
          cv.drawLine(apx, apy - L, apx, apy + L, glint);
          glint.setStrokeWidth(0.8);
          cv.drawLine(apx - d, apy - d, apx + d, apy + d, glint);
          cv.drawLine(apx + d, apy - d, apx - d, apy + d, glint);
          cv.drawCircle(apx, apy, 1.4, glint);
          glint.setStrokeWidth(1.2);
        }
      }
    }

    // 도시 위로 떠오르는 빛 가루
    for (let q = 0; q < MOTES; q++) {
      const sd = Math.abs(Math.sin(q * 91.7) * 43758.5453) % 1;
      const sd2 = Math.abs(Math.sin(q * 17.3) * 12345.678) % 1;
      const life = (t * (0.08 + sd2 * 0.08) + sd) % 1;
      const mx = W * (0.12 + 0.76 * sd2) + Math.sin(t * 0.7 + q) * 6;
      const my = H * (0.82 - life * 0.75);
      const al = Math.sin(life * Math.PI) * (0.35 + 0.5 * sd);
      glint.setColor(Float32Array.of(0.85 + 0.15 * sd, 0.6 + 0.3 * sd2, 1, al));
      cv.drawCircle(mx, my, 0.8 + sd * 1.4, glint);
    }

    // 고른 빌딩 꼭대기 고리
    const pi = picked.value;
    if (pi >= 0 && pi < n && kind[pi] === 1 && gr > 0.6) {
      const k = (t % 1.8) / 1.8;
      const top = proj(OX + gx[pi] * S + 0.5, hu[pi] + TIP + 0.4, OZ - gz[pi] * S + 0.5, cyaw, syaw, cp, sp, f0, cx0, cy0);
      const ring = Skia.Paint();
      ring.setAntiAlias(true);
      ring.setStyle(1);
      ring.setStrokeWidth(2);
      ring.setColor(Float32Array.of(1, 1, 1, 1 - k));
      cv.drawCircle(top[0], top[1], 4 + k * 16, ring);
      ring.setColor(Float32Array.of(1, 1, 1, 1));
      ring.setStyle(0);
      cv.drawCircle(top[0], top[1], 3, ring);
    }
    return rec.finishRecordingAsPicture();
  }, [city, W, H]);

  const pan = Gesture.Pan()
    .onBegin(() => {
      dragging.value = true;
      vel.value = 0;
    })
    .onChange((e) => {
      yaw.value += e.changeX * 0.008;
      vel.value = e.changeX * 0.008;
      pitch.value = Math.max(0.3, Math.min(1.45, pitch.value + e.changeY * 0.004));
    })
    .onFinalize(() => {
      dragging.value = false;
    });
  const pinch = Gesture.Pinch()
    .onStart(() => {
      zoomStart.value = zoom.value;
    })
    .onUpdate((e) => {
      zoom.value = Math.max(0.7, Math.min(2.4, zoomStart.value * e.scale));
    });
  const tap = Gesture.Tap().onEnd((e) => {
    // 누른 곳에 가장 가까운 빌딩 꼭대기(앞쪽 우선)
    const cyaw = Math.cos(yaw.value);
    const syaw = Math.sin(yaw.value);
    const cp = Math.cos(pitch.value);
    const sp = Math.sin(pitch.value);
    const f0 = W * 0.95 * (CAM / 52) * zoom.value;
    let bestI = -1;
    let bestScore = 1e9;
    for (let i = 0; i < n; i++) {
      if (kind[i] !== 1) continue;
      const x = OX + gx[i] * S + 0.5;
      const z = OZ - gz[i] * S + 0.5;
      const top = proj(x, hu[i] + TIP, z, cyaw, syaw, cp, sp, f0, W / 2, H * CY);
      const base = proj(x, 0, z, cyaw, syaw, cp, sp, f0, W / 2, H * CY);
      // 꼭대기~바닥 선분까지 거리
      const vx = base[0] - top[0];
      const vy = base[1] - top[1];
      const L = vx * vx + vy * vy || 1;
      const u = Math.max(0, Math.min(1, ((e.x - top[0]) * vx + (e.y - top[1]) * vy) / L));
      const dx = e.x - (top[0] + vx * u);
      const dy = e.y - (top[1] + vy * u);
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 14) continue;
      const score = dist + (top[2] - CAM) * 0.5;
      if (score < bestScore) {
        bestScore = score;
        bestI = i;
      }
    }
    if (bestI >= 0) {
      picked.value = bestI;
      runOnJS(onPick)(bestI);
    }
  });
  const gesture = Gesture.Race(Gesture.Simultaneous(pan, pinch), tap);


  return (
    <GestureDetector gesture={gesture}>
      <Canvas style={{ width: W, height: H }}>
        <Rect x={0} y={0} width={W} height={H}>
          <LinearGradient start={vec(0, 0)} end={vec(0, H)} colors={SKY_COLORS} />
        </Rect>
        <Rect x={0} y={0} width={W} height={H}>
          <RadialGradient c={vec(W / 2, H * CY)} r={W * 0.7} colors={[`${GLOW}55`, `${GLOW}18`, '#00000000']} />
        </Rect>
        <Picture picture={picture} />
      </Canvas>
    </GestureDetector>
  );
}

export default function FocusCityModal({ visible, onClose, year, yearData }: Props) {
  const { width, height: winH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const city = useMemo(() => buildCity(year, yearData), [year, yearData]);
  const [pick, setPick] = useState(city.best);
  useEffect(() => setPick(city.best), [city]);
  const onPick = (i: number) => {
    setPick(i);
    Haptics.selectionAsync();
  };
  const thisYear = new Date().getFullYear();
  const ramp = rampStops();

  // fullScreen 방식은 닫을 때 뒤 화면 위쪽 레이아웃이 어긋나서, 뒤 화면을 그대로 두고 덮는 방식으로 띄운다
  return (
    <AppModal visible={visible} transparent statusBarTranslucent animationType="slide" onRequestClose={onClose}>
      <GestureHandlerRootView style={[styles.root, { backgroundColor: SKY_COLORS[2] }]}>
        <View style={[styles.top, { paddingTop: insets.top + 10 }]}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.eyebrow, { color: ramp[ramp.length - 2] }]}>FOCUS CITY {year}</Text>
            <Text style={styles.title}>{year === thisYear ? '올해 내가 지은 도시' : `${year}년에 지은 도시`}</Text>
          </View>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="닫기" hitSlop={10}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
        </View>
        <Text style={styles.desc}>잔디 한 칸이 빌딩 하나, 한 달이 한 블록이에요. 오래 몰입한 날일수록 높이 솟아요.</Text>

        <View>
          {visible && <CityCanvas city={city} width={width} height={Math.round(Math.max(width * 0.95, Math.min(width * 1.3, winH - insets.top - insets.bottom - 330)))} onPick={onPick} />}
          <View style={styles.picked} pointerEvents="none">
            {pick >= 0 ? (
              <>
                <Text style={styles.pickedLabel}>{pick === city.best ? '가장 높은 빌딩' : '고른 빌딩'}</Text>
                <Text style={styles.pickedValue}>{fmtHours(city.sec[pick])}</Text>
                <Text style={styles.pickedLabel}>
                  {fmtDate(city.dates[pick])} · {Math.floor(city.sec[pick] / FLOOR_SEC)}층
                </Text>
              </>
            ) : (
              <Text style={styles.pickedLabel}>아직 지은 빌딩이 없어요.{'\n'}타이머를 켜면 첫 빌딩이 올라가요.</Text>
            )}
          </View>
          <Text style={styles.hint} pointerEvents="none">
            좌우로 밀어 돌리기 · 위아래로 기울이기 · 두 손가락 확대
          </Text>
        </View>

        <View style={styles.stats}>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{city.built}</Text>
            <Text style={styles.statLabel}>지은 빌딩</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{city.floors.toLocaleString()}</Text>
            <Text style={styles.statLabel}>총 층수</Text>
          </View>
          <View style={styles.stat}>
            <Text style={styles.statValue}>{city.streak}일</Text>
            <Text style={styles.statLabel}>최장 연속 공사</Text>
          </View>
        </View>
        <View style={styles.legend}>
          <Text style={styles.legendText}>짧게</Text>
          {ramp.map((c) => (
            <View key={c} style={[styles.legendCell, { backgroundColor: c }]} />
          ))}
          <Text style={styles.legendText}>오래</Text>
        </View>
        <Text style={styles.note}>1층 = 몰입 20분 · 12시간부터는 같은 높이</Text>
      </GestureHandlerRootView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'flex-start', paddingHorizontal: 20 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 3 },
  title: { color: '#fff', fontSize: 26, fontWeight: '800', marginTop: 4, letterSpacing: -0.5 },
  close: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  desc: { color: 'rgba(230,226,255,0.75)', fontSize: 13, lineHeight: 20, paddingHorizontal: 20, marginTop: 6 },
  picked: {
    position: 'absolute', left: 16, top: 12, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14,
    backgroundColor: 'rgba(6,4,26,0.6)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)', minWidth: 140,
  },
  pickedLabel: { color: 'rgba(230,226,255,0.8)', fontSize: 12, lineHeight: 17 },
  pickedValue: { color: '#fff', fontSize: 19, fontWeight: '800', marginVertical: 2 },
  hint: { position: 'absolute', left: 0, right: 0, bottom: 8, textAlign: 'center', fontSize: 11, color: 'rgba(230,226,255,0.6)' },
  stats: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, marginTop: 10 },
  stat: {
    flex: 1, padding: 12, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.08)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
  },
  statValue: { color: '#fff', fontSize: 19, fontWeight: '800' },
  statLabel: { color: 'rgba(230,226,255,0.7)', fontSize: 11, marginTop: 2 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 20, marginTop: 14 },
  legendCell: { flex: 1, height: 8, borderRadius: 4 },
  note: { color: 'rgba(230,226,255,0.5)', fontSize: 11, paddingHorizontal: 20, marginTop: 8 },
  legendText: { color: 'rgba(230,226,255,0.7)', fontSize: 11, marginHorizontal: 4 },
});
