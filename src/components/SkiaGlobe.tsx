// 세계시계 지구본 (Skia 셰이더판) — 화면 점마다 "여기는 지구의 어느 위도·경도인가"를 GPU 가 계산해
// 낮 위성사진(Blue Marble)과 밤 도시 불빛(Black Marble)을 해 위치에 맞춰 섞는다.
// 해 질 녘 주황 띠, 대기 빛, 바다 햇빛 반사, 배경 별, 자동 회전·관성, 고른 도시 고리, 서울→도시 항로 점선까지.
// 회전은 Reanimated 프레임 콜백(UI 스레드)에서만 바뀌어 JS 가 바빠도 끊기지 않는다.
import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  Canvas,
  DashPathEffect,
  Fill,
  FilterMode,
  MipmapMode,
  ImageShader,
  Path,
  Shader,
  Skia,
  useImage,
} from '@shopify/react-native-skia';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withRepeat,
  cancelAnimation,
  withTiming,
} from 'react-native-reanimated';
import { colors, themeName } from '../theme/colors';
import { skiaAvailable } from '../lib/skiaReady';
import type { City } from '../lib/worldClock';

// 네이티브는 require 가 숫자(에셋 ID), 웹은 { uri } 객체라 웹이면 주소만 넘긴다
function assetSrc(m: number | { uri: string }): number | string {
  return typeof m === 'object' && m && 'uri' in m ? m.uri : m;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const DAY_TEX = assetSrc(require('../../assets/earth/day.jpg'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const NIGHT_TEX = assetSrc(require('../../assets/earth/night.jpg'));

const SKSL = `
uniform shader dayTex;
uniform shader nightTex;
uniform float2 center;
uniform float radius;
uniform float lon0;
uniform float lat0;
uniform float3 sun;
uniform float time;
uniform float3 rim;
uniform float3 glow;
uniform float stars;
uniform float2 dayRes;
uniform float2 nightRes;

const float PI = 3.14159265;

float hash(float2 p) { return fract(sin(dot(p, float2(12.9898, 78.233))) * 43758.5453); }

half4 main(float2 pos) {
  float2 q = (pos - center) / radius;
  float d = length(q);

  // 배경 별: 5pt 칸마다 일부만 별, 천천히 반짝인다. 가장자리로 갈수록 흐려져 네모 경계가 안 보인다.
  float4 bg = float4(0.0);
  if (stars > 0.5) {
    float2 cell = floor(pos / 5.0);
    float h = hash(cell);
    if (h > 0.978) {
      float2 sp = (cell + 0.5 + (float2(hash(cell + 1.7), hash(cell + 3.1)) - 0.5) * 0.6) * 5.0;
      float sd = length(pos - sp);
      float tw = 0.5 + 0.5 * sin(time * (0.7 + h * 2.0) + h * 60.0);
      float a = (1.0 - smoothstep(0.0, 1.4, sd)) * (0.35 + 0.65 * tw) * ((h - 0.978) / 0.022);
      float fade = 1.0 - smoothstep(0.8, 1.0, length(pos - center) / center.x);
      a *= fade;
      bg = float4(a, a, a, a);
    }
  }

  // 지구 밖: 대기 빛
  if (d > 1.0) {
    float g = exp(-(d - 1.0) * 11.0) * 0.6;
    return half4(float4(glow * g, g) + bg * (1.0 - g));
  }

  // 화면 점 → 구 위의 점(보는 쪽 좌표) → 지구 고정 좌표
  float z = sqrt(max(0.0, 1.0 - d * d));
  float3 v = float3(q.x, -q.y, z);
  float ca = cos(-lat0);
  float sa = sin(-lat0);
  float3 a1 = float3(v.x, v.y * ca - v.z * sa, v.y * sa + v.z * ca);
  float cb = cos(lon0);
  float sb = sin(lon0);
  float3 e = float3(a1.x * cb + a1.z * sb, a1.y, -a1.x * sb + a1.z * cb);

  float lat = asin(clamp(e.y, -1.0, 1.0));
  float lon = atan(e.x, e.z);
  float2 uv = float2((lon + PI) / (2.0 * PI), (PI * 0.5 - lat) / PI);
  float3 dc = float3(dayTex.eval(uv * dayRes).rgb);
  float3 nc = float3(nightTex.eval(uv * nightRes).rgb);

  float c = dot(e, sun);
  float dayAmt = smoothstep(-0.10, 0.20, c);

  // 밤: 파란 지형은 어둡게, 주황빛 도시 불빛만 키운다
  float lum = max(nc.r - nc.b * 0.35, 0.0);
  float glowL = pow(clamp(lum * 3.2, 0.0, 1.5), 1.25);
  float3 lights = float3(1.0, 0.72, 0.38) * glowL * 1.9 + nc * float3(0.16, 0.20, 0.32);
  float3 dayLit = dc * (0.50 + 0.65 * max(c, 0.0));
  float3 col = mix(lights, dayLit, dayAmt);

  // 해 질 녘 주황 띠
  float tw = exp(-pow(c / 0.10, 2.0));
  col += float3(1.0, 0.42, 0.12) * tw * 0.20;

  // 바다 햇빛 반사
  float3 viewE = float3(ca * sb, -sa, ca * cb);
  float3 hv = normalize(sun + viewE);
  float dl = dot(dc, float3(0.3, 0.5, 0.2));
  float ocean = smoothstep(0.05, 0.0, dc.r - dc.b * 0.55) * smoothstep(0.45, 0.25, dl);
  float nh = max(dot(e, hv), 0.0);
  float spec = (pow(nh, 30.0) * 0.30 + pow(nh, 6.0) * 0.025) * ocean * dayAmt;
  col += float3(1.0, 0.93, 0.82) * spec;

  // 가장자리 대기(프레넬)
  float fr = pow(1.0 - z, 2.4);
  col = mix(col, rim, fr * 0.6);

  float edge = 1.0 - smoothstep(1.0 - 1.4 / radius, 1.0, d);
  return half4(float4(col * edge, edge) + bg * (1.0 - edge));
}
`;

// 셰이더는 처음 그릴 때 만든다(웹에서 CanvasKit 로드 실패 시 모듈 로드만으로 크래시하지 않게)
let globeFx: ReturnType<typeof Skia.RuntimeEffect.Make> | undefined;
function getEffect() {
  if (globeFx === undefined) {
    globeFx = skiaAvailable ? Skia.RuntimeEffect.Make(SKSL) : null;
    if (skiaAvailable && !globeFx) console.warn('[SkiaGlobe] 셰이더 컴파일 실패');
  }
  return globeFx;
}
const SAMPLING = { filter: FilterMode.Linear, mipmap: MipmapMode.None };

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}

// 테마별 대기 색: rim = 지구 가장자리, glow = 바깥 빛
const LOOK = {
  basic: { rim: hexRgb('#9CC8FF'), glow: hexRgb('#5FA0F0'), stars: 0, label: '#FFFFFF' },
  glass: { rim: hexRgb('#FFB27A'), glow: hexRgb('#FF8A3D'), stars: 1, label: '#FFFFFF' },
  neon: { rim: hexRgb('#FF4FD8'), glow: hexRgb('#22D3FF'), stars: 1, label: '#FFFFFF' },
}[themeName];

const DEG = Math.PI / 180;
const AUTO_SPEED = -5; // 도/초. 지구 자전 방향(정면 경도가 서쪽으로 흐른다)
const IDLE_MS = 3000;
const clampTilt = (t: number) => {
  'worklet';
  return Math.max(-60, Math.min(60, t));
};
const wrap180 = (x: number) => {
  'worklet';
  let r = ((x + 180) % 360 + 360) % 360 - 180;
  if (r === -180) r = 180;
  return r;
};

// 지구 고정 좌표 → 화면. z>0 이면 앞면.
function project(lat: number, lon: number, lon0: number, lat0: number) {
  'worklet';
  const cl = Math.cos(lat * DEG);
  const ex = cl * Math.sin(lon * DEG);
  const ey = Math.sin(lat * DEG);
  const ez = cl * Math.cos(lon * DEG);
  // Ry(-lon0)
  const b = -lon0 * DEG;
  const x1 = ex * Math.cos(b) + ez * Math.sin(b);
  const z1 = -ex * Math.sin(b) + ez * Math.cos(b);
  // Rx(lat0)
  const a = lat0 * DEG;
  const y2 = ey * Math.cos(a) - z1 * Math.sin(a);
  const z2 = ey * Math.sin(a) + z1 * Math.cos(a);
  return { x: x1, y: y2, z: z2 };
}

interface Props {
  size: number;
  cities: City[];
  selectedId: string | null;
  focus: { lat: number; lon: number } | null;
  subsolar: [number, number]; // [위도, 경도]
  active?: boolean; // false 면 회전·셰이더 갱신을 멈춘다(다른 탭)
}

interface Mark {
  x: number;
  y: number;
  vis: number; // 0~1 (뒷면 가까이에서 흐려짐)
  label: boolean;
}

export default function SkiaGlobe({ size, cities, selectedId, focus, subsolar, active = true }: Props) {
  const day = useImage(DAY_TEX);
  const night = useImage(NIGHT_TEX);

  const R = size / 2 - 16; // 대기 빛 자리를 남긴다
  const C = size / 2;

  // 회전 상태(UI 스레드)
  const lon0 = useSharedValue(focus ? focus.lon : 127);
  const lat0 = useSharedValue(focus ? clampTilt(focus.lat * 0.6) : 20);
  const vel = useSharedValue(0); // 도/초
  const dragging = useSharedValue(false);
  const lastTouch = useSharedValue(0);
  const clock = useSharedValue(0);
  const fAct = useSharedValue(0); // 도시 고르기 애니메이션 진행 중
  const fT = useSharedValue(0);
  const fFromL = useSharedValue(0);
  const fToL = useSharedValue(0);
  const fFromT = useSharedValue(0);
  const fToT = useSharedValue(0);
  const tiltHome = useSharedValue(20);

  const sunLat = useSharedValue(subsolar[0]);
  const sunLon = useSharedValue(subsolar[1]);
  useEffect(() => {
    sunLat.value = subsolar[0];
    sunLon.value = subsolar[1];
  }, [subsolar[0], subsolar[1]]);

  // 도시를 고르면 짧은 쪽으로 0.9초에 돌아가고, 6초 동안 멈춰 있다가 다시 자동 회전
  useEffect(() => {
    if (!focus) return;
    fFromL.value = lon0.value;
    fToL.value = lon0.value + wrap180(focus.lon - lon0.value);
    fFromT.value = lat0.value;
    fToT.value = clampTilt(focus.lat * 0.6);
    tiltHome.value = fToT.value;
    fT.value = 0;
    fAct.value = 1;
    vel.value = 0;
    lastTouch.value = Date.now() + 3000;
  }, [focus?.lat, focus?.lon]);

  // 다른 탭으로 가면(active=false) 프레임 콜백을 멈춰 GPU·배터리를 아낀다
  const frameCb = useFrameCallback((f) => {
    'worklet';
    const dt = Math.min(0.05, (f.timeSincePreviousFrame ?? 16) / 1000);
    clock.value += dt;
    if (dragging.value) return;
    if (fAct.value) {
      fT.value = Math.min(1, fT.value + dt / 0.9);
      const t = fT.value;
      const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      lon0.value = fFromL.value + (fToL.value - fFromL.value) * e;
      lat0.value = fFromT.value + (fToT.value - fFromT.value) * e;
      if (t >= 1) fAct.value = 0;
      return;
    }
    // 관성 → 손을 뗀 지 3초 지나면 자동 회전 속도로 부드럽게 합류
    const idle = Date.now() - lastTouch.value > IDLE_MS;
    const target = idle ? AUTO_SPEED : 0;
    const k = idle ? 1 - Math.exp(-dt * 0.8) : 1 - Math.exp(-dt * 2.2);
    vel.value += (target - vel.value) * k;
    lon0.value = wrap180(lon0.value + vel.value * dt);
    // 기울기는 천천히 원래 자리로
    lat0.value += (tiltHome.value - lat0.value) * (1 - Math.exp(-dt * 1.2));
  }, active);
  useEffect(() => {
    frameCb.setActive(active);
  }, [active, frameCb]);

  const degPerPx = 57.3 / R;
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-6, 6])
        .failOffsetY([-14, 14])
        .onBegin(() => {
          dragging.value = true;
          fAct.value = 0;
          vel.value = 0;
        })
        .onChange((e) => {
          lon0.value = wrap180(lon0.value - e.changeX * degPerPx);
          lastTouch.value = Date.now();
        })
        .onEnd((e) => {
          vel.value = Math.max(-400, Math.min(400, -e.velocityX * degPerPx));
          lastTouch.value = Date.now();
        })
        .onFinalize(() => {
          dragging.value = false;
        }),
    [degPerPx],
  );

  const uniforms = useDerivedValue(() => {
    const sl = sunLat.value * DEG;
    const so = sunLon.value * DEG;
    return {
      center: [C, C],
      radius: R,
      lon0: lon0.value * DEG,
      lat0: lat0.value * DEG,
      sun: [Math.cos(sl) * Math.sin(so), Math.sin(sl), Math.cos(sl) * Math.cos(so)],
      time: clock.value,
      rim: LOOK.rim,
      glow: LOOK.glow,
      stars: LOOK.stars,
      dayRes: [day?.width() ?? 2048, day?.height() ?? 1024],
      nightRes: [night?.width() ?? 2048, night?.height() ?? 1024],
    };
  }, [day, night, C, R]);

  // 도시 위치·이름 표시 여부(고른 도시 먼저, 이미 붙은 이름과 30pt 안이면 점만)
  const cityPts = useMemo(() => cities.map((c) => ({ id: c.id, lat: c.lat, lon: c.lon })), [cities]);
  const selIdx = cities.findIndex((c) => c.id === selectedId);
  const marks = useDerivedValue<Mark[]>(() => {
    const out: Mark[] = cityPts.map((c) => {
      const p = project(c.lat, c.lon, lon0.value, lat0.value);
      return { x: C + p.x * R, y: C - p.y * R, vis: Math.max(0, Math.min(1, (p.z - 0.05) / 0.15)), label: false };
    });
    const order = out.map((_, i) => i);
    if (selIdx >= 0) {
      order.splice(selIdx, 1);
      order.unshift(selIdx);
    }
    const placed: number[] = [];
    for (const i of order) {
      if (out[i].vis < 0.5) continue;
      let ok = true;
      for (const j of placed) {
        if (Math.hypot(out[i].x - out[j].x, out[i].y - out[j].y) < 30) {
          ok = false;
          break;
        }
      }
      if (ok) {
        out[i].label = true;
        placed.push(i);
      }
    }
    return out;
  }, [cityPts, selIdx, C, R]);

  // 집 도시(목록 첫 도시)에서 고른 도시까지 항로: 대권 위로 살짝 뜬 곡선, 점선이 흐른다
  const home = cities[0];
  const dest = selIdx > 0 ? cities[selIdx] : null;
  const arc = useDerivedValue(() => {
    const path = Skia.Path.Make();
    if (!home || !dest) return path;
    const a = project(home.lat, home.lon, 0, 0);
    const b = project(dest.lat, dest.lon, 0, 0);
    const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
    const ang = Math.acos(dot);
    if (ang < 0.01) return path;
    // 대기 빛 여백(16pt) 안에서만 떠야 캔버스 밖으로 안 잘린다
    const lift = Math.min(0.03 + 0.05 * Math.min(1, ang / 2), 14 / R);
    const N = 64;
    let pen = false;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const s1 = Math.sin((1 - t) * ang) / Math.sin(ang);
      const s2 = Math.sin(t * ang) / Math.sin(ang);
      const px = a.x * s1 + b.x * s2;
      const py = a.y * s1 + b.y * s2;
      const pz = a.z * s1 + b.z * s2;
      const h = 1 + lift * Math.sin(Math.PI * t);
      const lat = Math.asin(Math.max(-1, Math.min(1, py)));
      const lon = Math.atan2(px, pz);
      const p = project(lat / DEG, lon / DEG, lon0.value, lat0.value);
      const x = p.x * h;
      const y = p.y * h;
      const z = p.z * h;
      const visible = z > 0 || x * x + y * y > 1;
      const sx = C + x * R;
      const sy = C - y * R;
      if (visible) {
        if (pen) path.lineTo(sx, sy);
        else path.moveTo(sx, sy);
        pen = true;
      } else pen = false;
    }
    return path;
  }, [home?.id, dest?.id, C, R]);
  const dashPhase = useDerivedValue(() => -clock.value * 28);

  const EFFECT = getEffect();
  if (!EFFECT || !day || !night) {
    return <View style={{ width: size, height: size }} />;
  }

  return (
    <GestureDetector gesture={pan}>
      <View style={{ width: size, height: size }}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Fill>
            <Shader source={EFFECT} uniforms={uniforms}>
              <ImageShader image={day} tx="repeat" ty="clamp" sampling={SAMPLING} />
              <ImageShader image={night} tx="repeat" ty="clamp" sampling={SAMPLING} />
            </Shader>
          </Fill>
          <Path path={arc} style="stroke" strokeWidth={2} strokeCap="round" color={colors.primary} opacity={0.95}>
            <DashPathEffect intervals={[7, 6]} phase={dashPhase} />
          </Path>
        </Canvas>
        {cities.map((c, i) => (
          <CityMarker key={c.id} index={i} name={c.name} selected={c.id === selectedId} active={active} marks={marks} />
        ))}
      </View>
    </GestureDetector>
  );
}

function CityMarker({
  index,
  name,
  selected,
  active,
  marks,
}: {
  index: number;
  name: string;
  selected: boolean;
  active: boolean;
  marks: SharedValue<Mark[]>;
}) {
  const pulse = useSharedValue(0);
  // 선택 도시 펄스는 탭이 보일 때만 반복한다(다른 탭이면 멈춤)
  useEffect(() => {
    cancelAnimation(pulse);
    pulse.value = 0;
    if (selected && active) {
      pulse.value = withRepeat(withTiming(1, { duration: 1600, easing: Easing.out(Easing.quad) }), -1, false);
    }
  }, [selected, active]);

  const wrap = useAnimatedStyle(() => {
    const m = marks.value[index];
    if (!m) return { opacity: 0 };
    return { opacity: m.vis, transform: [{ translateX: m.x }, { translateY: m.y }] };
  });
  const labelStyle = useAnimatedStyle(() => ({ opacity: marks.value[index]?.label ? 1 : 0 }));
  const ring = useAnimatedStyle(() => ({
    opacity: selected ? 0.8 * (1 - pulse.value) : 0,
    transform: [{ scale: 0.6 + pulse.value * 2.4 }],
  }));

  return (
    <Animated.View pointerEvents="none" style={[styles.marker, wrap]}>
      <Animated.View style={[styles.ring, { borderColor: colors.primary }, ring]} />
      <View
        style={[
          styles.dot,
          selected
            ? { width: 10, height: 10, borderRadius: 5, marginLeft: -5, marginTop: -5, backgroundColor: colors.primary, borderWidth: 1.5, borderColor: '#fff' }
            : { backgroundColor: LOOK.label },
        ]}
      />
      <Animated.View style={[styles.labelBox, labelStyle]}>
        <Text numberOfLines={1} style={[styles.label, { color: LOOK.label, fontSize: selected ? 13 : 11, fontWeight: selected ? '800' : '600' }]}>
          {name}
        </Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  marker: { position: 'absolute', left: 0, top: 0, width: 0, height: 0 },
  dot: { position: 'absolute', width: 7, height: 7, borderRadius: 3.5, marginLeft: -3.5, marginTop: -3.5 },
  ring: { position: 'absolute', width: 16, height: 16, borderRadius: 8, marginLeft: -8, marginTop: -8, borderWidth: 2 },
  labelBox: { position: 'absolute', left: 9, top: -9, width: 120, height: 20 },
  label: {
    textShadowColor: 'rgba(0,0,0,0.55)',
    textShadowRadius: 3,
    textShadowOffset: { width: 0, height: 1 },
  },
});
