import SwiftUI

/// 「帮我回」结果视图：See · 读懂 TA + Cue · 3 档右对齐拟真聊天气泡。
public struct CoachResultView: View {
    public let output: CoachAnalysisResult
    public let onTestDraft: ((CoachReplyOption) -> Void)?
    public let onCopied: ((String) -> Void)?

    @State private var copiedKey: String?
    @State private var expandedReasons: Set<Int> = []
    @State private var copyBounceToken: Int = 0

    public init(
        output: CoachAnalysisResult,
        onTestDraft: ((CoachReplyOption) -> Void)? = nil,
        onCopied: ((String) -> Void)? = nil
    ) {
        self.output = output
        self.onTestDraft = onTestDraft
        self.onCopied = onCopied
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            seeSection
            HairlineDivider()
            cueSection
        }
    }

    // MARK: - See · 读懂 TA

    private var seeSection: some View {
        let analysis = output.situationAnalysis
        return VStack(alignment: .leading, spacing: 14) {
            HStack(alignment: .center, spacing: 8) {
                HStack(spacing: 5) {
                    Text("See")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(SeeCueColor.accentFg)
                    Text("·")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                    Text("读懂 TA")
                        .font(.caption.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }

                Spacer(minLength: 8)

                WarmTagPill(
                    text: analysis.emotionalTemperature,
                    systemImage: "thermometer.medium"
                )
            }

            VStack(alignment: .leading, spacing: 7) {
                Text(analysis.subtext)
                    .font(.body.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineSpacing(4)

                Text("\(Text("字面上：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(analysis.surfaceMeaning).foregroundStyle(SeeCueColor.fgMuted))")
                    .font(.subheadline)
                    .lineSpacing(3)
            }

            if !analysis.confidenceCaveat.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                HStack(alignment: .top, spacing: 6) {
                    Image(systemName: "info.circle")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.warning)
                        .padding(.top, 2)
                    Text("留意：\(analysis.confidenceCaveat)")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.warning)
                        .lineSpacing(2)
                }
            }

            if !output.antiPitfallAlerts.isEmpty {
                HStack(alignment: .top, spacing: 0) {
                    Rectangle()
                        .fill(SeeCueColor.danger)
                        .frame(width: 2.5)

                    VStack(alignment: .leading, spacing: 5) {
                        Text("这句先别这样回")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.danger)

                        ForEach(Array(output.antiPitfallAlerts.enumerated()), id: \.offset) { _, alert in
                            Text(alert)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .lineSpacing(3)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                }
                .background(SeeCueColor.dangerSoft, in: UnevenRoundedRectangle(
                    topLeadingRadius: 0,
                    bottomLeadingRadius: 0,
                    bottomTrailingRadius: 12,
                    topTrailingRadius: 12
                ))
            }
        }
    }

    // MARK: - Cue · 3 档回复气泡

    private var cueSection: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 5) {
                Text("Cue")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(SeeCueColor.accentFg)
                Text("·")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                Text("挑一句顺口的回")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .padding(.bottom, 6)

            ForEach(Array(output.options.enumerated()), id: \.offset) { idx, option in
                if idx > 0 {
                    HairlineDivider()
                        .padding(.vertical, 14)
                }
                optionBlock(idx: idx, option: option)
            }
        }
    }

    private func optionBlock(idx: Int, option: CoachReplyOption) -> some View {
        let groupKey = "coach-\(idx)"
        let isGroupCopied = copiedKey == groupKey
        let isReasonExpanded = Binding(
            get: { expandedReasons.contains(idx) },
            set: { expanded in
                withAnimation(.snappy(duration: 0.22)) {
                    if expanded {
                        expandedReasons.insert(idx)
                    } else {
                        expandedReasons.remove(idx)
                    }
                }
            }
        )

        return VStack(alignment: .leading, spacing: 11) {
            HStack(spacing: 7) {
                Circle()
                    .fill(riskColor(option.riskLevel))
                    .frame(width: 6, height: 6)

                Text(option.riskLabel.isEmpty ? option.riskLevel.displayName : option.riskLabel)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)

                Text("·")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Text(option.strategyName)
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(SeeCueColor.fg)
                    .lineLimit(1)

                Spacer(minLength: 4)

                Button {
                    copyMessages(key: groupKey, messages: option.messages)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: isGroupCopied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 11, weight: isGroupCopied ? .bold : .regular))
                            .symbolEffect(.bounce, value: copyBounceToken)
                        Text(isGroupCopied ? "已复制" : "复制")
                            .font(.caption)
                    }
                    .foregroundStyle(isGroupCopied ? SeeCueColor.success : SeeCueColor.fgMuted)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 4)
                }
                .buttonStyle(.plain)

                if let onTestDraft {
                    Button {
                        PlatformHaptics.selection()
                        onTestDraft(option)
                    } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "shield.lefthalf.filled.badge.checkmark")
                                .font(.system(size: 11))
                            Text("发前看看")
                                .font(.caption)
                        }
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                    }
                    .buttonStyle(.plain)
                }
            }

            // 右对齐拟真聊天气泡（点击整泡复制）
            VStack(alignment: .trailing, spacing: 7) {
                ForEach(Array(option.messages.enumerated()), id: \.offset) { mIdx, msg in
                    let bubbleKey = "coach-\(idx)-msg-\(mIdx)"
                    let isCopied = copiedKey == bubbleKey || isGroupCopied

                    Button {
                        copyMessages(key: bubbleKey, messages: [msg])
                    } label: {
                        HStack(alignment: .bottom, spacing: 6) {
                            Text(msg)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fg)
                                .multilineTextAlignment(.leading)
                                .lineSpacing(3)

                            if copiedKey == bubbleKey {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 11, weight: .bold))
                                    .foregroundStyle(SeeCueColor.success)
                                    .symbolEffect(.bounce, value: copyBounceToken)
                            }
                        }
                        .padding(.horizontal, 14)
                        .padding(.vertical, 10)
                        .background(
                            SeeCueColor.bubbleCueBg,
                            in: UnevenRoundedRectangle(
                                topLeadingRadius: 16,
                                bottomLeadingRadius: 16,
                                bottomTrailingRadius: 4,
                                topTrailingRadius: 16
                            )
                        )
                        .overlay(
                            UnevenRoundedRectangle(
                                topLeadingRadius: 16,
                                bottomLeadingRadius: 16,
                                bottomTrailingRadius: 4,
                                topTrailingRadius: 16
                            )
                            .strokeBorder(
                                isCopied ? SeeCueColor.successBorder : SeeCueColor.lineStrong,
                                lineWidth: 1
                            )
                        )
                    }
                    .buttonStyle(.plain)
                    .frame(maxWidth: 420, alignment: .trailing)
                    .accessibilityHint("轻点复制这句话")
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)

            DisclosureGroup("为什么这样说", isExpanded: isReasonExpanded) {
                HStack(alignment: .top, spacing: 10) {
                    Rectangle()
                        .fill(SeeCueColor.lineStrong)
                        .frame(width: 1)

                    VStack(alignment: .leading, spacing: 5) {
                        reasonRow(label: "意图", value: option.strategicIntent)
                        reasonRow(label: "语气", value: option.toneNotes)
                        reasonRow(label: "避开", value: option.pitfallCheck)
                    }
                }
                .padding(.top, 6)
            }
            .font(.caption)
            .foregroundStyle(SeeCueColor.fgSubtle)
            .tint(SeeCueColor.fgSubtle)
        }
    }

    private func reasonRow(label: String, value: String) -> some View {
        Text("\(Text("\(label)：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(value).foregroundStyle(SeeCueColor.fgMuted))")
            .font(.caption)
            .lineSpacing(3)
    }

    private func riskColor(_ level: CoachRiskLevel) -> Color {
        switch level {
        case .conservative: return SeeCueColor.success
        case .balanced: return SeeCueColor.accent
        case .bold: return SeeCueColor.warning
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
