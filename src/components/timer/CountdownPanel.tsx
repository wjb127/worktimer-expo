import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/colors';
import Ring from './Ring';
import {
  COUNTDOWN_PRESETS,
  CountdownState,
  cancelCountdown,
  clearCountdown,
  countdownRemaining,
  countdownVia,
  loadCountdown,
  pauseCountdown,
  resumeCountdown,
  startCountdown,
} from '../../lib/countdown';
import { formatClock } from '../../lib/pomodoro';
import { requestAlarmPermission } from '../../lib/alarms';
import { requestNotificationPermissions } from '../../lib/notifications';
import { track } from '../../lib/analytics';

const MAX_MIN = 180;

export default function CountdownPanel({ onRunningChange }: { onRunningChange: (running: boolean) => void }) {
  const [minutes, setMinutes] = useState(5);
  const [st, setSt] = useState<CountdownState | null>(null);
  const [now, setNow] = useState(Date.now());
  const busy = useRef(false);
  const via = countdownVia();

  const apply = useCallback(
    (next: CountdownState | null) => {
      setSt(next);
      onRunningChange(next != null);
    },
    [onRunningChange],
  );

  useEffect(() => {
    void loadCountdown().then(apply);
  }, [apply]);

  useEffect(() => {
    if (!st || st.endsAt == null) return;
    const iv = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(iv);
  }, [st]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => s === 'active' && setNow(Date.now()));
    return () => sub.remove();
  }, []);

  const run = async (fn: () => Promise<void>) => {
    if (busy.current) return;
    busy.current = true;
    try {
      await fn();
    } catch (e) {
      Alert.alert('타이머를 바꾸지 못했어요', String((e as Error)?.message ?? e));
    } finally {
      busy.current = false;
    }
  };

  const start = () =>
    run(async () => {
      const ok = via === 'notification' ? await requestNotificationPermissions() : await requestAlarmPermission();
      if (!ok) {
        Alert.alert('권한이 필요해요', '알림·알람 권한을 켜야 타이머가 끝났을 때 알려 드릴 수 있어요.');
        return;
      }
      track('countdown_start', { minutes, via });
      apply(await startCountdown(minutes * 60));
      setNow(Date.now());
    });

  const pause = () =>
    run(async () => {
      if (!st) return;
      if (countdownRemaining(st, Date.now()) <= 0) {
        await clearCountdown();
        apply(null);
        return;
      }
      apply(await pauseCountdown(st));
    });
  const resume = () =>
    run(async () => {
      if (!st) return;
      if (st.remainingSec <= 0) {
        await clearCountdown();
        apply(null);
        return;
      }
      apply(await resumeCountdown(st));
      setNow(Date.now());
    });
  const cancel = () =>
    run(async () => {
      if (!st) return;
      track('countdown_cancel', { left: countdownRemaining(st, Date.now()) });
      await cancelCountdown(st);
      apply(null);
    });
  const done = () =>
    run(async () => {
      track('countdown_done', { seconds: st?.totalSec ?? 0 });
      await clearCountdown();
      apply(null);
    });

  const remain = st ? countdownRemaining(st, now) : minutes * 60;
  const finished = st != null && st.endsAt != null && remain === 0;
  const progress = st ? 1 - remain / st.totalSec : 0;

  return (
    <View style={styles.wrap}>
      <Ring progress={st ? progress : 0}>
        <Text style={styles.clock}>{formatClock(remain)}</Text>
        {st && (
          <Text style={styles.sub}>{finished ? '끝났어요' : st.endsAt == null ? '일시정지' : '남은 시간'}</Text>
        )}
      </Ring>

      {!st && (
        <>
          <View style={styles.adjust}>
            <TouchableOpacity
              style={styles.adjBtn}
              onPress={() => setMinutes((m) => Math.max(1, m - 1))}
              accessibilityLabel="1분 빼기"
            >
              <Text style={styles.adjText}>−1분</Text>
            </TouchableOpacity>
            <Text style={styles.minutes}>{minutes}분</Text>
            <TouchableOpacity
              style={styles.adjBtn}
              onPress={() => setMinutes((m) => Math.min(MAX_MIN, m + 1))}
              accessibilityLabel="1분 더하기"
            >
              <Text style={styles.adjText}>+1분</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.chips}>
            {COUNTDOWN_PRESETS.map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.chip, minutes === m && styles.chipOn]}
                onPress={() => setMinutes(m)}
              >
                <Text style={[styles.chipText, minutes === m && styles.chipTextOn]}>
                  {m >= 60 ? `${m / 60}시간` : `${m}분`}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </>
      )}

      <View style={styles.actions}>
        {!st && (
          <TouchableOpacity style={styles.primary} onPress={start} accessibilityLabel="타이머 시작">
            <Text style={styles.primaryText}>시작</Text>
          </TouchableOpacity>
        )}
        {st && finished && (
          <TouchableOpacity style={styles.primary} onPress={done} accessibilityLabel="타이머 확인">
            <Text style={styles.primaryText}>확인</Text>
          </TouchableOpacity>
        )}
        {st && !finished && (
          <View style={styles.row}>
            <TouchableOpacity style={[styles.half, styles.secondary]} onPress={cancel} accessibilityLabel="타이머 취소">
              <Text style={styles.secondaryText}>취소</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.half}
              onPress={st.endsAt == null ? resume : pause}
              accessibilityLabel={st.endsAt == null ? '타이머 계속' : '타이머 일시정지'}
            >
              <Text style={styles.primaryText}>{st.endsAt == null ? '계속' : '일시정지'}</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <Text style={styles.hint}>
        {via === 'notification'
          ? '끝나면 알림으로 알려 드려요. 무음 모드에서는 소리가 나지 않을 수 있어요.'
          : '끝나면 알람처럼 울려요. 무음·집중 모드에서도 울려요.'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 14 },
  clock: { fontSize: 52, fontWeight: '200', color: colors.ink, fontVariant: ['tabular-nums'], letterSpacing: 2 },
  sub: { fontSize: 14, color: colors.inkSub, marginTop: 4 },
  adjust: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  adjBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: colors.primaryFaint,
  },
  adjText: { fontSize: 15, color: colors.primaryDark, fontWeight: '700' },
  minutes: { fontSize: 22, color: colors.ink, fontWeight: '700', minWidth: 70, textAlign: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingHorizontal: 16 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  chipTextOn: { color: colors.white },
  actions: { alignItems: 'center' },
  row: { flexDirection: 'row', gap: 12 },
  primary: {
    minWidth: 200,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  half: {
    width: 140,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  primaryText: { color: colors.white, fontSize: 18, fontWeight: '700' },
  secondaryText: { color: colors.ink, fontSize: 18, fontWeight: '700' },
  hint: { fontSize: 13, color: colors.inkSub, textAlign: 'center', paddingHorizontal: 24, lineHeight: 19 },
});
