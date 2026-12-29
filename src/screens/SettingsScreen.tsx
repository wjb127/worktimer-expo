import { useCallback, useEffect, useState } from 'react';
import AppModal from '../components/AppModal';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Switch,
  Alert,
  Linking,
  Platform,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import {
  WorkReminderSettings,
  WorkIntervalSettings,
  DEFAULT_WORK_REMINDER,
  DEFAULT_WORK_INTERVAL,
  INTERVAL_OPTIONS,
  getWorkReminderSettings,
  saveWorkReminderSettings,
  getWorkIntervalSettings,
  saveWorkIntervalSettings,
  scheduleWorkReminder,
  scheduleIntervalWorkNotifications,
  cancelIntervalWorkNotifications,
  requestNotificationPermissions,
  sendTestNotification,
  WeekDay,
} from '../lib/notifications';
import { useAuth } from '../lib/auth/AuthContext';
import AdBanner from '../components/AdBanner';
import AdFreeSection from '../components/AdFreeSection';
import { needsPrivacyOptions, showPrivacyOptions } from '../lib/ads';
import { track } from '../lib/analytics';
import { LinkProvider, linkGuest, linkProviders, signInWithCredential } from '../lib/auth/link';
import { apiFetch } from '../lib/api/client';
import { getVersionInfo } from '../lib/appVersion';
import {
  apiGetMe,
  apiGetStats,
  apiUpdateSettings,
  apiUpdateProfile,
  MeResponse,
  MeStats,
} from '../lib/api/profile';
import ShareCardModal, { ShareRequest } from '../components/ShareCardModal';
import { computeAchievements, CATEGORY_LABEL } from '../lib/achievements';
import { getOngoingSession } from '../lib/session';
import { colors, themeName, ThemeName } from '../theme/colors';
import { setThemeAndReload } from '../theme/themeStore';

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

// 설정 > 테마 선택지
const THEME_OPTIONS: { value: ThemeName; label: string; desc: string }[] = [
  { value: 'basic', label: '기본', desc: '밝은 바탕에 블루' },
  { value: 'glass', label: '리퀴드 글라스', desc: '어두운 그라데이션 바탕에 반투명 유리 카드' },
  { value: 'neon', label: '네온', desc: '남보라 우주 바탕에 마젠타·시안 빛' },
];

// 공개 배지 URL 베이스 (API 도메인 + /badge). 예: https://api.codeatlas.kr/badge/<handle>
const BADGE_BASE = `${(process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '')}/badge`;

// 일일 목표 스텝 (30분 단위, 0~24h)
const GOAL_STEP_SECONDS = 30 * 60;
const GOAL_MIN_SECONDS = 0;
const GOAL_MAX_SECONDS = 24 * 3600;
const GOAL_PRESETS = [4, 6, 8, 10]; // 시간 프리셋

// 로그인 수단 → 한글 라벨
function providerLabel(provider: string): string {
  switch (provider) {
    case 'apple':
      return 'Apple';
    case 'google':
      return 'Google';
    case 'dev':
      return '개발용';
    default:
      return provider || '게스트';
  }
}

// 초 → "1,614시간" 스타일 (천 단위 콤마)
function formatHours(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  return `${hours.toLocaleString('ko-KR')}시간`;
}

// 초 → 소수 1자리 시간 ("8.5h") — 목표 표시용
function formatGoalHours(seconds: number): string {
  const hours = seconds / 3600;
  // 정수면 소수점 제거
  return Number.isInteger(hours) ? `${hours}h` : `${hours.toFixed(1)}h`;
}

// ISO 날짜 → "YYYY-MM-DD"
function formatJoinDate(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// 가입일로부터 함께한 일수
function daysSince(iso: string): number {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 0;
  const diff = Date.now() - d.getTime();
  return Math.max(0, Math.floor(diff / (24 * 3600 * 1000)));
}

// 누적 요약 스탯 카드 (큰 파란 숫자 + 보조 라벨)
function StatCard({
  label,
  value,
  loading,
}: {
  label: string;
  value: string;
  loading: boolean;
}) {
  return (
    <View style={styles.statCard}>
      {loading ? (
        <View style={[styles.skeletonLine, { width: '60%', height: 22 }]} />
      ) : (
        <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>
          {value}
        </Text>
      )}
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

export default function SettingsScreen() {
  const { signOut, signInWithTokens } = useAuth();
  const [linking, setLinking] = useState<LinkProvider | null>(null);

  // 게스트 기록을 구글·애플 계정으로 옮겨 지킨다(서버에서 같은 계정을 승격 — 기록 그대로)
  const linkAccount = async (provider: LinkProvider) => {
    if (linking) return;
    setLinking(provider);
    try {
      const r = await linkGuest(provider);
      if (r.status === 'canceled') return;
      if (r.status === 'upgraded') {
        await signInWithTokens(r.accessToken, r.refreshToken);
        track('guest_linked', { provider });
        Alert.alert('계정을 연결했어요', '이제 앱을 지우거나 기기를 바꿔도 기록이 남아요.');
        void loadProfileAndStats(false);
        return;
      }
      if (r.status === 'already_linked') {
        Alert.alert(
          '이미 필타임 계정이 있어요',
          '이 계정으로는 전에 쓰던 필타임 기록이 있어요. 그 계정으로 바꾸면 지금 게스트 기록은 볼 수 없게 돼요.',
          [
            { text: '취소', style: 'cancel' },
            {
              text: '그 계정으로 바꾸기',
              style: 'destructive',
              onPress: async () => {
                try {
                  const pair = await signInWithCredential(r.credential);
                  if (!pair) return;
                  await signInWithTokens(pair.accessToken, pair.refreshToken);
                  track('guest_switched_account', { provider });
                  void loadProfileAndStats(false);
                } catch (e) {
                  Alert.alert('로그인하지 못했어요', String((e as Error)?.message ?? e));
                }
              },
            },
          ],
        );
        return;
      }
      void loadProfileAndStats(false);
    } catch (e) {
      Alert.alert('계정을 연결하지 못했어요', String((e as Error)?.message ?? e));
    } finally {
      setLinking(null);
    }
  };
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const handleLogout = () => {
    Alert.alert('로그아웃', '로그아웃하시겠어요?', [
      { text: '취소', style: 'cancel' },
      { text: '로그아웃', style: 'destructive', onPress: () => signOut() },
    ]);
  };

  const handleDeleteAccount = () => {
    Alert.alert(
      '계정 삭제',
      '모든 기록이 영구 삭제됩니다.',
      [
        { text: '취소', style: 'cancel' },
        {
          text: '삭제',
          style: 'destructive',
          onPress: async () => {
            // 감사 #6: 서버 삭제가 실제 성공했을 때만 로그아웃 — 실패를 성공처럼 보이지 않게.
            // 삭제 성공 후 로컬 정리 실패는 "삭제 실패"로 오표시하지 않는다(codex).
            let deleted = false;
            try {
              const res = await apiFetch('/auth/account', { method: 'DELETE' });
              deleted = res.ok;
            } catch {
              deleted = false;
            }
            if (!deleted) {
              Alert.alert(
                '삭제 실패',
                '계정 삭제에 실패했어요. 네트워크 확인 후 다시 시도해주세요.',
              );
              return;
            }
            try {
              await signOut();
            } catch {
              // 서버 삭제는 이미 완료 — 로컬 정리 실패는 조용히 넘어감(다음 실행 시 로그인 화면)
            }
          },
        },
      ],
    );
  };

  // ── 프로필 섹션 상태 ──
  const versionInfo = getVersionInfo();
  const [me, setMe] = useState<MeResponse | null>(null);
  const [stats, setStats] = useState<MeStats | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState(false);
  const [shareReq, setShareReq] = useState<ShareRequest | null>(null);
  const [goalSeconds, setGoalSeconds] = useState<number | null>(null);
  const [savingGoal, setSavingGoal] = useState(false);
  // 주간/월간 리캡 푸시 수신 — 서버가 SSOT(기본 true). false가 부활하지 않게 ?? 사용.
  const [recapPushEnabled, setRecapPushEnabled] = useState(true);
  const [recapPushSaving, setRecapPushSaving] = useState(false);
  const [showAdPrivacy, setShowAdPrivacy] = useState(false);

  useEffect(() => {
    void needsPrivacyOptions().then(setShowAdPrivacy);
  }, []);

  const handleToggleRecapPush = async (next: boolean) => {
    const prev = recapPushEnabled;
    setRecapPushEnabled(next);
    setRecapPushSaving(true);
    try {
      const res = await apiUpdateSettings({ recapPushEnabled: next });
      if (typeof res.recapPushEnabled === 'boolean') {
        setRecapPushEnabled(res.recapPushEnabled);
      }
    } catch {
      setRecapPushEnabled(prev);
      Alert.alert('오류', '리캡 알림 설정 변경에 실패했어요.');
    } finally {
      setRecapPushSaving(false);
    }
  };

  // ── 공개 배지 상태 ──
  const [handleInput, setHandleInput] = useState('');
  const [publicProfile, setPublicProfile] = useState(false);
  const [savedHandle, setSavedHandle] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  // me 로드되면 배지 필드 동기화
  useEffect(() => {
    if (me) {
      setHandleInput(me.handle ?? '');
      setSavedHandle(me.handle ?? null);
      setPublicProfile(me.publicProfile ?? false);
    }
  }, [me]);

  const badgeUrl = savedHandle ? `${BADGE_BASE}/${savedHandle}` : null;

  // 핸들 저장 (형식 검증은 서버가 최종 판단, 여기선 기초 정규화만)
  const saveHandle = async () => {
    const h = handleInput.trim().toLowerCase();
    if (!/^[a-z0-9_]{3,20}$/.test(h)) {
      Alert.alert('핸들 형식', '영문 소문자·숫자·언더스코어(_) 3~20자로 정해주세요.');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await apiUpdateProfile({ handle: h });
      setSavedHandle(res.handle);
      setHandleInput(res.handle ?? h);
      setPublicProfile(res.publicProfile);
      Alert.alert('저장됨', '배지 핸들이 설정됐어요.');
    } catch (e: unknown) {
      const msg = String((e as Error)?.message ?? '');
      if (msg.includes('409') || /taken|reserved/i.test(msg)) {
        Alert.alert('사용 불가', '이미 쓰이거나 예약된 핸들이에요. 다른 걸 시도해주세요.');
      } else {
        Alert.alert('오류', '핸들 저장에 실패했어요. 잠시 후 다시 시도해주세요.');
      }
    } finally {
      setSavingProfile(false);
    }
  };

  // 공개 토글 (낙관적)
  const togglePublic = async (next: boolean) => {
    if (next && !savedHandle) {
      Alert.alert('핸들 먼저', '배지를 공개하려면 먼저 핸들을 정해주세요.');
      return;
    }
    const prev = publicProfile;
    setPublicProfile(next);
    setSavingProfile(true);
    try {
      const res = await apiUpdateProfile({ publicProfile: next });
      setPublicProfile(res.publicProfile);
    } catch {
      setPublicProfile(prev);
      Alert.alert('오류', '공개 설정 변경에 실패했어요.');
    } finally {
      setSavingProfile(false);
    }
  };

  const copyBadgeUrl = async () => {
    if (!badgeUrl) return;
    await Clipboard.setStringAsync(badgeUrl);
    Alert.alert('복사됨', '배지 URL을 클립보드에 복사했어요.');
  };

  // GitHub README용 마크다운 스니펫 복사
  const copyBadgeMarkdown = async () => {
    if (!badgeUrl) return;
    const md = `[![필타임 배지](${badgeUrl})](https://filltime.app)`;
    await Clipboard.setStringAsync(md);
    Alert.alert('복사됨', 'README용 마크다운을 복사했어요.');
  };

  const loadProfileAndStats = useCallback(async (showSpinner = false) => {
    if (showSpinner) setProfileLoading(true);
    setProfileError(false);
    try {
      // /me, /me/stats 를 병렬 로드 — 하나가 실패해도 다른 하나는 표시
      const [meRes, statsRes] = await Promise.allSettled([
        apiGetMe(),
        apiGetStats(),
      ]);
      if (meRes.status === 'fulfilled') {
        setMe(meRes.value);
        setGoalSeconds(meRes.value.settings.dailyGoalSeconds);
        // boolean false가 기본값으로 덮이지 않도록 typeof로 명시 판별
        if (typeof meRes.value.settings.recapPushEnabled === 'boolean') {
          setRecapPushEnabled(meRes.value.settings.recapPushEnabled);
        }
      }
      if (statsRes.status === 'fulfilled') {
        setStats(statsRes.value);
      }
      if (meRes.status === 'rejected' && statsRes.status === 'rejected') {
        setProfileError(true);
      }
    } catch {
      setProfileError(true);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadProfileAndStats(true);
  }, [loadProfileAndStats]);

  // 일일 목표 변경 → PATCH /me/settings (낙관적 업데이트)
  const updateGoal = async (nextSeconds: number) => {
    const clamped = Math.min(
      GOAL_MAX_SECONDS,
      Math.max(GOAL_MIN_SECONDS, nextSeconds),
    );
    const prev = goalSeconds;
    setGoalSeconds(clamped);
    setSavingGoal(true);
    try {
      const res = await apiUpdateSettings({ dailyGoalSeconds: clamped });
      setGoalSeconds(res.dailyGoalSeconds);
    } catch {
      // 실패 시 이전 값으로 롤백 (조용히)
      setGoalSeconds(prev);
    } finally {
      setSavingGoal(false);
    }
  };

  const [reminderSettings, setReminderSettings] = useState<WorkReminderSettings>(DEFAULT_WORK_REMINDER);
  const [intervalSettings, setIntervalSettings] = useState<WorkIntervalSettings>(DEFAULT_WORK_INTERVAL);
  const [showTimePicker, setShowTimePicker] = useState(false);
  const [showDayPicker, setShowDayPicker] = useState(false);
  const [showIntervalPicker, setShowIntervalPicker] = useState(false);
  const [tempHour, setTempHour] = useState(9);
  const [tempMinute, setTempMinute] = useState(0);

  useFocusEffect(
    useCallback(() => {
      loadSettings();
      void loadProfileAndStats(false);
    }, [loadProfileAndStats])
  );

  const loadSettings = async () => {
    const [settings, interval] = await Promise.all([
      getWorkReminderSettings(),
      getWorkIntervalSettings(),
    ]);
    setReminderSettings(settings);
    setIntervalSettings(interval);
    setTempHour(settings.hour);
    setTempMinute(settings.minute);
  };

  const handleToggleReminder = async (enabled: boolean) => {
    if (enabled) {
      const hasPermission = await requestNotificationPermissions();
      if (!hasPermission) {
        Alert.alert('권한 필요', '알림을 받으려면 알림 권한이 필요합니다. 설정에서 권한을 허용해주세요.');
        return;
      }
    }

    const newSettings = { ...reminderSettings, enabled };
    setReminderSettings(newSettings);
    await saveWorkReminderSettings(newSettings);
    await scheduleWorkReminder(newSettings);
  };

  const handleSaveTime = async () => {
    const newSettings = { ...reminderSettings, hour: tempHour, minute: tempMinute };
    setReminderSettings(newSettings);
    await saveWorkReminderSettings(newSettings);
    if (newSettings.enabled) {
      await scheduleWorkReminder(newSettings);
    }
    setShowTimePicker(false);
  };

  const handleToggleDay = async (day: WeekDay) => {
    let newDays: WeekDay[];
    if (reminderSettings.days.includes(day)) {
      newDays = reminderSettings.days.filter((d) => d !== day);
    } else {
      newDays = [...reminderSettings.days, day].sort((a, b) => a - b);
    }

    const newSettings = { ...reminderSettings, days: newDays };
    setReminderSettings(newSettings);
    await saveWorkReminderSettings(newSettings);
    if (newSettings.enabled) {
      await scheduleWorkReminder(newSettings);
    }
  };

  const handleTestNotification = async () => {
    const hasPermission = await requestNotificationPermissions();
    if (!hasPermission) {
      Alert.alert('권한 필요', '알림 권한이 필요합니다.');
      return;
    }
    await sendTestNotification();
    Alert.alert('알림 전송', '2초 후 테스트 알림이 도착합니다.');
  };

  const formatTime = (hour: number, minute: number) => {
    const period = hour < 12 ? '오전' : '오후';
    const displayHour = hour === 0 ? 12 : hour > 12 ? hour - 12 : hour;
    return `${period} ${displayHour}:${String(minute).padStart(2, '0')}`;
  };

  const getSelectedDaysText = () => {
    if (reminderSettings.days.length === 0) return '없음';
    if (reminderSettings.days.length === 7) return '매일';
    if (
      reminderSettings.days.length === 5 &&
      [1, 2, 3, 4, 5].every((d) => reminderSettings.days.includes(d as WeekDay))
    ) {
      return '평일';
    }
    if (
      reminderSettings.days.length === 2 &&
      [0, 6].every((d) => reminderSettings.days.includes(d as WeekDay))
    ) {
      return '주말';
    }
    return reminderSettings.days.map((d) => WEEKDAY_NAMES[d]).join(', ');
  };

  const handleToggleIntervalNotification = async (enabled: boolean) => {
    if (enabled) {
      const hasPermission = await requestNotificationPermissions();
      if (!hasPermission) {
        Alert.alert('권한 필요', '알림을 받으려면 알림 권한이 필요합니다.');
        return;
      }
    }
    const newSettings = { ...intervalSettings, enabled };
    setIntervalSettings(newSettings);
    await saveWorkIntervalSettings(newSettings);

    // 진행 중인 세션이 있으면 알림 스케줄 업데이트
    const ongoingSession = await getOngoingSession();
    if (ongoingSession) {
      if (enabled) {
        const startTime = new Date(ongoingSession.start_time).getTime();
        const elapsed = Math.floor((Date.now() - startTime) / 1000);
        await scheduleIntervalWorkNotifications(elapsed, newSettings);
      } else {
        await cancelIntervalWorkNotifications();
      }
    }
  };

  const handleSelectInterval = async (minutes: number) => {
    const newSettings = { ...intervalSettings, intervalMinutes: minutes };
    setIntervalSettings(newSettings);
    await saveWorkIntervalSettings(newSettings);
    setShowIntervalPicker(false);

    // 진행 중인 세션이 있으면 알림 스케줄 업데이트
    const ongoingSession = await getOngoingSession();
    if (ongoingSession && newSettings.enabled) {
      const startTime = new Date(ongoingSession.start_time).getTime();
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      await scheduleIntervalWorkNotifications(elapsed, newSettings);
    }
  };

  const getIntervalText = (minutes: number): string => {
    const option = INTERVAL_OPTIONS.find((o) => o.value === minutes);
    return option ? option.label : `${minutes}분`;
  };

  const avatarLetter = me?.email?.trim()?.[0]?.toUpperCase() ?? '?';
  const goalForDisplay = goalSeconds ?? me?.settings.dailyGoalSeconds ?? 0;

  return (
    <View style={{ flex: 1 }}>
    <ScrollView style={styles.container}>
      {/* ── 프로필 섹션 (1차) ── */}
      <View style={styles.profileWrap}>
        {/* 프로필 카드 */}
        <View style={styles.profileCard}>
          {profileLoading ? (
            <View style={styles.profileRow}>
              <View style={[styles.avatar, styles.skeletonBlock]} />
              <View style={{ flex: 1 }}>
                <View style={[styles.skeletonLine, { width: '60%' }]} />
                <View
                  style={[styles.skeletonLine, { width: '40%', marginTop: 8 }]}
                />
              </View>
            </View>
          ) : (
            <View style={styles.profileRow}>
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{avatarLetter}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.emailRow}>
                  <Text style={styles.emailText} numberOfLines={1}>
                    {me?.email ?? '게스트'}
                  </Text>
                  {me && (
                    <View style={styles.providerBadge}>
                      <Text style={styles.providerBadgeText}>
                        {providerLabel(me.provider)}
                      </Text>
                    </View>
                  )}
                </View>
                <Text style={styles.joinText}>
                  {me
                    ? `가입일 ${formatJoinDate(me.createdAt)} · 함께한 지 ${daysSince(
                        me.createdAt,
                      )}일`
                    : '—'}
                </Text>
              </View>
            </View>
          )}
          {!profileLoading && me && (me.provider === 'guest' || !me.email) && (
            <View style={styles.guestNotice}>
              <Ionicons
                name="information-circle-outline"
                size={16}
                color={colors.primary}
              />
              <View style={{ flex: 1, gap: 8 }}>
                <Text style={styles.guestNoticeText}>
                  게스트 계정으로 이용 중이에요. 로그아웃하거나 앱을 삭제하면
                  기록을 복구할 수 없어요.
                </Text>
                {linkProviders().length > 0 && (
                  <View style={styles.linkRow}>
                    {linkProviders().map((p) => (
                      <TouchableOpacity
                        key={p}
                        style={[styles.linkBtn, p === 'apple' && styles.linkBtnApple]}
                        onPress={() => void linkAccount(p)}
                        disabled={linking != null}
                        accessibilityLabel={p === 'apple' ? 'Apple 계정으로 기록 지키기' : '구글 계정으로 기록 지키기'}
                      >
                        <Ionicons
                          name={p === 'apple' ? 'logo-apple' : 'logo-google'}
                          size={14}
                          color={p === 'apple' ? colors.white : colors.ink}
                        />
                        <Text style={[styles.linkBtnText, p === 'apple' && { color: colors.white }]}>
                          {linking === p ? '연결 중…' : p === 'apple' ? 'Apple로 기록 지키기' : '구글로 기록 지키기'}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </View>
          )}
        </View>

        {/* 누적 요약 (게이미피케이션) */}
        <Text style={styles.profileSectionTitle}>누적 요약</Text>
        <View style={styles.statGrid}>
          <StatCard
            label="총 시간"
            value={stats ? formatHours(stats.totalSeconds) : '—'}
            loading={profileLoading}
          />
          <StatCard
            label="총 세션"
            value={stats ? `${stats.totalSessions.toLocaleString('ko-KR')}회` : '—'}
            loading={profileLoading}
          />
          <StatCard
            label="현재 연속"
            value={stats ? `${stats.currentStreakDays}일` : '—'}
            loading={profileLoading}
          />
          <StatCard
            label="최장 연속"
            value={stats ? `${stats.longestStreakDays}일` : '—'}
            loading={profileLoading}
          />
          <StatCard
            label="이번주"
            value={stats ? formatHours(stats.thisWeekSeconds) : '—'}
            loading={profileLoading}
          />
          <StatCard
            label="이번달"
            value={stats ? formatHours(stats.thisMonthSeconds) : '—'}
            loading={profileLoading}
          />
        </View>
        {profileError && (
          <Text style={styles.profileErrorText}>
            프로필 정보를 불러오지 못했어요.
          </Text>
        )}

        {/* 주간/월간 몰입 리캡 진입 */}
        <TouchableOpacity
          style={styles.dashboardEntry}
          onPress={() => navigation.navigate('리캡', { range: 'week', offset: 1 })}
          activeOpacity={0.85}
        >
          <View style={styles.dashboardEntryLeft}>
            <Ionicons name="sparkles-outline" size={20} color={colors.primary} />
            <View>
              <Text style={styles.dashboardEntryTitle}>주간·월간 몰입 리캡</Text>
              <Text style={styles.dashboardEntrySub}>
                지난 기간 요약과 변화 한눈에 보기
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.inkSub} />
        </TouchableOpacity>

        {/* 상세 분석 대시보드 진입 (DoD/WoW/MoM/YoY) */}
        <TouchableOpacity
          style={styles.dashboardEntry}
          onPress={() => navigation.navigate('대시보드')}
          activeOpacity={0.85}
        >
          <View style={styles.dashboardEntryLeft}>
            <Ionicons name="analytics-outline" size={20} color={colors.primary} />
            <View>
              <Text style={styles.dashboardEntryTitle}>상세 분석 대시보드</Text>
              <Text style={styles.dashboardEntrySub}>
                일간·주간·월간·연간 변화 추이
              </Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={20} color={colors.inkSub} />
        </TouchableOpacity>

        {/* 내 기록 공유 (바이럴 — 잔디/누적/스트릭 카드 생성) */}
        <TouchableOpacity
          style={styles.shareButton}
          onPress={() => setShareReq({ kind: 'summary' })}
          activeOpacity={0.85}
        >
          <Ionicons name="share-social" size={18} color={colors.white} />
          <Text style={styles.shareButtonText}>내 기록 공유하기</Text>
        </TouchableOpacity>

        {/* 업적 — 달성한 업적 탭하면 공유 카드 */}
        {stats && (
          <>
            <Text style={styles.profileSectionTitle}>업적</Text>
            <View style={styles.achGrid}>
              {computeAchievements(stats).map((a) => (
                <TouchableOpacity
                  key={a.id}
                  style={[styles.achItem, !a.unlocked && styles.achItemLocked]}
                  activeOpacity={a.unlocked ? 0.7 : 1}
                  onPress={() =>
                    a.unlocked &&
                    setShareReq({
                      kind: 'achievement',
                      achievement: {
                        icon: a.icon,
                        title: a.title,
                        desc: a.desc,
                        categoryLabel: CATEGORY_LABEL[a.category],
                      },
                    })
                  }
                >
                  <Ionicons
                    name={a.unlocked ? a.icon : 'lock-closed'}
                    size={26}
                    color={a.unlocked ? colors.primary : colors.line}
                  />
                  <Text
                    style={[styles.achItemTitle, !a.unlocked && styles.achItemTitleLocked]}
                    numberOfLines={1}
                  >
                    {a.title}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </>
        )}

        {/* 일일 목표 설정 */}
        <Text style={styles.profileSectionTitle}>일일 목표</Text>
        <View style={styles.goalCard}>
          <View style={styles.goalStepperRow}>
            <TouchableOpacity
              style={[
                styles.stepperButton,
                (savingGoal || goalForDisplay <= GOAL_MIN_SECONDS) &&
                  styles.stepperButtonDisabled,
              ]}
              disabled={savingGoal || goalForDisplay <= GOAL_MIN_SECONDS}
              onPress={() => updateGoal(goalForDisplay - GOAL_STEP_SECONDS)}
            >
              <Ionicons name="remove" size={24} color={colors.primary} />
            </TouchableOpacity>

            <View style={styles.goalValueWrap}>
              <Text style={styles.goalValue}>
                {formatGoalHours(goalForDisplay)}
              </Text>
              <Text style={styles.goalValueSub}>하루 목표</Text>
            </View>

            <TouchableOpacity
              style={[
                styles.stepperButton,
                (savingGoal || goalForDisplay >= GOAL_MAX_SECONDS) &&
                  styles.stepperButtonDisabled,
              ]}
              disabled={savingGoal || goalForDisplay >= GOAL_MAX_SECONDS}
              onPress={() => updateGoal(goalForDisplay + GOAL_STEP_SECONDS)}
            >
              <Ionicons name="add" size={24} color={colors.primary} />
            </TouchableOpacity>
          </View>

          <View style={styles.goalPresetRow}>
            {GOAL_PRESETS.map((h) => {
              const presetSeconds = h * 3600;
              const isActive = goalForDisplay === presetSeconds;
              return (
                <TouchableOpacity
                  key={h}
                  style={[
                    styles.goalPreset,
                    isActive && styles.goalPresetActive,
                  ]}
                  disabled={savingGoal}
                  onPress={() => updateGoal(presetSeconds)}
                >
                  <Text
                    style={[
                      styles.goalPresetText,
                      isActive && styles.goalPresetTextActive,
                    ]}
                  >
                    {h}h
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </View>

      {/* 테마 섹션 — 고르면 저장 후 앱을 다시 불러와 적용 */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>테마</Text>
        {THEME_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            style={styles.settingItem}
            accessibilityRole="radio"
            accessibilityState={{ checked: themeName === opt.value }}
            onPress={() => {
              if (themeName === opt.value) return;
              Alert.alert('테마 바꾸기', `${opt.label} 테마로 바꾸려면 앱을 다시 불러와요.`, [
                { text: '취소', style: 'cancel' },
                {
                  text: '적용',
                  onPress: () => {
                    track('theme_change', { theme: opt.value });
                    setThemeAndReload(opt.value).catch(() =>
                      Alert.alert('오류', '테마를 바꾸지 못했어요. 앱을 껐다 켜 주세요.'),
                    );
                  },
                },
              ]);
            }}
          >
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>{opt.label}</Text>
              <Text style={styles.settingDescription}>{opt.desc}</Text>
            </View>
            <Ionicons
              name={themeName === opt.value ? 'checkmark-circle' : 'ellipse-outline'}
              size={24}
              color={themeName === opt.value ? colors.primary : colors.inkSub}
            />
          </TouchableOpacity>
        ))}
      </View>

      {/* 알림 섹션 */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>알림</Text>

        <View style={styles.settingItem}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>업무 시작 리마인더</Text>
            <Text style={styles.settingDescription}>설정한 시간에 알림을 받습니다</Text>
          </View>
          <Switch
            value={reminderSettings.enabled}
            onValueChange={handleToggleReminder}
            trackColor={{ false: colors.line, true: colors.primary }}
            thumbColor={colors.white}
          />
        </View>

        {reminderSettings.enabled && (
          <>
            <TouchableOpacity style={styles.settingItem} onPress={() => setShowTimePicker(true)}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingLabel}>알림 시간</Text>
              </View>
              <View style={styles.settingValue}>
                <Text style={styles.settingValueText}>
                  {formatTime(reminderSettings.hour, reminderSettings.minute)}
                </Text>
                <Ionicons name="chevron-forward" size={20} color={colors.inkSub} />
              </View>
            </TouchableOpacity>

            <TouchableOpacity style={styles.settingItem} onPress={() => setShowDayPicker(true)}>
              <View style={styles.settingInfo}>
                <Text style={styles.settingLabel}>반복 요일</Text>
              </View>
              <View style={styles.settingValue}>
                <Text style={styles.settingValueText}>{getSelectedDaysText()}</Text>
                <Ionicons name="chevron-forward" size={20} color={colors.inkSub} />
              </View>
            </TouchableOpacity>
          </>
        )}

        <TouchableOpacity style={styles.settingItem} onPress={handleTestNotification}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>테스트 알림 보내기</Text>
          </View>
          <Ionicons name="notifications-outline" size={20} color={colors.primary} />
        </TouchableOpacity>

        <View style={styles.settingItem}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>주간·월간 리캡 알림</Text>
            <Text style={styles.settingDescription}>
              매주 월요일·매월 1일 오전 9시에 몰입 요약을 받아요
            </Text>
          </View>
          <Switch
            value={recapPushEnabled}
            disabled={recapPushSaving}
            onValueChange={handleToggleRecapPush}
            trackColor={{ false: colors.line, true: colors.primary }}
            thumbColor={colors.white}
          />
        </View>
      </View>

      {/* 업무 중 반복 알림 섹션 */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>업무 중 알림</Text>

        <View style={styles.settingItem}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>반복 알림</Text>
            <Text style={styles.settingDescription}>업무 중 정기적으로 알림을 받습니다</Text>
          </View>
          <Switch
            value={intervalSettings.enabled}
            onValueChange={handleToggleIntervalNotification}
            trackColor={{ false: colors.line, true: colors.primary }}
            thumbColor={colors.white}
          />
        </View>

        {intervalSettings.enabled && (
          <TouchableOpacity
            style={styles.settingItem}
            onPress={() => setShowIntervalPicker(true)}
          >
            <View style={styles.settingInfo}>
              <Text style={styles.settingLabel}>알림 주기</Text>
            </View>
            <View style={styles.settingValue}>
              <Text style={styles.settingValueText}>
                {getIntervalText(intervalSettings.intervalMinutes)}
              </Text>
              <Ionicons name="chevron-forward" size={20} color="#C7C7CC" />
            </View>
          </TouchableOpacity>
        )}
      </View>

      {/* 공개 배지 섹션 — 핸들 설정 + 공개 토글 + 배지 URL 복사 */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>공개 배지</Text>
        <Text style={styles.badgeIntro}>
          내 몰입 기록을 GitHub·블로그에 붙일 수 있는 배지예요. 핸들을 정하고 공개하면
          이미지 주소가 만들어집니다.
        </Text>

        {/* 핸들 입력 */}
        <View style={styles.settingItem}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>핸들</Text>
            <Text style={styles.settingDescription}>영문 소문자·숫자·_ 3~20자</Text>
          </View>
        </View>
        <View style={styles.handleRow}>
          <View style={styles.handlePrefixBox}>
            <Text style={styles.handlePrefix}>@</Text>
            <TextInput
              style={styles.handleInput}
              value={handleInput}
              onChangeText={setHandleInput}
              placeholder="seungbeen"
              placeholderTextColor={colors.inkSub}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={20}
            />
          </View>
          <TouchableOpacity
            style={[styles.handleSaveBtn, savingProfile && styles.btnDisabled]}
            onPress={saveHandle}
            disabled={savingProfile}
          >
            <Text style={styles.handleSaveText}>저장</Text>
          </TouchableOpacity>
        </View>

        {/* 공개 토글 */}
        <View style={styles.settingItem}>
          <View style={styles.settingInfo}>
            <Text style={styles.settingLabel}>배지 공개</Text>
            <Text style={styles.settingDescription}>
              켜야 배지에 실제 기록이 표시됩니다 (끄면 비공개)
            </Text>
          </View>
          <Switch
            value={publicProfile}
            onValueChange={togglePublic}
            trackColor={{ false: colors.line, true: colors.primary }}
            thumbColor={colors.white}
          />
        </View>

        {/* 배지 URL + 복사 (핸들 있고 공개일 때) */}
        {badgeUrl && publicProfile && (
          <View style={styles.badgeUrlWrap}>
            <View style={styles.badgeUrlBox}>
              <Ionicons name="link-outline" size={16} color={colors.primary} />
              <Text style={styles.badgeUrlText} numberOfLines={1}>
                {badgeUrl}
              </Text>
            </View>
            <View style={styles.badgeActions}>
              <TouchableOpacity style={styles.badgeActionBtn} onPress={copyBadgeUrl}>
                <Ionicons name="copy-outline" size={16} color={colors.primary} />
                <Text style={styles.badgeActionText}>URL 복사</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.badgeActionBtn}
                onPress={copyBadgeMarkdown}
              >
                <Ionicons name="logo-markdown" size={16} color={colors.primary} />
                <Text style={styles.badgeActionText}>README 복사</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>



      <AdFreeSection />

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>정보</Text>
        <View style={styles.settingItem}>
          <Text style={styles.settingLabel}>버전</Text>
          <Text style={styles.versionText}>
            {versionInfo.version} ({versionInfo.build})
          </Text>
        </View>
        <View style={styles.settingItem}>
          <Text style={styles.settingLabel}>최근 업데이트</Text>
          <Text style={styles.versionText}>{versionInfo.updatedLabel}</Text>
        </View>
        {showAdPrivacy && (
          <TouchableOpacity style={styles.settingItem} onPress={() => void showPrivacyOptions()}>
            <Text style={styles.settingLabel}>광고 개인정보 설정</Text>
            <Ionicons name="chevron-forward" size={20} color={colors.inkSub} />
          </TouchableOpacity>
        )}
      </View>

      {/* 시간 선택 모달 */}
      <AppModal visible={showTimePicker} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowTimePicker(false)}
        >
          <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>알림 시간 설정</Text>
            <View style={styles.timePickerContainer}>
              <View style={styles.pickerColumn}>
                <TouchableOpacity onPress={() => setTempHour((h) => (h + 1) % 24)}>
                  <Ionicons name="chevron-up" size={24} color={colors.primary} />
                </TouchableOpacity>
                <Text style={styles.pickerValue}>{String(tempHour).padStart(2, '0')}</Text>
                <TouchableOpacity onPress={() => setTempHour((h) => (h - 1 + 24) % 24)}>
                  <Ionicons name="chevron-down" size={24} color={colors.primary} />
                </TouchableOpacity>
              </View>
              <Text style={styles.pickerSeparator}>:</Text>
              <View style={styles.pickerColumn}>
                <TouchableOpacity onPress={() => setTempMinute((m) => (m + 5) % 60)}>
                  <Ionicons name="chevron-up" size={24} color={colors.primary} />
                </TouchableOpacity>
                <Text style={styles.pickerValue}>{String(tempMinute).padStart(2, '0')}</Text>
                <TouchableOpacity onPress={() => setTempMinute((m) => (m - 5 + 60) % 60)}>
                  <Ionicons name="chevron-down" size={24} color={colors.primary} />
                </TouchableOpacity>
              </View>
            </View>
            <TouchableOpacity style={styles.saveButton} onPress={handleSaveTime}>
              <Text style={styles.saveButtonText}>저장</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </AppModal>

      {/* 요일 선택 모달 */}
      <AppModal visible={showDayPicker} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowDayPicker(false)}
        >
          <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>반복 요일 선택</Text>
            <View style={styles.dayPickerContainer}>
              {WEEKDAY_NAMES.map((name, index) => {
                const isSelected = reminderSettings.days.includes(index as WeekDay);
                return (
                  <TouchableOpacity
                    key={index}
                    style={[styles.dayButton, isSelected && styles.dayButtonSelected]}
                    onPress={() => handleToggleDay(index as WeekDay)}
                  >
                    <Text style={[styles.dayButtonText, isSelected && styles.dayButtonTextSelected]}>
                      {name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View style={styles.presetButtons}>
              <TouchableOpacity
                style={styles.presetButton}
                onPress={async () => {
                  const newSettings = { ...reminderSettings, days: [1, 2, 3, 4, 5] as WeekDay[] };
                  setReminderSettings(newSettings);
                  await saveWorkReminderSettings(newSettings);
                  if (newSettings.enabled) await scheduleWorkReminder(newSettings);
                }}
              >
                <Text style={styles.presetButtonText}>평일</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.presetButton}
                onPress={async () => {
                  const newSettings = { ...reminderSettings, days: [0, 1, 2, 3, 4, 5, 6] as WeekDay[] };
                  setReminderSettings(newSettings);
                  await saveWorkReminderSettings(newSettings);
                  if (newSettings.enabled) await scheduleWorkReminder(newSettings);
                }}
              >
                <Text style={styles.presetButtonText}>매일</Text>
              </TouchableOpacity>
            </View>
            <TouchableOpacity style={styles.saveButton} onPress={() => setShowDayPicker(false)}>
              <Text style={styles.saveButtonText}>완료</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </AppModal>

      {/* 알림 주기 선택 모달 */}
      <AppModal visible={showIntervalPicker} transparent animationType="fade">
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowIntervalPicker(false)}
        >
          <View style={styles.modalContent} onStartShouldSetResponder={() => true}>
            <Text style={styles.modalTitle}>알림 주기 선택</Text>
            <ScrollView style={styles.intervalList}>
              {INTERVAL_OPTIONS.map((option) => {
                const isSelected = intervalSettings.intervalMinutes === option.value;
                return (
                  <TouchableOpacity
                    key={option.value}
                    style={[styles.intervalOption, isSelected && styles.intervalOptionSelected]}
                    onPress={() => handleSelectInterval(option.value)}
                  >
                    <Text
                      style={[
                        styles.intervalOptionText,
                        isSelected && styles.intervalOptionTextSelected,
                      ]}
                    >
                      {option.label}
                    </Text>
                    {isSelected && (
                      <Ionicons name="checkmark" size={20} color={colors.primary} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TouchableOpacity
              style={styles.saveButton}
              onPress={() => setShowIntervalPicker(false)}
            >
              <Text style={styles.saveButtonText}>완료</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </AppModal>

      <View style={styles.accountSection}>
        <TouchableOpacity onPress={handleLogout} style={styles.accountButton}>
          <Text style={styles.logoutText}>로그아웃</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleDeleteAccount}
          style={styles.accountButton}
        >
          <Text style={styles.deleteAccountText}>계정 삭제</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
    <AdBanner />
    <ShareCardModal request={shareReq} onClose={() => setShareReq(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  // ── 프로필 섹션 ──
  profileWrap: {
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  profileCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  avatar: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontSize: 24,
    fontWeight: '700',
    color: colors.white,
  },
  emailRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  emailText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
    flexShrink: 1,
  },
  providerBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
    backgroundColor: colors.primaryFaint,
  },
  providerBadgeText: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.primary,
  },
  joinText: {
    fontSize: 13,
    color: colors.inkSub,
    marginTop: 4,
  },
  guestNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 12,
    padding: 10,
    borderRadius: 10,
    backgroundColor: colors.primaryFaint,
  },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  linkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  linkBtnApple: { backgroundColor: '#000', borderColor: '#000' },
  linkBtnText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  guestNoticeText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: colors.ink,
  },
  profileSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    marginTop: 24,
    marginBottom: 12,
  },
  statGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  // 2열 × 3행 그리드 — 카드를 크게 해 화면을 채운다
  statCard: {
    width: '48.3%',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 20,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 88,
  },
  statValue: {
    fontSize: 26,
    fontWeight: '800',
    color: colors.primary,
  },
  statLabel: {
    fontSize: 13,
    color: colors.inkSub,
    marginTop: 8,
  },
  dashboardEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 14,
    paddingHorizontal: 16,
    marginTop: 12,
  },
  dashboardEntryLeft: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  dashboardEntryTitle: { fontSize: 15, fontWeight: '700', color: colors.ink },
  dashboardEntrySub: { fontSize: 12, color: colors.inkSub, marginTop: 2 },
  shareButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 14,
    height: 50,
    borderRadius: 14,
    backgroundColor: colors.primary,
  },
  shareButtonText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  achGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  achItem: {
    width: '23%',
    aspectRatio: 1,
    backgroundColor: colors.card,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
    borderWidth: 1,
    borderColor: colors.line,
    gap: 4,
  },
  achItemLocked: { backgroundColor: colors.bg, opacity: 0.7 },
  achItemTitle: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.ink,
    textAlign: 'center',
  },
  achItemTitleLocked: { color: colors.inkSub },
  profileErrorText: {
    fontSize: 13,
    color: colors.inkSub,
    marginTop: 10,
  },
  goalCard: {
    backgroundColor: colors.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  goalStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  stepperButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primaryFaint,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperButtonDisabled: {
    opacity: 0.4,
  },
  goalValueWrap: {
    alignItems: 'center',
  },
  goalValue: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.primary,
  },
  goalValueSub: {
    fontSize: 12,
    color: colors.inkSub,
    marginTop: 2,
  },
  goalPresetRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 16,
  },
  goalPreset: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.bg,
    alignItems: 'center',
  },
  goalPresetActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  goalPresetText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSub,
  },
  goalPresetTextActive: {
    color: colors.white,
  },
  skeletonBlock: {
    backgroundColor: colors.line,
  },
  skeletonLine: {
    height: 14,
    borderRadius: 6,
    backgroundColor: colors.line,
  },
  accountSection: {
    marginTop: 24,
    marginBottom: 40,
    paddingHorizontal: 16,
  },
  accountButton: {
    paddingVertical: 16,
  },
  logoutText: {
    fontSize: 16,
    color: colors.primary,
  },
  deleteAccountText: {
    fontSize: 16,
    color: colors.danger,
  },
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  section: {
    backgroundColor: colors.card,
    marginTop: 20,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.line,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkSub,
    textTransform: 'uppercase',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    backgroundColor: colors.bg,
  },
  settingItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: colors.card,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  settingInfo: {
    flex: 1,
  },
  settingLabel: {
    fontSize: 16,
    color: colors.ink,
  },
  settingDescription: {
    fontSize: 13,
    color: colors.inkSub,
    marginTop: 2,
  },
  settingValue: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  settingValueText: {
    fontSize: 16,
    color: colors.inkSub,
    marginRight: 4,
  },
  versionText: {
    fontSize: 16,
    color: colors.inkSub,
  },
  // ── 공개 배지 ──
  badgeIntro: {
    fontSize: 13,
    color: colors.inkSub,
    lineHeight: 19,
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 6,
  },
  handleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  handlePrefixBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  handlePrefix: {
    fontSize: 16,
    color: colors.inkSub,
    marginRight: 2,
  },
  handleInput: {
    flex: 1,
    fontSize: 16,
    color: colors.ink,
    paddingVertical: 0,
  },
  handleSaveBtn: {
    height: 44,
    paddingHorizontal: 18,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnDisabled: { opacity: 0.5 },
  handleSaveText: { color: colors.white, fontSize: 15, fontWeight: '700' },
  badgeUrlWrap: {
    paddingHorizontal: 16,
    paddingBottom: 14,
    gap: 10,
  },
  badgeUrlBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primaryFaint,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 42,
  },
  badgeUrlText: {
    flex: 1,
    fontSize: 13,
    color: colors.primaryDark,
    fontWeight: '600',
  },
  badgeActions: {
    flexDirection: 'row',
    gap: 10,
  },
  badgeActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 42,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: colors.primaryFaint,
    backgroundColor: colors.primaryFaint,
  },
  badgeActionText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: colors.sheet,
    borderRadius: 12,
    padding: 20,
    width: '80%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.ink,
    textAlign: 'center',
    marginBottom: 20,
  },
  timePickerContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
  },
  pickerColumn: {
    alignItems: 'center',
  },
  pickerValue: {
    fontSize: 32,
    fontWeight: '600',
    color: colors.ink,
    marginVertical: 8,
  },
  pickerSeparator: {
    fontSize: 32,
    fontWeight: '600',
    color: colors.ink,
    marginHorizontal: 16,
  },
  dayPickerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginBottom: 16,
  },
  dayButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.primaryFaint,
  },
  dayButtonSelected: {
    backgroundColor: colors.primary,
  },
  dayButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSub,
  },
  dayButtonTextSelected: {
    color: colors.white,
  },
  presetButtons: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 12,
    marginBottom: 16,
  },
  presetButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    backgroundColor: colors.primaryFaint,
    borderRadius: 8,
  },
  presetButtonText: {
    fontSize: 14,
    color: colors.primary,
    fontWeight: '500',
  },
  saveButton: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  saveButtonText: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '600',
  },
  intervalList: {
    maxHeight: 300,
    marginBottom: 16,
  },
  intervalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  intervalOptionSelected: {
    backgroundColor: colors.primaryFaint,
  },
  intervalOptionText: {
    fontSize: 16,
    color: colors.ink,
  },
  intervalOptionTextSelected: {
    color: colors.primary,
    fontWeight: '600',
  },
});
