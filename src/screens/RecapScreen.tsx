import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { RouteProp, useRoute } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import {
  RecapRange,
  RecapResponse,
  apiGetRecap,
} from '../lib/api/recap';
import type { RootStackParamList } from '../navigation/types';
import { colors } from '../theme/colors';
import LoadErrorView from '../components/LoadErrorView';

// 주간/월간/일간 리캡 화면 (무료 룰베이스, 서버 /worktimer/recap 계약 1:1).
// - headline / lines 는 서버가 한국어 조사까지 맞춰 내려주는 완성 문장 — 앱에서 재조합 금지.
// - empty=true 면 수치·증감 전부 감추고 lines만 표시.
// - comparable=false 면 증감 배지 자체를 그리지 않는다.

const RANGES: { key: RecapRange; label: string }[] = [
  { key: 'day', label: '일간' },
  { key: 'week', label: '주간' },
  { key: 'month', label: '월간' },
];

const OFFSETS: { value: number; label: string }[] = [
  { value: 0, label: '이번' },
  { value: 1, label: '지난' },
];

function formatDelta(deltaSeconds: number): {
  text: string;
  color: string;
  icon: keyof typeof Ionicons.glyphMap;
} | null {
  const absMins = Math.floor(Math.abs(deltaSeconds) / 60);
  if (absMins < 1) {
    return { text: '직전과 비슷해요', color: colors.inkSub, icon: 'remove' };
  }
  const h = Math.floor(absMins / 60);
  const m = absMins % 60;
  const dur =
    h > 0 && m > 0 ? `${h}시간 ${m}분` : h > 0 ? `${h}시간` : `${m}분`;
  if (deltaSeconds > 0) {
    return { text: `+${dur} 증가`, color: '#16A34A', icon: 'arrow-up' };
  }
  return { text: `-${dur} 감소`, color: colors.danger, icon: 'arrow-down' };
}

export default function RecapScreen() {
  const route = useRoute<RouteProp<RootStackParamList, '리캡'>>();
  const [range, setRange] = useState<RecapRange>(
    route.params?.range ?? 'week',
  );
  const [offset, setOffset] = useState<number>(route.params?.offset ?? 1);
  const [recap, setRecap] = useState<RecapResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // 딥링크로 이미 열린 화면에 새 파라미터가 들어오면 반영
  useEffect(() => {
    if (route.params?.range) setRange(route.params.range);
    if (typeof route.params?.offset === 'number') {
      setOffset(route.params.offset);
    }
  }, [route.params?.range, route.params?.offset]);

  const load = useCallback(async () => {
    try {
      const data = await apiGetRecap(range, offset);
      setRecap(data);
      setError(false);
    } catch (e) {
      console.error('load recap error:', e);
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [range, offset]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  const handleRetry = async () => {
    setRetrying(true);
    await load();
    setRetrying(false);
  };

  const delta =
    recap && !recap.empty && recap.comparable
      ? formatDelta(recap.deltaSeconds)
      : null;

  return (
    <View style={styles.container}>
      {/* 기간 단위 + 이번/지난 전환 (AnalysisScreen과 동일 규약) */}
      <View style={styles.controls}>
        <View style={styles.rangeRow}>
          {RANGES.map((r) => {
            const active = range === r.key;
            return (
              <TouchableOpacity
                key={r.key}
                style={[styles.rangeBtn, active && styles.rangeBtnActive]}
                onPress={() => setRange(r.key)}
                activeOpacity={0.85}
              >
                <Text
                  style={[styles.rangeText, active && styles.rangeTextActive]}
                >
                  {r.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <View style={styles.offsetRow}>
          {OFFSETS.map((o) => {
            const active = offset === o.value;
            return (
              <TouchableOpacity
                key={o.value}
                style={[styles.offsetBtn, active && styles.offsetBtnActive]}
                onPress={() => setOffset(o.value)}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.offsetText,
                    active && styles.offsetTextActive,
                  ]}
                >
                  {o.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {loading ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : error || !recap ? (
        <LoadErrorView
          message="리캡을 불러오지 못했어요"
          onRetry={handleRetry}
          retrying={retrying}
        />
      ) : recap.empty ? (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.emptyCard}>
            <Ionicons
              name="sparkles-outline"
              size={40}
              color={colors.primaryLight}
            />
            <Text style={styles.periodTag}>
              {recap.label} · {recap.from} ~ {recap.to}
            </Text>
            {recap.lines.map((line, i) => (
              <Text key={i} style={styles.emptyLine}>
                {line}
              </Text>
            ))}
          </View>
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {/* 히어로 요약 카드 */}
          <View style={styles.heroCard}>
            <Text style={styles.heroPeriod}>
              {recap.label} · {recap.from} ~ {recap.to}
            </Text>
            <Text style={styles.headline}>{recap.headline}</Text>
            {delta && (
              <View
                style={[
                  styles.deltaBadge,
                  { backgroundColor: delta.color + '1A' },
                ]}
              >
                <Ionicons name={delta.icon} size={14} color={delta.color} />
                <Text style={[styles.deltaText, { color: delta.color }]}>
                  {delta.text}
                </Text>
              </View>
            )}
          </View>

          {/* 하이라이트 그리드 */}
          {recap.highlights.length > 0 && (
            <View style={styles.grid}>
              {recap.highlights.map((h) => (
                <View key={h.key} style={styles.statCard}>
                  <Text
                    style={styles.statValue}
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >
                    {h.value}
                  </Text>
                  <Text style={styles.statLabel}>{h.label}</Text>
                </View>
              ))}
            </View>
          )}

          {/* 서버 완성 문장 리스트 */}
          {recap.lines.length > 0 && (
            <View style={styles.linesCard}>
              <Text style={styles.linesTitle}>한눈에 보는 요약</Text>
              {recap.lines.map((line, i) => (
                <View key={i} style={styles.lineRow}>
                  <View style={styles.bullet} />
                  <Text style={styles.lineText}>{line}</Text>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  controls: {
    backgroundColor: colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    gap: 10,
  },
  rangeRow: { flexDirection: 'row', gap: 8 },
  rangeBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: colors.primaryFaint,
    alignItems: 'center',
  },
  rangeBtnActive: { backgroundColor: colors.primary },
  rangeText: { fontSize: 14, fontWeight: '700', color: colors.inkSub },
  rangeTextActive: { color: colors.white },
  offsetRow: { flexDirection: 'row', gap: 6 },
  offsetBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  offsetBtnActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primaryFaint,
  },
  offsetText: { fontSize: 12, fontWeight: '600', color: colors.inkSub },
  offsetTextActive: { color: colors.primary },
  content: { padding: 16, paddingBottom: 40, gap: 14 },
  heroCard: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'flex-start',
  },
  heroPeriod: { fontSize: 12, fontWeight: '600', color: colors.inkSub },
  headline: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.ink,
    marginTop: 8,
    lineHeight: 32,
  },
  deltaBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 12,
  },
  deltaText: { fontSize: 12, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statCard: {
    width: '48.3%',
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: 18,
    paddingHorizontal: 14,
    alignItems: 'center',
  },
  statValue: { fontSize: 20, fontWeight: '800', color: colors.primary },
  statLabel: { fontSize: 12, color: colors.inkSub, marginTop: 6 },
  linesCard: {
    backgroundColor: colors.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 18,
    gap: 10,
  },
  linesTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    marginBottom: 2,
  },
  lineRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  bullet: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.primary,
    marginTop: 7,
  },
  lineText: { flex: 1, fontSize: 14, lineHeight: 21, color: colors.ink },
  emptyCard: {
    backgroundColor: colors.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 28,
    alignItems: 'center',
    gap: 10,
  },
  periodTag: { fontSize: 12, color: colors.inkSub, fontWeight: '600' },
  emptyLine: {
    fontSize: 14,
    lineHeight: 21,
    color: colors.ink,
    textAlign: 'center',
  },
});
