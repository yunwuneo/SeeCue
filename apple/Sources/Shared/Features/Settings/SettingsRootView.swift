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
        guard store.aiStatus.deepseekConfigured else { return "未填写钥匙" }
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
            : "未填钥匙"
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
                    AboutNativeView(initialTab: tab)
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

    private var reasonerModelSummary: String {
        let trimmed = draftConfig.reasonerModel.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? LocalAIConfigStore.defaultReasonerModel : trimmed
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
                    Text("服务预设")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .font(SettingsFont.value)
                .tint(SeeCueColor.accent)

                if draftConfig.providerPreset == .deepseek {
                    DisclosureGroup(isExpanded: $showDeepseekDetails) {
                        endpointAndModelFields
                    } label: {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("模型与地址详情")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                            Text("\(chatModelSummary) · \(reasonerModelSummary)")
                                .font(SettingsFont.captionMono)
                                .foregroundStyle(SeeCueColor.fgMuted)
                                .lineLimit(1)
                                .truncationMode(.middle)
                        }
                    }
                    .tint(SeeCueColor.fgMuted)
                } else {
                    endpointAndModelFields
                }

                LabeledContent {
                    SecureField(
                        "主钥匙",
                        text: $newDeepseekKey,
                        prompt: Text(maskedDeepseek.map { "已存：\($0)（留空不变）" } ?? "输入主 API Key")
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
                    Text("主钥匙")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }

                HStack(spacing: 12) {
                    Button {
                        Task { await runTest(target: .chat) }
                    } label: {
                        HStack(spacing: 6) {
                            if isTestingChat { ProgressView().controlSize(.small) }
                            Text("测试文字连接")
                                .font(SettingsFont.valueMedium)
                        }
                    }
                    .buttonStyle(.glass)
                    .disabled(isTestingChat)

                    Spacer(minLength: 8)

                    if maskedDeepseek != nil {
                        Button("清除已存钥匙", role: .destructive) {
                            showClearDeepseekConfirm = true
                        }
                        .font(SettingsFont.value)
                        .buttonStyle(.borderless)
                    }
                }
            } header: {
                SettingsSectionHeader(title: "主服务（文字读心）")
            } footer: {
                Text("DeepSeek 官方钥匙可同时用于文字读心与看图识别，保存在本机系统钥匙串中。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Toggle(isOn: $draftConfig.visionEnabled) {
                    Text("开启看图识别")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .tint(SeeCueColor.accent)

                if draftConfig.visionEnabled {
                    LabeledContent {
                        TextField("看图地址", text: $draftConfig.visionBaseURL, prompt: Text("留空则跟随主服务"))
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
                        Text("看图地址")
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
                            "看图钥匙",
                            text: $newVisionKey,
                            prompt: Text(maskedVision.map { "已存：\($0)（留空不变）" } ?? "独立看图钥匙（选填）")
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
                        Text("看图钥匙")
                            .font(SettingsFont.rowTitle)
                            .foregroundStyle(SeeCueColor.fg)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }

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
                            Button("清除已存钥匙", role: .destructive) {
                                showClearVisionConfirm = true
                            }
                            .font(SettingsFont.value)
                            .buttonStyle(.borderless)
                        }
                    }
                }
            } header: {
                SettingsSectionHeader(title: "看图能力（截图解析）")
            } footer: {
                Text("若看图服务地址与主服务不同，必须单独填写看图钥匙，避免混用主钥匙。")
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
                if draftConfig.chatModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    draftConfig.chatModel = LocalAIConfigStore.defaultChatModel
                }
                if draftConfig.reasonerModel.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    draftConfig.reasonerModel = LocalAIConfigStore.defaultReasonerModel
                }
            }
            saveErrorMessage = nil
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
            TextField("服务地址", text: $draftConfig.baseURL, prompt: Text("https://api.deepseek.com"))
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

        LabeledContent {
            TextField("聊天模型", text: $draftConfig.chatModel, prompt: Text("deepseek-chat"))
                .labelsHidden()
                .font(SettingsFont.valueMono)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: .infinity, alignment: .trailing)
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled()
        } label: {
            Text("聊天模型")
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
        }

        LabeledContent {
            TextField("思考模型", text: $draftConfig.reasonerModel, prompt: Text("deepseek-reasoner"))
                .labelsHidden()
                .font(SettingsFont.valueMono)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: .infinity, alignment: .trailing)
                #if os(iOS)
                .textInputAutocapitalization(.never)
                #endif
                .autocorrectionDisabled()
        } label: {
            Text("思考模型")
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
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
                    Task {
                        try? await store.socialCollector.clearSessionData(for: nil)
                        store.showToast("已清除本机社交平台登录状态", tone: .success)
                    }
                } label: {
                    Text("清除社交平台登录状态")
                        .font(SettingsFont.rowTitle)
                }
            } footer: {
                Text("登录状态仅留在当前设备，绝不会随备份数据包导出。")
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
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        #if os(iOS)
        .navigationTitle("存储与更多")
        .inlineNavigationTitle()
        #endif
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
}
