import SwiftUI

// MARK: - New Contact Sheet (Native Half Sheet)

public struct NewContactSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss

    @State private var nickname = ""
    @State private var stage: RelationshipStage = .initial
    @State private var currentGoal = ""
    @State private var isCreating = false
    @State private var errorMessage: String?
    @FocusState private var isNicknameFocused: Bool

    public init(store: AppStore) {
        self.store = store
    }

    private var canCreate: Bool {
        !nickname.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !isCreating
    }

    public var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("称呼", text: $nickname, prompt: Text("怎么称呼 TA"))
                        .font(.body)
                        .foregroundStyle(SeeCueColor.fg)
                        .focused($isNicknameFocused)
                        .onSubmit {
                            if canCreate {
                                Task { await create() }
                            }
                        }

                    Picker("关系阶段", selection: $stage) {
                        ForEach(RelationshipStage.allCases) { item in
                            Label(item.displayName, systemImage: item.symbolName)
                                .tag(item)
                        }
                    }
                    .tint(SeeCueColor.accent)

                    TextField("小目标", text: $currentGoal, prompt: Text("近期小目标（选填）"))
                        .font(.subheadline)
                        .foregroundStyle(SeeCueColor.fg)
                } footer: {
                    Text(stage.subtitle)
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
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
            .navigationTitle("新建联系人")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                        .disabled(isCreating)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await create() }
                    } label: {
                        if isCreating {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("创建")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canCreate)
                }
            }
            .onAppear {
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    isNicknameFocused = true
                }
            }
            .interactiveDismissDisabled(isCreating)
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 440, height: 320)
        #endif
    }

    private func create() async {
        let trimmedName = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmedName.isEmpty else { return }
        isCreating = true
        errorMessage = nil
        defer { isCreating = false }

        do {
            let trimmedGoal = currentGoal.trimmingCharacters(in: .whitespacesAndNewlines)
            let created = try await store.createContact(
                nickname: trimmedName,
                stage: stage,
                goal: trimmedGoal.isEmpty ? nil : trimmedGoal,
                note: nil
            )
            await store.openContactOverview(created.id, showToastMessage: "已添加「\(created.nickname)」")
            PlatformHaptics.success()
            dismiss()
        } catch {
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}
