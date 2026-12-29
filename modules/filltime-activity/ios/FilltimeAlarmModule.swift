import ExpoModulesCore
import Foundation
import ActivityKit
import AppIntents
import SwiftUI
import Vision
#if canImport(AlarmKit)
import AlarmKit
#endif

// 필타임 알람 — iOS 26+ AlarmKit.
// 무음·집중 모드를 무시하고 기본 시계앱처럼 잠금화면에서 울린다.
//
// 미션 강제 구조 (iOS는 시스템 알람 화면의 "끄기"를 막을 수 없다):
//  - 끄기(stopIntent): 미션이 걸린 알람이면 1분 뒤 재알람을 예약한다.
//  - 미션 시작(secondaryIntent, 앱 열기): 미션 화면을 띄우고, 3분 뒤 재알람을 예약한다.
//  - 앱에서 미션을 끝내면 completeMission() 이 재알람을 취소한다.
//  → 미션을 끝내기 전까지 알람이 계속 다시 울린다.

private let ftAppGroup = "group.kr.codeatlas.worktimer"
private let ftConfigPrefix = "ftAlarm.cfg:"
private let ftPendingKey = "ftAlarm.pendingMission" // 예전 단일 슬롯(읽기만, 옮긴 뒤 지운다)
private let ftPendingsKey = "ftAlarm.pendingMissions" // 알람 사슬(rootId)마다 하나

// ⚠️ targets/widget/AlarmLiveActivity.swift 의 FilltimeAlarmMeta 와 이름·필드가 같아야 한다.
#if canImport(AlarmKit)
@available(iOS 26.0, *)
public struct FilltimeAlarmMeta: AlarmMetadata {
  public var mission: String
  public init(mission: String) { self.mission = mission }
}
#endif

// 알람별 설정 — 인텐트가 앱 밖(백그라운드)에서 실행돼도 읽을 수 있게 App Group 에 둔다.
struct FTAlarmConfig: Codable {
  var id: String
  var label: String
  var mission: String      // none | math | typing | shake | photo
  var level: Int           // 미션 난이도 1~3
  var snoozeMinutes: Int   // 미션 없는 알람의 다시 알림(0이면 없음)
  var rootId: String       // 재알람이면 처음 울린 알람 id, 아니면 자기 id
  var sound: String? = nil // 알람음 파일 이름(확장자 빼고, 예: ft_sunny). nil 이면 시스템 기본음
}

struct FTPending: Codable {
  var rootId: String
  var followUpId: String
  var mission: String
  var level: Int
  var label: String
  var createdAt: Double
}

enum FTAlarmStore {
  static var defaults: UserDefaults { UserDefaults(suiteName: ftAppGroup) ?? .standard }

  static func save(_ c: FTAlarmConfig) {
    if let data = try? JSONEncoder().encode(c) { defaults.set(data, forKey: ftConfigPrefix + c.id) }
  }
  static func config(_ id: String) -> FTAlarmConfig? {
    guard let data = defaults.data(forKey: ftConfigPrefix + id) else { return nil }
    return try? JSONDecoder().decode(FTAlarmConfig.self, from: data)
  }
  static func remove(_ id: String) { defaults.removeObject(forKey: ftConfigPrefix + id) }

  // 미션 대기 — 알람 사슬마다 하나. 인텐트·모듈이 동시에 고칠 수 있어 잠금으로 묶는다.
  private static let lock = NSLock()

  private static func readAll() -> [FTPending] {
    var list: [FTPending] = []
    if let data = defaults.data(forKey: ftPendingsKey), let v = try? JSONDecoder().decode([FTPending].self, from: data) {
      list = v
    }
    if let data = defaults.data(forKey: ftPendingKey) {
      if let old = try? JSONDecoder().decode(FTPending.self, from: data),
         !list.contains(where: { $0.rootId.caseInsensitiveCompare(old.rootId) == .orderedSame }) {
        list.append(old)
      }
      defaults.removeObject(forKey: ftPendingKey)
      writeAll(list)
    }
    return list
  }

  private static func writeAll(_ list: [FTPending]) {
    if let data = try? JSONEncoder().encode(list) { defaults.set(data, forKey: ftPendingsKey) }
  }

  static func pendingAll() -> [FTPending] {
    lock.lock(); defer { lock.unlock() }
    return readAll()
  }

  // 앱이 띄울 미션 — 가장 최근 것
  static var pending: FTPending? { pendingAll().max(by: { $0.createdAt < $1.createdAt }) }

  static func pending(for rootId: String) -> FTPending? {
    pendingAll().first { $0.rootId.caseInsensitiveCompare(rootId) == .orderedSame }
  }

  static func setPending(_ p: FTPending) {
    lock.lock(); defer { lock.unlock() }
    writeAll(readAll().filter { $0.rootId.caseInsensitiveCompare(p.rootId) != .orderedSame } + [p])
  }

  static func clearPending(_ rootId: String) {
    lock.lock(); defer { lock.unlock() }
    writeAll(readAll().filter { $0.rootId.caseInsensitiveCompare(rootId) != .orderedSame })
  }
}

#if canImport(AlarmKit)
@available(iOS 26.0, *)
enum FTAlarmEngine {
  static let brand = Color(red: 0.231, green: 0.510, blue: 0.965)

  // 번들에 <이름>.caf 가 있으면 그 소리, 아니면 시스템 기본음
  static func alertSound(_ name: String?) -> AlertConfiguration.AlertSound {
    guard let name, !name.isEmpty, Bundle.main.url(forResource: name, withExtension: "caf") != nil else { return .default }
    return .named(name + ".caf")
  }

  static func schedule(id: UUID, cfg: FTAlarmConfig, schedule: Alarm.Schedule) async throws {
    let hasMission = cfg.mission != "none"
    let title = LocalizedStringResource(String.LocalizationValue(cfg.label.isEmpty ? "필타임 알람" : cfg.label))

    let alert: AlarmPresentation.Alert
    var countdown: AlarmPresentation.Countdown? = nil
    var duration: Alarm.CountdownDuration? = nil
    var secondaryIntent: (any LiveActivityIntent)? = nil

    if hasMission {
      let missionBtn = AlarmButton(text: "미션 시작", textColor: .white, systemImageName: "checkmark.circle.fill")
      alert = makeAlert(title: title, secondary: missionBtn, behavior: .custom)
      secondaryIntent = FilltimeAlarmMissionIntent(alarmId: id.uuidString)
    } else if cfg.snoozeMinutes > 0 {
      let snoozeBtn = AlarmButton(text: "다시 알림", textColor: .white, systemImageName: "zzz")
      alert = makeAlert(title: title, secondary: snoozeBtn, behavior: .countdown)
      countdown = AlarmPresentation.Countdown(title: "다시 알림 대기")
      duration = Alarm.CountdownDuration(preAlert: nil, postAlert: TimeInterval(cfg.snoozeMinutes * 60))
    } else {
      alert = makeAlert(title: title, secondary: nil, behavior: nil)
    }

    let attributes = AlarmAttributes<FilltimeAlarmMeta>(
      presentation: AlarmPresentation(alert: alert, countdown: countdown),
      metadata: FilltimeAlarmMeta(mission: cfg.mission),
      tintColor: brand
    )
    let config = AlarmManager.AlarmConfiguration<FilltimeAlarmMeta>(
      countdownDuration: duration,
      schedule: schedule,
      attributes: attributes,
      stopIntent: FilltimeAlarmStopIntent(alarmId: id.uuidString),
      secondaryIntent: secondaryIntent,
      sound: alertSound(cfg.sound)
    )
    _ = try await AlarmManager.shared.schedule(id: id, configuration: config)
    FTAlarmStore.save(cfg)
  }

  // 카운트다운 타이머 — 메타의 mission 을 "timer" 로 둬서 잠금화면 위젯이 타이머 문구를 쓴다.
  // 일시정지 버튼은 두지 않는다(일시정지는 앱에서만 — 앱이 상태의 원본).
  static func startTimer(id: UUID, seconds: Double, label: String) async throws {
    let title = LocalizedStringResource(String.LocalizationValue(label.isEmpty ? "타이머" : label))
    let alert = makeAlert(title: title, secondary: nil, behavior: nil)
    let attributes = AlarmAttributes<FilltimeAlarmMeta>(
      presentation: AlarmPresentation(alert: alert, countdown: AlarmPresentation.Countdown(title: "타이머")),
      metadata: FilltimeAlarmMeta(mission: "timer"),
      tintColor: brand
    )
    let config = AlarmManager.AlarmConfiguration<FilltimeAlarmMeta>.timer(
      duration: max(1, seconds),
      attributes: attributes,
      stopIntent: FilltimeAlarmStopIntent(alarmId: id.uuidString),
      sound: .default
    )
    _ = try await AlarmManager.shared.schedule(id: id, configuration: config)
  }

  private static func makeAlert(
    title: LocalizedStringResource,
    secondary: AlarmButton?,
    behavior: AlarmPresentation.Alert.SecondaryButtonBehavior?
  ) -> AlarmPresentation.Alert {
    // 26.1 의 새 init 은 쓰지 않는다 — 빌드 서버 Xcode 가 26.0 SDK 여도 컴파일되게.
    // stopButton 은 26.1 부터 무시될 뿐 동작에는 문제없다.
    let stop = AlarmButton(text: "끄기", textColor: .white, systemImageName: "stop.circle")
    return AlarmPresentation.Alert(title: title, stopButton: stop, secondaryButton: secondary, secondaryButtonBehavior: behavior)
  }

  // 미션이 걸린 알람을 끄거나 미션을 시작했을 때 — 재알람 예약 + 미션 대기 기록
  static func armFollowUp(fromAlarmId alarmId: String, delaySeconds: Double) async {
    guard let cfg = FTAlarmStore.config(alarmId), cfg.mission != "none" else { return }
    // 같은 사슬의 이전 재알람만 치운다(다른 알람의 재알람은 그대로 울려야 한다)
    if let p = FTAlarmStore.pending(for: cfg.rootId), p.followUpId != alarmId, let old = UUID(uuidString: p.followUpId) {
      try? AlarmManager.shared.cancel(id: old)
      FTAlarmStore.remove(p.followUpId)
    }
    let followId = UUID()
    var follow = cfg
    follow.id = followId.uuidString
    follow.label = cfg.label.isEmpty ? "미션을 끝내야 꺼져요" : cfg.label
    // 미션 대기를 먼저 적는다 — '미션 시작'은 앱을 바로 열어서, 예약을 기다리는 동안 앱이 대기를 못 읽으면 미션이 안 뜬다
    FTAlarmStore.setPending(FTPending(
      rootId: cfg.rootId, followUpId: followId.uuidString, mission: cfg.mission,
      level: cfg.level, label: cfg.label, createdAt: Date().timeIntervalSince1970 * 1000
    ))
    do {
      try await schedule(id: followId, cfg: follow, schedule: .fixed(Date().addingTimeInterval(delaySeconds)))
    } catch {
      NSLog("[FilltimeAlarm] 재알람 예약 실패: \(error)")
    }
    // 재알람으로 울린 일회성 알람의 설정은 더 이상 필요 없다
    if alarmId != cfg.rootId { FTAlarmStore.remove(alarmId) }
  }
}

// 시스템 알람 화면의 "끄기"
@available(iOS 26.0, *)
public struct FilltimeAlarmStopIntent: LiveActivityIntent {
  public static var title: LocalizedStringResource = "필타임 알람 끄기"
  public static var openAppWhenRun: Bool = false
  @Parameter(title: "alarmId") public var alarmId: String
  public init() {}
  public init(alarmId: String) { self.alarmId = alarmId }
  public func perform() async throws -> some IntentResult {
    await FTAlarmEngine.armFollowUp(fromAlarmId: alarmId, delaySeconds: 60)
    return .result()
  }
}

// 시스템 알람 화면의 "미션 시작" — 앱을 연다
@available(iOS 26.0, *)
public struct FilltimeAlarmMissionIntent: LiveActivityIntent {
  public static var title: LocalizedStringResource = "필타임 알람 미션 시작"
  public static var openAppWhenRun: Bool = true
  @Parameter(title: "alarmId") public var alarmId: String
  public init() {}
  public init(alarmId: String) { self.alarmId = alarmId }
  public func perform() async throws -> some IntentResult {
    await FTAlarmEngine.armFollowUp(fromAlarmId: alarmId, delaySeconds: 180)
    return .result()
  }
}
#endif

// JS 에서 넘어오는 알람 예약 옵션
struct FTScheduleOptions: Record {
  @Field var id: String = ""
  @Field var hour: Int = 7
  @Field var minute: Int = 0
  @Field var weekdays: [Int] = []       // 0=일 … 6=토, 비면 한 번만
  @Field var label: String = ""
  @Field var mission: String = "none"
  @Field var level: Int = 1
  @Field var snoozeMinutes: Int = 5
  @Field var fireInSeconds: Double? = nil // 시험용: 지금부터 N초 뒤 한 번
  @Field var sound: String? = nil         // 알람음(번들의 <이름>.caf). 없거나 파일이 없으면 기본음
}

public class FilltimeAlarmModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FilltimeAlarm")

    Function("isSupported") { () -> Bool in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) { return true }
      #endif
      return false
    }

    Function("authorizationStatus") { () -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) { return Self.statusString(AlarmManager.shared.authorizationState) }
      #endif
      return "unsupported"
    }

    AsyncFunction("requestAuthorization") { () async -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        do { return Self.statusString(try await AlarmManager.shared.requestAuthorization()) }
        catch { return "denied" }
      }
      #endif
      return "unsupported"
    }

    AsyncFunction("schedule") { (opts: FTScheduleOptions) async throws -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        guard let id = UUID(uuidString: opts.id) else { throw Exception(name: "BadId", description: "알람 id 가 UUID 가 아니에요") }
        try? AlarmManager.shared.cancel(id: id)
        let cfg = FTAlarmConfig(id: opts.id, label: opts.label, mission: opts.mission,
                                level: max(1, min(3, opts.level)), snoozeMinutes: max(0, opts.snoozeMinutes),
                                rootId: opts.id, sound: opts.sound)
        let schedule: Alarm.Schedule
        if let secs = opts.fireInSeconds, secs > 0 {
          schedule = .fixed(Date().addingTimeInterval(secs))
        } else {
          let time = Alarm.Schedule.Relative.Time(hour: opts.hour, minute: opts.minute)
          let days = opts.weekdays.compactMap(Self.weekday)
          schedule = .relative(.init(time: time, repeats: days.isEmpty ? .never : .weekly(days)))
        }
        try await FTAlarmEngine.schedule(id: id, cfg: cfg, schedule: schedule)
        return opts.id
      }
      #endif
      throw Exception(name: "Unsupported", description: "iOS 26 이상에서만 지원해요")
    }

    AsyncFunction("startTimer") { (id: String, seconds: Double, label: String) async throws -> String in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        guard let uuid = UUID(uuidString: id) else { throw Exception(name: "BadId", description: "타이머 id 가 UUID 가 아니에요") }
        try? AlarmManager.shared.cancel(id: uuid)
        try await FTAlarmEngine.startTimer(id: uuid, seconds: seconds, label: label)
        return id
      }
      #endif
      throw Exception(name: "Unsupported", description: "iOS 26 이상에서만 지원해요")
    }

    Function("cancel") { (id: String) in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *), let uuid = UUID(uuidString: id) {
        try? AlarmManager.shared.cancel(id: uuid)
        FTAlarmStore.remove(id)
        // 지운 알람의 미션 재알람도 끈다
        if let p = FTAlarmStore.pending(for: id) {
          if let fu = UUID(uuidString: p.followUpId) { try? AlarmManager.shared.cancel(id: fu) }
          FTAlarmStore.remove(p.followUpId)
          FTAlarmStore.clearPending(p.rootId)
        }
      }
      #endif
    }

    // OS 에 실제로 예약돼 있는 알람 — JS 목록과 맞춰 보는 데 쓴다
    Function("list") { () -> [[String: String]] in
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *) {
        let alarms = (try? AlarmManager.shared.alarms) ?? []
        return alarms.map { ["id": $0.id.uuidString, "state": "\($0.state)"] }
      }
      #endif
      return []
    }

    Function("getPendingMission") { () -> [String: Any]? in
      guard let p = FTAlarmStore.pending else { return nil }
      return ["rootId": p.rootId, "followUpId": p.followUpId, "mission": p.mission,
              "level": p.level, "label": p.label, "createdAt": p.createdAt]
    }

    // 미션 화면을 보고 있는 동안 재알람을 뒤로 민다
    // rootId: 미션 화면이 보고 있는 알람 사슬(없으면 가장 최근 것)
    AsyncFunction("extendFollowUp") { (seconds: Double, rootId: String?) async in
      #if canImport(AlarmKit)
      // 사슬을 지정했는데 없으면(이미 끝냄) 다른 사슬로 넘어가지 않는다
      let target = rootId != nil ? FTAlarmStore.pending(for: rootId!) : FTAlarmStore.pending
      if #available(iOS 26.0, *), let p = target, let cfg = FTAlarmStore.config(p.followUpId),
         let uuid = UUID(uuidString: p.followUpId) {
        try? AlarmManager.shared.cancel(id: uuid)
        try? await FTAlarmEngine.schedule(id: uuid, cfg: cfg, schedule: .fixed(Date().addingTimeInterval(seconds)))
        // 다시 거는 사이에 미션을 끝냈으면(completeMission) 방금 건 재알람을 거둔다
        if FTAlarmStore.pending(for: p.rootId)?.followUpId != p.followUpId {
          try? AlarmManager.shared.cancel(id: uuid)
          FTAlarmStore.remove(p.followUpId)
        }
      }
      #endif
    }

    // 사진 미션 — 두 사진이 같은 장소인지 Vision 특징 거리로 잰다(작을수록 비슷).
    // 반환: 거리(0 이상). 읽기 실패면 -1.
    AsyncFunction("compareImages") { (a: String, b: String) async -> Double in
      return await withCheckedContinuation { cont in
        DispatchQueue.global(qos: .userInitiated).async {
          func print_(_ path: String) -> VNFeaturePrintObservation? {
            let url = path.hasPrefix("file://") ? URL(string: path) : URL(fileURLWithPath: path)
            guard let url else { return nil }
            let req = VNGenerateImageFeaturePrintRequest()
            let handler = VNImageRequestHandler(url: url, options: [:])
            do { try handler.perform([req]) } catch { return nil }
            return req.results?.first as? VNFeaturePrintObservation
          }
          guard let fa = print_(a), let fb = print_(b) else { cont.resume(returning: -1); return }
          var d: Float = 0
          do { try fa.computeDistance(&d, to: fb) } catch { cont.resume(returning: -1); return }
          cont.resume(returning: Double(d))
        }
      }
    }

    Function("completeMission") { (rootId: String?) -> Bool in
      guard let p = rootId != nil ? FTAlarmStore.pending(for: rootId!) : FTAlarmStore.pending else { return false }
      #if canImport(AlarmKit)
      if #available(iOS 26.0, *), let uuid = UUID(uuidString: p.followUpId) {
        try? AlarmManager.shared.cancel(id: uuid)
      }
      #endif
      FTAlarmStore.remove(p.followUpId)
      FTAlarmStore.clearPending(p.rootId)
      return true
    }
  }

  #if canImport(AlarmKit)
  @available(iOS 26.0, *)
  static func statusString(_ s: AlarmManager.AuthorizationState) -> String {
    switch s {
    case .authorized: return "authorized"
    case .denied: return "denied"
    default: return "notDetermined"
    }
  }

  @available(iOS 26.0, *)
  static func weekday(_ i: Int) -> Locale.Weekday? {
    switch i {
    case 0: return .sunday
    case 1: return .monday
    case 2: return .tuesday
    case 3: return .wednesday
    case 4: return .thursday
    case 5: return .friday
    case 6: return .saturday
    default: return nil
    }
  }
  #endif
}
