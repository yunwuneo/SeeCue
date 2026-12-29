import SwiftUI

#if os(iOS)
import UIKit
#endif

// MARK: - AgentCopy (User-Friendly Copy & Trace Labels)

/// 面向普通用户的通俗中文文案与处理进度映射表（严禁出现工程黑话）。
public enum AgentCopy {
    private static let labelMap: [String: (running: String, done: String)] = [
        "get_workspace_overview": ("正在看看整体情况", "已看过整体情况"),
        "get_system_status": ("正在检查 AI 连接", "已检查 AI 连接"),
        "list_contacts": ("正在翻常聊的人", "已看过常聊的人"),
        "get_contact_detail": ("正在翻阅 TA 的档案", "已读取联系人档案"),
        "search_contact_memory": ("正在翻过去记住的事", "已翻过记住的事"),
        "get_self_profile": ("正在看看你的说话风格", "已看过你的说话风格"),
        "inspect_attached_images": ("正在看你发的截图", "已看完截图"),
        "run_reply_coach": ("正在想怎么回", "已生成回复建议"),
        "run_draft_sandbox": ("正在帮你发前看看", "已看完这句的反应"),
        "run_chat_postmortem": ("正在复盘这段聊天", "已整理好复盘"),
        "archive_and_extract_chat": ("正在存下这段聊天", "已存好聊天并记下要点"),
        "cold_start_contact_from_input": ("正在帮 TA 建档", "已建好 TA 的档案"),
        "inspect_social_url": ("正在识别主页链接", "已识别主页链接"),
        "start_social_collect": ("正在准备读主页", "已准备好读主页"),
        "get_social_collect_status": ("正在看看读主页进度", "已查看读主页进度"),
        "analyze_social_snapshot": ("正在分析主页内容", "已整理出主页印象"),
        "create_contact": ("正在记下新联系人", "已新建联系人"),
        "update_contact": ("正在更新联系人信息", "已更新联系人信息"),
        "request_delete_contact": ("正在统计会删掉哪些记录", "已准备好删除确认"),
        "add_contact_trait": ("正在记下一条印象", "已记下新印象"),
        "update_contact_trait": ("正在更新这条印象", "已更新印象"),
        "delete_contact_trait": ("正在移除这条印象", "已移除印象"),
        "resolve_profile_proposal": ("正在处理印象变化", "已处理印象变化"),
        "add_memory_fact": ("正在记下这件事", "已记下这件事"),
        "delete_memory_fact": ("正在删掉这条记忆", "已删掉记忆"),
        "add_episodic_lesson": ("正在记下这条经验", "已记下经验"),
        "delete_episodic_lesson": ("正在撤回这条经验", "已撤回经验"),
        "record_simulation_feedback": ("正在记下这次反馈", "已记下反馈"),
        "update_self_profile": ("正在更新你的说话风格", "已更新你的说话风格"),
        "add_style_sample": ("正在记下你的原话", "已记下你的原话"),
        "delete_style_sample": ("正在删掉这条原话", "已删掉原话"),
        "distill_self_style_from_chats": ("正在从聊天里学你的口吻", "已准备好风格更新，等你确认"),
        "update_app_preferences": ("正在调整外观设置", "已调整设置"),
    ]

    public static func runningLabel(for toolName: String, fallback: String? = nil) -> String {
        if let mapped = labelMap[toolName] {
            return mapped.running
        }
        if let fallback, !fallback.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return fallback
        }
        return "正在处理…"
    }

    public static func doneLabel(for toolName: String, fallback: String? = nil) -> String {
        if let mapped = labelMap[toolName] {
            return mapped.done
        }
        if let fallback, !fallback.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return fallback
        }
        return "已处理"
    }

    public static func formatDuration(ms: Int?) -> String? {
        guard let ms, ms >= 0 else { return nil }
        if ms < 1000 { return "<1 秒" }
        let seconds = Int((Double(ms) / 1000.0).rounded())
        return "\(max(1, seconds)) 秒"
    }

    public static func formatRelativeTime(_ unixMs: Int64) -> String {
        let date = unixMs.unixMillisecondsDate
        let now = Date()
        let diff = now.timeIntervalSince(date)
        if diff < 60 {
            return "刚刚"
        }
        if diff < 3600 {
            let mins = max(1, Int(diff / 60))
            return "\(mins) 分钟前"
        }
        let calendar = Calendar.current
        if calendar.isDateInToday(date) {
            let formatter = DateFormatter()
            formatter.dateFormat = "HH:mm"
            return formatter.string(from: date)
        }
        if calendar.isDateInYesterday(date) {
            return "昨天"
        }
        let formatter = DateFormatter()
        formatter.dateFormat = "MM-dd"
        return formatter.string(from: date)
    }

    public static func sectionSummary(for options: SocialCollectOptions) -> String {
        var names: [String] = []
        if options.includePosts { names.append("动态") }
        if options.includeRecommends { names.append("推荐") }
        if options.includeLikes { names.append("点赞") }
        if options.includeFavorites { names.append("收藏") }
        if names.isEmpty { names.append("动态") }
        return "会读：\(names.joined(separator: " · "))，每项最多 \(options.maxItemsPerSection) 条"
    }

    public static func sectionLabel(for keyRaw: String) -> String {
        switch keyRaw {
        case SocialSectionKey.posts.rawValue: return "动态"
        case SocialSectionKey.recommends.rawValue: return "推荐"
        case SocialSectionKey.likes.rawValue: return "点赞"
        case SocialSectionKey.favorites.rawValue: return "收藏"
        default: return keyRaw
        }
    }
}

// MARK: - ToolTraceView

/// 处理进度展示：运行中为黑猫思考态单行；完成后默认折叠为摘要胶囊，点击展开垂直时间线。
public struct AgentToolTraceView: View {
    public let traces: [AgentToolTraceItem]
    public let isRunning: Bool
    public let liveStatusLabel: String?
    public let liveStatusStep: Int

    @State private var isExpanded = false
    @State private var lastAnnouncedAt: Date = .distantPast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
        traces: [AgentToolTraceItem],
        isRunning: Bool,
        liveStatusLabel: String? = nil,
        liveStatusStep: Int = 0
    ) {
        self.traces = traces
        self.isRunning = isRunning
        self.liveStatusLabel = liveStatusLabel
        self.liveStatusStep = liveStatusStep
    }

    private var currentRunningTrace: AgentToolTraceItem? {
        traces.last(where: { $0.status == .running })
    }

    private var failedCount: Int {
        traces.filter { $0.status == .error }.count
    }

    private var summaryText: String {
        if failedCount > 0 {
            return "有 \(failedCount) 步没成功"
        }
        var seen = Set<String>()
        var labels: [String] = []
        for trace in traces where trace.status == .ok {
            let label = AgentCopy.doneLabel(for: trace.toolName, fallback: trace.doneLabel)
            if seen.insert(label).inserted {
                labels.append(label)
                if labels.count >= 2 { break }
            }
        }
        if labels.isEmpty {
            return "已处理"
        }
        return labels.joined(separator: " · ")
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if isRunning {
                liveRow
            } else if !traces.isEmpty {
                summaryCapsule
                if isExpanded {
                    timelineList
                        .transition(SeeCueMotion.swapTransition(reduceMotion))
                }
            }
        }
        .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: isExpanded)
        .onChange(of: liveStatusLabel) { _, newLabel in
            guard isRunning, let newLabel, !newLabel.isEmpty else { return }
            let now = Date()
            if now.timeIntervalSince(lastAnnouncedAt) >= 2.0 {
                lastAnnouncedAt = now
                AccessibilityNotification.Announcement(newLabel).post()
            }
        }
    }

    private var liveRow: some View {
        let labelText = currentRunningTrace.map {
            AgentCopy.runningLabel(for: $0.toolName, fallback: $0.displayLabel)
        } ?? liveStatusLabel ?? "正在处理…"
        let step = max(liveStatusStep, currentRunningTrace?.step ?? 0)

        return HStack(spacing: SeeCueSpace.sm) {
            SeeCueCatHeadView(mood: .thinking, size: 18)

            Text(labelText)
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)
                .lineLimit(1)
                .contentTransition(.opacity)
                .id(labelText)

            Spacer(minLength: 8)

            if step > 1 {
                Text("第 \(step) 步")
                    .font(.caption2.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
        }
        .frame(height: 28)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }

    private var summaryCapsule: some View {
        Button {
            PlatformHaptics.selection()
            isExpanded.toggle()
        } label: {
            HStack(spacing: 6) {
                Image(systemName: failedCount > 0 ? "exclamationmark.circle" : "checkmark")
                    .font(.system(size: 11, weight: .medium))
                    .foregroundStyle(failedCount > 0 ? SeeCueColor.warning : SeeCueColor.success)

                Text(summaryText)
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .lineLimit(1)

                Text("·")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Text("\(traces.count) 步")
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Image(systemName: "chevron.right")
                    .font(.system(size: 9, weight: .semibold))
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .rotationEffect(.degrees(isExpanded ? 90 : 0))
            }
            .padding(.horizontal, 10)
            .frame(height: 26)
            .background(SeeCueColor.surface, in: Capsule())
            .overlay(Capsule().strokeBorder(SeeCueColor.line, lineWidth: 1))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(isExpanded ? "收起处理步骤" : "展开处理步骤，共 \(traces.count) 步")
    }

    private var timelineList: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(traces) { trace in
                HStack(alignment: .top, spacing: 10) {
                    statusIcon(trace.status)
                        .frame(width: 14, height: 14)
                        .padding(.top, 2)

                    VStack(alignment: .leading, spacing: 2) {
                        HStack(alignment: .firstTextBaseline, spacing: 8) {
                            Text(trace.status == .running
                                 ? AgentCopy.runningLabel(for: trace.toolName, fallback: trace.displayLabel)
                                 : AgentCopy.doneLabel(for: trace.toolName, fallback: trace.doneLabel))
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .lineLimit(1)

                            Spacer(minLength: 8)

                            if let dur = AgentCopy.formatDuration(ms: trace.durationMs) {
                                Text(dur)
                                    .font(.caption2.monospacedDigit())
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }
                        }

                        if let detail = trace.detail, !detail.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            Text(detail)
                                .font(.caption)
                                .foregroundStyle(trace.status == .error ? SeeCueColor.danger : SeeCueColor.fgSubtle)
                                .lineLimit(2)
                        }
                    }
                }
            }
        }
        .padding(.leading, 7)
        .background(alignment: .leading) {
            if traces.count > 1 {
                Rectangle()
                    .fill(SeeCueColor.line)
                    .frame(width: 1)
                    .padding(.leading, 13.5)
                    .padding(.vertical, 6)
            }
        }
    }

    @ViewBuilder
    private func statusIcon(_ status: AgentToolTraceStatus) -> some View {
        switch status {
        case .ok:
            Image(systemName: "checkmark.circle")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(SeeCueColor.success)
        case .error:
            Image(systemName: "xmark.circle")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(SeeCueColor.danger)
        case .running:
            ProgressView()
                .controlSize(.mini)
        }
    }
}
