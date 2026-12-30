import SwiftUI
#if os(macOS)
import AppKit
#endif

// MARK: - iCloud Sync Settings Section

/// 设置 → 数据与备份 页顶部的 iCloud 云同步分区（零工程师黑话，严格遵循暖纸语义色板）。
public struct ICloudSyncSectionView: View {
    @Bindable var store: AppStore

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showEnableDialog = false
    @State private var showDisableDialog = false
    @State private var showDiagnosticDetails = false
    @State private var copiedDiagnostic = false
    @State private var copyResetTask: Task<Void, Never>?

    public init(store: AppStore) {
        self.store = store
    }

    private var coordinator: ICloudSyncCoordinator {
        store.syncCoordinator
    }

    private var snapshot: ICloudSyncSnapshot {
        coordinator.snapshot
    }

    private var capabilityUnavailable: Bool {
        !coordinator.capabilityStatus.isAvailable
    }

    private var isSyncingPhase: Bool {
        switch snapshot.phase {
        case .initialMerging, .syncing:
            return true
        default:
            return false
        }
    }

    private var isUnavailableDueToAccountOrPolicy: Bool {
        if case .unavailable(let cause) = snapshot.phase {
            switch cause {
            case .notSignedIn, .restricted, .accountTemporarilyUnavailable, .quotaExceeded:
                return true
            case .capabilityUnavailable:
                return false
            }
        }
        return false
    }

    private var isNotSignedIn: Bool {
        if case .unavailable(.notSignedIn) = snapshot.phase {
            return true
        }
        return false
    }

    private var shouldDisableMainToggle: Bool {
        if isSyncingPhase { return true }
        if !coordinator.isEnabled {
            if capabilityUnavailable { return true }
            if case .unavailable = snapshot.phase { return true }
        }
        return false
    }

    private var showActionRow: Bool {
        if coordinator.isEnabled { return true }
        if case .unavailable(let cause) = snapshot.phase {
            switch cause {
            case .notSignedIn, .restricted, .accountTemporarilyUnavailable, .quotaExceeded:
                return true
            case .capabilityUnavailable:
                return false
            }
        }
        return false
    }

    private struct StatusPresentation {
        let symbol: String
        let iconColor: Color
        let circleColor: Color
        let title: String
        let subtitle: String
        let subtitleColor: Color
        let showSpinner: Bool
    }

    private var statusPresentation: StatusPresentation {
        if capabilityUnavailable {
            return StatusPresentation(
                symbol: "icloud.slash",
                iconColor: SeeCueColor.fgMuted,
                circleColor: SeeCueColor.surface2,
                title: "当前版本暂不支持 iCloud",
                subtitle: "这个安装包未包含 iCloud 同步能力，可使用下方 .seecue 离线备份",
                subtitleColor: SeeCueColor.fgMuted,
                showSpinner: false
            )
        }

        switch snapshot.phase {
        case .disabled:
            return StatusPresentation(
                symbol: "icloud",
                iconColor: SeeCueColor.fgMuted,
                circleColor: SeeCueColor.surface2,
                title: "iCloud 云同步未开启",
                subtitle: "当前数据仅保存在这台设备",
                subtitleColor: SeeCueColor.fgMuted,
                showSpinner: false
            )

        case .initialMerging:
            return StatusPresentation(
                symbol: "icloud.and.arrow.up",
                iconColor: SeeCueColor.accent,
                circleColor: SeeCueColor.accentSoft,
                title: "正在安全合并数据…",
                subtitle: "先留底备份，再合并本机与 iCloud 记录",
                subtitleColor: SeeCueColor.fgMuted,
                showSpinner: true
            )

        case .syncing:
            return StatusPresentation(
                symbol: "icloud.and.arrow.up",
                iconColor: SeeCueColor.accent,
                circleColor: SeeCueColor.accentSoft,
                title: "正在与 iCloud 同步…",
                subtitle: "正在同步最新记录，请保持网络畅通",
                subtitleColor: SeeCueColor.fgMuted,
                showSpinner: true
            )

        case .synced(let date):
            let timeText = ICloudSyncCopyFormatter.relativeTime(from: date)
            let suffix = coordinator.syncMediaEnabled ? "" : " · 仅文字"
            return StatusPresentation(
                symbol: "checkmark.icloud",
                iconColor: SeeCueColor.success,
                circleColor: SeeCueColor.successSoft,
                title: "iCloud 已同步",
                subtitle: "上次同步：\(timeText)\(suffix)",
                subtitleColor: SeeCueColor.fgMuted,
                showSpinner: false
            )

        case .pending(let count, let isOffline):
            if isOffline {
                if count > 0 {
                    return StatusPresentation(
                        symbol: "icloud.and.arrow.up",
                        iconColor: SeeCueColor.warning,
                        circleColor: SeeCueColor.warningSoft,
                        title: "有待同步的本地改动",
                        subtitle: "当前无网络，联网后会自动同步",
                        subtitleColor: SeeCueColor.warning,
                        showSpinner: false
                    )
                }
                return StatusPresentation(
                    symbol: "icloud.slash",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: "当前离线",
                    subtitle: "暂无网络，联网后会自动同步",
                    subtitleColor: SeeCueColor.warning,
                    showSpinner: false
                )
            }
            if count > 0 {
                return StatusPresentation(
                    symbol: "icloud.and.arrow.up",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: "有待同步的本地改动",
                    subtitle: "还有 \(count) 项改动等待上传，稍后自动同步",
                    subtitleColor: SeeCueColor.fgMuted,
                    showSpinner: false
                )
            }
            return StatusPresentation(
                symbol: "checkmark.icloud",
                iconColor: SeeCueColor.success,
                circleColor: SeeCueColor.successSoft,
                title: "iCloud 已就绪",
                subtitle: coordinator.syncMediaEnabled ? "数据变化后会自动同步" : "仅同步文字 · 数据变化后会自动同步",
                subtitleColor: SeeCueColor.fgMuted,
                showSpinner: false
            )

        case .unavailable(let cause):
            switch cause {
            case .notSignedIn:
                return StatusPresentation(
                    symbol: "icloud.slash",
                    iconColor: SeeCueColor.fgMuted,
                    circleColor: SeeCueColor.surface2,
                    title: "未登录 Apple 账号",
                    subtitle: "在系统设置中登录你的 Apple 账号并开启 iCloud 后即可使用",
                    subtitleColor: SeeCueColor.fgMuted,
                    showSpinner: false
                )
            case .restricted:
                return StatusPresentation(
                    symbol: "icloud.slash",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: "当前设备限制使用 iCloud",
                    subtitle: "设备的管理策略或屏幕使用时间限制了 iCloud 访问",
                    subtitleColor: SeeCueColor.warning,
                    showSpinner: false
                )
            case .quotaExceeded:
                return StatusPresentation(
                    symbol: "exclamationmark.icloud",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: "iCloud 存储空间不足",
                    subtitle: "清理 iCloud 空间，或关闭下方「同步图片与截图」后再试",
                    subtitleColor: SeeCueColor.warning,
                    showSpinner: false
                )
            case .capabilityUnavailable:
                return StatusPresentation(
                    symbol: "icloud.slash",
                    iconColor: SeeCueColor.fgMuted,
                    circleColor: SeeCueColor.surface2,
                    title: "当前版本暂不支持 iCloud",
                    subtitle: "这个安装包未包含 iCloud 同步能力，可使用下方 .seecue 离线备份",
                    subtitleColor: SeeCueColor.fgMuted,
                    showSpinner: false
                )
            case .accountTemporarilyUnavailable:
                return StatusPresentation(
                    symbol: "exclamationmark.icloud",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: "暂时连不上 iCloud",
                    subtitle: "请检查网络或稍后再点「重新检查」",
                    subtitleColor: SeeCueColor.warning,
                    showSpinner: false
                )
            }

        case .failed(let failure):
            switch failure.kind {
            case .quotaExceeded:
                return StatusPresentation(
                    symbol: "exclamationmark.icloud",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: "iCloud 存储空间不足",
                    subtitle: "清理 iCloud 空间，或关闭下方「同步图片与截图」后再试",
                    subtitleColor: SeeCueColor.warning,
                    showSpinner: false
                )
            case .network, .rateLimited, .localBusy:
                return StatusPresentation(
                    symbol: "exclamationmark.icloud",
                    iconColor: SeeCueColor.warning,
                    circleColor: SeeCueColor.warningSoft,
                    title: snapshot.summaryText,
                    subtitle: failure.message,
                    subtitleColor: SeeCueColor.warning,
                    showSpinner: false
                )
            case .credentialsExpired, .schemaMismatch, .other:
                return StatusPresentation(
                    symbol: "exclamationmark.icloud",
                    iconColor: SeeCueColor.danger,
                    circleColor: SeeCueColor.dangerSoft,
                    title: snapshot.summaryText,
                    subtitle: failure.message,
                    subtitleColor: SeeCueColor.danger,
                    showSpinner: false
                )
            }
        }
    }

    private var interceptedToggleBinding: Binding<Bool> {
        Binding(
            get: { coordinator.isEnabled },
            set: { nextValue in
                guard nextValue != coordinator.isEnabled else { return }
                if nextValue {
                    showEnableDialog = true
                } else {
                    showDisableDialog = true
                }
            }
        )
    }

    private var syncMediaBinding: Binding<Bool> {
        Binding(
            get: { coordinator.syncMediaEnabled },
            set: { nextValue in
                guard nextValue != coordinator.syncMediaEnabled else { return }
                Task {
                    await coordinator.setSyncMediaEnabled(nextValue)
                    if !nextValue {
                        store.showToast("后续将只同步文字记录，已同步的图片仍保留", tone: .info)
                    }
                }
            }
        )
    }

    private var actionButtonTitle: String {
        if isSyncingPhase { return "正在同步…" }
        if isUnavailableDueToAccountOrPolicy { return "重新检查" }
        if case .failed = snapshot.phase { return "重试同步" }
        return "立即同步"
    }

    private var emphasizeActionButtonText: Bool {
        if case .failed = snapshot.phase { return true }
        if case .pending(let count, _) = snapshot.phase, count > 0 { return true }
        return false
    }

    private var actionTrailingHint: String {
        if isUnavailableDueToAccountOrPolicy {
            return "完成后点此刷新"
        }
        if case .pending(let count, _) = snapshot.phase, count > 0 {
            return "\(count) 项待同步"
        }
        if snapshot.pendingCount > 0 {
            return "\(snapshot.pendingCount) 项待同步"
        }
        if case .failed(let failure) = snapshot.phase,
           failure.kind == .credentialsExpired || failure.kind == .schemaMismatch {
            return "处理后点此重试"
        }
        return "会自动同步"
    }

    public var body: some View {
        Section {
            // Row 1: 状态摘要行
            statusRow

            // Row 2: 主开关
            Toggle(isOn: interceptedToggleBinding) {
                Text("iCloud 云同步")
                    .font(SettingsFont.rowTitle)
                    .foregroundStyle(SeeCueColor.fg)
            }
            .tint(SeeCueColor.accent)
            .disabled(shouldDisableMainToggle)
            .confirmationDialog(
                "开启 iCloud 云同步？",
                isPresented: $showEnableDialog,
                titleVisibility: .visible
            ) {
                Button(store.hasLocalUserData ? "开启并合并" : "开启同步") {
                    Task { await store.enableICloudSyncWithCompliance() }
                }
                Button("暂不开启", role: .cancel) {}
            } message: {
                if store.hasLocalUserData {
                    Text("开启后会自动合并这台设备与你私人 iCloud 中的资料，不会覆盖丢失已有记录。合并前会在本地自动留存一份安全备份。API Key 和社交平台登录状态绝不会上传。")
                } else {
                    Text("开启后会把你私人 iCloud 里的联系人、印象与对话同步到这台设备。API Key 和社交平台登录状态不会同步，需在本机单独填写。")
                }
            }
            .confirmationDialog(
                "关闭 iCloud 云同步？",
                isPresented: $showDisableDialog,
                titleVisibility: .visible
            ) {
                Button("停止同步") {
                    Task { await coordinator.disableSync() }
                }
                Button("继续保持同步", role: .cancel) {}
            } message: {
                Text("关闭后仅停止与其他设备同步，这台设备上的所有联系人、对话和图片都会完整保留。")
            }

            // Row 3: 同步图片与截图子开关（仅已开启时平滑展开）
            if coordinator.isEnabled {
                Toggle(isOn: syncMediaBinding) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("同步图片与截图")
                            .font(SettingsFont.rowTitle)
                            .foregroundStyle(SeeCueColor.fg)
                        Text("包含聊天截图与读主页精选图，关闭可省空间")
                            .font(SettingsFont.caption)
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                }
                .tint(SeeCueColor.accent)
                .transition(SeeCueMotion.slideEdge(.top, reduceMotion: reduceMotion))
            }

            // Row 4: 操作行
            if showActionRow {
                HStack(spacing: 12) {
                    Button {
                        handleActionButtonTap()
                    } label: {
                        Text(actionButtonTitle)
                            .font(SettingsFont.valueMedium)
                            .foregroundStyle(emphasizeActionButtonText ? SeeCueColor.accentFg : SeeCueColor.fg)
                    }
                    .buttonStyle(.glass)
                    .disabled(isSyncingPhase)

                    #if os(macOS)
                    if isNotSignedIn {
                        Button("打开系统设置") {
                            if let url = URL(string: "x-apple.systempreferences:com.apple.preferences.AppleIDPrefPane") {
                                NSWorkspace.shared.open(url)
                            }
                        }
                        .buttonStyle(.plain)
                        .font(SettingsFont.valueMedium)
                        .foregroundStyle(SeeCueColor.accentFg)
                    }
                    #endif

                    Spacer(minLength: 8)

                    Text(actionTrailingHint)
                        .font(SettingsFont.captionDigits)
                        .foregroundStyle(SeeCueColor.fgSubtle)
                }
            }

            // Row 5: 错误诊断码（默认折叠）
            if case .failed = snapshot.phase,
               let diagCode = snapshot.diagnosticCode,
               !diagCode.isEmpty {
                DisclosureGroup("查看错误详情", isExpanded: $showDiagnosticDetails) {
                    HStack(spacing: 10) {
                        Text("诊断码：\(diagCode)")
                            .font(SettingsFont.captionMono)
                            .foregroundStyle(SeeCueColor.fgMuted)
                        Spacer()
                        Button {
                            copyDiagnosticCode(diagCode)
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: copiedDiagnostic ? "checkmark" : "doc.on.doc")
                                Text(copiedDiagnostic ? "已复制" : "复制")
                            }
                            .font(SettingsFont.captionMedium)
                            .foregroundStyle(copiedDiagnostic ? SeeCueColor.success : SeeCueColor.accentFg)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("复制诊断码")
                    }
                    .padding(.top, 4)
                }
                .font(SettingsFont.caption)
                .foregroundStyle(SeeCueColor.fgMuted)
                .tint(SeeCueColor.fgMuted)
            }
        } header: {
            SettingsSectionHeader(title: "iCloud 云同步")
        } footer: {
            Text("仅存放在你自己的私人 iCloud 空间并遵循 Apple 隐私政策，API Key 和社交平台登录状态绝不会上传。如需清理云端数据，请前往系统「设置 → Apple 账户 → iCloud → 管理储存空间」。")
                .font(SettingsFont.caption)
                .foregroundStyle(SeeCueColor.fgSubtle)
        }
        .listRowBackground(SeeCueColor.elevated)
        .listRowSeparatorTint(SeeCueColor.line)
        .animation(SeeCueMotion.snappy(reduceMotion, duration: 0.25), value: coordinator.isEnabled)
        .onChange(of: snapshot.diagnosticCode) { _, newValue in
            if newValue == nil || newValue?.isEmpty == true {
                showDiagnosticDetails = false
            }
        }
        .onDisappear {
            copyResetTask?.cancel()
            copyResetTask = nil
        }
    }

    private var statusRow: some View {
        let info = statusPresentation
        return HStack(spacing: 11) {
            RoundedRectangle(cornerRadius: 8, style: .continuous)
                .fill(info.circleColor)
                .frame(width: 30, height: 30)
                .overlay {
                    Image(systemName: info.symbol)
                        .font(.system(size: 13.5, weight: .medium))
                        .foregroundStyle(info.iconColor)
                }
                .accessibilityHidden(true)

            VStack(alignment: .leading, spacing: 2) {
                Text(info.title)
                    .font(SettingsFont.rowTitleMedium)
                    .foregroundStyle(SeeCueColor.fg)
                if case .synced(let date) = snapshot.phase, !capabilityUnavailable {
                    TimelineView(.periodic(from: .now, by: 60)) { context in
                        let timeText = ICloudSyncCopyFormatter.relativeTime(from: date, now: context.date)
                        let suffix = coordinator.syncMediaEnabled ? "" : " · 仅文字"
                        Text("上次同步：\(timeText)\(suffix)")
                            .font(SettingsFont.captionDigits)
                            .foregroundStyle(info.subtitleColor)
                    }
                } else {
                    Text(info.subtitle)
                        .font(SettingsFont.captionDigits)
                        .foregroundStyle(info.subtitleColor)
                }
            }

            Spacer(minLength: 8)

            if info.showSpinner {
                ProgressView()
                    .controlSize(.small)
            }
        }
        .padding(.vertical, 2)
    }

    private func handleActionButtonTap() {
        Task {
            let ok = await store.requestPrivacyPolicyIfNeeded(triggeredByAction: true)
            guard ok else { return }
            await store.ensureICloudSyncBootstrappedIfNeeded()
            if isUnavailableDueToAccountOrPolicy {
                await coordinator.recheckAvailability()
            } else {
                await coordinator.syncNow(manual: true)
            }
        }
    }

    private func copyDiagnosticCode(_ code: String) {
        PlatformClipboard.copyText(code)
        PlatformHaptics.selection()
        copyResetTask?.cancel()
        withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.18)) {
            copiedDiagnostic = true
        }
        copyResetTask = Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(1800))
            guard !Task.isCancelled else { return }
            withAnimation(SeeCueMotion.snappy(reduceMotion, duration: 0.18)) {
                copiedDiagnostic = false
            }
            copyResetTask = nil
        }
    }
}

// MARK: - Plain Chinese Relative Time Formatter

enum ICloudSyncCopyFormatter {
    private static let timeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "zh_CN")
        f.dateFormat = "HH:mm"
        return f
    }()

    private static let monthDayTimeFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "zh_CN")
        f.dateFormat = "M月d日 HH:mm"
        return f
    }()

    /// 面向用户的中文相对时间：`刚刚` / `N 分钟前` / `今天 HH:mm` / `昨天 HH:mm` / `M月d日 HH:mm`。
    static func relativeTime(from date: Date, now: Date = Date()) -> String {
        let elapsed = now.timeIntervalSince(date)
        if elapsed < 60 {
            return "刚刚"
        }
        if elapsed < 3600 {
            let minutes = max(1, Int(elapsed / 60))
            return "\(minutes) 分钟前"
        }
        let calendar = Calendar.current
        if calendar.isDate(date, inSameDayAs: now) {
            return "今天 \(timeFormatter.string(from: date))"
        }
        if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
           calendar.isDate(date, inSameDayAs: yesterday) {
            return "昨天 \(timeFormatter.string(from: date))"
        }
        return monthDayTimeFormatter.string(from: date)
    }
}
