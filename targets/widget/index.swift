import WidgetKit
import SwiftUI

// 필타임 홈화면 위젯 — 오늘 채운 시간 + 이번 주 누적 + 연속일.
// 데이터: App Group shared UserDefaults (앱의 src/lib/widget.ts가 기록).
// 브랜드: 다크 캔버스(#000214) + 블루(#007AFF) — 앱 잔디/카드와 동일 톤.

private let appGroup = "group.kr.codeatlas.worktimer"

struct FilltimeEntry: TimelineEntry {
    let date: Date
    let todayText: String
    let weekText: String
    let streakText: String
    let todayShort: String // 잠금화면 원형용 "2:41" (구버전 앱이면 빈 값)
}

private func loadEntry() -> FilltimeEntry {
    let d = UserDefaults(suiteName: appGroup)
    return FilltimeEntry(
        date: Date(),
        todayText: d?.string(forKey: "todayText") ?? "0분",
        weekText: d?.string(forKey: "weekText") ?? "",
        streakText: d?.string(forKey: "streakText") ?? "",
        todayShort: d?.string(forKey: "todayShort") ?? ""
    )
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> FilltimeEntry {
        FilltimeEntry(date: Date(), todayText: "2시간 41분", weekText: "이번 주 12시간", streakText: "191일 연속", todayShort: "2:41")
    }

    func getSnapshot(in context: Context, completion: @escaping (FilltimeEntry) -> Void) {
        completion(context.isPreview ? placeholder(in: context) : loadEntry())
    }

    // 앱이 reloadWidget으로 즉시 갱신 + 백스톱으로 30분마다 재요청
    func getTimeline(in context: Context, completion: @escaping (Timeline<FilltimeEntry>) -> Void) {
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date()
        completion(Timeline(entries: [loadEntry()], policy: .after(next)))
    }
}

private let brandBlue = Color(red: 0.0, green: 0.478, blue: 1.0)
private let canvas = Color(red: 0.0, green: 0.008, blue: 0.078) // #000214
private let subText = Color(red: 0.557, green: 0.608, blue: 0.710) // #8E9BB5

struct FilltimeWidgetView: View {
    var entry: FilltimeEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                Text("필타임")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundColor(brandBlue)
                Spacer()
                if !entry.streakText.isEmpty {
                    Text(entry.streakText)
                        .font(.system(size: 11))
                        .foregroundColor(subText)
                }
            }
            Spacer()
            Text(entry.todayText)
                .font(.system(size: 28, weight: .heavy, design: .rounded))
                .foregroundColor(.white)
                .minimumScaleFactor(0.5)
                .lineLimit(1)
            if !entry.weekText.isEmpty {
                Text(entry.weekText)
                    .font(.system(size: 12))
                    .foregroundColor(subText)
                    .padding(.top, 2)
            }
        }
        .containerBackground(for: .widget) { canvas }
    }
}

// MARK: - 잠금화면 위젯 (시계 아래 칸). 시스템이 단색으로 칠하므로 색 대신 굵기·크기로 위계를 만든다.

struct FilltimeFamilyView: View {
    @Environment(\.widgetFamily) private var family
    var entry: FilltimeEntry

    var body: some View {
        switch family {
        case .accessoryRectangular: LockRectView(entry: entry)
        case .accessoryCircular: LockCircleView(entry: entry)
        case .accessoryInline: LockInlineView(entry: entry)
        default: FilltimeWidgetView(entry: entry)
        }
    }
}

private func shortFromText(_ text: String) -> String {
    // 구버전 앱(todayShort 미기록) 대비: "2시간 41분" → "2:41", "41분" → "0:41"
    let nums = text.split(whereSeparator: { !$0.isNumber }).map(String.init)
    if text.contains("시간") {
        let h = nums.first ?? "0"
        let m = nums.count > 1 ? nums[1] : "0"
        return "\(h):" + (m.count == 1 ? "0" + m : m)
    }
    let m = nums.first ?? "0"
    return "0:" + (m.count == 1 ? "0" + m : m)
}

struct LockRectView: View {
    var entry: FilltimeEntry
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 4) {
                FilltimeMark(size: 13, ringColor: .primary)
                Text("오늘의 몰입")
                    .font(.system(size: 12, weight: .semibold))
                    .widgetAccentable()
            }
            Text(entry.todayText)
                .font(.system(size: 20, weight: .bold, design: .rounded))
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            Text(entry.streakText.isEmpty ? entry.weekText : entry.streakText)
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(.secondary)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .containerBackground(for: .widget) { Color.clear }
    }
}

struct LockCircleView: View {
    var entry: FilltimeEntry
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                FilltimeMark(size: 14, ringColor: .primary)
                    .widgetAccentable()
                Text(entry.todayShort.isEmpty ? shortFromText(entry.todayText) : entry.todayShort)
                    .font(.system(size: 15, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .padding(4)
        }
        .containerBackground(for: .widget) { Color.clear }
    }
}

struct LockInlineView: View {
    var entry: FilltimeEntry
    var body: some View {
        Text("필타임 · 오늘 \(entry.todayText)")
            .containerBackground(for: .widget) { Color.clear }
    }
}

struct FilltimeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "FilltimeWidget", provider: Provider()) { entry in
            FilltimeFamilyView(entry: entry)
        }
        .configurationDisplayName("오늘의 몰입")
        .description("오늘 채운 시간과 이번 주 누적을 보여줍니다.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular, .accessoryInline])
    }
}

@main
struct FilltimeWidgetBundle: WidgetBundle {
    var body: some Widget {
        FilltimeWidget()
        FilltimeLiveActivity()
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            FilltimeAlarmLiveActivity()
        }
        #endif
    }
}
