import SwiftUI
#if os(macOS)
import AppKit
#endif

// MARK: - Settings Root View (Adaptive iOS / macOS)

public struct SettingsRootView: View {
    @Bindable var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    public enum SectionTab: String, CaseIterable, Identifiable, Hashable {
        case ai = "AI 连接"
        case deepDive = "读 TA 主页"
        case backup = "数据与备份"
        case storage = "存储与更多"

        public var id: String { rawValue }

        var symbolName: String {
            switch self {
            case .ai: return "key"
            case .deepDive: return "globe"
            case .backup: return "externaldrive"
            case .storage: return "folder"
            }
        }
    }

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        #if os(iOS)
        iOSSettingsRoot
        #else
        macOSSettingsRoot
        #endif
    }

    // MARK: - iOS Layout (Native Push NavigationStack)

    #if os(iOS)
    private var iOSSettingsRoot: some View {
        NavigationStack(path: $store.settingsNavigationPath) {
            List {
                Section {
                    NavigationLink(value: SettingsRoute.ai) {
                        settingsNavRow(
                            title: "AI 连接",
                            subtitle: store.aiStatus.deepseekConfigured ? "已连接 · \(store.aiConfig.chatModel)" : "尚未填写钥匙",
                            icon: "key",
                            badgeColor: store.aiStatus.deepseekConfigured ? SeeCueColor.success : SeeCueColor.warning
                        )
                    }

                    NavigationLink(value: SettingsRoute.deepDive) {
                        settingsNavRow(
                            title: "读 TA 主页",
                            subtitle: "每次细读 \(store.deepDivePolicy.maxItemsPerSnapshot) 条",
                            icon: "globe"
                        )
                    }

                    NavigationLink(value: SettingsRoute.backup) {
                        let backupStatus = backupNavStatus
                        settingsNavRow(
                            title: "数据与备份",
                            subtitle: backupStatus.subtitle,
                            icon: "externaldrive",
                            badgeColor: backupStatus.badgeColor
                        )
                    }

                    NavigationLink(value: SettingsRoute.storage) {
                        settingsNavRow(
                            title: "存储与更多",
                            subtitle: "本机数据统计与登录会话",
                            icon: "folder"
                        )
                    }
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                Section("外观主题") {
                    Picker("外观主题", selection: Binding(
                        get: { store.themePreference },
                        set: { newPref in
                            Task { await store.setTheme(newPref) }
                        }
                    )) {
                        ForEach(ThemePreference.allCases) { pref in
                            Text(pref.displayName).tag(pref)
                        }
                    }
                    .pickerStyle(.segmented)
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)

                Section {
                    NavigationLink(value: SettingsRoute.guide(section: nil)) {
                        Label("使用文档", systemImage: "book")
                            .foregroundStyle(SeeCueColor.fg)
                    }

                    NavigationLink(value: SettingsRoute.about(tab: .about)) {
                        Label("关于与隐私", systemImage: "hand.raised")
                            .foregroundStyle(SeeCueColor.fg)
                    }

                    Button {
                        store.showOnboardingSheet = true
                    } label: {
                        Label("重看新手引导", systemImage: "sparkles")
                            .foregroundStyle(SeeCueColor.accent)
                    }
                } footer: {
                    CopyableVersionFooter()
                }
                .listRowBackground(Color.clear)
                .listRowSeparatorTint(SeeCueColor.line)
            }
            .listStyle(.insetGrouped)
            .warmPaperCanvas()
            .navigationTitle("设置")
            .inlineNavigationTitle()
            .navigationDestination(for: SettingsRoute.self) { route in
                switch route {
                case .ai:
                    AIConnectionSettingsView(store: store)
                case .deepDive:
                    DeepDiveSettingsView(store: store)
                case .backup:
                    BackupMigrationView(store: store)
                case .storage:
                    StorageMoreSettingsView(store: store)
                case .guide(let section):
                    GuideNativeView(store: store)
                        .onAppear {
                            if let section { store.activeGuideSection = section }
                        }
                case .about(let tab):
                    AboutNativeView(initialTab: tab)
                        .id(tab)
                }
            }
        }
    }

    private var backupNavStatus: (subtitle: String, badgeColor: Color?) {
        let coordinator = store.syncCoordinator
        if !coordinator.capabilityStatus.isAvailable {
            return ("仅本机 · 支持 .seecue 备份", nil)
        }
        switch coordinator.snapshot.phase {
        case .disabled:
            return ("仅本机 · 支持 .seecue 备份", nil)
        case .initialMerging, .syncing:
            return ("iCloud 正在同步…", SeeCueColor.accent)
        case .synced(let date):
            let rel = ICloudSyncCopyFormatter.relativeTime(from: date)
            return ("iCloud 已同步 · \(rel)", SeeCueColor.success)
        case .pending(let count, let isOffline):
            if isOffline && count > 0 {
                return ("iCloud 离线 · 有待同步改动", SeeCueColor.warning)
            } else if isOffline {
                return ("iCloud 当前离线", SeeCueColor.warning)
            } else if count > 0 {
                return ("iCloud 有待同步改动", SeeCueColor.warning)
            } else {
                return ("iCloud 已就绪", SeeCueColor.success)
            }
        case .unavailable:
            return ("iCloud 暂不可用", SeeCueColor.warning)
        case .failed(let failure):
            switch failure.kind {
            case .quotaExceeded, .network, .rateLimited, .localBusy:
                return ("iCloud 同步异常", SeeCueColor.warning)
            case .credentialsExpired, .schemaMismatch, .other:
                return ("iCloud 同步异常", SeeCueColor.danger)
            }
        }
    }

    private func settingsNavRow(
        title: String,
        subtitle: String,
        icon: String,
        badgeColor: Color? = nil
    ) -> some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.body.weight(.medium))
                .foregroundStyle(SeeCueColor.accent)
                .frame(width: 26)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 6) {
                    Text(title)
                        .font(.body)
                        .foregroundStyle(SeeCueColor.fg)
                    if let badgeColor {
                        Circle()
                            .fill(badgeColor)
                            .frame(width: 7, height: 7)
                    }
                }
                Text(subtitle)
                    .font(.caption.monospacedDigit())
                    .foregroundStyle(SeeCueColor.fgMuted)
            }
        }
        .padding(.vertical, 2)
    }
    #endif

    // MARK: - macOS Layout (4-Segment Direct Switch)

    #if os(macOS)
    private var macOSSettingsRoot: some View {
        Group {
            switch store.activeSettingsSection {
            case .ai:
                AIConnectionSettingsView(store: store)
            case .deepDive:
                DeepDiveSettingsView(store: store)
            case .backup:
                BackupMigrationView(store: store)
            case .storage:
                StorageMoreSettingsView(store: store)
            }
        }
        .background(SeeCueColor.canvas)
        .navigationTitle("设置")
        .navigationSubtitle(AppVersionInfo.current.compactDisplay)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Picker("设置分区", selection: $store.activeSettingsSection.animation(SeeCueMotion.snappy(reduceMotion, duration: 0.22))) {
                    ForEach(SectionTab.allCases) { tab in
                        Text(tab.rawValue).tag(tab)
                    }
                }
                .pickerStyle(.segmented)
                .frame(minWidth: 340)
            }
        }
    }
    #endif
}

// MARK: - AI Connection Settings

struct AIConnectionSettingsView: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    @State private var draftConfig: AIConfiguration = .default
    @State private var newDeepseekKey = ""
    @State private var newVisionKey = ""
    @State private var hasHydrated = false
    @State private var isSaving = false
    @State private var isTestingChat = false
    @State private var isTestingVision = false
    @State private var testMessage: String?
    @State private var testOK: Bool?
    @State private var saveErrorMessage: String?
    @State private var maskedDeepseek: String?
    @State private var maskedVision: String?
    @State private var showUnsavedConfirm = false
    @State private var showClearDeepseekConfirm = false
    @State private var showClearVisionConfirm = false

    private var isDirty: Bool {
        guard hasHydrated else { return false }
        return draftConfig != store.aiConfig
            || !newDeepseekKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !newVisionKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        Form {
            Section {
                Picker("服务预设", selection: $draftConfig.providerPreset) {
                    ForEach(AIProviderPreset.allCases) { preset in
                        Text(preset.displayName).tag(preset)
                    }
                }
                .tint(SeeCueColor.accent)

                TextField("服务地址", text: $draftConfig.baseURL, prompt: Text("https://api.deepseek.com"))
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    .keyboardType(.URL)
                    #endif
                    .autocorrectionDisabled()

                TextField("聊天模型", text: $draftConfig.chatModel, prompt: Text("deepseek-chat"))
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .autocorrectionDisabled()

                TextField("思考模型", text: $draftConfig.reasonerModel, prompt: Text("deepseek-reasoner"))
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .autocorrectionDisabled()

                SecureField(
                    "主钥匙",
                    text: $newDeepseekKey,
                    prompt: Text(maskedDeepseek.map { "已存：\($0)（留空不变）" } ?? "输入主 API Key")
                )
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled()

                HStack(spacing: 12) {
                    Button {
                        Task { await runTest(target: .chat) }
                    } label: {
                        HStack {
                            if isTestingChat { ProgressView().controlSize(.small) }
                            Text("测试文字连接")
                        }
                    }
                    .buttonStyle(.glass)
                    .disabled(isTestingChat)

                    if maskedDeepseek != nil {
                        Button("清除已存钥匙", role: .destructive) {
                            showClearDeepseekConfirm = true
                        }
                        .font(.footnote)
                    }
                }
            } header: {
                Text("主服务（文字读心）")
            } footer: {
                Text("DeepSeek 官方钥匙可同时用于文字读心与看图识别，保存在本机系统钥匙串中。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Toggle("开启看图识别", isOn: $draftConfig.visionEnabled)
                    .tint(SeeCueColor.accent)

                if draftConfig.visionEnabled {
                    TextField("看图地址", text: $draftConfig.visionBaseURL, prompt: Text("留空则跟随主服务"))
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        .keyboardType(.URL)
                        #endif
                        .autocorrectionDisabled()

                    TextField("看图模型", text: $draftConfig.visionModel, prompt: Text("留空自动选择"))
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                        .autocorrectionDisabled()

                    SecureField(
                        "看图钥匙",
                        text: $newVisionKey,
                        prompt: Text(maskedVision.map { "已存：\($0)（留空不变）" } ?? "独立看图钥匙（选填）")
                    )
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .autocorrectionDisabled()

                    HStack(spacing: 12) {
                        Button {
                            Task { await runTest(target: .vision) }
                        } label: {
                            HStack {
                                if isTestingVision { ProgressView().controlSize(.small) }
                                Text("测试看图连接")
                            }
                        }
                        .buttonStyle(.glass)
                        .disabled(isTestingVision)

                        if maskedVision != nil {
                            Button("清除已存钥匙", role: .destructive) {
                                showClearVisionConfirm = true
                            }
                            .font(.footnote)
                        }
                    }
                }
            } header: {
                Text("看图能力（截图解析）")
            } footer: {
                Text("若看图服务地址与主服务不同，必须单独填写看图钥匙，避免混用主钥匙。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            if let saveErrorMessage, !saveErrorMessage.isEmpty {
                Section {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .foregroundStyle(SeeCueColor.danger)
                        Text(saveErrorMessage)
                            .font(.footnote)
                            .foregroundStyle(SeeCueColor.danger)
                    }
                }
                .listRowBackground(Color.clear)
            }

            if let testMessage, let testOK {
                Section {
                    HStack(spacing: 8) {
                        Image(systemName: testOK ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                            .foregroundStyle(testOK ? SeeCueColor.success : SeeCueColor.danger)
                        Text(testMessage)
                            .font(.footnote)
                            .foregroundStyle(testOK ? SeeCueColor.success : SeeCueColor.danger)
                    }
                }
                .listRowBackground(Color.clear)
            }
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        .navigationTitle("AI 连接")
        .inlineNavigationTitle()
        #if os(iOS)
        .navigationBarBackButtonHidden(isDirty)
        .toolbar {
            if isDirty {
                ToolbarItem(placement: .topBarLeading) {
                    Button("返回") {
                        showUnsavedConfirm = true
                    }
                }
            }
        }
        .safeAreaInset(edge: .bottom) {
            if isDirty {
                GlassEffectContainer {
                    HStack(spacing: 12) {
                        Button("放弃") {
                            syncFromStore(force: true)
                        }
                        .buttonStyle(.glass)

                        Button {
                            Task { await performSave() }
                        } label: {
                            if isSaving {
                                ProgressView().controlSize(.small)
                            } else {
                                Text("保存")
                            }
                        }
                        .buttonStyle(.glassProminent)
                        .disabled(isSaving)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 10)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        #else
        .toolbar {
            if isDirty {
                ToolbarItem(placement: .primaryAction) {
                    Button("放弃") { syncFromStore(force: true) }
                }
                ToolbarSpacer(.fixed, placement: .primaryAction)
                ToolbarItem(placement: .primaryAction) {
                    Button("保存") {
                        Task { await performSave() }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(isSaving)
                }
            }
        }
        #endif
        .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.25), value: isDirty)
        .confirmationDialog("清除已存的主 API Key？", isPresented: $showClearDeepseekConfirm, titleVisibility: .visible) {
            Button("清除主钥匙", role: .destructive) {
                Task {
                    try? await store.deleteAISecret(for: .deepseekApiKey)
                    maskedDeepseek = try? await store.secretStore.maskedSecret(for: .deepseekApiKey)
                    saveErrorMessage = nil
                }
            }
            Button("取消", role: .cancel) {}
        }
        .confirmationDialog("清除已存的看图 API Key？", isPresented: $showClearVisionConfirm, titleVisibility: .visible) {
            Button("清除看图钥匙", role: .destructive) {
                Task {
                    try? await store.deleteAISecret(for: .visionApiKey)
                    maskedVision = try? await store.secretStore.maskedSecret(for: .visionApiKey)
                    saveErrorMessage = nil
                }
            }
            Button("取消", role: .cancel) {}
        }
        .confirmationDialog("有未保存的 AI 配置改动", isPresented: $showUnsavedConfirm, titleVisibility: .visible) {
            Button("保存并离开") {
                Task {
                    if await performSave() {
                        dismiss()
                    }
                }
            }
            Button("放弃改动并离开", role: .destructive) {
                syncFromStore(force: true)
                dismiss()
            }
            Button("留在此页", role: .cancel) {}
        }
        .task {
            syncFromStore(force: !hasHydrated)
            maskedDeepseek = try? await store.secretStore.maskedSecret(for: .deepseekApiKey)
            maskedVision = try? await store.secretStore.maskedSecret(for: .visionApiKey)
        }
        #if os(macOS)
        .onReceive(NotificationCenter.default.publisher(for: .seeCueSaveRequested)) { _ in
            guard store.activeTab == .settings, isDirty, !isSaving else { return }
            Task { await performSave() }
        }
        #endif
    }

    private func syncFromStore(force: Bool) {
        guard force || !hasHydrated else { return }
        draftConfig = store.aiConfig
        newDeepseekKey = ""
        newVisionKey = ""
        saveErrorMessage = nil
        hasHydrated = true
    }

    @discardableResult
    private func performSave() async -> Bool {
        isSaving = true
        saveErrorMessage = nil
        defer { isSaving = false }
        let dk = newDeepseekKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let vk = newVisionKey.trimmingCharacters(in: .whitespacesAndNewlines)
        do {
            try await store.saveAISettings(
                config: draftConfig,
                deepseekKey: dk.isEmpty ? nil : dk,
                visionKey: vk.isEmpty ? nil : vk
            )
            newDeepseekKey = ""
            newVisionKey = ""
            draftConfig = store.aiConfig
            maskedDeepseek = try? await store.secretStore.maskedSecret(for: .deepseekApiKey)
            maskedVision = try? await store.secretStore.maskedSecret(for: .visionApiKey)
            return true
        } catch {
            saveErrorMessage = error.localizedDescription
            store.showToast(error.localizedDescription, tone: .error)
            PlatformHaptics.warning()
            return false
        }
    }

    private func runTest(target: ConnectionTestTarget) async {
        if isDirty {
            let saved = await performSave()
            guard saved else { return }
        }
        if target == .chat { isTestingChat = true } else { isTestingVision = true }
        defer {
            if target == .chat { isTestingChat = false } else { isTestingVision = false }
        }
        do {
            let result = try await store.testAIConnection(target: target)
            testOK = result.ok
            testMessage = result.ok ? "连接成功（\(result.latencyMs) ms · \(result.model)）" : result.message
            if result.ok { PlatformHaptics.success() } else { PlatformHaptics.warning() }
        } catch {
            testOK = false
            testMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}

// MARK: - Deep Dive Policy Settings

struct DeepDiveSettingsView: View {
    @Bindable var store: AppStore
    @State private var policy: SocialDeepDivePolicy = .default
    @State private var hasHydrated = false

    var body: some View {
        Form {
            Section {
                Toggle("自动细读重点配图", isOn: $policy.enabled)
                    .tint(SeeCueColor.accent)

                Stepper(value: $policy.maxItemsPerSnapshot, in: 1...20) {
                    LabeledContent("每次细读作品数", value: "\(policy.maxItemsPerSnapshot) 条")
                        .monospacedDigit()
                }

                Stepper(value: $policy.maxImagesPerItem, in: 1...6) {
                    LabeledContent("每条最多看图数", value: "\(policy.maxImagesPerItem) 张")
                        .monospacedDigit()
                }

                Toggle("截取视频关键画面", isOn: $policy.enableVideoFrameCapture)
                    .tint(SeeCueColor.accent)

                if policy.enableVideoFrameCapture {
                    Stepper(value: $policy.maxFramesPerVideo, in: 1...6) {
                        LabeledContent("每个视频截帧数", value: "\(policy.maxFramesPerVideo) 帧")
                            .monospacedDigit()
                    }
                }
            } footer: {
                Text("调小数量可以更快完成读取，也更省 AI 用量。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Button("清除社交平台登录状态", role: .destructive) {
                    Task {
                        try? await store.socialCollector.clearSessionData(for: nil)
                        store.showToast("已清除本机社交平台登录状态", tone: .success)
                    }
                }
            } footer: {
                Text("登录状态仅留在当前设备，绝不会随备份数据包导出。")
                    .font(.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        .navigationTitle("读 TA 主页")
        .inlineNavigationTitle()
        .onAppear {
            if !hasHydrated {
                policy = store.deepDivePolicy
                hasHydrated = true
            }
        }
        .onChange(of: policy) { _, newValue in
            guard hasHydrated, newValue != store.deepDivePolicy else { return }
            Task { await store.saveDeepDivePolicy(newValue) }
        }
        .onChange(of: store.deepDivePolicy) { _, newValue in
            if policy != newValue {
                policy = newValue
            }
        }
    }
}

// MARK: - Storage & More Settings

struct StorageMoreSettingsView: View {
    @Bindable var store: AppStore
    @State private var stats: DatabaseStats?

    var body: some View {
        Form {
            #if os(macOS)
            Section("外观主题") {
                Picker("主题", selection: Binding(
                    get: { store.themePreference },
                    set: { newPref in Task { await store.setTheme(newPref) } }
                )) {
                    ForEach(ThemePreference.allCases) { pref in
                        Text(pref.displayName).tag(pref)
                    }
                }
                .pickerStyle(.segmented)
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
            #endif

            Section("本机存储概览") {
                if let stats {
                    statRow("联系人", value: "\(stats.contactsCount) 位")
                    statRow("印象条目", value: "\(stats.traitsCount) 条")
                    statRow("聊天会话", value: "\(stats.sessionsCount) 段")
                    statRow("记住的小事", value: "\(stats.factsCount) 条")
                    statRow("提词记录", value: "\(stats.simulationsCount) 次")
                    statRow("本地数据库", value: BackupFormatters.bytes(stats.databaseBytes))
                    statRow("本地图片", value: BackupFormatters.bytes(stats.uploadsBytes))
                } else {
                    ProgressView()
                }

                #if os(macOS)
                Button {
                    NSWorkspace.shared.open(AppPaths.default.rootDirectory)
                } label: {
                    Label("在 Finder 中打开数据目录", systemImage: "folder")
                }
                #endif
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)

            #if os(macOS)
            Section {
                Button {
                    store.showOnboardingSheet = true
                } label: {
                    Label("重看新手引导", systemImage: "sparkles")
                        .foregroundStyle(SeeCueColor.accent)
                }
                NavigationLink {
                    GuideNativeView(store: store)
                } label: {
                    Label("使用文档", systemImage: "book")
                }
                NavigationLink {
                    AboutNativeView(initialTab: store.activeAboutTab)
                        .id(store.activeAboutTab)
                } label: {
                    Label("关于与隐私", systemImage: "hand.raised")
                }
            } header: {
                Text("帮助与信息")
            } footer: {
                CopyableVersionFooter()
            }
            .listRowBackground(Color.clear)
            .listRowSeparatorTint(SeeCueColor.line)
            #endif
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        .navigationTitle("存储与更多")
        .inlineNavigationTitle()
        .task {
            stats = try? await store.repository.databaseStats()
        }
    }

    private func statRow(_ title: String, value: String) -> some View {
        LabeledContent(title) {
            Text(value)
                .monospacedDigit()
                .foregroundStyle(SeeCueColor.fgSecondary)
        }
    }
}
