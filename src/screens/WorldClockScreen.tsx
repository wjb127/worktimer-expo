// 세계시계 탭 — 지구본(낮밤 경계) + 고른 도시 카드 + 내 도시 목록 + 도시 추가
import { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIsFocused } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import AppModal from '../components/AppModal';
import * as Haptics from 'expo-haptics';
import Globe from '../components/Globe';
import SkiaGlobe from '../components/SkiaGlobe';
import { skiaAvailable } from '../lib/skiaReady';
import { colors } from '../theme/colors';
import {
  CITY_CATALOG,
  City,
  cityById,
  cityTime,
  describeDiff,
  loadCityIds,
  pad2,
  saveCityIds,
  subsolarPoint,
} from '../lib/worldClock';

function useNow(ms: number) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export default function WorldClockScreen() {
  const now = useNow(5000);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [ids, setIds] = useState<string[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    loadCityIds().then((x) => {
      setIds(x);
      setSelectedId(x[0] ?? null);
    });
  }, []);

  const cities = useMemo(() => (ids ?? []).map(cityById).filter((c): c is City => !!c), [ids]);
  const selected = cities.find((c) => c.id === selectedId) ?? cities[0] ?? null;
  const subsolar = subsolarPoint(now);

  // 도시를 고를 때 짧은 진동
  const select = (id: string) => {
    setSelectedId(id);
    Haptics.selectionAsync().catch(() => {});
  };
  const update = (next: string[]) => {
    setIds(next);
    saveCityIds(next).catch(() => {});
  };
  const move = (dir: 1 | -1) => {
    if (!selected || cities.length === 0) return;
    const i = cities.findIndex((c) => c.id === selected.id);
    select(cities[(i + dir + cities.length) % cities.length].id);
  };
  const remove = (c: City) =>
    Alert.alert(`${c.name} 삭제`, '내 도시 목록에서 뺄까요?', [
      { text: '취소', style: 'cancel' },
      {
        text: '삭제',
        style: 'destructive',
        onPress: () => {
          const next = (ids ?? []).filter((x) => x !== c.id);
          update(next);
          if (selectedId === c.id) setSelectedId(next[0] ?? null);
        },
      },
    ]);

  const globeSize = Math.min(width - 32, 380);
  const GlobeView = skiaAvailable ? SkiaGlobe : Globe;
  const focused = useIsFocused();
  const st = selected ? cityTime(selected, now) : null;

  return (
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <Text style={styles.eyebrow}>WORLD CLOCK</Text>
      <Text style={styles.title}>세계시계</Text>

      <View style={styles.globeWrap}>
        {/* Skia 셰이더 지구본. 웹에서 CanvasKit 을 못 불러오면 SVG 지구본으로 대체 */}
        <GlobeView
          size={globeSize}
          cities={cities}
          selectedId={selected?.id ?? null}
          focus={selected ? { lat: selected.lat, lon: selected.lon } : null}
          subsolar={subsolar}
          active={focused}
        />
      </View>

      {selected && st && (
        <View style={styles.focusCard}>
          <View style={{ flex: 1 }}>
            <Text style={styles.focusName}>{selected.name}</Text>
            <Text style={styles.focusSub}>
              {describeDiff(st)} · {st.isDay ? '낮' : '밤'}
            </Text>
          </View>
          <Text style={styles.focusTime}>
            {pad2(st.hour)}:{pad2(st.minute)}
          </Text>
        </View>
      )}
      {cities.length > 1 && (
        <View style={styles.navRow}>
          <TouchableOpacity style={styles.navBtn} onPress={() => move(-1)} accessibilityLabel="이전 도시">
            <Text style={styles.navText}>이전 도시</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.navBtn, styles.navBtnOn]} onPress={() => move(1)} accessibilityLabel="다음 도시">
            <Text style={[styles.navText, styles.navTextOn]}>다음 도시</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={styles.section}>내 도시</Text>
      {cities.map((c) => {
        const t = cityTime(c, now);
        const on = c.id === selected?.id;
        return (
          <TouchableOpacity
            key={c.id}
            style={[styles.row, on && styles.rowOn]}
            onPress={() => select(c.id)}
            onLongPress={() => remove(c)}
            accessibilityLabel={`${c.name} ${pad2(t.hour)}시 ${pad2(t.minute)}분, 길게 누르면 삭제`}
          >
            <Ionicons name={t.isDay ? 'sunny' : 'moon'} size={18} color={t.isDay ? '#FFC24A' : colors.inkSub} />
            <View style={{ flex: 1 }}>
              <Text style={styles.rowName}>{c.name}</Text>
              <Text style={styles.rowSub}>{describeDiff(t)}</Text>
            </View>
            <Text style={[styles.rowTime, on && { color: colors.primary }]}>
              {pad2(t.hour)}:{pad2(t.minute)}
            </Text>
          </TouchableOpacity>
        );
      })}
      {cities.length > 0 && <Text style={styles.hint}>길게 누르면 목록에서 뺄 수 있어요.</Text>}

      <TouchableOpacity style={styles.addBtn} onPress={() => setAdding(true)}>
        <Ionicons name="add" size={18} color={colors.primary} />
        <Text style={styles.addText}>도시 추가</Text>
      </TouchableOpacity>

      <AppModal visible={adding} transparent animationType="slide" onRequestClose={() => setAdding(false)}>
        <View style={styles.overlay}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>도시 추가</Text>
              <TouchableOpacity onPress={() => setAdding(false)} hitSlop={8}>
                <Text style={styles.sheetClose}>닫기</Text>
              </TouchableOpacity>
            </View>
            <ScrollView>
              {CITY_CATALOG.filter((c) => !(ids ?? []).includes(c.id)).map((c) => {
                const t = cityTime(c, now);
                return (
                  <TouchableOpacity
                    key={c.id}
                    style={styles.pickRow}
                    onPress={() => {
                      update([...(ids ?? []), c.id]);
                      setSelectedId(c.id);
                      setAdding(false);
                    }}
                  >
                    <Text style={styles.rowName}>{c.name}</Text>
                    <Text style={styles.rowSub}>
                      {describeDiff(t)} · {pad2(t.hour)}:{pad2(t.minute)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        </View>
      </AppModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, paddingBottom: 40 },
  eyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 2, color: colors.primary },
  title: { fontSize: 28, fontWeight: '800', color: colors.ink, marginTop: 2 },
  globeWrap: { alignItems: 'center', marginVertical: 12 },
  focusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingVertical: 14,
  },
  focusName: { fontSize: 20, fontWeight: '800', color: colors.ink },
  focusSub: { fontSize: 12, color: colors.inkSub, marginTop: 4 },
  focusTime: { fontSize: 40, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  navRow: { flexDirection: 'row', gap: 10, marginTop: 10 },
  navBtn: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
  },
  navBtnOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  navText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  navTextOn: { color: colors.white },
  section: { fontSize: 15, fontWeight: '800', color: colors.ink, marginTop: 26, marginBottom: 10 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 12,
    marginBottom: 8,
  },
  rowOn: { borderColor: colors.primary },
  rowName: { fontSize: 16, fontWeight: '700', color: colors.ink },
  rowSub: { fontSize: 12, color: colors.inkSub, marginTop: 2 },
  rowTime: { fontSize: 26, fontWeight: '800', color: colors.ink, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12, color: colors.inkSub, marginTop: 2 },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    height: 48,
    borderRadius: 24,
    borderWidth: 1.5,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    marginTop: 14,
  },
  addText: { fontSize: 15, fontWeight: '700', color: colors.primary },
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '75%',
    backgroundColor: colors.sheet,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  sheetHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  sheetClose: { fontSize: 15, fontWeight: '700', color: colors.primary },
  pickRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
});
