import { createElement, useEffect, useState, type ComponentType } from 'react';
import { registerRootComponent } from 'expo';
import { registerWidgetTaskHandler } from 'react-native-android-widget';

import { widgetTaskHandler } from './src/widgets/widget-task-handler';
import { bootTheme } from './src/theme/themeStore';
import { loadSkia } from './src/lib/skiaReady';

// Android 홈화면 위젯 태스크 핸들러 — OS가 headless로 앱을 깨울 때 실행되므로
// 루트 컴포넌트 등록 전에 등록해야 한다. registerWidgetTaskHandler는 순수
// AppRegistry.registerHeadlessTask라 iOS 번들에서도 무해(라이브러리가 noop 폴백 처리).
// ⚠️ 여기서 Platform.OS 분기 금지 — headless(위젯) 컨텍스트에서 번들 평가 초기에
// PlatformConstants TurboModule을 조회하다 "runtime not ready"로 죽는 실사고(2026-07-16).
registerWidgetTaskHandler(widgetTaskHandler);

// 테마 부트스트랩: 저장된 테마를 색 토큰에 먼저 적용한 뒤 App 을 불러온다.
// 화면 모듈들이 불러와지는 순간 StyleSheet.create 로 색을 박아 넣기 때문에,
// App 은 반드시 bootTheme() 이후에 require 한다(정적 import 금지).
function Boot() {
  const [App, setApp] = useState<ComponentType | null>(null);
  useEffect(() => {
    // loadSkia: 네이티브는 즉시 끝나고, 웹만 CanvasKit 을 불러온다(skiaReady.web.ts).
    Promise.all([bootTheme(), loadSkia()]).finally(() => {
      setApp(() => require('./App').default);
    });
  }, []);
  return App ? createElement(App) : null;
}

// registerRootComponent calls AppRegistry.registerComponent('main', () => Boot);
registerRootComponent(Boot);
