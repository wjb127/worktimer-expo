import { useCallback, useState, useMemo } from 'react';
import AppModal from '../../components/AppModal';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  FlatList,
  useWindowDimensions,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { apiListSessions } from '../../lib/api/sessions';
import { formatDateString, parseLocalDate } from '../../lib/dateUtils';
import { colors, getHeatColor, heatBandLine, heatEmptyAlt } from '../../theme/colors';
import LoadErrorView from '../../components/LoadErrorView';
import FocusCityModal from '../../components/FocusCityModal';
import { skiaAvailable } from '../../lib/skiaReady';

const MONTHS = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

const formatDuration = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) {
    return `${hrs}시간 ${mins}분`;
  }
  return `${mins}분`;
};

const getYearOptions = (): number[] => {
  const currentYear = new Date().getFullYear();
  const years: number[] = [];
  for (let i = 0; i <= 5; i++) {
    years.push(currentYear - i);
  }
  return years;
};

export default function HeatmapView() {
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [showYearPicker, setShowYearPicker] = useState(false);
  const [showCity, setShowCity] = useState(false);
  // 스크롤 방향: 세로(2주씩 아래로) / 가로(주=열, 깃허브식 좌우 스크롤)
  const [orientation, setOrientation] = useState<'vertical' | 'horizontal'>(
    'vertical',
  );
  const [yearData, setYearData] = useState<Record<string, number>>({});
  const [totalDuration, setTotalDuration] = useState(0);
  const [totalDays, setTotalDays] = useState(0);
  // 로딩 실패를 빈 히트맵(총 0분)으로 그리면 "기록이 없다"로 읽힌다 — 실패로 보여준다.
  // 성공했을 때만 false로 되돌린다(다시 시도 순간 빈 그리드가 번쩍이지 않게).
  const [loadError, setLoadError] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const yearOptions = useMemo(() => getYearOptions(), []);

  const loadYearData = async (year: number) => {
    const startDate = `${year}-01-01`;
    const endDate = `${year}-12-31`;

    let data;
    try {
      data = (await apiListSessions(startDate, endDate)).filter(
        (s) => s.end_time !== null,
      );
    } catch (error) {
      console.error('loadYearData error:', error);
      // 이전 연도 데이터가 새 연도 칸에 남지 않게 비운다
      setYearData({});
      setTotalDuration(0);
      setTotalDays(0);
      setLoadError(true);
      return;
    }

    const grouped: Record<string, number> = {};
    let total = 0;

    data.forEach((session) => {
      if (!grouped[session.date]) {
        grouped[session.date] = 0;
      }
      grouped[session.date] += session.duration || 0;
      total += session.duration || 0;
    });

    setYearData(grouped);
    setTotalDuration(total);
    setTotalDays(Object.keys(grouped).length);
    setLoadError(false);
  };

  const retryLoad = async () => {
    setRetrying(true);
    await loadYearData(selectedYear);
    setRetrying(false);
  };

  useFocusEffect(
    useCallback(() => {
      loadYearData(selectedYear);
    }, [selectedYear])
  );

  // 주 단위 데이터
  const weeks = useMemo(() => {
    const result: { date: string; duration: number }[][] = [];
    let currentWeek: { date: string; duration: number }[] = [];

    const startDate = new Date(selectedYear, 0, 1);
    while (startDate.getDay() !== 0) {
      startDate.setDate(startDate.getDate() - 1);
    }

    const endDate = new Date(selectedYear, 11, 31);

    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      const dateString = formatDateString(d);
      const duration = yearData[dateString] || 0;

      currentWeek.push({ date: dateString, duration });

      if (d.getDay() === 6) {
        result.push(currentWeek);
        currentWeek = [];
      }
    }

    if (currentWeek.length > 0) {
      result.push(currentWeek);
    }

    return result;
  }, [yearData, selectedYear]);

  // 2주씩 그룹화
  const weekPairs = useMemo(() => {
    const pairs: { week1: typeof weeks[0]; week2: typeof weeks[0] | null; pairIndex: number }[] = [];
    for (let i = 0; i < weeks.length; i += 2) {
      pairs.push({
        week1: weeks[i],
        week2: weeks[i + 1] || null,
        pairIndex: i / 2,
      });
    }
    return pairs;
  }, [weeks]);

  // 월 라벨 (주 인덱스 기준)
  const monthLabels = useMemo(() => {
    const labels: Record<number, string> = {};
    let lastMonth = -1;

    weeks.forEach((week, index) => {
      if (week.length > 0) {
        const date = parseLocalDate(week[0].date);
        const month = date.getMonth();
        if (month !== lastMonth && date.getFullYear() === selectedYear) {
          labels[index] = MONTHS[month];
          lastMonth = month;
        }
      }
    });

    return labels;
  }, [weeks, selectedYear]);

  const getColor = (duration: number): string => getHeatColor(duration);

  // 세로 모드 칸 크기: 화면 폭에 꽉 차게(좌우 여백 16×2, 월 라벨 32, 주 사이 12, 14칸).
  // 칸 16 고정이면 큰 화면에서 오른쪽이 크게 비었다. 태블릿은 28로 상한.
  const { width: winW } = useWindowDimensions();
  const pitch = Math.max(18, Math.min(28, (winW - 32 - 32 - 12) / 14));
  const fitCell = useMemo(() => ({ width: pitch - 2, height: pitch - 2 }), [pitch]);
  const fitLabel = useMemo(() => ({ width: pitch }), [pitch]);
  const fitPlaceholder = useMemo(() => ({ width: pitch * 7 }), [pitch]);

  // 달 구분: 짝수 달(2·4·6…월) 칸만 옅은 안쪽 테두리 + 빈칸 한 톤 밝게
  const bandStyle = (date: string, duration: number) => {
    const d = parseLocalDate(date);
    if (d.getFullYear() !== selectedYear || d.getMonth() % 2 !== 1) return null;
    return {
      borderWidth: 1,
      borderTopWidth: 1,
      borderColor: heatBandLine,
      borderTopColor: heatBandLine,
      ...(duration > 0 ? null : { backgroundColor: heatEmptyAlt }),
    };
  };

  const handleYearSelect = (year: number) => {
    setSelectedYear(year);
    setShowYearPicker(false);
  };

  const renderWeek = (week: typeof weeks[0] | null, weekIndex: number) => {
    if (!week) {
      return <View style={fitPlaceholder} />;
    }

    return (
      <View style={styles.weekBlock}>
        {week.map((day) => (
          <View
            key={day.date}
            style={[
              styles.dayCell,
              fitCell,
              { backgroundColor: getColor(day.duration) },
              // 입체감: 채워진 날만 살짝 떠오르게(그림자+상단 하이라이트), 빈칸은 평면
              day.duration > 0 && styles.dayCellRaised,
              bandStyle(day.date, day.duration),
            ]}
          />
        ))}
        {week.length < 7 &&
          Array(7 - week.length)
            .fill(null)
            .map((_, i) => (
              <View key={`empty-${i}`} style={[styles.emptyCell, fitCell]} />
            ))}
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {/* 연도 선택 + 방향 토글 */}
      <View style={styles.yearSelectorContainer}>
        <TouchableOpacity
          style={styles.orientBtn}
          onPress={() =>
            setOrientation((o) => (o === 'vertical' ? 'horizontal' : 'vertical'))
          }
          accessibilityLabel="히트맵 방향 전환"
        >
          <Ionicons
            name={orientation === 'vertical' ? 'swap-horizontal' : 'swap-vertical'}
            size={18}
            color={colors.primary}
          />
          <Text style={styles.orientText}>
            {orientation === 'vertical' ? '가로' : '세로'}
          </Text>
        </TouchableOpacity>
        {skiaAvailable && !loadError && (
          <TouchableOpacity
            style={styles.orientBtn}
            onPress={() => setShowCity(true)}
            accessibilityLabel="3D 도시로 보기"
          >
            <Ionicons name="business" size={17} color={colors.primary} />
            <Text style={styles.orientText}>3D 도시</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={styles.yearSelector}
          onPress={() => setShowYearPicker(true)}
        >
          <Text style={styles.yearText}>{selectedYear}년</Text>
          <Ionicons name="chevron-down" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>

      {loadError ? (
        <LoadErrorView onRetry={retryLoad} retrying={retrying} />
      ) : (
        <>
      <View style={styles.statsContainer}>
        <View style={styles.statItem}>
          <Text style={styles.statValue}>{formatDuration(totalDuration)}</Text>
          <Text style={styles.statLabel}>총 업무 시간</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={styles.statValue}>{totalDays}일</Text>
          <Text style={styles.statLabel}>업무 일수</Text>
        </View>
        <View style={styles.statItem}>
          <Text style={styles.statValue}>
            {totalDays > 0 ? formatDuration(Math.floor(totalDuration / totalDays)) : '0분'}
          </Text>
          <Text style={styles.statLabel}>일 평균</Text>
        </View>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={true}
      >
        <View style={styles.heatmapContainer}>
          {orientation === 'vertical' ? (
            <>
              {/* 요일 헤더 - 2주분 */}
              <View style={styles.weekdayHeader}>
                <View style={styles.monthLabelSpace} />
                {WEEKDAYS.map((day) => (
                  <Text key={`w1-${day}`} style={[styles.weekdayLabel, fitLabel]}>
                    {day}
                  </Text>
                ))}
                <View style={styles.weekGap} />
                {WEEKDAYS.map((day) => (
                  <Text key={`w2-${day}`} style={[styles.weekdayLabel, fitLabel]}>
                    {day}
                  </Text>
                ))}
              </View>

              {/* 세로 그리드 - 2주씩 아래로 */}
              <View style={styles.heatmapGrid}>
                {weekPairs.map((pair) => {
                  const week1Index = pair.pairIndex * 2;
                  const week2Index = pair.pairIndex * 2 + 1;
                  const monthLabel1 = monthLabels[week1Index];
                  const monthLabel2 = monthLabels[week2Index];

                  return (
                    <View key={`pair-${pair.pairIndex}`} style={styles.weekPairRow}>
                      <View style={styles.monthLabelContainer}>
                        <Text style={styles.monthLabel}>
                          {monthLabel1 || monthLabel2 || ''}
                        </Text>
                      </View>
                      {renderWeek(pair.week1, week1Index)}
                      <View style={styles.weekGap} />
                      {renderWeek(pair.week2, week2Index)}
                    </View>
                  );
                })}
              </View>
            </>
          ) : (
            /* 가로 그리드 - 주=열, 좌우 스크롤 (깃허브식) */
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator
              style={styles.hScroll}
            >
              <View>
                <View style={styles.hMonthRow}>
                  {weeks.map((_, wi) => (
                    <View key={`hm-${wi}`} style={styles.hMonthCell}>
                      <Text style={styles.monthLabel} numberOfLines={1}>
                        {monthLabels[wi] || ''}
                      </Text>
                    </View>
                  ))}
                </View>
                <View style={styles.hGrid}>
                  {weeks.map((week, wi) => (
                    <View key={`hc-${wi}`} style={styles.hColumn}>
                      {week.map((day) => (
                        <View
                          key={day.date}
                          style={[
                            styles.dayCell,
                            { backgroundColor: getColor(day.duration) },
                            day.duration > 0 && styles.dayCellRaised,
                            bandStyle(day.date, day.duration),
                          ]}
                        />
                      ))}
                    </View>
                  ))}
                </View>
              </View>
            </ScrollView>
          )}

          <View style={styles.legend}>
            <Text style={styles.legendText}>적음</Text>
            {[0, 2, 4, 6, 8, 10, 12, 14].map((hours) => (
              <View
                key={hours}
                style={[
                  styles.legendCell,
                  { backgroundColor: getColor(hours * 3600) },
                ]}
              />
            ))}
            <Text style={styles.legendText}>많음</Text>
          </View>

          <View style={styles.infoSection}>
            <Text style={styles.infoTitle}>{selectedYear}년 업무 기록</Text>
            <Text style={styles.infoText}>
              색상이 진할수록 해당 날짜에 더 많은 시간을 일했습니다.
            </Text>
          </View>
        </View>
      </ScrollView>
        </>
      )}

      {skiaAvailable && (
        <FocusCityModal
          visible={showCity}
          onClose={() => setShowCity(false)}
          year={selectedYear}
          yearData={yearData}
        />
      )}

      {/* 연도 선택 모달 */}
      <AppModal
        visible={showYearPicker}
        transparent
        animationType="fade"
        onRequestClose={() => setShowYearPicker(false)}
      >
        <TouchableOpacity
          style={styles.modalOverlay}
          activeOpacity={1}
          onPress={() => setShowYearPicker(false)}
        >
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>연도 선택</Text>
            <FlatList
              data={yearOptions}
              keyExtractor={(item) => item.toString()}
              renderItem={({ item }) => (
                <TouchableOpacity
                  style={[
                    styles.yearOption,
                    item === selectedYear && styles.yearOptionSelected,
                  ]}
                  onPress={() => handleYearSelect(item)}
                >
                  <Text
                    style={[
                      styles.yearOptionText,
                      item === selectedYear && styles.yearOptionTextSelected,
                    ]}
                  >
                    {item}년
                  </Text>
                  {item === selectedYear && (
                    <Ionicons name="checkmark" size={20} color={colors.primary} />
                  )}
                </TouchableOpacity>
              )}
            />
          </View>
        </TouchableOpacity>
      </AppModal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.card,
  },
  yearSelectorContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  orientBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.primaryFaint,
    borderRadius: 8,
  },
  orientText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.primary,
  },
  yearSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    backgroundColor: colors.primaryFaint,
    borderRadius: 8,
  },
  yearText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.primary,
    marginRight: 4,
  },
  statsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.primary,
  },
  statLabel: {
    fontSize: 13,
    color: colors.inkSub,
    marginTop: 4,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
  },
  heatmapContainer: {
    padding: 16,
  },
  weekdayHeader: {
    flexDirection: 'row',
    marginBottom: 4,
    alignItems: 'center',
  },
  monthLabelSpace: {
    width: 32,
  },
  weekdayLabel: {
    width: 18,
    fontSize: 10,
    color: colors.inkSub,
    textAlign: 'center',
  },
  weekGap: {
    width: 12,
  },
  heatmapGrid: {
    flexDirection: 'column',
  },
  weekPairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 2,
  },
  monthLabelContainer: {
    width: 32,
  },
  monthLabel: {
    fontSize: 11,
    color: colors.inkSub,
  },
  weekBlock: {
    flexDirection: 'row',
  },
  weekPlaceholder: {
    width: 126, // 7 * 18
  },
  dayCell: {
    width: 16,
    height: 16,
    borderRadius: 4,
    margin: 1,
  },
  hScroll: { marginBottom: 4 },
  hMonthRow: { flexDirection: 'row', marginBottom: 2 },
  hMonthCell: { width: 18, overflow: 'visible' },
  hGrid: { flexDirection: 'row' },
  hColumn: { flexDirection: 'column' },
  // 떠오른 타일 효과 — 컬러 드롭섀도 + 상단 하이라이트 베벨 (채워진 셀 전용)
  dayCellRaised: {
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 1.2,
    elevation: 1.5,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255,255,255,0.45)',
  },
  emptyCell: {
    width: 16,
    height: 16,
    marginHorizontal: 1,
  },
  legend: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 16,
  },
  legendText: {
    fontSize: 11,
    color: colors.inkSub,
    marginHorizontal: 4,
  },
  legendCell: {
    width: 12,
    height: 12,
    borderRadius: 2,
    marginHorizontal: 1,
  },
  infoSection: {
    paddingTop: 20,
    paddingBottom: 40,
  },
  infoTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
    marginBottom: 8,
  },
  infoText: {
    fontSize: 14,
    color: colors.inkSub,
    lineHeight: 20,
  },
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
    width: '70%',
    maxHeight: '50%',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.ink,
    marginBottom: 16,
    textAlign: 'center',
  },
  yearOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  yearOptionSelected: {
    backgroundColor: colors.primaryFaint,
  },
  yearOptionText: {
    fontSize: 16,
    color: colors.ink,
  },
  yearOptionTextSelected: {
    color: colors.primary,
    fontWeight: '600',
  },
});
