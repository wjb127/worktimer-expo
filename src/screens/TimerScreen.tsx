import { useEffect, useState, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  useWindowDimensions,
  Alert,
  AppState,
} from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import Svg, { Circle } from 'react-native-svg';
import { publishWidgetData } from '../lib/widget';
import {
  getTodayTotal,
  getOngoingSession,
  startSession,
  endSession,
  cleanupOrphanedSessions,
} from '../lib/session';
import { WorkSession } from '../types/session';
import {
  scheduleHourlyWorkNotifications,
  cancelHourlyWorkNotifications,
  requestNotificationPermissions,
  registerForPushNotifications,
} from '../lib/notifications';
import {
  startLiveActivity,
  updateLiveActivity,
  endLiveActivity,
  isLiveActivityRunning,
} from '../lib/liveActivity';
import { colors } from '../theme/colors';
import { AuroraRing, neonFxEnabled } from '../components/NeonFx';
import { LinearGradient } from 'expo-linear-gradient';
import SessionEndModal from '../components/SessionEndModal';
import MilestoneModal from '../components/MilestoneModal';
import ShareCardModal, { ShareRequest } from '../components/ShareCardModal';
import { apiGetMe, apiGetStats } from '../lib/api/profile';
import {
  checkNewMilestones,
  Achievement,
  CATEGORY_LABEL,
} from '../lib/achievements';
import { track } from '../lib/analytics';
import { captureException } from '../lib/errorTracking';
import { maybeRequestReview } from '../lib/reviewPrompt';
import { elapsedSecondsSince, elapsedSecondsToday } from '../lib/timerElapsed';
import AsyncStorage from '@react-native-async-storage/async-storage';
import PomodoroPanel from '../components/timer/PomodoroPanel';
import CountdownPanel from '../components/timer/CountdownPanel';
import { loadPomodoroState } from '../lib/pomodoro';
import { loadCountdown } from '../lib/countdown';

// 타이머 화면 모드 — 업무(스톱워치·기록) / 뽀모도로(집중은 기록) / 타이머(카운트다운, 기록 안 함)
type TimerMode = 'work' | 'pomodoro' | 'countdown';
const MODE_KEY = 'filltime.timerMode.v1';
const MODES: { key: TimerMode; label: string }[] = [
  { key: 'work', label: '업무' },
  { key: 'pomodoro', label: '뽀모도로' },
  { key: 'countdown', label: '타이머' },
];

const formatTime = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  return `${hrs.toString().padStart(2, '0')}:${mins
    .toString()
    .padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

// 목표 시간 표기: 7시간, 6시간 30분처럼 30분 단위까지 그대로 보여준다
const formatGoalHours = (seconds: number): string => {
  const total = Math.round(seconds / 60); // 총 분을 먼저 반올림해야 '0시간 60분'이 안 나온다
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (m === 0) return `${h}시간`;
  return h > 0 ? `${h}시간 ${m}분` : `${m}분`;
};

const formatDate = (): string => {
  const today = new Date();
  const year = today.getFullYear();
  const month = today.getMonth() + 1;
  const date = today.getDate();
  const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
  const day = dayNames[today.getDay()];
  return `${year}년 ${month}월 ${date}일 (${day})`;
};

export default function TimerScreen() {
  const [isRunning, setIsRunning] = useState(false);
  const timerFocused = useIsFocused();
  const { width: winW } = useWindowDimensions();
  const [mode, setMode] = useState<TimerMode>('work');
  // 짧은 화면(SE 등) — 세로 여백을 줄여 모드 선택 아래에 한 화면으로 들어오게
  const compact = useWindowDimensions().height < 760;
  const [pomoRunning, setPomoRunning] = useState(false);
  const [countdownRunning, setCountdownRunning] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [todayTotal, setTodayTotal] = useState(0);
  const [dailyGoalSeconds, setDailyGoalSeconds] = useState<number | undefined>(undefined);
  const [currentSession, setCurrentSession] = useState<WorkSession | null>(null);
  const [loading, setLoading] = useState(true);
  // 세션 종료 후 업무 기록 모달 — 종료된 세션 id + 그 세션의 경과시간 라벨
  const [endedSessionId, setEndedSessionId] = useState<string | null>(null);
  const [endedLabel, setEndedLabel] = useState('');
  // 마일스톤(새 업적 달성) 축하 + 공유
  const [milestone, setMilestone] = useState<Achievement | null>(null);
  const [shareReq, setShareReq] = useState<ShareRequest | null>(null);

  // 세션 종료 모달을 닫은 직후 새 업적 달성 여부 확인 (방금 일해서 달성한 그 순간)
  const checkMilestones = async () => {
    try {
      const stats = await apiGetStats();
      const fresh = await checkNewMilestones(stats);
      if (fresh.length > 0) {
        track('milestone_achieved', { id: fresh[0].id });
        setMilestone(fresh[0]);
      }
    } catch (e) {
      console.error('milestone check error:', e);
      captureException(e, { where: 'checkMilestones' });
    }
  };

  // 시작/종료 재진입 가드 — 빠른 더블탭 시 startSession/endSession 중복 실행
  // (세션 중복 생성) 방지. await 구간 동안 두 번째 탭을 무시한다.
  const startStopBusy = useRef(false);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const isInitialLoad = useRef(true);
  const currentSessionRef = useRef<WorkSession | null>(null);

  useEffect(() => {
    currentSessionRef.current = currentSession;
  }, [currentSession]);

  // 모드 복원 — 진행 중인 뽀모도로·타이머가 있으면 그 모드로 연다
  useEffect(() => {
    void (async () => {
      const [pomo, cd, saved] = await Promise.all([
        loadPomodoroState(),
        loadCountdown(),
        AsyncStorage.getItem(MODE_KEY).catch(() => null),
      ]);
      if (pomo) setMode('pomodoro');
      else if (cd) setMode('countdown');
      else if (saved === 'pomodoro' || saved === 'countdown' || saved === 'work') setMode(saved);
    })();
  }, []);

  const anyRunning = isRunning || pomoRunning || countdownRunning;
  const switchMode = (next: TimerMode) => {
    if (next === mode) return;
    // 돌고 있는 타이머의 '주인' 모드로 가는 건 언제나 허용 — 업무 세션이 다른 모드 화면에 갇히지 않게
    const owner: TimerMode | null = pomoRunning
      ? 'pomodoro'
      : countdownRunning
        ? 'countdown'
        : isRunning
          ? 'work'
          : null;
    if (anyRunning && next !== owner) {
      Alert.alert('진행 중인 타이머가 있어요', '지금 타이머를 끝낸 뒤 다른 모드로 바꿀 수 있어요.');
      return;
    }
    setMode(next);
    void AsyncStorage.setItem(MODE_KEY, next).catch(() => {});
  };

  // 백그라운드 작업 (알림, Live Activity) - fire and forget
  const runBackgroundTasks = (
    ongoing: WorkSession | null,
    total: number,
    elapsed: number,
    goalSeconds: number | undefined,
    scheduleNotifications: boolean,
  ) => {
    if (ongoing) {
      if (scheduleNotifications) {
        // 알림 스케줄 (await 없이 실행, 실패는 타이머 흐름과 분리)
        void requestNotificationPermissions()
          .then((granted) => {
            if (!granted) return;
            void scheduleHourlyWorkNotifications(elapsed);
            void registerForPushNotifications();
          })
          .catch(() => {});
      }
      // Live Activity 업데이트
      const todayPart = elapsedSecondsToday(ongoing.start_time);
      const startAt = new Date(ongoing.start_time);
      isLiveActivityRunning().then((running) => {
        if (!running) {
          void startLiveActivity(startAt, total, goalSeconds);
        }
        void updateLiveActivity(todayPart, total, goalSeconds, startAt);
      });
    } else {
      // 알림 취소 및 Live Activity 종료
      void cancelHourlyWorkNotifications();
      void endLiveActivity();
    }
  };

  const loadData = async (isRefresh = false) => {
    // 첫 로드일 때만 로딩 표시
    if (!isRefresh) {
      setLoading(true);
    }

    try {
      const [total, ongoing, me] = await Promise.all([
        getTodayTotal(),
        getOngoingSession(),
        apiGetMe().catch(() => null),
      ]);
      const goal = me?.settings?.dailyGoalSeconds || dailyGoalSeconds;
      if (me?.settings?.dailyGoalSeconds) {
        setDailyGoalSeconds(me.settings.dailyGoalSeconds);
      }

      // 이전 날짜의 고아 세션 정리 (현재 진행 중인 세션은 제외)
      cleanupOrphanedSessions(ongoing?.id);

      setTodayTotal(total);

      let elapsed = 0;
      if (ongoing) {
        setCurrentSession(ongoing);
        setIsRunning(true);

        // 경과 시간 계산 (타임스탬프 기반으로 정확하게)
        elapsed = elapsedSecondsSince(ongoing.start_time);
        setElapsedSeconds(elapsed);
      } else {
        setCurrentSession(null);
        setIsRunning(false);
        setElapsedSeconds(0);
      }

      // UI 로딩 즉시 해제 (첫 로드인 경우)
      if (!isRefresh) {
        setLoading(false);
      }

      // 백그라운드 작업 실행 (await 없이). 탭 재방문마다 알림 재예약을 반복하지 않는다.
      runBackgroundTasks(ongoing, total, elapsed, goal, !isRefresh);
    } catch (error) {
      console.error('loadData error:', error);
      captureException(error, { where: 'loadData' });
      if (!isRefresh) {
        setLoading(false);
      }
    }
  };

  useFocusEffect(
    useCallback(() => {
      if (isInitialLoad.current) {
        // 첫 로드: 로딩 스피너 표시
        isInitialLoad.current = false;
        loadData(false);
      } else {
        // 탭 재방문: 기존 UI 유지하며 백그라운드 갱신
        loadData(true);
      }
    }, [])
  );

  useEffect(() => {
    if (isRunning) {
      intervalRef.current = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
  }, [isRunning]);

  // JS 타이머는 백그라운드에서 정지·throttle될 수 있으므로 포그라운드 복귀 시
  // 증가 횟수가 아니라 서버 세션의 절대 시작 시각으로 다시 계산한다.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      const ongoing = currentSessionRef.current;
      if (!ongoing) return;
      setElapsedSeconds(elapsedSecondsSince(ongoing.start_time));
      void getTodayTotal().then(setTodayTotal).catch(() => {});
    });
    return () => subscription.remove();
  }, []);

  // Live Activity 업데이트 (10초마다)
  useEffect(() => {
    if (isRunning && elapsedSeconds % 10 === 0) {
      const ongoing = currentSessionRef.current;
      const todayPart = ongoing
        ? elapsedSecondsToday(ongoing.start_time)
        : elapsedSeconds;
      void updateLiveActivity(
        todayPart,
        todayTotal,
        dailyGoalSeconds,
        ongoing ? new Date(ongoing.start_time) : undefined,
      );
    }
  }, [isRunning, elapsedSeconds, todayTotal, dailyGoalSeconds]);

  // 오늘 총 업무 시간(진행 중 세션 포함)
  const todayLive =
    todayTotal + (isRunning && currentSession ? elapsedSecondsToday(currentSession.start_time) : 0);
  const neonRingSize = Math.min(270, Math.round(winW * 0.66));

  const handleStartStop = async () => {
    if (startStopBusy.current) return;
    startStopBusy.current = true;
    try {
      await runStartStop();
    } finally {
      startStopBusy.current = false;
    }
  };

  const runStartStop = async () => {
    if (isRunning && currentSession) {
      // 종료 (타임스탬프 기반 duration 계산)
      const endedId = currentSession.id;
      const result = await endSession(currentSession.id, currentSession.start_time);
      if (!result) {
        Alert.alert(
          '종료 실패',
          '네트워크 상태를 확인하고 다시 시도해 주세요.',
        );
        return;
      }
      // 서버가 타임스탬프로 계산한 duration 우선(백그라운드 throttle로 과소집계되는 클라 elapsedSeconds 대신)
      const actualDuration = result.duration || elapsedSeconds;
      const sessionLabel = formatTime(actualDuration);
      track('session_end', { duration_seconds: actualDuration });
      setIsRunning(false);
      setElapsedSeconds(0);
      setCurrentSession(null);
      // 오늘 총계 다시 로드 (자정 넘김 세션의 정확한 처리)
      const total = await getTodayTotal();
      setTodayTotal(total);
      // 홈화면 위젯 갱신 (fire-and-forget, 실패 무해)
      publishWidgetData();
      // 시간별 알림 취소
      await cancelHourlyWorkNotifications();
      // Live Activity 종료
      await endLiveActivity();
      // 업무 기록 모달 표시 (무슨 업무 했는지 + 할일 연결)
      setEndedLabel(sessionLabel);
      setEndedSessionId(endedId);
    } else {
      // 시작
      const session = await startSession();
      if (!session) {
        Alert.alert(
          '시작 실패',
          '네트워크 상태를 확인하고 다시 시도해 주세요.',
        );
        return;
      }
      track('session_start');
      setCurrentSession(session);
      setIsRunning(true);
      setElapsedSeconds(0);
      // 알림 권한 요청 및 시간별 알림 스케줄
      const notificationGranted = await requestNotificationPermissions();
      if (notificationGranted) {
        void scheduleHourlyWorkNotifications().catch(() => {});
        void registerForPushNotifications();
      }
      // Live Activity 시작
      await startLiveActivity(
        new Date(session.start_time),
        todayTotal,
        dailyGoalSeconds,
      );
      // 홈화면 위젯 갱신 (fire-and-forget, 실패 무해)
      publishWidgetData();
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* 공지는 헤더 종 아이콘(AnnouncementBell)으로 이동 — 타이머 화면은 배너 공간 0 */}
      <View style={styles.segment} accessibilityRole="tablist">
        {MODES.map((m) => {
          const on = m.key === mode;
          return (
            <TouchableOpacity
              key={m.key}
              style={[styles.segItem, on && styles.segItemOn]}
              onPress={() => switchMode(m.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${m.label} 모드`}
            >
              <Text style={[styles.segText, on && styles.segTextOn]}>{m.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {mode === 'pomodoro' && (
        <ScrollView style={styles.panelScroll} contentContainerStyle={styles.panelContent}>
          <PomodoroPanel
            blockedByWork={isRunning && !pomoRunning}
            onRunningChange={setPomoRunning}
            onSessionChanged={() => void loadData(true)}
          />
        </ScrollView>
      )}
      {mode === 'countdown' && (
        <ScrollView style={styles.panelScroll} contentContainerStyle={styles.panelContent}>
          <CountdownPanel onRunningChange={setCountdownRunning} />
        </ScrollView>
      )}
      <ScrollView
        style={[styles.panelScroll, mode !== 'work' && styles.hidden]}
        contentContainerStyle={styles.panelContent}
      >
      {neonFxEnabled() ? (
        // 네온: 오로라 궤도 링 안에 오늘 총 시간, 버튼은 링 아래 알약
        <View style={styles.neonWrap}>
          <Text style={styles.dateText}>{formatDate()}</Text>
          <View style={[styles.neonRing, { width: neonRingSize, height: neonRingSize }]}>
            <AuroraRing
              size={neonRingSize}
              progress={Math.min(1, todayLive / (dailyGoalSeconds || 8 * 3600))}
              running={isRunning}
              active={timerFocused && mode === 'work'}
            />
            <Text style={styles.neonLabel}>오늘 총 업무 시간</Text>
            <Text style={styles.neonTime}>{formatTime(todayLive)}</Text>
            <Text style={styles.neonSub}>
              {isRunning
                ? `이번 세션 ${formatTime(elapsedSeconds)}`
                : `목표 ${formatGoalHours(dailyGoalSeconds || 8 * 3600)} 중 ${Math.min(100, Math.round((todayLive / (dailyGoalSeconds || 8 * 3600)) * 100))}%`}
            </Text>
          </View>
          <TouchableOpacity onPress={handleStartStop} activeOpacity={0.85} style={[styles.neonBtnShadow, { width: Math.min(winW - 56, 360) }]}>
            <LinearGradient
              colors={isRunning ? ['#FF4F9A', '#B04FFF'] : ['#FF4FD8', '#22D3FF']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={styles.neonBtn}
            >
              <Text style={styles.neonBtnText}>{isRunning ? '종료' : '시작'}</Text>
            </LinearGradient>
          </TouchableOpacity>
        </View>
      ) : (
      <>
      <Text style={[styles.dateText, compact && styles.compactGap]}>{formatDate()}</Text>
      <View style={[styles.timerSection, compact && styles.compactGap]}>
        <View
          style={[styles.statusPill, isRunning ? styles.statusPillRunning : styles.statusPillIdle]}
        >
          <Text
            style={[
              styles.statusPillText,
              isRunning ? styles.statusPillTextRunning : styles.statusPillTextIdle,
            ]}
          >
            {isRunning ? '업무 중' : '대기 중'}
          </Text>
        </View>
        <Text style={styles.timer}>{formatTime(elapsedSeconds)}</Text>
      </View>

      <View style={[styles.buttonContainer, compact && styles.compactGap]}>
        {/* 프로그레스 링 (버튼과 함께 1.3배 확대) */}
        <Svg width={234} height={234} style={styles.progressRing}>
          {/* 배경 원 */}
          <Circle
            cx={117}
            cy={117}
            r={110}
            stroke={colors.primaryLight}
            strokeWidth={7}
            fill="transparent"
          />
          {/* 프로그레스 원 */}
          {isRunning && (
            <Circle
              cx={117}
              cy={117}
              r={110}
              stroke={colors.primary}
              strokeWidth={7}
              fill="transparent"
              strokeDasharray={2 * Math.PI * 110}
              strokeDashoffset={2 * Math.PI * 110 * (1 - (elapsedSeconds % 60) / 60)}
              strokeLinecap="round"
              rotation={-90}
              origin="117, 117"
            />
          )}
        </Svg>
        <TouchableOpacity
          style={[styles.button, isRunning ? styles.stopButton : styles.startButton]}
          onPress={handleStartStop}
          activeOpacity={0.8}
        >
          <Text style={styles.buttonText}>{isRunning ? '종료' : '시작'}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.totalSection}>
        <Text style={styles.totalLabel}>오늘 총 업무 시간</Text>
        <Text style={styles.totalTime}>
          {formatTime(
            todayTotal +
              (isRunning && currentSession
                ? elapsedSecondsToday(currentSession.start_time)
                : 0),
          )}
        </Text>
      </View>
      </>
      )}
      </ScrollView>

      {/* 세션 종료 후 업무 기록 모달 — 닫으면 마일스톤 체크 */}
      <SessionEndModal
        sessionId={endedSessionId}
        elapsedLabel={endedLabel}
        onClose={() => {
          setEndedSessionId(null);
          checkMilestones();
        }}
      />

      {/* 새 업적 달성 축하 → 자랑하기 */}
      <MilestoneModal
        achievement={milestone}
        onClose={() => {
          setMilestone(null);
          // 마일스톤 축하를 닫는 순간은 긍정적 순간 → 리뷰 요청 시도 (내부에서 빈도 제한/자체 예외 처리).
          // 모달 fade-out 애니메이션이 끝난 뒤 요청해야 iOS 리뷰 시트가 조용히 드롭되며
          // 3회뿐인 평생 프롬프트를 헛되이 소진하는 걸 막는다.
          setTimeout(() => void maybeRequestReview(), 600);
        }}
        onShare={(a) => {
          setMilestone(null);
          setShareReq({
            kind: 'achievement',
            achievement: {
              icon: a.icon,
              title: a.title,
              desc: a.desc,
              categoryLabel: CATEGORY_LABEL[a.category],
            },
          });
        }}
      />
      <ShareCardModal request={shareReq} onClose={() => setShareReq(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  segment: {
    flexDirection: 'row',
    alignSelf: 'center',
    marginTop: 16,
    padding: 4,
    borderRadius: 14,
    backgroundColor: colors.primaryFaint,
    borderWidth: 1,
    borderColor: colors.line,
  },
  segItem: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 10 },
  segItemOn: { backgroundColor: colors.surface, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 2 },
  segText: { fontSize: 15, fontWeight: '600', color: colors.inkSub },
  segTextOn: { color: colors.primaryDark },
  hidden: { display: 'none' },
  panelScroll: { flex: 1 },
  compactGap: { marginBottom: 22 },
  panelContent: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: 20 },
  // 타이머 본문 — 전체 공간 중앙 정렬 (배너 슬롯 제거 → 완전 중앙)
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
  },
  neonWrap: { alignItems: 'center' },
  neonRing: { alignItems: 'center', justifyContent: 'center', marginTop: 44, marginBottom: 52 },
  neonLabel: { color: 'rgba(220,212,255,0.72)', fontSize: 14, fontWeight: '600' },
  neonTime: {
    color: '#FFFFFF', fontSize: 50, fontWeight: '300', fontVariant: ['tabular-nums'], marginVertical: 4,
    textShadowColor: 'rgba(122,92,255,0.9)', textShadowRadius: 16, textShadowOffset: { width: 0, height: 0 },
  },
  neonSub: { color: 'rgba(220,212,255,0.72)', fontSize: 13 },
  neonBtnShadow: {
    borderRadius: 30, // 폭은 화면 폭에 맞춰 인라인으로(링 폭에 묶이지 않게)
    shadowColor: '#FF4FD8', shadowOpacity: 0.45, shadowRadius: 18, shadowOffset: { width: 0, height: 6 },
  },
  neonBtn: { height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  neonBtnText: { color: '#0B0726', fontSize: 20, fontWeight: '800', letterSpacing: 1 },
  dateText: {
    fontSize: 18,
    color: colors.inkSub,
    fontWeight: '500',
    marginBottom: 40,
  },
  timerSection: {
    alignItems: 'center',
    marginBottom: 40,
  },
  buttonContainer: {
    width: 234,
    height: 234,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 40,
  },
  progressRing: {
    position: 'absolute',
  },
  // 상태 알약(pill) — 대기 중/업무 중
  statusPill: {
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 16,
  },
  statusPillIdle: {
    backgroundColor: colors.line,
  },
  statusPillRunning: {
    backgroundColor: colors.primaryFaint,
  },
  statusPillText: {
    fontSize: 14,
    fontWeight: '600',
  },
  statusPillTextIdle: {
    color: colors.inkSub,
  },
  statusPillTextRunning: {
    color: colors.primary,
  },
  timer: {
    fontSize: 64,
    fontWeight: '200',
    color: colors.ink,
    fontVariant: ['tabular-nums'],
    letterSpacing: 2,
  },
  button: {
    width: 195,
    height: 195,
    borderRadius: 98,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.25,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 6,
  },
  startButton: {
    backgroundColor: colors.primary,
  },
  stopButton: {
    backgroundColor: colors.danger,
  },
  buttonText: {
    color: colors.white,
    fontSize: 36,
    fontWeight: '700',
  },
  totalSection: {
    alignItems: 'center',
  },
  totalLabel: {
    fontSize: 16,
    color: colors.inkSub,
    marginBottom: 8,
  },
  totalTime: {
    fontSize: 36,
    fontWeight: '700',
    color: colors.primary,
  },
});
