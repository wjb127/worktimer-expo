// app.json을 기반으로 동적 오버라이드 (app.json은 그대로 유지 — 이 파일이 위에 merge됨)
// google-services.json: public repo라 gitignore — EAS 빌드에선 file-type env
// GOOGLE_SERVICES_JSON이 임시 경로로 주입되고, 로컬 prebuild에선 리포 루트 파일 사용.

// AdMob 앱 ID — 실제 값은 EAS env(ADMOB_IOS_APP_ID / ADMOB_ANDROID_APP_ID, production·preview 등록됨 2026-12-30)로 넣는다.
// 없으면 구글 공식 샘플(테스트) 앱 ID. ⚠️ 샘플 ID 로 스토어에 내면 수익 0 — 출시 전 실제 값 필수.
// iOS 는 앱 ID 가 비면 실행 즉시 크래시하므로 빈 값 대신 샘플이라도 넣어 둔다.
const ADMOB_SAMPLE_IOS = "ca-app-pub-3940256099942544~1458002511";
const ADMOB_SAMPLE_ANDROID = "ca-app-pub-3940256099942544~3347511713";

module.exports = ({ config }) => ({
  ...config,
  android: {
    ...config.android,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json",
    // expo-sensors 가 걸음 수용으로 넣는 활동 인식 권한 제거. 흔들기 미션은 가속도계만 써서 필요 없고,
    // 이 권한이 있으면 Play 가 건강 앱으로 보고 업로드를 403("health declaration")으로 막는다(2026-12-30).
    blockedPermissions: [...(config.android?.blockedPermissions ?? []), "android.permission.ACTIVITY_RECOGNITION"],
  },
  plugins: [
    ...(config.plugins ?? []),
    [
      "react-native-google-mobile-ads",
      {
        iosAppId: process.env.ADMOB_IOS_APP_ID || ADMOB_SAMPLE_IOS,
        androidAppId: process.env.ADMOB_ANDROID_APP_ID || ADMOB_SAMPLE_ANDROID,
        // 동의(UMP·ATT) 전에 측정이 먼저 돌지 않게
        delayAppMeasurementInit: true,
        userTrackingUsageDescription:
          "맞춤 광고를 보여 드리는 데만 쓰여요. 허용하지 않아도 앱은 똑같이 쓸 수 있어요.",
      },
    ],
    [
      "expo-tracking-transparency",
      {
        userTrackingPermission:
          "맞춤 광고를 보여 드리는 데만 쓰여요. 허용하지 않아도 앱은 똑같이 쓸 수 있어요.",
      },
    ],
  ],
});
