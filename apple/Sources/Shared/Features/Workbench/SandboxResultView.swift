import SwiftUI

/// 「发前看看」结果视图：风险体检 + 加分/别扭对比 + 3 种左对齐对方反应气泡 + 右对齐更顺口改法。
public struct SandboxResultView: View {
    public let output: SandboxAnalysisResult
    public let onRetestRewrite: (([String]) -> Void)?
    public let onCopied: ((String) -> Void)?

    @State private var copiedKey: String?
    @State private var copyBounceToken: Int = 0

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
        let riskTone: ToastTone = switch diagnosis.overallRisk {
        case .low: .success
        case .medium: .warning
        case .high: .error
        }
        let riskLabel: String = switch diagnosis.overallRisk {
        case .low: "比较稳妥"
        case .medium: "稍微留意"
        case .high: "容易踩雷"
        }

        return VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 8) {
                Text("发前看一眼")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer(minLength: 8)

                if diagnosis.overallRisk == .high {
                    SeeCueCatHeadView(mood: .alert, size: 24)
                }

                WarmTagPill(text: riskLabel, tone: riskTone)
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
                            Text(reply)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .lineSpacing(3)
                                .padding(.horizontal, 13)
                                .padding(.vertical, 9)
                                .background(
                                    SeeCueColor.bubbleOtherBg,
                                    in: UnevenRoundedRectangle(
                                        topLeadingRadius: 16,
                                        bottomLeadingRadius: 4,
                                        bottomTrailingRadius: 16,
                                        topTrailingRadius: 16
                                    )
                                )
                                .overlay(
                                    UnevenRoundedRectangle(
                                        topLeadingRadius: 16,
                                        bottomLeadingRadius: 4,
                                        bottomTrailingRadius: 16,
                                        topTrailingRadius: 16
                                    )
                                    .strokeBorder(SeeCueColor.line, lineWidth: 1)
                                )
                                .frame(maxWidth: 420, alignment: .leading)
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
        let isAllCopied = copiedKey == "sandbox-safer"
        return VStack(alignment: .leading, spacing: 11) {
            HStack(spacing: 8) {
                Text("更顺口的改法")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer(minLength: 8)

                Button {
                    copyMessages(key: "sandbox-safer", messages: lines)
                } label: {
                    HStack(spacing: 4) {
                        Image(systemName: isAllCopied ? "checkmark" : "doc.on.doc")
                            .font(.system(size: 11, weight: isAllCopied ? .bold : .regular))
                            .symbolEffect(.bounce, value: copyBounceToken)
                        Text(isAllCopied ? "已复制" : "复制")
                            .font(.caption)
                    }
                    .foregroundStyle(isAllCopied ? SeeCueColor.success : SeeCueColor.fgMuted)
                }
                .buttonStyle(.plain)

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
                    let isCopied = copiedKey == key || isAllCopied

                    Button {
                        copyMessages(key: key, messages: [line])
                    } label: {
                        HStack(alignment: .bottom, spacing: 6) {
                            Text(line)
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fg)
                                .multilineTextAlignment(.leading)
                                .lineSpacing(3)

                            if copiedKey == key {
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
                }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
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
