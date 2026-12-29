import { Platform } from 'react-native';
import mobileAds, { AdsConsent, AdsConsentPrivacyOptionsRequirementStatus, TestIds } from 'react-native-google-mobile-ads';
import { requestTrackingPermissionsAsync } from 'expo-tracking-transparency';

// 광고 — 배너만, 기록·설정 탭 하단에만. 광고 제거 구매자에겐 아예 요청하지 않는다(adFree.ts).
// 초기화 순서(구글 권장): UMP 동의(유럽 등) → iOS ATT → SDK 초기화.
// 실패해도 앱 흐름은 막지 않는다 — 광고가 안 뜰 뿐.

let started: Promise<boolean> | null = null;

// 배너 단위 ID — EAS env 로 넣는다. 개발 빌드는 구글 테스트 ID, 출시 빌드에 값이 없으면 광고를 띄우지 않는다
// (테스트 광고가 스토어 빌드에 나가면 정책 위반).
export function bannerUnitId(): string | null {
  // 내 폰에 까는 로컬 Release 빌드는 EXPO_PUBLIC_FORCE_TEST_ADS=1 로 번들해 테스트 광고만 받는다
  // (본인 기기에서 실광고 노출·클릭 = 무효 트래픽 위험)
  if (process.env.EXPO_PUBLIC_FORCE_TEST_ADS === '1') return TestIds.ADAPTIVE_BANNER;
  const id =
    Platform.OS === 'ios'
      ? process.env.EXPO_PUBLIC_ADMOB_BANNER_IOS
      : process.env.EXPO_PUBLIC_ADMOB_BANNER_ANDROID;
  if (id && id.trim()) return id.trim();
  if (typeof __DEV__ !== 'undefined' && __DEV__) return TestIds.ADAPTIVE_BANNER;
  return null;
}

export function initAds(): Promise<boolean> {
  if (started) return started;
  started = (async () => {
    if (!bannerUnitId()) return false;
    try {
      const consent = await AdsConsent.gatherConsent().catch(() => null);
      if (consent && !consent.canRequestAds) return false;
      if (Platform.OS === 'ios') {
        // 거부해도 광고는 나간다(비맞춤). 결과는 SDK 가 알아서 읽는다.
        await requestTrackingPermissionsAsync().catch(() => null);
      }
      await mobileAds().initialize();
      return true;
    } catch {
      return false;
    }
  })();
  return started;
}

// 유럽 등 동의 대상 지역이라 설정에 '광고 개인정보 설정' 메뉴를 띄워야 하는지
export async function needsPrivacyOptions(): Promise<boolean> {
  try {
    const info = await AdsConsent.getConsentInfo();
    return info.privacyOptionsRequirementStatus === AdsConsentPrivacyOptionsRequirementStatus.REQUIRED;
  } catch {
    return false;
  }
}

// 설정 > 광고 동의 다시 고르기(유럽 등 동의 대상 지역에서만 폼이 뜬다)
export async function showPrivacyOptions(): Promise<void> {
  try {
    await AdsConsent.showPrivacyOptionsForm();
  } catch {
    // 대상 지역이 아니면 폼이 없다
  }
}
