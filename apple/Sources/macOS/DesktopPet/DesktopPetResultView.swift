import SwiftUI

struct DesktopPetResultView: View {
    let result: PetAnalysisResult

    @State private var coachLevel: CoachRiskLevel = .balanced

    var body: some View {
        VStack(alignment: .leading, spacing: SeeCueSpace.md) {
            switch result.output {
            case .coach(let output):
                coach(output)
            case .sandbox(let output):
                sandbox(output)
            case .postmortem(let output):
                postmortem(output)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: - 1. Coach (帮我回)

    private func coach(_ output: CoachAnalysisResult) -> some View {
        let summary = output.situationAnalysis
        let alerts = Array(output.antiPitfallAlerts.filter { !$0.isEmpty }.prefix(2))
        let levels: [CoachRiskLevel] = [.conservative, .balanced, .bold].filter { level in
            output.options.contains { $0.riskLevel == level }
        }
        let visibleLevel = levels.contains(coachLevel) ? coachLevel : levels.first

        return VStack(alignment: .leading, spacing: SeeCueSpace.md) {
            PetExpandableSummary(text: summary.subtext.isEmpty ? summary.surfaceMeaning : summary.subtext)

            if !alerts.isEmpty {
                VStack(alignment: .leading, spacing: 5) {
                    ForEach(Array(alerts.enumerated()), id: \.offset) { _, alert in
                        HStack(alignment: .top, spacing: 6) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(.system(size: 10.5))
                                .foregroundStyle(SeeCueColor.warning)
                                .padding(.top, 2)
                            Text(alert)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.fgSecondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 8)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(SeeCueColor.warningSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
            }

            if let visibleLevel, let option = output.options.first(where: { $0.riskLevel == visibleLevel }) {
                PetWarmSegmentedBar(levels: levels, selection: Binding(get: { visibleLevel }, set: { coachLevel = $0 }))

                coachReplies(option)
                    .id(visibleLevel)
            }
        }
    }

    private func coachReplies(_ option: CoachReplyOption) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            replyBubbles(option.messages)
            if !option.toneNotes.isEmpty || option.messages.count > 1 {
                HStack(alignment: .firstTextBaseline, spacing: SeeCueSpace.md) {
                    Text(option.toneNotes)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if option.messages.count > 1 {
                        PetCopyButton(messages: option.messages) { copied, _ in
                            HStack(spacing: 4) {
                                Image(systemName: copied ? "checkmark" : "doc.on.doc")
                                    .font(.system(size: 10, weight: .semibold))
                                Text(copied ? "已复制" : "复制整组")
                                    .font(.caption.weight(.medium))
                            }
                            .foregroundStyle(copied ? SeeCueColor.success : SeeCueColor.fgMuted)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(copied ? SeeCueColor.successSoft : SeeCueColor.surface, in: Capsule())
                        }
                    }
                }
            }
        }
    }

    // MARK: - 2. Sandbox (发前看看)

    private func sandbox(_ output: SandboxAnalysisResult) -> some View {
        let diagnosis = output.draftDiagnosis
        let rewrites = output.saferRewrite.flatMap { $0.isEmpty ? nil : $0 }
            ?? output.rewrites?.first(where: { !$0.messages.isEmpty })?.messages ?? []

        return VStack(alignment: .leading, spacing: SeeCueSpace.md) {
            HStack(spacing: 8) {
                CueSandboxRiskPill(risk: diagnosis.overallRisk)
                Spacer(minLength: 0)
            }
            resultText(diagnosis.oocCheck)

            if let draft = result.detectedDraft, !draft.isEmpty {
                Text("识别到的草稿：“\(draft)”")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 9, style: .continuous))
                    .lineLimit(3)
            }

            if let risk = diagnosis.risks.first(where: { !$0.isEmpty && $0 != diagnosis.oocCheck }) {
                VStack(alignment: .leading, spacing: SeeCueSpace.xxs) {
                    sectionLabel("最需留意的一点")
                    resultText(risk, secondary: true)
                }
            }

            if !rewrites.isEmpty {
                VStack(alignment: .leading, spacing: SeeCueSpace.xs) {
                    sectionLabel("更顺口的说法")
                    replyBubbles(rewrites)
                }
            }

            if !output.branches.isEmpty {
                DisclosureGroup("看看 TA 可能怎么回") {
                    VStack(alignment: .leading, spacing: SeeCueSpace.md) {
                        ForEach(Array(output.branches.enumerated()), id: \.offset) { _, branch in
                            VStack(alignment: .leading, spacing: SeeCueSpace.xxs) {
                                sectionLabel(branch.moodLabel)
                                ForEach(Array(branch.likelyReplies.enumerated()), id: \.offset) { _, reply in
                                    CueOtherBubble(text: reply, maxWidth: .infinity)
                                }
                            }
                        }
                    }
                    .padding(.top, SeeCueSpace.sm)
                }
                .font(.system(size: 13, weight: .medium))
                .tint(SeeCueColor.fgMuted)
            }
        }
    }

    // MARK: - 3. Postmortem (事后复盘)

    private func postmortem(_ output: PostmortemAnalysisResult) -> some View {
        VStack(alignment: .leading, spacing: SeeCueSpace.md) {
            VStack(alignment: .leading, spacing: SeeCueSpace.xxs) {
                resultText(output.overallVerdict)
                if !output.moodTrajectory.isEmpty {
                    resultText(output.moodTrajectory, secondary: true)
                }
            }

            if let first = output.turningPoints.first {
                HairlineDivider()
                VStack(alignment: .leading, spacing: SeeCueSpace.xs) {
                    sectionLabel("关键转折")
                    turningPoint(first)
                }
            }

            if !output.nextStepAdvice.isEmpty {
                VStack(alignment: .leading, spacing: SeeCueSpace.xxs) {
                    sectionLabel("下次怎么聊")
                    resultText(output.nextStepAdvice, secondary: true)
                }
            }

            let more = output.turningPoints.dropFirst()
            if !more.isEmpty {
                DisclosureGroup {
                    VStack(alignment: .leading, spacing: SeeCueSpace.sm) {
                        ForEach(Array(more.enumerated()), id: \.offset) { _, point in
                            HairlineDivider()
                            turningPoint(point)
                        }
                    }
                    .padding(.top, SeeCueSpace.sm)
                } label: {
                    Text("更多转折（\(more.count)）").monospacedDigit()
                }
                .font(.system(size: 13, weight: .medium))
                .tint(SeeCueColor.fgMuted)
            }
        }
    }

    private func turningPoint(_ point: TurningPoint) -> some View {
        let speaker: String = switch point.speaker {
        case .me: "我说的"
        case .target: "TA 说的"
        case .system: "系统消息"
        }

        return VStack(alignment: .leading, spacing: SeeCueSpace.xs) {
            WarmTagPill(text: speaker)
            resultText("“\(point.quote)”")
            resultText(point.analysis, secondary: true)
            if let alternative = point.betterAlternative, !alternative.isEmpty {
                sectionLabel("可以这样回")
                replyBubbles(alternative)
            }
        }
    }

    private func sectionLabel(_ text: String) -> some View {
        Text(text)
            .font(.caption.weight(.semibold))
            .foregroundStyle(SeeCueColor.fgMuted)
    }

    private func resultText(_ text: String, secondary: Bool = false) -> some View {
        Text(text)
            .font(.system(size: 13))
            .foregroundStyle(secondary ? SeeCueColor.fgSecondary : SeeCueColor.fg)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func replyBubbles(_ messages: [String]) -> some View {
        VStack(alignment: .trailing, spacing: 6) {
            ForEach(Array(messages.enumerated()), id: \.offset) { _, message in
                PetReplyBubble(message: message)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
    }
}

// MARK: - Warm Custom Segmented Control (稳妥 / 自然 / 推进)

private struct PetWarmSegmentedBar: View {
    let levels: [CoachRiskLevel]
    @Binding var selection: CoachRiskLevel

    var body: some View {
        HStack(spacing: 3) {
            ForEach(levels, id: \.self) { level in
                let active = selection == level
                Button {
                    selection = level
                } label: {
                    Text(level.displayName)
                        .font(.system(size: 12, weight: active ? .semibold : .medium))
                        .foregroundStyle(active ? SeeCueColor.fg : SeeCueColor.fgMuted)
                        .frame(maxWidth: .infinity)
                        .frame(height: 28)
                        .background(
                            active ? SeeCueColor.elevated : .clear,
                            in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                        )
                        .shadow(color: active ? Color.black.opacity(0.06) : .clear, radius: 2, y: 1)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(3)
        .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 10, style: .continuous)
                .strokeBorder(SeeCueColor.line, lineWidth: 0.75)
        }
    }
}

// MARK: - Expandable Summary & Copyable Reply Bubble

private struct PetExpandableSummary: View {
    let text: String

    @State private var isExpanded = false
    @State private var collapsedHeight: CGFloat = 0
    @State private var fullHeight: CGFloat = 0

    var body: some View {
        VStack(alignment: .leading, spacing: SeeCueSpace.xxs) {
            summary
                .lineLimit(isExpanded ? nil : 2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(alignment: .topLeading) {
                    summary
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { collapsedHeight = $0 }
                        .hidden()
                }
                .background(alignment: .topLeading) {
                    summary
                        .fixedSize(horizontal: false, vertical: true)
                        .onGeometryChange(for: CGFloat.self, of: { $0.size.height }) { fullHeight = $0 }
                        .hidden()
                }
            if fullHeight > collapsedHeight + 0.5 {
                Button(isExpanded ? "收起" : "展开") { isExpanded.toggle() }
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.accentFg)
                    .buttonStyle(.plain)
            }
        }
    }

    private var summary: some View {
        Text(text).font(.system(size: 13))
    }
}

private struct PetReplyBubble: View {
    let message: String

    var body: some View {
        let shape = UnevenRoundedRectangle(
            topLeadingRadius: 14,
            bottomLeadingRadius: 14,
            bottomTrailingRadius: 4,
            topTrailingRadius: 14,
            style: .continuous
        )
        PetCopyButton(messages: [message]) { copied, hovered in
            HStack(alignment: .bottom, spacing: SeeCueSpace.sm) {
                Text(message)
                    .font(.system(size: 13.5))
                    .foregroundStyle(SeeCueColor.fg)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)

                Group {
                    if copied {
                        HStack(spacing: 3) {
                            Image(systemName: "checkmark")
                                .font(.system(size: 9.5, weight: .bold))
                            Text("已复制")
                                .font(.system(size: 10.5, weight: .semibold))
                        }
                        .foregroundStyle(SeeCueColor.success)
                        .padding(.horizontal, 7)
                        .padding(.vertical, 3)
                        .background(SeeCueColor.successSoft, in: Capsule())
                    } else {
                        Image(systemName: "doc.on.doc")
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .opacity(hovered ? 1 : 0.35)
                    }
                }
                .accessibilityHidden(true)
            }
            .padding(.horizontal, 13)
            .padding(.vertical, 9)
            .background(SeeCueColor.bubbleCueBg, in: shape)
            .overlay {
                shape.strokeBorder(
                    copied ? SeeCueColor.successBorder : (hovered ? SeeCueColor.accentBorder : SeeCueColor.lineStrong),
                    lineWidth: 1
                )
            }
            .shadow(color: Color.black.opacity(hovered ? 0.06 : 0.03), radius: 4, y: 1)
            .contentShape(shape)
        }
        .accessibilityHint("点击复制这句话")
    }
}

private struct PetCopyButton<Label: View>: View {
    let messages: [String]
    @ViewBuilder let label: (_ copied: Bool, _ hovered: Bool) -> Label

    @State private var copyCount = 0
    @State private var isCopied = false
    @State private var isHovered = false

    var body: some View {
        Button {
            PlatformClipboard.copyText(messages.joined(separator: "\n"))
            isCopied = true
            copyCount += 1
        } label: {
            label(isCopied, isHovered)
        }
        .buttonStyle(.plain)
        .onHover { isHovered = $0 }
        .accessibilityValue(isCopied ? "已复制" : "")
        .task(id: copyCount) {
            guard isCopied else { return }
            do {
                try await Task.sleep(for: .milliseconds(1600))
                try Task.checkCancellation()
                isCopied = false
            } catch {}
        }
    }
}
