import SwiftUI

// MARK: - Proposal Review Sheet

public struct ProposalReviewSheet: View {
    @Bindable var store: AppStore
    public let contactId: String
    @Environment(\.dismiss) private var dismiss

    public init(store: AppStore, contactId: String) {
        self.store = store
        self.contactId = contactId
    }

    private var pendingProposals: [ProfileChangeProposalRecord] {
        (store.activeBundles[contactId]?.proposals ?? []).filter { $0.status == .pending }
    }

    private var traitsById: [String: ContactTraitRecord] {
        let list = store.activeBundles[contactId]?.traits ?? []
        return Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    public var body: some View {
        NavigationStack {
            Group {
                if pendingProposals.isEmpty {
                    ContentUnavailableView(
                        "待确认的变化已处理完",
                        systemImage: "checkmark.seal",
                        description: Text("有新的聊天线索时，会先在这里提醒你。")
                    )
                    .warmPaperCanvas()
                } else {
                    List {
                        ForEach(pendingProposals) { proposal in
                            proposalCard(proposal)
                                .listRowBackground(Color.clear)
                                .listRowSeparatorTint(SeeCueColor.line)
                                .swipeActions(edge: .leading, allowsFullSwipe: true) {
                                    Button {
                                        Task {
                                            await store.acceptProposal(contactId: contactId, proposalId: proposal.id)
                                            PlatformHaptics.success()
                                        }
                                    } label: {
                                        Label("采纳", systemImage: "checkmark")
                                    }
                                    .tint(SeeCueColor.success)
                                }
                                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                    Button {
                                        Task {
                                            await store.rejectProposal(contactId: contactId, proposalId: proposal.id)
                                        }
                                    } label: {
                                        Label("忽略", systemImage: "xmark")
                                    }
                                    .tint(SeeCueColor.fgMuted)
                                }
                        }

                        Section {
                            AIDisclosureNote(.profile)
                                .padding(.top, 2)
                        }
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                    }
                    .listStyle(.plain)
                    .warmPaperCanvas()
                }
            }
            .navigationTitle("印象变化确认")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("完成") { dismiss() }
                        .buttonStyle(.glassProminent)
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 520, height: 540)
        #endif
    }

    private func proposalCard(_ proposal: ProfileChangeProposalRecord) -> some View {
        let oldTrait = proposal.targetTraitId.flatMap { traitsById[$0] }
        let actionColor: Color = {
            switch proposal.action {
            case .add: return SeeCueColor.info
            case .verify: return SeeCueColor.success
            case .override: return SeeCueColor.warning
            case .contradict: return SeeCueColor.danger
            }
        }()

        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(proposal.action.displayName)
                    .font(.caption2.weight(.semibold))
                    .foregroundStyle(actionColor)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 3)
                    .background(actionColor.opacity(0.12), in: Capsule())

                Text(proposal.proposedPayload.category.displayName)
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.fgSubtle)

                Spacer()

                Text(proposal.proposedPayload.traitKey)
                    .font(.caption.weight(.medium))
                    .foregroundStyle(SeeCueColor.fgSecondary)
            }

            if let oldTrait {
                Text("原来：\(oldTrait.traitValue)")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .strikethrough()
            }

            Text("建议：\(proposal.proposedPayload.traitValue)")
                .font(.subheadline.weight(.medium))
                .foregroundStyle(SeeCueColor.fg)

            if !proposal.reasoning.isEmpty {
                Text(proposal.reasoning)
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
            }

            if let snippet = TraitEvidenceDisplay.sanitizeReadableSnippet(proposal.proposedPayload.evidenceSnippet) {
                Text("“\(snippet)”")
                    .font(.caption2)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .background(SeeCueColor.surface2, in: RoundedRectangle(cornerRadius: 8, style: .continuous))
            }

            HStack(spacing: 10) {
                Button {
                    Task {
                        await store.rejectProposal(contactId: contactId, proposalId: proposal.id)
                    }
                } label: {
                    Text("忽略")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glass)

                Button {
                    Task {
                        await store.acceptProposal(contactId: contactId, proposalId: proposal.id)
                        PlatformHaptics.success()
                    }
                } label: {
                    Text("采纳")
                        .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glass)
                .tint(SeeCueColor.success)
            }
            .padding(.top, 2)
        }
        .padding(.vertical, 6)
    }
}
