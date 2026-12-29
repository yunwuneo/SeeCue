import SwiftUI

// MARK: - Edit Contact Sheet

/// 轻量编辑联系人资料弹层（仅 4 字段：昵称 / 关系阶段 / 近期目标 / 备注）。
public struct EditContactSheet: View {
    @Bindable var store: AppStore
    public let contactId: String
    @Environment(\.dismiss) private var dismiss

    @State private var nickname = ""
    @State private var stage: RelationshipStage = .initial
    @State private var currentGoal = ""
    @State private var summaryNote = ""
    @State private var isSaving = false
    @State private var errorMessage: String?

    public init(store: AppStore, contactId: String) {
        self.store = store
        self.contactId = contactId
    }

    private var canSave: Bool {
        !nickname.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isSaving
    }

    public var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("称呼", text: $nickname, prompt: Text("怎么称呼 TA"))
                        .font(.body)
                        .foregroundStyle(SeeCueColor.fg)

                    Picker("关系阶段", selection: $stage) {
                        ForEach(RelationshipStage.allCases) { item in
                            Label(item.displayName, systemImage: item.symbolName)
                                .tag(item)
                        }
                    }
                    .tint(SeeCueColor.accent)

                    Text(stage.subtitle)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)

                    TextField("近期目标", text: $currentGoal, prompt: Text("近期小目标（选填）"), axis: .vertical)
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1...3)

                    TextField("备注", text: $summaryNote, prompt: Text("一句话备注（选填）"), axis: .vertical)
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1...4)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                if let errorMessage, !errorMessage.isEmpty {
                    Section {
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.danger)
                    }
                    .listRowBackground(Color.clear)
                }
            }
            .formStyle(.grouped)
            .warmPaperCanvas()
            .navigationTitle("编辑资料")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                        .disabled(isSaving)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await save() }
                    } label: {
                        if isSaving {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("保存")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canSave)
                }
            }
            .onAppear {
                populateInitialValues()
            }
            .interactiveDismissDisabled(isSaving)
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 440, height: 380)
        #endif
    }

    private func populateInitialValues() {
        if let contact = store.bundle(for: contactId)?.contact {
            nickname = contact.nickname
            stage = contact.relationshipStage
            currentGoal = contact.currentGoal ?? ""
            summaryNote = contact.summaryNote ?? ""
        } else if let summary = store.contacts.first(where: { $0.id == contactId }) {
            nickname = summary.nickname
            stage = summary.relationshipStage
            currentGoal = summary.currentGoal ?? ""
            summaryNote = summary.summaryNote ?? ""
        }
    }

    private func save() async {
        let trimmedName = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else { return }
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }

        do {
            try await store.updateContactProfile(
                contactId: contactId,
                nickname: trimmedName,
                relationshipStage: stage,
                currentGoal: currentGoal,
                summaryNote: summaryNote
            )
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}
