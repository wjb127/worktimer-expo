// 네온 테마 전용 움직이는 배경 두 가지 (목업 timer-3·alarm-3 을 Skia 로 옮김)
// - AuroraRing: 타이머 링 둘레에 오로라가 진행률만큼 밝게 켜지고, 고리 달린 행성이 꼬리를 끌며 돈다
// - SonicNebula: 알람 화면 성운이 숨 쉬듯 일렁이고, 울릴 때는 음파 고리·빛 입자가 퍼진다
// 둘 다 프레임마다 UI 스레드에서 Skia Picture 를 녹화한다. 터치는 받지 않는다(pointerEvents none).
import { useEffect } from 'react';
import { View } from 'react-native';
import { BlendMode, Canvas, Picture, Skia, TileMode, vec } from '@shopify/react-native-skia';
import {
  Easing,
  useDerivedValue,
  useFrameCallback,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { themeName } from '../theme/colors';
import { skiaAvailable } from '../lib/skiaReady';

// 네온 3색 (0~1 RGB): 분홍, 하늘, 보라
const A = [1, 0.31, 0.85];
const B = [0.13, 0.83, 1];
const C = [0.48, 0.36, 1];

export function neonFxEnabled(): boolean {
  return themeName === 'neon' && skiaAvailable;
}

// active 가 false 면(다른 탭·숨김) 프레임 콜백을 멈춰 배터리를 아낀다
function useClock(active: boolean) {
  const clock = useSharedValue(0);
  const cb = useFrameCallback((f) => {
    clock.value += Math.min(0.05, (f.timeSincePreviousFrame ?? 16) / 1000);
  }, active);
  useEffect(() => {
    cb.setActive(active);
  }, [active, cb]);
  return clock;
}

// 고정 난수표(렌더마다 같은 값)
function table(n: number, k: number, seed: number): number[][] {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out: number[][] = [];
  for (let i = 0; i < n; i++) {
    const row: number[] = [];
    for (let j = 0; j < k; j++) row.push(rnd());
    out.push(row);
  }
  return out;
}
const MOONS = table(30, 3, 7);
const BLOBS = table(14, 4, 11);
const PARTS = table(140, 3, 13);

const PAD = 46; // 링 밖으로 오로라가 뻗는 여백

/** 타이머 링 위에 겹쳐 그리는 오로라 궤도. 부모 상자(size×size) 안에 절대 위치로 넣는다. */
export function AuroraRing({ size, progress, running, active = true }: { size: number; progress: number; running: boolean; active?: boolean }) {
  const clock = useClock(active);
  const prog = useSharedValue(progress);
  const run = useSharedValue(running ? 1 : 0);

  useEffect(() => {
    // 1초마다 오는 진행률을 1초 동안 부드럽게 따라간다. 한 바퀴 돌아 0으로 돌아갈 때는 바로 맞춘다.
    if (progress < prog.value - 0.3) prog.value = progress;
    else prog.value = withTiming(progress, { duration: 1000, easing: Easing.linear });
  }, [progress, prog]);
  useEffect(() => {
    run.value = withTiming(running ? 1 : 0, { duration: 600 });
  }, [running, run]);

  const W = size + PAD * 2;
  const picture = useDerivedValue(() => {
    const rec = Skia.PictureRecorder();
    const cv = rec.beginRecording(Skia.XYWHRect(0, 0, W, W));
    const t = clock.value;
    const lv = Math.max(0, Math.min(1, prog.value));
    const on = run.value;
    const cx = W / 2;
    const cy = W / 2;
    const R = size / 2 - 4;
    const p = Skia.Paint();
    p.setAntiAlias(true);
    p.setBlendMode(BlendMode.Plus);
    p.setStrokeWidth(2.4);
    p.setStrokeCap(1);

    // 오로라 커튼: 링 둘레를 따라 바깥으로 흔들리는 빛줄기. 지나간 만큼 밝다.
    const SEG = 180;
    for (let i = 0; i < SEG; i++) {
      const f = i / SEG;
      const a = -Math.PI / 2 + f * Math.PI * 2;
      const lit = f < lv && on > 0.01;
      const h = (lit ? 24 : 10) + 12 * Math.sin(f * 31 + t * 1.3) * Math.sin(f * 7 - t * 0.7) + 7 * Math.sin(f * 53 + t * 2.1);
      const k1 = (Math.sin(f * 12.566 + t * 0.6) + 1) / 2;
      const k2 = (Math.sin(f * 18.85 - t * 0.9) + 1) / 4;
      const r = (C[0] + (A[0] - C[0]) * k1) * (1 - k2) + B[0] * k2;
      const g = (C[1] + (A[1] - C[1]) * k1) * (1 - k2) + B[1] * k2;
      const b = (C[2] + (A[2] - C[2]) * k1) * (1 - k2) + B[2] * k2;
      const al = lit ? 0.5 * Math.max(0.35, on) : 0.13;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const r0 = R - 4;
      const r1 = R + Math.max(4, h);
      const rm = r0 + (r1 - r0) * 0.45;
      p.setColor(Float32Array.of(r, g, b, al));
      cv.drawLine(cx + c * r0, cy + s * r0, cx + c * rm, cy + s * rm, p);
      p.setColor(Float32Array.of(r, g, b, al * 0.35));
      cv.drawLine(cx + c * rm, cy + s * rm, cx + c * r1, cy + s * r1, p);
    }

    // 안쪽 궤도선
    const ln = Skia.Paint();
    ln.setAntiAlias(true);
    ln.setStyle(1);
    ln.setStrokeWidth(1);
    ln.setColor(Float32Array.of(B[0], B[1], B[2], 0.25));
    cv.drawCircle(cx, cy, R - 12, ln);

    // 작은 위성 가루
    const dot = Skia.Paint();
    dot.setAntiAlias(true);
    dot.setBlendMode(BlendMode.Plus);
    for (let i = 0; i < MOONS.length; i++) {
      const m = MOONS[i];
      const a = m[0] * 6.283 + t * (0.1 + m[1] * 0.2) * (1 + on);
      const rr = R - 26 - m[2] * 30;
      dot.setColor(Float32Array.of(A[0] + (B[0] - A[0]) * m[1], A[1] + (B[1] - A[1]) * m[1], A[2] + (B[2] - A[2]) * m[1], 0.25 + 0.45 * Math.abs(Math.sin(t * 2 + m[0] * 10))));
      cv.drawCircle(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0.7 + m[2], dot);
    }

    // 행성: 진행률 위치. 멈춰 있으면 꼭대기에서 숨 쉬듯 반짝인다.
    const ap = -Math.PI / 2 + lv * Math.PI * 2;
    const pr = R - 12;
    for (let k = 0; k < 36; k++) {
      const a = ap - k * 0.02;
      const q = 1 - k / 36;
      dot.setColor(Float32Array.of(B[0], B[1], B[2], q * 0.5 * Math.max(0.3, on)));
      cv.drawCircle(cx + Math.cos(a) * pr, cy + Math.sin(a) * pr, q * 4, dot);
    }
    const px = cx + Math.cos(ap) * pr;
    const py = cy + Math.sin(ap) * pr;
    const halo = Skia.Paint();
    halo.setShader(Skia.Shader.MakeRadialGradient(vec(px, py), 24, [Skia.Color('rgba(255,79,216,0.55)'), Skia.Color('rgba(255,79,216,0)')], null, TileMode.Clamp));
    cv.drawCircle(px, py, 24, halo);
    const body = Skia.Paint();
    body.setAntiAlias(true);
    body.setShader(Skia.Shader.MakeRadialGradient(vec(px - 3, py - 3), 11, [Skia.Color('#FFFFFF'), Skia.Color('#22D3FF'), Skia.Color('#7A5CFF')], [0, 0.4, 1], TileMode.Clamp));
    cv.drawCircle(px, py, 9, body);
    const ringP = Skia.Paint();
    ringP.setAntiAlias(true);
    ringP.setStyle(1);
    ringP.setStrokeWidth(1.3);
    ringP.setColor(Float32Array.of(1, 0.94, 1, 0.7));
    cv.save();
    cv.translate(px, py);
    cv.rotate(-23, 0, 0);
    cv.drawOval(Skia.XYWHRect(-16, -4.5, 32, 9), ringP);
    cv.restore();
    // 반짝임
    const tw = Math.sin(t * 5);
    if (tw > 0.3) {
      const L = tw * 6;
      const sp = Skia.Paint();
      sp.setAntiAlias(true);
      sp.setStrokeWidth(1);
      sp.setColor(Float32Array.of(1, 0.95, 1, tw));
      cv.drawLine(px + 9 - L, py - 10, px + 9 + L, py - 10, sp);
      cv.drawLine(px + 9, py - 10 - L, px + 9, py - 10 + L, sp);
    }
    return rec.finishRecordingAsPicture();
  }, [size]);

  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: -PAD, top: -PAD, width: W, height: W }}>
      <Canvas style={{ width: W, height: W }}>
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}

/** 알람 화면 성운. ringing 이면 음파·입자가 바깥으로 퍼진다. */
export function SonicNebula({ width, height, ringing = false, active = true }: { width: number; height: number; ringing?: boolean; active?: boolean }) {
  const clock = useClock(active);
  const ring = useSharedValue(ringing ? 1 : 0);
  const ringT = useSharedValue(0);
  useEffect(() => {
    ring.value = ringing ? 1 : 0;
    ringT.value = 0;
  }, [ringing, ring, ringT]);
  useFrameCallback((f) => {
    if (ring.value) ringT.value += Math.min(0.05, (f.timeSincePreviousFrame ?? 16) / 1000);
  });

  const W = width;
  const H = height;
  const picture = useDerivedValue(() => {
    const rec = Skia.PictureRecorder();
    const cv = rec.beginRecording(Skia.XYWHRect(0, 0, W, H));
    const t = clock.value;
    const on = ring.value > 0;
    const rt = ringT.value;
    const cx = W / 2;
    const cy = H * 0.5;
    const COLS = [C, A, B];

    // 성운 덩어리
    const blob = Skia.Paint();
    blob.setBlendMode(BlendMode.Plus);
    for (let i = 0; i < BLOBS.length; i++) {
      const b = BLOBS[i];
      const x = cx + (b[0] - 0.5) * W * 0.9 + Math.sin(t * 0.2 + b[2] * 9) * 20;
      const y = cy + (b[1] - 0.5) * H * 0.75 + Math.cos(t * 0.17 + b[3] * 9) * 14;
      const r = 50 + b[2] * 80 + (on ? 18 * Math.sin(t * 4 + b[3] * 6) : 6 * Math.sin(t + b[0] * 6));
      const col = COLS[Math.floor(b[3] * 3) % 3];
      const al = on ? 0.22 : 0.13;
      blob.setShader(
        Skia.Shader.MakeRadialGradient(
          vec(x, y), Math.max(10, r),
          [Skia.Color(`rgba(${Math.round(col[0] * 255)},${Math.round(col[1] * 255)},${Math.round(col[2] * 255)},${al})`), Skia.Color('rgba(0,0,0,0)')],
          null, TileMode.Clamp,
        ),
      );
      cv.drawCircle(x, y, Math.max(10, r), blob);
    }

    // 음파 고리: 평소엔 잔잔, 울리면 크게 퍼진다
    const wave = Skia.Paint();
    wave.setAntiAlias(true);
    wave.setStyle(1);
    wave.setBlendMode(BlendMode.Plus);
    const path = Skia.Path.Make();
    const waves = on ? 6 : 3;
    for (let w = 0; w < waves; w++) {
      const k = ((on ? rt * 0.55 : t * 0.18) + w / waves) % 1;
      const R0 = 36 + k * (on ? W * 0.62 : W * 0.34);
      const amp = (on ? 10 : 3) * (1 - k);
      path.rewind();
      for (let i = 0; i <= 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        const r = R0 + Math.sin(a * 8 + t * 6) * amp + Math.sin(a * 13 - t * 4) * amp * 0.5;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r * 0.82;
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      }
      path.close();
      wave.setStrokeWidth(on ? 2 : 1.2);
      wave.setColor(Float32Array.of(B[0] + (A[0] - B[0]) * k, B[1] + (A[1] - B[1]) * k, B[2] + (A[2] - B[2]) * k, (1 - k) * (on ? 0.85 : 0.4)));
      cv.drawPath(path, wave);
    }

    // 빛 입자
    const dot = Skia.Paint();
    dot.setAntiAlias(true);
    dot.setBlendMode(BlendMode.Plus);
    dot.setStrokeWidth(1);
    for (let i = 0; i < PARTS.length; i++) {
      const p = PARTS[i];
      const ang0 = p[0] * Math.PI * 2;
      const life = on ? (rt * 0.35 + p[1]) % 1 : (t * 0.04 + p[1]) % 1;
      const r = on ? 30 + life * W * 0.6 : 60 + p[2] * 80 + Math.sin(t + ang0 * 5) * 6;
      const a = ang0 + (on ? 0 : t * 0.05 * (p[2] - 0.5));
      const al = on ? (1 - life) * 0.9 : 0.22 + 0.4 * Math.abs(Math.sin(t * 1.5 + ang0 * 10));
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r * 0.82;
      dot.setColor(Float32Array.of(A[0] + (B[0] - A[0]) * p[2], A[1] + (B[1] - A[1]) * p[2], A[2] + (B[2] - A[2]) * p[2], al));
      cv.drawCircle(x, y, 0.6 + p[2] * 1.4, dot);
      if (p[2] > 0.92 && Math.sin(t * 3 + ang0 * 20) > 0.7) {
        cv.drawLine(x - 5, y, x + 5, y, dot);
        cv.drawLine(x, y - 5, x, y + 5, dot);
      }
    }

    // 가운데 빛 구슬
    const br = on ? 34 + 6 * Math.sin(t * 10) : 26 + 3 * Math.sin(t * 1.6);
    const orb = Skia.Paint();
    orb.setBlendMode(BlendMode.Plus);
    orb.setShader(
      Skia.Shader.MakeRadialGradient(
        vec(cx, cy), br * 2.4,
        [Skia.Color('rgba(255,240,255,0.9)'), Skia.Color('rgba(255,79,216,0.6)'), Skia.Color('rgba(122,92,255,0)')],
        [0, 0.25, 1], TileMode.Clamp,
      ),
    );
    cv.drawCircle(cx, cy, br * 2.4, orb);
    return rec.finishRecordingAsPicture();
  }, [W, H]);

  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }}>
      <Canvas style={{ width: W, height: H }}>
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}
