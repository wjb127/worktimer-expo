import ActivityKit
import SwiftUI
import WidgetKit
#if canImport(AlarmKit)
import AlarmKit
#endif

// 필타임 알람(AlarmKit)의 잠금화면·다이내믹 아일랜드 화면.
// 울리는 순간의 알람 화면은 시스템이 그리고, 여기서는 "다시 알림" 카운트다운·일시정지 상태를 그린다.
// AlarmKit 은 카운트다운이 있는 알람에 이 위젯 구성이 꼭 필요하다.

#if canImport(AlarmKit)
// ⚠️ modules/filltime-activity/ios/FilltimeAlarmModule.swift 의 FilltimeAlarmMeta 와 이름·필드가 같아야 한다.
@available(iOS 26.0, *)
struct FilltimeAlarmMeta: AlarmMetadata {
    var mission: String
}

@available(iOS 26.0, *)
private struct AlarmCountdownText: View {
    let state: AlarmPresentationState
    var size: CGFloat

    var body: some View {
        switch state.mode {
        case .countdown(let c):
            Text(timerInterval: min(Date.now, c.fireDate)...c.fireDate, countsDown: true)
                .font(.system(size: size, weight: .bold, design: .rounded))
                .monospacedDigit()
        case .paused(let p):
            let left = max(0, p.totalCountdownDuration - p.previouslyElapsedDuration)
            Text(String(format: "%d:%02d", Int(left) / 60, Int(left) % 60))
                .font(.system(size: size, weight: .bold, design: .rounded))
                .monospacedDigit()
        case .alert(let a):
            Text(String(format: "%02d:%02d", a.time.hour, a.time.minute))
                .font(.system(size: size, weight: .bold, design: .rounded))
                .monospacedDigit()
        @unknown default:
            Text("")
        }
    }
}

@available(iOS 26.0, *)
struct FilltimeAlarmLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AlarmAttributes<FilltimeAlarmMeta>.self) { context in
            HStack(spacing: 12) {
                FilltimeMark(size: 30)
                VStack(alignment: .leading, spacing: 2) {
                    Text(context.attributes.metadata?.mission == "timer" ? "타이머" : "다시 알림까지")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(FT.inkSub)
                    AlarmCountdownText(state: context.state, size: 34)
                        .foregroundStyle(FT.ink)
                }
                Spacer()
                Image(systemName: context.attributes.metadata?.mission == "timer" ? "timer" : "alarm.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(FT.brandLight)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 16)
            .activityBackgroundTint(FT.canvas)
            .activitySystemActionForegroundColor(FT.ink)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    HStack(spacing: 6) {
                        FilltimeMark(size: 20)
                        Text(context.attributes.metadata?.mission == "timer" ? "타이머" : "다시 알림")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(FT.ink)
                    }
                    .padding(.leading, 4)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    AlarmCountdownText(state: context.state, size: 22)
                        .foregroundStyle(FT.brandLight)
                        .padding(.trailing, 4)
                }
            } compactLeading: {
                Image(systemName: context.attributes.metadata?.mission == "timer" ? "timer" : "alarm.fill").foregroundStyle(FT.brandLight)
            } compactTrailing: {
                AlarmCountdownText(state: context.state, size: 14)
                    .foregroundStyle(FT.brandLight)
                    .frame(maxWidth: 52)
            } minimal: {
                Image(systemName: context.attributes.metadata?.mission == "timer" ? "timer" : "alarm.fill").foregroundStyle(FT.brandLight)
            }
            .keylineTint(FT.brand)
        }
    }
}
#endif
