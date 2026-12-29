import SwiftUI

// MARK: - Wrapping Flow Layout

/// 自适应换行流式布局（用于跳转胶囊与建议条）。
public struct SeeCueFlowLayout: Layout {
    public var spacing: CGFloat
    public var rowSpacing: CGFloat

    public init(spacing: CGFloat = 6, rowSpacing: CGFloat = 6) {
        self.spacing = spacing
        self.rowSpacing = rowSpacing
    }

    public func sizeThatFits(
        proposal: ProposedViewSize,
        subviews: Subviews,
        cache: inout ()
    ) -> CGSize {
        let maxWidth = proposal.width ?? .infinity
        var currentX: CGFloat = 0
        var currentY: CGFloat = 0
        var rowHeight: CGFloat = 0
        var totalWidth: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX > 0 && currentX + size.width > maxWidth {
                currentX = 0
                currentY += rowHeight + rowSpacing
                rowHeight = 0
            }
            totalWidth = max(totalWidth, currentX + size.width)
            rowHeight = max(rowHeight, size.height)
            currentX += size.width + spacing
        }

        return CGSize(width: min(maxWidth, totalWidth), height: currentY + rowHeight)
    }

    public func placeSubviews(
        in bounds: CGRect,
        proposal: ProposedViewSize,
        subviews: Subviews,
        cache: inout ()
    ) {
        var currentX = bounds.minX
        var currentY = bounds.minY
        var rowHeight: CGFloat = 0

        for subview in subviews {
            let size = subview.sizeThatFits(.unspecified)
            if currentX > bounds.minX && currentX + size.width > bounds.maxX {
                currentX = bounds.minX
                currentY += rowHeight + rowSpacing
                rowHeight = 0
            }
            subview.place(
                at: CGPoint(x: currentX, y: currentY),
                proposal: ProposedViewSize(width: size.width, height: size.height)
            )
            rowHeight = max(rowHeight, size.height)
            currentX += size.width + spacing
        }
    }
}

// MARK: - SmartActionLinkChip

/// 单条站内直达跳转胶囊。
public struct SmartActionLinkChip: View {
    public let label: String
    public let iconKind: AgentActionLinkIconKind
    public let contactId: String?
    public let contactNickname: String?
    public let action: () -> Void

    @State private var isHovered = false

    public init(
        label: String,
        iconKind: AgentActionLinkIconKind,
        contactId: String? = nil,
        contactNickname: String? = nil,
        action: @escaping () -> Void
    ) {
        self.label = label
        self.iconKind = iconKind
        self.contactId = contactId
        self.contactNickname = contactNickname
        self.action = action
    }

    private var chipHeight: CGFloat {
        #if os(iOS)
        return 36
        #else
        return 30
        #endif
    }

    public var body: some View {
        Button {
            PlatformHaptics.selection()
            action()
        } label: {
            HStack(spacing: SeeCueSpace.xs) {
                if iconKind == .contact, let contactId, !contactId.isEmpty {
                    ContactAvatarView(
                        nickname: contactNickname ?? label,
                        contactId: contactId,
                        size: 16
                    )
                } else {
                    Image(systemName: Self.symbolName(for: iconKind))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(isHovered ? SeeCueColor.accentFg : SeeCueColor.fgSubtle)
                }

                Text(label)
                    .font(.footnote)
                    .foregroundStyle(isHovered ? SeeCueColor.accentFg : SeeCueColor.fgSecondary)
                    .lineLimit(1)

                Image(systemName: "arrow.right")
                    .font(.system(size: 10, weight: .medium))
                    .foregroundStyle(isHovered ? SeeCueColor.accentFg : SeeCueColor.fgSubtle)
                    .offset(x: isHovered ? 2 : 0)
            }
            .padding(.leading, 10)
            .padding(.trailing, 8)
            .frame(height: chipHeight)
        }
        .buttonStyle(SmartActionLinkChipButtonStyle(isHovered: isHovered))
        .onHover { hovering in
            withAnimation(.easeInOut(duration: 0.15)) {
                isHovered = hovering
            }
        }
        .accessibilityLabel(label)
    }

    public static func symbolName(for kind: AgentActionLinkIconKind) -> String {
        switch kind {
        case .profile: return "person.crop.rectangle.stack"
        case .memory: return "note.text"
        case .history: return "clock.arrow.circlepath"
        case .cue: return "waveform"
        case .selfProfile: return "person.crop.circle"
        case .settingsAI: return "key"
        case .settingsCollector: return "globe"
        case .settingsData: return "externaldrive"
        case .settingsAdvanced: return "slider.horizontal.3"
        case .guide: return "book"
        case .about: return "hand.raised"
        case .contact, .unknown: return "arrow.right"
        }
    }
}

private struct SmartActionLinkChipButtonStyle: ButtonStyle {
    let isHovered: Bool

    func makeBody(configuration: Configuration) -> some View {
        let highlighted = isHovered || configuration.isPressed
        configuration.label
            .background(
                highlighted ? SeeCueColor.accentSoft : Color.clear,
                in: Capsule()
            )
            .overlay(
                Capsule()
                    .strokeBorder(
                        highlighted ? SeeCueColor.accentBorder : SeeCueColor.line,
                        lineWidth: 1
                    )
            )
    }
}

// MARK: - SmartActionLinksView

/// 消息底部跳转胶囊列表：自动去重、过滤已删除联系人、硬上限最多 3 条。
public struct AgentSmartActionLinksView: View {
    public let links: [AgentActionLink]
    public let artifacts: [AgentArtifact]
    public let contacts: [ContactSummary]
    public let onOpenLink: (URL) -> Void

    public init(
        links: [AgentActionLink],
        artifacts: [AgentArtifact],
        contacts: [ContactSummary],
        onOpenLink: @escaping (URL) -> Void
    ) {
        self.links = links
        self.artifacts = artifacts
        self.contacts = contacts
        self.onOpenLink = onOpenLink
    }

    private var visibleLinks: [AgentActionLink] {
        let validIds = Set(contacts.map(\.id))
        let deletedIds = Set(
            links.compactMap { link -> String? in
                if let cid = link.contactId, !cid.isEmpty, !validIds.contains(cid) {
                    return cid
                }
                if case .contact(let cid, _, _, _, _, _, _) = link.target, !validIds.contains(cid) {
                    return cid
                }
                return nil
            }
        )
        return AgentLinks.dedupeActionLinks(
            links,
            artifacts: artifacts,
            deletedContactIds: deletedIds,
            maxCount: 3
        )
    }

    public var body: some View {
        let items = visibleLinks
        if !items.isEmpty {
            SeeCueFlowLayout(spacing: 6, rowSpacing: 6) {
                ForEach(items) { link in
                    SmartActionLinkChip(
                        label: link.label,
                        iconKind: link.iconKind,
                        contactId: link.contactId,
                        contactNickname: link.contactNickname
                    ) {
                        if let url = URL(string: link.href) {
                            onOpenLink(url)
                        }
                    }
                }
            }
        }
    }
}
