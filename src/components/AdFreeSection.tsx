import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../theme/colors';
import { setAdFree, useAdFree } from '../lib/adFree';
import { getAdFreeProduct, purchaseAdFree, restoreAdFree } from '../lib/purchases';
import { track } from '../lib/analytics';

// 설정 > 광고 제거 — 1회 구매(비소모성). 가격은 스토어 값을 그대로 보여 준다.
// 스토어 상품을 아직 못 불러오면(키·상품 미설정) 구매 버튼 대신 준비 중 안내.
export default function AdFreeSection() {
  const adFree = useAdFree();
  const [price, setPrice] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    void getAdFreeProduct().then((p) => {
      setPrice(p?.priceString ?? null);
      setLoaded(true);
    });
  }, []);

  if (Platform.OS === 'web') return null;

  const buy = async () => {
    if (busy) return;
    setBusy('buy');
    track('ad_free_purchase_start');
    const r = await purchaseAdFree();
    setBusy(null);
    track('ad_free_purchase_result', { result: r });
    if (r === 'success') {
      setAdFree(true);
      Alert.alert('광고를 없앴어요', '응원해 주셔서 고마워요!');
    } else if (r === 'error') {
      Alert.alert('구매하지 못했어요', '잠시 뒤 다시 시도해 주세요.');
    }
  };

  const restore = async () => {
    if (busy) return;
    setBusy('restore');
    const r = await restoreAdFree();
    setBusy(null);
    if (r === 'success') {
      setAdFree(true);
      Alert.alert('구매를 복원했어요', '광고 없이 쓸 수 있어요.');
    } else if (r === 'none') {
      Alert.alert('복원할 구매가 없어요', '이 스토어 계정으로 광고 제거를 산 기록이 없어요.');
    } else {
      Alert.alert('복원하지 못했어요', '잠시 뒤 다시 시도해 주세요.');
    }
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>광고 제거</Text>
      {adFree ? (
        <View style={styles.row}>
          <Text style={styles.label}>광고 없이 쓰는 중이에요</Text>
          <Text style={styles.done}>구매 완료</Text>
        </View>
      ) : (
        <>
          <Text style={styles.desc}>한 번만 결제하면 기록·설정 화면의 광고가 영원히 사라져요.</Text>
          <TouchableOpacity
            style={[styles.buy, (!price || busy) && { opacity: 0.6 }]}
            onPress={buy}
            disabled={!price || busy != null}
            accessibilityLabel="광고 제거 구매"
          >
            {busy === 'buy' ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text style={styles.buyText}>
                {price ? `광고 제거 · ${price}` : loaded ? '준비 중이에요' : '가격 불러오는 중…'}
              </Text>
            )}
          </TouchableOpacity>
        </>
      )}
      <TouchableOpacity onPress={restore} disabled={busy != null} style={styles.restore} accessibilityLabel="구매 복원">
        <Text style={styles.restoreText}>{busy === 'restore' ? '복원 중…' : '구매 복원'}</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    backgroundColor: colors.surface,
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 10,
  },
  title: { fontSize: 13, fontWeight: '700', color: colors.inkSub },
  desc: { fontSize: 14, color: colors.ink, lineHeight: 20 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  label: { fontSize: 15, color: colors.ink },
  done: { fontSize: 14, color: colors.primaryDark, fontWeight: '700' },
  buy: { height: 48, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  buyText: { color: colors.white, fontSize: 16, fontWeight: '700' },
  restore: { alignSelf: 'center', paddingVertical: 4 },
  restoreText: { fontSize: 13, color: colors.inkSub, textDecorationLine: 'underline' },
});
