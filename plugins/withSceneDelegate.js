// iOS 27 SDK(Xcode 27)로 빌드한 앱은 iOS 27 에서 UIScene 수명주기를 쓰지 않으면 실행 직후 종료된다
// (크래시 기록: _UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption).
// Expo 57 은 expo-build-properties 의 enableSceneSupport 로 해결하지만, 이 앱은 Expo 54 라 직접 붙인다.
//
// 하는 일
//  1) Info.plist 에 UIApplicationSceneManifest(단일 장면, SceneDelegate) 추가
//  2) AppDelegate 는 창을 만들지 않고 실행 옵션만 들고 있다
//  3) SceneDelegate 가 장면에 창을 만들어 React Native 를 띄우고,
//     URL 열기·유니버설 링크·활성/비활성 같은 앱 수명주기를 AppDelegate(→ Expo 모듈들)로 넘긴다
const { withAppDelegate, withInfoPlist } = require('expo/config-plugins');

const MARK = '// [withSceneDelegate]';

const SCENE_DELEGATE = `
${MARK} iOS 27: UIScene 수명주기 — 장면에 창을 만들고 앱 수명주기를 AppDelegate 로 넘긴다
class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  private var app: AppDelegate? { UIApplication.shared.delegate as? AppDelegate }

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene, let app = app else { return }
    let w = UIWindow(windowScene: windowScene)
    window = w
    app.window = w

    // 콜드 스타트로 들어온 URL 은 실행 옵션에 실어 Linking.getInitialURL 이 읽게 한다
    var options = app.sceneLaunchOptions ?? [:]
    app.sceneLaunchOptions = nil
    if let url = connectionOptions.urlContexts.first?.url {
      options[.url] = url
    }
    if let activity = connectionOptions.userActivities.first {
      options[.userActivityDictionary] = [
        "UIApplicationLaunchOptionsUserActivityTypeKey": activity.activityType,
        "UIApplicationLaunchOptionsUserActivityKey": activity,
      ]
    }
    app.reactNativeFactory?.startReactNative(withModuleName: "main", in: w, launchOptions: options)
    w.makeKeyAndVisible()

    // 다른 모듈(구글 로그인 등)도 콜드 스타트 URL·유니버설 링크를 받게 한 번 넘긴다
    if let ctx = connectionOptions.urlContexts.first {
      _ = app.application(UIApplication.shared, open: ctx.url, options: Self.openOptions(ctx))
    }
    if let activity = connectionOptions.userActivities.first {
      _ = app.application(UIApplication.shared, continue: activity, restorationHandler: { _ in })
    }
  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    guard let app = app else { return }
    for ctx in URLContexts {
      _ = app.application(UIApplication.shared, open: ctx.url, options: Self.openOptions(ctx))
    }
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    _ = app?.application(UIApplication.shared, continue: userActivity, restorationHandler: { _ in })
  }

  func sceneDidBecomeActive(_ scene: UIScene) { app?.applicationDidBecomeActive(UIApplication.shared) }
  func sceneWillResignActive(_ scene: UIScene) { app?.applicationWillResignActive(UIApplication.shared) }
  func sceneWillEnterForeground(_ scene: UIScene) { app?.applicationWillEnterForeground(UIApplication.shared) }
  func sceneDidEnterBackground(_ scene: UIScene) { app?.applicationDidEnterBackground(UIApplication.shared) }

  private static func openOptions(_ ctx: UIOpenURLContext) -> [UIApplication.OpenURLOptionsKey: Any] {
    var o: [UIApplication.OpenURLOptionsKey: Any] = [:]
    if let s = ctx.options.sourceApplication { o[.sourceApplication] = s }
    if let a = ctx.options.annotation { o[.annotation] = a }
    o[.openInPlace] = ctx.options.openInPlace
    return o
  }
}
`;

function patchAppDelegate(src) {
  if (src.includes(MARK)) return src;

  // 1) 실행 옵션 보관용 속성
  const propAnchor = '  var reactNativeFactory: RCTReactNativeFactory?';
  if (!src.includes(propAnchor)) throw new Error('[withSceneDelegate] AppDelegate 형식이 예상과 달라요(reactNativeFactory)');
  src = src.replace(
    propAnchor,
    `${propAnchor}\n  ${MARK} 장면이 붙을 때 React Native 를 띄우며 넘길 실행 옵션\n  var sceneLaunchOptions: [UIApplication.LaunchOptionsKey: Any]?`,
  );

  // 2) didFinishLaunching 에서 창을 만들지 않는다(SceneDelegate 가 만든다)
  const startBlock = /#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\(\n\s*withModuleName: "main",\n\s*in: window,\n\s*launchOptions: launchOptions\)\n#endif/;
  if (!startBlock.test(src)) throw new Error('[withSceneDelegate] AppDelegate 형식이 예상과 달라요(startReactNative)');
  src = src.replace(
    startBlock,
    `#if os(iOS) || os(tvOS)\n    ${MARK} 창은 SceneDelegate 가 장면에 만든다\n    sceneLaunchOptions = launchOptions\n#endif`,
  );

  // 3) SceneDelegate 클래스
  return `${src.trimEnd()}\n${SCENE_DELEGATE}`;
}

const withSceneDelegate = (config) => {
  config = withInfoPlist(config, (c) => {
    c.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: 'Default Configuration',
            UISceneDelegateClassName: '$(PRODUCT_MODULE_NAME).SceneDelegate',
          },
        ],
      },
    };
    return c;
  });
  config = withAppDelegate(config, (c) => {
    if (c.modResults.language !== 'swift') throw new Error('[withSceneDelegate] Swift AppDelegate 만 지원해요');
    c.modResults.contents = patchAppDelegate(c.modResults.contents);
    return c;
  });
  return config;
};

module.exports = withSceneDelegate;
module.exports.patchAppDelegate = patchAppDelegate;
