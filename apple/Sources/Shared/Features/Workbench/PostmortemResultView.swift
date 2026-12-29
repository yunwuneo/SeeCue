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
    @State private var copyFeedback = CueCopyFeedback()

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
                                let isCopied = copyFeedback.isCopied(copyKey)
                                VStack(alignment: .trailing, spacing: 6) {
                                    HStack {
                                        Text("换成这样说")
                                            .font(.caption)
                                            .foregroundStyle(SeeCueColor.fgSubtle)
                                        Spacer()
                                        CueCopyChip(
                                            isCopied: isCopied,
                                            bounceToken: copyFeedback.bounceToken,
                                            iconTextSpacing: 3
                                        ) {
                                            copyFeedback.copy(key: copyKey, messages: alt, onCopied: onCopied)
                                        }
                                    }

                                    ForEach(Array(alt.enumerated()), id: \.offset) { lIdx, line in
                                        let lineKey = "pm-alt-\(idx)-l-\(lIdx)"
                                        CueReplyBubble(
                                            text: line,
                                            isCopied: copyFeedback.isCopied(lineKey) || isCopied,
                                            cornerRadius: 14,
                                            horizontalPadding: 12,
                                            verticalPadding: 8,
                                            maxWidth: nil
                                        ) {
                                            copyFeedback.copy(key: lineKey, messages: [line], onCopied: onCopied)
                                        }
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

                CueLessonRow(
                    item: item,
                    matched: matched,
                    isSaving: isSaving,
                    onSave: {
                        Task {
                            savingKeys.insert(fp)
                            await onSaveLesson(item)
                            savingKeys.remove(fp)
                        }
                    },
                    onDelete: onDeleteLesson.map { handler in
                        { lessonId in
                            Task {
                                savingKeys.insert(fp)
                                await handler(lessonId)
                                savingKeys.remove(fp)
                            }
                        }
                    }
                )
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
}
