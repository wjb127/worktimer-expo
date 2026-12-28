import { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../theme/colors';
import { track } from '../lib/analytics';
import { TimeWheel } from '../components/TimeRangeWheel';
import {
  AlarmItem,
  AVAILABLE_MISSIONS,
  MISSION_LABEL,
  MissionType,
  WEEKDAY_SHORT,
  alarmSupport,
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
  const [isNew, setIsNew] = useState(false);
  const [, setTick] = useState(0);
  const support = alarmSupport();

  const refresh = useCallback(async () => {
    const list = await loadAlarms();
    setAlarms(await reconcileAlarms(list));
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
        '설정 > 필타임 > 알람을 켜야 알람이 울려요.',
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
    setEditing(newAlarm());
  };

  const openEdit = (a: AlarmItem) => {
    setIsNew(false);
    setEditing({ ...a });
  };

  const onSave = async () => {
    if (!editing) return;
    if (await persist({ ...editing, enabled: true })) {
      track('alarm_saved', {
        isNew,
        mission: editing.mission,
        level: editing.level,
        repeatDays: editing.weekdays.length,
        hour: editing.hour,
      });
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

  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {support !== 'supported' && (
          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={20} color={colors.primaryDark} />
            <Text style={styles.noticeText}>
              {support === 'needs-ios26'
                ? '알람은 iOS 26 이상에서 쓸 수 있어요. 설정 > 일반 > 소프트웨어 업데이트에서 업데이트해 주세요.'
                : 'Android 알람은 곧 지원할 예정이에요.'}
            </Text>
          </View>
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
                disabled={support !== 'supported'}
                trackColor={{ false: colors.line, true: colors.primary }}
                thumbColor={colors.white}
              />
            </TouchableOpacity>
          ))
        )}
      </ScrollView>

      <TouchableOpacity
        style={[styles.fab, support !== 'supported' && { opacity: 0.4 }]}
        onPress={openNew}
        disabled={support !== 'supported'}
        accessibilityLabel="알람 추가"
      >
        <Ionicons name="add" size={32} color={colors.white} />
      </TouchableOpacity>

      <AlarmEditor
        alarm={editing}
        isNew={isNew}
        onChange={setEditing}
        onClose={() => setEditing(null)}
        onSave={onSave}
        onDelete={onDelete}
      />
    </View>
  );
}

function AlarmEditor({
  alarm,
  isNew,
  onChange,
  onClose,
  onSave,
  onDelete,
}: {
  alarm: AlarmItem | null;
  isNew: boolean;
  onChange: (a: AlarmItem) => void;
  onClose: () => void;
  onSave: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  if (!alarm) return null;
  const set = (patch: Partial<AlarmItem>) => onChange({ ...alarm, ...patch });
  const toggleDay = (d: number) =>
    set({
      weekdays: alarm.weekdays.includes(d)
        ? alarm.weekdays.filter((x) => x !== d)
        : [...alarm.weekdays, d].sort(),
    });

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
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
                  알람 화면에서 끄기를 누르면 1분 뒤 다시 울려요. 미션을 끝내야 완전히 꺼져요.
                </Text>
              </>
            ) : (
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
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  scroll: { padding: 16, paddingBottom: 120, gap: 12 },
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
    backgroundColor: colors.white,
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
  missionGrid: { flexDirection: 'row', gap: 10 },
  missionBtn: {
    flex: 1,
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
