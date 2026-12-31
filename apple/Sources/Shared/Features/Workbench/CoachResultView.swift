import SwiftUI

/// 「帮我回」版本切换视图状态。
public struct CueVersionState {
    public let index: Int
    public let total: Int
    public let summary: String
    public let onPrev: () -> Void
    public let onNext: () -> Void

    public init(
        index: Int,
        total: Int,
        summary: String,
        onPrev: @escaping () -> Void,
        onNext: @escaping () -> Void
    ) {
        self.index = index
        self.total = total
        self.summary = summary
        self.onPrev = onPrev
        self.onNext = onNext
    }
}

/// 「帮我回」结果视图：See · 读懂 TA + Cue · 3 档右对齐拟真聊天气泡 + 可选版本步进器与微调条。
public struct CoachResultView: View {
    public let output: CoachAnalysisResult
    public let version: CueVersionState?
    public let isRefining: Bool
    public let onTestDraft: ((CoachReplyOption) -> Void)?
    public let onRefineFromOption: ((CoachReplyOption) -> Void)?
    public let onCopied: ((String) -> Void)?
    public let refineBar: AnyView?

    @State private var copyFeedback = CueCopyFeedback()

    public init(
        output: CoachAnalysisResult,
        version: CueVersionState? = nil,
        isRefining: Bool = false,
        onTestDraft: ((CoachReplyOption) -> Void)? = nil,
        onRefineFromOption: ((CoachReplyOption) -> Void)? = nil,
        onCopied: ((String) -> Void)? = nil,
        refineBar: AnyView? = nil
    ) {
        self.output = output
        self.version = version
        self.isRefining = isRefining
        self.onTestDraft = onTestDraft
        self.onRefineFromOption = onRefineFromOption
        self.onCopied = onCopied
        self.refineBar = refineBar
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
        let versionIndex = version?.index ?? 1
        return VStack(alignment: .leading, spacing: 6) {
            VStack(alignment: .leading, spacing: 4) {
                HStack(alignment: .center, spacing: 8) {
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

                    Spacer(minLength: 8)

                    if let version, version.total > 1 {
                        versionStepper(version)
                    }
                }

                if let version, version.total > 1 {
                    Text(version.summary)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
            }
            .padding(.bottom, 6)
            .id("__cue_section_header__")

            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(output.options.enumerated()), id: \.offset) { idx, option in
                    if idx > 0 {
                        HairlineDivider()
                            .padding(.vertical, 14)
                    }
                    CueReplyOptionBlock(
                        option: option,
                        index: idx,
                        keyPrefix: "coach-v\(versionIndex)",
                        copyFeedback: copyFeedback,
                        showsReason: true,
                        onTestDraft: onTestDraft,
                        onRefineFromOption: onRefineFromOption,
                        onCopied: onCopied
                    )
                }
            }
            .opacity(isRefining ? 0.5 : 1.0)
            .allowsHitTesting(!isRefining)
            .animation(.easeInOut(duration: 0.18), value: isRefining)

            if let refineBar {
                HairlineDivider()
                    .padding(.top, 20)
                    .padding(.bottom, 14)
                refineBar
                    .id("__cue_refine_bar__")
            }
        }
    }

    private func versionStepper(_ version: CueVersionState) -> some View {
        let canPrev = version.index > 1 && !isRefining
        let canNext = version.index < version.total && !isRefining
        return HStack(spacing: 2) {
            Button {
                PlatformHaptics.selection()
                version.onPrev()
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(canPrev ? SeeCueColor.fgSecondary : SeeCueColor.fgSubtle.opacity(0.4))
                    .frame(width: 28, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!canPrev)
            .accessibilityLabel("上一版")

            Text("\(version.index) / \(version.total)")
                .font(.caption.weight(.medium))
                .monospacedDigit()
                .contentTransition(.numericText())
                .foregroundStyle(SeeCueColor.fgMuted)
                .frame(minWidth: 34)

            Button {
                PlatformHaptics.selection()
                version.onNext()
            } label: {
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(canNext ? SeeCueColor.fgSecondary : SeeCueColor.fgSubtle.opacity(0.4))
                    .frame(width: 28, height: 28)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(!canNext)
            .accessibilityLabel("下一版")
        }
    }
}
