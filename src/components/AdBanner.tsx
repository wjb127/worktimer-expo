import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { BannerAd, BannerAdSize } from 'react-native-google-mobile-ads';
import { bannerUnitId, initAds } from '../lib/ads';
import { useAdFree } from '../lib/adFree';
import { colors } from '../theme/colors';

// 화면 하단 배너 — 광고 제거 구매자·동의 불가·단위 ID 없음이면 아무것도 그리지 않는다(빈 자리도 없음)
export default function AdBanner() {
  const adFree = useAdFree();
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const unitId = bannerUnitId();

  useEffect(() => {
    if (adFree !== false || !unitId) return;
    let alive = true;
    void initAds().then((ok) => alive && setReady(ok));
    return () => {
      alive = false;
    };
  }, [adFree, unitId]);

  if (adFree !== false || !unitId || !ready || failed) return null;
  return (
    <View style={styles.wrap}>
      <BannerAd
        unitId={unitId}
        size={BannerAdSize.ANCHORED_ADAPTIVE_BANNER}
        onAdFailedToLoad={() => setFailed(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.line },
});
