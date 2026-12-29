// 세계시계 지구본 — d3-geo 정사영(orthographic)을 react-native-svg 로 그린다.
// 대륙(world-atlas 110m) + 경위선 + 밤 그림자(태양 반대편 반구) + 도시 표시. 끌어서 돌릴 수 있다.
import { useEffect, useMemo, useRef, useState } from 'react';
import { PanResponder, View } from 'react-native';
import Svg, { Circle, Defs, G, Path, RadialGradient, Stop, Text as SvgText } from 'react-native-svg';
import { geoCircle, geoDistance, geoGraticule10, geoOrthographic, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';
import { colors, themeName } from '../theme/colors';
import type { City } from '../lib/worldClock';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const land110 = require('world-atlas/land-110m.json');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const LAND = feature(land110, land110.objects.land) as any;
const GRATICULE = geoGraticule10();

// 테마별 지구 색
const PALETTE = {
  basic: { ocean: ['#E8F2FF', '#B9D3F2'], land: '#7FA8D8', landStroke: '#5B8AC4', grid: 'rgba(30,60,120,0.12)', night: 'rgba(15,25,60,0.28)', label: '#1E293B' },
  glass: { ocean: ['#3A4FA0', '#0E1238'], land: 'rgba(190,225,255,0.62)', landStroke: 'rgba(255,255,255,0.35)', grid: 'rgba(255,255,255,0.10)', night: 'rgba(4,3,18,0.55)', label: '#FFFFFF' },
  neon: { ocean: ['#1A1460', '#05041A'], land: 'rgba(34,211,255,0.38)', landStroke: 'rgba(92,255,240,0.75)', grid: 'rgba(140,120,255,0.18)', night: 'rgba(3,2,14,0.6)', label: '#FFFFFF' },
}[themeName];

interface Props {
  size: number;
  cities: City[];
  selectedId: string | null;
  focus: { lat: number; lon: number } | null; // 이 지점이 정면에 오게 돌린다
  subsolar: [number, number]; // [위도, 경도]
  active?: boolean; // SkiaGlobe 와 속성을 맞추는 자리(SVG 지구본은 안 씀)
}

const clampPhi = (p: number) => Math.max(-70, Math.min(70, p));

export default function Globe({ size, cities, selectedId, focus, subsolar }: Props) {
  const [rot, setRot] = useState<[number, number]>(() => (focus ? [-focus.lon, clampPhi(-focus.lat * 0.6)] : [-127, -20]));
  const rotRef = useRef(rot);
  rotRef.current = rot;
  const anim = useRef<number | null>(null);

  // 고른 도시로 부드럽게 돌아간다
  useEffect(() => {
    if (!focus) return;
    const from = rotRef.current;
    let toL = -focus.lon;
    const toP = clampPhi(-focus.lat * 0.6);
    // 짧은 쪽으로 돈다
    while (toL - from[0] > 180) toL -= 360;
    while (toL - from[0] < -180) toL += 360;
    const start = Date.now();
    const D = 700;
    if (anim.current) cancelAnimationFrame(anim.current);
    const step = () => {
      const t = Math.min(1, (Date.now() - start) / D);
      const e = 1 - Math.pow(1 - t, 3);
      setRot([from[0] + (toL - from[0]) * e, from[1] + (toP - from[1]) * e]);
      if (t < 1) anim.current = requestAnimationFrame(step);
    };
    anim.current = requestAnimationFrame(step);
    return () => {
      if (anim.current) cancelAnimationFrame(anim.current);
    };
  }, [focus?.lat, focus?.lon]);

  const pan = useRef<[number, number]>([0, 0]);
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) + Math.abs(g.dy) > 4,
        onPanResponderGrant: () => {
          if (anim.current) cancelAnimationFrame(anim.current);
          pan.current = rotRef.current;
        },
        onPanResponderMove: (_, g) => {
          const k = 180 / size;
          setRot([pan.current[0] + g.dx * k, clampPhi(pan.current[1] - g.dy * k)]);
        },
        onPanResponderTerminationRequest: () => false,
      }),
    [size],
  );

  const r = size / 2 - 6;
  const projection = useMemo(
    () => geoOrthographic().scale(r).translate([size / 2, size / 2]).rotate([rot[0], rot[1], 0]).clipAngle(90),
    [r, size, rot[0], rot[1]],
  );
  const path = geoPath(projection);
  const antisolar: [number, number] = [subsolar[1] + 180, -subsolar[0]];
  const night = useMemo(() => geoCircle().center(antisolar).radius(90)(), [antisolar[0], antisolar[1]]);
  const center: [number, number] = [-rot[0], -rot[1]];

  // 앞면 도시만 그린다. 이름은 고른 도시 먼저, 나머지는 이미 붙은 이름과 가까우면(30px) 점만.
  const visible = cities
    .filter((c) => geoDistance([c.lon, c.lat], center) <= Math.PI / 2 - 0.05)
    .map((c) => ({ c, p: projection([c.lon, c.lat]) }))
    .filter((x): x is { c: City; p: [number, number] } => !!x.p)
    .sort((a, b) => (a.c.id === selectedId ? -1 : b.c.id === selectedId ? 1 : 0));
  const labeled: [number, number][] = [];
  const placed = visible.map(({ c, p }) => {
    const label = labeled.every(([x, y]) => Math.hypot(x - p[0], y - p[1]) > 30);
    if (label) labeled.push(p);
    return { c, p, label };
  });

  return (
    <View style={{ width: size, height: size }} {...responder.panHandlers}>
      <Svg width={size} height={size}>
        <Defs>
          <RadialGradient id="ocean" cx="38%" cy="32%" r="75%">
            <Stop offset="0" stopColor={PALETTE.ocean[0]} />
            <Stop offset="1" stopColor={PALETTE.ocean[1]} />
          </RadialGradient>
          <RadialGradient id="rim" cx="50%" cy="50%" r="50%">
            <Stop offset="0.86" stopColor={colors.primary} stopOpacity="0" />
            <Stop offset="1" stopColor={colors.primary} stopOpacity="0.35" />
          </RadialGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} fill="url(#ocean)" />
        <Path d={path(GRATICULE) ?? ''} stroke={PALETTE.grid} strokeWidth={0.6} fill="none" />
        <Path d={path(LAND) ?? ''} fill={PALETTE.land} stroke={PALETTE.landStroke} strokeWidth={0.6} />
        <Path d={path(night) ?? ''} fill={PALETTE.night} />
        <Circle cx={size / 2} cy={size / 2} r={r} fill="url(#rim)" />
        <Circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={colors.line} strokeWidth={1} />
        {placed.map(({ c, p, label }) => {
          const on = c.id === selectedId;
          return (
            <G key={c.id}>
              {on && <Circle cx={p[0]} cy={p[1]} r={10} fill={colors.primary} opacity={0.25} />}
              <Circle cx={p[0]} cy={p[1]} r={on ? 5 : 3.5} fill={on ? colors.primary : PALETTE.label} stroke={on ? '#fff' : 'none'} strokeWidth={1.5} />
              {label && (
                <SvgText x={p[0] + 8} y={p[1] + 4} fontSize={on ? 13 : 11} fontWeight={on ? '700' : '500'} fill={PALETTE.label}>
                  {c.name}
                </SvgText>
              )}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}
