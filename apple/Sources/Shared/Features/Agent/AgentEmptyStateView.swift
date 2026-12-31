import SwiftUI

// MARK: - AgentEmptyStateView

/// 「问问 SeeCue」空态引导：黑猫观察态 + 标题副标题 + 4 条情境化建议条 + 非阻塞钥匙提示。
public struct AgentEmptyStateView: View {
    public let contacts: [ContactSummary]
    public let focusContact: ContactSummary?
    public let pendingCoachHandoff: AgentCoachHandoffDraft?
    public let needsAIKey: Bool
    public let isComposerFocused: Bool
    public let onPrefillPrompt: (String) -> Void
    public let onSendPrompt: (String) -> Void
    public let onOpenQuickKey: () -> Void

    @State private var catMood: SeeCueCatMood = .observing
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(
        contacts: [ContactSummary],
        focusContact: ContactSummary? = nil,
        pendingCoachHandoff: AgentCoachHandoffDraft? = nil,
        needsAIKey: Bool,
        isComposerFocused: Bool,
        onPrefillPrompt: @escaping (String) -> Void,
        onSendPrompt: @escaping (String) -> Void,
        onOpenQuickKey: @escaping () -> Void
    ) {
        self.contacts = contacts
        self.focusContact = focusContact
        self.pendingCoachHandoff = pendingCoachHandoff
        self.needsAIKey = needsAIKey
        self.isComposerFocused = isComposerFocused
        self.onPrefillPrompt = onPrefillPrompt
        self.onSendPrompt = onSendPrompt
        self.onOpenQuickKey = onOpenQuickKey
    }

    private struct PromptSuggestion: Identifiable {
        let id: String
        let symbol: String
        let prefix: String
        let highlight: String?
        let suffix: String
        let action: ActionKind

        enum ActionKind {
            case prefill(String)
            case send(String)
        }
    }

    private var suggestions: [PromptSuggestion] {
        if let handoff = pendingCoachHandoff {
            let rawWho = handoff.contactNickname?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let who = rawWho.isEmpty ? "TA" : rawWho
            let versionTag = handoff.version > 1 ? "第 \(handoff.version) 版" : "这组"
            return [
                PromptSuggestion(
                    id: "handoff-compare",
                    symbol: "arrow.left.arrow.right",
                    prefix: "这 3 档里，哪一档发给 ",
                    highlight: who,
                    suffix: " 最合适？",
                    action: .send("这 3 档回复里，哪一档发给\(who)最合适？直接帮我比比优缺点。")
                ),
                PromptSuggestion(
                    id: "handoff-whatif",
                    symbol: "bubble.left.and.bubble.right",
                    prefix: "如果我发第二档，",
                    highlight: who,
                    suffix: " 回冷淡了怎么接？",
                    action: .send("如果我发\(versionTag)的第二档，\(who)回得比较冷淡或敷衍，我下一句该怎么接？")
                ),
                PromptSuggestion(
                    id: "handoff-tone",
                    symbol: "slider.horizontal.3",
                    prefix: "帮我聊聊怎么把语气拿捏得更松弛自然",
                    highlight: nil,
                    suffix: "",
                    action: .prefill("结合这组建议，我想聊聊怎么把语气拿捏得更松弛自然，")
                ),
                PromptSuggestion(
                    id: "handoff-subtext",
                    symbol: "ear",
                    prefix: "再帮我拆细一点 ",
                    highlight: who,
                    suffix: " 这句话的潜台词",
                    action: .send("再帮我拆细一点\(who)这句话背后的潜台词和情绪温度。")
                ),
            ]
        }

        if let focusContact {
            let nick = focusContact.nickname
            return [
                PromptSuggestion(
                    id: "focus-status",
                    symbol: "bubble.left.and.text.bubble.right",
                    prefix: "帮我看看和「",
                    highlight: nick,
                    suffix: "」最近的聊天状态",
                    action: .prefill("帮我看看和「\(nick)」最近的聊天状态")
                ),
                PromptSuggestion(
                    id: "focus-reply",
                    symbol: "arrowshape.turn.up.left",
                    prefix: "结合 ",
                    highlight: nick,
                    suffix: " 的档案，帮我想怎么自然接话",
                    action: .prefill("结合 \(nick) 的档案，帮我想怎么自然接话：")
                ),
                PromptSuggestion(
                    id: "focus-check",
                    symbol: "checkmark.shield",
                    prefix: "和 ",
                    highlight: nick,
                    suffix: " 聊最近要注意什么？",
                    action: .prefill("和 \(nick) 聊天最近有哪些需要注意或避坑的地方？")
                ),
                PromptSuggestion(
                    id: "focus-memory",
                    symbol: "note.text",
                    prefix: "帮我整理关于 ",
                    highlight: nick,
                    suffix: " 记住的小事",
                    action: .prefill("帮我整理关于 \(nick) 记住的小事")
                ),
            ]
        }

        var items: [PromptSuggestion] = []

        // 1. 回复建议
        if let first = contacts.first {
            items.append(
                PromptSuggestion(
                    id: "reply",
                    symbol: "arrowshape.turn.up.left",
                    prefix: "",
                    highlight: first.nickname,
                    suffix: " 说周末约饭，我该怎么回？",
                    action: .prefill("\(first.nickname) 说周末约饭，我该怎么回？")
                )
            )
        } else {
            items.append(
                PromptSuggestion(
                    id: "reply",
                    symbol: "arrowshape.turn.up.left",
                    prefix: "TA 说周末约饭，我该怎么回？",
                    highlight: nil,
                    suffix: "",
                    action: .prefill("TA 说周末约饭，我该怎么回？")
                )
            )
        }

        // 2. 读主页
        items.append(
            PromptSuggestion(
                id: "social",
                symbol: "link",
                prefix: "帮我读一下这个小红书主页：",
                highlight: nil,
                suffix: "",
                action: .prefill("帮我读一下这个小红书主页：")
            )
        )

        // 3. 待确认印象 / 建档
        if let pendingContact = contacts.first(where: { $0.pendingProposalsCount > 0 }) {
            let count = pendingContact.pendingProposalsCount
            items.append(
                PromptSuggestion(
                    id: "pending",
                    symbol: "checklist",
                    prefix: "",
                    highlight: pendingContact.nickname,
                    suffix: " 有 \(count) 条印象等确认，带我过一遍",
                    action: .send("\(pendingContact.nickname) 有 \(count) 条印象等确认，带我过一遍")
                )
            )
        } else if contacts.isEmpty {
            items.append(
                PromptSuggestion(
                    id: "new-contact",
                    symbol: "person.badge.plus",
                    prefix: "帮我把一个新认识的人记下来",
                    highlight: nil,
                    suffix: "",
                    action: .prefill("帮我把一个新认识的人记下来：")
                )
            )
        } else if let second = contacts.dropFirst().first ?? contacts.first {
            items.append(
                PromptSuggestion(
                    id: "memory",
                    symbol: "note.text",
                    prefix: "帮我看看关于 ",
                    highlight: second.nickname,
                    suffix: " 记住过什么",
                    action: .send("帮我看看关于 \(second.nickname) 记住过什么")
                )
            )
        }

        // 4. 发前看看
        items.append(
            PromptSuggestion(
                id: "sandbox",
                symbol: "checkmark.shield",
                prefix: "“在忙吗”发出去会不会太生硬？",
                highlight: nil,
                suffix: "",
                action: .prefill("“在忙吗”发出去会不会太生硬？")
            )
        )

        return items
    }

    public var body: some View {
        VStack(spacing: 0) {
            SeeCueCatHeadView(mood: catMood, size: 44)
                .padding(.bottom, 18)

            Text(pendingCoachHandoff != nil ? "接着「帮我回」往下聊" : "想到谁、遇到什么，直接说")
                .font(.title3.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)
                .multilineTextAlignment(.center)
                .padding(.bottom, 6)

            Text(pendingCoachHandoff != nil ? "比较哪档好、推演下一句，或细聊语气" : "也可以把聊天截图粘贴进来")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgSubtle)
                .multilineTextAlignment(.center)
                .padding(.bottom, 28)

            #if os(iOS)
            VStack(spacing: 10) {
                ForEach(suggestions) { item in
                    AgentPromptChip(
                        symbol: item.symbol,
                        prefix: item.prefix,
                        highlight: item.highlight,
                        suffix: item.suffix,
                        fullWidth: true
                    ) {
                        handleTap(item)
                    }
                }
            }
            .frame(maxWidth: 480)
            #else
            Grid(horizontalSpacing: 10, verticalSpacing: 10) {
                let items = suggestions
                if items.count >= 2 {
                    GridRow {
                        AgentPromptChip(
                            symbol: items[0].symbol,
                            prefix: items[0].prefix,
                            highlight: items[0].highlight,
                            suffix: items[0].suffix,
                            fullWidth: true
                        ) { handleTap(items[0]) }
                        .frame(maxWidth: 280)

                        AgentPromptChip(
                            symbol: items[1].symbol,
                            prefix: items[1].prefix,
                            highlight: items[1].highlight,
                            suffix: items[1].suffix,
                            fullWidth: true
                        ) { handleTap(items[1]) }
                        .frame(maxWidth: 280)
                    }
                }
                if items.count >= 4 {
                    GridRow {
                        AgentPromptChip(
                            symbol: items[2].symbol,
                            prefix: items[2].prefix,
                            highlight: items[2].highlight,
                            suffix: items[2].suffix,
                            fullWidth: true
                        ) { handleTap(items[2]) }
                        .frame(maxWidth: 280)

                        AgentPromptChip(
                            symbol: items[3].symbol,
                            prefix: items[3].prefix,
                            highlight: items[3].highlight,
                            suffix: items[3].suffix,
                            fullWidth: true
                        ) { handleTap(items[3]) }
                        .frame(maxWidth: 280)
                    }
                }
            }
            #endif

            if needsAIKey {
                keyHintRow
                    .padding(.top, 20)
            }
        }
        .padding(.horizontal, 8)
        .onChange(of: isComposerFocused) { _, focused in
            guard focused else { return }
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.16)) {
                catMood = .idle
            }
            Task { @MainActor in
                try? await Task.sleep(for: .milliseconds(300))
                withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                    catMood = .observing
                }
            }
        }
    }

    private var keyHintRow: some View {
        HStack(spacing: 6) {
            Image(systemName: "key")
                .font(.system(size: 12, weight: .medium))
                .foregroundStyle(SeeCueColor.warning)

            Text("先连上 AI 才能开聊")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgMuted)

            Text("·")
                .font(.footnote)
                .foregroundStyle(SeeCueColor.fgSubtle)

            Button {
                PlatformHaptics.selection()
                onOpenQuickKey()
            } label: {
                HStack(spacing: 3) {
                    Text("去填 API Key")
                    Image(systemName: "arrow.right")
                        .font(.system(size: 10, weight: .semibold))
                }
                .font(.footnote.weight(.medium))
                .foregroundStyle(SeeCueColor.accentFg)
            }
            .buttonStyle(.plain)
        }
    }

    private func handleTap(_ item: PromptSuggestion) {
        PlatformHaptics.selection()
        switch item.action {
        case .prefill(let text):
            onPrefillPrompt(text)
        case .send(let text):
            onSendPrompt(text)
        }
    }
}

// MARK: - Prompt Chip

private struct AgentPromptChip: View {
    let symbol: String
    let prefix: String
    let highlight: String?
    let suffix: String
    let fullWidth: Bool
    let action: () -> Void

    @State private var isHovered = false

    private var minHeight: CGFloat {
        #if os(iOS)
        return 44
        #else
        return 34
        #endif
    }

    var body: some View {
        Button(action: action) {
            HStack(spacing: SeeCueSpace.sm) {
                Image(systemName: symbol)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Group {
                    if let highlight, !highlight.isEmpty {
                        Text("\(Text(prefix).foregroundStyle(SeeCueColor.fgSecondary))\(Text(highlight).fontWeight(.medium).foregroundStyle(SeeCueColor.fg))\(Text(suffix).foregroundStyle(isHovered ? SeeCueColor.fg : SeeCueColor.fgSecondary))")
                    } else {
                        Text(prefix + suffix)
                            .foregroundStyle(isHovered ? SeeCueColor.fg : SeeCueColor.fgSecondary)
                    }
                }
                .font(.subheadline.monospacedDigit())
                .lineLimit(1)
                .truncationMode(.tail)

                if fullWidth {
                    Spacer(minLength: 0)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 9)
            .frame(minHeight: minHeight)
        }
        .buttonStyle(AgentPromptChipButtonStyle(isHovered: isHovered))
        .onHover { hovering in
            withAnimation(.easeInOut(duration: 0.14)) {
                isHovered = hovering
            }
        }
    }
}

private struct AgentPromptChipButtonStyle: ButtonStyle {
    let isHovered: Bool

    func makeBody(configuration: Configuration) -> some View {
        let highlighted = isHovered || configuration.isPressed
        configuration.label
            .background(
                highlighted ? SeeCueColor.surface2 : Color.clear,
                in: Capsule()
            )
            .overlay(
                Capsule()
                    .strokeBorder(
                        highlighted ? SeeCueColor.lineStrong : SeeCueColor.line,
                        lineWidth: 1
                    )
            )
    }
}
