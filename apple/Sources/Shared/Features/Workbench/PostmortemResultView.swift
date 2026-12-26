import SwiftUI

/// 「聊后复盘」结果视图：总览 + 垂直细线情绪拐点时间轴 + 一键记住经验 + 下一步建议。
public struct PostmortemResultView: View {
    public let contactId: String
    public let output: PostmortemAnalysisResult
    public let lessons: [EpisodicLessonRecord]
    public let onSaveLesson: (SuggestedLesson) async -> Void
    public let onDeleteLesson: ((String) async -> Void)?
    public let onCopied: ((String) -> Void)?

    @State private var savingKeys: Set<String> = []
    @State private var copiedKey: String?
    @State private var copyBounceToken: Int = 0

    public init(
        contactId: String,
        output: PostmortemAnalysisResult,
        lessons: [EpisodicLessonRecord],
        onSaveLesson: @escaping (SuggestedLesson) async -> Void,
        onDeleteLesson: ((String) async -> Void)? = nil,
        onCopied: ((String) -> Void)? = nil
    ) {
        self.contactId = contactId
        self.output = output
        self.lessons = lessons
        self.onSaveLesson = onSaveLesson
        self.onDeleteLesson = onDeleteLesson
        self.onCopied = onCopied
    }

    private var lessonMap: [String: EpisodicLessonRecord] {
        var map: [String: EpisodicLessonRecord] = [:]
        for lesson in lessons {
            let key = CueCopy.lessonFingerprint(polarity: lesson.polarity, rule: lesson.actionableRule)
            if map[key] == nil {
                map[key] = lesson
            }
        }
        return map
    }

    private var suggestedLessons: [SuggestedLesson] {
        output.suggestedLessons ?? []
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            overviewSection

            if !output.turningPoints.isEmpty {
                HairlineDivider()
                turningPointsSection
            }

            if !suggestedLessons.isEmpty {
                HairlineDivider()
                lessonsSection
            } else if !output.extractedTakeaways.isEmpty {
                HairlineDivider()
                takeawaysSection
            }

            HairlineDivider()
            nextStepSection
        }
    }

    // MARK: - 1. 复盘总览

    private var overviewSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("发生了什么")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSubtle)

            Text(output.overallVerdict)
                .font(.body.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)
                .lineSpacing(4)

            Text(output.moodTrajectory)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fgMuted)
                .lineSpacing(3)
        }
    }

    // MARK: - 2. 垂直细线情绪拐点时间轴

    private var turningPointsSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("聊天的转折点")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSubtle)

            VStack(alignment: .leading, spacing: 20) {
                ForEach(Array(output.turningPoints.enumerated()), id: \.offset) { idx, tp in
                    let meta = impactMeta(tp.impact)
                    HStack(alignment: .top, spacing: 14) {
                        VStack(spacing: 0) {
                            Circle()
                                .fill(meta.color)
                                .frame(width: 8, height: 8)
                                .padding(.top, 4)

                            if idx < output.turningPoints.count - 1 {
                                Rectangle()
                                    .fill(SeeCueColor.lineStrong)
                                    .frame(width: 1)
                                    .frame(maxHeight: .infinity)
                                    .padding(.top, 6)
                            }
                        }

                        VStack(alignment: .leading, spacing: 7) {
                            HStack(spacing: 6) {
                                Text(meta.label)
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fgSecondary)
                                Text("·")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                                Text(tp.speaker == .me ? "我说的" : "TA 说的")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }

                            if !tp.quote.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                                Text("“\(tp.quote)”")
                                    .font(.subheadline)
                                    .foregroundStyle(SeeCueColor.fg)
                                    .lineSpacing(3)
                            }

                            Text(tp.analysis)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineSpacing(3)

                            if let alt = tp.betterAlternative, !alt.isEmpty {
                                let copyKey = "pm-alt-\(idx)"
                                let isCopied = copiedKey == copyKey
                                VStack(alignment: .trailing, spacing: 6) {
                                    HStack {
                                        Text("换成这样说")
                                            .font(.caption)
                                            .foregroundStyle(SeeCueColor.fgSubtle)
                                        Spacer()
                                        Button {
                                            copyMessages(key: copyKey, messages: alt)
                                        } label: {
                                            HStack(spacing: 3) {
                                                Image(systemName: isCopied ? "checkmark" : "doc.on.doc")
                                                    .font(.system(size: 11, weight: isCopied ? .bold : .regular))
                                                    .symbolEffect(.bounce, value: copyBounceToken)
                                                Text(isCopied ? "已复制" : "复制")
                                                    .font(.caption)
                                            }
                                            .foregroundStyle(isCopied ? SeeCueColor.success : SeeCueColor.fgMuted)
                                        }
                                        .buttonStyle(.plain)
                                    }

                                    ForEach(Array(alt.enumerated()), id: \.offset) { lIdx, line in
                                        let lineKey = "pm-alt-\(idx)-l-\(lIdx)"
                                        Button {
                                            copyMessages(key: lineKey, messages: [line])
                                        } label: {
                                            Text(line)
                                                .font(.subheadline)
                                                .foregroundStyle(SeeCueColor.fg)
                                                .multilineTextAlignment(.leading)
                                                .lineSpacing(3)
                                                .padding(.horizontal, 12)
                                                .padding(.vertical, 8)
                                                .background(
                                                    SeeCueColor.bubbleCueBg,
                                                    in: UnevenRoundedRectangle(
                                                        topLeadingRadius: 14,
                                                        bottomLeadingRadius: 14,
                                                        bottomTrailingRadius: 4,
                                                        topTrailingRadius: 14
                                                    )
                                                )
                                                .overlay(
                                                    UnevenRoundedRectangle(
                                                        topLeadingRadius: 14,
                                                        bottomLeadingRadius: 14,
                                                        bottomTrailingRadius: 4,
                                                        topTrailingRadius: 14
                                                    )
                                                    .strokeBorder(
                                                        (copiedKey == lineKey || isCopied) ? SeeCueColor.successBorder : SeeCueColor.lineStrong,
                                                        lineWidth: 1
                                                    )
                                                )
                                        }
                                        .buttonStyle(.plain)
                                    }
                                }
                                .padding(.top, 3)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
    }

    // MARK: - 3. 建议沉淀经验

    private var lessonsSection: some View {
        let currentMap = lessonMap
        return VStack(alignment: .leading, spacing: 10) {
            Text("可以记住这几条")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSubtle)

            ForEach(Array(suggestedLessons.enumerated()), id: \.offset) { idx, item in
                let fp = CueCopy.lessonFingerprint(polarity: item.polarity, rule: item.actionableRule)
                let matched = currentMap[fp]
                let isSaving = savingKeys.contains(fp)

                if idx > 0 {
                    HairlineDivider()
                }

                HStack(alignment: .top, spacing: 10) {
                    Circle()
                        .fill(item.polarity == .positive ? SeeCueColor.success : SeeCueColor.danger)
                        .frame(width: 6, height: 6)
                        .padding(.top, 6)

                    VStack(alignment: .leading, spacing: 4) {
                        Text(item.actionableRule)
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fg)
                            .lineSpacing(3)
                        Text("\(item.triggerAction) → \(item.targetReaction)")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                            .lineLimit(2)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)

                    if let matched {
                        Menu {
                            if let onDeleteLesson {
                                Button(role: .destructive) {
                                    Task {
                                        savingKeys.insert(fp)
                                        await onDeleteLesson(matched.id)
                                        savingKeys.remove(fp)
                                    }
                                } label: {
                                    Label("撤回这条经验", systemImage: "trash")
                                }
                            }
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 11, weight: .bold))
                                Text("已记住")
                                    .font(.caption)
                            }
                            .foregroundStyle(SeeCueColor.success)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                        }
                        #if os(macOS)
                        .menuStyle(.borderlessButton)
                        #endif
                    } else {
                        Button {
                            Task {
                                savingKeys.insert(fp)
                                await onSaveLesson(item)
                                savingKeys.remove(fp)
                            }
                        } label: {
                            if isSaving {
                                ProgressView()
                                    .controlSize(.small)
                            } else {
                                Label("记住这条", systemImage: "bookmark.fill")
                                    .font(.caption.weight(.medium))
                                    .foregroundStyle(SeeCueColor.accentFg)
                                    .padding(.horizontal, 9)
                                    .padding(.vertical, 5)
                                    .background(SeeCueColor.accentSoft, in: Capsule())
                            }
                        }
                        .buttonStyle(.plain)
                        .disabled(isSaving)
                    }
                }
                .padding(.vertical, 4)
            }
        }
    }

    private var takeawaysSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("可以记住这几条")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSubtle)

            ForEach(Array(output.extractedTakeaways.enumerated()), id: \.offset) { _, line in
                HStack(alignment: .top, spacing: 8) {
                    Circle()
                        .fill(SeeCueColor.accent)
                        .frame(width: 5, height: 5)
                        .padding(.top, 6)
                    Text(line)
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fgSecondary)
                        .lineSpacing(3)
                }
            }
        }
    }

    // MARK: - 4. 下一步沟通方向

    private var nextStepSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("下次怎么聊")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSubtle)

            Text(output.nextStepAdvice)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fgSecondary)
                .lineSpacing(4)
        }
    }

    private func impactMeta(_ impact: TurningPointImpact) -> (label: String, color: Color) {
        switch impact {
        case .positive: return ("聊得顺的地方", SeeCueColor.success)
        case .negative: return ("变冷的那句", SeeCueColor.danger)
        case .missedOpportunity: return ("错过的小机会", SeeCueColor.warning)
        }
    }

    private func copyMessages(key: String, messages: [String]) {
        let joined = messages.joined(separator: "\n")
        PlatformClipboard.copyText(joined)
        PlatformHaptics.success()
        copyBounceToken += 1
        withAnimation(.snappy(duration: 0.2)) {
            copiedKey = key
        }
        onCopied?(joined)
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(1600))
            if copiedKey == key {
                withAnimation(.easeOut(duration: 0.2)) {
                    copiedKey = nil
                }
            }
        }
    }
}
