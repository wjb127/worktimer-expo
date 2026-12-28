import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { FilltimeAlarm, FilltimePendingMission } from '../../modules/filltime-activity';
import {
  MATH_COUNT,
  MathProblem,
  TYPING_COUNT,
  makeMathProblem,
  makeTypingSentence,
  mathMatches,
  typingMatches,
} from '../lib/missions';
import { MISSION_LABEL, MissionType } from '../lib/alarms';
import { track } from '../lib/analytics';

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

  const check = useCallback(() => {
    const p = FilltimeAlarm?.getPendingMission() ?? null;
    setPending((prev) => (prev?.followUpId === p?.followUpId ? prev : p));
  }, []);

  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') check();
    });
    return () => sub.remove();
  }, [check]);

  if (!pending) return null;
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
  const mission = (pending.mission as MissionType) ?? 'math';
  const total = mission === 'typing' ? TYPING_COUNT : MATH_COUNT;
  const [solved, setSolved] = useState(0);
  const [input, setInput] = useState('');
  const [wrong, setWrong] = useState(false);
  const [finished, setFinished] = useState(false);
  const [problem, setProblem] = useState<MathProblem>(() => makeMathProblem(pending.level));
  const [sentence, setSentence] = useState(() => makeTypingSentence(pending.level));
  const startedAt = useRef(Date.now());

  // 미션을 보는 동안 재알람을 계속 뒤로 민다
  useEffect(() => {
    void FilltimeAlarm?.extendFollowUp(EXTEND_SEC);
    const t = setInterval(() => void FilltimeAlarm?.extendFollowUp(EXTEND_SEC), 60_000);
    track('alarm_mission_open', { mission, level: pending.level });
    return () => clearInterval(t);
  }, [mission, pending.level]);

  const nextQuestion = () => {
    setInput('');
    setWrong(false);
    if (mission === 'typing') setSentence((prev) => makeTypingSentence(pending.level, Math.random, prev));
    else setProblem(makeMathProblem(pending.level));
  };

  const submit = () => {
    const ok = mission === 'typing' ? typingMatches(sentence, input) : mathMatches(problem, input);
    if (!ok) {
      setWrong(true);
      return;
    }
    const n = solved + 1;
    setSolved(n);
    if (n >= total) {
      FilltimeAlarm?.completeMission();
      track('alarm_mission_done', {
        mission,
        level: pending.level,
        seconds: Math.round((Date.now() - startedAt.current) / 1000),
      });
      setFinished(true);
      return;
    }
    nextQuestion();
  };

  return (
    <Modal visible animationType="fade" onRequestClose={() => undefined} presentationStyle="fullScreen">
      <KeyboardAvoidingView
        style={[styles.root, { paddingTop: insets.top + 24, paddingBottom: insets.bottom + 16 }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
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
            <Text style={styles.missionName}>{MISSION_LABEL[mission]}</Text>

            <View style={styles.progressRow}>
              {Array.from({ length: total }).map((_, i) => (
                <View key={i} style={[styles.dot, i < solved && styles.dotOn]} />
              ))}
            </View>

            <View style={styles.card}>
              {mission === 'typing' ? (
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
              keyboardType={mission === 'typing' ? 'default' : 'number-pad'}
              returnKeyType="done"
              onSubmitEditing={submit}
              placeholder={mission === 'typing' ? '여기에 입력' : '정답'}
              placeholderTextColor="#475569"
              accessibilityLabel="미션 답 입력"
            />
            {wrong && <Text style={styles.wrongText}>다시 확인해 보세요</Text>}

            <View style={{ flex: 1 }} />
            <TouchableOpacity style={styles.primaryBtn} onPress={submit} accessibilityLabel="미션 답 확인">
              <Text style={styles.primaryText}>확인</Text>
            </TouchableOpacity>
            <Text style={styles.footNote}>미션을 끝내기 전에 앱을 나가면 알람이 다시 울려요</Text>
          </>
        )}
      </KeyboardAvoidingView>
    </Modal>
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
  doneWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  doneTitle: { fontSize: 28, fontWeight: '800', color: '#FFFFFF', marginTop: 12 },
  doneSub: { fontSize: 15, color: INK_SUB, marginBottom: 24 },
});
