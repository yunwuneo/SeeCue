import SwiftUI

// MARK: - Quick Key Sheet (Native Half Sheet)

public struct QuickKeySheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    enum PresetTab: String, CaseIterable, Identifiable {
        case deepseek = "DeepSeek（推荐）"
        case custom = "其他服务"

        var id: String { rawValue }
    }

    enum TestState: Equatable {
        case idle
        case testing
        case success(String)
        case failure(String)
    }

    @State private var presetTab: PresetTab = .deepseek
    @State private var apiKey = ""
    @State private var showKey = false
    @State private var customBaseURL = "https://api.deepseek.com"
    @State private var customModel = "deepseek-chat"
    @State private var isSaving = false
    @State private var testState: TestState = .idle
    @FocusState private var isKeyFocused: Bool

    public init(store: AppStore) {
        self.store = store
    }

    private var canSubmit: Bool {
        let hasKey = !apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.aiStatus.deepseekConfigured
        let hasURL = presetTab == .deepseek || !customBaseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return hasKey && hasURL && !isSaving
    }

    public var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("服务商", selection: $presetTab.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.24))) {
                        ForEach(PresetTab.allCases) { tab in
                            Text(tab.rawValue).tag(tab)
                        }
                    }
                    .pickerStyle(.segmented)
                    .listRowSeparator(.hidden)

                    HStack(spacing: 8) {
                        Group {
                            if showKey {
                                TextField("钥匙", text: $apiKey, prompt: Text("粘贴 API Key（sk-...）"))
                                    .labelsHidden()
                            } else {
                                SecureField(
                                    "钥匙",
                                    text: $apiKey,
                                    prompt: Text(store.aiStatus.deepseekConfigured ? "已存钥匙，留空保持不变" : "粘贴 API Key（sk-...）")
                                )
                                .labelsHidden()
                            }
                        }
                        .font(.subheadline)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                        .autocorrectionDisabled()
                        .focused($isKeyFocused)

                        Button {
                            showKey.toggle()
                        } label: {
                            Image(systemName: showKey ? "eye.slash" : "eye")
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                        .buttonStyle(.plain)

                        Button {
                            if let pasted = PlatformClipboard.readText()?.trimmingCharacters(in: .whitespacesAndNewlines), !pasted.isEmpty {
                                apiKey = pasted
                            }
                        } label: {
                            Image(systemName: "doc.on.clipboard")
                                .font(.footnote)
                        }
                        .buttonStyle(.glass)
                    }

                    if presetTab == .custom {
                        TextField("地址", text: $customBaseURL, prompt: Text("如 https://api.openai.com/v1"))
                            .font(.subheadline)
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            .keyboardType(.URL)
                            #endif
                            .autocorrectionDisabled()
                            .transition(SeeCueMotion.swapTransition(reduceMotion))

                        TextField("模型", text: $customModel, prompt: Text("如 gpt-4o-mini"))
                            .font(.subheadline)
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            #endif
                            .autocorrectionDisabled()
                            .transition(SeeCueMotion.swapTransition(reduceMotion))
                    }
                } footer: {
                    Text(presetTab == .deepseek
                         ? "一把 DeepSeek 钥匙就能同时搞定文字读心与看截图，仅保存在本机钥匙串。"
                         : "钥匙仅保存在本机钥匙串，不会上传到任何第三方服务器。")
                        .font(.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                if testState != .idle {
                    Section {
                        statusCapsule
                    }
                    .listRowBackground(Color.clear)
                    .listRowSeparator(.hidden)
                }
            }
            .formStyle(.grouped)
            .warmPaperCanvas()
            .navigationTitle("填写 AI 钥匙")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("稍后再填") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await saveAndTest() }
                    } label: {
                        if isSaving {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("保存并连接")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!canSubmit)
                }
            }
            .onAppear {
                presetTab = store.aiConfig.providerPreset == .custom ? .custom : .deepseek
                customBaseURL = store.aiConfig.baseURL
                customModel = store.aiConfig.chatModel
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    isKeyFocused = true
                }
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 440, height: presetTab == .custom ? 390 : 300)
        #endif
    }

    @ViewBuilder
    private var statusCapsule: some View {
        switch testState {
        case .idle:
            EmptyView()
        case .testing:
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                Text("正在测试连接…")
                    .font(.footnote)
                    .foregroundStyle(SeeCueColor.fgSecondary)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(SeeCueColor.surface2, in: Capsule())
        case .success(let message):
            HStack(spacing: 6) {
                Image(systemName: "checkmark.circle.fill")
                    .foregroundStyle(SeeCueColor.success)
                Text(message)
                    .font(.footnote.weight(.medium))
                    .foregroundStyle(SeeCueColor.success)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(SeeCueColor.success.opacity(0.10), in: Capsule())
        case .failure(let message):
            HStack(alignment: .top, spacing: 6) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .foregroundStyle(SeeCueColor.danger)
                Text(message)
                    .font(.footnote)
                    .foregroundStyle(SeeCueColor.danger)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .background(SeeCueColor.danger.opacity(0.08), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
    }

    private func saveAndTest() async {
        isSaving = true
        testState = .testing
        defer { isSaving = false }

        var config = store.aiConfig
        if presetTab == .deepseek {
            config.providerPreset = .deepseek
            config.baseURL = "https://api.deepseek.com"
            config.chatModel = "deepseek-chat"
            config.reasonerModel = "deepseek-reasoner"
            config.visionEnabled = true
        } else {
            config.providerPreset = .custom
            config.baseURL = customBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
            config.chatModel = customModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? "deepseek-chat" : customModel.trimmingCharacters(in: .whitespacesAndNewlines)
        }

        do {
            let trimmedKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
            try await store.saveAISettings(
                config: config,
                deepseekKey: trimmedKey.isEmpty ? nil : trimmedKey,
                visionKey: nil
            )

            let result = try await store.testAIConnection(target: .chat)
            if result.ok {
                withAnimation(.snappy(duration: 0.24)) {
                    testState = .success("连接成功 · \(result.latencyMs) ms")
                }
                PlatformHaptics.success()
                try? await Task.sleep(for: .milliseconds(650))
                dismiss()
                store.showToast("AI 已连接，可以开始提词了", tone: .success)
            } else {
                withAnimation(.snappy(duration: 0.24)) {
                    testState = .failure(result.message)
                }
                PlatformHaptics.warning()
            }
        } catch {
            withAnimation(.snappy(duration: 0.24)) {
                testState = .failure(error.localizedDescription)
            }
            PlatformHaptics.warning()
        }
    }
}
