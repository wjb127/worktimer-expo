import { useCallback, useEffect, useRef, useState } from 'react';
import AppModal from '../components/AppModal';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { SonicNebula, neonFxEnabled } from '../components/NeonFx';
import { track } from '../lib/analytics';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Image } from 'react-native';
import { hasReferencePhoto, referencePhoto, saveReferencePhoto } from '../lib/alarmPhotos';
import { TimeWheel } from '../components/TimeRangeWheel';
import { ALARM_SOUNDS, resolveAlarmSound, type AlarmSoundId } from '../lib/alarmSounds';
import { playAlarmPreview, stopAlarmPreview } from '../lib/alarmSoundPreview';
import {
  AlarmItem,
  AVAILABLE_MISSIONS,
  MISSION_LABEL,
  MissionType,
  WEEKDAY_SHORT,
  alarmSupport,
  needsFullScreenPermission,
  nextFireDate,
  openFullScreenSettings,
  deleteAlarm,
  describeRepeat,
  describeUntil,
  formatTime,
  loadAlarms,
  newAlarm,
  reconcileAlarms,
  requestAlarmPermission,
  saveAlarm,
} from '../lib/alarms';

const MISSION_ICON: Record<MissionType, keyof typeof Ionicons.glyphMap> = {
  none: 'notifications-outline',
  math: 'calculator-outline',
  typing: 'create-outline',
  shake: 'phone-portrait-outline',
  photo: 'camera-outline',
};

const LEVEL_LABEL = ['', '쉬움', '보통', '어려움'];

export default function AlarmScreen() {
  const [alarms, setAlarms] = useState<AlarmItem[]>([]);
  const [editing, setEditing] = useState<AlarmItem | null>(null);
  const [pendingPhotoUri, setPendingPhotoUri] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [, setTick] = useState(0);
  const support = alarmSupport();
  const [fullScreenOff, setFullScreenOff] = useState(false);

  const refresh = useCallback(async () => {
    const list = await loadAlarms();
    setAlarms(await reconcileAlarms(list));
    setFullScreenOff(needsFullScreenPermission());
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );

  // "N시간 뒤에 울려요" 문구를 1분마다 새로
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 60_000);
    return () => clearInterval(t);
  }, []);

  const ensurePermission = async (): Promise<boolean> => {
    const ok = await requestAlarmPermission();
    if (!ok) {
      Alert.alert(
        '알람 권한이 꺼져 있어요',
        Platform.OS === 'android'
          ? '설정에서 필타임의 알림과 알람·리마인더를 허용해야 알람이 울려요.'
          : '설정 > 필타임 > 알람을 켜야 알람이 울려요.',
        [
          { text: '닫기', style: 'cancel' },
          { text: '설정 열기', onPress: () => Linking.openSettings() },
        ],
      );
    }
    return ok;
  };

  const persist = async (a: AlarmItem) => {
    if (a.enabled && !(await ensurePermission())) return false;
    try {
      setAlarms(await saveAlarm(alarms, a));
      return true;
    } catch (e) {
      Alert.alert('알람을 저장하지 못했어요', String((e as Error)?.message ?? e));
      return false;
    }
  };

  const toggle = (a: AlarmItem, enabled: boolean) => {
    void persist({ ...a, enabled });
  };

  const openNew = () => {
    setIsNew(true);
    setPendingPhotoUri(null);
    setEditing(newAlarm());
  };

  const openEdit = (a: AlarmItem) => {
    setIsNew(false);
    setPendingPhotoUri(null);
    setEditing({ ...a });
  };

  const onSave = async () => {
    if (!editing) return;
    if (editing.mission === 'photo' && !pendingPhotoUri && !hasReferencePhoto(editing.id)) {
      Alert.alert('기준 사진이 필요해요', '알람을 끌 때 찍을 장소(예: 세면대)를 먼저 찍어 주세요.');
      return;
    }
    if (await persist({ ...editing, enabled: true })) {
      // OS·목록 저장이 성공한 뒤에만 기준 사진을 확정(취소 시 고아 파일·기존 사진 덮어쓰기 방지)
      if (editing.mission === 'photo' && pendingPhotoUri) {
        saveReferencePhoto(editing.id, pendingPhotoUri);
      }
      track('alarm_saved', {
        isNew,
        mission: editing.mission,
        level: editing.level,
        repeatDays: editing.weekdays.length,
        hour: editing.hour,
      });
      setPendingPhotoUri(null);
      setEditing(null);
    }
  };

  const onDelete = () => {
    if (!editing) return;
    Alert.alert('알람 삭제', '이 알람을 지울까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: async () => {
          setAlarms(await deleteAlarm(alarms, editing.id));
          setEditing(null);
        },
      },
    ]);
  };

  // 네온 테마: 맨 위에 음파 성운과 가장 빠른 다음 알람
  const { width: winW } = useWindowDimensions();
  const alarmFocused = useIsFocused();
  const nextUp = alarms
    .filter((a) => a.enabled)
    .map((a) => ({ a, at: nextFireDate(a) }))
    .filter((x): x is { a: AlarmItem; at: Date } => x.at !== null)
    .sort((x, y) => x.at.getTime() - y.at.getTime())[0];

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {neonFxEnabled() && (
          <View style={[styles.hero, { marginHorizontal: -16, marginTop: -16 }]}>
            <SonicNebula width={winW} height={230} active={alarmFocused} />
            <Text style={styles.heroLabel}>{nextUp ? '다음 알람' : '켜진 알람이 없어요'}</Text>
            {nextUp && <Text style={styles.heroTime}>{formatTime(nextUp.a)}</Text>}
            <Text style={styles.heroUntil}>
              {nextUp ? describeUntil(nextUp.a) : '+ 를 눌러 알람을 추가해 보세요'}
            </Text>
          </View>
        )}
        {support !== 'supported' && (
          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={20} color={colors.primaryDark} />
            <Text style={styles.noticeText}>
              {support === 'fallback'
                ? 'iOS 26 미만에서는 알림으로 울려요. 무음 모드에서는 소리가 나지 않으니 벨소리를 켜 두세요. iOS 26으로 업데이트하면 시계 앱처럼 확실하게 울려요.'
                : '이 버전에서는 알람을 쓸 수 없어요. 앱을 최신 버전으로 업데이트해 주세요.'}
            </Text>
          </View>
        )}

        {support === 'supported' && fullScreenOff && (
          <TouchableOpacity
            style={styles.notice}
            onPress={() => {
              openFullScreenSettings();
            }}
            accessibilityLabel="전체 화면 알람 권한 켜기"
          >
            <Ionicons name="phone-portrait-outline" size={20} color={colors.primaryDark} />
            <Text style={styles.noticeText}>
              잠금화면에 알람 화면이 뜨게 하려면 '전체 화면 알림'을 허용해 주세요. 눌러서 설정 열기
            </Text>
          </TouchableOpacity>
        )}

        {alarms.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="alarm-outline" size={56} color={colors.primaryLight} />
            <Text style={styles.emptyTitle}>아직 알람이 없어요</Text>
            <Text style={styles.emptySub}>미션을 끝내야 꺼지는 알람으로{'\n'}확실하게 일어나 보세요.</Text>
          </View>
        ) : (
          alarms.map((a) => (
            <TouchableOpacity
              key={a.id}
              style={styles.card}
              activeOpacity={0.8}
              onPress={() => openEdit(a)}
              accessibilityLabel={`${formatTime(a)} 알람 편집`}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.time, !a.enabled && styles.dim]}>{formatTime(a)}</Text>
                <View style={styles.metaRow}>
                  <Text style={[styles.meta, !a.enabled && styles.dim]}>
                    {describeRepeat(a.weekdays)}
                    {a.label ? ` · ${a.label}` : ''}
                  </Text>
                </View>
                <View style={styles.metaRow}>
                  <Ionicons
                    name={MISSION_ICON[a.mission]}
                    size={14}
                    color={a.enabled ? colors.primary : colors.inkSub}
                  />
                  <Text style={[styles.mission, !a.enabled && styles.dim]}>
                    {MISSION_LABEL[a.mission]}
                    {a.mission !== 'none' ? ` · ${LEVEL_LABEL[a.level]}` : ''}
                  </Text>
                </View>
                {a.enabled && <Text style={styles.until}>{describeUntil(a)}</Text>}
              </View>
              <Switch
                value={a.enabled}
                onValueChange={(v) => toggle(a, v)}
                disabled={support === 'not-yet'}
                trackColor={{ false: colors.line, true: colors.primary }}
                thumbColor={colors.white}
              />
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <TouchableOpacity
        style={[styles.fab, support === 'not-yet' && { opacity: 0.4 }]}
        onPress={openNew}
        disabled={support === 'not-yet'}
        accessibilityLabel="알람 추가"
      >
        <Ionicons name="add" size={32} color={colors.white} />
      </TouchableOpacity>

      <AlarmEditor
        alarm={editing}
        isNew={isNew}
        pendingPhotoUri={pendingPhotoUri}
        onPendingPhoto={setPendingPhotoUri}
        onChange={setEditing}
        onClose={() => {
          setPendingPhotoUri(null);
          setEditing(null);
        }}
        onSave={onSave}
        onDelete={onDelete}
      />
    </View>
  );
}

function AlarmEditor({
  alarm,
  isNew,
  pendingPhotoUri,
  onPendingPhoto,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  alarm: AlarmItem | null;
  isNew: boolean;
  pendingPhotoUri: string | null;
  onPendingPhoto: (uri: string | null) => void;
  onChange: (a: AlarmItem) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoVer, setPhotoVer] = useState(0);
  const [previewing, setPreviewing] = useState<AlarmSoundId | null>(null);
  // 편집 창이 닫히면 미리듣기도 멈춘다
  const open = !!alarm;
  useEffect(() => {
    if (!open) setPreviewing(null);
    return () => stopAlarmPreview();
  }, [open]);
  if (!alarm) return null;
  const sound = resolveAlarmSound(alarm.sound);
  const preview = (id: AlarmSoundId) => {
    setPreviewing((cur) => (cur === id ? null : id));
    playAlarmPreview(id);
  };
  const savedPhoto = alarm.mission === 'photo' && hasReferencePhoto(alarm.id);
  const photoPreviewUri = pendingPhotoUri ?? (savedPhoto ? `${referencePhoto(alarm.id).uri}?v=${photoVer}` : null);
  const hasPhoto = Boolean(photoPreviewUri);
  const set = (patch: Partial<AlarmItem>) => onChange({ ...alarm, ...patch });
  const toggleDay = (d: number) =>
    set({
      weekdays: alarm.weekdays.includes(d)
        ? alarm.weekdays.filter((x) => x !== d)
        : [...alarm.weekdays, d].sort(),
    });

  return (
    <AppModal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
          <View style={styles.sheetHeader}>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Text style={styles.headerBtn}>취소</Text>
            </TouchableOpacity>
            <Text style={styles.sheetTitle}>{isNew ? '알람 추가' : '알람 편집'}</Text>
            <TouchableOpacity onPress={onSave} hitSlop={8}>
              <Text style={[styles.headerBtn, styles.headerSave]}>저장</Text>
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <TimeWheel
              value={formatTime(alarm)}
              onChange={(v) => {
                const [h, m] = v.split(':').map(Number);
                set({ hour: h, minute: m });
              }}
            />
            <Text style={styles.untilCenter}>{describeUntil({ ...alarm, enabled: true })}</Text>

            <Text style={styles.label}>반복</Text>
            <View style={styles.dayRow}>
              {WEEKDAY_SHORT.map((name, d) => {
                const on = alarm.weekdays.includes(d);
                return (
                  <TouchableOpacity
                    key={name}
                    style={[styles.day, on && styles.dayOn]}
                    onPress={() => toggleDay(d)}
                    accessibilityLabel={`${name}요일 반복 ${on ? '끄기' : '켜기'}`}
                  >
                    <Text style={[styles.dayText, on && styles.dayTextOn, d === 0 && !on && { color: colors.danger }]}>
                      {name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.hint}>{describeRepeat(alarm.weekdays)}</Text>

            <Text style={styles.label}>미션</Text>
            <View style={styles.missionGrid}>
              {AVAILABLE_MISSIONS.map((m) => {
                const on = alarm.mission === m;
                return (
                  <TouchableOpacity
                    key={m}
                    style={[styles.missionBtn, on && styles.missionBtnOn]}
                    onPress={() => set({ mission: m })}
                  >
                    <Ionicons name={MISSION_ICON[m]} size={22} color={on ? colors.primary : colors.inkSub} />
                    <Text style={[styles.missionText, on && styles.missionTextOn]}>{MISSION_LABEL[m]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {alarm.mission === 'photo' && (
              <View style={styles.photoSetup}>
                {photoPreviewUri ? (
                  <Image
                    key={`${photoPreviewUri}-${photoVer}`}
                    source={{ uri: photoPreviewUri }}
                    style={styles.photoThumb}
                  />
                ) : (
                  <View style={[styles.photoThumb, styles.photoEmpty]}>
                    <Ionicons name="image-outline" size={26} color={colors.inkSub} />
                  </View>
                )}
                <View style={{ flex: 1, gap: 6 }}>
                  <Text style={styles.photoText}>
                    {hasPhoto ? '알람을 끌 때 이 장소를 다시 찍어요.' : '아침에 가야 하는 장소(세면대·현관 등)를 찍어 두세요.'}
                  </Text>
                  <TouchableOpacity style={styles.photoBtn} onPress={() => setCameraOpen(true)}>
                    <Text style={styles.photoBtnText}>{hasPhoto ? '다시 찍기' : '기준 사진 찍기'}</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {alarm.mission !== 'none' ? (
              <>
                <Text style={styles.label}>난이도</Text>
                <View style={styles.segment}>
                  {([1, 2, 3] as const).map((lv) => (
                    <TouchableOpacity
                      key={lv}
                      style={[styles.segBtn, alarm.level === lv && styles.segBtnOn]}
                      onPress={() => set({ level: lv })}
                    >
                      <Text style={[styles.segText, alarm.level === lv && styles.segTextOn]}>
                        {LEVEL_LABEL[lv]}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.hint}>
                  {alarmSupport() === 'fallback'
                    ? '알림이 1분 간격으로 3번 울려요. 알림을 눌러 미션을 끝내 주세요.'
                    : '알람 화면에서 끄기를 누르면 1분 뒤 다시 울려요. 미션을 끝내야 완전히 꺼져요.'}
                </Text>
              </>
            ) : alarmSupport() === 'fallback' ? null : (
              <>
                <Text style={styles.label}>다시 알림</Text>
                <View style={styles.segment}>
                  {[0, 5, 10].map((m) => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.segBtn, alarm.snoozeMinutes === m && styles.segBtnOn]}
                      onPress={() => set({ snoozeMinutes: m })}
                    >
                      <Text style={[styles.segText, alarm.snoozeMinutes === m && styles.segTextOn]}>
                        {m === 0 ? '안 함' : `${m}분`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

            <Text style={styles.label}>알람음</Text>
            <View style={styles.soundList}>
              {ALARM_SOUNDS.map((x, i) => {
                const on = sound === x.id;
                const playing = previewing === x.id;
                return (
                  <TouchableOpacity
                    key={x.id}
                    style={[styles.soundRow, i > 0 && styles.soundRowBorder]}
                    onPress={() => {
                      set({ sound: x.id });
                      if (!playing) preview(x.id);
                    }}
                    accessibilityLabel={`알람음 ${x.name}${on ? ', 선택됨' : ''}`}
                  >
                    <TouchableOpacity
                      onPress={() => preview(x.id)}
                      hitSlop={8}
                      accessibilityLabel={`${x.name} ${playing ? '미리듣기 멈춤' : '미리듣기'}`}
                    >
                      <Ionicons name={playing ? 'stop-circle' : 'play-circle'} size={30} color={colors.primary} />
                    </TouchableOpacity>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.soundName, on && styles.soundNameOn]}>{x.name}</Text>
                      <Text style={styles.soundDesc}>{x.desc}</Text>
                    </View>
                    {on && <Ionicons name="checkmark" size={22} color={colors.primary} />}
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>이름</Text>
            <TextInput
              style={styles.input}
              placeholder="예: 기상, 독서실 출발"
              placeholderTextColor={colors.inkSub}
              value={alarm.label}
              onChangeText={(t) => set({ label: t.slice(0, 30) })}
            />

            {!isNew && (
              <TouchableOpacity style={styles.deleteBtn} onPress={onDelete}>
                <Text style={styles.deleteText}>알람 삭제</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
      {cameraOpen && (
        <ReferenceCamera
          onClose={() => setCameraOpen(false)}
          onCaptured={(uri) => {
            onPendingPhoto(uri);
            setPhotoVer((v) => v + 1);
            setCameraOpen(false);
          }}
        />
      )}
    </AppModal>
  );
}

// 사진 미션 기준 사진 촬영
function ReferenceCamera({
  onClose,
  onCaptured,
}: {
  onClose: () => void;
  onCaptured: (uri: string) => void;
}) {
  const [perm, requestPerm] = useCameraPermissions();
  const cam = useRef<CameraView>(null);
  const [busy, setBusy] = useState(false);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (perm && !perm.granted && perm.canAskAgain) void requestPerm();
  }, [perm, requestPerm]);

  const shoot = async () => {
    if (!cam.current || busy) return;
    setBusy(true);
    try {
      const pic = await cam.current.takePictureAsync({ quality: 0.5 });
      onCaptured(pic.uri);
    } catch (e) {
      Alert.alert('사진을 찍지 못했어요', String((e as Error)?.message ?? e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[StyleSheet.absoluteFill, styles.camRoot, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}>
      <View style={styles.camHeader}>
        <TouchableOpacity onPress={onClose} hitSlop={8}>
          <Text style={styles.camClose}>닫기</Text>
        </TouchableOpacity>
        <Text style={styles.camTitle}>기준 사진</Text>
        <View style={{ width: 40 }} />
      </View>
      <View style={styles.camBox}>
        {perm?.granted ? (
          <CameraView ref={cam} style={StyleSheet.absoluteFill} facing="back" />
        ) : perm && !perm.canAskAgain ? (
          <TouchableOpacity onPress={() => Linking.openSettings()}>
            <Text style={styles.camHint}>설정에서 카메라 권한을 켜 주세요</Text>
          </TouchableOpacity>
        ) : (
          <Text style={styles.camHint}>카메라 권한을 확인하는 중…</Text>
        )}
      </View>
      <Text style={styles.camHint}>특징이 잘 보이는 곳을 밝게 찍을수록 아침에 잘 맞아요</Text>
      <TouchableOpacity
        style={[styles.shutter, busy && { opacity: 0.5 }]}
        onPress={shoot}
        disabled={busy || !perm?.granted}
        accessibilityLabel="기준 사진 촬영"
      >
        <View style={styles.shutterInner} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 16, paddingBottom: 120, gap: 12 },
  hero: { height: 230, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  heroLabel: { color: 'rgba(230,220,255,0.75)', fontSize: 13, fontWeight: '600', letterSpacing: 1 },
  heroTime: {
    color: '#FFFFFF', fontSize: 56, fontWeight: '800', fontVariant: ['tabular-nums'], marginVertical: 2,
    textShadowColor: 'rgba(255,79,216,0.8)', textShadowRadius: 18, textShadowOffset: { width: 0, height: 0 },
  },
  heroUntil: { color: '#7FE8FF', fontSize: 14, fontWeight: '600' },
  notice: {
    flexDirection: 'row',
    gap: 8,
    padding: 14,
    borderRadius: 14,
    backgroundColor: colors.primaryFaint,
    borderWidth: 1,
    borderColor: colors.primaryLight,
  },
  noticeText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.ink },
  empty: { alignItems: 'center', paddingTop: 80, gap: 10 },
  emptyTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  emptySub: { fontSize: 14, lineHeight: 21, color: colors.inkSub, textAlign: 'center' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 18,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  time: { fontSize: 40, fontWeight: '700', color: colors.ink, fontVariant: ['tabular-nums'] },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  meta: { fontSize: 14, color: colors.inkSub },
  mission: { fontSize: 13, fontWeight: '600', color: colors.primary },
  until: { fontSize: 12, color: colors.inkSub, marginTop: 6 },
  dim: { color: colors.inkSub, opacity: 0.6 },
  fab: {
    position: 'absolute',
    right: 20,
    bottom: 24,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 14,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sheetTitle: { fontSize: 17, fontWeight: '700', color: colors.ink },
  headerBtn: { fontSize: 16, color: colors.inkSub },
  headerSave: { color: colors.primary, fontWeight: '700' },
  untilCenter: { textAlign: 'center', fontSize: 13, color: colors.primary, marginTop: 8 },
  label: { fontSize: 14, fontWeight: '700', color: colors.ink, marginTop: 22, marginBottom: 10 },
  hint: { fontSize: 12, lineHeight: 18, color: colors.inkSub, marginTop: 8 },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between' },
  day: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  dayText: { fontSize: 15, fontWeight: '600', color: colors.ink },
  dayTextOn: { color: colors.white },
  missionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  missionBtn: {
    width: '31%',
    flexGrow: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.line,
  },
  missionBtnOn: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  missionText: { fontSize: 13, fontWeight: '600', color: colors.inkSub },
  missionTextOn: { color: colors.primary },
  segment: { flexDirection: 'row', gap: 8 },
  photoSetup: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    marginTop: 12,
    padding: 12,
    borderRadius: 14,
    backgroundColor: colors.primaryFaint,
  },
  photoThumb: { width: 72, height: 72, borderRadius: 12 },
  photoEmpty: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.line },
  photoText: { fontSize: 13, lineHeight: 19, color: colors.ink },
  photoBtn: { alignSelf: 'flex-start', backgroundColor: colors.primary, borderRadius: 10, paddingHorizontal: 14, paddingVertical: 8 },
  photoBtnText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  camRoot: { backgroundColor: '#000', paddingHorizontal: 16, gap: 16, alignItems: 'center' },
  camHeader: { alignSelf: 'stretch', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  camClose: { color: '#fff', fontSize: 16 },
  camTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  camBox: { alignSelf: 'stretch', flex: 1, borderRadius: 20, overflow: 'hidden', backgroundColor: '#111', alignItems: 'center', justifyContent: 'center' },
  camHint: { color: '#CBD5E1', fontSize: 13, textAlign: 'center' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  segBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.line,
    alignItems: 'center',
  },
  segBtnOn: { borderColor: colors.primary, backgroundColor: colors.primaryFaint },
  segText: { fontSize: 14, fontWeight: '600', color: colors.inkSub },
  segTextOn: { color: colors.primary },
  soundList: { borderWidth: 1.5, borderColor: colors.line, borderRadius: 12, overflow: 'hidden' },
  soundRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 10 },
  soundRowBorder: { borderTopWidth: 1, borderTopColor: colors.line },
  soundName: { fontSize: 15, fontWeight: '600', color: colors.ink },
  soundNameOn: { color: colors.primary },
  soundDesc: { fontSize: 12, color: colors.inkSub, marginTop: 2 },
  input: {
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
    color: colors.ink,
  },
  deleteBtn: { marginTop: 28, marginBottom: 8, alignItems: 'center', paddingVertical: 12 },
  deleteText: { fontSize: 15, fontWeight: '600', color: colors.danger },
});
