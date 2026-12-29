import SwiftUI

/// 「发前看看」结果视图：风险体检 + 加分/别扭对比 + 3 种左对齐对方反应气泡 + 右对齐更顺口改法。
public struct SandboxResultView: View {
    public let output: SandboxAnalysisResult
    public let onRetestRewrite: (([String]) -> Void)?
    public let onCopied: ((String) -> Void)?

    @State private var copyFeedback = CueCopyFeedback()

    public init(
        output: SandboxAnalysisResult,
        onRetestRewrite: (([String]) -> Void)? = nil,
        onCopied: ((String) -> Void)? = nil
    ) {
        self.output = output
        self.onRetestRewrite = onRetestRewrite
        self.onCopied = onCopied
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            diagnosisSection
            HairlineDivider()
            branchesSection

            if let saferRewrite = output.saferRewrite, !saferRewrite.isEmpty {
                HairlineDivider()
                rewriteSection(saferRewrite)
            }
        }
    }

    // MARK: - 1. 发前体检

    private var diagnosisSection: some View {
        let diagnosis = output.draftDiagnosis

        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Text("发前看一眼")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer(minLength: 8)

                if diagnosis.overallRisk == .high {
                    SeeCueCatHeadView(mood: .alert, size: 24)
                }

                CueSandboxRiskPill(risk: diagnosis.overallRisk)
            }

            Text("\(Text("听起来：").foregroundStyle(SeeCueColor.fgSubtle))\(Text(diagnosis.oocCheck).foregroundStyle(SeeCueColor.fg))")
                .font(.subheadline)
                .lineSpacing(3)

            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 18) {
                    bulletColumn(
                        title: "加分的地方",
                        items: diagnosis.strengths,
                        emptyText: "暂时没看到特别突出的亮点",
                        dotColor: SeeCueColor.success
                    )
                    HairlineDivider(axis: .vertical)
                        .frame(minHeight: 42)
                    bulletColumn(
                        title: "可能会别扭",
                        items: diagnosis.risks,
                        emptyText: "暂未发现明显踩雷点",
                        dotColor: SeeCueColor.danger
                    )
                }

                VStack(alignment: .leading, spacing: 14) {
                    bulletColumn(
                        title: "加分的地方",
                        items: diagnosis.strengths,
                        emptyText: "暂时没看到特别突出的亮点",
                        dotColor: SeeCueColor.success
                    )
                    bulletColumn(
                        title: "可能会别扭",
                        items: diagnosis.risks,
                        emptyText: "暂未发现明显踩雷点",
                        dotColor: SeeCueColor.danger
                    )
                }
            }
        }
    }

    private func bulletColumn(title: String, items: [String], emptyText: String, dotColor: Color) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(title)
                .font(.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)

            if items.isEmpty {
                Text(emptyText)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            } else {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .top, spacing: 7) {
                        Circle()
                            .fill(dotColor)
                            .frame(width: 5, height: 5)
                            .padding(.top, 6)
                        Text(item)
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fgSecondary)
                            .lineSpacing(3)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: - 2. 3 种左对齐对方反应气泡

    private var branchesSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("TA 可能会这样回")
                .font(.caption.weight(.medium))
                .foregroundStyle(SeeCueColor.fgSubtle)

            ForEach(Array(output.branches.enumerated()), id: \.offset) { idx, branch in
                if idx > 0 {
                    HairlineDivider()
                }
                VStack(alignment: .leading, spacing: 10) {
                    HStack(alignment: .firstTextBaseline) {
                        Text(branch.moodLabel)
                            .font(.subheadline.weight(.medium))
                            .foregroundStyle(SeeCueColor.fg)
                        Spacer(minLength: 8)
                        Text("可能性 \(branch.probability)")
                            .font(.caption)
                            .monospacedDigit()
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }

                    VStack(alignment: .leading, spacing: 6) {
                        ForEach(Array(branch.likelyReplies.enumerated()), id: \.offset) { _, reply in
                            CueOtherBubble(text: reply)
                        }
                    }

                    VStack(alignment: .leading, spacing: 4) {
                        detailRow(prefix: "心里可能在想：", text: branch.innerThought, color: SeeCueColor.fgSecondary)
                        if !branch.riskWarning.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            detailRow(prefix: "留意：", text: branch.riskWarning, color: SeeCueColor.warning)
                        }
                        if !branch.followUpTip.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                            detailRow(prefix: "怎么接下去：", text: branch.followUpTip, color: SeeCueColor.fgSecondary)
                        }
                    }
                }
            }
        }
    }

    private func detailRow(prefix: String, text: String, color: Color) -> some View {
        Text("\(Text(prefix).foregroundStyle(SeeCueColor.fgSubtle))\(Text(text).foregroundStyle(color))")
            .font(.caption)
            .lineSpacing(3)
    }

    // MARK: - 3. 右对齐更顺口改法

    private func rewriteSection(_ lines: [String]) -> some View {
        let isAllCopied = copyFeedback.isCopied("sandbox-safer")
        return VStack(alignment: .leading, spacing: 11) {
            HStack(spacing: 8) {
                Text("更顺口的改法")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer(minLength: 8)

                CueCopyChip(
                    isCopied: isAllCopied,
                    bounceToken: copyFeedback.bounceToken
                ) {
                    copyFeedback.copy(key: "sandbox-safer", messages: lines, onCopied: onCopied)
                }

                if let onRetestRewrite {
                    Button {
                        PlatformHaptics.selection()
                        onRetestRewrite(lines)
                    } label: {
                        HStack(spacing: 3) {
                            Image(systemName: "arrow.counterclockwise")
                                .font(.system(size: 11))
                            Text("用这版再看看")
                                .font(.caption)
                        }
                        .foregroundStyle(SeeCueColor.fgMuted)
                    }
                    .buttonStyle(.plain)
                }
            }

            VStack(alignment: .trailing, spacing: 7) {
                ForEach(Array(lines.enumerated()), id: \.offset) { idx, line in
                    let key = "sandbox-safer-\(idx)"
                    let isExact = copyFeedback.isCopied(key)
                    let isCopied = isExact || isAllCopied

                    CueReplyBubble(
                        text: line,
                        isCopied: isCopied,
                        showsTrailingCheckmark: isExact,
                        bounceToken: copyFeedback.bounceToken
                    ) {
                        copyFeedback.copy(key: key, messages: [line], onCopied: onCopied)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
    }
}
