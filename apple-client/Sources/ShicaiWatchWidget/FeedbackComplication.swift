import AppIntents
import ShicaiFeedbackWatchCore
import SwiftUI
import WidgetKit

struct FeedbackEntry: TimelineEntry {
    let date: Date
    let projection: FeedbackWatchProjection
}

struct FeedbackProvider: TimelineProvider {
    func placeholder(in context: Context) -> FeedbackEntry {
        FeedbackEntry(date: Date(), projection: FeedbackWatchProjection(pendingCount: 2))
    }

    func getSnapshot(in context: Context, completion: @escaping (FeedbackEntry) -> Void) {
        completion(FeedbackEntry(date: Date(), projection: FeedbackWatchStorage.projection()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FeedbackEntry>) -> Void) {
        let entry = FeedbackEntry(date: Date(), projection: FeedbackWatchStorage.projection())
        completion(Timeline(entries: [entry], policy: .after(Date().addingTimeInterval(30 * 60))))
    }
}

struct FeedbackComplicationView: View {
    @Environment(\.widgetFamily) private var family
    let entry: FeedbackEntry

    var body: some View {
        switch family {
        case .accessoryCircular:
            if entry.projection.primaryPrompt == nil {
                Button(intent: CaptureCurrentFeedbackSignalIntent(signal: .deviation)) {
                    circularContent
                }
                .buttonStyle(.plain)
                .accessibilityLabel("捕捉一个偏差信号")
            } else {
                circularContent
            }
        case .accessoryRectangular:
            if entry.projection.primaryPrompt == nil {
                Button(intent: CaptureCurrentFeedbackSignalIntent(signal: .deviation)) {
                    rectangularContent
                }
                .buttonStyle(.plain)
            } else {
                rectangularContent
            }
        default:
            Text(entry.projection.dueCount > 0 ? "待验证 \(entry.projection.dueCount)" : "现在无需处理")
        }
    }

    private var circularContent: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Image(systemName: entry.projection.primaryPrompt == nil ? "waveform.path.ecg" : "checkmark.circle")
                Text("\(entry.projection.dueCount)").font(.caption2.bold()).monospacedDigit()
            }
        }
    }

    private var rectangularContent: some View {
        VStack(alignment: .leading, spacing: 2) {
            Label("反馈", systemImage: "scope").font(.headline)
            Text(entry.projection.primaryPrompt?.title ?? "现在无需处理").font(.caption).lineLimit(2)
        }
    }
}

@main
struct FeedbackComplication: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "shicai.feedback.complication", provider: FeedbackProvider()) { entry in
            FeedbackComplicationView(entry: entry)
                .widgetURL(URL(string: "shicai://feedback"))
                .containerBackground(.fill.tertiary, for: .widget)
        }
        .configurationDisplayName("反馈训练")
        .description("捕捉反馈信号并查看待验证数量。")
        .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}
