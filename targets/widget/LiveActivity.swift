import ActivityKit
import SwiftUI
import WidgetKit

// 필타임 Live Activity — 잠금화면 배너 + 다이내믹 아일랜드.
// 모든 시간 표시는 Text(timerInterval:)·ProgressView(timerInterval:) 로 OS가 직접 센다.
// 앱이 백그라운드·종료 상태여도 초가 멈추지 않는다(이전 expo-live-activity 템플릿은 JS가 10초마다 덮어써서 백그라운드에서 멈췄다).

// ⚠️ modules/filltime-activity/ios/FilltimeActivityModule.swift 와 필드가 완전히 같아야 한다.
struct FilltimeActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        var todayBaseSeconds: Int
        var todayCountFrom: Date
        var goalSeconds: Int
        var phaseLabel: String? = nil
        var phaseEnd: Date? = nil
    }

    var sessionStart: Date
}

// MARK: - 브랜드 토큰 (commercial-uiux-mockup 다크 모드와 같은 계열)

enum FT {
    static let canvas = Color(red: 0.035, green: 0.051, blue: 0.086)      // #090D16
    static let surface = Color(red: 0.067, green: 0.094, blue: 0.153)     // #111827
    static let brand = Color(red: 0.231, green: 0.510, blue: 0.965)       // #3B82F6
    static let brandLight = Color(red: 0.376, green: 0.647, blue: 0.980)  // #60A5FA
    static let ink = Color.white
    static let inkSub = Color(red: 0.580, green: 0.639, blue: 0.722)      // #94A3B8
    static let track = Color.white.opacity(0.12)
}

// MARK: - 필타임 마크 (assets/source/live-activity-mark.svg 를 도형으로 옮김, 64×64 기준)

struct FilltimeMark: View {
    var size: CGFloat
    var ringColor: Color = FT.brandLight

    var body: some View {
        let s = size / 64
        ZStack {
            // 원호: 중심 (32,32) 반지름 22, 오른쪽이 살짝 열린 링
            Path { p in
                p.addArc(center: CGPoint(x: 32 * s, y: 32 * s), radius: 22 * s,
                         startAngle: .degrees(19.3), endAngle: .degrees(322.1), clockwise: false)
            }
            .stroke(ringColor, style: StrokeStyle(lineWidth: 7 * s, lineCap: .round))
            // 링 끝 점
            Circle()
                .fill(Color.white)
                .frame(width: 7 * s, height: 7 * s)
                .position(x: 52 * s, y: 39 * s)
            // 재생 삼각형
            Path { p in
                p.move(to: CGPoint(x: 27 * s, y: 22.5 * s))
                p.addLine(to: CGPoint(x: 43 * s, y: 32 * s))
                p.addLine(to: CGPoint(x: 27 * s, y: 41.5 * s))
                p.closeSubpath()
            }
            .fill(Color(red: 0.918, green: 0.957, blue: 1.0))
        }
        .frame(width: size, height: size)
    }
}

// MARK: - 시간 계산 도우미

extension FilltimeActivityAttributes.ContentState {
    // 오늘 누적이 0초였던 가상의 시작 시각 → 여기서부터 세면 '오늘 누적'이 된다
    var todayVirtualStart: Date {
        todayCountFrom.addingTimeInterval(-Double(todayBaseSeconds))
    }

    var goalRange: ClosedRange<Date> {
        let start = todayVirtualStart
        return start...start.addingTimeInterval(Double(max(goalSeconds, 60)))
    }

    // 뽀모도로 단계 중이면 그 라벨, 아니면 '몰입 중'
    var title: String { phaseLabel ?? "몰입 중" }

    var goalLabel: String {
        let h = goalSeconds / 3600
        let m = (goalSeconds % 3600) / 60
        if h > 0 && m > 0 { return "목표 \(h)시간 \(m)분" }
        if h > 0 { return "목표 \(h)시간" }
        return "목표 \(m)분"
    }
}

private func countUp(from date: Date) -> ClosedRange<Date> {
    date...Date.distantFuture
}

// 큰 타이머 — 뽀모도로 단계가 있으면 끝 시각까지 거꾸로, 없으면 세션 시작부터 위로
struct MainTimerText: View {
    let sessionStart: Date
    let state: FilltimeActivityAttributes.ContentState

    var body: some View {
        if let end = state.phaseEnd, state.phaseLabel != nil {
            Text(timerInterval: min(Date(), end)...end, countsDown: true)
        } else {
            Text(timerInterval: countUp(from: sessionStart), countsDown: false)
        }
    }
}

private func hhmm(_ date: Date) -> String {
    let f = DateFormatter()
    f.locale = Locale(identifier: "ko_KR")
    f.dateFormat = "HH:mm"
    return f.string(from: date)
}

// MARK: - 목표 진행 막대 (OS가 직접 채운다)

struct GoalBar: View {
    let range: ClosedRange<Date>

    var body: some View {
        ProgressView(timerInterval: range, countsDown: false) {
            EmptyView()
        } currentValueLabel: {
            EmptyView()
        }
        .progressViewStyle(.linear)
        .tint(FT.brand)
        .labelsHidden()
    }
}

// MARK: - 잠금화면 배너

struct FilltimeLockScreenView: View {
    // ActivityViewContext 대신 값만 받는다 → 맥에서 미리보기 이미지로 그려 검수할 수 있다
    let sessionStart: Date
    let state: FilltimeActivityAttributes.ContentState

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            // 1행: 마크 + 상태 + 시작 시각
            HStack(spacing: 8) {
                FilltimeMark(size: 22)
                Text(state.title)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(FT.ink)
                Text("· \(hhmm(sessionStart)) 시작")
                    .font(.system(size: 13, weight: .medium))
                    .foregroundStyle(FT.inkSub)
                Spacer(minLength: 4)
                Text(state.goalLabel)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(FT.brandLight)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(FT.brand.opacity(0.18), in: Capsule())
            }

            // 2행: 큰 세션 타이머 + 오늘 누적
            HStack(alignment: .lastTextBaseline) {
                MainTimerText(sessionStart: sessionStart, state: state)
                    .font(.system(size: 40, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(FT.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 1) {
                    Text("오늘")
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(FT.inkSub)
                    Text(timerInterval: countUp(from: state.todayVirtualStart), countsDown: false)
                        .font(.system(size: 17, weight: .semibold, design: .rounded))
                        .monospacedDigit()
                        .foregroundStyle(FT.brandLight)
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 110, alignment: .trailing)
                }
            }

            // 3행: 오늘 목표 진행
            GoalBar(range: state.goalRange)
        }
        .padding(.horizontal, 18)
        .padding(.vertical, 16)
    }
}

// MARK: - Widget

struct FilltimeLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FilltimeActivityAttributes.self) { context in
            FilltimeLockScreenView(sessionStart: context.attributes.sessionStart, state: context.state)
                .activityBackgroundTint(FT.canvas)
                .activitySystemActionForegroundColor(FT.ink)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        FilltimeMark(size: 20)
                        Text(context.state.title)
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(FT.ink)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Text(context.state.goalLabel)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(FT.brandLight)
                        .padding(.trailing, 4)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack(alignment: .lastTextBaseline) {
                            MainTimerText(sessionStart: context.attributes.sessionStart, state: context.state)
                                .font(.system(size: 34, weight: .bold, design: .rounded))
                                .monospacedDigit()
                                .foregroundStyle(FT.ink)
                                .lineLimit(1)
                            Spacer(minLength: 8)
                            VStack(alignment: .trailing, spacing: 1) {
                                Text("오늘")
                                    .font(.system(size: 11, weight: .medium))
                                    .foregroundStyle(FT.inkSub)
                                Text(timerInterval: countUp(from: context.state.todayVirtualStart), countsDown: false)
                                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                                    .monospacedDigit()
                                    .foregroundStyle(FT.brandLight)
                                    .multilineTextAlignment(.trailing)
                                    .frame(maxWidth: 100, alignment: .trailing)
                            }
                        }
                        GoalBar(range: context.state.goalRange)
                    }
                    .padding(.horizontal, 4)
                    .padding(.bottom, 4)
                }
            } compactLeading: {
                FilltimeMark(size: 18)
            } compactTrailing: {
                MainTimerText(sessionStart: context.attributes.sessionStart, state: context.state)
                    .font(.system(size: 14, weight: .semibold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(FT.brandLight)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 56)
            } minimal: {
                FilltimeMark(size: 18)
            }
            .keylineTint(FT.brand)
        }
    }
}
