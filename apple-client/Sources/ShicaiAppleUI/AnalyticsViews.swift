import SwiftUI
#if canImport(Charts)
import Charts
#endif

struct AnalyticsDashboardSheet: View {
    @EnvironmentObject private var store: WorkspaceStore
    @Environment(\.dismiss) private var dismiss
    @State private var days = 90

    var body: some View {
        NavigationStack {
            TabView {
                analyticsOverview
                    .tabItem { Label("趋势", systemImage: "chart.xyaxis.line") }
                RandomFairnessView()
                    .tabItem { Label("公平性", systemImage: "scale.3d") }
            }
            .navigationTitle("分析与公平性")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("关闭") { dismiss() } }
                ToolbarItem(placement: .primaryAction) {
                    Picker("统计范围", selection: $days) {
                        Text("7 天").tag(7)
                        Text("30 天").tag(30)
                        Text("90 天").tag(90)
                        Text("365 天").tag(365)
                    }.pickerStyle(.menu)
                }
            }
        }
        .task(id: days) { await store.loadAnalytics(days: days) }
        #if os(macOS)
        .frame(minWidth: 900, minHeight: 680)
        #endif
    }

    @ViewBuilder
    private var analyticsOverview: some View {
        if let report = store.analyticsReport {
            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 170), spacing: 12)], spacing: 12) {
                        AnalyticsMetricCard(title: "素材总数", value: (report.materialGrowth.last?.total ?? 0).formatted(), detail: "本期新增 \(report.materialGrowth.reduce(0) { $0 + $1.count })")
                        AnalyticsMetricCard(title: "导入成功率", value: report.importSummary.successRate.formatted(.percent.precision(.fractionLength(1))), detail: "\(report.importSummary.sessions) 个任务")
                        AnalyticsMetricCard(title: "记忆正确率", value: report.memoryOverall.accuracy.formatted(.percent.precision(.fractionLength(1))), detail: "\(report.memoryOverall.total) 次反馈")
                        AnalyticsMetricCard(title: "生成次数", value: report.historyTrend.reduce(0) { $0 + $1.count }.formatted(), detail: "请求 \(report.historyTrend.reduce(0) { $0 + $1.totalRequested }) 项")
                    }
                    AnalyticsGrowthChart(points: report.materialGrowth)
                    AnalyticsHistoryChart(points: report.historyTrend)
                    AnalyticsMemoryChart(points: report.memoryTrend)
                    AnalyticsRankings(report: report)
                    Text("生成于 \(report.generatedAt) · 最近 \(report.rangeDays) 天")
                        .font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                }
                .padding()
                .frame(maxWidth: 1100, alignment: .topLeading)
            }
        } else {
            ProgressView("正在生成分析报告…")
        }
    }
}

private struct AnalyticsMetricCard: View {
    let title: String
    let value: String
    let detail: String

    var body: some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 7) {
                Text(title).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                Text(value).font(.title2).fontWeight(.semibold).monospacedDigit()
                Text(detail).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct AnalyticsGrowthChart: View {
    let points: [AnalyticsDailyGrowth]

    var body: some View {
        GroupBox("素材增长") {
            #if canImport(Charts)
            Chart(Array(points.suffix(60))) { point in
                BarMark(x: .value("日期", point.date), y: .value("新增", point.count))
                    .foregroundStyle(AppleSemanticColor.actionText)
            }.frame(height: 190)
            #else
            Text("当前系统不支持图表框架").foregroundStyle(AppleSemanticColor.secondaryText)
            #endif
        }
    }
}

private struct AnalyticsHistoryChart: View {
    let points: [AnalyticsHistoryTrend]

    var body: some View {
        GroupBox("生成频率") {
            #if canImport(Charts)
            Chart(Array(points.suffix(60))) { point in
                LineMark(x: .value("日期", point.date), y: .value("生成", point.count))
                    .foregroundStyle(AppleSemanticColor.actionText)
                PointMark(x: .value("日期", point.date), y: .value("生成", point.count))
                    .foregroundStyle(AppleSemanticColor.actionText)
            }.frame(height: 190)
            #else
            Text("当前系统不支持图表框架").foregroundStyle(AppleSemanticColor.secondaryText)
            #endif
        }
    }
}

private struct AnalyticsMemoryChart: View {
    let points: [AnalyticsMemoryTrend]

    var body: some View {
        GroupBox("记忆正确率") {
            #if canImport(Charts)
            Chart(Array(points.suffix(60))) { point in
                LineMark(x: .value("日期", point.date), y: .value("正确率", point.accuracy))
                    .foregroundStyle(AppleSemanticColor.success)
            }
            .chartYScale(domain: 0.0...1.0)
            .frame(height: 190)
            #else
            Text("当前系统不支持图表框架").foregroundStyle(AppleSemanticColor.secondaryText)
            #endif
        }
    }
}

private struct AnalyticsRankings: View {
    let report: AnalyticsReport

    var body: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 12)], spacing: 12) {
            rankingBox(title: "高频命中", empty: report.randomHits.isEmpty) {
                ForEach(Array(report.randomHits.prefix(8))) { item in
                    rankingRow(item.title.isEmpty ? item.valuePreview : item.title, detail: item.groupName, value: "\(item.hitCount) 次")
                }
            }
            rankingBox(title: "常用标签", empty: report.tagUsage.isEmpty) {
                ForEach(Array(report.tagUsage.prefix(8))) { tag in
                    rankingRow("#\(tag.name)", detail: "素材 \(tag.materialCount) · 语录 \(tag.quoteCount)", value: tag.totalCount.formatted())
                }
            }
            rankingBox(title: "语录点击", empty: report.quoteClicks.isEmpty) {
                ForEach(Array(report.quoteClicks.prefix(8))) { quote in
                    rankingRow(quote.valuePreview, detail: quote.groupName, value: "\(quote.clickCount) 次")
                }
            }
            rankingBox(title: "素材库表现", empty: report.libraryPerformance.isEmpty) {
                ForEach(Array(report.libraryPerformance.prefix(8))) { group in
                    rankingRow(group.name, detail: "启用 \(group.enabledCount) / \(group.itemCount) · 媒体 \(group.mediaCount)", value: group.performanceScore.formatted(.number.precision(.fractionLength(0))))
                }
            }
        }
    }

    private func rankingBox<Content: View>(title: String, empty: Bool, @ViewBuilder content: () -> Content) -> some View {
        GroupBox {
            VStack(alignment: .leading, spacing: 8) {
                if empty { Text("暂无数据").foregroundStyle(AppleSemanticColor.secondaryText) }
                else { content() }
            }.frame(maxWidth: .infinity, alignment: .leading)
        } label: { Text(title) }
    }

    private func rankingRow(_ title: String, detail: String, value: String) -> some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(title.isEmpty ? "未命名" : title).accessibleLineLimit(1)
                if !detail.isEmpty { Text(detail).font(.caption).foregroundStyle(AppleSemanticColor.secondaryText).accessibleLineLimit(1) }
            }
            Spacer()
            Text(value).monospacedDigit().foregroundStyle(AppleSemanticColor.secondaryText)
        }
    }
}

private struct RandomFairnessView: View {
    @EnvironmentObject private var store: WorkspaceStore
    @State private var currentGroupOnly = true
    @State private var search = ""
    @State private var confirmingClear = false

    private var rows: [RandomStatsRow] {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !query.isEmpty else { return store.randomStats }
        return store.randomStats.filter {
            $0.title.localizedStandardContains(query) || $0.value.localizedStandardContains(query)
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Toggle("只看当前素材库", isOn: $currentGroupOnly)
                    .disabled(store.selectedGroupID == nil)
                Spacer()
                Button("清空统计", systemImage: "trash", role: .destructive) { confirmingClear = true }
                    .disabled(store.randomStats.isEmpty)
            }.padding()
            Divider()
            if rows.isEmpty {
                VStack(spacing: 12) {
                    Image(systemName: "scale.3d").font(.largeTitle).foregroundStyle(.secondary)
                    Text(search.isEmpty ? "还没有随机统计" : "没有匹配素材").font(.headline)
                    Text("完成生成并保存历史后，会记录命中和连续未命中轮次。")
                        .foregroundStyle(AppleSemanticColor.secondaryText).multilineTextAlignment(.center)
                }.frame(maxWidth: .infinity, maxHeight: .infinity).padding()
            } else {
                List(rows) { row in
                    VStack(alignment: .leading, spacing: 6) {
                        HStack {
                            Text(row.title.isEmpty ? row.value : row.title).font(.headline).accessibleLineLimit(1)
                            Spacer()
                            Text(row.enabled ? "权重 \(row.weight.formatted())" : "已停用").foregroundStyle(AppleSemanticColor.secondaryText)
                        }
                        if !row.title.isEmpty { Text(row.value).accessibleLineLimit(2).foregroundStyle(AppleSemanticColor.secondaryText) }
                        HStack {
                            Label("命中 \(row.hitCount)", systemImage: "target")
                            Label("连续未中 \(row.missRounds)", systemImage: "clock.arrow.circlepath")
                            Spacer()
                            Text(row.lastHitAt.isEmpty ? "从未命中" : "最近 \(row.lastHitAt)")
                        }.font(.caption).foregroundStyle(AppleSemanticColor.secondaryText)
                    }.padding(.vertical, 3)
                }
            }
        }
        .appleSearchable(text: $search, prompt: "搜索公平性统计")
        .task {
            if store.selectedGroupID == nil { currentGroupOnly = false }
            await store.loadRandomStats(currentGroupOnly: currentGroupOnly)
        }
        .onChange(of: currentGroupOnly) { value in Task { await store.loadRandomStats(currentGroupOnly: value) } }
        .confirmationDialog("清空随机公平性统计？", isPresented: $confirmingClear, titleVisibility: .visible) {
            Button(currentGroupOnly ? "清空当前素材库统计" : "清空全部统计", role: .destructive) {
                Task { await store.clearRandomStats(currentGroupOnly: currentGroupOnly) }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("只会重置命中次数、未命中轮次和最近命中时间，不会删除素材或生成历史。")
        }
    }
}
