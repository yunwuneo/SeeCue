import SwiftUI
#if os(macOS)
import AppKit
#endif

// MARK: - Plan B Shared Settings Components

enum SettingsBadgeTone {
    case accent
    case success
    case info
    case sand
    case warning
    case muted

    var foreground: Color {
        switch self {
        case .accent: return SeeCueColor.accent
        case .success: return SeeCueColor.success
        case .info: return SeeCueColor.info
        case .sand: return SeeCueColor.sand
        case .warning: return SeeCueColor.warning
        case .muted: return SeeCueColor.fgMuted
        }
    }

    var background: Color {
        switch self {
        case .accent: return SeeCueColor.accentSoft
        case .success: return SeeCueColor.successSoft
        case .info: return SeeCueColor.infoSoft
        case .sand: return SeeCueColor.sandSoft
        case .warning: return SeeCueColor.warningSoft
        case .muted: return SeeCueColor.surface2
        }
    }
}

/// 低饱和暖纸语义图标块（iOS 26×26 / macOS 22×22）。
struct SettingsIconBadge: View {
    let symbol: String
    let tone: SettingsBadgeTone
    var size: CGFloat = 26
    var iconSize: CGFloat = 12.5

    var body: some View {
        let cornerRadius = size * (7.0 / 26.0)
        RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
            .fill(tone.background)
            .frame(width: size, height: size)
            .overlay {
                Image(systemName: symbol)
                    .font(.system(size: iconSize, weight: .medium))
                    .foregroundStyle(tone.foreground)
            }
            .accessibilityHidden(true)
    }
}

/// 跨平台设置表单字号（iOS 保持精致紧凑比例，macOS 防止 TextField/辅助字号掉到 10pt）。
enum SettingsFont {
    #if os(iOS)
    static let rowTitle: Font = .subheadline
    static let rowTitleMedium: Font = .subheadline.weight(.medium)
    static let value: Font = .footnote
    static let valueMedium: Font = .footnote.weight(.medium)
    static let valueMono: Font = .footnote.monospaced()
    static let valueDigits: Font = .footnote.monospacedDigit()
    static let caption: Font = .caption
    static let captionMedium: Font = .caption.weight(.medium)
    static let captionMono: Font = .caption.monospaced()
    static let captionDigits: Font = .caption.monospacedDigit()
    static let sectionHeader: Font = .caption.weight(.medium)
    #else
    static let rowTitle: Font = .body
    static let rowTitleMedium: Font = .body.weight(.medium)
    static let value: Font = .callout
    static let valueMedium: Font = .callout.weight(.medium)
    static let valueMono: Font = .callout.monospaced()
    static let valueDigits: Font = .callout.monospacedDigit()
    static let caption: Font = .subheadline
    static let captionMedium: Font = .subheadline.weight(.medium)
    static let captionMono: Font = .subheadline.monospaced()
    static let captionDigits: Font = .subheadline.monospacedDigit()
    static let sectionHeader: Font = .subheadline.weight(.medium)
    #endif
}

/// 收敛字号的分组标题（iOS 12pt / macOS 11pt medium，避免系统粗大标题）。
struct SettingsSectionHeader: View {
    let title: String

    var body: some View {
        Text(title)
            .font(SettingsFont.sectionHeader)
            .foregroundStyle(SeeCueColor.fgSubtle)
            .textCase(nil)
    }
}

/// 极简语义状态微点（默认 6pt）。
struct SettingsStatusDot: View {
    let color: Color
    var size: CGFloat = 6

    var body: some View {
        Circle()
            .fill(color)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// 紧凑状态胶囊（子页面顶栏与 macOS 内容头复用）。
struct SettingsStatusPill: View {
    let text: String
    let foreground: Color
    let background: Color
    var dotColor: Color? = nil

    var body: some View {
        HStack(spacing: 5) {
            if let dotColor {
                SettingsStatusDot(color: dotColor, size: 5.5)
            }
            Text(text)
                .font(.caption2.weight(.medium).monospacedDigit())
                .lineLimit(1)
        }
        .foregroundStyle(foreground)
        .padding(.horizontal, 8)
        .padding(.vertical, 3.5)
        .background(background, in: Capsule())
    }
}

/// 设置模块共享状态文案计算（确保 iOS / macOS 语义完全一致）。
@MainActor
enum SettingsStatusSummary {
    struct BackupDisplay {
        let shortLabel: String
        let identityText: String
        let pillText: String
        let symbol: String
        let dotColor: Color?
        let pillForeground: Color
        let pillBackground: Color
    }

    static func aiShortLabel(store: AppStore) -> String {
        guard store.aiStatus.deepseekConfigured else { return "未填写" }
        return store.aiConfig.providerPreset == .deepseek ? "DeepSeek" : "自定义"
    }

    static func aiPillText(store: AppStore) -> String {
        guard store.aiStatus.deepseekConfigured else { return "未填写 API Key" }
        return "已连接 · \(aiShortLabel(store: store))"
    }

    static func deepDiveShortLabel(store: AppStore) -> String {
        guard store.deepDivePolicy.enabled else { return "已关闭" }
        return "\(store.deepDivePolicy.maxItemsPerSnapshot) 条"
    }

    static func deepDivePillText(store: AppStore) -> String {
        guard store.deepDivePolicy.enabled else { return "已关闭" }
        return "每次 \(store.deepDivePolicy.maxItemsPerSnapshot) 条"
    }

    static func backupDisplay(store: AppStore) -> BackupDisplay {
        let coordinator = store.syncCoordinator
        if !coordinator.capabilityStatus.isAvailable {
            return BackupDisplay(
                shortLabel: "仅本机",
                identityText: "仅本机",
                pillText: "仅本机备份",
                symbol: "icloud",
                dotColor: nil,
                pillForeground: SeeCueColor.fgMuted,
                pillBackground: SeeCueColor.surface2
            )
        }
        switch coordinator.snapshot.phase {
        case .disabled:
            return BackupDisplay(
                shortLabel: "仅本机",
                identityText: "仅本机",
                pillText: "仅本机备份",
                symbol: "icloud",
                dotColor: nil,
                pillForeground: SeeCueColor.fgMuted,
                pillBackground: SeeCueColor.surface2
            )
        case .initialMerging, .syncing:
            return BackupDisplay(
                shortLabel: "同步中…",
                identityText: "iCloud 同步中",
                pillText: "同步中…",
                symbol: "icloud.and.arrow.up",
                dotColor: SeeCueColor.accent,
                pillForeground: SeeCueColor.accent,
                pillBackground: SeeCueColor.accentSoft
            )
        case .synced:
            return BackupDisplay(
                shortLabel: "已同步",
                identityText: "iCloud 已同步",
                pillText: "iCloud 已同步",
                symbol: "checkmark.icloud",
                dotColor: SeeCueColor.success,
                pillForeground: SeeCueColor.success,
                pillBackground: SeeCueColor.successSoft
            )
        case .pending(let count, let isOffline):
            if isOffline && count > 0 {
                return BackupDisplay(
                    shortLabel: "待同步",
                    identityText: "iCloud 待同步",
                    pillText: "离线 · 待同步",
                    symbol: "icloud.slash",
                    dotColor: SeeCueColor.warning,
                    pillForeground: SeeCueColor.warning,
                    pillBackground: SeeCueColor.warningSoft
                )
            } else if isOffline {
                return BackupDisplay(
                    shortLabel: "待同步",
                    identityText: "iCloud 离线",
                    pillText: "当前离线",
                    symbol: "icloud.slash",
                    dotColor: SeeCueColor.warning,
                    pillForeground: SeeCueColor.warning,
                    pillBackground: SeeCueColor.warningSoft
                )
            } else if count > 0 {
                return BackupDisplay(
                    shortLabel: "待同步",
                    identityText: "iCloud 待同步",
                    pillText: "待同步 \(count) 项",
                    symbol: "icloud.and.arrow.up",
                    dotColor: SeeCueColor.warning,
                    pillForeground: SeeCueColor.warning,
                    pillBackground: SeeCueColor.warningSoft
                )
            } else {
                return BackupDisplay(
                    shortLabel: "已同步",
                    identityText: "iCloud 已同步",
                    pillText: "iCloud 已就绪",
                    symbol: "checkmark.icloud",
                    dotColor: SeeCueColor.success,
                    pillForeground: SeeCueColor.success,
                    pillBackground: SeeCueColor.successSoft
                )
            }
        case .unavailable:
            return BackupDisplay(
                shortLabel: "暂不可用",
                identityText: "iCloud 暂不可用",
                pillText: "iCloud 暂不可用",
                symbol: "icloud.slash",
                dotColor: SeeCueColor.warning,
                pillForeground: SeeCueColor.warning,
                pillBackground: SeeCueColor.warningSoft
            )
        case .failed(let failure):
            let isSevere: Bool
            switch failure.kind {
            case .credentialsExpired, .schemaMismatch, .other:
                isSevere = true
            case .quotaExceeded, .network, .rateLimited, .localBusy:
                isSevere = false
            }
            let color = isSevere ? SeeCueColor.danger : SeeCueColor.warning
            let soft = isSevere ? SeeCueColor.dangerSoft : SeeCueColor.warningSoft
            return BackupDisplay(
                shortLabel: "同步异常",
                identityText: "iCloud 同步异常",
                pillText: "同步异常",
                symbol: "exclamationmark.icloud",
                dotColor: color,
                pillForeground: color,
                pillBackground: soft
            )
        }
    }

    static func identitySubtitle(store: AppStore) -> String {
        let aiPart = store.aiStatus.deepseekConfigured
            ? (store.aiConfig.providerPreset == .deepseek ? "DeepSeek" : "自定义 AI")
            : "未填写 API Key"
        let syncPart = backupDisplay(store: store).identityText
        return "\(aiPart) · \(syncPart)"
    }

    static func storageTotalLabel(stats: DatabaseStats?) -> String {
        guard let stats else { return "本机数据" }
        return BackupFormatters.bytes(stats.databaseBytes + stats.uploadsBytes)
    }
}

// MARK: - Settings Root View (Adaptive iOS / macOS)

public struct SettingsRootView: View {
    @Bindable var store: AppStore
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var storageStats: DatabaseStats?
    #if os(macOS)
    @State private var hoveredTab: SectionTab?
    @State private var isHoveringIdentity = false
    @State private var hasUnsavedAIChanges = false
    @State private var pendingMacSection: SectionTab?
    @State private var showMacUnsavedAIConfirm = false
    @State private var aiExternalSaveRequestToken = 0
    #endif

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
            case .backup: return "icloud"
            case .storage: return "folder"
            }
        }

        var badgeTone: SettingsBadgeTone {
            switch self {
            case .ai: return .accent
            case .deepDive: return .success
            case .backup: return .info
            case .storage: return .sand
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

    private func refreshStorageStats() async {
        storageStats = try? await store.repository.databaseStats()
    }

    // MARK: - iOS Layout (Plan B: Warm Light Card)

    #if os(iOS)
    private var iOSSettingsRoot: some View {
        let backup = SettingsStatusSummary.backupDisplay(store: store)
        return NavigationStack(path: $store.settingsNavigationPath) {
            List {
                // Section 1: 顶部 SeeCue 身份卡
                Section {
                    NavigationLink(value: SettingsRoute.about(tab: .about)) {
                        HStack(spacing: 11) {
                            RoundedRectangle(cornerRadius: 9.5, style: .continuous)
                                .fill(SeeCueColor.surface)
                                .frame(width: 38, height: 38)
                                .overlay {
                                    SeeCueCatHeadView(mood: .idle, size: 26)
                                }
                                .overlay {
                                    RoundedRectangle(cornerRadius: 9.5, style: .continuous)
                                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                                }

                            VStack(alignment: .leading, spacing: 2.5) {
                                HStack(spacing: 6) {
                                    Text("SeeCue")
                                        .font(.callout.weight(.semibold))
                                        .foregroundStyle(SeeCueColor.fg)

                                    Text("v\(AppVersionInfo.current.marketingVersion)")
                                        .font(.caption2.weight(.medium).monospacedDigit())
                                        .foregroundStyle(SeeCueColor.accentFg)
                                        .padding(.horizontal, 6)
                                        .padding(.vertical, 1.5)
                                        .background(SeeCueColor.accentSoft, in: Capsule())
                                        .overlay {
                                            Capsule()
                                                .strokeBorder(SeeCueColor.accentBorder, lineWidth: 0.7)
                                        }
                                }

                                Text(SettingsStatusSummary.identitySubtitle(store: store))
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(SeeCueColor.fgMuted)
                                    .lineLimit(1)
                            }
                        }
                        .padding(.vertical, 2)
                    }
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)

                // Section 2: 独立轻量同步 / 备份入口条
                Section {
                    NavigationLink(value: SettingsRoute.backup) {
                        settingsRow(
                            title: "数据与备份",
                            symbol: backup.symbol,
                            tone: .info,
                            trailingText: backup.shortLabel,
                            dotColor: backup.dotColor
                        )
                    }
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)

                // Section 3: 核心功能
                Section {
                    NavigationLink(value: SettingsRoute.ai) {
                        settingsRow(
                            title: "AI 连接",
                            symbol: "key",
                            tone: .accent,
                            trailingText: SettingsStatusSummary.aiShortLabel(store: store),
                            dotColor: store.aiStatus.deepseekConfigured ? SeeCueColor.success : SeeCueColor.warning
                        )
                    }

                    NavigationLink(value: SettingsRoute.deepDive) {
                        settingsRow(
                            title: "读 TA 主页",
                            symbol: "globe",
                            tone: .success,
                            trailingText: SettingsStatusSummary.deepDiveShortLabel(store: store)
                        )
                    }

                    NavigationLink(value: SettingsRoute.storage) {
                        settingsRow(
                            title: "存储与更多",
                            symbol: "folder",
                            tone: .sand,
                            trailingText: SettingsStatusSummary.storageTotalLabel(stats: storageStats)
                        )
                    }
                } header: {
                    SettingsSectionHeader(title: "核心功能")
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)

                // Section 4: 外观与帮助
                Section {
                    HStack(spacing: 11) {
                        SettingsIconBadge(symbol: "circle.lefthalf.filled", tone: .warning)
                        Text("外观主题")
                            .font(.subheadline)
                            .foregroundStyle(SeeCueColor.fg)
                        Spacer(minLength: 6)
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
                        .labelsHidden()
                        .pickerStyle(.menu)
                        .font(.footnote)
                        .tint(SeeCueColor.fgMuted)
                    }
                    .padding(.vertical, 1)

                    NavigationLink(value: SettingsRoute.guide(section: nil)) {
                        settingsRow(
                            title: "使用文档",
                            symbol: "book",
                            tone: .info
                        )
                    }

                    Button {
                        store.showOnboardingSheet = true
                    } label: {
                        HStack(spacing: 11) {
                            SettingsIconBadge(symbol: "sparkles", tone: .accent)
                            Text("重看新手引导")
                                .font(.subheadline)
                                .foregroundStyle(SeeCueColor.fg)
                            Spacer(minLength: 6)
                            Image(systemName: "chevron.right")
                                .font(.system(size: 11, weight: .semibold))
                                .foregroundStyle(SeeCueColor.fgSubtle.opacity(0.55))
                        }
                        .padding(.vertical, 1)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                } header: {
                    SettingsSectionHeader(title: "外观与帮助")
                } footer: {
                    CopyableVersionFooter(alignment: .center)
                        .padding(.top, 6)
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)
            }
            .listStyle(.insetGrouped)
            .listSectionSpacing(12)
            .contentMargins(.top, 8, for: .scrollContent)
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
                    AboutNativeView(
                        initialTab: tab,
                        onOpenPrivacySettings: {
                            store.settingsNavigationPath = [.storage]
                        }
                    )
                        .id(tab)
                }
            }
            .task {
                await refreshStorageStats()
            }
            .onChange(of: store.settingsNavigationPath) { _, newPath in
                if newPath.isEmpty {
                    Task { await refreshStorageStats() }
                }
            }
            .onChange(of: store.contacts.count) { _, _ in
                Task { await refreshStorageStats() }
            }
            .onChange(of: store.selfProfileExternalSyncToken) { _, _ in
                Task { await refreshStorageStats() }
            }
            .onChange(of: store.syncCoordinator.snapshot.phase) { _, _ in
                Task { await refreshStorageStats() }
            }
        }
    }

    private func settingsRow(
        title: String,
        symbol: String,
        tone: SettingsBadgeTone,
        trailingText: String? = nil,
        dotColor: Color? = nil
    ) -> some View {
        HStack(spacing: 11) {
            SettingsIconBadge(symbol: symbol, tone: tone)
            Text(title)
                .font(.subheadline)
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
            Spacer(minLength: 6)
            if dotColor != nil || trailingText != nil {
                HStack(spacing: 5) {
                    if let dotColor {
                        SettingsStatusDot(color: dotColor)
                    }
                    if let trailingText {
                        Text(trailingText)
                            .font(.footnote.monospacedDigit())
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .lineLimit(1)
                    }
                }
            }
        }
        .padding(.vertical, 1)
    }
    #endif

    // MARK: - macOS Layout (Plan B: Narrow Left Sidebar + Right Content)

    #if os(macOS)
    private var macOSSettingsRoot: some View {
        HStack(spacing: 0) {
            macSidebar
                .frame(width: 212)
                .frame(maxHeight: .infinity)
                .background(SeeCueColor.surface)

            HairlineDivider(axis: .vertical)

            VStack(spacing: 0) {
                macContentHeader
                HairlineDivider()
                macDetailContent
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(SeeCueColor.canvas)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .navigationTitle("设置")
        .navigationSubtitle(AppVersionInfo.current.compactDisplay)
        .task {
            await refreshStorageStats()
        }
        .onChange(of: store.activeSettingsSection) { _, _ in
            pendingMacSection = nil
            showMacUnsavedAIConfirm = false
            Task { await refreshStorageStats() }
        }
        .onChange(of: store.contacts.count) { _, _ in
            Task { await refreshStorageStats() }
        }
        .onChange(of: store.selfProfileExternalSyncToken) { _, _ in
            Task { await refreshStorageStats() }
        }
        .onChange(of: store.syncCoordinator.snapshot.phase) { _, _ in
            Task { await refreshStorageStats() }
        }
        .confirmationDialog("有未保存的 AI 配置改动", isPresented: $showMacUnsavedAIConfirm, titleVisibility: .visible) {
            Button("保存并切换") {
                aiExternalSaveRequestToken += 1
            }
            Button("放弃改动并切换", role: .destructive) {
                hasUnsavedAIChanges = false
                if let target = pendingMacSection {
                    pendingMacSection = nil
                    withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                        store.activeSettingsSection = target
                    }
                }
            }
            Button("留在此页", role: .cancel) {
                pendingMacSection = nil
            }
        }
    }

    private var macSidebar: some View {
        let backup = SettingsStatusSummary.backupDisplay(store: store)
        return VStack(alignment: .leading, spacing: 0) {
            // 顶部紧凑身份头（点击打开关于与隐私）
            Button {
                store.activeAboutTab = .about
                store.showMacAboutSheet = true
            } label: {
                HStack(spacing: 9) {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(SeeCueColor.elevated)
                        .frame(width: 30, height: 30)
                        .overlay {
                            SeeCueCatHeadView(mood: .idle, size: 21)
                        }
                        .overlay {
                            RoundedRectangle(cornerRadius: 8, style: .continuous)
                                .strokeBorder(SeeCueColor.line, lineWidth: 1)
                        }

                    VStack(alignment: .leading, spacing: 1.5) {
                        HStack(spacing: 5) {
                            Text("SeeCue")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(SeeCueColor.fg)
                            Text("v\(AppVersionInfo.current.marketingVersion)")
                                .font(.system(size: 10, weight: .medium).monospacedDigit())
                                .foregroundStyle(SeeCueColor.accentFg)
                                .padding(.horizontal, 5)
                                .padding(.vertical, 1)
                                .background(SeeCueColor.accentSoft, in: Capsule())
                        }
                        Text("关于与隐私")
                            .font(.caption2)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }

                    Spacer(minLength: 2)
                }
                .padding(.horizontal, 7)
                .padding(.vertical, 6)
                .background(
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .fill(isHoveringIdentity ? SeeCueColor.surface2.opacity(0.65) : .clear)
                )
                .contentShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
            }
            .buttonStyle(.plain)
            .onHover { isHoveringIdentity = $0 }

            HairlineDivider()
                .padding(.vertical, 10)
                .padding(.horizontal, 4)

            // 4 大分区导航
            VStack(spacing: 3) {
                ForEach(SectionTab.allCases) { tab in
                    macSidebarNavButton(tab: tab, backup: backup)
                }
            }

            Spacer(minLength: 8)

            // 底部辅助区
            HairlineDivider()
                .padding(.bottom, 8)
                .padding(.horizontal, 4)

            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 12) {
                    Button {
                        store.showMacGuideSheet = true
                    } label: {
                        Label("使用文档", systemImage: "book")
                            .font(.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                    .buttonStyle(.plain)

                    Spacer(minLength: 4)

                    Button {
                        store.showOnboardingSheet = true
                    } label: {
                        Text("重看引导")
                            .font(.caption.weight(.medium))
                            .foregroundStyle(SeeCueColor.accentFg)
                    }
                    .buttonStyle(.plain)
                }
                .padding(.horizontal, 6)
                .padding(.vertical, 2)

                CopyableVersionFooter(alignment: .leading)
                    .padding(.horizontal, 6)
            }
        }
        .padding(.horizontal, 10)
        .padding(.top, 12)
        .padding(.bottom, 10)
    }

    private func macSidebarNavButton(tab: SectionTab, backup: SettingsStatusSummary.BackupDisplay) -> some View {
        let isSelected = store.activeSettingsSection == tab
        let isHovered = hoveredTab == tab
        let symbol = tab == .backup ? backup.symbol : tab.symbolName

        return Button {
            guard tab != store.activeSettingsSection else { return }
            if store.activeSettingsSection == .ai && hasUnsavedAIChanges {
                pendingMacSection = tab
                showMacUnsavedAIConfirm = true
                return
            }
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                store.activeSettingsSection = tab
            }
        } label: {
            HStack(spacing: 8) {
                SettingsIconBadge(symbol: symbol, tone: tab.badgeTone, size: 22, iconSize: 11)

                Text(tab.rawValue)
                    .font(.subheadline.weight(isSelected ? .medium : .regular))
                    .foregroundStyle(isSelected ? SeeCueColor.fg : SeeCueColor.fgSecondary)
                    .lineLimit(1)

                Spacer(minLength: 4)

                switch tab {
                case .ai:
                    SettingsStatusDot(color: store.aiStatus.deepseekConfigured ? SeeCueColor.success : SeeCueColor.warning)
                case .deepDive:
                    Text(SettingsStatusSummary.deepDiveShortLabel(store: store))
                        .font(.caption2.monospacedDigit())
                        .foregroundStyle(SeeCueColor.fgSubtle)
                case .backup:
                    if let dotColor = backup.dotColor {
                        SettingsStatusDot(color: dotColor)
                    }
                case .storage:
                    if let stats = storageStats {
                        Text(BackupFormatters.bytes(stats.databaseBytes + stats.uploadsBytes))
                            .font(.caption2.monospacedDigit())
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .background {
                RoundedRectangle(cornerRadius: 8, style: .continuous)
                    .fill(
                        isSelected
                            ? SeeCueColor.elevated
                            : (isHovered ? SeeCueColor.surface2.opacity(0.6) : .clear)
                    )
            }
            .overlay {
                if isSelected {
                    RoundedRectangle(cornerRadius: 8, style: .continuous)
                        .strokeBorder(SeeCueColor.line, lineWidth: 1)
                }
            }
            .contentShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
        }
        .buttonStyle(.plain)
        .onHover { hovering in
            hoveredTab = hovering ? tab : (hoveredTab == tab ? nil : hoveredTab)
        }
    }

    private var macContentHeader: some View {
        let tab = store.activeSettingsSection
        let backup = SettingsStatusSummary.backupDisplay(store: store)
        let headerSymbol = tab == .backup ? backup.symbol : tab.symbolName

        return HStack(spacing: 10) {
            SettingsIconBadge(symbol: headerSymbol, tone: tab.badgeTone, size: 24, iconSize: 12)

            Text(tab.rawValue)
                .font(.headline.weight(.semibold))
                .foregroundStyle(SeeCueColor.fg)

            Spacer(minLength: 8)

            switch tab {
            case .ai:
                let ok = store.aiStatus.deepseekConfigured
                SettingsStatusPill(
                    text: SettingsStatusSummary.aiPillText(store: store),
                    foreground: ok ? SeeCueColor.success : SeeCueColor.warning,
                    background: ok ? SeeCueColor.successSoft : SeeCueColor.warningSoft,
                    dotColor: ok ? SeeCueColor.success : SeeCueColor.warning
                )
            case .deepDive:
                let enabled = store.deepDivePolicy.enabled
                SettingsStatusPill(
                    text: SettingsStatusSummary.deepDivePillText(store: store),
                    foreground: enabled ? SeeCueColor.success : SeeCueColor.fgMuted,
                    background: enabled ? SeeCueColor.successSoft : SeeCueColor.surface2,
                    dotColor: enabled ? SeeCueColor.success : nil
                )
            case .backup:
                SettingsStatusPill(
                    text: backup.pillText,
                    foreground: backup.pillForeground,
                    background: backup.pillBackground,
                    dotColor: backup.dotColor
                )
            case .storage:
                SettingsStatusPill(
                    text: SettingsStatusSummary.storageTotalLabel(stats: storageStats),
                    foreground: SeeCueColor.fgSecondary,
                    background: SeeCueColor.surface2
                )
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 12)
        .background(SeeCueColor.canvas)
    }

    @ViewBuilder
    private var macDetailContent: some View {
        switch store.activeSettingsSection {
        case .ai:
            AIConnectionSettingsView(
                store: store,
                externalSaveRequestToken: aiExternalSaveRequestToken,
                onDirtyChange: { hasUnsavedAIChanges = $0 },
                onExternalSaveResult: { success in
                    guard let target = pendingMacSection else { return }
                    pendingMacSection = nil
                    if success {
                        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.2)) {
                            store.activeSettingsSection = target
                        }
                    }
                }
            )
        case .deepDive:
            DeepDiveSettingsView(store: store)
        case .backup:
            BackupMigrationView(store: store)
        case .storage:
            StorageMoreSettingsView(store: store)
        }
    }
    #endif
}

// MARK: - AI Connection Settings

struct AIConnectionSettingsView: View {
    @Bindable var store: AppStore
    var externalSaveRequestToken: Int = 0
    var onDirtyChange: ((Bool) -> Void)? = nil
    var onExternalSaveResult: ((Bool) -> Void)? = nil
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private static let deepseekQuickModels: [(id: String, label: String)] = [
        ("deepseek-flash", "deepseek-flash · 默认"),
        ("deepseek-v4-pro", "deepseek-v4-pro"),
    ]

    @State private var draftConfig: AIConfiguration = .default
    @State private var newDeepseekKey = ""
    @State private var newVisionKey = ""
    @State private var hasHydrated = false
    @State private var isRestoringFromStore = false
    @State private var isSaving = false
    @State private var isTestingChat = false
    @State private var isTestingVision = false
    @State private var testMessage: String?
    @State private var testOK: Bool?
    @State private var saveErrorMessage: String?
    @State private var maskedDeepseek: String?
    @State private var maskedVision: String?
    @State private var showDeepseekDetails = false
    @State private var showVisionDetails = false
    @State private var showUnsavedConfirm = false
    @State private var showClearDeepseekConfirm = false
    @State private var showClearVisionConfirm = false

    private var isDirty: Bool {
        guard hasHydrated else { return false }
        return draftConfig != store.aiConfig
            || !newDeepseekKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !newVisionKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var chatModelSummary: String {
        let trimmed = draftConfig.chatModel.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? LocalAIConfigStore.defaultChatModel : trimmed
    }

    private var deepseekDetailsSummary: String {
        if !Self.isOfficialDeepSeekBaseURL(draftConfig.baseURL) {
            return "\(chatModelSummary) · 自定义地址"
        }
        return chatModelSummary
    }

    private var hasIndependentVisionOverride: Bool {
        !draftConfig.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !draftConfig.visionModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || maskedVision != nil
            || !newVisionKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var effectiveVisionModelLabel: String {
        let trimmed = draftConfig.visionModel.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty {
            return trimmed
        }
        let trimmedVisionURL = draftConfig.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        let effectiveURL = trimmedVisionURL.isEmpty
            ? (draftConfig.baseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? LocalAIConfigStore.defaultBaseURL : draftConfig.baseURL)
            : trimmedVisionURL
        if LocalAIConfigStore.isSameOriginURL(effectiveURL, LocalAIConfigStore.defaultBaseURL) {
            return LocalAIConfigStore.defaultVisionModel
        }
        return chatModelSummary
    }

    private var aiConsentSummaryLine: String {
        let consent = store.complianceConsent
        let isRevoked: Bool = {
            guard let revokedAt = consent.aiConsentRevokedAt else { return false }
            let grantedAt = consent.aiConsentGrantedAt ?? 0
            return consent.aiConsentGrantedAt == nil || revokedAt >= grantedAt
        }()
        guard !isRevoked, consent.aiConsentGrantedAt != nil, !consent.aiConsentedOrigins.isEmpty else {
            return "AI 发送授权：未授权"
        }
        let hosts = consent.aiConsentedOrigins.map { AIPrivacyConsentSheet.extractHost(from: $0) }
        return "已授权：\(hosts.joined(separator: "、"))"
    }

    var body: some View {
        Form {
            if let saveErrorMessage, !saveErrorMessage.isEmpty {
                Section {
                    HStack(alignment: .top, spacing: 8) {
                        Image(systemName: "exclamationmark.triangle.fill")
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.danger)
                        Text(saveErrorMessage)
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.danger)
                    }
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)
            }

            Section {
                Picker(selection: $draftConfig.providerPreset) {
                    ForEach(AIProviderPreset.allCases) { preset in
                        Text(preset.displayName).tag(preset)
                    }
                } label: {
                    Text("服务商")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .font(SettingsFont.value)
                .tint(SeeCueColor.accent)

                if draftConfig.providerPreset == .custom {
                    endpointAndModelFields
                }

                LabeledContent {
                    SecureField(
                        "API Key",
                        text: $newDeepseekKey,
                        prompt: Text(maskedDeepseek.map { "已保存：\($0)（留空不变）" } ?? "粘贴 sk- 开头的 API Key")
                    )
                    .labelsHidden()
                    .font(SettingsFont.valueMono)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: .infinity, alignment: .trailing)
                    #if os(iOS)
                    .textInputAutocapitalization(.never)
                    #endif
                    .autocorrectionDisabled()
                } label: {
                    Text("API Key")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }

                if draftConfig.providerPreset == .deepseek {
                    DisclosureGroup(isExpanded: $showDeepseekDetails) {
                        endpointAndModelFields
                        deepseekQuickModelChips
                    } label: {
                        HStack(spacing: 8) {
                            Text("模型与服务地址")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                            Spacer(minLength: 6)
                            Text(deepseekDetailsSummary)
                                .font(SettingsFont.captionMono)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineLimit(1)
                                .truncationMode(.middle)
                        }
                    }
                    .tint(SeeCueColor.fgMuted)
                }

                HStack(spacing: 12) {
                    Button {
                        Task { await runTest(target: .chat) }
                    } label: {
                        HStack(spacing: 6) {
                            if isTestingChat { ProgressView().controlSize(.small) }
                            Text("测试连接")
                                .font(SettingsFont.valueMedium)
                        }
                    }
                    .buttonStyle(.glass)
                    .disabled(isTestingChat || (maskedDeepseek == nil && newDeepseekKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))

                    Spacer(minLength: 8)

                    if maskedDeepseek != nil {
                        Button("清除 API Key", role: .destructive) {
                            showClearDeepseekConfirm = true
                        }
                        .font(SettingsFont.value)
                        .buttonStyle(.borderless)
                    }
                }
            } header: {
                HStack(alignment: .firstTextBaseline) {
                    SettingsSectionHeader(title: "主服务")
                    Spacer()
                    if draftConfig.providerPreset == .deepseek,
                       let apiKeyURL = URL(string: "https://platform.deepseek.com/api_keys") {
                        Link(destination: apiKeyURL) {
                            HStack(spacing: 3) {
                                Text("获取 API Key")
                                Image(systemName: "arrow.up.right")
                                    .font(.system(size: 10, weight: .medium))
                            }
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.accentFg)
                            .textCase(nil)
                        }
                    }
                }
            } footer: {
                Text(draftConfig.providerPreset == .deepseek
                     ? "默认使用 deepseek-flash，同时支持文字与看图，保存在本机系统钥匙串。「测试连接」仅发最小连通性探测，不含联系人、聊天或截图。"
                     : "API Key 仅保存在本机系统钥匙串。「测试连接」仅发最小连通性探测，不含联系人、聊天或截图。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                HStack(spacing: 10) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(hasIndependentVisionOverride ? "已配置独立看图服务" : "默认复用主服务")
                            .font(SettingsFont.rowTitle)
                            .foregroundStyle(SeeCueColor.fg)
                        Text(draftConfig.visionEnabled ? "当前模型：\(effectiveVisionModelLabel)" : "当前已关闭看图识别")
                            .font(SettingsFont.captionMono)
                            .foregroundStyle(SeeCueColor.fgMuted)
                            .lineLimit(1)
                    }
                    Spacer(minLength: 8)
                    let ready = store.aiStatus.visionConfigured && draftConfig.visionEnabled
                    SettingsStatusPill(
                        text: ready ? "已就绪" : "未就绪",
                        foreground: ready ? SeeCueColor.success : SeeCueColor.fgMuted,
                        background: ready ? SeeCueColor.successSoft : SeeCueColor.surface2,
                        dotColor: ready ? SeeCueColor.success : SeeCueColor.fgSubtle
                    )
                }

                DisclosureGroup(isExpanded: $showVisionDetails) {
                    Toggle(isOn: $draftConfig.visionEnabled) {
                        Text("开启看图识别")
                            .font(SettingsFont.rowTitle)
                            .foregroundStyle(SeeCueColor.fg)
                    }
                    .tint(SeeCueColor.accent)

                    if draftConfig.visionEnabled {
                        LabeledContent {
                            TextField("看图服务地址", text: $draftConfig.visionBaseURL, prompt: Text("留空则复用主服务"))
                                .labelsHidden()
                                .font(SettingsFont.valueMono)
                                .multilineTextAlignment(.trailing)
                                .frame(maxWidth: .infinity, alignment: .trailing)
                                #if os(iOS)
                                .textInputAutocapitalization(.never)
                                .keyboardType(.URL)
                                #endif
                                .autocorrectionDisabled()
                        } label: {
                            Text("看图服务地址")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }

                        LabeledContent {
                            TextField("看图模型", text: $draftConfig.visionModel, prompt: Text("留空自动选择"))
                                .labelsHidden()
                                .font(SettingsFont.valueMono)
                                .multilineTextAlignment(.trailing)
                                .frame(maxWidth: .infinity, alignment: .trailing)
                                #if os(iOS)
                                .textInputAutocapitalization(.never)
                                #endif
                                .autocorrectionDisabled()
                        } label: {
                            Text("看图模型")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }

                        LabeledContent {
                            SecureField(
                                "看图 API Key",
                                text: $newVisionKey,
                                prompt: Text(maskedVision.map { "已保存：\($0)（留空不变）" } ?? "留空则复用主服务")
                            )
                            .labelsHidden()
                            .font(SettingsFont.valueMono)
                            .multilineTextAlignment(.trailing)
                            .frame(maxWidth: .infinity, alignment: .trailing)
                            #if os(iOS)
                            .textInputAutocapitalization(.never)
                            #endif
                            .autocorrectionDisabled()
                        } label: {
                            Text("看图 API Key")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                                .lineLimit(1)
                                .fixedSize(horizontal: true, vertical: false)
                        }

                        Text("服务地址与主服务不同时，需单独填写 API Key。")
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)

                        HStack(spacing: 12) {
                            Button {
                                Task { await runTest(target: .vision) }
                            } label: {
                                HStack(spacing: 6) {
                                    if isTestingVision { ProgressView().controlSize(.small) }
                                    Text("测试看图连接")
                                        .font(SettingsFont.valueMedium)
                                }
                            }
                            .buttonStyle(.glass)
                            .disabled(isTestingVision)

                            Spacer(minLength: 8)

                            if maskedVision != nil {
                                Button("清除看图 API Key", role: .destructive) {
                                    showClearVisionConfirm = true
                                }
                                .font(SettingsFont.value)
                                .buttonStyle(.borderless)
                            }
                        }
                    }
                } label: {
                    Text("独立看图服务（可选）")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .tint(SeeCueColor.fgMuted)
            } header: {
                SettingsSectionHeader(title: "看图能力")
            } footer: {
                Text("附带截图发送前会请你单独确认；「测试看图连接」仅发最小连通性探测，不含你的聊天记录或截图。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            if let testMessage, let testOK {
                Section {
                    HStack(spacing: 8) {
                        Image(systemName: testOK ? "checkmark.circle.fill" : "exclamationmark.triangle.fill")
                            .font(SettingsFont.value)
                            .foregroundStyle(testOK ? SeeCueColor.success : SeeCueColor.danger)
                        Text(testMessage)
                            .font(SettingsFont.valueDigits)
                            .foregroundStyle(testOK ? SeeCueColor.success : SeeCueColor.danger)
                    }
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)
            }

            Section {
                Button {
                    #if os(iOS)
                    store.settingsNavigationPath.append(.storage)
                    #else
                    store.activeSettingsSection = .storage
                    #endif
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "hand.raised")
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.accent)
                        Text(aiConsentSummaryLine)
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgSecondary)
                            .lineLimit(1)
                            .truncationMode(.middle)
                        Spacer(minLength: 6)
                        Text("管理授权")
                            .font(SettingsFont.captionMedium)
                            .foregroundStyle(SeeCueColor.accentFg)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }
                .buttonStyle(.plain)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        #if os(iOS)
        .navigationTitle("AI 连接")
        .inlineNavigationTitle()
        .navigationBarBackButtonHidden(isDirty)
        .toolbar {
            if isDirty {
                ToolbarItem(placement: .topBarLeading) {
                    Button("返回") {
                        showUnsavedConfirm = true
                    }
                    .font(SettingsFont.rowTitle)
                }
            }
            ToolbarItem(placement: .topBarTrailing) {
                let ok = store.aiStatus.deepseekConfigured
                SettingsStatusPill(
                    text: ok ? "已连接" : "未填写",
                    foreground: ok ? SeeCueColor.success : SeeCueColor.warning,
                    background: ok ? SeeCueColor.successSoft : SeeCueColor.warningSoft,
                    dotColor: ok ? SeeCueColor.success : SeeCueColor.warning
                )
            }
            .sharedBackgroundVisibility(.hidden)
        }
        .safeAreaInset(edge: .bottom) {
            if isDirty {
                GlassEffectContainer {
                    HStack(spacing: 12) {
                        Button("放弃") {
                            syncFromStore(force: true)
                        }
                        .font(SettingsFont.rowTitleMedium)
                        .buttonStyle(.glass)

                        Button {
                            Task { await performSave() }
                        } label: {
                            if isSaving {
                                ProgressView().controlSize(.small)
                            } else {
                                Text("保存")
                                    .font(SettingsFont.rowTitleMedium)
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
                        .font(SettingsFont.rowTitle)
                }
                ToolbarSpacer(.fixed, placement: .primaryAction)
                ToolbarItem(placement: .primaryAction) {
                    Button("保存") {
                        Task { await performSave() }
                    }
                    .font(SettingsFont.rowTitleMedium)
                    .buttonStyle(.glassProminent)
                    .disabled(isSaving)
                }
            }
        }
        #endif
        .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.25), value: isDirty)
        .onChange(of: draftConfig.providerPreset) { oldPreset, newPreset in
            guard hasHydrated, oldPreset != newPreset else { return }
            if isRestoringFromStore {
                isRestoringFromStore = false
                return
            }
            if newPreset == .deepseek {
                draftConfig.baseURL = LocalAIConfigStore.defaultBaseURL
                draftConfig.chatModel = LocalAIConfigStore.defaultChatModel
                draftConfig.reasonerModel = LocalAIConfigStore.defaultChatModel
            }
            saveErrorMessage = nil
        }
        .onChange(of: draftConfig.chatModel) { _, newValue in
            draftConfig.reasonerModel = newValue
        }
        .onChange(of: isDirty) { _, newValue in
            onDirtyChange?(newValue)
        }
        .onChange(of: externalSaveRequestToken) { _, newValue in
            guard newValue > 0 else { return }
            Task {
                let ok = await performSave()
                onExternalSaveResult?(ok)
            }
        }
        .onDisappear {
            onDirtyChange?(false)
        }
        .confirmationDialog("清除已存的 API Key？", isPresented: $showClearDeepseekConfirm, titleVisibility: .visible) {
            Button("清除 API Key", role: .destructive) {
                Task {
                    try? await store.deleteAISecret(for: .deepseekApiKey)
                    maskedDeepseek = try? await store.secretStore.maskedSecret(for: .deepseekApiKey)
                    saveErrorMessage = nil
                }
            }
            Button("取消", role: .cancel) {}
        }
        .confirmationDialog("清除已存的看图 API Key？", isPresented: $showClearVisionConfirm, titleVisibility: .visible) {
            Button("清除看图 API Key", role: .destructive) {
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
            if !store.aiConfig.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                || !store.aiConfig.visionModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                || maskedVision != nil
                || !store.aiConfig.visionEnabled {
                showVisionDetails = true
            }
            onDirtyChange?(isDirty)
        }
        #if os(macOS)
        .onReceive(NotificationCenter.default.publisher(for: .seeCueSaveRequested)) { _ in
            guard store.activeTab == .settings, isDirty, !isSaving else { return }
            Task { await performSave() }
        }
        #endif
    }

    @ViewBuilder
    private var endpointAndModelFields: some View {
        LabeledContent {
            TextField("模型", text: $draftConfig.chatModel, prompt: Text(draftConfig.providerPreset == .deepseek ? LocalAIConfigStore.defaultChatModel : "如 gpt-4o-mini"))
                .labelsHidden()
                .font(SettingsFont.valueMono)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: .infinity, alignment: .trailing)
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled()
        } label: {
            Text("模型")
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
        }

        LabeledContent {
            TextField("服务地址", text: $draftConfig.baseURL, prompt: Text(draftConfig.providerPreset == .deepseek ? "https://api.deepseek.com" : "https://api.openai.com/v1"))
                .labelsHidden()
                .font(SettingsFont.valueMono)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: .infinity, alignment: .trailing)
                #if os(iOS)
                .textInputAutocapitalization(.never)
                .keyboardType(.URL)
                #endif
                .autocorrectionDisabled()
        } label: {
            Text("服务地址")
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
        }
    }

    private var deepseekQuickModelChips: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Self.deepseekQuickModels, id: \.id) { preset in
                    let isSelected = chatModelSummary == preset.id
                    Button {
                        draftConfig.chatModel = preset.id
                        draftConfig.reasonerModel = preset.id
                    } label: {
                        Text(preset.label)
                            .font(.caption2.monospaced())
                            .foregroundStyle(isSelected ? SeeCueColor.accentFg : SeeCueColor.fgSecondary)
                            .padding(.horizontal, 9)
                            .padding(.vertical, 5)
                            .background(isSelected ? SeeCueColor.accentSoft : SeeCueColor.surface2, in: Capsule())
                            .overlay(
                                Capsule()
                                    .strokeBorder(isSelected ? SeeCueColor.accentBorder : SeeCueColor.line, lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.vertical, 2)
        }
    }

    private static func isOfficialDeepSeekBaseURL(_ raw: String) -> Bool {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.isEmpty { return true }
        return LocalAIConfigStore.isSameOriginURL(trimmed, LocalAIConfigStore.defaultBaseURL)
    }

    private static func isValidHTTPURL(_ raw: String) -> Bool {
        guard let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https",
              let host = url.host,
              !host.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return false
        }
        return true
    }

    private func syncFromStore(force: Bool) {
        guard force || !hasHydrated else { return }
        if draftConfig.providerPreset != store.aiConfig.providerPreset {
            isRestoringFromStore = true
        }
        draftConfig = store.aiConfig
        if draftConfig.providerPreset == .deepseek && !Self.isOfficialDeepSeekBaseURL(draftConfig.baseURL) {
            showDeepseekDetails = true
        }
        newDeepseekKey = ""
        newVisionKey = ""
        saveErrorMessage = nil
        hasHydrated = true
    }

    @discardableResult
    private func performSave() async -> Bool {
        guard !isSaving else { return false }
        saveErrorMessage = nil

        let trimmedBaseURL = draftConfig.baseURL.trimmingCharacters(in: .whitespacesAndNewlines)
        if draftConfig.providerPreset == .custom {
            if trimmedBaseURL.isEmpty || !Self.isValidHTTPURL(trimmedBaseURL) {
                saveErrorMessage = "请输入以 https:// 或 http:// 开头的完整服务地址"
                PlatformHaptics.warning()
                return false
            }
        } else if !trimmedBaseURL.isEmpty && !Self.isValidHTTPURL(trimmedBaseURL) {
            showDeepseekDetails = true
            saveErrorMessage = "请输入以 https:// 或 http:// 开头的完整服务地址"
            PlatformHaptics.warning()
            return false
        }

        if draftConfig.visionEnabled {
            let trimmedVisionURL = draftConfig.visionBaseURL.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmedVisionURL.isEmpty && !Self.isValidHTTPURL(trimmedVisionURL) {
                saveErrorMessage = "请输入以 https:// 或 http:// 开头的完整看图服务地址"
                PlatformHaptics.warning()
                return false
            }
        }

        isSaving = true
        defer { isSaving = false }
        let dk = newDeepseekKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let vk = newVisionKey.trimmingCharacters(in: .whitespacesAndNewlines)
        draftConfig.reasonerModel = draftConfig.chatModel
        do {
            try await store.saveAISettings(
                config: draftConfig,
                deepseekKey: dk.isEmpty ? nil : dk,
                visionKey: vk.isEmpty ? nil : vk
            )
            newDeepseekKey = ""
            newVisionKey = ""
            if draftConfig.providerPreset != store.aiConfig.providerPreset {
                isRestoringFromStore = true
            }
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
            if result.errorCode == "privacy_policy_required" {
                testOK = nil
                testMessage = nil
                return
            }
            testOK = result.ok
            let formattedSec = String(format: "%.1f", Double(result.latencyMs) / 1000.0)
            testMessage = result.ok ? "连接成功（\(formattedSec) 秒 · \(result.model)）" : result.message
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
    @State private var loginStates: [SocialPlatform: Bool?] = [
        .douyin: nil,
        .xiaohongshu: nil,
        .weibo: nil,
    ]
    @State private var loginPresentation: SocialPlatformLoginPresentation?
    @State private var lastLoginPlatform: SocialPlatform?
    @State private var showClearAllConfirm = false
    @State private var isClearingPlatform = false

    private static let supportedPlatforms: [SocialPlatform] = [.douyin, .xiaohongshu, .weibo]

    private var isCollectorBusy: Bool {
        store.socialCollectCoordinator.isBusy()
    }

    var body: some View {
        Form {
            Section {
                ForEach(Self.supportedPlatforms, id: \.self) { platform in
                    platformLoginRow(platform)
                        #if os(iOS)
                        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
                            if loginStates[platform] == true {
                                Button("清除", role: .destructive) {
                                    Task { await clearPlatformSession(platform) }
                                }
                                .disabled(isCollectorBusy || isClearingPlatform)
                            }
                        }
                        #endif
                }
            } header: {
                SettingsSectionHeader(title: "平台登录")
            } footer: {
                Text("登录状态仅保存在本机，不会随备份导出，也不会上传到 iCloud。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Toggle(isOn: $policy.enabled) {
                    Text("自动细读重点配图")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .tint(SeeCueColor.accent)

                Stepper(value: $policy.maxItemsPerSnapshot, in: 1...20) {
                    LabeledContent {
                        Text("\(policy.maxItemsPerSnapshot) 条")
                            .font(SettingsFont.valueDigits)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    } label: {
                        Text("每次细读作品数")
                            .font(SettingsFont.rowTitle)
                            .foregroundStyle(SeeCueColor.fg)
                    }
                }

                Stepper(value: $policy.maxImagesPerItem, in: 1...6) {
                    LabeledContent {
                        Text("\(policy.maxImagesPerItem) 张")
                            .font(SettingsFont.valueDigits)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    } label: {
                        Text("每条最多看图数")
                            .font(SettingsFont.rowTitle)
                            .foregroundStyle(SeeCueColor.fg)
                    }
                }

                Toggle(isOn: $policy.enableVideoFrameCapture) {
                    Text("截取视频关键画面")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .tint(SeeCueColor.accent)

                if policy.enableVideoFrameCapture {
                    Stepper(value: $policy.maxFramesPerVideo, in: 1...6) {
                        LabeledContent {
                            Text("\(policy.maxFramesPerVideo) 帧")
                                .font(SettingsFont.valueDigits)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        } label: {
                            Text("每个视频截帧数")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                        }
                    }
                }
            } header: {
                SettingsSectionHeader(title: "自动细读策略")
            } footer: {
                Text("调小数量可以更快完成读取，也更省 AI 用量。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Button(role: .destructive) {
                    showClearAllConfirm = true
                } label: {
                    Text("清除全部登录状态")
                        .font(SettingsFont.rowTitle)
                }
                .disabled(isCollectorBusy || isClearingPlatform)
            } footer: {
                Text(isCollectorBusy
                     ? "当前正在读取 TA 的主页，完成后可登录或清除登录状态。"
                     : "下次读 TA 主页时需重新登录对应平台。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        #if os(iOS)
        .navigationTitle("读 TA 主页")
        .inlineNavigationTitle()
        #endif
        .onAppear {
            if !hasHydrated {
                policy = store.deepDivePolicy
                hasHydrated = true
            }
        }
        .task {
            await refreshAllLoginStates()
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
        .sheet(item: $loginPresentation, onDismiss: {
            guard let platform = lastLoginPlatform else { return }
            lastLoginPlatform = nil
            Task {
                await refreshLoginState(for: platform, toastOnLogin: true)
            }
        }) { presentation in
            SocialLoginCollectorSheet(loginPlatform: presentation.platform) {
                let platform = presentation.platform
                lastLoginPlatform = nil
                loginPresentation = nil
                Task {
                    await refreshLoginState(for: platform, toastOnLogin: true)
                }
            }
        }
        .confirmationDialog("清除全部社交平台登录状态？", isPresented: $showClearAllConfirm, titleVisibility: .visible) {
            Button("清除", role: .destructive) {
                Task { await clearPlatformSession(nil) }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("将清除抖音、小红书和微博在本机的登录信息，下次读 TA 主页时需要重新登录。")
        }
    }

    private func platformBrandColor(_ platform: SocialPlatform) -> Color {
        switch platform {
        case .douyin: return Color(red: 0.08, green: 0.65, blue: 0.67)
        case .xiaohongshu: return Color(red: 1.0, green: 0.14, blue: 0.26)
        case .weibo: return Color(red: 0.98, green: 0.45, blue: 0.09)
        case .unknown: return SeeCueColor.fgSubtle
        }
    }

    private func platformLoginRow(_ platform: SocialPlatform) -> some View {
        let state = loginStates[platform] ?? nil
        return HStack(spacing: 10) {
            HStack(spacing: 8) {
                Circle()
                    .fill(platformBrandColor(platform))
                    .frame(width: 8, height: 8)
                    .overlay(Circle().strokeBorder(SeeCueColor.lineStrong, lineWidth: 0.5))
                Text(platform.displayName)
                    .font(SettingsFont.rowTitleMedium)
                    .foregroundStyle(SeeCueColor.fg)
            }
            .frame(minWidth: 72, alignment: .leading)

            HStack(spacing: 5) {
                if let isLoggedIn = state {
                    if isLoggedIn {
                        Circle()
                            .fill(SeeCueColor.success)
                            .frame(width: 6, height: 6)
                        Text("已登录")
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgSecondary)
                    } else {
                        Circle()
                            .strokeBorder(SeeCueColor.fgSubtle.opacity(0.5), lineWidth: 1)
                            .frame(width: 6, height: 6)
                        Text("未登录")
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                } else {
                    Text("检查中…")
                        .font(SettingsFont.caption)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
            }

            Spacer(minLength: 6)

            Button(state == true ? "重新登录" : "去登录") {
                Task {
                    let ok = await store.requestPrivacyPolicyIfNeeded(triggeredByAction: true)
                    guard ok else { return }
                    lastLoginPlatform = platform
                    loginPresentation = SocialPlatformLoginPresentation(platform: platform)
                }
            }
            .font(SettingsFont.captionMedium)
            .buttonStyle(.glass)
            .controlSize(.small)
            .disabled(isCollectorBusy || isClearingPlatform)

            if state == true {
                Menu {
                    Button("清除登录状态", role: .destructive) {
                        Task { await clearPlatformSession(platform) }
                    }
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.footnote.weight(.medium))
                        .foregroundStyle(SeeCueColor.fgMuted)
                        .frame(minWidth: 36, minHeight: 36)
                        .contentShape(Rectangle())
                }
                .menuStyle(.borderlessButton)
                .disabled(isCollectorBusy || isClearingPlatform)
                .accessibilityLabel("更多操作")
            }
        }
        .frame(minHeight: 36)
    }

    private func refreshAllLoginStates() async {
        for platform in Self.supportedPlatforms {
            let loggedIn = await store.socialCollector.hasSavedLogin(for: platform)
            loginStates[platform] = loggedIn
        }
    }

    private func refreshLoginState(for platform: SocialPlatform, toastOnLogin: Bool) async {
        let loggedIn = await store.socialCollector.hasSavedLogin(for: platform)
        loginStates[platform] = loggedIn
        if toastOnLogin && loggedIn {
            store.showToast("\(platform.displayName)已登录", tone: .success)
        }
    }

    private func clearPlatformSession(_ platform: SocialPlatform?) async {
        guard !isCollectorBusy, !isClearingPlatform else { return }
        isClearingPlatform = true
        defer { isClearingPlatform = false }
        do {
            try await store.socialCollector.clearSessionData(for: platform)
            if let platform {
                loginStates[platform] = false
                store.showToast("已清除\(platform.displayName)登录状态", tone: .success)
            } else {
                for p in Self.supportedPlatforms {
                    loginStates[p] = false
                }
                store.showToast("已清除全部平台登录状态", tone: .success)
            }
        } catch {
            store.showToast("清除登录状态失败，请重试", tone: .error)
        }
    }
}

// MARK: - Storage & More Settings

struct StorageMoreSettingsView: View {
    @Bindable var store: AppStore
    @State private var stats: DatabaseStats?
    @State private var showResetSheet = false
    @State private var showRevokePrivacyConfirm = false
    #if os(macOS)
    @State private var showDesktopCaptureNotice = false
    @State private var hasSystemScreenCapturePermission = false
    #endif

    private var isAIConsentActive: Bool {
        let consent = store.complianceConsent
        if let revokedAt = consent.aiConsentRevokedAt {
            let grantedAt = consent.aiConsentGrantedAt ?? 0
            if consent.aiConsentGrantedAt == nil || revokedAt >= grantedAt {
                return false
            }
        }
        return consent.aiConsentGrantedAt != nil && !consent.aiConsentedOrigins.isEmpty
    }

    private var authorizedHostList: String {
        let hosts = store.complianceConsent.aiConsentedOrigins.map { AIPrivacyConsentSheet.extractHost(from: $0) }
        return hosts.joined(separator: "、")
    }

    private static let consentDateFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "zh_CN")
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        return formatter
    }()

    var body: some View {
        Form {
            #if os(macOS)
            Section {
                Picker(selection: Binding(
                    get: { store.themePreference },
                    set: { newPref in Task { await store.setTheme(newPref) } }
                )) {
                    ForEach(ThemePreference.allCases) { pref in
                        Text(pref.displayName).tag(pref)
                    }
                } label: {
                    Text("主题")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .pickerStyle(.segmented)
            } header: {
                SettingsSectionHeader(title: "外观主题")
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)
            #endif

            Section {
                if let stats {
                    statRow("联系人", value: "\(stats.contactsCount) 位")
                    statRow("印象条目", value: "\(stats.traitsCount) 条")
                    statRow("聊天记录", value: "\(stats.sessionsCount) 段")
                    statRow("记住的小事", value: "\(stats.factsCount) 条")
                    statRow("军师记录", value: "\(stats.simulationsCount) 次")
                    statRow("本地数据库", value: BackupFormatters.bytes(stats.databaseBytes))
                    statRow("本地图片", value: BackupFormatters.bytes(stats.uploadsBytes))
                } else {
                    ProgressView()
                }

                #if os(macOS)
                Button {
                    NSWorkspace.shared.open(AppPaths.default.rootDirectory)
                } label: {
                    Label {
                        Text("在 Finder 中打开数据目录")
                            .font(SettingsFont.rowTitle)
                    } icon: {
                        Image(systemName: "folder")
                            .font(SettingsFont.value)
                    }
                }
                #endif
            } header: {
                SettingsSectionHeader(title: "本机存储概览")
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                if !store.complianceConsent.isPrivacyPolicyAccepted {
                    HStack(spacing: 10) {
                        Image(systemName: "info.circle")
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.warning)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("尚未同意《隐私政策》")
                                .font(SettingsFont.rowTitleMedium)
                                .foregroundStyle(SeeCueColor.fg)
                            Text("当前为仅离线浏览模式，确认后可使用记录与 AI 功能")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                        Spacer(minLength: 8)
                        Button("去确认") {
                            Task { _ = await store.requestPrivacyPolicyIfNeeded(triggeredByAction: false) }
                        }
                        .font(SettingsFont.captionMedium)
                        .buttonStyle(.glassProminent)
                        .controlSize(.small)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 4) {
                        HStack {
                            Text("AI 内容发送授权")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                            Spacer(minLength: 8)
                            SettingsStatusPill(
                                text: isAIConsentActive ? "已授权" : "未授权",
                                foreground: isAIConsentActive ? SeeCueColor.success : SeeCueColor.fgMuted,
                                background: isAIConsentActive ? SeeCueColor.successSoft : SeeCueColor.surface2,
                                dotColor: isAIConsentActive ? SeeCueColor.success : nil
                            )
                        }

                        if isAIConsentActive {
                            Text("已授权服务：\(authorizedHostList)")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineLimit(2)
                                .truncationMode(.middle)
                            if let grantedAt = store.complianceConsent.aiConsentGrantedAt {
                                Text("授权时间：\(Self.consentDateFormatter.string(from: grantedAt.unixMillisecondsDate))")
                                    .font(SettingsFont.captionDigits)
                                    .foregroundStyle(SeeCueColor.fgSubtle)
                            }
                        } else {
                            Text("下次使用 AI 功能时会再次弹窗请你确认接收方与发送范围。")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                    }
                    .padding(.vertical, 2)

                    if isAIConsentActive {
                        Button {
                            Task { await store.revokeAIConsent() }
                        } label: {
                            Text("撤回 AI 授权")
                                .font(SettingsFont.rowTitleMedium)
                                .foregroundStyle(SeeCueColor.warning)
                        }
                    }

                    #if os(macOS)
                    desktopCaptureConsentRows
                    #endif

                    Button {
                        showRevokePrivacyConfirm = true
                    } label: {
                        Text("撤回隐私声明同意")
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                }

                #if os(iOS)
                NavigationLink(value: SettingsRoute.about(tab: .privacy)) {
                    Text("隐私政策")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                NavigationLink(value: SettingsRoute.about(tab: .terms)) {
                    Text("用户须知与数据清单")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                #else
                Button {
                    store.activeAboutTab = .privacy
                    store.showMacAboutSheet = true
                } label: {
                    docEntryRow("隐私政策")
                }
                .buttonStyle(.plain)

                Button {
                    store.activeAboutTab = .terms
                    store.showMacAboutSheet = true
                } label: {
                    docEntryRow("用户须知与数据清单")
                }
                .buttonStyle(.plain)
                #endif
            } header: {
                SettingsSectionHeader(title: "隐私与授权")
            } footer: {
                Text("撤回授权不会删除你的 API Key 与本地数据。iCloud 云同步遵循 Apple 隐私政策，如需清理云端数据，请前往系统「设置 → Apple 账户 → iCloud → 管理储存空间」。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Button(role: .destructive) {
                    showResetSheet = true
                } label: {
                    Text("清除本地所有数据…")
                        .font(SettingsFont.rowTitle)
                }
            } header: {
                SettingsSectionHeader(title: "危险操作")
            } footer: {
                Text("将清空本机联系人、聊天记录与本地图片，操作不可撤销。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        #if os(iOS)
        .navigationTitle("存储与更多")
        .inlineNavigationTitle()
        #endif
        .sheet(isPresented: $showResetSheet) {
            LocalDataResetSheet(store: store)
        }
        #if os(macOS)
        .sheet(isPresented: $showDesktopCaptureNotice) {
            DesktopCaptureConsentSheet(store: store, readOnly: true)
        }
        .onAppear(perform: refreshSystemScreenCapturePermission)
        .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in
            refreshSystemScreenCapturePermission()
        }
        .onChange(of: store.complianceConsent.isDesktopCaptureConsented) { _, _ in
            refreshSystemScreenCapturePermission()
        }
        #endif
        .confirmationDialog("撤回《隐私政策》同意？", isPresented: $showRevokePrivacyConfirm, titleVisibility: .visible) {
            Button("撤回并退回离线浏览", role: .destructive) {
                Task { await store.revokePrivacyPolicy() }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("撤回后将停止 AI 请求与 iCloud 同步，退回仅离线浏览模式；本地已有联系人、对话和 API Key 会完整保留。")
        }
        .task {
            await refreshStats()
        }
        .onChange(of: store.contacts.count) { _, _ in
            Task { await refreshStats() }
        }
        .onChange(of: store.selfProfileExternalSyncToken) { _, _ in
            Task { await refreshStats() }
        }
        .onChange(of: store.syncCoordinator.snapshot.phase) { _, _ in
            Task { await refreshStats() }
        }
    }

    private func refreshStats() async {
        stats = try? await store.repository.databaseStats()
    }

    private func statRow(_ title: String, value: String) -> some View {
        LabeledContent {
            Text(value)
                .font(SettingsFont.valueDigits)
                .foregroundStyle(SeeCueColor.fgMuted)
        } label: {
            Text(title)
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
        }
    }

    #if os(macOS)
    @ViewBuilder
    private var desktopCaptureConsentRows: some View {
        let consent = store.complianceConsent
        let isAuthorized = consent.isDesktopCaptureConsented
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text("桌面浮窗截屏授权")
                    .font(SettingsFont.rowTitle)
                    .foregroundStyle(SeeCueColor.fg)
                Spacer(minLength: 8)
                SettingsStatusPill(
                    text: isAuthorized ? "已授权" : "未授权",
                    foreground: isAuthorized ? SeeCueColor.success : SeeCueColor.fgMuted,
                    background: isAuthorized ? SeeCueColor.successSoft : SeeCueColor.surface2,
                    dotColor: isAuthorized ? SeeCueColor.success : nil
                )
            }

            if isAuthorized, let consentedAt = consent.desktopCaptureConsentedAt {
                Text("授权时间：\(Self.consentDateFormatter.string(from: consentedAt.unixMillisecondsDate))")
                    .font(SettingsFont.captionDigits)
                    .foregroundStyle(SeeCueColor.fgSubtle)
                Text(hasSystemScreenCapturePermission ? "系统录屏权限：已允许" : "系统录屏权限：未允许")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
            } else {
                Text("下次召唤桌面浮窗截屏前，会先向你展示隐私须知并需勾选确认。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgMuted)
            }
        }
        .padding(.vertical, 2)

        if isAuthorized {
            Button {
                Task { await store.revokeDesktopCaptureConsent() }
            } label: {
                Text("撤回桌面截屏授权")
                    .font(SettingsFont.rowTitleMedium)
                    .foregroundStyle(SeeCueColor.warning)
            }
        }

        Button(action: DesktopScreenCaptureService.openScreenCaptureSystemSettings) {
            docEntryRow("前往系统录屏设置")
        }
        .buttonStyle(.plain)

        Button {
            showDesktopCaptureNotice = true
        } label: {
            docEntryRow("查看桌面截屏须知")
        }
        .buttonStyle(.plain)
    }

    private func refreshSystemScreenCapturePermission() {
        hasSystemScreenCapturePermission = store.complianceConsent.isDesktopCaptureConsented
            && DesktopScreenCaptureService.hasScreenCapturePermission()
    }

    private func docEntryRow(_ title: String) -> some View {
        HStack {
            Text(title)
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
            Spacer()
            Image(systemName: "chevron.right")
                .font(.caption.weight(.semibold))
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .contentShape(Rectangle())
    }
    #endif
}

// MARK: - Local Data Reset Confirmation Sheet

struct LocalDataResetSheet: View {
    @Bindable var store: AppStore
    @Environment(\.dismiss) private var dismiss

    @State private var clearApiKeys = false
    @State private var clearSocialSessions = false
    @State private var confirmText = ""
    @State private var isResetting = false
    @State private var errorMessage: String?

    private var isConfirmationValid: Bool {
        confirmText.trimmingCharacters(in: .whitespacesAndNewlines) == "清除"
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("以下保存在本机的内容将被永久删除，无法恢复：")
                            .font(SettingsFont.valueMedium)
                            .foregroundStyle(SeeCueColor.fg)

                        VStack(alignment: .leading, spacing: 5) {
                            bulletLine("联系人档案、印象与关系备注")
                            bulletLine("「问问」对话、军师建议与导入的聊天记录")
                            bulletLine("记住的小事、相处经验与你的说话风格")
                            bulletLine("上传截图、主页图片与自动留底备份")
                        }
                    }
                    .padding(.vertical, 4)

                    if store.syncCoordinator.isEnabled {
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: "icloud.slash")
                                .font(.footnote)
                                .foregroundStyle(SeeCueColor.warning)
                                .padding(.top, 1)
                            Text("仅清除本机数据，并暂停本机 iCloud 同步，不影响云端。如需删除云端数据，请前往系统「设置 → Apple 账户 → iCloud → 管理储存空间」。")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.warning)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(SeeCueColor.warningSoft, in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        .overlay(
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .strokeBorder(SeeCueColor.warningBorder, lineWidth: 1)
                        )
                    }
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)

                Section {
                    Toggle(isOn: $clearApiKeys) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("同时清除 API Key 与模型配置")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                            Text("保留后无需重新填写即可继续使用")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                    }
                    .tint(SeeCueColor.accent)
                    .disabled(isResetting)

                    Toggle(isOn: $clearSocialSessions) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("同时清除社交平台登录状态")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                            Text("保留后读 TA 主页无需重新登录")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                        }
                    }
                    .tint(SeeCueColor.accent)
                    .disabled(isResetting)
                } header: {
                    SettingsSectionHeader(title: "可选同时清除")
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)

                Section {
                    TextField("输入「清除」以确认", text: $confirmText, prompt: Text("请输入：清除"))
                        .labelsHidden()
                        .font(SettingsFont.rowTitle)
                        #if os(iOS)
                        .textInputAutocapitalization(.never)
                        #endif
                        .autocorrectionDisabled()
                        .disabled(isResetting)
                } header: {
                    SettingsSectionHeader(title: "输入「清除」以确认")
                } footer: {
                    if isResetting {
                        Text("正在清除本机数据，请勿关闭应用…")
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                }
                .listRowBackground(SeeCueColor.elevated)
                .listRowSeparatorTint(SeeCueColor.line)

                if let errorMessage, !errorMessage.isEmpty {
                    Section {
                        HStack(alignment: .top, spacing: 8) {
                            Image(systemName: "exclamationmark.triangle.fill")
                                .font(SettingsFont.value)
                                .foregroundStyle(SeeCueColor.danger)
                            Text(errorMessage)
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.danger)
                        }
                    }
                    .listRowBackground(SeeCueColor.dangerSoft)
                    .listRowSeparator(.hidden)
                }
            }
            .formStyle(.grouped)
            .warmPaperCanvas()
            .navigationTitle("清除本地所有数据？")
            .inlineNavigationTitle()
            .toolbar {
                if !isResetting {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("取消") { dismiss() }
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(role: .destructive) {
                        Task { await performReset() }
                    } label: {
                        if isResetting {
                            HStack(spacing: 6) {
                                ProgressView().controlSize(.small)
                                Text("正在清除…")
                            }
                        } else {
                            Text(errorMessage != nil ? "重试" : "永久清除")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .tint(SeeCueColor.danger)
                    .disabled(!isConfirmationValid || isResetting)
                }
            }
        }
        .interactiveDismissDisabled(isResetting)
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 480, height: store.syncCoordinator.isEnabled ? 540 : 480)
        #endif
    }

    private func bulletLine(_ text: String) -> some View {
        HStack(alignment: .top, spacing: 7) {
            Text("·")
                .font(SettingsFont.value)
                .foregroundStyle(SeeCueColor.fgMuted)
            Text(text)
                .font(SettingsFont.value)
                .foregroundStyle(SeeCueColor.fgSecondary)
        }
    }

    private func performReset() async {
        guard isConfirmationValid, !isResetting else { return }
        isResetting = true
        errorMessage = nil
        do {
            let result = try await store.resetAllLocalData(
                clearApiKeys: clearApiKeys,
                clearSocialSessions: clearSocialSessions
            )
            isResetting = false
            dismiss()
            if result.iCloudWasPaused {
                store.showToast("已清除本机数据，iCloud 同步已暂停", tone: .success)
            } else if result.apiKeysCleared {
                store.showToast("已清除本地数据与 API Key", tone: .success)
            } else {
                store.showToast("已清除本地所有数据", tone: .success)
            }
        } catch {
            isResetting = false
            errorMessage = error.localizedDescription
            PlatformHaptics.warning()
        }
    }
}
