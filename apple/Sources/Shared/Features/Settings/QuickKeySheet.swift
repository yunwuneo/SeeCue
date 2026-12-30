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
    @State private var customBaseURL = ""
    @State private var customModel = ""
    @State private var isSaving = false
    @State private var testState: TestState = .idle
    @FocusState private var isKeyFocused: Bool

    public init(store: AppStore) {
        self.store = store
    }

    private var canSubmit: Bool {
        let hasKey = !apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.aiStatus.deepseekConfigured
        let hasURL = presetTab == .deepseek || !customBaseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        let hasModel = presetTab == .deepseek || !customModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        return hasKey && hasURL && hasModel && !isSaving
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
                            let keyPrompt = Text(store.aiStatus.deepseekConfigured ? "已保存，留空保持不变" : "粘贴 sk- 开头的 API Key")
                            if showKey {
                                TextField("API Key", text: $apiKey, prompt: keyPrompt)
                                    .labelsHidden()
                            } else {
                                SecureField("API Key", text: $apiKey, prompt: keyPrompt)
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

                    if presetTab == .deepseek, let apiKeyURL = URL(string: "https://platform.deepseek.com/api_keys") {
                        Link(destination: apiKeyURL) {
                            HStack(spacing: 4) {
                                Text("去 DeepSeek 获取 API Key")
                                    .font(.caption)
                                Image(systemName: "arrow.up.right")
                                    .font(.caption2)
                            }
                            .foregroundStyle(SeeCueColor.accentFg)
                        }
                    }

                    if presetTab == .custom {
                        TextField("服务地址", text: $customBaseURL, prompt: Text("如 https://api.openai.com/v1"))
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
                         ? "默认使用 deepseek-flash，仅保存在本机系统钥匙串。发送内容前会请你单独确认；「测试连接」仅做最小连通性探测，不含联系人、聊天或截图。"
                         : "API Key 仅保存在本机系统钥匙串。发送内容前会请你单独确认；「测试连接」仅做最小连通性探测，不含联系人、聊天或截图。")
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
            .navigationTitle("填写 API Key")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") { dismiss() }
                        .disabled(isSaving)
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
                customBaseURL = store.aiConfig.providerPreset == .custom ? store.aiConfig.baseURL : ""
                customModel = store.aiConfig.providerPreset == .custom ? store.aiConfig.chatModel : ""
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.15) {
                    isKeyFocused = true
                }
            }
        }
        .interactiveDismissDisabled(isSaving)
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 440, height: presetTab == .custom ? 390 : 320)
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
                    .font(.footnote.weight(.medium).monospacedDigit())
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
                    .font(.footnote.monospacedDigit())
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
            config.baseURL = LocalAIConfigStore.defaultBaseURL
            config.chatModel = LocalAIConfigStore.defaultChatModel
            config.reasonerModel = LocalAIConfigStore.defaultChatModel
            config.visionEnabled = true
        } else {
            config.providerPreset = .custom
            config.baseURL = customBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
            let trimmedModel = customModel.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedModel.isEmpty {
                config.chatModel = trimmedModel
                config.reasonerModel = trimmedModel
            }
        }

        do {
            let trimmedKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
            try await store.saveAISettings(
                config: config,
                deepseekKey: trimmedKey.isEmpty ? nil : trimmedKey,
                visionKey: nil
            )

            let result = try await store.testAIConnection(target: .chat)
            if result.errorCode == "privacy_policy_required" {
                withAnimation(.snappy(duration: 0.2)) {
                    testState = .idle
                }
                return
            }
            if result.ok {
                withAnimation(.snappy(duration: 0.24)) {
                    let formattedSec = String(format: "%.1f", Double(result.latencyMs) / 1000.0)
                    testState = .success("连接成功 · \(formattedSec) 秒")
                }
                PlatformHaptics.success()
                try? await Task.sleep(for: .milliseconds(650))
                dismiss()
                store.showToast("AI 已连接，可以开始使用了", tone: .success)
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
