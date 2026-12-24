import { useCallback, useState, useMemo } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ScrollView,
  Platform,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiListSessions } from '../lib/api/sessions';
import { formatDateString, getMonthStart, getMonthEnd } from '../lib/dateUtils';
import { colors } from '../theme/colors';
import LoadErrorView from '../components/LoadErrorView';
import ShareCardModal, { ShareRequest } from '../components/ShareCardModal';
import { WeeklyData } from '../components/ShareCard';

type ViewMode = 'daily' | 'weekly' | 'monthly';

interface ChartData {
  label: string;
  value: number; // seconds
  date: string;
}

const formatDuration = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) {
    return `${hrs}시간 ${mins}분`;
  }
  return `${mins}분`;
};

const formatShortDuration = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0 && mins > 0) {
    return `${hrs}h ${mins}m`;
  }
  if (hrs > 0) {
    return `${hrs}h`;
  }
  return `${mins}m`;
};

export default function StatsScreen() {
  const { width: windowWidth } = useWindowDimensions();
  // 웹(PWA)은 WebShell이 480px로 고정하므로 화면 전체 폭(예: 1512px) 대신 480 상한 사용
  const effectiveWidth =
    Platform.OS === 'web' ? Math.min(windowWidth, 480) : windowWidth;
  const [viewMode, setViewMode] = useState<ViewMode>('daily');
  const [chartData, setChartData] = useState<ChartData[]>([]);
  // 로딩 실패 상태. 예전엔 로더에 try/catch 자체가 없어서 실패가 처리되지 않은 채
  // 직전 기간 차트가 새 기간 제목 밑에 그대로 남았다. 실패는 실패로 보여준다.
  // 성공 때만 false로 되돌린다(다시 시도 순간 빈 차트가 번쩍이지 않게).
  const [loadError, setLoadError] = useState(false);
  // 화살표 사이 기간 표시. 예전엔 chartData 첫·끝 날짜에서 뽑아서, 로딩이 실패하면
  // 직전 기간 날짜가 남거나(수정 전) 빈칸이 됐다. 조회 '전에' 같은 두 날짜로 정해둔다.
  const [rangeText, setRangeText] = useState('');
  const [retrying, setRetrying] = useState(false);
  const [currentDate, setCurrentDate] = useState(new Date());
  const [shareReq, setShareReq] = useState<ShareRequest | null>(null);
  const [recapLoading, setRecapLoading] = useState(false);

  // 리캡 카드 데이터 — 현재 보고 있는 기간(일/주/월)의 차트 버킷을 그대로 반영.
  // 통계 탭에서 일별/주별/월별을 바꾸면 공유 카드도 그 기간으로 바뀐다.
  const MODE_META: Record<
    ViewMode,
    { label: string; topUnit: string; activeUnit: string }
  > = {
    daily: { label: '일별', topUnit: '날', activeUnit: '일' },
    weekly: { label: '주별', topUnit: '주', activeUnit: '주' },
    monthly: { label: '월별', topUnit: '달', activeUnit: '개월' },
  };

  const buildRecap = (): WeeklyData => {
    const bars = chartData.map((c) => ({ label: c.label, seconds: c.value }));
    const total = bars.reduce((a, b) => a + b.seconds, 0);
    const active = bars.filter((b) => b.seconds > 0).length;
    const avg = active > 0 ? Math.floor(total / active) : 0;
    let topIdx = 0;
    bars.forEach((b, i) => {
      if (b.seconds > (bars[topIdx]?.seconds ?? 0)) topIdx = i;
    });
    const m = MODE_META[viewMode];
    const range =
      bars.length > 0
        ? `${bars[0].label} ~ ${bars[bars.length - 1].label}`
        : '기록 없음';
    return {
      weekLabel: range,
      modeLabel: m.label,
      totalSeconds: total,
      avgSeconds: avg,
      activeCount: active,
      activeUnit: m.activeUnit,
      topLabel: bars.length > 0 && bars[topIdx].seconds > 0 ? bars[topIdx].label : '아직 없음',
      topUnit: m.topUnit,
      days: bars,
    };
  };

  const handleRecap = () => {
    if (recapLoading || chartData.length === 0) return;
    try {
      setShareReq({ kind: 'weekly', weekly: buildRecap() });
    } catch (e) {
      console.error('recap error:', e);
    }
  };

  // 기간 내 완료 세션을 date(YYYY-MM-DD) → 합계(초)로 한 번에 집계.
  // 기존엔 버킷마다 apiListSessions를 N번 호출했지만, 범위 한방 조회 + 클라 그룹핑으로 N→1.
  const sumByDate = async (
    fromStr: string,
    toStr: string,
  ): Promise<Record<string, number>> => {
    const sessions = (await apiListSessions(fromStr, toStr)).filter(
      (s) => s.end_time !== null,
    );
    const byDate: Record<string, number> = {};
    for (const s of sessions) {
      byDate[s.date] = (byDate[s.date] ?? 0) + (s.duration || 0);
    }
    return byDate;
  };

  // 버킷 범위 [startStr, endStr] 합산 (date는 문자열이라 사전식 비교로 범위 판정 가능)
  const sumRange = (
    byDate: Record<string, number>,
    startStr: string,
    endStr: string,
  ): number => {
    let total = 0;
    for (const [d, secs] of Object.entries(byDate)) {
      if (d >= startStr && d <= endStr) total += secs;
    }
    return total;
  };

  const loadDailyData = async (baseDate: Date) => {
    // 최근 7일 — 범위 한 번 조회
    const start = new Date(baseDate);
    start.setDate(start.getDate() - 6);
    setRangeText(`${formatDateString(start)} ~ ${formatDateString(baseDate)}`);
    const byDate = await sumByDate(formatDateString(start), formatDateString(baseDate));

    const dayNames = ['일', '월', '화', '수', '목', '금', '토'];
    const data: ChartData[] = [];
    for (let i = 6; i >= 0; i--) {
      const date = new Date(baseDate);
      date.setDate(date.getDate() - i);
      const dateString = formatDateString(date);
      data.push({
        label: `${date.getDate()}(${dayNames[date.getDay()]})`,
        value: byDate[dateString] ?? 0,
        date: dateString,
      });
    }
    setChartData(data);
  };

  const loadWeeklyData = async (baseDate: Date) => {
    // 최근 8주 — 가장 오래된 주 시작 ~ 기준주 끝을 한 번에 조회
    const oldestWeekStart = new Date(baseDate);
    oldestWeekStart.setDate(oldestWeekStart.getDate() - oldestWeekStart.getDay() - 7 * 7);
    const newestWeekEnd = new Date(baseDate);
    newestWeekEnd.setDate(newestWeekEnd.getDate() - newestWeekEnd.getDay() + 6);
    // 차트 막대의 date는 각 주의 시작일 — 마지막 막대 = 기준주 시작일
    const newestWeekStart = new Date(baseDate);
    newestWeekStart.setDate(newestWeekStart.getDate() - newestWeekStart.getDay());
    setRangeText(
      `${formatDateString(oldestWeekStart)} ~ ${formatDateString(newestWeekStart)}`,
    );
    const byDate = await sumByDate(
      formatDateString(oldestWeekStart),
      formatDateString(newestWeekEnd),
    );

    const data: ChartData[] = [];
    for (let i = 7; i >= 0; i--) {
      const weekStart = new Date(baseDate);
      weekStart.setDate(weekStart.getDate() - weekStart.getDay() - i * 7);
      const weekEnd = new Date(weekStart);
      weekEnd.setDate(weekEnd.getDate() + 6);
      const startString = formatDateString(weekStart);
      const endString = formatDateString(weekEnd);
      data.push({
        label: `${weekStart.getMonth() + 1}/${weekStart.getDate()}`,
        value: sumRange(byDate, startString, endString),
        date: startString,
      });
    }
    setChartData(data);
  };

  const loadMonthlyData = async (baseDate: Date) => {
    // 최근 6개월 — 6개월 전 1일 ~ 기준월 말일 한 번에 조회
    const oldest = new Date(baseDate.getFullYear(), baseDate.getMonth() - 5, 1);
    const newestEnd = new Date(baseDate.getFullYear(), baseDate.getMonth() + 1, 0);
    // 차트 막대의 date는 각 달의 1일 — 마지막 막대 = 기준월 1일
    setRangeText(
      `${getMonthStart(oldest.getFullYear(), oldest.getMonth())} ~ ${getMonthStart(baseDate.getFullYear(), baseDate.getMonth())}`,
    );
    const byDate = await sumByDate(
      getMonthStart(oldest.getFullYear(), oldest.getMonth()),
      getMonthEnd(newestEnd.getFullYear(), newestEnd.getMonth()),
    );

    const data: ChartData[] = [];
    for (let i = 5; i >= 0; i--) {
      const monthDate = new Date(baseDate.getFullYear(), baseDate.getMonth() - i, 1);
      const startString = getMonthStart(monthDate.getFullYear(), monthDate.getMonth());
      const endString = getMonthEnd(monthDate.getFullYear(), monthDate.getMonth());
      data.push({
        label: `${monthDate.getMonth() + 1}월`,
        value: sumRange(byDate, startString, endString),
        date: startString,
      });
    }
    setChartData(data);
  };

  const loadData = async () => {
    try {
      switch (viewMode) {
        case 'daily':
          await loadDailyData(currentDate);
          break;
        case 'weekly':
          await loadWeeklyData(currentDate);
          break;
        case 'monthly':
          await loadMonthlyData(currentDate);
          break;
      }
      setLoadError(false);
    } catch (e) {
      console.error('stats load error:', e);
      // 직전 기간 막대가 남지 않게 비운다(리캡 공유 버튼도 이걸로 잠긴다)
      setChartData([]);
      setLoadError(true);
    }
  };

  const retryLoad = async () => {
    setRetrying(true);
    await loadData();
    setRetrying(false);
  };

  useFocusEffect(
    useCallback(() => {
      loadData();
    }, [viewMode, currentDate])
  );

  const maxValue = useMemo(() => {
    // 모드별 최대값 설정 (초 단위)
    switch (viewMode) {
      case 'daily':
        return 20 * 3600; // 20시간
      case 'weekly':
        return 120 * 3600; // 120시간
      case 'monthly':
        return 400 * 3600; // 400시간
      default:
        return 20 * 3600;
    }
  }, [viewMode]);

  const totalDuration = useMemo(() => {
    return chartData.reduce((sum, d) => sum + d.value, 0);
  }, [chartData]);

  const avgDuration = useMemo(() => {
    const nonZeroDays = chartData.filter((d) => d.value > 0).length;
    if (nonZeroDays === 0) return 0;
    return Math.floor(totalDuration / nonZeroDays);
  }, [chartData, totalDuration]);

  const goToPrev = () => {
    const newDate = new Date(currentDate);
    switch (viewMode) {
      case 'daily':
        newDate.setDate(newDate.getDate() - 7);
        break;
      case 'weekly':
        newDate.setDate(newDate.getDate() - 56);
        break;
      case 'monthly':
        newDate.setMonth(newDate.getMonth() - 6);
        break;
    }
    setCurrentDate(newDate);
  };

  const goToNext = () => {
    const newDate = new Date(currentDate);
    const today = new Date();
    switch (viewMode) {
      case 'daily':
        newDate.setDate(newDate.getDate() + 7);
        break;
      case 'weekly':
        newDate.setDate(newDate.getDate() + 56);
        break;
      case 'monthly':
        newDate.setMonth(newDate.getMonth() + 6);
        break;
    }
    if (newDate <= today) {
      setCurrentDate(newDate);
    }
  };

  const getDateRangeText = () => rangeText;

  const barWidth = useMemo(() => {
    if (chartData.length === 0) return 24;
    const availableWidth = effectiveWidth - 80;
    return Math.max(14, Math.floor(availableWidth / chartData.length) - 8);
  }, [chartData.length, effectiveWidth]);

  return (
    <View style={styles.container}>
      {/* 주간 리캡 공유 (바이럴 — Wrapped 카드) */}
      <TouchableOpacity
        style={styles.recapButton}
        onPress={handleRecap}
        disabled={recapLoading}
        activeOpacity={0.85}
      >
        <Ionicons name="share-social" size={16} color={colors.white} />
        <Text style={styles.recapButtonText}>
          {recapLoading
            ? '준비 중...'
            : `${MODE_META[viewMode].label} 리캡 공유`}
        </Text>
      </TouchableOpacity>

      {/* 뷰 모드 선택 */}
      <View style={styles.modeSelector}>
        {(['daily', 'weekly', 'monthly'] as ViewMode[]).map((mode) => (
          <TouchableOpacity
            key={mode}
            style={[styles.modeButton, viewMode === mode && styles.modeButtonActive]}
            onPress={() => setViewMode(mode)}
          >
            <Text style={[styles.modeButtonText, viewMode === mode && styles.modeButtonTextActive]}>
              {mode === 'daily' ? '일별' : mode === 'weekly' ? '주별' : '월별'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {/* 날짜 네비게이션 */}
      <View style={styles.dateNav}>
        <TouchableOpacity onPress={goToPrev} style={styles.navButton}>
          <Ionicons name="chevron-back" size={24} color={colors.primary} />
        </TouchableOpacity>
        <Text style={styles.dateRangeText}>{getDateRangeText()}</Text>
        <TouchableOpacity onPress={goToNext} style={styles.navButton}>
          <Ionicons name="chevron-forward" size={24} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {loadError ? (
        <LoadErrorView onRetry={retryLoad} retrying={retrying} />
      ) : (
        <>
      {/* 요약 통계 */}
      <View style={styles.summaryContainer}>
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{formatDuration(totalDuration)}</Text>
          <Text style={styles.summaryLabel}>총 업무시간</Text>
        </View>
        <View style={styles.summaryDivider} />
        <View style={styles.summaryItem}>
          <Text style={styles.summaryValue}>{formatDuration(avgDuration)}</Text>
          <Text style={styles.summaryLabel}>평균</Text>
        </View>
      </View>

      {/* 차트 */}
      <ScrollView style={styles.chartScrollView} contentContainerStyle={styles.chartScrollContent}>
        <View style={styles.chartContainer}>
          {/* Y축 라벨 */}
          <View style={styles.yAxisLabels}>
            <Text style={styles.yAxisLabel}>{Math.floor(maxValue / 3600)}h</Text>
            <Text style={styles.yAxisLabel}>{Math.floor(maxValue / 3600 / 2)}h</Text>
            <Text style={styles.yAxisLabel}>0</Text>
          </View>

          {/* 막대 그래프 영역 */}
          <View style={styles.chartArea}>
            {/* 막대들 */}
            <View style={styles.barsContainer}>
              {chartData.map((item, index) => {
                const barHeight = maxValue > 0 ? (item.value / maxValue) * 180 : 0;
                return (
                  <View key={index} style={styles.barWrapper}>
                    {item.value > 0 && (
                      <Text style={styles.barValue}>{formatShortDuration(item.value)}</Text>
                    )}
                    <View
                      style={[
                        styles.bar,
                        {
                          height: Math.max(barHeight, item.value > 0 ? 4 : 0),
                          width: barWidth,
                        },
                      ]}
                    />
                  </View>
                );
              })}
            </View>
            {/* X축 라벨 */}
            <View style={styles.xAxisLabels}>
              {chartData.map((item, index) => (
                <Text key={index} style={[styles.barLabel, { width: barWidth + 8 }]}>
                  {item.label}
                </Text>
              ))}
            </View>
          </View>
        </View>
      </ScrollView>
        </>
      )}

      <ShareCardModal request={shareReq} onClose={() => setShareReq(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.bg,
  },
  recapButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 16,
    marginBottom: 4,
    height: 44,
    borderRadius: 12,
    backgroundColor: colors.primary,
  },
  recapButtonText: { color: colors.white, fontSize: 14, fontWeight: '700' },
  modeSelector: {
    flexDirection: 'row',
    padding: 16,
    gap: 8,
  },
  modeButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 8,
    backgroundColor: colors.primaryFaint,
    alignItems: 'center',
  },
  modeButtonActive: {
    backgroundColor: colors.primary,
  },
  modeButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkSub,
  },
  modeButtonTextActive: {
    color: colors.white,
  },
  dateNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  navButton: {
    padding: 8,
  },
  dateRangeText: {
    fontSize: 14,
    color: colors.inkSub,
  },
  summaryContainer: {
    flexDirection: 'row',
    marginHorizontal: 16,
    padding: 16,
    backgroundColor: colors.primaryFaint,
    borderRadius: 12,
    marginBottom: 20,
  },
  summaryItem: {
    flex: 1,
    alignItems: 'center',
  },
  summaryDivider: {
    width: 1,
    backgroundColor: colors.line,
  },
  summaryValue: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.primary,
  },
  summaryLabel: {
    fontSize: 13,
    color: colors.inkSub,
    marginTop: 4,
  },
  chartScrollView: {
    flex: 1,
  },
  chartScrollContent: {
    paddingBottom: 20,
  },
  chartContainer: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    minHeight: 280,
  },
  yAxisLabels: {
    width: 40,
    height: 200,
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingRight: 8,
  },
  yAxisLabel: {
    fontSize: 10,
    color: colors.inkSub,
  },
  chartArea: {
    flex: 1,
  },
  barsContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    borderLeftWidth: 1,
    borderBottomWidth: 1,
    borderColor: colors.line,
    height: 200,
    paddingBottom: 4,
  },
  barWrapper: {
    alignItems: 'center',
    justifyContent: 'flex-end',
    height: '100%',
  },
  xAxisLabels: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginLeft: 1,
    paddingTop: 6,
  },
  bar: {
    backgroundColor: colors.primary,
    borderRadius: 4,
    minWidth: 20,
  },
  barValue: {
    fontSize: 9,
    color: colors.primary,
    marginBottom: 4,
    fontWeight: '600',
  },
  barLabel: {
    fontSize: 10,
    color: colors.inkSub,
    textAlign: 'center',
  },
});
