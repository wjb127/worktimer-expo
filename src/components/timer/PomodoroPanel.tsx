import { useCallback, useEffect, useRef, useState } from 'react';
import { setLiveActivityPhase } from '../../lib/liveActivity';
import { Alert, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { colors } from '../../theme/colors';
import Ring from './Ring';
import {
  DEFAULT_POMODORO,
  FOCUS_OPTIONS,
  PHASE_LABEL,
  PomodoroSettings,
  PomodoroState,
  SHORT_OPTIONS,
  breakFrom,
  formatClock,
  isAwaitingFocus,
  loadPomodoroSettings,
  loadPomodoroState,
  phaseMinutes,
  remainingSeconds,
  roundInCycle,
  savePomodoroSettings,
  savePomodoroState,
  startPhase,
} from '../../lib/pomodoro';
import { endSession, startSession } from '../../lib/session';
import { apiEditTimes, apiGetOngoingStrict } from '../../lib/api/sessions';
import { requestNotificationPermissions } from '../../lib/notifications';
import { track } from '../../lib/analytics';

const BREAK_COLOR = '#22C55E';
// 단계가 끝난 뒤 이만큼 넘게 지나서 처리되면(앱이 백그라운드였음) 세션 끝 시각을 계획 시각으로 고친다
const RETRY_MS = 15_000;
const LATE_MS = 5_000;

async function notifyAt(at: number, title: string, body: string): Promise<string | null> {
  const seconds = Math.round((at - Date.now()) / 1000);
  if (seconds < 1) return null;
  try {
    return await Notifications.scheduleNotificationAsync({
      content: { title, body, sound: 'default' },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds },
    });
  } catch {
    return null;
  }
}

async function cancelAll(ids: string[]) {
  await Promise.all(ids.map((id) => Notifications.cancelScheduledNotificationAsync(id).catch(() => {})));
}

export default function PomodoroPanel({
  blockedByWork,
  onRunningChange,
  onSessionChanged,
}: {
  blockedByWork: boolean; // 업무 타이머가 돌고 있으면 시작할 수 없다
  onRunningChange: (running: boolean) => void;
  onSessionChanged: () => void;
}) {
  const [settings, setSettings] = useState<PomodoroSettings>(DEFAULT_POMODORO);
  const [st, setSt] = useState<PomodoroState | null>(null);
  const [now, setNow] = useState(Date.now());
  const busy = useRef(false);
  // 집중 종료 실패 뒤 재시도 간격(매초 서버를 두드리지 않게)
  const lastFailAt = useRef(0);
  const stRef = useRef<PomodoroState | null>(null);

  const apply = useCallback(
    async (next: PomodoroState | null) => {
      stRef.current = next;
      setSt(next);
      onRunningChange(next != null);
      await savePomodoroState(next);
    },
    [onRunningChange],
  );

  useEffect(() => {
    void (async () => {
      setSettings(await loadPomodoroSettings());
      const saved = await loadPomodoroState();
      stRef.current = saved;
      setSt(saved);
      onRunningChange(saved != null);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 집중이 끝났으면 세션을 닫고 휴식으로 넘긴다
  const advance = useCallback(async () => {
    const cur = stRef.current;
    if (!cur || busy.current) return;
    const t = Date.now();
    if (cur.phase !== 'focus' || t < cur.endsAt) return;
    busy.current = true;
    try {
      if (cur.sessionId) {
        if (t - lastFailAt.current < RETRY_MS) return;
        const ended = await endSession(cur.sessionId);
        if (!ended) {
          // 이미 다른 곳(위젯 등)에서 끝났으면 그대로 휴식으로 넘어간다
          const ongoing = await apiGetOngoingStrict().catch(() => undefined);
          if (ongoing === undefined || ongoing?.id === cur.sessionId) {
            // 종료 실패(네트워크 등) — 집중 상태를 유지하고 잠시 뒤 다시 시도
            lastFailAt.current = Date.now();
            return;
          }
        } else if (t - cur.endsAt > LATE_MS) {
          await apiEditTimes(cur.sessionId, ended.start_time, new Date(cur.endsAt).toISOString()).catch(() => {});
        }
        onSessionChanged();
      }
      track('pomodoro_focus_done', { round: cur.round, minutes: settings.focusMin });
      const b = breakFrom(cur, settings);
      // 휴식 끝 알림은 집중을 시작할 때 이미 걸어 뒀다
      await apply({ ...b, sessionId: null, notificationIds: cur.notificationIds });
    } finally {
      busy.current = false;
    }
  }, [apply, onSessionChanged, settings]);

  // 잠금화면 Live Activity 에 '집중 2/4' 와 남은 시간 표시(휴식엔 세션이 없어 활동이 내려간다)
  useEffect(() => {
    if (st?.phase === 'focus') {
      void setLiveActivityPhase(`집중 ${roundInCycle(st.round, settings)}/${settings.roundsBeforeLong}`, st.endsAt);
    } else {
      void setLiveActivityPhase(null, null);
    }
  }, [st, settings]);

  useEffect(() => {
    if (!st) return;
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [st]);

  useEffect(() => {
    if (st?.phase === 'focus' && now >= st.endsAt) void advance();
  }, [now, st, advance]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        setNow(Date.now());
        void advance();
      }
    });
    return () => sub.remove();
  }, [advance]);

  const startFocus = async (round: number) => {
    if (busy.current) return;
    if (blockedByWork) {
      Alert.alert('업무 타이머가 돌고 있어요', '업무 타이머를 먼저 종료한 뒤 뽀모도로를 시작해 주세요.');
      return;
    }
    busy.current = true;
    try {
      if (stRef.current) await cancelAll(stRef.current.notificationIds);
      const session = await startSession();
      if (!session) {
        Alert.alert('시작 실패', '네트워크 상태를 확인하고 다시 시도해 주세요.');
        return;
      }
      const t = Date.now();
      const f = startPhase('focus', round, settings, t);
      const brk = breakFrom(f, settings);
      const ids: string[] = [];
      if (await requestNotificationPermissions()) {
        const a = await notifyAt(
          f.endsAt,
          '집중 끝!',
          `${phaseMinutes(brk.phase, settings)}분 쉬어요. 기록은 자동으로 저장했어요.`,
        );
        const b = await notifyAt(brk.endsAt, '휴식 끝', '다음 집중을 시작해 볼까요?');
        if (a) ids.push(a);
        if (b) ids.push(b);
      }
      track('pomodoro_focus_start', { round, minutes: settings.focusMin });
      await apply({ ...f, sessionId: session.id, notificationIds: ids });
      onSessionChanged();
    } finally {
      busy.current = false;
    }
  };

  const stop = async () => {
    const cur = stRef.current;
    if (!cur || busy.current) return;
    busy.current = true;
    try {
      await cancelAll(cur.notificationIds);
      if (cur.phase === 'focus' && cur.sessionId) {
        const ended = await endSession(cur.sessionId);
        if (!ended) {
          Alert.alert('종료 실패', '네트워크 상태를 확인하고 다시 시도해 주세요.');
          return;
        }
        onSessionChanged();
      }
      track('pomodoro_stop', { phase: cur.phase, round: cur.round });
      await apply(null);
    } finally {
      busy.current = false;
    }
  };

  const changeSettings = async (patch: Partial<PomodoroSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    await savePomodoroSettings(next);
  };

  // ── 화면 ──
  const awaiting = st ? isAwaitingFocus(st, now) : false;
  const remain = st && !awaiting ? remainingSeconds(st, now) : settings.focusMin * 60;
  const total = st ? (st.endsAt - st.startedAt) / 1000 : settings.focusMin * 60;
  const progress = st && !awaiting ? 1 - remain / total : 0;
  const isBreak = st != null && st.phase !== 'focus' && !awaiting;
  const pill = !st ? '대기 중' : awaiting ? '휴식 끝' : PHASE_LABEL[st.phase];
  const roundNow = st ? roundInCycle(st.round, settings) : 0;

  return (
    <View style={styles.wrap}>
      <View style={styles.dots}>
        {Array.from({ length: settings.roundsBeforeLong }).map((_, i) => {
          const done = st ? (st.phase === 'focus' ? i < roundNow - 1 : i < roundNow) : false;
          const active = st?.phase === 'focus' && i === roundNow - 1;
          return <View key={i} style={[styles.dot, done && styles.dotDone, active && styles.dotActive]} />;
        })}
      </View>

      <Ring progress={progress} color={isBreak ? BREAK_COLOR : colors.primary}>
        <View style={[styles.pill, isBreak && { backgroundColor: '#DCFCE7' }]}>
          <Text style={[styles.pillText, isBreak && { color: '#15803D' }]}>{pill}</Text>
        </View>
        <Text style={styles.clock}>{formatClock(remain)}</Text>
        {st && <Text style={styles.sub}>{`${roundNow}번째 / ${settings.roundsBeforeLong}`}</Text>}
      </Ring>

      <View style={styles.actions}>
        {!st && (
          <TouchableOpacity style={styles.primary} onPress={() => startFocus(1)} accessibilityLabel="집중 시작">
            <Text style={styles.primaryText}>집중 시작</Text>
          </TouchableOpacity>
        )}
        {st?.phase === 'focus' && (
          <TouchableOpacity style={[styles.primary, styles.danger]} onPress={stop} accessibilityLabel="뽀모도로 중단">
            <Text style={styles.primaryText}>중단</Text>
          </TouchableOpacity>
        )}
        {st && st.phase !== 'focus' && (
          <>
            <TouchableOpacity
              style={styles.primary}
              onPress={() => startFocus(st.round + 1)}
              accessibilityLabel="다음 집중 시작"
            >
              <Text style={styles.primaryText}>{awaiting ? '다음 집중 시작' : '휴식 건너뛰기'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.ghost} onPress={stop} accessibilityLabel="뽀모도로 끝내기">
              <Text style={styles.ghostText}>끝내기</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {!st ? (
        <View style={styles.settings}>
          <Text style={styles.setLabel}>집중</Text>
          <View style={styles.chips}>
            {FOCUS_OPTIONS.map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.chip, settings.focusMin === m && styles.chipOn]}
                onPress={() => changeSettings({ focusMin: m })}
              >
                <Text style={[styles.chipText, settings.focusMin === m && styles.chipTextOn]}>{m}분</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.setLabel}>휴식</Text>
          <View style={styles.chips}>
            {SHORT_OPTIONS.map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.chip, settings.shortMin === m && styles.chipOn]}
                onPress={() => changeSettings({ shortMin: m })}
              >
                <Text style={[styles.chipText, settings.shortMin === m && styles.chipTextOn]}>{m}분</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.hint}>집중 시간은 업무 기록에 자동으로 쌓여요. 4번째 집중 뒤엔 {settings.longMin}분 쉬어요.</Text>
        </View>
      ) : (
        <Text style={styles.hint}>
          {st.phase === 'focus' ? '집중이 끝나면 알림으로 알려 드려요.' : '휴식 중에는 기록하지 않아요.'}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 14 },
  dots: { flexDirection: 'row', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primaryLight },
  dotDone: { backgroundColor: colors.primary },
  dotActive: { backgroundColor: colors.primaryMid, transform: [{ scale: 1.3 }] },
  pill: { backgroundColor: colors.primaryFaint, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 5, marginBottom: 8 },
  pillText: { color: colors.primaryDark, fontSize: 14, fontWeight: '700' },
  clock: { fontSize: 52, fontWeight: '200', color: colors.ink, fontVariant: ['tabular-nums'], letterSpacing: 2 },
  sub: { fontSize: 14, color: colors.inkSub, marginTop: 4 },
  actions: { alignItems: 'center', gap: 8 },
  primary: {
    minWidth: 200,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
  },
  danger: { backgroundColor: colors.danger },
  primaryText: { color: colors.white, fontSize: 18, fontWeight: '700' },
  ghost: { paddingVertical: 8, paddingHorizontal: 16 },
  ghostText: { color: colors.inkSub, fontSize: 15, fontWeight: '600' },
  settings: { alignItems: 'center', gap: 8 },
  setLabel: { fontSize: 13, color: colors.inkSub, fontWeight: '600' },
  chips: { flexDirection: 'row', gap: 8 },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  chipTextOn: { color: colors.white },
  hint: { fontSize: 13, color: colors.inkSub, textAlign: 'center', paddingHorizontal: 24, lineHeight: 19 },
});
