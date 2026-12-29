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
// 유리 빌딩: 면은 많이 비치고 모서리만 빛난다 — 뒤 빌딩·별빛이 겹쳐 보인다
const BACK_ALPHA = 0.14;
const SIDE_ALPHA = 0.3;
const TOP_ALPHA = 0.42;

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
    edge.setStrokeWidth(0.8);
    const glint = Skia.Paint();
    glint.setAntiAlias(true);
    glint.setStrokeWidth(1.2);
    glint.setBlendMode(BlendMode.Plus);
    const path = Skia.Path.Make();
    const px: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
    const py: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
    const pz: number[] = [0, 0, 0, 0, 0, 0, 0, 0];
    const SIDES = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const SHADE = [0.55, 0.78, 0.55, 0.78];
    const fill = (fc: number[], s: number, i: number, a: number) => {
      path.rewind();
      path.moveTo(px[fc[0]], py[fc[0]]);
      path.lineTo(px[fc[1]], py[fc[1]]);
      path.lineTo(px[fc[2]], py[fc[2]]);
      path.lineTo(px[fc[3]], py[fc[3]]);
      path.close();
      paint.setColor(Float32Array.of(Math.min(1, r[i] * s), Math.min(1, g[i] * s), Math.min(1, b[i] * s), kind[i] === 2 ? 0.4 : a));
      cv.drawPath(path, paint);
    };

    for (let k = 0; k < n; k++) {
      const i = order[k];
      const x0 = OX + gx[i] * S;
      const z0 = OZ - gz[i] * S;
      const x1 = x0 + CELL;
      const z1 = z0 + CELL;
      // 1월 빌딩부터 차례로 솟는다
      const local = Math.max(0, Math.min(1, gr * 1.4 - (i / n) * 0.4));
      const e = 1 - Math.pow(1 - local, 3);
      const h = kind[i] === 1 ? Math.max(0.05, hu[i] * (0.15 + 0.85 * e)) : hu[i];
      const X = [x0, x1, x1, x0];
      const Z = [z0, z0, z1, z1];
      for (let q = 0; q < 8; q++) {
        const p = proj(X[q % 4], q < 4 ? 0 : h, Z[q % 4], cyaw, syaw, cp, sp, f0, cx0, cy0);
        px[q] = p[0];
        py[q] = p[1];
        pz[q] = p[2];
      }
      if (kind[i] === 1) {
        // 마주 보는 두 면 중 가까운 쪽만 보인다
        const d = SIDES.map((fc) => pz[fc[0]] + pz[fc[1]] + pz[fc[2]] + pz[fc[3]]);
        const a = d[0] < d[2] ? 0 : 2;
        const c = d[1] < d[3] ? 1 : 3;
        const first = d[a] > d[c] ? a : c;
        const second = first === a ? c : a;
        // 유리라서 뒷면도 비친다: 먼 두 면을 먼저 옅게 그린다
        edge.setColor(Float32Array.of(Math.min(1, r[i] * 1.6 + 0.25), Math.min(1, g[i] * 1.6 + 0.2), Math.min(1, b[i] * 1.4 + 0.35), 0.22));
        for (const fi of [(a + 2) % 4, (c + 2) % 4]) {
          fill(SIDES[fi], SHADE[fi], i, BACK_ALPHA);
          cv.drawPath(path, edge);
        }
        edge.setColor(Float32Array.of(Math.min(1, r[i] * 1.8 + 0.25), Math.min(1, g[i] * 1.8 + 0.2), Math.min(1, b[i] * 1.6 + 0.35), 0.5));
        for (const fi of [first, second]) {
          fill(SIDES[fi], SHADE[fi], i, SIDE_ALPHA);
          cv.drawPath(path, edge);
          // 창문 불빛: 2시간 넘은 빌딩만, 층마다 깜빡이며 켜진다
          if (hours[i] > 2 && local >= 1) {
            const fc = SIDES[fi];
            const rows = Math.min(6, Math.floor(h / 1.3));
            paint.setColor(Float32Array.of(1, 0.94, 0.78, 0.9));
            for (let row = 0; row < rows; row++) {
              const seed = Math.abs(Math.sin(i * 12.9898 + row * 78.233 + fi * 3.1) * 43758.5453) % 1;
              if (seed < 0.45 + 0.25 * Math.sin(t / 1.8 + i + row)) continue;
              const kk = ((row + 0.5) / rows) * 0.9 + 0.05;
              const lx = px[fc[0]] + (px[fc[3]] - px[fc[0]]) * kk;
              const ly = py[fc[0]] + (py[fc[3]] - py[fc[0]]) * kk;
              const rx = px[fc[1]] + (px[fc[2]] - px[fc[1]]) * kk;
              const ry = py[fc[1]] + (py[fc[2]] - py[fc[1]]) * kk;
              cv.drawCircle((lx + rx) / 2, (ly + ry) / 2, 1.1, paint);
            }
          }
        }
      }
      fill([4, 5, 6, 7], kind[i] === 1 ? 1.2 : 1, i, kind[i] === 1 ? TOP_ALPHA : 1);
      if (kind[i] === 1) {
        // 옥상 테두리를 밝게 그어 빛나는 유리 느낌
        edge.setColor(Float32Array.of(Math.min(1, r[i] * 1.8 + 0.2), Math.min(1, g[i] * 1.8 + 0.2), Math.min(1, b[i] * 1.6 + 0.3), 0.9));
        cv.drawPath(path, edge);
        // 높은 빌딩 옥상에서 가끔 별빛이 반짝인다
        if (hours[i] > 3 && local >= 1) {
          const tw = Math.sin(t * 1.3 + i * 7.13);
          if (tw > 0.93) {
            const sx = (px[4] + px[5] + px[6] + px[7]) / 4;
            const sy = (py[4] + py[5] + py[6] + py[7]) / 4;
            const L = 3 + (tw - 0.93) * 120;
            glint.setColor(Float32Array.of(1, 0.92, 1, Math.min(1, (tw - 0.93) * 18)));
            cv.drawLine(sx - L, sy, sx + L, sy, glint);
            cv.drawLine(sx, sy - L, sx, sy + L, glint);
            cv.drawCircle(sx, sy, 1.6, glint);
          }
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
      const top = proj(OX + gx[pi] * S + 0.5, hu[pi] + 0.4, OZ - gz[pi] * S + 0.5, cyaw, syaw, cp, sp, f0, cx0, cy0);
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
      const top = proj(x, hu[i], z, cyaw, syaw, cp, sp, f0, W / 2, H * CY);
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
