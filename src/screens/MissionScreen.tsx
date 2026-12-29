import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FilltimeAlarm, FilltimePendingMission } from '../../modules/filltime-activity';
import { Accelerometer } from 'expo-sensors';
import { CameraView, useCameraPermissions } from 'expo-camera';
import {
  MATH_COUNT,
  MathProblem,
  ShakeState,
  TYPING_COUNT,
  makeMathProblem,
  makeTypingSentence,
  mathMatches,
  nextShake,
  photoMatches,
  shakeTarget,
  typingMatches,
} from '../lib/missions';
import { hasReferencePhoto, referencePhoto } from '../lib/alarmPhotos';
import { MISSION_LABEL, MissionType, alarmSupport, loadAlarms, reconcileAlarms } from '../lib/alarms';
import { setMissionActive } from '../lib/missionOverlay';
import * as Notifications from 'expo-notifications';
import {
  completeFallbackMission,
  getFallbackPending,
  pendingFromPresented,
  acceptFallbackResponse,
  setFallbackPending,
  notificationMs,
} from '../lib/alarmFallback';
import { track } from '../lib/analytics';
import { SonicNebula, neonFxEnabled } from '../components/NeonFx';

// 알람 미션 — 끝내기 전에는 닫을 수 없다.
// 보는 동안에는 재알람을 계속 뒤로 밀고(EXTEND_SEC), 앱을 벗어나면 재알람이 울린다.
const EXTEND_SEC = 180;
const CANVAS = '#090D16';
const SURFACE = '#111827';
const BRAND = '#3B82F6';
const INK_SUB = '#94A3B8';

// 앱 루트에 한 번 둔다 — 시작·복귀 때마다 대기 중인 미션이 있는지 본다.
export function MissionHost() {
  const [pending, setPending] = useState<FilltimePendingMission | null>(null);

  const check = useCallback(async () => {
    let p = FilltimeAlarm?.getPendingMission() ?? null;
    // iOS 26 미만 대체 알람 — 미션 대기는 JS 저장소에 있다
    if (!p && alarmSupport() === 'fallback') {
      p = await getFallbackPending();
      if (!p && (await pendingFromPresented())) p = await getFallbackPending();
    }
    setPending((prev) => (prev?.followUpId === p?.followUpId ? prev : p));
  }, []);

  // 대체 알람 알림을 눌러 앱이 열린 경우(콜드스타트 포함)
  useEffect(() => {
    if (alarmSupport() !== 'fallback') return;
    const onResponse = async (r: Notifications.NotificationResponse | null) => {
      if (await acceptFallbackResponse(r)) void check();
    };
    Notifications.getLastNotificationResponseAsync().then(onResponse).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((r) => void onResponse(r));
    // 앱을 켜 둔 채 알람이 울린 경우 — 배너만 뜨고 누르지 않을 수 있으니 바로 미션을 띄운다
    const recv = Notifications.addNotificationReceivedListener((n) => {
      const at = notificationMs(n.date);
      const key = `${n.request.identifier}@${at}`;
      void setFallbackPending(n.request.content.data as Record<string, unknown>, at, key).then((ok) => {
        if (ok) void check();
      });
    });
    return () => {
      sub.remove();
      recv.remove();
    };
  }, [check]);

  useEffect(() => {
    // '미션 시작'으로 앱이 열리는 순간 네이티브가 아직 미션 대기를 적는 중일 수 있다 → 잠깐 몇 번 더 본다
    let timers: ReturnType<typeof setTimeout>[] = [];
    const checkSoon = () => {
      timers.forEach(clearTimeout);
      void check();
      timers = [600, 1500, 3000].map((ms) => setTimeout(() => void check(), ms));
    };
    // 앱을 열 때마다 알람을 OS 예약과 맞춘다(알람 탭을 안 열어도 — 백업 복원·대체 알람 다음 회차 채우기)
    const sync = () => void loadAlarms().then(reconcileAlarms).catch(() => {});
    checkSoon();
    sync();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        checkSoon();
        sync();
      }
    });
    return () => {
      sub.remove();
      timers.forEach(clearTimeout);
    };
  }, [check]);

  // 미션이 생기면 다른 모달을 먼저 숨기고(iOS 는 모달 위에 모달을 못 띄운다), 닫히는 동안 잠깐 기다렸다 띄운다
  const [shown, setShown] = useState(false);
  useEffect(() => {
    setMissionActive(pending != null);
    if (!pending) {
      setShown(false);
      return;
    }
    const t = setTimeout(() => setShown(true), 450);
    return () => clearTimeout(t);
  }, [pending]);

  if (!pending || !shown) return null;
  return <MissionScreen pending={pending} onDone={() => setPending(null)} />;
}

function MissionScreen({
  pending,
  onDone,
}: {
  pending: FilltimePendingMission;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const original = (pending.mission as MissionType) ?? 'math';
  // 사진·흔들기가 막히면 수학으로 대신 끌 수 있다(알람에 갇히지 않게)
  const [active, setActive] = useState<MissionType>(original === 'none' ? 'math' : original);
  const [finished, setFinished] = useState(false);
  const startedAt = useRef(Date.now());

  // 미션을 보는 동안 재알람을 계속 뒤로 민다 (이미 끝냈으면 중단)
  useEffect(() => {
    if (finished) return;
    void FilltimeAlarm?.extendFollowUp(EXTEND_SEC, pending.rootId);
    const t = setInterval(() => void FilltimeAlarm?.extendFollowUp(EXTEND_SEC, pending.rootId), 60_000);
    return () => clearInterval(t);
  }, [finished, pending.rootId]);

  useEffect(() => {
    track('alarm_mission_open', { mission: original, level: pending.level });
  }, [original, pending.level]);

  const solved = useCallback(() => {
    FilltimeAlarm?.completeMission(pending.rootId);
    void completeFallbackMission();
    track('alarm_mission_done', {
      mission: original,
      solvedWith: active,
      level: pending.level,
      seconds: Math.round((Date.now() - startedAt.current) / 1000),
    });
    setFinished(true);
  }, [original, active, pending.level, pending.rootId]);

  const fallback = useCallback(
    (reason: string) => {
      track('alarm_mission_fallback', { mission: active, reason });
      setActive('math');
    },
    [active],
  );

  const { width: winW, height: winH } = useWindowDimensions();
  return (
    <Modal visible animationType="fade" onRequestClose={() => undefined} presentationStyle="fullScreen">
      <KeyboardAvoidingView
        style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {neonFxEnabled() && (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { opacity: finished ? 0.5 : 0.85 }]}>
            <SonicNebula width={winW} height={winH} ringing={!finished} />
          </View>
        )}
        {finished ? (
          <View style={styles.doneWrap}>
            <Ionicons name="sunny" size={72} color="#FBBF24" />
            <Text style={styles.doneTitle}>좋은 아침이에요</Text>
            <Text style={styles.doneSub}>알람이 완전히 꺼졌어요.</Text>
            <TouchableOpacity style={styles.primaryBtn} onPress={onDone}>
              <Text style={styles.primaryText}>시작하기</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.header}>
              <Ionicons name="alarm" size={22} color={BRAND} />
              <Text style={styles.headerText}>{pending.label || '필타임 알람'}</Text>
            </View>
            <Text style={styles.missionName}>{MISSION_LABEL[active]}</Text>
            {active === 'shake' ? (
              <ShakeMission level={pending.level} onSolved={solved} onFallback={fallback} />
            ) : active === 'photo' ? (
              <PhotoMission
                alarmId={pending.rootId}
                level={pending.level}
                onSolved={solved}
                onFallback={fallback}
              />
            ) : (
              <QuizMission
                key={active}
                kind={active === 'typing' ? 'typing' : 'math'}
                level={pending.level}
                onSolved={solved}
              />
            )}
            <Text style={styles.footNote}>미션을 끝내기 전에 앱을 나가면 알람이 다시 울려요</Text>
          </>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Progress({ total, done }: { total: number; done: number }) {
  return (
    <View style={styles.progressRow}>
      {Array.from({ length: total }).map((_, i) => (
        <View key={i} style={[styles.dot, i < done && styles.dotOn]} />
      ))}
    </View>
  );
}

// 수학·따라 쓰기
function QuizMission({
  kind,
  level,
  onSolved,
}: {
  kind: 'math' | 'typing';
  level: number;
  onSolved: () => void;
}) {
  const total = kind === 'typing' ? TYPING_COUNT : MATH_COUNT;
  const [solvedCount, setSolvedCount] = useState(0);
  const [input, setInput] = useState('');
  const [wrong, setWrong] = useState(false);
  const [problem, setProblem] = useState<MathProblem>(() => makeMathProblem(level));
  const [sentence, setSentence] = useState(() => makeTypingSentence(level));

  const submit = () => {
    const ok = kind === 'typing' ? typingMatches(sentence, input) : mathMatches(problem, input);
    if (!ok) {
      setWrong(true);
      return;
    }
    const n = solvedCount + 1;
    setSolvedCount(n);
    if (n >= total) {
      onSolved();
      return;
    }
    setInput('');
    setWrong(false);
    if (kind === 'typing') setSentence((prev) => makeTypingSentence(level, Math.random, prev));
    else setProblem(makeMathProblem(level));
  };

  return (
    <>
      <Progress total={total} done={solvedCount} />
      <View style={styles.card}>
        {kind === 'typing' ? (
          <>
            <Text style={styles.cardHint}>아래 문장을 그대로 입력하세요</Text>
            <Text style={styles.sentence}>{sentence}</Text>
          </>
        ) : (
          <Text style={styles.problem}>{problem.text} = ?</Text>
        )}
      </View>
      <TextInput
        style={[styles.input, wrong && styles.inputWrong]}
        value={input}
        onChangeText={(t) => {
          setInput(t);
          if (wrong) setWrong(false);
        }}
        autoFocus
        autoCorrect={false}
        autoCapitalize="none"
        keyboardType={kind === 'typing' ? 'default' : 'number-pad'}
        returnKeyType="done"
        onSubmitEditing={submit}
        placeholder={kind === 'typing' ? '여기에 입력' : '정답'}
        placeholderTextColor="#475569"
        accessibilityLabel="미션 답 입력"
      />
      {wrong && <Text style={styles.wrongText}>다시 확인해 보세요</Text>}
      <View style={{ flex: 1 }} />
      <TouchableOpacity style={styles.primaryBtn} onPress={submit} accessibilityLabel="미션 답 확인">
        <Text style={styles.primaryText}>확인</Text>
      </TouchableOpacity>
    </>
  );
}

// 흔들기 — 가속도계로 횟수를 센다
function ShakeMission({
  level,
  onSolved,
  onFallback,
}: {
  level: number;
  onSolved: () => void;
  onFallback: (reason: string) => void;
}) {
  const target = shakeTarget(level);
  const [count, setCount] = useState(0);
  const state = useRef<ShakeState>({ count: 0, lastAt: 0 });
  const done = useRef(false);

  useEffect(() => {
    let sub: { remove: () => void } | null = null;
    let cancelled = false;
    Accelerometer.isAvailableAsync()
      .then((ok) => {
        if (cancelled) return;
        if (!ok) {
          onFallback('no_accelerometer');
          return;
        }
        Accelerometer.setUpdateInterval(40);
        sub = Accelerometer.addListener((d) => {
          const next = nextShake(state.current, d, Date.now());
          if (next === state.current) return;
          state.current = next;
          setCount(next.count);
          if (next.count >= target && !done.current) {
            done.current = true;
            onSolved();
          }
        });
      })
      .catch(() => onFallback('accelerometer_error'));
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [target, onSolved, onFallback]);

  const pct = Math.min(1, count / target);
  return (
    <>
      <View style={[styles.card, { paddingVertical: 40 }]}>
        <Ionicons name="phone-portrait-outline" size={44} color={BRAND} />
        <Text style={[styles.problem, { marginTop: 12 }]}>
          {Math.min(count, target)} / {target}
        </Text>
        <Text style={styles.cardHint}>폰을 세게 흔드세요</Text>
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${pct * 100}%` }]} />
        </View>
      </View>
      <View style={{ flex: 1 }} />
    </>
  );
}

// 사진 — 알람을 만들 때 찍어 둔 장소를 다시 찍는다
function PhotoMission({
  alarmId,
  level,
  onSolved,
  onFallback,
}: {
  alarmId: string;
  level: number;
  onSolved: () => void;
  onFallback: (reason: string) => void;
}) {
  const [perm, requestPerm] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [busy, setBusy] = useState(false);
  const [fails, setFails] = useState(0);
  const refFile = hasReferencePhoto(alarmId) ? referencePhoto(alarmId) : null;

  useEffect(() => {
    if (!refFile || !FilltimeAlarm) onFallback(!refFile ? 'no_reference' : 'no_native');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (perm && !perm.granted && perm.canAskAgain) void requestPerm();
    if (perm && !perm.granted && !perm.canAskAgain) onFallback('camera_denied');
  }, [perm, requestPerm, onFallback]);

  const shoot = async () => {
    if (!cam.current || !refFile || !FilltimeAlarm || busy) return;
    setBusy(true);
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.5, skipProcessing: false });
      const d = await FilltimeAlarm.compareImages(refFile.uri, pic.uri);
      track('alarm_photo_attempt', { level, distance: Math.round(d * 1000) / 1000 });
      if (photoMatches(d, level, Platform.OS === 'android' ? 'android' : 'ios')) {
        onSolved();
        return;
      }
      setFails((f) => f + 1);
    } catch {
      setFails((f) => f + 1);
    } finally {
      setBusy(false);
    }
  };

  if (!refFile) return null;
  return (
    <>
      <View style={styles.photoRow}>
        <View style={styles.refBox}>
          <Image source={{ uri: refFile.uri }} style={styles.refImg} />
          <Text style={styles.refLabel}>이 장소를 찍으세요</Text>
        </View>
      </View>
      <View style={styles.cameraBox}>
        {perm?.granted ? (
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" />
        ) : (
          <Text style={styles.cardHint}>카메라 권한이 필요해요</Text>
        )}
      </View>
      {fails > 0 && (
        <Text style={styles.wrongText}>같은 장소가 아닌 것 같아요. 기준 사진과 비슷한 구도로 찍어 보세요.</Text>
      )}
      <View style={{ flex: 1 }} />
      <TouchableOpacity
        style={[styles.primaryBtn, busy && { opacity: 0.6 }]}
        onPress={shoot}
        disabled={busy || !perm?.granted}
        accessibilityLabel="사진 찍어서 확인"
      >
        <Text style={styles.primaryText}>{busy ? '확인 중…' : '찍어서 확인'}</Text>
      </TouchableOpacity>
      {fails >= 3 && (
        <TouchableOpacity onPress={() => onFallback('photo_fail_3')} style={styles.ghostBtn}>
          <Text style={styles.ghostText}>수학 문제로 대신 끄기</Text>
        </TouchableOpacity>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: CANVAS, paddingHorizontal: 24 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headerText: { fontSize: 16, fontWeight: '600', color: '#E2E8F0' },
  missionName: { fontSize: 30, fontWeight: '800', color: '#FFFFFF', marginTop: 12 },
  progressRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  dot: { flex: 1, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)' },
  dotOn: { backgroundColor: BRAND },
  card: {
    marginTop: 28,
    paddingVertical: 32,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: SURFACE,
    alignItems: 'center',
  },
  cardHint: { fontSize: 13, color: INK_SUB, marginBottom: 12 },
  sentence: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', textAlign: 'center', lineHeight: 32 },
  problem: { fontSize: 44, fontWeight: '800', color: '#FFFFFF', fontVariant: ['tabular-nums'] },
  input: {
    marginTop: 20,
    borderRadius: 16,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.14)',
    backgroundColor: SURFACE,
    color: '#FFFFFF',
    fontSize: 24,
    fontWeight: '700',
    paddingHorizontal: 18,
    paddingVertical: 14,
    textAlign: 'center',
  },
  inputWrong: { borderColor: '#EF4444' },
  wrongText: { color: '#F87171', textAlign: 'center', marginTop: 8, fontSize: 14 },
  primaryBtn: {
    marginTop: 16,
    alignSelf: 'stretch',
    backgroundColor: BRAND,
    borderRadius: 16,
    paddingVertical: 17,
    alignItems: 'center',
  },
  primaryText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  footNote: { color: '#64748B', fontSize: 12, textAlign: 'center', marginTop: 10 },
  bar: { alignSelf: 'stretch', height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 18, overflow: 'hidden' },
  barFill: { height: 10, borderRadius: 5, backgroundColor: BRAND },
  photoRow: { flexDirection: 'row', marginTop: 18 },
  refBox: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  refImg: { width: 64, height: 64, borderRadius: 12, backgroundColor: SURFACE },
  refLabel: { color: '#E2E8F0', fontSize: 15, fontWeight: '600' },
  cameraBox: {
    marginTop: 14,
    height: 300,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: SURFACE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostBtn: { alignItems: 'center', paddingVertical: 12 },
  ghostText: { color: INK_SUB, fontSize: 14, fontWeight: '600', textDecorationLine: 'underline' },
  doneWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  doneTitle: { fontSize: 28, fontWeight: '800', color: '#FFFFFF', marginTop: 12 },
  doneSub: { fontSize: 15, color: INK_SUB, marginBottom: 24 },
});
