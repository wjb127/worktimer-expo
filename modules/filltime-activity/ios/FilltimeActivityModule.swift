import ExpoModulesCore
import ActivityKit

// ⚠️ targets/widget/LiveActivity.swift 의 FilltimeActivityAttributes 와 필드가 완전히 같아야 한다.
// (앱과 위젯 확장은 이 구조체를 Codable 로 주고받는다. 한쪽만 바꾸면 잠금화면이 안 뜬다.)
struct FilltimeActivityAttributes: ActivityAttributes {
  public struct ContentState: Codable, Hashable {
    // 오늘 이미 끝난 세션 합계(초). 진행 중 세션 몫은 제외.
    var todayBaseSeconds: Int
    // 진행 중 세션의 '오늘 몫'을 세기 시작한 시각 = max(세션 시작, 오늘 0시)
    var todayCountFrom: Date
    // 일일 목표(초)
    var goalSeconds: Int
    // 뽀모도로 단계 — 있으면 큰 타이머가 이 시각까지 거꾸로 센다(예: "집중 2/4"). 옵셔널이라 예전 상태와 호환.
    var phaseLabel: String? = nil
    var phaseEnd: Date? = nil
  }

  // 세션 시작 시각 — 잠금화면 타이머는 이 값에서 OS가 직접 센다(JS 갱신 불필요)
  var sessionStart: Date
}

public class FilltimeActivityModule: Module {
  public func definition() -> ModuleDefinition {
    Name("FilltimeActivity")

    // Live Activity 를 쓸 수 있는지 (iOS 16.2+ 이고 설정에서 켜져 있음)
    Function("isSupported") { () -> Bool in
      if #available(iOS 16.2, *) {
        return ActivityAuthorizationInfo().areActivitiesEnabled
      }
      return false
    }

    // 실행 중인 필타임 Live Activity 가 있는지
    Function("isRunning") { () -> Bool in
      if #available(iOS 16.2, *) {
        return !Activity<FilltimeActivityAttributes>.activities.isEmpty
      }
      return false
    }

    // 시작 — 남아 있는 고아 Activity 는 먼저 정리해 중복을 막는다
    AsyncFunction("start") { (sessionStartMs: Double, todayBaseSeconds: Int, todayCountFromMs: Double, goalSeconds: Int) async throws -> String? in
      if #available(iOS 16.2, *) {
        for old in Activity<FilltimeActivityAttributes>.activities {
          await old.end(nil, dismissalPolicy: .immediate)
        }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return nil }
        let attributes = FilltimeActivityAttributes(
          sessionStart: Date(timeIntervalSince1970: sessionStartMs / 1000)
        )
        let state = FilltimeActivityAttributes.ContentState(
          todayBaseSeconds: max(0, todayBaseSeconds),
          todayCountFrom: Date(timeIntervalSince1970: todayCountFromMs / 1000),
          goalSeconds: max(60, goalSeconds)
        )
        let activity = try Activity.request(
          attributes: attributes,
          content: .init(state: state, staleDate: nil),
          pushType: nil
        )
        return activity.id
      }
      return nil
    }

    // 갱신 — 오늘 누적 기준값·목표가 바뀔 때만 부른다(초 단위 갱신은 OS 타이머가 한다)
    AsyncFunction("update") { (todayBaseSeconds: Int, todayCountFromMs: Double, goalSeconds: Int) async -> Bool in
      if #available(iOS 16.2, *) {
        let activities = Activity<FilltimeActivityAttributes>.activities
        if activities.isEmpty { return false }
        for activity in activities {
          var state = FilltimeActivityAttributes.ContentState(
            todayBaseSeconds: max(0, todayBaseSeconds),
            todayCountFrom: Date(timeIntervalSince1970: todayCountFromMs / 1000),
            goalSeconds: max(60, goalSeconds)
          )
          // 단계는 setPhase 가 따로 관리 — 기준값 갱신으로 지워지지 않게 이어 붙인다
          state.phaseLabel = activity.content.state.phaseLabel
          state.phaseEnd = activity.content.state.phaseEnd
          await activity.update(.init(state: state, staleDate: nil))
        }
        return true
      }
      return false
    }

    // 단계 설정·해제 — label 이 비면 일반 '몰입 중' 표시로 돌아간다
    AsyncFunction("setPhase") { (label: String?, endMs: Double?) async -> Bool in
      if #available(iOS 16.2, *) {
        let activities = Activity<FilltimeActivityAttributes>.activities
        if activities.isEmpty { return false }
        for activity in activities {
          var state = activity.content.state
          if let label = label, !label.isEmpty, let endMs = endMs {
            state.phaseLabel = label
            state.phaseEnd = Date(timeIntervalSince1970: endMs / 1000)
          } else {
            state.phaseLabel = nil
            state.phaseEnd = nil
          }
          await activity.update(.init(state: state, staleDate: nil))
        }
        return true
      }
      return false
    }

    // 종료 — 전부 즉시 내린다
    AsyncFunction("end") { () async -> Bool in
      if #available(iOS 16.2, *) {
        let activities = Activity<FilltimeActivityAttributes>.activities
        for activity in activities {
          await activity.end(nil, dismissalPolicy: .immediate)
        }
        return !activities.isEmpty
      }
      return false
    }
  }
}
