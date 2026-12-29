import SwiftUI

/// 「帮我回」结果视图：See · 读懂 TA + Cue · 3 档右对齐拟真聊天气泡。
public struct CoachResultView: View {
    public let output: CoachAnalysisResult
    public let onTestDraft: ((CoachReplyOption) -> Void)?
    public let onCopied: ((String) -> Void)?

    @State private var copyFeedback = CueCopyFeedback()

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
                CueReplyOptionBlock(
                    option: option,
                    index: idx,
                    copyFeedback: copyFeedback,
                    showsReason: true,
                    onTestDraft: onTestDraft,
                    onCopied: onCopied
                )
            }
        }
    }
}
