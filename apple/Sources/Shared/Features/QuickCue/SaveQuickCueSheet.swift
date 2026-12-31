import SwiftUI

/// 原生「存给 TA」弹窗：支持归入已有联系人或新建联系人并无缝切入工作台。
public struct SaveQuickCueSheet: View {
    @Bindable public var store: AppStore

    private enum DestinationTab: String, CaseIterable, Identifiable {
        case existing
        case createNew

        var id: String { rawValue }
        var label: String {
            switch self {
            case .existing: return "归给已有联系人"
            case .createNew: return "新建 TA 并保存"
            }
        }
    }

    @State private var selectedTab: DestinationTab = .existing
    @State private var selectedContactId: String?
    @State private var newNickname: String = ""
    @State private var newStage: RelationshipStage = .initial
    @State private var newGoal: String = ""
    @State private var isSaving: Bool = false
    @State private var errorMessage: String?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public init(store: AppStore) {
        self.store = store
    }

    private var canSubmit: Bool {
        guard !isSaving, store.quickCueResult != nil else { return false }
        switch selectedTab {
        case .existing:
            return selectedContactId != nil
        case .createNew:
            return !newNickname.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }

    private var primaryTitle: String {
        selectedTab == .existing ? "保存过去" : "创建并保存"
    }

    public var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                Picker("保存方式", selection: $selectedTab.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22))) {
                    ForEach(DestinationTab.allCases) { tab in
                        Text(tab.label).tag(tab)
                    }
                }
                .pickerStyle(.segmented)
                .padding(.horizontal, 16)
                .padding(.vertical, 12)

                HairlineDivider()

                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        Group {
                            if selectedTab == .existing {
                                existingContactSection
                            } else {
                                newContactSection
                            }
                        }
                        .transition(SeeCueMotion.swapTransition(reduceMotion))

                        if store.quickCueResult?.mode == .coach && store.quickCueVersions.count > 1 {
                            HStack(spacing: 6) {
                                Image(systemName: "square.stack")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.accentFg)
                                Text("将一并保存全部 \(store.quickCueVersions.count) 版回复记录")
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgMuted)
                                    .monospacedDigit()
                            }
                            .padding(.horizontal, 12)
                            .padding(.vertical, 8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(SeeCueColor.surface, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }

                        if let errorMessage, !errorMessage.isEmpty {
                            Text(errorMessage)
                                .font(.caption)
                                .foregroundStyle(SeeCueColor.danger)
                                .padding(.horizontal, 12)
                                .padding(.vertical, 8)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(SeeCueColor.dangerSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }
                    }
                    .padding(16)
                    .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22), value: selectedTab)
                }
                .warmPaperCanvas()
            }
            .background(SeeCueColor.canvas)
            .navigationTitle("存给 TA")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        dismiss()
                    }
                    .disabled(isSaving)
                }

                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await save() }
                    } label: {
                        if isSaving {
                            ProgressView()
                                .controlSize(.small)
                        } else {
                            Text(primaryTitle)
                                .fontWeight(.semibold)
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .tint(SeeCueColor.accent)
                    .disabled(!canSubmit)
                }
            }
        }
        .onAppear {
            if store.contacts.isEmpty {
                selectedTab = .createNew
            } else if selectedContactId == nil {
                selectedContactId = store.contacts.first?.id
            }
            if let result = store.quickCueResult {
                newStage = result.stageSnapshot
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 460, height: 420)
        #endif
    }

    // MARK: - Sections

    private var existingContactSection: some View {
        VStack(alignment: .leading, spacing: 8) {
            if store.contacts.isEmpty {
                Text("还没有联系人，切到「新建 TA 并保存」创建一个吧。")
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.fgMuted)
                    .padding(.vertical, 12)
            } else {
                ForEach(Array(store.contacts.enumerated()), id: \.element.id) { idx, contact in
                    let isSelected = selectedContactId == contact.id
                    if idx > 0 {
                        HairlineDivider()
                    }
                    Button {
                        PlatformHaptics.selection()
                        selectedContactId = contact.id
                    } label: {
                        HStack(spacing: 12) {
                            ContactAvatarView(nickname: contact.nickname, contactId: contact.id, size: 36)

                            VStack(alignment: .leading, spacing: 2) {
                                Text(contact.nickname)
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(SeeCueColor.fg)
                                Text(contact.relationshipStage.displayName)
                                    .font(.caption)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }

                            Spacer(minLength: 8)

                            Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                                .font(.system(size: 18))
                                .foregroundStyle(isSelected ? SeeCueColor.accent : SeeCueColor.lineStrong)
                        }
                        .padding(.vertical, 6)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                }
            }
        }
    }

    private var newContactSection: some View {
        VStack(alignment: .leading, spacing: 14) {
            VStack(alignment: .leading, spacing: 6) {
                Text("怎么称呼 TA")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                TextField("比如：林夏 / 周末咖啡认识的", text: $newNickname)
                    .textFieldStyle(.plain)
                    .font(.body)
                    .foregroundStyle(SeeCueColor.fg)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(SeeCueColor.elevated, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                    )
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("现在什么关系")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                Menu {
                    ForEach(RelationshipStage.allCases) { item in
                        Button {
                            PlatformHaptics.selection()
                            newStage = item
                        } label: {
                            Label {
                                VStack(alignment: .leading) {
                                    Text(item.displayName)
                                    Text(item.subtitle)
                                }
                            } icon: {
                                Image(systemName: item == newStage ? "checkmark" : item.symbolName)
                            }
                        }
                    }
                } label: {
                    HStack {
                        Image(systemName: newStage.symbolName)
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.accentFg)
                        Text(newStage.displayName)
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fg)
                        Spacer()
                        Image(systemName: "chevron.down")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(SeeCueColor.elevated, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                    )
                }
                #if os(macOS)
                .menuStyle(.borderlessButton)
                #endif
            }

            VStack(alignment: .leading, spacing: 6) {
                Text("当前小目标（可选）")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                TextField("比如：保持松弛感，找机会约饭", text: $newGoal)
                    .textFieldStyle(.plain)
                    .font(.subheadline)
                    .foregroundStyle(SeeCueColor.fg)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(SeeCueColor.elevated, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .strokeBorder(SeeCueColor.lineStrong, lineWidth: 1)
                    )
            }
        }
    }

    // MARK: - Save Action

    private func save() async {
        guard let result = store.quickCueResult else {
            dismiss()
            return
        }
        let request = store.lastQuickCueRequest ?? QuickCueRequest(
            mode: result.mode,
            inputContext: result.resolvedInputContext,
            userGoal: result.userGoal,
            relationshipStage: result.stageSnapshot
        )

        isSaving = true
        errorMessage = nil
        defer { isSaving = false }

        do {
            let targetContactId: String
            switch selectedTab {
            case .existing:
                guard let id = selectedContactId else {
                    errorMessage = "请先选择一位联系人"
                    return
                }
                targetContactId = id
            case .createNew:
                let created = try await store.createContact(
                    nickname: newNickname,
                    stage: newStage,
                    goal: newGoal,
                    note: nil
                )
                targetContactId = created.id
            }

            try await store.attributeQuickCue(
                toContactId: targetContactId,
                request: request,
                result: result
            )
            dismiss()
        } catch let appError as AppError {
            errorMessage = appError.errorDescription
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
