import { useEffect, useRef, useState } from "react";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, AppState, Platform, View } from "react-native";
import {
  NavigationContainer,
  createNavigationContainerRef,
} from "@react-navigation/native";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import * as Notifications from "expo-notifications";
import {
  TimerScreen,
  AlarmScreen,
  HistoryScreen,
  SettingsScreen,
  OnboardingScreen,
  NotificationsScreen,
  DashboardScreen,
  RecapScreen,
} from "./src/screens";
import type { RootStackParamList } from "./src/navigation/types";
import { parseRecapDeepLink, RecapDeepLinkParams } from "./src/lib/api/recap";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { AuthProvider, useAuth } from "./src/lib/auth/AuthContext";
import LoginScreen from "./src/screens/LoginScreen";
import WorldClockScreen from "./src/screens/WorldClockScreen";
import AutoGuestStart from "./src/screens/AutoGuestStart";
import AnnouncementBell from "./src/components/AnnouncementBell";
import WebShell from "./src/components/WebShell";
import { MissionHost } from "./src/screens/MissionScreen";
import { colors, darkBase, glassGradients, isDarkTheme } from "./src/theme/colors";
import { LinearGradient } from "expo-linear-gradient";
import { BlurView } from "expo-blur";
import { DefaultTheme } from "@react-navigation/native";
import { initAnalytics, track } from "./src/lib/analytics";
import { initPurchases } from "./src/lib/purchases";
import { installWebAlert } from "./src/lib/webAlert";
import { installWebModalClamp } from "./src/lib/webModalClamp";
import { setupPwa } from "./src/lib/pwa";
import { getOnboardingSeen } from "./src/lib/onboarding";
import {
  registerForPushNotifications,
  setupNotificationInbox,
  syncPresentedToInbox,
} from "./src/lib/notifications";
import { checkAndApplyUpdate } from "./src/lib/otaUpdates";
import { publishWidgetData } from "./src/lib/widget";
import { initErrorTracking } from "./src/lib/errorTracking";
import * as Sentry from "@sentry/react-native";

const Tab = createBottomTabNavigator();
const Stack = createNativeStackNavigator<RootStackParamList>();
const navigationRef = createNavigationContainerRef<RootStackParamList>();

// 리퀴드 글라스 테마 여부 (앱 시작 때 정해짐)
// 글라스·네온 공통: 그라데이션 바탕 + 반투명 면 + 흐린 탭바
const GLASS = isDarkTheme();

// 글라스 테마의 영역별 바탕 그라데이션
function GlassBackdrop({ area }: { area: string }) {
  if (!GLASS) return null;
  return (
    <LinearGradient
      colors={glassGradients[area] ?? glassGradients["타이머"]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
    />
  );
}

// 내비게이션 바탕: 글라스면 투명(뒤의 그라데이션이 보이게)
const NAV_THEME = GLASS
  ? {
      ...DefaultTheme,
      dark: true,
      colors: {
        ...DefaultTheme.colors,
        background: "transparent",
        card: colors.surface,
        text: colors.ink,
        border: colors.line,
        primary: colors.primary,
      },
    }
  : undefined;

// 스택으로 올라오는 화면(알림·상세 분석·리캡)은 뒤 화면이 비치지 않게 단색 바탕
const STACK_CONTENT = GLASS ? { backgroundColor: darkBase } : undefined;

function MainTabs() {
  const insets = useSafeAreaInsets();
  return (
    <Tab.Navigator
      // 글라스: 탭 화면마다 자기 그라데이션을 깐다(안 보이는 탭이 비쳐 겹치지 않게 각자 불투명 바탕)
      screenLayout={
        GLASS
          ? ({ children, route }) => (
              <View style={{ flex: 1 }}>
                <GlassBackdrop area={route.name} />
                {children}
              </View>
            )
          : undefined
      }
      // 탭 순서는 알람이 먼저지만, 기존 사용자 습관대로 타이머로 시작한다
      initialRouteName="타이머"
      screenOptions={({ route }) => ({
        // 하단 탭바 1.3배 확대 — 아이콘 24→30, 라벨 13, 높이 상향(+안전영역 인셋)
        tabBarIcon: ({ focused, color }) => {
          let iconName: keyof typeof Ionicons.glyphMap;

          switch (route.name) {
            case "타이머":
              iconName = focused ? "timer" : "timer-outline";
              break;
            case "알람":
              iconName = focused ? "alarm" : "alarm-outline";
              break;
            case "세계시계":
              iconName = focused ? "globe" : "globe-outline";
              break;
            case "기록":
              iconName = focused ? "calendar" : "calendar-outline";
              break;
            case "설정":
              iconName = focused ? "settings" : "settings-outline";
              break;
            default:
              iconName = "ellipse";
          }

          return <Ionicons name={iconName} size={30} color={color} />;
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.inkSub,
        tabBarLabelStyle: { fontSize: 13, fontWeight: "600", marginBottom: 4 },
        tabBarIconStyle: { marginTop: 4 },
        tabBarStyle: {
          // 웹에서는 64px 안에 아이콘(30+marginTop 4)과 라벨(13pt)이 다 들어가지 못해
          // 라벨이 높이 1px로 눌려 글자가 통째로 사라졌다. 웹만 높이를 키운다
          // (네이티브는 안전영역 인셋 덕에 여유가 있어 픽셀 그대로 둔다).
          height: (Platform.OS === "web" ? 80 : 64) + insets.bottom,
          paddingTop: 8,
          paddingBottom: insets.bottom + 8,
          borderTopWidth: 1,
          borderTopColor: colors.line,
          ...(GLASS ? { backgroundColor: "transparent", position: "absolute" as const } : null),
        },
        // 글라스: 탭바 뒤를 흐리게
        tabBarBackground: GLASS
          ? () => <BlurView tint="dark" intensity={40} style={{ flex: 1, backgroundColor: "rgba(20,12,40,0.35)" }} />
          : undefined,
        sceneStyle: GLASS ? { backgroundColor: "transparent", paddingBottom: 64 + insets.bottom } : undefined,
        headerShown: true,
        // 모든 화면 헤더에 브랜드명 "필타임"을 좌측 정렬, 블루/볼드로 표시
        headerTitle: "필타임",
        headerTitleAlign: "left",
        headerTitleStyle: {
          color: colors.primary,
          fontWeight: "800",
          fontSize: 22,
        },
        // 헤더 우측 공지 종 아이콘
        headerRight: () => <AnnouncementBell />,
        headerStyle: {
          backgroundColor: colors.surface,
          borderBottomWidth: 1,
          borderBottomColor: colors.line,
        },
        headerShadowVisible: false,
      })}
    >
      <Tab.Screen name="알람" component={AlarmScreen} />
      <Tab.Screen name="타이머" component={TimerScreen} />
      <Tab.Screen name="세계시계" component={WorldClockScreen} />
      <Tab.Screen name="기록" component={HistoryScreen} />
      <Tab.Screen name="설정" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

// 루트 스택: 탭(Main) 위에 알림/대시보드/리캡 페이지를 얹는다
function AppNavigator({
  pendingRecap,
  onRecapConsumed,
}: {
  pendingRecap: RecapDeepLinkParams | null;
  onRecapConsumed: () => void;
}) {
  const flushRecap = () => {
    if (!pendingRecap || !navigationRef.isReady()) return;
    navigationRef.navigate("리캡", pendingRecap);
    onRecapConsumed();
  };

  useEffect(() => {
    flushRecap();
  }, [pendingRecap]);

  return (
    <NavigationContainer ref={navigationRef} onReady={flushRecap} theme={NAV_THEME}>
      <Stack.Navigator>
        <Stack.Screen
          name="Main"
          component={MainTabs}
          options={{ headerShown: false, contentStyle: GLASS ? { backgroundColor: "transparent" } : undefined }}
        />
        <Stack.Screen
          name="알림"
          component={NotificationsScreen}
          options={{
            title: "알림",
            headerTintColor: colors.primary,
            headerTitleStyle: { color: colors.ink, fontWeight: "700" },
            headerStyle: { backgroundColor: colors.surface },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: "minimal",
            contentStyle: STACK_CONTENT,
          }}
        />
        <Stack.Screen
          name="대시보드"
          component={DashboardScreen}
          options={{
            title: "상세 분석",
            headerTintColor: colors.primary,
            headerTitleStyle: { color: colors.ink, fontWeight: "700" },
            headerStyle: { backgroundColor: colors.surface },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: "minimal",
            contentStyle: STACK_CONTENT,
          }}
        />
        <Stack.Screen
          name="리캡"
          component={RecapScreen}
          options={{
            title: "몰입 리캡",
            headerTintColor: colors.primary,
            headerTitleStyle: { color: colors.ink, fontWeight: "700" },
            headerStyle: { backgroundColor: colors.surface },
            headerShadowVisible: false,
            headerBackButtonDisplayMode: "minimal",
            contentStyle: STACK_CONTENT,
          }}
        />
      </Stack.Navigator>
      <StatusBar style={GLASS ? "light" : "auto"} />
    </NavigationContainer>
  );
}

function Root() {
  const { loading, signedIn } = useAuth();
  // 온보딩 노출 여부 (null = 저장값 로딩 중)
  const [onboardingSeen, setOnboardingSeen] = useState<boolean | null>(null);
  const [autoGuest, setAutoGuest] = useState(false);
  // 푸시 알림 탭(콜드스타트 + 포그라운드/백그라운드)으로 들어온 리캡 딥링크
  const [pendingRecap, setPendingRecap] = useState<RecapDeepLinkParams | null>(
    null,
  );
  const handledNotifId = useRef<string | null>(null);

  useEffect(() => {
    getOnboardingSeen().then(setOnboardingSeen);
  }, []);

  useEffect(() => {
    const handleResponse = (
      response: Notifications.NotificationResponse | null,
    ) => {
      if (!response) return;
      const id = response.notification.request.identifier;
      if (handledNotifId.current === id) return;
      const params = parseRecapDeepLink(
        response.notification.request.content.data,
      );
      if (!params) return;
      handledNotifId.current = id;
      setPendingRecap(params);
    };

    // 콜드스타트: 종료 상태에서 리캡 푸시를 탭해 앱이 열린 경우
    Notifications.getLastNotificationResponseAsync()
      .then(handleResponse)
      .catch(() => {});

    // 백그라운드/포그라운드: 실행 중 리캡 푸시를 탭한 경우
    const sub = Notifications.addNotificationResponseReceivedListener(
      handleResponse,
    );
    return () => sub.remove();
  }, []);

  // 로그인 상태가 되면 이미 허용된 Expo 푸시 토큰만 백엔드에 등록한다.
  // 권한 팝업은 첫 타이머 시작 시점에만 요청한다.
  // + 홈화면 위젯 데이터 최신화. 둘 다 fire-and-forget 안전(실패 시 조용히 no-op).
  // 자동 게스트는 첫 설치 1회만 — 로그인되면 끈다(로그아웃 뒤엔 로그인 화면으로 가야 함)
  useEffect(() => {
    if (signedIn) setAutoGuest(false);
  }, [signedIn]);

  useEffect(() => {
    if (signedIn) {
      registerForPushNotifications();
      publishWidgetData();
    }
  }, [signedIn]);

  // 인증 로딩 또는 온보딩 플래그 로딩 중이면 스피너
  if (loading || onboardingSeen === null) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  // 미로그인: 온보딩을 아직 안 봤으면 온보딩 → 그 외엔 로그인
  // 첫 설치(온보딩을 방금 끝냄)는 로그인 벽 없이 게스트로 바로 시작한다.
  // 로그아웃한 사람·"이미 계정이 있어요"를 고른 사람은 로그인 화면.
  if (!signedIn) {
    if (!onboardingSeen) {
      return (
        <OnboardingScreen
          onDone={(opts) => {
            setAutoGuest(!opts?.wantsLogin);
            setOnboardingSeen(true);
          }}
        />
      );
    }
    if (autoGuest) return <AutoGuestStart />;
    return <LoginScreen />;
  }
  return (
    <AppNavigator
      pendingRecap={pendingRecap}
      onRecapConsumed={() => setPendingRecap(null)}
    />
  );
}

// 에러 트래킹은 렌더 이전(모듈 스코프)에 초기화해야 앱 시작·첫 렌더 단계의
// 크래시까지 잡힌다. useEffect는 첫 커밋 이후 실행돼 그 구간을 놓침. (DSN 없으면 no-op)
initErrorTracking();

function App() {
  // 애널리틱스는 마운트 시 초기화 + 앱 오픈 이벤트 (키 없으면 no-op)
  // RevenueCat도 함께 초기화 (키 없으면 no-op, 수익화 스위치 OFF 상태)
  useEffect(() => {
    // 웹(PWA)에서 Alert가 통째로 무반응인 걸 먼저 고쳐둔다 —
    // 아래 초기화들이 실패했을 때 그 알림조차 안 보이면 원인을 못 찾는다.
    installWebAlert();
    // Modal은 WebShell 트리 밖 포털로 렌더돼 480px 클램프가 안 걸린다 — 여기서 CSS로 잡는다
    installWebModalClamp();
    setupPwa();
    initAnalytics();
    initPurchases();
    track("app_open");
  }, []);

  // OTA 자동 적용 + 수신 알림 인박스 누적
  useEffect(() => {
    // 콜드런치: 최신 OTA 확인·적용 + 트레이 알림 인박스 반영
    checkAndApplyUpdate();
    syncPresentedToInbox();
    // 포그라운드 수신·탭 알림을 인박스에 누적
    const cleanupInbox = setupNotificationInbox();
    // 포그라운드 복귀마다 OTA 재확인 + 트레이 동기화
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        checkAndApplyUpdate();
        syncPresentedToInbox();
      }
    });
    return () => {
      cleanupInbox();
      sub.remove();
    };
  }, []);

  // SafeAreaProvider: edgeToEdge(안드 시스템바 뒤로 렌더) 하에서 탭바·헤더·모달이
  // 상/하단 시스템바(상태바·내비게이션바)와 겹치지 않도록 인셋 컨텍스트를 공급한다.
  // GestureHandlerRootView: 할일 드래그 정렬(reorderable-list) 제스처 루트.
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        {/* 웹에서만 폰 폭으로 가운데 고정 — 네이티브는 그대로 통과 */}
        <WebShell>
          {/* 글라스: 로그인·온보딩처럼 탭 밖 화면의 바탕 */}
          {GLASS && <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: darkBase }} />}
          <GlassBackdrop area="타이머" />
          <AuthProvider>
            <Root />
            {/* 알람 미션 — 로그인과 무관하게 맨 위에 뜬다 */}
            <MissionHost />
          </AuthProvider>
        </WebShell>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

// Sentry.wrap은 초기화 전에도 안전한 passthrough HOC (미초기화 시 no-op)
export default Sentry.wrap(App);
