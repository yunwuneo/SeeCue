import SwiftUI
import UniformTypeIdentifiers

// MARK: - Backup UTType & FileDocument

public extension UTType {
    static let seecueBackup = UTType(importedAs: "com.newmeet.backup", conformingTo: .zip)
}

struct SeeCueBackupDocument: FileDocument {
    static var readableContentTypes: [UTType] { [.seecueBackup, .zip, .data] }

    var data: Data

    init(data: Data) {
        self.data = data
    }

    init(configuration: ReadConfiguration) throws {
        self.data = configuration.file.regularFileContents ?? Data()
    }

    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper {
        FileWrapper(regularFileWithContents: data)
    }
}

// MARK: - Backup Migration View

public struct BackupMigrationView: View {
    @Bindable var store: AppStore

    @State private var includeMedia = true
    @State private var isExporting = false
    @State private var exportDocument: SeeCueBackupDocument?
    @State private var exportFilename = "seecue-backup.seecue"
    @State private var showExporter = false

    @State private var showImporter = false
    @State private var pendingImportURL: URL?

    @State private var showAIMemoryImport = false
    @State private var lastAIImportSummary: String?

    public init(store: AppStore) {
        self.store = store
    }

    public var body: some View {
        Form {
            ICloudSyncSectionView(store: store)

            Section {
                Toggle(isOn: $includeMedia) {
                    Text("打包时包含聊天截图与精选图片")
                        .font(SettingsFont.rowTitle)
                        .foregroundStyle(SeeCueColor.fg)
                }
                .tint(SeeCueColor.accent)

                Button {
                    Task { await prepareExport() }
                } label: {
                    HStack(spacing: 6) {
                        if isExporting {
                            ProgressView().controlSize(.small)
                        } else {
                            Image(systemName: "square.and.arrow.up")
                                .font(SettingsFont.valueMedium)
                        }
                        Text("导出 .seecue 数据包")
                            .font(SettingsFont.rowTitleMedium)
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glassProminent)
                .disabled(isExporting)
            } header: {
                SettingsSectionHeader(title: "离线导出备份")
            } footer: {
                Text("API Key 不会被导出，换设备后需要重新填写；社交平台登录状态也不会打包进导出文件。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Button {
                    showImporter = true
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "square.and.arrow.down")
                            .font(SettingsFont.valueMedium)
                        Text("选择 .seecue / .newmeet 文件导入")
                            .font(SettingsFont.rowTitleMedium)
                    }
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(.glass)
            } header: {
                SettingsSectionHeader(title: "离线导入恢复")
            } footer: {
                Text("导入会替换当前设备数据；覆盖前程序会自动备份一份原有数据（保留最近 3 份）。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)

            Section {
                Button {
                    showAIMemoryImport = true
                } label: {
                    HStack(spacing: 12) {
                        SettingsIconBadge(symbol: "tray.and.arrow.down", tone: .sand)
                        VStack(alignment: .leading, spacing: 2) {
                            Text("从其他 AI 导入记忆")
                                .font(SettingsFont.rowTitle)
                                .foregroundStyle(SeeCueColor.fg)
                            Text("支持 ChatGPT、Claude、Gemini、豆包等")
                                .font(SettingsFont.caption)
                                .foregroundStyle(SeeCueColor.fgMuted)
                            if let lastAIImportSummary, !lastAIImportSummary.isEmpty {
                                Text(lastAIImportSummary)
                                    .font(SettingsFont.captionDigits)
                                    .foregroundStyle(SeeCueColor.success)
                            }
                        }
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right")
                            .font(.caption.weight(.semibold))
                            .foregroundStyle(SeeCueColor.fgSubtle)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            } header: {
                SettingsSectionHeader(title: "其他 AI 记忆")
            } footer: {
                Text("仅补充空白项并追加新条目，不会覆盖你已有的设置。")
                    .font(SettingsFont.caption)
                    .foregroundStyle(SeeCueColor.fgSubtle)
            }
            .listRowBackground(SeeCueColor.elevated)
            .listRowSeparatorTint(SeeCueColor.line)
        }
        .formStyle(.grouped)
        .warmPaperCanvas()
        #if os(iOS)
        .navigationTitle("数据与备份")
        .inlineNavigationTitle()
        #endif
        .fileExporter(
            isPresented: $showExporter,
            document: exportDocument,
            contentType: .seecueBackup,
            defaultFilename: exportFilename
        ) { result in
            exportDocument = nil
            switch result {
            case .success:
                PlatformHaptics.success()
                store.showToast("备份包已导出", tone: .success)
            case .failure(let error):
                store.showToast("导出失败：\(error.localizedDescription)", tone: .error)
            }
        }
        .fileImporter(
            isPresented: $showImporter,
            allowedContentTypes: [.seecueBackup, .zip, .data],
            allowsMultipleSelection: false
        ) { result in
            switch result {
            case .success(let urls):
                if let url = urls.first {
                    pendingImportURL = url
                }
            case .failure(let error):
                store.showToast("无法打开文件：\(error.localizedDescription)", tone: .error)
            }
        }
        .sheet(isPresented: Binding(
            get: { pendingImportURL != nil },
            set: { if !$0 { pendingImportURL = nil } }
        )) {
            if let url = pendingImportURL {
                BackupImportConfirmSheet(store: store, url: url) {
                    pendingImportURL = nil
                }
            }
        }
        .sheet(isPresented: $showAIMemoryImport) {
            ExternalMemoryImportSheet(store: store) { result in
                lastAIImportSummary = result.summaryText
            }
        }
    }

    private func prepareExport() async {
        isExporting = true
        defer { isExporting = false }

        do {
            let exportedURL = try await store.backupService.exportBackup(includeMedia: includeMedia)
            defer {
                try? FileManager.default.removeItem(at: exportedURL)
            }
            let data = try Data(contentsOf: exportedURL)
            exportDocument = SeeCueBackupDocument(data: data)
            exportFilename = exportedURL.lastPathComponent
            showExporter = true
        } catch {
            store.showToast("导出失败：\(error.localizedDescription)", tone: .error)
            PlatformHaptics.warning()
        }
    }
}

// MARK: - Backup Import Confirmation Sheet (Reusable for Global .onOpenURL)

public struct BackupImportConfirmSheet: View {
    @Bindable var store: AppStore
    public let url: URL
    public let onDismissed: () -> Void
    @Environment(\.dismiss) private var dismiss

    @State private var summary: BackupInspectSummary?
    @State private var isInspecting = true
    @State private var inspectError: String?
    @State private var importError: String?
    @State private var acknowledged = false
    @State private var isImporting = false

    public init(store: AppStore, url: URL, onDismissed: @escaping () -> Void) {
        self.store = store
        self.url = url
        self.onDismissed = onDismissed
    }

    public var body: some View {
        NavigationStack {
            Group {
                if isInspecting {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("正在校验备份包…")
                            .font(SettingsFont.value)
                            .foregroundStyle(SeeCueColor.fgMuted)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .warmPaperCanvas()
                } else if let inspectError {
                    ContentUnavailableView(
                        "无法读取此备份包",
                        systemImage: "exclamationmark.triangle",
                        description: Text(inspectError)
                    )
                    .warmPaperCanvas()
                } else if let summary {
                    Form {
                        Section {
                            importSummaryRow("文件", value: url.lastPathComponent)
                            LabeledContent {
                                HStack(spacing: 4) {
                                    Text(AppVersionInfo.formatCompact(version: summary.manifest.appVersion, build: summary.manifest.appBuild))
                                        .font(SettingsFont.value)
                                        .foregroundStyle(SeeCueColor.fgSecondary)
                                    Text("· 格式 v\(summary.manifest.formatVersion)")
                                        .font(SettingsFont.caption)
                                        .foregroundStyle(SeeCueColor.fgSubtle)
                                }
                                .monospacedDigit()
                            } label: {
                                Text("版本")
                                    .font(SettingsFont.rowTitle)
                                    .foregroundStyle(SeeCueColor.fg)
                            }
                            importSummaryRow("导出时间", value: BackupFormatters.dateTime(summary.manifest.exportedAt))
                            importSummaryRow("联系人", value: "\(summary.manifest.counts["contacts"] ?? 0) 位")
                            importSummaryRow("印象条目", value: "\(summary.manifest.counts["contact_traits"] ?? 0) 条")
                            importSummaryRow("聊天记录", value: "\(summary.manifest.counts["chat_sessions"] ?? 0) 段")
                            importSummaryRow("含图片附件", value: summary.manifest.includeMediaAssets ? "\(summary.manifest.mediaCount) 张 (\(BackupFormatters.bytes(summary.manifest.totalMediaBytes)))" : "不含图片")
                        } header: {
                            SettingsSectionHeader(title: "备份包摘要")
                        }
                        .listRowBackground(SeeCueColor.elevated)
                        .listRowSeparatorTint(SeeCueColor.line)

                        if !summary.warnings.isEmpty {
                            Section {
                                ForEach(summary.warnings, id: \.self) { warning in
                                    Text(warning)
                                        .font(SettingsFont.caption)
                                        .foregroundStyle(SeeCueColor.warning)
                                }
                            } header: {
                                SettingsSectionHeader(title: "提醒")
                            }
                            .listRowBackground(SeeCueColor.elevated)
                            .listRowSeparatorTint(SeeCueColor.line)
                        }

                        if !summary.errors.isEmpty {
                            Section {
                                ForEach(summary.errors, id: \.self) { err in
                                    Text(err)
                                        .font(SettingsFont.caption)
                                        .foregroundStyle(SeeCueColor.danger)
                                }
                            } header: {
                                SettingsSectionHeader(title: "校验问题")
                            }
                            .listRowBackground(SeeCueColor.elevated)
                            .listRowSeparatorTint(SeeCueColor.line)
                        }

                        if let importError, !importError.isEmpty {
                            Section {
                                Text(importError)
                                    .font(SettingsFont.value)
                                    .foregroundStyle(SeeCueColor.danger)
                            }
                            .listRowBackground(SeeCueColor.elevated)
                            .listRowSeparatorTint(SeeCueColor.line)
                        }

                        if summary.valid {
                            Section {
                                if store.syncCoordinator.isEnabled {
                                    HStack(alignment: .top, spacing: 8) {
                                        Image(systemName: "icloud.and.arrow.up")
                                            .font(SettingsFont.caption)
                                            .foregroundStyle(SeeCueColor.warning)
                                            .padding(.top, 2)
                                        Text("你已开启 iCloud 云同步，恢复完成后也会同步到你的其他 Apple 设备。")
                                            .font(SettingsFont.caption)
                                            .foregroundStyle(SeeCueColor.warning)
                                    }
                                }
                                Toggle(isOn: $acknowledged) {
                                    Text("我已知晓导入会替换当前设备数据（覆盖前会自动备份一份）")
                                        .font(SettingsFont.rowTitle)
                                        .foregroundStyle(SeeCueColor.fg)
                                }
                                .tint(SeeCueColor.accent)
                            }
                            .listRowBackground(SeeCueColor.elevated)
                            .listRowSeparatorTint(SeeCueColor.line)
                        }
                    }
                    .formStyle(.grouped)
                    .warmPaperCanvas()
                }
            }
            .navigationTitle("导入备份确认")
            .inlineNavigationTitle()
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("取消") {
                        onDismissed()
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button {
                        Task { await performImport() }
                    } label: {
                        if isImporting {
                            ProgressView().controlSize(.small)
                        } else {
                            Text("确认恢复")
                        }
                    }
                    .buttonStyle(.glassProminent)
                    .disabled(!(summary?.valid == true && acknowledged && !isImporting))
                }
            }
            .task {
                await inspectFile()
            }
        }
        #if os(iOS)
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .presentationBackground(SeeCueColor.canvas)
        #else
        .frame(width: 500, height: 520)
        #endif
    }

    private func importSummaryRow(_ title: String, value: String) -> some View {
        LabeledContent {
            Text(value)
                .font(SettingsFont.valueDigits)
                .foregroundStyle(SeeCueColor.fgMuted)
                .lineLimit(1)
                .truncationMode(.middle)
        } label: {
            Text(title)
                .font(SettingsFont.rowTitle)
                .foregroundStyle(SeeCueColor.fg)
        }
    }

    private func inspectFile() async {
        isInspecting = true
        defer { isInspecting = false }

        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        do {
            summary = try await store.backupService.inspectBackup(at: url)
        } catch {
            inspectError = error.localizedDescription
        }
    }

    private func performImport() async {
        isImporting = true
        importError = nil
        defer { isImporting = false }

        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }

        do {
            let result = try await store.backupService.importBackup(from: url)
            await store.reloadAfterBackupRestore()
            PlatformHaptics.success()
            onDismissed()
            dismiss()
            store.showToast("已恢复备份（还原 \(result.restoredMediaCount) 张图片）", tone: .success)
        } catch {
            importError = "导入失败：\(error.localizedDescription)"
            PlatformHaptics.warning()
        }
    }
}

enum BackupFormatters {
    private static let isoWithFractional: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f
    }()

    private static let isoBasic: ISO8601DateFormatter = {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime]
        return f
    }()

    private static let displayDateFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "zh_CN")
        f.dateFormat = "yyyy-MM-dd HH:mm"
        return f
    }()

    static func dateTime(_ rawISO: String) -> String {
        if let date = isoWithFractional.date(from: rawISO) ?? isoBasic.date(from: rawISO) {
            return displayDateFormatter.string(from: date)
        }
        return rawISO
    }

    static func bytes(_ count: Int64) -> String {
        let formatter = ByteCountFormatter()
        formatter.countStyle = .file
        return formatter.string(fromByteCount: count)
    }
}
